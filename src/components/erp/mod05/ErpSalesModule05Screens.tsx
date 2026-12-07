'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Play, PlusCircle, RefreshCw, Wand2 } from 'lucide-react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import {
  ErpSalesDeliveryScreen,
  ErpSalesInvoiceScreen,
  ErpSalesOrderScreen,
  ErpSalesQuotationScreen,
  ErpSalesReportsScreen,
} from '@/components/erp/o2c';
import {
  Mod05DebitMemosView,
  Mod05OfficialReceiptsView,
  Mod05PosTerminalAndZCloseView,
} from './Mod05ParaguaySalesViews';
import type {
  DocGenerationRunDto,
  SalesDocHeaderSummaryDto,
} from '@/modules/sales/mod05-shared';
import {
  fmtMod05Num,
  MOD05_BTN_PRIMARY,
  MOD05_BTN_SECONDARY,
  MOD05_INPUT,
  mod05FetchJson,
  Mod05Notice,
  Mod05SubNav,
} from './mod05-client';

interface OverviewPayload {
  counts: {
    quotations: number;
    orders: number;
    deliveries: number;
    invoices: number;
    downPayments: number;
    creditMemos: number;
    drafts: number;
    recurring: number;
  };
  quotations: SalesDocHeaderSummaryDto[];
  orders: SalesDocHeaderSummaryDto[];
  deliveries: SalesDocHeaderSummaryDto[];
  invoices: SalesDocHeaderSummaryDto[];
}

function SalesOverviewHub() {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const r = await mod05FetchJson<OverviewPayload>('/api/v1/sales/overview');
      setData(r);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando tablero de Ventas');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = data?.counts;
  return (
    <div className="space-y-4">
      <Mod05Notice error={err} ok={null} />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Ofertas (23)</div>
          <div className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">{counts?.quotations ?? 0}</div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Pedidos (17)</div>
          <div className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">{counts?.orders ?? 0}</div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Entregas (15)</div>
          <div className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">{counts?.deliveries ?? 0}</div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Facturas (13)</div>
          <div className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">{counts?.invoices ?? 0}</div>
        </div>
      </div>

      <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Operaciones Rápidas Order-to-Cash (PostgreSQL Real)
          </h2>
          <button type="button" onClick={() => void load()} className={MOD05_BTN_SECONDARY}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualizar</span>
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/erp/sales/invoices-with-payment" className={MOD05_BTN_PRIMARY}>
            Factura + Pago Mostrador
          </Link>
          <Link href="/erp/sales/receipts" className={MOD05_BTN_SECONDARY}>
            Cobranzas y Recibos
          </Link>
          <Link href="/erp/sales/debit-memos" className={MOD05_BTN_SECONDARY}>
            Notas de Débito (NDE)
          </Link>
          <Link href="/erp/sales/reserve-invoices" className={MOD05_BTN_SECONDARY}>
            Factura de Reserva (13R)
          </Link>
          <Link href="/erp/sales/doc-generation-wizard" className={MOD05_BTN_SECONDARY}>
            Asistente Masivo Docs
          </Link>
          <Link href="/erp/sales/credit-memos" className={MOD05_BTN_SECONDARY}>
            Notas de Crédito (14)
          </Link>
        </div>
      </div>
    </div>
  );
}

