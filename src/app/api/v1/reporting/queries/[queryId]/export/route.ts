import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ queryId: string }> }
) {
  try {
    const { queryId } = await params;
    const { ctx, rights } = await resolveMod16RequestContext(req);
    const body = (await req.json().catch(() => ({}))) as {
      parameters?: Record<string, unknown>;
      format?: 'CSV' | 'XLSX' | 'PDF';
      sheetName?: string;
    };

    const exported = await getMod16ReportingService().exportQueryStream(ctx, {
      queryId: Number(queryId),
      parameters: body.parameters,
      format: body.format ?? 'CSV',
      sheetName: body.sheetName,
      rights,
    });

    return new NextResponse(new Uint8Array(exported.buffer), {
      status: 200,
      headers: {
        'Content-Type': exported.contentType,
        'Content-Disposition': `attachment; filename="${exported.filename}"`,
        'X-Row-Count': String(exported.rowCount),
      },
    });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
