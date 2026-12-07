import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import type { Mod03CrmPgService } from '@/modules/crm/mod03-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod03RequestContext(req);
    const targetGroups = await getMod03CrmService().listTargetGroups(ctx);
    return NextResponse.json({ targetGroups }, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod03CrmPgService['createTargetGroup']
    >[1];
    const targetGroup = await getMod03CrmService().createTargetGroup(ctx, body);
    return NextResponse.json({ targetGroup }, { status: 201 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
