import { NextRequest, NextResponse } from 'next/server';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';
import type { Mod16ReportingPgService } from '@/modules/reporting/reporting-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    assertErpPermissions(ctx, ['RPT.STANDARD.READ']);
    const service = getMod16ReportingService();
    const kpis = await service.listKpis(ctx);
    const evaluated = await Promise.all(kpis.map((k) => service.evaluateKpi(ctx, k.kpiId)));
    return NextResponse.json({ kpis, evaluated }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    assertErpPermissions(ctx, ['RPT.STANDARD.READ', 'ADM.COMPANY.MANAGE']);
    const body = (await req.json().catch(() => ({}))) as Parameters<
      Mod16ReportingPgService['createKpi']
    >[1];
    const kpi = await getMod16ReportingService().createKpi(ctx, body);
    const evaluation = await getMod16ReportingService().evaluateKpi(ctx, kpi.kpiId);
    return NextResponse.json({ kpi, evaluation }, { status: 201 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
