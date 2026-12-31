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
    const entries = await getMod02FinanceService().listJournalEntries(ctx);
    return NextResponse.json({ entries }, { status: 200 });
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
