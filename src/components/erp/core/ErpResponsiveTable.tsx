'use client';

import React from 'react';

export interface ErpResponsiveColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  headerClassName?: string;
  cellClassName?: string;
  mobileLabel?: string;
  hideOnMobile?: boolean;
  mobileFullWidth?: boolean;
  mobileNoTruncate?: boolean;
  render: (row: T, index: number) => React.ReactNode;
}

export interface ErpResponsiveTableProps<T> {
  rows: readonly T[];
  columns: readonly ErpResponsiveColumn<T>[];
  rowKey: (row: T, index: number) => string | number;
  emptyText?: string;
  tableClassName?: string;
  mobileTitle: (row: T, index: number) => React.ReactNode;
  mobileSubtitle?: (row: T, index: number) => React.ReactNode;
  mobileBadge?: (row: T, index: number) => React.ReactNode;
  mobileActions?: (row: T, index: number) => React.ReactNode;
}

/**
 * Tabla operativa responsiva para Sitto ERP (Precision Studio v4.0):
 * - En `md+` renderiza tabla tabular compacta con overflow horizontal controlado.
 * - En `<768px` (375px mobile-first) renderiza tarjetas limpias con borde hairline 1px,
 *   sin desbordamiento lateral y acciones táctiles de >= 40px.
 */
export function ErpResponsiveTable<T>({
  rows,
  columns,
  rowKey,
  emptyText = 'Sin registros para mostrar.',
  tableClassName = 'w-full text-[12.5px] border-collapse',
  mobileTitle,
  mobileSubtitle,
  mobileBadge,
  mobileActions,
}: ErpResponsiveTableProps<T>) {
  if (rows.length === 0) {
    return (
      <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-4 py-6 text-center text-[13px] text-[var(--studio-muted)]">
        {emptyText}
      </div>
    );
  }

  return (
    <>
      <div className="hidden md:block overflow-x-auto">
        <table className={tableClassName}>
          <thead>
            <tr className="text-left border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`py-2 pr-3 font-semibold ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                        ? 'text-center'
                        : 'text-left'
                  } ${col.headerClassName ?? ''}`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => (
              <tr
                key={rowKey(row, idx)}
                className="border-b border-[var(--studio-border)]/60 last:border-b-0"
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`py-2 pr-3 ${
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left'
                    } ${col.cellClassName ?? ''}`}
                  >
                    {col.render(row, idx)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="md:hidden space-y-2.5">
        {rows.map((row, idx) => {
          const subtitle = mobileSubtitle?.(row, idx);
          const badge = mobileBadge?.(row, idx);
          const actions = mobileActions?.(row, idx);
          const detailCols = columns.filter((c) => !c.hideOnMobile);
          return (
            <div
              key={rowKey(row, idx)}
              className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-semibold text-[var(--studio-ink)] truncate">
                    {mobileTitle(row, idx)}
                  </div>
                  {subtitle ? (
                    <div className="text-[12px] text-[var(--studio-muted)] mt-0.5 truncate">
                      {subtitle}
                    </div>
                  ) : null}
                </div>
                {badge ? <div className="shrink-0">{badge}</div> : null}
              </div>

              {detailCols.length > 0 && (
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-2 border-t border-[var(--studio-border)]/70 text-[12px]">
                  {detailCols.map((col) => (
                    <div
                      key={col.key}
                      className={`min-w-0 ${col.mobileFullWidth ? 'col-span-2' : ''}`}
                    >
                      <dt className="text-[11px] text-[var(--studio-muted)] truncate">
                        {col.mobileLabel ?? col.header}
                      </dt>
                      <dd
                        className={`text-[var(--studio-ink)] ${
                          col.mobileNoTruncate ? 'min-w-0 break-words' : 'truncate'
                        }`}
                      >
                        {col.render(row, idx)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}

              {actions ? (
                <div className="pt-2 border-t border-[var(--studio-border)]/70 flex flex-wrap items-center justify-end gap-2 [&>*]:min-h-[40px]">
                  {actions}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </>
  );
}
