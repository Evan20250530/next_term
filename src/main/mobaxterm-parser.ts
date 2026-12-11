import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { JumpHostInput, SessionInput } from '../shared/types';

export interface MobaParsedSession extends SessionInput {
  /** Warning hints such as PuTTY .ppk key notice or missing key file */
  warnings?: string[];
}

export interface MobaParseResult {
  ok: boolean;
  sourcePath?: string;
  sessions: MobaParsedSession[];
  skippedNonSsh: number;
  error?: string;
}

const DEFAULT_FALLBACK_COLORS = [
  '#3b82f6',
  '#22c55e',
  '#f59e0b',
  '#a855f7',
  '#06b6d4',
  '#ec4899',
];

export function decodeMobaBuffer(buf: Buffer): string {
  // Handle UTF-8 BOM
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString('utf8');
  }
  // Handle UTF-16 LE BOM
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le');
  }
  // Try strict UTF-8 first; if invalid bytes exist (e.g. Windows Chinese GBK/ANSI MobaXterm.ini), fall back to GB18030
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(buf);
    } catch {
      return buf.toString('latin1');
    }
  }
}

function unescapeMobaName(raw: string): string {
  return raw
    .replace(/__PERCENT__/g, '%')
    .replace(/__EQUAL__/g, '=')
    .replace(/__SHARP__/g, '#')
    .replace(/__PIPE__/g, '|')
    .trim();
}

