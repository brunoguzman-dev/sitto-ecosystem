import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import { createConnectListingReport } from '@/modules/connect/connect-report-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';

export const dynamic = 'force-dynamic';

function extractClientIp(req: NextRequest): string | null {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0]?.trim() || null;
  return req.headers.get('x-real-ip');
}

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  try {
    let reporterAccountId: string | null = null;
    let reporterHandle: string | null = null;
    try {
      const session = await resolveDbSessionFromRequest(req);
      reporterAccountId = session.account.sittoAccountId;
      reporterHandle = session.account.handle;
    } catch {
      // Los visitantes sin sesión también pueden reportar.
    }

    const body = (await req.json().catch(() => ({}))) as {
      reasonCode?: string;
      details?: string;
    };

    const result = await createConnectListingReport({
      slug: decodeURIComponent(context.params.slug ?? '').trim(),
      reasonCode: String(body.reasonCode ?? ''),
      details: typeof body.details === 'string' ? body.details : '',
      reporterAccountId,
      reporterHandle,
      clientIp: extractClientIp(req),
    });

    return NextResponse.json(
      { ok: true, reportId: result.reportId },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return connectPgErrorResponse(err);
  }
}
