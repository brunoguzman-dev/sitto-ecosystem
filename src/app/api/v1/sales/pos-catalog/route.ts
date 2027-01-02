import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req, { requirePermission: 'POS.OPERATE' });
    const sp = req.nextUrl.searchParams;
    const q = sp.get('q') ?? '';
    const limitRaw = sp.get('limit');
    const warehouseIdRaw = sp.get('warehouseId');
    const limit = limitRaw ? Number(limitRaw) : 30;
    const warehouseId =
      warehouseIdRaw && Number.isInteger(Number(warehouseIdRaw)) && Number(warehouseIdRaw) > 0
        ? Number(warehouseIdRaw)
        : null;

    const result = await getMod05Service().searchPosCatalog(ctx, {
      q,
      limit,
      warehouseId,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
