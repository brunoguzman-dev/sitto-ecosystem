export interface OverviewUserProfile {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  rolOperativo: string | null;
  needsClientRefresh?: boolean;
}

export interface OverviewWorkSummary {
  activeProjectCount: number;
  assignedOpenCount: number;
  overdueCount: number;
  dueTodayCount: number;
  recentProjects: Array<{
    projectId: string;
    name: string;
    identifier: string;
    openCount: number;
  }>;
}

export interface OverviewConnectSummary {
  totalContacts: number;
  pendingAllyConfirmations: number;
  verifiedClientUses: number;
  allyPendingInbox: number;
  isVerifiedAlly: boolean;
  ownedAlliesCount: number;
  recentContacts: Array<{
    contactEventId: string;
    listingTitle: string;
    listingSlug: string;
    allyName: string;
    status: string;
  }>;
}
