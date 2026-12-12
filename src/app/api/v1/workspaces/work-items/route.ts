import { NextRequest, NextResponse } from 'next/server';
import {
  parsePaginationParams,
  resolveVerifiedWorkspaceActor,
  resolveWorkspaceScope,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  listWorkspaceWorkItems,
  type WorkspaceWorkScope,
} from '@/modules/workspaces/workspaces-work-pg.service';
import type { StateGroup, TaskPriority } from '@/modules/workspaces/workspaces-rbac';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.work_items.list' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const scope = resolveWorkspaceScope(req, actor);
    const sp = req.nextUrl.searchParams;
    const { limit, offset } = parsePaginationParams(req, 60, 120);

    const viewScope = (sp.get('viewScope')?.toUpperCase() || 'ALL') as WorkspaceWorkScope;
    const projectId = sp.get('projectId') ?? undefined;
    const stateGroup = (sp.get('stateGroup')?.toUpperCase() || undefined) as StateGroup | undefined;
    const priority = (sp.get('priority')?.toUpperCase() || undefined) as TaskPriority | undefined;
    const search = sp.get('search') ?? undefined;

    const result = await listWorkspaceWorkItems({
      sittoAccountId: actor.sittoAccountId,
      scope,
      projectId,
      viewScope,
      stateGroup,
      priority,
      search,
      limit,
      offset,
    });

    return NextResponse.json({ ok: true, ...result, meta: { requestId } }, { status: 200 });
  });
}
