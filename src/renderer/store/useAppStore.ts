import { create } from 'zustand';
import type {
  AppSettings,
  AuthPromptTarget,
  AuthType,
  ConnectRequest,
  ConnectionStatus,
  HostKeyMismatchInfo,
  JumpHostConfig,
  JumpHostInput,
  ProxyConfig,
  ServerMetrics,
  SessionConfig,
  SessionInput,
  SessionProxyMode,
  SftpEntry,
  SnippetInput,
  SnippetItem,
  TransferItem,
} from '../../shared/types';
import { terminalBus } from '../lib/terminalBus';

export interface TerminalTab {
  id: string;
  title: string;
  sessionId?: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  privateKeyPath?: string;
  keepaliveInterval: number;
  monitorEnabled: boolean;
  defaultRemoteDir?: string;
  jumpHosts: JumpHostInput[];
  jumpHostsEnabled: boolean;
  proxyMode: SessionProxyMode;
  proxy?: ProxyConfig;
  color?: string;
  status: ConnectionStatus;
  statusMessage?: string;
  reconnectAttempt?: number;
  reconnectMaxAttempts?: number;
  reconnectNextAt?: number;
}

export interface MetricPoint {
  cpu: number;
  mem: number;
  rx: number;
  tx: number;
}

export interface SftpTabState {
  cwd: string;
  entries: SftpEntry[];
  loading: boolean;
  error?: string;
  initialized: boolean;
}

export interface ToastItem {
  id: string;
  type: 'info' | 'success' | 'error';
  message: string;
}

export interface AuthPromptState {
  tabId: string;
  title: string;
  target: AuthPromptTarget;
  error?: string;
  request: ConnectRequest;
}

export interface HostKeyPromptState {
  tabId: string;
  info: HostKeyMismatchInfo;
  request: ConnectRequest;
}

interface RemoteEditorState {
  open: boolean;
  tabId?: string;
  remotePath?: string;
  fileName?: string;
}

interface AppState {
  sessions: SessionConfig[];
  snippets: SnippetItem[];
  settings: AppSettings;
  appVersion: string;
  tabs: TerminalTab[];
  activeTabId: string; // 'home' or tab.id
  sidebarVisible: boolean;
  sidebarTab: 'sessions' | 'sftp' | 'snippets';
  sidebarWidth: number;
  monitorVisible: boolean;
  monitorPaused: boolean;
  broadcastMode: boolean;
  settingsModalOpen: boolean;
  settingsModalTab: 'appearance' | 'network' | 'behavior' | 'security';
  commandPaletteOpen: boolean;
  mobaImportModalOpen: boolean;
  clearSessionsConfirmOpen: boolean;
  appCloseConfirmOpen: boolean;
  closeTabsConfirm: { mode: 'other'; keepTabId: string } | { mode: 'all' } | null;
  remoteEditor: RemoteEditorState;
  closingTabId: string | null;
  metricsByTab: Record<string, ServerMetrics>;
  historyByTab: Record<string, MetricPoint[]>;
  sftpByTab: Record<string, SftpTabState>;
  transfers: TransferItem[];
  toasts: ToastItem[];
  sessionModal: { open: boolean; editing?: SessionConfig; defaultGroup?: string; initialSection?: 'basic' | 'jump' | 'advanced' };
  authPrompt: AuthPromptState | null;
  hostKeyPrompt: HostKeyPromptState | null;

  // Actions
  init: () => Promise<void>;
  refreshSessions: () => Promise<void>;
  saveSession: (input: SessionInput) => Promise<SessionConfig>;
  deleteSession: (id: string) => Promise<void>;
  clearAllSessions: () => Promise<void>;
  setAllJumpHostsEnabled: (enabled: boolean) => Promise<void>;
  duplicateSession: (id: string) => Promise<void>;
  exportSessions: () => Promise<void>;
  importSessions: () => Promise<void>;
  importSshConfig: () => Promise<void>;
  refreshSnippets: () => Promise<void>;
  saveSnippet: (input: SnippetInput) => Promise<SnippetItem>;
  deleteSnippet: (id: string) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;

