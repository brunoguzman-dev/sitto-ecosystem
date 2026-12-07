import { NextRequest, NextResponse } from 'next/server';
import {
  getMod07Service,
  mod07ErrorResponse,
  resolveMod07RequestContext,
} from '@/modules/mdm/mod07-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { runId: string } }
) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const run = await getMod07Service().executeDunningRun(ctx, Number(params.runId));
    return NextResponse.json({ run }, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
