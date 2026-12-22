import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import type {
  OverviewConnectSummary,
  OverviewErpSummary,
  OverviewUserProfile,
} from '@/components/overview/overview-types';

export function OverviewHeader({
  user,
  erpSummary,
}: {
  user: OverviewUserProfile;
  connectSummary?: OverviewConnectSummary;
  erpSummary?: OverviewErpSummary;
}) {
  const firstName = user.fullName.trim().split(/\s+/)[0] || user.handle;
  const erpHref = erpSummary?.activeCompanyName
    ? erpSummary.landingRoute || '/erp'
    : '/erp/gate';

  return (
    <section className="sitto-fade-up pb-7 sm:pb-8 border-b border-[var(--studio-border)]">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="flex items-center gap-3.5 min-w-0">
          <SittoUserAvatar
            name={user.fullName}
            avatarUrl={user.avatarUrl}
            size="md"
            className="w-11 h-11 text-sm shrink-0"
          />
          <div className="space-y-0.5 min-w-0">
            <h1 className="text-2xl sm:text-[2rem] font-bold tracking-[-0.035em] leading-[1.08] text-[var(--studio-ink)] truncate">
              Hola, {firstName}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--studio-muted)] truncate">
              Workspace, Connect, CRM y Sitto ERP en tu centro de control
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/workspaces"
            className="sitto-motion-btn inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-4 py-2 text-xs sm:text-sm font-semibold text-white dark:text-zinc-950"
          >
            <span>Abrir Workspace</span>
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </Link>

          <Link
            href="/crm"
            className="sitto-motion-btn inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--studio-ink)]"
          >
            Abrir CRM
          </Link>

          <Link
            href={erpHref}
            className="sitto-motion-btn inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--studio-ink)]"
          >
            {erpSummary?.activeCompanyName ? 'Ir a Sitto ERP' : 'Acceso ERP'}
          </Link>

          <Link
            href="/connect"
            className="sitto-motion-btn inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[var(--studio-border)] bg-transparent hover:bg-[var(--studio-elevated)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)]"
          >
            Explorar Connect
          </Link>
        </div>
      </div>
    </section>
  );
}
