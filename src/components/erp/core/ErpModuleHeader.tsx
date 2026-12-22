'use client';

import React from 'react';
import Link from 'next/link';

export interface ErpModuleTabItem {
  href: string;
  label: string;
}

interface ErpModuleHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}

export function ErpModuleHeader({
  title,
  subtitle,
  actions,
  children,
}: ErpModuleHeaderProps) {
  return (
    <header className="space-y-3 border-b border-[var(--studio-border)] pb-0">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-2">
        <div className="min-w-0 space-y-0.5">
          <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.025em] text-[var(--studio-ink)] leading-tight truncate">
            {title}
          </h1>
          {subtitle && (
            <p className="text-[12.5px] sm:text-[13px] text-[var(--studio-muted)] leading-snug max-w-3xl">
              {subtitle}
            </p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {actions}
          </div>
        )}
      </div>
      {children}
    </header>
  );
}

interface ErpModuleSubNavProps {
  ariaLabel: string;
  pathname: string;
  tabs: ErpModuleTabItem[];
  matchPrefix?: boolean;
}

export function ErpModuleSubNav({
  ariaLabel,
  pathname,
  tabs,
  matchPrefix = false,
}: ErpModuleSubNavProps) {
  const clean = pathname.replace(/\/+$/, '');
  return (
    <nav
      aria-label={ariaLabel}
      className="flex items-center gap-1 overflow-x-auto no-scrollbar -mb-px"
    >
      {tabs.map((tab) => {
        const active =
          clean === tab.href ||
          (matchPrefix && tab.href !== clean && clean.startsWith(`${tab.href}/`));
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={`min-h-[38px] px-3 inline-flex items-center border-b-2 text-[12.5px] font-medium whitespace-nowrap transition-colors ${
              active
                ? 'border-[#6E8B14] text-[var(--studio-ink)] font-semibold'
                : 'border-transparent text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:border-[var(--studio-border)]'
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
