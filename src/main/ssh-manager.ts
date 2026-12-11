import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { Client, type ClientChannel, type ConnectConfig, type SFTPWrapper } from 'ssh2';
import type {
  AuthPromptTarget,
  AuthType,
  ConnectRequest,
  ConnectResult,
  ConnectionStatus,
  HostKeyMismatchInfo,
  JumpHostInput,
  ProxyConfig,
  SshDataEvent,
  SshStatusEvent,
  TestConnectionResult,
} from '../shared/types';
import { openProxySocket } from './proxy-tunnel';
import type { SessionStore } from './session-store';

interface ActiveConnection {
  tabId: string;
  lastReq: ConnectRequest;
  /** Optional local SOCKS5/HTTP proxy socket backing the first hop */
  proxySocket: net.Socket | null;
  /** All clients along the route: [jump0, jump1, ..., targetClient] */
  chainClients: Client[];
  client: Client | null;
  shell: ClientChannel | null;
  sftp: SFTPWrapper | null;
  sftpPromise: Promise<SFTPWrapper> | null;
  status: ConnectionStatus;
  wasConnected: boolean;
  shellExitedNormally: boolean;
  closedByUser: boolean;
}

interface ReconnectState {
  req: ConnectRequest;
  attempt: number;
  maxAttempts: number;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: boolean;
  cancelled: boolean;
  lastReason: string;
}

export interface SshManagerOptions {
  reconnectDelaysMs?: number[];
}

const DEFAULT_RECONNECT_DELAYS_MS = [1000, 2000, 3000, 5000, 5000, 8000, 10000, 10000, 10000, 10000];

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

