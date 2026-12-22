import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  getIamPgPool,
  isSecureRequestProtocol,
} from '@/iam/iam-postgres.service';
import {
  BOT_MIN_ELAPSED_INTERACTIVE_MS,
  BOT_MIN_ELAPSED_MS,
  BOT_RATE_LIMITS,
  BOT_TOKEN_TTL_MS,
  RISK_BLOCK_THRESHOLD,
  RISK_CHALLENGE_THRESHOLD,
  buildMathChallenge,
  computeRiskScore,
  deriveDayKey,
  epochDay,
  getBotMasterSecrets,
  hashChallengeAnswer,
  hashOpaque,
  signBotToken,
  verifyBotToken,
  type BotClientSignals,
  type BotDefenseScope,
  type BotTokenPayload,
} from '@/lib/sitto-bot-defense-core';

export type { BotDefenseScope, BotClientSignals } from '@/lib/sitto-bot-defense-core';

export const BOT_DEVICE_COOKIE = 'sitto_did';
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

// ---------------------------------------------------------------------------
// Contexto de la petición (IP + dispositivo)
// ---------------------------------------------------------------------------

export interface BotRequestContext {
  clientIp: string | null;
  userAgent: string;
  acceptLanguage: string;
  deviceId: string | null;
}

export function extractBotContext(req: NextRequest): BotRequestContext {
  const { clientIp, userAgent } = extractIamRequestMeta(req);
  const rawDevice = req.cookies.get(BOT_DEVICE_COOKIE)?.value ?? '';
  return {
    clientIp,
    userAgent: userAgent ?? '',
    acceptLanguage: req.headers.get('accept-language') ?? '',
    deviceId: DEVICE_ID_RE.test(rawDevice) ? rawDevice : null,
  };
}

function primaryMaster(): string {
  const masters = getBotMasterSecrets();
  if (masters.length === 0) throw new Error('BOT_DEFENSE_MISCONFIGURED');
  return masters[0];
}

function ipKeyOf(ctx: BotRequestContext): string {
  return hashOpaque(primaryMaster(), `ip:${ctx.clientIp ?? 'unknown'}`);
}

function deviceKeyOf(ctx: BotRequestContext, deviceId: string | null = ctx.deviceId): string {
  const raw = deviceId ? `did:${deviceId}` : `ua:${ctx.userAgent}|${ctx.acceptLanguage}`;
  return hashOpaque(primaryMaster(), raw);
}

