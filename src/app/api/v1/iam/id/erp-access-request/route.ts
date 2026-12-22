import { NextRequest, NextResponse } from 'next/server';
import {
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { getMyProductEntitlements } from '@/iam/sitto-id-center-pg.service';
import {
  getLatestErpAccessRequestForAccount,
  submitErpAccessRequest,
} from '@/modules/admin/erp-access-requests-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const [entitlements, latestRequest] = await Promise.all([
      getMyProductEntitlements(session.account.sittoAccountId),
      getLatestErpAccessRequestForAccount(session.account.sittoAccountId),
    ]);
    return NextResponse.json(
      {
        ok: true,
        account: {
          sittoAccountId: session.account.sittoAccountId,
          handle: session.account.handle,
          fullName: session.account.fullName,
          email: session.account.email,
        },
        entitlements,
        latestRequest,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = (await req.json().catch(() => ({}))) as {
      companyName?: string;
      taxId?: string | null;
      teamSize?: string | null;
      requestedPlan?: string | null;
      notes?: string | null;
    };

    const request = await submitErpAccessRequest({
      sittoAccountId: session.account.sittoAccountId,
      companyName: body.companyName ?? '',
      taxId: body.taxId ?? null,
      teamSize: body.teamSize ?? null,
      requestedPlan: body.requestedPlan ?? 'CORE',
      notes: body.notes ?? '',
    });

    return NextResponse.json(
      { ok: true, request },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err && typeof err === 'object' && 'statusCode' in err && 'code' in err) {
      return connectPgErrorResponse(err);
    }
    return iamPgErrorResponse(err);
  }
}