  setActiveTab: (id: string) => void;
  reorderTabs: (fromId: string, toId: string) => void;
  setSidebarVisible: (visible: boolean) => void;
  setSidebarTab: (tab: 'sessions' | 'sftp' | 'snippets') => void;
  setSidebarWidth: (width: number) => void;
  setMonitorVisible: (visible: boolean) => void;
  setMonitorPaused: (paused: boolean) => void;
  setTabMonitorEnabled: (tabId: string, enabled: boolean) => void;
  setBroadcastMode: (enabled: boolean) => void;
  setSettingsModalOpen: (open: boolean, tab?: 'appearance' | 'network' | 'behavior' | 'security') => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setMobaImportModalOpen: (open: boolean) => void;
  setClearSessionsConfirmOpen: (open: boolean) => void;
  setAppCloseConfirmOpen: (open: boolean) => void;
  requestCloseOtherTabs: (keepTabId: string) => void;
  requestCloseAllTabs: () => void;
  cancelCloseTabsConfirm: () => void;
  openRemoteEditor: (tabId: string, remotePath: string, fileName: string) => void;
  closeRemoteEditor: () => void;
  sendCommandToTerminal: (command: string, autoExecute: boolean, forceBroadcast?: boolean) => void;

  openSessionModal: (
    editing?: SessionConfig,
    defaultGroup?: string,
    initialSection?: 'basic' | 'jump' | 'advanced',
  ) => void;
  closeSessionModal: () => void;
  closeAuthPrompt: () => void;
  closeHostKeyPrompt: () => void;

  connectSession: (session: SessionConfig) => Promise<void>;
  quickConnect: (params: {
    host: string;
    port: number;
    username: string;
    authType: AuthType;
    password?: string;
    privateKeyPath?: string;
    passphrase?: string;
    jumpHosts?: JumpHostInput[];
    saveAsSession?: boolean;
    sessionName?: string;
    group?: string;
    saveSecret?: boolean;
  }) => Promise<void>;
  runConnect: (req: ConnectRequest) => Promise<void>;
  reconnectTab: (tabId: string) => Promise<void>;
  duplicateTab: (tabId: string) => Promise<void>;
  requestCloseTab: (tabId: string) => void;
  cancelCloseTab: () => void;
  closeTab: (tabId: string) => Promise<void>;
  closeOtherTabs: (keepTabId: string) => Promise<void>;
  closeAllTabs: () => Promise<void>;

  handleSshStatus: (
    tabId: string,
    status: ConnectionStatus,
    message?: string,
    meta?: {
      reconnectAttempt?: number;
      reconnectMaxAttempts?: number;
      reconnectNextAt?: number;
    },
  ) => void;
  handleMetricUpdate: (metrics: ServerMetrics) => void;
  handleTransferUpdate: (item: TransferItem) => void;
  clearCompletedTransfers: () => void;

  sftpNavigate: (tabId: string, targetPath: string, silent?: boolean) => Promise<boolean>;
  sftpRefresh: (tabId: string) => Promise<void>;

  addToast: (type: ToastItem['type'], message: string) => void;
  dismissToast: (id: string) => void;
}

const MAX_HISTORY_POINTS = 40;
const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();

const DEFAULT_SETTINGS: AppSettings = {
  terminalFontSize: 14,
  terminalFontFamily: 'Cascadia Mono',
  terminalLineHeight: 1.12,
  terminalTheme: 'nextterm-dark',
  cursorStyle: 'block',
  cursorBlink: false,
  scrollback: 10000,
  monitorIntervalMs: 2000,
  monitorExpanded: false,
  showHiddenFiles: false,
  rightClickPaste: false,
  copyOnSelect: true,
  followTerminalDir: true,
  confirmBeforeClose: true,
  autoReconnect: true,
  compactSessionList: true,
  globalProxy: { type: 'none', host: '127.0.0.1', port: 7890 },
  uiScale: 1,
  sidebarWidth: 304,
};

