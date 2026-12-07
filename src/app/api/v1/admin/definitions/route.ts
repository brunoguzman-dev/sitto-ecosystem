import { NextRequest, NextResponse } from 'next/server';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const service = getMod01Service();
    const [paymentTerms, freightTypes, glRules, accounts, warehouses, businessPartners] =
      await Promise.all([
        service.listPaymentTerms(ctx),
        service.listFreightTypes(ctx),
        service.listGlDeterminationRules(ctx),
        service.listChartOfAccounts(ctx),
        service.listWarehouses(ctx),
        service.listBusinessPartners(ctx),
      ]);
    return NextResponse.json(
      {
        paymentTerms,
        freightTypes,
        glRules,
        accounts,
        warehouses,
        businessPartners,
      },
      { status: 200 }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as Record<string, unknown>;
    const service = getMod01Service();

    if (body.kind === 'PAYMENT_TERMS') {
      const created = await service.createPaymentTerms(
        ctx,
        body.payload as Parameters<typeof service.createPaymentTerms>[1]
      );
      return NextResponse.json({ created }, { status: 201 });
    }

    if (body.kind === 'FREIGHT_TYPE') {
      const created = await service.createFreightType(
        ctx,
        body.payload as Parameters<typeof service.createFreightType>[1]
      );
      return NextResponse.json({ created }, { status: 201 });
    }

    if (body.kind === 'WAREHOUSE') {
      const created = await service.createWarehouse(
        ctx,
        body.payload as Parameters<typeof service.createWarehouse>[1]
      );
      return NextResponse.json({ created }, { status: 201 });
    }

    if (body.kind === 'BUSINESS_PARTNER') {
      const created = await service.createBusinessPartner(
        ctx,
        body.payload as Parameters<typeof service.createBusinessPartner>[1]
      );
      return NextResponse.json({ created }, { status: 201 });
    }

    const created = await service.upsertChartAccount(
      ctx,
      body.payload as Parameters<typeof service.upsertChartAccount>[1]
    );
    return NextResponse.json({ created }, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
