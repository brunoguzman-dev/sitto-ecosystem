import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ oppId: string }> }
) {
  try {
    const { oppId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const opportunity = await getMod03CrmService().reopenOpportunity(ctx, Number(oppId));
    return NextResponse.json({ opportunity }, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
