import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const result = await getMod14Service().billTimeSheetsToInvoice(ctx, body);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
