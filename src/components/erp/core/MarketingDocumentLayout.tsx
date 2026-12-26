'use client';

import React, { useState } from 'react';
import {
  Copy,
  FilePlus2,
  GitBranch,
  Printer,
  Scale,
  XCircle,
} from 'lucide-react';
import {
  FormModeToolbar,
  type FormMode,
  type FormRecordStatus,
  type RecordNavDirection,
} from './FormModeToolbar';
import { GoldenArrowLink } from './GoldenArrowLink';
import {
  JournalPreviewModal,
  type JournalPreviewData,
} from './JournalPreviewModal';
import { getErpDocumentTypeLabel } from '@/erp/navigation/erp-document-labels';

export type MarketingDocumentTabKey =
  | 'CONTENT'
  | 'LOGISTICS'
  | 'FINANCE'
  | 'ATTACHMENTS'
  | 'UDF';

export interface MarketingDocumentLineView {
  lineNum: number;
  itemCode?: string;
  description: string;
  quantity: string;
  uomCode?: string;
  warehouseCode?: string;
  unitPrice: string;
  discountPct: string;
  taxCode?: string;
  lineTotalDoc: string;
  projectCode?: string;
  dimensionsSummary?: string;
  allocationLabel?: string;
}

export interface MarketingDocumentHeaderView {
  objType: number;
  title: string;
  seriesLabel: string;
  docNumFormatted: string;
  status: FormRecordStatus;
  bpCode: string;
  bpName: string;
  contactName?: string;
  bpRefNum?: string;
  currency: string;
  exchangeRate: string;
  postingDateIso: string;
  dueDateIso: string;
  taxDateIso: string;
  branchName: string;
}

export interface MarketingDocumentRelationView {
  relationType: 'COPY' | 'CANCELLATION' | 'PAYMENT' | 'DOWN_PAYMENT';
  baseLabel: string;
  targetLabel: string;
  qtyDrawn?: string;
}

export interface MarketingDocumentLayoutProps {
  header: MarketingDocumentHeaderView;
  mode: FormMode;
  onModeChange: (mode: FormMode) => void;
  onNavigateRecord?: (direction: RecordNavDirection) => void;
  canNavigate?: boolean;
  lines: MarketingDocumentLineView[];
  billToAddress?: string;
  shipToAddress?: string;
  paymentTermsLabel?: string;
  installmentsCount?: number;
  controlAccountCode?: string;
  projectCode?: string;
  attachments?: Array<{ id: string; fileName: string; uploadedAtUtc: string }>;
  udfEntries?: Array<{ fieldName: string; label: string; value: string }>;
  totals: {
    subtotalDoc: string;
    discountTotalDoc: string;
    freightTotalDoc: string;
    taxTotalDoc: string;
    whtTotalDoc: string;
    docTotalDoc: string;
    balanceDueDoc: string;
  };
  journalPreview?: JournalPreviewData | null;
  relations?: MarketingDocumentRelationView[];
  onCopyFrom?: () => void;
  onCopyTo?: () => void;
  onSaveDraft?: () => void;
  onPrint?: () => void;
  onCancelDoc?: () => void;
  onOpenJournalPreview?: () => void;
  extraFooterActions?: React.ReactNode;
  copyFromLabel?: string;
  copyToLabel?: string;
  customContentPanel?: React.ReactNode;
}

const TAB_LABELS: Array<{ key: MarketingDocumentTabKey; label: string }> = [
  { key: 'CONTENT', label: 'Contenido' },
  { key: 'LOGISTICS', label: 'Logística' },
  { key: 'FINANCE', label: 'Finanzas' },
  { key: 'ATTACHMENTS', label: 'Anexos' },
  { key: 'UDF', label: 'Campos de Usuario (UDF)' },
];

