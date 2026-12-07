import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ tgId: string }> }
) {
  try {
    const { tgId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const targetGroup = await getMod03CrmService().evaluateTargetGroup(ctx, Number(tgId));
    return NextResponse.json({ targetGroup }, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
