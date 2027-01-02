'use client';

import { getActiveErpCompanyId, getErpAccessToken, sittoErpFetch } from '@/lib/sitto-http-client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FileCode2,
  FileText,
  KeyRound,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  SIFEN_EVENT_CODES,
  type SifenBatchDto,
  type SifenConfigDto,
  type SifenDeQueryResultDto,
  type SifenDocTypeCode,
  type SifenDocumentDto,
  type SifenEnvironment,
  type SifenEventDto,
  type SifenEventType,
  type SifenHomologationReadinessDto,
  type SifenInboxDocumentDto,
  type SifenMonitorSummaryDto,
  type SifenRucQueryResultDto,
} from '@/modules/sifen/sifen-shared';
import { ErpFeedbackBanner, useErpFeedback } from '@/components/erp/ErpUiPrimitives';

const STUDIO_CARD =
  'studio-card rounded-[14px] p-4 sm:p-5 border border-[var(--studio-border)] bg-[var(--studio-surface)]';
const STUDIO_PANEL =
  'rounded-[12px] p-3.5 border border-[var(--studio-border)] bg-[var(--studio-elevated)]';
const STUDIO_INPUT =
  'w-full min-h-[40px] px-3 py-2 rounded-[10px] text-[13px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/40';
const STUDIO_LABEL =
  'block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1';
const STUDIO_PRIMARY_BTN =
  'inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-[10px] text-[13px] font-semibold text-white bg-[#6E8B14] hover:bg-[#5E7711] disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]/40 cursor-pointer';
const STUDIO_SECONDARY_BTN =
  'inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-[10px] text-[12.5px] font-semibold border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)] hover:border-[#6E8B14]/50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer';

async function sifenFetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  return sittoErpFetch<T>(url, init);
}

