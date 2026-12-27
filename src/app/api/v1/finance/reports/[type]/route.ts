import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FinanceService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ type: string }> }
) {
  try {
    const { type } = await params;
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json().catch(() => ({}))) as {
      fromDate?: string;
      toDate?: string;
      dimCode?: number;
    };
    const fromDate = body.fromDate ?? '2026-01-01';
    const toDate = body.toDate ?? '2026-12-31';
    const norm = type.trim().toLowerCase();
    const service = getMod02FinanceService();

    if (norm === 'cost-center') {
      const rows = await service.getCostCenterReport(ctx, {
        dimCode: Number(body.dimCode ?? 1),
        fromDate,
        toDate,
      });
      return NextResponse.json({ reportType: 'COST_CENTER', rows }, { status: 200 });
    }

    if (norm === 'consolidation') {
      const data = await service.getConsolidationAudit(ctx, { fromDate, toDate });
      return NextResponse.json(data, { status: 200 });
    }

    const map: Record<
      string,
      | 'TRIAL_BALANCE'
      | 'BALANCE_SHEET'
      | 'PROFIT_AND_LOSS'
      | 'GENERAL_LEDGER'
      | 'CASH_FLOW_STATEMENT'
      | 'DIARIO_LEGAL'
      | 'EQUITY_CHANGES'
      | 'LIBRO_INVENTARIO'
      | 'OBLIGACION_948'
      | 'FISCAL_RECONCILIATION'
    > = {
      'trial-balance': 'TRIAL_BALANCE',
      'balance-sheet': 'BALANCE_SHEET',
      'profit-loss': 'PROFIT_AND_LOSS',
      'general-ledger': 'GENERAL_LEDGER',
      'cash-flow': 'CASH_FLOW_STATEMENT',
      'diario-legal': 'DIARIO_LEGAL',
      'equity-changes': 'EQUITY_CHANGES',
      'libro-inventario': 'LIBRO_INVENTARIO',
      'obligacion-948': 'OBLIGACION_948',
      'fiscal-reconciliation': 'FISCAL_RECONCILIATION',
    };
    const reportType = map[norm] ?? 'TRIAL_BALANCE';
    const data = await service.generateFinancialReport(ctx, {
      reportType,
      fromDate,
      toDate,
    });
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
