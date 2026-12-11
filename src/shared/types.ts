import type { TerminalThemeId } from './themes';

export type AuthType = 'password' | 'privateKey';

export type ConnectionStatus = 'connecting' | 'reconnecting' | 'connected' | 'disconnected' | 'error';

export type CursorStyle = 'bar' | 'block' | 'underline';

export type ProxyType = 'none' | 'socks5' | 'http';

export type SessionProxyMode = 'global' | 'direct' | 'custom';

export interface ProxyConfig {
  type: ProxyType;
  host: string;
  port: number;
  username?: string;
  password?: string;
}

export interface JumpHostConfig {
  id: string;
  sessionId?: string;
  label?: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  saveSecret: boolean;
  privateKeyPath?: string;
  hasSavedSecret: boolean;
}

export interface JumpHostInput {
  id?: string;
  sessionId?: string;
  label?: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  saveSecret: boolean;
  privateKeyPath?: string;
  password?: string;
  passphrase?: string;
  clearSecret?: boolean;
}

export interface SessionConfig {
  id: string;
  name: string;
  group: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  saveSecret: boolean;
  privateKeyPath?: string;
  hasSavedSecret: boolean;
  keepaliveInterval: number;
  monitorEnabled: boolean;
  defaultRemoteDir?: string;
  jumpHosts: JumpHostConfig[];
  jumpHostsEnabled: boolean;
  proxyMode: SessionProxyMode;
  proxy?: ProxyConfig;
  color?: string;
  createdAt: number;
  updatedAt: number;
  lastConnectedAt?: number;
}

export interface SessionInput {
  id?: string;
  name: string;
  group: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  saveSecret: boolean;
  privateKeyPath?: string;
  password?: string;
  passphrase?: string;
  clearSecret?: boolean;
  keepaliveInterval?: number;
  monitorEnabled?: boolean;
  defaultRemoteDir?: string;
  jumpHosts?: JumpHostInput[];
  jumpHostsEnabled?: boolean;
  proxyMode?: SessionProxyMode;
  proxy?: ProxyConfig;
  color?: string;
}

export interface HostKeyMismatchInfo {
  hostKeyId: string;
  expectedFingerprint: string;
  actualFingerprint: string;
  hopLabel?: string;
}

export interface AuthPromptTarget {
  /** -1 for final target host; 0..N-1 for jump host index */
  hopIndex: number;
  isJumpHost: boolean;
  label: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
}

export interface ConnectRequest {
  tabId: string;
  sessionId?: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
  jumpHosts?: JumpHostInput[];
  jumpHostsEnabled?: boolean;
  proxyMode?: SessionProxyMode;
  proxy?: ProxyConfig;
  cols: number;
  rows: number;
  keepaliveInterval?: number;
  acceptChangedHostKey?: boolean;
  acceptChangedHostKeyHosts?: string[];
}

export interface ConnectResult {
  ok: boolean;
  error?: string;
  code?: 'AUTH_REQUIRED' | 'HOST_KEY_MISMATCH' | 'CONNECTION_FAILED';
  authTarget?: AuthPromptTarget;
  hostKeyMismatch?: HostKeyMismatchInfo;
}

export interface TestConnectionResult {
  ok: boolean;
  latencyMs?: number;
  error?: string;
  code?: 'AUTH_REQUIRED' | 'HOST_KEY_MISMATCH' | 'CONNECTION_FAILED';
  hostKeyMismatch?: HostKeyMismatchInfo;
}

export interface SnippetItem {
  id: string;
  name: string;
  category: string;
  command: string;
  autoExecute: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface SnippetInput {
  id?: string;
  name: string;
  category: string;
  command: string;
  autoExecute: boolean;
}

export interface KnownHostEntry {
  hostKeyId: string;
  fingerprint: string;
}

export interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized?: boolean;
}

export interface SshDataEvent {
  tabId: string;
  data: string;
}

export interface SshStatusEvent {
  tabId: string;
  status: ConnectionStatus;
  message?: string;
  hostKeyMismatch?: HostKeyMismatchInfo;
  reconnectAttempt?: number;
  reconnectMaxAttempts?: number;
  reconnectNextAt?: number;
}

