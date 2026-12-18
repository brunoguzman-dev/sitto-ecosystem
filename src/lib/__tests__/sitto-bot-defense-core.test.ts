import { describe, expect, it } from 'vitest';
import {
  BOT_RATE_LIMITS,
  RISK_BLOCK_THRESHOLD,
  RISK_CHALLENGE_THRESHOLD,
  computeRiskScore,
  deriveDayKey,
  epochDay,
  getBotMasterSecrets,
  hashChallengeAnswer,
  isLikelyAutomatedUserAgent,
  signBotToken,
  verifyBotToken,
  type BotTokenPayload,
} from '@/lib/sitto-bot-defense-core';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 18, 15, 0, 0);
const HUMAN_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

function makePayload(partial: Partial<BotTokenPayload> = {}): BotTokenPayload {
  return {
    v: 1,
    s: 'LOGIN',
    ts: NOW,
    n: 'abc123nonce',
    el: 0,
    ah: '',
    d: 'device-hash',
    ...partial,
  };
}

const cleanHuman = {
  honeypotFilled: false,
  elapsedMs: 6_000,
  userAgent: HUMAN_UA,
  ipFailures10m: 0,
  deviceFailures10m: 0,
  ipAttempts1m: 0,
  deviceAttempts1m: 0,
  signals: { ix: 42, dt: 6_100 },
};

describe('Defensa anti-bot — tokens firmados y rotación de claves', () => {
  it('firma y verifica un token; la respuesta del reto nunca viaja en claro', () => {
    const key = deriveDayKey('master-a', epochDay(NOW));
    const ah = hashChallengeAnswer(key, 'abc123nonce', '7');
    const token = signBotToken(makePayload({ el: 1, ah }), 'master-a', NOW);

    const res = verifyBotToken(token, ['master-a'], NOW + 5_000);
    expect(res.ok).toBe(true);

    const b64 = token.split('.')[1];
    const decoded = Buffer.from(b64, 'base64url').toString('utf8');
    expect(decoded).not.toContain('"ans"');
    expect(decoded).not.toContain('"answer"');
    expect(ah).not.toBe('7');
    expect(ah.length).toBeGreaterThan(20);
  });

  it('rechaza tokens manipulados', () => {
    const token = signBotToken(makePayload(), 'master-a', NOW);
    const [day, b64, sig] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...makePayload(), el: 0, s: 'REGISTER' }),
      'utf8'
    ).toString('base64url');
    expect(verifyBotToken(`${day}.${forged}.${sig}`, ['master-a'], NOW)).toMatchObject({
      ok: false,
      reason: 'BAD_SIGNATURE',
    });
    expect(verifyBotToken(`${day}.${b64}.${sig}x`, ['master-a'], NOW)).toMatchObject({
      ok: false,
      reason: 'BAD_SIGNATURE',
    });
    expect(verifyBotToken('basura', ['master-a'], NOW)).toMatchObject({
      ok: false,
      reason: 'MALFORMED',
    });
  });

  it('rota la clave cada día: acepta hoy y ayer, rechaza más antiguos', () => {
    const issuedToday = signBotToken(makePayload(), 'master-a', NOW);
    expect(verifyBotToken(issuedToday, ['master-a'], NOW + DAY).ok).toBe(true);
    expect(verifyBotToken(issuedToday, ['master-a'], NOW + 2 * DAY)).toMatchObject({
      ok: false,
      reason: 'KEY_EXPIRED',
    });
    const dayKeyToday = deriveDayKey('master-a', epochDay(NOW));
    const dayKeyTomorrow = deriveDayKey('master-a', epochDay(NOW) + 1);
    expect(dayKeyToday.equals(dayKeyTomorrow)).toBe(false);
  });

  it('rotación manual: un token firmado con la clave previa sigue siendo válido solo si está configurada', () => {
    const oldToken = signBotToken(makePayload(), 'master-old', NOW);
    expect(verifyBotToken(oldToken, ['master-new', 'master-old'], NOW).ok).toBe(true);
    expect(verifyBotToken(oldToken, ['master-new'], NOW)).toMatchObject({
      ok: false,
      reason: 'BAD_SIGNATURE',
    });
  });

  it('el hash de respuesta está atado al nonce y a la clave del día', () => {
    const k = deriveDayKey('master-a', 100);
    const a = hashChallengeAnswer(k, 'n1', '9');
    expect(hashChallengeAnswer(k, 'n1', ' 9 ')).toBe(a);
    expect(hashChallengeAnswer(k, 'n1', '8')).not.toBe(a);
    expect(hashChallengeAnswer(k, 'n2', '9')).not.toBe(a);
    expect(hashChallengeAnswer(deriveDayKey('master-a', 101), 'n1', '9')).not.toBe(a);
  });

  it('resuelve claves maestras: actual + previa, derivada o vacía en producción', () => {
    expect(
      getBotMasterSecrets({
        SITTO_BOT_DEFENSE_SECRET: 'cur',
        SITTO_BOT_DEFENSE_SECRET_PREVIOUS: 'prev',
      })
    ).toEqual(['cur', 'prev']);
    const derived = getBotMasterSecrets({ NODE_ENV: 'production', IAM_DATABASE_URL: 'postgres://x' });
    expect(derived).toHaveLength(1);
    expect(derived[0]).not.toContain('postgres');
    expect(getBotMasterSecrets({ NODE_ENV: 'production' })).toEqual([]);
    expect(getBotMasterSecrets({ NODE_ENV: 'development' })).toHaveLength(1);
  });
});

