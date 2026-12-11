import { clampPercent } from '../shared/format';
import type { DiskMountMetrics, NetInterfaceMetrics, ProcessMetric, ServerMetrics } from '../shared/types';

export const MONITOR_COLLECT_COMMAND = [
  "LC_ALL=C sh -c '",
  'echo "===CPU==="; head -n 1 /proc/stat 2>/dev/null;',
  'echo "===MEM==="; cat /proc/meminfo 2>/dev/null;',
  'echo "===NET==="; cat /proc/net/dev 2>/dev/null;',
  'echo "===DISK==="; if df -P -B1 / >/dev/null 2>&1; then echo "UNIT:B1"; df -P -B1 2>/dev/null; else echo "UNIT:K"; df -P -k 2>/dev/null; fi;',
  'echo "===LOAD==="; cat /proc/loadavg 2>/dev/null; echo "---"; cat /proc/uptime 2>/dev/null;',
  'echo "===INFO==="; hostname 2>/dev/null; echo "---"; uname -sr 2>/dev/null; echo "---"; nproc 2>/dev/null || grep -c ^processor /proc/cpuinfo 2>/dev/null || echo 1;',
  'echo "===PROCS==="; ps -eo pid,comm,%cpu,%mem --sort=-%cpu 2>/dev/null | head -n 6 || true',
  "'",
].join(' ');

export interface CpuSample {
  total: number;
  idle: number;
}

export interface NetSample {
  rxBytes: number;
  txBytes: number;
}

export interface MonitorPrevSnapshot {
  timestamp: number;
  cpu?: CpuSample;
  netByIface: Record<string, NetSample>;
}

const IGNORED_FS_PREFIXES = [
  'tmpfs',
  'devtmpfs',
  'udev',
  'squashfs',
  'none',
  'efivarfs',
  'cgroup',
  'proc',
  'sysfs',
  'devpts',
  'mqueue',
  'hugetlbfs',
  'debugfs',
  'tracefs',
  'securityfs',
  'pstore',
  'fusectl',
  'binfmt_misc',
  'configfs',
];

const IGNORED_MOUNT_PREFIXES = ['/dev', '/proc', '/sys', '/run', '/snap', '/var/lib/docker/overlay2', '/boot/efi'];

function extractSections(raw: string): Record<string, string> {
  const sections: Record<string, string> = {};
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  let current: string | null = null;
  let buf: string[] = [];

  for (const line of lines) {
    const match = /^===([A-Z]+)===$/.exec(line.trim());
    if (match) {
      if (current) sections[current] = buf.join('\n').trim();
      current = match[1];
      buf = [];
    } else if (current) {
      buf.push(line);
    }
  }
  if (current) sections[current] = buf.join('\n').trim();
  return sections;
}

export function parseCpuLine(section: string): CpuSample | undefined {
  const line = section
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.startsWith('cpu '));
  if (!line) return undefined;
  const parts = line.split(/\s+/).slice(1).map((v) => Number(v));
  if (parts.length < 4 || parts.some((n) => !Number.isFinite(n))) return undefined;
  const idle = (parts[3] ?? 0) + (parts[4] ?? 0); // idle + iowait
  const total = parts.reduce((acc, val) => acc + val, 0);
  return { total, idle };
}

export function parseMemInfo(section: string): {
  memTotalBytes: number;
  memUsedBytes: number;
  memAvailableBytes: number;
  memUsedPercent: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  swapUsedPercent: number;
} {
  const kv: Record<string, number> = {};
  for (const line of section.split('\n')) {
    const match = /^([A-Za-z0-9_()]+):\s+(\d+)/.exec(line.trim());
    if (match) {
      kv[match[1]] = Number(match[2]) * 1024; // /proc/meminfo reports KiB
    }
  }

  const memTotalBytes = kv.MemTotal ?? 0;
  let memAvailableBytes = kv.MemAvailable;
  if (memAvailableBytes === undefined) {
    memAvailableBytes =
      (kv.MemFree ?? 0) + (kv.Buffers ?? 0) + (kv.Cached ?? 0) + (kv.SReclaimable ?? 0);
  }
  memAvailableBytes = Math.min(memAvailableBytes, memTotalBytes);
  const memUsedBytes = Math.max(0, memTotalBytes - memAvailableBytes);
  const memUsedPercent = memTotalBytes > 0 ? clampPercent((memUsedBytes / memTotalBytes) * 100) : 0;

  const swapTotalBytes = kv.SwapTotal ?? 0;
  const swapFreeBytes = Math.min(kv.SwapFree ?? 0, swapTotalBytes);
  const swapUsedBytes = Math.max(0, swapTotalBytes - swapFreeBytes);
  const swapUsedPercent = swapTotalBytes > 0 ? clampPercent((swapUsedBytes / swapTotalBytes) * 100) : 0;

  return {
    memTotalBytes,
    memUsedBytes,
    memAvailableBytes,
    memUsedPercent,
    swapTotalBytes,
    swapUsedBytes,
    swapUsedPercent,
  };
}

