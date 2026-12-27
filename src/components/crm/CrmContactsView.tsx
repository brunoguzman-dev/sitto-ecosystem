'use client';

import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import {
  CRM_DEFAULT_PAGE_SIZE,
  formatCrmMoney,
  paginateCrmItems,
} from '@/modules/crm/crm-standalone-domain';
import { useCrmContext } from './CrmContextProvider';
import { CRM_BTN_SECONDARY, CRM_CARD, CRM_INPUT } from './crm-ui-styles';

type ContactTab = 'ALL' | 'CUSTOMER' | 'LEAD';

export function CrmContactsView() {
  const { overview, loading, setQualifyLeadBp, setSelectedOppId } = useCrmContext();
  const [tab, setTab] = useState<ContactTab>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const raw = overview?.businessPartners ?? [];
    const q = search.trim().toLowerCase();
    return raw.filter((bp) => {
      if (tab !== 'ALL' && bp.bpType.toUpperCase() !== tab) return false;
      if (!q) return true;
      return `${bp.bpName} ${bp.bpCode} ${bp.taxId ?? ''} ${bp.phone ?? ''} ${bp.email ?? ''} ${bp.pyCityName ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [overview, tab, search]);

  const paged = useMemo(
    () => paginateCrmItems(filtered, page, CRM_DEFAULT_PAGE_SIZE),
    [filtered, page]
  );

  if (loading && !overview) {
    return <div className={`${CRM_CARD} h-48 animate-pulse`} aria-busy="true" />;
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h1 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
          Contactos y empresas
        </h1>
        <p className="text-[13px] text-[var(--studio-muted)] tabular-nums">
          Directorio compartido de clientes y prospectos ({filtered.length})
        </p>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="grid grid-cols-3 w-full sm:w-auto sm:inline-flex rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-0.5">
          {(
            [
              { id: 'ALL', label: 'Todos' },
              { id: 'CUSTOMER', label: 'Clientes' },
              { id: 'LEAD', label: 'Prospectos' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setPage(1);
              }}
              className={`min-h-[40px] sm:min-h-[34px] px-3 rounded-[7px] text-[12.5px] font-semibold transition-colors cursor-pointer ${
                tab === t.id
                  ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                  : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search
            className="w-4 h-4 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Buscar nombre, RUC o ciudad..."
            aria-label="Buscar contactos"
            className={`${CRM_INPUT} pl-9`}
          />
        </div>
      </div>

      {/* Móvil: tarjetas compactas */}
      <div className="md:hidden space-y-2.5">
        {paged.items.length === 0 ? (
          <div className={`${CRM_CARD} p-6 text-center text-[13px] text-[var(--studio-muted)]`}>
            No se encontraron contactos.
          </div>
        ) : (
          paged.items.map((bp) => {
            const opps = (overview?.opportunities ?? []).filter((o) => o.bpId === bp.bpId);
            return (
              <article key={bp.bpId} className={`${CRM_CARD} p-4 space-y-2.5`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold text-[var(--studio-ink)] truncate">
                      {bp.bpName}
                    </div>
                    <div className="text-[12px] font-mono text-[var(--studio-muted)]">
                      {bp.taxId ?? bp.bpCode}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[11px] font-semibold text-[var(--studio-body)] shrink-0">
                    {bp.bpType === 'LEAD' ? 'Prospecto' : 'Cliente'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-[var(--studio-body)]">
                  {bp.pyCityName && <span>{bp.pyCityName}</span>}
                  {bp.phone && (
                    <a
                      href={`tel:${bp.phone.replace(/\s+/g, '')}`}
                      className="font-mono font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                    >
                      {bp.phone}
                    </a>
                  )}
                  {!bp.phone && bp.email && (
                    <a href={`mailto:${bp.email}`} className="truncate hover:underline">
                      {bp.email}
                    </a>
                  )}
                  {!bp.pyCityName && !bp.phone && !bp.email && (
                    <span className="text-[var(--studio-muted)]">Sin datos de contacto</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {bp.bpType === 'LEAD' && (
                    <button
                      type="button"
                      onClick={() => setQualifyLeadBp(bp)}
                      className={`${CRM_BTN_SECONDARY} min-h-[40px] text-[12px] flex-1`}
                    >
                      Calificar
                    </button>
                  )}
                  {opps[0] && (
                    <button
                      type="button"
                      onClick={() => setSelectedOppId(opps[0].oppId)}
                      className={`${CRM_BTN_SECONDARY} min-h-[40px] text-[12px] flex-1`}
                    >
                      Ver oportunidad ({opps.length})
                    </button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Desktop: tabla limpia */}
      <div className={`hidden md:block ${CRM_CARD} overflow-x-auto`}>
        <table className="w-full text-[13px] text-left">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)] text-[12px]">
              <th className="py-3 px-4 font-semibold">Nombre / Razón social</th>
              <th className="py-3 px-4 font-semibold">Tipo</th>
              <th className="py-3 px-4 font-semibold">RUC / Código</th>
              <th className="py-3 px-4 font-semibold">Ciudad</th>
              <th className="py-3 px-4 font-semibold">Contacto</th>
              <th className="py-3 px-4 font-semibold text-right">Negocios</th>
            </tr>
          </thead>
          <tbody>
            {paged.items.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-[var(--studio-muted)]">
                  No se encontraron contactos.
                </td>
              </tr>
            ) : (
              paged.items.map((bp) => {
                const opps = (overview?.opportunities ?? []).filter((o) => o.bpId === bp.bpId);
                const totalLc = opps.reduce((s, o) => s + (Number(o.potentialAmtLc) || 0), 0);
                return (
                  <tr
                    key={bp.bpId}
                    className="border-b border-[var(--studio-border)]/70 last:border-b-0 hover:bg-[var(--studio-elevated)]/40"
                  >
                    <td className="py-3 px-4 font-semibold text-[var(--studio-ink)]">{bp.bpName}</td>
                    <td className="py-3 px-4 text-[var(--studio-body)]">
                      {bp.bpType === 'LEAD' ? 'Prospecto' : 'Cliente'}
                    </td>
                    <td className="py-3 px-4 font-mono text-[12px] text-[var(--studio-muted)]">
                      {bp.taxId ?? bp.bpCode}
                    </td>
                    <td className="py-3 px-4 text-[var(--studio-body)]">
                      {bp.pyCityName ?? '—'}
                    </td>
                    <td className="py-3 px-4 text-[var(--studio-body)]">
                      {bp.phone || bp.email || '—'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-[var(--studio-ink)] whitespace-nowrap">
                      {opps.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setSelectedOppId(opps[0].oppId)}
                          className="font-semibold hover:text-[#6E8B14] cursor-pointer"
                        >
                          {opps.length} · {formatCrmMoney(totalLc, 'PYG')}
                        </button>
                      ) : bp.bpType === 'LEAD' ? (
                        <button
                          type="button"
                          onClick={() => setQualifyLeadBp(bp)}
                          className="text-[12px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline cursor-pointer"
                        >
                          Calificar
                        </button>
                      ) : (
                        '0'
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {paged.totalPages > 1 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] text-[var(--studio-muted)] tabular-nums">
          <span>
            Página {paged.page} de {paged.totalPages}
          </span>
          <div className="grid grid-cols-2 sm:flex items-center gap-1.5">
            <button
              type="button"
              disabled={paged.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className={CRM_BTN_SECONDARY}
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Anterior</span>
            </button>
            <button
              type="button"
              disabled={paged.page >= paged.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className={CRM_BTN_SECONDARY}
            >
              <span>Siguiente</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
