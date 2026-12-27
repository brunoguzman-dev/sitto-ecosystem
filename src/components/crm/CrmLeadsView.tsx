'use client';

import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Compass, Mail, MapPin, Phone, Plus, Search } from 'lucide-react';
import {
  CRM_DEFAULT_PAGE_SIZE,
  paginateCrmItems,
} from '@/modules/crm/crm-standalone-domain';
import { useCrmContext } from './CrmContextProvider';
import { CRM_BTN_PRIMARY, CRM_BTN_SECONDARY, CRM_CARD, CRM_INPUT } from './crm-ui-styles';

export function CrmLeadsView() {
  const {
    overview,
    loading,
    setQuickLeadOpen,
    setQualifyLeadBp,
    setSelectedOppId,
    connectInquiries,
    loadingConnectInquiries,
    loadConnectInquiries,
    importConnectInquiry,
  } = useCrmContext();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [showConnectPanel, setShowConnectPanel] = useState(false);

  const leads = useMemo(() => {
    const raw = (overview?.businessPartners ?? []).filter(
      (b) => b.bpType.toUpperCase() === 'LEAD'
    );
    const q = search.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((b) =>
      `${b.bpName} ${b.bpCode} ${b.phone ?? ''} ${b.email ?? ''} ${b.pyCityName ?? ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [overview, search]);

  const paged = useMemo(
    () => paginateCrmItems(leads, page, CRM_DEFAULT_PAGE_SIZE),
    [leads, page]
  );

  if (loading && !overview) {
    return <div className={`${CRM_CARD} h-48 animate-pulse`} aria-busy="true" />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
            Prospectos
          </h1>
          <p className="text-[13px] text-[var(--studio-muted)] tabular-nums">
            {leads.length} prospecto{leads.length === 1 ? '' : 's'} sin RUC obligatorio
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !showConnectPanel;
              setShowConnectPanel(next);
              if (next) void loadConnectInquiries();
            }}
            className={CRM_BTN_SECONDARY}
          >
            <Compass className="w-4 h-4" aria-hidden="true" />
            <span>Traer de Connect</span>
          </button>
          <button
            type="button"
            onClick={() => setQuickLeadOpen(true)}
            className={CRM_BTN_PRIMARY}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Nuevo prospecto</span>
          </button>
        </div>
      </div>

      {showConnectPanel && (
        <section
          aria-label="Consultas recibidas en Sitto Connect"
          className={`${CRM_CARD} p-4 space-y-3`}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14.5px] font-bold text-[var(--studio-ink)]">
              Consultas recibidas en Connect
            </h2>
            <button
              type="button"
              onClick={() => void loadConnectInquiries()}
              disabled={loadingConnectInquiries}
              className="text-[12px] font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
            >
              {loadingConnectInquiries ? 'Actualizando...' : 'Actualizar'}
            </button>
          </div>
          {loadingConnectInquiries && connectInquiries.length === 0 ? (
            <p className="text-[12.5px] text-[var(--studio-muted)]">Buscando consultas...</p>
          ) : connectInquiries.length === 0 ? (
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              No tenés consultas pendientes en tu bandeja de aliado de Connect.
            </p>
          ) : (
            <div className="divide-y divide-[var(--studio-border)]">
              {connectInquiries.map((inq) => (
                <div
                  key={inq.confirmationId}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[13.5px] font-semibold text-[var(--studio-ink)] truncate">
                      {inq.clientName}{' '}
                      <span className="font-mono text-[11.5px] text-[var(--studio-muted)]">
                        {inq.attributionCode}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--studio-muted)] truncate">
                      {inq.listingTitle}
                      {inq.clientHandle ? ` · @${inq.clientHandle.replace(/^@/, '')}` : ''}
                    </p>
                  </div>
                  {inq.alreadyImported ? (
                    <span className="px-2.5 py-1 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[11.5px] font-semibold text-[var(--studio-body)] self-start sm:self-center">
                      En Pipeline
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void importConnectInquiry(inq)}
                      className={`${CRM_BTN_PRIMARY} min-h-[34px] px-3 text-[12px] self-start sm:self-center`}
                    >
                      Importar como prospecto
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="relative max-w-md">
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
          placeholder="Buscar por nombre, teléfono o ciudad..."
          aria-label="Buscar prospectos"
          className={`${CRM_INPUT} pl-9`}
        />
      </div>

      {paged.items.length === 0 ? (
        <div className={`${CRM_CARD} p-8 text-center space-y-3`}>
          <p className="text-[13.5px] text-[var(--studio-muted)]">
            No tenés prospectos cargados con este criterio.
          </p>
          <button
            type="button"
            onClick={() => setQuickLeadOpen(true)}
            className={CRM_BTN_PRIMARY}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Cargar primer prospecto</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {paged.items.map((lead) => {
            const linkedOpp = overview?.opportunities.find(
              (o) => o.bpId === lead.bpId && o.status === 'OPEN'
            );
            return (
              <article key={lead.bpId} className={`${CRM_CARD} p-4 flex flex-col justify-between gap-3`}>
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-[15px] font-bold text-[var(--studio-ink)] truncate">
                        {lead.bpName}
                      </h2>
                      <span className="text-[11.5px] font-mono text-[var(--studio-muted)]">
                        {lead.bpCode}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-[12.5px] text-[var(--studio-body)]">
                    {lead.phone && (
                      <div className="flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" aria-hidden="true" />
                        <a
                          href={`tel:${lead.phone.replace(/\s+/g, '')}`}
                          className="font-mono text-[12.5px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                        >
                          {lead.phone}
                        </a>
                      </div>
                    )}
                    {lead.email && (
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Mail className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" aria-hidden="true" />
                        <a
                          href={`mailto:${lead.email}`}
                          className="truncate hover:text-[#6E8B14] hover:underline"
                        >
                          {lead.email}
                        </a>
                      </div>
                    )}
                    {lead.pyCityName && (
                      <div className="flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" aria-hidden="true" />
                        <span>{lead.pyCityName}</span>
                      </div>
                    )}
                  </div>

                  {lead.remarks && (
                    <p className="text-[12px] text-[var(--studio-muted)] line-clamp-2">
                      {lead.remarks}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-[var(--studio-border)]/70">
                  <button
                    type="button"
                    onClick={() => setQualifyLeadBp(lead)}
                    className={`${CRM_BTN_PRIMARY} flex-1 min-h-[42px] sm:min-h-[36px] text-[12.5px]`}
                  >
                    Calificar
                  </button>
                  {linkedOpp && (
                    <button
                      type="button"
                      onClick={() => setSelectedOppId(linkedOpp.oppId)}
                      className={`${CRM_BTN_SECONDARY} min-h-[42px] sm:min-h-[36px] text-[12.5px]`}
                    >
                      Ver ficha
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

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
