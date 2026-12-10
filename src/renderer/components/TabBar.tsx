import React, { useEffect, useState } from 'react';
import { Copy, GitFork, Home, Plus, RefreshCw, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

interface ContextState {
  x: number;
  y: number;
  tabId: string;
}

export const TabBar: React.FC = () => {
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const reorderTabs = useAppStore((s) => s.reorderTabs);
  const closeTab = useAppStore((s) => s.closeTab);
  const closeOtherTabs = useAppStore((s) => s.closeOtherTabs);
  const reconnectTab = useAppStore((s) => s.reconnectTab);
  const duplicateTab = useAppStore((s) => s.duplicateTab);

  const [menu, setMenu] = useState<ContextState | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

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

  return (
    <div className="tab-bar" role="tablist">
      <div
        role="tab"
        aria-selected={activeTabId === 'home'}
        className={`tab-item home-tab ${activeTabId === 'home' ? 'active' : ''}`}
        onClick={() => setActiveTab('home')}
        title="主页 / 快速连接"
      >
        <Home size={13} />
        <span>主页</span>
      </div>

      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tab"
          draggable
          aria-selected={activeTabId === tab.id}
          className={`tab-item ${activeTabId === tab.id ? 'active' : ''}`}
          style={draggingId === tab.id ? { opacity: 0.55 } : undefined}
          onDragStart={() => setDraggingId(tab.id)}
          onDragOver={(e) => {
            e.preventDefault();
            if (draggingId && draggingId !== tab.id) {
              reorderTabs(draggingId, tab.id);
            }
          }}
          onDragEnd={() => setDraggingId(null)}
          onClick={() => setActiveTab(tab.id)}
          onMouseDown={(e) => {
            if (e.button === 1) {
              e.preventDefault();
              void closeTab(tab.id);
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ x: e.clientX, y: e.clientY, tabId: tab.id });
          }}
          title={
            tab.jumpHosts.length > 0
              ? `${tab.title} (${tab.username}@${tab.host}:${tab.port})\n跳板机: ${tab.jumpHosts.map((j) => j.label || j.host).join(' → ')}`
              : `${tab.title} (${tab.username}@${tab.host}:${tab.port})`
          }
        >
          <span
            className={`status-dot ${tab.status}`}
            style={tab.status === 'connected' && tab.color ? { background: tab.color } : undefined}
          />
          {tab.jumpHosts.length > 0 && (
            <GitFork size={11} color="#fbbf24" style={{ flexShrink: 0 }} />
          )}
          <span className="tab-title">{tab.title}</span>
          <button
            className="tab-close"
            onClick={(e) => {
              e.stopPropagation();
              void closeTab(tab.id);
            }}
            title="关闭标签"
          >
            <X size={12} />
          </button>
        </div>
      ))}

      <button
        className="icon-btn"
        style={{ marginBottom: 3 }}
        onClick={() => setActiveTab('home')}
        title="打开快速连接页"
      >
        <Plus size={14} />
      </button>

      {menu && (
        <div
          className="context-menu"
          style={{ left: menu.x, top: menu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="context-menu-item"
            onClick={() => {
              const id = menu.tabId;
              setMenu(null);
              void reconnectTab(id);
            }}
          >
            <RefreshCw size={13} />
            重新连接
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              const id = menu.tabId;
              setMenu(null);
              void duplicateTab(id);
            }}
          >
            <Copy size={13} />
            复制标签连接
          </button>
          <div className="context-menu-sep" />
          <button
            className="context-menu-item"
            onClick={() => {
              const id = menu.tabId;
              setMenu(null);
              void closeOtherTabs(id);
            }}
          >
            关闭其他标签
          </button>
          <button
            className="context-menu-item danger"
            onClick={() => {
              const id = menu.tabId;
              setMenu(null);
              void closeTab(id);
            }}
          >
            <X size={13} />
            关闭当前标签
          </button>
        </div>
      )}
    </div>
  );
};
