import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ activityId: string }> }
) {
  try {
    const { activityId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const activity = await getMod03CrmService().closeActivity(ctx, Number(activityId));
    return NextResponse.json({ activity }, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
