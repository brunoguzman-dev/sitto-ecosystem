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
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod02FinanceService>['executeExchangeRateDifferences']
    >[1];
    const result = await getMod02FinanceService().executeExchangeRateDifferences(ctx, body);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
