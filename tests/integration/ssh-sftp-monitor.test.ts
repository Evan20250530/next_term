import { exec as cpExec } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import ssh2, { type SFTPWrapper } from 'ssh2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MonitorService } from '../../src/main/monitor-service';
import { SessionStore } from '../../src/main/session-store';
import { SftpService } from '../../src/main/sftp-service';
import { SshManager } from '../../src/main/ssh-manager';
import type { ServerMetrics, SshDataEvent, SshStatusEvent, TransferItem } from '../../src/shared/types';

const { Server: SshServer, utils } = ssh2;
const OPEN_MODE = utils.sftp.OPEN_MODE;
const STATUS_CODE = utils.sftp.STATUS_CODE;

interface TestSshServerHandle {
  port: number;
  rootDir: string;
  virtualHome: string;
  close: () => Promise<void>;
  lastPtySize: { cols: number; rows: number };
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function generateKeyPair(passphrase?: string): { privateKey: string; publicKeySsh: Buffer } {
  const kp = utils.generateKeyPairSync(
    'ed25519',
    passphrase ? { passphrase, cipher: 'aes256-ctr' } : undefined,
  );
  const parsed = utils.parseKey(kp.public);
  if (parsed instanceof Error) throw parsed;
  const keyObj = Array.isArray(parsed) ? parsed[0] : parsed;
  return { privateKey: kp.private, publicKeySsh: keyObj.getPublicSSH() };
}

async function startTestSshServer(options: {
  hostPrivateKey: string;
  allowedPublicKeys: Buffer[];
  rootDir: string;
  requireKeyboardInteractive?: boolean;
}): Promise<TestSshServerHandle> {
  const lastPtySize = { cols: 0, rows: 0 };
  const virtualHome = '/home/testuser';
  let monitorTick = 0;

  const server = new SshServer({ hostKeys: [options.hostPrivateKey] }, (client) => {
    client.on('error', () => {
      // Expected when client disconnects on host key rejection / auth failure
    });
    client.on('authentication', (ctx) => {
      if (ctx.username !== 'testuser') {
        return ctx.reject();
      }
      if (options.requireKeyboardInteractive) {
        if (ctx.method === 'keyboard-interactive') {
          return ctx.prompt('Password: ', (answers) => {
            if (answers[0] === 's3cr3t!') ctx.accept();
            else ctx.reject();
          });
        }
        return ctx.reject(['keyboard-interactive']);
      }
      if (ctx.method === 'password' && ctx.password === 's3cr3t!') {
        return ctx.accept();
      }
      if (ctx.method === 'publickey') {
        const keyMatches = options.allowedPublicKeys.some(
          (allowed) =>
            ctx.key.data.length === allowed.length && crypto.timingSafeEqual(ctx.key.data, allowed),
        );
        if (keyMatches) {
          if (ctx.signature) {
            const parsed = utils.parseKey(ctx.key.data);
            if (!(parsed instanceof Error)) {
              const k = Array.isArray(parsed) ? parsed[0] : parsed;
              if (k.verify(ctx.blob, ctx.signature, ctx.hashAlgo) === true) {
                return ctx.accept();
              }
            }
            return ctx.reject();
          }
          return ctx.accept();
        }
      }
      ctx.reject(['password', 'publickey', 'keyboard-interactive']);
    });

    client.on('ready', () => {
      client.on('tcpip', (acceptTcp, rejectTcp, info) => {
        const upstream = net.connect(info.destPort, info.destIP, () => {
          const channel = acceptTcp();
          upstream.pipe(channel);
          channel.pipe(upstream);
          channel.on('close', () => upstream.destroy());
          upstream.on('close', () => channel.close());
          channel.on('error', () => upstream.destroy());
        });
        upstream.on('error', () => {
          try {
            rejectTcp();
          } catch {
            // ignore
          }
        });
      });

      client.on('session', (accept) => {
        const session = accept();

        session.on('pty', (acceptPty, _reject, info) => {
          lastPtySize.cols = info.cols;
          lastPtySize.rows = info.rows;
          acceptPty();
        });

        session.on('window-change', (acceptWin, _reject, info) => {
          lastPtySize.cols = info.cols;
          lastPtySize.rows = info.rows;
          acceptWin?.();
        });

        session.on('shell', (acceptShell) => {
          const stream = acceptShell();
          stream.write('Welcome to NextTerm Test SSH Server!\r\n$ ');
          stream.on('data', (chunk: Buffer) => {
            const txt = chunk.toString('utf8');
            if (txt.includes('exit')) {
              stream.write('bye\r\n');
              stream.exit(0);
              stream.end();
            } else {
              stream.write(`ECHO:${txt}`);
            }
          });
        });

        session.on('exec', (acceptExec, _reject, info) => {
          const stream = acceptExec();
          if (process.platform === 'win32' && info.command.includes('===CPU===')) {
            monitorTick += 1;
            const userJiffies = 1000 + monitorTick * 240;
            const sysJiffies = 400 + monitorTick * 110;
            const idleJiffies = 8000 + monitorTick * 650;
            const rxBytes = 1_000_000 + monitorTick * 512_000;
            const txBytes = 500_000 + monitorTick * 256_000;
            const payload = [
              '===CPU===',
              `cpu  ${userJiffies} 10 50 ${idleJiffies} 20 0 ${sysJiffies} 0 0 0`,
              '===MEM===',
              'MemTotal:       16384000 kB',
              'MemFree:         4096000 kB',
              'MemAvailable:   10240000 kB',
              'SwapTotal:       2048000 kB',
              'SwapFree:        1536000 kB',
              '===NET===',
              'Inter-| Receive | Transmit',
              ' face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed',
              '    lo: 1000 10 0 0 0 0 0 0 1000 10 0 0 0 0 0 0',
              `  eth0: ${rxBytes} 500 0 0 0 0 0 0 ${txBytes} 300 0 0 0 0 0 0`,
              '===DISK===',
              'UNIT:B1',
              'Filesystem     1B-blocks        Used   Available Capacity Mounted on',
              '/dev/sda1   100000000000 42000000000 58000000000      42% /',
              '===LOAD===',
              '0.52 0.41 0.33 1/210 1234',
              '---',
              `${3600 + monitorTick * 2}.50 14000.00`,
              '===INFO===',
              'win-mock-linux',
              '---',
              'Linux 6.8.0-nextterm-test',
              '---',
              '8',
              '===PROCS===',
              '  PID COMMAND         %CPU %MEM',
              ' 1024 node            12.4  4.2',
              '  842 nginx            2.1  1.0',
            ].join('\n');
            stream.write(payload);
            stream.exit(0);
            stream.end();
            return;
          }
          cpExec(info.command, { maxBuffer: 2 * 1024 * 1024 }, (_err, stdout, stderr) => {
            if (stdout) stream.write(stdout);
            if (stderr) stream.stderr.write(stderr);
            stream.exit(0);
            stream.end();
          });
        });

        session.on('sftp', (acceptSftp) => {
          const sftpStream = acceptSftp() as unknown as SFTPWrapper & {
            on: (ev: string, cb: (...args: any[]) => void) => void;
            handle: (reqid: number, buf: Buffer) => void;
            status: (reqid: number, code: number) => void;
            name: (reqid: number, list: Array<{ filename: string; longname: string; attrs: any }>) => void;
            attrs: (reqid: number, attrs: any) => void;
            data: (reqid: number, buf: Buffer) => void;
          };

          const openFiles = new Map<number, { fd: number; filePath: string }>();
          const openDirs = new Map<number, { dirPath: string; sent: boolean }>();
          let nextHandleId = 1;

          const resolveSandbox = (remotePath: string): string => {
            if (remotePath === '.' || remotePath === '' || remotePath === '/') {
              return options.rootDir;
            }
            const clean = path.posix.normalize(remotePath.replace(/\\/g, '/'));
            if (clean === virtualHome) {
              return options.rootDir;
            }
            if (clean.startsWith(`${virtualHome}/`)) {
              const rel = clean.slice(virtualHome.length + 1);
              return path.join(options.rootDir, ...rel.split('/'));
            }
            const rootPosix = options.rootDir.replace(/\\/g, '/');
            if (clean === rootPosix || clean === `/${rootPosix}`) {
              return options.rootDir;
            }
            if (clean.startsWith(`${rootPosix}/`) || clean.startsWith(`/${rootPosix}/`)) {
              const rel = clean.replace(/^\/?/, '').slice(rootPosix.length + 1);
              return path.join(options.rootDir, ...rel.split('/'));
            }
            return path.join(options.rootDir, ...clean.replace(/^\/+/, '').split('/'));
          };

          const toVirtualPosix = (remotePath: string): string => {
            if (remotePath === '.' || remotePath === '' || remotePath === virtualHome) {
              return virtualHome;
            }
            const clean = path.posix.normalize(remotePath.replace(/\\/g, '/'));
            return clean.startsWith('/') ? clean : path.posix.join(virtualHome, clean);
          };

          const statToAttrs = (st: fs.Stats) => ({
            mode: st.mode,
            uid: st.uid,
            gid: st.gid,
            size: st.size,
            atime: Math.floor(st.atimeMs / 1000),
            mtime: Math.floor(st.mtimeMs / 1000),
          });

          const allocHandle = () => {
            const id = nextHandleId++;
            const buf = Buffer.alloc(4);
            buf.writeUInt32BE(id, 0);
            return { id, buf };
          };

          sftpStream.on('REALPATH', (reqid: number, reqPath: string) => {
            const vpath = toVirtualPosix(reqPath);
            sftpStream.name(reqid, [
              { filename: vpath, longname: vpath, attrs: { mode: 0o040755, uid: 0, gid: 0, size: 0, atime: 0, mtime: 0 } },
            ]);
          });

          sftpStream.on('OPENDIR', (reqid: number, reqPath: string) => {
            const abs = resolveSandbox(reqPath);
            try {
              if (!fs.statSync(abs).isDirectory()) {
                return sftpStream.status(reqid, STATUS_CODE.FAILURE);
              }
              const { id, buf } = allocHandle();
              openDirs.set(id, { dirPath: abs, sent: false });
              sftpStream.handle(reqid, buf);
            } catch {
              sftpStream.status(reqid, STATUS_CODE.NO_SUCH_FILE);
            }
          });

          sftpStream.on('READDIR', (reqid: number, handleBuf: Buffer) => {
            const id = handleBuf.readUInt32BE(0);
            const entry = openDirs.get(id);
            if (!entry) return sftpStream.status(reqid, STATUS_CODE.FAILURE);
            if (entry.sent) return sftpStream.status(reqid, STATUS_CODE.EOF);
            entry.sent = true;
            try {
              const names = fs.readdirSync(entry.dirPath);
              const list = names.map((filename) => {
                const st = fs.lstatSync(path.join(entry.dirPath, filename));
                return { filename, longname: filename, attrs: statToAttrs(st) };
              });
              sftpStream.name(reqid, list);
            } catch {
              sftpStream.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          const handleStat = (reqid: number, reqPath: string) => {
            const abs = resolveSandbox(reqPath);
            try {
              sftpStream.attrs(reqid, statToAttrs(fs.statSync(abs)));
            } catch {
              sftpStream.status(reqid, STATUS_CODE.NO_SUCH_FILE);
            }
          };
          sftpStream.on('STAT', handleStat);
          sftpStream.on('LSTAT', handleStat);

          sftpStream.on('FSTAT', (reqid: number, handleBuf: Buffer) => {
            const id = handleBuf.readUInt32BE(0);
            const entry = openFiles.get(id);
            if (!entry) return sftpStream.status(reqid, STATUS_CODE.FAILURE);
            try {
              sftpStream.attrs(reqid, statToAttrs(fs.fstatSync(entry.fd)));
            } catch {
              sftpStream.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftpStream.on('OPEN', (reqid: number, filename: string, flags: number) => {
            const abs = resolveSandbox(filename);
            try {
              let nodeFlags = 0;
              const isRead = Boolean(flags & OPEN_MODE.READ);
              const isWrite = Boolean(flags & OPEN_MODE.WRITE);
              if (isRead && isWrite) nodeFlags |= fs.constants.O_RDWR;
              else if (isWrite) nodeFlags |= fs.constants.O_WRONLY;
              else nodeFlags |= fs.constants.O_RDONLY;
              if (flags & OPEN_MODE.CREAT) nodeFlags |= fs.constants.O_CREAT;
              if (flags & OPEN_MODE.TRUNC) nodeFlags |= fs.constants.O_TRUNC;
              if (flags & OPEN_MODE.APPEND) nodeFlags |= fs.constants.O_APPEND;

              const fd = fs.openSync(abs, nodeFlags, 0o644);
              const { id, buf } = allocHandle();
              openFiles.set(id, { fd, filePath: abs });
              sftpStream.handle(reqid, buf);
            } catch {
              sftpStream.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftpStream.on('READ', (reqid: number, handleBuf: Buffer, offset: number, length: number) => {
            const id = handleBuf.readUInt32BE(0);
            const entry = openFiles.get(id);
            if (!entry) return sftpStream.status(reqid, STATUS_CODE.FAILURE);
            const buf = Buffer.alloc(length);
            try {
              const bytesRead = fs.readSync(entry.fd, buf, 0, length, offset);
              if (bytesRead === 0) return sftpStream.status(reqid, STATUS_CODE.EOF);
              sftpStream.data(reqid, buf.subarray(0, bytesRead));
            } catch {
              sftpStream.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftpStream.on('WRITE', (reqid: number, handleBuf: Buffer, offset: number, data: Buffer) => {
            const id = handleBuf.readUInt32BE(0);
            const entry = openFiles.get(id);
            if (!entry) return sftpStream.status(reqid, STATUS_CODE.FAILURE);
            try {
              fs.writeSync(entry.fd, data, 0, data.length, offset);
              sftpStream.status(reqid, STATUS_CODE.OK);
            } catch {
              sftpStream.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftpStream.on('CLOSE', (reqid: number, handleBuf: Buffer) => {
            const id = handleBuf.readUInt32BE(0);
            const file = openFiles.get(id);
            if (file) {
              try {
                fs.closeSync(file.fd);
              } catch {
                // ignore
              }
              openFiles.delete(id);
            }
            openDirs.delete(id);
            sftpStream.status(reqid, STATUS_CODE.OK);
          });

          sftpStream.on('MKDIR', (reqid: number, reqPath: string) => {
            const abs = resolveSandbox(reqPath);
            try {
              fs.mkdirSync(abs);
              sftpStream.status(reqid, STATUS_CODE.OK);
            } catch {
              sftpStream.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftpStream.on('RMDIR', (reqid: number, reqPath: string) => {
            const abs = resolveSandbox(reqPath);
            try {
              fs.rmdirSync(abs);
              sftpStream.status(reqid, STATUS_CODE.OK);
            } catch {
              sftpStream.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftpStream.on('REMOVE', (reqid: number, reqPath: string) => {
            const abs = resolveSandbox(reqPath);
            try {
              fs.unlinkSync(abs);
              sftpStream.status(reqid, STATUS_CODE.OK);
            } catch {
              sftpStream.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftpStream.on('RENAME', (reqid: number, oldPath: string, newPath: string) => {
            try {
              fs.renameSync(resolveSandbox(oldPath), resolveSandbox(newPath));
              sftpStream.status(reqid, STATUS_CODE.OK);
            } catch {
              sftpStream.status(reqid, STATUS_CODE.FAILURE);
            }
          });

          sftpStream.on('SETSTAT', (reqid: number, reqPath: string, attrs: { mode?: number }) => {
            try {
              const abs = resolveSandbox(reqPath);
              if (attrs && typeof attrs.mode === 'number') {
                fs.chmodSync(abs, attrs.mode & 0o777);
              }
              sftpStream.status(reqid, STATUS_CODE.OK);
            } catch {
              sftpStream.status(reqid, STATUS_CODE.FAILURE);
            }
          });
        });
      });
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    port,
    rootDir: options.rootDir,
    virtualHome,
    lastPtySize,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

async function waitFor<T>(
  predicate: () => T | undefined | false,
  timeoutMs = 10000,
  stepMs = 30,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = predicate();
    if (val) return val;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

describe('End-to-End SSH + SFTP + Remote Monitoring integration', () => {
  let tmpRoot: string;
  let serverRoot: string;
  let localWorkDir: string;
  let storeDir: string;
  let userKeyPath: string;
  let encryptedUserKeyPath: string;
  let hostKey1: string;
  let hostKey2: string;
  let server: TestSshServerHandle;
  let kbServer: TestSshServerHandle;

  let sessionStore: SessionStore;
  let sshManager: SshManager;
  let sftpService: SftpService;
  let monitorService: MonitorService;

  const dataEvents: SshDataEvent[] = [];
  const statusEvents: SshStatusEvent[] = [];
  const transferUpdates = new Map<string, TransferItem>();
  const metricsReceived: ServerMetrics[] = [];

  beforeAll(async () => {
    tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'nextterm-e2e-'));
    serverRoot = path.join(tmpRoot, 'remote-home');
    localWorkDir = path.join(tmpRoot, 'local-work');
    storeDir = path.join(tmpRoot, 'store');
    await fsp.mkdir(serverRoot, { recursive: true });
    await fsp.mkdir(localWorkDir, { recursive: true });
    await fsp.mkdir(storeDir, { recursive: true });

    // Seed remote directory
    await fsp.writeFile(path.join(serverRoot, 'hello.txt'), 'Hello from remote server!');
    await fsp.mkdir(path.join(serverRoot, 'subdir'), { recursive: true });
    await fsp.writeFile(path.join(serverRoot, 'subdir', 'nested.txt'), 'Nested remote content');

    hostKey1 = generateKeyPair().privateKey;
    hostKey2 = generateKeyPair().privateKey;

    const userKey = generateKeyPair();
    userKeyPath = path.join(tmpRoot, 'id_ed25519');
    await fsp.writeFile(userKeyPath, userKey.privateKey, { mode: 0o600 });

    const encKey = generateKeyPair('key-pass-123');
    encryptedUserKeyPath = path.join(tmpRoot, 'id_ed25519_enc');
    await fsp.writeFile(encryptedUserKeyPath, encKey.privateKey, { mode: 0o600 });

    server = await startTestSshServer({
      hostPrivateKey: hostKey1,
      allowedPublicKeys: [userKey.publicKeySsh, encKey.publicKeySsh],
      rootDir: serverRoot,
    });

    kbServer = await startTestSshServer({
      hostPrivateKey: hostKey1,
      allowedPublicKeys: [userKey.publicKeySsh],
      rootDir: serverRoot,
      requireKeyboardInteractive: true,
    });

    sessionStore = new SessionStore(storeDir);
    sshManager = new SshManager(sessionStore, {
      onData: (ev) => dataEvents.push(ev),
      onStatus: (ev) => statusEvents.push(ev),
    });
    sftpService = new SftpService(sshManager, (item) => {
      transferUpdates.set(item.id, item);
    });
    monitorService = new MonitorService(sshManager, (m) => {
      metricsReceived.push(m);
    });
  });

  afterAll(async () => {
    monitorService?.stopAll();
    await sshManager?.disconnectAll();
    await server?.close();
    await kbServer?.close();
    if (tmpRoot) await fsp.rm(tmpRoot, { recursive: true, force: true });
  });

  it('handles missing password, wrong password, encrypted key passphrase prompt, and key auth', async () => {
    // 1. Missing password -> AUTH_REQUIRED
    const missingPw = await sshManager.connect({
      tabId: 'auth-test-1',
      host: '127.0.0.1',
      port: server.port,
      username: 'testuser',
      authType: 'password',
      cols: 80,
      rows: 24,
    });
    expect(missingPw.ok).toBe(false);
    expect(missingPw.code).toBe('AUTH_REQUIRED');

    // 2. Wrong password -> AUTH_REQUIRED
    const wrongPw = await sshManager.connect({
      tabId: 'auth-test-2',
      host: '127.0.0.1',
      port: server.port,
      username: 'testuser',
      authType: 'password',
      password: 'wrong-password',
      cols: 80,
      rows: 24,
    });
    expect(wrongPw.ok).toBe(false);
    expect(wrongPw.code).toBe('AUTH_REQUIRED');

    // 3. Encrypted private key without passphrase -> AUTH_REQUIRED
    const missingPass = await sshManager.connect({
      tabId: 'auth-test-3',
      host: '127.0.0.1',
      port: server.port,
      username: 'testuser',
      authType: 'privateKey',
      privateKeyPath: encryptedUserKeyPath,
      cols: 80,
      rows: 24,
    });
    expect(missingPass.ok).toBe(false);
    expect(missingPass.code).toBe('AUTH_REQUIRED');

    // 3b. Encrypted private key WITH correct passphrase -> succeeds!
    const encKeyOk = await sshManager.connect({
      tabId: 'auth-test-3b',
      host: '127.0.0.1',
      port: server.port,
      username: 'testuser',
      authType: 'privateKey',
      privateKeyPath: encryptedUserKeyPath,
      passphrase: 'key-pass-123',
      cols: 80,
      rows: 24,
    });
    expect(encKeyOk.ok).toBe(true);
    await sshManager.disconnect('auth-test-3b');

    // 4. Valid private key login -> succeeds
    const keyRes = await sshManager.connect({
      tabId: 'key-tab',
      host: '127.0.0.1',
      port: server.port,
      username: 'testuser',
      authType: 'privateKey',
      privateKeyPath: userKeyPath,
      cols: 100,
      rows: 30,
    });
    expect(keyRes.ok).toBe(true);
    expect(sshManager.isConnected('key-tab')).toBe(true);
    await sshManager.disconnect('key-tab');
  });

  it('authenticates against keyboard-interactive PAM-style SSH servers', async () => {
    const res = await sshManager.connect({
      tabId: 'kb-tab',
      host: '127.0.0.1',
      port: kbServer.port,
      username: 'testuser',
      authType: 'password',
      password: 's3cr3t!',
      cols: 80,
      rows: 24,
    });
    expect(res.ok).toBe(true);
    await sshManager.disconnect('kb-tab');
  });

  it('connects via saved session, exchanges PTY data, resizes PTY, runs SFTP up/down/mkdir/rename/delete, and streams live Linux server metrics', async () => {
    const saved = sessionStore.saveSession({
      name: 'Local E2E Box',
      group: 'Test',
      host: '127.0.0.1',
      port: server.port,
      username: 'testuser',
      authType: 'password',
      saveSecret: true,
      password: 's3cr3t!',
    });

    const tabId = 'main-e2e-tab';
    const conn = await sshManager.connect({
      tabId,
      sessionId: saved.id,
      host: saved.host,
      port: saved.port,
      username: saved.username,
      authType: saved.authType,
      cols: 90,
      rows: 28,
    });
    expect(conn.ok).toBe(true);
    expect(server.lastPtySize).toEqual({ cols: 90, rows: 28 });

    // Wait for MOTD and test interactive PTY I/O
    await waitFor(() =>
      dataEvents.some((e) => e.tabId === tabId && e.data.includes('Welcome to NextTerm')),
    );
    sshManager.write(tabId, 'ping-nextterm\n');
    await waitFor(() =>
      dataEvents.some((e) => e.tabId === tabId && e.data.includes('ECHO:ping-nextterm')),
    );

    // PTY resize
    sshManager.resize(tabId, 132, 42);
    await waitFor(() => server.lastPtySize.cols === 132 && server.lastPtySize.rows === 42);

    // --- SFTP Tests on the SAME SSH connection ---
    const home = await sftpService.getHomeDir(tabId);
    expect(home.ok).toBe(true);
    expect(home.path).toBe(server.virtualHome);

    const list1 = await sftpService.listDir(tabId, '~');
    expect(list1.ok).toBe(true);
    // Directories sorted first
    expect(list1.entries[0].name).toBe('subdir');
    expect(list1.entries[0].type).toBe('directory');
    expect(list1.entries.some((e) => e.name === 'hello.txt' && e.type === 'file')).toBe(true);

    // Mkdir
    const newDirRemote = path.posix.join(server.virtualHome, 'uploads');
    expect((await sftpService.mkdir(tabId, newDirRemote)).ok).toBe(true);

    // Upload a 1.2 MB binary file + nested folder
    const bigLocalFile = path.join(localWorkDir, 'big-payload.bin');
    await fsp.writeFile(bigLocalFile, crypto.randomBytes(1200 * 1024));
    const localFolder = path.join(localWorkDir, 'folder-to-upload');
    await fsp.mkdir(path.join(localFolder, 'deep'), { recursive: true });
    await fsp.writeFile(path.join(localFolder, 'deep', 'note.txt'), 'deep upload payload');

    const upRes = await sftpService.uploadPaths(tabId, newDirRemote, [bigLocalFile, localFolder]);
    expect(upRes.ok).toBe(true);
    expect(upRes.started).toBe(2);

    await waitFor(() => {
      const uploads = Array.from(transferUpdates.values()).filter((t) => t.direction === 'upload');
      return uploads.length === 2 && uploads.every((t) => t.status === 'completed');
    });

    // Verify exact SHA-256 checksum on remote server
    const remoteBigFile = path.join(serverRoot, 'uploads', 'big-payload.bin');
    expect(sha256File(remoteBigFile)).toBe(sha256File(bigLocalFile));
    expect(
      fs.readFileSync(path.join(serverRoot, 'uploads', 'folder-to-upload', 'deep', 'note.txt'), 'utf8'),
    ).toBe('deep upload payload');

    // Rename remote file
    const renamedRemote = path.posix.join(newDirRemote, 'renamed-payload.bin');
    expect((await sftpService.rename(tabId, path.posix.join(newDirRemote, 'big-payload.bin'), renamedRemote)).ok).toBe(
      true,
    );

    // Download single file AND verify exact SHA-256 checksum
    const downloadedFile = path.join(localWorkDir, 'downloaded.bin');
    const dl1 = await sftpService.downloadPath(tabId, renamedRemote, downloadedFile);
    expect(dl1.ok).toBe(true);
    expect(dl1.started).toBe(1);

    await waitFor(() => {
      const downloads = Array.from(transferUpdates.values()).filter((t) => t.direction === 'download');
      return downloads.length === 1 && downloads[0].status === 'completed';
    });
    expect(sha256File(downloadedFile)).toBe(sha256File(bigLocalFile));

    // Download directory recursively
    const downloadedFolder = path.join(localWorkDir, 'downloaded-folder');
    const dlDir = await sftpService.downloadPath(
      tabId,
      path.posix.join(newDirRemote, 'folder-to-upload'),
      downloadedFolder,
    );
    expect(dlDir.ok).toBe(true);
    await waitFor(() => {
      const downloads = Array.from(transferUpdates.values()).filter((t) => t.direction === 'download');
      return downloads.length === 2 && downloads.every((t) => t.status === 'completed');
    });
    expect(fs.readFileSync(path.join(downloadedFolder, 'deep', 'note.txt'), 'utf8')).toBe(
      'deep upload payload',
    );

    // Non-existent remote directory returns ok: false cleanly without crashing
    const badList = await sftpService.listDir(tabId, '/this/path/does/not/exist/at/all');
    expect(badList.ok).toBe(false);
    expect(badList.error).toBeTruthy();

    // Online text read/write + binary guard + chmod
    const textRead = await sftpService.readTextFile(
      tabId,
      path.posix.join(server.virtualHome, 'hello.txt'),
    );
    expect(textRead.ok).toBe(true);
    expect(textRead.content).toBe('Hello from remote server!');

    const editTarget = path.posix.join(server.virtualHome, 'edited.conf');
    const writeRes = await sftpService.writeTextFile(tabId, editTarget, 'port=8080\n# 中文配置\n');
    expect(writeRes.ok).toBe(true);
    const readBack = await sftpService.readTextFile(tabId, editTarget);
    expect(readBack.ok).toBe(true);
    expect(readBack.content).toBe('port=8080\n# 中文配置\n');

    const binPath = path.join(serverRoot, 'binary.dat');
    await fsp.writeFile(binPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]));
    const binRead = await sftpService.readTextFile(
      tabId,
      path.posix.join(server.virtualHome, 'binary.dat'),
    );
    expect(binRead.ok).toBe(false);

    const chmodRes = await sftpService.chmod(tabId, editTarget, 0o644);
    expect(chmodRes.ok).toBe(true);
    await sftpService.deletePath(tabId, editTarget, false);
    await sftpService.deletePath(tabId, path.posix.join(server.virtualHome, 'binary.dat'), false);

    // Test connection API without disturbing active tab
    const testOk = await sshManager.testConnection({
      tabId: '__test__',
      sessionId: saved.id,
      host: saved.host,
      port: saved.port,
      username: saved.username,
      authType: saved.authType,
      cols: 80,
      rows: 24,
    });
    expect(testOk.ok).toBe(true);
    expect(testOk.latencyMs).toBeGreaterThanOrEqual(1);
    expect(sshManager.isConnected(tabId)).toBe(true);

    // Guard against deleting root '/'
    expect((await sftpService.deletePath(tabId, '/', true)).ok).toBe(false);

    // Recursive delete non-empty folder
    expect((await sftpService.deletePath(tabId, newDirRemote, true)).ok).toBe(true);
    expect(fs.existsSync(path.join(serverRoot, 'uploads'))).toBe(false);

    // --- Real Remote Monitoring Test on the SAME SSH connection ---
    monitorService.start(tabId, 1000);
    await waitFor(
      () => metricsReceived.filter((m) => m.tabId === tabId).length >= 2,
      10000,
    );
    monitorService.stop(tabId);

    const samples = metricsReceived.filter((m) => m.tabId === tabId);
    const latest = samples[samples.length - 1];
    expect(latest.supported).toBe(true);
    expect(latest.hostname).toBeTruthy();
    expect(latest.memTotalBytes).toBeGreaterThan(0);
    expect(latest.memUsedPercent).toBeGreaterThanOrEqual(0);
    expect(latest.memUsedPercent).toBeLessThanOrEqual(100);
    expect(latest.cpuPercent).toBeGreaterThanOrEqual(0);
    expect(latest.cpuPercent).toBeLessThanOrEqual(100);
    expect(latest.rootDisk?.mount).toBe('/');
    expect(latest.rootDisk?.totalBytes).toBeGreaterThan(0);
    expect(latest.uptimeSeconds).toBeGreaterThan(0);
    expect(latest.rttMs).toBeGreaterThanOrEqual(1);
    expect(latest.netRxBytesPerSec).toBeGreaterThanOrEqual(0);
    expect(latest.netTxBytesPerSec).toBeGreaterThanOrEqual(0);

    await sshManager.disconnect(tabId);
    expect(sshManager.isConnected(tabId)).toBe(false);
  });

  it('detects SSH host key change and allows explicit user acceptance', async () => {
    const serverWithNewKey = await startTestSshServer({
      hostPrivateKey: hostKey2,
      allowedPublicKeys: [],
      rootDir: serverRoot,
    });

    try {
      // Seed known host with a different fingerprint for this port
      sessionStore.verifyOrRecordHostKey('127.0.0.1', serverWithNewKey.port, 'SHA256:stale-old-key');

      const rejected = await sshManager.connect({
        tabId: 'hostkey-tab',
        host: '127.0.0.1',
        port: serverWithNewKey.port,
        username: 'testuser',
        authType: 'password',
        password: 's3cr3t!',
        cols: 80,
        rows: 24,
      });
      expect(rejected.ok).toBe(false);
      expect(rejected.code).toBe('HOST_KEY_MISMATCH');
      expect(rejected.hostKeyMismatch?.expectedFingerprint).toBe('SHA256:stale-old-key');

      const accepted = await sshManager.connect({
        tabId: 'hostkey-tab',
        host: '127.0.0.1',
        port: serverWithNewKey.port,
        username: 'testuser',
        authType: 'password',
        password: 's3cr3t!',
        cols: 80,
        rows: 24,
        acceptChangedHostKey: true,
      });
      expect(accepted.ok).toBe(true);
      await sshManager.disconnect('hostkey-tab');
    } finally {
      await serverWithNewKey.close();
    }
  });

  it('connects through a real 2-hop SSH Gateway (Jump Host) chain with PTY, SFTP, and Remote Monitoring', async () => {
    const bastion1 = await startTestSshServer({
      hostPrivateKey: hostKey1,
      allowedPublicKeys: [],
      rootDir: serverRoot,
    });
    const bastion2 = await startTestSshServer({
      hostPrivateKey: hostKey1,
      allowedPublicKeys: [],
      rootDir: serverRoot,
    });

    try {
      // 1. Missing jump host password should identify hopIndex 0 cleanly
      const missingJumpAuth = await sshManager.connect({
        tabId: 'jump-auth-check',
        host: '127.0.0.1',
        port: server.port,
        username: 'testuser',
        authType: 'password',
        password: 's3cr3t!',
        jumpHosts: [
          {
            label: 'Bastion-1',
            host: '127.0.0.1',
            port: bastion1.port,
            username: 'testuser',
            authType: 'password',
            saveSecret: false,
          },
        ],
        cols: 80,
        rows: 24,
      });
      expect(missingJumpAuth.ok).toBe(false);
      expect(missingJumpAuth.code).toBe('AUTH_REQUIRED');
      expect(missingJumpAuth.authTarget?.isJumpHost).toBe(true);
      expect(missingJumpAuth.authTarget?.hopIndex).toBe(0);

      // 2. Save bastion1 as a reusable session, and configure a 2-hop target session:
      //    Client -> bastion1 (linked session) -> bastion2 (manual jump) -> target server
      const savedBastion1 = sessionStore.saveSession({
        name: 'Bastion 1',
        group: 'Jump',
        host: '127.0.0.1',
        port: bastion1.port,
        username: 'testuser',
        authType: 'password',
        saveSecret: true,
        password: 's3cr3t!',
      });

      const savedTarget = sessionStore.saveSession({
        name: 'Inner Private Server',
        group: 'Private',
        host: '127.0.0.1',
        port: server.port,
        username: 'testuser',
        authType: 'password',
        saveSecret: true,
        password: 's3cr3t!',
        jumpHosts: [
          {
            sessionId: savedBastion1.id,
            host: savedBastion1.host,
            port: savedBastion1.port,
            username: savedBastion1.username,
            authType: 'password',
            saveSecret: true,
          },
          {
            label: 'Bastion 2',
            host: '127.0.0.1',
            port: bastion2.port,
            username: 'testuser',
            authType: 'password',
            saveSecret: true,
            password: 's3cr3t!',
          },
        ],
      });

      const tabId = 'two-hop-tab';
      const conn = await sshManager.connect({
        tabId,
        sessionId: savedTarget.id,
        host: savedTarget.host,
        port: savedTarget.port,
        username: savedTarget.username,
        authType: savedTarget.authType,
        cols: 100,
        rows: 30,
      });
      expect(conn).toEqual({ ok: true });
      expect(sshManager.isConnected(tabId)).toBe(true);

      // PTY works through 2 jump hosts
      sshManager.write(tabId, 'via-two-jumps\n');
      await waitFor(() =>
        dataEvents.some((e) => e.tabId === tabId && e.data.includes('ECHO:via-two-jumps')),
      );

      // SFTP works through 2 jump hosts (list, createFile, delete)
      const list = await sftpService.listDir(tabId, '~');
      expect(list.ok).toBe(true);
      expect(list.entries.some((e) => e.name === 'hello.txt')).toBe(true);

      const createdFileRemote = path.posix.join(server.virtualHome, 'jump-created.txt');
      const createdFileLocal = path.join(serverRoot, 'jump-created.txt');
      expect((await sftpService.createFile(tabId, createdFileRemote)).ok).toBe(true);
      expect(fs.existsSync(createdFileLocal)).toBe(true);
      expect((await sftpService.deletePath(tabId, createdFileRemote, false)).ok).toBe(true);

      // Remote monitoring works through 2 jump hosts
      monitorService.start(tabId, 1000);
      await waitFor(() => metricsReceived.some((m) => m.tabId === tabId && m.supported), 10000);
      monitorService.stop(tabId);

      await sshManager.disconnect(tabId);
      expect(sshManager.isConnected(tabId)).toBe(false);
    } finally {
      await bastion1.close();
      await bastion2.close();
    }
  });
});
