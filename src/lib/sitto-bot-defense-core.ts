import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';

// ============================================================================
// NÚCLEO PURO DE DEFENSA ANTI-BOT (sin I/O): tokens firmados con rotación diaria
// de claves, hash de respuesta del reto, y análisis de riesgo por comportamiento.
// ============================================================================

export type BotDefenseScope = 'LOGIN' | 'REGISTER' | 'ALLY_ONBOARDING';

/** Señales de comportamiento reportadas por el cliente (nunca son confiables solas). */
export interface BotClientSignals {
  /** Interacciones humanas (pointermove/down, keydown, touch, wheel) desde que se montó el formulario. */
  ix?: number;
  /** Milisegundos desde que se montó el formulario hasta el envío (reloj del cliente). */
  dt?: number;
}

export const BOT_TOKEN_TTL_MS = 20 * 60_000;
export const BOT_MIN_ELAPSED_MS = 1_200;
export const BOT_MIN_ELAPSED_INTERACTIVE_MS = 700;
export const RISK_CHALLENGE_THRESHOLD = 40;
export const RISK_BLOCK_THRESHOLD = 80;
const DAY_MS = 86_400_000;

export const BOT_RATE_LIMITS: Record<
  BotDefenseScope,
  { ipPerMin: number; devicePerMin: number; ipSuccessPerHour: number }
> = {
  LOGIN: { ipPerMin: 20, devicePerMin: 8, ipSuccessPerHour: 200 },
  REGISTER: { ipPerMin: 6, devicePerMin: 4, ipSuccessPerHour: 8 },
  ALLY_ONBOARDING: { ipPerMin: 10, devicePerMin: 5, ipSuccessPerHour: 40 },
};

export interface BotTokenPayload {
  v: 1;
  s: BotDefenseScope;
  ts: number;
  /** Nonce de un solo uso. */
  n: string;
  /** 1 = el token exige respuesta al reto interactivo. */
  el: 0 | 1;
  /** HMAC de la respuesta esperada (nunca la respuesta en claro). */
  ah: string;
  /** Hash del identificador de dispositivo al que está atado el token. */
  d: string;
}

export function epochDay(now = Date.now()): number {
  return Math.floor(now / DAY_MS);
}

/**
 * Claves maestras: la actual y, opcionalmente, la anterior (rotación manual sin
 * invalidar formularios abiertos). Sin configuración explícita se deriva un
 * secreto de variables de servidor ya existentes; en desarrollo hay constante.
 */
export function getBotMasterSecrets(
  env: Record<string, string | undefined> = process.env
): string[] {
  const list: string[] = [];
  const current = env.SITTO_BOT_DEFENSE_SECRET?.trim();
  const previous = env.SITTO_BOT_DEFENSE_SECRET_PREVIOUS?.trim();
  if (current) list.push(current);
  if (previous) list.push(previous);
  if (list.length > 0) return list;

  const fallbackSource =
    env.SITTO_WS_BACKCHANNEL_SECRET?.trim() ||
    env.IAM_DATABASE_URL?.trim() ||
    env.DATABASE_URL?.trim() ||
    env.WORKSPACES_DATABASE_URL?.trim();
  if (fallbackSource) {
    list.push(
      createHash('sha256').update(`sitto-bot-defense-fallback:${fallbackSource}`).digest('hex')
    );
    return list;
  }
  if (env.NODE_ENV !== 'production') {
    list.push('sitto-bot-defense-dev-only-secret');
  }
  return list;
}

