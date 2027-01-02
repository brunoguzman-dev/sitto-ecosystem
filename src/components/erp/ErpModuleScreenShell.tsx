'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
} from 'lucide-react';
import {
  GoldenArrowLink,
  JournalPreviewModal,
  MarketingDocumentLayout,
} from '@/components/erp/core';
import {
  findErpRouteNode,
  type ErpScreenCategory,
  type ErpSidebarNode,
} from '@/erp/navigation/erp-sidebar-tree';
import { useErpShellContext } from '@/components/erp/ErpShellLayout';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

function ErpModuleLoadingSkeleton() {
  return (
    <div
      role="status"
      aria-label="Cargando módulo ERP"
      className="space-y-4 animate-pulse"
    >
      <div className="studio-card rounded-[16px] p-5 border border-[var(--studio-border)] space-y-3">
        <div className="h-5 w-48 rounded-[6px] bg-[var(--studio-surface)]" />
        <div className="h-3.5 w-80 max-w-full rounded-[6px] bg-[var(--studio-surface)]" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="studio-card rounded-[12px] h-20 border border-[var(--studio-border)] bg-[var(--studio-surface)]/50" />
        <div className="studio-card rounded-[12px] h-20 border border-[var(--studio-border)] bg-[var(--studio-surface)]/50" />
        <div className="studio-card rounded-[12px] h-20 border border-[var(--studio-border)] bg-[var(--studio-surface)]/50" />
        <div className="studio-card rounded-[12px] h-20 border border-[var(--studio-border)] bg-[var(--studio-surface)]/50" />
      </div>
      <div className="studio-card rounded-[14px] h-64 border border-[var(--studio-border)] bg-[var(--studio-surface)]/40" />
    </div>
  );
}

