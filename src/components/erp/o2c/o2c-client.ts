'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  JournalPreviewData,
  MarketingDocumentLineView,
  MarketingDocumentRelationView,
} from '@/components/erp/core';

export type O2cStage = 'QUOTATION' | 'ORDER' | 'DELIVERY' | 'INVOICE' | 'PAID';

export interface O2cCustomer {
  bpId: number;
  bpCode: string;
  bpName: string;
  docType: 'RUC' | 'CI';
  taxId: string;
  currencyCode: string;
  controlAcctCode: string;
  balanceLc: string;
  balanceSc: string;
}

export interface O2cItem {
  itemId: number;
  itemCode: string;
  name: string;
  unitMeasure: string;
  unitPricePyg: string;
  unitPriceUsd: string;
  qtyOnHand: string;
  qtyCommitted: string;
  qtyAvailable: string;
  avgCostPyg: string;
  taxRatePct: 10 | 5 | 0;
  revenueAccountCode: string;
  taxCode: string;
  dim1Code: string | null;
}

export interface O2cLine {
  itemCode: string;
  itemName: string;
  unitMeasure: string;
  quantity: string;
  unitPriceFc: string;
  unitPriceLc: string;
  avgCostPyg: string;
  taxRatePct: 10 | 5 | 0;
  lineSubtotalFc: string;
  lineTaxFc: string;
  lineTotalFc: string;
  lineSubtotalLc: string;
  lineTaxLc: string;
  lineTotalLc: string;
  cogsTotalLc: string;
  revenueAccountCode: string;
  dim1Code: string | null;
}

export interface O2cFlow {
  flowId: number;
  flowCode: string;
  bpId: number;
  bpCode: string;
  bpName: string;
  bpDocType: 'RUC' | 'CI';
  bpTaxId: string;
  currencyCode: 'PYG' | 'USD';
  exchangeRate: string;
  currentStage: O2cStage;
  quotationNumber: string | null;
  quotationDate: string | null;
  orderNumber: string | null;
  orderDate: string | null;
  deliveryNumber: string | null;
  deliveryDate: string | null;
  deliveryJeTransId: number | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  invoiceId: number | null;
  invoiceJeTransId: number | null;
  timbradoNumber: string | null;
  cdc44: string | null;
  qrPayload: string | null;
  fiscalMode: string;
  fiscalStatus: string;
  paymentNumber: string | null;
  paymentDate: string | null;
  paymentMethod: string | null;
  paymentAccountCode: string | null;
  paymentJeTransId: number | null;
  paidAmountLc: string;
  paidAmountFc: string;
  gravado10Lc: string;
  iva10Lc: string;
  gravado5Lc: string;
  iva5Lc: string;
  exentoLc: string;
  totalLc: string;
  totalFc: string;
  totalSc: string;
  cogsTotalLc: string;
  lines: O2cLine[];
  remarks: string | null;
}

export interface O2cState {
  company: {
    companyId: number;
    companyCode: string;
    legalName: string;
    taxId: string;
    timbradoNumber: string;
    localCurrency: string;
    systemCurrency: string;
    defaultUsdRate: string;
    fiscalMode: string;
  };
  customers: O2cCustomer[];
  items: O2cItem[];
  flows: O2cFlow[];
  counts: {
    accounts: number;
    journalEntries: number;
    invoicesPosted: number;
    flowsCount: number;
  };
}

export interface O2cJournalSimulationResponse {
  step: 'DELIVERY' | 'INVOICE' | 'PAID';
  title: string;
  postingDate: string;
  dueDate: string;
  memo: string;
  isBalanced: boolean;
  totalDebitLc: string;
  totalCreditLc: string;
  totalDebitSc: string;
  totalCreditSc: string;
  lines: Array<{
    lineId: number;
    accountCode: string;
    accountName: string;
    bpCode?: string;
    debitLc: string;
    creditLc: string;
    debitSc: string;
    creditSc: string;
    fcCurrency?: string;
    debitFc?: string;
    creditFc?: string;
    memo: string;
  }>;
}

