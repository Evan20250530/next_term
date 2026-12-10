import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { Duplex } from 'node:stream';
import { Client, type ClientChannel, type ConnectConfig, type SFTPWrapper } from 'ssh2';
import type {
  AuthPromptTarget,
  AuthType,
  ConnectRequest,
  ConnectResult,
  ConnectionStatus,
  HostKeyMismatchInfo,
  JumpHostInput,
  SshDataEvent,
  SshStatusEvent,
} from '../shared/types';
import type { SessionStore } from './session-store';

interface ActiveConnection {
  tabId: string;
  /** All clients along the route: [jump0, jump1, ..., targetClient] */
  chainClients: Client[];
  client: Client | null;
  shell: ClientChannel | null;
  sftp: SFTPWrapper | null;
  sftpPromise: Promise<SFTPWrapper> | null;
  status: ConnectionStatus;
  closedByUser: boolean;
}

interface ResolvedHop {
  hopIndex: number; // 0..N-1 for jumps, -1 for final target
  isJumpHost: boolean;
  label: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
  privateKeyBuffer?: Buffer;
}

export interface SshManagerCallbacks {
  onData: (event: SshDataEvent) => void;
  onStatus: (event: SshStatusEvent) => void;
}

function isEncryptedPrivateKey(keyText: string): boolean {
  if (keyText.includes('ENCRYPTED')) return true;
  if (keyText.includes('BEGIN OPENSSH PRIVATE KEY')) {
    const b64 = keyText
      .replace(/-----BEGIN OPENSSH PRIVATE KEY-----/g, '')
      .replace(/-----END OPENSSH PRIVATE KEY-----/g, '')
      .replace(/\s+/g, '');
    try {
      const raw = Buffer.from(b64, 'base64');
      const magic = 'openssh-key-v1\0';
      if (raw.length > magic.length + 4 && raw.subarray(0, magic.length).toString('ascii') === magic) {
        const cipherLen = raw.readUInt32BE(magic.length);
        const cipherStart = magic.length + 4;
        if (cipherStart + cipherLen <= raw.length) {
          const cipherName = raw.subarray(cipherStart, cipherStart + cipherLen).toString('ascii');
          return cipherName !== 'none';
        }
      }
    } catch {
      // Fall through
    }
  }
  return false;
}

export class SshManager {
  private readonly connections = new Map<string, ActiveConnection>();
  private readonly sessionStore: SessionStore;
  private readonly callbacks: SshManagerCallbacks;

  constructor(sessionStore: SessionStore, callbacks: SshManagerCallbacks) {
    this.sessionStore = sessionStore;
    this.callbacks = callbacks;
  }

  private emitStatus(
    tabId: string,
    status: ConnectionStatus,
    message?: string,
    hostKeyMismatch?: HostKeyMismatchInfo,
  ): void {
    const conn = this.connections.get(tabId);
    if (conn) conn.status = status;
    this.callbacks.onStatus({ tabId, status, message, hostKeyMismatch });
  }

  private emitTermNotice(tabId: string, text: string, colorCode = '90'): void {
    this.callbacks.onData({ tabId, data: `\x1b[${colorCode}m[NextTerm] ${text}\x1b[0m\r\n` });
  }

  isConnected(tabId: string): boolean {
    const conn = this.connections.get(tabId);
    return Boolean(conn && conn.client && conn.status === 'connected');
  }

  private closeChain(clients: Client[]): void {
    for (let i = clients.length - 1; i >= 0; i--) {
      try {
        clients[i].end();
      } catch {
        // ignore
      }
    }
  }

  private resolveHopInputs(req: ConnectRequest): JumpHostInput[] {
    if (req.jumpHosts !== undefined) {
      return req.jumpHosts;
    }
    if (req.sessionId) {
      const sess = this.sessionStore.getSession(req.sessionId);
      if (sess && sess.jumpHosts.length > 0) {
        return sess.jumpHosts.map((j) => ({
          id: j.id,
          sessionId: j.sessionId,
          label: j.label,
          host: j.host,
          port: j.port,
          username: j.username,
          authType: j.authType,
          saveSecret: j.saveSecret,
          privateKeyPath: j.privateKeyPath,
        }));
      }
    }
    return [];
  }

