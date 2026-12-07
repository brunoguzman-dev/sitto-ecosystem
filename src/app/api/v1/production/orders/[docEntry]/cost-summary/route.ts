import { NextRequest, NextResponse } from 'next/server';
import {
  getMod11ProductionService,
  mod11ErrorResponse,
  resolveMod11RequestContext,
} from '@/modules/production/mod11-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { docEntry: string } }
) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const summary = await getMod11ProductionService().getOrderCostSummary(
      ctx,
      Number(params.docEntry)
    );
    return NextResponse.json(summary, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}
