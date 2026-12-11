import { describe, expect, it } from 'vitest';
import { parseMonitorOutput } from '../../src/main/monitor-parser';

const SAMPLE_1 = `
===CPU===
cpu  1000 100 500 8000 200 0 50 0 0 0
===MEM===
MemTotal:        8000000 kB
MemFree:         1000000 kB
MemAvailable:    4000000 kB
Buffers:          500000 kB
Cached:          2000000 kB
SwapTotal:       2000000 kB
SwapFree:        1500000 kB
===NET===
Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 9999999   100    0    0    0     0          0         0  9999999   100    0    0    0     0       0          0
  eth0: 1000000   500    0    0    0     0          0         0   500000   400    0    0    0     0       0          0
 ens33:  200000   100    0    0    0     0          0         0   100000    50    0    0    0     0       0          0
===DISK===
UNIT:B1
Filesystem     1B-blocks        Used   Available Capacity Mounted on
udev          4000000000           0  4000000000       0% /dev
tmpfs          800000000     1000000   799000000       1% /run
/dev/sda1   100000000000 40000000000 60000000000      40% /
/dev/sdb1   200000000000 50000000000 150000000000     25% /data
/dev/sdc1    50000000000 10000000000 40000000000      20% /mnt/My Drive
squashfs       100000000   100000000           0     100% /snap/core/123
===LOAD===
0.42 0.35 0.28 1/312 12345
---
123456.78 987654.32
===INFO===
prod-web-01
---
Linux 6.8.0-71-generic
---
8
===PROCS===
  PID COMMAND         %CPU %MEM
 2048 postgres        18.5  6.4
 1122 nginx            3.2  1.1
`;

const SAMPLE_2 = `
===CPU===
cpu  1300 100 700 8400 300 0 50 0 0 0
===MEM===
MemTotal:        8000000 kB
MemFree:          800000 kB
MemAvailable:    3200000 kB
SwapTotal:       2000000 kB
SwapFree:        1000000 kB
===NET===
Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 99999999  200    0    0    0     0          0         0 99999999   200    0    0    0     0       0          0
  eth0: 3000000   900    0    0    0     0          0         0  1500000   700    0    0    0     0       0          0
 ens33:  400000   150    0    0    0     0          0         0   200000    80    0    0    0     0       0          0
===DISK===
UNIT:B1
Filesystem     1B-blocks        Used   Available Capacity Mounted on
/dev/sda1   100000000000 42000000000 58000000000      42% /
===LOAD===
1.15 0.60 0.40 2/315 12399
---
123458.78 987655.00
===INFO===
prod-web-01
---
Linux 6.8.0-71-generic
---
8
===PROCS===
  PID COMMAND         %CPU %MEM
 2048 postgres        18.5  6.4
 1122 nginx            3.2  1.1
`;

describe('monitor-parser', () => {
  it('parses first sample metrics accurately (mem, swap, disks with spaces, load, info)', () => {
    const { metrics, snapshot } = parseMonitorOutput('tab-1', SAMPLE_1, 10_000);
    expect(metrics.supported).toBe(true);
    expect(metrics.hostname).toBe('prod-web-01');
    expect(metrics.osInfo).toBe('Linux 6.8.0-71-generic');
    expect(metrics.cpuCores).toBe(8);
    expect(metrics.cpuPercent).toBe(0); // first sample has no delta

    expect(metrics.memTotalBytes).toBe(8_000_000 * 1024);
    expect(metrics.memUsedBytes).toBe(4_000_000 * 1024);
    expect(metrics.memUsedPercent).toBeCloseTo(50, 1);

    expect(metrics.swapTotalBytes).toBe(2_000_000 * 1024);
    expect(metrics.swapUsedBytes).toBe(500_000 * 1024);
    expect(metrics.swapUsedPercent).toBeCloseTo(25, 1);

    // Virtual filesystems excluded, root '/' first, mount with spaces preserved
    expect(metrics.disks.map((d) => d.mount)).toEqual(['/', '/data', '/mnt/My Drive']);
    expect(metrics.rootDisk?.mount).toBe('/');
    expect(metrics.rootDisk?.usedPercent).toBeCloseTo(40, 1);

    expect(metrics.loadAvg).toEqual([0.42, 0.35, 0.28]);
    expect(metrics.uptimeSeconds).toBeCloseTo(123456.78, 2);

    // Loopback 'lo' excluded
    expect(metrics.netInterfaces.map((n) => n.name).sort()).toEqual(['ens33', 'eth0']);
    expect(metrics.topProcesses).toEqual([
      { pid: 2048, command: 'postgres', cpuPercent: 18.5, memPercent: 6.4 },
      { pid: 1122, command: 'nginx', cpuPercent: 3.2, memPercent: 1.1 },
    ]);
    expect(snapshot.cpu).toBeDefined();
  });

  it('calculates CPU % and Network RX/TX rates across two samples', () => {
    const first = parseMonitorOutput('tab-1', SAMPLE_1, 10_000);
    // 2 seconds later:
    // CPU delta: user +300, sys +200, idle +400, iowait +100 => total delta = 1000, idle+iowait delta = 500 => 50%
    // Net delta over 2s: eth0 rx +2,000,000, ens33 rx +200,000 => 1,100,000 B/s
    //                    eth0 tx +1,000,000, ens33 tx +100,000 =>   550,000 B/s
    const second = parseMonitorOutput('tab-1', SAMPLE_2, 12_000, first.snapshot);

    expect(second.metrics.cpuPercent).toBeCloseTo(50, 1);
    expect(second.metrics.memUsedPercent).toBeCloseTo(60, 1);
    expect(second.metrics.swapUsedPercent).toBeCloseTo(50, 1);
    expect(second.metrics.netRxBytesPerSec).toBeCloseTo(1_100_000, 0);
    expect(second.metrics.netTxBytesPerSec).toBeCloseTo(550_000, 0);
    expect(second.metrics.netInterfaces[0].name).toBe('eth0');
  });

  it('supports BusyBox df -P -k fallback and kernels without MemAvailable', () => {
    const busyboxRaw = `
===CPU===
cpu 100 0 50 850 0
===MEM===
MemTotal:        1000000 kB
MemFree:          200000 kB
Buffers:          100000 kB
Cached:           300000 kB
SReclaimable:      50000 kB
===NET===
===DISK===
UNIT:K
Filesystem 1024-blocks Used Available Capacity Mounted on
/dev/root 10000000 2500000 7500000 25% /
===LOAD===
0.10 0.05 0.01
---
3600.0
===INFO===
alpine-box
---
Linux 6.1.0
---
2
`;
    const { metrics } = parseMonitorOutput('tab-2', busyboxRaw, 5000);
    expect(metrics.supported).toBe(true);
    // Available = 200k + 100k + 300k + 50k = 650k => Used = 350k (35%)
    expect(metrics.memUsedPercent).toBeCloseTo(35, 1);
    expect(metrics.rootDisk?.totalBytes).toBe(10_000_000 * 1024);
    expect(metrics.rootDisk?.usedBytes).toBe(2_500_000 * 1024);
    expect(metrics.rootDisk?.usedPercent).toBeCloseTo(25, 1);
  });

  it('handles non-Linux / unsupported output gracefully without NaN', () => {
    const { metrics } = parseMonitorOutput('tab-3', 'not recognized as an internal command', 5000);
    expect(metrics.supported).toBe(false);
    expect(metrics.error).toBeTruthy();
    expect(metrics.cpuPercent).toBe(0);
    expect(metrics.memUsedPercent).toBe(0);
    expect(metrics.disks).toEqual([]);
  });
});
