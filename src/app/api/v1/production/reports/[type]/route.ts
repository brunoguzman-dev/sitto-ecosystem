import { NextRequest, NextResponse } from 'next/server';
import {
  getMod11ProductionService,
  mod11ErrorResponse,
  resolveMod11RequestContext,
} from '@/modules/production/mod11-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { type: string } }
) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const parentItemCode = req.nextUrl.searchParams.get('parentItemCode') ?? undefined;
    const batchNumber = req.nextUrl.searchParams.get('batchNumber') ?? undefined;
    const data = await getMod11ProductionService().getReport(ctx, params.type, {
      parentItemCode,
      batchNumber,
    });
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { type: string } }
) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const data = await getMod11ProductionService().getReport(ctx, params.type, {
      parentItemCode:
        typeof body.parentItemCode === 'string'
          ? body.parentItemCode
          : req.nextUrl.searchParams.get('parentItemCode') ?? undefined,
      batchNumber:
        typeof body.batchNumber === 'string'
          ? body.batchNumber
          : req.nextUrl.searchParams.get('batchNumber') ?? undefined,
    });
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}
