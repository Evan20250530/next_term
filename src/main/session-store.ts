import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppSettings,
  HostKeyMismatchInfo,
  JumpHostConfig,
  JumpHostInput,
  SessionConfig,
  SessionInput,
} from '../shared/types';
import { CryptoStore, SafeStorageLike } from './crypto-store';

interface StoredJumpHost extends Omit<JumpHostConfig, 'hasSavedSecret'> {
  encryptedPassword?: string;
  encryptedPassphrase?: string;
}

interface StoredSession extends Omit<SessionConfig, 'hasSavedSecret' | 'jumpHosts'> {
  encryptedPassword?: string;
  encryptedPassphrase?: string;
  jumpHosts?: StoredJumpHost[];
}

const DEFAULT_SETTINGS: AppSettings = {
  terminalFontSize: 14,
  monitorIntervalMs: 2000,
  monitorExpanded: false,
  showHiddenFiles: false,
  rightClickPaste: false,
  copyOnSelect: true,
  followTerminalDir: true,
  uiScale: 1,
};

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class SessionStore {
  private readonly sessionsFile: string;
  private readonly settingsFile: string;
  private readonly knownHostsFile: string;
  private readonly cryptoStore: CryptoStore;
  private sessions: StoredSession[] = [];
  private settings: AppSettings = { ...DEFAULT_SETTINGS };
  private knownHosts: Record<string, string> = {};

  constructor(dataDir: string, safeStorage?: SafeStorageLike) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.sessionsFile = path.join(dataDir, 'sessions.json');
    this.settingsFile = path.join(dataDir, 'settings.json');
    this.knownHostsFile = path.join(dataDir, 'known-hosts.json');
    this.cryptoStore = new CryptoStore(dataDir, safeStorage);
    this.load();
  }

  private load(): void {
    const loadedSessions = readJsonSafe<StoredSession[]>(this.sessionsFile, []);
    this.sessions = Array.isArray(loadedSessions) ? loadedSessions : [];

    const loadedSettings = readJsonSafe<Partial<AppSettings>>(this.settingsFile, {});
    this.settings = { ...DEFAULT_SETTINGS, ...loadedSettings };

    const loadedHosts = readJsonSafe<Record<string, string>>(this.knownHostsFile, {});
    this.knownHosts = loadedHosts && typeof loadedHosts === 'object' ? loadedHosts : {};
  }

  private persistSessions(): void {
    atomicWriteJson(this.sessionsFile, this.sessions);
  }

  private persistSettings(): void {
    atomicWriteJson(this.settingsFile, this.settings);
  }

  private persistKnownHosts(): void {
    atomicWriteJson(this.knownHostsFile, this.knownHosts);
  }

  private toPublicJumpHost(j: StoredJumpHost): JumpHostConfig {
    const linked = j.sessionId ? this.sessions.find((s) => s.id === j.sessionId) : undefined;
    if (linked) {
      const linkedHasSecret =
        linked.authType === 'password'
          ? Boolean(linked.encryptedPassword)
          : Boolean(linked.encryptedPassphrase);
      return {
        id: j.id,
        sessionId: linked.id,
        label: linked.name,
        host: linked.host,
        port: linked.port,
        username: linked.username,
        authType: linked.authType,
        saveSecret: linked.saveSecret,
        privateKeyPath: linked.privateKeyPath,
        hasSavedSecret: linkedHasSecret,
      };
    }

    const hasSavedSecret =
      j.authType === 'password' ? Boolean(j.encryptedPassword) : Boolean(j.encryptedPassphrase);
    return {
      id: j.id,
      sessionId: undefined,
      label: j.label,
      host: j.host,
      port: j.port,
      username: j.username,
      authType: j.authType,
      saveSecret: j.saveSecret,
      privateKeyPath: j.privateKeyPath,
      hasSavedSecret,
    };
  }

  private toPublic(s: StoredSession): SessionConfig {
    const hasSavedSecret =
      s.authType === 'password'
        ? Boolean(s.encryptedPassword)
        : Boolean(s.encryptedPassphrase);
    return {
      id: s.id,
      name: s.name,
      group: s.group,
      host: s.host,
      port: s.port,
      username: s.username,
      authType: s.authType,
      saveSecret: s.saveSecret,
      privateKeyPath: s.privateKeyPath,
      hasSavedSecret,
      keepaliveInterval: s.keepaliveInterval,
      monitorEnabled: s.monitorEnabled,
      defaultRemoteDir: s.defaultRemoteDir,
      jumpHosts: (s.jumpHosts ?? []).map((j) => this.toPublicJumpHost(j)),
      color: s.color,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      lastConnectedAt: s.lastConnectedAt,
    };
  }

  listSessions(): SessionConfig[] {
    return this.sessions
      .slice()
      .sort((a, b) => {
        const g = a.group.localeCompare(b.group);
        if (g !== 0) return g;
        return a.name.localeCompare(b.name);
      })
      .map((s) => this.toPublic(s));
  }

  getSession(id: string): SessionConfig | null {
    const found = this.sessions.find((s) => s.id === id);
    return found ? this.toPublic(found) : null;
  }

  getCredentials(id: string): { password?: string; passphrase?: string } {
    const found = this.sessions.find((s) => s.id === id);
    if (!found) return {};
    const password = found.encryptedPassword
      ? this.cryptoStore.decrypt(found.encryptedPassword) ?? undefined
      : undefined;
    const passphrase = found.encryptedPassphrase
      ? this.cryptoStore.decrypt(found.encryptedPassphrase) ?? undefined
      : undefined;
    return { password, passphrase };
  }

  getJumpHostCredentials(
    sessionId: string | undefined,
    jumpHostId: string | undefined,
    linkedSessionId: string | undefined,
  ): { password?: string; passphrase?: string } {
    if (linkedSessionId) {
      return this.getCredentials(linkedSessionId);
    }
    if (!sessionId || !jumpHostId) return {};
    const sess = this.sessions.find((s) => s.id === sessionId);
    const jump = sess?.jumpHosts?.find((j) => j.id === jumpHostId);
    if (!jump) return {};
    const password = jump.encryptedPassword
      ? this.cryptoStore.decrypt(jump.encryptedPassword) ?? undefined
      : undefined;
    const passphrase = jump.encryptedPassphrase
      ? this.cryptoStore.decrypt(jump.encryptedPassphrase) ?? undefined
      : undefined;
    return { password, passphrase };
  }

  private normalizeJumpHosts(
    inputs: JumpHostInput[] | undefined,
    existingList: StoredJumpHost[] | undefined,
    currentSessionId?: string,
  ): StoredJumpHost[] {
    if (!inputs || inputs.length === 0) return [];
    const results: StoredJumpHost[] = [];

    for (const raw of inputs) {
      // Prevent self-referencing loop
      const linkedSessionId =
        raw.sessionId && raw.sessionId !== currentSessionId ? raw.sessionId : undefined;

      if (linkedSessionId) {
        const linked = this.sessions.find((s) => s.id === linkedSessionId);
        if (!linked) continue;
        results.push({
          id: raw.id || crypto.randomUUID(),
          sessionId: linked.id,
          label: linked.name,
          host: linked.host,
          port: linked.port,
          username: linked.username,
          authType: linked.authType,
          saveSecret: linked.saveSecret,
          privateKeyPath: linked.privateKeyPath,
        });
        continue;
      }

      const host = (raw.host ?? '').trim();
      const username = (raw.username ?? '').trim();
      if (!host || !username) {
        throw new Error('跳板机的主机地址和用户名不能为空');
      }
      const port =
        Number.isInteger(raw.port) && raw.port > 0 && raw.port <= 65535 ? raw.port : 22;
      const existing = raw.id ? existingList?.find((j) => j.id === raw.id) : undefined;

      let encryptedPassword = existing?.encryptedPassword;
      let encryptedPassphrase = existing?.encryptedPassphrase;

      if (!raw.saveSecret || raw.clearSecret) {
        encryptedPassword = undefined;
        encryptedPassphrase = undefined;
      } else if (raw.authType === 'password') {
        encryptedPassphrase = undefined;
        if (typeof raw.password === 'string' && raw.password.length > 0) {
          encryptedPassword = this.cryptoStore.encrypt(raw.password);
        }
      } else {
        encryptedPassword = undefined;
        if (typeof raw.passphrase === 'string' && raw.passphrase.length > 0) {
          encryptedPassphrase = this.cryptoStore.encrypt(raw.passphrase);
        }
      }

      results.push({
        id: existing?.id ?? raw.id ?? crypto.randomUUID(),
        label: raw.label?.trim() || undefined,
        host,
        port,
        username,
        authType: raw.authType,
        saveSecret: Boolean(raw.saveSecret),
        privateKeyPath: raw.authType === 'privateKey' ? raw.privateKeyPath?.trim() || undefined : undefined,
        encryptedPassword,
        encryptedPassphrase,
      });
    }

    return results;
  }

  saveSession(input: SessionInput): SessionConfig {
    const now = Date.now();
    const port = Number.isInteger(input.port) && input.port > 0 && input.port <= 65535 ? input.port : 22;
    const host = input.host.trim();
    const username = input.username.trim();
    const name = input.name.trim() || `${username}@${host}`;
    const group = (input.group ?? '').trim();

    if (!host) throw new Error('Host is required');
    if (!username) throw new Error('Username is required');

    const existingIdx = input.id ? this.sessions.findIndex((s) => s.id === input.id) : -1;
    const existing = existingIdx >= 0 ? this.sessions[existingIdx] : undefined;
    const sessionId = existing?.id ?? crypto.randomUUID();

    let encryptedPassword = existing?.encryptedPassword;
    let encryptedPassphrase = existing?.encryptedPassphrase;

    if (!input.saveSecret || input.clearSecret) {
      encryptedPassword = undefined;
      encryptedPassphrase = undefined;
    } else {
      if (input.authType === 'password') {
        encryptedPassphrase = undefined;
        if (typeof input.password === 'string' && input.password.length > 0) {
          encryptedPassword = this.cryptoStore.encrypt(input.password);
        }
      } else {
        encryptedPassword = undefined;
        if (typeof input.passphrase === 'string' && input.passphrase.length > 0) {
          encryptedPassphrase = this.cryptoStore.encrypt(input.passphrase);
        }
      }
    }

    const jumpHosts =
      input.jumpHosts !== undefined
        ? this.normalizeJumpHosts(input.jumpHosts, existing?.jumpHosts, sessionId)
        : existing?.jumpHosts ?? [];

    const record: StoredSession = {
      id: sessionId,
      name,
      group,
      host,
      port,
      username,
      authType: input.authType,
      saveSecret: Boolean(input.saveSecret),
      privateKeyPath: input.authType === 'privateKey' ? input.privateKeyPath?.trim() || undefined : undefined,
      encryptedPassword,
      encryptedPassphrase,
      keepaliveInterval: input.keepaliveInterval ?? existing?.keepaliveInterval ?? 15000,
      monitorEnabled: input.monitorEnabled ?? existing?.monitorEnabled ?? true,
      defaultRemoteDir: input.defaultRemoteDir !== undefined
        ? input.defaultRemoteDir.trim() || undefined
        : existing?.defaultRemoteDir,
      jumpHosts,
      color: input.color ?? existing?.color,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastConnectedAt: existing?.lastConnectedAt,
    };

    if (existingIdx >= 0) {
      this.sessions[existingIdx] = record;
    } else {
      this.sessions.push(record);
    }

    this.persistSessions();
    return this.toPublic(record);
  }

  deleteSession(id: string): boolean {
    const prevLen = this.sessions.length;
    this.sessions = this.sessions.filter((s) => s.id !== id);
    if (this.sessions.length !== prevLen) {
      // Unlink any jumpHost referencing the deleted session while keeping its host/user snapshot
      for (const s of this.sessions) {
        if (s.jumpHosts) {
          s.jumpHosts = s.jumpHosts.map((j) =>
            j.sessionId === id ? { ...j, sessionId: undefined } : j,
          );
        }
      }
      this.persistSessions();
      return true;
    }
    return false;
  }

  duplicateSession(id: string): SessionConfig | null {
    const existing = this.sessions.find((s) => s.id === id);
    if (!existing) return null;
    const now = Date.now();
    const copy: StoredSession = {
      ...existing,
      id: crypto.randomUUID(),
      name: `${existing.name} (Copy)`,
      jumpHosts: (existing.jumpHosts ?? []).map((j) => ({ ...j, id: crypto.randomUUID() })),
      createdAt: now,
      updatedAt: now,
      lastConnectedAt: undefined,
    };
    this.sessions.push(copy);
    this.persistSessions();
    return this.toPublic(copy);
  }

  exportSessionsJson(): string {
    const exported = this.listSessions().map((s) => ({
      name: s.name,
      group: s.group,
      host: s.host,
      port: s.port,
      username: s.username,
      authType: s.authType,
      privateKeyPath: s.privateKeyPath,
      keepaliveInterval: s.keepaliveInterval,
      monitorEnabled: s.monitorEnabled,
      defaultRemoteDir: s.defaultRemoteDir,
      color: s.color,
      jumpHosts: s.jumpHosts.map((j) => ({
        label: j.label,
        host: j.host,
        port: j.port,
        username: j.username,
        authType: j.authType,
        privateKeyPath: j.privateKeyPath,
      })),
    }));
    return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), sessions: exported }, null, 2);
  }

  importSessionsJson(rawJson: string): number {
    const parsed = JSON.parse(rawJson) as { sessions?: unknown[] } | unknown[];
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.sessions)
        ? parsed.sessions
        : null;
    if (!list) throw new Error('无效的会话导出文件格式');

    let imported = 0;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      if (typeof obj.host !== 'string' || !obj.host.trim()) continue;
      if (typeof obj.username !== 'string' || !obj.username.trim()) continue;

      const rawJumps = Array.isArray(obj.jumpHosts) ? obj.jumpHosts : [];
      const jumpHosts: JumpHostInput[] = [];
      for (const j of rawJumps) {
        if (!j || typeof j !== 'object') continue;
        const jo = j as Record<string, unknown>;
        if (typeof jo.host !== 'string' || typeof jo.username !== 'string') continue;
        jumpHosts.push({
          label: typeof jo.label === 'string' ? jo.label : undefined,
          host: jo.host,
          port: typeof jo.port === 'number' ? jo.port : 22,
          username: jo.username,
          authType: jo.authType === 'privateKey' ? 'privateKey' : 'password',
          saveSecret: false,
          privateKeyPath: typeof jo.privateKeyPath === 'string' ? jo.privateKeyPath : undefined,
        });
      }

      this.saveSession({
        name: typeof obj.name === 'string' ? obj.name : `${obj.username}@${obj.host}`,
        group: typeof obj.group === 'string' ? obj.group : '',
        host: obj.host,
        port: typeof obj.port === 'number' ? obj.port : 22,
        username: obj.username,
        authType: obj.authType === 'privateKey' ? 'privateKey' : 'password',
        saveSecret: false,
        privateKeyPath: typeof obj.privateKeyPath === 'string' ? obj.privateKeyPath : undefined,
        keepaliveInterval: typeof obj.keepaliveInterval === 'number' ? obj.keepaliveInterval : 15000,
        monitorEnabled: typeof obj.monitorEnabled === 'boolean' ? obj.monitorEnabled : true,
        defaultRemoteDir: typeof obj.defaultRemoteDir === 'string' ? obj.defaultRemoteDir : undefined,
        color: typeof obj.color === 'string' ? obj.color : undefined,
        jumpHosts,
      });
      imported += 1;
    }
    return imported;
  }

  touchLastConnected(id: string): void {
    const existing = this.sessions.find((s) => s.id === id);
    if (!existing) return;
    existing.lastConnectedAt = Date.now();
    this.persistSessions();
  }

  getSettings(): AppSettings {
    return { ...this.settings };
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const next: AppSettings = {
      ...this.settings,
      ...patch,
    };
    if (next.terminalFontSize < 10) next.terminalFontSize = 10;
    if (next.terminalFontSize > 28) next.terminalFontSize = 28;
    if (next.monitorIntervalMs < 1000) next.monitorIntervalMs = 1000;
    if (next.monitorIntervalMs > 30000) next.monitorIntervalMs = 30000;
    if (!Number.isFinite(next.uiScale) || next.uiScale < 0.85) next.uiScale = 0.85;
    if (next.uiScale > 1.75) next.uiScale = 1.75;
    next.uiScale = Math.round(next.uiScale * 100) / 100;
    this.settings = next;
    this.persistSettings();
    return { ...this.settings };
  }

  verifyOrRecordHostKey(
    host: string,
    port: number,
    fingerprint: string,
    acceptChanged = false,
  ): { ok: boolean; mismatch?: HostKeyMismatchInfo } {
    const hostKeyId = `[${host.toLowerCase()}]:${port}`;
    const expected = this.knownHosts[hostKeyId];
    if (!expected) {
      this.knownHosts[hostKeyId] = fingerprint;
      this.persistKnownHosts();
      return { ok: true };
    }
    if (expected === fingerprint) {
      return { ok: true };
    }
    if (acceptChanged) {
      this.knownHosts[hostKeyId] = fingerprint;
      this.persistKnownHosts();
      return { ok: true };
    }
    return {
      ok: false,
      mismatch: {
        hostKeyId,
        expectedFingerprint: expected,
        actualFingerprint: fingerprint,
      },
    };
  }
}
