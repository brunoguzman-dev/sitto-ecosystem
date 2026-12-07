import { NextRequest, NextResponse } from 'next/server';
import { Mod14ApiError, type HrSetupCatalogName } from '@/modules/hr/mod14-shared';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';

export const dynamic = 'force-dynamic';

const VALID_CATALOGS = new Set<string>([
  'positions',
  'statuses',
  'termination-reasons',
  'education-types',
  'roles',
  'teams',
  'absence-types',
  'timesheet-activities',
  'holidays',
]);

export async function GET(
  req: NextRequest,
  { params }: { params: { catalog: string } }
) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    if (!VALID_CATALOGS.has(params.catalog)) {
      throw new Mod14ApiError(404, 'HR_UNKNOWN_CATALOG', `Catálogo '${params.catalog}' no existe.`);
    }
    if (params.catalog === 'holidays') {
      const ov = await getMod14Service().getOverview(ctx);
      return NextResponse.json({ rows: ov.holidays }, { status: 200 });
    }
    const rows = await getMod14Service().listSetupCatalog(
      ctx,
      params.catalog as HrSetupCatalogName
    );
    return NextResponse.json({ rows }, { status: 200 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { catalog: string } }
) {
  try {
    const { ctx } = await resolveMod14RequestContext(req);
    if (!VALID_CATALOGS.has(params.catalog)) {
      throw new Mod14ApiError(404, 'HR_UNKNOWN_CATALOG', `Catálogo '${params.catalog}' no existe.`);
    }
    const body = await req.json();
    if (params.catalog === 'holidays') {
      const item = await getMod14Service().upsertHoliday(ctx, body);
      return NextResponse.json({ item }, { status: 201 });
    }
    const item = await getMod14Service().upsertSetupCatalog(
      ctx,
      params.catalog as HrSetupCatalogName,
      body
    );
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { catalog: string } }
) {
  return POST(req, { params });
}
