import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Command,
  FileCode2,
  FileUp,
  FolderOpen,
  GitFork,
  Globe,
  Plus,
  Radio,
  Search,
  Server,
  Sliders,
  Terminal,
  Trash2,
  Zap,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  badge?: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const open = useAppStore((s) => s.commandPaletteOpen);
  const setOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const sessions = useAppStore((s) => s.sessions);
  const tabs = useAppStore((s) => s.tabs);
  const snippets = useAppStore((s) => s.snippets);
  const broadcastMode = useAppStore((s) => s.broadcastMode);
  const monitorVisible = useAppStore((s) => s.monitorVisible);
  const connectSession = useAppStore((s) => s.connectSession);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const setSidebarVisible = useAppStore((s) => s.setSidebarVisible);
  const setSidebarTab = useAppStore((s) => s.setSidebarTab);
  const setMonitorVisible = useAppStore((s) => s.setMonitorVisible);
  const setBroadcastMode = useAppStore((s) => s.setBroadcastMode);
  const openSessionModal = useAppStore((s) => s.openSessionModal);
  const setSettingsModalOpen = useAppStore((s) => s.setSettingsModalOpen);
  const setMobaImportModalOpen = useAppStore((s) => s.setMobaImportModalOpen);
  const setClearSessionsConfirmOpen = useAppStore((s) => s.setClearSessionsConfirmOpen);
  const importSshConfig = useAppStore((s) => s.importSshConfig);
  const sendCommandToTerminal = useAppStore((s) => s.sendCommandToTerminal);

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [];

    for (const t of tabs) {
      list.push({
        id: `tab:${t.id}`,
        group: '已打开标签页',
        label: t.title,
        subtitle: `${t.username}@${t.host}:${t.port}`,
        badge:
          t.status === 'connected'
            ? '已连接'
            : t.status === 'reconnecting'
              ? '自动重连中'
              : t.status === 'connecting'
                ? '连接中'
                : '已断开',
        icon: <Terminal size={14} color={t.status === 'connected' ? '#4ade80' : '#94a3b8'} />,
        run: () => setActiveTab(t.id),
      });
    }

    for (const s of sessions) {
      list.push({
        id: `session:${s.id}`,
        group: '连接已保存会话',
        label: s.name,
        subtitle: `${s.username}@${s.host}:${s.port}${s.group ? ` · ${s.group}` : ''}`,
        badge: s.jumpHosts.length > 0 ? `${s.jumpHosts.length}跳` : undefined,
        icon:
          s.jumpHosts.length > 0 ? (
            <GitFork size={14} color="#fbbf24" />
          ) : (
            <Server size={14} color={s.color || '#60a5fa'} />
          ),
        run: () => void connectSession(s),
      });
    }

    for (const sn of snippets) {
      list.push({
        id: `snippet:${sn.id}`,
        group: '执行快捷命令',
        label: sn.name,
        subtitle: sn.command,
        badge: sn.category,
        icon: <Zap size={14} color="#a78bfa" />,
        run: () => sendCommandToTerminal(sn.command, sn.autoExecute),
      });
    }

    list.push(
      {
        id: 'act:new-session',
        group: '快捷操作',
        label: '新建 SSH 会话',
        subtitle: '保存主机、密钥与多级跳板机配置',
        icon: <Plus size={14} color="#60a5fa" />,
        run: () => openSessionModal(),
      },
      {
        id: 'act:import-moba',
        group: '快捷操作',
        label: '导入 MobaXterm 会话配置 (.mxtsessions / MobaXterm.ini)',
        subtitle: '自动扫描本机 MobaXterm 或选择文件，保留分组、私钥与多级跳板机',
        icon: <FileUp size={14} color="#4ade80" />,
        run: () => setMobaImportModalOpen(true),
      },
      {
        id: 'act:import-ssh-config',
        group: '快捷操作',
        label: '从 ~/.ssh/config 导入会话',
        subtitle: '自动解析 Host / HostName / User / IdentityFile / ProxyJump',
        icon: <FileCode2 size={14} color="#38bdf8" />,
        run: () => void importSshConfig(),
      },
      {
        id: 'act:network-proxy',
        group: '快捷操作',
        label: '配置本地 VPN / 代理 (SOCKS5 / HTTP) 与跳板机切换',
        subtitle: '支持 Clash / Mihomo / v2rayN 本地代理及一键绕过/恢复跳板机',
        icon: <Globe size={14} color="#38bdf8" />,
        run: () => setSettingsModalOpen(true, 'network'),
      },
      {
        id: 'act:settings',
        group: '快捷操作',
        label: '打开偏好设置 (主题 / 字体 / Known Hosts)',
        subtitle: 'Ctrl+,',
        icon: <Sliders size={14} color="#94a3b8" />,
        run: () => setSettingsModalOpen(true),
      },
      {
        id: 'act:sftp',
        group: '快捷操作',
        label: '打开 SFTP 文件浏览器',
        subtitle: '查看、上传、下载和在线编辑远端文件',
        icon: <FolderOpen size={14} color="#60a5fa" />,
        run: () => {
          setSidebarVisible(true);
          setSidebarTab('sftp');
        },
      },
      {
        id: 'act:broadcast',
        group: '快捷操作',
        label: broadcastMode ? '关闭多标签同步广播输入' : '开启多标签同步广播输入',
        subtitle: '同时向所有已连接的 SSH 终端发送相同键盘输入',
        icon: <Radio size={14} color={broadcastMode ? '#f59e0b' : '#94a3b8'} />,
        run: () => setBroadcastMode(!broadcastMode),
      },
      {
        id: 'act:monitor',
        group: '快捷操作',
        label: monitorVisible ? '隐藏底部性能监控栏' : '显示底部性能监控栏',
        subtitle: '实时查看远程 CPU、内存、磁盘、网络与 Top 进程',
        icon: <Activity size={14} color="#22c55e" />,
        run: () => setMonitorVisible(!monitorVisible),
      },
      ...(sessions.length > 0
        ? [
            {
              id: 'act:clear-all-sessions',
              group: '危险操作',
              label: `一键清空全部已保存会话 (${sessions.length})`,
              subtitle: '删除所有已保存的服务器配置（需二次确认）',
              icon: <Trash2 size={14} color="#f87171" />,
              run: () => setClearSessionsConfirmOpen(true),
            },
          ]
        : []),
    );

    const q = query.trim().toLowerCase();
    if (!q) return list.slice(0, 18);
    return list
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          (item.subtitle ?? '').toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q) ||
          (item.badge ?? '').toLowerCase().includes(q),
      )
      .slice(0, 24);
  }, [
    tabs,
    sessions,
    snippets,
    query,
    broadcastMode,
    monitorVisible,
    setActiveTab,
    connectSession,
    sendCommandToTerminal,
    openSessionModal,
    setMobaImportModalOpen,
    setClearSessionsConfirmOpen,
    importSshConfig,
    setSettingsModalOpen,
    setSidebarVisible,
    setSidebarTab,
    setBroadcastMode,
    setMonitorVisible,
  ]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!open) return null;

  const executeItem = (item: PaletteItem | undefined) => {
    if (!item) return;
    setOpen(false);
    item.run();
  };

  return (
    <div className="modal-backdrop palette-backdrop" onMouseDown={() => setOpen(false)}>
      <div className="palette-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input-row">
          <Search size={15} color="#60a5fa" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((prev) => (items.length ? (prev + 1) % items.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((prev) =>
                  items.length ? (prev - 1 + items.length) % items.length : 0,
                );
              } else if (e.key === 'Enter') {
                e.preventDefault();
                executeItem(items[selectedIdx]);
              }
            }}
            placeholder="搜索会话、切换标签、运行快捷命令或操作..."
          />
          <kbd className="kbd-chip">ESC</kbd>
        </div>

        <div className="palette-list">
          {items.length === 0 ? (
            <div className="sftp-empty" style={{ padding: '26px 12px' }}>
              <Command size={22} opacity={0.45} />
              <div>没有匹配的会话或命令</div>
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className={`palette-item ${idx === selectedIdx ? 'selected' : ''}`}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => executeItem(item)}
              >
                <span className="palette-item-icon">{item.icon}</span>
                <div className="palette-item-main">
                  <div className="palette-item-label">{item.label}</div>
                  {item.subtitle && <div className="palette-item-sub">{item.subtitle}</div>}
                </div>
                {item.badge && <span className="palette-badge">{item.badge}</span>}
                <span className="palette-group-tag">{item.group}</span>
              </button>
            ))
          )}
        </div>

        <div className="palette-footer">
          <span>↑↓ 选择</span>
          <span>Enter 执行</span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </div>
  );
};
