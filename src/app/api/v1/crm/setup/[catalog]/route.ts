import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod03RequestContext(req);
    const catalogs = await getMod03CrmService().listSetupCatalogs(ctx);
    return NextResponse.json({ catalogs }, { status: 200 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ catalog: string }> }
) {
  try {
    const { catalog } = await params;
    const { ctx } = await resolveMod03RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const created = await getMod03CrmService().createCatalogItem(ctx, catalog, body);
    return NextResponse.json({ item: created }, { status: 201 });
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
