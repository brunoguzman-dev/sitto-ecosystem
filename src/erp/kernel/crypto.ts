// ============================================================================
// SITTO ERP KERNEL — MOTOR CRIPTOGRÁFICO DE PRODUCCIÓN (WebCrypto / Node 24)
// PBKDF2-HMAC-SHA256 con salt CSPRNG, comparación en tiempo constante y SHA-256.
// ============================================================================

const PBKDF2_DEFAULT_ITERATIONS = 120_000;
const DERIVED_KEY_BITS = 256;

function getCryptoApi(): Crypto {
  const api = globalThis.crypto;
  if (!api || !api.subtle || typeof api.getRandomValues !== 'function') {
    throw new Error(
      'WebCrypto API no disponible en este runtime. Se requiere entorno seguro con crypto.subtle.'
    );
  }
  return api;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    throw new Error('Cadena hexadecimal inválida.');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Genera entropía CSPRNG en hexadecimal (16 bytes = 128 bits para salts, 32 bytes = 256 bits para tokens).
 */
export function generateSecureRandomHex(byteLength = 16): string {
  const buf = new Uint8Array(byteLength);
  getCryptoApi().getRandomValues(buf);
  return bytesToHex(buf);
}

/**
 * Genera un UUID v4 criptográficamente seguro.
 */
export function generateSecureId(prefix: string): string {
  const api = getCryptoApi();
  if (typeof api.randomUUID === 'function') {
    return `${prefix}_${api.randomUUID().replace(/-/g, '')}`;
  }
  return `${prefix}_${generateSecureRandomHex(16)}`;
}

/**
 * Digest SHA-256 real (64 caracteres hex) para Audit Ledger inmutable y huellas de integridad.
 */
export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await getCryptoApi().subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

export interface PasswordHashRecord {
  algorithm: 'PBKDF2-SHA256';
  iterations: number;
  saltHex: string;
  hashHex: string;
}

/**
 * Deriva un hash de contraseña de grado producción (PBKDF2-HMAC-SHA256, 120.000 rondas).
 */
export async function hashPasswordSecure(
  password: string,
  saltHex: string = generateSecureRandomHex(16),
  iterations: number = PBKDF2_DEFAULT_ITERATIONS
): Promise<PasswordHashRecord> {
  const subtle = getCryptoApi().subtle;
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const saltBytes = hexToBytes(saltHex);
  const derivedBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    DERIVED_KEY_BITS
  );

  return {
    algorithm: 'PBKDF2-SHA256',
    iterations,
    saltHex,
    hashHex: bytesToHex(new Uint8Array(derivedBits)),
  };
}

/**
 * Comparación en tiempo constante para evitar ataques de canal lateral (timing attacks).
 */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyPasswordSecure(
  password: string,
  record: PasswordHashRecord
): Promise<boolean> {
  const computed = await hashPasswordSecure(
    password,
    record.saltHex,
    record.iterations
  );
  return timingSafeEqualHex(computed.hashHex, record.hashHex);
}
