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
    const service = getMod16ReportingService();

    const catalog = await service.listStandardCatalog(ctx);
    const [
      categories,
      savedQueries,
      executionLogs,
      layouts,
      layoutDefaults,
      printSequences,
      semanticModels,
      kpis,
      dashboards,
      schedulesState,
      aiHistory,
      operationalPulse,
    ] = await Promise.all([
      service.listCategories(ctx),
      service.listSavedQueries(ctx),
      service.listExecutionLogs(ctx, 25),
      service.listLayouts(ctx),
      service.listLayoutDefaults(ctx),
      service.listPrintSequences(ctx),
      service.listSemanticModels(ctx),
      service.listKpis(ctx),
      service.listDashboards(ctx),
      service.listSchedules(ctx),
      service.listAiHistory(ctx, 20),
      service.getOperationalPulse(ctx),
    ]);

    const evaluatedKpis = await Promise.all(
      kpis.map((k) => service.evaluateKpi(ctx, k.kpiId))
    );

    return NextResponse.json(
      {
        companyId: ctx.companyId,
        catalog,
        categories,
        savedQueries,
        executionLogs,
        layouts,
        layoutDefaults,
        printSequences,
        semanticModels,
        kpis,
        evaluatedKpis,
        dashboards,
        schedules: schedulesState.schedules,
        scheduleRuns: schedulesState.runs,
        aiHistory,
        operationalPulse,
      },
      { status: 200 }
    );
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
