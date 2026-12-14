import { NextRequest, NextResponse } from 'next/server';
import {
  clearAllSittoSessionCookies,
  extractIamRequestMeta,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { deactivateMyAccount } from '@/iam/sitto-id-center-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      currentPassword?: string;
      reason?: string;
    };

    const result = await deactivateMyAccount({
      sittoAccountId: session.account.sittoAccountId,
      currentPassword: body.currentPassword ?? '',
      reason: body.reason,
      clientIp,
      userAgent,
    });

    const res = NextResponse.json(result, { status: 200 });
    clearAllSittoSessionCookies(res, req, { clearSiteData: true });
    return res;
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
