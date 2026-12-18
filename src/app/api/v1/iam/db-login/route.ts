import { NextRequest, NextResponse } from 'next/server';
import {
  applyPersistentSessionCookies,
  dbLoginWithCredentials,
  extractIamRequestMeta,
  iamPgErrorResponse,
} from '@/iam/iam-postgres.service';
import {
  buildBotRejectionResponse,
  extractBotContext,
  recordBotOutcome,
  verifyBotDefenseSubmission,
  type BotClientSignals,
} from '@/lib/sitto-bot-defense';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      identifier?: string;
      password?: string;
      botToken?: string;
      botHoneypot?: string;
      botAnswer?: string;
      botSignals?: BotClientSignals;
    };
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const botCtx = extractBotContext(req);
    const botCheck = await verifyBotDefenseSubmission({
      scope: 'LOGIN',
      ctx: botCtx,
      token: body.botToken,
      honeypot: body.botHoneypot,
      answer: body.botAnswer,
      signals: body.botSignals,
    });
    if (!botCheck.ok) return buildBotRejectionResponse(botCheck);
    const result = await dbLoginWithCredentials({
      identifier: body.identifier ?? '',
      password: body.password ?? '',
      clientIp,
      userAgent,
    }).catch(async (err) => {
      await recordBotOutcome({ scope: 'LOGIN', ctx: botCtx, outcome: 'FAILURE' });
      throw err;
    });
    await recordBotOutcome({ scope: 'LOGIN', ctx: botCtx, outcome: 'SUCCESS' });

    if (result.mfaRequired) {
      return NextResponse.json(
        {
          ok: true,
          mfaRequired: true,
          challengeToken: result.challengeToken,
          challengeExpiresAt: result.challengeExpiresAt,
          accountHint: result.accountHint,
        },
        { status: 200, headers: { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' } }
      );
    }

    const res = NextResponse.json(
      {
        ok: true,
        mfaRequired: false,
        account: result.account,
        companies: result.companies,
        teammates: result.teammates,
        sessionExpiresAt: result.sessionExpiresAt,
      },
      { status: 200 }
    );

    applyPersistentSessionCookies(res, req, {
      sessionToken: result.sessionToken,
      refreshToken: result.refreshToken,
    });

    return res;
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
