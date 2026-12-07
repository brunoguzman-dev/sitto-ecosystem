'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Boxes,
  Calculator,
  CheckCircle2,
  FileSpreadsheet,
  FolderTree,
  ShoppingBag,
} from 'lucide-react';
import {
  FormModeToolbar,
  GoldenArrowLink,
  JournalPreviewModal,
  MarketingDocumentLayout,
  type FormMode,
} from '@/components/erp/core';
import {
  ERP_16_MODULES_TREE,
  findErpRouteNode,
  type ErpScreenCategory,
  type ErpSidebarNode,
} from '@/erp/navigation/erp-sidebar-tree';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import { ErpAdminModule01Screens } from '@/components/erp/mod01/ErpAdminModule01Screens';
import { ErpFinanceModule02Screens } from '@/components/erp/mod02/ErpFinanceModule02Screens';
import { ErpCrmModule03Screens } from '@/components/erp/mod03';
import { ErpOpportunitiesModule04Screens } from '@/components/erp/mod04';
import { ErpSalesModule05Screens } from '@/components/erp/mod05';
import { ErpPurchasingModule06Screens } from '@/components/erp/mod06';
import { ErpBpModule07Screens } from '@/components/erp/mod07';
import { ErpBankingModule08Screens } from '@/components/erp/mod08';
import { ErpInventoryModule09Screens } from '@/components/erp/mod09';
import { ErpResourcesModule10Screens } from '@/components/erp/mod10';
import { ErpProductionModule11Screens } from '@/components/erp/mod11';
import { ErpMrpModule12Screens } from '@/components/erp/mod12';
import { ErpServiceModule13Screens } from '@/components/erp/mod13';
import { ErpHrModule14Screens } from '@/components/erp/mod14';
import { ErpProjectsModule15Screens } from '@/components/erp/mod15';
import { ErpReportingModule16Screens } from '@/components/erp/mod16';

const SCREEN_CATEGORY_META: Record<
  ErpScreenCategory,
  { title: string; patterns: string[] }
