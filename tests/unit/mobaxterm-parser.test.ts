import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  decodeMobaBuffer,
  parseMobaXtermConfig,
  resolveMobaPath,
} from '../../src/main/mobaxterm-parser';

describe('mobaxterm-parser', () => {
  it('parses direct SSH, private keys, nested SubRep folders, multi-hop __PIPE__ gateways, and skips non-SSH', () => {
    const sample = [
      '[Bookmarks]',
      'SubRep=',
      'ImgNum=42',
      'Root Box (ops)=#109#0%192.168.1.10%22%%%-1%0%%%%%0%-1%0%%%-1%-1%0%0%%1080%%0%0%1#MobaFont%10#0# #-1',
      'RDP Win=#91#4%192.168.1.20%3389%Administrator#MobaFont%10#0# #-1',
      '',
      '[Bookmarks_1]',
      'SubRep=Production\\Database',
      'ImgNum=41',
      'Inner DB 100__PERCENT__=#109#0%10.10.20.8%2358%postgres%%-1%-1%%bastion1.corp__PIPE__bastion2.corp%22__PIPE__2222%jump1__PIPE__jump2%0%-1%0%_CurrentDrive_\\keys\\db.pem%C:\\keys\\gw1.pem__PIPE__/drives/d/keys/gw2.pem%-1%-1%0%0%%1080%%0%0%1#MobaFont%10#255# #-1',
      'Legacy Key Box=#109#0%10.10.30.9%22%ubuntu%%-1%0%%%%%0%-1%0%C:\\keys\\old.ppk%%-1%-1%0%0%%1080%%0%0%1#MobaFont%10#0# #-1',
      'AWS Bucket=#142#14%s3-bucket%443%admin#MobaFont%10#0# #-1',
    ].join('\r\n');

    const res = parseMobaXtermConfig(sample, {
      sourceFilePath: 'D:\\Portable\\MobaXterm.ini',
    });

    expect(res.ok).toBe(true);
    expect(res.skippedNonSsh).toBe(2);
    expect(res.sessions).toHaveLength(3);

    // 1. Root session with fallback username extracted from "(ops)"
    const rootBox = res.sessions[0];
    expect(rootBox.name).toBe('Root Box (ops)');
    expect(rootBox.group).toBe('');
    expect(rootBox.host).toBe('192.168.1.10');
    expect(rootBox.port).toBe(22);
    expect(rootBox.username).toBe('ops');
    expect(rootBox.authType).toBe('password');
    expect(rootBox.jumpHosts).toEqual([]);

    // 2. Multi-hop gateway with target key + per-hop gateway keys + COLORREF (255 -> #ff0000)
    const innerDb = res.sessions[1];
    expect(innerDb.name).toBe('Inner DB 100%');
    expect(innerDb.group).toBe('Production / Database');
    expect(innerDb.host).toBe('10.10.20.8');
    expect(innerDb.port).toBe(2358);
    expect(innerDb.username).toBe('postgres');
    expect(innerDb.authType).toBe('privateKey');
    expect(innerDb.privateKeyPath).toBe('D:\\keys\\db.pem');
    expect(innerDb.color).toBe('#ff0000');
    expect(innerDb.jumpHosts).toHaveLength(2);
    expect(innerDb.jumpHosts![0]).toMatchObject({
      host: 'bastion1.corp',
      port: 22,
      username: 'jump1',
      authType: 'privateKey',
      privateKeyPath: 'C:\\keys\\gw1.pem',
    });
    expect(innerDb.jumpHosts![1]).toMatchObject({
      host: 'bastion2.corp',
      port: 2222,
      username: 'jump2',
      authType: 'privateKey',
      privateKeyPath: 'D:\\keys\\gw2.pem',
    });

    // 3. .ppk warning
    const ppkBox = res.sessions[2];
    expect(ppkBox.authType).toBe('privateKey');
    expect(ppkBox.warnings?.length).toBeGreaterThan(0);
  });

  it('resolves MobaXterm portable path variables cleanly', () => {
    expect(resolveMobaPath('_CurrentDrive_\\ssh\\id.pem', 'E:\\Tools\\Moba.ini')).toBe(
      'E:\\ssh\\id.pem',
    );
    expect(resolveMobaPath('_CurrentDrive_:\\ssh\\id.pem', 'E:\\Tools\\Moba.ini')).toBe(
      'E:\\ssh\\id.pem',
    );
    expect(resolveMobaPath('_ProfileDir_\\.ssh\\id_ed25519')).toBe(
      `${os.homedir()}\\.ssh\\id_ed25519`,
    );
    expect(resolveMobaPath('/drives/c/Users/test/key.pem')).toBe('C:\\Users\\test\\key.pem');
    expect(resolveMobaPath('~/.ssh/id_rsa')).toBe(path.join(os.homedir(), '.ssh', 'id_rsa'));
  });

  it('decodes both UTF-8 (with BOM) and GB18030/GBK Chinese MobaXterm files cleanly', () => {
    const utf8Bom = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('SubRep=生产环境', 'utf8'),
    ]);
    expect(decodeMobaBuffer(utf8Bom)).toBe('SubRep=生产环境');

    // GBK bytes for "测试" = 0xB2 0xE2 0xCA 0xD4
    const gbkBuf = Buffer.concat([
      Buffer.from('SubRep=', 'ascii'),
      Buffer.from([0xb2, 0xe2, 0xca, 0xd4]),
    ]);
    expect(decodeMobaBuffer(gbkBuf)).toBe('SubRep=测试');
  });
});