const ErpRootDashboard = dynamic(
  () => import('@/components/erp/ErpRootDashboard').then((m) => m.ErpRootDashboard),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpAdminModule01Screens = dynamic(
  () =>
    import('@/components/erp/mod01/ErpAdminModule01Screens').then(
      (m) => m.ErpAdminModule01Screens
    ),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpFinanceModule02Screens = dynamic(
  () =>
    import('@/components/erp/mod02/ErpFinanceModule02Screens').then(
      (m) => m.ErpFinanceModule02Screens
    ),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpCrmModule03Screens = dynamic(
  () => import('@/components/erp/mod03').then((m) => m.ErpCrmModule03Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpOpportunitiesModule04Screens = dynamic(
  () => import('@/components/erp/mod04').then((m) => m.ErpOpportunitiesModule04Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpSalesModule05Screens = dynamic(
  () => import('@/components/erp/mod05').then((m) => m.ErpSalesModule05Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpPurchasingModule06Screens = dynamic(
  () => import('@/components/erp/mod06').then((m) => m.ErpPurchasingModule06Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpBpModule07Screens = dynamic(
  () => import('@/components/erp/mod07').then((m) => m.ErpBpModule07Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpBankingModule08Screens = dynamic(
  () => import('@/components/erp/mod08').then((m) => m.ErpBankingModule08Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpInventoryModule09Screens = dynamic(
  () => import('@/components/erp/mod09').then((m) => m.ErpInventoryModule09Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpResourcesModule10Screens = dynamic(
  () => import('@/components/erp/mod10').then((m) => m.ErpResourcesModule10Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpProductionModule11Screens = dynamic(
  () => import('@/components/erp/mod11').then((m) => m.ErpProductionModule11Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpMrpModule12Screens = dynamic(
  () => import('@/components/erp/mod12').then((m) => m.ErpMrpModule12Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpServiceModule13Screens = dynamic(
  () => import('@/components/erp/mod13').then((m) => m.ErpServiceModule13Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpHrModule14Screens = dynamic(
  () => import('@/components/erp/mod14').then((m) => m.ErpHrModule14Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpProjectsModule15Screens = dynamic(
  () => import('@/components/erp/mod15').then((m) => m.ErpProjectsModule15Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);
const ErpReportingModule16Screens = dynamic(
  () => import('@/components/erp/mod16').then((m) => m.ErpReportingModule16Screens),
  { ssr: false, loading: () => <ErpModuleLoadingSkeleton /> }
);

const SCREEN_CATEGORY_META: Record<
  ErpScreenCategory,
  { title: string; patterns: string[] }
> = {
  ADMIN_CONFIG: {
    title: 'Configuración de empresa y permisos',
    patterns: [
      'Aislamiento por empresa, roles de acceso y registro de cambios.',
      'Validación de permisos antes de aplicar cambios.',
    ],
  },
  MASTER_DATA: {
    title: 'Fichas e historial operativo',
    patterns: [
      'Modos Crear, Buscar y Editar con navegación entre registros.',
      'Resguardo de datos fiscales y contables.',
    ],
  },
  MARKETING_DOCUMENT: {
    title: 'Documentos comerciales',
    patterns: [
      'Conversión entre etapas con cálculo automático de precios e impuestos.',
      'Trazabilidad desde la oferta hasta el cobro o pago.',
    ],
  },
  JOURNAL_POSTING: {
    title: 'Contabilidad y asientos',
    patterns: [
      'Control automático de cuadre entre Debe y Haber.',
      'Resguardo de asientos confirmados con soporte de reversión.',
    ],
  },
  WIZARD_PROCESS: {
    title: 'Asistente por pasos',
    patterns: [
      'Ejecución guiada con verificación previa.',
      'Historial centralizado de operaciones.',
    ],
  },
  INVENTORY_OPERATION: {
    title: 'Movimientos y control de stock',
    patterns: [
      'Actualización de existencias y reservas por depósito.',
      'Conciliación continua entre inventario y contabilidad.',
    ],
  },
  REPORT_BI: {
    title: 'Informes e indicadores',
    patterns: [
      'Consultas filtrables por sucursal, período y área.',
      'Exportación estructurada con control de permisos.',
    ],
  },
};

function flattenChildrenLeaves(children: readonly ErpSidebarNode[]): ErpSidebarNode[] {
  const out: ErpSidebarNode[] = [];
  for (const child of children) {
    if (child.children && child.children.length > 0) {
      out.push(...flattenChildrenLeaves(child.children));
    } else {
      out.push(child);
    }
  }
  return out;
}

interface ErpModuleScreenShellProps {
  pathname: string;
}

export function ErpModuleScreenShell({ pathname }: ErpModuleScreenShellProps) {
  const [journalPreviewOpen, setJournalPreviewOpen] = useState(false);
  const { companyModules } = useErpShellContext();
  const empresas = useSittoOpsStore((s) => s.empresas);
  const empresaActivaId = useSittoOpsStore((s) => s.empresaActivaId);

  const cleanPathname = pathname.replace(/\/+$/, '') || '/erp';
  const activeCompany = empresas.find((e) => e.id === empresaActivaId);

  if (cleanPathname === '/erp') {
    return <ErpRootDashboard />;
  }

  const resolved = findErpRouteNode(cleanPathname);
  if (!resolved) {
    return (
      <section className="studio-card rounded-[16px] p-6 max-w-2xl space-y-4">
        <h1 className="text-[20px] font-bold text-[var(--studio-ink)]">
          Ruta ERP no encontrada
        </h1>
        <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
          La ruta <code className="font-mono text-[12px] px-1.5 py-0.5 rounded studio-elevated">{cleanPathname}</code> no forma parte del menú activo.
        </p>
        <Link
          href="/erp"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver al Centro General ERP</span>
        </Link>
      </section>
    );
  }

  const moduleGate = companyModules.find((m) => m.moduleCode === resolved.module.moduleCode);
  if (moduleGate && !moduleGate.isEnabled && resolved.module.moduleCode !== '01') {
    return (
      <section className="studio-card rounded-[16px] p-6 max-w-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-[20px] font-bold text-[var(--studio-ink)]">
            {resolved.module.label}
          </h1>
          <span className="px-2.5 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[11.5px] font-semibold text-[#495F08] dark:text-[#B4D927]">
            Beta Privada
          </span>
        </div>
        <p className="text-[13.5px] text-[var(--studio-body)] leading-relaxed">
          Este módulo avanzado está desactivado para la empresa actual. Un administrador puede habilitarlo desde Parametrizaciones Generales cuando la operación lo requiera.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/erp/admin/init/general-settings"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12.5px] font-semibold transition-colors"
          >
            <span>Configurar módulos en Gestión</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            href="/erp"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)] text-[12.5px] font-semibold transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Volver al Centro General</span>
          </Link>
        </div>
      </section>
    );
  }

  if (cleanPathname === '/erp/admin' || cleanPathname.startsWith('/erp/admin/')) {
    return <ErpAdminModule01Screens pathname={cleanPathname} resolved={resolved} />;
  }

  if (cleanPathname === '/erp/finance' || cleanPathname.startsWith('/erp/finance/')) {
    return <ErpFinanceModule02Screens pathname={cleanPathname} resolved={resolved} />;
  }

  if (cleanPathname === '/erp/crm' || cleanPathname.startsWith('/erp/crm/')) {
    return <ErpCrmModule03Screens pathname={cleanPathname} resolved={resolved} />;
  }

  if (cleanPathname === '/erp/opportunities' || cleanPathname.startsWith('/erp/opportunities/')) {
    return <ErpOpportunitiesModule04Screens pathname={cleanPathname} resolved={resolved} />;
  }

  if (cleanPathname === '/erp/purchasing' || cleanPathname.startsWith('/erp/purchasing/')) {
    return <ErpPurchasingModule06Screens pathname={cleanPathname} resolved={resolved} />;
  }

  if (cleanPathname === '/erp/resources' || cleanPathname.startsWith('/erp/resources/')) {
    return <ErpResourcesModule10Screens pathname={cleanPathname} resolved={resolved} />;
  }

  if (cleanPathname === '/erp/production' || cleanPathname.startsWith('/erp/production/')) {
    return <ErpProductionModule11Screens pathname={cleanPathname} resolved={resolved} />;
  }

  if (cleanPathname === '/erp/mrp' || cleanPathname.startsWith('/erp/mrp/')) {
    return <ErpMrpModule12Screens pathname={cleanPathname} resolved={resolved} />;
  }

  if (cleanPathname === '/erp/service' || cleanPathname.startsWith('/erp/service/')) {
    return <ErpServiceModule13Screens pathname={cleanPathname} resolved={resolved} />;
  }

  if (cleanPathname === '/erp/hr' || cleanPathname.startsWith('/erp/hr/')) {
    return <ErpHrModule14Screens pathname={cleanPathname} resolved={resolved} />;
  }

  if (cleanPathname === '/erp/projects' || cleanPathname.startsWith('/erp/projects/')) {
    return <ErpProjectsModule15Screens pathname={cleanPathname} resolved={resolved} />;
  }

  if (cleanPathname === '/erp/reports' || cleanPathname.startsWith('/erp/reports/')) {
    return <ErpReportingModule16Screens pathname={cleanPathname} resolved={resolved} />;
  }

  if (cleanPathname === '/erp/sales' || cleanPathname.startsWith('/erp/sales/')) {
    return <ErpSalesModule05Screens pathname={cleanPathname} resolved={resolved} />;
  }
  if (
    cleanPathname === '/erp/business-partners' ||
    cleanPathname.startsWith('/erp/business-partners/')
  ) {
    return <ErpBpModule07Screens pathname={cleanPathname} resolved={resolved} />;
  }
  if (cleanPathname === '/erp/banking' || cleanPathname.startsWith('/erp/banking/')) {
    return <ErpBankingModule08Screens pathname={cleanPathname} resolved={resolved} />;
  }
  if (cleanPathname === '/erp/inventory' || cleanPathname.startsWith('/erp/inventory/')) {
    return <ErpInventoryModule09Screens pathname={cleanPathname} resolved={resolved} />;
  }

  const { module: mod, submodule, parentFolder, isModuleIndex } = resolved;
  const leaves = flattenChildrenLeaves(mod.children);

  if (isModuleIndex) {
    return (
      <div className="space-y-5">
        <section className="studio-card rounded-[16px] p-5 sm:p-6 space-y-2">
          <h1 className="text-[22px] font-bold text-[var(--studio-ink)]">
            {mod.label}
          </h1>
          <p className="text-[13.5px] text-[var(--studio-body)] max-w-2xl">
            {mod.summary}
          </p>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {leaves.map((leaf) => (
            <Link
              key={leaf.id}
              href={leaf.path}
              className="studio-card rounded-[16px] p-4 flex flex-col justify-between gap-2.5 hover:border-[#6E8B14] transition-colors"
            >
              <div className="space-y-1">
                <p className="text-[14px] font-bold text-[var(--studio-ink)] leading-snug">
                  {leaf.label}
                </p>
                <span className="text-[11px] font-mono text-[var(--studio-muted)] block truncate">
                  {leaf.path}
                </span>
              </div>
              <span className="text-[12px] font-bold text-[var(--studio-ink)] inline-flex items-center gap-1">
                <span>Abrir pantalla</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </section>
      </div>
    );
  }

  const categoryMeta = SCREEN_CATEGORY_META[submodule.screenCategory];

  return (
    <div className="space-y-5">
      <section className="studio-card rounded-[16px] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-[20px] sm:text-[22px] font-bold text-[var(--studio-ink)] leading-tight">
              {submodule.label}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--studio-muted)]">
              <Link href={mod.path} className="font-semibold hover:text-[var(--studio-ink)]">
                {mod.label}
              </Link>
              {parentFolder && (
                <>
                  <span>/</span>
                  <span className="font-medium">{parentFolder.label}</span>
                </>
              )}
              <span>/</span>
              <span>{submodule.label}</span>
            </div>
          </div>

          {submodule.screenCategory === 'JOURNAL_POSTING' && (
            <button
              type="button"
              onClick={() => setJournalPreviewOpen(true)}
              className="px-2.5 py-1.5 rounded-[8px] studio-elevated hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-ink)] cursor-pointer transition-colors self-start"
            >
              Vista previa de asiento
            </button>
          )}
        </div>
      </section>

      {submodule.screenCategory === 'MARKETING_DOCUMENT' ? (
        <MarketingDocumentLayout
          header={{
            objType: submodule.objType ?? 17,
            title: submodule.label,
            seriesLabel: 'Serie Principal',
            docNumFormatted: 'Nuevo documento',
            status: 'Borrador',
            bpCode: '',
            bpName: '',
            currency: 'PYG',
            exchangeRate: '7550.00',
            postingDateIso: '—',
            dueDateIso: '—',
            taxDateIso: '—',
            branchName: activeCompany?.nombre ?? 'Casa Matriz',
          }}
          lines={[]}
          totals={{
            subtotalDoc: '0',
            discountTotalDoc: '0',
            freightTotalDoc: '0',
            taxTotalDoc: '0',
            whtTotalDoc: '0',
            docTotalDoc: '0',
            balanceDueDoc: '0',
          }}
          journalPreview={null}
          relations={[]}
        />
      ) : null}

      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 studio-card rounded-[16px] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[14px] font-bold text-[var(--studio-ink)]">
              <FileSpreadsheet className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
              <span>{categoryMeta.title}</span>
            </div>
            <GoldenArrowLink
              code={mod.moduleCode}
              label={`Módulo ${mod.moduleCode}`}
              entityType="DOCUMENT"
              href={mod.path}
            />
          </div>

          <ul className="space-y-2.5 text-[13px] text-[var(--studio-body)]">
            {categoryMeta.patterns.map((line) => (
              <li key={line} className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] mt-0.5 shrink-0" aria-hidden="true" />
                <span>{line}</span>
              </li>
            ))}
          </ul>

          <div className="rounded-[12px] studio-elevated p-3.5 text-[12.5px] text-[var(--studio-body)] leading-relaxed">
            Vista preparada dentro de <strong className="text-[var(--studio-ink)]">{mod.label}</strong>.
            Para recorrer el flujo comercial completo conectado en vivo con stock y contabilidad, abrí{' '}
            <Link href="/erp/sales/quotations" className="font-bold text-[#495F08] dark:text-[#CBE766] hover:underline">
              Oferta de venta
            </Link>{' '}
            o{' '}
            <Link href="/erp/finance/journal-entries" className="font-bold text-[#495F08] dark:text-[#CBE766] hover:underline">
              Libro Mayor
            </Link>
            .
          </div>
        </div>

        <div className="studio-card rounded-[16px] p-5 space-y-3">
          <h2 className="text-[13.5px] font-bold text-[var(--studio-ink)]">
            Otras pantallas de {mod.label}
          </h2>
          <div className="space-y-1 max-h-[260px] overflow-y-auto pr-1">
            {leaves.map((sibling) => {
              const isCurrent = sibling.path === cleanPathname;
              return (
                <Link
                  key={sibling.id}
                  href={sibling.path}
                  className={`block px-2.5 py-1.5 rounded-[8px] text-[12px] transition-colors truncate ${
                    isCurrent
                      ? 'studio-pill-active font-bold border'
                      : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]'
                  }`}
                >
                  {sibling.label}
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <JournalPreviewModal
        open={journalPreviewOpen}
        onClose={() => setJournalPreviewOpen(false)}
        preview={null}
      />
    </div>
  );
}
