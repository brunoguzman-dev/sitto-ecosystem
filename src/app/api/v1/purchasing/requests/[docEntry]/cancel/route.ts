import { NextRequest, NextResponse } from 'next/server';
import {
  getMod06PurchasingService,
  mod06ErrorResponse,
  resolveMod06RequestContext,
} from '@/modules/purchasing/mod06-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { docEntry: string } }
) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const body = await req.json().catch(() => ({}));
    const action = body.action === 'CLOSE' ? 'CLOSE' : 'CANCEL';
    const res = await getMod06PurchasingService().cancelOrCloseRequest(
      ctx,
      Number(params.docEntry),
      action
    );
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}
