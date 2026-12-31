import { NextRequest, NextResponse } from 'next/server';
import {
  IamPgServiceError,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { submitConnectReview } from '@/modules/connect/connect-activity-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';
import {
  connectReviewBodySchema,
  parseConnectValidatedBody,
} from '@/modules/connect/connect-schemas';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await parseConnectValidatedBody(req, connectReviewBodySchema);
    const review = await submitConnectReview({
      confirmationId: body.confirmationId,
      clientAccountId: session.account.sittoAccountId,
      rating: body.rating,
      comment: body.comment,
    });
    return NextResponse.json(
      { ok: true, review },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
