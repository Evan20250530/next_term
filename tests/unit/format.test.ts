import { describe, expect, it } from 'vitest';
import {
  clampPercent,
  formatBytes,
  formatDateTime,
  formatPermissions,
  formatSpeed,
  formatUptime,
} from '../../src/shared/format';

describe('format utilities', () => {
  it('formats bytes accurately across units', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(-50)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 1024 * 2.5)).toBe('2.5 MB');
    expect(formatBytes(1024 * 1024 * 1024 * 120)).toBe('120 GB');
  });

  it('formats speeds accurately', () => {
    expect(formatSpeed(0)).toBe('0 B/s');
    expect(formatSpeed(2048)).toBe('2.0 KB/s');
    expect(formatSpeed(5 * 1024 * 1024)).toBe('5.0 MB/s');
  });

  it('formats uptime cleanly', () => {
    expect(formatUptime(-1)).toBe('-');
    expect(formatUptime(120)).toBe('2m');
    expect(formatUptime(3660)).toBe('1h 1m');
    expect(formatUptime(90061)).toBe('1d 1h');
  });

  it('formats unix file permissions', () => {
    expect(formatPermissions(0o100644, 'file')).toBe('-rw-r--r--');
    expect(formatPermissions(0o040755, 'directory')).toBe('drwxr-xr-x');
    expect(formatPermissions(0o120777, 'symlink')).toBe('lrwxrwxrwx');
    expect(formatPermissions(0o100600, 'file')).toBe('-rw-------');
  });

  it('formats timestamps and clamps percentages', () => {
    expect(formatDateTime(0)).toBe('-');
    expect(formatDateTime(Date.UTC(2026, 0, 2, 3, 4))).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(clampPercent(-5)).toBe(0);
    expect(clampPercent(150)).toBe(100);
    expect(clampPercent(42.5)).toBe(42.5);
    expect(clampPercent(Number.NaN)).toBe(0);
  });
});
