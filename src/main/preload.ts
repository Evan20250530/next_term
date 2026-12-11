import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron';
import type {
  AppSettings,
  ConnectRequest,
  NextTermAPI,
  ProxyConfig,
  ServerMetrics,
  SessionInput,
  SnippetInput,
  SshDataEvent,
  SshStatusEvent,
  TransferItem,
} from '../shared/types';

const api: NextTermAPI = {
  platform: process.platform,

  // Sessions
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  saveSession: (input: SessionInput) => ipcRenderer.invoke('sessions:save', input),
  deleteSession: (id: string) => ipcRenderer.invoke('sessions:delete', id),
  clearAllSessions: () => ipcRenderer.invoke('sessions:clear-all'),
  setAllJumpHostsEnabled: (enabled: boolean) =>
    ipcRenderer.invoke('sessions:set-all-jumps-enabled', enabled),
  duplicateSession: (id: string) => ipcRenderer.invoke('sessions:duplicate', id),
  exportSessions: () => ipcRenderer.invoke('sessions:export'),
  importSessions: () => ipcRenderer.invoke('sessions:import'),
  importSshConfig: () => ipcRenderer.invoke('sessions:import-ssh-config'),
  detectMobaXtermConfig: () => ipcRenderer.invoke('moba:detect'),
  previewMobaXtermConfig: (filePath?: string) => ipcRenderer.invoke('moba:preview', filePath),
  importMobaXtermSessions: (
    entries: SessionInput[],
    options?: { skipDuplicates?: boolean; groupPrefix?: string },
  ) => ipcRenderer.invoke('moba:import-selected', entries, options),

  // Snippets
  listSnippets: () => ipcRenderer.invoke('snippets:list'),
  saveSnippet: (input: SnippetInput) => ipcRenderer.invoke('snippets:save', input),
  deleteSnippet: (id: string) => ipcRenderer.invoke('snippets:delete', id),

  // Known Hosts
  listKnownHosts: () => ipcRenderer.invoke('known-hosts:list'),
  removeKnownHost: (hostKeyId: string) => ipcRenderer.invoke('known-hosts:remove', hostKeyId),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),

  // SSH
  sshConnect: (req: ConnectRequest) => ipcRenderer.invoke('ssh:connect', req),
  sshTestConnection: (req: ConnectRequest) => ipcRenderer.invoke('ssh:test', req),
  testProxy: (proxy: ProxyConfig) => ipcRenderer.invoke('proxy:test', proxy),
  sshWrite: (tabId: string, data: string) => ipcRenderer.send('ssh:write', tabId, data),
  sshResize: (tabId: string, cols: number, rows: number) =>
    ipcRenderer.send('ssh:resize', tabId, cols, rows),
  sshDisconnect: (tabId: string) => ipcRenderer.invoke('ssh:disconnect', tabId),
  sshCancelReconnect: (tabId: string) => ipcRenderer.invoke('ssh:cancel-reconnect', tabId),
  sshRetryReconnectNow: (tabId?: string) => ipcRenderer.invoke('ssh:retry-reconnect-now', tabId),
  onSshData: (cb: (event: SshDataEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: SshDataEvent) => cb(payload);
    ipcRenderer.on('ssh:data', listener);
    return () => ipcRenderer.removeListener('ssh:data', listener);
  },
  onSshStatus: (cb: (event: SshStatusEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: SshStatusEvent) => cb(payload);
    ipcRenderer.on('ssh:status', listener);
    return () => ipcRenderer.removeListener('ssh:status', listener);
  },

  // SFTP
  sftpHome: (tabId: string) => ipcRenderer.invoke('sftp:home', tabId),
  sftpList: (tabId: string, remotePath: string) =>
    ipcRenderer.invoke('sftp:list', tabId, remotePath),
  sftpMkdir: (tabId: string, remotePath: string) =>
    ipcRenderer.invoke('sftp:mkdir', tabId, remotePath),
  sftpCreateFile: (tabId: string, remotePath: string) =>
    ipcRenderer.invoke('sftp:create-file', tabId, remotePath),
  sftpReadText: (tabId: string, remotePath: string) =>
    ipcRenderer.invoke('sftp:read-text', tabId, remotePath),
  sftpWriteText: (tabId: string, remotePath: string, content: string) =>
    ipcRenderer.invoke('sftp:write-text', tabId, remotePath, content),
  sftpChmod: (tabId: string, remotePath: string, mode: number) =>
    ipcRenderer.invoke('sftp:chmod', tabId, remotePath, mode),
  sftpRename: (tabId: string, oldPath: string, newPath: string) =>
    ipcRenderer.invoke('sftp:rename', tabId, oldPath, newPath),
  sftpDelete: (tabId: string, remotePath: string, isDirectory: boolean) =>
    ipcRenderer.invoke('sftp:delete', tabId, remotePath, isDirectory),
  sftpUploadFiles: (tabId: string, remoteDir: string, localPaths: string[]) =>
    ipcRenderer.invoke('sftp:upload', tabId, remoteDir, localPaths),
  sftpDownloadFile: (tabId: string, remotePath: string, suggestedName: string, isDirectory = false) =>
    ipcRenderer.invoke('sftp:download', tabId, remotePath, suggestedName, isDirectory),
  sftpDownloadBatch: (tabId, items) =>
    ipcRenderer.invoke('sftp:download-batch', tabId, items),
  sftpCancelTransfer: (transferId: string) =>
    ipcRenderer.invoke('sftp:cancel-transfer', transferId),
  onTransferUpdate: (cb: (item: TransferItem) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: TransferItem) => cb(payload);
    ipcRenderer.on('sftp:transfer', listener);
    return () => ipcRenderer.removeListener('sftp:transfer', listener);
  },

  // Monitor
  monitorStart: (tabId: string, intervalMs: number) =>
    ipcRenderer.invoke('monitor:start', tabId, intervalMs),
  monitorStop: (tabId: string) => ipcRenderer.invoke('monitor:stop', tabId),
  onMonitorUpdate: (cb: (metrics: ServerMetrics) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: ServerMetrics) => cb(payload);
    ipcRenderer.on('monitor:update', listener);
    return () => ipcRenderer.removeListener('monitor:update', listener);
  },

  // Native Dialogs & File Utilities
  pickPrivateKeyFile: () => ipcRenderer.invoke('dialog:pick-key'),
  pickUploadFiles: () => ipcRenderer.invoke('dialog:pick-upload-files'),
  pickUploadFolder: () => ipcRenderer.invoke('dialog:pick-upload-folder'),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  showItemInFolder: (localPath: string) => ipcRenderer.invoke('app:show-item', localPath),
  saveTerminalLog: (suggestedName: string, content: string) =>
    ipcRenderer.invoke('app:save-log', suggestedName, content),
  setZoomFactor: (factor: number) => {
    const clamped = Math.max(0.85, Math.min(1.5, Number.isFinite(factor) ? factor : 1));
    webFrame.setZoomFactor(clamped);
  },
  openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),
  getAppVersion: () => ipcRenderer.invoke('app:version'),
  confirmAppClose: () => ipcRenderer.invoke('app:confirm-close'),
  onAppCloseRequested: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on('app:close-requested', listener);
    return () => ipcRenderer.removeListener('app:close-requested', listener);
  },
};

contextBridge.exposeInMainWorld('nextTerm', api);
