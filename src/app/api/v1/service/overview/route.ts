import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const data = await getMod13Service().getOverview(ctx);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