export const INITIAL_O2C_SSR_STATE: O2cState = {
  company: {
    companyId: 1,
    companyCode: 'GRUPO-IND-SUR-PY',
    legalName: 'Grupo Industrial Sur S.A.',
    taxId: '80091234-9',
    timbradoNumber: '16842519',
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    defaultUsdRate: '7550.00',
    fiscalMode: 'DEMO_SIMULATED',
  },
  customers: [
    {
      bpId: 1,
      bpCode: 'C-SUR-01',
      bpName: 'Agroindustrial Chaco S.A.',
      docType: 'RUC',
      taxId: '80045112-0',
      currencyCode: 'MULTI',
      controlAcctCode: '1.1.02.001',
      balanceLc: '0',
      balanceSc: '0.00',
    },
    {
      bpId: 2,
      bpCode: 'C-SUR-02',
      bpName: 'Constructora Del Este S.R.L.',
      docType: 'RUC',
      taxId: '80078341-7',
      currencyCode: 'MULTI',
      controlAcctCode: '1.1.02.001',
      balanceLc: '23300056',
      balanceSc: '3086.10',
    },
    {
      bpId: 3,
      bpCode: 'C-SUR-03',
      bpName: 'Frigorífico Guaraní S.A.',
      docType: 'RUC',
      taxId: '80061908-0',
      currencyCode: 'MULTI',
      controlAcctCode: '1.1.02.001',
      balanceLc: '0',
      balanceSc: '0.00',
    },
    {
      bpId: 4,
      bpCode: 'C-SUR-04',
      bpName: 'Carlos Benítez (Consumidor Final)',
      docType: 'CI',
      taxId: '4521890',
      currencyCode: 'MULTI',
      controlAcctCode: '1.1.02.001',
      balanceLc: '0',
      balanceSc: '0.00',
    },
  ],
  items: [
    {
      itemId: 1,
      itemCode: 'IND-001',
      name: 'Tablero Eléctrico Trifásico IP65 400A',
      unitMeasure: 'UN',
      unitPricePyg: '12500000',
      unitPriceUsd: '1655.63',
      qtyOnHand: '23',
      qtyCommitted: '0',
      qtyAvailable: '23',
      avgCostPyg: '8200000',
      taxRatePct: 10,
      revenueAccountCode: '4.1.01.001',
      taxCode: 'IVA10',
      dim1Code: 'PROD',
    },
    {
      itemId: 2,
      itemCode: 'IND-002',
      name: 'Bomba Centrífuga Industrial 15HP Inox',
      unitMeasure: 'UN',
      unitPricePyg: '18000000',
      unitPriceUsd: '2384.11',
      qtyOnHand: '17',
      qtyCommitted: '0',
      qtyAvailable: '17',
      avgCostPyg: '11900000',
      taxRatePct: 10,
      revenueAccountCode: '4.1.01.001',
      taxCode: 'IVA10',
      dim1Code: 'COM',
    },
    {
      itemId: 3,
      itemCode: 'IND-003',
      name: 'Insumo Agroindustrial Fertilizante Base Mineral',
      unitMeasure: 'TON',
      unitPricePyg: '4200000',
      unitPriceUsd: '556.29',
      qtyOnHand: '38',
      qtyCommitted: '0',
      qtyAvailable: '38',
      avgCostPyg: '2950000',
      taxRatePct: 5,
      revenueAccountCode: '4.1.01.001',
      taxCode: 'IVA5',
      dim1Code: 'PROD',
    },
    {
      itemId: 4,
      itemCode: 'IND-004',
      name: 'Kit Técnico Capacitación Zona Franca (Exento)',
      unitMeasure: 'KIT',
      unitPricePyg: '3500000',
      unitPriceUsd: '463.58',
      qtyOnHand: '29',
      qtyCommitted: '0',
      qtyAvailable: '29',
      avgCostPyg: '1800000',
      taxRatePct: 0,
      revenueAccountCode: '4.1.02.001',
      taxCode: 'EXENTO',
      dim1Code: 'ADM',
    },
  ],
  flows: [
    {
      flowId: 2,
      flowCode: 'O2C-2026-0002',
      bpId: 2,
      bpCode: 'C-SUR-02',
      bpName: 'Constructora Del Este S.R.L.',
      bpDocType: 'RUC',
      bpTaxId: '80078341-7',
      currencyCode: 'USD',
      exchangeRate: '7550.00',
      currentStage: 'INVOICE',
      quotationNumber: 'OF-1002',
      quotationDate: '2026-11-18',
      orderNumber: 'PED-0002',
      orderDate: '2026-11-18',
      deliveryNumber: 'REM-0002',
      deliveryDate: '2026-11-18',
      deliveryJeTransId: 5,
      invoiceNumber: '001-001-0004626',
      invoiceDate: '2026-11-19',
      invoiceId: 2,
      invoiceJeTransId: 6,
      timbradoNumber: '16842519',
      cdc44: '01800912349001001000462622026111910000000000',
      qrPayload: null,
      fiscalMode: 'DEMO_SIMULATED',
      fiscalStatus: 'APPROVED_DEMO_SIMULATED',
      paymentNumber: null,
      paymentDate: null,
      paymentMethod: null,
      paymentAccountCode: null,
      paymentJeTransId: null,
      paidAmountLc: '0',
      paidAmountFc: '0.00',
      gravado10Lc: '18000031',
      iva10Lc: '1799996',
      gravado5Lc: '0',
      iva5Lc: '0',
      exentoLc: '3500029',
      totalLc: '23300056',
      totalFc: '3086.10',
      totalSc: '3086.10',
      cogsTotalLc: '13700000',
      lines: [
        {
          itemCode: 'IND-002',
          itemName: 'Bomba Centrífuga Industrial 15HP Inox',
          unitMeasure: 'UN',
          quantity: '1',
          unitPriceFc: '2384.11',
          unitPriceLc: '18000031',
          avgCostPyg: '11900000',
          taxRatePct: 10,
          lineSubtotalFc: '2384.11',
          lineTaxFc: '238.41',
          lineTotalFc: '2622.52',
          lineSubtotalLc: '18000031',
          lineTaxLc: '1799996',
          lineTotalLc: '19800027',
          cogsTotalLc: '11900000',
          revenueAccountCode: '4.1.01.001',
          dim1Code: 'COM',
        },
        {
          itemCode: 'IND-004',
          itemName: 'Kit Técnico Capacitación Zona Franca (Exento)',
          unitMeasure: 'KIT',
          quantity: '1',
          unitPriceFc: '463.58',
          unitPriceLc: '3500029',
          avgCostPyg: '1800000',
          taxRatePct: 0,
          lineSubtotalFc: '463.58',
          lineTaxFc: '0.00',
          lineTotalFc: '463.58',
          lineSubtotalLc: '3500029',
          lineTaxLc: '0',
          lineTotalLc: '3500029',
          cogsTotalLc: '1800000',
          revenueAccountCode: '4.1.02.001',
          dim1Code: 'ADM',
        },
      ],
      remarks: 'Contrato Constructora Del Este USD (IVA 10% + Exento)',
    },
    {
      flowId: 3,
      flowCode: 'O2C-2026-0003',
      bpId: 3,
      bpCode: 'C-SUR-03',
      bpName: 'Frigorífico Guaraní S.A.',
      bpDocType: 'RUC',
      bpTaxId: '80061908-0',
      currencyCode: 'PYG',
      exchangeRate: '7550.00',
      currentStage: 'QUOTATION',
      quotationNumber: 'OF-1003',
      quotationDate: '2026-11-20',
      orderNumber: null,
      orderDate: null,
      deliveryNumber: null,
      deliveryDate: null,
      deliveryJeTransId: null,
      invoiceNumber: null,
      invoiceDate: null,
      invoiceId: null,
      invoiceJeTransId: null,
      timbradoNumber: null,
      cdc44: null,
      qrPayload: null,
      fiscalMode: 'DEMO_SIMULATED',
      fiscalStatus: 'PENDING',
      paymentNumber: null,
      paymentDate: null,
      paymentMethod: null,
      paymentAccountCode: null,
      paymentJeTransId: null,
      paidAmountLc: '0',
      paidAmountFc: '0',
      gravado10Lc: '12500000',
      iva10Lc: '1250000',
      gravado5Lc: '0',
      iva5Lc: '0',
      exentoLc: '0',
      totalLc: '13750000',
      totalFc: '13750000',
      totalSc: '1821.19',
      cogsTotalLc: '8200000',
      lines: [
        {
          itemCode: 'IND-001',
          itemName: 'Tablero Eléctrico Trifásico IP65 400A',
          unitMeasure: 'UN',
          quantity: '1',
          unitPriceFc: '12500000',
          unitPriceLc: '12500000',
          avgCostPyg: '8200000',
          taxRatePct: 10,
          lineSubtotalFc: '12500000',
          lineTaxFc: '1250000',
          lineTotalFc: '13750000',
          lineSubtotalLc: '12500000',
          lineTaxLc: '1250000',
          lineTotalLc: '13750000',
          cogsTotalLc: '8200000',
          revenueAccountCode: '4.1.01.001',
          dim1Code: 'PROD',
        },
      ],
      remarks: 'Oferta comercial industrial activa — Frigorífico Guaraní S.A.',
    },
  ],
  counts: {
    accounts: 24,
    journalEntries: 6,
    invoicesPosted: 2,
    flowsCount: 3,
  },
};