/** Rotación automática: cada día UTC usa una clave derivada distinta. */
export function deriveDayKey(master: string, day: number): Buffer {
  return createHmac('sha256', master).update(`sitto-bot-defense:v2:${day}`).digest();
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

export function hashOpaque(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex').slice(0, 32);
}

export function hashChallengeAnswer(key: Buffer, nonce: string, answer: string): string {
  return createHmac('sha256', key)
    .update(`ans:${nonce}:${String(answer).trim()}`)
    .digest('base64url');
}

export function buildMathChallenge(): { a: number; b: number; answer: string } {
  const a = randomInt(2, 10);
  const b = randomInt(1, 9);
  return { a, b, answer: String(a + b) };
}

export function signBotToken(
  payload: BotTokenPayload,
  master: string,
  now = Date.now()
): string {
  const day = epochDay(now);
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', deriveDayKey(master, day))
    .update(`${day}.${b64}`)
    .digest('base64url');
  return `${day}.${b64}.${sig}`;
}

export type BotTokenVerification =
  | { ok: true; payload: BotTokenPayload; key: Buffer }
  | { ok: false; reason: 'MALFORMED' | 'BAD_SIGNATURE' | 'KEY_EXPIRED' };

export function verifyBotToken(
  token: string,
  masters: string[],
  now = Date.now()
): BotTokenVerification {
  const parts = String(token ?? '').split('.');
  if (parts.length !== 3) return { ok: false, reason: 'MALFORMED' };
  const [dayRaw, b64, sig] = parts;
  const day = Number(dayRaw);
  if (!Number.isInteger(day) || !b64 || !sig) return { ok: false, reason: 'MALFORMED' };

  const today = epochDay(now);
  if (day > today || day < today - 1) return { ok: false, reason: 'KEY_EXPIRED' };

  for (const master of masters) {
    const key = deriveDayKey(master, day);
    const expected = createHmac('sha256', key).update(`${day}.${b64}`).digest('base64url');
    if (!safeEqual(sig, expected)) continue;
    try {
      const payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as BotTokenPayload;
      if (payload?.v !== 1 || typeof payload.n !== 'string') {
        return { ok: false, reason: 'MALFORMED' };
      }
      return { ok: true, payload, key };
    } catch {
      return { ok: false, reason: 'MALFORMED' };
    }
  }
  return { ok: false, reason: 'BAD_SIGNATURE' };
}

export function isLikelyAutomatedUserAgent(userAgent: string): boolean {
  const ua = String(userAgent ?? '').trim();
  if (ua.length < 12) return true;
  return /bot|crawl|spider|curl\/|wget|python-requests|python-urllib|aiohttp|httpclient|okhttp|go-http-client|node-fetch|axios|undici|headless|phantomjs|selenium|puppeteer|playwright/i.test(
    ua
  );
}

export interface BotRiskInput {
  honeypotFilled: boolean;
  elapsedMs: number;
  userAgent: string;
  ipFailures10m: number;
  deviceFailures10m: number;
  ipAttempts1m: number;
  deviceAttempts1m: number;
  signals?: BotClientSignals | null;
  /** Al emitir el reto todavía no hay envío: omite honeypot, tiempos y señales. */
  baselineOnly?: boolean;
}

export interface BotRiskResult {
  score: number;
  reasons: string[];
}

export function computeRiskScore(input: BotRiskInput): BotRiskResult {
  let score = 0;
  const reasons: string[] = [];
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(reason);
  };

  if (isLikelyAutomatedUserAgent(input.userAgent)) add(50, 'UA_AUTOMATED');

  const failurePoints = Math.min(60, input.ipFailures10m * 6 + input.deviceFailures10m * 6);
  if (failurePoints > 0) add(failurePoints, 'RECENT_FAILURES');

  if (input.ipAttempts1m >= 10 || input.deviceAttempts1m >= 5) add(60, 'BURST_HIGH');
  else if (input.ipAttempts1m >= 6 || input.deviceAttempts1m >= 3) add(25, 'BURST_MEDIUM');

  if (!input.baselineOnly) {
    if (input.honeypotFilled) add(70, 'HONEYPOT');
    if (input.elapsedMs < BOT_MIN_ELAPSED_INTERACTIVE_MS) add(60, 'TOO_FAST');

    const s = input.signals;
    if (!s || typeof s.ix !== 'number' || typeof s.dt !== 'number') {
      add(40, 'NO_CLIENT_SIGNALS');
    } else {
      if (s.ix <= 0) add(35, 'NO_HUMAN_INTERACTION');
      // El reloj del cliente no puede ir por delante del servidor (más allá de la tolerancia).
      if (s.dt > input.elapsedMs + 5_000) add(30, 'CLOCK_INCONSISTENT');
    }
  }

  return { score, reasons };
}
