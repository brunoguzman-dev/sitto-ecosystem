import { NextRequest, NextResponse } from 'next/server';
import {
  getMod11ProductionService,
  mod11ErrorResponse,
  resolveMod11RequestContext,
} from '@/modules/production/mod11-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { docEntry: string } }
) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const body = await req.json();
    const res = await getMod11ProductionService().quickProduceOrder(
      ctx,
      Number(params.docEntry),
      body ?? {}
    );
    return NextResponse.json(res, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}
