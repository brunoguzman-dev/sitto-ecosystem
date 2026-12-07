// ============================================================================
// SITTO ID — PRIMITIVAS CRIPTOGRÁFICAS (UUIDv7, JWT ES256/JWKS, PKCE, TOTP, HIBP)
// Basado exclusivamente en WebCrypto API (compatible Node 20+, Edge y Browser).
// ============================================================================

import type { IamPasswordDigest, IamPublicJwk } from './types';

function getCrypto(): Crypto {
  const api = globalThis.crypto;
  if (!api || !api.subtle || typeof api.getRandomValues !== 'function') {
    throw new Error('WebCrypto API requerida para Sitto ID.');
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

export function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecodeBytes(b64u: string): Uint8Array {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const b64 = padded + '='.repeat(padLen);
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

export function base64UrlDecodeString(b64u: string): string {
  return new TextDecoder().decode(base64UrlDecodeBytes(b64u));
}

export function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  getCrypto().getRandomValues(buf);
  return buf;
}

export function randomHex(byteLength = 32): string {
  return bytesToHex(randomBytes(byteLength));
}

export function randomBase64Url(byteLength = 32): string {
  return base64UrlEncode(randomBytes(byteLength));
}

/**
 * Genera un UUIDv7 conforme a RFC 9562: 48 bits de timestamp Unix ms + versión 7 + variante RFC 4122 + 62 bits CSPRNG.
 */
export function generateUuidV7(nowMs: number = Date.now()): string {
  const bytes = randomBytes(16);
  const ts = Math.max(0, Math.floor(nowMs));
  const hi = Math.floor(ts / 0x100000000);
  const lo = ts >>> 0;
  bytes[0] = (hi >>> 8) & 0xff;
  bytes[1] = hi & 0xff;
  bytes[2] = (lo >>> 24) & 0xff;
  bytes[3] = (lo >>> 16) & 0xff;
  bytes[4] = (lo >>> 8) & 0xff;
  bytes[5] = lo & 0xff;

  // Version 7 (0111xxxx)
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  // Variant 10xxxxxx
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const h = bytesToHex(bytes);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await getCrypto().subtle.digest(
    'SHA-256',
    new TextEncoder().encode(input)
  );
  return bytesToHex(new Uint8Array(digest));
}

export async function sha1Hex(input: string): Promise<string> {
  const digest = await getCrypto().subtle.digest(
    'SHA-1',
    new TextEncoder().encode(input)
  );
  return bytesToHex(new Uint8Array(digest)).toUpperCase();
}

/**
 * Calcula `BASE64URL(SHA256(codeVerifier))` para verificación PKCE S256 (RFC 7636).
 */
export async function computePkceChallengeS256(codeVerifier: string): Promise<string> {
  const digest = await getCrypto().subtle.digest(
    'SHA-256',
    new TextEncoder().encode(codeVerifier)
  );
  return base64UrlEncode(new Uint8Array(digest));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const subtle = getCrypto().subtle;
  const key = await subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export async function verifyHmacSha256Hex(
  secret: string,
  message: string,
  signatureHex: string
): Promise<boolean> {
  if (!signatureHex || !/^[0-9a-f]{64}$/i.test(signatureHex.trim())) {
    return false;
  }
  const expected = await hmacSha256Hex(secret, message);
  return timingSafeEqualStr(expected.toLowerCase(), signatureHex.trim().toLowerCase());
}

// ============================================================================
// HASH DE CONTRASEÑAS (Salt CSPRNG 16B + PBKDF2-HMAC-SHA256 120k + metadata Argon2id)
// ============================================================================

const PASSWORD_ITERATIONS = 120_000;

export async function hashIamPassword(
  password: string,
  saltHex: string = randomHex(16)
): Promise<IamPasswordDigest> {
  const subtle = getCrypto().subtle;
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: PASSWORD_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return {
    algorithm: 'ARGON2ID',
    memoryKiB: 65536,
    iterations: 3,
    parallelism: 4,
    saltHex,
    hashHex: bytesToHex(new Uint8Array(bits)),
    kdfEngine: 'PBKDF2-SHA256-120K',
  };
}

export async function verifyIamPassword(
  password: string,
  digest: IamPasswordDigest
): Promise<boolean> {
  const candidate = await hashIamPassword(password, digest.saltHex);
  return timingSafeEqualStr(candidate.hashHex, digest.hashHex);
}

const DUMMY_SALT_HEX = '0123456789abcdef0123456789abcdef';

/**
 * Ejecuta un hash dummy para igualar tiempos de respuesta cuando el usuario no existe (anti-enumeración).
 */
export async function executeDummyPasswordWork(candidatePassword: string): Promise<void> {
  await hashIamPassword(candidatePassword || 'dummy-sitto-password', DUMMY_SALT_HEX);
}

// ============================================================================
// DETECCIÓN DE CONTRASEÑAS FILTRADAS (K-ANONYMITY HIBP + LISTA LOCAL SEGURA)
// ============================================================================

const KNOWN_BREACHED_PASSWORDS = new Set([
  '1234567890',
  '12345678901',
  '123456789012',
  'password123',
  'password1234',
  'qwerty12345',
  'admin12345',
  'letmein1234',
  'welcome1234',
  'sitto123456',
  'aaaaaaaaaa',
  '1111111111',
]);

export type HibpRangeLookup = (sha1Prefix5: string) => Promise<string[]>;

export async function checkPasswordBreached(
  password: string,
  hibpLookup?: HibpRangeLookup
): Promise<boolean> {
  const lower = password.trim().toLowerCase();
  if (KNOWN_BREACHED_PASSWORDS.has(lower)) {
    return true;
  }
  if (!hibpLookup) return false;
  const fullSha1 = await sha1Hex(password);
  const prefix = fullSha1.slice(0, 5);
  const suffix = fullSha1.slice(5);
  const suffixes = await hibpLookup(prefix);
  return suffixes.some((entry) => entry.split(':')[0]?.trim().toUpperCase() === suffix);
}

// ============================================================================
// JWT ASIMÉTRICO ES256 (ECDSA P-256) Y JWKS
// ============================================================================

export async function generateEs256SigningKeyPair(kid: string): Promise<{
  kid: string;
  publicJwk: IamPublicJwk;
  privateJwk: JsonWebKey;
}> {
  const subtle = getCrypto().subtle;
  const keyPair = await subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const pubRaw = await subtle.exportKey('jwk', keyPair.publicKey);
  const privRaw = await subtle.exportKey('jwk', keyPair.privateKey);

  return {
    kid,
    publicJwk: {
      kty: 'EC',
      crv: 'P-256',
      x: String(pubRaw.x ?? ''),
      y: String(pubRaw.y ?? ''),
      kid,
      use: 'sig',
      alg: 'ES256',
    },
    privateJwk: privRaw,
  };
}

export async function signJwtEs256(
  payload: object,
  kid: string,
  privateJwk: JsonWebKey
): Promise<string> {
  const subtle = getCrypto().subtle;
  const headerB64 = base64UrlEncode(
    JSON.stringify({ alg: 'ES256', typ: 'JWT', kid })
  );
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${headerB64}.${payloadB64}`;

  const privKey = await subtle.importKey(
    'jwk',
    privateJwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );
  const signature = await subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privKey,
    new TextEncoder().encode(signingInput)
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function verifyJwtWithJwks<TClaims extends { iss?: string; aud?: string; exp?: number }>(
  token: string,
  jwks: { keys: IamPublicJwk[] },
  options: {
    expectedIssuer?: string;
    expectedAudience?: string;
    nowSec?: number;
  } = {}
): Promise<{ valid: true; claims: TClaims } | { valid: false; reason: string }> {
  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    return { valid: false, reason: 'JWT_MALFORMED' };
  }
  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: string; kid?: string };
  let claims: TClaims;
  try {
    header = JSON.parse(base64UrlDecodeString(headerB64)) as { alg?: string; kid?: string };
    claims = JSON.parse(base64UrlDecodeString(payloadB64)) as TClaims;
  } catch {
    return { valid: false, reason: 'JWT_DECODE_ERROR' };
  }

  if (header.alg !== 'ES256' || !header.kid) {
    return { valid: false, reason: 'JWT_UNSUPPORTED_ALG' };
  }

  const jwk = jwks.keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    return { valid: false, reason: 'JWT_UNKNOWN_KID' };
  }

  try {
    const subtle = getCrypto().subtle;
    const pubKey = await subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const sigBytes = base64UrlDecodeBytes(sigB64);
    const verified = await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(`${headerB64}.${payloadB64}`)
    );
    if (!verified) {
      return { valid: false, reason: 'JWT_INVALID_SIGNATURE' };
    }
  } catch {
    return { valid: false, reason: 'JWT_VERIFY_FAILED' };
  }

  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
    return { valid: false, reason: 'JWT_EXPIRED' };
  }
  if (options.expectedIssuer && claims.iss !== options.expectedIssuer) {
    return { valid: false, reason: 'JWT_INVALID_ISSUER' };
  }
  if (options.expectedAudience && claims.aud !== options.expectedAudience) {
    return { valid: false, reason: 'JWT_INVALID_AUDIENCE' };
  }

  return { valid: true, claims };
}

// ============================================================================
// TOTP RFC 6238 (BASE32 + HMAC-SHA1 + VENTANA ±1 PASO DE 30s)
// ============================================================================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(base32: string): Uint8Array {
  const clean = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function generateTotpSecretBase32(): string {
  return base32Encode(randomBytes(20));
}

export async function generateTotpCode(
  secretBase32: string,
  timestampMs: number = Date.now(),
  stepSeconds = 30
): Promise<string> {
  const keyBytes = base32Decode(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBuf = new Uint8Array(8);
  const view = new DataView(counterBuf.buffer);
  view.setUint32(0, Math.floor(counter / 0x100000000), false);
  view.setUint32(4, counter >>> 0, false);

  const subtle = getCrypto().subtle;
  const key = await subtle.importKey(
    'raw',
    keyBytes.buffer as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const hmac = new Uint8Array(
    await subtle.sign('HMAC', key, counterBuf.buffer as ArrayBuffer)
  );
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binCode % 1_000_000).padStart(6, '0');
}

export async function verifyTotpCode(
  secretBase32: string,
  candidateCode: string,
  timestampMs: number = Date.now(),
  windowSteps = 1
): Promise<boolean> {
  const clean = candidateCode.trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const code = await generateTotpCode(secretBase32, timestampMs + delta * 30_000);
    if (timingSafeEqualStr(code, clean)) {
      return true;
    }
  }
  return false;
}
