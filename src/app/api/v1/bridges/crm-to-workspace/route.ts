import { NextRequest, NextResponse } from 'next/server';
import {
  buildCrmOpportunityProjectRef,
  buildWorkspaceProjectPayloadFromOpportunity,
} from '@/modules/bridges/ecosystem-bridges-domain';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';
import {
  assertVerifiedOrgScope,
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import {
  createProject,
  listMyProjects,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(
    req,
    { routeName: 'bridges.crm_to_workspace.get' },
    async () => {
      const oppId = Number(req.nextUrl.searchParams.get('oppId'));
      if (!Number.isInteger(oppId) || oppId <= 0) {
        return NextResponse.json(
          { ok: false, code: 'INVALID_OPP_ID', detail: 'oppId inválido.' },
          { status: 400 }
        );
      }

      const [actor, { ctx }] = await Promise.all([
        resolveVerifiedWorkspaceActor(req),
        resolveMod03RequestContext(req),
      ]);

      const expectedRef = buildCrmOpportunityProjectRef(ctx.companyId, oppId);
      const projects = await listMyProjects(actor.sittoAccountId, {
        limit: 100,
        offset: 0,
      });
      const linkedProject =
        projects.find((p) => p.erpProjectRef === expectedRef) ?? null;

      return NextResponse.json(
        {
          ok: true,
          linkedProject,
          companies: actor.companies,
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  );
}

export async function POST(req: NextRequest) {
  return withWorkspacesRoute(
    req,
    { routeName: 'bridges.crm_to_workspace.create' },
    async () => {
      const body = (await req.json().catch(() => ({}))) as {
        oppId?: number;
        orgId?: string | null;
        includeBudget?: boolean;
      };
      const oppId = Number(body.oppId);
      if (!Number.isInteger(oppId) || oppId <= 0) {
        return NextResponse.json(
          { ok: false, code: 'INVALID_OPP_ID', detail: 'oppId inválido.' },
          { status: 400 }
        );
      }

      const [actor, { ctx }] = await Promise.all([
        resolveVerifiedWorkspaceActor(req),
        resolveMod03RequestContext(req),
      ]);

      const orgId = assertVerifiedOrgScope(
        actor,
        typeof body.orgId === 'string' ? body.orgId : null
      );

      let opp;
      try {
        opp = await getMod03CrmService().getOpportunity(ctx, oppId);
      } catch (err) {
        return mod03ErrorResponse(err);
      }

      const expectedRef = buildCrmOpportunityProjectRef(ctx.companyId, oppId);
      const projects = await listMyProjects(actor.sittoAccountId, {
        orgId: orgId ?? null,
        personalOnly: !orgId,
        limit: 100,
        offset: 0,
      });
      const existing = projects.find((p) => p.erpProjectRef === expectedRef) ?? null;
      if (existing) {
        return NextResponse.json(
          { ok: true, alreadyExisted: true, project: existing },
          { status: 200, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const payload = buildWorkspaceProjectPayloadFromOpportunity(opp, {
        orgId,
        includeBudget: body.includeBudget === true,
      });
      const project = await createProject({
        sittoAccountId: actor.sittoAccountId,
        name: payload.name,
        code: payload.code,
        description: payload.description,
        orgId: payload.orgId,
        targetDate: payload.targetDate,
        erpProjectRef: payload.erpProjectRef,
        ...(payload.budgetPyg !== undefined ? { budgetPyg: payload.budgetPyg } : {}),
      });

      await getMod03CrmService().updateOpportunity(ctx, oppId, {
        projectCode: project.code,
      });

      return NextResponse.json(
        { ok: true, alreadyExisted: false, project },
        { status: 201, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  );
}
