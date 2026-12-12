import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import {
  createMyThirdPartyGrant,
  getSittoIdOverview,
  revokeMyThirdPartyGrant,
} from '@/iam/sitto-id-center-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const overview = await getSittoIdOverview({
      sittoAccountId: session.account.sittoAccountId,
    });
    return NextResponse.json(
      { ok: true, thirdPartyGrants: overview.thirdPartyGrants },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      partnerKey?: string;
      partnerName?: string;
      partnerCategory?: string;
      scopes?: string[];
      sharedFields?: string[];
    };
    const grant = await createMyThirdPartyGrant({
      sittoAccountId: session.account.sittoAccountId,
      partnerKey: body.partnerKey ?? '',
      partnerName: body.partnerName ?? '',
      partnerCategory: body.partnerCategory,
      scopes: body.scopes ?? ['profile:basic'],
      sharedFields: body.sharedFields ?? ['handle', 'fullName'],
      clientIp,
      userAgent,
    });
    return NextResponse.json(
      { ok: true, grant },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const grantId = req.nextUrl.searchParams.get('grantId') ?? '';
    const reason = req.nextUrl.searchParams.get('reason') ?? undefined;
    const result = await revokeMyThirdPartyGrant({
      sittoAccountId: session.account.sittoAccountId,
      grantId,
      reason,
      clientIp,
      userAgent,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
