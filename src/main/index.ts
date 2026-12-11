import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, screen, shell } from 'electron';
import type {
  AppSettings,
  ConnectRequest,
  ProxyConfig,
  SessionInput,
  SnippetInput,
  WindowBounds,
} from '../shared/types';
import { MonitorService } from './monitor-service';
import { detectDefaultMobaXtermConfigPath, loadMobaXtermFile } from './mobaxterm-parser';
import { testProxyReachable } from './proxy-tunnel';
import { SessionStore } from './session-store';
import { SftpService } from './sftp-service';
import { loadDefaultSshConfig } from './ssh-config-parser';
import { SshManager } from './ssh-manager';

let mainWindow: BrowserWindow | null = null;
let allowWindowClose = false;
let sessionStore: SessionStore;
let sshManager: SshManager;
let sftpService: SftpService;
let monitorService: MonitorService;

// Ensure crisp HiDPI Per-Monitor rendering and crisp non-drifting scrolling on Windows
app.commandLine.appendSwitch('high-dpi-support', '1');
app.commandLine.appendSwitch('disable-smooth-scrolling');

// Ensure a single NextTerm instance per userData profile; refocus existing window on relaunch
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  });
}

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

function resolveInitialBounds(): WindowBounds {
  const primary = screen.getPrimaryDisplay().workArea;
  const defaultWidth = Math.min(1400, Math.max(1024, primary.width - 120));
  const defaultHeight = Math.min(880, Math.max(660, primary.height - 80));

  try {
    const saved = sessionStore.getWindowBounds();
    if (!saved || !Number.isFinite(saved.width) || !Number.isFinite(saved.height)) {
      return { width: defaultWidth, height: defaultHeight };
    }

    const width = Math.max(960, Math.min(Math.round(saved.width), primary.width));
    const height = Math.max(620, Math.min(Math.round(saved.height), primary.height));
    if (
      typeof saved.x === 'number' &&
      typeof saved.y === 'number' &&
      Number.isFinite(saved.x) &&
      Number.isFinite(saved.y) &&
      saved.x > -10000 &&
      saved.y > -10000
    ) {
      const display = screen.getDisplayMatching({
        x: Math.round(saved.x),
        y: Math.round(saved.y),
        width,
        height,
      });
      const wa = display.workArea;
      const clampedW = Math.min(width, wa.width);
      const clampedH = Math.min(height, wa.height);
      const clampedX = Math.max(wa.x, Math.min(Math.round(saved.x), wa.x + wa.width - 200));
      const clampedY = Math.max(wa.y, Math.min(Math.round(saved.y), wa.y + wa.height - 120));
      return {
        x: clampedX,
        y: clampedY,
        width: clampedW,
        height: clampedH,
        maximized: Boolean(saved.maximized),
      };
    }
    return { width, height, maximized: Boolean(saved.maximized) };
  } catch {
    return { width: defaultWidth, height: defaultHeight };
  }
}

function syncTitleBarOverlayHeight(scale: number): void {
  if (process.platform !== 'win32' || !mainWindow || mainWindow.isDestroyed()) return;
  try {
    mainWindow.setTitleBarOverlay({
      color: '#10161e',
      symbolColor: '#a8b6c8',
      height: Math.max(32, Math.min(64, Math.round(40 * scale))),
    });
  } catch {
    // ignore if unsupported
  }
}

