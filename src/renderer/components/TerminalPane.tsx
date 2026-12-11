import React, { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebglAddon } from '@xterm/addon-webgl';
import { WebLinksAddon } from '@xterm/addon-web-links';
import {
  ChevronDown,
  ChevronUp,
  Clipboard,
  Copy,
  Download,
  Eraser,
  FolderOpen,
  GitFork,
  Loader2,
  Minus,
  MousePointerClick,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import { buildTerminalFontStack, getTerminalTheme } from '../../shared/themes';
import { terminalBus } from '../lib/terminalBus';
import { useAppStore, type TerminalTab } from '../store/useAppStore';
import { ContextMenu } from './ContextMenu';

interface TerminalPaneProps {
  tab: TerminalTab;
  active: boolean;
}

interface ContextState {
  x: number;
  y: number;
}

function stripAnsi(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
}

function parseOsc7Path(payload: string): string | null {
  try {
    const url = new URL(payload.trim());
    if (url.protocol !== 'file:') return null;
    const decoded = decodeURIComponent(url.pathname);
    return decoded.startsWith('/') ? decoded : null;
  } catch {
    return null;
  }
}

function extractPromptDir(tailText: string): string | null {
  const clean = stripAnsi(tailText);
  const lines = clean.split(/\r?\n/);
  const tail = lines[lines.length - 1] ?? '';
  // Ubuntu / Debian / standard bash: user@host:/path/to/dir$ or user@host:~$
  const stdMatch = /@[^:\s]+:(~(?:\/[^\s$#>]*)?|\/[^\s$#>]*)[$#]\s*$/.exec(tail);
  if (stdMatch) {
    const candidate = stdMatch[1].trim();
    if (candidate && candidate.length <= 260) return candidate;
  }
  // CentOS / RHEL / Rocky style: [user@host /var/log]$ or [user@host ~]$
  const bracketMatch = /\[[^@\s]+@[^\s\]]+\s+(~(?:\/[^\s\]]*)?|\/[^\s\]]*)\][$#]\s*$/.exec(tail);
  if (bracketMatch) {
    const candidate = bracketMatch[1].trim();
    if (candidate && candidate.length <= 260) return candidate;
  }
  return null;
}

function latencyColor(rttMs: number): string {
  if (rttMs >= 200) return '#ef4444';
  if (rttMs >= 80) return '#f59e0b';
  return '#4ade80';
}

const TerminalRttBadge: React.FC<{ tabId: string; connected: boolean }> = React.memo(
  ({ tabId, connected }) => {
    const rttMs = useAppStore((s) => s.metricsByTab[tabId]?.rttMs);
    if (!connected || rttMs === undefined) return null;
    return (
      <span
        className="rtt-pill"
        style={{ color: latencyColor(rttMs) }}
        title="SSH 往返采样延迟"
      >
        <Wifi size={10} />
        {rttMs}ms
      </span>
    );
  },
);
TerminalRttBadge.displayName = 'TerminalRttBadge';

const ReconnectingBanner: React.FC<{
  tabId: string;
  message?: string;
  attempt?: number;
  maxAttempts?: number;
  nextAt?: number;
}> = React.memo(({ tabId, message, attempt, maxAttempts, nextAt }) => {
  const [remainingSec, setRemainingSec] = useState<number>(() =>
    nextAt ? Math.max(0, Math.ceil((nextAt - Date.now()) / 1000)) : 0,
  );

  useEffect(() => {
    if (!nextAt) {
      setRemainingSec(0);
      return;
    }
    const update = () => {
      setRemainingSec(Math.max(0, Math.ceil((nextAt - Date.now()) / 1000)));
    };
    update();
    const timer = setInterval(update, 300);
    return () => clearInterval(timer);
  }, [nextAt]);

  const progressText =
    attempt && maxAttempts ? `第 ${attempt}/${maxAttempts} 次` : '';
  const displayText = nextAt
    ? `网络短暂断开，将在 ${remainingSec} 秒后自动重连${progressText ? `（${progressText}）` : ''}`
    : message || `正在自动重连${progressText ? `（${progressText}）` : ''}...`;

  return (
    <div className="terminal-reconnecting-strip" onMouseDown={(e) => e.preventDefault()}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <Loader2 size={13} className="spin" style={{ flexShrink: 0 }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {displayText}
        </span>
      </span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        {nextAt && (
          <button
            className="btn btn-primary"
            style={{ height: 22, padding: '0 8px', fontSize: 11 }}
            onClick={() => void window.nextTerm.sshRetryReconnectNow(tabId)}
          >
            <RefreshCw size={11} />
            立即重连
          </button>
        )}
        <button
          className="btn"
          style={{ height: 22, padding: '0 8px', fontSize: 11 }}
          onClick={() => void window.nextTerm.sshCancelReconnect(tabId)}
        >
          取消重连
        </button>
      </div>
    </div>
  );
});
ReconnectingBanner.displayName = 'ReconnectingBanner';

export const TerminalPane: React.FC<TerminalPaneProps> = ({ tab, active }) => {
  const settings = useAppStore((s) => s.settings);
  const broadcastMode = useAppStore((s) => s.broadcastMode);
  const tabs = useAppStore((s) => s.tabs);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const reconnectTab = useAppStore((s) => s.reconnectTab);
  const setSidebarVisible = useAppStore((s) => s.setSidebarVisible);
  const setSidebarTab = useAppStore((s) => s.setSidebarTab);
  const setBroadcastMode = useAppStore((s) => s.setBroadcastMode);
  const sftpNavigate = useAppStore((s) => s.sftpNavigate);
  const addToast = useAppStore((s) => s.addToast);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const lastFollowedDirRef = useRef<string>('');
  const promptTailRef = useRef<string>('');
  const followTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSentSizeRef = useRef<{ cols: number; rows: number; connected: boolean } | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const searchOpenRef = useRef(false);
  searchOpenRef.current = searchOpen;
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextState | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const dragDepthRef = useRef(0);

  const activeTheme = getTerminalTheme(settings.terminalTheme);
  const connectedCount = tabs.filter((t) => t.status === 'connected').length;

  const sendInput = (data: string) => {
    const state = useAppStore.getState();
    if (state.broadcastMode) {
      const targets = state.tabs.filter((t) => t.status === 'connected');
      for (const t of targets) {
        window.nextTerm.sshWrite(t.id, data);
      }
    } else {
      window.nextTerm.sshWrite(tab.id, data);
    }
  };

  const safeFitAndResize = (forceSend = false) => {
    const el = containerRef.current;
    const term = termRef.current;
    const fit = fitRef.current;
    if (!el || !term || !fit || !activeRef.current) return;
    if (el.offsetWidth < 40 || el.offsetHeight < 40) return;
    try {
      const prevCols = term.cols;
      const prevRows = term.rows;
      fit.fit();
      const curTab = useAppStore.getState().tabs.find((t) => t.id === tab.id);
      const isConnected = curTab?.status === 'connected';
      const last = lastSentSizeRef.current;
      const sizeChanged =
        !last ||
        last.cols !== term.cols ||
        last.rows !== term.rows ||
        term.cols !== prevCols ||
        term.rows !== prevRows ||
        (isConnected && !last.connected);

      if (forceSend || sizeChanged) {
        window.nextTerm.sshResize(tab.id, term.cols, term.rows);
        lastSentSizeRef.current = {
          cols: term.cols,
          rows: term.rows,
          connected: isConnected,
        };
      }
    } catch {
      // Ignore fit errors during layout transitions
    }
  };

  const scheduleFollowDir = (remoteDir: string) => {
    const state = useAppStore.getState();
    if (!state.settings.followTerminalDir) return;
    if (!state.sidebarVisible || state.sidebarTab !== 'sftp') return;
    if (remoteDir === lastFollowedDirRef.current) return;
    const currentCwd = state.sftpByTab[tab.id]?.cwd;
    if (remoteDir === currentCwd) {
      lastFollowedDirRef.current = remoteDir;
      return;
    }

    if (followTimerRef.current) clearTimeout(followTimerRef.current);
    followTimerRef.current = setTimeout(() => {
      lastFollowedDirRef.current = remoteDir;
      void sftpNavigate(tab.id, remoteDir, true);
    }, 300);
  };

  // Mount xterm.js once per tab lifecycle
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const curSettings = useAppStore.getState().settings;
    const initTheme = getTerminalTheme(curSettings.terminalTheme);

    const term = new Terminal({
      cursorBlink: curSettings.cursorBlink,
      cursorStyle: curSettings.cursorStyle,
      fontFamily: buildTerminalFontStack(curSettings.terminalFontFamily),
      fontSize: curSettings.terminalFontSize,
      fontWeight: '400',
      fontWeightBold: '700',
      letterSpacing: 0,
      lineHeight: curSettings.terminalLineHeight,
      scrollback: curSettings.scrollback,
      smoothScrollDuration: 0,
      scrollSensitivity: 3,
      fastScrollSensitivity: 8,
      scrollOnUserInput: true,
      drawBoldTextInBrightColors: true,
      customGlyphs: true,
      allowProposedApi: true,
      theme: initTheme.colors,
    });

    const fit = new FitAddon();
    const search = new SearchAddon();
    const webLinks = new WebLinksAddon((_ev, uri) => {
      void window.nextTerm.openExternal(uri);
    });

    term.loadAddon(fit);
    term.loadAddon(search);
    term.loadAddon(webLinks);
    term.open(el);

    // Enable GPU-accelerated HiDPI WebGL renderer with safe automatic fallback to DOM renderer
    let webglAddon: WebglAddon | null = null;
    try {
      const gl = new WebglAddon();
      gl.onContextLoss(() => {
        try {
          gl.dispose();
        } catch {
          // ignore
        }
        webglAddon = null;
      });
      term.loadAddon(gl);
      webglAddon = gl;
    } catch {
      webglAddon = null;
    }

    termRef.current = term;
    fitRef.current = fit;
    searchAddonRef.current = search;

    // Native OSC 7 handler for Follow Terminal Folder
    const oscDisposable = term.parser.registerOscHandler(7, (payload) => {
      const dir = parseOsc7Path(payload);
      if (dir) scheduleFollowDir(dir);
      return false;
    });

    // Terminal shortcuts that do NOT conflict with bash/vim control sequences
    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== 'keydown') return true;
      const mod = ev.ctrlKey || ev.metaKey;
      const isCtrlShift = mod && ev.shiftKey;

      // Let global shortcuts propagate to App.tsx
      if (mod && !ev.altKey && (ev.key.toLowerCase() === 'k' || (ev.shiftKey && ev.key.toLowerCase() === 'p'))) {
        return false;
      }
      if (mod && !ev.altKey && !ev.shiftKey && ev.key === ',') {
        return false;
      }
      if (isCtrlShift && ev.key.toLowerCase() === 'w') {
        return false;
      }
      if (ev.ctrlKey && ev.key === 'Tab') {
        return false;
      }
      if (ev.altKey && !ev.ctrlKey && !ev.metaKey && /^[1-9]$/.test(ev.key)) {
        return false;
      }

      if (isCtrlShift && ev.key.toLowerCase() === 'c') {
        const sel = term.getSelection();
        if (sel) void navigator.clipboard.writeText(sel);
        return false;
      }
      if (mod && !ev.shiftKey && !ev.altKey && ev.key === 'Insert') {
        const sel = term.getSelection();
        if (sel) void navigator.clipboard.writeText(sel);
        return false;
      }
      if ((isCtrlShift && ev.key.toLowerCase() === 'v') || (ev.shiftKey && !mod && !ev.altKey && ev.key === 'Insert')) {
        void navigator.clipboard.readText().then((text) => {
          if (text) term.paste(text);
        });
        return false;
      }
      if (isCtrlShift && ev.key.toLowerCase() === 'f') {
        setSearchOpen(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return false;
      }
      return true;
    });

    const dataDisposable = term.onData((input) => {
      sendInput(input);
    });

    const unsubscribeBus = terminalBus.subscribe(tab.id, (chunk) => {
      term.write(chunk);
      const st = useAppStore.getState();
      if (st.settings.followTerminalDir && st.sidebarVisible && st.sidebarTab === 'sftp') {
        promptTailRef.current = `${promptTailRef.current}${chunk}`.slice(-256);
        const promptDir = extractPromptDir(promptTailRef.current);
        if (promptDir) scheduleFollowDir(promptDir);
      }
    });

    const onWindowFocus = () => {
      if (!activeRef.current || searchOpenRef.current) return;
      const st = useAppStore.getState();
      if (
        st.sessionModal.open ||
        st.settingsModalOpen ||
        st.commandPaletteOpen ||
        st.mobaImportModalOpen ||
        st.remoteEditor.open ||
        Boolean(st.authPrompt) ||
        Boolean(st.hostKeyPrompt) ||
        Boolean(st.closingTabId) ||
        st.clearSessionsConfirmOpen ||
        st.appCloseConfirmOpen ||
        Boolean(st.closeTabsConfirm)
      ) {
        return;
      }
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT') &&
        !el.contains(activeEl)
      ) {
        return;
      }
      term.focus();
    };
    window.addEventListener('focus', onWindowFocus);

    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const observer = new ResizeObserver(() => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        safeFitAndResize();
      }, 45);
    });
    observer.observe(el);

    // Re-fit & re-rasterize glyphs sharply when dragged across monitors with different DPI scaling
    let dprMql: MediaQueryList | null = null;
    let dprCleanup: (() => void) | null = null;
    const bindDprWatcher = () => {
      dprCleanup?.();
      dprMql = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      const onDprChange = () => {
        safeFitAndResize();
        term.refresh(0, term.rows - 1);
        bindDprWatcher();
      };
      dprMql.addEventListener('change', onDprChange);
      const currentMql = dprMql;
      dprCleanup = () => currentMql.removeEventListener('change', onDprChange);
    };
    bindDprWatcher();

    requestAnimationFrame(() => {
      safeFitAndResize();
      if (activeRef.current) term.focus();
    });

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      if (followTimerRef.current) clearTimeout(followTimerRef.current);
      window.removeEventListener('focus', onWindowFocus);
      dprCleanup?.();
      observer.disconnect();
      oscDisposable.dispose();
      unsubscribeBus();
      dataDisposable.dispose();
      try {
        webglAddon?.dispose();
      } catch {
        // ignore
      }
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      searchAddonRef.current = null;
    };
  }, [tab.id]);

  // Apply live terminal appearance settings without recreating PTY/terminal
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    let needsFit = false;

    const fontStack = buildTerminalFontStack(settings.terminalFontFamily);
    if (term.options.fontFamily !== fontStack) {
      term.options.fontFamily = fontStack;
      needsFit = true;
    }
    if (term.options.fontSize !== settings.terminalFontSize) {
      term.options.fontSize = settings.terminalFontSize;
      needsFit = true;
    }
    if (term.options.lineHeight !== settings.terminalLineHeight) {
      term.options.lineHeight = settings.terminalLineHeight;
      needsFit = true;
    }
    if (term.options.cursorStyle !== settings.cursorStyle) {
      term.options.cursorStyle = settings.cursorStyle;
    }
    if (term.options.cursorBlink !== settings.cursorBlink) {
      term.options.cursorBlink = settings.cursorBlink;
    }
    if (term.options.scrollback !== settings.scrollback) {
      term.options.scrollback = settings.scrollback;
    }
    term.options.theme = getTerminalTheme(settings.terminalTheme).colors;
    term.refresh(0, Math.max(0, term.rows - 1));

    if (needsFit) {
      safeFitAndResize();
    }
  }, [
    settings.terminalFontSize,
    settings.terminalFontFamily,
    settings.terminalLineHeight,
    settings.terminalTheme,
    settings.cursorStyle,
    settings.cursorBlink,
    settings.scrollback,
  ]);

  // Re-fit & focus whenever this tab becomes active or connected
  useEffect(() => {
    if (!active) return;
    const id = requestAnimationFrame(() => {
      safeFitAndResize();
      termRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [active, tab.status]);

  const copySelection = () => {
    const sel = termRef.current?.getSelection();
    if (sel) {
      void navigator.clipboard.writeText(sel);
      addToast('info', '已复制选中文本');
    }
  };

  const pasteClipboard = () => {
    void navigator.clipboard.readText().then((text) => {
      if (text) {
        if (termRef.current) {
          termRef.current.paste(text);
          termRef.current.focus();
        } else {
          sendInput(text);
        }
      }
    });
  };

  const exportTerminalLog = async () => {
    const term = termRef.current;
    if (!term) return;
    const buffer = term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buffer.length; i++) {
      const line = buffer.getLine(i);
      if (line) lines.push(line.translateToString(true));
    }
    while (lines.length > 0 && lines[lines.length - 1] === '') {
      lines.pop();
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const res = await window.nextTerm.saveTerminalLog(`${tab.title}-${stamp}`, lines.join('\n'));
    if (res.cancelled) return;
    if (res.ok) addToast('success', '已导出终端会话日志');
    else addToast('error', `导出日志失败: ${res.error || '未知错误'}`);
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (!settings.copyOnSelect) return;
    const sel = termRef.current?.getSelection();
    if (sel && sel.length > 0) {
      void navigator.clipboard.writeText(sel);
    }
  };

  const handleContainerMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1) {
      e.preventDefault();
      pasteClipboard();
      return;
    }
    if (e.button === 0 && e.target === containerRef.current) {
      e.preventDefault();
      termRef.current?.focus();
    }
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    if (settings.rightClickPaste && !e.shiftKey) {
      const sel = termRef.current?.getSelection();
      if (sel) {
        void navigator.clipboard.writeText(sel);
        termRef.current?.clearSelection();
        termRef.current?.focus();
      } else {
        pasteClipboard();
      }
      return;
    }
    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1 : -1;
    const next = Math.max(10, Math.min(26, settings.terminalFontSize + delta));
    if (next !== settings.terminalFontSize) {
      void updateSettings({ terminalFontSize: next });
    }
  };

  const handleTerminalDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDropActive(false);
    if (tab.status !== 'connected') return;
    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;
    const localPaths = files.map((f) => window.nextTerm.getPathForFile(f)).filter(Boolean);
    if (localPaths.length === 0) return;

    const state = useAppStore.getState();
    let targetDir = state.sftpByTab[tab.id]?.cwd;
    if (!targetDir) {
      const home = await window.nextTerm.sftpHome(tab.id);
      targetDir = home.path || '/';
    }

    setSidebarVisible(true);
    setSidebarTab('sftp');
    const res = await window.nextTerm.sftpUploadFiles(tab.id, targetDir, localPaths);
    if (res.ok && res.started > 0) {
      addToast('info', `已开始上传 ${res.started} 个文件到 ${targetDir}`);
    } else if (!res.ok) {
      addToast('error', `上传失败: ${res.error}`);
    }
  };

  const searchOpts = {
    caseSensitive: searchCaseSensitive,
    regex: searchRegex,
  };

  const activeJumpHosts = tab.jumpHostsEnabled ? tab.jumpHosts : [];
  const jumpSummary = activeJumpHosts.map((j) => j.label || j.host).join(' → ');

  return (
    <div
      className={`terminal-pane ${active ? '' : 'hidden'}`}
      style={{ background: activeTheme.colors.background }}
      onDragEnter={(e) => {
        if (tab.status !== 'connected' || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setDropActive(true);
      }}
      onDragOver={(e) => {
        if (tab.status !== 'connected' || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        if (dragDepthRef.current === 0) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDropActive(false);
      }}
      onDrop={(e) => void handleTerminalDrop(e)}
    >
      {/* Compact Terminal Action Bar */}
      <div className="terminal-toolbar" onMouseDown={(e) => e.preventDefault()}>
        <div className="terminal-toolbar-left">
          <span className={`status-dot ${tab.status}`} />
          <span className="terminal-host-pill">
            {tab.username}@{tab.host}:{tab.port}
          </span>
          {activeJumpHosts.length > 0 && (
            <span className="jump-pill" title={`跳板链路: ${jumpSummary} → ${tab.host}:${tab.port}`}>
              <GitFork size={10} />
              经由 {jumpSummary}
            </span>
          )}
          <TerminalRttBadge tabId={tab.id} connected={tab.status === 'connected'} />
        </div>

        <div className="terminal-toolbar-right">
          <button
            className="btn btn-ghost"
            style={{ height: 24, padding: '0 7px', fontSize: 11.5 }}
            onClick={() => {
              setSidebarVisible(true);
              setSidebarTab('sftp');
            }}
            title="打开当前服务器的 SFTP 文件浏览器"
          >
            <FolderOpen size={12} />
            SFTP
          </button>

          <button
            className={`icon-btn ${settings.copyOnSelect ? 'active' : ''}`}
            style={{ width: 24, height: 24 }}
            onClick={() => {
              const next = !settings.copyOnSelect;
              void updateSettings({ copyOnSelect: next });
              addToast('info', next ? '已开启“选中即自动复制”' : '已关闭“选中即自动复制”');
            }}
            title={settings.copyOnSelect ? '选中即复制：已开启' : '选中即复制：已关闭'}
          >
            <Copy size={12} />
          </button>

          <button
            className={`icon-btn ${settings.rightClickPaste ? 'active' : ''}`}
            style={{ width: 24, height: 24 }}
            onClick={() => {
              const next = !settings.rightClickPaste;
              void updateSettings({ rightClickPaste: next });
              addToast('info', next ? '已开启“右键直接粘贴”模式' : '已切换为右键菜单模式');
            }}
            title={settings.rightClickPaste ? '右键直接粘贴：已开启' : '右键模式：弹出菜单'}
          >
            <MousePointerClick size={13} />
          </button>

          <button
            className={`icon-btn ${searchOpen ? 'active' : ''}`}
            style={{ width: 24, height: 24 }}
            onClick={() => {
              setSearchOpen((v) => !v);
              requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
            title="搜索终端内容 (Ctrl+Shift+F)"
          >
            <Search size={13} />
          </button>

          <button
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            onClick={() => void exportTerminalLog()}
            title="导出当前终端输出日志 (.log)"
          >
            <Download size={13} />
          </button>

          <button
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            onClick={() => {
              termRef.current?.clear();
              termRef.current?.focus();
            }}
            title="清屏"
          >
            <Eraser size={13} />
          </button>

          <button
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            onClick={() =>
              void updateSettings({ terminalFontSize: Math.max(10, settings.terminalFontSize - 1) })
            }
            title="减小字体 (Ctrl+滚轮)"
          >
            <Minus size={12} />
          </button>
          <span style={{ fontSize: 11, color: 'var(--text-3)', fontFamily: 'var(--font-mono)' }}>
            {settings.terminalFontSize}px
          </span>
          <button
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            onClick={() =>
              void updateSettings({ terminalFontSize: Math.min(26, settings.terminalFontSize + 1) })
            }
            title="增大字体 (Ctrl+滚轮)"
          >
            <Plus size={12} />
          </button>

          <button
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            onClick={() => void reconnectTab(tab.id)}
            title="重新连接"
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {/* Broadcast Mode High-Visibility Banner */}
      {broadcastMode && (
        <div className="broadcast-banner">
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Radio size={13} />
            <strong>同步广播输入已开启</strong>：当前键盘输入与粘贴将同步发送到全部 {connectedCount} 台已连接服务器
          </span>
          <button
            className="btn"
            style={{ height: 22, padding: '0 8px', fontSize: 11 }}
            onClick={() => setBroadcastMode(false)}
          >
            退出广播
          </button>
        </div>
      )}

      {/* Connecting Progress Strip */}
      {tab.status === 'connecting' && (
        <div className="terminal-connecting-strip">
          <Loader2 size={13} className="spin" />
          <span>{tab.statusMessage || '正在建立 SSH 连接...'}</span>
        </div>
      )}

      {/* Auto-Reconnecting Strip with Live Countdown */}
      {tab.status === 'reconnecting' && (
        <ReconnectingBanner
          tabId={tab.id}
          message={tab.statusMessage}
          attempt={tab.reconnectAttempt}
          maxAttempts={tab.reconnectMaxAttempts}
          nextAt={tab.reconnectNextAt}
        />
      )}

      {/* In-Terminal Search Bar */}
      {searchOpen && (
        <div className="terminal-search-bar">
          <Search size={13} color="var(--text-3)" />
          <input
            ref={searchInputRef}
            autoFocus
            value={searchQuery}
            onChange={(e) => {
              const q = e.target.value;
              setSearchQuery(q);
              if (q) searchAddonRef.current?.findNext(q, searchOpts);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) searchAddonRef.current?.findPrevious(searchQuery, searchOpts);
                else searchAddonRef.current?.findNext(searchQuery, searchOpts);
              } else if (e.key === 'Escape') {
                setSearchOpen(false);
                termRef.current?.focus();
              }
            }}
            placeholder="搜索终端输出..."
          />
          <button
            className={`icon-btn ${searchCaseSensitive ? 'active' : ''}`}
            style={{ width: 24, height: 24, fontSize: 11, fontFamily: 'var(--font-mono)' }}
            onClick={() => {
              const next = !searchCaseSensitive;
              setSearchCaseSensitive(next);
              if (searchQuery) {
                searchAddonRef.current?.findNext(searchQuery, {
                  caseSensitive: next,
                  regex: searchRegex,
                });
              }
            }}
            title="区分大小写"
          >
            Aa
          </button>
          <button
            className={`icon-btn ${searchRegex ? 'active' : ''}`}
            style={{ width: 24, height: 24, fontSize: 11, fontFamily: 'var(--font-mono)' }}
            onClick={() => {
              const next = !searchRegex;
              setSearchRegex(next);
              if (searchQuery) {
                searchAddonRef.current?.findNext(searchQuery, {
                  caseSensitive: searchCaseSensitive,
                  regex: next,
                });
              }
            }}
            title="正则表达式匹配"
          >
            .*
          </button>
          <button
            className="icon-btn"
            onClick={() => searchAddonRef.current?.findPrevious(searchQuery, searchOpts)}
            title="上一个 (Shift+Enter)"
          >
            <ChevronUp size={13} />
          </button>
          <button
            className="icon-btn"
            onClick={() => searchAddonRef.current?.findNext(searchQuery, searchOpts)}
            title="下一个 (Enter)"
          >
            <ChevronDown size={13} />
          </button>
          <button
            className="icon-btn"
            onClick={() => {
              setSearchOpen(false);
              termRef.current?.focus();
            }}
            title="关闭搜索 (Esc)"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Status Banner on Disconnect / Error */}
      {(tab.status === 'disconnected' || tab.status === 'error') && (
        <div className={`terminal-banner ${tab.status === 'error' ? 'error' : ''}`}>
          <span>
            {tab.status === 'error' ? '连接错误：' : '连接已断开：'}
            {tab.statusMessage || 'SSH 会话未连接'}
          </span>
          <button
            className="btn btn-primary"
            style={{ height: 24 }}
            onClick={() => void reconnectTab(tab.id)}
          >
            <RefreshCw size={12} />
            重新连接
          </button>
        </div>
      )}

      {/* xterm.js Canvas */}
      <div
        ref={containerRef}
        className="terminal-container"
        onMouseDown={handleContainerMouseDown}
        onMouseUp={handleMouseUp}
        onContextMenu={handleContextMenu}
        onWheel={handleWheel}
      />

      {/* Drop to Upload Overlay on Terminal */}
      {dropActive && (
        <div className="sftp-drop-overlay" style={{ top: 32 }}>
          <Upload size={30} />
          <span>松开鼠标直接上传文件到当前服务器</span>
        </div>
      )}

      {/* Right-click Terminal Menu (Viewport Clamped) */}
      {contextMenu && (
        <ContextMenu x={contextMenu.x} y={contextMenu.y} onClose={() => setContextMenu(null)}>
          <button
            className="context-menu-item"
            onClick={() => {
              setContextMenu(null);
              copySelection();
            }}
          >
            <Copy size={13} />
            复制 (Ctrl+Shift+C)
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              setContextMenu(null);
              pasteClipboard();
            }}
          >
            <Clipboard size={13} />
            粘贴 (Ctrl+Shift+V)
          </button>
          <div className="context-menu-sep" />
          <button
            className="context-menu-item"
            onClick={() => {
              setContextMenu(null);
              setSearchOpen(true);
              requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
          >
            <Search size={13} />
            查找内容 (Ctrl+Shift+F)
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              setContextMenu(null);
              void exportTerminalLog();
            }}
          >
            <Download size={13} />
            导出终端日志 (.log)
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              setContextMenu(null);
              termRef.current?.clear();
            }}
          >
            <Eraser size={13} />
            清空屏幕
          </button>
          <div className="context-menu-sep" />
          <button
            className="context-menu-item"
            onClick={() => {
              setContextMenu(null);
              void updateSettings({ rightClickPaste: !settings.rightClickPaste });
              addToast(
                'info',
                !settings.rightClickPaste
                  ? '已开启右键直接粘贴模式'
                  : '已恢复右键菜单模式',
              );
            }}
          >
            切换右键直接粘贴模式
          </button>
        </ContextMenu>
      )}
    </div>
  );
};
