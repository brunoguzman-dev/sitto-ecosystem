import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import {
  isSittoCrmRouteAccessible,
  isSittoErpRouteAccessible,
} from '@/lib/sitto-public-flags';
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
  const erpAccessible = isSittoErpRouteAccessible();
  const crmAccessible = isSittoCrmRouteAccessible();
  const erpHref = erpSummary?.activeCompanyName
    ? erpSummary.landingRoute || '/erp'
    : '/erp/gate';

  return (
    <section className="sitto-fade-up pb-5 sm:pb-7 border-b border-[var(--studio-border)]">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-5">
        <div className="flex items-center gap-3 min-w-0">
          <SittoUserAvatar
            name={user.fullName}
            avatarUrl={user.avatarUrl}
            size="md"
            className="w-10 h-10 sm:w-11 sm:h-11 text-sm shrink-0"
          />
          <div className="space-y-0.5 min-w-0">
            <h1 className="text-[1.45rem] sm:text-[2rem] font-bold tracking-[-0.035em] leading-[1.08] text-[var(--studio-ink)] truncate">
              Hola, {firstName}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--studio-muted)] truncate">
              Workspace, Connect, CRM y Sitto ERP
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
          <Link
            href="/workspaces"
            className="sitto-motion-btn inline-flex min-h-[42px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white dark:text-zinc-950 whitespace-nowrap"
          >
            <span>Abrir Workspace</span>
            <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
          </Link>

          {crmAccessible && (
            <Link
              href="/crm"
              className="sitto-motion-btn inline-flex min-h-[42px] w-full sm:w-auto items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--studio-ink)] whitespace-nowrap"
            >
              Abrir CRM
            </Link>
          )}

          {erpAccessible && (
            <Link
              href={erpHref}
              className="sitto-motion-btn inline-flex min-h-[42px] w-full sm:w-auto items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-[var(--studio-ink)] whitespace-nowrap"
            >
              {erpSummary?.activeCompanyName ? 'Ir a Sitto ERP' : 'Acceso ERP'}
            </Link>
          )}

          <Link
            href="/connect"
            className="sitto-motion-btn inline-flex min-h-[42px] w-full sm:w-auto items-center justify-center rounded-xl border border-[var(--studio-border)] bg-transparent hover:bg-[var(--studio-elevated)] px-3.5 py-2 text-xs sm:text-sm font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] whitespace-nowrap"
          >
            Explorar Connect
          </Link>
        </div>
      </div>
    </section>
  );
}
