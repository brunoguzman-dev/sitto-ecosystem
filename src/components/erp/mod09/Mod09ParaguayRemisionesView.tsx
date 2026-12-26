'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, FileCheck2, Printer, RefreshCw, Truck, XCircle } from 'lucide-react';
import { ErpPrintableDocumentModal } from '@/components/erp/core';
import type { Mod01CompanyDto } from '@/modules/administration/mod01-shared';
import {
  PY_DEPARTMENTS_SIFEN,
  PY_REMISION_REASONS_2026,
  type PyRemisionReasonCode,
} from '@/lib/paraguay-catalog-2026';
import type {
  InvItemDto,
  InvPyRemisionNoteDto,
  InvWarehouseDto,
} from '@/modules/inventory/mod09-shared';
import {
  fmtMod09Num,
  MOD09_BTN_PRIMARY,
  MOD09_BTN_SECONDARY,
  MOD09_INPUT,
  mod09FetchJson,
  Mod09Notice,
} from './mod09-client';

interface Mod09RemisionesViewProps {
  data: {
    items: InvItemDto[];
    warehouses: InvWarehouseDto[];
    transfers: Array<{
      docEntry: number;
      docNumFormatted: string;
      postingDate: string;
      totalValueLc: string;
      remarks: string | null;
    }>;
    remisionNotes?: InvPyRemisionNoteDto[];
  } | null;
  reload: () => Promise<void>;
  loading?: boolean;
}

const STATUS_BADGE: Record<InvPyRemisionNoteDto['status'], string> = {
  EMITIDA:
    'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-ink)]',
  EN_TRANSITO:
    'bg-[#ECF4CE] dark:bg-[#B4D927]/15 border-[#C5DE7A] dark:border-[#6E8B14]/45 text-[#243016] dark:text-[#CBE766]',
  ENTREGADA:
    'bg-[#143D2E] border-[#143D2E] text-white',
  ANULADA:
    'bg-[#FEF3F2] dark:bg-rose-950/50 border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-rose-200',
};

