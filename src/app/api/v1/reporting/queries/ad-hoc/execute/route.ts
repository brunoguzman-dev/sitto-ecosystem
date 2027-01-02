import { NextRequest, NextResponse } from 'next/server';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';
import {
  ReportingApiError,
  type QueryParamDef,
} from '@/modules/reporting/reporting-shared';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { ctx, rights } = await resolveMod16RequestContext(req);
    assertErpPermissions(ctx, ['RPT.STANDARD.READ']);
    if (
      ctx.roleCode &&
      ctx.roleCode !== 'OWNER_ADMIN' &&
      ctx.roleCode !== 'GENERAL_MANAGER'
    ) {
      throw new ReportingApiError(
        403,
        'RPT_ADHOC_ROLE_FORBIDDEN',
        'Solo Propietario/Admin o Gerente General pueden ejecutar consultas SQL ad-hoc.'
      );
    }
    const body = (await req.json().catch(() => ({}))) as {
      sqlText?: string;
      parametersSchema?: QueryParamDef[];
      parameters?: Record<string, unknown>;
      limit?: number;
      timeoutMs?: number;
      format?: 'JSON' | 'CSV' | 'XLSX' | 'PDF';
      sheetName?: string;
    };

    const service = getMod16ReportingService();
    if (body.format && body.format !== 'JSON') {
      const exported = await service.exportQueryStream(ctx, {
        sqlText: String(body.sqlText ?? ''),
        parameters: body.parameters,
        format: body.format,
        sheetName: body.sheetName,
        rights,
      });
      return new NextResponse(new Uint8Array(exported.buffer), {
        status: 200,
        headers: {
          'Cache-Control': 'no-store',
          'Content-Type': exported.contentType,
          'Content-Disposition': `attachment; filename="${exported.filename}"`,
          'X-Row-Count': String(exported.rowCount),
        },
      });
    }

    const result = await service.executeAdHocQuery(ctx, {
      sqlText: String(body.sqlText ?? ''),
      parametersSchema: body.parametersSchema,
      parameters: body.parameters,
      limit: body.limit,
      timeoutMs: body.timeoutMs,
      rights,
    });
    return NextResponse.json(result, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