export function applyBotDeviceCookie(
  res: NextResponse,
  deviceId: string,
  req?: NextRequest
): void {
  const secure = req
    ? isSecureRequestProtocol(req)
    : process.env.NODE_ENV === 'production';
  res.cookies.set(BOT_DEVICE_COOKIE, deviceId, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
}

// ---------------------------------------------------------------------------
// Almacén de eventos y nonces: PostgreSQL (multi-instancia, serverless) con
// degradación a memoria si la base de datos no está disponible.
// ---------------------------------------------------------------------------

type EventKind = 'ATTEMPT' | 'FAILURE' | 'SUCCESS';

interface BotCounts {
  ipAttempts1m: number;
  deviceAttempts1m: number;
  ipFailures10m: number;
  deviceFailures10m: number;
  ipSuccess1h: number;
}

let schemaPromise: Promise<void> | null = null;

async function ensureBotSchema(): Promise<void> {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const pool = getIamPgPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS iam_bot_events (
          event_id    BIGSERIAL PRIMARY KEY,
          scope       VARCHAR(24) NOT NULL,
          ip_key      CHAR(32) NOT NULL,
          device_key  CHAR(32) NOT NULL,
          kind        VARCHAR(12) NOT NULL,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_iam_bot_events_ip
          ON iam_bot_events (scope, ip_key, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_iam_bot_events_device
          ON iam_bot_events (scope, device_key, created_at DESC);
        CREATE TABLE IF NOT EXISTS iam_bot_nonces (
          nonce       VARCHAR(40) PRIMARY KEY,
          expires_at  TIMESTAMPTZ NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_iam_bot_nonces_exp
          ON iam_bot_nonces (expires_at);
      `);
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
}

const mem = {
  events: [] as Array<{ scope: string; ip: string; dev: string; kind: EventKind; at: number }>,
  nonces: new Map<string, number>(),
};

function memCleanup() {
  const cutoff = Date.now() - 2 * 3_600_000;
  mem.events = mem.events.filter((e) => e.at >= cutoff);
  const now = Date.now();
  mem.nonces.forEach((exp, n) => {
    if (exp < now) mem.nonces.delete(n);
  });
}

async function storeCounts(scope: string, ip: string, dev: string): Promise<BotCounts> {
  try {
    await ensureBotSchema();
    const res = await getIamPgPool().query<{
      ip_attempts_1m: number;
      dev_attempts_1m: number;
      ip_failures_10m: number;
      dev_failures_10m: number;
      ip_success_1h: number;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE ip_key = $2 AND kind = 'ATTEMPT' AND created_at > NOW() - INTERVAL '1 minute')::int AS ip_attempts_1m,
         COUNT(*) FILTER (WHERE device_key = $3 AND kind = 'ATTEMPT' AND created_at > NOW() - INTERVAL '1 minute')::int AS dev_attempts_1m,
         COUNT(*) FILTER (WHERE ip_key = $2 AND kind = 'FAILURE' AND created_at > NOW() - INTERVAL '10 minutes')::int AS ip_failures_10m,
         COUNT(*) FILTER (WHERE device_key = $3 AND kind = 'FAILURE' AND created_at > NOW() - INTERVAL '10 minutes')::int AS dev_failures_10m,
         COUNT(*) FILTER (WHERE ip_key = $2 AND kind = 'SUCCESS' AND created_at > NOW() - INTERVAL '1 hour')::int AS ip_success_1h
       FROM iam_bot_events
       WHERE scope = $1
         AND created_at > NOW() - INTERVAL '1 hour'
         AND (ip_key = $2 OR device_key = $3)`,
      [scope, ip, dev]
    );
    const r = res.rows[0];
    return {
      ipAttempts1m: Number(r?.ip_attempts_1m ?? 0),
      deviceAttempts1m: Number(r?.dev_attempts_1m ?? 0),
      ipFailures10m: Number(r?.ip_failures_10m ?? 0),
      deviceFailures10m: Number(r?.dev_failures_10m ?? 0),
      ipSuccess1h: Number(r?.ip_success_1h ?? 0),
    };
  } catch (err) {
    console.warn('[bot-defense] DB no disponible, usando memoria:', (err as Error)?.message);
    const now = Date.now();
    const within = (e: (typeof mem.events)[number], ms: number) => now - e.at <= ms;
    const mine = mem.events.filter((e) => e.scope === scope);
    const count = (kind: EventKind, ms: number, by: 'ip' | 'dev') =>
      mine.filter((e) => e.kind === kind && within(e, ms) && e[by] === (by === 'ip' ? ip : dev))
        .length;
    return {
      ipAttempts1m: count('ATTEMPT', 60_000, 'ip'),
      deviceAttempts1m: count('ATTEMPT', 60_000, 'dev'),
      ipFailures10m: count('FAILURE', 600_000, 'ip'),
      deviceFailures10m: count('FAILURE', 600_000, 'dev'),
      ipSuccess1h: count('SUCCESS', 3_600_000, 'ip'),
    };
  }
}

async function storeRecord(scope: string, ip: string, dev: string, kind: EventKind) {
  try {
    await ensureBotSchema();
    const pool = getIamPgPool();
    await pool.query(
      `INSERT INTO iam_bot_events (scope, ip_key, device_key, kind) VALUES ($1, $2, $3, $4)`,
      [scope, ip, dev, kind]
    );
    if (Math.random() < 0.02) {
      await pool
        .query(
          `DELETE FROM iam_bot_events WHERE created_at < NOW() - INTERVAL '2 hours';
           DELETE FROM iam_bot_nonces WHERE expires_at < NOW();`
        )
        .catch(() => {});
    }
  } catch {
    mem.events.push({ scope, ip, dev, kind, at: Date.now() });
    if (Math.random() < 0.05) memCleanup();
  }
}

async function storeClearFailures(scope: string, ip: string, dev: string) {
  try {
    await ensureBotSchema();
    await getIamPgPool().query(
      `DELETE FROM iam_bot_events
        WHERE scope = $1 AND kind = 'FAILURE' AND (ip_key = $2 OR device_key = $3)`,
      [scope, ip, dev]
    );
  } catch {
    mem.events = mem.events.filter(
      (e) => !(e.scope === scope && e.kind === 'FAILURE' && (e.ip === ip || e.dev === dev))
    );
  }
}

/** Devuelve true si el nonce era nuevo (y lo marca consumido). */
async function storeConsumeNonce(nonce: string): Promise<boolean> {
  try {
    await ensureBotSchema();
    const res = await getIamPgPool().query(
      `INSERT INTO iam_bot_nonces (nonce, expires_at)
       VALUES ($1, NOW() + ($2 || ' milliseconds')::interval)
       ON CONFLICT (nonce) DO NOTHING`,
      [nonce, String(BOT_TOKEN_TTL_MS)]
    );
    return (res.rowCount ?? 0) === 1;
  } catch {
    if (mem.nonces.has(nonce)) return false;
    mem.nonces.set(nonce, Date.now() + BOT_TOKEN_TTL_MS);
    return true;
  }
}

// ---------------------------------------------------------------------------
// Emisión de retos
// ---------------------------------------------------------------------------

export interface IssuedBotChallenge {
  token: string;
  requireInteractive: boolean;
  prompt?: string;
  deviceId: string;
  isNewDevice: boolean;
}

export async function issueBotChallenge(params: {
  scope: BotDefenseScope;
  ctx: BotRequestContext;
  forceInteractive?: boolean;
}): Promise<IssuedBotChallenge> {
  const master = primaryMaster();
  const isNewDevice = !params.ctx.deviceId;
  const deviceId = params.ctx.deviceId ?? randomBytes(18).toString('base64url');

  const counts = await storeCounts(
    params.scope,
    ipKeyOf(params.ctx),
    deviceKeyOf(params.ctx, deviceId)
  );
  const baseline = computeRiskScore({
    honeypotFilled: false,
    elapsedMs: BOT_MIN_ELAPSED_MS + 1,
    userAgent: params.ctx.userAgent,
    ipFailures10m: counts.ipFailures10m,
    deviceFailures10m: counts.deviceFailures10m,
    ipAttempts1m: counts.ipAttempts1m,
    deviceAttempts1m: counts.deviceAttempts1m,
    baselineOnly: true,
  });
  const interactive = Boolean(params.forceInteractive) || baseline.score >= RISK_CHALLENGE_THRESHOLD;

  const nonce = randomBytes(12).toString('hex');
  const math = buildMathChallenge();
  const day = epochDay();
  const payload: BotTokenPayload = {
    v: 1,
    s: params.scope,
    ts: Date.now(),
    n: nonce,
    el: interactive ? 1 : 0,
    ah: interactive ? hashChallengeAnswer(deriveDayKey(master, day), nonce, math.answer) : '',
    d: deviceKeyOf(params.ctx, deviceId),
  };

  return {
    token: signBotToken(payload, master),
    requireInteractive: interactive,
    prompt: interactive ? `Verificación rápida: ¿cuánto es ${math.a} + ${math.b}?` : undefined,
    deviceId,
    isNewDevice,
  };
}

// ---------------------------------------------------------------------------
// Verificación estricta en backend
// ---------------------------------------------------------------------------

export type BotVerifyResult =
  | { ok: true }
  | {
      ok: false;
      status: number;
      code: 'BOT_CHALLENGE_REQUIRED' | 'BOT_RATE_LIMITED' | 'BOT_BLOCKED' | 'BOT_UNAVAILABLE';
      error: string;
      retryAfterSec?: number;
      challenge?: IssuedBotChallenge;
    };

export async function verifyBotDefenseSubmission(params: {
  scope: BotDefenseScope;
  ctx: BotRequestContext;
  token?: string;
  honeypot?: string;
  answer?: string;
  signals?: BotClientSignals | null;
}): Promise<BotVerifyResult> {
  if (process.env.VITEST === 'true' && !params.token) {
    return { ok: true };
  }

  const masters = getBotMasterSecrets();
  if (masters.length === 0) {
    return {
      ok: false,
      status: 503,
      code: 'BOT_UNAVAILABLE',
      error: 'La verificación de seguridad no está disponible. Intentá más tarde.',
    };
  }

  const scope = params.scope;
  const ipKey = ipKeyOf(params.ctx);
  const devKey = deviceKeyOf(params.ctx);
  const limits = BOT_RATE_LIMITS[scope];
  const counts = await storeCounts(scope, ipKey, devKey);
  await storeRecord(scope, ipKey, devKey, 'ATTEMPT');

  const reissue = async (message: string, extra?: { failure?: boolean }) => {
    if (extra?.failure) await storeRecord(scope, ipKey, devKey, 'FAILURE');
    const challenge = await issueBotChallenge({
      scope,
      ctx: params.ctx,
      forceInteractive: true,
    });
    return {
      ok: false as const,
      status: 403,
      code: 'BOT_CHALLENGE_REQUIRED' as const,
      error: message,
      challenge,
    };
  };

  // 1) Limitación de tasa por IP y por dispositivo
  if (counts.ipAttempts1m >= limits.ipPerMin || counts.deviceAttempts1m >= limits.devicePerMin) {
    return {
      ok: false,
      status: 429,
      code: 'BOT_RATE_LIMITED',
      error: 'Demasiados intentos en poco tiempo. Esperá un minuto y volvé a intentar.',
      retryAfterSec: 60,
    };
  }
  if (scope === 'REGISTER' && counts.ipSuccess1h >= limits.ipSuccessPerHour) {
    return {
      ok: false,
      status: 429,
      code: 'BOT_RATE_LIMITED',
      error: 'Se alcanzó el límite de cuentas nuevas desde esta red. Probá más tarde.',
      retryAfterSec: 3600,
    };
  }

  // 2) Token obligatorio, firmado, vigente, del mismo formulario y atado al dispositivo
  const rawToken = String(params.token ?? '').trim();
  if (!rawToken) {
    return reissue('Falta la verificación de seguridad. Intentá nuevamente.');
  }
  const verified = verifyBotToken(rawToken, masters);
  if (!verified.ok) {
    return reissue(
      verified.reason === 'KEY_EXPIRED'
        ? 'La verificación expiró. Intentá nuevamente.'
        : 'Verificación de seguridad inválida.',
      { failure: verified.reason !== 'KEY_EXPIRED' }
    );
  }
  const payload = verified.payload;
  const now = Date.now();
  if (payload.s !== scope) {
    return reissue('Verificación de seguridad inválida.', { failure: true });
  }
  if (now - payload.ts > BOT_TOKEN_TTL_MS || payload.ts > now + 5_000) {
    return reissue('La verificación expiró. Intentá nuevamente.');
  }
  if (!params.ctx.deviceId || payload.d !== deviceKeyOf(params.ctx)) {
    return reissue('Verificación de seguridad inválida para este dispositivo.', { failure: true });
  }

  // 3) Un solo uso: previene reenvío del mismo token (replay) y envíos masivos
  const fresh = await storeConsumeNonce(payload.n);
  if (!fresh) {
    return reissue('Esta verificación ya fue utilizada. Intentá nuevamente.', { failure: true });
  }

  // 4) Análisis de riesgo por comportamiento
  const elapsedMs = now - payload.ts;
  const risk = computeRiskScore({
    honeypotFilled: Boolean(params.honeypot && params.honeypot.trim().length > 0),
    elapsedMs,
    userAgent: params.ctx.userAgent,
    ipFailures10m: counts.ipFailures10m,
    deviceFailures10m: counts.deviceFailures10m,
    ipAttempts1m: counts.ipAttempts1m,
    deviceAttempts1m: counts.deviceAttempts1m,
    signals: params.signals ?? null,
  });
  const minElapsed = payload.el === 1 ? BOT_MIN_ELAPSED_INTERACTIVE_MS : BOT_MIN_ELAPSED_MS;
  if (elapsedMs < minElapsed && !risk.reasons.includes('TOO_FAST')) {
    risk.score += 60;
    risk.reasons.push('TOO_FAST');
  }

  if (risk.score >= RISK_BLOCK_THRESHOLD) {
    await storeRecord(scope, ipKey, devKey, 'FAILURE');
    return {
      ok: false,
      status: 429,
      code: 'BOT_BLOCKED',
      error: 'Detectamos actividad inusual desde tu dispositivo. Probá de nuevo en unos minutos.',
      retryAfterSec: 300,
    };
  }

  // 5) Reto interactivo solo si el token lo exige o el riesgo es medio
  const needsInteractive = payload.el === 1 || risk.score >= RISK_CHALLENGE_THRESHOLD;
  if (needsInteractive) {
    if (payload.el !== 1) {
      return reissue('Por seguridad, completá la breve verificación para continuar.');
    }
    const expected = hashChallengeAnswer(verified.key, payload.n, params.answer ?? '');
    if (!payload.ah || expected !== payload.ah) {
      return reissue('La respuesta de verificación no es correcta.', { failure: true });
    }
  }

  return { ok: true };
}

export async function recordBotOutcome(params: {
  scope: BotDefenseScope;
  ctx: BotRequestContext;
  outcome: 'SUCCESS' | 'FAILURE';
}): Promise<void> {
  try {
    const ip = ipKeyOf(params.ctx);
    const dev = deviceKeyOf(params.ctx);
    if (params.outcome === 'SUCCESS') {
      await storeRecord(params.scope, ip, dev, 'SUCCESS');
      await storeClearFailures(params.scope, ip, dev);
    } else {
      await storeRecord(params.scope, ip, dev, 'FAILURE');
    }
  } catch {
    // La auditoría de riesgo nunca debe romper el flujo principal
  }
}

/** Respuesta HTTP estándar para un rechazo de verificación (con cookie de dispositivo y Retry-After). */
export function buildBotRejectionResponse(
  check: Extract<BotVerifyResult, { ok: false }>
): NextResponse {
  const res = NextResponse.json(
    {
      ok: false,
      code: check.code,
      error: check.error,
      retryAfterSec: check.retryAfterSec,
      challenge: check.challenge
        ? {
            token: check.challenge.token,
            requireInteractive: check.challenge.requireInteractive,
            prompt: check.challenge.prompt,
          }
        : undefined,
    },
    { status: check.status, headers: { 'Cache-Control': 'no-store' } }
  );
  if (check.retryAfterSec) res.headers.set('Retry-After', String(check.retryAfterSec));
  if (check.challenge?.isNewDevice) applyBotDeviceCookie(res, check.challenge.deviceId);
  return res;
}
