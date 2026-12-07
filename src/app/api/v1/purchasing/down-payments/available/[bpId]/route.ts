import { NextRequest, NextResponse } from 'next/server';
import {
  getMod06PurchasingService,
  mod06ErrorResponse,
  resolveMod06RequestContext,
} from '@/modules/purchasing/mod06-http';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { bpId: string } }
) {
  try {
    const { ctx } = await resolveMod06RequestContext(req);
    const rows = await getMod06PurchasingService().listAvailableDownPayments(
      ctx,
      Number(params.bpId)
    );
    return NextResponse.json({ availableDownPayments: rows }, { status: 200 });
  } catch (err) {
    return mod06ErrorResponse(err);
  }
}
