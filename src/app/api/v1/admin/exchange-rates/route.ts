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
    const [rates, { settings }] = await Promise.all([
      service.listExchangeRates(ctx),
      service.getCompanyWithSettings(ctx),
    ]);
    return NextResponse.json({ rates, displayMode: settings.exchangeRateDisplayMode }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

async function handleUpsertRates(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as Record<string, unknown>;
    const service = getMod01Service();

    if (body.action === 'CONVERT') {
      const result = await service.convertToLocalCurrency(
        ctx,
        body.payload as Parameters<typeof service.convertToLocalCurrency>[1]
      );
      return NextResponse.json(result, { status: 200 });
    }

    const items = Array.isArray(body.rates)
      ? body.rates
      : [body];
    const rates = await service.upsertExchangeRatesBulk(
      ctx,
      items as Parameters<typeof service.upsertExchangeRatesBulk>[1]
    );
    return NextResponse.json({ rates }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  return handleUpsertRates(req);
}

export async function PUT(req: NextRequest) {
  return handleUpsertRates(req);
}
