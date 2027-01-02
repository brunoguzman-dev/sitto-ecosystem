'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  Boxes,
  Calculator,
  CheckCircle2,
  Circle,
  FolderTree,
  LayoutGrid,
  List,
  Plus,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react';
import { useErpShellContext } from '@/components/erp/ErpShellLayout';
import { PlaneToolbarHeader } from '@/components/studio/PlaneOperatePrimitives';
import {
  filterErpModulesByMode,
  getErpModuleDocHref,
} from '@/erp/navigation/erp-experience-mode';
import {
  ERP_16_MODULES_TREE,
  type ErpSidebarNode,
} from '@/erp/navigation/erp-sidebar-tree';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import type { Mod01ReadinessReport } from '@/modules/administration/mod01-readiness.service';
import type { PyExecutiveAnalyticsSuite } from '@/modules/reporting/reporting-shared';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

function fmtPygCompact(value: number | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return 'Gs. 0';
  return `Gs. ${Math.round(num).toLocaleString('es-PY')}`;
}

function flattenChildrenLeaves(
  children: readonly ErpSidebarNode[]
): ErpSidebarNode[] {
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

export function ErpRootDashboard() {
  const [catalogViewMode, setCatalogViewMode] = useState<'CARDS' | 'LIST'>(
    'CARDS'
  );
  const [readiness, setReadiness] = useState<Mod01ReadinessReport | null>(null);
  const [execSuite, setExecSuite] = useState<PyExecutiveAnalyticsSuite | null>(null);
  const [loadingExec, setLoadingExec] = useState(true);
  const empresas = useSittoOpsStore((s) => s.empresas);
  const empresaActivaId = useSittoOpsStore((s) => s.empresaActivaId);
  const activeCompany = empresas.find((e) => e.id === empresaActivaId);
  const { experienceMode, setExperienceMode, companyModules, activeSession } =
    useErpShellContext();

  useEffect(() => {
    let active = true;
    setLoadingExec(true);
    void Promise.allSettled([
      sittoErpFetch<Mod01ReadinessReport>('/api/v1/admin/readiness'),
      sittoErpFetch<PyExecutiveAnalyticsSuite>('/api/v1/reporting/executive-py'),
    ]).then(([rRes, exRes]) => {
      if (!active) return;
      if (rRes.status === 'fulfilled') setReadiness(rRes.value);
      if (exRes.status === 'fulfilled') setExecSuite(exRes.value);
      setLoadingExec(false);
    });
    return () => {
      active = false;
    };
  }, [activeSession?.companyId]);

  const moduleStatusByCode = new Map(companyModules.map((m) => [m.moduleCode, m]));
  const visibleModules = filterErpModulesByMode(
    ERP_16_MODULES_TREE,
    experienceMode
  );
  const totalScreens = visibleModules.reduce(
    (acc, mod) => acc + flattenChildrenLeaves(mod.children).length,
    0
  );
  const companyDisplayName =
    activeSession?.legalName || activeCompany?.nombre || 'tu empresa';

  return (
    <div className="space-y-5">
      <PlaneToolbarHeader<'CARDS' | 'LIST'>
        headingLevel="h1"
        icon={FolderTree}
        title="Sitto ERP"
        subtitle={
          experienceMode === 'CORE_MIPYME'
            ? `7 módulos esenciales para ${companyDisplayName}.`
            : `16 módulos integrados para ${companyDisplayName}.`
        }
        count={totalScreens}
        countLabel="pantallas"
        viewModes={[
          { id: 'CARDS', label: 'Tarjetas', icon: LayoutGrid },
          { id: 'LIST', label: 'Lista', icon: List },
        ]}
        activeViewMode={catalogViewMode}
        onViewModeChange={setCatalogViewMode}
        extraActions={
          <div className="flex flex-wrap items-center gap-2">
            {experienceMode === 'CORE_MIPYME' && (
              <button
                type="button"
                onClick={() => setExperienceMode('AVANZADO')}
                className="min-h-[34px] px-3 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] cursor-pointer transition-colors"
              >
                Ver los 16 módulos
              </button>
            )}
            <Link
              href="/docs/guides/sitto-erp"
              className="min-h-[34px] px-3 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#495F08] dark:text-[#B4D927]" aria-hidden="true" />
              <span>Manual</span>
            </Link>
            <Link
              href="/erp/sales/invoices"
              className="min-h-[34px] px-3 py-1.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Nueva factura</span>
            </Link>
          </div>
        }
      />

      {readiness && readiness.progressPct < 100 && (
        <section
          aria-label="Puesta en marcha de tu empresa"
          className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[14px] font-semibold text-[var(--studio-ink)]">
                Puesta en marcha de tu empresa
              </h2>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Completá los pasos pendientes para facturar y controlar stock sin errores.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-[7px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[12px] font-semibold text-[#495F08] dark:text-[#B4D927] tabular-nums">
              {readiness.completedSteps}/{readiness.totalSteps} ({readiness.progressPct}%)
            </span>
          </div>

          <div className="h-1.5 w-full rounded-full bg-[var(--studio-elevated)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#6E8B14] dark:bg-[#B4D927] transition-all"
              style={{ width: `${readiness.progressPct}%` }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {readiness.steps.map((step) => (
              <Link
                key={step.key}
                href={step.href}
                className="rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] p-3 flex flex-col justify-between gap-1.5 transition-colors"
              >
                <div className="flex items-start gap-2">
                  {step.completed ? (
                    <CheckCircle2
                      className="w-4 h-4 text-[#6E8B14] dark:text-[#B4D927] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  ) : (
                    <Circle
                      className="w-4 h-4 text-[var(--studio-muted)] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  )}
                  <span className="text-[12px] font-semibold text-[var(--studio-ink)] leading-snug">
                    {step.label}
                  </span>
                </div>
                <span className="text-[11px] font-medium text-[var(--studio-muted)] tabular-nums">
                  {step.metricLabel}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {readiness && readiness.progressPct === 100 && (
        <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--studio-ink)]">
            <CheckCircle2
              className="w-4 h-4 text-[#6E8B14] dark:text-[#B4D927] shrink-0"
              aria-hidden="true"
            />
            <span>Empresa lista para operar</span>
          </div>
          <span className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
            {readiness.completedSteps}/{readiness.totalSteps} configurados
          </span>
        </div>
      )}

      {/* Cockpit Ejecutivo Real (/api/v1/reporting/executive-py) */}
      <section aria-label="Indicadores ejecutivos del mes" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Link
          href="/erp/reports/executive-py"
          className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] p-3.5 sm:p-4 space-y-1 transition-colors"
        >
          <span className="text-[12px] font-medium text-[var(--studio-muted)]">Ventas del mes</span>
          <div className="text-[17px] sm:text-[21px] font-bold tabular-nums text-[var(--studio-ink)] leading-tight">
            {loadingExec && !execSuite
              ? '...'
              : fmtPygCompact(execSuite?.pnlComparative.summary.revenueCurrentLc)}
          </div>
          <span className="text-[11.5px] text-[var(--studio-muted)] tabular-nums block">
            Margen bruto: {execSuite ? `${execSuite.pnlComparative.summary.grossMarginPct}%` : '—'}
          </span>
        </Link>

        <Link
          href="/erp/banking"
          className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] p-3.5 sm:p-4 space-y-1 transition-colors"
        >
          <span className="text-[12px] font-medium text-[var(--studio-muted)]">Caja y bancos</span>
          <div className="text-[17px] sm:text-[21px] font-bold tabular-nums text-[var(--studio-ink)] leading-tight">
            {loadingExec && !execSuite
              ? '...'
              : fmtPygCompact(execSuite?.cashflowForecast.openingCashBalanceLc)}
          </div>
          <span className="text-[11.5px] text-[var(--studio-muted)] tabular-nums block">
            Proyección 90d: {execSuite ? fmtPygCompact(execSuite.cashflowForecast.summary.projectedEndCash90dLc) : '—'}
          </span>
        </Link>

        <Link
          href="/erp/reports/executive-py"
          className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] p-3.5 sm:p-4 space-y-1 transition-colors"
        >
          <span className="text-[12px] font-medium text-[var(--studio-muted)]">Cuentas por cobrar</span>
          <div className="text-[17px] sm:text-[21px] font-bold tabular-nums text-[var(--studio-ink)] leading-tight">
            {loadingExec && !execSuite
              ? '...'
              : fmtPygCompact(execSuite?.aging.summary.totalReceivablesLc)}
          </div>
          <span className="text-[11.5px] text-[var(--studio-muted)] tabular-nums block">
            Vencido: {execSuite ? fmtPygCompact(execSuite.aging.summary.overdueReceivablesLc) : '—'}
          </span>
        </Link>

        <Link
          href="/erp/accounting/tax-close"
          className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] p-3.5 sm:p-4 space-y-1 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--studio-muted)]">Salud fiscal RG 90</span>
            <ShieldCheck className="w-3.5 h-3.5 text-[#495F08] dark:text-[#B4D927]" aria-hidden="true" />
          </div>
          <div className="text-[17px] sm:text-[21px] font-bold tabular-nums text-[var(--studio-ink)] leading-tight">
            {execSuite?.fiscalSemaphore.overallStatus ?? (loadingExec ? '...' : 'SIN DATOS')}
          </div>
          <span className="text-[11.5px] text-[var(--studio-muted)] tabular-nums block">
            Vence Form. 120: {execSuite?.fiscalSemaphore.nextForm120DueDate ?? '—'}
          </span>
        </Link>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Link
          href="/erp/sales/quotations"
          className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] p-4 flex items-center justify-between gap-3 transition-colors group"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)]">
              <ShoppingBag
                className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]"
                aria-hidden="true"
              />
              <span>Ventas y facturación</span>
            </div>
            <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
              Ofertas, pedidos, entregas, facturas y cobros.
            </p>
          </div>
          <ArrowRight
            className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0 group-hover:translate-x-0.5 transition-transform"
            aria-hidden="true"
          />
        </Link>

        <Link
          href="/erp/inventory/items"
          className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] p-4 flex items-center justify-between gap-3 transition-colors group"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)]">
              <Boxes
                className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]"
                aria-hidden="true"
              />
              <span>Clientes e inventario</span>
            </div>
            <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
              Clientes, proveedores, artículos, stock disponible y costos.
            </p>
          </div>
          <ArrowRight
            className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0 group-hover:translate-x-0.5 transition-transform"
            aria-hidden="true"
          />
        </Link>

        <Link
          href="/erp/finance/journal-entries"
          className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] p-4 flex items-center justify-between gap-3 transition-colors group"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)]">
              <Calculator
                className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]"
                aria-hidden="true"
              />
              <span>Finanzas e impuestos</span>
            </div>
            <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
              Plan de cuentas, asientos contables, presupuestos y reportes.
            </p>
          </div>
          <ArrowRight
            className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0 group-hover:translate-x-0.5 transition-transform"
            aria-hidden="true"
          />
        </Link>
      </div>

      {catalogViewMode === 'CARDS' ? (
        <section
          aria-label="Catálogo de módulos ERP"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3"
        >
          {visibleModules.map((mod) => {
            const leaves = flattenChildrenLeaves(mod.children);
            const firstLeaf = leaves[0]?.path ?? mod.path;
            return (
              <div
                key={mod.id}
                className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 flex flex-col justify-between gap-3 hover:border-[#6E8B14] transition-colors"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[14px] font-semibold text-[var(--studio-ink)] leading-snug">
                      {mod.label}
                    </h2>
                    <div className="flex items-center gap-1 shrink-0">
                      {moduleStatusByCode.get(mod.moduleCode)?.tier === 'ADVANCED_BETA' && (
                        <span className="px-1.5 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[10px] font-semibold text-[#495F08] dark:text-[#B4D927]">
                          {moduleStatusByCode.get(mod.moduleCode)?.isEnabled
                            ? 'Beta activa'
                            : 'Beta privada'}
                        </span>
                      )}
                      <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[10.5px] font-[family-name:var(--font-sitto-mono)] font-semibold text-[var(--studio-muted)] tabular-nums">
                        {leaves.length} rutas
                      </span>
                    </div>
                  </div>

                  <p className="text-[12px] text-[var(--studio-body)] leading-relaxed">
                    {mod.summary}
                  </p>
                </div>

                <div className="pt-2 border-t border-[var(--studio-border)] flex items-center justify-between gap-2">
                  <Link
                    href={mod.path}
                    className="text-[12px] font-semibold text-[var(--studio-ink)] hover:text-[#4E640C] dark:hover:text-[#B4D927] inline-flex items-center gap-1"
                  >
                    <span>Ver pantallas</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                  <div className="flex items-center gap-1.5">
                    <Link
                      href={getErpModuleDocHref(mod.moduleCode)}
                      aria-label={`Guía de uso de ${mod.label}`}
                      className="px-2 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] text-[11px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] inline-flex items-center gap-1 transition-colors"
                    >
                      <BookOpen className="w-3 h-3" aria-hidden="true" />
                      <span>Guía</span>
                    </Link>
                    <Link
                      href={firstLeaf}
                      className="px-2.5 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11px] font-semibold text-[var(--studio-ink)] transition-colors"
                    >
                      Abrir
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      ) : (
        <section
          aria-label="Lista compacta de módulos ERP"
          className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden divide-y divide-[var(--studio-border)]/70"
        >
          {visibleModules.map((mod) => {
            const leaves = flattenChildrenLeaves(mod.children);
            const firstLeaf = leaves[0]?.path ?? mod.path;
            return (
              <div
                key={mod.id}
                className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[var(--studio-elevated)]/55 transition-colors"
              >
                <div className="min-w-0 flex items-center gap-3">
                  <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-rail)] border border-[var(--studio-border)] font-[family-name:var(--font-sitto-mono)] text-[10.5px] font-semibold text-[var(--studio-muted)] tabular-nums shrink-0">
                    {mod.moduleCode}
                  </span>
                  <div className="min-w-0">
                    <Link
                      href={mod.path}
                      className="text-[13px] font-semibold text-[var(--studio-ink)] hover:text-[#4E640C] dark:hover:text-[#B4D927]"
                    >
                      {mod.label}
                    </Link>
                    <p className="text-[11.5px] text-[var(--studio-muted)] truncate">
                      {mod.summary}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-muted)]">
                    {leaves.length} rutas
                  </span>
                  <Link
                    href={getErpModuleDocHref(mod.moduleCode)}
                    aria-label={`Guía de uso de ${mod.label}`}
                    className="px-2 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[#6E8B14] text-[11px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] inline-flex items-center gap-1 transition-colors"
                  >
                    <BookOpen className="w-3 h-3" aria-hidden="true" />
                    <span>Guía</span>
                  </Link>
                  <Link
                    href={firstLeaf}
                    className="px-2.5 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-rail)] hover:border-[#6E8B14] text-[11px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1 transition-colors"
                  >
                    <span>Abrir</span>
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
