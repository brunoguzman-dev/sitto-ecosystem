import { NextRequest, NextResponse } from 'next/server';
import { IamPgServiceError, iamPgErrorResponse } from '@/iam/iam-postgres.service';
import { requireConnectLocalAdmin } from '@/modules/connect/connect-admin-auth';
import { lookupIamAccountsForAlly } from '@/modules/connect/connect-admin-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await requireConnectLocalAdmin(req);
    const q = req.nextUrl.searchParams.get('q') ?? '';
    const accounts = await lookupIamAccountsForAlly(q);
    return NextResponse.json(
      { ok: true, accounts },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
