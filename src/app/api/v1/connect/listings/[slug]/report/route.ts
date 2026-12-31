import { NextRequest, NextResponse } from 'next/server';
import {
  IamPgServiceError,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import { createConnectListingReport } from '@/modules/connect/connect-report-pg.service';
import { connectPgErrorResponse } from '@/modules/connect/connect-pg';
import {
  connectReportBodySchema,
  parseConnectValidatedBody,
} from '@/modules/connect/connect-schemas';

export const dynamic = 'force-dynamic';

function extractClientIp(req: NextRequest): string | null {
  const vercelIp = req.headers.get('x-vercel-forwarded-for')?.trim();
  if (vercelIp) return vercelIp.split(',')[0]?.trim() || null;
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const parts = fwd
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return parts[parts.length - 1] ?? null;
  }
  return null;
}

export async function POST(
  req: NextRequest,
  context: { params: { slug: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await parseConnectValidatedBody(req, connectReportBodySchema);

    const result = await createConnectListingReport({
      slug: decodeURIComponent(context.params.slug ?? '').trim(),
      reasonCode: body.reasonCode,
      details: body.details,
      reporterAccountId: session.account.sittoAccountId,
      reporterHandle: session.account.handle,
      clientIp: extractClientIp(req),
    });

    return NextResponse.json(
      { ok: true, reportId: result.reportId },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof IamPgServiceError) return iamPgErrorResponse(err);
    return connectPgErrorResponse(err);
  }
}
