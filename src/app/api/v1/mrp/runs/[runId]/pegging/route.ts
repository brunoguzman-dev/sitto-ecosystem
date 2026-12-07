import { NextRequest, NextResponse } from 'next/server';
import {
  getMod12MrpService,
  mod12ErrorResponse,
  resolveMod12RequestContext,
} from '@/modules/mrp/mod12-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const itemCode = req.nextUrl.searchParams.get('itemCode') ?? undefined;
    const pegging = await getMod12MrpService().getRunPegging(
      ctx,
      Number(params.runId),
      { itemCode }
    );
    return NextResponse.json({ pegging }, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}
