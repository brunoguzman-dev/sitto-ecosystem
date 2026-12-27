'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  BarChart3,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  FileSpreadsheet,
  GitCompare,
  Landmark,
  Receipt,
  Wand2,
} from 'lucide-react';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import type {
  BnkBankStatementDto,
  BnkDepositDto,
  BnkHouseBankAccountDto,
  BnkIssuedCheckDto,
  BnkPaymentDto,
  BnkPaymentWizardRunDto,
  BnkReceivedCheckDto,
} from '@/modules/banking/mod08-shared';

export interface Mod08OverviewPayload {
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

export const MOD08_BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
export const MOD08_BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50';
export const MOD08_INPUT =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

export async function mod08FetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  return sittoErpFetch<T>(url, init);
}

export function fmtMod08Num(val: string | number | null | undefined, dec = 2): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', {
    maximumFractionDigits: dec,
    minimumFractionDigits: 0,
  });
}

export function Mod08Notice({
  error,
  ok,
}: {
  error: string | null;
  ok: string | null;
}) {
  if (!error && !ok) return null;
  return (
    <div
      role="status"
      className={`rounded-[12px] px-4 py-2.5 text-[13px] font-medium flex items-center gap-2 border ${
        error
          ? 'bg-[#FEF3F2] dark:bg-rose-950/50 border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-rose-200'
          : 'bg-[#ECF4CE] dark:bg-[#B4D927]/15 border-[#C5DE7A] dark:border-[#6E8B14]/45 text-[#243016] dark:text-[#CBE766]'
      }`}
    >
      {error ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
      <span>{error ?? ok}</span>
    </div>
  );
}

const MOD08_TABS: Array<{
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { href: '/erp/banking', label: 'Tesorería y Diarios', icon: Landmark },
  { href: '/erp/banking/incoming-payments', label: 'Cobros', icon: ArrowDownLeft },
  { href: '/erp/banking/deposits', label: 'Depósitos', icon: Banknote },
  { href: '/erp/banking/outgoing-payments', label: 'Pagos a Proveedores', icon: ArrowUpRight },
  { href: '/erp/banking/checks', label: 'Cheques', icon: FileCheck2 },
  { href: '/erp/banking/credit-vouchers', label: 'Vouchers Tarjeta', icon: CreditCard },
  { href: '/erp/banking/payment-wizard', label: 'Lote SIPAP / SPI', icon: Wand2 },
  { href: '/erp/banking/statements', label: 'Extractos Bancarios', icon: FileSpreadsheet },
  { href: '/erp/banking/external-reconciliations', label: 'Conciliación', icon: GitCompare },
  { href: '/erp/banking/bills-of-exchange', label: 'Letras de Cambio', icon: Receipt },
  { href: '/erp/banking/reports', label: 'Flujo de Caja / NIC 7', icon: BarChart3 },
];

export function Mod08SubNav({ pathname }: { pathname: string }) {
  const clean = pathname.replace(/\/+$/, '');
  return (
    <nav
      aria-label="Subnavegación de Bancos"
      className="flex flex-wrap gap-1.5 pb-3 border-b border-[var(--studio-border)]"
    >
      {MOD08_TABS.map((t) => {
        const active = clean === t.href;
        const Icon = t.icon;
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[12px] font-semibold transition-colors border ${
              active
                ? 'studio-pill-active border font-bold'
                : 'bg-[var(--studio-surface)] text-[var(--studio-body)] hover:text-[var(--studio-ink)] border-[var(--studio-border)] hover:border-[#6E8B14]'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
