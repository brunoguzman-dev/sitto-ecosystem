import { NextRequest, NextResponse } from 'next/server';
import {
  getMod03CrmService,
  mod03ErrorResponse,
  resolveMod03RequestContext,
} from '@/modules/crm/mod03-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx, viewerUserId } = await resolveMod03RequestContext(req);
    const service = getMod03CrmService();

    const [catalogs, opportunities, activities, targetGroups, campaigns, businessPartners, teamMembers] =
      await Promise.all([
        service.listSetupCatalogs(ctx),
        service.listOpportunities(ctx),
        service.listActivities(ctx, { viewerUserId }),
        service.listTargetGroups(ctx),
        service.listCampaigns(ctx),
        service.listScopedBusinessPartners(ctx, { limit: 100 }),
        service.listTeamMembers(ctx),
      ]);

    return NextResponse.json(
      {
        companyId: ctx.companyId,
        catalogs,
        opportunities,
        activities,
        targetGroups,
        campaigns,
        businessPartners,
        teamMembers,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
