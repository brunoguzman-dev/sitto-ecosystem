import { NextRequest, NextResponse } from 'next/server';
import type { PyTaxRegime } from '@/lib/paraguay-catalog-2026';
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
      fiscalYear?: number;
      regime?: PyTaxRegime;
      nonDeductibleExpensesLc?: string | number;
      nonTaxableIncomeLc?: string | number;
      priorYearTaxLc?: string | number;
      persist?: boolean;
    };
    const result = await getMod02PyTaxService().computeIreAnnual(ctx, {
      fiscalYear: Number(body.fiscalYear ?? new Date().getUTCFullYear()),
      regime: body.regime,
      nonDeductibleExpensesLc: body.nonDeductibleExpensesLc,
      nonTaxableIncomeLc: body.nonTaxableIncomeLc,
      priorYearTaxLc: body.priorYearTaxLc,
      persist: body.persist ?? true,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