export function parseNetDev(section: string): Record<string, NetSample> {
  const result: Record<string, NetSample> = {};
  for (const line of section.split('\n')) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const iface = line.slice(0, idx).trim();
    if (!iface || iface === 'lo') continue;
    const nums = line
      .slice(idx + 1)
      .trim()
      .split(/\s+/)
      .map((n) => Number(n));
    if (nums.length < 10) continue;
    const rxBytes = nums[0];
    const txBytes = nums[8];
    if (!Number.isFinite(rxBytes) || !Number.isFinite(txBytes)) continue;
    result[iface] = { rxBytes, txBytes };
  }
  return result;
}

export function parseDisks(section: string): DiskMountMetrics[] {
  const lines = section
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  let multiplier = 1024;
  let startIdx = 0;
  if (lines[0] === 'UNIT:B1') {
    multiplier = 1;
    startIdx = 1;
  } else if (lines[0] === 'UNIT:K') {
    multiplier = 1024;
    startIdx = 1;
  }

  const disks: DiskMountMetrics[] = [];
  const seenMounts = new Set<string>();

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('Filesystem')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 6) continue;
    const filesystem = parts[0];
    const totalRaw = Number(parts[1]);
    const usedRaw = Number(parts[2]);
    const availRaw = Number(parts[3]);
    const mount = parts.slice(5).join(' ');

    if (!Number.isFinite(totalRaw) || totalRaw <= 0) continue;
    if (seenMounts.has(mount)) continue;

    const fsLower = filesystem.toLowerCase();
    const isRoot = mount === '/';
    if (!isRoot) {
      if (IGNORED_FS_PREFIXES.some((p) => fsLower === p || fsLower.startsWith(p))) continue;
      if (IGNORED_MOUNT_PREFIXES.some((p) => mount === p || mount.startsWith(`${p}/`))) continue;
    }

    seenMounts.add(mount);
    const totalBytes = totalRaw * multiplier;
    const usedBytes = Math.max(0, usedRaw * multiplier);
    const availBytes = Math.max(0, availRaw * multiplier);
    const usedPercent = clampPercent((usedBytes / totalBytes) * 100);

    disks.push({
      filesystem,
      mount,
      totalBytes,
      usedBytes,
      availBytes,
      usedPercent,
    });
  }

  // Keep root '/' first, then sort alphabetically by mount
  disks.sort((a, b) => {
    if (a.mount === '/') return -1;
    if (b.mount === '/') return 1;
    return a.mount.localeCompare(b.mount);
  });

  return disks;
}

export function parseLoadAndUptime(section: string): {
  loadAvg: [number, number, number];
  uptimeSeconds: number;
} {
  const [loadPart = '', uptimePart = ''] = section.split('---');
  const loadNums = loadPart
    .trim()
    .split(/\s+/)
    .slice(0, 3)
    .map((n) => Number(n));
  const loadAvg: [number, number, number] = [
    Number.isFinite(loadNums[0]) ? loadNums[0] : 0,
    Number.isFinite(loadNums[1]) ? loadNums[1] : 0,
    Number.isFinite(loadNums[2]) ? loadNums[2] : 0,
  ];
  const uptimeVal = Number(uptimePart.trim().split(/\s+/)[0]);
  const uptimeSeconds = Number.isFinite(uptimeVal) && uptimeVal >= 0 ? uptimeVal : 0;
  return { loadAvg, uptimeSeconds };
}

