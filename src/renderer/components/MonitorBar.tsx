import React from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Cpu,
  HardDrive,
  ListTree,
  MemoryStick,
  Network,
  Pause,
  Play,
} from 'lucide-react';
import { formatBytes, formatSpeed, formatUptime } from '../../shared/format';
import { useAppStore } from '../store/useAppStore';
import { Sparkline } from './Sparkline';

function usageColor(pct: number): string {
  if (pct >= 85) return '#ef4444';
  if (pct >= 65) return '#f59e0b';
  return '#22c55e';
}

export const MonitorBar: React.FC = () => {
  const monitorVisible = useAppStore((s) => s.monitorVisible);
  const monitorPaused = useAppStore((s) => s.monitorPaused);
  const setMonitorPaused = useAppStore((s) => s.setMonitorPaused);
  const setTabMonitorEnabled = useAppStore((s) => s.setTabMonitorEnabled);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const tabs = useAppStore((s) => s.tabs);
  const metricsByTab = useAppStore((s) => s.metricsByTab);
  const historyByTab = useAppStore((s) => s.historyByTab);

  if (!monitorVisible) return null;

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const isConnected = activeTab?.status === 'connected';
  const tabMonitorEnabled = activeTab?.monitorEnabled ?? true;
  const metrics = activeTab ? metricsByTab[activeTab.id] : undefined;
  const history = activeTab ? historyByTab[activeTab.id] ?? [] : [];
  const expanded = settings.monitorExpanded;

  const toggleExpand = () => {
    void updateSettings({ monitorExpanded: !expanded });
  };

  const cpuSeries = history.map((h) => h.cpu);
  const memSeries = history.map((h) => h.mem);
  const netSeries = history.map((h) => h.rx + h.tx);
  const topProcs = metrics?.topProcesses ?? [];

  return (
    <section className="monitor-bar" aria-label="远程服务器实时监控">
      {/* Expandable Detail Dashboard */}
      {expanded && isConnected && tabMonitorEnabled && metrics?.supported && (
        <div className="monitor-details">
          {/* CPU Card */}
          <div className="monitor-card">
            <div className="monitor-card-head">
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Cpu size={13} color="#60a5fa" />
                CPU 处理器
              </span>
              <span style={{ color: 'var(--text-3)' }}>
                {metrics.cpuCores ? `${metrics.cpuCores} 核` : ''}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="monitor-card-val" style={{ color: usageColor(metrics.cpuPercent) }}>
                {metrics.cpuPercent.toFixed(1)}%
              </span>
              <Sparkline values={cpuSeries} max={100} width={104} height={28} color="#60a5fa" />
            </div>
            <div className="monitor-kv-list">
              <div className="monitor-kv-row">
                <span>负载 (1/5/15m)</span>
                <span style={{ color: 'var(--text-1)' }}>
                  {metrics.loadAvg.map((v) => v.toFixed(2)).join(' / ')}
                </span>
              </div>
              <div className="monitor-kv-row">
                <span>运行时间</span>
                <span style={{ color: 'var(--text-1)' }}>{formatUptime(metrics.uptimeSeconds)}</span>
              </div>
              {metrics.osInfo && (
                <div className="monitor-kv-row">
                  <span>系统</span>
                  <span
                    style={{
                      color: 'var(--text-1)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      maxWidth: 145,
                    }}
                    title={metrics.osInfo}
                  >
                    {metrics.osInfo}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Memory Card */}
          <div className="monitor-card">
            <div className="monitor-card-head">
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <MemoryStick size={13} color="#a78bfa" />
                内存 / Swap
              </span>
              <span style={{ color: 'var(--text-3)' }}>{formatBytes(metrics.memTotalBytes)}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span
                className="monitor-card-val"
                style={{ color: usageColor(metrics.memUsedPercent) }}
              >
                {metrics.memUsedPercent.toFixed(1)}%
              </span>
              <Sparkline values={memSeries} max={100} width={104} height={28} color="#a78bfa" />
            </div>
            <div className="monitor-kv-list">
              <div className="monitor-kv-row">
                <span>已用 / 可用</span>
                <span style={{ color: 'var(--text-1)' }}>
                  {formatBytes(metrics.memUsedBytes)} / {formatBytes(metrics.memAvailableBytes)}
                </span>
              </div>
              <div className="monitor-kv-row">
                <span>Swap 交换区</span>
                <span style={{ color: 'var(--text-1)' }}>
                  {metrics.swapTotalBytes > 0
                    ? `${formatBytes(metrics.swapUsedBytes)} / ${formatBytes(metrics.swapTotalBytes)} (${metrics.swapUsedPercent.toFixed(0)}%)`
                    : '未启用'}
                </span>
              </div>
            </div>
          </div>

          {/* Disk Mounts Card */}
          <div className="monitor-card">
            <div className="monitor-card-head">
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <HardDrive size={13} color="#fbbf24" />
                磁盘挂载点 ({metrics.disks.length})
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, overflowY: 'auto' }}>
              {metrics.disks.length === 0 ? (
                <div style={{ color: 'var(--text-3)', fontSize: 11.5 }}>未检测到磁盘分区</div>
              ) : (
                metrics.disks.slice(0, 6).map((d) => (
                  <div key={d.mount} className="disk-row" title={`${d.filesystem} → ${d.mount}`}>
                    <div className="disk-row-head">
                      <span
                        style={{
                          color: 'var(--text-1)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          maxWidth: 96,
                        }}
                      >
                        {d.mount}
                      </span>
                      <span>
                        {formatBytes(d.usedBytes)} / {formatBytes(d.totalBytes)} ({d.usedPercent.toFixed(0)}%)
                      </span>
                    </div>
                    <div className="disk-bar">
                      <div
                        className="mini-bar-fill"
                        style={{
                          width: `${d.usedPercent}%`,
                          background: usageColor(d.usedPercent),
                        }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Network Card */}
          <div className="monitor-card">
            <div className="monitor-card-head">
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Network size={13} color="#38bdf8" />
                网络流量
              </span>
              <span style={{ color: 'var(--text-3)' }}>
                {metrics.rttMs !== undefined ? `RTT ${metrics.rttMs}ms` : '实时速率'}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, color: '#38bdf8', fontWeight: 600 }}>
                  ↓ {formatSpeed(metrics.netRxBytesPerSec)}
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, color: '#4ade80', fontWeight: 600 }}>
                  ↑ {formatSpeed(metrics.netTxBytesPerSec)}
                </span>
              </div>
              <Sparkline values={netSeries} width={96} height={28} color="#38bdf8" />
            </div>
            <div className="monitor-kv-list">
              {metrics.netInterfaces.slice(0, 3).map((nic) => (
                <div key={nic.name} className="monitor-kv-row">
                  <span style={{ color: 'var(--text-1)' }}>{nic.name}</span>
                  <span>
                    ↓{formatSpeed(nic.rxBytesPerSec)} ↑{formatSpeed(nic.txBytesPerSec)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Top Processes Card */}
          {topProcs.length > 0 && (
            <div className="monitor-card">
              <div className="monitor-card-head">
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ListTree size={13} color="#34d399" />
                  Top 进程
                </span>
                <span style={{ color: 'var(--text-3)' }}>CPU / MEM</span>
              </div>
              <div className="monitor-kv-list">
                {topProcs.map((proc) => (
                  <div key={proc.pid} className="monitor-kv-row" title={`PID ${proc.pid} · ${proc.command}`}>
                    <span
                      style={{
                        color: 'var(--text-1)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        maxWidth: 112,
                      }}
                    >
                      {proc.command}
                    </span>
                    <span style={{ whiteSpace: 'nowrap' }}>
                      <span style={{ color: usageColor(proc.cpuPercent) }}>{proc.cpuPercent.toFixed(1)}%</span>
                      <span style={{ color: 'var(--text-3)', margin: '0 4px' }}>/</span>
                      <span>{proc.memPercent.toFixed(1)}%</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Compact Bottom Status / Tools Bar */}
      <div className="monitor-compact">
        <div
          className="monitor-badge"
          title={
            metrics?.hostname
              ? `${metrics.hostname} (${metrics.osInfo || 'Linux'})`
              : '远程服务器性能监控工具栏'
          }
        >
          <Activity
            size={14}
            color={isConnected && tabMonitorEnabled && !monitorPaused ? '#22c55e' : '#64748b'}
          />
          <span>{metrics?.hostname || 'Tools 监控'}</span>
        </div>

        <div className="monitor-divider" />

        {!activeTab || !isConnected ? (
          <span style={{ color: 'var(--text-3)', fontSize: 12 }}>
            连接 Linux 服务器后将在此实时显示 CPU、内存、磁盘、网速与 Top 进程
          </span>
        ) : !tabMonitorEnabled ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ color: 'var(--text-3)', fontSize: 12 }}>
              该会话已关闭自动性能监控
            </span>
            <button
              className="btn"
              style={{ height: 22, padding: '0 8px', fontSize: 11 }}
              onClick={() => setTabMonitorEnabled(activeTab.id, true)}
            >
              立即开启
            </button>
          </div>
        ) : !metrics ? (
          <span style={{ color: 'var(--text-3)', fontSize: 12 }}>正在采集服务器性能数据...</span>
        ) : !metrics.supported ? (
          <span style={{ color: 'var(--amber)', fontSize: 12 }}>
            监控不可用：{metrics.error || '目标主机不支持 Linux /proc 监控'}
          </span>
        ) : (
          <>
            {/* CPU */}
            <div className="metric-chip" onClick={toggleExpand} title="点击展开详细性能面板">
              <span className="metric-label">CPU</span>
              <span className="metric-value" style={{ color: usageColor(metrics.cpuPercent) }}>
                {metrics.cpuPercent.toFixed(1)}%
              </span>
              <Sparkline values={cpuSeries} max={100} width={44} height={18} color="#60a5fa" />
            </div>

            <div className="monitor-divider" />

            {/* Memory */}
            <div className="metric-chip" onClick={toggleExpand} title="点击展开内存与 Swap 详情">
              <span className="metric-label">MEM</span>
              <span className="metric-value" style={{ color: usageColor(metrics.memUsedPercent) }}>
                {metrics.memUsedPercent.toFixed(0)}%
              </span>
              <span className="metric-sub">
                {formatBytes(metrics.memUsedBytes)}/{formatBytes(metrics.memTotalBytes)}
              </span>
              <div className="mini-bar">
                <div
                  className="mini-bar-fill"
                  style={{
                    width: `${metrics.memUsedPercent}%`,
                    background: usageColor(metrics.memUsedPercent),
                  }}
                />
              </div>
            </div>

            <div className="monitor-divider" />

            {/* Disk */}
            <div
              className="metric-chip"
              onClick={toggleExpand}
              title={
                metrics.rootDisk
                  ? `挂载点 ${metrics.rootDisk.mount} (${metrics.rootDisk.filesystem})，点击查看所有分区`
                  : '磁盘使用率'
              }
            >
              <span className="metric-label">
                DISK {metrics.rootDisk ? metrics.rootDisk.mount : '/'}
              </span>
              {metrics.rootDisk ? (
                <>
                  <span
                    className="metric-value"
                    style={{ color: usageColor(metrics.rootDisk.usedPercent) }}
                  >
                    {metrics.rootDisk.usedPercent.toFixed(0)}%
                  </span>
                  <span className="metric-sub">
                    {formatBytes(metrics.rootDisk.usedBytes)}/
                    {formatBytes(metrics.rootDisk.totalBytes)}
                  </span>
                  <div className="mini-bar">
                    <div
                      className="mini-bar-fill"
                      style={{
                        width: `${metrics.rootDisk.usedPercent}%`,
                        background: usageColor(metrics.rootDisk.usedPercent),
                      }}
                    />
                  </div>
                </>
              ) : (
                <span className="metric-sub">-</span>
              )}
            </div>

            <div className="monitor-divider" />

            {/* Network */}
            <div className="metric-chip" onClick={toggleExpand} title="实时下载 (↓) / 上传 (↑) 网速">
              <span className="metric-label">NET</span>
              <span className="metric-value" style={{ color: '#38bdf8' }}>
                ↓ {formatSpeed(metrics.netRxBytesPerSec)}
              </span>
              <span className="metric-value" style={{ color: '#4ade80' }}>
                ↑ {formatSpeed(metrics.netTxBytesPerSec)}
              </span>
            </div>

            <div className="monitor-divider" />

            {/* Load / Uptime */}
            <div className="metric-chip" onClick={toggleExpand} title="系统 1 分钟负载 & 运行时长">
              <span className="metric-label">LOAD</span>
              <span className="metric-sub">{metrics.loadAvg[0].toFixed(2)}</span>
              <span className="metric-label" style={{ marginLeft: 4 }}>
                UP
              </span>
              <span className="metric-sub">{formatUptime(metrics.uptimeSeconds)}</span>
            </div>
          </>
        )}

        <div className="monitor-controls">
          <select
            className="monitor-select"
            value={settings.monitorIntervalMs}
            onChange={(e) => void updateSettings({ monitorIntervalMs: Number(e.target.value) })}
            title="监控刷新频率"
          >
            <option value={1000}>1s</option>
            <option value={2000}>2s</option>
            <option value={5000}>5s</option>
          </select>

          <button
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMonitorPaused(!monitorPaused)}
            title={monitorPaused ? '恢复性能监控' : '暂停性能监控'}
          >
            {monitorPaused ? <Play size={12} /> : <Pause size={12} />}
          </button>

          <button
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggleExpand}
            title={expanded ? '收起详细监控面板' : '展开详细监控面板'}
          >
            {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </div>
      </div>
    </section>
  );
};
