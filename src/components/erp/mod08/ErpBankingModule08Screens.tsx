'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Download, Play, PlusCircle, RefreshCw, Ban, RotateCcw } from 'lucide-react';
import { parseParaguayBankStatementCsv } from '@/modules/banking/py-bank-csv-domain';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import type {
  BnkBankStatementDto,
  BnkDepositDto,
  BnkHouseBankAccountDto,
  BnkIssuedCheckDto,
  BnkPaymentDto,
  BnkPaymentWizardRunDto,
  BnkReceivedCheckDto,
} from '@/modules/banking/mod08-shared';
import {
  fmtMod08Num,
  MOD08_BTN_PRIMARY,
  MOD08_BTN_SECONDARY,
  MOD08_INPUT,
  mod08FetchJson,
  Mod08Notice,
  Mod08SubNav,
} from './mod08-client';

interface Mod08OverviewPayload {
  setup: {
    banks: Array<{
      bankId: number;
      bankCode: string;
      sipapCode?: string | null;
      supportsSpi?: boolean;
      name: string;
      bicSwift: string | null;
    }>;
    houseBankAccounts: BnkHouseBankAccountDto[];
    creditCards: Array<{ creditCardId: number; name: string; glClearingAcctCode: string; defaultCommissionPct: string }>;
    paymentMethods: Array<{ paymentMethodCode: string; description: string; direction: string; meansType: string }>;
    cashFlowItems: Array<{ cfwId: number; code: string; name: string; category: string }>;
    bspRules: Array<{ ruleId: number; externalOpCode: string | null; postingMethod: string; targetGlAcctCode: string | null }>;
  };
  payments: BnkPaymentDto[];
  receivedChecks: BnkReceivedCheckDto[];
  issuedChecks: BnkIssuedCheckDto[];
  vouchers: Array<{
    voucherId: number;
    creditCardName: string;
    cardLast4: string | null;
    voucherNumber: string;
    firstPaymentDate: string;
    voucherSumDoc: string;
    voucherSumLc: string;
    status: string;
  }>;
  deposits: BnkDepositDto[];
  wizardRuns: BnkPaymentWizardRunDto[];
  statements: BnkBankStatementDto[];
  externalRecons: Array<{
    extReconNum: number;
    houseBankId: number;
    reconDate: string;
    reconType: string;
    totalReconciledDoc: string;
    isCancelled: boolean;
  }>;
  billsOfExchange: Array<{
    boeKey: number;
    boeNum: number;
    direction: string;
    bpName: string | null;
    dueDate: string;
    amountLc: string;
    status: string;
  }>;
  openReceivables: Array<{ docEntry: number; docNum: number; bpId: number; bpName: string; openAmountLc: string }>;
  openPayables: Array<{ docEntry: number; docNum: number; bpId: number; bpName: string; openAmountLc: string }>;
  kpis: {
    bankCashBalanceLc: string;
    checksInHandLc: string;
    checksInHandCount: number;
    vouchersOpenLc: string;
    vouchersOpenCount: number;
  };
}