> = {
  ADMIN_CONFIG: {
    title: 'Configuración de sociedad, sucursales y permisos',
    patterns: [
      'Aislamiento estricto por empresa, roles de acceso y trazabilidad de cada cambio realizado.',
      'Validación de privilegios antes de confirmar modificaciones estructurales.',
    ],
  },
  MASTER_DATA: {
    title: 'Ficha de dato maestro con historial operativo',
    patterns: [
      'Modos Crear, Buscar y Ver/Editar con navegación secuencial entre registros.',
      'Protección automática de datos fiscales y contables una vez iniciada la operatoria.',
    ],
  },
  MARKETING_DOCUMENT: {
    title: 'Documento comercial paso a paso',
    patterns: [
      'Conversión incremental entre etapas con cálculo automático de precios, impuestos y vista previa contable.',
      'Trazabilidad completa entre oferta, pedido, entrega, factura y cobro.',
    ],
  },
  JOURNAL_POSTING: {
    title: 'Contabilización multimoneda cuadrada',
    patterns: [
      'Control automático de cuadre Debe = Haber en moneda local, extranjera y de sistema.',
      'Resguardo íntegro de asientos contabilizados con contra-asientos reversibles.',
    ],
  },
  WIZARD_PROCESS: {
    title: 'Asistente guiado por etapas',
    patterns: [
      'Ejecución paso a paso con verificación previa e impacto contable o logístico inmediato.',
      'Registro centralizado del historial operativo de la empresa.',
    ],
  },
  INVENTORY_OPERATION: {
    title: 'Operación logística y control de existencias',
    patterns: [
      'Actualización ordenada de existencias y reservas por almacén y artículo.',
      'Conciliación continua entre movimientos de inventario y saldos contables.',
    ],
  },
  REPORT_BI: {
    title: 'Reportes, análisis e indicadores gerenciales',
    patterns: [
      'Consultas filtrables por sucursal, período y área con navegación directa al documento de origen.',
      'Exportación estructurada y permisos de lectura por módulo.',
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
  const [formMode, setFormMode] = useState<FormMode>('CREATE');
  const [journalPreviewOpen, setJournalPreviewOpen] = useState(false);
  const { empresas, empresaActivaId } = useSittoOpsStore();

  const cleanPathname = pathname.replace(/\/+$/, '') || '/erp';
  const activeCompany = empresas.find((e) => e.id === empresaActivaId);

  // Vista raíz /erp -> Centro General de 16 Módulos + Accesos directos al flujo real
  if (cleanPathname === '/erp') {
    const totalScreens = ERP_16_MODULES_TREE.reduce(
      (acc, mod) => acc + flattenChildrenLeaves(mod.children).length,
      0
    );

    return (
      <div className="space-y-6">
        <section className="studio-card sitto-hero-glow rounded-[16px] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1.5">
              <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-[var(--studio-ink)]">
                Centro General — Sitto ERP
              </h1>
              <p className="text-[13.5px] text-[var(--studio-body)] max-w-3xl leading-relaxed">
                Gestión integral para {activeCompany?.nombre ?? 'tu sociedad activa'} con
                contabilidad multimoneda, inventario en vivo y facturación PY_SIFEN.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] bg-[#556D10] text-white text-[12px] font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Operación Activa</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] studio-elevated text-[12px] font-semibold text-[var(--studio-ink)] tabular-nums">
                <FolderTree className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
                <span>16 módulos · <span className="font-mono">{totalScreens}</span> pantallas</span>
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            <Link
              href="/erp/sales/quotations"
              className="rounded-[12px] studio-elevated hover:border-[#6E8B14] p-4 flex items-center justify-between gap-3 transition-colors group"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[13px] font-bold text-[var(--studio-ink)]">
                  <ShoppingBag className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
                  <span>Ciclo Comercial (Oferta a Cobro)</span>
                </div>
                <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
                  Ofertas, pedidos, entregas con costo de ventas, facturas KuDE/XML y cobros.
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
            </Link>

            <Link
              href="/erp/inventory/items"
              className="rounded-[12px] studio-elevated hover:border-[#6E8B14] p-4 flex items-center justify-between gap-3 transition-colors group"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[13px] font-bold text-[var(--studio-ink)]">
                  <Boxes className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
                  <span>Socios e Inventario en Vivo</span>
                </div>
                <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
                  Clientes con RUC/CI, artículos, stock disponible, comprometido y costos.
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
            </Link>

            <Link
              href="/erp/finance/journal-entries"
              className="rounded-[12px] studio-elevated hover:border-[#6E8B14] p-4 flex items-center justify-between gap-3 transition-colors group"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[13px] font-bold text-[var(--studio-ink)]">
                  <Calculator className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
                  <span>Finanzas, Mayor e IVA RG 90</span>
                </div>
                <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
                  Plan de cuentas, asientos en PYG/USD, presupuestos, activos fijos y reportes.
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
            </Link>
          </div>
        </section>

        <section
          aria-label="Catálogo completo de 16 módulos ERP"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4"
        >
          {ERP_16_MODULES_TREE.map((mod) => {
            const leaves = flattenChildrenLeaves(mod.children);
            const firstLeaf = leaves[0]?.path ?? mod.path;
            return (
              <div
                key={mod.id}
                className="studio-card rounded-[16px] p-4 flex flex-col justify-between gap-3 hover:border-[#6E8B14] transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[15px] font-bold text-[var(--studio-ink)] leading-snug">
                      {mod.label}
                    </h2>
                    <span className="text-[11px] font-mono font-semibold text-[var(--studio-muted)] tabular-nums shrink-0">
                      {leaves.length} rutas
                    </span>
                  </div>

                  <p className="text-[12px] text-[var(--studio-body)] leading-relaxed">
                    {mod.summary}
                  </p>
                </div>

                <div className="pt-2 border-t border-[var(--studio-border)] flex items-center justify-between gap-2">
                  <Link
                    href={mod.path}
                    className="text-[12px] font-bold text-[var(--studio-ink)] hover:underline inline-flex items-center gap-1"
                  >
                    <span>Ver pantallas</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
                  </Link>
                  <Link
                    href={firstLeaf}
                    className="px-2.5 py-1 rounded-[8px] studio-elevated hover:border-[#6E8B14] text-[11px] font-semibold text-[var(--studio-ink)] transition-colors"
                  >
                    Abrir
                  </Link>
                </div>
              </div>
            );
          })}
        </section>
      </div>
    );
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
        </div>

        <FormModeToolbar
          mode={formMode}
          onModeChange={setFormMode}
          status="Borrador"
          extraActions={
            submodule.screenCategory === 'JOURNAL_POSTING' ? (
              <button
                type="button"
                onClick={() => setJournalPreviewOpen(true)}
                className="px-2.5 py-1.5 rounded-[8px] studio-elevated hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-ink)] cursor-pointer transition-colors"
              >
                Vista previa de asiento
              </button>
            ) : undefined
          }
        />
      </section>

      {submodule.screenCategory === 'MARKETING_DOCUMENT' ? (
        <MarketingDocumentLayout
          mode={formMode}
          onModeChange={setFormMode}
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
