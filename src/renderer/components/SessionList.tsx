import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Folder,
  GitFork,
  Play,
  Plus,
  Search,
  Server,
  Trash2,
  Upload,
} from 'lucide-react';
import type { SessionConfig } from '../../shared/types';
import { useAppStore } from '../store/useAppStore';
import { ConfirmDialog } from './ConfirmDialog';

interface ContextMenuState {
  x: number;
  y: number;
  session: SessionConfig;
}

export const SessionList: React.FC = () => {
  const sessions = useAppStore((s) => s.sessions);
  const tabs = useAppStore((s) => s.tabs);
  const openSessionModal = useAppStore((s) => s.openSessionModal);
  const connectSession = useAppStore((s) => s.connectSession);
  const deleteSession = useAppStore((s) => s.deleteSession);
  const duplicateSession = useAppStore((s) => s.duplicateSession);
  const exportSessions = useAppStore((s) => s.exportSessions);
  const importSessions = useAppStore((s) => s.importSessions);

  const [query, setQuery] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SessionConfig | null>(null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    };
  }, [menu]);

  const activeCountBySession = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of tabs) {
      if (t.sessionId && (t.status === 'connected' || t.status === 'connecting')) {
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

  const toggleGroup = (groupName: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupName]: !prev[groupName] }));
  };

  const renderSessionRow = (s: SessionConfig, nested: boolean) => {
    const activeCount = activeCountBySession.get(s.id) ?? 0;
    const jumpSummary = s.jumpHosts.map((j) => j.label || j.host).join(' → ');
    return (
      <div
        key={s.id}
        className={`session-item ${nested ? 'nested' : ''}`}
        onDoubleClick={() => void connectSession(s)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY, session: s });
        }}
        title={
          s.jumpHosts.length > 0
            ? `双击连接 ${s.username}@${s.host}:${s.port}\n跳板机: ${jumpSummary}`
            : `双击连接 ${s.username}@${s.host}:${s.port}`
        }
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
          {s.jumpHosts.length > 0 && (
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
      <div className="panel-toolbar">
        <div className="search-box">
          <Search size={13} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索会话 / IP / 跳板机..."
          />
        </div>
        <button
          className="icon-btn"
          title="新建 SSH 会话"
          onClick={() => openSessionModal()}
        >
          <Plus size={15} />
        </button>
        <button
          className="icon-btn"
          title="导入会话配置 (JSON)"
          onClick={() => void importSessions()}
        >
          <Upload size={13} />
        </button>
        <button
          className="icon-btn"
          title="导出会话配置 (JSON)"
          onClick={() => void exportSessions()}
          disabled={sessions.length === 0}
        >
          <Download size={13} />
        </button>
      </div>

      <div className="session-tree">
        {filtered.length === 0 ? (
          <div className="sftp-empty">
            <Server size={28} opacity={0.45} />
            <div>{sessions.length === 0 ? '暂无保存的会话' : '没有匹配的会话'}</div>
            {sessions.length === 0 && (
              <button className="btn btn-primary" onClick={() => openSessionModal()}>
                <Plus size={13} />
                新建第一个会话
              </button>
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
        <div
          className="context-menu"
          style={{ left: menu.x, top: menu.y }}
          onClick={(e) => e.stopPropagation()}
        >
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
        </div>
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
