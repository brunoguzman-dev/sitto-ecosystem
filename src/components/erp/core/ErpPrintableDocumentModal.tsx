'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Printer, X } from 'lucide-react';
import QRCode from 'qrcode';
import type { Mod01CompanyDto } from '@/modules/administration/mod01-shared';
import {
  buildPosOfflineQrUrl,
  formatSifenCdc44,
} from '@/modules/sales/pos-agile-domain';

export interface PrintableDocumentLine {
  code?: string | null;
  description: string;
  quantity: number | string;
  unitPrice?: number | string;
  discountPct?: number | string;
  taxCode?: string | null;
  lineTotal?: number | string;
}

export interface PrintableDocumentTotals {
  exentaLc: number;
  gravada5Lc: number;
  gravada10Lc: number;
  iva5Lc: number;
  iva10Lc: number;
  totalLc: number;
}

export interface PrintableRemisionMeta {
  reasonCode: string;
  transferStartDate: string;
  transferEndDate: string;
  originAddress: string;
  destAddress: string;
  driverName: string;
  driverDocNumber: string;
  vehiclePlate: string;
  trailerPlate?: string | null;
  status: string;
}

export interface ErpPrintableDocumentModalProps {
  open: boolean;
  onClose: () => void;
  kind: 'INVOICE' | 'REMISION';
  company: Mod01CompanyDto | null;
  documentNumber: string;
  timbradoNumber?: string | null;
  issueDate: string;
  saleCondition?: string | null;
  receiptNumber?: string | null;
  currencyCode?: string;
  counterpartyName: string;
  counterpartyDoc?: string | null;
  counterpartyAddress?: string | null;
  lines: PrintableDocumentLine[];
  totals?: PrintableDocumentTotals;
  remisionMeta?: PrintableRemisionMeta;
  remarks?: string | null;
  cdc44?: string | null;
  qrUrl?: string | null;
  timbradoValidFrom?: string | null;
  cashierName?: string | null;
  sellerName?: string | null;
  paymentSplits?: Array<{
    method: string;
    label: string;
    amountPyg: number;
    reference?: string | null;
  }>;
  reprintNumber?: number | null;
}

