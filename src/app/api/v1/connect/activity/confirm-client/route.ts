import { NextRequest, NextResponse } from 'next/server';
import {
  IamPgServiceError,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { confirmClientUsage } from '@/modules/connect/connect-activity-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';
import {
  connectConfirmClientBodySchema,
  parseConnectValidatedBody,
} from '@/modules/connect/connect-schemas';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await parseConnectValidatedBody(
      req,
      connectConfirmClientBodySchema
    );
    const result = await confirmClientUsage({
      contactEventId: body.contactEventId,
      clientAccountId: session.account.sittoAccountId,
    });

    // Nunca exponer magicToken al cliente solicitante
    const publicConfirmation = {
      confirmationId: result.confirmationId,
      status: result.status,
      expiresAt: result.expiresAt,
      alreadyConfirmed: result.alreadyConfirmed,
    };

    return NextResponse.json(
      { ok: true, confirmation: publicConfirmation },
      {
        status: result.alreadyConfirmed ? 200 : 201,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
