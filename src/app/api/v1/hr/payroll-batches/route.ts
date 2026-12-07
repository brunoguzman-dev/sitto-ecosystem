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
    const batches = await getMod14Service().listPayrollBatches(ctx);
    return NextResponse.json({ batches }, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const body = await req.json();
    const batch = await getMod14Service().createOrUpdatePayrollBatch(ctx, body);
    return NextResponse.json({ batch }, { status: 201 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const body = await req.json();
    const batch = await getMod14Service().createOrUpdatePayrollBatch(ctx, body);
    return NextResponse.json({ batch }, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
