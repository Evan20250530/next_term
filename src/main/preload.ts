import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron';
import type {
  AppSettings,
  ConnectRequest,
  NextTermAPI,
  ServerMetrics,
  SessionInput,
  SshDataEvent,
  SshStatusEvent,
  TransferItem,
} from '../shared/types';

const api: NextTermAPI = {
  // Sessions
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  saveSession: (input: SessionInput) => ipcRenderer.invoke('sessions:save', input),
  deleteSession: (id: string) => ipcRenderer.invoke('sessions:delete', id),
  duplicateSession: (id: string) => ipcRenderer.invoke('sessions:duplicate', id),
  exportSessions: () => ipcRenderer.invoke('sessions:export'),
  importSessions: () => ipcRenderer.invoke('sessions:import'),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),

  // SSH
  sshConnect: (req: ConnectRequest) => ipcRenderer.invoke('ssh:connect', req),
  sshWrite: (tabId: string, data: string) => ipcRenderer.send('ssh:write', tabId, data),
  sshResize: (tabId: string, cols: number, rows: number) =>
    ipcRenderer.send('ssh:resize', tabId, cols, rows),
  sshDisconnect: (tabId: string) => ipcRenderer.invoke('ssh:disconnect', tabId),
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
  setZoomFactor: (factor: number) => {
    const clamped = Math.max(0.85, Math.min(1.75, Number.isFinite(factor) ? factor : 1));
    webFrame.setZoomFactor(clamped);
  },
  openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),
  getAppVersion: () => ipcRenderer.invoke('app:version'),
};

contextBridge.exposeInMainWorld('nextTerm', api);