function createWindow(): void {
  allowWindowClose = false;
  const iconPath = path.resolve(__dirname, '../../build/icon.png');
  const initialBounds = resolveInitialBounds();
  const initialScale = sessionStore.getSettings().uiScale || 1;
  const isWin = process.platform === 'win32';

  mainWindow = new BrowserWindow({
    x: initialBounds.x,
    y: initialBounds.y,
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: 960,
    minHeight: 620,
    title: 'NextTerm',
    backgroundColor: '#0a0e14',
    show: true,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    ...(isWin
      ? {
          titleBarStyle: 'hidden',
          titleBarOverlay: {
            color: '#10161e',
            symbolColor: '#a8b6c8',
            height: Math.max(32, Math.min(64, Math.round(40 * initialScale))),
          },
        }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (initialBounds.maximized) {
    mainWindow.maximize();
  }
  mainWindow.focus();

  // Clean frameless window chrome without default menu bar
  Menu.setApplicationMenu(null);

  // Support F12 / Ctrl+Shift+I DevTools shortcut cleanly
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const isDevToolsKey =
      input.key === 'F12' ||
      ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i');
    if (isDevToolsKey) {
      event.preventDefault();
      mainWindow?.webContents.toggleDevTools();
    }
  });

  mainWindow.webContents.once('did-finish-load', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) {
      mainWindow.show();
    }
    mainWindow.focus();
  });

  // Persist window geometry across sessions
  let boundsTimer: ReturnType<typeof setTimeout> | null = null;
  const persistBoundsNow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const maximized = mainWindow.isMaximized();
    const minimized = mainWindow.isMinimized();
    const b = maximized || minimized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    if (b.width < 400 || b.height < 300 || b.x < -10000 || b.y < -10000) return;
    sessionStore.saveWindowBounds({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      maximized,
    });
  };
  const schedulePersistBounds = () => {
    if (boundsTimer) clearTimeout(boundsTimer);
    boundsTimer = setTimeout(persistBoundsNow, 300);
  };
  mainWindow.on('resize', schedulePersistBounds);
  mainWindow.on('move', schedulePersistBounds);
  mainWindow.on('maximize', schedulePersistBounds);
  mainWindow.on('unmaximize', schedulePersistBounds);
  mainWindow.on('close', (e) => {
    if (boundsTimer) clearTimeout(boundsTimer);
    persistBoundsNow();

    if (!allowWindowClose && !isQuitting) {
      const shouldConfirm = sessionStore.getSettings().confirmBeforeClose !== false;
      if (
        shouldConfirm &&
        mainWindow &&
        !mainWindow.isDestroyed() &&
        !mainWindow.webContents.isDestroyed() &&
        !mainWindow.webContents.isLoading()
      ) {
        e.preventDefault();
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
        sendToRenderer('app:close-requested', undefined);
      }
    }
  });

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
  ipcMain.handle('sessions:clear-all', () => sessionStore.clearAllSessions());
  ipcMain.handle('sessions:set-all-jumps-enabled', (_e, enabled: boolean) =>
    sessionStore.setAllJumpHostsEnabled(Boolean(enabled)),
  );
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

  ipcMain.handle('sessions:import-ssh-config', () => {
    const parsed = loadDefaultSshConfig();
    if (!parsed.ok) {
      return { ok: false, sourcePath: parsed.sourcePath, error: parsed.error };
    }
    const { imported, skipped } = sessionStore.importSshConfigEntries(parsed.entries);
    return { ok: true, imported, skipped, sourcePath: parsed.sourcePath };
  });

  // MobaXterm Session Import (.mxtsessions & MobaXterm.ini)
  ipcMain.handle('moba:detect', () => {
    const foundPath = detectDefaultMobaXtermConfigPath();
    return foundPath ? { found: true, path: foundPath } : { found: false };
  });

  ipcMain.handle('moba:preview', async (_e, explicitPath?: string) => {
    if (explicitPath && typeof explicitPath === 'string') {
      return loadMobaXtermFile(explicitPath);
    }
    if (!mainWindow) {
      return { ok: false, sessions: [], skippedNonSsh: 0, error: 'Window unavailable' };
    }
    const defaultMoba = detectDefaultMobaXtermConfigPath();
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择 MobaXterm 会话配置文件 (.mxtsessions / MobaXterm.ini)',
      defaultPath: defaultMoba ? path.dirname(defaultMoba) : app.getPath('documents'),
      properties: ['openFile'],
      filters: [
        { name: 'MobaXterm 会话文件', extensions: ['mxtsessions', 'ini'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { ok: true, cancelled: true, sessions: [], skippedNonSsh: 0 };
    }
    return loadMobaXtermFile(res.filePaths[0]);
  });

  ipcMain.handle(
    'moba:import-selected',
    (_e, entries: SessionInput[], options?: { skipDuplicates?: boolean; groupPrefix?: string }) => {
      try {
        if (!Array.isArray(entries) || entries.length === 0) {
          return { ok: true, imported: 0, skipped: 0 };
        }
        const { imported, skipped } = sessionStore.importSshConfigEntries(entries, options);
        return { ok: true, imported, skipped };
      } catch (err) {
        return {
          ok: false,
          imported: 0,
          skipped: 0,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  );

  // Snippets
  ipcMain.handle('snippets:list', () => sessionStore.listSnippets());
  ipcMain.handle('snippets:save', (_e, input: SnippetInput) => sessionStore.saveSnippet(input));
  ipcMain.handle('snippets:delete', (_e, id: string) => sessionStore.deleteSnippet(id));

  // Known Hosts
  ipcMain.handle('known-hosts:list', () => sessionStore.listKnownHosts());
  ipcMain.handle('known-hosts:remove', (_e, hostKeyId: string) =>
    sessionStore.removeKnownHost(hostKeyId),
  );

  // Settings
  ipcMain.handle('settings:get', () => sessionStore.getSettings());
  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) => {
    const updated = sessionStore.updateSettings(patch);
    if (patch.uiScale !== undefined) {
      syncTitleBarOverlayHeight(updated.uiScale);
    }
    return updated;
  });

  // SSH
  ipcMain.handle('ssh:connect', (_e, req: ConnectRequest) => sshManager.connect(req));
  ipcMain.handle('ssh:test', (_e, req: ConnectRequest) => sshManager.testConnection(req));
  ipcMain.handle('proxy:test', (_e, proxy: ProxyConfig) => testProxyReachable(proxy));
  ipcMain.on('ssh:write', (_e, tabId: string, data: string) => sshManager.write(tabId, data));
  ipcMain.on('ssh:resize', (_e, tabId: string, cols: number, rows: number) =>
    sshManager.resize(tabId, cols, rows),
  );
  ipcMain.handle('ssh:disconnect', async (_e, tabId: string) => {
    monitorService.stop(tabId);
    sftpService.cancelAllForTab(tabId);
    await sshManager.disconnect(tabId);
  });
  ipcMain.handle('ssh:cancel-reconnect', (_e, tabId: string) => {
    sshManager.cancelReconnect(tabId);
  });
  ipcMain.handle('ssh:retry-reconnect-now', (_e, tabId?: string) => {
    sshManager.retryReconnectNow(tabId);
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
  ipcMain.handle('sftp:read-text', (_e, tabId: string, remotePath: string) =>
    sftpService.readTextFile(tabId, remotePath),
  );
  ipcMain.handle('sftp:write-text', (_e, tabId: string, remotePath: string, content: string) =>
    sftpService.writeTextFile(tabId, remotePath, content),
  );
  ipcMain.handle('sftp:chmod', (_e, tabId: string, remotePath: string, mode: number) =>
    sftpService.chmod(tabId, remotePath, mode),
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

  ipcMain.handle('app:save-log', async (_e, suggestedName: string, content: string) => {
    if (!mainWindow) return { ok: false, error: 'Window unavailable' };
    const safeName = (suggestedName || 'terminal-session').replace(/[<>:"/\\|?*]+/g, '_');
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '导出终端会话日志',
      defaultPath: path.join(app.getPath('documents'), `${safeName}.log`),
      filters: [
        { name: 'Log Files', extensions: ['log', 'txt'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePath) return { ok: true, cancelled: true };
    try {
      fs.writeFileSync(res.filePath, content, 'utf8');
      return { ok: true, filePath: res.filePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('app:open-external', async (_e, url: string) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      await shell.openExternal(url);
    }
  });

  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('app:confirm-close', () => {
    allowWindowClose = true;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
  });
}

if (gotSingleInstanceLock) {
  app.whenReady().then(() => {
    const dataDir = path.join(app.getPath('userData'), 'next-term-data');
    sessionStore = new SessionStore(dataDir, safeStorage);
    sshManager = new SshManager(sessionStore, {
      onData: (ev) => sendToRenderer('ssh:data', ev),
      onStatus: (ev) => {
        if (ev.status === 'disconnected' || ev.status === 'error' || ev.status === 'reconnecting') {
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
}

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
