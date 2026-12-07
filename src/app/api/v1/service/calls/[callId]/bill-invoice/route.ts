import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';
import type { Mod13ServicePgService } from '@/modules/service/mod13-postgres.service';
import { Mod13ApiError } from '@/modules/service/mod13-shared';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ callId: string }> }
) {
  try {
    const { callId } = await params;
    const id = Number(callId);
    if (!Number.isFinite(id) || id <= 0) {
      throw new Mod13ApiError(400, 'SVC_INVALID_CALL_ID', 'Identificador de llamada inválido.');
    }
    const { ctx } = await resolveMod13RequestContext(req);
    const body = (await req.json()) as Parameters<
      Mod13ServicePgService['billServiceCallToSalesInvoice']
    >[2];
    const result = await getMod13Service().billServiceCallToSalesInvoice(ctx, id, {
      ...body,
      postingDate: body?.postingDate ?? new Date().toISOString().slice(0, 10),
    });
    return NextResponse.json(result, {
      status: 201,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
