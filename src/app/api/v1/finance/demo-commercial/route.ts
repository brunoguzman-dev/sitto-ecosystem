import { NextRequest, NextResponse } from 'next/server';
import {
  type EmitDemoSalesInvoiceInput,
  getMod02DemoCommercialService,
} from '@/modules/finance/mod02-demo-commercial.service';
import { mod02ErrorResponse, resolveMod02ContextFromRequest } from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    if (process.env.VITEST !== 'true') {
      return NextResponse.json(
        {
          status: 410,
          code: 'ERP_DEMO_RETIRED',
          detail: 'Los endpoints demo de ERP fueron retirados. Operá únicamente con tu cuenta y empresa real.',
        },
        { status: 410, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const service = getMod02DemoCommercialService();
    await service.ensureGrupoIndustrialSurContext();
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const state = await service.getCommercialWorkspaceState(ctx);
    return NextResponse.json(
      {
        ok: true,
        ...state,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    if (process.env.VITEST !== 'true') {
      return NextResponse.json(
        {
          status: 410,
          code: 'ERP_DEMO_RETIRED',
          detail: 'Los endpoints demo de ERP fueron retirados. Operá únicamente con tu cuenta y empresa real.',
        },
        { status: 410, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? 'EMIT_INVOICE').toUpperCase();
    const service = getMod02DemoCommercialService();

    if (action === 'SEED_DEMO' || action === 'RESET_DEMO') {
      const seeded = await service.seedGrupoIndustrialSurDemo({
        reset: action === 'RESET_DEMO' || Boolean(body.reset),
      });
      const state = await service.getCommercialWorkspaceState(seeded.ctx);
      return NextResponse.json(
        {
          ok: true,
          seedResult: seeded,
          ...state,
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    await service.ensureGrupoIndustrialSurContext();
    const { ctx } = await resolveMod02ContextFromRequest(req);

    if (action === 'CREATE_CUSTOMER') {
      const customer = await service.createCustomerQuick(ctx, {
        bpCode: String(body.bpCode ?? ''),
        bpName: String(body.bpName ?? ''),
        taxId: String(body.taxId ?? '80000000-1'),
        currencyCode:
          body.currencyCode === 'PYG' || body.currencyCode === 'USD'
            ? body.currencyCode
            : 'MULTI',
      });
      const state = await service.getCommercialWorkspaceState(ctx);
      return NextResponse.json(
        { ok: true, customer, ...state },
        { status: 201, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (action === 'CREATE_ITEM') {
      const item = await service.createItemQuick(ctx, {
        itemCode: String(body.itemCode ?? ''),
        name: String(body.name ?? ''),
        unitMeasure: body.unitMeasure ? String(body.unitMeasure) : 'UN',
        unitPricePyg: String(body.unitPricePyg ?? '0'),
        unitPriceUsd: body.unitPriceUsd !== undefined ? String(body.unitPriceUsd) : undefined,
        revenueAccountCode: body.revenueAccountCode
          ? String(body.revenueAccountCode)
          : '4.1.01.001',
        dim1Code: body.dim1Code ? String(body.dim1Code) : 'COM',
      });
      const state = await service.getCommercialWorkspaceState(ctx);
      return NextResponse.json(
        { ok: true, item, ...state },
        { status: 201, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const invoiceInput: EmitDemoSalesInvoiceInput = {
      invoiceNumber: body.invoiceNumber ? String(body.invoiceNumber) : undefined,
      postingDate: body.postingDate ? String(body.postingDate) : undefined,
      dueDate: body.dueDate ? String(body.dueDate) : undefined,
      bpCode: String(body.bpCode ?? ''),
      currencyCode: body.currencyCode === 'USD' ? 'USD' : 'PYG',
      exchangeRate:
        body.exchangeRate !== undefined ? String(body.exchangeRate) : '7550',
      remarks: body.remarks ? String(body.remarks) : undefined,
      lines: Array.isArray(body.lines)
        ? (body.lines as Array<Record<string, unknown>>).map((l) => ({
            itemCode: String(l.itemCode ?? ''),
            quantity: String(l.quantity ?? '1'),
            unitPrice: l.unitPrice !== undefined ? String(l.unitPrice) : undefined,
            dim1Code: l.dim1Code ? String(l.dim1Code) : null,
          }))
        : [],
    };

    if (action === 'SIMULATE_INVOICE') {
      const simulation = await service.simulateSalesInvoiceJournal(ctx, invoiceInput);
      return NextResponse.json(
        { ok: true, simulation },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const emitted = await service.emitSalesInvoiceWithJournal(ctx, invoiceInput);
    const state = await service.getCommercialWorkspaceState(ctx);
    return NextResponse.json(
      {
        ok: true,
        ...emitted,
        ...state,
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
