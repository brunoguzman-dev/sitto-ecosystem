import { NextRequest, NextResponse } from 'next/server';
import {
  IamPgServiceError,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { confirmAllyAttendance } from '@/modules/connect/connect-activity-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';
import {
  connectConfirmAllyBodySchema,
  parseConnectValidatedBody,
} from '@/modules/connect/connect-schemas';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await parseConnectValidatedBody(
      req,
      connectConfirmAllyBodySchema
    );
    const confirmation = await confirmAllyAttendance({
      confirmationId: body.confirmationId,
      allyAccountId: session.account.sittoAccountId,
    });
    return NextResponse.json(
      { ok: true, confirmation },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