export interface SftpEntry {
  name: string;
  path: string;
  type: 'file' | 'directory' | 'symlink' | 'other';
  size: number;
  modifyTime: number;
  mode: number;
  permissions: string;
}

export interface SftpListResult {
  ok: boolean;
  cwd: string;
  entries: SftpEntry[];
  error?: string;
}

export interface SftpActionResult {
  ok: boolean;
  error?: string;
}

export interface SftpReadTextResult {
  ok: boolean;
  content?: string;
  size?: number;
  error?: string;
}

export type TransferDirection = 'upload' | 'download';
export type TransferStatus = 'queued' | 'transferring' | 'completed' | 'failed' | 'cancelled';

export interface TransferItem {
  id: string;
  tabId: string;
  direction: TransferDirection;
  fileName: string;
  localPath: string;
  remotePath: string;
  transferredBytes: number;
  totalBytes: number;
  speedBps: number;
  status: TransferStatus;
  error?: string;
  startedAt: number;
  finishedAt?: number;
}

export interface DiskMountMetrics {
  filesystem: string;
  mount: string;
  totalBytes: number;
  usedBytes: number;
  availBytes: number;
  usedPercent: number;
}

export interface NetInterfaceMetrics {
  name: string;
  rxBytesPerSec: number;
  txBytesPerSec: number;
  rxTotalBytes: number;
  txTotalBytes: number;
}

export interface ProcessMetric {
  pid: number;
  command: string;
  cpuPercent: number;
  memPercent: number;
}

export interface ServerMetrics {
  tabId: string;
  timestamp: number;
  supported: boolean;
  error?: string;
  rttMs?: number;
  hostname?: string;
  osInfo?: string;
  cpuCores?: number;
  cpuPercent: number;
  loadAvg: [number, number, number];
  uptimeSeconds: number;
  memTotalBytes: number;
  memUsedBytes: number;
  memAvailableBytes: number;
  memUsedPercent: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  swapUsedPercent: number;
  disks: DiskMountMetrics[];
  rootDisk?: DiskMountMetrics;
  netRxBytesPerSec: number;
  netTxBytesPerSec: number;
  netInterfaces: NetInterfaceMetrics[];
  topProcesses?: ProcessMetric[];
}

export interface AppSettings {
  terminalFontSize: number;
  terminalFontFamily: string;
  terminalLineHeight: number;
  terminalTheme: TerminalThemeId;
  cursorStyle: CursorStyle;
  cursorBlink: boolean;
  scrollback: number;
  monitorIntervalMs: number;
  monitorExpanded: boolean;
  showHiddenFiles: boolean;
  rightClickPaste: boolean;
  copyOnSelect: boolean;
  followTerminalDir: boolean;
  confirmBeforeClose: boolean;
  autoReconnect: boolean;
  compactSessionList: boolean;
  globalProxy: ProxyConfig;
  uiScale: number;
  sidebarWidth: number;
}

export interface MobaParsedSession extends SessionInput {
  warnings?: string[];
}

export interface MobaParseResult {
  ok: boolean;
  cancelled?: boolean;
  sourcePath?: string;
  sessions: MobaParsedSession[];
  skippedNonSsh: number;
  error?: string;
}

export interface NextTermAPI {
  platform: string;

  // Sessions
  listSessions: () => Promise<SessionConfig[]>;
  saveSession: (input: SessionInput) => Promise<SessionConfig>;
  deleteSession: (id: string) => Promise<boolean>;
  clearAllSessions: () => Promise<number>;
  setAllJumpHostsEnabled: (enabled: boolean) => Promise<number>;
  duplicateSession: (id: string) => Promise<SessionConfig | null>;
  exportSessions: () => Promise<{ ok: boolean; cancelled?: boolean; filePath?: string; error?: string }>;
  importSessions: () => Promise<{ ok: boolean; cancelled?: boolean; imported?: number; error?: string }>;
  importSshConfig: () => Promise<{
    ok: boolean;
    imported?: number;
    skipped?: number;
    sourcePath?: string;
    error?: string;
  }>;
  detectMobaXtermConfig: () => Promise<{ found: boolean; path?: string }>;
  previewMobaXtermConfig: (filePath?: string) => Promise<MobaParseResult>;
  importMobaXtermSessions: (
    entries: SessionInput[],
    options?: { skipDuplicates?: boolean; groupPrefix?: string },
  ) => Promise<{ ok: boolean; imported: number; skipped: number; error?: string }>;

