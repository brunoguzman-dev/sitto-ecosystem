'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { sittoErpFetch } from '@/lib/sitto-http-client';
import {
  CRM_DEFAULT_PAGE_SIZE,
  buildCrmContactsCsv,
  buildWhatsAppCommercialUrl,
  paginateCrmItems,
  parseCrmLeadsCsv,
  type CrmBusinessPartnerSummaryDto,
} from '@/modules/crm/crm-standalone-domain';
import { useCrmContext } from './CrmContextProvider';
import { CRM_BTN_PRIMARY, CRM_BTN_SECONDARY, CRM_CARD, CRM_INPUT, CRM_LABEL } from './crm-ui-styles';

export function CrmLeadsView() {
  const {
    overview,
    loading,
    isLocalFallback,
    setQuickLeadOpen,
    setQualifyLeadBp,
    setSelectedOppId,
    connectInquiries,
    loadingConnectInquiries,
    loadConnectInquiries,
    importConnectInquiry,
    importCsvLeads,
  } = useCrmContext();
  const [search, setSearch] = useState('');
  const [salespersonFilter, setSalespersonFilter] = useState('');
  const [page, setPage] = useState(1);
  const [showConnectPanel, setShowConnectPanel] = useState(false);
  const [scopedLeads, setScopedLeads] = useState<{
    leads: CrmBusinessPartnerSummaryDto[];
    totalCount: number;
    page: number;
    totalPages: number;
  } | null>(null);

  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvSkipDuplicates, setCsvSkipDuplicates] = useState(true);
  const [csvCreateOpp, setCsvCreateOpp] = useState(true);
  const [importingCsv, setImportingCsv] = useState(false);
  const [importResult, setImportResult] = useState<{
    importedCount: number;
    skippedDuplicates: number;
    errors: Array<{ rowNumber: number; message: string }>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    if (isLocalFallback || !overview) {
      setScopedLeads(null);
      return;
    }
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(CRM_DEFAULT_PAGE_SIZE),
    });
    if (salespersonFilter) params.set('salespersonId', salespersonFilter);
    if (search.trim()) params.set('search', search.trim());

    const baseLeadsUrl = '/api/v1/crm/leads';
    void sittoErpFetch<{
      leads: CrmBusinessPartnerSummaryDto[];
      totalCount: number;
      page: number;
      totalPages: number;
    }>(`${baseLeadsUrl}?${params.toString()}`)
      .then((res) => {
        if (active && Array.isArray(res.leads)) {
          setScopedLeads({
            leads: res.leads,
            totalCount: res.totalCount ?? res.leads.length,
            page: res.page ?? page,
            totalPages: Math.max(1, res.totalPages ?? 1),
          });
        }
      })
      .catch(() => {
        if (active) setScopedLeads(null);
      });
    return () => {
      active = false;
    };
  }, [isLocalFallback, overview, page, salespersonFilter, search]);

  const localLeads = useMemo(() => {
    const raw = (overview?.businessPartners ?? []).filter(
      (b) => b.bpType.toUpperCase() === 'LEAD'
    );
    const spOppIds = salespersonFilter
      ? new Set(
          (overview?.opportunities ?? [])
            .filter((o) => o.salespersonId === Number(salespersonFilter))
            .map((o) => o.bpId)
        )
      : null;
    const q = search.trim().toLowerCase();
    return raw.filter((b) => {
      if (spOppIds && !spOppIds.has(b.bpId)) return false;
      if (!q) return true;
      return `${b.bpName} ${b.bpCode} ${b.phone ?? ''} ${b.email ?? ''} ${b.pyCityName ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [overview, salespersonFilter, search]);

  const localPaged = useMemo(
    () => paginateCrmItems(localLeads, page, CRM_DEFAULT_PAGE_SIZE),
    [localLeads, page]
  );

  const leads = scopedLeads ? scopedLeads.leads : localLeads;
  const paged = scopedLeads
    ? {
        items: scopedLeads.leads,
        page: scopedLeads.page,
        totalItems: scopedLeads.totalCount,
        totalPages: scopedLeads.totalPages,
      }
    : localPaged;

  const csvPreview = useMemo(() => {
    if (!csvText.trim()) return null;
    return parseCrmLeadsCsv(csvText, 100);
  }, [csvText]);

  const handleExportCsv = async () => {
    let exportRows = leads;
    if (!isLocalFallback && overview && paged.totalItems > leads.length) {
      try {
        const params = new URLSearchParams({ page: '1', pageSize: '100' });
        if (salespersonFilter) params.set('salespersonId', salespersonFilter);
        if (search.trim()) params.set('search', search.trim());
        const res = await sittoErpFetch<{ leads: CrmBusinessPartnerSummaryDto[] }>(
          `/api/v1/crm/leads?${params.toString()}`
        );
        if (Array.isArray(res.leads) && res.leads.length > 0) {
          exportRows = res.leads;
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
    a.download = `sitto-crm-prospectos-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvFile = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setImportResult(null);
  };

  const handleRunCsvImport = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!csvText.trim()) return;
    setImportingCsv(true);
    const res = await importCsvLeads({
      csvText,
      skipDuplicates: csvSkipDuplicates,
      createOpportunity: csvCreateOpp,
    });
    setImportingCsv(false);
    setImportResult({
      importedCount: res.importedCount,
      skippedDuplicates: res.skippedDuplicates,
      errors: res.errors,
    });
    if (res.ok && res.importedCount > 0 && res.errors.length === 0) {
      setCsvText('');
    }
  };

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
            {paged.totalItems} prospecto{paged.totalItems === 1 ? '' : 's'} sin RUC obligatorio
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
            onClick={() => {
              setImportResult(null);
              setCsvModalOpen(true);
            }}
            className={CRM_BTN_SECONDARY}
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>Importar CSV</span>
          </button>
          {leads.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className={CRM_BTN_SECONDARY}
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Exportar CSV</span>
            </button>
          )}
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

      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="relative flex-1 max-w-md">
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
        {(overview?.teamMembers ?? []).length > 0 && (
          <select
            aria-label="Filtrar prospectos por vendedor"
            value={salespersonFilter}
            onChange={(e) => {
              setSalespersonFilter(e.target.value);
              setPage(1);
            }}
            className={`${CRM_INPUT} sm:w-56`}
          >
            <option value="">Todos los vendedores</option>
            {(overview?.teamMembers ?? []).map((tm) => (
              <option key={tm.userId} value={tm.userId}>
                {tm.fullName}
              </option>
            ))}
          </select>
        )}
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
            const waUrl = buildWhatsAppCommercialUrl(lead.phone);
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
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Phone className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" aria-hidden="true" />
                          <a
                            href={`tel:${lead.phone.replace(/\s+/g, '')}`}
                            className="font-mono text-[12.5px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline truncate"
                          >
                            {lead.phone}
                          </a>
                        </div>
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Escribir por WhatsApp a ${lead.bpName}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] shrink-0"
                          >
                            <MessageCircle className="w-3 h-3" aria-hidden="true" />
                            <span>WhatsApp</span>
                          </a>
                        )}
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

      {csvModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="crm-csv-modal-title"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) setCsvModalOpen(false);
          }}
        >
          <div className="w-full sm:max-w-xl max-h-[92dvh] flex flex-col rounded-t-[18px] sm:rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[var(--studio-border)]">
              <h2 id="crm-csv-modal-title" className="text-[17px] font-bold text-[var(--studio-ink)]">
                Importar prospectos desde CSV
              </h2>
              <button
                type="button"
                onClick={() => setCsvModalOpen(false)}
                aria-label="Cerrar importación CSV"
                className="min-w-[40px] min-h-[40px] rounded-[8px] inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRunCsvImport} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="crm-csv-file" className={CRM_LABEL}>
                  Subir archivo (.csv) o pegar columnas separadas por coma / punto y coma
                </label>
                <input
                  id="crm-csv-file"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvFile}
                  className="block w-full text-[12.5px] text-[var(--studio-body)] file:mr-3 file:py-2 file:px-3 file:rounded-[8px] file:border file:border-[var(--studio-border)] file:bg-[var(--studio-elevated)] file:text-[var(--studio-ink)] file:font-semibold file:cursor-pointer"
                />
              </div>

              <div>
                <label htmlFor="crm-csv-text" className={CRM_LABEL}>
                  Contenido CSV (máx. 100 filas por lote)
                </label>
                <textarea
                  id="crm-csv-text"
                  rows={6}
                  placeholder={'Nombre,Telefono,Correo,Ciudad,Monto,Moneda,Notas\nComercial Guaraní,0981 222 333,,Asunción,3500000,PYG,Consultó por catálogo'}
                  value={csvText}
                  onChange={(e) => {
                    setCsvText(e.target.value);
                    setImportResult(null);
                  }}
                  className={`${CRM_INPUT} min-h-[130px] font-mono text-[12px]`}
                />
              </div>

              <div className="flex flex-wrap gap-4 text-[12.5px] text-[var(--studio-body)]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={csvSkipDuplicates}
                    onChange={(e) => setCsvSkipDuplicates(e.target.checked)}
                  />
                  <span>Omitir duplicados existentes</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={csvCreateOpp}
                    onChange={(e) => setCsvCreateOpp(e.target.checked)}
                  />
                  <span>Crear oportunidad en Pipeline</span>
                </label>
              </div>

              {csvPreview && (
                <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-3 text-[12.5px] space-y-1 tabular-nums">
                  <p className="font-semibold text-[var(--studio-ink)]">
                    Vista previa: {csvPreview.rows.length} fila(s) válida(s) · {csvPreview.errors.length} observación(es)
                  </p>
                  {csvPreview.truncated && (
                    <p className="text-[12px] text-[var(--studio-muted)]">
                      El archivo supera 100 filas; se procesarán las primeras 100.
                    </p>
                  )}
                  {csvPreview.errors.slice(0, 3).map((e) => (
                    <p key={e.rowNumber} className="text-[11.5px] text-[#B42318] dark:text-rose-200">
                      Fila {e.rowNumber}: {e.message}
                    </p>
                  ))}
                </div>
              )}

              {importResult && (
                <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-3 text-[12.5px] space-y-1 tabular-nums">
                  <p className="font-semibold text-[var(--studio-ink)]">
                    Resultado: {importResult.importedCount} importado(s), {importResult.skippedDuplicates} duplicado(s) omitido(s)
                  </p>
                  {importResult.errors.slice(0, 4).map((e, i) => (
                    <p key={`${e.rowNumber}-${i}`} className="text-[11.5px] text-[#B42318] dark:text-rose-200">
                      Fila {e.rowNumber}: {e.message}
                    </p>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 sm:flex items-center sm:justify-end gap-2 pt-3 border-t border-[var(--studio-border)]">
                <button
                  type="button"
                  onClick={() => setCsvModalOpen(false)}
                  className={CRM_BTN_SECONDARY}
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  disabled={importingCsv || !csvPreview || csvPreview.rows.length === 0}
                  className={CRM_BTN_PRIMARY}
                >
                  {importingCsv ? 'Importando...' : 'Importar prospectos'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
