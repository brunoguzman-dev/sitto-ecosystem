import { NextRequest, NextResponse } from 'next/server';
import {
  getMod11ProductionService,
  mod11ErrorResponse,
  resolveMod11RequestContext,
} from '@/modules/production/mod11-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { targetCode: string } }
) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const rows = await getMod11ProductionService().getWhereUsed(
      ctx,
      decodeURIComponent(params.targetCode)
    );
    return NextResponse.json({ rows }, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}
