'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';

export type GoldenArrowEntityType =
  | 'BP'
  | 'ITEM'
  | 'ACCOUNT'
  | 'WAREHOUSE'
  | 'PROJECT'
  | 'EMPLOYEE'
  | 'RESOURCE'
  | 'DOCUMENT';

const DEFAULT_ROUTE_MAP: Record<GoldenArrowEntityType, string> = {
  BP: '/erp/business-partners/master',
  ITEM: '/erp/inventory/items',
  ACCOUNT: '/erp/finance/chart-of-accounts',
  WAREHOUSE: '/erp/inventory/warehouses-bins',
  PROJECT: '/erp/projects/financial-projects',
  EMPLOYEE: '/erp/hr/employees',
  RESOURCE: '/erp/resources/master',
  DOCUMENT: '/erp/finance/journal-entries',
};

export interface GoldenArrowLinkProps {
  code: string;
  label?: string;
  entityType: GoldenArrowEntityType;
  href?: string;
  onDrillDown?: (code: string, entityType: GoldenArrowEntityType) => void;
  className?: string;
}

/**
 * Flecha dorada de navegación contextual (drill-down) por código maestro o documental.
 */
export function GoldenArrowLink({
  code,
  label,
  entityType,
  href,
  onDrillDown,
  className = '',
}: GoldenArrowLinkProps) {
  const cleanCode = code.trim();
  const baseHref = href ?? DEFAULT_ROUTE_MAP[entityType];
  const targetHref = cleanCode
    ? `${baseHref}?code=${encodeURIComponent(cleanCode)}`
    : baseHref;

  const content = (
    <>
      <span
        aria-hidden="true"
        className="w-4 h-4 rounded-[5px] bg-[#6E8B14] text-white inline-flex items-center justify-center shrink-0"
      >
        <ArrowUpRight className="w-3 h-3" />
      </span>
      <span className="font-mono font-semibold text-[var(--studio-ink)] truncate">
        {label ?? (cleanCode || 'Sin asignar')}
      </span>
    </>
  );

  const sharedCls = `inline-flex items-center gap-1.5 text-[12px] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] rounded-[6px] px-1 py-0.5 transition-colors ${className}`;

  if (onDrillDown) {
    return (
      <button
        type="button"
        onClick={() => onDrillDown(cleanCode, entityType)}
        title={`Ir a ficha ${entityType}: ${cleanCode}`}
        className={`${sharedCls} cursor-pointer`}
      >
        {content}
      </button>
    );
  }

  return (
    <Link
      href={targetHref}
      title={`Abrir registro ${entityType}: ${cleanCode}`}
      className={sharedCls}
    >
      {content}
    </Link>
  );
}
