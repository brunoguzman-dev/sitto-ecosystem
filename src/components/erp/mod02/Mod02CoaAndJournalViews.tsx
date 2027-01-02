'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  FolderTree,
  Layers,
  Lock,
  Plus,
  RotateCcw,
  Scale,
  Trash2,
} from 'lucide-react';
import {
  ErpResponsiveTable,
  GoldenArrowLink,
  JournalPreviewModal,
  type JournalPreviewData,
} from '@/components/erp/core';
import {
  FIN_DRAWERS,
  type DrawerCode,
  type Mod02AccountDto,
} from '@/modules/finance/mod02-shared';
import {
  MOD02_BTN_PRIMARY,
  MOD02_BTN_SECONDARY,
  MOD02_INPUT,
  Mod02Notice,
  mod02FetchJson,
  stopSubmit,
} from './mod02-client';

export function Mod02OverviewHub() {
  const [counts, setCounts] = useState({ accounts: 0, entries: 0, batches: 0 });
  const [cockpit, setCockpit] = useState<{
    cashAndBanksLc: number;
    monthIvaDebitLc: number;
    monthIvaCreditLc: number;
    monthIvaBalanceLc: number;
    openReceivablesLc: number;
    openReceivablesCount: number;
    openPayablesLc: number;
    openPayablesCount: number;
    openPeriodsCount: number;
    fiscalMode: string;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      mod02FetchJson<{ accounts: Mod02AccountDto[] }>('/api/v1/finance/chart-of-accounts'),
      mod02FetchJson<{ entries: unknown[] }>('/api/v1/finance/journal-entries'),
      mod02FetchJson<{ batches: unknown[] }>('/api/v1/finance/journal-vouchers'),
      mod02FetchJson<NonNullable<typeof cockpit>>('/api/v1/finance/cockpit').catch(() => null),
    ])
      .then(([c, j, v, cp]) => {
        setCounts({
          accounts: c.accounts.length,
          entries: j.entries.length,
          batches: v.batches.length,
        });
        if (cp) setCockpit(cp);
      })
      .catch(() => undefined);
  }, []);

  const links = [
    { href: '/erp/finance/chart-of-accounts', title: 'Plan de cuentas', desc: 'Árbol contable de cuentas título, activas y saldos.' },
    { href: '/erp/finance/chart-of-accounts/edit', title: 'Editar plan de cuentas', desc: 'Organizá niveles, grupos y reglas de cada cuenta.' },
    { href: '/erp/finance/journal-entries', title: 'Asiento contable', desc: 'Carga de asientos en PYG o USD con impuestos y simulación.' },
    { href: '/erp/finance/journal-vouchers', title: 'Asientos preliminares', desc: 'Borradores de asientos para revisión antes de confirmar.' },
    { href: '/erp/finance/posting-templates', title: 'Modelos de contabilización', desc: 'Plantillas de distribución por porcentajes.' },
    { href: '/erp/finance/recurring-postings', title: 'Contabilizaciones periódicas', desc: 'Asientos recurrentes con ejecución programada.' },
    { href: '/erp/finance/reverse-transactions', title: 'Anulaciones', desc: 'Contra-asientos y reversiones programadas.' },
    { href: '/erp/finance/reconciliations', title: 'Reconciliación contable', desc: 'Cruce de partidas abiertas con ajuste de cambio.' },
    { href: '/erp/finance/fx-differences', title: 'Diferencias de cambio', desc: 'Ajuste de saldos en moneda extranjera al cierre.' },
    { href: '/erp/finance/conversion-differences', title: 'Diferencias de conversión', desc: 'Ajuste de saldos en moneda de reporte.' },
    { href: '/erp/finance/period-end-closing', title: 'Cierre de período', desc: 'Traslado de ingresos y gastos a resultados acumulados.' },
    { href: '/erp/finance/cost-accounting', title: 'Contabilidad de costos', desc: 'Dimensiones, centros de costo y normas de reparto.' },
    { href: '/erp/finance/budgets', title: 'Presupuestos', desc: 'Escenarios, metas mensuales y control de desvíos.' },
    { href: '/erp/finance/fixed-assets', title: 'Activos fijos', desc: 'Altas, bajas, transferencias, revalúos y depreciación.' },
    { href: '/erp/finance/report-templates', title: 'Modelos de informes', desc: 'Diseño de estructura para Balance y Resultados.' },
    { href: '/erp/finance/reports', title: 'Informes financieros', desc: 'Libro Mayor, Balance, Estado de Resultados y Flujo de Caja.' },
    { href: '/erp/finance/tax-paraguay', title: 'Impuestos Paraguay', desc: 'Calendario DNIT, Form. 120, IRE, RG 90, retenciones e IDU.' },
  ];

  return (
    <div className="space-y-5">
      {cockpit && (
        <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                Resumen financiero
              </h2>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Liquidez actual, posición de IVA del mes y saldos pendientes.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Link href="/erp/finance/journal-entries" className={MOD02_BTN_PRIMARY}>
                <Plus className="w-3.5 h-3.5" />
                <span>Nuevo Asiento</span>
              </Link>
              <Link href="/erp/finance/tax-paraguay" className={MOD02_BTN_SECONDARY}>
                <span>Impuestos PY</span>
              </Link>
              <Link href="/erp/banking" className={MOD02_BTN_SECONDARY}>
                <span>Bancos</span>
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="studio-elevated rounded-[11px] p-3.5 border border-[var(--studio-border)] space-y-1">
              <p className="text-[11.5px] text-[var(--studio-muted)] font-medium">Caja y Bancos</p>
              <p className="text-[19px] font-bold text-[var(--studio-ink)] tabular-nums">
                Gs. {cockpit.cashAndBanksLc.toLocaleString('es-PY')}
              </p>
              <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                {cockpit.openPeriodsCount} período(s) abierto(s)
              </p>
            </div>
            <div className="studio-elevated rounded-[11px] p-3.5 border border-[var(--studio-border)] space-y-1">
              <p className="text-[11.5px] text-[var(--studio-muted)] font-medium">IVA del Mes (Débito - Crédito)</p>
              <p className="text-[19px] font-bold text-[var(--studio-ink)] tabular-nums">
                Gs. {cockpit.monthIvaBalanceLc.toLocaleString('es-PY')}
              </p>
              <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                Déb: {cockpit.monthIvaDebitLc.toLocaleString('es-PY')} · Créd: {cockpit.monthIvaCreditLc.toLocaleString('es-PY')}
              </p>
            </div>
            <div className="studio-elevated rounded-[11px] p-3.5 border border-[var(--studio-border)] space-y-1">
              <p className="text-[11.5px] text-[var(--studio-muted)] font-medium">Cuentas por Cobrar</p>
              <p className="text-[19px] font-bold text-[var(--studio-ink)] tabular-nums">
                Gs. {cockpit.openReceivablesLc.toLocaleString('es-PY')}
              </p>
              <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                {cockpit.openReceivablesCount} factura(s) abierta(s)
              </p>
            </div>
            <div className="studio-elevated rounded-[11px] p-3.5 border border-[var(--studio-border)] space-y-1">
              <p className="text-[11.5px] text-[var(--studio-muted)] font-medium">Cuentas por Pagar</p>
              <p className="text-[19px] font-bold text-[var(--studio-ink)] tabular-nums">
                Gs. {cockpit.openPayablesLc.toLocaleString('es-PY')}
              </p>
              <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                {cockpit.openPayablesCount} factura(s) · {cockpit.fiscalMode}
              </p>
            </div>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="studio-card rounded-[13px] p-4 space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Plan de Cuentas (8 Cajones)</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">{counts.accounts} cuentas</p>
        </div>
        <div className="studio-card rounded-[13px] p-4 space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Asientos Contabilizados</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">{counts.entries} asientos inmutables</p>
        </div>
        <div className="studio-card rounded-[13px] p-4 space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Lotes Preliminares (Vouchers)</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">{counts.batches} lotes</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="studio-card rounded-[13px] p-4 flex flex-col justify-between gap-2 hover:border-[#556D10] transition-colors"
          >
            <div className="space-y-1">
              <p className="text-[14px] font-bold text-[var(--studio-ink)]">{l.title}</p>
              <p className="text-[12.5px] text-[var(--studio-body)] leading-snug">{l.desc}</p>
            </div>
            <span className="text-[12px] font-bold text-[#556D10] dark:text-[#A3E635] inline-flex items-center gap-1 pt-1">
              <span>Abrir submódulo</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function Mod02ChartOfAccountsScreen() {
  const [drawers, setDrawers] = useState<
    Array<{ code: DrawerCode; label: string; accounts: Mod02AccountDto[] }>
  >([]);
  const [activeDrawer, setActiveDrawer] = useState<DrawerCode>('ASSETS');
  const [selected, setSelected] = useState<Mod02AccountDto | null>(null);
  const [newCode, setNewCode] = useState('1.1.08.001');
  const [newName, setNewName] = useState('Fondo Fijo Sucursal');
  const [currencyCode, setCurrencyCode] = useState('LOCAL');
  const [isControl, setIsControl] = useState(false);
  const [isBudget, setIsBudget] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod02FetchJson<{
        drawers: Array<{ code: DrawerCode; label: string; accounts: Mod02AccountDto[] }>;
      }>('/api/v1/finance/chart-of-accounts/tree');
      setDrawers(res.drawers);
      const curList = res.drawers.find((d) => d.code === activeDrawer)?.accounts ?? [];
      if (curList.length && !selected) setSelected(curList[0]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando plan de cuentas');
    }
  }, [activeDrawer, selected]);

  useEffect(() => {
    load();
  }, [load]);

  const activeGroup = drawers.find((d) => d.code === activeDrawer);
  const drawerMeta = FIN_DRAWERS.find((d) => d.code === activeDrawer)!;

  const handleCreate = async () => {
    setError(null);
    setOk(null);
    try {
      const parentTitle = activeGroup?.accounts.find((a) => !a.isPostable);
      await mod02FetchJson('/api/v1/finance/chart-of-accounts', {
        method: 'POST',
        body: JSON.stringify({
          accountCode: newCode,
          name: newName,
          drawerCode: activeDrawer,
          accountType: drawerMeta.accountType,
          parentAccountId: parentTitle?.accountId ?? null,
          levelNum: parentTitle ? 2 : 1,
          isPostable: true,
          currencyCode,
          isControlAccount: isControl,
          isBudgetRelevant: isBudget,
        }),
      });
      setOk(`Cuenta '${newCode}' creada en cajón ${drawerMeta.label}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando cuenta');
    }
  };

  const handleApplyRg49 = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<{ accountsCount: number }>(
        '/api/v1/finance/chart-of-accounts',
        {
          method: 'POST',
          body: JSON.stringify({ action: 'APPLY_RG49_TEMPLATE' }),
        }
      );
      setOk(`Plan RG 49/2014 (5 niveles) aplicado correctamente (${res.accountsCount} cuentas).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error aplicando Plan RG 49/2014');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />

      {/* Selector 8 Cajones */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Cajones del Plan de Cuentas">
          {FIN_DRAWERS.map((d) => (
            <button
              key={d.code}
              type="button"
              role="tab"
              aria-selected={activeDrawer === d.code}
              onClick={() => {
                setActiveDrawer(d.code);
                const list = drawers.find((x) => x.code === d.code)?.accounts ?? [];
                setSelected(list[0] ?? null);
              }}
              className={activeDrawer === d.code ? MOD02_BTN_PRIMARY : MOD02_BTN_SECONDARY}
            >
              {d.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => void handleApplyRg49()} className={MOD02_BTN_SECONDARY}>
          Aplicar Plan RG 49/2014 (5 niveles)
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Árbol Jerárquico de cuentas */}
        <div className="lg:col-span-2 studio-card rounded-[14px] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <FolderTree className="w-4 h-4 text-[#556D10]" />
              <span>Árbol contable — {drawerMeta.label}</span>
            </h2>
            <span className="font-mono text-[12px] text-[var(--studio-muted)]">
              {(activeGroup?.accounts ?? []).length} cuentas
            </span>
          </div>
          <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
            {(activeGroup?.accounts ?? []).map((acct) => (
              <li key={acct.accountId}>
                <button
                  type="button"
                  onClick={() => setSelected(acct)}
                  style={{ paddingLeft: `${Math.max(0, acct.levelNum - 1) * 18 + 8}px` }}
                  className={`w-full py-2.5 pr-3 flex items-center justify-between text-left rounded-[8px] transition-colors cursor-pointer ${
                    selected?.accountId === acct.accountId
                      ? 'bg-[#556D10]/12 text-[var(--studio-ink)]'
                      : 'hover:bg-[var(--studio-elevated)]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="font-mono font-bold text-[var(--studio-ink)]">{acct.accountCode}</span>
                    <span className={!acct.isPostable ? 'font-bold text-[var(--studio-ink)]' : 'text-[var(--studio-body)]'}>
                      {acct.name}
                    </span>
                    {!acct.isPostable && (
                      <span className="text-[11px] font-mono text-[var(--studio-muted)]">[Título]</span>
                    )}
                    {acct.isConfidential && (
                      <Lock className="w-3.5 h-3.5 text-[#B54708]" />
                    )}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[var(--studio-ink)]">
                    {acct.rolledUpBalanceLc ?? acct.balanceLc}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        {/* Inspector y Alta de Cuenta */}
        <div className="space-y-4">
          {selected && (
            <div className="studio-card rounded-[14px] p-5 space-y-2.5">
              <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Detalle de cuenta</h2>
              <dl className="divide-y divide-[var(--studio-border)] text-[12.5px]">
                <div className="py-1.5 flex justify-between"><dt className="text-[var(--studio-muted)]">Código</dt><dd className="font-mono font-bold">{selected.accountCode}</dd></div>
                <div className="py-1.5 flex justify-between"><dt className="text-[var(--studio-muted)]">Nivel RG 49</dt><dd className="font-mono tabular-nums">Nivel {selected.levelNum} · {selected.rg49RubroCode ?? '—'}</dd></div>
                <div className="py-1.5 flex justify-between"><dt className="text-[var(--studio-muted)]">Código DNIT 948</dt><dd className="font-mono">{selected.dnit948Code ?? '—'}</dd></div>
                <div className="py-1.5 flex justify-between"><dt className="text-[var(--studio-muted)]">Sección</dt><dd>{selected.isCurrentSection ? 'Corriente' : 'No Corriente / PN'}</dd></div>
                <div className="py-1.5 flex justify-between"><dt className="text-[var(--studio-muted)]">Deducible IRE</dt><dd>{selected.isIreDeductible ? 'Sí' : 'No deducible'}</dd></div>
                <div className="py-1.5 flex justify-between"><dt className="text-[var(--studio-muted)]">Afectación IVA</dt><dd className="font-mono">{selected.ivaAffectationDefault}</dd></div>
                <div className="py-1.5 flex justify-between"><dt className="text-[var(--studio-muted)]">Tipo</dt><dd>{selected.isPostable ? 'Activa (Imputable)' : 'Título (No imputable)'}</dd></div>
                <div className="py-1.5 flex justify-between"><dt className="text-[var(--studio-muted)]">Moneda</dt><dd className="font-mono">{selected.currencyCode}</dd></div>
                <div className="py-1.5 flex justify-between"><dt className="text-[var(--studio-muted)]">Saldo LC</dt><dd className="font-mono font-bold tabular-nums">{selected.balanceLc}</dd></div>
                <div className="py-1.5 flex justify-between"><dt className="text-[var(--studio-muted)]">Asociada (Control)</dt><dd>{selected.isControlAccount ? 'Sí' : 'No'}</dd></div>
                <div className="py-1.5 flex justify-between"><dt className="text-[var(--studio-muted)]">Relevante Presupuesto</dt><dd>{selected.isBudgetRelevant ? 'Sí' : 'No'}</dd></div>
              </dl>
            </div>
          )}

          <form onSubmit={(e) => { stopSubmit(e); handleCreate(); }} className="studio-card rounded-[14px] p-5 space-y-2.5">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Nueva cuenta imputable</h2>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Código de cuenta</span>
              <input value={newCode} onChange={(e) => setNewCode(e.target.value)} required className={MOD02_INPUT} />
            </label>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Nombre</span>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} required className={MOD02_INPUT} />
            </label>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Moneda</span>
              <select value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)} className={MOD02_INPUT}>
                <option value="LOCAL">LOCAL (Moneda Local)</option>
                <option value="ALL">ALL (Todas las Monedas)</option>
                <option value="USD">USD (Específica)</option>
                <option value="EUR">EUR (Específica)</option>
              </select>
            </label>
            <div className="flex flex-col gap-1.5 pt-1 text-[12.5px]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={isControl} onChange={(e) => setIsControl(e.target.checked)} />
                <span>Cuenta Asociada (Control)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={isBudget} onChange={(e) => setIsBudget(e.target.checked)} />
                <span>Relevante a Presupuesto</span>
              </label>
            </div>
            <button type="submit" className={MOD02_BTN_PRIMARY}>
              <Plus className="w-4 h-4" />
              <span>Crear cuenta</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function Mod02EditChartOfAccountsScreen() {
  const [accounts, setAccounts] = useState<Mod02AccountDto[]>([]);
  const [selectedId, setSelectedId] = useState<number>(0);
  const [isFrozen, setIsFrozen] = useState(false);
  const [isBudget, setIsBudget] = useState(false);
  const [isConfidential, setIsConfidential] = useState(false);
  const [drawerCode, setDrawerCode] = useState<DrawerCode>('ASSETS');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod02FetchJson<{ accounts: Mod02AccountDto[] }>('/api/v1/finance/chart-of-accounts');
      setAccounts(res.accounts);
      const first = res.accounts[0];
      if (first && !selectedId) {
        setSelectedId(first.accountId);
        setIsFrozen(first.isFrozen);
        setIsBudget(first.isBudgetRelevant);
        setIsConfidential(first.isConfidential);
        setDrawerCode(first.drawerCode);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando cuentas');
    }
  }, [selectedId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSave = async () => {
    setError(null);
    setOk(null);
    try {
      await mod02FetchJson('/api/v1/finance/chart-of-accounts', {
        method: 'PATCH',
        body: JSON.stringify({
          accountId: selectedId,
          patch: { isFrozen, isBudgetRelevant: isBudget, isConfidential, drawerCode },
        }),
      });
      setOk('Propiedades y ubicación jerárquica actualizadas.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error actualizando cuenta');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 space-y-4">
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">Reorganizar atributos del Plan de Cuentas</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Cuenta a editar</span>
            <select
              value={selectedId}
              onChange={(e) => {
                const id = Number(e.target.value);
                setSelectedId(id);
                const found = accounts.find((a) => a.accountId === id);
                if (found) {
                  setIsFrozen(found.isFrozen);
                  setIsBudget(found.isBudgetRelevant);
                  setIsConfidential(found.isConfidential);
                  setDrawerCode(found.drawerCode);
                }
              }}
              className={MOD02_INPUT}
            >
              {accounts.map((a) => (
                <option key={a.accountId} value={a.accountId}>{a.accountCode} — {a.name}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Cajón contable</span>
            <select value={drawerCode} onChange={(e) => setDrawerCode(e.target.value as DrawerCode)} className={MOD02_INPUT}>
              {FIN_DRAWERS.map((d) => (
                <option key={d.code} value={d.code}>{d.label}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-5 text-[13px]">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={isFrozen} onChange={(e) => setIsFrozen(e.target.checked)} />
            <span>Cuenta congelada</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={isBudget} onChange={(e) => setIsBudget(e.target.checked)} />
            <span>Control presupuestario activo</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={isConfidential} onChange={(e) => setIsConfidential(e.target.checked)} />
            <span>Cuenta confidencial (RBAC)</span>
          </label>
        </div>
        <button type="button" onClick={handleSave} className={MOD02_BTN_PRIMARY}>Guardar cambios</button>
      </div>
    </div>
  );
}

interface EditableJeLine {
  accountCode: string;
  debitLC: string;
  creditLC: string;
  fcCurrency: string;
  debitFC: string;
  creditFC: string;
  dim1Code: string;
  lineMemo: string;
}

export function Mod02JournalEntryScreen() {
  const [entries, setEntries] = useState<Array<{ trans_id: number; posting_date: string; memo: string; total_debit_lc: string; total_debit_sc: string; is_reversed: boolean }>>([]);
  const [accounts, setAccounts] = useState<Mod02AccountDto[]>([]);
  const [postingDate, setPostingDate] = useState('2026-05-15');
  const [memo, setMemo] = useState('Provisión honorarios consultoría');
  const [autoStorno, setAutoStorno] = useState(false);
  const [stornoDate, setStornoDate] = useState('2026-06-01');
  const [lines, setLines] = useState<EditableJeLine[]>([
    { accountCode: '6.1.01.001', debitLC: '1000000', creditLC: '0', fcCurrency: '', debitFC: '0', creditFC: '0', dim1Code: 'ADM', lineMemo: 'Gasto consultoría' },
    { accountCode: '1.1.01.001', debitLC: '0', creditLC: '1000000', fcCurrency: '', debitFC: '0', creditFC: '0', dim1Code: '', lineMemo: 'Contrapartida caja' },
  ]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewData, setPreviewData] = useState<JournalPreviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [eRes, aRes] = await Promise.all([
        mod02FetchJson<{ entries: typeof entries }>('/api/v1/finance/journal-entries'),
        mod02FetchJson<{ accounts: Mod02AccountDto[] }>('/api/v1/finance/chart-of-accounts'),
      ]);
      setEntries(eRes.entries);
      setAccounts(aRes.accounts.filter((a) => a.isPostable));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando asientos');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const buildPayload = () => ({
    postingDate,
    dueDate: postingDate,
    taxDate: postingDate,
    memo,
    autoStorno,
    stornoDate: autoStorno ? stornoDate : null,
    lines: lines.map((l) => ({
      accountCode: l.accountCode,
      debitLC: l.debitLC || '0',
      creditLC: l.creditLC || '0',
      fcCurrency: l.fcCurrency || null,
      debitFC: l.debitFC || '0',
      creditFC: l.creditFC || '0',
      dim1Code: l.dim1Code || null,
      lineMemo: l.lineMemo,
    })),
  });

  const handleSimulate = async () => {
    setError(null);
    try {
      const sim = await mod02FetchJson<{
        totalDebitLc: string;
        totalCreditLc: string;
        totalDebitSc: string;
        totalCreditSc: string;
        lines: Array<{
          accountCode: string;
          accountName: string;
          debitLc: string;
          creditLc: string;
          debitSc: string;
          creditSc: string;
          lineMemo: string;
        }>;
      }>('/api/v1/finance/journal-entries/simulate', {
        method: 'POST',
        body: JSON.stringify(buildPayload()),
      });
      setPreviewData({
        postingDateIso: postingDate,
        dueDateIso: postingDate,
        memo,
        localCurrency: 'PYG',
        systemCurrency: 'USD',
        totalDebitLc: sim.totalDebitLc,
        totalCreditLc: sim.totalCreditLc,
        totalDebitSc: sim.totalDebitSc,
        totalCreditSc: sim.totalCreditSc,
        lines: sim.lines.map((l, idx) => ({
          lineId: idx + 1,
          accountCode: l.accountCode,
          accountName: l.accountName,
          debitLc: l.debitLc,
          creditLc: l.creditLc,
          debitSc: l.debitSc,
          creditSc: l.creditSc,
          memo: l.lineMemo,
        })),
      });
      setPreviewOpen(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error simulando asiento');
    }
  };

  const handlePost = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<{ transId: number; totalDebitLc: string }>('/api/v1/finance/journal-entries', {
        method: 'POST',
        body: JSON.stringify(buildPayload()),
      });
      setOk(`Asiento contable inmutable JDT-#${res.transId} contabilizado (${res.totalDebitLc} LC).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error contabilizando asiento');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />

      <div className="studio-card rounded-[14px] p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Fecha contabilización</span>
            <input type="date" value={postingDate} onChange={(e) => setPostingDate(e.target.value)} className={MOD02_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)] md:col-span-2">
            <span>Comentarios / Glosa</span>
            <input value={memo} onChange={(e) => setMemo(e.target.value)} className={MOD02_INPUT} />
          </label>
          <div className="flex flex-col gap-1.5 text-[12.5px]">
            <label className="flex items-center gap-2 cursor-pointer font-semibold">
              <input type="checkbox" checked={autoStorno} onChange={(e) => setAutoStorno(e.target.checked)} />
              <span>Reversión automática</span>
            </label>
            {autoStorno && (
              <input aria-label="Fecha de reversión automática" type="date" value={stornoDate} onChange={(e) => setStornoDate(e.target.value)} className={`${MOD02_INPUT} py-1 sm:text-[12px]`} />
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-2">Cuenta Contable</th>
                <th className="py-2 pr-2">Debe LC</th>
                <th className="py-2 pr-2">Haber LC</th>
                <th className="py-2 pr-2">Dim 1</th>
                <th className="py-2 pr-2">Glosa línea</th>
                <th className="py-2"></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, idx) => (
                <tr key={idx} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-2">
                    <select
                      aria-label={`Cuenta contable línea ${idx + 1}`}
                      value={l.accountCode}
                      onChange={(e) => {
                        const copy = [...lines];
                        copy[idx].accountCode = e.target.value;
                        setLines(copy);
                      }}
                      className={`${MOD02_INPUT} py-1.5 sm:text-[12px]`}
                    >
                      {accounts.map((a) => (
                        <option key={a.accountCode} value={a.accountCode}>{a.accountCode} — {a.name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      aria-label={`Debe LC línea ${idx + 1}`}
                      value={l.debitLC}
                      onChange={(e) => {
                        const copy = [...lines];
                        copy[idx].debitLC = e.target.value;
                        setLines(copy);
                      }}
                      className={`${MOD02_INPUT} py-1.5 font-mono w-28`}
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      aria-label={`Haber LC línea ${idx + 1}`}
                      value={l.creditLC}
                      onChange={(e) => {
                        const copy = [...lines];
                        copy[idx].creditLC = e.target.value;
                        setLines(copy);
                      }}
                      className={`${MOD02_INPUT} py-1.5 font-mono w-28`}
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      aria-label={`Dimensión 1 línea ${idx + 1}`}
                      value={l.dim1Code}
                      onChange={(e) => {
                        const copy = [...lines];
                        copy[idx].dim1Code = e.target.value;
                        setLines(copy);
                      }}
                      placeholder="ADM"
                      className={`${MOD02_INPUT} py-1.5 font-mono w-20`}
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      aria-label={`Glosa línea ${idx + 1}`}
                      value={l.lineMemo}
                      onChange={(e) => {
                        const copy = [...lines];
                        copy[idx].lineMemo = e.target.value;
                        setLines(copy);
                      }}
                      className={`${MOD02_INPUT} py-1.5`}
                    />
                  </td>
                  <td className="py-2 text-right">
                    <button
                      type="button"
                      onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                      disabled={lines.length <= 2}
                      className="p-1.5 text-[var(--studio-muted)] hover:text-[#B42318] dark:hover:text-[#FCA5A5] disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap justify-between gap-2 pt-2">
          <button
            type="button"
            onClick={() =>
              setLines([
                ...lines,
                { accountCode: accounts[0]?.accountCode ?? '6.1.01.001', debitLC: '0', creditLC: '0', fcCurrency: '', debitFC: '0', creditFC: '0', dim1Code: '', lineMemo: '' },
              ])
            }
            className={MOD02_BTN_SECONDARY}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Agregar línea</span>
          </button>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleSimulate} className={MOD02_BTN_SECONDARY}>
              <Scale className="w-3.5 h-3.5" />
              <span>Vista previa de asiento</span>
            </button>
            <button type="button" onClick={handlePost} className={MOD02_BTN_PRIMARY}>
              <BookOpen className="w-4 h-4" />
              <span>Crear asiento (Inmutable)</span>
            </button>
          </div>
        </div>
      </div>

      <div className="studio-card rounded-[14px] p-5">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)] mb-2">Asientos contabilizados recientes</h2>
        <ErpResponsiveTable
          rows={entries}
          rowKey={(e) => e.trans_id}
          tableClassName="w-full text-left text-[13px]"
          emptyText="Sin asientos contabilizados recientes."
          mobileTitle={(e) => <GoldenArrowLink code={`AS-${e.trans_id}`} entityType="DOCUMENT" />}
          mobileSubtitle={(e) => `${String(e.posting_date).slice(0, 10)} · ${e.memo}`}
          mobileBadge={(e) =>
            e.is_reversed ? (
              <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">Revertido</span>
            ) : null
          }
          columns={[
            {
              key: 'entry',
              header: 'Asiento',
              hideOnMobile: true,
              render: (e) => <GoldenArrowLink code={`JDT-${e.trans_id}`} entityType="DOCUMENT" />,
            },
            {
              key: 'date',
              header: 'Fecha',
              hideOnMobile: true,
              cellClassName: 'font-mono tabular-nums',
              render: (e) => String(e.posting_date).slice(0, 10),
            },
            {
              key: 'memo',
              header: 'Glosa',
              hideOnMobile: true,
              render: (e) => `${e.memo}${e.is_reversed ? ' (Revertido)' : ''}`,
            },
            {
              key: 'debitLc',
              header: 'Debe LC',
              align: 'right',
              cellClassName: 'font-mono tabular-nums',
              render: (e) => e.total_debit_lc,
            },
            {
              key: 'debitSc',
              header: 'Debe SC',
              align: 'right',
              cellClassName: 'font-mono tabular-nums',
              render: (e) => e.total_debit_sc,
            },
          ]}
        />
      </div>

      <JournalPreviewModal open={previewOpen} onClose={() => setPreviewOpen(false)} preview={previewData} />
    </div>
  );
}

export function Mod02JournalVouchersScreen() {
  const [batches, setBatches] = useState<Array<{ batch_id: number; batch_num: number; description: string; status: string; total_debit_lc: string }>>([]);
  const [description, setDescription] = useState('Lote ajustes mensuales');
  const [amountLc, setAmountLc] = useState('500000');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod02FetchJson<{ batches: typeof batches }>('/api/v1/finance/journal-vouchers');
      setBatches(res.batches);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando lotes');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateBatch = async () => {
    setError(null);
    setOk(null);
    try {
      await mod02FetchJson('/api/v1/finance/journal-vouchers', {
        method: 'POST',
        body: JSON.stringify({
          description,
          entries: [
            {
              postingDate: '2026-05-20',
              memo: description,
              lines: [
                { accountCode: '6.1.01.001', debitLC: amountLc },
                { accountCode: '1.1.01.001', creditLC: amountLc },
              ],
            },
          ],
        }),
      });
      setOk('Lote preliminar creado.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando lote');
    }
  };

  const handlePostBatch = async (batchId: number) => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<{ postedTransIds: number[] }>(
        `/api/v1/finance/journal-vouchers/${batchId}/post`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setOk(`Lote #${batchId} contabilizado atómicamente (${res.postedTransIds.length} asientos).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al contabilizar lote (rollback total aplicado)');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Descripción del lote</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} className={MOD02_INPUT} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Importe borrador (LC)</span>
          <input value={amountLc} onChange={(e) => setAmountLc(e.target.value)} className={MOD02_INPUT} />
        </label>
        <button type="button" onClick={handleCreateBatch} className={MOD02_BTN_PRIMARY}>
          <Layers className="w-4 h-4" />
          <span>Crear lote preliminar</span>
        </button>
      </div>

      <div className="studio-card rounded-[14px] p-5">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Lote</th>
                <th className="py-2 pr-3">Descripción</th>
                <th className="py-2 pr-3">Total LC</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 text-right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.batch_id} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2.5 pr-3 font-mono font-bold">LOTE-{b.batch_num}</td>
                  <td className="py-2.5 pr-3">{b.description}</td>
                  <td className="py-2.5 pr-3 font-mono">{b.total_debit_lc}</td>
                  <td className="py-2.5 pr-3 font-mono">{b.status}</td>
                  <td className="py-2.5 text-right">
                    {b.status === 'OPEN' && (
                      <button type="button" onClick={() => handlePostBatch(b.batch_id)} className={MOD02_BTN_PRIMARY}>
                        Contabilizar lote atómico
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function Mod02PostingTemplatesScreen() {
  const [templates, setTemplates] = useState<Array<{ template_id: number; code: string; name: string }>>([]);
  const [code, setCode] = useState('ALQ-SPLIT');
  const [name, setName] = useState('Distribución Alquileres 60/40');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod02FetchJson<{ templates: typeof templates }>('/api/v1/finance/posting-templates');
      setTemplates(res.templates);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando modelos');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async () => {
    setError(null);
    setOk(null);
    try {
      await mod02FetchJson('/api/v1/finance/posting-templates', {
        method: 'POST',
        body: JSON.stringify({
          code,
          name,
          lines: [
            { accountCode: '6.1.01.001', debitPct: '60', dim1Code: 'ADM' },
            { accountCode: '6.1.01.001', debitPct: '40', dim1Code: 'COM' },
            { accountCode: '1.1.01.001', creditPct: '100' },
          ],
        }),
      });
      setOk(`Modelo '${code}' guardado.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando modelo');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Código modelo</span>
          <input value={code} onChange={(e) => setCode(e.target.value)} className={MOD02_INPUT} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Descripción</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={MOD02_INPUT} />
        </label>
        <button type="button" onClick={handleCreate} className={MOD02_BTN_PRIMARY}>Crear modelo porcentual</button>
      </div>
      <div className="studio-card rounded-[14px] p-5">
        <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
          {templates.map((t) => (
            <li key={t.template_id} className="py-2 flex justify-between">
              <span className="font-mono font-bold">{t.code}</span>
              <span>{t.name}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function Mod02RecurringPostingsScreen() {
  const [items, setItems] = useState<Array<{ recurring_id: number; code: string; description: string; frequency: string; next_execution_date: string; executed_count: number }>>([]);
  const [code, setCode] = useState('SEG-MENSUAL');
  const [description, setDescription] = useState('Devengo mensual seguros corporativos');
  const [nextDate, setNextDate] = useState('2026-05-01');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod02FetchJson<{ items: typeof items }>('/api/v1/finance/recurring-postings');
      setItems(res.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando periódicas');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async () => {
    setError(null);
    setOk(null);
    try {
      await mod02FetchJson('/api/v1/finance/recurring-postings', {
        method: 'POST',
        body: JSON.stringify({
          code,
          description,
          frequency: 'MONTHLY',
          nextExecutionDate: nextDate,
          lines: [
            { accountCode: '6.1.01.001', debitLC: '450000' },
            { accountCode: '1.1.01.001', creditLC: '450000' },
          ],
        }),
      });
      setOk(`Contabilización periódica '${code}' programada.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error programando periódica');
    }
  };

  const handleRunDue = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<{ executedCount: number }>('/api/v1/finance/recurring-postings/execute', {
        method: 'POST',
        body: JSON.stringify({ asOfDate: '2026-12-31' }),
      });
      setOk(`${res.executedCount} contabilización(es) periódica(s) ejecutadas.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando lote periódico');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 flex flex-wrap gap-3 items-end justify-between">
        <div className="flex flex-wrap gap-2 items-end">
          <input aria-label="Código de asiento recurrente" value={code} onChange={(e) => setCode(e.target.value)} className={`${MOD02_INPUT} w-36`} />
          <input aria-label="Descripción del asiento recurrente" value={description} onChange={(e) => setDescription(e.target.value)} className={`${MOD02_INPUT} w-64`} />
          <input aria-label="Próxima fecha de ejecución" type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} className={`${MOD02_INPUT} w-40`} />
          <button type="button" onClick={handleCreate} className={MOD02_BTN_PRIMARY}>Programar</button>
        </div>
        <button type="button" onClick={handleRunDue} className={MOD02_BTN_SECONDARY}>
          <CalendarClock className="w-4 h-4" />
          <span>Ejecutar pendientes</span>
        </button>
      </div>
      <div className="studio-card rounded-[14px] p-5">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Código</th>
                <th className="py-2 pr-3">Descripción</th>
                <th className="py-2 pr-3">Frecuencia</th>
                <th className="py-2 pr-3">Próxima Fecha</th>
                <th className="py-2">Ejecuciones</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.recurring_id} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-3 font-mono font-bold">{i.code}</td>
                  <td className="py-2 pr-3">{i.description}</td>
                  <td className="py-2 pr-3 font-mono">{i.frequency}</td>
                  <td className="py-2 pr-3 font-mono tabular-nums">{i.next_execution_date ? String(i.next_execution_date).slice(0, 10) : 'Completado'}</td>
                  <td className="py-2 font-mono tabular-nums">{i.executed_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function Mod02ReverseTransactionsScreen() {
  const [entries, setEntries] = useState<Array<{ trans_id: number; posting_date: string; memo: string; total_debit_lc: string; is_reversed: boolean; auto_storno: boolean; storno_date: string | null }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod02FetchJson<{ entries: typeof entries }>('/api/v1/finance/journal-entries');
      setEntries(res.entries);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando transacciones');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleReverse = async (transId: number) => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<{ reversalTransId: number }>(
        `/api/v1/finance/journal-entries/${transId}/reverse`,
        { method: 'POST', body: JSON.stringify({ reversalDate: '2026-06-01' }) }
      );
      setOk(`Asiento #${transId} anulado mediante contra-asiento inmutable #${res.reversalTransId}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error revirtiendo asiento');
    }
  };

  const handleExecuteStornos = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<{ reversedCount: number }>('/api/v1/finance/journal-entries', {
        method: 'POST',
        body: JSON.stringify({ action: 'EXECUTE_AUTO_STORNOS', asOfDate: '2026-12-31' }),
      });
      setOk(`${res.reversedCount} reversión(es) automática(s) ejecutada(s).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando reversión automática');
    }
  };

  return (
    <div className="space-y-4">
      <Mod02Notice error={error} ok={ok} />
      <div className="flex justify-end">
        <button type="button" onClick={handleExecuteStornos} className={MOD02_BTN_PRIMARY}>
          <RotateCcw className="w-4 h-4" />
          <span>Ejecutar reversiones programadas</span>
        </button>
      </div>
      <div className="studio-card rounded-[14px] p-5 overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Asiento</th>
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3">Glosa</th>
              <th className="py-2 pr-3 text-right">Importe LC</th>
              <th className="py-2 text-right">Acción</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.trans_id} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 font-mono font-bold">AS-{e.trans_id}</td>
                <td className="py-2 pr-3 font-mono tabular-nums">{String(e.posting_date).slice(0, 10)}</td>
                <td className="py-2 pr-3">{e.memo}</td>
                <td className="py-2 pr-3 font-mono text-right tabular-nums">{e.total_debit_lc}</td>
                <td className="py-2 text-right">
                  {e.is_reversed ? (
                    <span className="text-[12px] text-[var(--studio-muted)]">Ya revertido</span>
                  ) : (
                    <button type="button" onClick={() => handleReverse(e.trans_id)} className={MOD02_BTN_SECONDARY}>
                      Generar contra-asiento
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
