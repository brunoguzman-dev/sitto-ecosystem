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
    const overview = await getMod02FinanceService().listBudgetsOverview(ctx);
    return NextResponse.json(overview, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod02FinanceService>['upsertAccountBudget']
    >[1];
    const saved = await getMod02FinanceService().upsertAccountBudget(ctx, body);
    return NextResponse.json(saved, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
