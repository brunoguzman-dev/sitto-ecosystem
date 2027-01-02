'use client';

import React, { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Ban, PlusCircle, RefreshCw } from 'lucide-react';
import { ErpResponsiveTable } from '@/components/erp/core';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { PY_BANKS_CATALOG_2026 } from '@/lib/paraguay-catalog-2026';
import type { BnkDepositDto, BnkPaymentDto } from '@/modules/banking/mod08-shared';
import {
  fmtMod08Num,
  MOD08_BTN_PRIMARY,
  MOD08_BTN_SECONDARY,
  MOD08_INPUT,
  mod08FetchJson,
  Mod08Notice,
  Mod08SubNav,
  type Mod08OverviewPayload,
} from './mod08-client';

const Mod08ChecksView = dynamic(
  () => import('./Mod08OperationsViews').then((m) => m.Mod08ChecksView),
  { ssr: false }
);
const Mod08WizardView = dynamic(
  () => import('./Mod08OperationsViews').then((m) => m.Mod08WizardView),
  { ssr: false }
);
const Mod08StatementsView = dynamic(
  () => import('./Mod08OperationsViews').then((m) => m.Mod08StatementsView),
  { ssr: false }
);
const Mod08ExternalReconAndBoeView = dynamic(
  () => import('./Mod08OperationsViews').then((m) => m.Mod08ExternalReconAndBoeView),
  { ssr: false }
);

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
          <div className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
            {data.setup.houseBankAccounts.length} cuentas propias activas
          </div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Cheques en Cartera</div>
          <div className="text-[22px] font-bold tabular-nums text-[var(--studio-ink)]">
            Gs. {fmtMod08Num(data.kpis.checksInHandLc, 0)}
          </div>
          <div className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
            {data.kpis.checksInHandCount} cheques en cartera listos para depósito o endoso
          </div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Vouchers Tarjeta Abiertos</div>
          <div className="text-[22px] font-bold tabular-nums text-[var(--studio-ink)]">
            Gs. {fmtMod08Num(data.kpis.vouchersOpenLc, 0)}
          </div>
          <div className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
            {data.kpis.vouchersOpenCount} vouchers pendientes de liquidación
          </div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)] space-y-2">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Accesos Tesorería</div>
          <div className="flex flex-wrap gap-2">
            <Link href="/erp/banking/incoming-payments" className={MOD08_BTN_PRIMARY}>
              Registrar Cobro
            </Link>
            <Link href="/erp/banking/outgoing-payments" className={MOD08_BTN_SECONDARY}>
              Emitir Pago
            </Link>
            <Link href="/erp/banking/payment-wizard" className={MOD08_BTN_SECONDARY}>
              Lote SIPAP / SPI
            </Link>
          </div>
        </div>
      </div>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Diarios de Caja y Bancos</h2>
          <button type="button" onClick={() => void reload()} className={MOD08_BTN_SECONDARY}>
            <RefreshCw className="w-3.5 h-3.5" /> Actualizar
          </button>
        </div>
        {data.setup.houseBankAccounts.length === 0 ? (
          <p className="text-[12.5px] text-[var(--studio-muted)]">
            Aún no tenés cuentas bancarias propias configuradas. Cargá los bancos de Paraguay abajo y agregá tu primera cuenta.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.setup.houseBankAccounts.map((hb) => (
              <div
                key={hb.houseBankId}
                className="rounded-[12px] p-3.5 border border-[var(--studio-border)] bg-[var(--studio-surface)] space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-[13.5px] text-[var(--studio-ink)] truncate">
                      {hb.accountName}
                    </p>
                    <p className="text-[11.5px] text-[var(--studio-muted)] truncate">
                      {hb.bankName} · <span className="font-mono">{hb.iban ?? hb.accountNumber}</span>
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] text-[10.5px] font-semibold shrink-0">
                    {hb.currencyCode}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[12px] pt-1 border-t border-[var(--studio-border)]/70">
                  <span className="text-[var(--studio-muted)]">Último extracto</span>
                  <span className="tabular-nums font-bold text-[var(--studio-ink)]">
                    Gs. {fmtMod08Num(hb.lastStatementBalLc, 0)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[var(--studio-muted)]">
                  <span>Cuenta <span className="font-mono tabular-nums">{hb.glAccountCode}</span></span>
                  <span className="tabular-nums">Próx. cheque #{hb.nextCheckNum}</span>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <Link href="/erp/banking/incoming-payments" className={`${MOD08_BTN_SECONDARY} tabular-nums`}>
                    Cobros ({data.openReceivables.length})
                  </Link>
                  <Link href="/erp/banking/outgoing-payments" className={`${MOD08_BTN_SECONDARY} tabular-nums`}>
                    Pagos ({data.openPayables.length})
                  </Link>
                  <Link href="/erp/banking/statements" className={MOD08_BTN_SECONDARY}>
                    Conciliar
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Bancos y cuentas
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Entidades bancarias ({data.setup.banks.length} activas) y cuentas propias de la empresa.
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
  const [checkBankCode, setCheckBankCode] = useState<string>('ITAU-PY');
  const [checkDueDate, setCheckDueDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [checkIsEndorsable, setCheckIsEndorsable] = useState<boolean>(true);
  const [checkSum, setCheckSum] = useState<string>('0');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const qInv = sp.get('invoiceDocEntry');
    const qAmt = sp.get('amount');
    if (qInv && data.openReceivables.some((r) => String(r.docEntry) === qInv)) {
      setInvEntry(qInv);
      if (qAmt && Number(qAmt) > 0) setTransferSum(qAmt);
    }
  }, [data.openReceivables]);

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
                    bankCode: checkBankCode,
                    dueDate: checkDueDate || postingDate,
                    isEndorsable: checkIsEndorsable,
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
      setMsg(`Cobro ${res.docNumFormatted} contabilizado (Asiento #${res.journalEntryId ?? '-'}).`);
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
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Pagos recibidos</h2>
      </div>
      <Mod08Notice error={err} ok={msg} />
      <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Factura CxC Abierta</label>
          <select aria-label="Factura CxC abierta" className={MOD08_INPUT} value={invEntry} onChange={(e) => setInvEntry(e.target.value)}>
            <option value="">Cobro a cuenta / directo</option>
            {data.openReceivables.map((r) => (
              <option key={r.docEntry} value={r.docEntry}>
                Fact #{r.docNum} — {r.bpName} ({fmtMod08Num(r.openAmountLc, 0)})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Socio / Cliente ID (opcional)</label>
          <input aria-label="Socio o cliente ID" className={MOD08_INPUT} value={bpId} onChange={(e) => setBpId(e.target.value)} placeholder="Código o ID cliente" />
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Fecha Contabilización</label>
          <input aria-label="Fecha de contabilización" type="date" className={MOD08_INPUT} value={postingDate} onChange={(e) => setPostingDate(e.target.value)} />
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Efectivo / Transferencia</label>
          <div className="flex gap-1.5">
            <input aria-label="Monto en efectivo" className={MOD08_INPUT} value={cashSum} onChange={(e) => setCashSum(e.target.value)} placeholder="Efectivo" />
            <input aria-label="Monto por transferencia" className={MOD08_INPUT} value={transferSum} onChange={(e) => setTransferSum(e.target.value)} placeholder="Transf." />
          </div>
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Nro. Cheque Recibido</label>
          <input aria-label="Número de cheque recibido" className={MOD08_INPUT} value={checkNumber} onChange={(e) => setCheckNumber(e.target.value)} placeholder="Ej. 99412" />
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Banco Emisor</label>
          <select aria-label="Banco emisor del cheque" className={MOD08_INPUT} value={checkBankCode} onChange={(e) => setCheckBankCode(e.target.value)}>
            {PY_BANKS_CATALOG_2026.map((b) => (
              <option key={b.bankCode} value={b.bankCode}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Vencimiento Cheque</label>
          <input aria-label="Fecha de vencimiento del cheque" type="date" className={MOD08_INPUT} value={checkDueDate} onChange={(e) => setCheckDueDate(e.target.value)} />
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Monto Cheque</label>
          <input aria-label="Monto del cheque recibido" className={MOD08_INPUT} value={checkSum} onChange={(e) => setCheckSum(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-[12.5px] md:col-span-2">
          <input type="checkbox" checked={checkIsEndorsable} onChange={(e) => setCheckIsEndorsable(e.target.checked)} />
          <span>Cheque endosable (a la orden)</span>
        </label>
        <div className="md:col-span-2 flex items-end">
          <button type="submit" className={MOD08_BTN_PRIMARY}>
            <PlusCircle className="w-4 h-4" /> Registrar Cobro Real
          </button>
        </div>
      </form>
      <ErpResponsiveTable
        rows={data.payments.filter((p) => p.direction === 'INCOMING').slice(0, 10)}
        rowKey={(p) => p.docEntry}
        emptyText="Sin cobros registrados todavía."
        mobileTitle={(p) => p.docNumFormatted}
        mobileSubtitle={(p) => `${p.bpName ?? 'Cuenta Contable'} · ${p.postingDate}`}
        mobileBadge={(p) => (
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)]">
            {p.docStatus}
          </span>
        )}
        mobileActions={(p) =>
          p.docStatus === 'POSTED' ? (
            <button type="button" onClick={() => void cancelPmt(p.docEntry)} className={MOD08_BTN_SECONDARY}>
              <Ban className="w-3 h-3" /> Cancelar
            </button>
          ) : null
        }
        columns={[
          {
            key: 'doc',
            header: 'Documento',
            hideOnMobile: true,
            cellClassName: 'font-semibold',
            render: (p) => p.docNumFormatted,
          },
          {
            key: 'bp',
            header: 'Cliente / Cuenta',
            hideOnMobile: true,
            render: (p) => p.bpName ?? 'Cuenta Contable',
          },
          {
            key: 'date',
            header: 'Fecha',
            cellClassName: 'tabular-nums',
            render: (p) => p.postingDate,
          },
          {
            key: 'total',
            header: 'Total LC',
            align: 'right',
            cellClassName: 'tabular-nums font-semibold',
            render: (p) => fmtMod08Num(p.docTotalLc, 0),
          },
          {
            key: 'status',
            header: 'Estado',
            hideOnMobile: true,
            render: (p) => p.docStatus,
          },
          {
            key: 'actions',
            header: 'Acciones',
            align: 'right',
            hideOnMobile: true,
            render: (p) =>
              p.docStatus === 'POSTED' ? (
                <button type="button" onClick={() => void cancelPmt(p.docEntry)} className={MOD08_BTN_SECONDARY}>
                  <Ban className="w-3 h-3" /> Cancelar
                </button>
              ) : null,
          },
        ]}
      />
    </section>
  );
}

function Mod08DepositsView({ data, reload }: { data: Mod08OverviewPayload; reload: () => Promise<void> }) {
  const [depositType, setDepositType] = useState<'CHECKS' | 'POSTDATED_CHECKS' | 'CREDIT_VOUCHERS' | 'CASH'>('CHECKS');
  const [houseBankId, setHouseBankId] = useState<number>(data.setup.houseBankAccounts[0]?.houseBankId ?? 1);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [commPct, setCommPct] = useState<string>('3.5');
  const [cashAmountDoc, setCashAmountDoc] = useState<string>('100000');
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
          ...(depositType === 'CHECKS' || depositType === 'POSTDATED_CHECKS' ? { checkKeys: selectedIds } : {}),
          ...(depositType === 'CREDIT_VOUCHERS' ? { voucherIds: selectedIds, commissionPct: commPct } : {}),
          ...(depositType === 'CASH' ? { cashAmountDoc } : {}),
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
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Tipo Depósito</label>
            <select
              aria-label="Tipo de depósito"
              className={MOD08_INPUT}
              value={depositType}
              onChange={(e) => {
                setDepositType(e.target.value as 'CHECKS' | 'POSTDATED_CHECKS' | 'CREDIT_VOUCHERS' | 'CASH');
                setSelectedIds([]);
              }}
            >
              <option value="CHECKS">Cheques en Cartera</option>
              <option value="POSTDATED_CHECKS">Cheques Diferidos (Custodia 1.1.01.006)</option>
              <option value="CREDIT_VOUCHERS">Vouchers de Tarjeta de Crédito</option>
              <option value="CASH">Efectivo de Caja a Banco</option>
            </select>
          </div>
          <div>
            <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Cuenta Bancaria Destino</label>
            <select aria-label="Cuenta bancaria destino" className={MOD08_INPUT} value={houseBankId} onChange={(e) => setHouseBankId(Number(e.target.value))}>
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
              <input aria-label="Porcentaje de comisión" className={MOD08_INPUT} value={commPct} onChange={(e) => setCommPct(e.target.value)} />
            </div>
          )}
          {depositType === 'CASH' && (
            <div>
              <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Monto Efectivo a Depositar</label>
              <input
                aria-label="Monto de efectivo a depositar"
                type="number"
                min="1"
                step="any"
                className={MOD08_INPUT}
                value={cashAmountDoc}
                onChange={(e) => setCashAmountDoc(e.target.value)}
              />
            </div>
          )}
          <button type="button" onClick={() => void executeDeposit()} className={MOD08_BTN_PRIMARY}>
            Ejecutar Depósito
          </button>
        </div>

        {(depositType === 'CHECKS' || depositType === 'POSTDATED_CHECKS') && (
          <div className="space-y-1.5">
            <div className="text-[12.5px] font-semibold text-[var(--studio-ink)]">
              {depositType === 'POSTDATED_CHECKS'
                ? 'Cheques Diferidos en Cartera (Custodia Bancaria)'
                : 'Cheques en Cartera Listos para Depósito'}
            </div>
            {data.receivedChecks
              .filter((c) => c.status === 'IN_HAND')
              .map((c) => (
                <label key={c.checkKey} className="flex items-center gap-2 text-[12.5px] p-2 rounded border border-[var(--studio-border)]">
                  <input type="checkbox" checked={selectedIds.includes(c.checkKey)} onChange={() => toggleId(c.checkKey)} />
                  <span className="font-semibold">Cheque #{c.checkNumber}</span>
                  <span className="tabular-nums">Vence {c.dueDate}</span>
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
        <div className="overflow-x-auto">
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
    </div>
  );
}

function Mod08OutgoingView({ data, reload }: { data: Mod08OverviewPayload; reload: () => Promise<void> }) {
  const [bpId, setBpId] = useState<string>('');
  const [invEntry, setInvEntry] = useState<string>('');
  const [payMode, setPayMode] = useState<'TRANSFER' | 'CHECK' | 'ENDORSE'>('TRANSFER');
  const [houseBankId, setHouseBankId] = useState<number>(data.setup.houseBankAccounts[0]?.houseBankId ?? 1);
  const [issuedCheckDueDate, setIssuedCheckDueDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState<string>('100000');
  const [endorsedKey, setEndorsedKey] = useState<string>('');
  const [applyWht, setApplyWht] = useState<boolean>(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const qInv = sp.get('invoiceDocEntry');
    const qAmt = sp.get('amount');
    if (qInv && data.openPayables.some((p) => String(p.docEntry) === qInv)) {
      setInvEntry(qInv);
      if (qAmt && Number(qAmt) > 0) setAmount(qAmt);
    }
  }, [data.openPayables]);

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
                  { houseBankId, dueDate: issuedCheckDueDate || today, checkSumDoc: amount },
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
          <select aria-label="Factura CxP" className={MOD08_INPUT} value={invEntry} onChange={(e) => setInvEntry(e.target.value)}>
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
          <input aria-label="Proveedor ID" className={MOD08_INPUT} value={bpId} onChange={(e) => setBpId(e.target.value)} />
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Medio de Pago</label>
          <select aria-label="Medio de pago" className={MOD08_INPUT} value={payMode} onChange={(e) => setPayMode(e.target.value as 'TRANSFER' | 'CHECK' | 'ENDORSE')}>
            <option value="TRANSFER">Transferencia Bancaria</option>
            <option value="CHECK">Cheque Propio</option>
            <option value="ENDORSE">Endoso Cheque en Cartera</option>
          </select>
        </div>
        <div>
          <label className="block text-[12px] text-[var(--studio-muted)] mb-1">
            {payMode === 'ENDORSE' ? 'Cheque a Endosar' : 'Monto'}
          </label>
          {payMode === 'ENDORSE' ? (
            <select aria-label="Cheque en cartera a endosar" className={MOD08_INPUT} value={endorsedKey} onChange={(e) => setEndorsedKey(e.target.value)}>
              <option value="">Seleccionar cheque en cartera</option>
              {data.receivedChecks
                .filter((c) => c.status === 'IN_HAND')
                .map((c) => (
                  <option key={c.checkKey} value={c.checkKey}>
                    #{c.checkNumber} ({fmtMod08Num(c.checkSumLc, 0)})
                  </option>
                ))}
            </select>
          ) : (
            <input aria-label="Monto del pago" className={MOD08_INPUT} value={amount} onChange={(e) => setAmount(e.target.value)} />
          )}
        </div>
        {payMode === 'CHECK' && (
          <>
            <div>
              <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Cuenta Chequera</label>
              <select aria-label="Cuenta chequera" className={MOD08_INPUT} value={houseBankId} onChange={(e) => setHouseBankId(Number(e.target.value))}>
                {data.setup.houseBankAccounts.map((h) => (
                  <option key={h.houseBankId} value={h.houseBankId}>
                    {h.accountName} (Próx #{h.nextCheckNum})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] text-[var(--studio-muted)] mb-1">Fecha Vencimiento Cheque</label>
              <input
                aria-label="Fecha de vencimiento del cheque emitido"
                type="date"
                className={MOD08_INPUT}
                value={issuedCheckDueDate}
                onChange={(e) => setIssuedCheckDueDate(e.target.value)}
              />
            </div>
          </>
        )}
        <label className="flex items-center gap-2 text-[12.5px] md:col-span-2">
          <input type="checkbox" checked={applyWht} onChange={(e) => setApplyWht(e.target.checked)} />
          <span>Aplicar retención WHT automática en pago si el proveedor es agente retenido</span>
        </label>
        <div className="flex items-end">
          <button type="submit" className={MOD08_BTN_PRIMARY}>
            <PlusCircle className="w-4 h-4" /> Emitir Pago
          </button>
        </div>
      </form>

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <h3 className="text-[14px] font-bold text-[var(--studio-ink)] mb-2">Pagos Efectuados Recientes</h3>
        <div className="overflow-x-auto">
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
                    <td className="py-2 pr-3 font-semibold tabular-nums">{p.docNumFormatted}</td>
                    <td className="py-2 pr-3">{p.bpName ?? 'Cuenta Contable'}</td>
                    <td className="py-2 pr-3 tabular-nums">{p.postingDate}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod08Num(p.whtTotalLc, 0)}</td>
                    <td className="py-2 text-right tabular-nums font-bold">{fmtMod08Num(p.docTotalLc, 0)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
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
      <ErpModuleHeader
        title={resolved.submodule?.label ?? resolved.module.label}
        subtitle="Cobros, pagos, depósitos, cheques y conciliación bancaria."
      >
        <Mod08SubNav pathname={clean} />
      </ErpModuleHeader>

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
