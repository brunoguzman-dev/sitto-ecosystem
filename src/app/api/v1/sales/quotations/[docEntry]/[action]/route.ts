import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { docEntry: string; action: string } }
) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const action = params.action === 'cancel' ? 'cancel' : 'close';
    const item = await getMod05Service().closeOrCancelQuotation(
      ctx,
      Number(params.docEntry),
      action
    );
    return NextResponse.json({ item }, { status: 200 });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
