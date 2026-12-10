import React from 'react';
import {
  Activity,
  FolderOpen,
  Monitor,
  PanelLeft,
  Plus,
  Terminal,
  Zap,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const TopBar: React.FC = () => {
  const appVersion = useAppStore((s) => s.appVersion);
  const uiScale = useAppStore((s) => s.settings.uiScale);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const sidebarVisible = useAppStore((s) => s.sidebarVisible);
  const sidebarTab = useAppStore((s) => s.sidebarTab);
  const monitorVisible = useAppStore((s) => s.monitorVisible);
  const setSidebarVisible = useAppStore((s) => s.setSidebarVisible);
  const setSidebarTab = useAppStore((s) => s.setSidebarTab);
  const setMonitorVisible = useAppStore((s) => s.setMonitorVisible);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const openSessionModal = useAppStore((s) => s.openSessionModal);

  return (
    <header className="top-bar">
      <div className="top-bar-left">
        <div className="brand">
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
      </div>

      <div className="top-bar-right">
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
            <option value="0.9">90%</option>
            <option value="1">100%</option>
            <option value="1.1">110%</option>
            <option value="1.25">125%</option>
            <option value="1.5">150%</option>
          </select>
        </div>

        <button
          className={`btn btn-ghost ${sidebarVisible && sidebarTab === 'sftp' ? 'active' : ''}`}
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
          SFTP 文件
        </button>

        <button
          className={`btn btn-ghost ${monitorVisible ? 'active' : ''}`}
          onClick={() => setMonitorVisible(!monitorVisible)}
          title="显示/隐藏底部服务器性能监控栏"
        >
          <Activity size={14} />
          性能监控
        </button>

        <button
          className={`icon-btn ${sidebarVisible ? 'active' : ''}`}
          onClick={() => setSidebarVisible(!sidebarVisible)}
          title={sidebarVisible ? '隐藏左侧边栏' : '显示左侧边栏'}
        >
          <PanelLeft size={15} />
        </button>
      </div>
    </header>
  );
};
