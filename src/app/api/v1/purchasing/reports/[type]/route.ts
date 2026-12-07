import { NextRequest, NextResponse } from 'next/server';
import {
  getMod06PurchasingService,
  mod06ErrorResponse,
  resolveMod06RequestContext,
} from '@/modules/purchasing/mod06-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { type: string } }
) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const res = await getMod06PurchasingService().getReport(ctx, params.type);
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { type: string } }
) {
  return GET(req, { params });
}
