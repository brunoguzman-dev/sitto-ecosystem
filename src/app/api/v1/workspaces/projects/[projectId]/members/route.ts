import { NextRequest, NextResponse } from 'next/server';
import { resolveDbSessionFromRequest } from '@/iam/iam-postgres.service';
import {
  addProjectMemberByIdentifier,
  listProjectMembers,
  removeProjectMember,
  updateProjectMember,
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
    const members = await listProjectMembers({
      projectId: context.params.projectId,
      sittoAccountId: session.account.sittoAccountId,
    });
    return NextResponse.json(
      { ok: true, members },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => {
      throw new WorkspacesPgError(400, 'INVALID_JSON', 'Cuerpo JSON inválido.');
    });

    const member = await addProjectMemberByIdentifier({
      projectId: context.params.projectId,
      actorAccountId: session.account.sittoAccountId,
      identifier: body?.identifier ?? body?.handle ?? body?.email,
      projectRole: body?.projectRole,
      workModality: body?.workModality,
      weeklySchedule: body?.weeklySchedule,
    });

    return NextResponse.json(
      { ok: true, member },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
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

    const member = await updateProjectMember({
      projectId: context.params.projectId,
      actorAccountId: session.account.sittoAccountId,
      targetAccountId: body?.sittoAccountId ?? session.account.sittoAccountId,
      projectRole: body?.projectRole,
      workModality: body?.workModality,
      weeklySchedule: body?.weeklySchedule,
    });

    return NextResponse.json(
      { ok: true, member },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: { projectId: string } }
) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const targetAccountId =
      req.nextUrl.searchParams.get('sittoAccountId') ??
      body?.sittoAccountId ??
      '';

    await removeProjectMember({
      projectId: context.params.projectId,
      actorAccountId: session.account.sittoAccountId,
      targetAccountId,
    });

    return NextResponse.json(
      { ok: true },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return workspacesPgErrorResponse(err);
  }
}
