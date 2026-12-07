import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import {
  getProjectDetail,
  updateProject,
  WorkspacesPgError,
  workspacesPgErrorResponse,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const detail = await getProjectDetail({
      projectId: context.params.projectId,
      sittoAccountId: session.account.sittoAccountId,
    });
    return NextResponse.json(
      { ok: true, ...detail },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    const project = await updateProject({
      projectId: context.params.projectId,
      sittoAccountId: session.account.sittoAccountId,
      name: body?.name,
      description: body?.description,
      color: body?.color,
      status: body?.status,
      budgetPyg: body?.budgetPyg,
    });

    return NextResponse.json(
      { ok: true, project },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
