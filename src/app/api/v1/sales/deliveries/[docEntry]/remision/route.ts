import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';
import type { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';
import { Mod05ApiError } from '@/modules/sales/mod05-shared';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ docEntry: string }> }
) {
  try {
    const { docEntry } = await params;
    const id = Number(docEntry);
    if (!Number.isFinite(id) || id <= 0) {
      throw new Mod05ApiError(400, 'SLS_INVALID_DELIVERY_ID', 'Identificador de entrega inválido.');
    }
    const { ctx } = await resolveMod05RequestContext(req);
    const body = (await req.json()) as Parameters<
      Mod05SalesPgService['emitDeliveryRemision']
    >[2];
    const result = await getMod05Service().emitDeliveryRemision(ctx, id, body);
    return NextResponse.json(result, {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
