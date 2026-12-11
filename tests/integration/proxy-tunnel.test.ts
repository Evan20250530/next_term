import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import ssh2 from 'ssh2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testProxyReachable } from '../../src/main/proxy-tunnel';
import { SessionStore } from '../../src/main/session-store';
import { SshManager } from '../../src/main/ssh-manager';

const { Server: SshServer, utils } = ssh2;

function startMockSocks5Server(auth?: { username: string; password: string }): Promise<{
  port: number;
  connections: number;
  close: () => Promise<void>;
}> {
  let connections = 0;
  const server = net.createServer((client) => {
    let stage: 'greeting' | 'auth' | 'request' | 'tunnel' = 'greeting';
    let buf = Buffer.alloc(0);

    const processBuf = () => {
      if (stage === 'greeting') {
        if (buf.length < 2) return;
        const nMethods = buf[1];
        if (buf.length < 2 + nMethods) return;
        const methods = buf.subarray(2, 2 + nMethods);
        buf = buf.subarray(2 + nMethods);
        if (auth) {
          if (methods.includes(0x02)) {
            client.write(Buffer.from([0x05, 0x02]));
            stage = 'auth';
          } else {
            client.write(Buffer.from([0x05, 0xff]));
            client.end();
            return;
          }
        } else {
          client.write(Buffer.from([0x05, 0x00]));
          stage = 'request';
        }
      }

      if (stage === 'auth') {
        if (buf.length < 2) return;
        const ulen = buf[1];
        if (buf.length < 2 + ulen + 1) return;
        const plen = buf[2 + ulen];
        if (buf.length < 3 + ulen + plen) return;
        const u = buf.subarray(2, 2 + ulen).toString('utf8');
        const p = buf.subarray(3 + ulen, 3 + ulen + plen).toString('utf8');
        buf = buf.subarray(3 + ulen + plen);
        if (auth && u === auth.username && p === auth.password) {
          client.write(Buffer.from([0x01, 0x00]));
          stage = 'request';
        } else {
          client.write(Buffer.from([0x01, 0x01]));
          client.end();
          return;
        }
      }

      if (stage === 'request') {
        if (buf.length < 4) return;
        const atyp = buf[3];
        let destHost = '';
        let headerLen = 0;
        if (atyp === 0x01) {
          headerLen = 4 + 4 + 2;
          if (buf.length < headerLen) return;
          destHost = `${buf[4]}.${buf[5]}.${buf[6]}.${buf[7]}`;
        } else if (atyp === 0x03) {
          if (buf.length < 5) return;
          const dlen = buf[4];
          headerLen = 5 + dlen + 2;
          if (buf.length < headerLen) return;
          destHost = buf.subarray(5, 5 + dlen).toString('utf8');
        } else {
          client.end();
          return;
        }
        const destPort = buf.readUInt16BE(headerLen - 2);
        const rest = buf.subarray(headerLen);
        buf = Buffer.alloc(0);
        stage = 'tunnel';
        connections += 1;

        const upstream = net.connect(destPort, destHost, () => {
          client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          if (rest.length > 0) upstream.write(rest);
          client.pipe(upstream);
          upstream.pipe(client);
        });
        upstream.on('error', () => {
          client.write(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          client.end();
        });
        client.on('error', () => upstream.destroy());
        client.on('close', () => upstream.destroy());
      }
    };

    client.on('data', (chunk) => {
      if (stage === 'tunnel') return;
      buf = Buffer.concat([buf, chunk]);
      processBuf();
    });
    client.on('error', () => {});
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: typeof addr === 'object' && addr ? addr.port : 0,
        get connections() {
          return connections;
        },
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

function startMockHttpProxyServer(): Promise<{
  port: number;
  connections: number;
  close: () => Promise<void>;
}> {
  let connections = 0;
  const server = net.createServer((client) => {
    let buf = Buffer.alloc(0);
    let tunneled = false;

    client.on('data', (chunk) => {
      if (tunneled) return;
      buf = Buffer.concat([buf, chunk]);
      const idx = buf.indexOf('\r\n\r\n');
      if (idx < 0) return;
      const head = buf.subarray(0, idx).toString('ascii');
      const rest = buf.subarray(idx + 4);
      const m = /^CONNECT\s+([^:\s]+):(\d+)\s+HTTP\/1\.\d/i.exec(head);
      if (!m) {
        client.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        client.end();
        return;
      }
      tunneled = true;
      connections += 1;
      const upstream = net.connect(Number(m[2]), m[1], () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (rest.length > 0) upstream.write(rest);
        client.pipe(upstream);
        upstream.pipe(client);
      });
      upstream.on('error', () => {
        client.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        client.end();
      });
      client.on('error', () => upstream.destroy());
      client.on('close', () => upstream.destroy());
    });
    client.on('error', () => {});
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: typeof addr === 'object' && addr ? addr.port : 0,
        get connections() {
          return connections;
        },
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

function startSimpleSshServer(hostKey: string): Promise<{ port: number; close: () => Promise<void> }> {
  const server = new SshServer({ hostKeys: [hostKey] }, (client) => {
    client.on('error', () => {});
    client.on('authentication', (ctx) => {
      if (ctx.username === 'ops' && ctx.method === 'password' && ctx.password === 'pass123') {
        return ctx.accept();
      }
      ctx.reject(['password']);
    });
    client.on('ready', () => {
      client.on('tcpip', (acceptTcp, rejectTcp, info) => {
        const up = net.connect(info.destPort, info.destIP, () => {
          const ch = acceptTcp();
          up.pipe(ch);
          ch.pipe(up);
          ch.on('close', () => up.destroy());
          up.on('close', () => ch.close());
        });
        up.on('error', () => {
          try {
            rejectTcp();
          } catch {}
        });
      });
      client.on('session', (accept) => {
        const sess = accept();
        sess.on('pty', (ok) => ok());
        sess.on('shell', (ok) => {
          const st = ok();
          st.write('READY\r\n');
        });
      });
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: typeof addr === 'object' && addr ? addr.port : 0,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

describe('Local VPN Proxy (SOCKS5 & HTTP CONNECT) + Non-destructive Jump Toggle', () => {
  let tmpDir: string;
  let store: SessionStore;
  let sshManager: SshManager;
  let socks5: Awaited<ReturnType<typeof startMockSocks5Server>>;
  let socks5Auth: Awaited<ReturnType<typeof startMockSocks5Server>>;
  let httpProxy: Awaited<ReturnType<typeof startMockHttpProxyServer>>;
  let jumpSsh: Awaited<ReturnType<typeof startSimpleSshServer>>;
  let targetSsh: Awaited<ReturnType<typeof startSimpleSshServer>>;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nextterm-proxy-test-'));
    const hostKey = utils.generateKeyPairSync('ed25519').private;
    socks5 = await startMockSocks5Server();
    socks5Auth = await startMockSocks5Server({ username: 'vpnuser', password: 'vpnsecret' });
    httpProxy = await startMockHttpProxyServer();
    jumpSsh = await startSimpleSshServer(hostKey);
    targetSsh = await startSimpleSshServer(hostKey);

    store = new SessionStore(tmpDir);
    sshManager = new SshManager(store, {
      onData: () => {},
      onStatus: () => {},
    });
  });

  afterAll(async () => {
    await sshManager.disconnectAll();
    await Promise.all([
      socks5.close(),
      socks5Auth.close(),
      httpProxy.close(),
      jumpSsh.close(),
      targetSsh.close(),
    ]);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('verifies local proxy port reachability via testProxyReachable', async () => {
    const okSocks = await testProxyReachable({ type: 'socks5', host: '127.0.0.1', port: socks5.port });
    expect(okSocks.ok).toBe(true);
    expect(okSocks.latencyMs).toBeGreaterThanOrEqual(1);

    const okHttp = await testProxyReachable({ type: 'http', host: '127.0.0.1', port: httpProxy.port });
    expect(okHttp.ok).toBe(true);

    const bad = await testProxyReachable({ type: 'socks5', host: '127.0.0.1', port: 1 });
    expect(bad.ok).toBe(false);
  });

  it('connects SSH directly through global SOCKS5 proxy, authenticated SOCKS5, and HTTP CONNECT proxy', async () => {
    store.updateSettings({
      globalProxy: { type: 'socks5', host: '127.0.0.1', port: socks5.port },
    });

    const beforeSocks = socks5.connections;
    const res1 = await sshManager.connect({
      tabId: 'tab-socks5',
      host: '127.0.0.1',
      port: targetSsh.port,
      username: 'ops',
      authType: 'password',
      password: 'pass123',
      cols: 80,
      rows: 24,
    });
    expect(res1.ok).toBe(true);
    expect(socks5.connections).toBe(beforeSocks + 1);
    await sshManager.disconnect('tab-socks5');

    // Authenticated custom SOCKS5 proxy
    const resAuth = await sshManager.testConnection({
      tabId: '__test__',
      host: '127.0.0.1',
      port: targetSsh.port,
      username: 'ops',
      authType: 'password',
      password: 'pass123',
      proxyMode: 'custom',
      proxy: {
        type: 'socks5',
        host: '127.0.0.1',
        port: socks5Auth.port,
        username: 'vpnuser',
        password: 'vpnsecret',
      },
      cols: 80,
      rows: 24,
    });
    expect(resAuth.ok).toBe(true);

    // HTTP CONNECT proxy
    const beforeHttp = httpProxy.connections;
    const resHttp = await sshManager.connect({
      tabId: 'tab-http',
      host: '127.0.0.1',
      port: targetSsh.port,
      username: 'ops',
      authType: 'password',
      password: 'pass123',
      proxyMode: 'custom',
      proxy: { type: 'http', host: '127.0.0.1', port: httpProxy.port },
      cols: 80,
      rows: 24,
    });
    expect(resHttp.ok).toBe(true);
    expect(httpProxy.connections).toBe(beforeHttp + 1);
    await sshManager.disconnect('tab-http');
  });

  it('chains Local SOCKS5 -> Jump Host -> Target, and supports non-destructive jump host bypass', async () => {
    store.updateSettings({
      globalProxy: { type: 'socks5', host: '127.0.0.1', port: socks5.port },
    });

    const saved = store.saveSession({
      name: 'HFT Node via HK',
      group: 'Prod',
      host: '127.0.0.1',
      port: targetSsh.port,
      username: 'ops',
      authType: 'password',
      saveSecret: true,
      password: 'pass123',
      jumpHostsEnabled: true,
      jumpHosts: [
        {
          label: 'HK Bastion',
          host: '127.0.0.1',
          port: jumpSsh.port,
          username: 'ops',
          authType: 'password',
          saveSecret: true,
          password: 'pass123',
        },
      ],
    });

    // Mode B: Local SOCKS5 -> HK Jump -> Target
    const chained = await sshManager.testConnection({
      tabId: '__test__',
      sessionId: saved.id,
      host: saved.host,
      port: saved.port,
      username: saved.username,
      authType: saved.authType,
      cols: 80,
      rows: 24,
    });
    expect(chained.ok).toBe(true);

    // Non-destructively disable jump hosts across all sessions (Mode A: Local SOCKS5 -> Target directly)
    expect(store.setAllJumpHostsEnabled(false)).toBe(1);
    const reloaded = store.getSession(saved.id)!;
    expect(reloaded.jumpHostsEnabled).toBe(false);
    expect(reloaded.jumpHosts).toHaveLength(1); // original HK jump host config preserved!

    const directViaVpn = await sshManager.testConnection({
      tabId: '__test__',
      sessionId: saved.id,
      host: saved.host,
      port: saved.port,
      username: saved.username,
      authType: saved.authType,
      cols: 80,
      rows: 24,
    });
    expect(directViaVpn.ok).toBe(true);

    // Restore jump hosts with one click
    expect(store.setAllJumpHostsEnabled(true)).toBe(1);
    expect(store.getSession(saved.id)?.jumpHostsEnabled).toBe(true);
  });
});
