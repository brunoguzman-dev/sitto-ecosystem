import { NextRequest, NextResponse } from 'next/server';
import {
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { getMyProductEntitlements } from '@/iam/sitto-id-center-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const entitlements = await getMyProductEntitlements(session.account.sittoAccountId);
    return NextResponse.json(
      {
        ok: true,
        entitlements,
        account: {
          sittoAccountId: session.account.sittoAccountId,
          handle: session.account.handle,
          fullName: session.account.fullName,
        },
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
