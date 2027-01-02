import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';

export const dynamic = 'force-dynamic';

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ bpId: string; contactId: string }> }
) {
  try {
    const { bpId, contactId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const result = await getMod03CrmService().deleteContactPerson(
      ctx,
      Number(bpId),
      Number(contactId)
    );
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
