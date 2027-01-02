import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import type { Mod03CrmPgService } from '@/modules/crm/mod03-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ bpId: string }> }
) {
  try {
    const { bpId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const persons = await getMod03CrmService().listContactPersons(ctx, Number(bpId));
    return NextResponse.json(
      { persons },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ bpId: string }> }
) {
  try {
    const { bpId } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod03CrmPgService['createContactPerson']
    >[2];
    const person = await getMod03CrmService().createContactPerson(
      ctx,
      Number(bpId),
      body
    );
    return NextResponse.json(
      { person },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
