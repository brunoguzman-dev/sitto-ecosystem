import { NextRequest, NextResponse } from 'next/server';
import { getMod09Service, mod09ErrorResponse, resolveMod09RequestContext } from '@/modules/inventory/mod09-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { barcode: string } }
) {
  try {
    const { ctx } = await resolveMod09RequestContext(req);
    const bpIdParam = req.nextUrl.searchParams.get('bpId');
    const qtyParam = req.nextUrl.searchParams.get('quantity');
    const res = await getMod09Service().lookupBarcode(ctx, decodeURIComponent(params.barcode), {
      bpId: bpIdParam ? Number(bpIdParam) : null,
      quantity: qtyParam ? Number(qtyParam) : 1,
    });
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod09ErrorResponse(err);
  }
}
