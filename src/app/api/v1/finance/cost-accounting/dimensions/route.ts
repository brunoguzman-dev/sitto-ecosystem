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
    const overview = await getMod02FinanceService().listCostAccountingOverview(ctx);
    return NextResponse.json(overview, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod02FinanceService>['configureCostDimension']
    >[1];
    await getMod02FinanceService().configureCostDimension(ctx, body);
    return NextResponse.json({ saved: true }, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
