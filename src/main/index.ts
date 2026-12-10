import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell } from 'electron';
import type { AppSettings, ConnectRequest, SessionInput } from '../shared/types';
import { MonitorService } from './monitor-service';
import { SessionStore } from './session-store';
import { SftpService } from './sftp-service';
import { SshManager } from './ssh-manager';

let mainWindow: BrowserWindow | null = null;
let sessionStore: SessionStore;
let sshManager: SshManager;
let sftpService: SftpService;
let monitorService: MonitorService;

// Ensure crisp HiDPI Per-Monitor rendering on Windows 10/11 2K/4K displays
app.commandLine.appendSwitch('high-dpi-support', '1');

function sendToRenderer(channel: string, payload: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const wc = mainWindow.webContents;
  if (!wc || wc.isDestroyed()) return;
  wc.send(channel, payload);
}

function getDefaultSshDir(): string | undefined {
  const sshDir = path.join(os.homedir(), '.ssh');
  return fs.existsSync(sshDir) ? sshDir : os.homedir();
}

function createWindow(): void {
  const iconPath = path.resolve(__dirname, '../../build/icon.png');
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    title: 'NextTerm',
    backgroundColor: '#0d1117',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // Minimal hidden menu so Alt/F12 DevTools works while keeping a clean window chrome
  Menu.setApplicationMenu(null);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.NEXTTERM_DEV_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.resolve(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  // Sessions
  ipcMain.handle('sessions:list', () => sessionStore.listSessions());
  ipcMain.handle('sessions:save', (_e, input: SessionInput) => sessionStore.saveSession(input));
  ipcMain.handle('sessions:delete', (_e, id: string) => sessionStore.deleteSession(id));
  ipcMain.handle('sessions:duplicate', (_e, id: string) => sessionStore.duplicateSession(id));
  ipcMain.handle('sessions:export', async () => {
    if (!mainWindow) return { ok: false, error: 'Window unavailable' };
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '导出 NextTerm 会话配置',
      defaultPath: path.join(app.getPath('documents'), 'nextterm-sessions.json'),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { ok: true, cancelled: true };
    try {
      fs.writeFileSync(res.filePath, sessionStore.exportSessionsJson(), 'utf8');
      return { ok: true, filePath: res.filePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('sessions:import', async () => {
    if (!mainWindow) return { ok: false, error: 'Window unavailable' };
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '导入 NextTerm 会话配置',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: true, cancelled: true };
    try {
      const raw = fs.readFileSync(res.filePaths[0], 'utf8');
      const imported = sessionStore.importSessionsJson(raw);
      return { ok: true, imported };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Settings
  ipcMain.handle('settings:get', () => sessionStore.getSettings());
  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) =>
    sessionStore.updateSettings(patch),
  );

  // SSH
  ipcMain.handle('ssh:connect', (_e, req: ConnectRequest) => sshManager.connect(req));
  ipcMain.on('ssh:write', (_e, tabId: string, data: string) => sshManager.write(tabId, data));
  ipcMain.on('ssh:resize', (_e, tabId: string, cols: number, rows: number) =>
    sshManager.resize(tabId, cols, rows),
  );
  ipcMain.handle('ssh:disconnect', async (_e, tabId: string) => {
    monitorService.stop(tabId);
    sftpService.cancelAllForTab(tabId);
    await sshManager.disconnect(tabId);
  });

  // SFTP
  ipcMain.handle('sftp:home', (_e, tabId: string) => sftpService.getHomeDir(tabId));
  ipcMain.handle('sftp:list', (_e, tabId: string, remotePath: string) =>
    sftpService.listDir(tabId, remotePath),
  );
  ipcMain.handle('sftp:mkdir', (_e, tabId: string, remotePath: string) =>
    sftpService.mkdir(tabId, remotePath),
  );
  ipcMain.handle('sftp:create-file', (_e, tabId: string, remotePath: string) =>
    sftpService.createFile(tabId, remotePath),
  );
  ipcMain.handle('sftp:rename', (_e, tabId: string, oldPath: string, newPath: string) =>
    sftpService.rename(tabId, oldPath, newPath),
  );
  ipcMain.handle(
    'sftp:delete',
    (_e, tabId: string, remotePath: string, isDirectory: boolean) =>
      sftpService.deletePath(tabId, remotePath, isDirectory),
  );
  ipcMain.handle(
    'sftp:upload',
    (_e, tabId: string, remoteDir: string, localPaths: string[]) =>
      sftpService.uploadPaths(tabId, remoteDir, localPaths),
  );
  ipcMain.handle(
    'sftp:download',
    async (_e, tabId: string, remotePath: string, suggestedName: string, isDirectory = false) => {
      if (!mainWindow) return { ok: false, error: 'Window unavailable' };
      if (isDirectory) {
        const res = await dialog.showOpenDialog(mainWindow, {
          title: `Select destination folder for "${suggestedName}"`,
          properties: ['openDirectory', 'createDirectory'],
        });
        if (res.canceled || res.filePaths.length === 0) {
          return { ok: true, cancelled: true };
        }
        const target = path.join(res.filePaths[0], suggestedName);
        return sftpService.downloadPath(tabId, remotePath, target);
      } else {
        const res = await dialog.showSaveDialog(mainWindow, {
          title: 'Save Downloaded File',
          defaultPath: path.join(app.getPath('downloads'), suggestedName),
        });
        if (res.canceled || !res.filePath) {
          return { ok: true, cancelled: true };
        }
        return sftpService.downloadPath(tabId, remotePath, res.filePath);
      }
    },
  );
  ipcMain.handle(
    'sftp:download-batch',
    async (
      _e,
      tabId: string,
      items: Array<{ remotePath: string; name: string; isDirectory: boolean }>,
    ) => {
      if (!mainWindow) return { ok: false, error: 'Window unavailable' };
      if (!items.length) return { ok: true, started: 0 };
      const res = await dialog.showOpenDialog(mainWindow, {
        title: `Select destination folder for ${items.length} item(s)`,
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || res.filePaths.length === 0) {
        return { ok: true, cancelled: true };
      }
      const baseDir = res.filePaths[0];
      let started = 0;
      for (const item of items) {
        const target = path.join(baseDir, item.name);
        const r = await sftpService.downloadPath(tabId, item.remotePath, target);
        if (r.ok) started += r.started;
      }
      return { ok: true, started };
    },
  );
  ipcMain.handle('sftp:cancel-transfer', (_e, transferId: string) =>
    sftpService.cancelTransfer(transferId),
  );

  // Monitor
  ipcMain.handle('monitor:start', (_e, tabId: string, intervalMs: number) => {
    monitorService.start(tabId, intervalMs);
  });
  ipcMain.handle('monitor:stop', (_e, tabId: string) => {
    monitorService.stop(tabId);
  });

  // Native Dialogs
  ipcMain.handle('dialog:pick-key', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select SSH Private Key',
      defaultPath: getDefaultSshDir(),
      properties: ['openFile', 'showHiddenFiles'],
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });

  ipcMain.handle('dialog:pick-upload-files', async () => {
    if (!mainWindow) return [];
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Files to Upload',
      properties: ['openFile', 'multiSelections'],
    });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle('dialog:pick-upload-folder', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Folder to Upload',
      properties: ['openDirectory'],
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });

  ipcMain.handle('app:show-item', (_e, localPath: string) => {
    if (typeof localPath === 'string' && localPath && fs.existsSync(localPath)) {
      shell.showItemInFolder(localPath);
    }
  });

  ipcMain.handle('app:open-external', async (_e, url: string) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      await shell.openExternal(url);
    }
  });

  ipcMain.handle('app:version', () => app.getVersion());
}

app.whenReady().then(() => {
  const dataDir = path.join(app.getPath('userData'), 'next-term-data');
  sessionStore = new SessionStore(dataDir, safeStorage);
  sshManager = new SshManager(sessionStore, {
    onData: (ev) => sendToRenderer('ssh:data', ev),
    onStatus: (ev) => {
      if (ev.status === 'disconnected' || ev.status === 'error') {
        monitorService?.stop(ev.tabId);
      }
      sendToRenderer('ssh:status', ev);
    },
  });
  sftpService = new SftpService(sshManager, (item) => sendToRenderer('sftp:transfer', item));
  monitorService = new MonitorService(sshManager, (metrics) =>
    sendToRenderer('monitor:update', metrics),
  );

  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

let isQuitting = false;
app.on('before-quit', () => {
  if (isQuitting) return;
  isQuitting = true;
  monitorService?.stopAll();
  void sshManager?.disconnectAll();
});
