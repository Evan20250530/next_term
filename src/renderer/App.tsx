import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { HomeView } from './components/HomeView';
import { MonitorBar } from './components/MonitorBar';
import { PromptAuthModal } from './components/PromptAuthModal';
import { SessionModal } from './components/SessionModal';
import { Sidebar } from './components/Sidebar';
import { TabBar } from './components/TabBar';
import { TerminalPane } from './components/TerminalPane';
import { TopBar } from './components/TopBar';
import { terminalBus } from './lib/terminalBus';
import { useAppStore } from './store/useAppStore';

export const App: React.FC = () => {
  const init = useAppStore((s) => s.init);
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const monitorVisible = useAppStore((s) => s.monitorVisible);
  const monitorPaused = useAppStore((s) => s.monitorPaused);
  const monitorIntervalMs = useAppStore((s) => s.settings.monitorIntervalMs);
  const handleSshStatus = useAppStore((s) => s.handleSshStatus);
  const handleMetricUpdate = useAppStore((s) => s.handleMetricUpdate);
  const handleTransferUpdate = useAppStore((s) => s.handleTransferUpdate);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);

  const monitoredTabRef = useRef<string | null>(null);

  // Initialize data and subscribe to global Electron IPC pushes
  useEffect(() => {
    void init();

    const offData = window.nextTerm.onSshData((ev) => {
      terminalBus.push(ev.tabId, ev.data);
    });
    const offStatus = window.nextTerm.onSshStatus((ev) => {
      handleSshStatus(ev.tabId, ev.status, ev.message);
    });
    const offMetric = window.nextTerm.onMonitorUpdate((metrics) => {
      handleMetricUpdate(metrics);
    });
    const offTransfer = window.nextTerm.onTransferUpdate((item) => {
      handleTransferUpdate(item);
    });

    return () => {
      offData();
      offStatus();
      offMetric();
      offTransfer();
    };
  }, [init, handleSshStatus, handleMetricUpdate, handleTransferUpdate]);

  // Manage remote monitoring lifecycle strictly for the currently active connected tab
  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeConnected = activeTab?.status === 'connected';

  useEffect(() => {
    const prevTabId = monitoredTabRef.current;
    const shouldMonitor = Boolean(activeTab && activeConnected && monitorVisible && !monitorPaused);
    const targetTabId = shouldMonitor && activeTab ? activeTab.id : null;

    if (prevTabId && prevTabId !== targetTabId) {
      void window.nextTerm.monitorStop(prevTabId);
      monitoredTabRef.current = null;
    }

    if (targetTabId) {
      void window.nextTerm.monitorStart(targetTabId, monitorIntervalMs);
      monitoredTabRef.current = targetTabId;
    }
  }, [activeTab?.id, activeConnected, monitorVisible, monitorPaused, monitorIntervalMs]);

  // Global tab navigation (Ctrl+Tab) & native HiDPI UI zoom (Ctrl+= / Ctrl+- / Ctrl+0)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault();
        const allIds = ['home', ...useAppStore.getState().tabs.map((t) => t.id)];
        if (allIds.length <= 1) return;
        const currIdx = allIds.indexOf(useAppStore.getState().activeTabId);
        const delta = e.shiftKey ? -1 : 1;
        const nextIdx = (currIdx + delta + allIds.length) % allIds.length;
        setActiveTab(allIds[nextIdx]);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const curScale = useAppStore.getState().settings.uiScale || 1;
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          const next = Math.min(1.5, Math.round((curScale + 0.1) * 100) / 100);
          void useAppStore.getState().updateSettings({ uiScale: next });
        } else if (e.key === '-') {
          e.preventDefault();
          const next = Math.max(0.9, Math.round((curScale - 0.1) * 100) / 100);
          void useAppStore.getState().updateSettings({ uiScale: next });
        } else if (e.key === '0') {
          e.preventDefault();
          void useAppStore.getState().updateSettings({ uiScale: 1 });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setActiveTab]);

  return (
    <div className="app-shell">
      <TopBar />

      <div className="workspace">
        <Sidebar />

        <main className="main-area">
          <TabBar />

          <div className="tab-viewport">
            {activeTabId === 'home' && <HomeView />}
            {tabs.map((tab) => (
              <TerminalPane key={tab.id} tab={tab} active={activeTabId === tab.id} />
            ))}
          </div>
        </main>
      </div>

      <MonitorBar />

      {/* Modals */}
      <SessionModal />
      <PromptAuthModal />

      {/* Toasts */}
      {toasts.length > 0 && (
        <div className="toast-stack">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.type}`}>
              <span style={{ flex: 1 }}>{t.message}</span>
              <button className="tab-close" onClick={() => dismissToast(t.id)}>
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