describe('Defensa anti-bot — análisis de riesgo y límites', () => {
  it('un usuario humano normal no recibe reto', () => {
    const r = computeRiskScore(cleanHuman);
    expect(r.score).toBeLessThan(RISK_CHALLENGE_THRESHOLD);
    expect(r.reasons).toEqual([]);
  });

  it('un cliente sin señales (llamada directa a la API) sube a reto interactivo', () => {
    const r = computeRiskScore({ ...cleanHuman, signals: null });
    expect(r.score).toBeGreaterThanOrEqual(RISK_CHALLENGE_THRESHOLD);
    expect(r.score).toBeLessThan(RISK_BLOCK_THRESHOLD);
    expect(r.reasons).toContain('NO_CLIENT_SIGNALS');
  });

  it('honeypot lleno + sin interacción se bloquea', () => {
    const r = computeRiskScore({
      ...cleanHuman,
      honeypotFilled: true,
      signals: { ix: 0, dt: 6_000 },
    });
    expect(r.score).toBeGreaterThanOrEqual(RISK_BLOCK_THRESHOLD);
    expect(r.reasons).toEqual(expect.arrayContaining(['HONEYPOT', 'NO_HUMAN_INTERACTION']));
  });

  it('honeypot por sí solo (p. ej. autocompletado) solo pide reto, no bloquea', () => {
    const r = computeRiskScore({ ...cleanHuman, honeypotFilled: true });
    expect(r.score).toBeGreaterThanOrEqual(RISK_CHALLENGE_THRESHOLD);
    expect(r.score).toBeLessThan(RISK_BLOCK_THRESHOLD);
  });

  it('envíos instantáneos y agentes automatizados suben el riesgo', () => {
    expect(computeRiskScore({ ...cleanHuman, elapsedMs: 200 }).reasons).toContain('TOO_FAST');
    expect(isLikelyAutomatedUserAgent('curl/8.4.0')).toBe(true);
    expect(isLikelyAutomatedUserAgent('python-requests/2.31')).toBe(true);
    expect(isLikelyAutomatedUserAgent('')).toBe(true);
    expect(isLikelyAutomatedUserAgent(HUMAN_UA)).toBe(false);
    expect(
      computeRiskScore({ ...cleanHuman, userAgent: 'curl/8.4.0' }).score
    ).toBeGreaterThanOrEqual(RISK_CHALLENGE_THRESHOLD);
  });

  it('los fallos recientes y las ráfagas escalan hasta el bloqueo (fuerza bruta)', () => {
    const fewFails = computeRiskScore({ ...cleanHuman, ipFailures10m: 2, deviceFailures10m: 1 });
    expect(fewFails.score).toBeLessThan(RISK_CHALLENGE_THRESHOLD);

    const manyFails = computeRiskScore({ ...cleanHuman, ipFailures10m: 4, deviceFailures10m: 4 });
    expect(manyFails.score).toBeGreaterThanOrEqual(RISK_CHALLENGE_THRESHOLD);

    const bruteForce = computeRiskScore({
      ...cleanHuman,
      ipFailures10m: 8,
      deviceFailures10m: 8,
      ipAttempts1m: 12,
    });
    expect(bruteForce.score).toBeGreaterThanOrEqual(RISK_BLOCK_THRESHOLD);
  });

  it('reloj del cliente inconsistente con el servidor suma riesgo', () => {
    const r = computeRiskScore({ ...cleanHuman, signals: { ix: 10, dt: 120_000 } });
    expect(r.reasons).toContain('CLOCK_INCONSISTENT');
  });

  it('define límites de tasa más estrictos para registro que para login', () => {
    expect(BOT_RATE_LIMITS.REGISTER.ipPerMin).toBeLessThan(BOT_RATE_LIMITS.LOGIN.ipPerMin);
    expect(BOT_RATE_LIMITS.REGISTER.ipSuccessPerHour).toBeLessThan(
      BOT_RATE_LIMITS.LOGIN.ipSuccessPerHour
    );
    expect(BOT_RATE_LIMITS.LOGIN.devicePerMin).toBeLessThan(BOT_RATE_LIMITS.LOGIN.ipPerMin);
  });
});
