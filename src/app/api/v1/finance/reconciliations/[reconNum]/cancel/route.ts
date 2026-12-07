import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FinanceService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ reconNum: string }> }
) {
  try {
    const { reconNum } = await params;
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const result = await getMod02FinanceService().cancelInternalReconciliation(
      ctx,
      Number(reconNum)
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
