import { NextRequest, NextResponse } from 'next/server';
import {
  getMod06PurchasingService,
  mod06ErrorResponse,
  resolveMod06RequestContext,
} from '@/modules/purchasing/mod06-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { rfqGroupNum: string } }
) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const res = await getMod06PurchasingService().compareRfqGroup(
      ctx,
      decodeURIComponent(params.rfqGroupNum)
    );
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}
