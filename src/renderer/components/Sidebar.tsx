import React, { useRef, useState } from 'react';
import { FolderOpen, Server } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { SessionList } from './SessionList';
import { SftpPanel } from './SftpPanel';

export const Sidebar: React.FC = () => {
  const sidebarVisible = useAppStore((s) => s.sidebarVisible);
  const sidebarTab = useAppStore((s) => s.sidebarTab);
  const sidebarWidth = useAppStore((s) => s.sidebarWidth);
  const transfers = useAppStore((s) => s.transfers);
  const setSidebarTab = useAppStore((s) => s.setSidebarTab);
  const setSidebarWidth = useAppStore((s) => s.setSidebarWidth);

  const [dragging, setDragging] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(sidebarWidth);

  if (!sidebarVisible) return null;

  const activeTransferCount = transfers.filter(
    (t) => t.status === 'queued' || t.status === 'transferring',
  ).length;

  const beginResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setDragging(true);
    startXRef.current = e.clientX;
    startWidthRef.current = sidebarWidth;

    const onMove = (ev: MouseEvent) => {
      const delta = ev.clientX - startXRef.current;
      setSidebarWidth(startWidthRef.current + delta);
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <>
      <aside className="sidebar" style={{ width: sidebarWidth }}>
        <div className="sidebar-tabs">
          <button
            className={`sidebar-tab-btn ${sidebarTab === 'sessions' ? 'active' : ''}`}
            onClick={() => setSidebarTab('sessions')}
          >
            <Server size={13} />
            会话 (Sessions)
          </button>
          <button
            className={`sidebar-tab-btn ${sidebarTab === 'sftp' ? 'active' : ''}`}
            onClick={() => setSidebarTab('sftp')}
          >
            <FolderOpen size={13} />
            文件 (SFTP)
            {activeTransferCount > 0 && (
              <span
                style={{
                  fontSize: 10,
                  background: 'var(--accent)',
                  color: '#fff',
                  borderRadius: 9,
                  padding: '0 5px',
                  lineHeight: '15px',
                }}
              >
                {activeTransferCount}
              </span>
            )}
          </button>
        </div>

        {sidebarTab === 'sessions' ? <SessionList /> : <SftpPanel />}
      </aside>
      <div
        className={`sidebar-resizer ${dragging ? 'dragging' : ''}`}
        onMouseDown={beginResize}
        title="拖拽调整侧边栏宽度"
      />
    </>
  );
};