export function formatMoney(val: string | number, cur: string = 'PYG'): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val);
  if (cur === 'PYG') {
    return `${Math.round(num).toLocaleString('es-PY')} PYG`;
  }
  return `${num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${cur}`;
}

export function mapLinesToDocumentView(
  lines: O2cLine[],
  currencyCode: 'PYG' | 'USD'
): MarketingDocumentLineView[] {
  return lines.map((line, idx) => ({
    lineNum: idx,
    itemCode: line.itemCode,
    description: line.itemName,
    quantity: line.quantity,
    uomCode: line.unitMeasure,
    warehouseCode: 'ALM-01',
    unitPrice: formatMoney(
      currencyCode === 'USD' ? line.unitPriceFc : line.unitPriceLc,
      currencyCode
    ),
    discountPct: '0.00',
    taxCode:
      line.taxRatePct === 0
        ? 'EXENTO'
        : line.taxRatePct === 5
        ? 'IVA5'
        : 'IVA10',
    lineTotalDoc: formatMoney(
      currencyCode === 'USD' ? line.lineTotalFc : line.lineTotalLc,
      currencyCode
    ),
    dimensionsSummary: line.dim1Code ? `Dim1:${line.dim1Code}` : undefined,
  }));
}

export function buildDocumentRelations(flow: O2cFlow | null): MarketingDocumentRelationView[] {
  if (!flow) return [];
  const rels: MarketingDocumentRelationView[] = [];
  if (flow.quotationNumber && flow.orderNumber) {
    rels.push({
      relationType: 'COPY',
      baseLabel: `Oferta ${flow.quotationNumber}`,
      targetLabel: `Pedido ${flow.orderNumber}`,
    });
  }
  if (flow.orderNumber && flow.deliveryNumber) {
    rels.push({
      relationType: 'COPY',
      baseLabel: `Pedido ${flow.orderNumber}`,
      targetLabel: `Entrega ${flow.deliveryNumber}`,
    });
  }
  if (flow.deliveryNumber && flow.invoiceNumber) {
    rels.push({
      relationType: 'COPY',
      baseLabel: `Entrega ${flow.deliveryNumber}`,
      targetLabel: `Factura ${flow.invoiceNumber}`,
    });
  }
  if (flow.invoiceNumber && flow.paymentNumber) {
    rels.push({
      relationType: 'PAYMENT',
      baseLabel: `Factura ${flow.invoiceNumber}`,
      targetLabel: `Cobro ${flow.paymentNumber}`,
    });
  }
  return rels;
}

