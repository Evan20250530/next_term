import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSshConfig } from '../../src/main/ssh-config-parser';

describe('ssh-config-parser', () => {
  it('parses Host blocks, global defaults, identity files, and ProxyJump chains', () => {
    const sample = `
# Global defaults
Host *
  User defaultops
  ServerAliveInterval 30

Host bastion
  HostName 203.0.113.10
  Port 2222
  User jumpuser
  IdentityFile ~/.ssh/id_bastion

Host prod-api prod-worker
  HostName 10.0.10.25 # internal IP
  Port=2200
  User deploy
  IdentityFile "~/.ssh/id_ed25519"
  ProxyJump bastion, relay@10.0.1.2:2223

Host *.wild.internal
  HostName ignored.local

Host simple-box
  HostName 192.168.1.50
`;

    const entries = parseSshConfig(sample, 'fallback');
    expect(entries).toHaveLength(4);

    const bastion = entries.find((e) => e.name === 'bastion')!;
    expect(bastion.host).toBe('203.0.113.10');
    expect(bastion.port).toBe(2222);
    expect(bastion.username).toBe('jumpuser');
    expect(bastion.authType).toBe('privateKey');
    expect(bastion.privateKeyPath).toBe(path.join(os.homedir(), '.ssh', 'id_bastion'));

    const prodApi = entries.find((e) => e.name === 'prod-api')!;
    expect(prodApi.host).toBe('10.0.10.25');
    expect(prodApi.port).toBe(2200);
    expect(prodApi.username).toBe('deploy');
    expect(prodApi.jumpHosts).toHaveLength(2);
    expect(prodApi.jumpHosts![0]).toMatchObject({
      label: 'bastion',
      host: '203.0.113.10',
      port: 2222,
      username: 'jumpuser',
      authType: 'privateKey',
    });
    expect(prodApi.jumpHosts![1]).toMatchObject({
      host: '10.0.1.2',
      port: 2223,
      username: 'relay',
      authType: 'password',
    });

    const simple = entries.find((e) => e.name === 'simple-box')!;
    expect(simple.host).toBe('192.168.1.50');
    expect(simple.port).toBe(22);
    expect(simple.username).toBe('defaultops');
    expect(simple.authType).toBe('password');
  });
});
