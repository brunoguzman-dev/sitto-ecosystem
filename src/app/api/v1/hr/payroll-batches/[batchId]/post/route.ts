import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { batchId: string } }
) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    const res = await getMod14Service().postPayrollBatch(ctx, Number(params.batchId));
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