function makeId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function jumpConfigToInput(list: JumpHostConfig[] | undefined): JumpHostInput[] {
  return (list ?? []).map((j) => ({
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

export const useAppStore = create<AppState>((set, get) => ({
  sessions: [],
  snippets: [],
  settings: DEFAULT_SETTINGS,
  appVersion: '0.1.0',
  tabs: [],
  activeTabId: 'home',
  sidebarVisible: true,
  sidebarTab: 'sessions',
  sidebarWidth: 304,
  monitorVisible: true,
  monitorPaused: false,
  broadcastMode: false,
  settingsModalOpen: false,
  settingsModalTab: 'appearance',
  commandPaletteOpen: false,
  mobaImportModalOpen: false,
  clearSessionsConfirmOpen: false,
  appCloseConfirmOpen: false,
  closeTabsConfirm: null,
  remoteEditor: { open: false },
  closingTabId: null,
  metricsByTab: {},
  historyByTab: {},
  sftpByTab: {},
  transfers: [],
  toasts: [],
  sessionModal: { open: false },
  authPrompt: null,
  hostKeyPrompt: null,

  init: async () => {
    const [sessions, snippets, settings, version] = await Promise.all([
      window.nextTerm.listSessions(),
      window.nextTerm.listSnippets(),
      window.nextTerm.getSettings(),
      window.nextTerm.getAppVersion(),
    ]);
    const merged = { ...DEFAULT_SETTINGS, ...settings };
    window.nextTerm.setZoomFactor(merged.uiScale);
    set({
      sessions,
      snippets,
      settings: merged,
      sidebarWidth: merged.sidebarWidth || 304,
      appVersion: version,
    });
  },

  refreshSessions: async () => {
    const sessions = await window.nextTerm.listSessions();
    set({ sessions });
  },

  saveSession: async (input) => {
    const saved = await window.nextTerm.saveSession(input);
    await get().refreshSessions();
    get().addToast('success', `会话 "${saved.name}" 已保存`);
    return saved;
  },

  deleteSession: async (id) => {
    const target = get().sessions.find((s) => s.id === id);
    await window.nextTerm.deleteSession(id);
    await get().refreshSessions();
    if (target) get().addToast('info', `已删除会话 "${target.name}"`);
  },

  clearAllSessions: async () => {
    const removed = await window.nextTerm.clearAllSessions();
    await get().refreshSessions();
    set({ clearSessionsConfirmOpen: false });
    if (removed > 0) {
      get().addToast('info', `已清空全部 ${removed} 个保存的会话`);
    }
  },

  setAllJumpHostsEnabled: async (enabled) => {
    const count = await window.nextTerm.setAllJumpHostsEnabled(enabled);
    await get().refreshSessions();
    if (count > 0) {
      get().addToast(
        'success',
        enabled
          ? `已为 ${count} 个会话恢复启用 SSH 跳板机`
          : `已为 ${count} 个会话绕过 SSH 跳板机（原跳板配置已保留，随时可恢复）`,
      );
    } else {
      get().addToast(
        'info',
        enabled ? '所有带跳板机的会话已处于启用状态' : '所有会话已处于绕过跳板机状态',
      );
    }
  },

  duplicateSession: async (id) => {
    const copy = await window.nextTerm.duplicateSession(id);
    if (copy) {
      await get().refreshSessions();
      get().addToast('success', `已复制会话 "${copy.name}"`);
    }
  },

  exportSessions: async () => {
    const res = await window.nextTerm.exportSessions();
    if (res.cancelled) return;
    if (res.ok) get().addToast('success', '已导出会话配置文件（不含明文密码）');
    else get().addToast('error', `导出失败: ${res.error || '未知错误'}`);
  },

  importSessions: async () => {
    const res = await window.nextTerm.importSessions();
    if (res.cancelled) return;
    if (res.ok) {
      await get().refreshSessions();
      get().addToast('success', `成功导入 ${res.imported ?? 0} 个会话`);
    } else {
      get().addToast('error', `导入失败: ${res.error || '文件格式错误'}`);
    }
  },

  importSshConfig: async () => {
    const res = await window.nextTerm.importSshConfig();
    if (!res.ok) {
      get().addToast('error', res.error || '未找到 ~/.ssh/config 文件');
      return;
    }
    await get().refreshSessions();
    const imported = res.imported ?? 0;
    const skipped = res.skipped ?? 0;
    if (imported > 0) {
      get().addToast(
        'success',
        `已从 ~/.ssh/config 导入 ${imported} 个会话${skipped > 0 ? `（跳过 ${skipped} 个重复项）` : ''}`,
      );
    } else {
      get().addToast(
        'info',
        skipped > 0
          ? `~/.ssh/config 中的 ${skipped} 个会话已存在，无需重复导入`
          : '~/.ssh/config 中未解析到可用的 Host 配置',
      );
    }
  },

  refreshSnippets: async () => {
    const snippets = await window.nextTerm.listSnippets();
    set({ snippets });
  },

  saveSnippet: async (input) => {
    const saved = await window.nextTerm.saveSnippet(input);
    await get().refreshSnippets();
    get().addToast('success', `快捷命令 "${saved.name}" 已保存`);
    return saved;
  },

  deleteSnippet: async (id) => {
    const ok = await window.nextTerm.deleteSnippet(id);
    if (ok) {
      await get().refreshSnippets();
      get().addToast('info', '已删除快捷命令');
    }
  },

  updateSettings: async (patch) => {
    const updated = await window.nextTerm.updateSettings(patch);
    const merged = { ...DEFAULT_SETTINGS, ...updated };
    if (patch.uiScale !== undefined) {
      window.nextTerm.setZoomFactor(merged.uiScale);
    }
    set({ settings: merged });
  },

  setActiveTab: (id) => set({ activeTabId: id }),

  reorderTabs: (fromId, toId) => {
    if (fromId === toId) return;
    set((state) => {
      const fromIdx = state.tabs.findIndex((t) => t.id === fromId);
      const toIdx = state.tabs.findIndex((t) => t.id === toId);
      if (fromIdx < 0 || toIdx < 0) return state;
      const next = state.tabs.slice();
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { tabs: next };
    });
  },

  setSidebarVisible: (visible) => set({ sidebarVisible: visible }),
  setSidebarTab: (tab) => set({ sidebarTab: tab }),
  setSidebarWidth: (width) => set({ sidebarWidth: Math.max(230, Math.min(560, width)) }),
  setMonitorVisible: (visible) => set({ monitorVisible: visible }),
  setMonitorPaused: (paused) => set({ monitorPaused: paused }),
  setTabMonitorEnabled: (tabId, enabled) =>
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === tabId ? { ...t, monitorEnabled: enabled } : t)),
    })),
  setBroadcastMode: (enabled) => {
    set({ broadcastMode: enabled });
    get().addToast(
      'info',
      enabled
        ? '已开启多标签同步广播模式：键盘输入将同步发送到全部已连接终端'
        : '已关闭多标签同步广播模式',
    );
  },
  setSettingsModalOpen: (open, tab) =>
    set((state) => ({
      settingsModalOpen: open,
      settingsModalTab: tab ?? state.settingsModalTab,
    })),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setMobaImportModalOpen: (open) => set({ mobaImportModalOpen: open }),
  setClearSessionsConfirmOpen: (open) => set({ clearSessionsConfirmOpen: open }),
  setAppCloseConfirmOpen: (open) => set({ appCloseConfirmOpen: open }),
  cancelCloseTabsConfirm: () => set({ closeTabsConfirm: null }),
  openRemoteEditor: (tabId, remotePath, fileName) =>
    set({ remoteEditor: { open: true, tabId, remotePath, fileName } }),
  closeRemoteEditor: () => set({ remoteEditor: { open: false } }),
  sendCommandToTerminal: (command, autoExecute, forceBroadcast = false) => {
    const state = get();
    const payload = autoExecute ? `${command}\r` : command;
    const connectedTabs = state.tabs.filter((t) => t.status === 'connected');
    if (forceBroadcast || state.broadcastMode) {
      if (connectedTabs.length === 0) {
        state.addToast('error', '当前没有已连接的 SSH 终端');
        return;
      }
      for (const t of connectedTabs) {
        window.nextTerm.sshWrite(t.id, payload);
      }
      state.addToast('info', `已向 ${connectedTabs.length} 台服务器发送命令`);
      return;
    }
    const active = state.tabs.find((t) => t.id === state.activeTabId);
    if (!active || active.status !== 'connected') {
      state.addToast('error', '请先切换到已连接的 SSH 终端标签');
      return;
    }
    window.nextTerm.sshWrite(active.id, payload);
  },

  openSessionModal: (editing, defaultGroup, initialSection) =>
    set({ sessionModal: { open: true, editing, defaultGroup, initialSection } }),
  closeSessionModal: () => set({ sessionModal: { open: false } }),
  closeAuthPrompt: () => set({ authPrompt: null }),
  closeHostKeyPrompt: () => set({ hostKeyPrompt: null }),

  connectSession: async (session) => {
    const tabId = makeId();
    const jumpInputs = jumpConfigToInput(session.jumpHosts);
    const jumpsEnabled = session.jumpHostsEnabled ?? true;
    const activeJumps = jumpsEnabled ? jumpInputs : [];
    const tab: TerminalTab = {
      id: tabId,
      title: session.name,
      sessionId: session.id,
      host: session.host,
      port: session.port,
      username: session.username,
      authType: session.authType,
      privateKeyPath: session.privateKeyPath,
      keepaliveInterval: session.keepaliveInterval || 15000,
      monitorEnabled: session.monitorEnabled ?? true,
      defaultRemoteDir: session.defaultRemoteDir,
      jumpHosts: activeJumps,
      jumpHostsEnabled: jumpsEnabled,
      proxyMode: session.proxyMode ?? 'global',
      proxy: session.proxy,
      color: session.color,
      status: 'connecting',
      statusMessage:
        activeJumps.length > 0
          ? `正在通过跳板机连接 ${session.username}@${session.host}:${session.port}...`
          : `正在连接 ${session.username}@${session.host}:${session.port}...`,
    };

    set((state) => ({
      tabs: [...state.tabs, tab],
      activeTabId: tabId,
    }));

    const req: ConnectRequest = {
      tabId,
      sessionId: session.id,
      host: session.host,
      port: session.port,
      username: session.username,
      authType: session.authType,
      privateKeyPath: session.privateKeyPath,
      jumpHosts: jumpInputs,
      jumpHostsEnabled: jumpsEnabled,
      proxyMode: session.proxyMode ?? 'global',
      proxy: session.proxy,
      keepaliveInterval: session.keepaliveInterval || 15000,
      cols: 120,
      rows: 32,
    };
    await get().runConnect(req);
  },

  quickConnect: async (params) => {
    let savedSession: SessionConfig | undefined;
    if (params.saveAsSession) {
      savedSession = await get().saveSession({
        name: params.sessionName?.trim() || `${params.username}@${params.host}`,
        group: params.group?.trim() || '',
        host: params.host,
        port: params.port,
        username: params.username,
        authType: params.authType,
        saveSecret: Boolean(params.saveSecret),
        password: params.password,
        privateKeyPath: params.privateKeyPath,
        passphrase: params.passphrase,
        jumpHosts: params.jumpHosts,
      });
    }

    const tabId = makeId();
    const title = savedSession?.name || params.sessionName?.trim() || `${params.username}@${params.host}`;
    const jumpInputs = savedSession
      ? jumpConfigToInput(savedSession.jumpHosts)
      : params.jumpHosts ?? [];
    const tab: TerminalTab = {
      id: tabId,
      title,
      sessionId: savedSession?.id,
      host: params.host.trim(),
      port: params.port || 22,
      username: params.username.trim(),
      authType: params.authType,
      privateKeyPath: params.privateKeyPath?.trim() || undefined,
      keepaliveInterval: 15000,
      monitorEnabled: savedSession?.monitorEnabled ?? true,
      jumpHosts: jumpInputs,
      jumpHostsEnabled: true,
      proxyMode: 'global',
      color: savedSession?.color,
      status: 'connecting',
      statusMessage:
        jumpInputs.length > 0
          ? `正在通过跳板机连接 ${params.username}@${params.host}:${params.port || 22}...`
          : `正在连接 ${params.username}@${params.host}:${params.port || 22}...`,
    };

    set((state) => ({
      tabs: [...state.tabs, tab],
      activeTabId: tabId,
    }));

    const req: ConnectRequest = {
      tabId,
      sessionId: savedSession?.id,
      host: tab.host,
      port: tab.port,
      username: tab.username,
      authType: tab.authType,
      password: params.password,
      privateKeyPath: tab.privateKeyPath,
      passphrase: params.passphrase,
      jumpHosts: params.jumpHosts ?? jumpInputs,
      keepaliveInterval: tab.keepaliveInterval,
      cols: 120,
      rows: 32,
    };
    await get().runConnect(req);
  },

  runConnect: async (req) => {
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === req.tabId
          ? {
              ...t,
              status: 'connecting',
              statusMessage:
                (req.jumpHosts?.length ?? 0) > 0
                  ? `正在经由跳板机连接 ${req.username}@${req.host}:${req.port}...`
                  : `正在连接 ${req.username}@${req.host}:${req.port}...`,
            }
          : t,
      ),
    }));

    const res = await window.nextTerm.sshConnect(req);
    if (res.ok) {
      await get().refreshSessions();
      return;
    }

    const tab = get().tabs.find((t) => t.id === req.tabId);
    if (!tab) return;

    if (res.code === 'AUTH_REQUIRED') {
      const target: AuthPromptTarget = res.authTarget ?? {
        hopIndex: -1,
        isJumpHost: false,
        label: '目标服务器',
        host: req.host,
        port: req.port,
        username: req.username,
        authType: req.authType,
      };
      const alreadyTried =
        target.isJumpHost
          ? Boolean(
              req.jumpHosts?.[target.hopIndex]?.password ||
                req.jumpHosts?.[target.hopIndex]?.passphrase,
            )
          : Boolean(req.password || req.passphrase);

      set({
        authPrompt: {
          tabId: req.tabId,
          title: tab.title,
          target,
          error: alreadyTried ? res.error : undefined,
          request: req,
        },
      });
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === req.tabId ? { ...t, status: 'disconnected', statusMessage: '等待输入认证凭据' } : t,
        ),
      }));
      return;
    }

    if (res.code === 'HOST_KEY_MISMATCH' && res.hostKeyMismatch) {
      set({
        hostKeyPrompt: {
          tabId: req.tabId,
          info: res.hostKeyMismatch,
          request: req,
        },
      });
      return;
    }

    get().addToast('error', `连接失败 (${tab.title}): ${res.error || '未知错误'}`);
  },

  reconnectTab: async (tabId) => {
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!tab) return;
    // Reload latest saved session config if linked
    const latestSession = tab.sessionId
      ? get().sessions.find((s) => s.id === tab.sessionId)
      : undefined;
    const jumpsEnabled = latestSession ? latestSession.jumpHostsEnabled : tab.jumpHostsEnabled;
    const rawJumps = latestSession ? jumpConfigToInput(latestSession.jumpHosts) : tab.jumpHosts;
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              jumpHosts: jumpsEnabled ? rawJumps : [],
              jumpHostsEnabled: jumpsEnabled,
              proxyMode: latestSession?.proxyMode ?? tab.proxyMode,
              proxy: latestSession?.proxy ?? tab.proxy,
            }
          : t,
      ),
    }));
    const req: ConnectRequest = {
      tabId: tab.id,
      sessionId: tab.sessionId,
      host: latestSession?.host ?? tab.host,
      port: latestSession?.port ?? tab.port,
      username: latestSession?.username ?? tab.username,
      authType: latestSession?.authType ?? tab.authType,
      privateKeyPath: latestSession?.privateKeyPath ?? tab.privateKeyPath,
      jumpHosts: rawJumps,
      jumpHostsEnabled: jumpsEnabled,
      proxyMode: latestSession?.proxyMode ?? tab.proxyMode,
      proxy: latestSession?.proxy ?? tab.proxy,
      keepaliveInterval: latestSession?.keepaliveInterval ?? tab.keepaliveInterval,
      cols: 120,
      rows: 32,
    };
    await get().runConnect(req);
  },

  duplicateTab: async (tabId) => {
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!tab) return;
    if (tab.sessionId) {
      const session = get().sessions.find((s) => s.id === tab.sessionId);
      if (session) {
        await get().connectSession(session);
        return;
      }
    }
    await get().quickConnect({
      host: tab.host,
      port: tab.port,
      username: tab.username,
      authType: tab.authType,
      privateKeyPath: tab.privateKeyPath,
      jumpHosts: tab.jumpHosts,
      sessionName: tab.title,
    });
  },

  requestCloseTab: (tabId) => {
    const state = get();
    const tab = state.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    if (
      state.settings.confirmBeforeClose &&
      (tab.status === 'connected' || tab.status === 'connecting' || tab.status === 'reconnecting')
    ) {
      set({ closingTabId: tabId });
      return;
    }
    void state.closeTab(tabId);
  },

  requestCloseOtherTabs: (keepTabId) => {
    const state = get();
    const targets = state.tabs.filter((t) => t.id !== keepTabId);
    if (targets.length === 0) return;
    const hasActive = targets.some(
      (t) => t.status === 'connected' || t.status === 'connecting' || t.status === 'reconnecting',
    );
    if (state.settings.confirmBeforeClose && hasActive) {
      set({ closeTabsConfirm: { mode: 'other', keepTabId } });
      return;
    }
    void state.closeOtherTabs(keepTabId);
  },

  requestCloseAllTabs: () => {
    const state = get();
    if (state.tabs.length === 0) return;
    const hasActive = state.tabs.some(
      (t) => t.status === 'connected' || t.status === 'connecting' || t.status === 'reconnecting',
    );
    if (state.settings.confirmBeforeClose && hasActive) {
      set({ closeTabsConfirm: { mode: 'all' } });
      return;
    }
    void state.closeAllTabs();
  },

  cancelCloseTab: () => set({ closingTabId: null }),

  closeTab: async (tabId) => {
    set((state) => (state.closingTabId === tabId ? { closingTabId: null } : state));
    await window.nextTerm.sshDisconnect(tabId);
    terminalBus.clear(tabId);

    set((state) => {
      const idx = state.tabs.findIndex((t) => t.id === tabId);
      const nextTabs = state.tabs.filter((t) => t.id !== tabId);
      let nextActive = state.activeTabId;
      if (state.activeTabId === tabId) {
        if (nextTabs.length === 0) {
          nextActive = 'home';
        } else {
          const fallbackIdx = Math.max(0, idx - 1);
          nextActive = nextTabs[fallbackIdx].id;
        }
      }
      const nextMetrics = { ...state.metricsByTab };
      delete nextMetrics[tabId];
      const nextHistory = { ...state.historyByTab };
      delete nextHistory[tabId];
      const nextSftp = { ...state.sftpByTab };
      delete nextSftp[tabId];

      return {
        tabs: nextTabs,
        activeTabId: nextActive,
        metricsByTab: nextMetrics,
        historyByTab: nextHistory,
        sftpByTab: nextSftp,
      };
    });
  },

  closeOtherTabs: async (keepTabId) => {
    set({ closeTabsConfirm: null });
    const toClose = get()
      .tabs.filter((t) => t.id !== keepTabId)
      .map((t) => t.id);
    for (const id of toClose) {
      await get().closeTab(id);
    }
    set({ activeTabId: keepTabId });
  },

  closeAllTabs: async () => {
    set({ closeTabsConfirm: null });
    const ids = get().tabs.map((t) => t.id);
    for (const id of ids) {
      await get().closeTab(id);
    }
    set({ activeTabId: 'home' });
  },

  handleSshStatus: (tabId, status, message, meta) => {
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              status,
              statusMessage: message ?? (status === 'connected' ? '已连接' : t.statusMessage),
              reconnectAttempt: status === 'reconnecting' ? meta?.reconnectAttempt : undefined,
              reconnectMaxAttempts:
                status === 'reconnecting' ? meta?.reconnectMaxAttempts : undefined,
              reconnectNextAt: status === 'reconnecting' ? meta?.reconnectNextAt : undefined,
            }
          : t,
      ),
    }));

    if (status === 'connected') {
      const state = get();
      const tab = state.tabs.find((t) => t.id === tabId);
      const existingSftp = state.sftpByTab[tabId];
      if (state.activeTabId === tabId && state.sidebarTab === 'sftp') {
        if (!existingSftp?.initialized) {
          void get().sftpNavigate(tabId, tab?.defaultRemoteDir || '~');
        } else {
          void get().sftpRefresh(tabId);
        }
      }
    }
  },

  handleMetricUpdate: (metrics) => {
    set((state) => {
      const prevHist = state.historyByTab[metrics.tabId] ?? [];
      const nextHist = metrics.supported
        ? [
            ...prevHist,
            {
              cpu: metrics.cpuPercent,
              mem: metrics.memUsedPercent,
              rx: metrics.netRxBytesPerSec,
              tx: metrics.netTxBytesPerSec,
            },
          ].slice(-MAX_HISTORY_POINTS)
        : prevHist;

      return {
        metricsByTab: { ...state.metricsByTab, [metrics.tabId]: metrics },
        historyByTab: { ...state.historyByTab, [metrics.tabId]: nextHist },
      };
    });
  },

  handleTransferUpdate: (item) => {
    const prev = get().transfers.find((t) => t.id === item.id);
    set((state) => {
      const exists = state.transfers.some((t) => t.id === item.id);
      const transfers = exists
        ? state.transfers.map((t) => (t.id === item.id ? item : t))
        : [item, ...state.transfers].slice(0, 60);
      return { transfers };
    });

    if (item.status === 'completed' && prev?.status !== 'completed') {
      if (item.direction === 'upload') {
        const existingTimer = refreshTimers.get(item.tabId);
        if (existingTimer) clearTimeout(existingTimer);
        refreshTimers.set(
          item.tabId,
          setTimeout(() => {
            refreshTimers.delete(item.tabId);
            const sftpState = get().sftpByTab[item.tabId];
            if (sftpState?.initialized) {
              void get().sftpRefresh(item.tabId);
            }
          }, 350),
        );
      } else {
        get().addToast('success', `下载完成: ${item.fileName}`);
      }
    } else if (item.status === 'failed' && prev?.status !== 'failed') {
      get().addToast('error', `${item.direction === 'upload' ? '上传' : '下载'}失败 (${item.fileName}): ${item.error || '错误'}`);
    }
  },

  clearCompletedTransfers: () => {
    set((state) => ({
      transfers: state.transfers.filter(
        (t) => t.status === 'queued' || t.status === 'transferring',
      ),
    }));
  },

  sftpNavigate: async (tabId, targetPath, silent = false) => {
    if (!silent) {
      set((state) => ({
        sftpByTab: {
          ...state.sftpByTab,
          [tabId]: {
            cwd: state.sftpByTab[tabId]?.cwd ?? '/',
            entries: state.sftpByTab[tabId]?.entries ?? [],
            loading: true,
            error: undefined,
            initialized: true,
          },
        },
      }));
    }

    const res = await window.nextTerm.sftpList(tabId, targetPath);
    if (!res.ok && silent) {
      return false;
    }

    set((state) => ({
      sftpByTab: {
        ...state.sftpByTab,
        [tabId]: {
          cwd: res.ok ? res.cwd : state.sftpByTab[tabId]?.cwd ?? targetPath,
          entries: res.ok ? res.entries : state.sftpByTab[tabId]?.entries ?? [],
          loading: false,
          error: res.ok ? undefined : res.error || '无法读取目录',
          initialized: true,
        },
      },
    }));
    return res.ok;
  },

  sftpRefresh: async (tabId) => {
    const cwd = get().sftpByTab[tabId]?.cwd || '~';
    await get().sftpNavigate(tabId, cwd);
  },

  addToast: (type, message) => {
    const id = makeId();
    set((state) => ({ toasts: [...state.toasts.slice(-4), { id, type, message }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 3600);
  },

  dismissToast: (id) => {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },
}));
