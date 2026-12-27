'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowUpRight } from 'lucide-react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import { MOD04_BTN_PRIMARY, MOD04_BTN_SECONDARY } from './mod04-client';

export function ErpOpportunitiesModule04Screens({
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const router = useRouter();

  useEffect(() => {
    router.replace('/crm');
  }, [router]);

  return (
    <div className="space-y-4">
      <ErpModuleHeader
        title={resolved.submodule.label}
        subtitle="Gestión comercial unificada en Sitto CRM."
      />

      <div className="studio-card rounded-[14px] p-6 border border-[var(--studio-border)] space-y-3 max-w-xl">
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
          Redirigiendo al CRM Comercial (/crm)
        </h2>
        <p className="text-[13px] text-[var(--studio-body)]">
          Las oportunidades, pipeline comercial y prospectos operan directamente desde el espacio dedicado de Sitto CRM para evitar duplicidad entre módulos.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Link href="/crm" className={MOD04_BTN_PRIMARY}>
            <span>Ir a CRM Comercial</span>
            <ArrowUpRight className="w-4 h-4" />
          </Link>
          <Link href="/erp/crm/campaigns" className={MOD04_BTN_SECONDARY}>
            <span>Ir a Campañas de Marketing</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
