import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FinanceService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ transId: string }> }
) {
  try {
    const { transId } = await params;
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json().catch(() => ({}))) as {
      reversalDate?: string;
      memo?: string;
    };
    const res = await getMod02FinanceService().reverseJournalEntry(ctx, {
      transId: Number(transId),
      reversalDate: body.reversalDate ?? new Date().toISOString().slice(0, 10),
      memo: body.memo,
    });
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