  // Snippets / Quick Commands
  listSnippets: () => Promise<SnippetItem[]>;
  saveSnippet: (input: SnippetInput) => Promise<SnippetItem>;
  deleteSnippet: (id: string) => Promise<boolean>;

  // Known Hosts
  listKnownHosts: () => Promise<KnownHostEntry[]>;
  removeKnownHost: (hostKeyId: string) => Promise<boolean>;

  // Settings
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;

  // SSH
  sshConnect: (req: ConnectRequest) => Promise<ConnectResult>;
  sshTestConnection: (req: ConnectRequest) => Promise<TestConnectionResult>;
  testProxy: (proxy: ProxyConfig) => Promise<{ ok: boolean; latencyMs?: number; error?: string }>;
  sshWrite: (tabId: string, data: string) => void;
  sshResize: (tabId: string, cols: number, rows: number) => void;
  sshDisconnect: (tabId: string) => Promise<void>;
  sshCancelReconnect: (tabId: string) => Promise<void>;
  sshRetryReconnectNow: (tabId?: string) => Promise<void>;
  onSshData: (cb: (event: SshDataEvent) => void) => () => void;
  onSshStatus: (cb: (event: SshStatusEvent) => void) => () => void;

  // SFTP
  sftpHome: (tabId: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
  sftpList: (tabId: string, remotePath: string) => Promise<SftpListResult>;
  sftpMkdir: (tabId: string, remotePath: string) => Promise<SftpActionResult>;
  sftpCreateFile: (tabId: string, remotePath: string) => Promise<SftpActionResult>;
  sftpReadText: (tabId: string, remotePath: string) => Promise<SftpReadTextResult>;
  sftpWriteText: (tabId: string, remotePath: string, content: string) => Promise<SftpActionResult>;
  sftpChmod: (tabId: string, remotePath: string, mode: number) => Promise<SftpActionResult>;
  sftpRename: (tabId: string, oldPath: string, newPath: string) => Promise<SftpActionResult>;
  sftpDelete: (tabId: string, remotePath: string, isDirectory: boolean) => Promise<SftpActionResult>;
  sftpUploadFiles: (tabId: string, remoteDir: string, localPaths: string[]) => Promise<{ ok: boolean; started: number; error?: string }>;
  sftpDownloadFile: (tabId: string, remotePath: string, suggestedName: string, isDirectory?: boolean) => Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
  sftpDownloadBatch: (tabId: string, items: Array<{ remotePath: string; name: string; isDirectory: boolean }>) => Promise<{ ok: boolean; cancelled?: boolean; started?: number; error?: string }>;
  sftpCancelTransfer: (transferId: string) => Promise<boolean>;
  onTransferUpdate: (cb: (item: TransferItem) => void) => () => void;

  // Monitor
  monitorStart: (tabId: string, intervalMs: number) => Promise<void>;
  monitorStop: (tabId: string) => Promise<void>;
  onMonitorUpdate: (cb: (metrics: ServerMetrics) => void) => () => void;

  // Native Dialogs & File Utilities
  pickPrivateKeyFile: () => Promise<string | null>;
  pickUploadFiles: () => Promise<string[]>;
  pickUploadFolder: () => Promise<string | null>;
  getPathForFile: (file: File) => string;
  showItemInFolder: (localPath: string) => Promise<void>;
  saveTerminalLog: (suggestedName: string, content: string) => Promise<{ ok: boolean; cancelled?: boolean; filePath?: string; error?: string }>;
  setZoomFactor: (factor: number) => void;
  openExternal: (url: string) => Promise<void>;
  getAppVersion: () => Promise<string>;
  confirmAppClose: () => Promise<void>;
  onAppCloseRequested: (cb: () => void) => () => void;
}
