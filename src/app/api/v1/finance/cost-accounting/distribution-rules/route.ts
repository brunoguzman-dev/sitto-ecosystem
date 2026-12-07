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
    const data = await getMod02FinanceService().listCostAccountingOverview(ctx);
    return NextResponse.json({ distributionRules: data.distributionRules }, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod02FinanceService>['upsertDistributionRule']
    >[1];
    const rule = await getMod02FinanceService().upsertDistributionRule(ctx, body);
    return NextResponse.json(rule, { status: 201 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
