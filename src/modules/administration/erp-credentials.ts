import { hashIamPassword, verifyIamPassword } from '@/iam/crypto';
import { Mod01ApiError } from './mod01-shared';

const MIN_ERP_PASSWORD_LEN = 8;
const MAX_ERP_PASSWORD_LEN = 128;

export function validateErpAccessPassword(raw: string): string {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (clean.length < MIN_ERP_PASSWORD_LEN) {
    throw new Mod01ApiError(
      422,
      'ERP_PASSWORD_TOO_SHORT',
      `La clave de acceso ERP debe tener al menos ${MIN_ERP_PASSWORD_LEN} caracteres.`
    );
  }
  if (clean.length > MAX_ERP_PASSWORD_LEN) {
    throw new Mod01ApiError(
      422,
      'ERP_PASSWORD_TOO_LONG',
      `La clave de acceso ERP no puede superar ${MAX_ERP_PASSWORD_LEN} caracteres.`
    );
  }
  return clean;
}

export async function hashErpCompanyPassword(plain: string): Promise<{
  hashHex: string;
  saltHex: string;
}> {
  const validated = validateErpAccessPassword(plain);
  const digest = await hashIamPassword(validated);
  return {
    hashHex: digest.hashHex,
    saltHex: digest.saltHex,
  };
}

export async function verifyErpCompanyPassword(
  plain: string,
  hashHex: string | null | undefined,
  saltHex: string | null | undefined
): Promise<boolean> {
  if (!plain || !hashHex || !saltHex) return false;
  return verifyIamPassword(plain.trim(), {
    algorithm: 'ARGON2ID',
    memoryKiB: 65536,
    iterations: 3,
    parallelism: 4,
    saltHex,
    hashHex,
    kdfEngine: 'PBKDF2-SHA256-120K',
  });
}
