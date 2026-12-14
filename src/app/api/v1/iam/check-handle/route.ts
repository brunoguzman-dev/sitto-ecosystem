import { NextRequest, NextResponse } from 'next/server';
import { validateIamHandle } from '@/iam/handle';
import { extractRequestMeta, iamErrorResponse } from '@/iam/http';
import { ensureIamOrgSchema, getIamPgPool } from '@/iam/iam-postgres.service';
import { getSittoIamRuntime } from '@/iam/runtime';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const rawHandle = req.nextUrl.searchParams.get('handle') ?? '';
    const check = validateIamHandle(rawHandle);
    if (!check.ok) {
      return NextResponse.json(
        {
          ok: true,
          available: false,
          normalized: check.normalized,
          reason: check.reason,
        },
        {
          status: 200,
          headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
        }
      );
    }

    try {
      await ensureIamOrgSchema();
      const res = await getIamPgPool().query<{ exists: number }>(
        `SELECT 1 AS exists FROM iam_accounts WHERE LOWER(handle) = $1 LIMIT 1`,
        [check.normalized]
      );
      const taken = res.rows.length > 0;
      return NextResponse.json(
        {
          ok: true,
          available: !taken,
          normalized: check.normalized,
          reason: taken ? `El usuario @${check.normalized} ya está en uso.` : undefined,
        },
        {
          status: 200,
          headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
        }
      );
    } catch {
      const { clientIp } = extractRequestMeta(req);
      const fallback = getSittoIamRuntime().checkHandleAvailability(rawHandle, clientIp);
      return NextResponse.json(
        {
          ok: true,
          available: fallback.available,
          normalized: fallback.normalizedHandle,
          reason: fallback.reason,
        },
        {
          status: 200,
          headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
        }
      );
    }
  } catch (err) {
    return iamErrorResponse(err);
  }
}
