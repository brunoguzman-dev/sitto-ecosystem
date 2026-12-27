import { NextRequest, NextResponse } from 'next/server';
import type { PyTaxRegime } from '@/lib/paraguay-catalog-2026';
import {
  getMod02PyTaxService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const lossCarryforwards = await getMod02PyTaxService().listTaxLossCarryforwards(ctx);
    return NextResponse.json(
      { lossCarryforwards },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as {
      action?: 'COMPUTE' | 'REGISTER_LOSS';
      fiscalYear?: number;
      regime?: PyTaxRegime;
      nonDeductibleExpensesLc?: string | number;
      nonTaxableIncomeLc?: string | number;
      priorYearTaxLc?: string | number;
      applyLossCarryforward?: boolean;
      persist?: boolean;
      postProvisionJe?: boolean;
      originFiscalYear?: number;
      originalLossLc?: string | number;
    };
    const service = getMod02PyTaxService();
    if (body.action === 'REGISTER_LOSS') {
      const loss = await service.registerTaxLossCarryforward(ctx, {
        originFiscalYear: Number(body.originFiscalYear ?? new Date().getUTCFullYear() - 1),
        originalLossLc: body.originalLossLc ?? 0,
      });
      return NextResponse.json({ loss }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
    }
    const result = await service.computeIreAnnual(ctx, {
      fiscalYear: Number(body.fiscalYear ?? new Date().getUTCFullYear()),
      regime: body.regime,
      nonDeductibleExpensesLc: body.nonDeductibleExpensesLc,
      nonTaxableIncomeLc: body.nonTaxableIncomeLc,
      priorYearTaxLc: body.priorYearTaxLc,
      applyLossCarryforward: body.applyLossCarryforward ?? true,
      persist: body.persist ?? true,
      postProvisionJe: body.postProvisionJe ?? false,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
