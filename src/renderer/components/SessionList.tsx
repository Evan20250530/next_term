import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FileCode2,
  FileUp,
  Folder,
  GitFork,
  KeyRound,
  LayoutList,
  Play,
  Plus,
  Rows3,
  Search,
  Server,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { SessionConfig } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { ConfirmDialog } from './ConfirmDialog';
import { ContextMenu } from './ContextMenu';

interface ContextMenuState {
  x: number;
  y: number;
  session: SessionConfig;
}

export const SessionList: React.FC = () => {
  const sessions = useAppStore((s) => s.sessions);
  const tabs = useAppStore((s) => s.tabs);
  const compact = useAppStore((s) => s.settings.compactSessionList);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const openSessionModal = useAppStore((s) => s.openSessionModal);
  const connectSession = useAppStore((s) => s.connectSession);
  const deleteSession = useAppStore((s) => s.deleteSession);
  const duplicateSession = useAppStore((s) => s.duplicateSession);
  const exportSessions = useAppStore((s) => s.exportSessions);
  const importSessions = useAppStore((s) => s.importSessions);
  const importSshConfig = useAppStore((s) => s.importSshConfig);
  const setMobaImportModalOpen = useAppStore((s) => s.setMobaImportModalOpen);
  const setClearSessionsConfirmOpen = useAppStore((s) => s.setClearSessionsConfirmOpen);

  const [query, setQuery] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SessionConfig | null>(null);

  const activeCountBySession = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of tabs) {
      if (
        t.sessionId &&
        (t.status === 'connected' || t.status === 'connecting' || t.status === 'reconnecting')
      ) {
        map.set(t.sessionId, (map.get(t.sessionId) ?? 0) + 1);
      }
    }
    return map;
  }, [tabs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.host.toLowerCase().includes(q) ||
        s.username.toLowerCase().includes(q) ||
        s.group.toLowerCase().includes(q) ||
        s.jumpHosts.some((j) => j.host.toLowerCase().includes(q) || (j.label ?? '').toLowerCase().includes(q)),
    );
  }, [sessions, query]);

  const { ungrouped, grouped } = useMemo(() => {
    const root: SessionConfig[] = [];
    const map = new Map<string, SessionConfig[]>();
    for (const s of filtered) {
      if (!s.group) {
        root.push(s);
      } else {
        const list = map.get(s.group) ?? [];
        list.push(s);
        map.set(s.group, list);
      }
    }
    const sortedGroups = Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
    return { ungrouped: root, grouped: sortedGroups };
  }, [filtered]);

  const visibleSessions = useMemo(() => {
    const out: SessionConfig[] = [];
    for (const [groupName, items] of grouped) {
      const collapsed = Boolean(collapsedGroups[groupName]) && !query.trim();
      if (!collapsed) out.push(...items);
    }
    out.push(...ungrouped);
    return out;
  }, [grouped, ungrouped, collapsedGroups, query]);

  const handleTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (visibleSessions.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const idx = visibleSessions.findIndex((s) => s.id === selectedId);
      const nextIdx =
        idx < 0
          ? 0
          : e.key === 'ArrowDown'
            ? Math.min(visibleSessions.length - 1, idx + 1)
            : Math.max(0, idx - 1);
      setSelectedId(visibleSessions[nextIdx].id);
    } else if (e.key === 'Enter' && selectedId) {
      const target = visibleSessions.find((s) => s.id === selectedId);
      if (target) {
        e.preventDefault();
        void connectSession(target);
      }
    }
  };

  const toggleGroup = (groupName: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupName]: !prev[groupName] }));
  };

  const renderSessionRow = (s: SessionConfig, nested: boolean) => {
    const activeCount = activeCountBySession.get(s.id) ?? 0;
    const hasJumps = s.jumpHosts.length > 0;
    const jumpsActive = hasJumps && s.jumpHostsEnabled;
    const jumpSummary = s.jumpHosts.map((j) => j.label || j.host).join(' → ');
    const tooltip = [
      `${s.name}`,
      `${s.username}@${s.host}:${s.port}`,
      s.authType === 'privateKey' && s.privateKeyPath ? `私钥: ${s.privateKeyPath}` : '密码认证',
      hasJumps ? (jumpsActive ? `跳板机: ${jumpSummary}` : `跳板机 (已绕过): ${jumpSummary}`) : '',
      '双击立即连接 · 右键更多操作',
    ]
      .filter(Boolean)
      .join('\n');

    if (compact) {
      const isSelected = selectedId === s.id;
      return (
        <div
          key={s.id}
          className={`session-item compact ${nested ? 'nested' : ''} ${isSelected ? 'selected' : ''}`}
          onClick={() => setSelectedId(s.id)}
          onDoubleClick={() => {
            setSelectedId(s.id);
            void connectSession(s);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setSelectedId(s.id);
            setMenu({ x: e.clientX, y: e.clientY, session: s });
          }}
          title={tooltip}
        >
          <span className="session-compact-icon">
            {s.authType === 'privateKey' ? (
              <KeyRound size={12} color="#eab308" />
            ) : (
              <Terminal size={12} color={s.color || '#60a5fa'} />
            )}
          </span>
          <span className="session-compact-name">{s.name}</span>
          {activeCount > 0 && (
            <span className="session-live-badge" title={`当前已打开 ${activeCount} 个连接标签`}>
              {activeCount}
            </span>
          )}
          {jumpsActive && (
            <span className="session-compact-jump" title={`经由 ${jumpSummary}`}>
              <GitFork size={11} />
            </span>
          )}
        </div>
      );
    }

    const isSelected = selectedId === s.id;
    return (
      <div
        key={s.id}
        className={`session-item ${nested ? 'nested' : ''} ${isSelected ? 'selected' : ''}`}
        onClick={() => setSelectedId(s.id)}
        onDoubleClick={() => {
          setSelectedId(s.id);
          void connectSession(s);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setSelectedId(s.id);
          setMenu({ x: e.clientX, y: e.clientY, session: s });
        }}
        title={tooltip}
      >
        <span
          className="session-dot"
          style={{
            background: s.color || '#3b82f6',
            boxShadow: activeCount > 0 ? `0 0 7px ${s.color || '#22c55e'}` : undefined,
          }}
        />
        <div className="session-info">
          <div className="session-name" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {s.name}
            </span>
            {activeCount > 0 && (
              <span className="session-live-badge" title={`当前已打开 ${activeCount} 个连接标签`}>
                {activeCount}
              </span>
            )}
          </div>
          <div className="session-sub">
            {s.username}@{s.host}:{s.port}
          </div>
          {jumpsActive && (
            <div className="session-jump-sub">
              <GitFork size={10} />
              <span>经由 {jumpSummary}</span>
            </div>
          )}
        </div>
        <div className="session-actions">
          <button
            className="icon-btn"
            title="连接"
            onClick={(e) => {
              e.stopPropagation();
              void connectSession(s);
            }}
          >
            <Play size={12} />
          </button>
          <button
            className="icon-btn"
            title="编辑"
            onClick={(e) => {
              e.stopPropagation();
              openSessionModal(s);
            }}
          >
            <Edit3 size={12} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="panel-body">
      <div className="panel-toolbar" style={{ gap: 4, padding: '6px 7px' }}>
        <div className="search-box">
          <Search size={13} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索会话 / IP / 跳板机..."
          />
          {query && (
            <button type="button" className="tab-close" onClick={() => setQuery('')}>
              <X size={11} />
            </button>
          )}
        </div>
        <button
          className="icon-btn"
          style={{ width: 26, height: 26 }}
          title="新建 SSH 会话"
          onClick={() => openSessionModal()}
        >
          <Plus size={15} />
        </button>
        <button
          className={`icon-btn ${compact ? 'active' : ''}`}
          style={{ width: 26, height: 26 }}
          title={compact ? '当前：紧凑单行模式（点击切换详细多行）' : '当前：详细多行模式（点击切换紧凑单行）'}
          onClick={() => void updateSettings({ compactSessionList: !compact })}
        >
          {compact ? <Rows3 size={14} /> : <LayoutList size={14} />}
        </button>
      </div>

      <div className="session-quick-bar">
        <button
          type="button"
          className="session-quick-btn"
          title="导入 MobaXterm 会话 (.mxtsessions / MobaXterm.ini)"
          onClick={() => setMobaImportModalOpen(true)}
        >
          <FileUp size={11} color="#4ade80" />
          Moba导入
        </button>
        <button
          type="button"
          className="session-quick-btn"
          title="从 ~/.ssh/config 一键导入会话"
          onClick={() => void importSshConfig()}
        >
          <FileCode2 size={11} color="#38bdf8" />
          SSH配置
        </button>
        <button
          type="button"
          className="icon-btn"
          style={{ width: 22, height: 22 }}
          title="导入会话配置 (JSON)"
          onClick={() => void importSessions()}
        >
          <Upload size={12} />
        </button>
        <button
          type="button"
          className="icon-btn"
          style={{ width: 22, height: 22 }}
          title="导出会话配置 (JSON)"
          onClick={() => void exportSessions()}
          disabled={sessions.length === 0}
        >
          <Download size={12} />
        </button>
        <button
          type="button"
          className="icon-btn"
          style={{
            width: 22,
            height: 22,
            marginLeft: 'auto',
            ...(sessions.length > 0 ? { color: '#fca5a5' } : {}),
          }}
          title="一键清空全部已保存会话"
          onClick={() => setClearSessionsConfirmOpen(true)}
          disabled={sessions.length === 0}
        >
          <Trash2 size={12} />
        </button>
      </div>

      <div
        className={`session-tree ${compact ? 'compact' : ''}`}
        tabIndex={0}
        onKeyDown={handleTreeKeyDown}
      >
        {filtered.length === 0 ? (
          <div className="sftp-empty">
            <Server size={28} opacity={0.45} />
            <div>{sessions.length === 0 ? '暂无保存的会话' : '没有匹配的会话'}</div>
            {sessions.length === 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
                <button className="btn btn-primary" onClick={() => openSessionModal()}>
                  <Plus size={13} />
                  新建第一个会话
                </button>
                <button className="btn" onClick={() => setMobaImportModalOpen(true)}>
                  <FileUp size={13} color="#4ade80" />
                  导入 MobaXterm 配置
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {grouped.map(([groupName, items]) => {
              const collapsed = Boolean(collapsedGroups[groupName]) && !query.trim();
              return (
                <div key={groupName} style={{ marginBottom: 4 }}>
                  <div className="group-header" onClick={() => toggleGroup(groupName)}>
                    {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    <Folder size={13} color="#60a5fa" />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {groupName}
                    </span>
                    <span className="group-count">{items.length}</span>
                  </div>
                  {!collapsed && items.map((item) => renderSessionRow(item, true))}
                </div>
              );
            })}

            {ungrouped.map((item) => renderSessionRow(item, false))}
          </>
        )}
      </div>

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <button
            className="context-menu-item"
            onClick={() => {
              const target = menu.session;
              setMenu(null);
              void connectSession(target);
            }}
          >
            <Play size={13} />
            连接此会话
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              const target = menu.session;
              setMenu(null);
              openSessionModal(target);
            }}
          >
            <Edit3 size={13} />
            编辑会话
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              const target = menu.session;
              setMenu(null);
              openSessionModal(target, undefined, 'jump');
            }}
          >
            <GitFork size={13} />
            配置跳板机 (Gateway)
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              const target = menu.session;
              setMenu(null);
              void duplicateSession(target.id);
            }}
          >
            <Copy size={13} />
            复制会话
          </button>
          <div className="context-menu-sep" />
          <button
            className="context-menu-item danger"
            onClick={() => {
              const target = menu.session;
              setMenu(null);
              setDeleteTarget(target);
            }}
          >
            <Trash2 size={13} />
            删除会话
          </button>
        </ContextMenu>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除会话"
        message={`确定要删除会话 "${deleteTarget?.name}" (${deleteTarget?.username}@${deleteTarget?.host}) 吗？此操作无法撤销。`}
        confirmLabel="删除"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            void deleteSession(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
