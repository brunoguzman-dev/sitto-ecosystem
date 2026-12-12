import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBody,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { saveWorkflowTransitions } from '@/modules/workspaces/workspaces-workflows-pg.service';
import type { ProjectRole } from '@/modules/workspaces/workspaces-rbac';

export const dynamic = 'force-dynamic';

export async function PUT(
  req: NextRequest,
  context: { params: { projectId: string; workflowId: string } }
) {
  return withWorkspacesRoute(req, { routeName: 'workspaces.projects.workflows.transitions.put' }, async ({ requestId }) => {
    const actor = await resolveVerifiedWorkspaceActor(req);
    const body = await parseJsonBody<{
      transitions?: Array<{
        fromColumnId: string;
        toColumnId: string;
        label?: string;
        allowedRoles?: ProjectRole[];
        requireAssignee?: boolean;
        requireEstimate?: boolean;
        requireComment?: boolean;
      }>;
    }>(req);

    const workflow = await saveWorkflowTransitions({
      projectId: context.params.projectId,
      workflowId: context.params.workflowId,
      sittoAccountId: actor.sittoAccountId,
      transitions: Array.isArray(body?.transitions) ? body.transitions : [],
    });

    return NextResponse.json({ ok: true, workflow, meta: { requestId } }, { status: 200 });
  });
}
