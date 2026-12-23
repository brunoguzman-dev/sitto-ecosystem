'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  Boxes,
  Calculator,
  FolderTree,
  LayoutGrid,
  List,
  Plus,
  ShoppingBag,
} from 'lucide-react';
import { PlaneToolbarHeader } from '@/components/studio/PlaneOperatePrimitives';
import { getErpModuleDocHref } from '@/erp/navigation/erp-experience-mode';
import {
  ERP_16_MODULES_TREE,
  type ErpSidebarNode,
} from '@/erp/navigation/erp-sidebar-tree';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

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
  const { empresas, empresaActivaId } = useSittoOpsStore();
  const activeCompany = empresas.find((e) => e.id === empresaActivaId);

  const totalScreens = ERP_16_MODULES_TREE.reduce(
    (acc, mod) => acc + flattenChildrenLeaves(mod.children).length,
    0
  );

  return (
    <div className="space-y-5">
      <PlaneToolbarHeader<'CARDS' | 'LIST'>
        headingLevel="h1"
        icon={FolderTree}
        title="Centro General · Sitto ERP"
        subtitle={`16 módulos integrados para ${
          activeCompany?.nombre ?? 'tu sociedad activa'
        } · Contabilidad multimoneda, stock en vivo y facturación PY_SIFEN.`}
        count={totalScreens}
        countLabel="pantallas"
        viewModes={[
          { id: 'CARDS', label: 'Tarjetas', icon: LayoutGrid },
          { id: 'LIST', label: 'Lista', icon: List },
        ]}
        activeViewMode={catalogViewMode}
        onViewModeChange={setCatalogViewMode}
        extraActions={
          <div className="flex items-center gap-2">
            <Link
              href="/docs/guides/sitto-erp"
              className="min-h-[34px] px-3 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#495F08] dark:text-[#B4D927]" aria-hidden="true" />
              <span>Manual 16 Módulos</span>
            </Link>
            <Link
              href="/erp/sales/invoices"
              className="min-h-[34px] px-3 py-1.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nueva factura</span>
            </Link>
          </div>
        }
      />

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
              <span>Ciclo Comercial (Oferta a Cobro)</span>
            </div>
            <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
              Ofertas, pedidos, entregas con costo de ventas, facturas KuDE/XML y cobros.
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
              <span>Socios e Inventario en Vivo</span>
            </div>
            <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
              Clientes con RUC/CI, artículos, stock disponible, comprometido y costos.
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
              <span>Finanzas, Mayor e IVA RG 90</span>
            </div>
            <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
              Plan de cuentas, asientos en PYG/USD, presupuestos, activos fijos y reportes.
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
          aria-label="Catálogo completo de 16 módulos ERP"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3"
        >
          {ERP_16_MODULES_TREE.map((mod) => {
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
                    <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[10.5px] font-[family-name:var(--font-sitto-mono)] font-semibold text-[var(--studio-muted)] tabular-nums shrink-0">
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
          aria-label="Lista compacta de 16 módulos ERP"
          className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden divide-y divide-[var(--studio-border)]/70"
        >
          {ERP_16_MODULES_TREE.map((mod) => {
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
