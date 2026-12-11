import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  CornerLeftUp,
  Download,
  Edit3,
  Eye,
  EyeOff,
  File as FileIcon,
  FileCode2,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderUp,
  Home,
  Link,
  Link2,
  Lock,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatBytes, formatDateTime, formatSpeed } from '../../shared/format';
import type { SftpEntry } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { ConfirmDialog } from './ConfirmDialog';
import { ContextMenu } from './ContextMenu';

function posixParent(p: string): string {
  const cleaned = p.replace(/\/+$/, '');
  if (!cleaned || cleaned === '/') return '/';
  const idx = cleaned.lastIndexOf('/');
  return idx <= 0 ? '/' : cleaned.slice(0, idx);
}

function posixJoin(dir: string, name: string): string {
  const base = dir === '/' ? '' : dir.replace(/\/+$/, '');
  return `${base}/${name.replace(/^\/+/, '')}`;
}

function shellEscapePosix(p: string): string {
  return `'${p.replace(/'/g, "'\\''")}'`;
}

const TEXT_EDITABLE_EXTS = new Set([
  'txt', 'md', 'json', 'yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'env',
  'sh', 'bash', 'zsh', 'fish', 'py', 'rb', 'php', 'pl', 'lua',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'css', 'scss', 'less', 'html', 'xml', 'svg',
  'sql', 'log', 'csv', 'tsv', 'properties', 'service', 'timer', 'socket', 'nginx',
  'dockerfile', 'makefile', 'gitignore', 'dockerignore', 'editorconfig',
  'c', 'h', 'cpp', 'hpp', 'go', 'rs', 'java', 'kt', 'swift',
]);

function isLikelyTextFile(name: string): boolean {
  const lower = name.toLowerCase();
  if (
    lower === 'dockerfile' ||
    lower === 'makefile' ||
    lower === 'readme' ||
    lower === 'license' ||
    lower.startsWith('.env') ||
    lower === '.bashrc' ||
    lower === '.zshrc' ||
    lower === '.profile' ||
    lower === '.gitignore'
  ) {
    return true;
  }
  const dot = lower.lastIndexOf('.');
  if (dot <= 0) return false;
  return TEXT_EDITABLE_EXTS.has(lower.slice(dot + 1));
}

interface ContextState {
  x: number;
  y: number;
  entry?: SftpEntry;
}

type SortField = 'name' | 'size' | 'mtime';

interface ChmodModalProps {
  entry: SftpEntry | null;
  onCancel: () => void;
  onApply: (mode: number) => void;
}

const ChmodModal: React.FC<ChmodModalProps> = ({ entry, onCancel, onApply }) => {
  const [bits, setBits] = useState(0o644);
  const [octalText, setOctalText] = useState('644');

  useEffect(() => {
    if (!entry) return;
    const init = entry.mode & 0o777;
    setBits(init);
    setOctalText(init.toString(8).padStart(3, '0'));
  }, [entry]);

  useEffect(() => {
    if (!entry) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [entry, onCancel]);

  if (!entry) return null;

  const toggleBit = (mask: number) => {
    const next = bits ^ mask;
    setBits(next);
    setOctalText(next.toString(8).padStart(3, '0'));
  };

  const handleOctalChange = (val: string) => {
    setOctalText(val);
    if (/^[0-7]{3,4}$/.test(val.trim())) {
      setBits(parseInt(val.trim(), 8) & 0o777);
    }
  };

  const groups = [
    { label: '所有者 (Owner)', shift: 6 },
    { label: '用户组 (Group)', shift: 3 },
    { label: '其他人 (Other)', shift: 0 },
  ];

  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <form
        className="modal modal-sm"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onApply(bits);
        }}
      >
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Lock size={14} color="#60a5fa" />
            修改权限 (chmod)
          </span>
          <button type="button" className="icon-btn" onClick={onCancel}>
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">
          <div style={{ fontSize: 12, color: 'var(--text-2)', fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>
            {entry.path}
          </div>

          <div className="chmod-grid">
            <div className="chmod-head">对象</div>
            <div className="chmod-head">读 (r)</div>
            <div className="chmod-head">写 (w)</div>
            <div className="chmod-head">执行 (x)</div>
            {groups.map((g) => (
              <React.Fragment key={g.label}>
                <div className="chmod-label">{g.label}</div>
                {[4, 2, 1].map((bit) => {
                  const mask = bit << g.shift;
                  return (
                    <label key={mask} className="chmod-cell">
                      <input
                        type="checkbox"
                        checked={Boolean(bits & mask)}
                        onChange={() => toggleBit(mask)}
                      />
                    </label>
                  );
                })}
              </React.Fragment>
            ))}
          </div>

          <div className="field">
            <label>八进制权限值（如 755 / 644 / 600）</label>
            <input
              className="input input-mono"
              value={octalText}
              onChange={(e) => handleOctalChange(e.target.value)}
              maxLength={4}
            />
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onCancel}>
            取消
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!/^[0-7]{3,4}$/.test(octalText.trim())}
          >
            应用权限 ({octalText})
          </button>
        </div>
      </form>
    </div>
  );
};

