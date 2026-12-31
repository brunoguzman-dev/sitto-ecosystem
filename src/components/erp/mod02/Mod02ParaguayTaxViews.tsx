'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  Calculator,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Percent,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  PY_TAX_REGIME_LABELS,
  PY_WHT_CODES,
  computeParaguayInrWithholding,
  type PyTaxRegime,
} from '@/lib/paraguay-catalog-2026';
import {
  MOD02_BTN_PRIMARY,
  MOD02_BTN_SECONDARY,
  MOD02_INPUT,
  Mod02Notice,
  mod02FetchJson,
  stopSubmit,
} from './mod02-client';

type PyTaxTab = 'CALENDAR' | 'FORM120' | 'IRE' | 'RG90' | 'WHT_IDU';

interface TaxOverviewPayload {
  profile: {
    companyId: number;
    legalName: string;
    ruc: string;
    entityType: string;
    taxRegime: PyTaxRegime;
    perpetualDueDay: number;
  };
  normative: {
    effectiveFrom: string;
    legalReference: string;
    minWageMonthlyPyg: number;
    ivaGeneralPct: number;
    ivaReducedPct: number;
    ireGeneralRatePct: number;
    ireSimpleMaxAnnualRevenuePyg: number;
    ireResimpleMaxAnnualRevenuePyg: number;
    iduResidentRatePct: number;
    iduForeignRatePct: number;
  };
  fiscalMode: string;
  calendar: Array<{
    month: number;
    monthLabel: string;
    form120AndRg90DueDate: string;
    ireAdvanceDueDate: string | null;
  }>;
  form120Preview: {
    declarationId: number | null;
    periodYear: number;
    periodMonth: number;
    rucEmisor: string;
    dueDate: string;
    status: string;
    taxBase10Lc: string;
    ivaDebit10Lc: string;
    taxBase5Lc: string;
    ivaDebit5Lc: string;
    exemptSalesLc: string;
    totalIvaDebitLc: string;
    ivaCredit10Lc: string;
    ivaCredit5Lc: string;
    ivaCreditDirectTaxableLc?: string;
    ivaCreditDirectExemptLc?: string;
    ivaCreditIndistinctRawLc?: string;
    ivaProrationRatio?: string;
    ivaCreditProratedDeductibleLc?: string;
    ivaCreditNonDeductibleLc?: string;
    priorCreditCarryforwardLc: string;
    whtSufferedIvaLc: string;
    taxPayableLc: string;
    creditCarryforwardLc: string;
    rg90Counts: { ventas: number; compras: number };
    reconciliationDeltaLc: string;
    journalEntryId: number | null;
  };
  irePreview: {
    declarationId: number | null;
    formCode: string;
    fiscalYear: number;
    regime: PyTaxRegime;
    dueDate: string;
    grossRevenueLc: string;
    costOfSalesLc: string;
    operatingExpensesLc: string;
    accountingNetIncomeLc: string;
    autoNonDeductibleGlLc?: string;
    nonDeductibleExpensesLc: string;
    totalNonDeductibleExpensesLc?: string;
    nonTaxableIncomeLc: string;
    availableLossCarryforwardLc?: string;
    lossCarryforwardAppliedLc?: string;
    taxableBaseLc: string;
    taxRatePct: number;
    determinedTaxLc: string;
    whtSufferedIreLc: string;
    advancesPaidLc: string;
    balancePayableLc: string;
    journalEntryId?: number | null;
    lossCarryforwards?: Array<{
      carryforwardId: number;
      originFiscalYear: number;
      originalLossLc: string;
      usedAmountLc: string;
      remainingLossLc: string;
      expiresFiscalYear: number;
      status: string;
    }>;
    nextYearAdvances: {
      exempt: boolean;
      reason: string | null;
      totalAdvancesPyg: number;
      installments: Array<{
        installmentNumber: number;
        monthLabel: string;
        dueDate: string;
        amountPyg: number;
      }>;
    };
    methodUsed: string;
    warning: string | null;
  };
  declarations: Array<{
    declarationId: number;
    formCode: string;
    periodYear: number;
    periodMonth: number;
    dueDate: string;
    status: string;
    taxPayableLc: string;
    creditCarryforwardLc: string;
  }>;
  whtCertificates: Array<{
    whtCertId: number;
    direction: 'EMITIDA' | 'SUFRIDA';
    certificateNumber: string;
    issueDate: string;
    bpTaxId: string;
    bpName: string;
    taxType: string;
    whtCode: string;
    baseAmountLc: string;
    ratePct: string;
    retainedAmountLc: string;
    status: string;
  }>;
  rg90Export: {
    rows: Array<{
      rg90Id: number;
      bookType: string;
      counterpartyTaxId: string;
      counterpartyName: string;
      issueDate: string;
      timbradoNumber: string;
      voucherNumber: string;
      gravado10Lc: string;
      iva10Lc: string;
      gravado5Lc: string;
      iva5Lc: string;
      exentoLc: string;
      totalLc: string;
      saleCondition: string;
    }>;
    totals: Record<string, string>;
  };
}

