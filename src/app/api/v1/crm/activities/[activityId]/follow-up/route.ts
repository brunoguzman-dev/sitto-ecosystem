import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import type { Mod03CrmPgService } from '@/modules/crm/mod03-postgres.service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ activityId: string }> }
) {
  try {
    const { activityId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod03CrmPgService['createFollowUpActivity']
    >[2];
    const activity = await getMod03CrmService().createFollowUpActivity(
      ctx,
      Number(activityId),
      body
    );
    return NextResponse.json({ activity }, { status: 201 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
