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
  Eraser,
  FolderOpen,
  GitFork,
  Loader2,
  Minus,
  MousePointerClick,
  Plus,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { terminalBus } from '../lib/terminalBus';
import { useAppStore, type TerminalTab } from '../store/useAppStore';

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

function extractPromptDir(chunk: string): string | null {
  const clean = stripAnsi(chunk);
  // Look for standard Linux shell prompts ending with ":~$" or ":/path/to/dir$ " or ":/path# "
  const lines = clean.split(/\r?\n/);
  const tail = lines[lines.length - 1] ?? '';
  const match = /@[^:\s]+:(~(?:\/[^\s$#>]*)?|\/[^\s$#>]*)[$#]\s*$/.exec(tail);
  if (!match) return null;
  const candidate = match[1].trim();
  if (!candidate || candidate.length > 260) return null;
  return candidate;
}

export const TerminalPane: React.FC<TerminalPaneProps> = ({ tab, active }) => {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const reconnectTab = useAppStore((s) => s.reconnectTab);
  const setSidebarVisible = useAppStore((s) => s.setSidebarVisible);
  const setSidebarTab = useAppStore((s) => s.setSidebarTab);
  const sftpNavigate = useAppStore((s) => s.sftpNavigate);
  const addToast = useAppStore((s) => s.addToast);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const lastFollowedDirRef = useRef<string>('');
  const followTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [contextMenu, setContextMenu] = useState<ContextState | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const dragDepthRef = useRef(0);

  const safeFitAndResize = () => {
    const el = containerRef.current;
    const term = termRef.current;
    const fit = fitRef.current;
    if (!el || !term || !fit || !activeRef.current) return;
    if (el.offsetWidth < 40 || el.offsetHeight < 40) return;
    try {
      fit.fit();
      window.nextTerm.sshResize(tab.id, term.cols, term.rows);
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

    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: 'bar',
      fontFamily: "'Cascadia Mono', 'JetBrains Mono', 'Consolas', 'Sarasa Mono SC', 'Microsoft YaHei Mono', monospace",
      fontSize: settings.terminalFontSize,
      fontWeight: '400',
      fontWeightBold: '600',
      letterSpacing: 0,
      lineHeight: 1.24,
      scrollback: 10000,
      customGlyphs: true,
      rescaleOverlappingGlyphs: true,
      allowProposedApi: true,
      theme: {
        background: '#0a0e14',
        foreground: '#f0f6fc',
        cursor: '#60a5fa',
        cursorAccent: '#0a0e14',
        selectionBackground: 'rgba(59, 130, 246, 0.38)',
        black: '#1f2937',
        red: '#f87171',
        green: '#4ade80',
        yellow: '#fbbf24',
        blue: '#60a5fa',
        magenta: '#c084fc',
        cyan: '#22d3ee',
        white: '#e5e7eb',
        brightBlack: '#6b7280',
        brightRed: '#fca5a5',
        brightGreen: '#86efac',
        brightYellow: '#fde68a',
        brightBlue: '#93c5fd',
        brightMagenta: '#d8b4fe',
        brightCyan: '#67e8f9',
        brightWhite: '#ffffff',
      },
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
      // Headless / software GPU environment gracefully uses crisp DOM renderer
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
      const isCtrlShift = (ev.ctrlKey || ev.metaKey) && ev.shiftKey;
      if (isCtrlShift && ev.key.toLowerCase() === 'c') {
        const sel = term.getSelection();
        if (sel) void navigator.clipboard.writeText(sel);
        return false;
      }
      if (isCtrlShift && ev.key.toLowerCase() === 'v') {
        void navigator.clipboard.readText().then((text) => {
          if (text) window.nextTerm.sshWrite(tab.id, text);
        });
        return false;
      }
      if (isCtrlShift && ev.key.toLowerCase() === 'f') {
        setSearchOpen(true);
        return false;
      }
      return true;
    });

    const dataDisposable = term.onData((input) => {
      window.nextTerm.sshWrite(tab.id, input);
    });

    const unsubscribeBus = terminalBus.subscribe(tab.id, (chunk) => {
      term.write(chunk);
      const promptDir = extractPromptDir(chunk);
      if (promptDir) scheduleFollowDir(promptDir);
    });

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

  // Apply font size changes live
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    if (term.options.fontSize !== settings.terminalFontSize) {
      term.options.fontSize = settings.terminalFontSize;
      safeFitAndResize();
    }
  }, [settings.terminalFontSize]);

  // Re-fit & focus whenever this tab becomes active or connected
  useEffect(() => {
    if (!active) return;
    const id = requestAnimationFrame(() => {
      safeFitAndResize();
      termRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [active, tab.status]);

  // Close context menu on global click
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    };
  }, [contextMenu]);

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
        window.nextTerm.sshWrite(tab.id, text);
        termRef.current?.focus();
      }
    });
  };

  const handleMouseUp = () => {
    if (!settings.copyOnSelect) return;
    const sel = termRef.current?.getSelection();
    if (sel && sel.length > 0) {
      void navigator.clipboard.writeText(sel);
    }
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    if (settings.rightClickPaste) {
      const sel = termRef.current?.getSelection();
      if (sel) {
        void navigator.clipboard.writeText(sel);
        termRef.current?.clearSelection();
      } else {
        pasteClipboard();
      }
      return;
    }
    setContextMenu({ x: e.clientX, y: e.clientY });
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

  const jumpSummary = tab.jumpHosts.map((j) => j.label || j.host).join(' → ');

  return (
    <div
      className={`terminal-pane ${active ? '' : 'hidden'}`}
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
      <div className="terminal-toolbar">
        <div className="terminal-toolbar-left">
          <span className={`status-dot ${tab.status}`} />
          <span className="terminal-host-pill">
            {tab.username}@{tab.host}:{tab.port}
          </span>
          {tab.jumpHosts.length > 0 && (
            <span className="jump-pill" title={`跳板链路: ${jumpSummary} → ${tab.host}:${tab.port}`}>
              <GitFork size={10} />
              经由 {jumpSummary}
            </span>
          )}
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
            onClick={() => setSearchOpen((v) => !v)}
            title="搜索终端内容 (Ctrl+Shift+F)"
          >
            <Search size={13} />
          </button>

          <button
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            onClick={() => termRef.current?.clear()}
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
            title="减小字体"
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
            title="增大字体"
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

      {/* Connecting Progress Strip */}
      {tab.status === 'connecting' && (
        <div className="terminal-connecting-strip">
          <Loader2 size={13} className="spin" />
          <span>{tab.statusMessage || '正在建立 SSH 连接...'}</span>
        </div>
      )}

      {/* In-Terminal Search Bar */}
      {searchOpen && (
        <div className="terminal-search-bar">
          <Search size={13} color="var(--text-3)" />
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => {
              const q = e.target.value;
              setSearchQuery(q);
              if (q) searchAddonRef.current?.findNext(q);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) searchAddonRef.current?.findPrevious(searchQuery);
                else searchAddonRef.current?.findNext(searchQuery);
              } else if (e.key === 'Escape') {
                setSearchOpen(false);
                termRef.current?.focus();
              }
            }}
            placeholder="搜索终端输出..."
          />
          <button
            className="icon-btn"
            onClick={() => searchAddonRef.current?.findPrevious(searchQuery)}
            title="上一个"
          >
            <ChevronUp size={13} />
          </button>
          <button
            className="icon-btn"
            onClick={() => searchAddonRef.current?.findNext(searchQuery)}
            title="下一个"
          >
            <ChevronDown size={13} />
          </button>
          <button
            className="icon-btn"
            onClick={() => {
              setSearchOpen(false);
              termRef.current?.focus();
            }}
            title="关闭搜索"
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
        onMouseUp={handleMouseUp}
        onContextMenu={handleContextMenu}
      />

      {/* Drop to Upload Overlay on Terminal */}
      {dropActive && (
        <div className="sftp-drop-overlay" style={{ top: 32 }}>
          <Upload size={30} />
          <span>松开鼠标直接上传文件到当前服务器</span>
        </div>
      )}

      {/* Right-click Terminal Menu */}
      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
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
            }}
          >
            <Search size={13} />
            查找内容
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
        </div>
      )}
    </div>
  );
};
