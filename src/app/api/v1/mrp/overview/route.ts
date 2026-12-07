import { NextRequest, NextResponse } from 'next/server';
import {
  getMod12MrpService,
  mod12ErrorResponse,
  resolveMod12RequestContext,
} from '@/modules/mrp/mod12-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod12RequestContext(req);
    const data = await getMod12MrpService().getOverview(ctx);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod12ErrorResponse(err);
  }
}
