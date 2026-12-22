import { NextRequest, NextResponse } from 'next/server';
import {
  applyBotDeviceCookie,
  buildBotRejectionResponse,
  extractBotContext,
  issueBotChallenge,
  recordBotOutcome,
  verifyBotDefenseSubmission,
  type BotClientSignals,
  type BotDefenseScope,
} from '@/lib/sitto-bot-defense';

export const dynamic = 'force-dynamic';

function parseScope(raw: string | null | undefined): BotDefenseScope {
  const upper = String(raw ?? '').trim().toUpperCase();
  if (upper === 'REGISTER' || upper === 'ALLY_ONBOARDING') return upper;
  return 'LOGIN';
}

/** Emite un reto firmado y atado al dispositivo (invisible salvo riesgo elevado). */
export async function GET(req: NextRequest) {
  try {
    const scope = parseScope(req.nextUrl.searchParams.get('scope'));
    const ctx = extractBotContext(req);
    const challenge = await issueBotChallenge({ scope, ctx });
    const res = NextResponse.json(
      {
        ok: true,
        token: challenge.token,
        requireInteractive: challenge.requireInteractive,
        prompt: challenge.prompt,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
    if (challenge.isNewDevice) applyBotDeviceCookie(res, challenge.deviceId, req);
    return res;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Verificación de seguridad no disponible.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

/**
 * Verificación autónoma para formularios sin endpoint propio en el servidor
 * (ej. postulación de aliado). Consume el token (un solo uso).
 */
export async function POST(req: NextRequest) {
  const ctx = extractBotContext(req);
  const body = (await req.json().catch(() => ({}))) as {
    scope?: string;
    token?: string;
    honeypot?: string;
    answer?: string;
    signals?: BotClientSignals;
  };
  const scope = parseScope(body.scope);
  const check = await verifyBotDefenseSubmission({
    scope,
    ctx,
    token: body.token,
    honeypot: body.honeypot,
    answer: body.answer,
    signals: body.signals,
  });
  if (!check.ok) return buildBotRejectionResponse(check);
  await recordBotOutcome({ scope, ctx, outcome: 'SUCCESS' });
  return NextResponse.json({ ok: true }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
