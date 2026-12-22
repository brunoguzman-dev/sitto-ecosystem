import React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SittoOverviewClient } from '@/components/overview/SittoOverviewClient';
import type {
  OverviewConnectSummary,
  OverviewCrmSummary,
  OverviewErpSummary,
  OverviewWorkSummary,
} from '@/components/overview/overview-types';
import { getSittoServerSession } from '@/iam/server-session';
import { getMyProductEntitlements } from '@/iam/sitto-id-center-pg.service';
import { resolveOverviewMetadata } from '@/lib/sitto-metadata';
import { listMyErpCompanies } from '@/modules/administration/erp-governance-pg.service';
import { ERP_ROLE_MATRIX } from '@/modules/administration/erp-rbac-domain';
import { getConnectActivityOverview } from '@/modules/connect/connect-activity-pg.service';
import { getMod02Pool } from '@/modules/finance/mod02-db';
import { getMyWorkSnapshot } from '@/modules/workspaces/workspaces-projects-pg.service';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return resolveOverviewMetadata();
}

export default async function SittoOverviewRoute() {
  const session = await getSittoServerSession();
  if (!session) {
    redirect('/home');
  }

  const [workSnapshot, connectOverview, entitlements, erpCompanies] =
    await Promise.all([
      getMyWorkSnapshot({
        sittoAccountId: session.sittoAccountId,
        orgIds: session.orgIds,
      }).catch(() => null),
      getConnectActivityOverview(session.sittoAccountId).catch(() => null),
      getMyProductEntitlements(session.sittoAccountId).catch(() => null),
      listMyErpCompanies(session.sittoAccountId).catch(() => []),
    ]);

  const activeErp = erpCompanies[0] ?? null;
  const activeRoleMeta = activeErp ? ERP_ROLE_MATRIX[activeErp.roleCode] : null;

  const initialErpSummary: OverviewErpSummary = {
    canAccessErp: Boolean(
      entitlements?.canAccessErp || erpCompanies.length > 0
    ),
    canCreateErpCompany: Boolean(entitlements?.canCreateErpCompany),
    membershipsCount: erpCompanies.length,
    activeCompanyName: activeErp?.legalName ?? null,
    activeCompanyCode: activeErp?.companyCode ?? null,
    activeRoleCode: activeErp?.roleCode ?? null,
    activeRoleLabel: activeRoleMeta?.label ?? null,
    landingRoute: activeErp?.landingRoute ?? '/erp/gate',
    isTaxReady: Boolean(activeErp?.isTaxReady),
  };

  let initialCrmSummary: OverviewCrmSummary = {
    accessible: Boolean(activeErp),
    leadsCount: 0,
    openOpportunitiesCount: 0,
    urgentActivitiesCount: 0,
    recentOpportunities: [],
  };

  if (activeErp) {
    try {
      const mod02Pool = getMod02Pool();
      const cRes = await mod02Pool.query<{ company_id: number }>(
        `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
        [activeErp.companyCode]
      );
      if (cRes.rows.length > 0) {
        const mod02CompanyId = Number(cRes.rows[0].company_id);
        const [leadsRes, oppsRes, recentOppsRes, actRes] = await Promise.all([
          mod02Pool.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt FROM bp_master WHERE company_id = $1 AND UPPER(bp_type) = 'LEAD'`,
            [mod02CompanyId]
          ),
          mod02Pool.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt FROM crm_opportunities WHERE company_id = $1 AND status = 'OPEN'`,
            [mod02CompanyId]
          ),
          mod02Pool.query<{
            opp_id: number;
            name: string;
            status: string;
            currency_code: string;
            potential_amt_doc: string;
          }>(
            `SELECT opp_id, name, status, currency_code, potential_amt_doc::text
               FROM crm_opportunities
              WHERE company_id = $1 AND status = 'OPEN'
              ORDER BY opp_id DESC
              LIMIT 3`,
            [mod02CompanyId]
          ),
          mod02Pool
            .query<{ cnt: number }>(
              `SELECT COUNT(*)::int AS cnt
                 FROM crm_activities
                WHERE company_id = $1
                  AND is_closed = FALSE`,
              [mod02CompanyId]
            )
            .catch(() => ({ rows: [{ cnt: 0 }] })),
        ]);

        initialCrmSummary = {
          accessible: true,
          leadsCount: Number(leadsRes.rows[0]?.cnt ?? 0),
          openOpportunitiesCount: Number(oppsRes.rows[0]?.cnt ?? 0),
          urgentActivitiesCount: Number(actRes.rows[0]?.cnt ?? 0),
          recentOpportunities: recentOppsRes.rows.map((r) => ({
            oppId: Number(r.opp_id),
            name: String(r.name),
            status: String(r.status),
            currencyCode: String(r.currency_code ?? 'PYG'),
            potentialAmtDoc: String(r.potential_amt_doc ?? '0'),
          })),
        };
      }
    } catch {
      // Mantiene /overview operativo aun si la base CRM/Mod02 no tiene registros
    }
  }

  const initialWorkSummary: OverviewWorkSummary = {
    activeProjectCount: workSnapshot?.totals.activeProjectCount ?? 0,
    assignedOpenCount: workSnapshot?.totals.assignedOpenCount ?? 0,
    overdueCount: workSnapshot?.totals.overdueCount ?? 0,
    dueTodayCount: workSnapshot?.totals.dueTodayCount ?? 0,
    recentProjects: (workSnapshot?.activeProjects ?? []).slice(0, 4).map((proj) => ({
      projectId: proj.projectId,
      name: proj.name,
      identifier: proj.code,
      openCount: Math.max(0, proj.taskCount - proj.doneCount),
    })),
  };

  const initialConnectSummary: OverviewConnectSummary = {
    totalContacts: connectOverview?.counts.totalContacts ?? 0,
    pendingAllyConfirmations:
      connectOverview?.counts.pendingAllyConfirmations ?? 0,
    verifiedClientUses: connectOverview?.counts.verifiedClientUses ?? 0,
    allyPendingInbox: connectOverview?.counts.allyPendingInbox ?? 0,
    isVerifiedAlly: Boolean(
      connectOverview?.ownedAllies.some((a) => a.verifiedBadge)
    ),
    ownedAlliesCount: connectOverview?.ownedAllies.length ?? 0,
    recentContacts: (connectOverview?.clientItems ?? []).slice(0, 3).map((item) => ({
      contactEventId: item.contactEventId,
      listingTitle: item.listingTitle,
      listingSlug: item.listingSlug,
      allyName: item.allyDisplayName,
      status: item.confirmation?.status ?? 'CONTACTED',
    })),
  };

  return (
    <SittoOverviewClient
      user={{
        sittoAccountId: session.sittoAccountId,
        handle: session.handle,
        fullName: session.fullName,
        email: session.email,
        avatarUrl: session.avatarUrl,
        rolOperativo: session.rolOperativo,
        needsClientRefresh: session.needsClientRefresh,
      }}
      workSummary={initialWorkSummary}
      connectSummary={initialConnectSummary}
      crmSummary={initialCrmSummary}
      erpSummary={initialErpSummary}
    />
  );
}
