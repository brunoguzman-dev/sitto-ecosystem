import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FinanceService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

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
      const res = await service.executeDueAutoStornos(
        ctx,
        String(body.asOfDate ?? new Date().toISOString().slice(0, 10))
      );
      return NextResponse.json(res, { status: 200 });
    }

    const posted = await service.postJournalEntry(
      ctx,
      body as unknown as Parameters<typeof service.postJournalEntry>[1]
    );
    return NextResponse.json(posted, { status: 201 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