function fmtGs(raw: string | number | null | undefined): string {
  const n = Number(raw ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', { maximumFractionDigits: 0 });
}

export function Mod02ParaguayTaxScreen() {
  const [tab, setTab] = useState<PyTaxTab>('CALENDAR');
  const [year, setYear] = useState<number>(2026);
  const [month, setMonth] = useState<number>(11);
  const [overview, setOverview] = useState<TaxOverviewPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  // Form 120 overrides
  const [priorCarry, setPriorCarry] = useState<string>('0');

  // IRE inputs
  const [ireRegime, setIreRegime] = useState<PyTaxRegime>('IRE_GENERAL');
  const [nonDeductible, setNonDeductible] = useState<string>('0');
  const [nonTaxable, setNonTaxable] = useState<string>('0');
  const [ireResult, setIreResult] = useState<TaxOverviewPayload['irePreview'] | null>(null);
  const [lossYearInput, setLossYearInput] = useState<string>('2025');
  const [lossAmountInput, setLossAmountInput] = useState<string>('');

  // RG 90 form
  const [rgBookType, setRgBookType] = useState<'VENTAS' | 'COMPRAS'>('VENTAS');
  const [rgAlloc, setRgAlloc] = useState<'DIRECT_TAXABLE' | 'DIRECT_EXEMPT' | 'PROPORTIONAL'>('DIRECT_TAXABLE');
  const [rgTaxId, setRgTaxId] = useState<string>('');
  const [rgName, setRgName] = useState<string>('Cliente Comercial S.A.');
  const [rgTimbrado, setRgTimbrado] = useState<string>('16842519');
  const [rgVoucher, setRgVoucher] = useState<string>('001-001-0000101');
  const [rgDate, setRgDate] = useState<string>('2026-11-18');
  const [rgGrav10, setRgGrav10] = useState<string>('1000000');
  const [rgIva10, setRgIva10] = useState<string>('100000');
  const [rgExento, setRgExento] = useState<string>('0');

  // WHT & IDU forms
  const [whtDir, setWhtDir] = useState<'EMITIDA' | 'SUFRIDA'>('SUFRIDA');
  const [whtCertNum, setWhtCertNum] = useState<string>('RET-2026-0001');
  const [whtTaxId, setWhtTaxId] = useState<string>('80045120-1');
  const [whtBpName, setWhtBpName] = useState<string>('Agente Retenedor S.A.');
  const [whtCode, setWhtCode] = useState<string>('RET-IVA-30');
  const [whtInrBasePct, setWhtInrBasePct] = useState<30 | 50 | 70 | 100>(30);
  const [whtBase, setWhtBase] = useState<string>('1000000');
  const [whtDate, setWhtDate] = useState<string>('2026-11-18');

  const [iduBenefType, setIduBenefType] = useState<'RESIDENT' | 'FOREIGN'>('RESIDENT');
  const [iduBenefName, setIduBenefName] = useState<string>('Accionista Residente');
  const [iduBenefTaxId, setIduBenefTaxId] = useState<string>('4512980');
  const [iduGross, setIduGross] = useState<string>('50000000');
  const [iduCert, setIduCert] = useState<string>('IDU-2026-0001');
  const [iduPostJe, setIduPostJe] = useState<boolean>(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await mod02FetchJson<TaxOverviewPayload>(
        `/api/v1/finance/tax-py/overview?year=${year}&month=${month}`
      );
      setOverview(data);
      setIreRegime(data.profile.taxRegime);
      setIreResult(data.irePreview);
      setPriorCarry(data.form120Preview.priorCreditCarryforwardLc);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando Tributación Paraguay 2026');
    } finally {
      setLoading(false);
    }
  }, [year, month]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveForm120 = async (postJe: boolean) => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<TaxOverviewPayload['form120Preview']>(
        '/api/v1/finance/tax-py/form-120',
        {
          method: 'POST',
          body: JSON.stringify({
            year,
            month,
            priorCreditCarryforwardLc: priorCarry,
            persist: true,
            postLiquidationJe: postJe,
          }),
        }
      );
      setOk(
        postJe
          ? `Form. 120 (${year}-${String(month).padStart(2, '0')}) liquidado y contabilizado (Asiento #${res.journalEntryId ?? 'N/A'}).`
          : `Borrador validado del Form. 120 guardado localmente (A pagar: Gs. ${fmtGs(res.taxPayableLc)}).`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error liquidando Formulario 120');
    }
  };

  const handleComputeIre = async (persist: boolean, postProvisionJe = false) => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<TaxOverviewPayload['irePreview']>(
        '/api/v1/finance/tax-py/ire',
        {
          method: 'POST',
          body: JSON.stringify({
            fiscalYear: year,
            regime: ireRegime,
            nonDeductibleExpensesLc: nonDeductible,
            nonTaxableIncomeLc: nonTaxable,
            persist,
            postProvisionJe,
          }),
        }
      );
      setIreResult(res);
      setOk(
        postProvisionJe && res.journalEntryId
          ? `${res.formCode} provisionado en Diario (#${res.journalEntryId}) por Gs. ${fmtGs(res.determinedTaxLc)}.`
          : persist
            ? `${res.formCode} guardado localmente (Impuesto determinado: Gs. ${fmtGs(res.determinedTaxLc)}).`
            : `Simulación ${res.formCode} recalculada.`
      );
      if (persist) await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error calculando IRE');
    }
  };

  const handleRegisterTaxLoss = async () => {
    setError(null);
    setOk(null);
    try {
      await mod02FetchJson('/api/v1/finance/tax-py/ire', {
        method: 'POST',
        body: JSON.stringify({
          action: 'REGISTER_LOSS',
          originFiscalYear: Number(lossYearInput),
          originalLossLc: lossAmountInput,
        }),
      });
      setLossAmountInput('');
      setOk(`Pérdida fiscal del ejercicio ${lossYearInput} registrada (Art. 17 Ley 6380/19).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error registrando pérdida fiscal');
    }
  };

  const handleRegisterRg90 = async () => {
    setError(null);
    setOk(null);
    try {
      const total =
        Number(rgGrav10 || 0) + Number(rgIva10 || 0) + Number(rgExento || 0);
      await mod02FetchJson('/api/v1/finance/tax-py/rg90', {
        method: 'POST',
        body: JSON.stringify({
          action: 'REGISTER',
          bookType: rgBookType,
          counterpartyTaxId: rgTaxId,
          counterpartyName: rgName,
          issueDate: rgDate,
          timbradoNumber: rgTimbrado,
          voucherNumber: rgVoucher,
          gravado10Lc: rgGrav10,
          iva10Lc: rgIva10,
          exentoLc: rgExento,
          totalLc: String(total),
          creditIvaAllocation: rgBookType === 'COMPRAS' ? rgAlloc : 'DIRECT_TAXABLE',
        }),
      });
      setOk(`Comprobante ${rgVoucher} incorporado al Libro RG 90.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error registrando comprobante RG 90');
    }
  };

  const handleSyncRg90 = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<{ importedSales: number; importedPurchases: number }>(
        '/api/v1/finance/tax-py/rg90',
        { method: 'POST', body: JSON.stringify({ action: 'SYNC', year, month }) }
      );
      setOk(
        `Sincronización RG 90 completada: ${res.importedSales} ventas y ${res.importedPurchases} compras importadas.`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error sincronizando comprobantes');
    }
  };

  const handleCreateWht = async () => {
    setError(null);
    setOk(null);
    try {
      const entry = PY_WHT_CODES.find((c) => c.code === whtCode) ?? PY_WHT_CODES[0];
      const res = await mod02FetchJson<{ certificateNumber: string; retainedAmountLc: string }>(
        '/api/v1/finance/tax-py/wht',
        {
          method: 'POST',
          body: JSON.stringify({
            direction: whtDir,
            certificateNumber: whtCertNum,
            issueDate: whtDate,
            bpTaxId: whtTaxId,
            bpName: whtBpName,
            taxType: entry.taxType,
            whtCode: entry.code,
            baseAmountLc: whtBase,
            presumedBasePct: entry.taxType === 'INR' ? whtInrBasePct : undefined,
            ratePct: entry.taxType === 'INR' ? undefined : entry.ratePct,
            postJournalEntry: true,
          }),
        }
      );
      setOk(
        `Retención ${res.certificateNumber} registrada y contabilizada (Gs. ${fmtGs(res.retainedAmountLc)}).`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error registrando comprobante de retención');
    }
  };

  const handleCreateIdu = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod02FetchJson<{ iduTaxWithheldLc: string; netDividendPaidLc: string }>(
        '/api/v1/finance/tax-py/idu',
        {
          method: 'POST',
          body: JSON.stringify({
            distributionDate: whtDate,
            grossDividendLc: iduGross,
            beneficiaryType: iduBenefType,
            beneficiaryName: iduBenefName,
            beneficiaryTaxId: iduBenefTaxId,
            certificateNumber: iduCert,
            postJournalEntry: iduPostJe,
          }),
        }
      );
      setOk(
        `Liquidación IDU Form. 525 registrada: Retenido Gs. ${fmtGs(res.iduTaxWithheldLc)} · Neto a pagar Gs. ${fmtGs(res.netDividendPaidLc)}.`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error calculando IDU');
    }
  };

  return (
    <div className="space-y-5">
      <Mod02Notice error={error} ok={ok} />

      <section className="studio-card rounded-[16px] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-[17px] font-bold text-[var(--studio-ink)]">
            Impuestos Paraguay
          </h2>
          <p className="text-[13px] text-[var(--studio-body)]">
            {overview
              ? `${overview.profile.legalName} · RUC ${overview.profile.ruc} · Vencimiento perpetuo: día ${overview.profile.perpetualDueDay}`
              : 'Cargando perfil societario y obligaciones tributarias...'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] studio-elevated border border-[var(--studio-border)] text-[11.5px] font-mono font-bold text-[var(--studio-ink)]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#6E8B14]" />
            <span>MODO: {overview?.fiscalMode ?? 'OFFLINE_VALIDATED'}</span>
          </span>
          <label className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Año</span>
            <input
              type="number"
              aria-label="Año fiscal"
              value={year}
              onChange={(e) => setYear(Number(e.target.value) || 2026)}
              className={`${MOD02_INPUT} w-20 tabular-nums`}
            />
          </label>
          <label className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Mes</span>
            <select
              aria-label="Mes fiscal"
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className={`${MOD02_INPUT} w-28`}
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  Mes {String(m).padStart(2, '0')}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void load()}
            className={MOD02_BTN_SECONDARY}
            disabled={loading}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
        </div>
      </section>

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ['CALENDAR', 'Calendario DNIT (RG 38)'],
            ['FORM120', 'IVA Form. 120'],
            ['IRE', 'IRE (500 / 501 / 502)'],
            ['RG90', 'Libro RG 90'],
            ['WHT_IDU', 'Retenciones Tesakã e IDU 525'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={tab === key ? MOD02_BTN_PRIMARY : MOD02_BTN_SECONDARY}
          >
            {label}
          </button>
        ))}
      </div>

      {overview && tab === 'CALENDAR' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="studio-card rounded-[13px] p-4 space-y-1">
              <p className="text-[12px] text-[var(--studio-muted)] font-medium">Régimen Societario</p>
              <p className="text-[14px] font-bold text-[var(--studio-ink)]">
                {PY_TAX_REGIME_LABELS[overview.profile.taxRegime]}
              </p>
            </div>
            <div className="studio-card rounded-[13px] p-4 space-y-1">
              <p className="text-[12px] text-[var(--studio-muted)] font-medium">IVA Neto Estimado Mes {String(month).padStart(2, '0')}</p>
              <p className="text-[20px] font-bold tabular-nums text-[var(--studio-ink)]">
                Gs. {fmtGs(overview.form120Preview.taxPayableLc)}
              </p>
              <p className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                Vence {overview.form120Preview.dueDate}
              </p>
            </div>
            <div className="studio-card rounded-[13px] p-4 space-y-1">
              <p className="text-[12px] text-[var(--studio-muted)] font-medium">IRE Proyectado {year}</p>
              <p className="text-[20px] font-bold tabular-nums text-[var(--studio-ink)]">
                Gs. {fmtGs(overview.irePreview.determinedTaxLc)}
              </p>
              <p className="text-[11.5px] text-[var(--studio-muted)] font-mono">
                {overview.irePreview.formCode}
              </p>
            </div>
            <div className="studio-card rounded-[13px] p-4 space-y-1">
              <p className="text-[12px] text-[var(--studio-muted)] font-medium">Salario Mínimo Legal Vigente</p>
              <p className="text-[20px] font-bold tabular-nums text-[var(--studio-ink)]">
                Gs. {fmtGs(overview.normative.minWageMonthlyPyg)}
              </p>
              <p className="text-[11.5px] text-[var(--studio-muted)]">
                Vigente desde {overview.normative.effectiveFrom}
              </p>
            </div>
          </div>

          <div className="studio-card rounded-[14px] p-5 overflow-x-auto">
            <h3 className="text-[15px] font-bold text-[var(--studio-ink)] mb-3 flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#6E8B14]" />
              <span>Vencimientos DNIT {year}</span>
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                    <th className="py-2 pr-3">Período</th>
                    <th className="py-2 pr-3">Vence Form. 120 IVA y RG 90</th>
                    <th className="py-2">Anticipo IRE General (May/Jul/Sep/Nov)</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.calendar.map((c) => (
                    <tr key={c.month} className="border-b border-[var(--studio-border)]/50">
                      <td className="py-2 pr-3 font-semibold text-[var(--studio-ink)]">{c.monthLabel} {year}</td>
                      <td className="py-2 pr-3 font-mono tabular-nums">{c.form120AndRg90DueDate}</td>
                      <td className="py-2 font-mono tabular-nums text-[var(--studio-muted)]">
                        {c.ireAdvanceDueDate ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {overview && tab === 'FORM120' && (
        <div className="studio-card rounded-[14px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
                IVA mensual — Form. 120 ({year}-{String(month).padStart(2, '0')})
              </h3>
              <p className="text-[12.5px] text-[var(--studio-muted)]">
                Cruce entre Mayor y RG 90 · Diferencia: Gs. {fmtGs(overview.form120Preview.reconciliationDeltaLc)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[12px] font-semibold flex items-center gap-1.5">
                <span>Saldo Técnico Anterior (Gs.)</span>
                <input
                  value={priorCarry}
                  onChange={(e) => setPriorCarry(e.target.value)}
                  className={`${MOD02_INPUT} w-36 tabular-nums`}
                />
              </label>
              <button type="button" onClick={() => void handleSaveForm120(false)} className={MOD02_BTN_SECONDARY}>
                <CheckCircle2 className="w-4 h-4" />
                <span>Guardar Declaración Local</span>
              </button>
              <button type="button" onClick={() => void handleSaveForm120(true)} className={MOD02_BTN_PRIMARY}>
                <Calculator className="w-4 h-4" />
                <span>Contabilizar Liquidación IVA</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-[13px]">
            <div className="p-3.5 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-1">
              <p className="text-[12px] text-[var(--studio-muted)]">IVA Débito Fiscal (10% + 5%)</p>
              <p className="text-[18px] font-bold tabular-nums">Gs. {fmtGs(overview.form120Preview.totalIvaDebitLc)}</p>
              <p className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                10%: {fmtGs(overview.form120Preview.ivaDebit10Lc)} · 5%: {fmtGs(overview.form120Preview.ivaDebit5Lc)}
              </p>
            </div>
            <div className="p-3.5 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-1">
              <p className="text-[12px] text-[var(--studio-muted)]">IVA Crédito Fiscal (10% + 5%)</p>
              <p className="text-[18px] font-bold tabular-nums">
                Gs. {fmtGs(Number(overview.form120Preview.ivaCredit10Lc) + Number(overview.form120Preview.ivaCredit5Lc))}
              </p>
              <p className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                10%: {fmtGs(overview.form120Preview.ivaCredit10Lc)} · 5%: {fmtGs(overview.form120Preview.ivaCredit5Lc)}
              </p>
            </div>
            <div className="p-3.5 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-1">
              <p className="text-[12px] text-[var(--studio-muted)]">Retenciones IVA Sufridas</p>
              <p className="text-[18px] font-bold tabular-nums">Gs. {fmtGs(overview.form120Preview.whtSufferedIvaLc)}</p>
              <p className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                Arrastre previo: Gs. {fmtGs(overview.form120Preview.priorCreditCarryforwardLc)}
              </p>
            </div>
            <div className="p-3.5 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-1">
              <p className="text-[12px] text-[var(--studio-muted)]">Resultado Form. 120</p>
              <p className="text-[18px] font-bold tabular-nums text-[#495F08] dark:text-[#B4D927]">
                A Pagar: Gs. {fmtGs(overview.form120Preview.taxPayableLc)}
              </p>
              <p className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                Saldo a Favor: Gs. {fmtGs(overview.form120Preview.creditCarryforwardLc)}
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-[12px] studio-elevated border border-[var(--studio-border)] grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12px]">
            <div>
              <p className="text-[var(--studio-muted)]">Proporción Gravada (Art. 89)</p>
              <p className="font-mono font-bold tabular-nums text-[var(--studio-ink)]">
                {(Number(overview.form120Preview.ivaProrationRatio ?? 1) * 100).toFixed(2)}%
              </p>
            </div>
            <div>
              <p className="text-[var(--studio-muted)]">Crédito Directo Gravado</p>
              <p className="font-mono font-semibold tabular-nums">
                Gs. {fmtGs(overview.form120Preview.ivaCreditDirectTaxableLc)}
              </p>
            </div>
            <div>
              <p className="text-[var(--studio-muted)]">Crédito Indistinto Deducible</p>
              <p className="font-mono font-semibold tabular-nums">
                Gs. {fmtGs(overview.form120Preview.ivaCreditProratedDeductibleLc)}
              </p>
            </div>
            <div>
              <p className="text-[var(--studio-muted)]">IVA No Deducible (Gasto)</p>
              <p className="font-mono font-semibold tabular-nums">
                Gs. {fmtGs(overview.form120Preview.ivaCreditNonDeductibleLc)}
              </p>
            </div>
          </div>
        </div>
      )}

      {overview && tab === 'IRE' && (
        <div className="space-y-4">
          <div className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
              <span>Régimen Tributario IRE</span>
              <select
                value={ireRegime}
                onChange={(e) => setIreRegime(e.target.value as PyTaxRegime)}
                className={MOD02_INPUT}
              >
                {(Object.keys(PY_TAX_REGIME_LABELS) as PyTaxRegime[]).map((k) => (
                  <option key={k} value={k}>
                    {PY_TAX_REGIME_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Gastos No Deducibles (Gs.)</span>
              <input
                value={nonDeductible}
                onChange={(e) => setNonDeductible(e.target.value)}
                className={`${MOD02_INPUT} tabular-nums`}
              />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Rentas Exentas / No Gravadas</span>
              <input
                value={nonTaxable}
                onChange={(e) => setNonTaxable(e.target.value)}
                className={`${MOD02_INPUT} tabular-nums`}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void handleComputeIre(false)} className={MOD02_BTN_SECONDARY}>
                Simular
              </button>
              <button type="button" onClick={() => void handleComputeIre(true, false)} className={MOD02_BTN_SECONDARY}>
                Guardar
              </button>
              <button type="button" onClick={() => void handleComputeIre(true, true)} className={MOD02_BTN_PRIMARY}>
                Contabilizar Provisión IRE 10%
              </button>
            </div>
          </div>

          {ireResult && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="studio-card rounded-[14px] p-5 space-y-3">
                <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
                  Determinación {ireResult.formCode} ({ireResult.methodUsed})
                </h3>
                {ireResult.warning && <Mod02Notice error={ireResult.warning} ok={null} />}
                <dl className="grid grid-cols-2 gap-y-2 text-[13px]">
                  <dt className="text-[var(--studio-muted)]">Ingresos Brutos</dt>
                  <dd className="text-right font-mono tabular-nums">Gs. {fmtGs(ireResult.grossRevenueLc)}</dd>
                  <dt className="text-[var(--studio-muted)]">Resultado Contable</dt>
                  <dd className="text-right font-mono tabular-nums">Gs. {fmtGs(ireResult.accountingNetIncomeLc)}</dd>
                  <dt className="text-[var(--studio-muted)]">No Deducibles GL (Automático)</dt>
                  <dd className="text-right font-mono tabular-nums">Gs. {fmtGs(ireResult.autoNonDeductibleGlLc ?? '0')}</dd>
                  <dt className="text-[var(--studio-muted)]">Pérdidas Fiscales Art. 17 Aplicadas</dt>
                  <dd className="text-right font-mono tabular-nums">
                    - Gs. {fmtGs(ireResult.lossCarryforwardAppliedLc ?? '0')}
                  </dd>
                  <dt className="text-[var(--studio-muted)]">Base Imponible</dt>
                  <dd className="text-right font-mono tabular-nums font-bold">Gs. {fmtGs(ireResult.taxableBaseLc)}</dd>
                  <dt className="text-[var(--studio-muted)]">Impuesto IRE Determinado</dt>
                  <dd className="text-right font-mono tabular-nums font-bold">Gs. {fmtGs(ireResult.determinedTaxLc)}</dd>
                  <dt className="text-[var(--studio-muted)]">Retenciones + Anticipos</dt>
                  <dd className="text-right font-mono tabular-nums">
                    Gs. {fmtGs(Number(ireResult.whtSufferedIreLc) + Number(ireResult.advancesPaidLc))}
                  </dd>
                  <dt className="font-bold text-[var(--studio-ink)]">Saldo Neto a Pagar</dt>
                  <dd className="text-right font-mono tabular-nums font-bold text-[#495F08] dark:text-[#B4D927]">
                    Gs. {fmtGs(ireResult.balancePayableLc)}
                  </dd>
                </dl>
              </div>

              <div className="studio-card rounded-[14px] p-5 space-y-3">
                <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
                  Anticipos IRE {ireResult.fiscalYear + 1}
                </h3>
                {ireResult.nextYearAdvances.exempt ? (
                  <p className="text-[13px] text-[var(--studio-body)] p-3 rounded-[10px] studio-elevated border border-[var(--studio-border)]">
                    Exonerado de anticipos: {ireResult.nextYearAdvances.reason}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[12.5px]">
                      <thead>
                        <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                          <th className="py-2">Cuota</th>
                          <th className="py-2">Vencimiento</th>
                          <th className="py-2 text-right">Importe (25%)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ireResult.nextYearAdvances.installments.map((inst) => (
                          <tr key={inst.installmentNumber} className="border-b border-[var(--studio-border)]/50">
                            <td className="py-2 font-semibold">#{inst.installmentNumber} · {inst.monthLabel}</td>
                            <td className="py-2 font-mono tabular-nums">{inst.dueDate}</td>
                            <td className="py-2 text-right font-mono tabular-nums font-bold">Gs. {fmtGs(inst.amountPyg)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="studio-card rounded-[14px] p-5 space-y-3 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
                      Pérdidas fiscales compensables
                    </h3>
                    <p className="text-[12px] text-[var(--studio-muted)]">
                      Saldo elegible para {year}: Gs. {fmtGs(ireResult.availableLossCarryforwardLc ?? '0')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      aria-label="Año origen pérdida fiscal"
                      value={lossYearInput}
                      onChange={(e) => setLossYearInput(e.target.value)}
                      className={`${MOD02_INPUT} w-24 tabular-nums`}
                      placeholder="Año"
                    />
                    <input
                      type="number"
                      aria-label="Monto pérdida fiscal Gs."
                      value={lossAmountInput}
                      onChange={(e) => setLossAmountInput(e.target.value)}
                      className={`${MOD02_INPUT} w-44 tabular-nums`}
                      placeholder="Pérdida Gs."
                    />
                    <button type="button" onClick={() => void handleRegisterTaxLoss()} className={MOD02_BTN_SECONDARY}>
                      Registrar pérdida previa
                    </button>
                  </div>
                </div>
                {(ireResult.lossCarryforwards ?? []).length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[12.5px]">
                      <thead>
                        <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                          <th className="py-2">Año Origen</th>
                          <th className="py-2">Vence</th>
                          <th className="py-2 text-right">Pérdida Original</th>
                          <th className="py-2 text-right">Aplicado</th>
                          <th className="py-2 text-right">Saldo Remanente</th>
                          <th className="py-2 text-right">Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(ireResult.lossCarryforwards ?? []).map((lc) => (
                          <tr key={lc.carryforwardId} className="border-b border-[var(--studio-border)]/50">
                            <td className="py-2 font-mono tabular-nums font-bold">{lc.originFiscalYear}</td>
                            <td className="py-2 font-mono tabular-nums">{lc.expiresFiscalYear}</td>
                            <td className="py-2 text-right font-mono tabular-nums">Gs. {fmtGs(lc.originalLossLc)}</td>
                            <td className="py-2 text-right font-mono tabular-nums">Gs. {fmtGs(lc.usedAmountLc)}</td>
                            <td className="py-2 text-right font-mono tabular-nums font-bold">Gs. {fmtGs(lc.remainingLossLc)}</td>
                            <td className="py-2 text-right font-mono">{lc.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {overview && tab === 'RG90' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              stopSubmit(e);
              void handleRegisterRg90();
            }}
            className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Libro RG 90</span>
              <select
                value={rgBookType}
                onChange={(e) => setRgBookType(e.target.value as 'VENTAS' | 'COMPRAS')}
                className={MOD02_INPUT}
              >
                <option value="VENTAS">Ventas</option>
                <option value="COMPRAS">Compras</option>
              </select>
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>RUC / CI Contraparte</span>
              <input value={rgTaxId} onChange={(e) => setRgTaxId(e.target.value)} className={`${MOD02_INPUT} font-mono`} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
              <span>Razón Social</span>
              <input value={rgName} onChange={(e) => setRgName(e.target.value)} className={MOD02_INPUT} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Timbrado (8 dígitos)</span>
              <input value={rgTimbrado} onChange={(e) => setRgTimbrado(e.target.value)} className={`${MOD02_INPUT} font-mono`} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Comprobante (001-001-...)</span>
              <input value={rgVoucher} onChange={(e) => setRgVoucher(e.target.value)} className={`${MOD02_INPUT} font-mono`} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Fecha Emisión</span>
              <input type="date" value={rgDate} onChange={(e) => setRgDate(e.target.value)} className={MOD02_INPUT} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Gravado 10% (Gs.)</span>
              <input value={rgGrav10} onChange={(e) => setRgGrav10(e.target.value)} className={`${MOD02_INPUT} tabular-nums`} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>IVA 10% (Gs.)</span>
              <input value={rgIva10} onChange={(e) => setRgIva10(e.target.value)} className={`${MOD02_INPUT} tabular-nums`} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>Exento (Gs.)</span>
              <input value={rgExento} onChange={(e) => setRgExento(e.target.value)} className={`${MOD02_INPUT} tabular-nums`} />
            </label>
            {rgBookType === 'COMPRAS' && (
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Asignación Crédito IVA</span>
                <select
                  value={rgAlloc}
                  onChange={(e) =>
                    setRgAlloc(e.target.value as 'DIRECT_TAXABLE' | 'DIRECT_EXEMPT' | 'PROPORTIONAL')
                  }
                  className={MOD02_INPUT}
                >
                  <option value="DIRECT_TAXABLE">Directo Gravado</option>
                  <option value="PROPORTIONAL">Indistinto Prorrateado (Art. 89)</option>
                  <option value="DIRECT_EXEMPT">Directo Exento (No deducible)</option>
                </select>
              </label>
            )}
            <div className="md:col-span-2 flex flex-wrap gap-2">
              <button type="submit" className={MOD02_BTN_PRIMARY}>
                <FileSpreadsheet className="w-4 h-4" />
                <span>Registrar Comprobante</span>
              </button>
              <button type="button" onClick={() => void handleSyncRg90()} className={MOD02_BTN_SECONDARY}>
                <span>Sincronizar Ventas/Compras</span>
              </button>
            </div>
          </form>

          <div className="studio-card rounded-[14px] p-5 space-y-3 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
                Registros RG 90 ({overview.rg90Export.rows.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                <a
                  href={`/api/v1/finance/tax-py/rg90?year=${year}&month=${month}&format=CSV&download=1`}
                  className={MOD02_BTN_SECONDARY}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar CSV Marangatú</span>
                </a>
                <a
                  href={`/api/v1/finance/tax-py/rg90?year=${year}&month=${month}&format=MARANGATU_TXT&download=1`}
                  className={MOD02_BTN_SECONDARY}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>TXT Marangatú (DD/MM/YYYY)</span>
                </a>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                    <th className="py-2 pr-2">Libro</th>
                    <th className="py-2 pr-2">RUC/CI</th>
                    <th className="py-2 pr-2">Razón Social</th>
                    <th className="py-2 pr-2">Timbrado / Comprobante</th>
                    <th className="py-2 pr-2 text-right">Gravado 10%</th>
                    <th className="py-2 pr-2 text-right">IVA 10%</th>
                    <th className="py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.rg90Export.rows.map((r) => (
                    <tr key={r.rg90Id} className="border-b border-[var(--studio-border)]/50">
                      <td className="py-2 pr-2 font-mono font-bold">{r.bookType}</td>
                      <td className="py-2 pr-2 font-mono">{r.counterpartyTaxId}</td>
                      <td className="py-2 pr-2">{r.counterpartyName}</td>
                      <td className="py-2 pr-2 font-mono text-[11.5px]">{r.timbradoNumber} · {r.voucherNumber}</td>
                      <td className="py-2 pr-2 text-right font-mono tabular-nums">{fmtGs(r.gravado10Lc)}</td>
                      <td className="py-2 pr-2 text-right font-mono tabular-nums">{fmtGs(r.iva10Lc)}</td>
                      <td className="py-2 text-right font-mono tabular-nums font-bold">{fmtGs(r.totalLc)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {overview && tab === 'WHT_IDU' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="studio-card rounded-[14px] p-5 space-y-3">
              <h3 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
                <Percent className="w-4 h-4 text-[#6E8B14]" />
                <span>Retenciones Tesakã</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>Dirección</span>
                  <select value={whtDir} onChange={(e) => setWhtDir(e.target.value as 'EMITIDA' | 'SUFRIDA')} className={MOD02_INPUT}>
                    <option value="SUFRIDA">Retención Sufrida (Cliente retuvo)</option>
                    <option value="EMITIDA">Retención Emitida (Somos Agentes)</option>
                  </select>
                </label>
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>Código Retención</span>
                  <select
                    value={whtCode}
                    onChange={(e) => {
                      const next = e.target.value;
                      setWhtCode(next);
                      const found = PY_WHT_CODES.find((c) => c.code === next);
                      if (found?.presumedBasePct) setWhtInrBasePct(found.presumedBasePct);
                    }}
                    className={MOD02_INPUT}
                  >
                    {PY_WHT_CODES.filter((c) => c.taxType !== 'IDU').map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.ratePct}%)
                      </option>
                    ))}
                  </select>
                </label>
                {whtCode.startsWith('RET-INR') && (
                  <div className="sm:col-span-2 p-3 rounded-[10px] studio-elevated border border-[var(--studio-border)] space-y-1.5 text-[12px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--studio-ink)]">Base Presunta INR (Decreto 3.181/19 · 15%)</span>
                      <select
                        aria-label="Base presunta INR"
                        value={whtInrBasePct}
                        onChange={(e) => setWhtInrBasePct(Number(e.target.value) as 30 | 50 | 70 | 100)}
                        className={`${MOD02_INPUT} w-32`}
                      >
                        <option value={30}>30% (4,5%)</option>
                        <option value={50}>50% (7,5%)</option>
                        <option value={70}>70% (10,5%)</option>
                        <option value={100}>100% (15%)</option>
                      </select>
                    </div>
                    <p className="font-mono tabular-nums text-[var(--studio-muted)]">
                      {(() => {
                        const calc = computeParaguayInrWithholding({
                          grossAmountLc: whtBase || '0',
                          presumedBasePct: whtInrBasePct,
                        });
                        return `Base imponible: Gs. ${fmtGs(calc.taxableBaseLc)} · Retención (${calc.effectiveRatePct}%): Gs. ${fmtGs(calc.withheldAmountLc)} · Neto: Gs. ${fmtGs(calc.netPayableLc)}`;
                      })()}
                    </p>
                  </div>
                )}
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>Nro. Comprobante</span>
                  <input value={whtCertNum} onChange={(e) => setWhtCertNum(e.target.value)} className={`${MOD02_INPUT} font-mono`} />
                </label>
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>RUC / CI</span>
                  <input value={whtTaxId} onChange={(e) => setWhtTaxId(e.target.value)} className={`${MOD02_INPUT} font-mono`} />
                </label>
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>Contraparte</span>
                  <input value={whtBpName} onChange={(e) => setWhtBpName(e.target.value)} className={MOD02_INPUT} />
                </label>
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>Base Retención (Gs.)</span>
                  <input value={whtBase} onChange={(e) => setWhtBase(e.target.value)} className={`${MOD02_INPUT} tabular-nums`} />
                </label>
                <label className="space-y-1 text-[12px] font-semibold sm:col-span-2">
                  <span>Fecha Emisión</span>
                  <input type="date" value={whtDate} onChange={(e) => setWhtDate(e.target.value)} className={MOD02_INPUT} />
                </label>
              </div>
              <button type="button" onClick={() => void handleCreateWht()} className={MOD02_BTN_PRIMARY}>
                Registrar y Contabilizar Retención
              </button>
            </div>

            <div className="studio-card rounded-[14px] p-5 space-y-3">
              <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
                Dividendos — IDU (Form. 525)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>Residencia Beneficiario</span>
                  <select value={iduBenefType} onChange={(e) => setIduBenefType(e.target.value as 'RESIDENT' | 'FOREIGN')} className={MOD02_INPUT}>
                    <option value="RESIDENT">Residente en Paraguay (8%)</option>
                    <option value="FOREIGN">No Residente / Exterior (15%)</option>
                  </select>
                </label>
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>Certificado IDU</span>
                  <input value={iduCert} onChange={(e) => setIduCert(e.target.value)} className={`${MOD02_INPUT} font-mono`} />
                </label>
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>Socio / Accionista</span>
                  <input value={iduBenefName} onChange={(e) => setIduBenefName(e.target.value)} className={MOD02_INPUT} />
                </label>
                <label className="space-y-1 text-[12px] font-semibold">
                  <span>CI / RUC Socio</span>
                  <input value={iduBenefTaxId} onChange={(e) => setIduBenefTaxId(e.target.value)} className={`${MOD02_INPUT} font-mono`} />
                </label>
                <label className="space-y-1 text-[12px] font-semibold sm:col-span-2">
                  <span>Dividendo Bruto Aprobado (Gs.)</span>
                  <input value={iduGross} onChange={(e) => setIduGross(e.target.value)} className={`${MOD02_INPUT} tabular-nums`} />
                </label>
                <label className="flex items-center gap-2 text-[12.5px] sm:col-span-2">
                  <input type="checkbox" checked={iduPostJe} onChange={(e) => setIduPostJe(e.target.checked)} />
                  <span>Contabilizar asiento en Resultados Acumulados e IDU a Pagar</span>
                </label>
              </div>
              <button type="button" onClick={() => void handleCreateIdu()} className={MOD02_BTN_PRIMARY}>
                Liquidar Retención IDU
              </button>
            </div>
          </div>

          <div className="studio-card rounded-[14px] p-5 overflow-x-auto space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
                Retenciones registradas ({overview.whtCertificates.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                <a
                  href={`/api/v1/finance/tax-py/wht?year=${year}&month=${month}&format=TESAKA_JSON&download=1`}
                  className={MOD02_BTN_SECONDARY}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar Tesakã JSON</span>
                </a>
                <a
                  href={`/api/v1/finance/tax-py/wht?year=${year}&month=${month}&format=TESAKA_CSV&download=1`}
                  className={MOD02_BTN_SECONDARY}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar Tesakã CSV</span>
                </a>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                    <th className="py-2 pr-2">Comprobante</th>
                    <th className="py-2 pr-2">Tipo</th>
                    <th className="py-2 pr-2">Beneficiario / Agente</th>
                    <th className="py-2 pr-2 text-right">Base (Gs.)</th>
                    <th className="py-2 pr-2 text-right">Tasa</th>
                    <th className="py-2 pr-2 text-right">Retenido (Gs.)</th>
                    <th className="py-2 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.whtCertificates.map((w) => (
                    <tr key={w.whtCertId} className="border-b border-[var(--studio-border)]/50">
                      <td className="py-2 pr-2 font-mono font-bold">{w.certificateNumber}</td>
                      <td className="py-2 pr-2 font-mono">{w.direction} · {w.taxType}</td>
                      <td className="py-2 pr-2">{w.bpName} ({w.bpTaxId})</td>
                      <td className="py-2 pr-2 text-right font-mono tabular-nums">{fmtGs(w.baseAmountLc)}</td>
                      <td className="py-2 pr-2 text-right font-mono tabular-nums">{w.ratePct}%</td>
                      <td className="py-2 pr-2 text-right font-mono tabular-nums font-bold">{fmtGs(w.retainedAmountLc)}</td>
                      <td className="py-2 text-right">
                        {w.status === 'POSTED' ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await mod02FetchJson('/api/v1/finance/tax-py/wht', {
                                method: 'PATCH',
                                body: JSON.stringify({ whtCertId: w.whtCertId, action: 'CANCEL' }),
                              });
                              await load();
                            }}
                            className={MOD02_BTN_SECONDARY}
                          >
                            <XCircle className="w-3.5 h-3.5" /> Anular
                          </button>
                        ) : (
                          <span className="font-mono text-[var(--studio-muted)]">ANULADO</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
