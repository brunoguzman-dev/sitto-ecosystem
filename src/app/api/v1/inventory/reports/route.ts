import { NextRequest, NextResponse } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const sp = req.nextUrl.searchParams;
    const rawType = sp.get('type') ?? 'stock-status';
    const allowed = [
      'historical-audit',
      'valuation-simulation',
      'stock-status',
      'kardex',
      'bin-content',
      'expiring-batches',
      'abc-inactive',
      'libro-inventario-ley1034',
    ] as const;
    const type = (allowed.includes(rawType as (typeof allowed)[number])
      ? rawType
      : 'stock-status') as (typeof allowed)[number];
    const res = await getMod09Service().runInventoryReport(ctx, type, {
      asOfDate: sp.get('asOfDate') ?? undefined,
      daysAhead: sp.get('daysAhead') ? Number(sp.get('daysAhead')) : undefined,
    });
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
