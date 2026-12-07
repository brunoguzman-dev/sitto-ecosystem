import { NextRequest, NextResponse } from 'next/server';
import {
  getMod11ProductionService,
  mod11ErrorResponse,
  resolveMod11RequestContext,
} from '@/modules/production/mod11-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { parentItemId: string } }
) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const qty = Number(req.nextUrl.searchParams.get('qty') ?? '1') || 1;
    const raw = params.parentItemId.trim();
    const isNum = /^\d+$/.test(raw);
    const data = await getMod11ProductionService().explodeBom(
      ctx,
      isNum ? { parentItemId: Number(raw) } : { parentItemCode: raw },
      qty
    );
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}
