'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  MessageCircle,
  Pencil,
  Plus,
  Search,
} from 'lucide-react';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import {
  CRM_DEFAULT_PAGE_SIZE,
  buildCrmContactsCsv,
  buildWhatsAppCommercialUrl,
  formatCrmMoney,
  paginateCrmItems,
  type CrmBusinessPartnerSummaryDto,
} from '@/modules/crm/crm-standalone-domain';
import { CrmContactDetailDrawer } from './CrmContactDetailDrawer';
import { useCrmContext } from './CrmContextProvider';
import { CRM_BTN_SECONDARY, CRM_CARD, CRM_INPUT } from './crm-ui-styles';

type ContactTab = 'ALL' | 'CUSTOMER' | 'LEAD';

export function CrmContactsView() {
  const {
    overview,
    loading,
    isLocalFallback,
    setQualifyLeadBp,
    setSelectedOppId,
    openNewOpportunityModal,
  } = useCrmContext();
  const [tab, setTab] = useState<ContactTab>('ALL');
  const [search, setSearch] = useState('');
  const [salespersonFilter, setSalespersonFilter] = useState('');
  const [page, setPage] = useState(1);
  const [detailBpId, setDetailBpId] = useState<number | null>(null);
  const handleCloseDetail = useCallback(() => setDetailBpId(null), []);
  const [serverContacts, setServerContacts] = useState<{
    contacts: CrmBusinessPartnerSummaryDto[];
    totalCount: number;
    page: number;
    totalPages: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    if (isLocalFallback || !overview) {
      setServerContacts(null);
      return;
    }
    const params = new URLSearchParams({
      bpType: tab,
      page: String(page),
      pageSize: String(CRM_DEFAULT_PAGE_SIZE),
    });
    if (salespersonFilter) params.set('salespersonId', salespersonFilter);
    if (search.trim()) params.set('search', search.trim());

    void sittoErpFetch<{
      contacts: CrmBusinessPartnerSummaryDto[];
      totalCount: number;
      page: number;
      totalPages: number;
    }>(`/api/v1/crm/contacts?${params.toString()}`)
      .then((res) => {
        if (active && Array.isArray(res.contacts)) {
          setServerContacts({
            contacts: res.contacts,
            totalCount: res.totalCount ?? res.contacts.length,
            page: res.page ?? page,
            totalPages: Math.max(1, res.totalPages ?? 1),
          });
        }
      })
      .catch(() => {
        if (active) setServerContacts(null);
      });
    return () => {
      active = false;
    };
  }, [isLocalFallback, overview, page, salespersonFilter, search, tab]);

  const detailBp = useMemo(() => {
    if (detailBpId === null) return null;
    return (
      serverContacts?.contacts.find((b) => b.bpId === detailBpId) ??
      overview?.businessPartners.find((b) => b.bpId === detailBpId) ??
      null
    );
  }, [serverContacts, overview?.businessPartners, detailBpId]);

  const filteredLocal = useMemo(() => {
    const raw = (overview?.businessPartners ?? []).filter(
      (bp) => bp.bpType.toUpperCase() !== 'VENDOR'
    );
    const spOppIds = salespersonFilter
      ? new Set(
          (overview?.opportunities ?? [])
            .filter((o) => o.salespersonId === Number(salespersonFilter))
            .map((o) => o.bpId)
        )
      : null;
    const q = search.trim().toLowerCase();
    return raw.filter((bp) => {
      if (tab !== 'ALL' && bp.bpType.toUpperCase() !== tab) return false;
      if (spOppIds && !spOppIds.has(bp.bpId)) return false;
      if (!q) return true;
      return `${bp.bpName} ${bp.bpCode} ${bp.taxId ?? ''} ${bp.phone ?? ''} ${bp.email ?? ''} ${bp.pyCityName ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [overview, salespersonFilter, tab, search]);

  const localPaged = useMemo(
    () => paginateCrmItems(filteredLocal, page, CRM_DEFAULT_PAGE_SIZE),
    [filteredLocal, page]
  );

  const filtered = serverContacts ? serverContacts.contacts : filteredLocal;
  const paged = serverContacts
    ? {
        items: serverContacts.contacts,
        page: serverContacts.page,
        totalItems: serverContacts.totalCount,
        totalPages: serverContacts.totalPages,
      }
    : localPaged;

  const handleExportCsv = async () => {
    let exportRows = filtered;
    if (!isLocalFallback && overview && paged.totalItems > filtered.length) {
      try {
        const params = new URLSearchParams({ page: '1', pageSize: '100' });
        if (tab !== 'ALL') params.set('bpType', tab);
        if (salespersonFilter) params.set('salespersonId', salespersonFilter);
        if (search.trim()) params.set('search', search.trim());
        const res = await sittoErpFetch<{ contacts: CrmBusinessPartnerSummaryDto[] }>(
          `/api/v1/crm/contacts?${params.toString()}`
        );
        if (Array.isArray(res.contacts) && res.contacts.length > 0) {
          exportRows = res.contacts;
        }
      } catch {
        // Fallback a la página actual
      }
    }
    const csv = buildCrmContactsCsv(exportRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sitto-crm-contactos-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !overview) {
    return <div className={`${CRM_CARD} h-48 animate-pulse`} aria-busy="true" />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
        <div className="space-y-1">
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
            Contactos y empresas
          </h1>
          <p className="text-[13px] text-[var(--studio-muted)] tabular-nums">
            Directorio compartido de clientes y prospectos ({paged.totalItems})
          </p>
        </div>
        {filtered.length > 0 && (
          <button
            type="button"
            onClick={handleExportCsv}
            className={`${CRM_BTN_SECONDARY} self-start sm:self-auto`}
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Exportar CSV</span>
          </button>
        )}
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

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
          {(overview?.teamMembers ?? []).length > 0 && (
            <select
              aria-label="Filtrar contactos por vendedor"
              value={salespersonFilter}
              onChange={(e) => {
                setSalespersonFilter(e.target.value);
                setPage(1);
              }}
              className={`${CRM_INPUT} sm:w-48`}
            >
              <option value="">Todos los vendedores</option>
              {(overview?.teamMembers ?? []).map((tm) => (
                <option key={tm.userId} value={tm.userId}>
                  {tm.fullName}
                </option>
              ))}
            </select>
          )}
          <div className="relative w-full sm:w-64">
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
            const waUrl = buildWhatsAppCommercialUrl(bp.phone);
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
                  {waUrl && (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Escribir por WhatsApp a ${bp.bpName}`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766]"
                    >
                      <MessageCircle className="w-3 h-3" aria-hidden="true" />
                      <span>WhatsApp</span>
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
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDetailBpId(bp.bpId)}
                    className={`${CRM_BTN_SECONDARY} min-h-[40px] text-[12px]`}
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Gestionar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openNewOpportunityModal(bp.bpId)}
                    className={`${CRM_BTN_SECONDARY} min-h-[40px] text-[12px]`}
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Oportunidad</span>
                  </button>
                  {bp.bpType === 'LEAD' && (
                    <button
                      type="button"
                      onClick={() => setQualifyLeadBp(bp)}
                      className={`${CRM_BTN_SECONDARY} min-h-[40px] text-[12px]`}
                    >
                      Calificar
                    </button>
                  )}
                  {opps[0] && (
                    <button
                      type="button"
                      onClick={() => setSelectedOppId(opps[0].oppId)}
                      className={`${CRM_BTN_SECONDARY} min-h-[40px] text-[12px]`}
                    >
                      Ver negocio ({opps.length})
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
              <th className="py-3 px-4 font-semibold text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {paged.items.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-[var(--studio-muted)]">
                  No se encontraron contactos.
                </td>
              </tr>
            ) : (
              paged.items.map((bp) => {
                const opps = (overview?.opportunities ?? []).filter((o) => o.bpId === bp.bpId);
                const totalLc = opps.reduce((s, o) => s + (Number(o.potentialAmtLc) || 0), 0);
                const waUrl = buildWhatsAppCommercialUrl(bp.phone);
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
                      <div className="flex items-center gap-2">
                        <span className="truncate max-w-[180px]">{bp.phone || bp.email || '—'}</span>
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Escribir por WhatsApp a ${bp.bpName}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] shrink-0"
                          >
                            <MessageCircle className="w-3 h-3" aria-hidden="true" />
                            <span>WA</span>
                          </a>
                        )}
                      </div>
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
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailBpId(bp.bpId)}
                          className="px-2.5 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-ink)] cursor-pointer"
                        >
                          Gestionar
                        </button>
                        <button
                          type="button"
                          onClick={() => openNewOpportunityModal(bp.bpId)}
                          aria-label={`Nueva oportunidad para ${bp.bpName}`}
                          className="px-2.5 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[#495F08] dark:text-[#CBE766] cursor-pointer"
                        >
                          + Oportunidad
                        </button>
                      </div>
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

      <CrmContactDetailDrawer bp={detailBp} onClose={handleCloseDetail} />
    </div>
  );
}