  private async prepareHops(req: ConnectRequest): Promise<{ ok: true; hops: ResolvedHop[] } | { ok: false; result: ConnectResult }> {
    const jumpInputs = this.resolveHopInputs(req);
    const hops: ResolvedHop[] = [];

    for (let i = 0; i < jumpInputs.length; i++) {
      const j = jumpInputs[i];
      const linked = j.sessionId ? this.sessionStore.getSession(j.sessionId) : null;
      const host = (linked?.host ?? j.host).trim();
      const port = linked?.port ?? j.port ?? 22;
      const username = (linked?.username ?? j.username).trim();
      const authType = linked?.authType ?? j.authType;
      const privateKeyPath = linked?.privateKeyPath ?? j.privateKeyPath;

      const savedCreds = this.sessionStore.getJumpHostCredentials(req.sessionId, j.id, j.sessionId);
      const password = j.password !== undefined ? j.password : savedCreds.password;
      const passphrase = j.passphrase !== undefined ? j.passphrase : savedCreds.passphrase;
      const label = `跳板机 ${i + 1}${j.label || linked?.name ? ` (${j.label || linked?.name})` : ''}`;

      const hop: ResolvedHop = {
        hopIndex: i,
        isJumpHost: true,
        label,
        host,
        port,
        username,
        authType,
        password,
        privateKeyPath,
        passphrase,
      };
      const check = await this.validateAndLoadHopKey(hop);
      if (!check.ok) return { ok: false, result: check.result };
      hops.push(hop);
    }

    const savedTargetCreds = req.sessionId ? this.sessionStore.getCredentials(req.sessionId) : {};
    const targetHop: ResolvedHop = {
      hopIndex: -1,
      isJumpHost: false,
      label: '目标服务器',
      host: req.host.trim(),
      port: req.port || 22,
      username: req.username.trim(),
      authType: req.authType,
      password: req.password !== undefined ? req.password : savedTargetCreds.password,
      privateKeyPath: req.privateKeyPath,
      passphrase: req.passphrase !== undefined ? req.passphrase : savedTargetCreds.passphrase,
    };
    const targetCheck = await this.validateAndLoadHopKey(targetHop);
    if (!targetCheck.ok) return { ok: false, result: targetCheck.result };
    hops.push(targetHop);

    return { ok: true, hops };
  }

  private async validateAndLoadHopKey(
    hop: ResolvedHop,
  ): Promise<{ ok: true } | { ok: false; result: ConnectResult }> {
    const authTarget: AuthPromptTarget = {
      hopIndex: hop.hopIndex,
      isJumpHost: hop.isJumpHost,
      label: hop.label,
      host: hop.host,
      port: hop.port,
      username: hop.username,
      authType: hop.authType,
    };

    if (hop.authType === 'password') {
      if (hop.password === undefined || hop.password === '') {
        return {
          ok: false,
          result: {
            ok: false,
            code: 'AUTH_REQUIRED',
            error: `需要输入 ${hop.label} (${hop.username}@${hop.host}) 的登录密码`,
            authTarget,
          },
        };
      }
      return { ok: true };
    }

    if (!hop.privateKeyPath) {
      return {
        ok: false,
        result: {
          ok: false,
          code: 'CONNECTION_FAILED',
          error: `${hop.label} 缺少私钥文件路径`,
        },
      };
    }

    try {
      hop.privateKeyBuffer = await fs.readFile(hop.privateKeyPath);
    } catch (err) {
      return {
        ok: false,
        result: {
          ok: false,
          code: 'CONNECTION_FAILED',
          error: `无法读取 ${hop.label} 的私钥文件: ${err instanceof Error ? err.message : String(err)}`,
        },
      };
    }

    if (isEncryptedPrivateKey(hop.privateKeyBuffer.toString('utf8')) && !hop.passphrase) {
      return {
        ok: false,
        result: {
          ok: false,
          code: 'AUTH_REQUIRED',
          error: `需要输入 ${hop.label} 的私钥 Passphrase`,
          authTarget,
        },
      };
    }

    return { ok: true };
  }

