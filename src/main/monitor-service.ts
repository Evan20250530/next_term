import type { ServerMetrics } from '../shared/types';
import {
  MONITOR_COLLECT_COMMAND,
  parseMonitorOutput,
  type MonitorPrevSnapshot,
} from './monitor-parser';
import type { SshManager } from './ssh-manager';

interface MonitorLoop {
  tabId: string;
  intervalMs: number;
  timer: ReturnType<typeof setTimeout> | null;
  stopped: boolean;
  inFlight: boolean;
  sampleCount: number;
  prevSnapshot?: MonitorPrevSnapshot;
}

export class MonitorService {
  private readonly sshManager: SshManager;
  private readonly onUpdate: (metrics: ServerMetrics) => void;
  private readonly loops = new Map<string, MonitorLoop>();

  constructor(sshManager: SshManager, onUpdate: (metrics: ServerMetrics) => void) {
    this.sshManager = sshManager;
    this.onUpdate = onUpdate;
  }

  start(tabId: string, intervalMs = 2000): void {
    const safeInterval = Math.max(1000, Math.min(30000, Math.floor(intervalMs)));
    const existing = this.loops.get(tabId);
    if (existing && !existing.stopped) {
      existing.intervalMs = safeInterval;
      return;
    }

    const loop: MonitorLoop = {
      tabId,
      intervalMs: safeInterval,
      timer: null,
      stopped: false,
      inFlight: false,
      sampleCount: 0,
    };
    this.loops.set(tabId, loop);
    void this.pollOnce(loop);
  }

  stop(tabId: string): void {
    const loop = this.loops.get(tabId);
    if (!loop) return;
    loop.stopped = true;
    if (loop.timer) {
      clearTimeout(loop.timer);
      loop.timer = null;
    }
    this.loops.delete(tabId);
  }

  stopAll(): void {
    for (const id of Array.from(this.loops.keys())) {
      this.stop(id);
    }
  }

  private async pollOnce(loop: MonitorLoop): Promise<void> {
    if (loop.stopped || loop.inFlight) return;
    if (!this.sshManager.isConnected(loop.tabId)) {
      this.stop(loop.tabId);
      return;
    }

    loop.inFlight = true;
    try {
      const startedAt = Date.now();
      const raw = await this.sshManager.exec(loop.tabId, MONITOR_COLLECT_COMMAND, 7000);
      if (loop.stopped) return;
      const now = Date.now();
      const { metrics, snapshot } = parseMonitorOutput(loop.tabId, raw, now, loop.prevSnapshot);
      metrics.rttMs = Math.max(1, now - startedAt);
      loop.prevSnapshot = snapshot;
      loop.sampleCount += 1;
      this.onUpdate(metrics);
    } catch (err) {
      if (loop.stopped) return;
      if (!this.sshManager.isConnected(loop.tabId)) {
        this.stop(loop.tabId);
        return;
      }
      this.onUpdate({
        tabId: loop.tabId,
        timestamp: Date.now(),
        supported: false,
        error: err instanceof Error ? err.message : String(err),
        cpuPercent: 0,
        loadAvg: [0, 0, 0],
        uptimeSeconds: 0,
        memTotalBytes: 0,
        memUsedBytes: 0,
        memAvailableBytes: 0,
        memUsedPercent: 0,
        swapTotalBytes: 0,
        swapUsedBytes: 0,
        swapUsedPercent: 0,
        disks: [],
        netRxBytesPerSec: 0,
        netTxBytesPerSec: 0,
        netInterfaces: [],
      });
    } finally {
      loop.inFlight = false;
      if (!loop.stopped && this.sshManager.isConnected(loop.tabId)) {
        // Take the second sample quickly (~900ms) so CPU % and Net speed appear right away
        const nextDelay = loop.sampleCount === 1 ? Math.min(900, loop.intervalMs) : loop.intervalMs;
        loop.timer = setTimeout(() => {
          void this.pollOnce(loop);
        }, nextDelay);
      }
    }
  }
}
