import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FinanceService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const sp = req.nextUrl.searchParams;
    const fromDate = sp.get('fromDate') ?? undefined;
    const toDate = sp.get('toDate') ?? undefined;
    const includeBalanceAudit = sp.get('includeBalanceAudit') === '1';
    const service = getMod02FinanceService();
    const entries = await service.listJournalEntries(ctx, { fromDate, toDate });
    const periodBalanceAudit =
      includeBalanceAudit && fromDate && toDate
        ? await service.auditPeriodJournalBalance(ctx, { fromDate, toDate })
        : undefined;
    return NextResponse.json(
      { entries, ...(periodBalanceAudit ? { periodBalanceAudit } : {}) },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as Record<string, unknown>;
    const service = getMod02FinanceService();

    if (body.action === 'EXECUTE_AUTO_STORNOS') {
      return await withErpIdempotency({
        req,
        ctx,
        endpoint: 'POST:/api/v1/finance/journal-entries:auto-storno',
        payload: body,
        execute: async () => {
          const res = await service.executeDueAutoStornos(
            ctx,
            String(body.asOfDate ?? new Date().toISOString().slice(0, 10))
          );
          return { status: 200, body: res };
        },
      });
    }

    return await withErpIdempotency({
      req,
      ctx,
      endpoint: 'POST:/api/v1/finance/journal-entries',
      payload: body,
      execute: async () => {
        const posted = await service.postJournalEntry(
          ctx,
          body as unknown as Parameters<typeof service.postJournalEntry>[1]
        );
        return { status: 201, body: posted };
      },
    });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
