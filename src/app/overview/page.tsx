import React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SittoOverviewClient } from '@/components/overview/SittoOverviewClient';
import type {
  OverviewConnectSummary,
  OverviewWorkSummary,
} from '@/components/overview/overview-types';
import { getSittoServerSession } from '@/iam/server-session';
import { resolveOverviewMetadata } from '@/lib/sitto-metadata';
import { getConnectActivityOverview } from '@/modules/connect/connect-activity-pg.service';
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

  const [workSnapshot, connectOverview] = await Promise.all([
    getMyWorkSnapshot({
      sittoAccountId: session.sittoAccountId,
      orgIds: session.orgIds,
    }).catch(() => null),
    getConnectActivityOverview(session.sittoAccountId).catch(() => null),
  ]);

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
    />
  );
}
