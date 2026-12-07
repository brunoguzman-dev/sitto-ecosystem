import { NextRequest, NextResponse } from 'next/server';
import {
  getMod06PurchasingService,
  mod06ErrorResponse,
  resolveMod06RequestContext,
} from '@/modules/purchasing/mod06-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const data = await getMod06PurchasingService().getOverview(ctx);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}
