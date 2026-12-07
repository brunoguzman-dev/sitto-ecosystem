import { NextRequest, NextResponse } from 'next/server';
import {
  getMod16ReportingService,
  reportingErrorResponse,
  resolveMod16RequestContext,
} from '@/modules/reporting/reporting-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx, rights } = await resolveMod16RequestContext(req);
    const url = new URL(req.url);
    const query = url.searchParams.get('q') ?? '';
    const typesRaw = url.searchParams.get('types');
    const types = typesRaw
      ? typesRaw
          .split(',')
          .map((t) => Number(t.trim()))
          .filter((n) => Number.isFinite(n) && n > 0)
      : undefined;
    const top = url.searchParams.get('top') ? Number(url.searchParams.get('top')) : 20;

    const results = await getMod16ReportingService().searchGlobal(ctx, {
      query,
      types,
      top,
      rights,
    });
    return NextResponse.json({ results }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod16RequestContext(req);
    const indexed = await getMod16ReportingService().reindexCompanyEntities(ctx);
    return NextResponse.json({ indexed }, { status: 200 });
  } catch (err) {
    return reportingErrorResponse(err);
  }
}