function expandHomePath(filePath: string): string {
  const trimmed = filePath.trim();
  if (trimmed === '~') return os.homedir();
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return trimmed;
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
  private readonly reconnectStates = new Map<string, ReconnectState>();
  private readonly sessionStore: SessionStore;
  private readonly callbacks: SshManagerCallbacks;
  private readonly reconnectDelaysMs: number[];

  constructor(
    sessionStore: SessionStore,
    callbacks: SshManagerCallbacks,
    options?: SshManagerOptions,
  ) {
    this.sessionStore = sessionStore;
    this.callbacks = callbacks;
    this.reconnectDelaysMs =
      options?.reconnectDelaysMs && options.reconnectDelaysMs.length > 0
        ? options.reconnectDelaysMs
        : DEFAULT_RECONNECT_DELAYS_MS;
  }

  private emitStatus(
    tabId: string,
    status: ConnectionStatus,
    message?: string,
    hostKeyMismatch?: HostKeyMismatchInfo,
    reconnectMeta?: {
      reconnectAttempt?: number;
      reconnectMaxAttempts?: number;
      reconnectNextAt?: number;
    },
  ): void {
    const conn = this.connections.get(tabId);
    if (conn) conn.status = status;
    this.callbacks.onStatus({
      tabId,
      status,
      message,
      hostKeyMismatch,
      ...reconnectMeta,
    });
  }

  private clearReconnectState(tabId: string): void {
    const state = this.reconnectStates.get(tabId);
    if (!state) return;
    state.cancelled = true;
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    this.reconnectStates.delete(tabId);
  }

  cancelReconnect(tabId: string): void {
    const hadState = this.reconnectStates.has(tabId);
    this.clearReconnectState(tabId);
    const active = this.connections.get(tabId);
    if (active && active.status !== 'connected') {
      active.closedByUser = true;
      this.connections.delete(tabId);
      this.closeChain(active.chainClients, active.proxySocket);
    }
    if (hadState || (active && active.status !== 'connected')) {
      this.emitTermNotice(tabId, '已取消自动重连', '33');
      this.callbacks.onStatus({
        tabId,
        status: 'disconnected',
        message: '已取消自动重连',
      });
    }
  }

  retryReconnectNow(tabId?: string): void {
    if (tabId) {
      const state = this.reconnectStates.get(tabId);
      if (!state || state.cancelled || state.inFlight) return;
      if (state.timer) {
        clearTimeout(state.timer);
        state.timer = null;
      }
      void this.executeReconnectAttempt(tabId, state);
      return;
    }

    for (const [id, state] of this.reconnectStates.entries()) {
      if (state.cancelled || state.inFlight) continue;
      if (state.timer) {
        clearTimeout(state.timer);
        state.timer = null;
      }
      void this.executeReconnectAttempt(id, state);
    }
  }

  private handleUnexpectedDrop(entry: ActiveConnection, reason: string, isError: boolean): void {
    if (this.connections.get(entry.tabId) !== entry || entry.closedByUser) return;
    entry.shell = null;
    this.connections.delete(entry.tabId);
    this.closeChain(entry.chainClients, entry.proxySocket);

    const autoReconnectEnabled = this.sessionStore.getSettings().autoReconnect !== false;
    if (autoReconnectEnabled && entry.wasConnected && !entry.shellExitedNormally) {
      this.startAutoReconnect(entry.tabId, entry.lastReq, reason);
      return;
    }

    if (entry.shellExitedNormally) {
      this.callbacks.onStatus({
        tabId: entry.tabId,
        status: 'disconnected',
        message: '远端 Shell 会话已退出',
      });
      this.emitTermNotice(entry.tabId, '远端 Shell 会话已退出', '33');
      return;
    }

    this.callbacks.onStatus({
      tabId: entry.tabId,
      status: isError ? 'error' : 'disconnected',
      message: reason,
    });
    this.emitTermNotice(entry.tabId, reason, isError ? '31' : '33');
  }

  private startAutoReconnect(tabId: string, req: ConnectRequest, reason: string): void {
    this.clearReconnectState(tabId);
    const state: ReconnectState = {
      req: { ...req },
      attempt: 0,
      maxAttempts: this.reconnectDelaysMs.length,
      timer: null,
      inFlight: false,
      cancelled: false,
      lastReason: reason,
    };
    this.reconnectStates.set(tabId, state);
    this.scheduleNextAttempt(tabId, state, reason);
  }

  private scheduleNextAttempt(tabId: string, state: ReconnectState, reason: string): void {
    if (state.cancelled || this.reconnectStates.get(tabId) !== state) return;

    if (state.attempt >= state.maxAttempts) {
      this.reconnectStates.delete(tabId);
      const finalMsg = `自动重连失败（已尝试 ${state.maxAttempts} 次）: ${reason}`;
      this.emitTermNotice(tabId, finalMsg, '31');
      this.callbacks.onStatus({
        tabId,
        status: 'disconnected',
        message: finalMsg,
      });
      return;
    }

    const delayMs = this.reconnectDelaysMs[state.attempt] ?? 10000;
    const nextAttemptNum = state.attempt + 1;
    const nextAt = Date.now() + delayMs;
    const secText = delayMs >= 1000 ? `${Math.round(delayMs / 1000)} 秒` : `${delayMs}ms`;

    this.callbacks.onStatus({
      tabId,
      status: 'reconnecting',
      message: `网络中断 (${reason})，${secText}后自动重连 (${nextAttemptNum}/${state.maxAttempts})`,
      reconnectAttempt: nextAttemptNum,
      reconnectMaxAttempts: state.maxAttempts,
      reconnectNextAt: nextAt,
    });
    this.emitTermNotice(
      tabId,
      nextAttemptNum === 1
        ? `检测到网络断开 (${reason})，${secText}后自动重连 (${nextAttemptNum}/${state.maxAttempts})...`
        : `重连未成功 (${reason})，${secText}后进行第 ${nextAttemptNum}/${state.maxAttempts} 次重试...`,
      '33',
    );

    state.timer = setTimeout(() => {
      state.timer = null;
      void this.executeReconnectAttempt(tabId, state);
    }, delayMs);
  }

  private buildRefreshedReconnectReq(baseReq: ConnectRequest): ConnectRequest {
    const saved = baseReq.sessionId ? this.sessionStore.getSession(baseReq.sessionId) : null;
    if (!saved) return { ...baseReq };
    return {
      ...baseReq,
      host: saved.host,
      port: saved.port,
      username: saved.username,
      authType: saved.authType,
      privateKeyPath: saved.privateKeyPath,
      keepaliveInterval: saved.keepaliveInterval,
      jumpHostsEnabled: saved.jumpHostsEnabled,
      proxyMode: saved.proxyMode,
      proxy: saved.proxy,
    };
  }

  private async executeReconnectAttempt(tabId: string, state: ReconnectState): Promise<void> {
    if (state.cancelled || state.inFlight || this.reconnectStates.get(tabId) !== state) return;
    state.inFlight = true;
    state.attempt += 1;
    const attemptNum = state.attempt;

    this.callbacks.onStatus({
      tabId,
      status: 'reconnecting',
      message: `正在尝试自动重连 (${attemptNum}/${state.maxAttempts})...`,
      reconnectAttempt: attemptNum,
      reconnectMaxAttempts: state.maxAttempts,
    });

    const effectiveReq = this.buildRefreshedReconnectReq(state.req);
    const res = await this.connectInternal(effectiveReq, {
      isAutoReconnect: true,
      reconnectAttempt: attemptNum,
      reconnectMaxAttempts: state.maxAttempts,
    });
    state.inFlight = false;

    if (state.cancelled || this.reconnectStates.get(tabId) !== state) {
      if (res.ok) {
        await this.disconnect(tabId);
      }
      return;
    }

    if (res.ok) {
      this.reconnectStates.delete(tabId);
      this.emitTermNotice(tabId, `自动重连成功（第 ${attemptNum} 次尝试），会话已恢复`, '32');
      return;
    }

    if (res.code === 'AUTH_REQUIRED' || res.code === 'HOST_KEY_MISMATCH') {
      this.reconnectStates.delete(tabId);
      const stopMsg = res.error || '需要人工确认认证或主机指纹';
      this.emitTermNotice(tabId, `自动重连已停止: ${stopMsg}`, '31');
      this.callbacks.onStatus({
        tabId,
        status: 'error',
        message: stopMsg,
        hostKeyMismatch: res.hostKeyMismatch,
      });
      return;
    }

    state.lastReason = res.error || '网络不可达';
    this.scheduleNextAttempt(tabId, state, state.lastReason);
  }

  private emitTermNotice(tabId: string, text: string, colorCode = '90'): void {
    this.callbacks.onData({ tabId, data: `\x1b[${colorCode}m[NextTerm] ${text}\x1b[0m\r\n` });
  }

  isConnected(tabId: string): boolean {
    const conn = this.connections.get(tabId);
    return Boolean(conn && conn.client && conn.status === 'connected');
  }

  private closeChain(clients: Client[], proxySocket?: net.Socket | null): void {
    for (let i = clients.length - 1; i >= 0; i--) {
      try {
        clients[i].end();
      } catch {
        // ignore
      }
    }
    if (proxySocket) {
      try {
        proxySocket.destroy();
      } catch {
        // ignore
      }
    }
  }

  private resolveHopInputs(req: ConnectRequest): JumpHostInput[] {
    const saved = req.sessionId ? this.sessionStore.getSession(req.sessionId) : null;
    const jumpsEnabled =
      req.jumpHostsEnabled !== undefined
        ? req.jumpHostsEnabled
        : saved?.jumpHostsEnabled ?? true;
    if (!jumpsEnabled) {
      return [];
    }
    if (req.jumpHosts !== undefined) {
      return req.jumpHosts;
    }
    if (saved && saved.jumpHosts.length > 0) {
      return saved.jumpHosts.map((j) => ({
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
    return [];
  }

  private resolveEffectiveProxy(req: ConnectRequest): ProxyConfig | null {
    const saved = req.sessionId ? this.sessionStore.getSession(req.sessionId) : null;
    const mode = req.proxyMode ?? saved?.proxyMode ?? 'global';
    if (mode === 'direct') return null;

    if (mode === 'custom') {
      const custom =
        req.proxy ?? (req.sessionId ? this.sessionStore.getSessionProxyWithSecret(req.sessionId) : undefined);
      if (custom && custom.type !== 'none' && custom.host.trim() && custom.port > 0) {
        return custom;
      }
      return null;
    }

    const globalProxy = this.sessionStore.getSettings().globalProxy;
    if (globalProxy && globalProxy.type !== 'none' && globalProxy.host.trim() && globalProxy.port > 0) {
      return globalProxy;
    }
    return null;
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

    const resolvedKeyPath = expandHomePath(hop.privateKeyPath);
    try {
      hop.privateKeyBuffer = await fs.readFile(resolvedKeyPath);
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

  private enableLowLatencySocket(client: Client, sock?: Duplex): void {
    try {
      const rawClient = client as unknown as {
        setNoDelay?: (noDelay: boolean) => void;
        _sock?: net.Socket;
      };
      rawClient.setNoDelay?.(true);
      if (rawClient._sock) {
        if (typeof rawClient._sock.setNoDelay === 'function') {
          rawClient._sock.setNoDelay(true);
        }
        if (typeof rawClient._sock.setKeepAlive === 'function') {
          rawClient._sock.setKeepAlive(true, 15000);
        }
      }
      if (sock && 'setNoDelay' in sock && typeof (sock as net.Socket).setNoDelay === 'function') {
        (sock as net.Socket).setNoDelay(true);
      }
    } catch {
      // Ignore for virtual forwarded channels that don't expose raw TCP socket options
    }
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
        this.enableLowLatencySocket(client, sock);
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
        keepaliveCountMax: 2,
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
        this.enableLowLatencySocket(client, sock);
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

  async testConnection(req: ConnectRequest): Promise<TestConnectionResult> {
    const startedAt = Date.now();
    const prepared = await this.prepareHops(req);
    if (!prepared.ok) {
      return {
        ok: false,
        code: prepared.result.code,
        error: prepared.result.error,
        hostKeyMismatch: prepared.result.hostKeyMismatch,
      };
    }

    const hops = prepared.hops;
    const effectiveProxy = this.resolveEffectiveProxy(req);
    const acceptedHostKeyIds = new Set(
      (req.acceptChangedHostKeyHosts ?? []).map((h) => h.toLowerCase()),
    );
    const acceptAllHostKeys = Boolean(req.acceptChangedHostKey);
    const chainClients: Client[] = [];
    let proxySocket: net.Socket | null = null;
    let currentSock: Duplex | undefined;

    try {
      if (effectiveProxy) {
        proxySocket = await openProxySocket(effectiveProxy, hops[0].host, hops[0].port, 15000);
        currentSock = proxySocket;
      }
      for (let i = 0; i < hops.length; i++) {
        const hop = hops[i];
        const outcome = await this.connectSingleHop(
          hop,
          0,
          acceptedHostKeyIds,
          acceptAllHostKeys,
          currentSock,
        );
        if (!outcome.ok) {
          return {
            ok: false,
            code: outcome.result.code,
            error: outcome.result.error,
            hostKeyMismatch: outcome.result.hostKeyMismatch,
          };
        }
        chainClients.push(outcome.client);
        if (i < hops.length - 1) {
          const nextHop = hops[i + 1];
          currentSock = await this.forwardTunnel(outcome.client, nextHop.host, nextHop.port);
        }
      }
      return { ok: true, latencyMs: Math.max(1, Date.now() - startedAt) };
    } catch (err) {
      return {
        ok: false,
        code: 'CONNECTION_FAILED',
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      this.closeChain(chainClients);
      try {
        proxySocket?.destroy();
      } catch {
        // ignore
      }
    }
  }

  async connect(req: ConnectRequest): Promise<ConnectResult> {
    this.clearReconnectState(req.tabId);
    await this.disconnect(req.tabId);
    return this.connectInternal(req, { isAutoReconnect: false });
  }

  private async connectInternal(
    req: ConnectRequest,
    opts: { isAutoReconnect: boolean; reconnectAttempt?: number; reconnectMaxAttempts?: number },
  ): Promise<ConnectResult> {
    const prepared = await this.prepareHops(req);
    if (!prepared.ok) {
      return prepared.result;
    }

    const hops = prepared.hops;
    const jumpCount = hops.length - 1;
    const effectiveProxy = this.resolveEffectiveProxy(req);
    const keepaliveInterval = req.keepaliveInterval ?? 15000;
    const acceptedHostKeyIds = new Set((req.acceptChangedHostKeyHosts ?? []).map((h) => h.toLowerCase()));
    const acceptAllHostKeys = Boolean(req.acceptChangedHostKey);
    const connectingStatus: ConnectionStatus = opts.isAutoReconnect ? 'reconnecting' : 'connecting';
    const reconnectMeta = opts.isAutoReconnect
      ? {
          reconnectAttempt: opts.reconnectAttempt,
          reconnectMaxAttempts: opts.reconnectMaxAttempts,
        }
      : undefined;

    const entry: ActiveConnection = {
      tabId: req.tabId,
      lastReq: { ...req },
      proxySocket: null,
      chainClients: [],
      client: null,
      shell: null,
      sftp: null,
      sftpPromise: null,
      status: connectingStatus,
      wasConnected: false,
      shellExitedNormally: false,
      closedByUser: false,
    };
    this.connections.set(req.tabId, entry);

    const isStale = () => entry.closedByUser || this.connections.get(req.tabId) !== entry;

    let currentSock: Duplex | undefined;

    if (effectiveProxy) {
      const proxyLabel = `${effectiveProxy.type.toUpperCase()} ${effectiveProxy.host}:${effectiveProxy.port}`;
      const proxyMsg = `正在通过本地代理 (${proxyLabel}) 连接 ${hops[0].host}:${hops[0].port}...`;
      this.emitStatus(req.tabId, connectingStatus, proxyMsg, undefined, reconnectMeta);
      if (!opts.isAutoReconnect) {
        this.emitTermNotice(req.tabId, proxyMsg);
      }
      try {
        const psock = await openProxySocket(effectiveProxy, hops[0].host, hops[0].port, 15000);
        if (isStale()) {
          psock.destroy();
          return { ok: false, code: 'CONNECTION_FAILED', error: 'Connection cancelled' };
        }
        entry.proxySocket = psock;
        currentSock = psock;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.connections.delete(req.tabId);
        if (!opts.isAutoReconnect) {
          this.emitStatus(req.tabId, 'error', msg);
          this.emitTermNotice(req.tabId, `本地代理连接失败: ${msg}`, '31');
        }
        return { ok: false, code: 'CONNECTION_FAILED', error: msg };
      }
    }

    for (let i = 0; i < hops.length; i++) {
      const hop = hops[i];
      const statusMsg = hop.isJumpHost
        ? `正在连接${hop.label}: ${hop.username}@${hop.host}:${hop.port}...`
        : jumpCount > 0
          ? `正在经由跳板机连接 ${hop.username}@${hop.host}:${hop.port}...`
          : `正在连接 ${hop.username}@${hop.host}:${hop.port}...`;

      this.emitStatus(req.tabId, connectingStatus, statusMsg, undefined, reconnectMeta);
      if (jumpCount > 0 && !opts.isAutoReconnect) {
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
        this.closeChain(entry.chainClients, entry.proxySocket);
        return { ok: false, code: 'CONNECTION_FAILED', error: 'Connection cancelled' };
      }

      if (!outcome.ok) {
        this.closeChain(entry.chainClients, entry.proxySocket);
        this.connections.delete(req.tabId);
        if (!opts.isAutoReconnect && outcome.result.code !== 'AUTH_REQUIRED') {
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
          this.handleUnexpectedDrop(entry, `${hop.label} 连接异常: ${err.message}`, true);
        }
      });

      hopClient.on('close', () => {
        if (this.connections.get(req.tabId) === entry && !entry.closedByUser) {
          if (entry.status === 'connected') {
            this.handleUnexpectedDrop(
              entry,
              hop.isJumpHost ? `${hop.label} 隧道已断开` : '服务器连接已中断',
              false,
            );
          } else {
            this.closeChain(entry.chainClients, entry.proxySocket);
            this.connections.delete(req.tabId);
          }
        }
      });

      // If this is a jump host, open forwarded TCP channel to the next hop
      if (i < hops.length - 1) {
        const nextHop = hops[i + 1];
        try {
          currentSock = await this.forwardTunnel(hopClient, nextHop.host, nextHop.port);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.closeChain(entry.chainClients, entry.proxySocket);
          this.connections.delete(req.tabId);
          if (!opts.isAutoReconnect) {
            this.emitStatus(req.tabId, 'error', msg);
            this.emitTermNotice(req.tabId, `隧道转发失败: ${msg}`, '31');
          }
          return { ok: false, code: 'CONNECTION_FAILED', error: msg };
        }
        if (isStale()) {
          currentSock.destroy();
          this.closeChain(entry.chainClients, entry.proxySocket);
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
          this.closeChain(entry.chainClients, entry.proxySocket);
          resolve({ ok: false, code: 'CONNECTION_FAILED', error: 'Connection cancelled' });
          return;
        }

        if (err || !stream) {
          const msg = `无法打开远端终端 Shell: ${err?.message ?? 'unknown error'}`;
          if (!opts.isAutoReconnect) {
            this.emitStatus(req.tabId, 'error', msg);
          }
          this.closeChain(entry.chainClients, entry.proxySocket);
          this.connections.delete(req.tabId);
          resolve({ ok: false, code: 'CONNECTION_FAILED', error: msg });
          return;
        }

        entry.shell = stream;
        entry.status = 'connected';
        entry.wasConnected = true;
        if (req.sessionId) {
          this.sessionStore.touchLastConnected(req.sessionId);
        }
        if ((jumpCount > 0 || effectiveProxy) && !opts.isAutoReconnect) {
          const parts: string[] = [];
          if (effectiveProxy) {
            parts.push(`本地代理(${effectiveProxy.type.toUpperCase()} ${effectiveProxy.host}:${effectiveProxy.port})`);
          }
          for (const h of hops) {
            parts.push(`${h.host}:${h.port}`);
          }
          this.emitTermNotice(req.tabId, `已建立连接链路: ${parts.join(' → ')}`, '32');
        }
        this.emitStatus(req.tabId, 'connected');

        const stdoutDecoder = new StringDecoder('utf8');
        const stderrDecoder = new StringDecoder('utf8');

        stream.on('data', (chunk: Buffer) => {
          const text = stdoutDecoder.write(chunk);
          if (text) {
            this.callbacks.onData({ tabId: req.tabId, data: text });
          }
        });

        stream.stderr?.on('data', (chunk: Buffer) => {
          const text = stderrDecoder.write(chunk);
          if (text) {
            this.callbacks.onData({ tabId: req.tabId, data: text });
          }
        });

        stream.on('exit', (_code?: number, signal?: string) => {
          // Normal user exit (e.g. `exit` / Ctrl+D) has no terminating signal
          if (!signal) {
            entry.shellExitedNormally = true;
          }
        });

        stream.on('close', () => {
          const tailOut = stdoutDecoder.end();
          if (tailOut) this.callbacks.onData({ tabId: req.tabId, data: tailOut });
          const tailErr = stderrDecoder.end();
          if (tailErr) this.callbacks.onData({ tabId: req.tabId, data: tailErr });
          if (this.connections.get(req.tabId) === entry) {
            this.handleUnexpectedDrop(entry, '连接已断开', false);
          }
        });

        stream.on('error', (streamErr: Error) => {
          if (this.connections.get(req.tabId) === entry && !entry.closedByUser) {
            this.handleUnexpectedDrop(entry, `终端流异常: ${streamErr.message}`, true);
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
    const safeCols = Math.max(10, Math.floor(cols));
    const safeRows = Math.max(4, Math.floor(rows));
    const reconnectState = this.reconnectStates.get(tabId);
    if (reconnectState) {
      reconnectState.req.cols = safeCols;
      reconnectState.req.rows = safeRows;
    }
    const conn = this.connections.get(tabId);
    if (!conn) return;
    conn.lastReq.cols = safeCols;
    conn.lastReq.rows = safeRows;
    if (!conn.shell || conn.status !== 'connected') return;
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
    this.clearReconnectState(tabId);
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
    this.closeChain(conn.chainClients, conn.proxySocket);
    this.callbacks.onStatus({ tabId, status: 'disconnected', message: '已断开连接' });
  }

  async disconnectAll(): Promise<void> {
    for (const id of Array.from(this.reconnectStates.keys())) {
      this.clearReconnectState(id);
    }
    const ids = Array.from(this.connections.keys());
    await Promise.all(ids.map((id) => this.disconnect(id)));
  }
}
