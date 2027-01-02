import { NextRequest, NextResponse } from 'next/server';
import { DemoDisabledError, isUnauthenticatedAccessAllowed } from '@/lib/demo-mode';
import { getMod02O2cDemoService } from '@/modules/finance/mod02-o2c-demo.service';
import { mod02ErrorResponse } from '@/modules/finance/mod02-http';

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
    if (!req.headers.get('authorization')?.startsWith('Bearer ') && !isUnauthenticatedAccessAllowed()) {
      return NextResponse.json(
        { status: 403, code: 'DEMO_DISABLED', detail: new DemoDisabledError().message },
        { status: 403 }
      );
    }
    const service = getMod02O2cDemoService();
    const ctx = await service.ensureContext();
    const state = await service.getState(ctx);
    return NextResponse.json({ ok: true, ...state }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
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
    if (!req.headers.get('authorization')?.startsWith('Bearer ') && !isUnauthenticatedAccessAllowed()) {
      return NextResponse.json(
        { status: 403, code: 'DEMO_DISABLED', detail: new DemoDisabledError().message },
        { status: 403 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? '').toUpperCase();
    const service = getMod02O2cDemoService();

    if (action === 'SEED_DEMO' || action === 'RESET_DEMO') {
      const result = await service.seedDemoDayParaguay({
        reset: action === 'RESET_DEMO' || Boolean(body.reset),
      });
      return NextResponse.json(
        {
          ok: true,
          message: result.resetApplied
            ? 'Datos Demo Day Paraguay reiniciados y cargados desde cero.'
            : 'Datos Demo Day Paraguay verificados y cargados.',
          ...result,
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const ctx = await service.ensureContext();

    if (action === 'CREATE_CUSTOMER') {
      const customer = await service.createCustomerQuick(ctx, {
        bpCode: String(body.bpCode ?? ''),
        bpName: String(body.bpName ?? ''),
        docType: body.docType === 'CI' ? 'CI' : 'RUC',
        taxId: String(body.taxId ?? ''),
      });
      const state = await service.getState(ctx);
      return NextResponse.json({ ok: true, customer, ...state }, { status: 201 });
    }

    if (action === 'CREATE_ITEM') {
      const rateNum = Number(body.taxRatePct ?? 10);
      const taxRatePct: 10 | 5 | 0 = rateNum === 5 ? 5 : rateNum === 0 ? 0 : 10;
      const item = await service.createItemQuick(ctx, {
        itemCode: String(body.itemCode ?? ''),
        name: String(body.name ?? ''),
        unitMeasure: body.unitMeasure ? String(body.unitMeasure) : 'UN',
        unitPricePyg: String(body.unitPricePyg ?? '0'),
        avgCostPyg: String(body.avgCostPyg ?? '0'),
        qtyOnHand: String(body.qtyOnHand ?? '10'),
        taxRatePct,
        dim1Code: body.dim1Code ? String(body.dim1Code) : 'PROD',
      });
      const state = await service.getState(ctx);
      return NextResponse.json({ ok: true, item, ...state }, { status: 201 });
    }

    if (action === 'CREATE_QUOTATION') {
      const lines = Array.isArray(body.lines)
        ? (body.lines as Array<Record<string, unknown>>).map((l) => ({
            itemCode: String(l.itemCode ?? ''),
            quantity: String(l.quantity ?? '1'),
            unitPrice: l.unitPrice !== undefined ? String(l.unitPrice) : undefined,
          }))
        : [];
      const flow = await service.createQuotation(ctx, {
        bpCode: String(body.bpCode ?? ''),
        currencyCode: body.currencyCode === 'USD' ? 'USD' : 'PYG',
        exchangeRate: body.exchangeRate !== undefined ? String(body.exchangeRate) : '7550',
        postingDate: body.postingDate ? String(body.postingDate) : undefined,
        remarks: body.remarks ? String(body.remarks) : undefined,
        lines,
      });
      const state = await service.getState(ctx);
      return NextResponse.json({ ok: true, flow, ...state }, { status: 201 });
    }

    const flowId = Number(body.flowId);
    if (!Number.isInteger(flowId) || flowId <= 0) {
      return NextResponse.json(
        { status: 400, code: 'O2C_INVALID_FLOW_ID', detail: 'flowId válido es requerido.' },
        { status: 400 }
      );
    }

    if (action === 'CONVERT_TO_ORDER') {
      const flow = await service.convertToOrder(ctx, flowId, body.date ? String(body.date) : undefined);
      const state = await service.getState(ctx);
      return NextResponse.json({ ok: true, flow, ...state }, { status: 200 });
    }

    if (action === 'CREATE_DELIVERY') {
      const flow = await service.createDelivery(ctx, flowId, body.date ? String(body.date) : undefined);
      const state = await service.getState(ctx);
      return NextResponse.json({ ok: true, flow, ...state }, { status: 200 });
    }

    if (action === 'CREATE_INVOICE') {
      const flow = await service.createInvoice(ctx, flowId, body.date ? String(body.date) : undefined);
      const state = await service.getState(ctx);
      return NextResponse.json({ ok: true, flow, ...state }, { status: 200 });
    }

    if (action === 'RECORD_PAYMENT') {
      const flow = await service.recordPayment(ctx, flowId, {
        paymentDate: body.date ? String(body.date) : undefined,
        paymentMethod: body.paymentMethod ? String(body.paymentMethod) : 'TRANSFERENCIA_SIPAP',
      });
      const state = await service.getState(ctx);
      return NextResponse.json({ ok: true, flow, ...state }, { status: 200 });
    }

    if (action === 'SIMULATE_JOURNAL') {
      const stepRaw = String(body.step ?? 'INVOICE').toUpperCase();
      const step: 'DELIVERY' | 'INVOICE' | 'PAID' =
        stepRaw === 'DELIVERY' ? 'DELIVERY' : stepRaw === 'PAID' ? 'PAID' : 'INVOICE';
      const simulation = await service.simulateStepJournal(ctx, flowId, step, {
        paymentDate: body.date ? String(body.date) : undefined,
        paymentMethod: body.paymentMethod ? String(body.paymentMethod) : undefined,
      });
      return NextResponse.json({ ok: true, simulation }, { status: 200 });
    }

    return NextResponse.json(
      { status: 400, code: 'O2C_UNKNOWN_ACTION', detail: `Acción '${action}' no soportada.` },
      { status: 400 }
    );
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
