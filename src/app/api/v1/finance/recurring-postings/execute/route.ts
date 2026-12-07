import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FinanceService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json().catch(() => ({}))) as { asOfDate?: string };
    const result = await getMod02FinanceService().executeDueRecurringPostings(
      ctx,
      body.asOfDate ?? new Date().toISOString().slice(0, 10)
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
