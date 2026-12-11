import net from 'node:net';
import type { ProxyConfig } from '../shared/types';

const SOCKS5_ERRORS: Record<number, string> = {
  0x01: '代理服务器内部故障',
  0x02: '代理规则禁止连接目标地址',
  0x03: '目标网络不可达',
  0x04: '目标主机不可达',
  0x05: '目标主机拒绝连接',
  0x06: '连接超时 (TTL expired)',
  0x07: '代理不支持 CONNECT 指令',
  0x08: '不支持的目标地址类型',
};

function createBufferedReader(socket: net.Socket) {
  let buffer: Buffer = Buffer.alloc(0);
  let closedErr: Error | null = null;
  let waiter: {
    needBytes?: number;
    untilToken?: Buffer;
    resolve: (chunk: Buffer) => void;
    reject: (err: Error) => void;
  } | null = null;

  const tryFulfill = () => {
    if (!waiter) return;
    if (waiter.needBytes !== undefined) {
      if (buffer.length >= waiter.needBytes) {
        const out = buffer.subarray(0, waiter.needBytes);
        buffer = buffer.subarray(waiter.needBytes);
        const w = waiter;
        waiter = null;
        w.resolve(out);
      }
      return;
    }
    if (waiter.untilToken !== undefined) {
      const idx = buffer.indexOf(waiter.untilToken);
      if (idx >= 0) {
        const end = idx + waiter.untilToken.length;
        const out = buffer.subarray(0, end);
        buffer = buffer.subarray(end);
        const w = waiter;
        waiter = null;
        w.resolve(out);
      } else if (buffer.length > 16384) {
        const w = waiter;
        waiter = null;
        w.reject(new Error('HTTP 代理响应头过大或格式无效'));
      }
    }
  };

  const onData = (chunk: Buffer) => {
    buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
    tryFulfill();
  };

  const onError = (err: Error) => {
    closedErr = err;
    if (waiter) {
      const w = waiter;
      waiter = null;
      w.reject(err);
    }
  };

  const onClose = () => {
    const err = closedErr ?? new Error('本地代理连接在握手完成前已关闭');
    closedErr = err;
    if (waiter) {
      const w = waiter;
      waiter = null;
      w.reject(err);
    }
  };

  socket.on('data', onData);
  socket.on('error', onError);
  socket.on('close', onClose);

  return {
    readExact(n: number): Promise<Buffer> {
      if (buffer.length >= n) {
        const out = buffer.subarray(0, n);
        buffer = buffer.subarray(n);
        return Promise.resolve(out);
      }
      if (closedErr) return Promise.reject(closedErr);
      return new Promise((resolve, reject) => {
        waiter = { needBytes: n, resolve, reject };
      });
    },
    readUntil(token: Buffer): Promise<Buffer> {
      const idx = buffer.indexOf(token);
      if (idx >= 0) {
        const end = idx + token.length;
        const out = buffer.subarray(0, end);
        buffer = buffer.subarray(end);
        return Promise.resolve(out);
      }
      if (closedErr) return Promise.reject(closedErr);
      return new Promise((resolve, reject) => {
        waiter = { untilToken: token, resolve, reject };
      });
    },
    detach(): void {
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
      if (buffer.length > 0) {
        // Put any already-received target payload (e.g. SSH banner) back onto the stream
        socket.unshift(buffer);
        buffer = Buffer.alloc(0);
      }
    },
  };
}

function connectTcp(host: string, port: number, timeoutMs: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host, port, noDelay: true });
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      sock.destroy();
      reject(new Error(`连接本地代理 ${host}:${port} 超时`));
    }, timeoutMs);

    sock.once('connect', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        sock.setNoDelay(true);
        sock.setKeepAlive(true, 15000);
      } catch {
        // ignore if socket is already closing
      }
      resolve(sock);
    });

    sock.once('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sock.destroy();
      reject(new Error(`无法连接本地代理 ${host}:${port}: ${err.message}`));
    });
  });
}

