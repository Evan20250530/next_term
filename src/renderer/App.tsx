import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { UI_SCALE_OPTIONS } from '../shared/themes';
import { CommandPalette } from './components/CommandPalette';
import { ConfirmDialog } from './components/ConfirmDialog';
import { HomeView } from './components/HomeView';
import { MobaImportModal } from './components/MobaImportModal';
import { MonitorBar } from './components/MonitorBar';
import { PromptAuthModal } from './components/PromptAuthModal';
import { RemoteEditorModal } from './components/RemoteEditorModal';
import { SessionModal } from './components/SessionModal';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TabBar } from './components/TabBar';
import { TerminalPane } from './components/TerminalPane';
import { TopBar } from './components/TopBar';
import { terminalBus } from './lib/terminalBus';
import { useAppStore } from './store/useAppStore';

function stepUiScale(current: number, delta: -1 | 1): number {
  let closestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < UI_SCALE_OPTIONS.length; i++) {
    const d = Math.abs(UI_SCALE_OPTIONS[i] - current);
    if (d < bestDist) {
      bestDist = d;
      closestIdx = i;
    }
  }
  const nextIdx = Math.max(0, Math.min(UI_SCALE_OPTIONS.length - 1, closestIdx + delta));
  return UI_SCALE_OPTIONS[nextIdx];
}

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
  const closingTabId = useAppStore((s) => s.closingTabId);
  const cancelCloseTab = useAppStore((s) => s.cancelCloseTab);
  const closeTab = useAppStore((s) => s.closeTab);
  const sessionsCount = useAppStore((s) => s.sessions.length);
  const clearSessionsConfirmOpen = useAppStore((s) => s.clearSessionsConfirmOpen);
  const setClearSessionsConfirmOpen = useAppStore((s) => s.setClearSessionsConfirmOpen);
  const clearAllSessions = useAppStore((s) => s.clearAllSessions);
  const appCloseConfirmOpen = useAppStore((s) => s.appCloseConfirmOpen);
  const setAppCloseConfirmOpen = useAppStore((s) => s.setAppCloseConfirmOpen);
  const closeTabsConfirm = useAppStore((s) => s.closeTabsConfirm);
  const cancelCloseTabsConfirm = useAppStore((s) => s.cancelCloseTabsConfirm);
  const closeOtherTabs = useAppStore((s) => s.closeOtherTabs);
  const closeAllTabs = useAppStore((s) => s.closeAllTabs);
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
      handleSshStatus(ev.tabId, ev.status, ev.message, {
        reconnectAttempt: ev.reconnectAttempt,
        reconnectMaxAttempts: ev.reconnectMaxAttempts,
        reconnectNextAt: ev.reconnectNextAt,
      });
    });
    const offMetric = window.nextTerm.onMonitorUpdate((metrics) => {
      handleMetricUpdate(metrics);
    });
    const offTransfer = window.nextTerm.onTransferUpdate((item) => {
      handleTransferUpdate(item);
    });
    const offCloseRequested = window.nextTerm.onAppCloseRequested(() => {
      setAppCloseConfirmOpen(true);
    });
    const onOnline = () => {
      void window.nextTerm.sshRetryReconnectNow();
    };
    window.addEventListener('online', onOnline);

    return () => {
      offData();
      offStatus();
      offMetric();
      offTransfer();
      offCloseRequested();
      window.removeEventListener('online', onOnline);
    };
  }, [init, handleSshStatus, handleMetricUpdate, handleTransferUpdate, setAppCloseConfirmOpen]);

  // Manage remote monitoring lifecycle strictly for the currently active connected tab
  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeConnected = activeTab?.status === 'connected';
  const activeMonitorEnabled = activeTab?.monitorEnabled ?? true;

  useEffect(() => {
    const prevTabId = monitoredTabRef.current;
    const shouldMonitor = Boolean(
      activeTab && activeConnected && activeMonitorEnabled && monitorVisible && !monitorPaused,
    );
    const targetTabId = shouldMonitor && activeTab ? activeTab.id : null;

    if (prevTabId && prevTabId !== targetTabId) {
      void window.nextTerm.monitorStop(prevTabId);
      monitoredTabRef.current = null;
    }

    if (targetTabId) {
      void window.nextTerm.monitorStart(targetTabId, monitorIntervalMs);
      monitoredTabRef.current = targetTabId;
    }
  }, [
    activeTab?.id,
    activeConnected,
    activeMonitorEnabled,
    monitorVisible,
    monitorPaused,
    monitorIntervalMs,
  ]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;

      // Command Palette: Ctrl+K or Ctrl+Shift+P
      if (mod && !e.altKey && (e.key.toLowerCase() === 'k' || (e.shiftKey && e.key.toLowerCase() === 'p'))) {
        e.preventDefault();
        const st = useAppStore.getState();
        st.setCommandPaletteOpen(!st.commandPaletteOpen);
        return;
      }

      // Settings: Ctrl+,
      if (mod && !e.altKey && !e.shiftKey && e.key === ',') {
        e.preventDefault();
        useAppStore.getState().setSettingsModalOpen(true);
        return;
      }

      // Close active SSH tab safely without stealing bash Ctrl+W: Ctrl+Shift+W
      if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'w') {
        const st = useAppStore.getState();
        if (st.activeTabId !== 'home') {
          e.preventDefault();
          st.requestCloseTab(st.activeTabId);
        }
        return;
      }

      // Cycle tabs: Ctrl+Tab / Ctrl+Shift+Tab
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

      // Quick jump to tab 1..9 with Alt+1..9 (avoids interfering with tmux/terminal Ctrl+num)
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        const allIds = ['home', ...useAppStore.getState().tabs.map((t) => t.id)];
        if (idx < allIds.length) {
          e.preventDefault();
          setActiveTab(allIds[idx]);
        }
        return;
      }

      // Native HiDPI UI Zoom aligned with UI_SCALE_OPTIONS: Ctrl+= / Ctrl+- / Ctrl+0
      if (mod && !e.altKey && !e.shiftKey) {
        const curScale = useAppStore.getState().settings.uiScale || 1;
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          const next = stepUiScale(curScale, 1);
          void useAppStore.getState().updateSettings({ uiScale: next });
        } else if (e.key === '-') {
          e.preventDefault();
          const next = stepUiScale(curScale, -1);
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

  const closingTab = closingTabId ? tabs.find((t) => t.id === closingTabId) : undefined;
  const activeSshCount = tabs.filter(
    (t) => t.status === 'connected' || t.status === 'connecting' || t.status === 'reconnecting',
  ).length;
  const batchCloseTargetTabs =
    closeTabsConfirm?.mode === 'all'
      ? tabs
      : closeTabsConfirm?.mode === 'other'
        ? tabs.filter((t) => t.id !== closeTabsConfirm.keepTabId)
        : [];
  const batchCloseActiveCount = batchCloseTargetTabs.filter(
    (t) => t.status === 'connected' || t.status === 'connecting' || t.status === 'reconnecting',
  ).length;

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

      {/* Modals & Overlays */}
      <SessionModal />
      <PromptAuthModal />
      <SettingsModal />
      <MobaImportModal />
      <CommandPalette />
      <RemoteEditorModal />

      <ConfirmDialog
        open={Boolean(closingTab)}
        title="断开并关闭会话"
        message={`终端 "${closingTab?.title}" (${closingTab?.username}@${closingTab?.host}) 仍处于活跃连接状态，确定要断开并关闭吗？`}
        confirmLabel="断开并关闭"
        danger
        onCancel={cancelCloseTab}
        onConfirm={() => {
          if (closingTab) void closeTab(closingTab.id);
        }}
      />

      <ConfirmDialog
        open={clearSessionsConfirmOpen}
        title="清空全部会话"
        message={`确定要一键删除全部 ${sessionsCount} 个已保存的会话（含本地加密凭据与跳板机配置）吗？此操作无法撤销，建议先导出 JSON 备份。`}
        confirmLabel="全部删除"
        danger
        onCancel={() => setClearSessionsConfirmOpen(false)}
        onConfirm={() => void clearAllSessions()}
      />

      <ConfirmDialog
        open={Boolean(closeTabsConfirm)}
        title={closeTabsConfirm?.mode === 'all' ? '关闭全部标签' : '关闭其他标签'}
        message={`将关闭 ${batchCloseTargetTabs.length} 个标签页（其中 ${batchCloseActiveCount} 个仍处于活跃 SSH 连接状态），确定要断开并关闭吗？`}
        confirmLabel="断开并关闭"
        danger
        onCancel={cancelCloseTabsConfirm}
        onConfirm={() => {
          if (closeTabsConfirm?.mode === 'all') {
            void closeAllTabs();
          } else if (closeTabsConfirm?.mode === 'other') {
            void closeOtherTabs(closeTabsConfirm.keepTabId);
          }
        }}
      />

      <ConfirmDialog
        open={appCloseConfirmOpen}
        title="确认退出 NextTerm"
        message={
          activeSshCount > 0
            ? `当前仍有 ${activeSshCount} 个活跃 SSH 连接（共打开 ${tabs.length} 个会话标签），确定要关闭窗口并断开全部连接吗？`
            : tabs.length > 0
              ? `当前已打开 ${tabs.length} 个会话标签，确定要关闭窗口并退出 NextTerm 吗？`
              : '确定要关闭窗口并退出 NextTerm 吗？'
        }
        confirmLabel="退出 NextTerm"
        danger
        onCancel={() => setAppCloseConfirmOpen(false)}
        onConfirm={() => {
          setAppCloseConfirmOpen(false);
          void window.nextTerm.confirmAppClose();
        }}
      />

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