function fmtMoney(val: string | number, cur = 'PYG'): string {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  if (cur.toUpperCase() === 'PYG') {
    return `Gs. ${Math.round(num).toLocaleString('es-PY')}`;
  }
  return `${cur} ${num.toLocaleString('es-PY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function Mod01SifenMonitorView() {
  const { mensaje, setMensaje, ejecutarConFeedback } = useErpFeedback();

  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<SifenConfigDto | null>(null);
  const [readiness, setReadiness] = useState<SifenHomologationReadinessDto | null>(null);
  const [docs, setDocs] = useState<SifenDocumentDto[]>([]);
  const [summary, setSummary] = useState<SifenMonitorSummaryDto | null>(null);
  const [batches, setBatches] = useState<SifenBatchDto[]>([]);
  const [events, setEvents] = useState<SifenEventDto[]>([]);
  const [inboxDocs, setInboxDocs] = useState<SifenInboxDocumentDto[]>([]);
  const [filterDocType, setFilterDocType] = useState<'ALL' | SifenDocTypeCode>('ALL');

  // Recepción XML de proveedores
  const [inboxXml, setInboxXml] = useState('');
  const [inboxAlloc, setInboxAlloc] = useState<'DIRECT_TAXABLE' | 'DIRECT_EXEMPT' | 'PROPORTIONAL'>('DIRECT_TAXABLE');
  const [inboxReason, setInboxReason] = useState('Conformidad verificada en recepción');

  // Formulario Bóveda, Ambiente & Contingencia
  const [environment, setEnvironment] = useState<SifenEnvironment>('OFFLINE_VALIDATED');
  const [idCsc, setIdCsc] = useState('0001');
  const [csc, setCsc] = useState('');
  const [p12Base64, setP12Base64] = useState('');
  const [p12Filename, setP12Filename] = useState('');
  const [p12Passphrase, setP12Passphrase] = useState('');
  const [contingencyActive, setContingencyActive] = useState(false);
  const [contingencyReason, setContingencyReason] = useState('');

  // Consultas DNIT Online (RUC / CDC)
  const [rucQuery, setRucQuery] = useState('');
  const [rucResult, setRucResult] = useState<SifenRucQueryResultDto | null>(null);
  const [cdcQuery, setCdcQuery] = useState('');
  const [deResult, setDeResult] = useState<SifenDeQueryResultDto | null>(null);

  // Emisión DE desde módulo ERP
  const [sourceChoice, setSourceChoice] = useState<'MOD05_13' | 'MOD05_14' | 'MOD06_18' | 'MOD09_67'>('MOD05_13');
  const [sourceDocEntry, setSourceDocEntry] = useState('1');
  const [ncdeReasonLabel, setNcdeReasonLabel] = useState('');

  // Registro de Evento SIFEN
  const [eventType, setEventType] = useState<SifenEventType>('CONFORMIDAD');
  const [eventCdc, setEventCdc] = useState('');
  const [eventReason, setEventReason] = useState('Conformidad verificada en plataforma ERP');
  const [inuTimbrado, setInuTimbrado] = useState('');
  const [inuFrom, setInuFrom] = useState('1');
  const [inuTo, setInuTo] = useState('1');

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const q = filterDocType !== 'ALL' ? `?docTypeCode=${filterDocType}` : '';
      const [cfgRes, docRes, batchRes, evtRes, inboxRes, readyRes] = await Promise.all([
        sifenFetchJson<{ config: SifenConfigDto }>('/api/v1/sifen/config'),
        sifenFetchJson<{ items: SifenDocumentDto[]; summary: SifenMonitorSummaryDto }>(
          `/api/v1/sifen/documents${q}`
        ),
        sifenFetchJson<{ batches: SifenBatchDto[] }>('/api/v1/sifen/batches'),
        sifenFetchJson<{ events: SifenEventDto[] }>('/api/v1/sifen/events'),
        sifenFetchJson<{ items: SifenInboxDocumentDto[] }>('/api/v1/sifen/inbox'),
        sifenFetchJson<{ readiness: SifenHomologationReadinessDto }>('/api/v1/sifen/readiness'),
      ]);
      setConfig(cfgRes.config);
      setReadiness(readyRes.readiness);
      setEnvironment(cfgRes.config.environment);
      setIdCsc(cfgRes.config.idCsc || '0001');
      setContingencyActive(cfgRes.config.contingencyActive);
      setContingencyReason(cfgRes.config.contingencyReason ?? '');
      setDocs(docRes.items ?? []);
      setSummary(docRes.summary ?? null);
      setBatches(batchRes.batches ?? []);
      setEvents(evtRes.events ?? []);
      setInboxDocs(inboxRes.items ?? []);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Error cargando Monitor SIFEN v150',
      });
    } finally {
      setLoading(false);
    }
  }, [filterDocType, setMensaje]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleP12FileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) {
      bin += String.fromCharCode(bytes[i]);
    }
    setP12Base64(btoa(bin));
    setP12Filename(file.name);
  };

  const handleProvisionOfflineCert = async () => {
    await ejecutarConFeedback(
      async () => {
        await sifenFetchJson('/api/v1/sifen/config', {
          method: 'POST',
          body: JSON.stringify({
            idCsc,
            ...(csc.trim() ? { csc: csc.trim() } : {}),
          }),
        });
        setCsc('');
      },
      'Certificado RSA-2048 local (offline) cifrado con AES-256-GCM en Bóveda SIFEN.',
      loadAll
    );
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await ejecutarConFeedback(
      async () => {
        await sifenFetchJson('/api/v1/sifen/config', {
          method: 'PUT',
          body: JSON.stringify({
            environment,
            idCsc,
            ...(csc.trim() ? { csc: csc.trim() } : {}),
            ...(p12Base64 ? { p12Base64, p12Passphrase } : {}),
            contingencyActive,
            contingencyReason: contingencyReason.trim() || null,
          }),
        });
        setCsc('');
        setP12Base64('');
        setP12Filename('');
        setP12Passphrase('');
      },
      'Configuración fiscal y Bóveda SIFEN actualizadas.',
      loadAll
    );
  };

  const handleEmitDe = async (e: React.FormEvent) => {
    e.preventDefault();
    const [sourceModule, objStr] = sourceChoice.split('_') as ['MOD05' | 'MOD06' | 'MOD09', string];
    await ejecutarConFeedback(
      async () => {
        const res = await sifenFetchJson<{ item: SifenDocumentDto }>('/api/v1/sifen/documents', {
          method: 'POST',
          body: JSON.stringify({
            sourceModule,
            sourceObjType: Number(objStr),
            sourceDocEntry: Number(sourceDocEntry),
            ...(ncdeReasonLabel.trim() ? { ncdeReasonLabel: ncdeReasonLabel.trim() } : {}),
          }),
        });
        setEventCdc(res.item.cdc44);
      },
      'Documento Electrónico v150 generado, firmado con XMLDSig y validado offline.',
      loadAll
    );
  };

  const handleDownloadArtifact = async (sifenDocId: number, cdc44: string, kind: 'xml' | 'kude') => {
    try {
      const companyId = getActiveErpCompanyId();
      const token = getErpAccessToken();
      const res = await fetch(`/api/v1/sifen/documents/${sifenDocId}/${kind}`, {
        headers: {
          ...(companyId !== null ? { 'X-Company-Id': String(companyId) } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(errJson.detail || `Error descargando ${kind.toUpperCase()}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = kind === 'xml' ? `DE_${cdc44}.xml` : `KuDE_${cdc44}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Error descargando archivo SIFEN',
      });
    }
  };

  const handleCancelDoc = async (doc: SifenDocumentDto) => {
    await ejecutarConFeedback(
      async () => {
        await sifenFetchJson('/api/v1/sifen/events', {
          method: 'POST',
          body: JSON.stringify({
            eventType: 'CANCELACION',
            sifenDocId: doc.sifenDocId,
            cdc44: doc.cdc44,
            reason: 'Anulación comercial dentro del plazo legal SIFEN',
          }),
        });
      },
      `Evento de Cancelación firmado para CDC ${doc.cdc44.slice(0, 12)}... (Libro RG 90 actualizado a ANULADO).`,
      loadAll
    );
  };

  const handlePackageBatch = async () => {
    await ejecutarConFeedback(
      async () => {
        await sifenFetchJson('/api/v1/sifen/batches', {
          method: 'POST',
          body: JSON.stringify({}),
        });
      },
      'Lote rLoteDE empaquetado en PKZIP + sobre SOAP rEnviLoteDe (OFFLINE).',
      loadAll
    );
  };

  const handleRegisterEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    await ejecutarConFeedback(
      async () => {
        await sifenFetchJson('/api/v1/sifen/events', {
          method: 'POST',
          body: JSON.stringify({
            eventType,
            ...(eventCdc.trim() ? { cdc44: eventCdc.trim() } : {}),
            reason: eventReason.trim(),
            ...(eventType === 'INUTILIZACION'
              ? {
                  timbradoNumber: inuTimbrado.trim(),
                  docNumberFrom: inuFrom,
                  docNumberTo: inuTo,
                  docTypeCode: 'FE',
                }
              : {}),
          }),
        });
      },
      `Evento SIFEN ${eventType} firmado con XMLDSig y registrado.`,
      loadAll
    );
  };

  const handleImportInboxXml = async (e: React.FormEvent) => {
    e.preventDefault();
    await ejecutarConFeedback(
      async () => {
        await sifenFetchJson('/api/v1/sifen/inbox', {
          method: 'POST',
          body: JSON.stringify({
            action: 'IMPORT_XML',
            xmlRaw: inboxXml,
            syncToRg90: true,
            creditIvaAllocation: inboxAlloc,
          }),
        });
        setInboxXml('');
      },
      'XML de proveedor validado localmente, almacenado en Recepción DTE y conciliado en Libro RG 90 Compras.',
      loadAll
    );
  };

  const handleInboxReceptorEvent = async (
    inboxDocId: number,
    eventType: 'NOTIFICACION_RECEPCION' | 'CONFORMIDAD' | 'DISCONFORMIDAD' | 'DESCONOCIMIENTO'
  ) => {
    await ejecutarConFeedback(
      async () => {
        await sifenFetchJson('/api/v1/sifen/inbox', {
          method: 'POST',
          body: JSON.stringify({
            action: 'REGISTER_EVENT',
            inboxDocId,
            eventType,
            reason: inboxReason.trim() || `Evento receptor ${eventType}`,
          }),
        });
      },
      `Evento de receptor ${eventType} firmado localmente en XML v150 (sin envío a DNIT).`,
      loadAll
    );
  };

  const canTransmitOnline = Boolean(
    readiness?.outboundAllowed && config && config.environment !== 'OFFLINE_VALIDATED'
  );

  const handleTransmitBatch = async (batchId: number) => {
    await ejecutarConFeedback(
      async () => {
        const res = await sifenFetchJson<{
          dnitCode: string;
          dnitMsg: string;
          dnitLoteId: string | null;
          accepted: boolean;
        }>(`/api/v1/sifen/batches/${batchId}/transmit`, { method: 'POST' });
        if (!res.accepted) {
          throw new Error(`DNIT (${res.dnitCode}): ${res.dnitMsg || 'Lote rechazado'}`);
        }
      },
      'Lote transmitido a DNIT SIFEN por mTLS.',
      loadAll
    );
  };

  const handlePollBatch = async (batchId: number) => {
    let feedbackMsg = 'Estado de lote consultado en DNIT SIFEN.';
    await ejecutarConFeedback(
      async () => {
        const res = await sifenFetchJson<{
          dnitCode: string;
          dnitMsg: string;
          finished: boolean;
          processing: boolean;
          updatedDocs: Array<{ cdc44: string; status: string }>;
        }>(`/api/v1/sifen/batches/${batchId}/poll`, { method: 'POST' });
        feedbackMsg = res.finished
          ? `Lote concluido (${res.dnitCode}): ${res.updatedDocs.length} documento(s) actualizado(s).`
          : res.processing
            ? `Lote en procesamiento DNIT (${res.dnitCode}): ${res.dnitMsg || 'consultá nuevamente en unos segundos'}.`
            : `DNIT (${res.dnitCode}): ${res.dnitMsg || 'Consulta procesada'}.`;
      },
      feedbackMsg,
      async () => {
        setMensaje({ tipo: 'ok', texto: feedbackMsg });
        await loadAll();
      }
    );
  };

  const handleTransmitEvent = async (eventId: number) => {
    await ejecutarConFeedback(
      async () => {
        const res = await sifenFetchJson<{
          dnitCode: string;
          dnitMsg: string;
          approved: boolean;
        }>(`/api/v1/sifen/events/${eventId}/transmit`, { method: 'POST' });
        if (!res.approved) {
          throw new Error(`DNIT (${res.dnitCode}): ${res.dnitMsg || 'Evento rechazado'}`);
        }
      },
      'Evento transmitido y aprobado por DNIT SIFEN.',
      loadAll
    );
  };

  const handleQueryRuc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rucQuery.trim()) return;
    await ejecutarConFeedback(
      async () => {
        const res = await sifenFetchJson<SifenRucQueryResultDto>(
          `/api/v1/sifen/query-ruc?ruc=${encodeURIComponent(rucQuery.trim())}`
        );
        setRucResult(res);
      },
      'Consulta de RUC ejecutada contra DNIT SIFEN.',
      loadAll
    );
  };

  const handleQueryDe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cdcQuery.trim()) return;
    await ejecutarConFeedback(
      async () => {
        const res = await sifenFetchJson<SifenDeQueryResultDto>(
          `/api/v1/sifen/query-de?cdc=${encodeURIComponent(cdcQuery.trim())}`
        );
        setDeResult(res);
      },
      'Consulta de CDC ejecutada contra DNIT SIFEN.',
      loadAll
    );
  };

  return (
    <div className="space-y-4">
      <ErpFeedbackBanner mensaje={mensaje} onClose={() => setMensaje(null)} />

      {/* Encabezado y KPIs */}
      <section className={STUDIO_CARD}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-bold tracking-[-0.025em] text-[var(--studio-ink)]">
              Monitor SIFEN
            </h2>
            <p className="text-[13px] text-[var(--studio-body)] mt-0.5">
              Emisión, firma digital, código QR, KuDE y envío por lotes de comprobantes electrónicos.
            </p>
          </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 rounded-full text-[11px] font-mono border border-[#6E8B14]/40 bg-[#6E8B14]/10 text-[#495F08] dark:text-[#CBE766]">
                {readiness?.outboundAllowed && config?.environment !== 'OFFLINE_VALIDATED'
                  ? `SIFEN ONLINE (${config?.environment}) · mTLS DNIT activo`
                  : `MODO PRUEBA OFFLINE (${config?.environment ?? 'OFFLINE_VALIDATED'}) · Sin transmisión a DNIT`}
              </span>
            {config?.contingencyActive && (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-mono border border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                Contingencia Activa (72h)
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className={STUDIO_SECONDARY_BTN}
              aria-label="Actualizar monitor SIFEN"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mt-4 tabular-nums">
          <div className={STUDIO_PANEL}>
            <div className="text-[11px] text-[var(--studio-muted)]">DE Emitidos</div>
            <div className="text-[16px] font-bold text-[var(--studio-ink)]">
              {summary?.totalCount ?? 0}
            </div>
          </div>
          <div className={STUDIO_PANEL}>
            <div className="text-[11px] text-[var(--studio-muted)]">Firmados Offline</div>
            <div className="text-[16px] font-bold text-[var(--studio-ink)]">
              {summary?.signedOfflineCount ?? 0}
            </div>
          </div>
          <div className={STUDIO_PANEL}>
            <div className="text-[11px] text-[var(--studio-muted)]">Contingencia 72h</div>
            <div className="text-[16px] font-bold text-[var(--studio-ink)]">
              {summary?.contingencyPendingCount ?? 0}
            </div>
          </div>
          <div className={STUDIO_PANEL}>
            <div className="text-[11px] text-[var(--studio-muted)]">En Lote ZIP</div>
            <div className="text-[16px] font-bold text-[var(--studio-ink)]">
              {summary?.queuedBatchCount ?? 0}
            </div>
          </div>
          <div className={STUDIO_PANEL}>
            <div className="text-[11px] text-[var(--studio-muted)]">Lotes rLoteDE</div>
            <div className="text-[16px] font-bold text-[var(--studio-ink)]">
              {summary?.batchesCount ?? 0}
            </div>
          </div>
          <div className={STUDIO_PANEL}>
            <div className="text-[11px] text-[var(--studio-muted)]">Eventos Firmados</div>
            <div className="text-[16px] font-bold text-[var(--studio-ink)]">
              {summary?.eventsCount ?? 0}
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Panel 1: Bóveda Digital AES-256-GCM y Contingencia */}
        <form onSubmit={(e) => void handleSaveConfig(e)} className={`${STUDIO_CARD} lg:col-span-6 space-y-3`}>
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--studio-border)]">
            <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-[#6E8B14]" />
              <span>Certificado digital y contingencia</span>
            </h3>
            <span className="text-[11px] font-mono text-[var(--studio-muted)]">AES-256-GCM</span>
          </div>

          <div className={STUDIO_PANEL}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[12.5px] text-[var(--studio-body)]">
                {config?.hasCertificate ? (
                  <div className="space-y-0.5">
                    <div className="font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#6E8B14]" />
                      <span>{config.certSubject}</span>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--studio-muted)]">
                      SHA256: {config.certFingerprintSha256?.slice(0, 24)}... · Vence: {config.certValidTo?.slice(0, 10)}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Sin certificado cargado. Provisioná uno offline o subí tu .p12.</span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleProvisionOfflineCert()}
                className={STUDIO_SECONDARY_BTN}
              >
                <Sparkles className="w-3.5 h-3.5 text-[#6E8B14]" />
                <span>Generar Cert. Offline</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="sifen-env" className={STUDIO_LABEL}>
                Ambiente SIFEN (Compuerta FISCAL_MODE: {readiness?.fiscalMode ?? 'OFFLINE_VALIDATED'})
              </label>
              <select
                id="sifen-env"
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as SifenEnvironment)}
                className={STUDIO_INPUT}
              >
                <option value="OFFLINE_VALIDATED">
                  OFFLINE_VALIDATED — Firma XMLDSig local sin transmisión
                </option>
                <option
                  value="TEST"
                  disabled={!readiness?.outboundAllowed || readiness?.fiscalMode === 'OFFLINE_VALIDATED'}
                >
                  TEST — Homologación DNIT (sifen-test.set.gov.py)
                </option>
                <option
                  value="PRODUCTION"
                  disabled={!readiness?.outboundAllowed || readiness?.fiscalMode !== 'PRODUCTION'}
                >
                  PRODUCTION — Emisión real DNIT (sifen.set.gov.py)
                </option>
              </select>
            </div>
            <div>
              <label htmlFor="sifen-id-csc" className={STUDIO_LABEL}>
                IdCSC DNIT (4 dígitos)
              </label>
              <input
                id="sifen-id-csc"
                type="text"
                value={idCsc}
                onChange={(e) => setIdCsc(e.target.value)}
                className={`${STUDIO_INPUT} font-mono`}
                maxLength={4}
              />
            </div>
            <div>
              <label htmlFor="sifen-csc" className={STUDIO_LABEL}>
                Código Secreto CSC {config?.hasCsc ? '(ya cifrado · dejar vacío para mantener)' : ''}
              </label>
              <input
                id="sifen-csc"
                type="password"
                value={csc}
                onChange={(e) => setCsc(e.target.value)}
                placeholder="32 caracteres hex/alfanuméricos"
                className={`${STUDIO_INPUT} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="sifen-p12-file" className={STUDIO_LABEL}>
                Cargar Certificado PKCS#12 (.p12 / .pfx)
              </label>
              <input
                id="sifen-p12-file"
                type="file"
                accept=".p12,.pfx"
                onChange={(e) => void handleP12FileChange(e)}
                className="block w-full text-[12px] text-[var(--studio-body)] file:mr-2 file:py-1.5 file:px-3 file:rounded-[8px] file:border file:border-[var(--studio-border)] file:bg-[var(--studio-elevated)] file:text-[var(--studio-ink)] cursor-pointer"
              />
              {p12Filename && (
                <span className="text-[11px] font-mono text-[#6E8B14]">{p12Filename} listo para cifrar</span>
              )}
            </div>
            <div>
              <label htmlFor="sifen-p12-pass" className={STUDIO_LABEL}>
                Contraseña del .p12
              </label>
              <input
                id="sifen-p12-pass"
                type="password"
                value={p12Passphrase}
                onChange={(e) => setP12Passphrase(e.target.value)}
                className={STUDIO_INPUT}
              />
            </div>
          </div>

          <div className={STUDIO_PANEL}>
            <label className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-[var(--studio-ink)] cursor-pointer">
              <input
                type="checkbox"
                checked={contingencyActive}
                onChange={(e) => setContingencyActive(e.target.checked)}
                className="accent-[#6E8B14]"
              />
              <span>Activar Modo Contingencia (iTipEmi = 2 · plazo regularización 72 hs)</span>
            </label>
            {contingencyActive && (
              <div className="mt-2">
                <label htmlFor="sifen-cont-reason" className={STUDIO_LABEL}>
                  Motivo Técnico de Contingencia
                </label>
                <input
                  id="sifen-cont-reason"
                  type="text"
                  value={contingencyReason}
                  onChange={(e) => setContingencyReason(e.target.value)}
                  placeholder="Ej. Corte temporal de enlace de internet sucursal"
                  className={STUDIO_INPUT}
                />
              </div>
            )}
          </div>

          {readiness && (
            <div className={`${STUDIO_PANEL} space-y-2`}>
              <div className="flex items-center justify-between gap-2 text-[12px] font-semibold text-[var(--studio-ink)]">
                <span>Checklist de Homologación DNIT (mTLS)</span>
                <span className="font-mono text-[11px] text-[var(--studio-muted)]">
                  {readiness.productionReady
                    ? 'PRODUCCIÓN LISTA'
                    : readiness.sandboxReady
                      ? 'SANDBOX LISTO'
                      : readiness.offlineReady
                        ? 'SOLO OFFLINE'
                        : 'PENDIENTE'}
                </span>
              </div>
              <ul className="space-y-1 text-[11.5px]">
                {readiness.checks.map((chk) => (
                  <li key={chk.id} className="flex items-start gap-2">
                    {chk.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#6E8B14] shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <span className="font-medium text-[var(--studio-ink)]">{chk.label}: </span>
                      <span className="text-[var(--studio-muted)]">{chk.detail}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button type="submit" className={`${STUDIO_PRIMARY_BTN} w-full`}>
            <ShieldCheck className="w-4 h-4" />
            <span>Guardar Bóveda y Contingencia</span>
          </button>
        </form>

        {/* Panel 2: Emisión v150 desde ERP */}
        <form onSubmit={(e) => void handleEmitDe(e)} className={`${STUDIO_CARD} lg:col-span-6 space-y-3`}>
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--studio-border)]">
            <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
              <QrCode className="w-4 h-4 text-[#6E8B14]" />
              <span>Emitir documento electrónico</span>
            </h3>
            <span className="text-[11px] font-mono text-[var(--studio-muted)]">xmlgen + XMLDSig + QR</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="sifen-source-mod" className={STUDIO_LABEL}>
                Origen ERP y Tipo de DE
              </label>
              <select
                id="sifen-source-mod"
                value={sourceChoice}
                onChange={(e) =>
                  setSourceChoice(
                    e.target.value as 'MOD05_13' | 'MOD05_14' | 'MOD06_18' | 'MOD09_67'
                  )
                }
                className={STUDIO_INPUT}
              >
                <option value="MOD05_13">Mod 05 · Factura Venta (FE 1) / Nota Débito (NDE 6)</option>
                <option value="MOD05_14">Mod 05 · Nota de Crédito (NCE 5)</option>
                <option value="MOD06_18">Mod 06 · Autofactura Proveedor (AFE 4)</option>
                <option value="MOD09_67">Mod 09 · Nota de Remisión (NRE 7)</option>
              </select>
            </div>
            <div>
              <label htmlFor="sifen-doc-entry" className={STUDIO_LABEL}>
                ID / DocEntry del Documento ERP
              </label>
              <input
                id="sifen-doc-entry"
                type="number"
                min={1}
                value={sourceDocEntry}
                onChange={(e) => setSourceDocEntry(e.target.value)}
                className={`${STUDIO_INPUT} tabular-nums`}
                required
              />
            </div>
          </div>

          {(sourceChoice === 'MOD05_14' || sourceChoice === 'MOD05_13') && (
            <div>
              <label htmlFor="sifen-ncde-mot" className={STUDIO_LABEL}>
                Motivo NCE/NDE (opcional · si aplica)
              </label>
              <input
                id="sifen-ncde-mot"
                type="text"
                value={ncdeReasonLabel}
                onChange={(e) => setNcdeReasonLabel(e.target.value)}
                placeholder="Ej. Devolución parcial o ajuste de precio"
                className={STUDIO_INPUT}
              />
            </div>
          )}

          <div className={STUDIO_PANEL}>
            <div className="text-[12px] text-[var(--studio-body)] space-y-1">
              <div className="font-semibold text-[var(--studio-ink)]">Pipeline ejecutado localmente:</div>
              <p className="text-[11.5px] text-[var(--studio-muted)]">
                1. Resuelve emisor y timbrado vigente de Módulo 01 · 2. Calcula CDC de 44 dígitos (Módulo 11) · 3. Firma{' '}
                <code className="font-mono">&lt;DE&gt;</code> con XMLDSig RSA-SHA256 + Exclusive C14N · 4. Genera URL QR{' '}
                <code className="font-mono">AA002</code> + <code className="font-mono">cHashQR</code> · 5. Valida contra{' '}
                <code className="font-mono">xmllint</code> y sincroniza <code className="font-mono">cdc_44</code> al Libro RG 90.
              </p>
            </div>
          </div>

          <button type="submit" className={`${STUDIO_PRIMARY_BTN} w-full`}>
            <FileCode2 className="w-4 h-4" />
            <span>Generar XML v150, Firmar y Validar</span>
          </button>
        </form>
      </div>

      {/* Panel 3: Monitor de Documentos Electrónicos */}
      <section className={STUDIO_CARD}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-[var(--studio-border)]">
          <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)]">
            Documentos Electrónicos Firmados ({docs.length})
          </h3>
          <div className="flex items-center gap-2">
            <label htmlFor="sifen-filter-type" className="text-[12px] text-[var(--studio-muted)]">
              Filtrar tipo:
            </label>
            <select
              id="sifen-filter-type"
              value={filterDocType}
              onChange={(e) => setFilterDocType(e.target.value as 'ALL' | SifenDocTypeCode)}
              className="min-h-[36px] px-2.5 py-1 rounded-[8px] text-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-ink)]"
            >
              <option value="ALL">Todos (FE/AFE/NCE/NDE/NRE)</option>
              <option value="FE">FE (1)</option>
              <option value="AFE">AFE (4)</option>
              <option value="NCE">NCE (5)</option>
              <option value="NDE">NDE (6)</option>
              <option value="NRE">NRE (7)</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[12px] text-left">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Tipo</th>
                <th className="py-2 pr-3">Comprobante</th>
                <th className="py-2 pr-3">CDC (44 dígitos)</th>
                <th className="py-2 pr-3">Receptor</th>
                <th className="py-2 pr-3 text-right">Total</th>
                <th className="py-2 pr-3">Validación</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 pl-2 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {docs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-[var(--studio-muted)]">
                    No existen Documentos Electrónicos SIFEN emitidos todavía.
                  </td>
                </tr>
              ) : (
                docs.map((doc) => (
                  <tr key={doc.sifenDocId} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-2 pr-3 font-mono font-bold text-[var(--studio-ink)]">
                      <div>{doc.docTypeCode} ({doc.iTiDE})</div>
                      {doc.autoEmitted && (
                        <span className="inline-block mt-0.5 text-[10px] font-normal px-1.5 py-0.5 rounded bg-[#6E8B14]/15 text-[#495F08] dark:text-[#CBE766]">
                          Auto-emitido
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[var(--studio-body)]">
                      {doc.voucherNumber}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-[var(--studio-muted)]">
                      {doc.cdc44}
                    </td>
                    <td className="py-2 pr-3">
                      <div className="font-medium text-[var(--studio-ink)] truncate max-w-[160px]">
                        {doc.recipientName}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--studio-muted)]">
                        {doc.recipientTaxId ?? 'Innominado'}
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-right font-semibold tabular-nums text-[var(--studio-ink)]">
                      <div>
                        {doc.docTypeCode === 'NRE' ? 'Traslado' : fmtMoney(doc.totalOpeLc, doc.currencyCode)}
                      </div>
                      {Number(doc.dRedonLc ?? 0) > 0 && (
                        <div className="text-[10.5px] font-normal text-[var(--studio-muted)]">
                          Redon. -{fmtMoney(doc.dRedonLc ?? 0, doc.currencyCode)}
                        </div>
                      )}
                      {doc.currencyCode !== 'PYG' && doc.totalGs && (
                        <div className="text-[10.5px] font-normal text-[var(--studio-muted)]">
                          Gs. {fmtMoney(doc.totalGs, 'PYG')}
                        </div>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      {doc.validationOk ? (
                        <span className="inline-flex items-center gap-1 text-[#495F08] dark:text-[#CBE766] font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>XMLDSig + QR OK</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-600">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Error</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-[var(--studio-body)]">
                      {doc.status}
                    </td>
                    <td className="py-2 pl-2">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleDownloadArtifact(doc.sifenDocId, doc.cdc44, 'xml')}
                          className="px-2 py-1 rounded-[6px] border border-[var(--studio-border)] text-[11px] font-medium hover:border-[#6E8B14] cursor-pointer inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          <span>XML</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownloadArtifact(doc.sifenDocId, doc.cdc44, 'kude')}
                          className="px-2 py-1 rounded-[6px] border border-[var(--studio-border)] text-[11px] font-medium hover:border-[#6E8B14] cursor-pointer inline-flex items-center gap-1"
                        >
                          <FileText className="w-3 h-3" />
                          <span>KuDE</span>
                        </button>
                        {doc.status !== 'CANCELLED' && (
                          <button
                            type="button"
                            onClick={() => void handleCancelDoc(doc)}
                            className="px-2 py-1 rounded-[6px] border border-red-500/40 text-red-600 dark:text-red-300 text-[11px] font-medium cursor-pointer"
                          >
                            Cancelar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Panel 4: Lotes rLoteDE y Eventos SIFEN */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className={`${STUDIO_CARD} lg:col-span-6 space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--studio-border)]">
            <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
              <Archive className="w-4 h-4 text-[#6E8B14]" />
              <span>Lotes enviados</span>
            </h3>
            <button
              type="button"
              onClick={() => void handlePackageBatch()}
              className={STUDIO_PRIMARY_BTN}
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Empaquetar Lote (máx. 50 DE)</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[12px] text-left">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-2">Lote</th>
                  <th className="py-2 pr-2 text-right">DEs</th>
                  <th className="py-2 pr-2">Protocolo / DNIT</th>
                  <th className="py-2 pr-2">Estado</th>
                  <th className="py-2 pl-2 text-right">DNIT mTLS</th>
                </tr>
              </thead>
              <tbody>
                {batches.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-4 text-center text-[var(--studio-muted)]">
                      No hay lotes empaquetados todavía.
                    </td>
                  </tr>
                ) : (
                  batches.map((b) => (
                    <tr key={b.batchId} className="border-b border-[var(--studio-border)]/60">
                      <td className="py-2 pr-2 font-mono text-[var(--studio-ink)]">
                        <div>{b.batchCode}</div>
                        <div className="text-[10.5px] text-[var(--studio-muted)]">
                          {b.zipSha256.slice(0, 14)}...
                        </div>
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums">{b.docCount}</td>
                      <td className="py-2 pr-2 font-mono text-[11px] text-[var(--studio-muted)]">
                        {b.dnitLoteId || '—'}
                        {b.lastDnitCode ? ` (${b.lastDnitCode})` : ''}
                      </td>
                      <td className="py-2 pr-2 font-mono text-[11px]">{b.status}</td>
                      <td className="py-2 pl-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={
                              !canTransmitOnline ||
                              ['SENT_TEST', 'SENT_PROD', 'PROCESSING', 'PROCESSED'].includes(
                                b.status
                              ) ||
                              Boolean(b.dnitLoteId)
                            }
                            onClick={() => void handleTransmitBatch(b.batchId)}
                            title={
                              canTransmitOnline
                                ? b.dnitLoteId
                                  ? 'Lote ya enviado; usá Consultar'
                                  : 'Enviar lote rEnviLoteDe por mTLS'
                                : 'Habilitá FISCAL_MODE=SANDBOX/PRODUCTION para transmitir'
                            }
                            className="px-2 py-1 rounded-[6px] border border-[var(--studio-border)] text-[11px] font-semibold disabled:opacity-45 cursor-pointer"
                          >
                            Enviar
                          </button>
                          {b.dnitLoteId && (
                            <button
                              type="button"
                              disabled={!canTransmitOnline}
                              onClick={() => void handlePollBatch(b.batchId)}
                              className="px-2 py-1 rounded-[6px] border border-[#6E8B14]/40 text-[#495F08] dark:text-[#CBE766] text-[11px] font-semibold disabled:opacity-45 cursor-pointer"
                            >
                              Consultar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className={`${STUDIO_CARD} lg:col-span-6 space-y-3`}>
          <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)] pb-2 border-b border-[var(--studio-border)]">
            Eventos SIFEN
          </h3>

          <form onSubmit={(e) => void handleRegisterEvent(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="evt-type" className={STUDIO_LABEL}>
                Tipo de Evento DNIT
              </label>
              <select
                id="evt-type"
                value={eventType}
                onChange={(e) => setEventType(e.target.value as SifenEventType)}
                className={STUDIO_INPUT}
              >
                {(Object.keys(SIFEN_EVENT_CODES) as SifenEventType[]).map((k) => (
                  <option key={k} value={k}>
                    {SIFEN_EVENT_CODES[k].code} — {SIFEN_EVENT_CODES[k].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="evt-cdc" className={STUDIO_LABEL}>
                CDC 44 dígitos {eventType === 'INUTILIZACION' ? '(opcional)' : ''}
              </label>
              <input
                id="evt-cdc"
                type="text"
                value={eventCdc}
                onChange={(e) => setEventCdc(e.target.value)}
                placeholder="44 dígitos numéricos"
                className={`${STUDIO_INPUT} font-mono`}
              />
            </div>

            {eventType === 'INUTILIZACION' && (
              <>
                <div>
                  <label htmlFor="evt-timb" className={STUDIO_LABEL}>
                    Timbrado (8 dígitos)
                  </label>
                  <input
                    id="evt-timb"
                    type="text"
                    value={inuTimbrado}
                    onChange={(e) => setInuTimbrado(e.target.value)}
                    className={`${STUDIO_INPUT} font-mono`}
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="evt-from" className={STUDIO_LABEL}>
                      Desde Nro
                    </label>
                    <input
                      id="evt-from"
                      type="number"
                      value={inuFrom}
                      onChange={(e) => setInuFrom(e.target.value)}
                      className={`${STUDIO_INPUT} tabular-nums`}
                    />
                  </div>
                  <div>
                    <label htmlFor="evt-to" className={STUDIO_LABEL}>
                      Hasta Nro
                    </label>
                    <input
                      id="evt-to"
                      type="number"
                      value={inuTo}
                      onChange={(e) => setInuTo(e.target.value)}
                      className={`${STUDIO_INPUT} tabular-nums`}
                    />
                  </div>
                </div>
              </>
            )}

            <div className="sm:col-span-2">
              <label htmlFor="evt-reason" className={STUDIO_LABEL}>
                Motivo del Evento
              </label>
              <input
                id="evt-reason"
                type="text"
                value={eventReason}
                onChange={(e) => setEventReason(e.target.value)}
                className={STUDIO_INPUT}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" className={`${STUDIO_SECONDARY_BTN} w-full`}>
                <ShieldCheck className="w-4 h-4 text-[#6E8B14]" />
                <span>Firmar y Registrar Evento XML</span>
              </button>
            </div>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-[12px] text-left">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-1.5 pr-2">Evento</th>
                  <th className="py-1.5 pr-2">CDC / Ref</th>
                  <th className="py-1.5 pr-2">Motivo</th>
                  <th className="py-1.5 pr-2">Estado</th>
                  <th className="py-1.5 pl-2 text-right">DNIT</th>
                </tr>
              </thead>
              <tbody>
                {events.slice(0, 8).map((ev) => (
                  <tr key={ev.eventId} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-1.5 pr-2 font-mono font-semibold text-[var(--studio-ink)]">
                      {ev.eventType}
                    </td>
                    <td className="py-1.5 pr-2 font-mono text-[11px] text-[var(--studio-muted)]">
                      {ev.cdc44 ? `${ev.cdc44.slice(0, 14)}...` : 'Rango'}
                    </td>
                    <td className="py-1.5 pr-2 truncate max-w-[160px] text-[var(--studio-body)]">
                      {ev.reason}
                    </td>
                    <td className="py-1.5 pr-2 font-mono text-[11px]">{ev.status}</td>
                    <td className="py-1.5 pl-2 text-right">
                      {ev.status === 'SIGNED_OFFLINE' ? (
                        <button
                          type="button"
                          disabled={!canTransmitOnline}
                          onClick={() => void handleTransmitEvent(ev.eventId)}
                          className="px-2 py-1 rounded-[6px] border border-[var(--studio-border)] text-[11px] font-semibold disabled:opacity-45 cursor-pointer"
                        >
                          Transmitir
                        </button>
                      ) : (
                        <span className="font-mono text-[10.5px] text-[var(--studio-muted)]">
                          {ev.dnitProtocolNum ?? ev.dnitResponseCode ?? '—'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Panel 5: Recepción de DTE de Proveedores (Inbox XML + Eventos del Receptor) */}
      <section className={`${STUDIO_CARD} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--studio-border)]">
          <div>
            <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
              <FileCode2 className="w-4 h-4 text-[#6E8B14]" />
              <span>Comprobantes de proveedores</span>
            </h3>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Validá XML recibidos, asigná crédito IVA y registrá acuses o conformidades.
            </p>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-[var(--studio-muted)]">
            {inboxDocs.length} recibidos
          </span>
        </div>

        <form onSubmit={(e) => void handleImportInboxXml(e)} className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-6">
            <label htmlFor="sifen-inbox-xml" className={STUDIO_LABEL}>
              XML SIFEN recibido (&lt;rDE&gt; con CDC de 44 dígitos)
            </label>
            <textarea
              id="sifen-inbox-xml"
              rows={2}
              value={inboxXml}
              onChange={(e) => setInboxXml(e.target.value)}
              placeholder="Pegá aquí el XML de factura electrónica recibida de proveedor..."
              className={`${STUDIO_INPUT} font-mono text-[11.5px]`}
              required
            />
          </div>
          <div className="lg:col-span-3">
            <label htmlFor="sifen-inbox-alloc" className={STUDIO_LABEL}>
              Crédito IVA (Art. 89 Ley 6380)
            </label>
            <select
              id="sifen-inbox-alloc"
              value={inboxAlloc}
              onChange={(e) =>
                setInboxAlloc(e.target.value as 'DIRECT_TAXABLE' | 'DIRECT_EXEMPT' | 'PROPORTIONAL')
              }
              className={STUDIO_INPUT}
            >
              <option value="DIRECT_TAXABLE">Directo Gravado (100%)</option>
              <option value="PROPORTIONAL">Indistinto Prorrateado</option>
              <option value="DIRECT_EXEMPT">Directo Exento (No deducible)</option>
            </select>
          </div>
          <div className="lg:col-span-3">
            <button type="submit" className={`${STUDIO_PRIMARY_BTN} w-full`}>
              <FileCode2 className="w-4 h-4" />
              <span>Importar XML y Conciliar RG 90</span>
            </button>
          </div>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label htmlFor="sifen-inbox-reason" className={STUDIO_LABEL}>
              Motivo por defecto para eventos de receptor
            </label>
            <input
              id="sifen-inbox-reason"
              type="text"
              value={inboxReason}
              onChange={(e) => setInboxReason(e.target.value)}
              className={STUDIO_INPUT}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[12px] text-left">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-2">Emisor</th>
                <th className="py-2 pr-2">Comprobante / CDC</th>
                <th className="py-2 pr-2 text-right">Total</th>
                <th className="py-2 pr-2">Estado</th>
                <th className="py-2 pl-2 text-right">Eventos Receptor</th>
              </tr>
            </thead>
            <tbody>
              {inboxDocs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-center text-[var(--studio-muted)]">
                    Sin DTE de proveedores importados aún.
                  </td>
                </tr>
              ) : (
                inboxDocs.map((bx) => (
                  <tr key={bx.inboxDocId} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-2 pr-2">
                      <div className="font-medium text-[var(--studio-ink)]">{bx.issuerName}</div>
                      <div className="font-mono text-[11px] text-[var(--studio-muted)]">RUC {bx.issuerRuc}</div>
                    </td>
                    <td className="py-2 pr-2 font-mono text-[11px]">
                      <div>{bx.docTypeCode} · {bx.voucherNumber}</div>
                      <div className="text-[var(--studio-muted)]">{bx.cdc44}</div>
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums font-semibold">
                      {fmtMoney(bx.totalOpeLc, bx.currencyCode)}
                    </td>
                    <td className="py-2 pr-2 font-mono text-[11px]">
                      {bx.status}
                    </td>
                    <td className="py-2 pl-2">
                      <div className="flex flex-wrap justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => void handleInboxReceptorEvent(bx.inboxDocId, 'NOTIFICACION_RECEPCION')}
                          className="px-2 py-1 rounded-[6px] border border-[var(--studio-border)] text-[11px] cursor-pointer"
                        >
                          Acuse (10)
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleInboxReceptorEvent(bx.inboxDocId, 'CONFORMIDAD')}
                          className="px-2 py-1 rounded-[6px] border border-[#6E8B14]/40 text-[#495F08] dark:text-[#CBE766] text-[11px] cursor-pointer"
                        >
                          Conforme (11)
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleInboxReceptorEvent(bx.inboxDocId, 'DISCONFORMIDAD')}
                          className="px-2 py-1 rounded-[6px] border border-amber-500/40 text-amber-700 dark:text-amber-300 text-[11px] cursor-pointer"
                        >
                          Disconforme (12)
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
      {/* Panel 6: Consultas DNIT (RUC / CDC) y Bitácora SOAP mTLS */}
      <section className={`${STUDIO_CARD} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--studio-border)]">
          <div>
            <h3 className="text-[14.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
              <Send className="w-4 h-4 text-[#6E8B14]" />
              <span>Consultas DNIT e-Kuatia y bitácora mTLS</span>
            </h3>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Verificá RUC o estado de CDC directamente contra los Web Services SOAP 1.2 oficiales cuando esté habilitado SANDBOX o PRODUCTION.
            </p>
          </div>
          {!canTransmitOnline && (
            <span className="font-mono text-[11px] text-amber-700 dark:text-amber-300">
              Bloqueado en OFFLINE_VALIDATED
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={(e) => void handleQueryRuc(e)} className={`${STUDIO_PANEL} space-y-2.5`}>
            <label htmlFor="sifen-query-ruc" className={STUDIO_LABEL}>
              Consultar RUC en DNIT (sin guión ni DV, o con guión)
            </label>
            <div className="flex gap-2">
              <input
                id="sifen-query-ruc"
                type="text"
                value={rucQuery}
                onChange={(e) => setRucQuery(e.target.value)}
                placeholder="80012345-0"
                className={`${STUDIO_INPUT} font-mono`}
              />
              <button
                type="submit"
                disabled={!canTransmitOnline}
                className={STUDIO_SECONDARY_BTN}
              >
                <Search className="w-3.5 h-3.5" />
                <span>Consultar RUC</span>
              </button>
            </div>
            {rucResult && (
              <div className="text-[12px] pt-1 space-y-0.5 text-[var(--studio-body)]">
                <div className="font-semibold text-[var(--studio-ink)]">
                  {rucResult.found
                    ? `${rucResult.legalName ?? 'Sin razón social'} (${rucResult.statusDesc ?? rucResult.statusCode ?? 'OK'})`
                    : `No encontrado (${rucResult.dnitCode}: ${rucResult.dnitMsg})`}
                </div>
                {rucResult.found && (
                  <div className="font-mono text-[11px] text-[var(--studio-muted)]">
                    RUC {rucResult.ruc} · Facturador Electrónico: {rucResult.isElectronicInvoicer ? 'Sí' : 'No'}
                  </div>
                )}
              </div>
            )}
          </form>

          <form onSubmit={(e) => void handleQueryDe(e)} className={`${STUDIO_PANEL} space-y-2.5`}>
            <label htmlFor="sifen-query-cdc" className={STUDIO_LABEL}>
              Consultar CDC en DNIT (44 dígitos)
            </label>
            <div className="flex gap-2">
              <input
                id="sifen-query-cdc"
                type="text"
                value={cdcQuery}
                onChange={(e) => setCdcQuery(e.target.value)}
                placeholder="018001234500010010000001..."
                className={`${STUDIO_INPUT} font-mono`}
              />
              <button
                type="submit"
                disabled={!canTransmitOnline}
                className={STUDIO_SECONDARY_BTN}
              >
                <Search className="w-3.5 h-3.5" />
                <span>Consultar CDC</span>
              </button>
            </div>
            {deResult && (
              <div className="text-[12px] pt-1 space-y-0.5 text-[var(--studio-body)]">
                <div className="font-semibold text-[var(--studio-ink)]">
                  {deResult.dnitCode} — {deResult.dnitMsg}
                </div>
                <div className="font-mono text-[11px] text-[var(--studio-muted)]">
                  Protocolo: {deResult.protocolNum ?? '—'} · Sincronizado local: {deResult.localDocUpdated ? 'Sí' : 'No'}
                </div>
              </div>
            )}
          </form>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[12px] text-left">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-1.5 pr-2">Operación</th>
                <th className="py-1.5 pr-2">Referencia</th>
                <th className="py-1.5 pr-2">Código DNIT</th>
                <th className="py-1.5 pr-2 text-right">HTTP</th>
                <th className="py-1.5 pl-2 text-right">Duración</th>
              </tr>
            </thead>
            <tbody>
              {(readiness?.recentLogs ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-3 text-center text-[var(--studio-muted)]">
                    Sin transmisiones mTLS registradas aún.
                  </td>
                </tr>
              ) : (
                (readiness?.recentLogs ?? []).slice(0, 10).map((log) => (
                  <tr key={log.logId} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-1.5 pr-2 font-mono font-semibold text-[var(--studio-ink)]">
                      {log.operation}
                    </td>
                    <td className="py-1.5 pr-2 font-mono text-[11px] text-[var(--studio-muted)]">
                      {log.targetRef ?? '—'}
                    </td>
                    <td className="py-1.5 pr-2 text-[var(--studio-body)]">
                      <span className="font-mono font-semibold">{log.dnitCode ?? '—'}</span>{' '}
                      <span className="text-[11px] text-[var(--studio-muted)]">
                        {log.dnitMessage ?? ''}
                      </span>
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono tabular-nums">
                      {log.httpStatus ?? '—'}
                    </td>
                    <td className="py-1.5 pl-2 text-right font-mono tabular-nums text-[var(--studio-muted)]">
                      {log.durationMs} ms
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
