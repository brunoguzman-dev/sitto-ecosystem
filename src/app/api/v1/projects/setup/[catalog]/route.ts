import { NextRequest, NextResponse } from 'next/server';
import { Mod15ApiError, type ProjectSetupCatalog } from '@/modules/projects/mod15-shared';
import {
  getMod15Service,
  mod15ErrorResponse,
  resolveMod15RequestContext,
} from '@/modules/projects/mod15-http';

export const dynamic = 'force-dynamic';

const VALID_CATALOGS = new Set<string>([
  'financial-projects',
  'stages',
  'tasks',
  'issue-areas',
]);

export async function GET(
  req: NextRequest,
  { params }: { params: { catalog: string } }
) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    if (!VALID_CATALOGS.has(params.catalog)) {
      throw new Mod15ApiError(404, 'PRJ_UNKNOWN_CATALOG', `Catálogo '${params.catalog}' no existe.`);
    }
    const rows = await getMod15Service().listSetupCatalog(
      ctx,
      params.catalog as ProjectSetupCatalog
    );
    return NextResponse.json({ rows }, { status: 200 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { catalog: string } }
) {
  try {
    const { ctx } = await resolveMod15RequestContext(req);
    if (!VALID_CATALOGS.has(params.catalog)) {
      throw new Mod15ApiError(404, 'PRJ_UNKNOWN_CATALOG', `Catálogo '${params.catalog}' no existe.`);
    }
    const body = await req.json();
    const item = await getMod15Service().upsertSetupCatalog(
      ctx,
      params.catalog as ProjectSetupCatalog,
      body
    );
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return mod15ErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { catalog: string } }
) {
  return POST(req, { params });
}
