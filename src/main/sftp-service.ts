import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { FileEntryWithStats, SFTPWrapper } from 'ssh2';
import { formatPermissions } from '../shared/format';
import type {
  SftpActionResult,
  SftpEntry,
  SftpListResult,
  SftpReadTextResult,
  TransferItem,
} from '../shared/types';
import type { SshManager } from './ssh-manager';

interface RunningTransfer {
  tabId: string;
  cancel: () => void;
}

interface TransferTask {
  item: TransferItem;
  run: () => Promise<void>;
}

const STREAM_HIGH_WATER_MARK = 256 * 1024;
const PROGRESS_EMIT_INTERVAL_MS = 120;
const MAX_CONCURRENT_TRANSFERS = 3;

function classifyMode(mode: number): SftpEntry['type'] {
  const fileType = mode & 0o170000;
  if (fileType === 0o040000) return 'directory';
  if (fileType === 0o100000) return 'file';
  if (fileType === 0o120000) return 'symlink';
  return 'other';
}

function normalizeRemotePath(p: string): string {
  if (!p) return '/';
  const normalized = path.posix.normalize(p.replace(/\\/g, '/'));
  return normalized.startsWith('/') ? normalized : `/${normalized}`;
}

export class SftpService {
  private readonly sshManager: SshManager;
  private readonly onTransferUpdate: (item: TransferItem) => void;
  private readonly activeTransfers = new Map<string, RunningTransfer>();
  private readonly cancelledIds = new Set<string>();
  private readonly queue: TransferTask[] = [];
  private runningCount = 0;

  constructor(sshManager: SshManager, onTransferUpdate: (item: TransferItem) => void) {
    this.sshManager = sshManager;
    this.onTransferUpdate = onTransferUpdate;
  }

  private emitTransfer(item: TransferItem): void {
    this.onTransferUpdate({ ...item });
  }

  private enqueue(task: TransferTask): void {
    this.emitTransfer(task.item);
    this.queue.push(task);
    this.drainQueue();
  }

  private drainQueue(): void {
    while (this.runningCount < MAX_CONCURRENT_TRANSFERS && this.queue.length > 0) {
      const next = this.queue.shift()!;
      if (this.cancelledIds.has(next.item.id)) {
        next.item.status = 'cancelled';
        next.item.finishedAt = Date.now();
        this.emitTransfer(next.item);
        continue;
      }
      this.runningCount++;
      next
        .run()
        .catch(() => {
          // Handled inside run()
        })
        .finally(() => {
          this.runningCount--;
          this.activeTransfers.delete(next.item.id);
          this.drainQueue();
        });
    }
  }

  cancelTransfer(transferId: string): boolean {
    this.cancelledIds.add(transferId);
    const active = this.activeTransfers.get(transferId);
    if (active) {
      active.cancel();
      return true;
    }
    const idx = this.queue.findIndex((t) => t.item.id === transferId);
    if (idx >= 0) {
      const [removed] = this.queue.splice(idx, 1);
      removed.item.status = 'cancelled';
      removed.item.finishedAt = Date.now();
      this.emitTransfer(removed.item);
      return true;
    }
    return false;
  }

