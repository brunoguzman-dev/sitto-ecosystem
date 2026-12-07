import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ objType: string; docEntry: string }> }
) {
  try {
    const { objType, docEntry } = await params;
    const { ctx } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      bpId?: number | null;
      branchId?: number | null;
      layoutId?: number | null;
      docSubtype?: string;
      format?: 'PDF' | 'ZPL' | 'HTML';
    };

    const rendered = await getMod16ReportingService().renderDocument(ctx, {
      objType: Number(objType),
      docEntry,
      bpId: body.bpId,
      branchId: body.branchId,
      layoutId: body.layoutId,
      docSubtype: body.docSubtype,
      format: body.format,
    });
    return NextResponse.json(rendered, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
