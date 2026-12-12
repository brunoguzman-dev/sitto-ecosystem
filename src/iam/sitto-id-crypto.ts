// ============================================================================
// SITTO ID — CIFRADO AES-256-GCM PARA SECRETOS TOTP, KYC Y CÓDIGOS DE RESPALDO
// Cumple SEC-10 (fail-fast en producción si falta clave) y SEC-11 (IV 96-bit).
// ============================================================================

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import { sha256Hex } from '@/iam/crypto';

const DEV_FALLBACK_KEY = 'sitto-dev-pii-encryption-key-not-for-prod-32b';

const FORBIDDEN_PROD_PLACEHOLDERS = new Set([
  DEV_FALLBACK_KEY,
  'changeme',
  'secret',
  'dev-secret',
  'test-secret',
]);

export function resolveSittoIdEncryptionKey(): Buffer {
  const raw = (process.env.SITTO_PII_ENCRYPTION_KEY ?? '').trim();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    if (!raw || raw.length < 32 || FORBIDDEN_PROD_PLACEHOLDERS.has(raw)) {
      throw new Error(
        '[SEC-10] SITTO_PII_ENCRYPTION_KEY obligatoria en producción (mínimo 32 caracteres).'
      );
    }
    return createHash('sha256').update(raw, 'utf8').digest();
  }

  const effective = raw && raw.length >= 16 ? raw : DEV_FALLBACK_KEY;
  return createHash('sha256').update(effective, 'utf8').digest();
}

export function encryptSittoIdSecret(plaintext: string): string {
  const key = resolveSittoIdEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSittoIdSecret(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Formato de secreto cifrado Sitto ID inválido.');
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const encrypted = Buffer.from(dataHex, 'hex');
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error('Metadatos de autenticación AES-GCM inválidos.');
  }

  const key = resolveSittoIdEncryptionKey();
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export async function generateRecoveryCodes(count = 10): Promise<{
  plainCodes: string[];
  hashes: string[];
}> {
  const plainCodes: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const rnd = randomBytes(8);
    let code = '';
    for (let j = 0; j < 8; j += 1) {
      if (j === 4) code += '-';
      code += RECOVERY_ALPHABET[rnd[j] % RECOVERY_ALPHABET.length];
    }
    plainCodes.push(code);
    hashes.push(await sha256Hex(code));
  }
  return { plainCodes, hashes };
}
