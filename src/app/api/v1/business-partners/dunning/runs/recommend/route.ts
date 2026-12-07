import { NextRequest, NextResponse } from 'next/server';
import {
  getMod07Service,
  mod07ErrorResponse,
  resolveMod07RequestContext,
} from '@/modules/mdm/mod07-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const body = await req.json();
    const run = await getMod07Service().recommendDunningRun(ctx, body);
    return NextResponse.json({ run }, { status: 201 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
