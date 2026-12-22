import { NextRequest, NextResponse } from 'next/server';
import { revokeErpSessionByToken } from '@/modules/administration/erp-governance-pg.service';
import {
  buildErpSessionCookieOptions,
  SITTO_ERP_SESSION_COOKIE,
} from '@/modules/administration/erp-session-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SITTO_ERP_SESSION_COOKIE)?.value?.trim();
  if (token) {
    await revokeErpSessionByToken(token, 'USER_LOGOUT').catch(() => undefined);
  }
  const res = NextResponse.json(
    { ok: true },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
  res.cookies.set(SITTO_ERP_SESSION_COOKIE, '', buildErpSessionCookieOptions(0));
  return res;
}
