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
    const body = (await req.json().catch(() => ({}))) as {
      taxId?: string;
      billingAddress?: string;
    };
    const result = await getMod03CrmService().convertLeadToCustomer(ctx, Number(oppId), body);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