export function mapSimulationToPreviewData(
  sim: O2cJournalSimulationResponse
): JournalPreviewData {
  return {
    postingDateIso: sim.postingDate,
    dueDateIso: sim.dueDate,
    taxDateIso: sim.postingDate,
    memo: sim.memo,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    totalDebitLc: formatMoney(sim.totalDebitLc, 'PYG'),
    totalCreditLc: formatMoney(sim.totalCreditLc, 'PYG'),
    totalDebitSc: formatMoney(sim.totalDebitSc, 'USD'),
    totalCreditSc: formatMoney(sim.totalCreditSc, 'USD'),
    lines: sim.lines.map((l) => ({
      lineId: l.lineId,
      accountCode: l.accountCode,
      accountName: l.accountName,
      bpCode: l.bpCode,
      debitLc: formatMoney(l.debitLc, 'PYG'),
      creditLc: formatMoney(l.creditLc, 'PYG'),
      debitSc: formatMoney(l.debitSc, 'USD'),
      creditSc: formatMoney(l.creditSc, 'USD'),
      fcCurrency: l.fcCurrency,
      debitFc: l.debitFc,
      creditFc: l.creditFc,
      memo: l.memo,
    })),
  };
}

export function documentDownloadUrl(
  flowId: number,
  type: 'QUOTATION' | 'ORDER' | 'DELIVERY' | 'KUDE' | 'XML' | 'RECEIPT'
): string {
  return `/api/v1/finance/demo-o2c/document?flowId=${flowId}&type=${type}`;
}

