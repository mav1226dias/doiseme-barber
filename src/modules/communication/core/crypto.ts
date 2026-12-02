import crypto from 'crypto';
import { CommDomainError } from '../types.js';
import {
  cleanEnvValue,
  isStrictStagingOrProductionRuntime,
  validateCommEncryptionKey
} from '../../../config/envConfig.js';

const ENCRYPTION_VERSION = 'v1';

let devFallbackKey: Buffer | null = null;

function resolveEncryptionKey(): Buffer {
  const validation = validateCommEncryptionKey(process.env);
  if (!validation.valid) {
    throw new CommDomainError(
      503,
      validation.code || 'COMM_ENCRYPTION_KEY_MISSING',
      validation.message ||
        'A variável de ambiente COMM_ENCRYPTION_KEY é obrigatória em staging/produção para proteger credenciais de canais.'
    );
  }

  const raw = cleanEnvValue(process.env.COMM_ENCRYPTION_KEY);
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }

  if (isStrictStagingOrProductionRuntime(process.env)) {
    throw new CommDomainError(
      503,
      'COMM_ENCRYPTION_KEY_MISSING',
      'A variável de ambiente COMM_ENCRYPTION_KEY é obrigatória em staging/produção para proteger credenciais de canais.'
    );
  }

  if (!devFallbackKey) {
    devFallbackKey = crypto.randomBytes(32);
  }
  return devFallbackKey;
}

export function isEncryptionKeyConfigured(): boolean {
  const validation = validateCommEncryptionKey(process.env);
  return validation.valid && validation.configured;
}

export function encryptChannelSecret(plaintext: string): string {
  const key = resolveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${ENCRYPTION_VERSION}:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptChannelSecret(ciphertext: string): string {
  const parts = String(ciphertext || '').split(':');
  if (parts.length !== 4 || parts[0] !== ENCRYPTION_VERSION) {
    throw new CommDomainError(500, 'COMM_SECRET_CORRUPTED', 'Formato de credencial criptografada inválido.');
  }
  const key = resolveEncryptionKey();
  const iv = Buffer.from(parts[1], 'base64');
  const authTag = Buffer.from(parts[2], 'base64');
  const encrypted = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

export function hashWebhookSecret(rawSecret: string): string {
  return crypto.createHash('sha256').update(String(rawSecret || ''), 'utf8').digest('hex');
}

export function verifyWebhookSecretHash(rawSecret: string, expectedHash: string | null | undefined): boolean {
  if (!rawSecret || !expectedHash) return false;
  const computed = Buffer.from(hashWebhookSecret(rawSecret), 'utf8');
  const expected = Buffer.from(String(expectedHash), 'utf8');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}
