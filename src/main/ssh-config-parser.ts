import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { JumpHostInput, SessionInput } from '../shared/types';

interface RawHostBlock {
  alias: string;
  hostName?: string;
  port?: number;
  user?: string;
  identityFile?: string;
  proxyJump?: string;
}

function unquote(val: string): string {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function stripInlineComment(line: string): string {
  let inQuotes = false;
  let quoteChar = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if ((ch === '"' || ch === "'") && (i === 0 || line[i - 1] !== '\\')) {
      if (!inQuotes) {
        inQuotes = true;
        quoteChar = ch;
      } else if (ch === quoteChar) {
        inQuotes = false;
        quoteChar = '';
      }
    } else if (ch === '#' && !inQuotes) {
      return line.slice(0, i);
    }
  }
  return line;
}

function parseKeyVal(line: string): { key: string; value: string } | null {
  const cleaned = stripInlineComment(line).trim();
  if (!cleaned) return null;
  const eqMatch = /^([A-Za-z][A-Za-z0-9]*)\s*=\s*(.+)$/.exec(cleaned);
  if (eqMatch) {
    return { key: eqMatch[1].toLowerCase(), value: eqMatch[2].trim() };
  }
  const spMatch = /^([A-Za-z][A-Za-z0-9]*)\s+(.+)$/.exec(cleaned);
  if (spMatch) {
    return { key: spMatch[1].toLowerCase(), value: spMatch[2].trim() };
  }
  return null;
}

function expandTilde(filePath: string): string {
  const clean = unquote(filePath);
  if (clean === '~') return os.homedir();
  if (clean.startsWith('~/') || clean.startsWith('~\\')) {
    return path.join(os.homedir(), clean.slice(2));
  }
  return clean;
}

function isConcreteAlias(alias: string): boolean {
  if (!alias || alias.startsWith('!')) return false;
  return !alias.includes('*') && !alias.includes('?');
}

function parseProxyJumpHop(
  spec: string,
  byAlias: Map<string, RawHostBlock>,
  defaultUser: string,
): JumpHostInput | null {
  const trimmed = spec.trim();
  if (!trimmed || trimmed.toLowerCase() === 'none') return null;

  // Check if spec is a direct Host alias defined in the same config
  const ref = byAlias.get(trimmed.toLowerCase());
  if (ref) {
    return {
      label: ref.alias,
      host: ref.hostName || ref.alias,
      port: ref.port ?? 22,
      username: ref.user || defaultUser,
      authType: ref.identityFile ? 'privateKey' : 'password',
      saveSecret: false,
      privateKeyPath: ref.identityFile ? expandTilde(ref.identityFile) : undefined,
    };
  }

  // Parse [user@]host[:port]
  const m = /^(?:([^@\s]+)@)?([^:\s]+)(?::(\d+))?$/.exec(trimmed);
  if (!m) return null;
  const userPart = m[1];
  const hostPart = m[2];
  const portPart = m[3] ? Number(m[3]) : undefined;

  const refByHost = byAlias.get(hostPart.toLowerCase());
  return {
    label: refByHost?.alias || hostPart,
    host: refByHost?.hostName || hostPart,
    port: portPart ?? refByHost?.port ?? 22,
    username: userPart || refByHost?.user || defaultUser,
    authType: refByHost?.identityFile ? 'privateKey' : 'password',
    saveSecret: false,
    privateKeyPath: refByHost?.identityFile ? expandTilde(refByHost.identityFile) : undefined,
  };
}

export function parseSshConfig(rawText: string, fallbackUsername = 'root'): SessionInput[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const blocks: RawHostBlock[] = [];
  let currentBlocks: RawHostBlock[] = [];
  const globalDefaults: Partial<RawHostBlock> = {};

  for (const rawLine of lines) {
    const kv = parseKeyVal(rawLine);
    if (!kv) continue;

    if (kv.key === 'host') {
      const patterns = kv.value.split(/\s+/).map(unquote).filter(Boolean);
      const isGlobal = patterns.length === 1 && patterns[0] === '*';
      if (isGlobal) {
        currentBlocks = [];
        continue;
      }
      currentBlocks = [];
      for (const pat of patterns) {
        if (!isConcreteAlias(pat)) continue;
        const block: RawHostBlock = { alias: pat };
        blocks.push(block);
        currentBlocks.push(block);
      }
      continue;
    }

    if (kv.key === 'match') {
      currentBlocks = [];
      continue;
    }

    const targets = currentBlocks.length > 0 ? currentBlocks : [globalDefaults as RawHostBlock];
    for (const target of targets) {
      if (kv.key === 'hostname' && !target.hostName) {
        target.hostName = unquote(kv.value);
      } else if (kv.key === 'port' && target.port === undefined) {
        const parsed = Number(unquote(kv.value));
        if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
          target.port = parsed;
        }
      } else if (kv.key === 'user' && !target.user) {
        target.user = unquote(kv.value);
      } else if (kv.key === 'identityfile' && !target.identityFile) {
        target.identityFile = unquote(kv.value);
      } else if (kv.key === 'proxyjump' && !target.proxyJump) {
        target.proxyJump = unquote(kv.value);
      }
    }
  }

  const byAlias = new Map<string, RawHostBlock>();
  for (const b of blocks) {
    const key = b.alias.toLowerCase();
    if (!byAlias.has(key)) byAlias.set(key, b);
  }

  const defaultUser = globalDefaults.user || fallbackUsername;
  const results: SessionInput[] = [];

  for (const b of blocks) {
    const host = (b.hostName || b.alias).trim();
    if (!host) continue;
    const username = (b.user || defaultUser).trim();
    const port = b.port ?? globalDefaults.port ?? 22;
    const identity = b.identityFile || globalDefaults.identityFile;
    const jumpSpec = b.proxyJump || globalDefaults.proxyJump;

    const jumpHosts: JumpHostInput[] = [];
    if (jumpSpec && jumpSpec.toLowerCase() !== 'none') {
      for (const part of jumpSpec.split(',')) {
        const hop = parseProxyJumpHop(part, byAlias, defaultUser);
        if (hop) jumpHosts.push(hop);
      }
    }

    results.push({
      name: b.alias,
      group: 'SSH Config',
      host,
      port,
      username,
      authType: identity ? 'privateKey' : 'password',
      saveSecret: false,
      privateKeyPath: identity ? expandTilde(identity) : undefined,
      keepaliveInterval: 15000,
      monitorEnabled: true,
      jumpHosts,
    });
  }

  return results;
}

export function loadDefaultSshConfig(): {
  ok: boolean;
  sourcePath: string;
  entries: SessionInput[];
  error?: string;
} {
  const configPath = path.join(os.homedir(), '.ssh', 'config');
  if (!fs.existsSync(configPath)) {
    return { ok: false, sourcePath: configPath, entries: [], error: `未找到 SSH 配置文件: ${configPath}` };
  }
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const entries = parseSshConfig(raw, os.userInfo().username || 'root');
    return { ok: true, sourcePath: configPath, entries };
  } catch (err) {
    return {
      ok: false,
      sourcePath: configPath,
      entries: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
