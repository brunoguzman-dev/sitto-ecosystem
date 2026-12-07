import { NextRequest, NextResponse } from 'next/server';
import {
  getMod06PurchasingService,
  mod06ErrorResponse,
  resolveMod06RequestContext,
} from '@/modules/purchasing/mod06-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const audit = await getMod06PurchasingService().runP2pIntegrityAudit(ctx);
    return NextResponse.json(audit, { status: 200 });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}

export async function GET(req: NextRequest) {
  return POST(req);
}