  cancelAllForTab(tabId: string): void {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (this.queue[i].item.tabId === tabId) {
        this.cancelTransfer(this.queue[i].item.id);
      }
    }
    for (const [id, active] of Array.from(this.activeTransfers.entries())) {
      if (active.tabId === tabId) {
        this.cancelledIds.add(id);
        active.cancel();
      }
    }
  }

  async getHomeDir(tabId: string): Promise<{ ok: boolean; path?: string; error?: string }> {
    try {
      const sftp = await this.sshManager.getSftp(tabId);
      const real = await new Promise<string>((resolve) => {
        sftp.realpath('.', (err, absPath) => {
          if (err || !absPath) resolve('/');
          else resolve(normalizeRemotePath(absPath));
        });
      });
      return { ok: true, path: real };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async listDir(tabId: string, remotePath: string): Promise<SftpListResult> {
    try {
      const sftp = await this.sshManager.getSftp(tabId);
      let target = remotePath.trim();
      if (!target || target === '~') {
        const home = await this.getHomeDir(tabId);
        target = home.path || '/';
      } else if (target.startsWith('~/')) {
        const home = await this.getHomeDir(tabId);
        target = path.posix.join(home.path || '/', target.slice(2));
      }
      target = normalizeRemotePath(target);

      const list = await new Promise<FileEntryWithStats[]>((resolve, reject) => {
        sftp.readdir(target, (err, entries) => {
          if (err) reject(err);
          else resolve(entries ?? []);
        });
      });

      const entries: SftpEntry[] = list
        .filter((e) => e.filename !== '.' && e.filename !== '..')
        .map((e) => {
          const mode = e.attrs?.mode ?? 0;
          const type = classifyMode(mode);
          return {
            name: e.filename,
            path: path.posix.join(target, e.filename),
            type,
            size: e.attrs?.size ?? 0,
            modifyTime: (e.attrs?.mtime ?? 0) * 1000,
            mode,
            permissions: formatPermissions(mode, type),
          };
        });

      entries.sort((a, b) => {
        const aIsDir = a.type === 'directory' ? 0 : 1;
        const bIsDir = b.type === 'directory' ? 0 : 1;
        if (aIsDir !== bIsDir) return aIsDir - bIsDir;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      });

      return { ok: true, cwd: target, entries };
    } catch (err) {
      return {
        ok: false,
        cwd: remotePath,
        entries: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async mkdir(tabId: string, remotePath: string): Promise<SftpActionResult> {
    try {
      const sftp = await this.sshManager.getSftp(tabId);
      const target = normalizeRemotePath(remotePath);
      await new Promise<void>((resolve, reject) => {
        sftp.mkdir(target, (err) => (err ? reject(err) : resolve()));
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async createFile(tabId: string, remotePath: string): Promise<SftpActionResult> {
    try {
      const sftp = await this.sshManager.getSftp(tabId);
      const target = normalizeRemotePath(remotePath);
      await new Promise<void>((resolve, reject) => {
        sftp.open(target, 'wx', (openErr, handle) => {
          if (openErr || !handle) {
            reject(openErr ?? new Error('无法创建文件'));
            return;
          }
          sftp.close(handle, (closeErr) => (closeErr ? reject(closeErr) : resolve()));
        });
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async readTextFile(
    tabId: string,
    remotePath: string,
    maxBytes = 2 * 1024 * 1024,
  ): Promise<SftpReadTextResult> {
    try {
      const sftp = await this.sshManager.getSftp(tabId);
      const target = normalizeRemotePath(remotePath);
      const stat = await new Promise<{ size: number; mode: number }>((resolve, reject) => {
        sftp.stat(target, (err, stats) => {
          if (err || !stats) reject(err ?? new Error('无法读取远端文件状态'));
          else resolve({ size: stats.size ?? 0, mode: stats.mode ?? 0 });
        });
      });

      if (classifyMode(stat.mode) === 'directory') {
        return { ok: false, error: '目标为目录，无法作为文本编辑' };
      }
      if (stat.size > maxBytes) {
        return {
          ok: false,
          error: `文件体积超过在线编辑上限 (${Math.round(maxBytes / 1024 / 1024)} MB)，请下载到本地查看`,
        };
      }

      const buf = await new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        let total = 0;
        const stream = sftp.createReadStream(target, { autoClose: true });
        stream.on('data', (chunk: string | Buffer) => {
          const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += b.length;
          if (total > maxBytes) {
            stream.destroy(new Error('文件体积超过在线编辑上限'));
            return;
          }
          chunks.push(b);
        });
        stream.on('error', (err: Error) => reject(err));
        stream.on('end', () => resolve(Buffer.concat(chunks)));
      });

      // Detect binary files by scanning for NUL byte in the first 8 KB
      const probeLen = Math.min(buf.length, 8192);
      for (let i = 0; i < probeLen; i++) {
        if (buf[i] === 0) {
          return { ok: false, error: '检测到二进制文件，暂不支持在线文本编辑，请下载到本地打开' };
        }
      }

      return { ok: true, content: buf.toString('utf8'), size: buf.length };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async writeTextFile(tabId: string, remotePath: string, content: string): Promise<SftpActionResult> {
    try {
      const sftp = await this.sshManager.getSftp(tabId);
      const target = normalizeRemotePath(remotePath);
      const buf = Buffer.from(content, 'utf8');
      await new Promise<void>((resolve, reject) => {
        sftp.open(target, 'w', (openErr, handle) => {
          if (openErr || !handle) {
            reject(openErr ?? new Error('无法打开远端文件写入'));
            return;
          }
          const writeNext = (offset: number) => {
            if (offset >= buf.length) {
              sftp.close(handle, (closeErr) => (closeErr ? reject(closeErr) : resolve()));
              return;
            }
            const chunkLen = Math.min(32768, buf.length - offset);
            sftp.write(handle, buf, offset, chunkLen, offset, (writeErr) => {
              if (writeErr) {
                sftp.close(handle, () => reject(writeErr));
                return;
              }
              writeNext(offset + chunkLen);
            });
          };
          writeNext(0);
        });
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async chmod(tabId: string, remotePath: string, mode: number): Promise<SftpActionResult> {
    try {
      const sftp = await this.sshManager.getSftp(tabId);
      const target = normalizeRemotePath(remotePath);
      await new Promise<void>((resolve, reject) => {
        sftp.chmod(target, mode & 0o7777, (err) => (err ? reject(err) : resolve()));
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private async ensureRemoteDir(sftp: SFTPWrapper, remoteDir: string): Promise<void> {
    const target = normalizeRemotePath(remoteDir);
    if (target === '/') return;
    const parts = target.split('/').filter(Boolean);
    let current = '';
    for (const part of parts) {
      current += `/${part}`;
      await new Promise<void>((resolve) => {
        sftp.mkdir(current, () => resolve()); // Ignore EEXIST
      });
    }
  }

  async rename(tabId: string, oldPath: string, newPath: string): Promise<SftpActionResult> {
    try {
      const sftp = await this.sshManager.getSftp(tabId);
      await new Promise<void>((resolve, reject) => {
        sftp.rename(normalizeRemotePath(oldPath), normalizeRemotePath(newPath), (err) =>
          err ? reject(err) : resolve(),
        );
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private async deleteRecursive(sftp: SFTPWrapper, targetPath: string): Promise<void> {
    const normalized = normalizeRemotePath(targetPath);
    if (normalized === '/') {
      throw new Error('Refusing to delete root directory /');
    }
    const entries = await new Promise<FileEntryWithStats[]>((resolve, reject) => {
      sftp.readdir(normalized, (err, list) => (err ? reject(err) : resolve(list ?? [])));
    });

    for (const entry of entries) {
      if (entry.filename === '.' || entry.filename === '..') continue;
      const childPath = path.posix.join(normalized, entry.filename);
      const type = classifyMode(entry.attrs?.mode ?? 0);
      if (type === 'directory') {
        await this.deleteRecursive(sftp, childPath);
      } else {
        await new Promise<void>((resolve, reject) => {
          sftp.unlink(childPath, (err) => (err ? reject(err) : resolve()));
        });
      }
    }

    await new Promise<void>((resolve, reject) => {
      sftp.rmdir(normalized, (err) => (err ? reject(err) : resolve()));
    });
  }

  async deletePath(tabId: string, remotePath: string, isDirectory: boolean): Promise<SftpActionResult> {
    try {
      const normalized = normalizeRemotePath(remotePath);
      if (normalized === '/') {
        return { ok: false, error: 'Refusing to delete root directory /' };
      }
      const sftp = await this.sshManager.getSftp(tabId);
      if (isDirectory) {
        await this.deleteRecursive(sftp, normalized);
      } else {
        await new Promise<void>((resolve, reject) => {
          sftp.unlink(normalized, (err) => (err ? reject(err) : resolve()));
        });
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private async collectLocalUploads(
    localPath: string,
    remoteBaseDir: string,
  ): Promise<Array<{ localPath: string; remotePath: string; size: number }>> {
    const stat = await fsp.stat(localPath);
    const baseName = path.basename(localPath);
    const targetRemote = path.posix.join(remoteBaseDir, baseName);

    if (stat.isFile()) {
      return [{ localPath, remotePath: targetRemote, size: stat.size }];
    }

    if (stat.isDirectory()) {
      const results: Array<{ localPath: string; remotePath: string; size: number }> = [];
      const entries = await fsp.readdir(localPath, { withFileTypes: true });
      for (const entry of entries) {
        const childLocal = path.join(localPath, entry.name);
        if (entry.isDirectory() || entry.isFile()) {
          const nested = await this.collectLocalUploads(childLocal, targetRemote);
          results.push(...nested);
        }
      }
      return results;
    }

    return [];
  }

  async uploadPaths(
    tabId: string,
    remoteDir: string,
    localPaths: string[],
  ): Promise<{ ok: boolean; started: number; error?: string }> {
    try {
      const sftp = await this.sshManager.getSftp(tabId);
      const normalizedDir = normalizeRemotePath(remoteDir);
      const jobs: Array<{ localPath: string; remotePath: string; size: number }> = [];

      for (const lp of localPaths) {
        const stat = await fsp.stat(lp);
        if (stat.isDirectory()) {
          // Ensure top-level remote directory exists even if folder is empty
          await this.ensureRemoteDir(sftp, path.posix.join(normalizedDir, path.basename(lp)));
        }
        const collected = await this.collectLocalUploads(lp, normalizedDir);
        jobs.push(...collected);
      }

      for (const job of jobs) {
        this.enqueueUpload(tabId, job.localPath, job.remotePath, job.size);
      }

      return { ok: true, started: jobs.length };
    } catch (err) {
      return {
        ok: false,
        started: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private enqueueUpload(tabId: string, localPath: string, remotePath: string, totalBytes: number): void {
    const item: TransferItem = {
      id: crypto.randomUUID(),
      tabId,
      direction: 'upload',
      fileName: path.basename(localPath),
      localPath,
      remotePath,
      transferredBytes: 0,
      totalBytes,
      speedBps: 0,
      status: 'queued',
      startedAt: Date.now(),
    };

    this.enqueue({
      item,
      run: async () => {
        item.status = 'transferring';
        item.startedAt = Date.now();
        this.emitTransfer(item);

        try {
          const sftp = await this.sshManager.getSftp(tabId);
          await this.ensureRemoteDir(sftp, path.posix.dirname(remotePath));

          if (this.cancelledIds.has(item.id)) {
            item.status = 'cancelled';
            item.finishedAt = Date.now();
            this.emitTransfer(item);
            return;
          }

          await new Promise<void>((resolve, reject) => {
            const readStream = fs.createReadStream(localPath, { highWaterMark: STREAM_HIGH_WATER_MARK });
            const writeStream = sftp.createWriteStream(remotePath, {
              autoClose: true,
              highWaterMark: STREAM_HIGH_WATER_MARK,
            });

            let settled = false;
            let lastEmit = Date.now();
            let lastBytes = 0;

            const finish = (err?: Error) => {
              if (settled) return;
              settled = true;
              if (err) reject(err);
              else resolve();
            };

            this.activeTransfers.set(item.id, {
              tabId,
              cancel: () => {
                readStream.destroy();
                writeStream.destroy();
                finish(new Error('CANCELLED'));
              },
            });

            readStream.on('data', (chunk: string | Buffer) => {
              item.transferredBytes += Buffer.byteLength(chunk);
              const now = Date.now();
              if (now - lastEmit >= PROGRESS_EMIT_INTERVAL_MS) {
                const dtSec = (now - lastEmit) / 1000;
                item.speedBps = dtSec > 0 ? (item.transferredBytes - lastBytes) / dtSec : 0;
                lastEmit = now;
                lastBytes = item.transferredBytes;
                this.emitTransfer(item);
              }
            });

            readStream.on('error', (err) => {
              writeStream.destroy();
              finish(err);
            });

            writeStream.on('error', (err: Error) => {
              readStream.destroy();
              finish(err);
            });

            writeStream.on('close', () => {
              if (!settled) {
                finish();
              }
            });

            readStream.pipe(writeStream);
          });

          if (this.cancelledIds.has(item.id)) {
            item.status = 'cancelled';
          } else {
            item.transferredBytes = item.totalBytes;
            item.speedBps = 0;
            item.status = 'completed';
          }
          item.finishedAt = Date.now();
          this.emitTransfer(item);
        } catch (err) {
          if (this.cancelledIds.has(item.id) || (err instanceof Error && err.message === 'CANCELLED')) {
            item.status = 'cancelled';
          } else {
            item.status = 'failed';
            item.error = err instanceof Error ? err.message : String(err);
          }
          item.speedBps = 0;
          item.finishedAt = Date.now();
          this.emitTransfer(item);
        }
      },
    });
  }

  private async collectRemoteDownloads(
    sftp: SFTPWrapper,
    remotePath: string,
    localTargetPath: string,
  ): Promise<Array<{ remotePath: string; localPath: string; size: number }>> {
    const stat = await new Promise<{ size: number; mode: number }>((resolve, reject) => {
      sftp.stat(remotePath, (err, stats) => {
        if (err || !stats) reject(err ?? new Error('Failed to stat remote path'));
        else resolve({ size: stats.size ?? 0, mode: stats.mode ?? 0 });
      });
    });

    const type = classifyMode(stat.mode);
    if (type !== 'directory') {
      return [{ remotePath, localPath: localTargetPath, size: stat.size }];
    }

    await fsp.mkdir(localTargetPath, { recursive: true });
    const entries = await new Promise<FileEntryWithStats[]>((resolve, reject) => {
      sftp.readdir(remotePath, (err, list) => (err ? reject(err) : resolve(list ?? [])));
    });

    const results: Array<{ remotePath: string; localPath: string; size: number }> = [];
    for (const entry of entries) {
      if (entry.filename === '.' || entry.filename === '..') continue;
      const childRemote = path.posix.join(remotePath, entry.filename);
      const childLocal = path.join(localTargetPath, entry.filename);
      const entryType = classifyMode(entry.attrs?.mode ?? 0);
      if (entryType === 'directory') {
        const nested = await this.collectRemoteDownloads(sftp, childRemote, childLocal);
        results.push(...nested);
      } else if (entryType === 'file' || entryType === 'symlink') {
        results.push({
          remotePath: childRemote,
          localPath: childLocal,
          size: entry.attrs?.size ?? 0,
        });
      }
    }
    return results;
  }

  async downloadPath(
    tabId: string,
    remotePath: string,
    localTargetPath: string,
  ): Promise<{ ok: boolean; started: number; error?: string }> {
    try {
      const sftp = await this.sshManager.getSftp(tabId);
      const normalizedRemote = normalizeRemotePath(remotePath);
      const jobs = await this.collectRemoteDownloads(sftp, normalizedRemote, localTargetPath);
      for (const job of jobs) {
        this.enqueueDownload(tabId, job.remotePath, job.localPath, job.size);
      }
      return { ok: true, started: jobs.length };
    } catch (err) {
      return {
        ok: false,
        started: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private enqueueDownload(tabId: string, remotePath: string, localPath: string, totalBytes: number): void {
    const item: TransferItem = {
      id: crypto.randomUUID(),
      tabId,
      direction: 'download',
      fileName: path.posix.basename(remotePath),
      localPath,
      remotePath,
      transferredBytes: 0,
      totalBytes,
      speedBps: 0,
      status: 'queued',
      startedAt: Date.now(),
    };

    this.enqueue({
      item,
      run: async () => {
        item.status = 'transferring';
        item.startedAt = Date.now();
        this.emitTransfer(item);

        try {
          const sftp = await this.sshManager.getSftp(tabId);
          await fsp.mkdir(path.dirname(localPath), { recursive: true });

          if (this.cancelledIds.has(item.id)) {
            item.status = 'cancelled';
            item.finishedAt = Date.now();
            this.emitTransfer(item);
            return;
          }

          await new Promise<void>((resolve, reject) => {
            const readStream = sftp.createReadStream(remotePath, {
              autoClose: true,
              highWaterMark: STREAM_HIGH_WATER_MARK,
            });
            const writeStream = fs.createWriteStream(localPath, {
              highWaterMark: STREAM_HIGH_WATER_MARK,
            });

            let settled = false;
            let lastEmit = Date.now();
            let lastBytes = 0;

            const finish = (err?: Error) => {
              if (settled) return;
              settled = true;
              if (err) reject(err);
              else resolve();
            };

            this.activeTransfers.set(item.id, {
              tabId,
              cancel: () => {
                readStream.destroy();
                writeStream.destroy();
                finish(new Error('CANCELLED'));
              },
            });

            readStream.on('data', (chunk: string | Buffer) => {
              item.transferredBytes += Buffer.byteLength(chunk);
              const now = Date.now();
              if (now - lastEmit >= PROGRESS_EMIT_INTERVAL_MS) {
                const dtSec = (now - lastEmit) / 1000;
                item.speedBps = dtSec > 0 ? (item.transferredBytes - lastBytes) / dtSec : 0;
                lastEmit = now;
                lastBytes = item.transferredBytes;
                this.emitTransfer(item);
              }
            });

            readStream.on('error', (err: Error) => {
              writeStream.destroy();
              finish(err);
            });

            writeStream.on('error', (err) => {
              readStream.destroy();
              finish(err);
            });

            writeStream.on('finish', () => {
              finish();
            });

            readStream.pipe(writeStream);
          });

          if (this.cancelledIds.has(item.id)) {
            item.status = 'cancelled';
            await fsp.unlink(localPath).catch(() => undefined);
          } else {
            item.transferredBytes = Math.max(item.transferredBytes, item.totalBytes);
            item.speedBps = 0;
            item.status = 'completed';
          }
          item.finishedAt = Date.now();
          this.emitTransfer(item);
        } catch (err) {
          if (this.cancelledIds.has(item.id) || (err instanceof Error && err.message === 'CANCELLED')) {
            item.status = 'cancelled';
            await fsp.unlink(localPath).catch(() => undefined);
          } else {
            item.status = 'failed';
            item.error = err instanceof Error ? err.message : String(err);
            await fsp.unlink(localPath).catch(() => undefined);
          }
          item.speedBps = 0;
          item.finishedAt = Date.now();
          this.emitTransfer(item);
        }
      },
    });
  }
}
