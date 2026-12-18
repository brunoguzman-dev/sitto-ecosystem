import { NextRequest, NextResponse } from 'next/server';
import { generateUuidV7 } from '@/iam/crypto';
import {
  enforceIpSlidingWindow,
  ensureIamOrgSchema,
  extractIamRequestMeta,
  getIamPgPool,
  iamPgErrorResponse,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

type BetaReportType = 'BUG' | 'SUGGESTION' | 'USER_REPORT';

function normalizeReportType(raw: unknown): BetaReportType | null {
  const upper = String(raw ?? '').trim().toUpperCase();
  if (upper === 'BUG' || upper === 'SUGGESTION' || upper === 'USER_REPORT') {
    return upper;
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    await ensureIamOrgSchema();
    const { clientIp } = extractIamRequestMeta(req);
    enforceIpSlidingWindow(`beta-report:${clientIp ?? 'local'}`, 12, 60 * 60_000);

    let reporterAccountId: string | null = null;
    let reporterHandle: string | null = null;
    try {
      const session = await resolveDbSessionFromRequest(req);
      reporterAccountId = session.account.sittoAccountId;
      reporterHandle = session.account.handle;
    } catch {
      // Visitantes sin sesión también pueden reportar bugs o sugerencias
    }

    const body = (await req.json().catch(() => ({}))) as {
      reportType?: string;
      targetHandle?: string;
      pageUrl?: string;
      subject?: string;
      details?: string;
    };

    const reportType = normalizeReportType(body.reportType);
    if (!reportType) {
      return NextResponse.json(
        { ok: false, error: 'Tipo de reporte inválido.' },
        { status: 422 }
      );
    }

    const subject = String(body.subject ?? '').trim().slice(0, 160);
    const details = String(body.details ?? '').trim().slice(0, 1500);
    const targetHandle = String(body.targetHandle ?? '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase()
      .slice(0, 60);
    const pageUrl = String(body.pageUrl ?? '').trim().slice(0, 280);

    if (subject.length < 3) {
      return NextResponse.json(
        { ok: false, error: 'Escribí un título o resumen de al menos 3 caracteres.' },
        { status: 422 }
      );
    }
    if (details.length < 10) {
      return NextResponse.json(
        { ok: false, error: 'Contanos con más detalle (mínimo 10 caracteres).' },
        { status: 422 }
      );
    }
    if (reportType === 'USER_REPORT' && targetHandle.length < 2) {
      return NextResponse.json(
        { ok: false, error: 'Indicá el @usuario de la cuenta a reportar.' },
        { status: 422 }
      );
    }

    const reportId = generateUuidV7();
    const pool = getIamPgPool();
    await pool.query(
      `INSERT INTO iam_beta_reports (
         report_id, report_type, reporter_account_id, reporter_handle,
         target_handle, page_url, subject, details, status, client_ip
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'OPEN', $9)`,
      [
        reportId,
        reportType,
        reporterAccountId,
        reporterHandle,
        reportType === 'USER_REPORT' ? targetHandle : null,
        pageUrl,
        subject,
        details,
        clientIp,
      ]
    );

    return NextResponse.json(
      { ok: true, reportId },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