export function MarketingDocumentLayout({
  header,
  mode,
  onModeChange,
  onNavigateRecord,
  canNavigate = false,
  lines,
  billToAddress,
  shipToAddress,
  paymentTermsLabel,
  installmentsCount = 1,
  controlAccountCode,
  projectCode,
  attachments = [],
  udfEntries = [],
  totals,
  journalPreview = null,
  relations = [],
  onCopyFrom,
  onCopyTo,
  onSaveDraft,
  onPrint,
  onCancelDoc,
  onOpenJournalPreview,
  extraFooterActions,
  copyFromLabel = 'Copiar de',
  copyToLabel = 'Copiar a',
  customContentPanel,
}: MarketingDocumentLayoutProps) {
  const [activeTab, setActiveTab] = useState<MarketingDocumentTabKey>('CONTENT');
  const [journalModalOpen, setJournalModalOpen] = useState(false);
  const [relationsOpen, setRelationsOpen] = useState(false);

  return (
    <div className="space-y-4">
      {/* Cabecera compacta + FormModeToolbar */}
      <section className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
              {header.title}
            </h2>
            <p className="text-[12px] font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-muted)]">
              {getErpDocumentTypeLabel(header.objType)} · Serie {header.seriesLabel}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-rail)] font-[family-name:var(--font-sitto-mono)] tabular-nums text-[12px] font-bold text-[var(--studio-ink)]">
            {header.docNumFormatted}
          </span>
        </div>

        <FormModeToolbar
          mode={mode}
          onModeChange={onModeChange}
          status={header.status}
          onNavigateRecord={onNavigateRecord}
          canNavigate={canNavigate}
        />
      </section>

      {/* Split 2 columnas estilo Plane: Contenido principal izquierda + Propiedades & Totales derecha */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
        <section className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-4 min-w-0">
          {/* Pestañas del Documento */}
          <div
            role="tablist"
            aria-label="Secciones del documento de marketing"
            className="flex flex-wrap gap-1 border-b border-[var(--studio-border)] pb-2"
          >
            {TAB_LABELS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`px-3 py-1.5 rounded-[7px] text-[12px] font-semibold cursor-pointer transition-colors ${
                  activeTab === tab.key
                    ? 'bg-[#6E8B14] text-white'
                    : 'text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Cuerpo por Pestaña */}
          {activeTab === 'CONTENT' && (
            <div className="space-y-3">
              {customContentPanel}
              <div className="overflow-x-auto rounded-[8px] border border-[var(--studio-border)]">
                <table className="w-full text-left border-collapse text-[12px]">
                  <thead className="bg-[var(--studio-rail)] border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)] divide-x divide-[var(--studio-border)]/70">
                    <tr>
                      <th className="px-3 py-2 font-semibold">#</th>
                      <th className="px-3 py-2 font-semibold">Artículo / Servicio</th>
                      <th className="px-3 py-2 font-semibold">Descripción</th>
                      <th className="px-3 py-2 font-semibold text-right">Cantidad</th>
                      <th className="px-3 py-2 font-semibold">UoM</th>
                      <th className="px-3 py-2 font-semibold">Almacén</th>
                      <th className="px-3 py-2 font-semibold text-right">Precio</th>
                      <th className="px-3 py-2 font-semibold text-right">Desc %</th>
                      <th className="px-3 py-2 font-semibold">Impuesto</th>
                      <th className="px-3 py-2 font-semibold text-right">Total</th>
                      <th className="px-3 py-2 font-semibold">Dim. / Lote / Proyecto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--studio-border)]/70">
                    {lines.length === 0 ? (
                      <tr>
                        <td
                          colSpan={11}
                          className="px-4 py-6 text-center text-[var(--studio-muted)]"
                        >
                          Sin líneas cargadas todavía. Agrega artículos o servicios desde el panel operativo del módulo.
                        </td>
                      </tr>
                    ) : (
                      lines.map((line) => (
                        <tr key={line.lineNum} className="divide-x divide-[var(--studio-border)]/70 hover:bg-[var(--studio-elevated)]/45">
                          <td className="px-3 py-2 font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-muted)]">
                            {line.lineNum + 1}
                          </td>
                          <td className="px-3 py-2">
                            {line.itemCode ? (
                              <GoldenArrowLink code={line.itemCode} entityType="ITEM" />
                            ) : (
                              <span className="text-[var(--studio-muted)]">Servicio</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-[var(--studio-ink)]">{line.description}</td>
                          <td className="px-3 py-2 font-[family-name:var(--font-sitto-mono)] text-right tabular-nums">
                            {line.quantity}
                          </td>
                          <td className="px-3 py-2">{line.uomCode ?? 'UN'}</td>
                          <td className="px-3 py-2">
                            {line.warehouseCode ? (
                              <GoldenArrowLink code={line.warehouseCode} entityType="WAREHOUSE" />
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2 font-[family-name:var(--font-sitto-mono)] text-right tabular-nums">
                            {line.unitPrice}
                          </td>
                          <td className="px-3 py-2 font-[family-name:var(--font-sitto-mono)] text-right tabular-nums">
                            {line.discountPct}
                          </td>
                          <td className="px-3 py-2 font-[family-name:var(--font-sitto-mono)]">{line.taxCode ?? 'IVA10'}</td>
                          <td className="px-3 py-2 font-[family-name:var(--font-sitto-mono)] font-semibold text-right tabular-nums">
                            {line.lineTotalDoc}
                          </td>
                          <td className="px-3 py-2 text-[11px] text-[var(--studio-muted)]">
                            {[line.dimensionsSummary, line.allocationLabel, line.projectCode]
                              .filter(Boolean)
                              .join(' · ') || '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'LOGISTICS' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12.5px]">
              <div className="rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-4 space-y-1">
                <p className="font-semibold text-[var(--studio-ink)]">Dirección de Facturación (Bill-To)</p>
                <p className="text-[var(--studio-body)]">
                  {billToAddress || 'Snapshot inmutable de dirección fiscal de socio.'}
                </p>
              </div>
              <div className="rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-4 space-y-1">
                <p className="font-semibold text-[var(--studio-ink)]">Dirección de Entrega (Ship-To)</p>
                <p className="text-[var(--studio-body)]">
                  {shipToAddress || 'Snapshot inmutable de punto de despacho.'}
                </p>
              </div>
            </div>
          )}

          {activeTab === 'FINANCE' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px]">
              <div className="rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-3.5 space-y-1">
                <span className="text-[var(--studio-muted)]">Condición de pago</span>
                <p className="font-semibold text-[var(--studio-ink)]">{paymentTermsLabel || 'Contado'}</p>
              </div>
              <div className="rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-3.5 space-y-1">
                <span className="text-[var(--studio-muted)]">Cuotas</span>
                <p className="font-[family-name:var(--font-sitto-mono)] tabular-nums font-semibold text-[var(--studio-ink)]">{installmentsCount}</p>
              </div>
              <div className="rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-3.5 space-y-1">
                <span className="text-[var(--studio-muted)]">Cuenta asociada</span>
                <div>
                  <GoldenArrowLink
                    code={controlAccountCode || ''}
                    label={controlAccountCode || 'Determinada por Motor 2'}
                    entityType="ACCOUNT"
                  />
                </div>
              </div>
              <div className="rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-3.5 space-y-1">
                <span className="text-[var(--studio-muted)]">Proyecto</span>
                <div>
                  <GoldenArrowLink
                    code={projectCode || ''}
                    label={projectCode || 'Sin proyecto asignado'}
                    entityType="PROJECT"
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'ATTACHMENTS' && (
            <div className="rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-4 text-[12.5px] text-[var(--studio-body)]">
              {attachments.length === 0 ? (
                <span>Sin anexos vinculados todavía a este documento.</span>
              ) : (
                <ul className="space-y-1.5">
                  {attachments.map((att) => (
                    <li key={att.id} className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--studio-ink)]">{att.fileName}</span>
                      <span className="font-[family-name:var(--font-sitto-mono)] tabular-nums text-[11px] text-[var(--studio-muted)]">
                        {att.uploadedAtUtc}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {activeTab === 'UDF' && (
            <div className="rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-4 text-[12.5px] text-[var(--studio-body)]">
              {udfEntries.length === 0 ? (
                <span>No hay campos adicionales configurados para este documento.</span>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {udfEntries.map((udf) => (
                    <div key={udf.fieldName} className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--studio-ink)]">{udf.label}</span>
                      <span className="font-[family-name:var(--font-sitto-mono)] text-[var(--studio-body)]">{udf.value}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Barra de Acciones del Documento */}
          <div className="pt-3 border-t border-[var(--studio-border)] flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onCopyFrom}
              disabled={!onCopyFrom}
              className="px-3 py-1.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-rail)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer disabled:cursor-default"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copyFromLabel}</span>
            </button>
            <button
              type="button"
              onClick={onCopyTo}
              disabled={!onCopyTo}
              className="px-3 py-1.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-rail)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer disabled:cursor-default"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copyToLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenJournalPreview?.();
                setJournalModalOpen(true);
              }}
              className="px-3 py-1.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-rail)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Scale className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
              <span>Vista previa de asiento</span>
            </button>
            {extraFooterActions}
            <button
              type="button"
              onClick={() => setRelationsOpen((prev) => !prev)}
              aria-expanded={relationsOpen}
              className="px-3 py-1.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-rail)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <GitBranch className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
              <span>Mapa de relaciones</span>
            </button>
            <button
              type="button"
              onClick={onSaveDraft}
              disabled={!onSaveDraft}
              className="px-3 py-1.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-rail)] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer disabled:cursor-default"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>Guardar borrador</span>
            </button>
            <button
              type="button"
              onClick={onPrint}
              disabled={!onPrint}
              className="px-3 py-1.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-rail)] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer disabled:cursor-default"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir/PDF</span>
            </button>
            <button
              type="button"
              onClick={onCancelDoc}
              disabled={!onCancelDoc}
              className="px-3 py-1.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-rail)] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer disabled:cursor-default"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Cancelar</span>
            </button>
          </div>

          {relationsOpen && (
            <div className="rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-4 space-y-2 text-[12px]">
              <p className="font-semibold text-[var(--studio-ink)]">
                Trazabilidad DAG (mkt_document_relations)
              </p>
              {relations.length === 0 ? (
                <p className="text-[var(--studio-muted)]">
                  Este documento aún no posee relaciones base o destino en el grafo documental.
                </p>
              ) : (
                <ul className="space-y-1">
                  {relations.map((rel, i) => (
                    <li key={`${rel.baseLabel}-${rel.targetLabel}-${i}`} className="font-[family-name:var(--font-sitto-mono)]">
                      [{rel.relationType}] {rel.baseLabel} -&gt; {rel.targetLabel}
                      {rel.qtyDrawn ? ` (Qty ${rel.qtyDrawn})` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* Columna Derecha: Propiedades de Cabecera y Totales estilo Plane */}
        <aside className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-rail)] p-4 space-y-4 lg:sticky lg:top-16 text-[12px]">
          <p className="text-[12px] font-semibold text-[var(--studio-muted)]">
            Propiedades del Documento
          </p>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--studio-muted)]">Socio</span>
              <GoldenArrowLink
                code={header.bpCode}
                label={header.bpCode ? `${header.bpCode} · ${header.bpName}` : 'Seleccionar SN'}
                entityType="BP"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--studio-muted)]">Contacto</span>
              <span className="font-medium text-[var(--studio-ink)] truncate max-w-[160px]">
                {header.contactName || '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--studio-muted)]">Ref. SN</span>
              <span className="font-[family-name:var(--font-sitto-mono)] text-[var(--studio-ink)]">
                {header.bpRefNum || '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--studio-muted)]">Moneda / Tasa</span>
              <span className="font-[family-name:var(--font-sitto-mono)] tabular-nums font-semibold text-[var(--studio-ink)]">
                {header.currency} · {header.exchangeRate}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--studio-muted)]">Contabilización</span>
              <span className="font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-ink)]">
                {header.postingDateIso}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--studio-muted)]">Vencimiento</span>
              <span className="font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-ink)]">
                {header.dueDateIso}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--studio-muted)]">Sucursal</span>
              <span className="font-medium text-[var(--studio-ink)] truncate max-w-[155px]">
                {header.branchName}
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--studio-border)] space-y-1.5">
            <p className="text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">
              Resumen de Totales
            </p>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--studio-muted)]">Subtotal</span>
              <span className="font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-ink)]">
                {totals.subtotalDoc}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--studio-muted)]">Descuento</span>
              <span className="font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-ink)]">
                {totals.discountTotalDoc}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--studio-muted)]">Fletes / Gastos</span>
              <span className="font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-ink)]">
                {totals.freightTotalDoc}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--studio-muted)]">Impuestos</span>
              <span className="font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-ink)]">
                {totals.taxTotalDoc}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--studio-muted)]">Retenciones</span>
              <span className="font-[family-name:var(--font-sitto-mono)] tabular-nums text-[var(--studio-ink)]">
                {totals.whtTotalDoc}
              </span>
            </div>
            <div className="pt-1.5 border-t border-[var(--studio-border)] flex justify-between gap-2 font-bold text-[13px] text-[var(--studio-ink)]">
              <span>Total Bruto</span>
              <span className="font-[family-name:var(--font-sitto-mono)] tabular-nums">{totals.docTotalDoc}</span>
            </div>
            <div className="flex justify-between gap-2 text-[var(--studio-body)]">
              <span>Saldo pendiente</span>
              <span className="font-[family-name:var(--font-sitto-mono)] font-semibold tabular-nums">
                {totals.balanceDueDoc}
              </span>
            </div>
          </div>
        </aside>
      </div>

      <JournalPreviewModal
        open={journalModalOpen}
        onClose={() => setJournalModalOpen(false)}
        preview={journalPreview}
      />
    </div>
  );
}
