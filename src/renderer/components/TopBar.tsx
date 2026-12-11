import React from 'react';
import {
  Activity,
  FolderOpen,
  Globe,
  Monitor,
  PanelLeft,
  Plus,
  Radio,
  Search,
  Settings,
  Terminal,
  Zap,
} from 'lucide-react';
import { UI_SCALE_OPTIONS } from '../../shared/themes';
import { useAppStore } from '../store/useAppStore';

export const TopBar: React.FC = () => {
  const appVersion = useAppStore((s) => s.appVersion);
  const uiScale = useAppStore((s) => s.settings.uiScale);
  const globalProxy = useAppStore((s) => s.settings.globalProxy);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const sidebarVisible = useAppStore((s) => s.sidebarVisible);
  const sidebarTab = useAppStore((s) => s.sidebarTab);
  const monitorVisible = useAppStore((s) => s.monitorVisible);
  const broadcastMode = useAppStore((s) => s.broadcastMode);
  const tabs = useAppStore((s) => s.tabs);
  const setSidebarVisible = useAppStore((s) => s.setSidebarVisible);
  const setSidebarTab = useAppStore((s) => s.setSidebarTab);
  const setMonitorVisible = useAppStore((s) => s.setMonitorVisible);
  const setBroadcastMode = useAppStore((s) => s.setBroadcastMode);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const openSessionModal = useAppStore((s) => s.openSessionModal);
  const setSettingsModalOpen = useAppStore((s) => s.setSettingsModalOpen);
  const setCommandPaletteOpen = useAppStore((s) => s.setCommandPaletteOpen);

  const isWin = window.nextTerm.platform === 'win32';
  const connectedCount = tabs.filter((t) => t.status === 'connected').length;

  return (
    <header className={`top-bar ${isWin ? 'win-titlebar' : ''}`}>
      <div className="top-bar-left no-drag">
        <div className="brand" onClick={() => setActiveTab('home')} title="回到主页">
          <span className="brand-icon">
            <Terminal size={14} />
          </span>
          <span>NextTerm</span>
          <span className="brand-ver">v{appVersion}</span>
        </div>

        <button
          className="btn btn-primary"
          onClick={() => openSessionModal()}
          title="新建并保存 SSH 会话"
        >
          <Plus size={14} />
          新建会话
        </button>

        <button
          className="btn"
          onClick={() => setActiveTab('home')}
          title="回到主页进行快速连接"
        >
          <Zap size={13} />
          快速连接
        </button>

        <button
          className="palette-trigger"
          onClick={() => setCommandPaletteOpen(true)}
          title="打开命令面板快速搜索会话与命令 (Ctrl+K)"
        >
          <Search size={12} />
          <span>搜索会话 / 命令...</span>
          <kbd className="kbd-chip">Ctrl+K</kbd>
        </button>
      </div>

      <div className="top-bar-right no-drag">
        {connectedCount > 1 && (
          <button
            className={`btn btn-ghost ${broadcastMode ? 'broadcast-active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setBroadcastMode(!broadcastMode)}
            title={
              broadcastMode
                ? '多标签同步广播输入已开启（点击关闭）'
                : `开启多标签广播：将输入同步发送到全部 ${connectedCount} 台已连接服务器`
            }
          >
            <Radio size={13} />
            广播{broadcastMode ? ` (${connectedCount})` : ''}
          </button>
        )}

        <div
          className="zoom-control"
          title="高分屏 / 界面清晰缩放比例 (快捷键 Ctrl+= / Ctrl+- / Ctrl+0)"
        >
          <Monitor size={12} color="var(--text-3)" />
          <select
            className="monitor-select"
            style={{ border: 'none', background: 'transparent', padding: '0 2px', height: 22 }}
            value={String(uiScale || 1)}
            onChange={(e) => void updateSettings({ uiScale: Number(e.target.value) })}
          >
            {UI_SCALE_OPTIONS.map((opt) => (
              <option key={opt} value={String(opt)}>
                {Math.round(opt * 100)}%
              </option>
            ))}
          </select>
        </div>

        <button
          className={`btn btn-ghost ${globalProxy.type !== 'none' ? 'proxy-active' : ''}`}
          onClick={() => setSettingsModalOpen(true, 'network')}
          title={
            globalProxy.type !== 'none'
              ? `全局本地代理已启用: ${globalProxy.type.toUpperCase()} ${globalProxy.host}:${globalProxy.port}（点击配置）`
              : '配置本地 VPN / SOCKS5 / HTTP 代理与跳板机批量切换'
          }
        >
          <Globe size={13} />
          {globalProxy.type !== 'none'
            ? `${globalProxy.type.toUpperCase()} :${globalProxy.port}`
            : 'VPN代理'}
        </button>

        <button
          className={`btn btn-ghost ${sidebarVisible && sidebarTab === 'sftp' ? 'active' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (sidebarVisible && sidebarTab === 'sftp') {
              setSidebarTab('sessions');
            } else {
              setSidebarVisible(true);
              setSidebarTab('sftp');
            }
          }}
          title="切换 SFTP 文件浏览器"
        >
          <FolderOpen size={14} />
          SFTP
        </button>

        <button
          className={`btn btn-ghost ${monitorVisible ? 'active' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setMonitorVisible(!monitorVisible)}
          title="显示/隐藏底部服务器性能监控栏"
        >
          <Activity size={14} />
          监控
        </button>

        <button
          className="icon-btn"
          onClick={() => setSettingsModalOpen(true)}
          title="偏好设置：主题、字体、交互与已知主机 (Ctrl+,)"
        >
          <Settings size={15} />
        </button>

        <button
          className={`icon-btn ${sidebarVisible ? 'active' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setSidebarVisible(!sidebarVisible)}
          title={sidebarVisible ? '隐藏左侧边栏' : '显示左侧边栏'}
        >
          <PanelLeft size={15} />
        </button>
      </div>
    </header>
  );
};