async function negotiateSocks5(
  sock: net.Socket,
  proxy: ProxyConfig,
  targetHost: string,
  targetPort: number,
): Promise<void> {
  const reader = createBufferedReader(sock);
  try {
    const hasAuth = Boolean(proxy.username && proxy.username.length > 0);
    // Greeting: VER=5, methods = [NO_AUTH] or [NO_AUTH, USER/PASS]
    const greeting = hasAuth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]);
    sock.write(greeting);

    const methodReply = await reader.readExact(2);
    if (methodReply[0] !== 0x05) {
      throw new Error('本地端口未返回有效的 SOCKS5 协议响应（请检查端口是否为 HTTP 代理）');
    }
    const chosenMethod = methodReply[1];
    if (chosenMethod === 0xff) {
      throw new Error('SOCKS5 代理拒绝了认证方式');
    }
    if (chosenMethod === 0x02) {
      if (!hasAuth) {
        throw new Error('SOCKS5 代理需要用户名与密码认证');
      }
      const userBuf = Buffer.from(proxy.username ?? '', 'utf8');
      const passBuf = Buffer.from(proxy.password ?? '', 'utf8');
      if (userBuf.length > 255 || passBuf.length > 255) {
        throw new Error('代理用户名或密码长度超过 255 字节');
      }
      const authReq = Buffer.concat([
        Buffer.from([0x01, userBuf.length]),
        userBuf,
        Buffer.from([passBuf.length]),
        passBuf,
      ]);
      sock.write(authReq);
      const authResp = await reader.readExact(2);
      if (authResp[1] !== 0x00) {
        throw new Error('SOCKS5 代理用户名或密码认证失败');
      }
    } else if (chosenMethod !== 0x00) {
      throw new Error(`SOCKS5 代理返回不支持的认证方式 (0x${chosenMethod.toString(16)})`);
    }

    // Build CONNECT request (ATYP=0x01 IPv4, 0x03 domain, 0x04 IPv6)
    const portBuf = Buffer.alloc(2);
    portBuf.writeUInt16BE(targetPort, 0);
    let addrPart: Buffer;
    const ipVer = net.isIP(targetHost);
    if (ipVer === 4) {
      const octets = targetHost.split('.').map((n) => Number(n));
      addrPart = Buffer.from([0x01, ...octets]);
    } else {
      const hostBuf = Buffer.from(targetHost, 'utf8');
      if (hostBuf.length > 255) throw new Error('目标主机名过长');
      addrPart = Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf]);
    }

    sock.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addrPart, portBuf]));

    const repHeader = await reader.readExact(4);
    if (repHeader[0] !== 0x05) {
      throw new Error('SOCKS5 代理返回无效响应头');
    }
    if (repHeader[1] !== 0x00) {
      const reason = SOCKS5_ERRORS[repHeader[1]] ?? `错误码 0x${repHeader[1].toString(16)}`;
      throw new Error(`SOCKS5 代理转发失败: ${reason}`);
    }

    const atyp = repHeader[3];
    if (atyp === 0x01) {
      await reader.readExact(4 + 2);
    } else if (atyp === 0x03) {
      const lenBuf = await reader.readExact(1);
      await reader.readExact(lenBuf[0] + 2);
    } else if (atyp === 0x04) {
      await reader.readExact(16 + 2);
    } else {
      throw new Error(`SOCKS5 代理返回未知地址类型 (0x${atyp.toString(16)})`);
    }
  } finally {
    reader.detach();
  }
}

