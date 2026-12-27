'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { PackagePlus, X } from 'lucide-react';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import type {
  InvBatchDto,
  InvBinLocationDto,
  InvItemDto,
  InvWarehouseDto,
} from '@/modules/inventory/mod09-shared';

const Mod09BulkReceiptPanel = dynamic(
  () =>
    import('@/components/erp/mod09/Mod09BulkReceiptPanel').then(
      (m) => m.Mod09BulkReceiptPanel
    ),
  {
    ssr: false,
    loading: () => (
      <div className="p-8 text-center text-[13px] text-[var(--studio-muted)]">
        Cargando formulario de recepción multi-lote...
      </div>
    ),
  }
);

export function PosGoodsReceiptModal({
  open,
  onClose,
  onCompleted,
}: {
  open: boolean;
  onClose: () => void;
  onCompleted: (message: string) => Promise<void>;
}) {
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<InvItemDto[]>([]);
  const [warehouses, setWarehouses] = useState<InvWarehouseDto[]>([]);
  const [bins, setBins] = useState<InvBinLocationDto[]>([]);
  const [batches, setBatches] = useState<InvBatchDto[]>([]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    sittoErpFetch<{
      items?: InvItemDto[];
      warehouses?: InvWarehouseDto[];
      bins?: InvBinLocationDto[];
      batches?: InvBatchDto[];
    }>('/api/v1/inventory/overview')
      .then((res) => {
        if (!active) return;
        setItems(res.items ?? []);
        setWarehouses((res.warehouses ?? []).filter((w) => w.isActive !== false));
        setBins(res.bins ?? []);
        setBatches(res.batches ?? []);
      })
      .catch(() => {
        // Silencioso; mostrará estado vacío si falla
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Cargar recepción de mercaderías desde PDV"
    >
      <div className="w-full sm:max-w-5xl max-h-[92dvh] rounded-t-[18px] sm:rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-ink)] flex flex-col overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <PackagePlus className="w-4 h-4 text-[#6E8B14] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-[16px] sm:text-[17px] font-bold truncate">
                Recepción de mercaderías en mostrador
              </h2>
              <p className="text-[12px] text-[var(--studio-muted)] truncate">
                Ingresá uno o varios artículos con sus lotes, vencimientos y depósito antes de vender o cerrar caja.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar recepción de mercaderías"
            className="min-w-[36px] min-h-[36px] rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-5">
          {loading ? (
            <div className="p-8 text-center text-[13px] text-[var(--studio-muted)]">
              Sincronizando artículos, depósitos y lotes...
            </div>
          ) : items.length === 0 || warehouses.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 text-center space-y-2">
              <p className="text-[13.5px] font-semibold text-[var(--studio-ink)]">
                Faltan artículos o almacenes activos en Inventario
              </p>
              <p className="text-[12.5px] text-[var(--studio-muted)]">
                Registrá al menos un artículo y un depósito en Inventario para cargar recepciones desde caja.
              </p>
            </div>
          ) : (
            <Mod09BulkReceiptPanel
              items={items}
              warehouses={warehouses}
              bins={bins}
              batches={batches}
              onCompleted={async (msg) => {
                await onCompleted(msg);
                onClose();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
