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
    const data = await getMod02FinanceService().listBudgetsOverview(ctx);
    return NextResponse.json({ scenarios: data.scenarios, methods: data.methods }, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as Record<string, unknown>;
    const service = getMod02FinanceService();
    if (body.kind === 'DISTRIBUTION_METHOD') {
      const method = await service.createBudgetDistributionMethod(
        ctx,
        body.payload as Parameters<typeof service.createBudgetDistributionMethod>[1]
      );
      return NextResponse.json(method, { status: 201 });
    }
    const scenario = await service.createBudgetScenario(
      ctx,
      body as Parameters<typeof service.createBudgetScenario>[1]
    );
    return NextResponse.json(scenario, { status: 201 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
