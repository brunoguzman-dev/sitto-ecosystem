import { NextRequest, NextResponse } from 'next/server';
import { getMod02Pool, withMod02CompanyTx } from '@/modules/finance/mod02-db';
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

    const [catalogs, opportunities, activities, targetGroups, campaigns, businessPartners] =
      await Promise.all([
        service.listSetupCatalogs(ctx),
        service.listOpportunities(ctx),
        service.listActivities(ctx, { viewerUserId }),
        service.listTargetGroups(ctx),
        service.listCampaigns(ctx),
        withMod02CompanyTx(getMod02Pool(), ctx, async (client) => {
          const r = await client.query(
            `SELECT bp_id, bp_code, bp_name, bp_type, consent_marketing, email, phone
             FROM bp_master WHERE company_id = $1 ORDER BY bp_id ASC`,
            [ctx.companyId]
          );
          return r.rows.map((b) => ({
            bpId: Number(b.bp_id),
            bpCode: String(b.bp_code),
            bpName: String(b.bp_name),
            bpType: String(b.bp_type),
            consentMarketing: b.consent_marketing !== false,
            email: b.email ? String(b.email) : null,
            phone: b.phone ? String(b.phone) : null,
          }));
        }),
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
      },
      { status: 200 }
    );
  } catch (err) {
    return mod03ErrorResponse(err);
  }
}