export function parseInfo(section: string): {
  hostname?: string;
  osInfo?: string;
  cpuCores?: number;
} {
  const [hostPart = '', osPart = '', coresPart = ''] = section.split('---');
  const hostname = hostPart.trim() || undefined;
  const osInfo = osPart.trim() || undefined;
  const cores = Number(coresPart.trim());
  const cpuCores = Number.isFinite(cores) && cores > 0 ? Math.floor(cores) : undefined;
  return { hostname, osInfo, cpuCores };
}

export function parseTopProcesses(section: string): ProcessMetric[] {
  const result: ProcessMetric[] = [];
  for (const rawLine of section.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('PID')) continue;
    const match = /^(\d+)\s+(.+?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/.exec(line);
    if (!match) continue;
    const pid = Number(match[1]);
    const command = match[2].trim();
    const cpuPercent = Number(match[3]);
    const memPercent = Number(match[4]);
    if (!Number.isFinite(pid) || !Number.isFinite(cpuPercent) || !Number.isFinite(memPercent)) {
      continue;
    }
    result.push({ pid, command, cpuPercent, memPercent });
    if (result.length >= 5) break;
  }
  return result;
}

export function parseMonitorOutput(
  tabId: string,
  rawOutput: string,
  nowMs: number,
  prev?: MonitorPrevSnapshot,
): { metrics: ServerMetrics; snapshot: MonitorPrevSnapshot } {
  const sections = extractSections(rawOutput);
  const cpuSample = parseCpuLine(sections.CPU ?? '');
  const mem = parseMemInfo(sections.MEM ?? '');
  const netByIface = parseNetDev(sections.NET ?? '');
  const disks = parseDisks(sections.DISK ?? '');
  const { loadAvg, uptimeSeconds } = parseLoadAndUptime(sections.LOAD ?? '');
  const { hostname, osInfo, cpuCores } = parseInfo(sections.INFO ?? '');
  const topProcesses = parseTopProcesses(sections.PROCS ?? '');

  const supported = Boolean(cpuSample || mem.memTotalBytes > 0);

  let cpuPercent = 0;
  if (cpuSample && prev?.cpu) {
    const totalDelta = cpuSample.total - prev.cpu.total;
    const idleDelta = cpuSample.idle - prev.cpu.idle;
    if (totalDelta > 0) {
      cpuPercent = clampPercent(((totalDelta - idleDelta) / totalDelta) * 100);
    }
  }

  const dtSec = prev && nowMs > prev.timestamp ? (nowMs - prev.timestamp) / 1000 : 0;
  const netInterfaces: NetInterfaceMetrics[] = [];
  let netRxBytesPerSec = 0;
  let netTxBytesPerSec = 0;

  for (const [name, sample] of Object.entries(netByIface)) {
    const prevSample = prev?.netByIface[name];
    let rxRate = 0;
    let txRate = 0;
    if (prevSample && dtSec > 0) {
      const rxDelta = sample.rxBytes - prevSample.rxBytes;
      const txDelta = sample.txBytes - prevSample.txBytes;
      rxRate = rxDelta > 0 ? rxDelta / dtSec : 0;
      txRate = txDelta > 0 ? txDelta / dtSec : 0;
    }
    netRxBytesPerSec += rxRate;
    netTxBytesPerSec += txRate;
    netInterfaces.push({
      name,
      rxBytesPerSec: rxRate,
      txBytesPerSec: txRate,
      rxTotalBytes: sample.rxBytes,
      txTotalBytes: sample.txBytes,
    });
  }

  netInterfaces.sort(
    (a, b) =>
      b.rxBytesPerSec + b.txBytesPerSec - (a.rxBytesPerSec + a.txBytesPerSec) ||
      b.rxTotalBytes + b.txTotalBytes - (a.rxTotalBytes + a.txTotalBytes),
  );

  const rootDisk = disks.find((d) => d.mount === '/') ?? disks[0];

  const metrics: ServerMetrics = {
    tabId,
    timestamp: nowMs,
    supported,
    error: supported ? undefined : 'Remote server does not expose Linux /proc metrics',
    hostname,
    osInfo,
    cpuCores,
    cpuPercent,
    loadAvg,
    uptimeSeconds,
    ...mem,
    disks,
    rootDisk,
    netRxBytesPerSec,
    netTxBytesPerSec,
    netInterfaces,
    topProcesses,
  };

  const snapshot: MonitorPrevSnapshot = {
    timestamp: nowMs,
    cpu: cpuSample,
    netByIface,
  };

  return { metrics, snapshot };
}
