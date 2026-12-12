import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  createWorkItemTypeProperty,
  deleteWorkItemTypeProperty,
  updateWorkItemTypeProperty,
} from '@/modules/workspaces/workspaces-workflows-pg.service';
import type { WorkItemPropertyType } from '@/modules/workspaces/workspaces-rbac';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { projectId: string; typeId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.types.properties.create' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);
    const property = await createWorkItemTypeProperty({
      projectId: context.params.projectId,
      typeId: context.params.typeId,
      sittoAccountId: actor.sittoAccountId,
      displayName: String(body?.displayName ?? ''),
      propKey: typeof body?.propKey === 'string' ? body.propKey : undefined,
      description: typeof body?.description === 'string' ? body.description : undefined,
      propertyType: String(body?.propertyType ?? 'TEXT') as WorkItemPropertyType,
      options: Array.isArray(body?.options) ? (body.options as string[]) : undefined,
      isRequired: typeof body?.isRequired === 'boolean' ? body.isRequired : undefined,
    });
    return NextResponse.json({ ok: true, property, meta: { requestId } }, { status: 201 });
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: { projectId: string; typeId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.types.properties.update' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<Record<string, unknown>>(req);
    const property = await updateWorkItemTypeProperty({
      projectId: context.params.projectId,
      typeId: context.params.typeId,
      propertyId: String(body?.propertyId ?? ''),
      sittoAccountId: actor.sittoAccountId,
      displayName: typeof body?.displayName === 'string' ? body.displayName : undefined,
      description: typeof body?.description === 'string' ? body.description : undefined,
      options: Array.isArray(body?.options) ? (body.options as string[]) : undefined,
      isRequired: typeof body?.isRequired === 'boolean' ? body.isRequired : undefined,
      isActive: typeof body?.isActive === 'boolean' ? body.isActive : undefined,
    });
    return NextResponse.json({ ok: true, property, meta: { requestId } }, { status: 200 });
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: { projectId: string; typeId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.types.properties.delete' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const propertyId = req.nextUrl.searchParams.get('propertyId') ?? '';
    await deleteWorkItemTypeProperty({
      projectId: context.params.projectId,
      typeId: context.params.typeId,
      propertyId,
      sittoAccountId: actor.sittoAccountId,
    });
    return NextResponse.json({ ok: true, meta: { requestId } }, { status: 200 });
  });
}