export function Mod09ParaguayRemisionesView({
  data,
  reload,
  loading,
}: Mod09RemisionesViewProps) {
  const warehouses = data?.warehouses ?? [];
  const items = data?.items ?? [];
  const transfers = data?.transfers ?? [];
  const remisionNotes = data?.remisionNotes ?? [];

  const today = new Date().toISOString().slice(0, 10);
  const [linkedTransferEntry, setLinkedTransferEntry] = useState('');
  const [reasonCode, setReasonCode] = useState<PyRemisionReasonCode>('TRASLADO_ENTRE_LOCALES');
  const [originWarehouseId, setOriginWarehouseId] = useState('');
  const [destWarehouseId, setDestWarehouseId] = useState('');
  const [originDepartmentCode, setOriginDepartmentCode] = useState('1');
  const [originAddress, setOriginAddress] = useState('Av. Aviadores del Chaco 2050, Asunción');
  const [destDepartmentCode, setDestDepartmentCode] = useState('12');
  const [destAddress, setDestAddress] = useState('Ruta Gral. Aquino Km 14, Luque');
  const [driverName, setDriverName] = useState('');
  const [driverDocNumber, setDriverDocNumber] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [trailerPlate, setTrailerPlate] = useState('');
  const [timbradoNumber, setTimbradoNumber] = useState('');
  const [remisionNumber, setRemisionNumber] = useState('');
  const [transferStartDate, setTransferStartDate] = useState(today);
  const [transferEndDate, setTransferEndDate] = useState(today);
  const [itemId, setItemId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [remarks, setRemarks] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [company, setCompany] = useState<Mod01CompanyDto | null>(null);
  const [printRem, setPrintRem] = useState<InvPyRemisionNoteDto | null>(null);

  useEffect(() => {
    void mod09FetchJson<{ company?: Mod01CompanyDto | null }>('/api/v1/admin/company-settings')
      .then((res) => {
        if (res.company) setCompany(res.company);
      })
      .catch(() => null);
  }, []);

  const handleSelectWarehouse = (side: 'origin' | 'dest', idStr: string) => {
    const wh = warehouses.find((w) => String(w.warehouseId) === idStr);
    if (side === 'origin') {
      setOriginWarehouseId(idStr);
      if (wh) {
        setOriginDepartmentCode(String(wh.departmentCode || 1));
        setOriginAddress(wh.streetAddress || `${wh.cityName} — ${wh.name}`);
      }
    } else {
      setDestWarehouseId(idStr);
      if (wh) {
        setDestDepartmentCode(String(wh.departmentCode || 1));
        setDestAddress(wh.streetAddress || `${wh.cityName} — ${wh.name}`);
      }
    }
  };

  const createNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    setSubmitting(true);
    try {
      const selectedItem =
        items.find((it) => String(it.itemId) === itemId) ?? items[0] ?? null;

      const payload: Record<string, unknown> = {
        issueDate: transferStartDate,
        transferStartDate,
        transferEndDate,
        reasonCode,
        originWarehouseId: originWarehouseId ? Number(originWarehouseId) : warehouses[0]?.warehouseId ?? null,
        destWarehouseId: destWarehouseId ? Number(destWarehouseId) : warehouses[1]?.warehouseId ?? null,
        originDepartmentCode: Number(originDepartmentCode),
        originAddress,
        destDepartmentCode: Number(destDepartmentCode),
        destAddress,
        driverName,
        driverDocNumber,
        vehiclePlate,
        trailerPlate: trailerPlate.trim() || null,
        timbradoNumber: timbradoNumber.trim() || null,
        remisionNumber: remisionNumber.trim() || null,
        linkedTransferEntry: linkedTransferEntry ? Number(linkedTransferEntry) : null,
        remarks: remarks.trim() || null,
      };

      if (!linkedTransferEntry && selectedItem) {
        payload.lines = [
          {
            itemId: selectedItem.itemId,
            itemCode: selectedItem.itemCode,
            description: selectedItem.itemName,
            sifenUomCode: selectedItem.sifenUomCode || '77',
            ncmCode: selectedItem.ncmCode ?? null,
            quantity: Number(quantity || 1),
          },
        ];
      }

      const created = await mod09FetchJson<InvPyRemisionNoteDto>('/api/v1/inventory/remisiones', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setMsg(
        `Nota de Remisión ${created.remisionNumber} (Timbrado ${created.timbradoNumber}) emitida para vehículo ${created.vehiclePlate}.`
      );
      setDriverName('');
      setDriverDocNumber('');
      setVehiclePlate('');
      setTrailerPlate('');
      setRemisionNumber('');
      setRemarks('');
      await reload();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'No se pudo emitir la Nota de Remisión.');
    } finally {
      setSubmitting(false);
    }
  };

  const transition = async (
    remisionId: number,
    status: 'EN_TRANSITO' | 'ENTREGADA' | 'ANULADA'
  ) => {
    setErr(null);
    setMsg(null);
    try {
      const updated = await mod09FetchJson<InvPyRemisionNoteDto>(
        `/api/v1/inventory/remisiones/${remisionId}/status`,
        {
          method: 'POST',
          body: JSON.stringify({ status }),
        }
      );
      setMsg(`Nota de Remisión ${updated.remisionNumber} actualizada a estado ${updated.status}.`);
      await reload();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error actualizando estado de remisión.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
            Notas de Remisión DNIT y Trazabilidad de Traslado
          </h2>
          <p className="text-[12.5px] text-[var(--studio-muted)]">
            Guía oficial de traslado de mercaderías (NRE) con departamentos SIFEN, chofer, chapa y vinculación a Transferencias de Stock.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void reload()}
          disabled={loading}
          className={MOD09_BTN_SECONDARY}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualizar</span>
        </button>
      </div>

      <Mod09Notice error={err} ok={msg} />

      <form
        onSubmit={createNote}
        className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Motivo de Traslado SIFEN</span>
            <select
              className={MOD09_INPUT}
              value={reasonCode}
              onChange={(e) => setReasonCode(e.target.value as PyRemisionReasonCode)}
            >
              {PY_REMISION_REASONS_2026.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Vincular a Transferencia (67)</span>
            <select
              className={MOD09_INPUT}
              value={linkedTransferEntry}
              onChange={(e) => setLinkedTransferEntry(e.target.value)}
            >
              <option value="">Remisión directa / ítem manual</option>
              {transfers.map((tr) => (
                <option key={tr.docEntry} value={String(tr.docEntry)}>
                  {tr.docNumFormatted} ({tr.postingDate})
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Inicio Traslado</span>
            <input
              type="date"
              className={`${MOD09_INPUT} tabular-nums`}
              value={transferStartDate}
              onChange={(e) => setTransferStartDate(e.target.value)}
              required
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Fin Estimado Traslado</span>
            <input
              type="date"
              className={`${MOD09_INPUT} tabular-nums`}
              value={transferEndDate}
              onChange={(e) => setTransferEndDate(e.target.value)}
              required
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-[10px] studio-elevated p-3 border border-[var(--studio-border)] space-y-2">
            <div className="text-[12px] font-bold text-[var(--studio-ink)]">Punto de Partida (Origen)</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1 text-[11.5px] font-semibold">
                <span>Almacén Origen</span>
                <select
                  className={MOD09_INPUT}
                  value={originWarehouseId}
                  onChange={(e) => handleSelectWarehouse('origin', e.target.value)}
                >
                  <option value="">Seleccionar almacén</option>
                  {warehouses.map((w) => (
                    <option key={w.warehouseId} value={String(w.warehouseId)}>
                      {w.warehouseCode} — {w.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-[11.5px] font-semibold">
                <span>Departamento SIFEN</span>
                <select
                  className={MOD09_INPUT}
                  value={originDepartmentCode}
                  onChange={(e) => setOriginDepartmentCode(e.target.value)}
                >
                  {PY_DEPARTMENTS_SIFEN.map((d) => (
                    <option key={d.code} value={String(d.code)}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-[11.5px] font-semibold">
              <span>Dirección de Partida</span>
              <input
                className={MOD09_INPUT}
                value={originAddress}
                onChange={(e) => setOriginAddress(e.target.value)}
                required
              />
            </label>
          </div>

          <div className="rounded-[10px] studio-elevated p-3 border border-[var(--studio-border)] space-y-2">
            <div className="text-[12px] font-bold text-[var(--studio-ink)]">Punto de Llegada (Destino)</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1 text-[11.5px] font-semibold">
                <span>Almacén Destino</span>
                <select
                  className={MOD09_INPUT}
                  value={destWarehouseId}
                  onChange={(e) => handleSelectWarehouse('dest', e.target.value)}
                >
                  <option value="">Destino cliente / otro local</option>
                  {warehouses.map((w) => (
                    <option key={w.warehouseId} value={String(w.warehouseId)}>
                      {w.warehouseCode} — {w.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-[11.5px] font-semibold">
                <span>Departamento SIFEN</span>
                <select
                  className={MOD09_INPUT}
                  value={destDepartmentCode}
                  onChange={(e) => setDestDepartmentCode(e.target.value)}
                >
                  {PY_DEPARTMENTS_SIFEN.map((d) => (
                    <option key={d.code} value={String(d.code)}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-[11.5px] font-semibold">
              <span>Dirección de Llegada</span>
              <input
                className={MOD09_INPUT}
                value={destAddress}
                onChange={(e) => setDestAddress(e.target.value)}
                required
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Nombre completo del Chofer</span>
            <input
              className={MOD09_INPUT}
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="Ej. Carlos Villalba"
              required
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>CI del Chofer</span>
            <input
              className={`${MOD09_INPUT} font-mono tabular-nums`}
              value={driverDocNumber}
              onChange={(e) => setDriverDocNumber(e.target.value)}
              placeholder="Ej. 4123456"
              required
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Chapa Vehículo</span>
            <input
              className={`${MOD09_INPUT} font-mono uppercase`}
              value={vehiclePlate}
              onChange={(e) => setVehiclePlate(e.target.value)}
              placeholder="Ej. AABC-123"
              required
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Chapa Acoplado (opcional)</span>
            <input
              className={`${MOD09_INPUT} font-mono uppercase`}
              value={trailerPlate}
              onChange={(e) => setTrailerPlate(e.target.value)}
              placeholder="Ej. REM-908"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <label className="space-y-1 text-[12px] font-semibold">
            <span>Timbrado NRE (8 dígitos, opcional si activo)</span>
            <input
              className={`${MOD09_INPUT} font-mono tabular-nums`}
              value={timbradoNumber}
              onChange={(e) => setTimbradoNumber(e.target.value)}
              placeholder="Auto desde Adm. o manual"
              maxLength={8}
            />
          </label>
          <label className="space-y-1 text-[12px] font-semibold">
            <span>N.° Remisión (EEE-PPP-NNNNNNN)</span>
            <input
              className={`${MOD09_INPUT} font-mono tabular-nums`}
              value={remisionNumber}
              onChange={(e) => setRemisionNumber(e.target.value)}
              placeholder="Auto-numerado o manual"
            />
          </label>
          {!linkedTransferEntry ? (
            <>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Artículo a Trasladar</span>
                <select
                  className={MOD09_INPUT}
                  value={itemId || String(items[0]?.itemId ?? '')}
                  onChange={(e) => setItemId(e.target.value)}
                >
                  {items.map((it) => (
                    <option key={it.itemId} value={String(it.itemId)}>
                      {it.itemCode} — {it.itemName} {it.ncmCode ? `(NCM ${it.ncmCode})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex gap-2 items-end">
                <label className="space-y-1 text-[12px] font-semibold flex-1">
                  <span>Cantidad</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    className={`${MOD09_INPUT} tabular-nums`}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                  />
                </label>
                <button type="submit" disabled={submitting} className={MOD09_BTN_PRIMARY}>
                  <Truck className="w-4 h-4" />
                  <span>{submitting ? 'Emitiendo...' : 'Emitir NRE'}</span>
                </button>
              </div>
            </>
          ) : (
            <div className="md:col-span-2 flex items-center justify-between gap-2">
              <span className="text-[12px] text-[var(--studio-muted)]">
                Los ítems y cantidades se cargarán automáticamente desde la transferencia seleccionada.
              </span>
              <button type="submit" disabled={submitting} className={MOD09_BTN_PRIMARY}>
                <Truck className="w-4 h-4" />
                <span>{submitting ? 'Emitiendo...' : 'Emitir NRE'}</span>
              </button>
            </div>
          )}
        </div>
      </form>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] overflow-x-auto space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-[#6E8B14]" />
            <span>Registro de Notas de Remisión Emitidas</span>
          </h3>
          <span className="text-[12px] text-[var(--studio-muted)] tabular-nums">
            {remisionNotes.length} documentos
          </span>
        </div>

        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Remisión NRE</th>
              <th className="py-2 pr-3">Timbrado</th>
              <th className="py-2 pr-3">Traslado</th>
              <th className="py-2 pr-3">Chofer / Chapa</th>
              <th className="py-2 pr-3">Ítems</th>
              <th className="py-2 pr-3">Estado</th>
              <th className="py-2 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {remisionNotes.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-6 text-center text-[var(--studio-muted)]">
                  Aún no hay Notas de Remisión emitidas para esta empresa.
                </td>
              </tr>
            ) : (
              remisionNotes.map((rem) => (
                <tr
                  key={rem.remisionId}
                  className="border-b border-[var(--studio-border)]/50"
                >
                  <td className="py-2 pr-3 font-mono font-bold tabular-nums">
                    {rem.remisionNumber}
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums">{rem.timbradoNumber}</td>
                  <td className="py-2 pr-3 tabular-nums">
                    <div>{rem.transferStartDate} &rarr; {rem.transferEndDate}</div>
                    <div className="text-[11px] text-[var(--studio-muted)]">
                      Depto {rem.originDepartmentCode} &rarr; Depto {rem.destDepartmentCode}
                    </div>
                  </td>
                  <td className="py-2 pr-3">
                    <div className="font-semibold">{rem.driverName}</div>
                    <div className="text-[11px] font-mono text-[var(--studio-muted)]">
                      CI {rem.driverDocNumber} · {rem.vehiclePlate}
                    </div>
                  </td>
                  <td className="py-2 pr-3 tabular-nums">
                    {rem.lines.length} ({fmtMod09Num(rem.lines.reduce((s, l) => s + Number(l.quantity), 0), 2)} u.)
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-[6px] border text-[11px] font-bold ${STATUS_BADGE[rem.status]}`}
                    >
                      {rem.status}
                    </span>
                  </td>
                  <td className="py-2 text-right">
                    <div className="inline-flex flex-wrap gap-1.5 justify-end">
                      <button
                        type="button"
                        onClick={() => setPrintRem(rem)}
                        className={MOD09_BTN_SECONDARY}
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Imprimir</span>
                      </button>
                      {rem.status === 'EMITIDA' && (
                        <button
                          type="button"
                          onClick={() => void transition(rem.remisionId, 'EN_TRANSITO')}
                          className={MOD09_BTN_SECONDARY}
                        >
                          <Truck className="w-3.5 h-3.5" />
                          <span>En tránsito</span>
                        </button>
                      )}
                      {(rem.status === 'EMITIDA' || rem.status === 'EN_TRANSITO') && (
                        <>
                          <button
                            type="button"
                            onClick={() => void transition(rem.remisionId, 'ENTREGADA')}
                            className={MOD09_BTN_SECONDARY}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#6E8B14]" />
                            <span>Entregada</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void transition(rem.remisionId, 'ANULADA')}
                            className={MOD09_BTN_SECONDARY}
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Anular</span>
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
      {printRem && (
        <ErpPrintableDocumentModal
          open={Boolean(printRem)}
          onClose={() => setPrintRem(null)}
          kind="REMISION"
          company={company}
          documentNumber={printRem.remisionNumber}
          timbradoNumber={printRem.timbradoNumber}
          issueDate={printRem.issueDate}
          counterpartyName={printRem.recipientName || 'Destinatario de traslado interno'}
          counterpartyDoc={printRem.recipientTaxId}
          counterpartyAddress={printRem.destAddress}
          lines={printRem.lines.map((l) => ({
            code: l.itemCode,
            description: l.description,
            quantity: l.quantity,
          }))}
          remisionMeta={{
            reasonCode: printRem.reasonCode,
            transferStartDate: printRem.transferStartDate,
            transferEndDate: printRem.transferEndDate,
            originAddress: printRem.originAddress,
            destAddress: printRem.destAddress,
            driverName: printRem.driverName,
            driverDocNumber: printRem.driverDocNumber,
            vehiclePlate: printRem.vehiclePlate,
            trailerPlate: printRem.trailerPlate,
            status: printRem.status,
          }}
          remarks={printRem.remarks}
        />
      )}
    </div>
  );
}