  private connectSingleHop(
    hop: ResolvedHop,
    keepaliveInterval: number,
    acceptedHostKeyIds: Set<string>,
    acceptAllHostKeys: boolean,
    sock?: Duplex,
  ): Promise<{ ok: true; client: Client } | { ok: false; result: ConnectResult }> {
    const client = new Client();
    let hostKeyMismatch: HostKeyMismatchInfo | undefined;

    const authTarget: AuthPromptTarget = {
      hopIndex: hop.hopIndex,
      isJumpHost: hop.isJumpHost,
      label: hop.label,
      host: hop.host,
      port: hop.port,
      username: hop.username,
      authType: hop.authType,
    };

    return new Promise((resolve) => {
      let settled = false;
      const finish = (outcome: { ok: true; client: Client } | { ok: false; result: ConnectResult }) => {
        if (settled) return;
        settled = true;
        resolve(outcome);
      };

      client.on('keyboard-interactive', (_name, _instructions, _lang, prompts, cb) => {
        cb(prompts.map(() => hop.password ?? ''));
      });

      client.on('ready', () => {
        finish({ ok: true, client });
      });

      client.on('error', (err) => {
        if (settled) return;
        if (hostKeyMismatch) {
          finish({
            ok: false,
            result: {
              ok: false,
              code: 'HOST_KEY_MISMATCH',
              error: `${hop.label} (${hop.host}:${hop.port}) 的主机指纹已变更`,
              hostKeyMismatch,
            },
          });
          return;
        }
        const msg = err.message || 'SSH connection error';
        const lower = msg.toLowerCase();
        const isAuthError =
          lower.includes('authentication') ||
          lower.includes('passphrase') ||
          lower.includes('encrypted private key') ||
          lower.includes('decrypt');
        finish({
          ok: false,
          result: {
            ok: false,
            code: isAuthError ? 'AUTH_REQUIRED' : 'CONNECTION_FAILED',
            error: hop.isJumpHost ? `${hop.label} 连接失败: ${msg}` : msg,
            authTarget: isAuthError ? authTarget : undefined,
          },
        });
      });

      client.on('close', () => {
        if (settled) return;
        finish({
          ok: false,
          result: {
            ok: false,
            code: hostKeyMismatch ? 'HOST_KEY_MISMATCH' : 'CONNECTION_FAILED',
            error: hostKeyMismatch
              ? `${hop.label} (${hop.host}:${hop.port}) 的主机指纹已变更`
              : `${hop.label} 在建立连接前已关闭`,
            hostKeyMismatch,
          },
        });
      });

      const hostKeyId = `[${hop.host.toLowerCase()}]:${hop.port}`;
      const config: ConnectConfig = {
        username: hop.username,
        readyTimeout: 15000,
        keepaliveInterval,
        keepaliveCountMax: 3,
        tryKeyboard: hop.authType === 'password',
        hostVerifier: (key: Buffer) => {
          const fp = `SHA256:${crypto.createHash('sha256').update(key).digest('base64')}`;
          const allowChanged = acceptAllHostKeys || acceptedHostKeyIds.has(hostKeyId);
          const check = this.sessionStore.verifyOrRecordHostKey(hop.host, hop.port, fp, allowChanged);
          if (!check.ok && check.mismatch) {
            hostKeyMismatch = { ...check.mismatch, hopLabel: hop.label };
            return false;
          }
          return true;
        },
      };

      if (sock) {
        config.sock = sock;
      } else {
        config.host = hop.host;
        config.port = hop.port;
      }

      if (hop.authType === 'password') {
        config.password = hop.password;
      } else {
        config.privateKey = hop.privateKeyBuffer;
        if (hop.passphrase) config.passphrase = hop.passphrase;
      }

      try {
        client.connect(config);
      } catch (syncErr) {
        const msg = syncErr instanceof Error ? syncErr.message : String(syncErr);
        const lower = msg.toLowerCase();
        const isAuth = lower.includes('passphrase') || lower.includes('decrypt');
        finish({
          ok: false,
          result: {
            ok: false,
            code: isAuth ? 'AUTH_REQUIRED' : 'CONNECTION_FAILED',
            error: hop.isJumpHost ? `${hop.label} 连接失败: ${msg}` : msg,
            authTarget: isAuth ? authTarget : undefined,
          },
        });
      }
    });
  }

