import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ssh2 from 'ssh2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SessionStore } from '../../src/main/session-store';
import { SshManager } from '../../src/main/ssh-manager';
import type { SshStatusEvent } from '../../src/shared/types';

const { Server: SshServer, utils } = ssh2;

function waitForCondition(check: () => boolean, timeoutMs = 6000, intervalMs = 20): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (check()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Condition not met within ${timeoutMs}ms`));
        return;
      }
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

describe('SSH Auto-Reconnect on Transient Network Drops', () => {
  let tmpDir: string;
  let hostKey: string;
  let server: ssh2.Server;
  let port = 0;
  let activeServerClient: ssh2.Connection | null = null;
  let activeShellStream: ssh2.ServerChannel | null = null;
  let rejectNextConnections = 0;
  let totalConnections = 0;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nextterm-reconnect-'));
    const generated = utils.generateKeyPairSync('ed25519');
    hostKey = generated.private;

    server = new SshServer({ hostKeys: [hostKey] }, (client) => {
      if (rejectNextConnections > 0) {
        rejectNextConnections -= 1;
        // Simulate transient network drop mid-handshake
        client.end();
        return;
      }

      totalConnections += 1;
      activeServerClient = client;

      client.on('authentication', (ctx) => {
        if (ctx.method === 'password' && ctx.username === 'ops' && ctx.password === 'pass123') {
          ctx.accept();
        } else {
          ctx.reject(['password']);
        }
      });

      client.on('ready', () => {
        client.on('session', (accept) => {
          const session = accept();
          session.on('pty', (acceptPty) => acceptPty());
          session.on('shell', (acceptShell) => {
            const stream = acceptShell();
            activeShellStream = stream;
            stream.write(`READY#${totalConnections}\r\n`);
            stream.on('data', (chunk: Buffer) => {
              const text = chunk.toString('utf8');
              if (text.includes('EXIT_CLEAN')) {
                stream.exit(0);
                stream.end();
              } else {
                stream.write(`ECHO:${text}`);
              }
            });
          });
        });
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          port = addr.port;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('automatically reconnects after an unexpected drop (even across transient retry failures) and restores PTY I/O', async () => {
    const store = new SessionStore(path.join(tmpDir, 'case-drop'));
    const statuses: SshStatusEvent[] = [];
    let output = '';

    const manager = new SshManager(
      store,
      {
        onData: (ev) => {
          output += ev.data;
        },
        onStatus: (ev) => {
          statuses.push(ev);
        },
      },
      { reconnectDelaysMs: [60, 80, 100, 120] },
    );

    const saved = store.saveSession({
      name: 'prod-node',
      group: '',
      host: '127.0.0.1',
      port,
      username: 'ops',
      authType: 'password',
      password: 'pass123',
      saveSecret: true,
    });

    const res = await manager.connect({
      tabId: 'tab-drop',
      sessionId: saved.id,
      host: '127.0.0.1',
      port,
      username: 'ops',
      authType: 'password',
      cols: 100,
      rows: 30,
    });
    expect(res.ok).toBe(true);
    await waitForCondition(() => output.includes('READY#1'));

    // Simulate 1 failed retry attempt while network is still recovering, then allow reconnect
    rejectNextConnections = 1;
    // Abruptly destroy the server-side SSH socket (simulating sudden VPN/network drop)
    const rawSock = (activeServerClient as unknown as { _sock?: { destroy: () => void } })?._sock;
    expect(rawSock).toBeDefined();
    rawSock?.destroy();

    // Must enter 'reconnecting' state and recover automatically without user intervention
    await waitForCondition(() => statuses.some((s) => s.status === 'reconnecting'));
    await waitForCondition(() => output.includes('READY#2') && manager.isConnected('tab-drop'));

    expect(statuses.some((s) => s.status === 'reconnecting' && s.reconnectAttempt === 1)).toBe(true);
    expect(statuses.some((s) => s.status === 'reconnecting' && s.reconnectAttempt === 2)).toBe(true);
    expect(output).toContain('自动重连成功');

    // Verify PTY I/O works cleanly after auto-reconnect
    manager.write('tab-drop', 'ping-after-drop');
    await waitForCondition(() => output.includes('ECHO:ping-after-drop'));

    await manager.disconnectAll();
  });

  it('does NOT auto-reconnect when the user exits the remote shell cleanly', async () => {
    const store = new SessionStore(path.join(tmpDir, 'case-exit'));
    const statuses: SshStatusEvent[] = [];
    let output = '';

    const manager = new SshManager(
      store,
      {
        onData: (ev) => {
          output += ev.data;
        },
        onStatus: (ev) => {
          statuses.push(ev);
        },
      },
      { reconnectDelaysMs: [50, 50] },
    );

    const res = await manager.connect({
      tabId: 'tab-exit',
      host: '127.0.0.1',
      port,
      username: 'ops',
      authType: 'password',
      password: 'pass123',
      cols: 80,
      rows: 24,
    });
    expect(res.ok).toBe(true);
    await waitForCondition(() => output.includes(`READY#${totalConnections}`));

    // User types exit -> remote shell sends exit(0) and closes cleanly
    manager.write('tab-exit', 'EXIT_CLEAN');
    await waitForCondition(() => statuses.some((s) => s.status === 'disconnected'));

    // Wait briefly to confirm no reconnect is ever scheduled
    await new Promise((r) => setTimeout(r, 180));
    expect(statuses.some((s) => s.status === 'reconnecting')).toBe(false);
    expect(manager.isConnected('tab-exit')).toBe(false);

    await manager.disconnectAll();
  });

  it('cancels pending auto-reconnect cleanly when cancelReconnect is called', async () => {
    const store = new SessionStore(path.join(tmpDir, 'case-cancel'));
    const statuses: SshStatusEvent[] = [];

    const manager = new SshManager(
      store,
      {
        onData: () => {},
        onStatus: (ev) => {
          statuses.push(ev);
        },
      },
      { reconnectDelaysMs: [2000, 2000] },
    );

    const res = await manager.connect({
      tabId: 'tab-cancel',
      host: '127.0.0.1',
      port,
      username: 'ops',
      authType: 'password',
      password: 'pass123',
      cols: 80,
      rows: 24,
    });
    expect(res.ok).toBe(true);
    await waitForCondition(() => activeShellStream !== null);

    const rawSock = (activeServerClient as unknown as { _sock?: { destroy: () => void } })?._sock;
    rawSock?.destroy();

    await waitForCondition(() => statuses.some((s) => s.status === 'reconnecting'));
    manager.cancelReconnect('tab-cancel');

    const lastStatus = statuses[statuses.length - 1];
    expect(lastStatus.status).toBe('disconnected');
    expect(lastStatus.message).toContain('取消');
    expect(manager.isConnected('tab-cancel')).toBe(false);

    await manager.disconnectAll();
  });
});
