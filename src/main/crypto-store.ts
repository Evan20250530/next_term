import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export class CryptoStore {
  private readonly keyPath: string;
  private cachedFallbackKey: Buffer | null = null;
  private readonly safeStorage?: SafeStorageLike;

  constructor(dataDir: string, safeStorage?: SafeStorageLike) {
    this.keyPath = path.join(dataDir, '.master.key');
    this.safeStorage = safeStorage;
  }

  private canUseSafeStorage(): boolean {
    try {
      return Boolean(this.safeStorage && this.safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  private getFallbackKey(): Buffer {
    if (this.cachedFallbackKey) return this.cachedFallbackKey;
    const dir = path.dirname(this.keyPath);
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(this.keyPath)) {
      const hex = fs.readFileSync(this.keyPath, 'utf8').trim();
      const buf = Buffer.from(hex, 'hex');
      if (buf.length === 32) {
        this.cachedFallbackKey = buf;
        return buf;
      }
    }
    const key = crypto.randomBytes(32);
    fs.writeFileSync(this.keyPath, key.toString('hex'), { mode: 0o600 });
    this.cachedFallbackKey = key;
    return key;
  }

  encrypt(plainText: string): string {
    if (!plainText) return '';
    if (this.canUseSafeStorage()) {
      const encrypted = this.safeStorage!.encryptString(plainText);
      return `dpapi:${encrypted.toString('base64')}`;
    }
    const key = this.getFallbackKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `aesgcm:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
  }

  decrypt(cipherText: string): string | null {
    if (!cipherText) return null;
    try {
      if (cipherText.startsWith('dpapi:')) {
        if (!this.canUseSafeStorage()) return null;
        const raw = Buffer.from(cipherText.slice('dpapi:'.length), 'base64');
        return this.safeStorage!.decryptString(raw);
      }
      if (cipherText.startsWith('aesgcm:')) {
        const parts = cipherText.split(':');
        if (parts.length !== 4) return null;
        const iv = Buffer.from(parts[1], 'base64');
        const tag = Buffer.from(parts[2], 'base64');
        const enc = Buffer.from(parts[3], 'base64');
        const key = this.getFallbackKey();
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
        return dec.toString('utf8');
      }
      return null;
    } catch {
      return null;
    }
  }
}
