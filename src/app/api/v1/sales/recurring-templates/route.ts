import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const items = await getMod05Service().listRecurringTemplates(ctx);
    return NextResponse.json({ items }, { status: 200 });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const body = await req.json();
    const item = await getMod05Service().createRecurringTemplate(ctx, body);
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
