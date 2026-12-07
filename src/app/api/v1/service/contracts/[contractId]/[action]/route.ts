import { NextRequest, NextResponse } from 'next/server';
import {
  getMod13Service,
  mod13ErrorResponse,
  resolveMod13RequestContext,
} from '@/modules/service/mod13-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { contractId: string; action: string } }
) {
  try {
    const { ctx } = await resolveMod13RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const action = params.action as 'approve' | 'hold' | 'terminate' | 'renew';
    const contract = await getMod13Service().transitionContractStatus(
      ctx,
      Number(params.contractId),
      action,
      body
    );
    return NextResponse.json({ contract }, { status: 200 });
  } catch (err) {
    return mod13ErrorResponse(err);
  }
}