export const SftpPanel: React.FC = () => {
  const activeTabId = useAppStore((s) => s.activeTabId);
  const tabs = useAppStore((s) => s.tabs);
  const sftpByTab = useAppStore((s) => s.sftpByTab);
  const transfers = useAppStore((s) => s.transfers);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const sftpNavigate = useAppStore((s) => s.sftpNavigate);
  const sftpRefresh = useAppStore((s) => s.sftpRefresh);
  const clearCompletedTransfers = useAppStore((s) => s.clearCompletedTransfers);
  const openRemoteEditor = useAppStore((s) => s.openRemoteEditor);
  const addToast = useAppStore((s) => s.addToast);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const isConnected = activeTab?.status === 'connected';
  const sftpState = activeTab ? sftpByTab[activeTab.id] : undefined;

  const [pathInput, setPathInput] = useState('/');
  const [editingPath, setEditingPath] = useState(false);
  const [filter, setFilter] = useState('');
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  const [contextMenu, setContextMenu] = useState<ContextState | null>(null);
  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<SftpEntry | null>(null);
  const [chmodTarget, setChmodTarget] = useState<SftpEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SftpEntry | null>(null);

  // Auto-init SFTP when switching to a connected tab
  useEffect(() => {
    if (activeTab && isConnected && !sftpState?.initialized) {
      void sftpNavigate(activeTab.id, activeTab.defaultRemoteDir || '~');
    }
  }, [activeTab?.id, activeTab?.defaultRemoteDir, isConnected, sftpState?.initialized, sftpNavigate]);

  // Sync path input when cwd changes
  useEffect(() => {
    if (sftpState?.cwd) {
      setPathInput(sftpState.cwd);
      setSelectedPaths([]);
      setLastSelectedIdx(null);
      setEditingPath(false);
    }
  }, [sftpState?.cwd, activeTab?.id]);

  const visibleEntries = useMemo(() => {
    const list = sftpState?.entries ?? [];
    const q = filter.trim().toLowerCase();
    const filtered = list.filter((e) => {
      if (!settings.showHiddenFiles && e.name.startsWith('.')) return false;
      if (q && !e.name.toLowerCase().includes(q)) return false;
      return true;
    });

    const dir = sortAsc ? 1 : -1;
    return filtered.slice().sort((a, b) => {
      const aDir = a.type === 'directory' ? 0 : 1;
      const bDir = b.type === 'directory' ? 0 : 1;
      if (aDir !== bDir) return aDir - bDir;
      if (sortField === 'size') {
        const diff = a.size - b.size;
        return diff !== 0 ? diff * dir : a.name.localeCompare(b.name);
      }
      if (sortField === 'mtime') {
        const diff = a.modifyTime - b.modifyTime;
        return diff !== 0 ? diff * dir : a.name.localeCompare(b.name);
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) * dir;
    });
  }, [sftpState?.entries, settings.showHiddenFiles, filter, sortField, sortAsc]);

  const tabTransfers = useMemo(() => {
    if (!activeTab) return transfers;
    return transfers.filter((t) => t.tabId === activeTab.id);
  }, [transfers, activeTab]);

  if (!activeTab || !isConnected) {
    return (
      <div className="panel-body">
        <div className="sftp-empty" style={{ marginTop: 32 }}>
          <Folder size={30} opacity={0.4} />
          <div>{activeTab ? '当前标签尚未建立 SSH 连接' : '请先连接一个 SSH 会话'}</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
            连接成功后，这里会自动挂载该服务器的 SFTP 文件浏览器，支持拖拽上传、在线编辑、权限修改、批量下载与跟随终端目录
          </div>
        </div>
      </div>
    );
  }

  const cwd = sftpState?.cwd || '/';
  const breadcrumbSegments = cwd.split('/').filter(Boolean);

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortAsc((v) => !v);
    else {
      setSortField(field);
      setSortAsc(field === 'name');
    }
  };

  const handleOpenEntry = async (entry: SftpEntry) => {
    if (entry.type === 'directory') {
      await sftpNavigate(activeTab.id, entry.path);
      return;
    }
    if (entry.type === 'symlink') {
      const probe = await window.nextTerm.sftpList(activeTab.id, entry.path);
      if (probe.ok) {
        await sftpNavigate(activeTab.id, entry.path);
        return;
      }
    }
    if (entry.size <= 2 * 1024 * 1024 && isLikelyTextFile(entry.name)) {
      openRemoteEditor(activeTab.id, entry.path, entry.name);
      return;
    }
    await handleDownloadEntry(entry);
  };

  const handleDownloadEntry = async (entry: SftpEntry) => {
    const res = await window.nextTerm.sftpDownloadFile(
      activeTab.id,
      entry.path,
      entry.name,
      entry.type === 'directory',
    );
    if (!res.ok && !res.cancelled) {
      addToast('error', `下载失败: ${res.error || '未知错误'}`);
    }
  };

  const handleDownloadSelected = async () => {
    const targets = visibleEntries.filter((e) => selectedPaths.includes(e.path));
    if (targets.length === 0) return;
    if (targets.length === 1) {
      await handleDownloadEntry(targets[0]);
      return;
    }
    const res = await window.nextTerm.sftpDownloadBatch(
      activeTab.id,
      targets.map((t) => ({
        remotePath: t.path,
        name: t.name,
        isDirectory: t.type === 'directory',
      })),
    );
    if (!res.ok && !res.cancelled) {
      addToast('error', `批量下载失败: ${res.error || '未知错误'}`);
    }
  };

  const handleUploadFilesClick = async () => {
    const picked = await window.nextTerm.pickUploadFiles();
    if (picked.length === 0) return;
    const res = await window.nextTerm.sftpUploadFiles(activeTab.id, cwd, picked);
    if (!res.ok) addToast('error', `上传失败: ${res.error}`);
  };

  const handleUploadFolderClick = async () => {
    const picked = await window.nextTerm.pickUploadFolder();
    if (!picked) return;
    const res = await window.nextTerm.sftpUploadFiles(activeTab.id, cwd, [picked]);
    if (!res.ok) addToast('error', `上传文件夹失败: ${res.error}`);
  };

  const cdInTerminal = (dirPath: string) => {
    window.nextTerm.sshWrite(activeTab.id, `cd ${shellEscapePosix(dirPath)}\r`);
    addToast('info', `已在终端切换目录到 ${dirPath}`);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;
    const localPaths = files.map((f) => window.nextTerm.getPathForFile(f)).filter(Boolean);
    if (localPaths.length === 0) {
      addToast('error', '无法读取拖拽文件的本地路径，请使用“上传文件”按钮');
      return;
    }
    const res = await window.nextTerm.sftpUploadFiles(activeTab.id, cwd, localPaths);
    if (!res.ok) {
      addToast('error', `上传失败: ${res.error}`);
    } else if (res.started > 0) {
      addToast('info', `已加入 ${res.started} 个文件到上传队列`);
    }
  };

  const handleRowClick = (e: React.MouseEvent, entry: SftpEntry, index: number) => {
    if (e.shiftKey && lastSelectedIdx !== null) {
      const start = Math.min(lastSelectedIdx, index);
      const end = Math.max(lastSelectedIdx, index);
      const range = visibleEntries.slice(start, end + 1).map((item) => item.path);
      setSelectedPaths(range);
      return;
    }
    setLastSelectedIdx(index);
    if (e.ctrlKey || e.metaKey) {
      setSelectedPaths((prev) =>
        prev.includes(entry.path) ? prev.filter((p) => p !== entry.path) : [...prev, entry.path],
      );
    } else {
      setSelectedPaths([entry.path]);
    }
  };

  const handleListKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && cwd !== '/') {
      e.preventDefault();
      void sftpNavigate(activeTab.id, posixParent(cwd));
    } else if (e.key === 'F2' && selectedPaths.length === 1) {
      e.preventDefault();
      const target = visibleEntries.find((item) => item.path === selectedPaths[0]);
      if (target) setRenameTarget(target);
    } else if (e.key === 'Delete' && selectedPaths.length === 1) {
      e.preventDefault();
      const target = visibleEntries.find((item) => item.path === selectedPaths[0]);
      if (target) setDeleteTarget(target);
    }
  };

  return (
    <div className="panel-body">
      {/* Action Bar */}
      <div className="sftp-header-bar">
        <button
          className="icon-btn"
          title="返回上级目录 (Backspace)"
          onClick={() => void sftpNavigate(activeTab.id, posixParent(cwd))}
          disabled={cwd === '/'}
        >
          <CornerLeftUp size={14} />
        </button>
        <button
          className="icon-btn"
          title="用户主目录 (~)"
          onClick={() => void sftpNavigate(activeTab.id, '~')}
        >
          <Home size={14} />
        </button>
        <button
          className="icon-btn"
          title="刷新当前目录"
          onClick={() => void sftpRefresh(activeTab.id)}
        >
          <RefreshCw size={13} className={sftpState?.loading ? 'spin' : ''} />
        </button>
        <button
          className="icon-btn"
          title="在终端中 cd 进入当前 SFTP 目录"
          onClick={() => cdInTerminal(cwd)}
        >
          <Terminal size={13} />
        </button>

        <div style={{ width: 1, height: 16, background: 'var(--border)', margin: '0 1px' }} />

        <button className="icon-btn" title="上传文件到当前目录" onClick={() => void handleUploadFilesClick()}>
          <Upload size={14} />
        </button>
        <button className="icon-btn" title="上传整个文件夹" onClick={() => void handleUploadFolderClick()}>
          <FolderUp size={14} />
        </button>
        <button
          className="icon-btn"
          title={selectedPaths.length > 1 ? `下载选中的 ${selectedPaths.length} 项` : '下载选中项'}
          disabled={selectedPaths.length === 0}
          onClick={() => void handleDownloadSelected()}
        >
          <Download size={14} />
        </button>
        <button className="icon-btn" title="新建远端文件夹" onClick={() => setMkdirOpen(true)}>
          <FolderPlus size={14} />
        </button>
        <button className="icon-btn" title="新建空文件" onClick={() => setNewFileOpen(true)}>
          <FilePlus size={13} />
        </button>

        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 2 }}>
          <button
            className={`icon-btn ${settings.followTerminalDir ? 'active' : ''}`}
            title={settings.followTerminalDir ? '跟随终端目录：已开启' : '跟随终端目录：已关闭'}
            onClick={() => {
              const next = !settings.followTerminalDir;
              void updateSettings({ followTerminalDir: next });
              addToast('info', next ? 'SFTP 已开启“跟随终端目录”' : 'SFTP 已关闭“跟随终端目录”');
            }}
          >
            <Link size={13} />
          </button>
          <button
            className={`icon-btn ${settings.showHiddenFiles ? 'active' : ''}`}
            title={settings.showHiddenFiles ? '隐藏以 . 开头的文件' : '显示隐藏文件 (.dotfiles)'}
            onClick={() => void updateSettings({ showHiddenFiles: !settings.showHiddenFiles })}
          >
            {settings.showHiddenFiles ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
        </div>
      </div>

      {/* Interactive Breadcrumb / Editable Path Bar */}
      {editingPath ? (
        <form
          className="sftp-path-form"
          onSubmit={(e) => {
            e.preventDefault();
            setEditingPath(false);
            void sftpNavigate(activeTab.id, pathInput);
          }}
        >
          <input
            className="sftp-path-input"
            autoFocus
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            onBlur={() => setEditingPath(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setPathInput(cwd);
                setEditingPath(false);
              }
            }}
            placeholder="/remote/path"
          />
        </form>
      ) : (
        <div
          className="sftp-breadcrumb-bar"
          onDoubleClick={() => setEditingPath(true)}
          title="点击目录跳转，双击或点右侧按钮手动输入路径"
        >
          <div className="sftp-breadcrumbs">
            <button
              type="button"
              className="sftp-crumb"
              onClick={() => void sftpNavigate(activeTab.id, '/')}
            >
              /
            </button>
            {breadcrumbSegments.map((seg, idx) => {
              const full = `/${breadcrumbSegments.slice(0, idx + 1).join('/')}`;
              return (
                <React.Fragment key={full}>
                  <ChevronRight size={11} color="var(--text-3)" style={{ flexShrink: 0 }} />
                  <button
                    type="button"
                    className={`sftp-crumb ${idx === breadcrumbSegments.length - 1 ? 'current' : ''}`}
                    onClick={() => void sftpNavigate(activeTab.id, full)}
                  >
                    {seg}
                  </button>
                </React.Fragment>
              );
            })}
          </div>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 22, height: 22 }}
            onClick={() => setEditingPath(true)}
            title="手动输入远端路径"
          >
            <Edit3 size={11} />
          </button>
        </div>
      )}

      {/* Quick Filter + Sort Bar */}
      <div className="panel-toolbar" style={{ padding: '5px 8px', gap: 5 }}>
        <div className="search-box" style={{ height: 24 }}>
          <Search size={12} />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="过滤当前目录..."
            style={{ fontSize: 11.5 }}
          />
          {filter && (
            <button
              type="button"
              className="tab-close"
              onClick={() => setFilter('')}
              title="清空过滤"
            >
              <X size={11} />
            </button>
          )}
        </div>
      </div>

      <div className="sftp-sort-bar">
        <button
          type="button"
          className={`sftp-sort-btn ${sortField === 'name' ? 'active' : ''}`}
          onClick={() => toggleSort('name')}
        >
          名称 {sortField === 'name' ? (sortAsc ? '↑' : '↓') : ''}
        </button>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={`sftp-sort-btn ${sortField === 'size' ? 'active' : ''}`}
            onClick={() => toggleSort('size')}
          >
            大小 {sortField === 'size' ? (sortAsc ? '↑' : '↓') : ''}
          </button>
          <button
            type="button"
            className={`sftp-sort-btn ${sortField === 'mtime' ? 'active' : ''}`}
            onClick={() => toggleSort('mtime')}
          >
            时间 {sortField === 'mtime' ? (sortAsc ? '↑' : '↓') : ''}
          </button>
        </div>
      </div>

      {/* File List + Drag & Drop Upload Zone */}
      <div
        className={`sftp-list-wrap ${dragOver ? 'drag-over' : ''}`}
        tabIndex={0}
        onKeyDown={handleListKeyDown}
        onContextMenu={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            setContextMenu({ x: e.clientX, y: e.clientY });
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          dragDepthRef.current += 1;
          setDragOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setDragOver(false);
        }}
        onDrop={(e) => void handleDrop(e)}
      >
        {dragOver && (
          <div className="sftp-drop-overlay">
            <Upload size={26} />
            <span>松开鼠标上传到</span>
            <code style={{ fontSize: 11.5, color: 'var(--text-1)' }}>{cwd}</code>
          </div>
        )}

        {sftpState?.error && <div className="sftp-error">{sftpState.error}</div>}

        {sftpState?.loading && visibleEntries.length === 0 ? (
          <div className="sftp-empty">正在加载目录...</div>
        ) : visibleEntries.length === 0 ? (
          <div className="sftp-empty">
            <div>{filter ? '没有匹配的文件' : '目录为空'}</div>
            <div style={{ fontSize: 11 }}>可直接将本地文件或文件夹拖拽到此处上传</div>
          </div>
        ) : (
          visibleEntries.map((entry, idx) => {
            const isSelected = selectedPaths.includes(entry.path);
            return (
              <div
                key={entry.path}
                className={`sftp-row ${isSelected ? 'selected' : ''}`}
                onClick={(e) => handleRowClick(e, entry, idx)}
                onDoubleClick={() => void handleOpenEntry(entry)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!selectedPaths.includes(entry.path)) {
                    setSelectedPaths([entry.path]);
                  }
                  setContextMenu({ x: e.clientX, y: e.clientY, entry });
                }}
                title={`${entry.path}\n权限: ${entry.permissions}\n修改: ${formatDateTime(entry.modifyTime)}${entry.type === 'file' && isLikelyTextFile(entry.name) ? '\n双击在线编辑' : ''}`}
              >
                <span className="sftp-row-icon">
                  {entry.type === 'directory' ? (
                    <Folder size={14} color="#60a5fa" />
                  ) : entry.type === 'symlink' ? (
                    <Link2 size={14} color="#c084fc" />
                  ) : isLikelyTextFile(entry.name) ? (
                    <FileCode2 size={14} color="#38bdf8" />
                  ) : (
                    <FileIcon size={14} color="#94a3b8" />
                  )}
                </span>
                <div className="sftp-row-main">
                  <div className="sftp-row-name">{entry.name}</div>
                  <div className="sftp-row-meta">
                    <span>{entry.type === 'directory' ? '目录' : formatBytes(entry.size)}</span>
                    <span>{entry.permissions}</span>
                  </div>
                </div>
                <div className="sftp-row-actions">
                  {entry.type !== 'directory' && (
                    <button
                      className="icon-btn"
                      title="在线查看 / 编辑"
                      onClick={(e) => {
                        e.stopPropagation();
                        openRemoteEditor(activeTab.id, entry.path, entry.name);
                      }}
                    >
                      <FileCode2 size={12} />
                    </button>
                  )}
                  <button
                    className="icon-btn"
                    title="下载"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDownloadEntry(entry);
                    }}
                  >
                    <Download size={12} />
                  </button>
                  <button
                    className="icon-btn"
                    title="删除"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTarget(entry);
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Transfer Queue */}
      {tabTransfers.length > 0 && (
        <div className="transfer-drawer">
          <div className="transfer-header">
            <span>传输队列 ({tabTransfers.length})</span>
            <button
              className="btn btn-ghost"
              style={{ height: 20, padding: '0 6px', fontSize: 11 }}
              onClick={clearCompletedTransfers}
            >
              清理已完成
            </button>
          </div>
          <div className="transfer-list">
            {tabTransfers.map((t) => {
              const pct =
                t.totalBytes > 0
                  ? Math.min(100, Math.round((t.transferredBytes / t.totalBytes) * 100))
                  : t.status === 'completed'
                    ? 100
                    : 0;
              const isActive = t.status === 'queued' || t.status === 'transferring';
              return (
                <div key={t.id} className="transfer-item">
                  <div className="transfer-item-top">
                    {t.direction === 'upload' ? (
                      <ArrowUp size={12} color="#38bdf8" />
                    ) : (
                      <ArrowDown size={12} color="#4ade80" />
                    )}
                    <span className="transfer-name" title={`${t.localPath} ↔ ${t.remotePath}`}>
                      {t.fileName}
                    </span>
                    {t.status === 'completed' && t.direction === 'download' && (
                      <button
                        className="tab-close"
                        title="在文件夹中显示已下载文件"
                        onClick={() => void window.nextTerm.showItemInFolder(t.localPath)}
                      >
                        <FolderOpen size={11} />
                      </button>
                    )}
                    {isActive && (
                      <button
                        className="tab-close"
                        title="取消传输"
                        onClick={() => void window.nextTerm.sftpCancelTransfer(t.id)}
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                  <div className="transfer-progress-bar">
                    <div
                      className={`transfer-progress-fill ${
                        t.status === 'completed'
                          ? 'done'
                          : t.status === 'failed' || t.status === 'cancelled'
                            ? 'err'
                            : ''
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="transfer-meta">
                    <span>
                      {t.status === 'transferring'
                        ? `${formatBytes(t.transferredBytes)} / ${formatBytes(t.totalBytes)}`
                        : t.status === 'completed'
                          ? `完成 · ${formatBytes(t.totalBytes)}`
                          : t.status === 'queued'
                            ? '排队中...'
                            : t.status === 'cancelled'
                              ? '已取消'
                              : `失败: ${t.error || '错误'}`}
                    </span>
                    <span>
                      {t.status === 'transferring' ? `${pct}% · ${formatSpeed(t.speedBps)}` : `${pct}%`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Context Menu (Viewport Clamped) */}
      {contextMenu && (
        <ContextMenu x={contextMenu.x} y={contextMenu.y} onClose={() => setContextMenu(null)}>
          {contextMenu.entry ? (
            <>
              {contextMenu.entry.type !== 'directory' ? (
                <button
                  className="context-menu-item"
                  onClick={() => {
                    const target = contextMenu.entry!;
                    setContextMenu(null);
                    openRemoteEditor(activeTab.id, target.path, target.name);
                  }}
                >
                  <FileCode2 size={13} />
                  在线查看 / 编辑
                </button>
              ) : (
                <button
                  className="context-menu-item"
                  onClick={() => {
                    const target = contextMenu.entry!;
                    setContextMenu(null);
                    cdInTerminal(target.path);
                  }}
                >
                  <Terminal size={13} />
                  在终端中 cd 进入
                </button>
              )}
              <button
                className="context-menu-item"
                onClick={() => {
                  const target = contextMenu.entry!;
                  setContextMenu(null);
                  void handleDownloadEntry(target);
                }}
              >
                <Download size={13} />
                下载到本地
              </button>
              <button
                className="context-menu-item"
                onClick={() => {
                  const target = contextMenu.entry!;
                  setContextMenu(null);
                  void navigator.clipboard.writeText(target.path);
                  addToast('info', '已复制远端路径');
                }}
              >
                复制完整路径
              </button>
              <button
                className="context-menu-item"
                onClick={() => {
                  const target = contextMenu.entry!;
                  setContextMenu(null);
                  setRenameTarget(target);
                }}
              >
                <Edit3 size={13} />
                重命名 (F2)
              </button>
              <button
                className="context-menu-item"
                onClick={() => {
                  const target = contextMenu.entry!;
                  setContextMenu(null);
                  setChmodTarget(target);
                }}
              >
                <Lock size={13} />
                修改权限 (chmod)
              </button>
              <div className="context-menu-sep" />
              <button
                className="context-menu-item danger"
                onClick={() => {
                  const target = contextMenu.entry!;
                  setContextMenu(null);
                  setDeleteTarget(target);
                }}
              >
                <Trash2 size={13} />
                删除 (Delete)
              </button>
            </>
          ) : (
            <>
              <button
                className="context-menu-item"
                onClick={() => {
                  setContextMenu(null);
                  void handleUploadFilesClick();
                }}
              >
                <Upload size={13} />
                上传文件到此处
              </button>
              <button
                className="context-menu-item"
                onClick={() => {
                  setContextMenu(null);
                  setMkdirOpen(true);
                }}
              >
                <FolderPlus size={13} />
                新建文件夹
              </button>
              <button
                className="context-menu-item"
                onClick={() => {
                  setContextMenu(null);
                  setNewFileOpen(true);
                }}
              >
                <FilePlus size={13} />
                新建空文件
              </button>
              <div className="context-menu-sep" />
              <button
                className="context-menu-item"
                onClick={() => {
                  setContextMenu(null);
                  cdInTerminal(cwd);
                }}
              >
                <Terminal size={13} />
                在终端中 cd 到当前目录
              </button>
              <button
                className="context-menu-item"
                onClick={() => {
                  setContextMenu(null);
                  void sftpRefresh(activeTab.id);
                }}
              >
                <RefreshCw size={13} />
                刷新目录
              </button>
            </>
          )}
        </ContextMenu>
      )}

      {/* Modals */}
      <ChmodModal
        entry={chmodTarget}
        onCancel={() => setChmodTarget(null)}
        onApply={async (mode) => {
          const target = chmodTarget;
          setChmodTarget(null);
          if (!target) return;
          const res = await window.nextTerm.sftpChmod(activeTab.id, target.path, mode);
          if (!res.ok) addToast('error', `修改权限失败: ${res.error}`);
          else {
            addToast('success', `已将 ${target.name} 权限更新为 ${mode.toString(8).padStart(3, '0')}`);
            await sftpRefresh(activeTab.id);
          }
        }}
      />

      <ConfirmDialog
        open={mkdirOpen}
        title="新建远端文件夹"
        message={`将在 ${cwd} 下创建新目录`}
        inputLabel="文件夹名称"
        inputPlaceholder="new-folder"
        confirmLabel="创建"
        onCancel={() => setMkdirOpen(false)}
        onConfirm={async (folderName) => {
          setMkdirOpen(false);
          if (!folderName) return;
          const res = await window.nextTerm.sftpMkdir(activeTab.id, posixJoin(cwd, folderName));
          if (!res.ok) addToast('error', `创建失败: ${res.error}`);
          else await sftpRefresh(activeTab.id);
        }}
      />

      <ConfirmDialog
        open={newFileOpen}
        title="新建远端空文件"
        message={`将在 ${cwd} 下创建新文件`}
        inputLabel="文件名"
        inputPlaceholder="notes.txt"
        confirmLabel="创建"
        onCancel={() => setNewFileOpen(false)}
        onConfirm={async (fileName) => {
          setNewFileOpen(false);
          if (!fileName) return;
          const res = await window.nextTerm.sftpCreateFile(activeTab.id, posixJoin(cwd, fileName));
          if (!res.ok) addToast('error', `创建失败: ${res.error}`);
          else await sftpRefresh(activeTab.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(renameTarget)}
        title="重命名"
        message={`原路径：${renameTarget?.path ?? ''}`}
        inputLabel="新名称"
        initialInput={renameTarget?.name ?? ''}
        confirmLabel="保存"
        onCancel={() => setRenameTarget(null)}
        onConfirm={async (newName) => {
          const target = renameTarget;
          setRenameTarget(null);
          if (!target || !newName || newName === target.name) return;
          const nextPath = posixJoin(posixParent(target.path), newName);
          const res = await window.nextTerm.sftpRename(activeTab.id, target.path, nextPath);
          if (!res.ok) addToast('error', `重命名失败: ${res.error}`);
          else await sftpRefresh(activeTab.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.type === 'directory' ? '删除远端目录' : '删除远端文件'}
        message={
          deleteTarget?.type === 'directory'
            ? `确定要递归删除目录 "${deleteTarget.path}" 及其所有子文件吗？此操作无法恢复！`
            : `确定要删除文件 "${deleteTarget?.path}" 吗？此操作无法恢复。`
        }
        confirmLabel="确认删除"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (!target) return;
          const res = await window.nextTerm.sftpDelete(
            activeTab.id,
            target.path,
            target.type === 'directory',
          );
          if (!res.ok) addToast('error', `删除失败: ${res.error}`);
          else {
            addToast('success', `已删除 ${target.name}`);
            await sftpRefresh(activeTab.id);
          }
        }}
      />
    </div>
  );
};
