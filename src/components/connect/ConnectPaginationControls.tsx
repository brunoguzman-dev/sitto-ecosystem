'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { ConnectAdminPaginationDto } from '@/modules/connect/connect-domain';

export type PaginationViewMode = 'PAGES' | 'LOAD_MORE';

export interface ConnectPaginationControlsProps {
  pagination: ConnectAdminPaginationDto;
  loadedCount: number;
  mode: PaginationViewMode;
  onModeChange: (nextMode: PaginationViewMode) => void;
  onPageChange: (nextPage: number) => void;
  onLoadMore: () => void;
  onLimitChange: (nextLimit: number) => void;
  loading?: boolean;
  itemLabel?: string;
}

export function ConnectPaginationControls({
  pagination,
  loadedCount,
  mode,
  onModeChange,
  onPageChange,
  onLoadMore,
  onLimitChange,
  loading = false,
  itemLabel = 'registros',
}: ConnectPaginationControlsProps) {
  const { totalCount, limit, offset, page, totalPages, hasMore } = pagination;
  if (totalCount === 0) return null;

  const rangeStart = mode === 'LOAD_MORE' ? 1 : Math.min(totalCount, offset + 1);
  const rangeEnd =
    mode === 'LOAD_MORE'
      ? Math.min(totalCount, loadedCount)
      : Math.min(totalCount, offset + loadedCount);

  const remaining = Math.max(0, totalCount - rangeEnd);

  const visiblePages: number[] = [];
  if (totalPages <= 5) {
    for (let p = 1; p <= totalPages; p += 1) visiblePages.push(p);
  } else {
    const start = Math.max(1, Math.min(totalPages - 4, page - 2));
    for (let p = start; p < start + 5; p += 1) visiblePages.push(p);
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-[var(--studio-border)] text-xs">
      <div className="flex flex-wrap items-center gap-2 text-[var(--studio-muted)] tabular-nums">
        <span>
          Mostrando{' '}
          <strong className="text-[var(--studio-ink)]">
            {rangeStart}–{rangeEnd}
          </strong>{' '}
          de <strong className="text-[var(--studio-ink)]">{totalCount}</strong>{' '}
          {itemLabel}
        </span>

        <div
          role="group"
          aria-label="Modo de paginación"
          className="inline-flex rounded-md border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-0.5 text-[11px]"
        >
          <button
            type="button"
            onClick={() => onModeChange('PAGES')}
            className={`min-h-[40px] px-3 py-1 rounded font-semibold transition-colors ${
              mode === 'PAGES'
                ? 'bg-[#6E8B14] text-white'
                : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
            }`}
          >
            Páginas
          </button>
          <button
            type="button"
            onClick={() => onModeChange('LOAD_MORE')}
            className={`min-h-[40px] px-3 py-1 rounded font-semibold transition-colors ${
              mode === 'LOAD_MORE'
                ? 'bg-[#6E8B14] text-white'
                : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
            }`}
          >
            Mostrar más
          </button>
        </div>

        <select
          aria-label="Elementos por lote"
          value={limit}
          onChange={(e) => onLimitChange(Number(e.target.value) || 15)}
          className="min-h-[40px] px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[11px] font-semibold text-[var(--studio-ink)] tabular-nums"
        >
          <option value={10}>10 / lote</option>
          <option value={15}>15 / lote</option>
          <option value={25}>25 / lote</option>
          <option value={50}>50 / lote</option>
        </select>
      </div>

      {mode === 'PAGES' ? (
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={loading || page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label="Página anterior"
            className="min-h-[40px] px-2.5 rounded-md border border-[var(--studio-border)] hover:border-[#6E8B14] disabled:opacity-45 text-[11px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-0.5"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Anterior</span>
          </button>

          {visiblePages.map((p) => (
            <button
              key={p}
              type="button"
              disabled={loading}
              onClick={() => onPageChange(p)}
              aria-current={p === page ? 'page' : undefined}
              className={`min-h-[40px] min-w-[40px] px-2 rounded-md text-[11px] font-semibold tabular-nums transition-colors ${
                p === page
                  ? 'bg-[#6E8B14] text-white'
                  : 'border border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
              }`}
            >
              {p}
            </button>
          ))}

          <button
            type="button"
            disabled={loading || page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            aria-label="Página siguiente"
            className="min-h-[40px] px-2.5 rounded-md border border-[var(--studio-border)] hover:border-[#6E8B14] disabled:opacity-45 text-[11px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-0.5"
          >
            <span className="hidden sm:inline">Siguiente</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          {hasMore ? (
            <button
              type="button"
              disabled={loading}
              onClick={onLoadMore}
              className="min-h-[40px] px-3 rounded-md bg-[#6E8B14] hover:bg-[#5E7810] disabled:opacity-50 text-[11px] font-semibold text-white inline-flex items-center gap-1 tabular-nums"
            >
              <Plus className="w-3 h-3" />
              <span>
                {loading
                  ? 'Cargando...'
                  : `Mostrar más (+${Math.min(limit, remaining)})`}
              </span>
            </button>
          ) : (
            <span className="text-[11px] font-medium text-[#495F08] dark:text-[#B4D927]">
              Todos los {itemLabel} cargados
            </span>
          )}
        </div>
      )}
    </div>
  );
}
