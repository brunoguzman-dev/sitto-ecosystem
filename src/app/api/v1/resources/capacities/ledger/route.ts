import { NextRequest, NextResponse } from 'next/server';
import {
  getMod10ResourcesService,
  mod10ErrorResponse,
  resolveMod10RequestContext,
} from '@/modules/resources/mod10-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod10RequestContext(req);
    const rows = await getMod10ResourcesService().listCapacityLedger(ctx);
    return NextResponse.json({ ledger: rows }, { status: 200 });
  } catch (err) {
    return mod10ErrorResponse(err);
  }
}