function useMod08Overview() {
  const [data, setData] = useState<Mod08OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setLoading(true);
      setErr(null);
      const res = await mod08FetchJson<Mod08OverviewPayload>('/api/v1/banking/overview');
      setData(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando Bancos');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, loading, err, reload };
}

function Mod08HubView({ data, reload }: { data: Mod08OverviewPayload; reload: () => Promise<void> }) {
  const [bankId, setBankId] = useState<string>(
    data.setup.banks[0] ? String(data.setup.banks[0].bankId) : ''
  );
  const [accountNumber, setAccountNumber] = useState('700145820');
  const [accountName, setAccountName] = useState('Cuenta Corriente Operativa PYG');
  const [accountType, setAccountType] = useState<'CORRIENTE' | 'AHORRO'>('CORRIENTE');
  const [currencyCode, setCurrencyCode] = useState<'PYG' | 'USD'>('PYG');
  const [aliasSpi, setAliasSpi] = useState('');
  const [nextCheckNum, setNextCheckNum] = useState('1001');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!bankId && data.setup.banks[0]) {
      setBankId(String(data.setup.banks[0].bankId));
    }
  }, [bankId, data.setup.banks]);

  const seedBanks = async () => {
    try {
      setErr(null);
      setMsg(null);
      const res = await mod08FetchJson<{ insertedOrUpdatedCount: number }>('/api/v1/banking/py-banks-seed', {
        method: 'POST',
      });
      setMsg(`${res.insertedOrUpdatedCount} bancos oficiales del BCP / SIPAP Paraguay cargados.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando bancos de Paraguay');
    }
  };

  const createAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      setMsg(null);
      const targetBankId = Number(bankId || data.setup.banks[0]?.bankId || 0);
      if (!targetBankId) {
        throw new Error('Primero cargá el catálogo de bancos Paraguay para elegir entidad.');
      }
      await mod08FetchJson('/api/v1/banking/house-bank-accounts', {
        method: 'POST',
        body: JSON.stringify({
          bankId: targetBankId,
          accountNumber,
          accountName,
          accountType,
          aliasSpi: aliasSpi.trim() || null,
          currencyCode,
          glAccountCode: currencyCode === 'USD' ? '1.1.01.002' : '1.1.01.001',
          glInterimAccountCode: '2.1.01.050',
          nextCheckNum: Number(nextCheckNum) || 1,
        }),
      });
      setMsg(`Cuenta propia '${accountName}' creada correctamente.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error creando cuenta bancaria propia');
    }
  };

  return (
    <div className="space-y-4">
      <Mod08Notice error={err} ok={msg} />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Saldo Caja y Bancos</div>
          <div className="text-[22px] font-bold tabular-nums text-[var(--studio-ink)]">
            Gs. {fmtMod08Num(data.kpis.bankCashBalanceLc, 0)}
          </div>
          <div className="text-[11.5px] text-[var(--studio-muted)]">
            {data.setup.houseBankAccounts.length} cuentas propias activas
          </div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Cheques en Cartera</div>
          <div className="text-[22px] font-bold tabular-nums text-[var(--studio-ink)]">
            Gs. {fmtMod08Num(data.kpis.checksInHandLc, 0)}
          </div>
          <div className="text-[11.5px] text-[var(--studio-muted)]">
            {data.kpis.checksInHandCount} cheques IN_HAND listos para depósito o endoso
          </div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Vouchers Tarjeta Abiertos</div>
          <div className="text-[22px] font-bold tabular-nums text-[var(--studio-ink)]">
            Gs. {fmtMod08Num(data.kpis.vouchersOpenLc, 0)}
          </div>
          <div className="text-[11.5px] text-[var(--studio-muted)]">
            {data.kpis.vouchersOpenCount} vouchers pendientes de liquidación
          </div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)] space-y-2">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Accesos Tesorería</div>
          <div className="flex flex-wrap gap-2">
            <Link href="/erp/banking/incoming-payments" className={MOD08_BTN_PRIMARY}>
              Cobros (24)
            </Link>
            <Link href="/erp/banking/payment-wizard" className={MOD08_BTN_SECONDARY}>
              Asistente Pagos
            </Link>
          </div>
        </div>
      </div>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Cuentas Bancarias Propias y Chequeras</h2>
          <button type="button" onClick={() => void reload()} className={MOD08_BTN_SECONDARY}>
            <RefreshCw className="w-3.5 h-3.5" /> Actualizar
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Banco / Cuenta</th>
                <th className="py-2 pr-3">Nro. Cuenta / IBAN</th>
                <th className="py-2 pr-3">Moneda</th>
                <th className="py-2 pr-3">Cuenta GL</th>
                <th className="py-2 pr-3 text-right">Próx. Cheque</th>
                <th className="py-2 text-right">Últ. Extracto</th>
              </tr>
            </thead>
            <tbody>
              {data.setup.houseBankAccounts.map((hb) => (
                <tr key={hb.houseBankId} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-semibold text-[var(--studio-ink)]">
                    {hb.accountName} <span className="text-[var(--studio-muted)] font-normal">({hb.bankName})</span>
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{hb.iban ?? hb.accountNumber}</td>
                  <td className="py-2 pr-3">{hb.currencyCode}</td>
                  <td className="py-2 pr-3 font-mono text-[12px]">{hb.glAccountCode}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">#{hb.nextCheckNum}</td>
                  <td className="py-2 text-right tabular-nums">{fmtMod08Num(hb.lastStatementBalLc, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Configuración Bancaria Paraguay (BCP / SPI)
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Catálogo oficial de entidades adheridas a SIPAP ({data.setup.banks.length} activas) y alta de cuenta propia.
            </p>
          </div>
          <button type="button" onClick={() => void seedBanks()} className={MOD08_BTN_SECONDARY}>
            <PlusCircle className="w-3.5 h-3.5" /> Cargar bancos Paraguay (14 entidades)
          </button>
        </div>
        <form onSubmit={(e) => void createAccount(e)} className="grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end">
          <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
            <span>Entidad Bancaria</span>
            <select value={bankId} onChange={(e) => setBankId(e.target.value)} className={MOD08_INPUT}>
              {data.setup.banks.map((b) => (
                <option key={b.bankId} value={b.bankId}>
                  {b.name} {b.sipapCode ? `(SIPAP ${b.sipapCode})` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Nro. Cuenta</span>
            <input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} className={`${MOD08_INPUT} font-mono`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Alias SPI / Descripción</span>
            <input value={accountName} onChange={(e) => setAccountName(e.target.value)} className={MOD08_INPUT} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Tipo / Moneda</span>
            <select
              value={`${accountType}:${currencyCode}`}
              onChange={(e) => {
                const [t, c] = e.target.value.split(':');
                setAccountType(t as 'CORRIENTE' | 'AHORRO');
                setCurrencyCode(c as 'PYG' | 'USD');
              }}
              className={MOD08_INPUT}
            >
              <option value="CORRIENTE:PYG">Cta. Cte. PYG</option>
              <option value="AHORRO:PYG">Caja Ahorro PYG</option>
              <option value="CORRIENTE:USD">Cta. Cte. USD</option>
            </select>
          </label>
          <div className="flex gap-2">
            <input
              aria-label="Alias SPI"
              placeholder="Alias SPI"
              value={aliasSpi}
              onChange={(e) => setAliasSpi(e.target.value)}
              className={`${MOD08_INPUT} w-28`}
            />
            <input
              type="number"
              aria-label="Próximo cheque"
              value={nextCheckNum}
              onChange={(e) => setNextCheckNum(e.target.value)}
              className={`${MOD08_INPUT} w-20 tabular-nums`}
            />
            <button type="submit" className={MOD08_BTN_PRIMARY}>
              Guardar
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function Mod08PostgreSqlIncomingPanel({ data, reload }: { data: Mod08OverviewPayload; reload: () => Promise<void> }) {
  const [bpId, setBpId] = useState<string>('');
  const [invEntry, setInvEntry] = useState<string>('');
  const [postingDate, setPostingDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [cashSum, setCashSum] = useState<string>('0');
  const [transferSum, setTransferSum] = useState<string>('0');
  const [checkNumber, setCheckNumber] = useState<string>('');
  const [checkSum, setCheckSum] = useState<string>('0');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      setMsg(null);
      const selectedInv = data.openReceivables.find((r) => String(r.docEntry) === invEntry);
      const effBpId = Number(bpId || selectedInv?.bpId || 0);
      const res = await mod08FetchJson<BnkPaymentDto>('/api/v1/banking/incoming-payments', {
        method: 'POST',
        body: JSON.stringify({
          paymentTargetType: effBpId ? 'CUSTOMER' : 'ACCOUNT',
          bpId: effBpId || null,
          postingDate,
          cashSumDoc: cashSum,
          transferSumDoc: transferSum,
          ...(Number(checkSum) > 0 && checkNumber
            ? {
                checks: [
                  {
                    checkNumber,
                    bankCode: 'ITAU-PY',
                    dueDate: postingDate,
                    checkSumDoc: checkSum,
                  },
                ],
              }
            : {}),
          ...(selectedInv
            ? {
                invoices: [
                  {
                    invObjType: 13,
                    invDocEntry: selectedInv.docEntry,
                    sumAppliedDoc: String(
                      Number(cashSum) + Number(transferSum) + Number(checkSum)
                    ),
                  },
                ],
              }
            : {}),
        }),
      });
      setMsg(`Cobro ${res.docNumFormatted} contabilizado (JE #${res.journalEntryId ?? '-'}).`);
      await reload();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Error al registrar cobro');
    }
  };

  const cancelPmt = async (docEntry: number) => {
    try {
      setErr(null);
      await mod08FetchJson(`/api/v1/banking/payments/${docEntry}/cancel`, { method: 'POST', body: '{}' });
      setMsg(`Cobro #${docEntry} cancelado y reversado en contabilidad.`);
      await reload();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'No se pudo cancelar cobro');
    }
  };

  return (
    <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Motor PostgreSQL Tesorería — Pagos Recibidos (ObjType 24)</h2>
      </div>
      <Mod08Notice error={err} ok={msg} />
      <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Factura CxC Abierta</label>
          <select className={MOD08_INPUT} value={invEntry} onChange={(e) => setInvEntry(e.target.value)}>
            <option value="">Cobro a cuenta / directo</option>
            {data.openReceivables.map((r) => (
              <option key={r.docEntry} value={r.docEntry}>
                Fact #{r.docNum} — {r.bpName} ({fmtMod08Num(r.openAmountLc, 0)})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Socio ID (opcional)</label>
          <input className={MOD08_INPUT} value={bpId} onChange={(e) => setBpId(e.target.value)} placeholder="Ej. BP ID" />
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Fecha Contabilización</label>
          <input type="date" className={MOD08_INPUT} value={postingDate} onChange={(e) => setPostingDate(e.target.value)} />
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Efectivo / Transferencia</label>
          <div className="flex gap-1.5">
            <input className={MOD08_INPUT} value={cashSum} onChange={(e) => setCashSum(e.target.value)} placeholder="Efectivo" />
            <input className={MOD08_INPUT} value={transferSum} onChange={(e) => setTransferSum(e.target.value)} placeholder="Transf." />
          </div>
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Nro. Cheque Recibido</label>
          <input className={MOD08_INPUT} value={checkNumber} onChange={(e) => setCheckNumber(e.target.value)} placeholder="Ej. 99412" />
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Monto Cheque</label>
          <input className={MOD08_INPUT} value={checkSum} onChange={(e) => setCheckSum(e.target.value)} />
        </div>
        <div className="md:col-span-2 flex items-end">
          <button type="submit" className={MOD08_BTN_PRIMARY}>
            <PlusCircle className="w-4 h-4" /> Registrar Cobro Real
          </button>
        </div>
      </form>
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Documento</th>
              <th className="py-2 pr-3">Socio</th>
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3 text-right">Total LC</th>
              <th className="py-2 pr-3">Estado</th>
              <th className="py-2 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {data.payments
              .filter((p) => p.direction === 'INCOMING')
              .slice(0, 10)
              .map((p) => (
                <tr key={p.docEntry} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-semibold">{p.docNumFormatted}</td>
                  <td className="py-2 pr-3">{p.bpName ?? 'Cuenta GL'}</td>
                  <td className="py-2 pr-3 tabular-nums">{p.postingDate}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod08Num(p.docTotalLc, 0)}</td>
                  <td className="py-2 pr-3">{p.docStatus}</td>
                  <td className="py-2 text-right">
                    {p.docStatus === 'POSTED' && (
                      <button type="button" onClick={() => void cancelPmt(p.docEntry)} className={MOD08_BTN_SECONDARY}>
                        <Ban className="w-3 h-3" /> Cancelar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Mod08DepositsView({ data, reload }: { data: Mod08OverviewPayload; reload: () => Promise<void> }) {
  const [depositType, setDepositType] = useState<'CHECKS' | 'CREDIT_VOUCHERS' | 'CASH'>('CHECKS');
  const [houseBankId, setHouseBankId] = useState<number>(data.setup.houseBankAccounts[0]?.houseBankId ?? 1);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [commPct, setCommPct] = useState<string>('3.5');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const toggleId = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const executeDeposit = async () => {
    try {
      setErr(null);
      setMsg(null);
      const res = await mod08FetchJson<BnkDepositDto>('/api/v1/banking/deposits', {
        method: 'POST',
        body: JSON.stringify({
          depositType,
          postingDate: new Date().toISOString().slice(0, 10),
          houseBankId,
          ...(depositType === 'CHECKS' ? { checkKeys: selectedIds } : {}),
          ...(depositType === 'CREDIT_VOUCHERS' ? { voucherIds: selectedIds, commissionPct: commPct } : {}),
          ...(depositType === 'CASH' ? { cashAmountDoc: '100000' } : {}),
        }),
      });
      setMsg(`Depósito #${res.docNum} contabilizado. Neto acreditado: ${fmtMod08Num(res.netDepositedLc, 0)}.`);
      setSelectedIds([]);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error creando depósito');
    }
  };

  return (
    <div className="space-y-4">
      <Mod08Notice error={err} ok={msg} />
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Tipo Depósito (ObjType 25)</label>
            <select
              className={MOD08_INPUT}
              value={depositType}
              onChange={(e) => {
                setDepositType(e.target.value as 'CHECKS' | 'CREDIT_VOUCHERS' | 'CASH');
                setSelectedIds([]);
              }}
            >
              <option value="CHECKS">Cheques en Cartera</option>
              <option value="CREDIT_VOUCHERS">Vouchers de Tarjeta de Crédito</option>
              <option value="CASH">Efectivo de Caja a Banco</option>
            </select>
          </div>
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Cuenta Bancaria Destino</label>
            <select className={MOD08_INPUT} value={houseBankId} onChange={(e) => setHouseBankId(Number(e.target.value))}>
              {data.setup.houseBankAccounts.map((h) => (
                <option key={h.houseBankId} value={h.houseBankId}>
                  {h.accountName} ({h.glAccountCode})
                </option>
              ))}
            </select>
          </div>
          {depositType === 'CREDIT_VOUCHERS' && (
            <div>
              <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Comisión %</label>
              <input className={MOD08_INPUT} value={commPct} onChange={(e) => setCommPct(e.target.value)} />
            </div>
          )}
          <button type="button" onClick={() => void executeDeposit()} className={MOD08_BTN_PRIMARY}>
            Ejecutar Depósito
          </button>
        </div>

        {depositType === 'CHECKS' && (
          <div className="space-y-1.5">
            <div className="text-[12.5px] font-semibold text-[var(--studio-ink)]">Cheques en Cartera (IN_HAND)</div>
            {data.receivedChecks
              .filter((c) => c.status === 'IN_HAND')
              .map((c) => (
                <label key={c.checkKey} className="flex items-center gap-2 text-[12.5px] p-2 rounded border border-[var(--studio-border)]">
                  <input type="checkbox" checked={selectedIds.includes(c.checkKey)} onChange={() => toggleId(c.checkKey)} />
                  <span className="font-semibold">Cheque #{c.checkNumber}</span>
                  <span>Vence {c.dueDate}</span>
                  <span className="ml-auto tabular-nums font-bold">{fmtMod08Num(c.checkSumLc, 0)}</span>
                </label>
              ))}
          </div>
        )}

        {depositType === 'CREDIT_VOUCHERS' && (
          <div className="space-y-1.5">
            <div className="text-[12.5px] font-semibold text-[var(--studio-ink)]">Vouchers Tarjeta Pendientes (OPEN)</div>
            {data.vouchers
              .filter((v) => v.status === 'OPEN')
              .map((v) => (
                <label key={v.voucherId} className="flex items-center gap-2 text-[12.5px] p-2 rounded border border-[var(--studio-border)]">
                  <input type="checkbox" checked={selectedIds.includes(v.voucherId)} onChange={() => toggleId(v.voucherId)} />
                  <span className="font-semibold">{v.creditCardName} (*{v.cardLast4 ?? '0000'})</span>
                  <span>Voucher {v.voucherNumber}</span>
                  <span className="ml-auto tabular-nums font-bold">{fmtMod08Num(v.voucherSumLc, 0)}</span>
                </label>
              ))}
          </div>
        )}
      </div>

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h3 className="text-[14px] font-bold text-[var(--studio-ink)] mb-2">Historial de Depósitos</h3>
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Nro.</th>
              <th className="py-2 pr-3">Tipo</th>
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3 text-right">Bruto</th>
              <th className="py-2 pr-3 text-right">Comisión + IVA</th>
              <th className="py-2 text-right">Neto Banco</th>
            </tr>
          </thead>
          <tbody>
            {data.deposits.map((d) => (
              <tr key={d.docEntry} className="border-b border-[var(--studio-border)]/50">
                <td className="py-2 pr-3 font-semibold">DEP-{d.docNum}</td>
                <td className="py-2 pr-3">{d.depositType}</td>
                <td className="py-2 pr-3 tabular-nums">{d.postingDate}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{fmtMod08Num(d.grossTotalDoc, 0)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">
                  {fmtMod08Num(Number(d.commissionAmountDoc) + Number(d.commissionTaxDoc), 0)}
                </td>
                <td className="py-2 text-right tabular-nums font-bold">{fmtMod08Num(d.netDepositedLc, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Mod08OutgoingView({ data, reload }: { data: Mod08OverviewPayload; reload: () => Promise<void> }) {
  const [bpId, setBpId] = useState<string>('');
  const [invEntry, setInvEntry] = useState<string>('');
  const [payMode, setPayMode] = useState<'TRANSFER' | 'CHECK' | 'ENDORSE'>('TRANSFER');
  const [houseBankId, setHouseBankId] = useState<number>(data.setup.houseBankAccounts[0]?.houseBankId ?? 1);
  const [amount, setAmount] = useState<string>('100000');
  const [endorsedKey, setEndorsedKey] = useState<string>('');
  const [applyWht, setApplyWht] = useState<boolean>(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      setMsg(null);
      const inv = data.openPayables.find((p) => String(p.docEntry) === invEntry);
      const effBp = Number(bpId || inv?.bpId || 0);
      const today = new Date().toISOString().slice(0, 10);
      const res = await mod08FetchJson<BnkPaymentDto>('/api/v1/banking/outgoing-payments', {
        method: 'POST',
        body: JSON.stringify({
          paymentTargetType: effBp ? 'VENDOR' : 'ACCOUNT',
          bpId: effBp || null,
          postingDate: today,
          applyPaymentWht: applyWht,
          ...(payMode === 'TRANSFER' ? { transferSumDoc: amount } : {}),
          ...(payMode === 'CHECK'
            ? {
                issuedChecks: [
                  { houseBankId, dueDate: today, checkSumDoc: amount },
                ],
              }
            : {}),
          ...(payMode === 'ENDORSE' && endorsedKey ? { endorsedCheckKeys: [Number(endorsedKey)] } : {}),
          ...(inv ? { invoices: [{ invObjType: 18, invDocEntry: inv.docEntry, sumAppliedDoc: amount }] } : {}),
        }),
      });
      setMsg(`Pago Efectuado ${res.docNumFormatted} contabilizado (WHT: ${fmtMod08Num(res.whtTotalLc, 0)}).`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error registrando pago');
    }
  };

  return (
    <div className="space-y-4">
      <Mod08Notice error={err} ok={msg} />
      <form onSubmit={submit} className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] grid grid-cols-1 md:grid-cols-4 gap-3">
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Factura CxP</label>
          <select className={MOD08_INPUT} value={invEntry} onChange={(e) => setInvEntry(e.target.value)}>
            <option value="">Pago directo sin factura</option>
            {data.openPayables.map((p) => (
              <option key={p.docEntry} value={p.docEntry}>
                Fact #{p.docNum} — {p.bpName} ({fmtMod08Num(p.openAmountLc, 0)})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Proveedor ID</label>
          <input className={MOD08_INPUT} value={bpId} onChange={(e) => setBpId(e.target.value)} />
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Medio de Pago</label>
          <select className={MOD08_INPUT} value={payMode} onChange={(e) => setPayMode(e.target.value as 'TRANSFER' | 'CHECK' | 'ENDORSE')}>
            <option value="TRANSFER">Transferencia Bancaria</option>
            <option value="CHECK">Cheque Propio (ObjType 57)</option>
            <option value="ENDORSE">Endoso Cheque en Cartera</option>
          </select>
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">
            {payMode === 'ENDORSE' ? 'Cheque a Endosar' : 'Monto'}
          </label>
          {payMode === 'ENDORSE' ? (
            <select className={MOD08_INPUT} value={endorsedKey} onChange={(e) => setEndorsedKey(e.target.value)}>
              <option value="">Seleccionar cheque IN_HAND</option>
              {data.receivedChecks
                .filter((c) => c.status === 'IN_HAND')
                .map((c) => (
                  <option key={c.checkKey} value={c.checkKey}>
                    #{c.checkNumber} ({fmtMod08Num(c.checkSumLc, 0)})
                  </option>
                ))}
            </select>
          ) : (
            <input className={MOD08_INPUT} value={amount} onChange={(e) => setAmount(e.target.value)} />
          )}
        </div>
        {payMode === 'CHECK' && (
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Cuenta Chequera</label>
            <select className={MOD08_INPUT} value={houseBankId} onChange={(e) => setHouseBankId(Number(e.target.value))}>
              {data.setup.houseBankAccounts.map((h) => (
                <option key={h.houseBankId} value={h.houseBankId}>
                  {h.accountName} (Próx #{h.nextCheckNum})
                </option>
              ))}
            </select>
          </div>
        )}
        <label className="flex items-center gap-2 text-[12.5px] md:col-span-2">
          <input type="checkbox" checked={applyWht} onChange={(e) => setApplyWht(e.target.checked)} />
          <span>Aplicar retención WHT automática en pago si el proveedor es agente retenido</span>
        </label>
        <div className="flex items-end">
          <button type="submit" className={MOD08_BTN_PRIMARY}>
            <PlusCircle className="w-4 h-4" /> Emitir Pago (46)
          </button>
        </div>
      </form>

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h3 className="text-[14px] font-bold text-[var(--studio-ink)] mb-2">Pagos Efectuados Recientes</h3>
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Documento</th>
              <th className="py-2 pr-3">Proveedor</th>
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3 text-right">Retención WHT</th>
              <th className="py-2 text-right">Total LC</th>
            </tr>
          </thead>
          <tbody>
            {data.payments
              .filter((p) => p.direction === 'OUTGOING')
              .map((p) => (
                <tr key={p.docEntry} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-3 font-semibold">{p.docNumFormatted}</td>
                  <td className="py-2 pr-3">{p.bpName ?? 'Cuenta GL'}</td>
                  <td className="py-2 pr-3 tabular-nums">{p.postingDate}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod08Num(p.whtTotalLc, 0)}</td>
                  <td className="py-2 text-right tabular-nums font-bold">{fmtMod08Num(p.docTotalLc, 0)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Mod08ChecksView({ data, reload }: { data: Mod08OverviewPayload; reload: () => Promise<void> }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const actReceived = async (checkKey: number) => {
    try {
      setErr(null);
      await mod08FetchJson(`/api/v1/banking/checks/received/${checkKey}/bounce`, {
        method: 'POST',
        body: JSON.stringify({ postingDate: new Date().toISOString().slice(0, 10), reason: 'Sin fondos' }),
      });
      setMsg(`Cheque recibido #${checkKey} marcado BOUNCED y CxC reabierta.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error');
    }
  };

  const actIssued = async (checkKey: number, action: 'PRINT' | 'VOID' | 'REISSUE') => {
    try {
      setErr(null);
      await mod08FetchJson(`/api/v1/banking/checks/issued/${checkKey}`, {
        method: 'POST',
        body: JSON.stringify({ action, postingDate: new Date().toISOString().slice(0, 10) }),
      });
      setMsg(`Acción '${action}' aplicada al cheque emitido #${checkKey}.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error');
    }
  };

  return (
    <div className="space-y-4">
      <Mod08Notice error={err} ok={msg} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
          <h2 className="text-[14px] font-bold text-[var(--studio-ink)] mb-2">Cheques Recibidos en Cartera</h2>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-2">Nro.</th>
                <th className="py-2 pr-2">Pago / Pres. (30d)</th>
                <th className="py-2 pr-2">Estado Legal</th>
                <th className="py-2 pr-2 text-right">Monto</th>
                <th className="py-2 text-right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {data.receivedChecks.map((c) => (
                <tr key={c.checkKey} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-2 font-semibold font-mono">#{c.checkNumber}</td>
                  <td className="py-2 pr-2 font-mono text-[11.5px] tabular-nums">
                    {c.dueDate} · Lim. {c.presentationDeadline ?? c.dueDate}
                  </td>
                  <td className="py-2 pr-2 font-mono text-[11.5px]">
                    {c.status} {c.legalStatus ? `· ${c.legalStatus}` : ''}
                  </td>
                  <td className="py-2 pr-2 text-right tabular-nums">{fmtMod08Num(c.checkSumLc, 0)}</td>
                  <td className="py-2 text-right">
                    {['IN_HAND', 'DEPOSITED', 'DEPOSITED_POSTDATED'].includes(c.status) && (
                      <button type="button" onClick={() => void actReceived(c.checkKey)} className={MOD08_BTN_SECONDARY}>
                        Rechazar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
          <h2 className="text-[14px] font-bold text-[var(--studio-ink)] mb-2">Cheques Emitidos (ObjType 57)</h2>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-2">Nro.</th>
                <th className="py-2 pr-2">Beneficiario</th>
                <th className="py-2 pr-2">Pres. (30d) / Estado</th>
                <th className="py-2 pr-2 text-right">Monto</th>
                <th className="py-2 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {data.issuedChecks.map((c) => (
                <tr key={c.checkKey} className="border-b border-[var(--studio-border)]/50">
                  <td className="py-2 pr-2 font-semibold tabular-nums">#{c.checkNumber}</td>
                  <td className="py-2 pr-2">{c.payeeName}</td>
                  <td className="py-2 pr-2 font-mono text-[11.5px] tabular-nums">
                    {c.presentationDeadline ?? c.dueDate} · {c.status}
                  </td>
                  <td className="py-2 pr-2 text-right tabular-nums">{fmtMod08Num(c.checkSumLc, 0)}</td>
                  <td className="py-2 text-right flex justify-end gap-1">
                    {c.status === 'ISSUED' && (
                      <button type="button" onClick={() => void actIssued(c.checkKey, 'PRINT')} className={MOD08_BTN_SECONDARY}>
                        Imprimir
                      </button>
                    )}
                    {(c.status === 'ISSUED' || c.status === 'PRINTED') && (
                      <button type="button" onClick={() => void actIssued(c.checkKey, 'REISSUE')} className={MOD08_BTN_SECONDARY}>
                        <RotateCcw className="w-3 h-3" /> Reemitir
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

function Mod08WizardView({ data, reload }: { data: Mod08OverviewPayload; reload: () => Promise<void> }) {
  const [runName, setRunName] = useState<string>(`Lote Pagos ${new Date().toISOString().slice(0, 10)}`);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const recommend = async () => {
    try {
      setErr(null);
      const r = await mod08FetchJson<BnkPaymentWizardRunDto>('/api/v1/banking/payment-wizard/recommend', {
        method: 'POST',
        body: JSON.stringify({
          runName,
          direction: 'OUTGOING',
          paymentDate: new Date().toISOString().slice(0, 10),
        }),
      });
      setMsg(`Corrida #${r.runId} recomendada con ${r.totalPaymentOrders} órdenes (${fmtMod08Num(r.totalAmountLc, 0)}).`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error recomendando corrida');
    }
  };

  const execute = async (runId: number) => {
    try {
      setErr(null);
      const r = await mod08FetchJson<{ run: BnkPaymentWizardRunDto }>(`/api/v1/banking/payment-wizard/${runId}/execute`, {
        method: 'POST',
      });
      setMsg(`Corrida #${runId} ejecutada (${r.run.totalPaymentOrders} pagos ISO 20022 generados).`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error ejecutando corrida');
    }
  };

  return (
    <div className="space-y-4">
      <Mod08Notice error={err} ok={msg} />
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[240px]">
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Nombre Corrida Asistente</label>
          <input className={MOD08_INPUT} value={runName} onChange={(e) => setRunName(e.target.value)} />
        </div>
        <button type="button" onClick={() => void recommend()} className={MOD08_BTN_PRIMARY}>
          Generar Recomendación CxP
        </button>
      </div>

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">Corridas del Asistente de Pagos</h3>
        {data.wizardRuns.map((w) => (
          <div key={w.runId} className="p-3 rounded-[10px] border border-[var(--studio-border)] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-bold text-[13.5px]">{w.runName}</span>
                <span className="ml-2 text-[12px] text-[var(--studio-muted)]">
                  #{w.runId} · {w.status} · {w.totalPaymentOrders} órdenes · Total {fmtMod08Num(w.totalAmountLc, 0)}
                </span>
              </div>
              <div className="flex gap-2">
                {w.status === 'RECOMMENDED' && (
                  <button type="button" onClick={() => void execute(w.runId)} className={MOD08_BTN_PRIMARY}>
                    <Play className="w-3.5 h-3.5" /> Ejecutar y Generar pain.001 XML
                  </button>
                )}
                {w.status === 'EXECUTED' && (
                  <>
                    <a
                      href={`/api/v1/banking/payment-wizard/${w.runId}/bank-file`}
                      className={MOD08_BTN_SECONDARY}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Download className="w-3.5 h-3.5" /> Descargar ISO 20022 XML
                    </a>
                    <a
                      href={`/api/v1/banking/payment-wizard/${w.runId}/bank-file?format=SIPAP_CSV`}
                      className={MOD08_BTN_SECONDARY}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Download className="w-3.5 h-3.5" /> Descargar Lote SIPAP/SPI (CSV)
                    </a>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Mod08StatementsView({ data, reload }: { data: Mod08OverviewPayload; reload: () => Promise<void> }) {
  const [houseBankId, setHouseBankId] = useState<number>(data.setup.houseBankAccounts[0]?.houseBankId ?? 1);
  const [rawContent, setRawContent] = useState<string>('date,reference,memo,debit,credit,opCode\n2026-11-20,COM-01,COMISION MANTENIMIENTO,25000,0,BANK_FEE');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const previewLines = parseParaguayBankStatementCsv(rawContent);

  const handleFileUpload = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawContent(reader.result);
        setMsg(`Archivo "${file.name}" cargado. Revisá las líneas detectadas y confirmá la importación.`);
        setErr(null);
      }
    };
    reader.readAsText(file);
  };

  const doImportCsvPy = async () => {
    try {
      setErr(null);
      const res = await mod08FetchJson<{ statement: BnkBankStatementDto; parsedLinesCount: number }>(
        '/api/v1/banking/statements/import-csv',
        {
          method: 'POST',
          body: JSON.stringify({
            houseBankId,
            statementDate: new Date().toISOString().slice(0, 10),
            csvText: rawContent,
          }),
        }
      );
      setMsg(
        `Extracto CSV PY #${res.statement.statementNum} importado con ${res.parsedLinesCount} movimientos.`
      );
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error importando CSV paraguayo');
    }
  };

  const doImport = async () => {
    try {
      setErr(null);
      const st = await mod08FetchJson<BnkBankStatementDto>('/api/v1/banking/statements/import', {
        method: 'POST',
        body: JSON.stringify({
          houseBankId,
          statementDate: new Date().toISOString().slice(0, 10),
          fileFormat: 'CSV',
          rawContent,
        }),
      });
      setMsg(`Extracto #${st.statementNum} importado con ${st.lines.length} líneas.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error importando extracto');
    }
  };

  const finalize = async (statementId: number) => {
    try {
      setErr(null);
      const st = await mod08FetchJson<BnkBankStatementDto>(`/api/v1/banking/statements/${statementId}/finalize`, {
        method: 'POST',
      });
      setMsg(`Extracto #${st.statementNum} finalizado. Saldo final: ${fmtMod08Num(st.endingBalanceDoc, 0)}.`);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error finalizando extracto');
    }
  };

  return (
    <div className="space-y-4">
      <Mod08Notice error={err} ok={msg} />
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Cuenta Bancaria</label>
            <select className={MOD08_INPUT} value={houseBankId} onChange={(e) => setHouseBankId(Number(e.target.value))}>
              {data.setup.houseBankAccounts.map((h) => (
                <option key={h.houseBankId} value={h.houseBankId}>
                  {h.accountName}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Contenido CSV / MT940 (Deduplicación SHA-256)</label>
            <textarea rows={3} className={MOD08_INPUT} value={rawContent} onChange={(e) => setRawContent(e.target.value)} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void doImportCsvPy()} className={MOD08_BTN_PRIMARY}>
            Importar Extracto CSV PY ({previewLines.length})
          </button>
          <button type="button" onClick={() => void doImport()} className={MOD08_BTN_SECONDARY}>
            Importar y Auto-Emparejar Extracto
          </button>
          <label className={`${MOD08_BTN_SECONDARY} cursor-pointer`}>
            <span>Subir archivo .CSV</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={handleFileUpload}
            />
          </label>
        </div>
        {previewLines.length > 0 && (
          <div className="text-[12px] text-[var(--studio-muted)] tabular-nums">
            Vista previa PY detectada: {previewLines.length} línea(s) válida(s) (primer movimiento:{' '}
            {previewLines[0].date} · {previewLines[0].memo}).
          </div>
        )}
      </div>

      {data.statements.map((st) => (
        <div key={st.statementId} className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2">
          <div className="flex items-center justify-between">
            <div className="font-bold text-[13.5px]">
              Extracto #{st.statementNum} ({st.fileFormat}) — {st.status}
            </div>
            {st.status === 'DRAFT' && (
              <button type="button" onClick={() => void finalize(st.statementId)} className={MOD08_BTN_PRIMARY}>
                Finalizar y Contabilizar BSP
              </button>
            )}
          </div>
          <div className="text-[12px] text-[var(--studio-muted)]">
            Saldo Inicial {fmtMod08Num(st.startingBalanceDoc, 0)} → Final {fmtMod08Num(st.endingBalanceDoc, 0)} · {st.lines.length} líneas
          </div>
        </div>
      ))}
    </div>
  );
}

function Mod08ExternalReconAndBoeView({
  mode,
  data,
  reload,
}: {
  mode: 'recon' | 'boe' | 'vouchers' | 'reports';
  data: Mod08OverviewPayload;
  reload: () => Promise<void>;
}) {
  const [level, setLevel] = useState<number>(5);
  const [forecast, setForecast] = useState<Record<string, unknown> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadForecast = useCallback(async (lv: number) => {
    const res = await mod08FetchJson<Record<string, unknown>>(
      `/api/v1/banking/reports?type=cash-flow-forecast&securityLevel=${lv}`
    );
    setForecast(res);
  }, []);

  useEffect(() => {
    if (mode === 'reports') {
      void loadForecast(level);
    }
  }, [mode, level, loadForecast]);

  if (mode === 'vouchers') {
    return (
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)] mb-2">Vouchers de Tarjetas de Crédito (PCI-DSS Compliant)</h2>
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Tarjeta</th>
              <th className="py-2 pr-3">Últ. 4</th>
              <th className="py-2 pr-3">Voucher</th>
              <th className="py-2 pr-3">Estado</th>
              <th className="py-2 text-right">Monto</th>
            </tr>
          </thead>
          <tbody>
            {data.vouchers.map((v) => (
              <tr key={v.voucherId} className="border-b border-[var(--studio-border)]/50">
                <td className="py-2 pr-3 font-semibold">{v.creditCardName}</td>
                <td className="py-2 pr-3 font-mono">**** {v.cardLast4 ?? '0000'}</td>
                <td className="py-2 pr-3">{v.voucherNumber}</td>
                <td className="py-2 pr-3">{v.status}</td>
                <td className="py-2 text-right tabular-nums">{fmtMod08Num(v.voucherSumLc, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (mode === 'recon') {
    return (
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <Mod08Notice error={null} ok={msg} />
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Conciliaciones Bancarias Externas</h2>
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Nro. Concil</th>
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3">Tipo</th>
              <th className="py-2 pr-3 text-right">Total Conciliado</th>
              <th className="py-2 text-right">Estado</th>
            </tr>
          </thead>
          <tbody>
            {data.externalRecons.map((r) => (
              <tr key={r.extReconNum} className="border-b border-[var(--studio-border)]/50">
                <td className="py-2 pr-3 font-semibold">REC-{r.extReconNum}</td>
                <td className="py-2 pr-3">{r.reconDate}</td>
                <td className="py-2 pr-3">{r.reconType}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{fmtMod08Num(r.totalReconciledDoc, 0)}</td>
                <td className="py-2 text-right">
                  {r.isCancelled ? (
                    'Cancelada'
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await mod08FetchJson(`/api/v1/banking/external-reconciliations/${r.extReconNum}/cancel`, {
                          method: 'POST',
                        });
                        setMsg(`Conciliación #${r.extReconNum} revertida.`);
                        await reload();
                      }}
                      className={MOD08_BTN_SECONDARY}
                    >
                      Cancelar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (mode === 'boe') {
    return (
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)] mb-2">Cartera de Letras de Cambio / Efectos (ObjType 182)</h2>
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Letra</th>
              <th className="py-2 pr-3">Dirección</th>
              <th className="py-2 pr-3">Socio</th>
              <th className="py-2 pr-3">Vence</th>
              <th className="py-2 pr-3">Estado</th>
              <th className="py-2 text-right">Importe</th>
            </tr>
          </thead>
          <tbody>
            {data.billsOfExchange.map((b) => (
              <tr key={b.boeKey} className="border-b border-[var(--studio-border)]/50">
                <td className="py-2 pr-3 font-semibold">BOE-{b.boeNum}</td>
                <td className="py-2 pr-3">{b.direction}</td>
                <td className="py-2 pr-3">{b.bpName ?? '-'}</td>
                <td className="py-2 pr-3 tabular-nums">{b.dueDate}</td>
                <td className="py-2 pr-3">{b.status}</td>
                <td className="py-2 text-right tabular-nums">{fmtMod08Num(b.amountLc, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const rows = Array.isArray(forecast?.rows)
    ? (forecast!.rows as Array<{ level: number; source: string; inflowLc: string; outflowLc: string }>)
    : [];

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Previsión de Flujo de Caja Multi-Nivel y NIC 7</h2>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-[var(--studio-muted)]">Nivel Seguridad (1..7):</span>
          <select className={MOD08_INPUT} value={level} onChange={(e) => setLevel(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6, 7].map((l) => (
              <option key={l} value={l}>
                Nivel {l}
              </option>
            ))}
          </select>
        </div>
      </div>
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
            <th className="py-2 pr-3">Nivel</th>
            <th className="py-2 pr-3">Origen de Liquidez</th>
            <th className="py-2 pr-3 text-right">Entradas Proyectadas</th>
            <th className="py-2 text-right">Salidas Proyectadas</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.level} className="border-b border-[var(--studio-border)]/50">
              <td className="py-2 pr-3 font-semibold">N{r.level}</td>
              <td className="py-2 pr-3">{r.source}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{fmtMod08Num(r.inflowLc, 0)}</td>
              <td className="py-2 text-right tabular-nums">{fmtMod08Num(r.outflowLc, 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {forecast?.netProjectedLiquidityLc !== undefined && (
        <div className="text-right text-[14px] font-bold tabular-nums text-[var(--studio-ink)]">
          Liquidez Neta Proyectada: Gs. {fmtMod08Num(String(forecast.netProjectedLiquidityLc), 0)}
        </div>
      )}
    </div>
  );
}

export function ErpBankingModule08Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');
  const { data, loading, err, reload } = useMod08Overview();

  return (
    <div className="space-y-4">
      <section className="studio-card rounded-[16px] p-4 sm:p-5 border border-[var(--studio-border)] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[20px] font-bold text-[var(--studio-ink)]">
              {resolved.submodule?.label ?? resolved.module.label}
            </h1>
            <p className="text-[13px] text-[var(--studio-body)]">
              {resolved.module.summary}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-[7px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[11.5px] font-semibold tabular-nums text-[var(--studio-muted)]">
            Módulo 08 · Bancos y Tesorería
          </span>
        </div>
        <Mod08SubNav pathname={clean} />
      </section>

      {err && <Mod08Notice error={err} ok={null} />}

      {loading || !data ? (
        <div className="studio-card rounded-[14px] p-6 text-[13px] text-[var(--studio-muted)] border border-[var(--studio-border)]">
          Cargando datos de Tesorería...
        </div>
      ) : clean === '/erp/banking/incoming-payments' ? (
        <Mod08PostgreSqlIncomingPanel data={data} reload={reload} />
      ) : clean === '/erp/banking' ? (
        <Mod08HubView data={data} reload={reload} />
      ) : clean === '/erp/banking/deposits' ? (
        <Mod08DepositsView data={data} reload={reload} />
      ) : clean === '/erp/banking/outgoing-payments' ? (
        <Mod08OutgoingView data={data} reload={reload} />
      ) : clean === '/erp/banking/checks' ? (
        <Mod08ChecksView data={data} reload={reload} />
      ) : clean === '/erp/banking/credit-vouchers' ? (
        <Mod08ExternalReconAndBoeView mode="vouchers" data={data} reload={reload} />
      ) : clean === '/erp/banking/payment-wizard' ? (
        <Mod08WizardView data={data} reload={reload} />
      ) : clean === '/erp/banking/statements' ? (
        <Mod08StatementsView data={data} reload={reload} />
      ) : clean === '/erp/banking/external-reconciliations' ? (
        <Mod08ExternalReconAndBoeView mode="recon" data={data} reload={reload} />
      ) : clean === '/erp/banking/bills-of-exchange' ? (
        <Mod08ExternalReconAndBoeView mode="boe" data={data} reload={reload} />
      ) : (
        <Mod08ExternalReconAndBoeView mode="reports" data={data} reload={reload} />
      )}
    </div>
  );
}
