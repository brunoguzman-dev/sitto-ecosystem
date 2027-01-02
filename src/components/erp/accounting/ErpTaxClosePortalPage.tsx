'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  PY_ERP_PERMISSION_LABELS,
  PY_ERP_ROLE_DEFINITIONS,
  canErpRolePerform,
  computeRg90PeriodSummary,
  evaluatePreMarangatuChecklist,
  mapApiRg90RowToPortalInput,
  type PyErpPermission,
  type PyErpRole,
  type Rg90LedgerRowInput,
} from '@/modules/finance/py-accountant-portal-domain';
import { sittoErpFetch } from '@/lib/sitto-http-client';

const PAGE_SIZE = 10;

function formatGs(value: string | number): string {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return '0';
  return Math.round(num)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

const KEY_PERMISSIONS: PyErpPermission[] = [
  'erp:accounting:read',
  'erp:accounting:close',
  'erp:rg90:export',
  'erp:sifen:monitor',
  'erp:bank:reconcile',
  'erp:sifen:emit',
  'erp:pos:operate',
  'crm:pipeline:write',
  'erp:settings:manage',
];

export function ErpTaxClosePortalPage() {
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [activeRole, setActiveRole] = useState<PyErpRole>('EXTERNAL_ACCOUNTANT');
  const [sessionRoleLabel, setSessionRoleLabel] = useState<string>('Contador Externo');
  const [bookFilter, setBookFilter] = useState<'ALL' | 'VENTAS' | 'COMPRAS'>('ALL');
  const [page, setPage] = useState(1);
  const [entries, setEntries] = useState<Rg90LedgerRowInput[]>([]);
  const [unpostedPurchasesCount, setUnpostedPurchasesCount] = useState(0);
  const [timbrados, setTimbrados] = useState<
    Array<{ timbradoNumber: string; validFrom: string; validTo: string; active: boolean }>
  >([]);
  const [journalEntries, setJournalEntries] = useState<
    Array<{ entryCode: string; lines: Array<{ accountCode: string; debit: string | number; credit: string | number }> }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [fiscalRecon, setFiscalRecon] = useState<{
    rows: Array<{ accountCode: string; name: string; totalDebitLc: string; totalCreditLc: string; netLc: string }>;
    summary: Record<string, string>;
  } | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const loadPeriodData = useCallback(async (targetPeriod: string) => {
    setLoading(true);
    setNotice(null);
    const [yearStr, monthStr] = targetPeriod.split('-');
    const year = Number(yearStr) || 2026;
    const month = Number(monthStr) || 12;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const fromDate = `${yearStr}-${monthStr}-01`;
    const toDate = `${yearStr}-${monthStr}-${String(lastDay).padStart(2, '0')}`;

    try {
      const [rawData, recon, timbRes, jeRes, purRes, gateRes] = await Promise.all([
        sittoErpFetch<{ rows?: Array<Record<string, unknown>> }>(
          `/api/v1/finance/tax-py/rg90?year=${year}&month=${month}&bookType=ALL&format=JSON`,
          { method: 'GET' }
        ),
        sittoErpFetch<{
          rows: Array<{ accountCode: string; name: string; totalDebitLc: string; totalCreditLc: string; netLc: string }>;
          summary: Record<string, string>;
        }>('/api/v1/finance/reports/fiscal-reconciliation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fromDate, toDate }),
        }).catch(() => null),
        sittoErpFetch<{
          items?: Array<{
            timbradoNumber?: string;
            validFrom?: string;
            validTo?: string;
            isActive?: boolean;
          }>;
        }>('/api/v1/admin/timbrados', { method: 'GET' }).catch(() => null),
        sittoErpFetch<{
          entries?: Array<{
            trans_id?: number | string;
            number?: number | string;
            trans_num?: number | string;
            posting_date?: string;
            lines?: Array<{
              accountId?: number | string;
              shortName?: string;
              debitLc?: string | number;
              creditLc?: string | number;
            }>;
          }>;
          periodBalanceAudit?: {
            totalEntries: number;
            unbalancedCount: number;
            unbalancedEntries: Array<{
              transId: number;
              number: number;
              debitLc: string;
              creditLc: string;
              diffLc: string;
            }>;
          };
        }>(
          `/api/v1/finance/journal-entries?fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}&includeBalanceAudit=1`,
          { method: 'GET' }
        ).catch(() => null),
        sittoErpFetch<{
          invoices?: Array<{
            posting_date?: string;
            doc_status?: string;
            journal_entry_id?: number | string | null;
          }>;
        }>('/api/v1/purchasing/invoices', { method: 'GET' }).catch(() => null),
        sittoErpFetch<{
          activeSession?: { roleCode?: string } | null;
        }>('/api/v1/erp/gate/my-companies', { method: 'GET' }).catch(() => null),
      ]);

      const rawRole = String(gateRes?.activeSession?.roleCode ?? '').trim().toUpperCase();
      if (rawRole) {
        if (rawRole === 'EXTERNAL_ACCOUNTANT') {
          setActiveRole('EXTERNAL_ACCOUNTANT');
          setSessionRoleLabel('Contador Externo');
        } else {
          setActiveRole('OWNER_ADMIN');
          setSessionRoleLabel(rawRole);
        }
      }

      const mappedTimbrados = (timbRes?.items ?? [])
        .filter((t) => t.timbradoNumber)
        .map((t) => ({
          timbradoNumber: String(t.timbradoNumber ?? ''),
          validFrom: String(t.validFrom ?? ''),
          validTo: String(t.validTo ?? ''),
          active: Boolean(t.isActive),
        }));

      const mappedJournals = (jeRes?.entries ?? [])
        .filter((je) => {
          const pDate = String(je.posting_date ?? '').slice(0, 7);
          return !pDate || pDate === targetPeriod;
        })
        .map((je) => ({
          entryCode: `JE-${je.number ?? je.trans_num ?? je.trans_id ?? ''}`,
          lines: (je.lines ?? []).map((ln) => ({
            accountCode: String(ln.shortName || ln.accountId || 'GL'),
            debit: ln.debitLc ?? 0,
            credit: ln.creditLc ?? 0,
          })),
        }));

      const seenCodes = new Set(mappedJournals.map((j) => j.entryCode));
      for (const u of jeRes?.periodBalanceAudit?.unbalancedEntries ?? []) {
        const code = `JE-${u.number ?? u.transId}`;
        if (!seenCodes.has(code)) {
          mappedJournals.push({
            entryCode: code,
            lines: [
              { accountCode: 'AUDIT', debit: u.debitLc, credit: u.creditLc },
            ],
          });
        }
      }

      const unpostedCount = (purRes?.invoices ?? []).filter((inv) => {
        const pDate = String(inv.posting_date ?? '').slice(0, 7);
        if (pDate && pDate !== targetPeriod) return false;
        const st = String(inv.doc_status ?? '').toUpperCase();
        return st === 'DRAFT' || inv.journal_entry_id == null;
      }).length;

      const data = rawData as { rows?: Array<Record<string, unknown>> } | null;
      const normalizedEntries = Array.isArray(data?.rows)
        ? data.rows.map((row) => mapApiRg90RowToPortalInput(row))
        : [];
      setEntries(normalizedEntries);
      setFiscalRecon(recon);
      setTimbrados(mappedTimbrados);
      setJournalEntries(mappedJournals);
      setUnpostedPurchasesCount(unpostedCount);
    } catch (err) {
      setEntries([]);
      setFiscalRecon(null);
      setTimbrados([]);
      setJournalEntries([]);
      setUnpostedPurchasesCount(0);
      setNotice({
        kind: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No se pudo cargar el Libro IVA RG 90 desde la base de datos.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setPage(1);
    void loadPeriodData(period);
  }, [period, loadPeriodData]);

  const handleSyncRg90 = async () => {
    setSyncing(true);
    setNotice(null);
    const [yearStr, monthStr] = period.split('-');
    const year = Number(yearStr) || 2026;
    const month = Number(monthStr) || 12;
    try {
      await sittoErpFetch<unknown>('/api/v1/finance/tax-py/rg90', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'SYNC', year, month }),
      });
      setNotice({ kind: 'ok', text: `Libro IVA RG 90 sincronizado para ${period}.` });
      await loadPeriodData(period);
    } catch (err) {
      setNotice({
        kind: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No se pudo completar la sincronización del Libro RG 90. Verificá tu sesión y reintentá.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleDownloadCsv = (book: 'VENTAS' | 'COMPRAS') => {
    if (!canErpRolePerform(activeRole, 'erp:rg90:export')) {
      setNotice({ kind: 'err', text: 'Tu rol actual no tiene permiso para exportar RG 90.' });
      return;
    }
    const [yearStr, monthStr] = period.split('-');
    const url = `/api/v1/finance/tax-py/rg90?year=${yearStr}&month=${monthStr}&bookType=${book}&format=CSV&download=1`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleDownloadMarangatuTxt = (book: 'ALL' | 'VENTAS' | 'COMPRAS' = 'ALL') => {
    if (!canErpRolePerform(activeRole, 'erp:rg90:export')) {
      setNotice({ kind: 'err', text: 'Tu rol actual no tiene permiso para exportar RG 90 Marangatú.' });
      return;
    }
    const [yearStr, monthStr] = period.split('-');
    const url = `/api/v1/finance/tax-py/rg90?year=${yearStr}&month=${monthStr}&bookType=${book}&format=MARANGATU_TXT&download=1`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleDownloadTesakaJson = () => {
    if (!canErpRolePerform(activeRole, 'erp:rg90:export')) {
      setNotice({ kind: 'err', text: 'Tu rol actual no tiene permiso para exportar retenciones Tesakã.' });
      return;
    }
    const [yearStr, monthStr] = period.split('-');
    const url = `/api/v1/finance/tax-py/wht?year=${yearStr}&month=${monthStr}&format=TESAKA_JSON&download=1`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const summary = useMemo(() => computeRg90PeriodSummary(entries), [entries]);
  const checklist = useMemo(
    () =>
      evaluatePreMarangatuChecklist({
        period,
        entries,
        timbrados,
        journalEntries,
        unpostedPurchasesCount,
      }),
    [period, entries, timbrados, journalEntries, unpostedPurchasesCount]
  );

  const filteredEntries = useMemo(() => {
    if (bookFilter === 'ALL') return entries;
    return entries.filter((row) => row.bookType === bookFilter);
  }, [entries, bookFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedEntries = useMemo(
    () => filteredEntries.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filteredEntries, currentPage]
  );

  const roleDef = PY_ERP_ROLE_DEFINITIONS[activeRole];

  return (
    <div className="space-y-6">
      <header className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 pb-5 border-b border-[var(--studio-border)]">
        <div className="space-y-1.5">
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-[var(--studio-ink)] leading-tight">
            Cierre fiscal mensual
          </h1>
          <p className="text-[13.5px] text-[var(--studio-muted)] max-w-2xl">
            Control previo a Marangatú, Libro IVA RG 90 y exportación CSV.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="tax-close-period">
            Período fiscal
          </label>
          <input
            id="tax-close-period"
            type="month"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="min-h-[40px] px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[16px] sm:text-[13px] text-[var(--studio-ink)] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
          />

          <span
            className="min-h-[40px] inline-flex items-center px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-medium text-[var(--studio-ink)]"
            aria-label="Rol activo en sesión"
          >
            Rol: {sessionRoleLabel}
          </span>

          <button
            type="button"
            onClick={handleSyncRg90}
            disabled={syncing || loading}
            className="min-h-[40px] inline-flex items-center gap-2 px-3.5 rounded-[10px] bg-[#6E8B14] text-white text-[13px] font-semibold hover:bg-[#5E7810] disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            Sincronizar Libro RG 90
          </button>
        </div>
      </header>

      {notice && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-[12px] border text-[13px] ${
            notice.kind === 'ok'
              ? 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)]'
              : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[12px] font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
          >
            Cerrar
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/erp/finance/journal-entries"
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
          >
            Libro Diario y Asientos
            <ArrowUpRight className="w-3.5 h-3.5 text-[var(--studio-muted)]" />
          </Link>
          <Link
            href="/erp/admin/localization"
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
          >
            Localización y Monitor SIFEN
            <ArrowUpRight className="w-3.5 h-3.5 text-[var(--studio-muted)]" />
          </Link>
          <Link
            href="/erp/finance/reports"
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
          >
            Estados Financieros y Obligación 948
            <ArrowUpRight className="w-3.5 h-3.5 text-[var(--studio-muted)]" />
          </Link>
          <Link
            href="/erp/finance/fixed-assets"
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
          >
            Cuadro RG 77 Activos Fijos
            <ArrowUpRight className="w-3.5 h-3.5 text-[var(--studio-muted)]" />
          </Link>
        </div>

        <span className="font-mono text-[11.5px] px-2.5 py-1 rounded-full border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)]">
          Origen: API Fiscal Real
        </span>
      </div>

      {/* Checklist Pre-Marangatu */}
      <section className="space-y-3" aria-labelledby="checklist-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="checklist-heading" className="text-[16px] font-semibold text-[var(--studio-ink)]">
            Checklist Pre-Marangatu ({period})
          </h2>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold border ${
              checklist.readyForMarangatu
                ? 'border-[#6E8B14]/40 bg-[#6E8B14]/10 text-[#495F08] dark:text-[#B4D927]'
                : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400'
            }`}
          >
            {checklist.readyForMarangatu ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                Listo para exportación RG 90
              </>
            ) : (
              <>
                <XCircle className="w-3.5 h-3.5" />
                {checklist.blockersCount} bloqueo(s) detectado(s)
              </>
            )}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {checklist.items.map((item) => (
            <div
              key={item.id}
              className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[13px] font-semibold text-[var(--studio-ink)] leading-snug">
                  {item.label}
                </span>
                {item.status === 'OK' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[#6E8B14] dark:text-[#B4D927]" aria-label="Correcto" />
                ) : item.status === 'WARNING' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-400" aria-label="Advertencia" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0 text-red-700 dark:text-red-400" aria-label="Bloqueo" />
                )}
              </div>
              <p className="text-[12px] text-[var(--studio-muted)] leading-relaxed">
                {item.detail}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Resumen Libro IVA RG 90 */}
      <section className="space-y-3" aria-labelledby="rg90-summary-heading">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 id="rg90-summary-heading" className="text-[16px] font-semibold text-[var(--studio-ink)]">
            Resumen Libro IVA RG 90 (Gs.)
          </h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleDownloadCsv('VENTAS')}
              className="min-h-[40px] inline-flex items-center gap-2 px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
            >
              <Download className="w-4 h-4 text-[#6E8B14]" />
              Descargar Ventas CSV
            </button>
            <button
              type="button"
              onClick={() => handleDownloadCsv('COMPRAS')}
              className="min-h-[40px] inline-flex items-center gap-2 px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
            >
              <Download className="w-4 h-4 text-[#6E8B14]" />
              Descargar Compras CSV
            </button>
            <button
              type="button"
              onClick={() => handleDownloadMarangatuTxt('ALL')}
              className="min-h-[40px] inline-flex items-center gap-2 px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
            >
              <Download className="w-4 h-4 text-[#6E8B14]" />
              Marangatú TXT (RG 90)
            </button>
            <button
              type="button"
              onClick={handleDownloadTesakaJson}
              className="min-h-[40px] inline-flex items-center gap-2 px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
            >
              <Download className="w-4 h-4 text-[#6E8B14]" />
              Tesakã Retenciones JSON
            </button>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
          <table className="w-full text-[13px] border-collapse">
            <thead>
              <tr className="border-b border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
                <th className="text-left px-4 py-3 font-semibold">Concepto</th>
                <th className="text-right px-4 py-3 font-semibold">Exento</th>
                <th className="text-right px-4 py-3 font-semibold">Gravado 5%</th>
                <th className="text-right px-4 py-3 font-semibold">IVA 5%</th>
                <th className="text-right px-4 py-3 font-semibold">Gravado 10%</th>
                <th className="text-right px-4 py-3 font-semibold">IVA 10%</th>
                <th className="text-right px-4 py-3 font-semibold">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--studio-border)] text-[var(--studio-ink)] tabular-nums">
              <tr>
                <td className="px-4 py-3 font-medium">
                  Ventas ({summary.sales.count})
                </td>
                <td className="px-4 py-3 text-right">{formatGs(summary.sales.exempt)}</td>
                <td className="px-4 py-3 text-right">{formatGs(summary.sales.taxable5)}</td>
                <td className="px-4 py-3 text-right">{formatGs(summary.sales.iva5)}</td>
                <td className="px-4 py-3 text-right">{formatGs(summary.sales.taxable10)}</td>
                <td className="px-4 py-3 text-right">{formatGs(summary.sales.iva10)}</td>
                <td className="px-4 py-3 text-right font-semibold">{formatGs(summary.sales.total)}</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-medium">
                  Compras ({summary.purchases.count})
                </td>
                <td className="px-4 py-3 text-right">{formatGs(summary.purchases.exempt)}</td>
                <td className="px-4 py-3 text-right">{formatGs(summary.purchases.taxable5)}</td>
                <td className="px-4 py-3 text-right">{formatGs(summary.purchases.iva5)}</td>
                <td className="px-4 py-3 text-right">{formatGs(summary.purchases.taxable10)}</td>
                <td className="px-4 py-3 text-right">{formatGs(summary.purchases.iva10)}</td>
                <td className="px-4 py-3 text-right font-semibold">{formatGs(summary.purchases.total)}</td>
              </tr>
              <tr className="bg-[var(--studio-elevated)] font-semibold">
                <td className="px-4 py-3" colSpan={5}>
                  Posición neta IVA Form. 120 (Débito {formatGs(summary.ivaDebitTotal)} − Crédito {formatGs(summary.ivaCreditTotal)})
                </td>
                <td className="px-4 py-3 text-right" colSpan={2}>
                  {summary.netPosition === 'CREDIT_CARRYFORWARD'
                    ? `Saldo a favor: Gs. ${formatGs(summary.netIvaPayable.replace('-', ''))}`
                    : `A pagar: Gs. ${formatGs(summary.netIvaPayable)}`}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden space-y-3">
          {[
            { title: `Ventas (${summary.sales.count})`, data: summary.sales },
            { title: `Compras (${summary.purchases.count})`, data: summary.purchases },
          ].map(({ title, data }) => (
            <div
              key={title}
              className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-2 tabular-nums text-[13px]"
            >
              <div className="flex items-center justify-between font-semibold text-[var(--studio-ink)]">
                <span>{title}</span>
                <span>Gs. {formatGs(data.total)}</span>
              </div>
              <div className="grid grid-cols-2 gap-y-1 text-[12px] text-[var(--studio-muted)]">
                <span>Exento:</span>
                <span className="text-right text-[var(--studio-ink)]">{formatGs(data.exempt)}</span>
                <span>Gravado 5%:</span>
                <span className="text-right text-[var(--studio-ink)]">{formatGs(data.taxable5)}</span>
                <span>IVA 5%:</span>
                <span className="text-right text-[var(--studio-ink)]">{formatGs(data.iva5)}</span>
                <span>Gravado 10%:</span>
                <span className="text-right text-[var(--studio-ink)]">{formatGs(data.taxable10)}</span>
                <span>IVA 10%:</span>
                <span className="text-right text-[var(--studio-ink)]">{formatGs(data.iva10)}</span>
              </div>
            </div>
          ))}
          <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-4 flex items-center justify-between text-[13px] font-semibold text-[var(--studio-ink)] tabular-nums">
            <span>Posición neta IVA</span>
            <span>
              {summary.netPosition === 'CREDIT_CARRYFORWARD'
                ? `Favor Gs. ${formatGs(summary.netIvaPayable.replace('-', ''))}`
                : `Gs. ${formatGs(summary.netIvaPayable)}`}
            </span>
          </div>
        </div>
      </section>

      {/* Registro de comprobantes */}
      <section className="space-y-3" aria-labelledby="rg90-entries-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[var(--studio-muted)]" />
            <h2 id="rg90-entries-heading" className="text-[16px] font-semibold text-[var(--studio-ink)]">
              Comprobantes del período
            </h2>
          </div>

          <div className="flex items-center gap-1 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-1">
            {(['ALL', 'VENTAS', 'COMPRAS'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setBookFilter(tab);
                  setPage(1);
                }}
                className={`min-h-[32px] px-3 rounded-[7px] text-[12px] font-semibold transition-colors ${
                  bookFilter === tab
                    ? 'bg-[#6E8B14] text-white'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                {tab === 'ALL' ? 'Todos' : tab === 'VENTAS' ? 'Ventas' : 'Compras'}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
          <table className="w-full text-[12.5px] border-collapse">
            <thead>
              <tr className="border-b border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
                <th className="text-left px-3 py-2.5 font-semibold">Libro</th>
                <th className="text-left px-3 py-2.5 font-semibold">Fecha</th>
                <th className="text-left px-3 py-2.5 font-semibold">Comprobante</th>
                <th className="text-left px-3 py-2.5 font-semibold">RUC / Doc.</th>
                <th className="text-left px-3 py-2.5 font-semibold">Razón Social</th>
                <th className="text-right px-3 py-2.5 font-semibold">IVA 10%</th>
                <th className="text-right px-3 py-2.5 font-semibold">IVA 5%</th>
                <th className="text-right px-3 py-2.5 font-semibold">Exento</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--studio-border)] text-[var(--studio-ink)]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-[var(--studio-muted)]">
                    Cargando comprobantes del período...
                  </td>
                </tr>
              ) : pagedEntries.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-[var(--studio-muted)]">
                    Sin comprobantes registrados para {period}.
                  </td>
                </tr>
              ) : (
                pagedEntries.map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--studio-elevated)]/60 transition-colors">
                    <td className="px-3 py-2.5 font-mono text-[11px]">{row.bookType}</td>
                    <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">{row.issueDate}</td>
                    <td className="px-3 py-2.5 font-mono text-[11.5px] whitespace-nowrap">
                      {row.voucherNumber}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11.5px] whitespace-nowrap">
                      {row.taxId}
                    </td>
                    <td className="px-3 py-2.5 max-w-[220px] truncate">{row.partnerName}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatGs(row.iva10Amount)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatGs(row.iva5Amount)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatGs(row.exemptAmount)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between text-[12px] text-[var(--studio-muted)] tabular-nums">
            <span>
              Página {currentPage} de {totalPages} ({filteredEntries.length} registros)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[36px] px-3 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)] disabled:opacity-40"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[36px] px-3 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)] disabled:opacity-40"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Conciliación Integral SIFEN <-> RG 90 <-> Libro Mayor */}
      {fiscalRecon && (
        <section className="space-y-3" aria-labelledby="fiscal-recon-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="fiscal-recon-heading" className="text-[16px] font-semibold text-[var(--studio-ink)]">
              Conciliación fiscal ({period})
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold border ${
                fiscalRecon.summary.reconciliationStatus === 'MATCHED'
                  ? 'border-[#6E8B14]/40 bg-[#6E8B14]/10 text-[#495F08] dark:text-[#B4D927]'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400'
              }`}
            >
              {fiscalRecon.summary.reconciliationStatus === 'MATCHED'
                ? 'Cuadrado sin diferencias'
                : 'Revisar diferencias'}
            </span>
          </div>
          <div className="overflow-x-auto rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
            <table className="w-full text-[13px] border-collapse">
              <thead>
                <tr className="border-b border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
                  <th className="text-left px-4 py-2.5 font-semibold">Cruce</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Origen</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Contrapartida</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Delta (Gs.)</th>
                </tr>
              </thead>
              <tbody>
                {fiscalRecon.rows.map((r) => (
                  <tr key={r.accountCode} className="border-b border-[var(--studio-border)]/60">
                    <td className="px-4 py-2.5 font-medium text-[var(--studio-ink)]">{r.name}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatGs(r.totalDebitLc)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatGs(r.totalCreditLc)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">{formatGs(r.netLc)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Matriz RBAC Contador Externo */}
      <section
        className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-3"
        aria-labelledby="rbac-heading"
      >
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#6E8B14]" />
          <h2 id="rbac-heading" className="text-[15px] font-semibold text-[var(--studio-ink)]">
            Permisos de {roleDef.label}
          </h2>
        </div>
        <p className="text-[12.5px] text-[var(--studio-muted)]">{roleDef.shortDescription}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {KEY_PERMISSIONS.map((perm) => {
            const allowed = canErpRolePerform(activeRole, perm);
            return (
              <div
                key={perm}
                className="flex items-center gap-2 px-3 py-2 rounded-[8px] border border-[var(--studio-border)] text-[12px]"
              >
                {allowed ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[#6E8B14]" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 shrink-0 text-[var(--studio-muted)]" />
                )}
                <span className={allowed ? 'text-[var(--studio-ink)]' : 'text-[var(--studio-muted)] line-through'}>
                  {PY_ERP_PERMISSION_LABELS[perm]}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
