import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import type { CrmQualifyLeadInput } from '@/modules/crm/crm-standalone-domain';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ bpId: string }> }
) {
  try {
    const { bpId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as CrmQualifyLeadInput;
    const result = await getMod03CrmService().qualifyLead(ctx, Number(bpId), body);
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