function GenericSalesDocScreen({
  title,
  subtitle,
  endpoint,
  defaultPayloadMode,
}: {
  title: string;
  subtitle: string;
  endpoint: string;
  defaultPayloadMode:
    | 'RETURN_REQUEST'
    | 'RETURN'
    | 'DP_REQUEST'
    | 'DP_INVOICE'
    | 'RESERVE_INVOICE'
    | 'CREDIT_MEMO';
}) {
  const [items, setItems] = useState<SalesDocHeaderSummaryDto[]>([]);
  const [bpCode, setBpCode] = useState('C-IND-SUR');
  const [itemCode, setItemCode] = useState('ART-1001');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('3500000');
  const [withoutQty, setWithoutQty] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const r = await mod05FetchJson<{ items: SalesDocHeaderSummaryDto[] }>(endpoint);
      setItems(r.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando documentos');
    }
  }, [endpoint]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      const today = new Date().toISOString().slice(0, 10);
      const payload: Record<string, unknown> = {
        bpCode,
        postingDate: today,
        lines: [
          {
            itemCode,
            quantity,
            unitPrice,
            withoutQtyPosting: withoutQty,
          },
        ],
      };
      if (defaultPayloadMode === 'DP_REQUEST') payload.dpType = 'REQUEST';
      if (defaultPayloadMode === 'DP_INVOICE') payload.dpType = 'INVOICE';
      if (defaultPayloadMode === 'RESERVE_INVOICE') payload.isReserveInvoice = true;

      const res = await mod05FetchJson<{ item: SalesDocHeaderSummaryDto }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setOk(`Documento #${res.item.docNum} registrado con estado ${res.item.docStatus}.`);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error creando documento');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div>
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">{title}</h2>
        <p className="text-[12px] text-[var(--studio-muted)]">{subtitle}</p>
      </div>
      <Mod05Notice error={err} ok={ok} />

      <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Cliente</label>
          <input className={MOD05_INPUT} value={bpCode} onChange={(e) => setBpCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Artículo</label>
          <input className={MOD05_INPUT} value={itemCode} onChange={(e) => setItemCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Cantidad</label>
          <input className={MOD05_INPUT} value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Precio Unit.</label>
          <input className={MOD05_INPUT} value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} required />
        </div>
        <div className="flex items-center gap-2">
          {defaultPayloadMode === 'CREDIT_MEMO' && (
            <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--studio-ink)]">
              <input
                type="checkbox"
                checked={withoutQty}
                onChange={(e) => setWithoutQty(e.target.checked)}
              />
              <span>Sin Stock</span>
            </label>
          )}
          <button type="submit" className={MOD05_BTN_PRIMARY}>
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Contabilizar</span>
          </button>
        </div>
      </form>

      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px] text-left">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Nro</th>
              <th className="py-2 pr-3">Cliente</th>
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3">Estado</th>
              <th className="py-2 pr-3 text-right">Total LC</th>
            </tr>
          </thead>
          <tbody>
            {items.map((d) => (
              <tr key={`${d.objType}-${d.docEntry}`} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 font-mono font-semibold text-[var(--studio-ink)]">#{d.docNum}</td>
                <td className="py-2 pr-3 text-[var(--studio-ink)]">{d.bpCode} — {d.bpName}</td>
                <td className="py-2 pr-3 text-[var(--studio-muted)]">{d.postingDate}</td>
                <td className="py-2 pr-3 font-semibold text-[var(--studio-ink)]">{d.docStatus}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-ink)]">{fmtMod05Num(d.docTotalLc)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PosInvoiceWithPaymentScreen() {
  const [bpCode, setBpCode] = useState('C-IND-SUR');
  const [itemCode, setItemCode] = useState('ART-1001');
  const [qty, setQty] = useState('1');
  const [unitPrice, setUnitPrice] = useState('3500000');
  const [cashSum, setCashSum] = useState('3850000');
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const handlePos = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      const today = new Date().toISOString().slice(0, 10);
      const res = await mod05FetchJson<{
        invoice: SalesDocHeaderSummaryDto;
        paymentTransId: number;
        reconNum: number;
      }>('/api/v1/sales/invoices/with-payment', {
        method: 'POST',
        body: JSON.stringify({
          invoice: {
            bpCode,
            postingDate: today,
            lines: [{ itemCode, quantity: qty, unitPrice }],
          },
          payment: {
            cashAccountCode: '1.1.01.001',
            cashSumDoc: cashSum,
          },
        }),
      });
      setOk(
        `Factura #${res.invoice.docNum} (${res.invoice.docStatus}) emitida, cobrada y reconciliada (#${res.reconNum}) en 1 transacción ACID.`
      );
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error en Factura + Pago POS');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
        Factura de Clientes + Pago Atómico (POS / Mostrador)
      </h2>
      <Mod05Notice error={err} ok={ok} />
      <form onSubmit={handlePos} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Cliente</label>
          <input className={MOD05_INPUT} value={bpCode} onChange={(e) => setBpCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Artículo</label>
          <input className={MOD05_INPUT} value={itemCode} onChange={(e) => setItemCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Cantidad</label>
          <input className={MOD05_INPUT} value={qty} onChange={(e) => setQty(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Precio Neto</label>
          <input className={MOD05_INPUT} value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Cobro Efectivo (con IVA)</label>
          <input className={MOD05_INPUT} value={cashSum} onChange={(e) => setCashSum(e.target.value)} required />
        </div>
        <div className="sm:col-span-5 flex justify-end">
          <button type="submit" className={MOD05_BTN_PRIMARY}>
            Emitir Factura + Cobro Atómico
          </button>
        </div>
      </form>
    </div>
  );
}

function DocGenWizardScreen() {
  const [deliveries, setDeliveries] = useState<SalesDocHeaderSummaryDto[]>([]);
  const [run, setRun] = useState<DocGenerationRunDto | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await mod05FetchJson<{ items: SalesDocHeaderSummaryDto[] }>('/api/v1/sales/deliveries');
      setDeliveries((r.items ?? []).filter((d) => d.docStatus === 'OPEN'));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error listando entregas abiertas');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRun = async (dryRun: boolean) => {
    try {
      setErr(null);
      const res = await mod05FetchJson<{ run: DocGenerationRunDto }>(
        '/api/v1/sales/wizard/document-generation',
        {
          method: 'POST',
          body: JSON.stringify({
            sourceObjType: 15,
            targetObjType: 13,
            consolidationMode: 'BY_BP',
            sourceDocEntries: deliveries.map((d) => d.docEntry),
            postingDate: new Date().toISOString().slice(0, 10),
            dryRun,
          }),
        }
      );
      setRun(res.run);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error en asistente masivo');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Asistente de Generación Masiva de Documentos (SAVEPOINT por Cliente)
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            {deliveries.length} entregas abiertas elegibles para consolidación a Factura por Cliente.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void handleRun(true)} className={MOD05_BTN_SECONDARY}>
            Simular Consolidación
          </button>
          <button type="button" onClick={() => void handleRun(false)} className={MOD05_BTN_PRIMARY}>
            <Wand2 className="w-3.5 h-3.5" />
            <span>Ejecutar Lote</span>
          </button>
        </div>
      </div>
      <Mod05Notice error={err} ok={run ? `Corrida #${run.runId}: estado ${run.status}, creados ${run.targetDocsCreated}` : null} />
      {run && (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] text-left">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Cliente</th>
                <th className="py-2 pr-3">Entregas Fuente</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 pr-3">Factura Creada / Detalle</th>
              </tr>
            </thead>
            <tbody>
              {run.results.map((r, i) => (
                <tr key={`${r.bpId}-${i}`} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-3 font-semibold text-[var(--studio-ink)]">{r.bpCode}</td>
                  <td className="py-2 pr-3 font-mono text-[var(--studio-muted)]">{r.sourceDocEntries.join(', ')}</td>
                  <td className="py-2 pr-3">{r.status}</td>
                  <td className="py-2 pr-3 text-[var(--studio-muted)]">
                    {r.targetDocNum ? `Factura #${r.targetDocNum}` : r.errorMessage ?? 'Simulado'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function RecurringAndDraftsScreen({ mode }: { mode: 'RECURRING' | 'DRAFTS' }) {
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const endpoint = mode === 'RECURRING' ? '/api/v1/sales/recurring-templates' : '/api/v1/sales/drafts';
  const load = useCallback(async () => {
    try {
      const r = await mod05FetchJson<{ items: Array<Record<string, unknown>> }>(endpoint);
      setItems(r.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando lista');
    }
  }, [endpoint]);

  useEffect(() => {
    void load();
  }, [load]);

  const executeRecurring = async () => {
    try {
      setErr(null);
      const r = await mod05FetchJson<{ executedCount: number }>(
        '/api/v1/sales/recurring-templates/execute',
        { method: 'POST', body: JSON.stringify({}) }
      );
      setOk(`Transacciones periódicas ejecutadas: ${r.executedCount} documentos emitidos.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error ejecutando periódicas');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
          {mode === 'RECURRING'
            ? 'Transacciones Periódicas de Ventas'
            : 'Documentos Preliminares de Ventas (ObjType 112)'}
        </h2>
        {mode === 'RECURRING' && (
          <button type="button" onClick={() => void executeRecurring()} className={MOD05_BTN_PRIMARY}>
            <Play className="w-3.5 h-3.5" />
            <span>Ejecutar Pendientes</span>
          </button>
        )}
      </div>
      <Mod05Notice error={err} ok={ok} />
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px] text-left">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Código / Nro</th>
              <th className="py-2 pr-3">Cliente</th>
              <th className="py-2 pr-3">Objetivo</th>
              <th className="py-2 pr-3">Estado / Frecuencia</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, idx) => (
              <tr key={idx} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 font-mono font-semibold text-[var(--studio-ink)]">
                  {String(it.code ?? `#${it.docNum}`)}
                </td>
                <td className="py-2 pr-3 text-[var(--studio-ink)]">
                  {String(it.bpCode)} — {String(it.bpName)}
                </td>
                <td className="py-2 pr-3 text-[var(--studio-muted)]">
                  ObjType {String(it.targetObjType)}
                </td>
                <td className="py-2 pr-3 text-[var(--studio-muted)]">
                  {String(it.frequency ?? it.status ?? '')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ErpSalesModule05Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');

  const renderBody = () => {
    switch (clean) {
      case '/erp/sales':
        return <SalesOverviewHub />;
      case '/erp/sales/quotations':
        return <ErpSalesQuotationScreen />;
      case '/erp/sales/orders':
        return <ErpSalesOrderScreen />;
      case '/erp/sales/deliveries':
        return <ErpSalesDeliveryScreen />;
      case '/erp/sales/return-requests':
        return (
          <GenericSalesDocScreen
            title="Solicitudes de Devolución (RMA — ObjType 234000031)"
            subtitle="Autorizaciones previas de devolución de clientes sin afectación de stock ni mayor."
            endpoint="/api/v1/sales/return-requests"
            defaultPayloadMode="RETURN_REQUEST"
          />
        );
      case '/erp/sales/returns':
        return (
          <GenericSalesDocScreen
            title="Devoluciones de Venta (ObjType 16)"
            subtitle="Reingreso físico al almacén con reversión COGS / GSNI y reapertura opcional del pedido."
            endpoint="/api/v1/sales/returns"
            defaultPayloadMode="RETURN"
          />
        );
      case '/erp/sales/down-payment-requests':
        return (
          <GenericSalesDocScreen
            title="Solicitudes de Anticipo de Clientes (ObjType 203)"
            subtitle="Emisión sin impacto contable inicial; se habilita para compensar tras cobro en Bancos."
            endpoint="/api/v1/sales/down-payments"
            defaultPayloadMode="DP_REQUEST"
          />
        );
      case '/erp/sales/down-payment-invoices':
        return (
          <GenericSalesDocScreen
            title="Facturas de Anticipo de Clientes (ObjType 203)"
            subtitle="Contabilización inmediata contra Cuenta Puente de Anticipos y compensación en Factura Final."
            endpoint="/api/v1/sales/down-payments"
            defaultPayloadMode="DP_INVOICE"
          />
        );
      case '/erp/sales/invoices':
        return <ErpSalesInvoiceScreen />;
      case '/erp/sales/invoices-with-payment':
        return <Mod05PosTerminalAndZCloseView />;
      case '/erp/sales/debit-memos':
        return <Mod05DebitMemosView />;
      case '/erp/sales/receipts':
        return <Mod05OfficialReceiptsView />;
      case '/erp/sales/reserve-invoices':
        return (
          <GenericSalesDocScreen
            title="Facturas de Reserva de Clientes (ObjType 13R)"
            subtitle="Reconoce CxC, Ingreso e IVA manteniendo el despacho de inventario diferido."
            endpoint="/api/v1/sales/invoices?pg=1"
            defaultPayloadMode="RESERVE_INVOICE"
          />
        );
      case '/erp/sales/credit-memos':
        return (
          <GenericSalesDocScreen
            title="Notas de Crédito de Clientes (ObjType 14)"
            subtitle="Soporta ajuste financiero puro (Sin Stock) o devolución con reingreso y reconciliación automática."
            endpoint="/api/v1/sales/credit-memos"
            defaultPayloadMode="CREDIT_MEMO"
          />
        );
      case '/erp/sales/doc-generation-wizard':
        return <DocGenWizardScreen />;
      case '/erp/sales/recurring':
        return <RecurringAndDraftsScreen mode="RECURRING" />;
      case '/erp/sales/drafts':
        return <RecurringAndDraftsScreen mode="DRAFTS" />;
      case '/erp/sales/reports':
        return <ErpSalesReportsScreen />;
      default:
        return <SalesOverviewHub />;
    }
  };

  return (
    <div className="space-y-4">
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
          <div>
            <h1 className="text-[20px] font-bold text-[var(--studio-ink)]">
              {resolved.submodule?.label ?? resolved.module.label}
            </h1>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Ciclo Comercial Order-to-Cash: Ofertas, Pedidos ATP, Entregas GSNI, Anticipos, Facturas y Libro IVA Ventas
            </p>
          </div>
          {resolved.submodule?.objType && (
            <span className="px-2.5 py-1 rounded-[7px] studio-elevated text-[11px] font-semibold text-[var(--studio-ink)] shrink-0">
              ObjType {resolved.submodule.objType}
            </span>
          )}
        </div>
        <Mod05SubNav pathname={clean} />
      </div>
      {renderBody()}
    </div>
  );
}
