import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SafeStorageLike } from '../../src/main/crypto-store';
import { SessionStore } from '../../src/main/session-store';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nextterm-store-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('SessionStore & CryptoStore', () => {
  it('performs CRUD, encrypts secrets on disk, and persists across reloads', () => {
    const dir = createTempDir();
    const store1 = new SessionStore(dir);

    const created = store1.saveSession({
      name: 'Prod API',
      group: 'Production',
      host: '10.0.0.10',
      port: 2222,
      username: 'deploy',
      authType: 'password',
      saveSecret: true,
      password: 'SuperSecretPassword!@#',
      color: '#22c55e',
    });

    expect(created.id).toBeTruthy();
    expect(created.hasSavedSecret).toBe(true);
    expect(created.port).toBe(2222);

    // Ensure raw password is NEVER written in plaintext to sessions.json
    const rawJson = fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8');
    expect(rawJson).not.toContain('SuperSecretPassword!@#');
    expect(rawJson).toContain('aesgcm:');

    // Reload from disk with a new SessionStore instance
    const store2 = new SessionStore(dir);
    expect(store2.listSessions()).toHaveLength(1);
    expect(store2.getCredentials(created.id).password).toBe('SuperSecretPassword!@#');

    // Editing without supplying password keeps existing encrypted password intact
    const updated = store2.saveSession({
      id: created.id,
      name: 'Prod API Renamed',
      group: 'Production',
      host: '10.0.0.10',
      port: 2222,
      username: 'deploy',
      authType: 'password',
      saveSecret: true,
    });
    expect(updated.name).toBe('Prod API Renamed');
    expect(updated.hasSavedSecret).toBe(true);
    expect(store2.getCredentials(created.id).password).toBe('SuperSecretPassword!@#');

    // Turning saveSecret off clears stored secret
    const cleared = store2.saveSession({
      id: created.id,
      name: 'Prod API Renamed',
      group: 'Production',
      host: '10.0.0.10',
      port: 2222,
      username: 'deploy',
      authType: 'password',
      saveSecret: false,
    });
    expect(cleared.hasSavedSecret).toBe(false);
    expect(store2.getCredentials(created.id).password).toBeUndefined();

    // Duplicate & delete
    const copy = store2.duplicateSession(created.id);
    expect(copy).not.toBeNull();
    expect(copy?.name).toContain('(Copy)');
    expect(store2.listSessions()).toHaveLength(2);

    expect(store2.deleteSession(created.id)).toBe(true);
    expect(store2.listSessions()).toHaveLength(1);
  });

  it('uses Electron safeStorage (DPAPI) when available', () => {
    const dir = createTempDir();
    const mockDpapi: SafeStorageLike = {
      isEncryptionAvailable: () => true,
      encryptString: (plain) => Buffer.from(`MOCK_DPAPI:${plain}`, 'utf8'),
      decryptString: (buf) => buf.toString('utf8').replace(/^MOCK_DPAPI:/, ''),
    };

    const store = new SessionStore(dir, mockDpapi);
    const s = store.saveSession({
      name: 'Win Box',
      group: '',
      host: '192.168.1.5',
      port: 22,
      username: 'admin',
      authType: 'password',
      saveSecret: true,
      password: 'dpapi-password',
    });

    const rawJson = fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8');
    expect(rawJson).toContain('dpapi:');
    expect(rawJson).not.toContain('dpapi-password');
    expect(store.getCredentials(s.id).password).toBe('dpapi-password');
  });

  it('tracks host keys (TOFU), detects mismatch, and supports explicit override', () => {
    const dir = createTempDir();
    const store = new SessionStore(dir);

    expect(store.verifyOrRecordHostKey('example.com', 22, 'SHA256:aaa').ok).toBe(true);
    expect(store.verifyOrRecordHostKey('EXAMPLE.COM', 22, 'SHA256:aaa').ok).toBe(true);

    const mismatch = store.verifyOrRecordHostKey('example.com', 22, 'SHA256:bbb', false);
    expect(mismatch.ok).toBe(false);
    expect(mismatch.mismatch?.expectedFingerprint).toBe('SHA256:aaa');
    expect(mismatch.mismatch?.actualFingerprint).toBe('SHA256:bbb');

    const accepted = store.verifyOrRecordHostKey('example.com', 22, 'SHA256:bbb', true);
    expect(accepted.ok).toBe(true);
    expect(store.verifyOrRecordHostKey('example.com', 22, 'SHA256:bbb').ok).toBe(true);
  });

  it('clamps settings safely within allowed bounds', () => {
    const dir = createTempDir();
    const store = new SessionStore(dir);
    const s = store.updateSettings({ terminalFontSize: 99, monitorIntervalMs: 100 });
    expect(s.terminalFontSize).toBe(28);
    expect(s.monitorIntervalMs).toBe(1000);
  });

  it('encrypts jump host secrets, links jump sessions, and exports/imports cleanly', () => {
    const dir = createTempDir();
    const store = new SessionStore(dir);

    const bastion = store.saveSession({
      name: 'Corp Bastion',
      group: 'Gateways',
      host: 'bastion.corp.local',
      port: 2222,
      username: 'ops',
      authType: 'password',
      saveSecret: true,
      password: 'bastion-secret-password',
    });

    const target = store.saveSession({
      name: 'Private DB',
      group: 'Prod',
      host: '10.10.20.5',
      port: 2358,
      username: 'gexiao',
      authType: 'password',
      saveSecret: true,
      password: 'target-secret-password',
      jumpHosts: [
        {
          sessionId: bastion.id,
          host: bastion.host,
          port: bastion.port,
          username: bastion.username,
          authType: bastion.authType,
          saveSecret: true,
        },
        {
          label: 'DMZ Hop',
          host: '10.0.1.9',
          port: 22,
          username: 'relay',
          authType: 'password',
          saveSecret: true,
          password: 'relay-secret-password',
        },
      ],
    });

    expect(target.jumpHosts).toHaveLength(2);
    expect(target.jumpHosts[0].sessionId).toBe(bastion.id);
    expect(target.jumpHosts[0].hasSavedSecret).toBe(true);
    expect(target.jumpHosts[1].hasSavedSecret).toBe(true);

    // No plaintext secrets on disk
    const raw = fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8');
    expect(raw).not.toContain('bastion-secret-password');
    expect(raw).not.toContain('relay-secret-password');
    expect(raw).not.toContain('target-secret-password');

    // Resolve credentials for both linked and manual jump hosts
    expect(
      store.getJumpHostCredentials(target.id, target.jumpHosts[0].id, target.jumpHosts[0].sessionId)
        .password,
    ).toBe('bastion-secret-password');
    expect(
      store.getJumpHostCredentials(target.id, target.jumpHosts[1].id, undefined).password,
    ).toBe('relay-secret-password');

    // Export strips secrets; import restores session + jump hosts
    const exported = store.exportSessionsJson();
    expect(exported).not.toContain('bastion-secret-password');
    expect(exported).not.toContain('relay-secret-password');
    expect(exported).toContain('10.10.20.5');

    const dir2 = createTempDir();
    const store2 = new SessionStore(dir2);
    const count = store2.importSessionsJson(exported);
    expect(count).toBe(2);
    const importedTarget = store2.listSessions().find((s) => s.host === '10.10.20.5');
    expect(importedTarget?.jumpHosts).toHaveLength(2);
    expect(importedTarget?.jumpHosts[1].host).toBe('10.0.1.9');
  });

  it('persists snippets, known host listing/removal, window bounds, and deduplicates ssh config imports', () => {
    const dir = createTempDir();
    const store = new SessionStore(dir);

    // Starter snippets are seeded automatically
    const initialSnippets = store.listSnippets();
    expect(initialSnippets.length).toBeGreaterThanOrEqual(5);

    const added = store.saveSnippet({
      name: 'Restart Nginx',
      category: 'Web',
      command: 'sudo systemctl reload nginx',
      autoExecute: false,
    });
    expect(store.listSnippets().some((s) => s.id === added.id)).toBe(true);
    expect(store.deleteSnippet(added.id)).toBe(true);
    expect(store.listSnippets().some((s) => s.id === added.id)).toBe(false);

    // Known hosts list & delete
    store.verifyOrRecordHostKey('alpha.local', 22, 'SHA256:alpha1');
    store.verifyOrRecordHostKey('beta.local', 2222, 'SHA256:beta2');
    expect(store.listKnownHosts()).toHaveLength(2);
    expect(store.removeKnownHost('[alpha.local]:22')).toBe(true);
    expect(store.listKnownHosts()).toHaveLength(1);

    // Window bounds persistence
    store.saveWindowBounds({ x: 100, y: 80, width: 1400, height: 900, maximized: false });
    const reloaded = new SessionStore(dir);
    expect(reloaded.getWindowBounds()).toEqual({
      x: 100,
      y: 80,
      width: 1400,
      height: 900,
      maximized: false,
    });

    // SSH config import deduplication
    const entries = [
      {
        name: 'web-01',
        group: 'SSH Config',
        host: '10.0.0.1',
        port: 22,
        username: 'ubuntu',
        authType: 'password' as const,
        saveSecret: false,
      },
    ];
    expect(reloaded.importSshConfigEntries(entries)).toEqual({ imported: 1, skipped: 0 });
    expect(reloaded.importSshConfigEntries(entries)).toEqual({ imported: 0, skipped: 1 });

    // Clear all sessions
    reloaded.saveSession({
      name: 'web-02',
      group: '',
      host: '10.0.0.2',
      port: 22,
      username: 'root',
      authType: 'password',
      saveSecret: false,
    });
    expect(reloaded.listSessions()).toHaveLength(2);
    expect(reloaded.clearAllSessions()).toBe(2);
    expect(reloaded.listSessions()).toHaveLength(0);
    expect(new SessionStore(dir).listSessions()).toHaveLength(0);
  });
});