export function triggerFileDownload(url: string): void {
  if (typeof window === 'undefined') return;
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', '');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function useO2cWorkspaceData() {
  const [state, setState] = useState<O2cState>(INITIAL_O2C_SSR_STATE);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/finance/demo-o2c', { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as Partial<O2cState> & {
        ok?: boolean;
        detail?: string;
        error?: string;
      };
      if (res.ok && data.company) {
        setState({
          company: data.company,
          customers: data.customers ?? [],
          items: data.items ?? [],
          flows: data.flows ?? [],
          counts: data.counts ?? INITIAL_O2C_SSR_STATE.counts,
        });
      } else if (!res.ok) {
        setErrorMsg(data.detail || data.error || 'No se pudo cargar el estado operativo.');
      }
    } catch {
      setErrorMsg('Error de conexión al consultar PostgreSQL.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const executeAction = useCallback(
    async (
      payload: Record<string, unknown>,
      successText?: string
    ): Promise<{ ok: boolean; flow?: O2cFlow; data?: Record<string, unknown> }> => {
      setSubmitting(true);
      setErrorMsg(null);
      if (successText) setStatusMsg(null);
      try {
        const res = await fetch('/api/v1/finance/demo-o2c', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = (await res.json().catch(() => ({}))) as Partial<O2cState> & {
          ok?: boolean;
          flow?: O2cFlow;
          detail?: string;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          setErrorMsg(data.detail || data.error || 'No se pudo procesar la operación.');
          return { ok: false };
        }
        if (data.company) {
          setState({
            company: data.company,
            customers: data.customers ?? [],
            items: data.items ?? [],
            flows: data.flows ?? [],
            counts: data.counts ?? INITIAL_O2C_SSR_STATE.counts,
          });
        }
        if (successText) setStatusMsg(successText);
        return { ok: true, flow: data.flow, data: data as Record<string, unknown> };
      } catch {
        setErrorMsg('Error de red al comunicarse con el servidor ERP.');
        return { ok: false };
      } finally {
        setSubmitting(false);
      }
    },
    []
  );

  const simulateJournal = useCallback(
    async (
      flowId: number,
      step: 'DELIVERY' | 'INVOICE' | 'PAID',
      extra?: { date?: string; paymentMethod?: string }
    ): Promise<JournalPreviewData | null> => {
      setErrorMsg(null);
      try {
        const res = await fetch('/api/v1/finance/demo-o2c', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'SIMULATE_JOURNAL',
            flowId,
            step,
            ...(extra ?? {}),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          simulation?: O2cJournalSimulationResponse;
          detail?: string;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.simulation) {
          setErrorMsg(data.detail || data.error || 'No se pudo simular el asiento contable.');
          return null;
        }
        return mapSimulationToPreviewData(data.simulation);
      } catch {
        setErrorMsg('Error de red al simular el asiento.');
        return null;
      }
    },
    []
  );

  return {
    state,
    loading,
    submitting,
    errorMsg,
    statusMsg,
    setErrorMsg,
    setStatusMsg,
    loadState,
    executeAction,
    simulateJournal,
  };
}