  private forwardTunnel(
    jumpClient: Client,
    nextHost: string,
    nextPort: number,
  ): Promise<ClientChannel> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`通过跳板机转发到 ${nextHost}:${nextPort} 超时`));
      }, 15000);

      jumpClient.forwardOut('127.0.0.1', 0, nextHost, nextPort, (err, stream) => {
        clearTimeout(timer);
        if (err || !stream) {
          reject(err ?? new Error(`无法经由跳板机转发到 ${nextHost}:${nextPort}`));
          return;
        }
        resolve(stream);
      });
    });
  }

  async connect(req: ConnectRequest): Promise<ConnectResult> {
    await this.disconnect(req.tabId);

    const prepared = await this.prepareHops(req);
    if (!prepared.ok) {
      return prepared.result;
    }

    const hops = prepared.hops;
    const jumpCount = hops.length - 1;
    const keepaliveInterval = req.keepaliveInterval ?? 15000;
    const acceptedHostKeyIds = new Set((req.acceptChangedHostKeyHosts ?? []).map((h) => h.toLowerCase()));
    const acceptAllHostKeys = Boolean(req.acceptChangedHostKey);

    const entry: ActiveConnection = {
      tabId: req.tabId,
      chainClients: [],
      client: null,
      shell: null,
      sftp: null,
      sftpPromise: null,
      status: 'connecting',
      closedByUser: false,
    };
    this.connections.set(req.tabId, entry);

    const isStale = () => entry.closedByUser || this.connections.get(req.tabId) !== entry;

    let currentSock: Duplex | undefined;

    for (let i = 0; i < hops.length; i++) {
      const hop = hops[i];
      const statusMsg = hop.isJumpHost
        ? `正在连接${hop.label}: ${hop.username}@${hop.host}:${hop.port}...`
        : jumpCount > 0
          ? `正在经由跳板机连接 ${hop.username}@${hop.host}:${hop.port}...`
          : `正在连接 ${hop.username}@${hop.host}:${hop.port}...`;

      this.emitStatus(req.tabId, 'connecting', statusMsg);
      if (jumpCount > 0) {
        this.emitTermNotice(req.tabId, statusMsg);
      }

      const outcome = await this.connectSingleHop(
        hop,
        keepaliveInterval,
        acceptedHostKeyIds,
        acceptAllHostKeys,
        currentSock,
      );

      if (isStale()) {
        if (outcome.ok) outcome.client.end();
        this.closeChain(entry.chainClients);
        return { ok: false, code: 'CONNECTION_FAILED', error: 'Connection cancelled' };
      }

      if (!outcome.ok) {
        this.closeChain(entry.chainClients);
        this.connections.delete(req.tabId);
        if (outcome.result.code !== 'AUTH_REQUIRED') {
          this.emitStatus(
            req.tabId,
            'error',
            outcome.result.error,
            outcome.result.hostKeyMismatch,
          );
          this.emitTermNotice(req.tabId, `连接失败: ${outcome.result.error}`, '31');
        }
        return outcome.result;
      }

      const hopClient = outcome.client;
      entry.chainClients.push(hopClient);

      // Attach post-handshake safety handlers to every hop client
      hopClient.on('error', (err) => {
        if (this.connections.get(req.tabId) === entry && !entry.closedByUser) {
          this.emitStatus(req.tabId, 'error', `${hop.label} 连接异常: ${err.message}`);
          this.closeChain(entry.chainClients);
          this.connections.delete(req.tabId);
        }
      });

      hopClient.on('close', () => {
        if (this.connections.get(req.tabId) === entry && !entry.closedByUser) {
          if (entry.status === 'connected') {
            this.emitStatus(
              req.tabId,
              'disconnected',
              hop.isJumpHost ? `${hop.label} 隧道已断开` : '服务器连接已关闭',
            );
            this.emitTermNotice(
              req.tabId,
              hop.isJumpHost ? `${hop.label} 隧道已断开` : '连接已断开',
              '33',
            );
          }
          this.closeChain(entry.chainClients);
          this.connections.delete(req.tabId);
        }
      });

      // If this is a jump host, open forwarded TCP channel to the next hop
      if (i < hops.length - 1) {
        const nextHop = hops[i + 1];
        try {
          currentSock = await this.forwardTunnel(hopClient, nextHop.host, nextHop.port);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.closeChain(entry.chainClients);
          this.connections.delete(req.tabId);
          this.emitStatus(req.tabId, 'error', msg);
          this.emitTermNotice(req.tabId, `隧道转发失败: ${msg}`, '31');
          return { ok: false, code: 'CONNECTION_FAILED', error: msg };
        }
        if (isStale()) {
          currentSock.destroy();
          this.closeChain(entry.chainClients);
          return { ok: false, code: 'CONNECTION_FAILED', error: 'Connection cancelled' };
        }
      }
    }

    const targetClient = entry.chainClients[entry.chainClients.length - 1];
    entry.client = targetClient;

    // Open interactive PTY shell on final target client
    const cols = Math.max(20, Math.floor(req.cols || 80));
    const rows = Math.max(5, Math.floor(req.rows || 24));

    return new Promise<ConnectResult>((resolve) => {
      targetClient.shell({ term: 'xterm-256color', cols, rows }, (err, stream) => {
        if (isStale()) {
          try {
            stream?.close();
          } catch {
            // ignore
          }
          this.closeChain(entry.chainClients);
          resolve({ ok: false, code: 'CONNECTION_FAILED', error: 'Connection cancelled' });
          return;
        }

        if (err || !stream) {
          const msg = `无法打开远端终端 Shell: ${err?.message ?? 'unknown error'}`;
          this.emitStatus(req.tabId, 'error', msg);
          this.closeChain(entry.chainClients);
          this.connections.delete(req.tabId);
          resolve({ ok: false, code: 'CONNECTION_FAILED', error: msg });
          return;
        }

        entry.shell = stream;
        entry.status = 'connected';
        if (req.sessionId) {
          this.sessionStore.touchLastConnected(req.sessionId);
        }
        if (jumpCount > 0) {
          const route = hops.map((h) => `${h.host}:${h.port}`).join(' → ');
          this.emitTermNotice(req.tabId, `已建立跳板链路: ${route}`, '32');
        }
        this.emitStatus(req.tabId, 'connected');

        stream.on('data', (chunk: Buffer) => {
          this.callbacks.onData({ tabId: req.tabId, data: chunk.toString('utf8') });
        });

        stream.stderr?.on('data', (chunk: Buffer) => {
          this.callbacks.onData({ tabId: req.tabId, data: chunk.toString('utf8') });
        });

        stream.on('close', () => {
          if (this.connections.get(req.tabId) === entry) {
            entry.shell = null;
            if (!entry.closedByUser && entry.status !== 'disconnected') {
              this.emitStatus(req.tabId, 'disconnected', '远端 Shell 会话已退出');
              this.emitTermNotice(req.tabId, '远端 Shell 会话已退出', '33');
            }
            this.closeChain(entry.chainClients);
            this.connections.delete(req.tabId);
          }
        });

        stream.on('error', (streamErr: Error) => {
          if (this.connections.get(req.tabId) === entry && !entry.closedByUser) {
            this.emitStatus(req.tabId, 'error', streamErr.message);
          }
        });

        resolve({ ok: true });
      });
    });
  }

  write(tabId: string, data: string): void {
    const conn = this.connections.get(tabId);
    if (!conn || !conn.shell || conn.status !== 'connected') return;
    try {
      conn.shell.write(data);
    } catch {
      // Ignore write errors on closing streams
    }
  }

  resize(tabId: string, cols: number, rows: number): void {
    const conn = this.connections.get(tabId);
    if (!conn || !conn.shell || conn.status !== 'connected') return;
    const safeCols = Math.max(10, Math.floor(cols));
    const safeRows = Math.max(4, Math.floor(rows));
    try {
      conn.shell.setWindow(safeRows, safeCols, 0, 0);
    } catch {
      // ignore
    }
  }

  async getSftp(tabId: string): Promise<SFTPWrapper> {
    const conn = this.connections.get(tabId);
    if (!conn || !conn.client || conn.status !== 'connected') {
      throw new Error('SSH session is not connected');
    }
    if (conn.sftp) return conn.sftp;
    if (conn.sftpPromise) return conn.sftpPromise;

    const targetClient = conn.client;
    conn.sftpPromise = new Promise<SFTPWrapper>((resolve, reject) => {
      targetClient.sftp((err, sftp) => {
        if (err || !sftp) {
          conn.sftpPromise = null;
          reject(err ?? new Error('Failed to start SFTP subsystem'));
          return;
        }
        conn.sftp = sftp;
        sftp.on('close', () => {
          conn.sftp = null;
          conn.sftpPromise = null;
        });
        sftp.on('error', () => {
          conn.sftp = null;
          conn.sftpPromise = null;
        });
        resolve(sftp);
      });
    });

    return conn.sftpPromise;
  }

  exec(tabId: string, command: string, timeoutMs = 8000): Promise<string> {
    const conn = this.connections.get(tabId);
    if (!conn || !conn.client || conn.status !== 'connected') {
      return Promise.reject(new Error('SSH session is not connected'));
    }

    const targetClient = conn.client;
    return new Promise<string>((resolve, reject) => {
      let settled = false;
      let channelRef: ClientChannel | null = null;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          channelRef?.close();
          channelRef?.destroy();
        } catch {
          // ignore
        }
        reject(new Error('Remote command timed out'));
      }, timeoutMs);

      const done = (err: Error | null, output?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve(output ?? '');
      };

      targetClient.exec(command, (err, channel) => {
        if (err || !channel) {
          done(err ?? new Error('Failed to open exec channel'));
          return;
        }
        channelRef = channel;
        const chunks: Buffer[] = [];
        channel.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
        });
        channel.stderr?.on('data', () => {
          // drain stderr
        });
        channel.on('error', (chErr: Error) => {
          done(chErr);
        });
        channel.on('close', () => {
          done(null, Buffer.concat(chunks).toString('utf8'));
        });
      });
    });
  }

  async disconnect(tabId: string): Promise<void> {
    const conn = this.connections.get(tabId);
    if (!conn) return;
    conn.closedByUser = true;
    this.connections.delete(tabId);

    try {
      conn.sftp?.end();
    } catch {
      // ignore
    }
    try {
      conn.shell?.close();
    } catch {
      // ignore
    }
    this.closeChain(conn.chainClients);
    this.callbacks.onStatus({ tabId, status: 'disconnected', message: '已断开连接' });
  }

  async disconnectAll(): Promise<void> {
    const ids = Array.from(this.connections.keys());
    await Promise.all(ids.map((id) => this.disconnect(id)));
  }
}