function fmtPrintNum(val: number | string | null | undefined, dec = 0): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('es-PY', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

export function ErpPrintableDocumentModal({
  open,
  onClose,
  kind,
  company,
  documentNumber,
  timbradoNumber,
  issueDate,
  saleCondition,
  receiptNumber,
  currencyCode = 'PYG',
  counterpartyName,
  counterpartyDoc,
  counterpartyAddress,
  lines,
  totals,
  remisionMeta,
  remarks,
  cdc44,
  qrUrl,
  timbradoValidFrom,
  cashierName,
  sellerName,
  paymentSplits,
  reprintNumber,
}: ErpPrintableDocumentModalProps) {
  const [paperFormat, setPaperFormat] = useState<'A4' | 'OFICIO'>(
    company?.defaultPaperFormat === 'OFICIO' ? 'OFICIO' : 'A4'
  );
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    if (company?.defaultPaperFormat === 'OFICIO' || company?.defaultPaperFormat === 'A4') {
      setPaperFormat(company.defaultPaperFormat);
    }
  }, [company?.defaultPaperFormat]);

  const effectiveQrUrl =
    open && kind === 'INVOICE'
      ? buildPosOfflineQrUrl({
          ruc: company?.taxId ?? null,
          voucherNumber: documentNumber,
          timbradoNumber: timbradoNumber ?? null,
          totalPyg: totals?.totalLc ?? 0,
          issuedAtIso: issueDate,
          cdc44: cdc44 ?? null,
          existingQrUrl: qrUrl ?? null,
        })
      : null;

  useEffect(() => {
    let active = true;
    if (!effectiveQrUrl) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(effectiveQrUrl, {
      margin: 1,
      width: 220,
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [effectiveQrUrl]);

  if (!open) return null;

  const issuerName = company?.legalName || company?.tradeName || 'Sitto ERP Paraguay';
  const issuerTrade =
    company?.tradeName && company.tradeName !== company.legalName ? company.tradeName : null;
  const issuerAddress = [company?.addressStreet, company?.pyCityName ?? company?.addressCity]
    .filter(Boolean)
    .join(' · ');
  const docTitle = kind === 'INVOICE' ? 'FACTURA' : 'NOTA DE REMISIÓN';
  const sheetSizeClass = paperFormat === 'OFICIO' ? 'sitto-print-oficio' : 'sitto-print-a4';

  const computedTotalIva = (totals?.iva5Lc ?? 0) + (totals?.iva10Lc ?? 0);

  const modalNode = (
    <div
      className="sitto-print-portal fixed inset-0 z-50 flex flex-col bg-black/70 overflow-y-auto p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Vista de impresión ${docTitle}`}
    >
      <style>{`@page { size: ${paperFormat === 'OFICIO' ? '216mm 330mm' : 'A4'}; margin: 0; }`}</style>
      {/* Barra de control no imprimible */}
      <div className="sitto-no-print w-full max-w-[216mm] mx-auto mb-3 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <FileText className="w-4 h-4 text-[#6E8B14]" />
          <span className="text-[13px] font-bold text-[var(--studio-ink)]">
            Formato de impresión
          </span>
          <div className="inline-flex rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-0.5">
            <button
              type="button"
              onClick={() => setPaperFormat('A4')}
              className={`px-3 py-1 rounded-[7px] text-[12px] font-semibold cursor-pointer transition-colors ${
                paperFormat === 'A4'
                  ? 'bg-[#6E8B14] text-white'
                  : 'text-[var(--studio-ink)] hover:bg-[var(--studio-surface)]'
              }`}
            >
              A4 (210×297 mm)
            </button>
            <button
              type="button"
              onClick={() => setPaperFormat('OFICIO')}
              className={`px-3 py-1 rounded-[7px] text-[12px] font-semibold cursor-pointer transition-colors ${
                paperFormat === 'OFICIO'
                  ? 'bg-[#6E8B14] text-white'
                  : 'text-[var(--studio-ink)] hover:bg-[var(--studio-surface)]'
              }`}
            >
              Oficio Legal (216×330 mm)
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir / Guardar PDF</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar vista previa"
            className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)] text-[12.5px] font-semibold cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Cerrar</span>
          </button>
        </div>
      </div>

      {/* Hoja blanca imprimible */}
      <article
        className={`sitto-print-sheet ${sheetSizeClass} w-full mx-auto rounded-[10px] border border-[#D1D5DB] shadow-xl p-6 sm:p-8 flex flex-col justify-between gap-6`}
      >
        <div className="space-y-5">
          {reprintNumber && reprintNumber > 0 && (
            <div className="rounded-[6px] border border-[#111827] bg-[#F9FAFB] px-3 py-1.5 text-center text-[11.5px] font-bold tracking-wide text-[#090A0C]">
              COPIA / REIMPRESIÓN #{reprintNumber}
            </div>
          )}

          {company?.headerImageUrl && (
            <div className="w-full overflow-hidden rounded-[6px] border border-[#E5E7EB]">
              <img
                src={company.headerImageUrl}
                alt={`Encabezado de ${issuerName}`}
                className="w-full max-h-24 object-cover"
              />
            </div>
          )}

          {/* Encabezado Legal Split */}
          <header className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch border-b border-[#D1D5DB] pb-4">
            <div className="sm:col-span-7 flex items-start gap-3">
              {company?.logoUrl && (
                <img
                  src={company.logoUrl}
                  alt={`Logo de ${issuerName}`}
                  className="w-16 h-16 object-contain rounded-[6px] border border-[#E5E7EB] p-1 shrink-0 bg-white"
                />
              )}
              <div className="space-y-1 text-[12px] text-[#374151]">
                <h1 className="text-[17px] font-bold tracking-tight text-[#090A0C] leading-tight">
                  {issuerName}
                </h1>
                {issuerTrade && (
                  <p className="text-[12px] font-semibold text-[#4B5563]">{issuerTrade}</p>
                )}
                {company?.economicActivityDesc && (
                  <p className="text-[11px] text-[#4B5563]">
                    Actividad: {company.economicActivityDesc}
                  </p>
                )}
                {issuerAddress && <p>{issuerAddress}</p>}
                {(company?.phone || company?.email) && (
                  <p className="tabular-nums">
                    {[company?.phone ? `Tel: ${company.phone}` : null, company?.email]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            </div>

            <div className="sm:col-span-5 rounded-[8px] border border-[#111827] p-3 flex flex-col justify-between text-[12px] space-y-1">
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-[#4B5563]">RUC Emisor:</span>
                <span className="font-mono font-bold tabular-nums text-[#090A0C]">
                  {company?.taxId || 'En borrador'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-[#4B5563]">Timbrado N°:</span>
                <span className="font-mono font-bold tabular-nums text-[#090A0C]">
                  {timbradoNumber || 'Pendiente'}
                </span>
              </div>
              {timbradoValidFrom && (
                <div className="flex justify-between gap-2 text-[11px]">
                  <span className="text-[#4B5563]">Inicio Vigencia:</span>
                  <span className="font-mono tabular-nums text-[#090A0C]">{timbradoValidFrom}</span>
                </div>
              )}
              <div className="pt-1 border-t border-[#E5E7EB] text-center">
                <div className="text-[13px] font-bold tracking-wide text-[#090A0C]">
                  KuDE · {docTitle}
                </div>
                <div className="text-[14px] font-mono font-bold tabular-nums text-[#090A0C]">
                  N° {documentNumber}
                </div>
              </div>
              <div className="flex justify-between gap-2 text-[11px] pt-1 border-t border-[#E5E7EB]">
                <span>Emisión: <strong className="tabular-nums">{issueDate}</strong></span>
                {saleCondition && (
                  <span>Cond.: <strong>{saleCondition}</strong></span>
                )}
              </div>
              {receiptNumber && (
                <div className="flex justify-between gap-2 text-[11px]">
                  <span>Recibo Oficial:</span>
                  <span className="font-mono tabular-nums font-semibold">{receiptNumber}</span>
                </div>
              )}
            </div>
          </header>

          {/* Datos del Receptor / Traslado */}
          <section className="rounded-[8px] border border-[#D1D5DB] p-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px]">
            <div>
              <span className="text-[#4B5563] font-semibold">
                {kind === 'INVOICE' ? 'Cliente / Razón Social:' : 'Destinatario:'}
              </span>{' '}
              <span className="font-bold text-[#090A0C]">{counterpartyName}</span>
            </div>
            <div>
              <span className="text-[#4B5563] font-semibold">RUC / C.I.:</span>{' '}
              <span className="font-mono tabular-nums font-semibold text-[#090A0C]">
                {counterpartyDoc || 'Innominado'}
              </span>
            </div>
            {counterpartyAddress && (
              <div className="sm:col-span-2">
                <span className="text-[#4B5563] font-semibold">Dirección:</span>{' '}
                <span>{counterpartyAddress}</span>
              </div>
            )}
            {(cashierName || sellerName) && (
              <div className="sm:col-span-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-[#374151]">
                {cashierName && (
                  <span>
                    <strong className="text-[#4B5563]">Cajero:</strong> {cashierName}
                  </span>
                )}
                {sellerName && (
                  <span>
                    <strong className="text-[#4B5563]">ATC / Vendedor:</strong> {sellerName}
                  </span>
                )}
              </div>
            )}
            {kind === 'REMISION' && remisionMeta && (
              <>
                <div>
                  <span className="text-[#4B5563] font-semibold">Motivo de traslado:</span>{' '}
                  <span>{remisionMeta.reasonCode}</span>
                </div>
                <div>
                  <span className="text-[#4B5563] font-semibold">Vigencia traslado:</span>{' '}
                  <span className="tabular-nums">
                    {remisionMeta.transferStartDate} al {remisionMeta.transferEndDate}
                  </span>
                </div>
                <div>
                  <span className="text-[#4B5563] font-semibold">Punto de partida:</span>{' '}
                  <span>{remisionMeta.originAddress}</span>
                </div>
                <div>
                  <span className="text-[#4B5563] font-semibold">Punto de llegada:</span>{' '}
                  <span>{remisionMeta.destAddress}</span>
                </div>
                <div>
                  <span className="text-[#4B5563] font-semibold">Chofer / Conductor:</span>{' '}
                  <span>
                    {remisionMeta.driverName} (C.I.{' '}
                    <span className="font-mono tabular-nums">{remisionMeta.driverDocNumber}</span>)
                  </span>
                </div>
                <div>
                  <span className="text-[#4B5563] font-semibold">Vehículo / Chapa:</span>{' '}
                  <span className="font-mono font-semibold">
                    {remisionMeta.vehiclePlate}
                    {remisionMeta.trailerPlate ? ` · Semi ${remisionMeta.trailerPlate}` : ''}
                  </span>{' '}
                  <span className="text-[11px] text-[#4B5563]">({remisionMeta.status})</span>
                </div>
              </>
            )}
            {remarks && (
              <div className="sm:col-span-2 text-[11.5px] text-[#374151]">
                <span className="font-semibold">Observaciones:</span> {remarks}
              </div>
            )}
          </section>

          {/* Detalle de Líneas */}
          <section className="overflow-x-auto">
            <table className="w-full text-[12px] border-collapse">
              <thead>
                <tr className="border-y border-[#111827] bg-[#F9FAFB] text-left text-[#111827]">
                  <th className="py-2 px-2 font-bold">Código</th>
                  <th className="py-2 px-2 font-bold">Descripción</th>
                  <th className="py-2 px-2 text-right font-bold">Cantidad</th>
                  {kind === 'INVOICE' && (
                    <>
                      <th className="py-2 px-2 text-right font-bold">Precio Unit.</th>
                      <th className="py-2 px-2 text-center font-bold">IVA</th>
                      <th className="py-2 px-2 text-right font-bold">Subtotal ({currencyCode})</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {lines.map((line, idx) => (
                  <tr key={idx} className="border-b border-[#E5E7EB]">
                    <td className="py-2 px-2 font-mono text-[11.5px]">{line.code || '—'}</td>
                    <td className="py-2 px-2">
                      {line.description}
                      {Number(line.discountPct ?? 0) > 0 && (
                        <span className="ml-1.5 text-[10.5px] font-mono text-[#4B5563]">
                          (Desc. {fmtPrintNum(line.discountPct, 1)}%)
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums">
                      {fmtPrintNum(line.quantity, 2)}
                    </td>
                    {kind === 'INVOICE' && (
                      <>
                        <td className="py-2 px-2 text-right tabular-nums">
                          {fmtPrintNum(line.unitPrice, 0)}
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-[11px]">
                          {line.taxCode || 'IVA10'}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums font-semibold">
                          {fmtPrintNum(line.lineTotal, 0)}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Totales Fiscales Paraguay */}
          {kind === 'INVOICE' && totals && (
            <section className="rounded-[8px] border border-[#D1D5DB] p-3 grid grid-cols-1 sm:grid-cols-12 gap-3 text-[12px]">
              <div className="sm:col-span-7 space-y-1">
                <div className="font-bold text-[#111827]">Liquidación del IVA</div>
                <div className="grid grid-cols-3 gap-2 tabular-nums text-[11.5px]">
                  <div>
                    <span className="text-[#4B5563] block">Exentas</span>
                    <span className="font-semibold">Gs. {fmtPrintNum(totals.exentaLc)}</span>
                  </div>
                  <div>
                    <span className="text-[#4B5563] block">Gravada 5% (IVA incl.)</span>
                    <span className="font-semibold">Gs. {fmtPrintNum(totals.gravada5Lc)}</span>
                  </div>
                  <div>
                    <span className="text-[#4B5563] block">Gravada 10% (IVA incl.)</span>
                    <span className="font-semibold">Gs. {fmtPrintNum(totals.gravada10Lc)}</span>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 tabular-nums text-[11.5px] pt-1 border-t border-[#E5E7EB]">
                  <div>
                    <span className="text-[#4B5563] block">IVA 5%</span>
                    <span className="font-semibold">Gs. {fmtPrintNum(totals.iva5Lc)}</span>
                  </div>
                  <div>
                    <span className="text-[#4B5563] block">IVA 10%</span>
                    <span className="font-semibold">Gs. {fmtPrintNum(totals.iva10Lc)}</span>
                  </div>
                  <div>
                    <span className="text-[#4B5563] block">Total IVA</span>
                    <span className="font-bold">Gs. {fmtPrintNum(computedTotalIva)}</span>
                  </div>
                </div>
              </div>
              <div className="sm:col-span-5 flex flex-col justify-center items-end border-t sm:border-t-0 sm:border-l border-[#E5E7EB] pt-2 sm:pt-0 sm:pl-4">
                <span className="text-[11px] uppercase tracking-wider text-[#4B5563] font-semibold">
                  Total General ({currencyCode})
                </span>
                <span className="text-[22px] font-bold tabular-nums text-[#090A0C]">
                  Gs. {fmtPrintNum(totals.totalLc)}
                </span>
              </div>
            </section>
          )}

          {kind === 'INVOICE' && paymentSplits && paymentSplits.length > 0 && (
            <section className="rounded-[8px] border border-[#D1D5DB] p-3 text-[11.5px] space-y-1.5">
              <div className="font-bold text-[#111827]">Medios de pago aplicados</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 tabular-nums">
                {paymentSplits.map((sp, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 border-b border-[#F3F4F6] pb-1">
                    <span className="text-[#374151]">
                      {sp.label}
                      {sp.reference ? ` · Ref: ${sp.reference}` : ''}
                    </span>
                    <span className="font-semibold text-[#090A0C]">
                      Gs. {fmtPrintNum(sp.amountPyg)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {kind === 'INVOICE' && (qrDataUrl || cdc44) && (
            <section className="rounded-[8px] border border-[#111827] p-3 flex flex-col sm:flex-row items-center gap-4 text-[11.5px]">
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt="Código QR KuDE SIFEN"
                  className="w-24 h-24 shrink-0 border border-[#E5E7EB] bg-white p-1"
                />
              )}
              <div className="space-y-1 text-center sm:text-left min-w-0">
                <div className="font-bold text-[#090A0C]">
                  Representación Gráfica del Documento Electrónico (KuDE · SIFEN v150)
                </div>
                {cdc44 && (
                  <div className="font-mono text-[11px] font-semibold text-[#111827] break-all">
                    CDC: {formatSifenCdc44(cdc44)}
                  </div>
                )}
                <p className="text-[11px] text-[#4B5563]">
                  Consulte la validez de este comprobante en{' '}
                  <span className="font-mono">https://ekuatia.set.gov.py/consultas/</span>
                </p>
              </div>
            </section>
          )}
        </div>

        {/* Pie legal y firmas */}
        <footer className="space-y-4 pt-4 border-t border-[#D1D5DB] text-[11.5px] text-[#4B5563]">
          <div className="grid grid-cols-2 gap-8 pt-4">
            <div className="border-t border-[#9CA3AF] pt-1.5 text-center">Firma Emisor</div>
            <div className="border-t border-[#9CA3AF] pt-1.5 text-center">Recibí Conforme</div>
          </div>
          {company?.documentFooterNote && (
            <p className="text-center text-[#111827] font-medium">{company.documentFooterNote}</p>
          )}
          <div className="flex flex-wrap justify-between gap-2 text-[10.5px] text-[#6B7280]">
            <span>Documento generado en Sitto ERP · Modo validación local</span>
            <span>Formato {paperFormat === 'OFICIO' ? 'Oficio Legal' : 'A4'}</span>
          </div>
        </footer>
      </article>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}
