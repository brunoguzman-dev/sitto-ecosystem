import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const categories = await getMod16ReportingService().listCategories(ctx);
    return NextResponse.json({ categories }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      name?: string;
      permissionGroupMask?: number;
    };
    const category = await getMod16ReportingService().createCategory(ctx, {
      name: String(body.name ?? ''),
      permissionGroupMask: body.permissionGroupMask,
    });
    return NextResponse.json({ category }, { status: 201 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
