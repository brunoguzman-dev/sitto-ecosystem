import { NextRequest, NextResponse } from 'next/server';
import {
  getMod06PurchasingService,
  mod06ErrorResponse,
  resolveMod06RequestContext,
} from '@/modules/purchasing/mod06-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { rfqGroupNum: string } }
) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const body = await req.json();
    const res = await getMod06PurchasingService().awardRfqGroup(
      ctx,
      decodeURIComponent(params.rfqGroupNum),
      body
    );
    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}
