import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const data = await getMod14Service().getOverview(ctx);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
