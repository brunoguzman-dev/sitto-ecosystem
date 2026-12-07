import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02PyTaxService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as {
      year?: number;
      month?: number;
      priorCreditCarryforwardLc?: string | number;
      persist?: boolean;
      postLiquidationJe?: boolean;
      liquidationPostingDate?: string;
    };
    const now = new Date();
    const year = Number(body.year ?? now.getUTCFullYear());
    const month = Number(body.month ?? now.getUTCMonth() + 1);
    const result = await getMod02PyTaxService().computeForm120Iva(ctx, {
      year,
      month,
      priorCreditCarryforwardLc: body.priorCreditCarryforwardLc,
      persist: body.persist ?? true,
      postLiquidationJe: body.postLiquidationJe ?? false,
      liquidationPostingDate: body.liquidationPostingDate,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