export function resolveMobaPath(rawPath: string, sourceFilePath?: string): string {
  let cleaned = rawPath.trim().replace(/^["']|["']$/g, '');
  if (!cleaned) return '';

  // Resolve _CurrentDrive_ (MobaXterm Portable token)
  if (/^_CurrentDrive_/i.test(cleaned)) {
    const driveMatch = sourceFilePath ? /^([A-Za-z]:)/.exec(sourceFilePath) : null;
    const drive = driveMatch ? driveMatch[1] : 'C:';
    cleaned = cleaned.replace(/^_CurrentDrive_:?/i, drive);
  }

  // Resolve _ProfileDir_ token
  if (/^_ProfileDir_/i.test(cleaned)) {
    cleaned = cleaned.replace(/^_ProfileDir_/i, os.homedir());
  }

  // Convert Cygwin/MobaXterm /drives/c/... mount paths to Windows C:\...
  const drivesMatch = /^\/drives\/([a-zA-Z])\/(.*)$/.exec(cleaned);
  if (drivesMatch) {
    cleaned = `${drivesMatch[1].toUpperCase()}:\\${drivesMatch[2].replace(/\//g, '\\')}`;
  }

  // Expand ~ prefix
  if (cleaned === '~') return os.homedir();
  if (cleaned.startsWith('~/') || cleaned.startsWith('~\\')) {
    return path.join(os.homedir(), cleaned.slice(2));
  }

  return cleaned;
}

function parsePortSafe(raw: string | undefined, fallback = 22): number {
  if (!raw) return fallback;
  const n = Number(raw.trim());
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : fallback;
}

function colorRefToHex(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n <= 0 || n > 0xffffff) return undefined;
  // Windows COLORREF is 0x00BBGGRR
  const r = n & 0xff;
  const g = (n >> 8) & 0xff;
  const b = (n >> 16) & 0xff;
  const hex = (v: number) => v.toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function normalizeGroup(subRep: string): string {
  const cleaned = subRep.trim().replace(/^[\\/]+|[\\/]+$/g, '');
  if (!cleaned) return '';
  return cleaned
    .split(/[\\/]+/)
    .map((seg) => seg.trim())
    .filter(Boolean)
    .join(' / ');
}

function splitPipeList(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  return raw.split('__PIPE__').map((s) => s.trim());
}

function extractFallbackUserFromName(sessionName: string): string | undefined {
  const m = /\(([^()\s]+)\)\s*$/.exec(sessionName);
  return m ? m[1] : undefined;
}

/**
 * Parse MobaXterm `.mxtsessions` or `MobaXterm.ini` text into NextTerm SSH SessionInput items.
 *
 * MobaXterm SSH bookmark line layout (under [Bookmarks], [Bookmarks_1], ...):
 *   SessionName=#<iconId>#0%<host>%<port>%<user>%<cmd>%<x11>%<comp>%<cmd2>%<gwHost>%<gwPort>%<gwUser>%<browser>%<follow>%<f13>%<privKey>%<gwPrivKey>%...#<termSettings>#<tabColor>#<comment>#<windowMode>
 */
export function parseMobaXtermConfig(
  rawText: string,
  options?: { sourceFilePath?: string; fallbackUsername?: string },
): MobaParseResult {
  const sourceFilePath = options?.sourceFilePath;
  const fallbackUser = options?.fallbackUsername || 'root';
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');

  const sessions: MobaParsedSession[] = [];
  let skippedNonSsh = 0;

  let inBookmarksSection = false;
  let currentGroup = '';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith(';')) continue;

    // Section header
    const secMatch = /^\[([^\]]+)\]$/.exec(trimmed);
    if (secMatch) {
      const secName = secMatch[1].trim();
      inBookmarksSection = /^Bookmarks(?:_\d+)?$/i.test(secName);
      currentGroup = '';
      continue;
    }

    if (!inBookmarksSection) continue;

    const eqIdx = rawLine.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = rawLine.slice(0, eqIdx).trim();
    const val = rawLine.slice(eqIdx + 1).trim();

    if (key.toLowerCase() === 'subrep') {
      currentGroup = normalizeGroup(val);
      continue;
    }
    if (key.toLowerCase() === 'imgnum') {
      continue;
    }

    if (!val.startsWith('#')) continue;

    const hashParts = val.split('#');
    // hashParts[0] is '', hashParts[1] is iconId, hashParts[2] is protocol%fields...
    const protoSection = hashParts[2] ?? '';
    const fields = protoSection.split('%');
    const sessionType = (fields[0] ?? '').trim();

    if (sessionType !== '0') {
      // Non-SSH session (RDP, VNC, Telnet, S3, WSL, Local Shell, etc.)
      if (sessionType !== '') skippedNonSsh += 1;
      continue;
    }

    const host = (fields[1] ?? '').trim();
    if (!host) continue;

    const port = parsePortSafe(fields[2], 22);
    const name = unescapeMobaName(key) || host;

    let rawUser = (fields[3] ?? '').trim();
    if (!rawUser || rawUser.toLowerCase() === '<default>') {
      rawUser = extractFallbackUserFromName(name) || fallbackUser;
    }

    const warnings: string[] = [];

    // Target private key (field[14], resolved for MobaXterm portable tokens)
    const rawTargetKey = (fields[14] ?? '').trim();
    const resolvedTargetKey = resolveMobaPath(rawTargetKey, sourceFilePath);
    const useTargetKey = Boolean(resolvedTargetKey);
    if (useTargetKey && resolvedTargetKey.toLowerCase().endsWith('.ppk')) {
      warnings.push('检测到 PuTTY .ppk 格式私钥，NextTerm 需使用 OpenSSH/PEM 格式私钥');
    }

    // SSH Gateway / Jump Host(s): field[8]=host, field[9]=port, field[10]=user, field[15]=privateKey
    const gwHosts = splitPipeList(fields[8]);
    const gwPorts = splitPipeList(fields[9]);
    const gwUsers = splitPipeList(fields[10]);
    const gwKeys = splitPipeList(fields[15]);

    const jumpHosts: JumpHostInput[] = [];
    for (let i = 0; i < gwHosts.length; i++) {
      const gh = gwHosts[i];
      if (!gh) continue;
      const gp = parsePortSafe(gwPorts[i], 22);
      let gu = gwUsers[i] || '';
      if (!gu || gu.toLowerCase() === '<default>') {
        gu = rawUser;
      }
      const gKey = resolveMobaPath(gwKeys[i] ?? '', sourceFilePath);
      if (gKey && gKey.toLowerCase().endsWith('.ppk')) {
        warnings.push(`跳板机 ${gh} 使用了 .ppk 私钥，建议转换为 OpenSSH/PEM 格式`);
      }
      jumpHosts.push({
        label: gh,
        host: gh,
        port: gp,
        username: gu,
        authType: gKey ? 'privateKey' : 'password',
        saveSecret: false,
        privateKeyPath: gKey || undefined,
      });
    }

    // Optional tab color from hashParts[4]
    const parsedColor = colorRefToHex(hashParts[4]);
    const groupColorIdx =
      currentGroup.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) %
      DEFAULT_FALLBACK_COLORS.length;
    const color = parsedColor ?? (currentGroup ? DEFAULT_FALLBACK_COLORS[groupColorIdx] : '#3b82f6');

    sessions.push({
      name,
      group: currentGroup,
      host,
      port,
      username: rawUser,
      authType: useTargetKey ? 'privateKey' : 'password',
      saveSecret: false,
      privateKeyPath: useTargetKey ? resolvedTargetKey : undefined,
      keepaliveInterval: 15000,
      monitorEnabled: true,
      jumpHosts,
      color,
      warnings: warnings.length > 0 ? warnings : undefined,
    });
  }

  return {
    ok: true,
    sourcePath: sourceFilePath,
    sessions,
    skippedNonSsh,
  };
}

export function detectDefaultMobaXtermConfigPath(): string | null {
  const candidates: string[] = [];
  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, 'MobaXterm', 'MobaXterm.ini'));
  }
  candidates.push(path.join(os.homedir(), 'Documents', 'MobaXterm', 'MobaXterm.ini'));
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'MobaXterm', 'MobaXterm.ini'));
  }
  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) {
        return c;
      }
    } catch {
      // ignore inaccessible paths
    }
  }
  return null;
}

export function loadMobaXtermFile(filePath: string): MobaParseResult {
  try {
    if (!fs.existsSync(filePath)) {
      return {
        ok: false,
        sourcePath: filePath,
        sessions: [],
        skippedNonSsh: 0,
        error: `找不到文件: ${filePath}`,
      };
    }
    const buf = fs.readFileSync(filePath);
    const text = decodeMobaBuffer(buf);
    return parseMobaXtermConfig(text, {
      sourceFilePath: filePath,
      fallbackUsername: 'root',
    });
  } catch (err) {
    return {
      ok: false,
      sourcePath: filePath,
      sessions: [],
      skippedNonSsh: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
