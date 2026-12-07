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
    const data = await getMod02FinanceService().listReconciliations(ctx);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod02FinanceService>['reconcileInternal']
    >[1];
    const result = await getMod02FinanceService().reconcileInternal(ctx, body);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