async function negotiateHttpConnect(
  sock: net.Socket,
  proxy: ProxyConfig,
  targetHost: string,
  targetPort: number,
): Promise<void> {
  const reader = createBufferedReader(sock);
  try {
    const authority = targetHost.includes(':') ? `[${targetHost}]:${targetPort}` : `${targetHost}:${targetPort}`;
    const headers = [`CONNECT ${authority} HTTP/1.1`, `Host: ${authority}`, 'Proxy-Connection: Keep-Alive'];
    if (proxy.username) {
      const token = Buffer.from(`${proxy.username}:${proxy.password ?? ''}`, 'utf8').toString('base64');
      headers.push(`Proxy-Authorization: Basic ${token}`);
    }
    sock.write(`${headers.join('\r\n')}\r\n\r\n`);

    const rawHeader = await reader.readUntil(Buffer.from('\r\n\r\n'));
    const statusLine = rawHeader.toString('ascii').split('\r\n')[0] ?? '';
    const match = /^HTTP\/\d\.\d\s+(\d{3})(?:\s+(.*))?$/i.exec(statusLine.trim());
    if (!match) {
      throw new Error(`HTTP 代理返回无效状态行: ${statusLine || '(empty)'}`);
    }
    const statusCode = Number(match[1]);
    if (statusCode !== 200) {
      const statusText = match[2]?.trim() || '';
      throw new Error(`HTTP 代理拒绝连接 (${statusCode}${statusText ? ` ${statusText}` : ''})`);
    }
  } finally {
    reader.detach();
  }
}

export async function openProxySocket(
  proxy: ProxyConfig,
  targetHost: string,
  targetPort: number,
  timeoutMs = 15000,
): Promise<net.Socket> {
  if (proxy.type === 'none') {
    throw new Error('未启用代理');
  }
  const proxyHost = proxy.host.trim() || '127.0.0.1';
  const proxyPort = Number(proxy.port);
  if (!Number.isInteger(proxyPort) || proxyPort < 1 || proxyPort > 65535) {
    throw new Error(`无效的代理端口: ${proxy.port}`);
  }

  const sock = await connectTcp(proxyHost, proxyPort, timeoutMs);

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    await new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => {
        sock.destroy();
        reject(new Error(`通过本地 ${proxy.type.toUpperCase()} 代理握手超时`));
      }, timeoutMs);

      const run =
        proxy.type === 'socks5'
          ? negotiateSocks5(sock, proxy, targetHost, targetPort)
          : negotiateHttpConnect(sock, proxy, targetHost, targetPort);

      run.then(
        () => {
          if (timer) clearTimeout(timer);
          resolve();
        },
        (err) => {
          if (timer) clearTimeout(timer);
          reject(err);
        },
      );
    });
    return sock;
  } catch (err) {
    if (timer) clearTimeout(timer);
    sock.destroy();
    throw err;
  }
}

export async function testProxyReachable(
  proxy: ProxyConfig,
  timeoutMs = 4000,
): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
  if (proxy.type === 'none') {
    return { ok: false, error: '当前未启用本地代理' };
  }
  const host = proxy.host.trim() || '127.0.0.1';
  const port = Number(proxy.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: '端口号必须在 1 - 65535 之间' };
  }

  const t0 = Date.now();
  try {
    const sock = await connectTcp(host, port, timeoutMs);
    if (proxy.type === 'socks5') {
      const reader = createBufferedReader(sock);
      try {
        const hasAuth = Boolean(proxy.username && proxy.username.length > 0);
        sock.write(hasAuth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]));
        const rep = await Promise.race([
          reader.readExact(2),
          new Promise<never>((_, rej) =>
            setTimeout(() => rej(new Error('SOCKS5 握手响应超时（可能不是 SOCKS5 端口）')), timeoutMs),
          ),
        ]);
        if (rep[0] !== 0x05) {
          throw new Error('该端口未返回 SOCKS5 协议握手（请尝试切换为 HTTP 代理或检查端口号）');
        }
      } finally {
        reader.detach();
        sock.destroy();
      }
    } else {
      sock.destroy();
    }
    return { ok: true, latencyMs: Math.max(1, Date.now() - t0) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
