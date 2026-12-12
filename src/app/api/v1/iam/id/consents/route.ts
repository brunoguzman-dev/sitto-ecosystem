import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import {
  getSittoIdOverview,
  updateMyPlatformConsents,
} from '@/iam/sitto-id-center-pg.service';
import type { SittoConsentKey } from '@/iam/sitto-id-domain';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const overview = await getSittoIdOverview({
      sittoAccountId: session.account.sittoAccountId,
    });
    return NextResponse.json(
      { ok: true, consents: overview.consents },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      updates?: Partial<Record<SittoConsentKey, boolean>>;
    };
    const consents = await updateMyPlatformConsents({
      sittoAccountId: session.account.sittoAccountId,
      updates: body.updates ?? {},
      clientIp,
      userAgent,
    });
    return NextResponse.json(
      { ok: true, consents },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
