import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import {
  createProject,
  listMyProjects,
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const projects = await listMyProjects(session.account.sittoAccountId);
    return NextResponse.json(
      {
        ok: true,
        projects,
        actorContext: {
          sittoAccountId: session.account.sittoAccountId,
          handle: session.account.handle,
          fullName: session.account.fullName,
          companies: session.companies.map((c) => ({
            orgId: c.orgId,
            legalName: c.legalName,
          })),
        },
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    const project = await createProject({
      sittoAccountId: session.account.sittoAccountId,
      name: body?.name,
      code: body?.code,
      description: body?.description,
      orgId: body?.orgId ?? null,
      color: body?.color,
      budgetPyg: body?.budgetPyg,
      initialModality: body?.initialModality,
    });

    return NextResponse.json(
      { ok: true, project },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
