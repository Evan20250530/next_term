import React, { useState } from 'react';
import { Copy, GitFork, Home, Plus, RefreshCw, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { ContextMenu } from './ContextMenu';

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
  const requestCloseTab = useAppStore((s) => s.requestCloseTab);
  const requestCloseOtherTabs = useAppStore((s) => s.requestCloseOtherTabs);
  const requestCloseAllTabs = useAppStore((s) => s.requestCloseAllTabs);
  const reconnectTab = useAppStore((s) => s.reconnectTab);
  const duplicateTab = useAppStore((s) => s.duplicateTab);

  const [menu, setMenu] = useState<ContextState | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  return (
    <div className="tab-bar" role="tablist">
      <div
        role="tab"
        aria-selected={activeTabId === 'home'}
        className={`tab-item home-tab ${activeTabId === 'home' ? 'active' : ''}`}
        onMouseDown={(e) => {
          if (e.button === 0) {
            e.preventDefault();
            setActiveTab('home');
          }
        }}
        title="主页 / 快速连接 (Alt+1)"
      >
        <Home size={13} />
        <span>主页</span>
      </div>

      {tabs.map((tab, idx) => {
        const activeJumps = tab.jumpHostsEnabled ? tab.jumpHosts : [];
        return (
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
          onMouseDown={(e) => {
            if (e.button === 1) {
              e.preventDefault();
              requestCloseTab(tab.id);
              return;
            }
            if (e.button === 0) {
              const target = e.target as HTMLElement | null;
              if (!target?.closest('.tab-close')) {
                setActiveTab(tab.id);
              }
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ x: e.clientX, y: e.clientY, tabId: tab.id });
          }}
          title={
            activeJumps.length > 0
              ? `${tab.title} (${tab.username}@${tab.host}:${tab.port})\n跳板机: ${activeJumps.map((j) => j.label || j.host).join(' → ')}${idx < 8 ? `\n快捷键: Alt+${idx + 2}` : ''}`
              : `${tab.title} (${tab.username}@${tab.host}:${tab.port})${idx < 8 ? `\n快捷键: Alt+${idx + 2}` : ''}`
          }
        >
          <span
            className={`status-dot ${tab.status}`}
            style={tab.status === 'connected' && tab.color ? { background: tab.color } : undefined}
          />
          {activeJumps.length > 0 && (
            <GitFork size={11} color="#fbbf24" style={{ flexShrink: 0 }} />
          )}
          <span className="tab-title">{tab.title}</span>
          <button
            className="tab-close"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              requestCloseTab(tab.id);
            }}
            title="关闭标签 (Ctrl+Shift+W)"
          >
            <X size={12} />
          </button>
        </div>
        );
      })}

      <button
        className="icon-btn"
        style={{ marginBottom: 2 }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setActiveTab('home')}
        title="打开快速连接页"
      >
        <Plus size={14} />
      </button>

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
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
            disabled={tabs.length <= 1}
            onClick={() => {
              const id = menu.tabId;
              setMenu(null);
              requestCloseOtherTabs(id);
            }}
          >
            关闭其他标签
          </button>
          <button
            className="context-menu-item"
            onClick={() => {
              setMenu(null);
              requestCloseAllTabs();
            }}
          >
            关闭全部标签
          </button>
          <button
            className="context-menu-item danger"
            onClick={() => {
              const id = menu.tabId;
              setMenu(null);
              requestCloseTab(id);
            }}
          >
            <X size={13} />
            关闭当前标签
          </button>
        </ContextMenu>
      )}
    </div>
  );
};
