import { NextRequest, NextResponse } from 'next/server';
import {
  getMod07Service,
  mod07ErrorResponse,
  resolveMod07RequestContext,
} from '@/modules/mdm/mod07-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { reconNum: string } }
) {
  try {
    const { ctx } = await resolveMod07RequestContext(req);
    const res = await getMod07Service().cancelInternalReconciliation(
      ctx,
      Number(params.reconNum)
    );
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod07ErrorResponse(err);
  }
}
