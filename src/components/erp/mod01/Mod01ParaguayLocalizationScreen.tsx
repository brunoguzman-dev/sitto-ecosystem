'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileCheck,
  FileCode,
  FileSpreadsheet,
  Landmark,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { ErpFeedbackBanner, useErpFeedback } from '@/components/erp/ErpUiPrimitives';
import {
  PARAGUAY_NORMATIVE_2026,
  PY_DOC_TYPE_LABELS,
  PY_LEGAL_ENTITY_LABELS,
  PY_TAX_REGIME_LABELS,
  PY_TIMBRADO_TYPE_LABELS,
  validateParaguayRuc,
  type PyDocTypeCode,
  type PyTimbradoType,
  type TimbradoHealthStatus,
} from '@/lib/paraguay-catalog-2026';
import { formatearGuaranies } from '@/lib/formatters';
import type { Mod01CompanyDto, Mod01PyTimbradoDto } from '@/modules/administration/mod01-shared';
import { mod01FetchJson, preventSubmitDefault } from './mod01-client';
import { Mod01SifenMonitorView } from './Mod01SifenMonitorView';

type TabLocalizacion =
  | 'TIMBRADOS'
  | 'PARAMETROS_DNIT'
  | 'VALIDADOR_RUC'
  | 'SIFEN_EDOCS'
  | 'RG90_LIBROS';

const TABS: { id: TabLocalizacion; label: string; icon: React.ReactNode }[] = [
  { id: 'TIMBRADOS', label: 'Timbrados DNIT', icon: <FileCheck className="w-4 h-4" /> },
  { id: 'PARAMETROS_DNIT', label: 'Parámetros Fiscales PY 2026', icon: <Building2 className="w-4 h-4" /> },
  { id: 'VALIDADOR_RUC', label: 'Validador RUC Módulo 11', icon: <ShieldCheck className="w-4 h-4" /> },
  { id: 'SIFEN_EDOCS', label: 'Monitor e-Kuatia (SIFEN)', icon: <QrCode className="w-4 h-4" /> },
  { id: 'RG90_LIBROS', label: 'Libros IVA RG 90', icon: <FileSpreadsheet className="w-4 h-4" /> },
];

const HEALTH_BADGE_MAP: Record<TimbradoHealthStatus, { label: string; cls: string }> = {
  ACTIVE: {
    label: 'Vigente',
    cls: 'bg-[#ECF4CE] dark:bg-[#243016] text-[#243016] dark:text-[#CBE766] border border-[#C5DE7A] dark:border-[#364720]',
  },
  EXPIRING_SOON: {
    label: 'Por vencer',
    cls: 'bg-[#FEF3C7] dark:bg-amber-950/50 text-[#92400E] dark:text-amber-200 border border-[#F59E0B]/40',
  },
  EXPIRED: {
    label: 'Vencido · Bloqueado',
    cls: 'bg-[#FEF3F2] dark:bg-rose-950/50 text-[#B42318] dark:text-[#FCA5A5] border border-[#FDA29B] dark:border-rose-500/40',
  },
  EXHAUSTED: {
    label: 'Rango agotado',
    cls: 'bg-[#FEF3F2] dark:bg-rose-950/50 text-[#B42318] dark:text-[#FCA5A5] border border-[#FDA29B] dark:border-rose-500/40',
  },
  INACTIVE: {
    label: 'Inactivo',
    cls: 'bg-[var(--studio-elevated)] text-[var(--studio-muted)] border border-[var(--studio-border)]',
  },
};

export function Mod01ParaguayLocalizationScreen() {
  const { mensaje, setMensaje, ejecutarConFeedback } = useErpFeedback();

  const [activeTab, setActiveTab] = useState<TabLocalizacion>('TIMBRADOS');
  const [loading, setLoading] = useState(false);
  const [company, setCompany] = useState<Mod01CompanyDto | null>(null);
  const [companyMissing, setCompanyMissing] = useState(false);
  const [timbrados, setTimbrados] = useState<Mod01PyTimbradoDto[]>([]);

  const [modalNuevoTimbrado, setModalNuevoTimbrado] = useState(false);
  const [formTimbrado, setFormTimbrado] = useState({
    timbradoNumber: '',
    timbradoType: 'ELECTRONICO_SIFEN' as PyTimbradoType,
    docTypeCode: 'FE' as PyDocTypeCode,
    establishmentCode: '001',
    emissionPointCode: '001',
    validFrom: new Date().toISOString().slice(0, 10),
    validTo: `${new Date().getFullYear()}-12-31`,
    numberFrom: 1,
    numberTo: 50000,
    cscId: '',
    isContingency: false,
  });

  const [rucPrueba, setRucPrueba] = useState('');
  const resultadoValidacion = rucPrueba.trim() ? validateParaguayRuc(rucPrueba) : null;

  const refrescarDatos = useCallback(async () => {
    setLoading(true);
    try {
      setCompanyMissing(false);
      const [compRes, timbRes] = await Promise.allSettled([
        mod01FetchJson<{ company: Mod01CompanyDto }>('/api/v1/admin/company-settings'),
        mod01FetchJson<{ items: Mod01PyTimbradoDto[]; companyProvisioned?: boolean }>(
          '/api/v1/admin/timbrados'
        ),
      ]);

      if (compRes.status === 'fulfilled') {
        setCompany(compRes.value.company);
      } else {
        setCompany(null);
        setCompanyMissing(true);
      }

      if (timbRes.status === 'fulfilled') {
        setTimbrados(timbRes.value.items ?? []);
      } else {
        setTimbrados([]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refrescarDatos();
  }, [refrescarDatos]);

  const handleCrearTimbrado = async (e: React.FormEvent) => {
    preventSubmitDefault(e);
    await ejecutarConFeedback(
      async () => {
        await mod01FetchJson('/api/v1/admin/timbrados', {
          method: 'POST',
          body: JSON.stringify({
            timbradoNumber: formTimbrado.timbradoNumber.trim(),
            timbradoType: formTimbrado.timbradoType,
            docTypeCode: formTimbrado.docTypeCode,
            establishmentCode: formTimbrado.establishmentCode.trim(),
            emissionPointCode: formTimbrado.emissionPointCode.trim(),
            validFrom: formTimbrado.validFrom,
            validTo: formTimbrado.validTo,
            numberFrom: Number(formTimbrado.numberFrom) || 1,
            numberTo: Number(formTimbrado.numberTo) || 50000,
            cscId: formTimbrado.cscId.trim() || null,
            isContingency: formTimbrado.isContingency,
          }),
        });
        setModalNuevoTimbrado(false);
        setFormTimbrado((prev) => ({ ...prev, timbradoNumber: '', cscId: '' }));
      },
      `Timbrado DNIT ${formTimbrado.timbradoNumber.trim()} guardado en PostgreSQL.`,
      refrescarDatos
    );
  };

  const handleToggleTimbrado = async (t: Mod01PyTimbradoDto) => {
    await ejecutarConFeedback(
      async () => {
        await mod01FetchJson('/api/v1/admin/timbrados', {
          method: 'PATCH',
          body: JSON.stringify({
            timbradoId: t.timbradoId,
            isActive: !t.isActive,
          }),
        });
      },
      `Timbrado ${t.timbradoNumber} ${t.isActive ? 'desactivado' : 'reactivado'}.`,
      refrescarDatos
    );
  };

  const timbradosVigentes = timbrados.filter((t) => t.canIssue);
  const timbradoPrincipal = timbradosVigentes[0] ?? timbrados[0] ?? null;

  return (
    <div className="space-y-6">
      <ErpFeedbackBanner mensaje={mensaje} onClose={() => setMensaje(null)} />

      {/* Encabezado Localización Paraguay */}
      <section className="studio-card sitto-hero-glow rounded-[16px] p-5 lg:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="w-9 h-9 rounded-[10px] bg-[#243016] text-[#B4D927] border border-[#364720] flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <Landmark className="w-4 h-4" />
              </span>
              <h1 className="text-[20px] sm:text-[24px] font-bold text-[var(--studio-ink)]">
                Localización y timbrados
              </h1>
              <span className="px-2.5 py-0.5 rounded-[6px] bg-[#243016] text-[#EBF1DC] border border-[#364720] text-[11px] font-mono font-bold">
                e-Kuatia v150
              </span>
              <span className="px-2.5 py-0.5 rounded-[6px] studio-elevated text-[var(--studio-ink)] border border-[var(--studio-border)] text-[11px] font-mono font-bold">
                DNIT · Normativa Nov 2026
              </span>
            </div>
            <p className="text-[13px] text-[var(--studio-body)] max-w-3xl leading-relaxed">
              Timbrados DNIT, validación de RUC, parámetros fiscales de Paraguay y facturación electrónica.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] studio-elevated border border-[var(--studio-border)] text-[12px]">
              <span className="text-[var(--studio-muted)]">Modo Fiscal:</span>
              <span className="font-bold font-mono px-2 py-0.5 rounded-[5px] text-[11px] bg-[#6E8B14]/15 text-[#243016] dark:text-[#CBE766] border border-[#6E8B14]/35">
                OFFLINE_VALIDATED
              </span>
            </div>
            <button
              type="button"
              onClick={() => void refrescarDatos()}
              disabled={loading}
              className="p-2 min-h-[38px] rounded-[10px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer transition-colors"
              title="Refrescar datos fiscales"
              aria-label="Refrescar datos fiscales"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
          <div className="p-3.5 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-1">
            <div className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
              Sociedad Emisora
            </div>
            <div className="text-[15px] font-bold text-[var(--studio-ink)] truncate">
              {company ? company.legalName : 'Sin sociedad activa'}
            </div>
            <div className="text-[11.5px] font-mono text-[var(--studio-muted)]">
              {company ? `RUC ${company.taxId}` : 'Requiere alta en Gestión'}
            </div>
          </div>

          <div className="p-3.5 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-1">
            <div className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
              Timbrado Principal DNIT
            </div>
            <div className="text-[17px] font-bold text-[var(--studio-ink)] font-mono tabular-nums">
              {timbradoPrincipal ? timbradoPrincipal.timbradoNumber : 'Sin timbrado'}
            </div>
            <div className="text-[11.5px] text-[#495F08] dark:text-[#CBE766] font-mono font-medium">
              {timbradoPrincipal
                ? `${timbradoPrincipal.establishmentCode}-${timbradoPrincipal.emissionPointCode} · ${timbradoPrincipal.docTypeCode}`
                : 'Registrá un timbrado vigente'}
            </div>
          </div>

          <div className="p-3.5 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-1">
            <div className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
              Timbrados Habilitados
            </div>
            <div className="text-[17px] font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
              {timbradosVigentes.length} activos
            </div>
            <div className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
              {timbrados.length} registrados en total
            </div>
          </div>

          <div className="p-3.5 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-1">
            <div className="text-[11.5px] font-semibold text-[var(--studio-muted)]">
              Salario Mínimo Legal (Jul 2026)
            </div>
            <div className="text-[17px] font-bold text-[var(--studio-ink)] tabular-nums">
              Gs. {formatearGuaranies(PARAGUAY_NORMATIVE_2026.minWageMonthlyPyg)}
            </div>
            <div className="text-[11px] text-[var(--studio-muted)]">
              Decreto N.° 6.225/2026 · IPS 9% / 16,5%
            </div>
          </div>
        </div>
      </section>

      {companyMissing && (
        <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-[13px] text-[var(--studio-body)]">
            <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Todavía no creaste una sociedad activa en la base operativa. Creá primero la sociedad para registrar timbrados DNIT.
            </span>
          </div>
          <Link
            href="/erp/admin/companies"
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold shrink-0"
          >
            <span>Crear sociedad</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      )}

      {/* Pestañas */}
      <div className="flex border-b border-[var(--studio-border)] overflow-x-auto gap-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-4 py-2.5 text-[13px] font-semibold flex items-center gap-2 border-b-2 transition-colors cursor-pointer shrink-0 ${
              activeTab === t.id
                ? 'border-[#6E8B14] text-[#495F08] dark:text-[#CBE766]'
                : 'border-transparent text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* PESTAÑA 1: TIMBRADOS DNIT */}
      {activeTab === 'TIMBRADOS' && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                Timbrados DNIT
              </h2>
              <p className="text-[12.5px] text-[var(--studio-muted)]">
                Vigencia, puntos de expedición, alertas de vencimiento y rangos habilitados.
              </p>
            </div>
            <button
              type="button"
              disabled={!company}
              onClick={() => setModalNuevoTimbrado(true)}
              className="min-h-[38px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Nuevo Timbrado DNIT</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {timbrados.length === 0 ? (
              <div className="md:col-span-2 p-8 text-center studio-card rounded-[16px] text-[var(--studio-muted)] space-y-2">
                <FileCheck className="w-8 h-8 mx-auto text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
                <p className="font-semibold text-[var(--studio-ink)]">
                  No hay timbrados DNIT registrados para esta sociedad.
                </p>
                <p className="text-[12.5px]">
                  Usá &quot;Nuevo Timbrado DNIT&quot; para cargar tu timbrado electrónico o preimpreso y habilitar numeración fiscal.
                </p>
              </div>
            ) : (
              timbrados.map((t) => {
                const consumidos = Math.max(0, t.nextNumber - t.numberFrom);
                const totalRango = Math.max(1, t.numberTo - t.numberFrom + 1);
                const pct = Math.min(100, Math.round((consumidos / totalRango) * 100));
                const badge = HEALTH_BADGE_MAP[t.healthStatus];
                return (
                  <div
                    key={t.timbradoId}
                    className="studio-card rounded-[16px] p-5 space-y-3.5 border border-[var(--studio-border)]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[16px] font-bold text-[var(--studio-ink)] font-mono tabular-nums">
                            {t.timbradoNumber}
                          </span>
                          <span className={`px-2 py-0.5 rounded-[6px] text-[10.5px] font-bold ${badge.cls}`}>
                            {badge.label}
                          </span>
                          {t.isContingency && (
                            <span className="px-2 py-0.5 rounded-[6px] bg-amber-500/15 text-[#92400E] dark:text-amber-200 text-[10.5px] font-bold">
                              Contingencia
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-[var(--studio-body)]">
                          {PY_DOC_TYPE_LABELS[t.docTypeCode]} · {PY_TIMBRADO_TYPE_LABELS[t.timbradoType]}
                        </p>
                      </div>
                      <span className="px-2 py-1 rounded-[6px] studio-elevated text-[11px] font-mono font-bold text-[var(--studio-ink)]">
                        {t.establishmentCode}-{t.emissionPointCode}
                      </span>
                    </div>

                    {t.warningMessage && (
                      <div className="text-[12px] font-medium px-3 py-2 rounded-[8px] studio-elevated border border-[var(--studio-border)] text-[var(--studio-body)]">
                        {t.warningMessage}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px] pt-2 border-t border-[var(--studio-border)]">
                      <div>
                        <span className="text-[var(--studio-muted)]">Vigencia:</span>{' '}
                        <span className="font-mono tabular-nums text-[var(--studio-ink)]">
                          {t.validFrom} al {t.validTo}
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--studio-muted)]">Próximo folio:</span>{' '}
                        <span className="font-mono font-bold tabular-nums text-[#495F08] dark:text-[#CBE766]">
                          {t.establishmentCode}-{t.emissionPointCode}-{String(t.nextNumber).padStart(7, '0')}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-[11px] text-[var(--studio-muted)] tabular-nums">
                        <span>Rango: {t.numberFrom} al {t.numberTo}</span>
                        <span>{t.remainingNumbers.toLocaleString('es-PY')} disponibles ({pct}% usado)</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[var(--studio-elevated)] overflow-hidden">
                        <div className="h-full bg-[#6E8B14] transition-all" style={{ width: `${pct}%` }} />
                      </div>
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => void handleToggleTimbrado(t)}
                        className="px-3 py-1.5 rounded-[8px] studio-elevated border border-[var(--studio-border)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer"
                      >
                        {t.isActive ? 'Desactivar timbrado' : 'Reactivar timbrado'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* PESTAÑA 2: PARÁMETROS FISCALES PARAGUAY 2026 */}
      {activeTab === 'PARAMETROS_DNIT' && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="studio-card rounded-[16px] p-5 space-y-3 border border-[var(--studio-border)]">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
              <span>Perfil tributario</span>
            </h2>
            <div className="space-y-2 text-[12.5px]">
              <div className="flex justify-between py-1.5 border-b border-[var(--studio-border)]">
                <span className="text-[var(--studio-muted)]">Razón Social:</span>
                <span className="font-semibold text-[var(--studio-ink)]">{company?.legalName ?? 'Sin configurar'}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[var(--studio-border)]">
                <span className="text-[var(--studio-muted)]">RUC Emisor:</span>
                <span className="font-mono font-bold text-[var(--studio-ink)]">{company?.taxId ?? '---'}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[var(--studio-border)]">
                <span className="text-[var(--studio-muted)]">Tipo Societario:</span>
                <span className="font-semibold text-[var(--studio-ink)]">
                  {company ? PY_LEGAL_ENTITY_LABELS[company.legalEntityType] : '---'}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[var(--studio-border)]">
                <span className="text-[var(--studio-muted)]">Régimen IRE 2026:</span>
                <span className="font-semibold text-[#495F08] dark:text-[#CBE766]">
                  {company ? PY_TAX_REGIME_LABELS[company.taxRegime] : '---'}
                </span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-[var(--studio-muted)]">Obligaciones activas:</span>
                <span className="font-mono text-[11.5px] text-[var(--studio-ink)]">
                  {company
                    ? [
                        company.isRg90Obligated ? 'RG90' : null,
                        company.isSifenObligated ? 'SIFEN' : null,
                        company.isWithholdingAgentIva ? 'RET-IVA' : null,
                        company.isWithholdingAgentIre ? 'RET-IRE' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Estándar'
                    : '---'}
                </span>
              </div>
            </div>
          </div>

          <div className="studio-card rounded-[16px] p-5 space-y-3 border border-[var(--studio-border)]">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
              <span>Tasas vigentes (2026)</span>
            </h2>
            <div className="space-y-2 text-[12.5px]">
              <div className="flex justify-between py-1.5 border-b border-[var(--studio-border)]">
                <span className="text-[var(--studio-muted)]">IVA General / Reducido:</span>
                <span className="font-bold text-[var(--studio-ink)] tabular-nums">
                  {PARAGUAY_NORMATIVE_2026.ivaGeneralPct}% (÷11) · {PARAGUAY_NORMATIVE_2026.ivaReducedPct}% (÷21)
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[var(--studio-border)]">
                <span className="text-[var(--studio-muted)]">IRE General / Simple / IDU:</span>
                <span className="font-bold text-[var(--studio-ink)] tabular-nums">
                  IRE {PARAGUAY_NORMATIVE_2026.ireGeneralRatePct}% · IDU {PARAGUAY_NORMATIVE_2026.iduResidentRatePct}% / {PARAGUAY_NORMATIVE_2026.iduForeignRatePct}%
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[var(--studio-border)]">
                <span className="text-[var(--studio-muted)]">IPS Obrero / Patronal:</span>
                <span className="font-bold text-[var(--studio-ink)] tabular-nums">
                  {PARAGUAY_NORMATIVE_2026.ipsEmployeePct}% Obrero · {PARAGUAY_NORMATIVE_2026.ipsEmployerPct}% Patronal
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[var(--studio-border)]">
                <span className="text-[var(--studio-muted)]">Salario Mínimo Legal (Jul 2026):</span>
                <span className="font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                  Gs. {formatearGuaranies(PARAGUAY_NORMATIVE_2026.minWageMonthlyPyg)}
                </span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-[var(--studio-muted)]">Jornal Diario / Nocturno / Bonif. 5%:</span>
                <span className="font-semibold text-[var(--studio-ink)] tabular-nums text-right">
                  Gs. {formatearGuaranies(PARAGUAY_NORMATIVE_2026.minWageDailyPyg)} · Gs. {formatearGuaranies(PARAGUAY_NORMATIVE_2026.minWageNightMonthlyPyg)} · Gs. {formatearGuaranies(PARAGUAY_NORMATIVE_2026.familyBonusPerChildPyg)}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-[var(--studio-muted)] pt-1">
              Referencia: {PARAGUAY_NORMATIVE_2026.legalReference}.
            </p>
          </div>
        </section>
      )}

      {/* PESTAÑA 3: VALIDADOR INTERACTIVO RUC */}
      {activeTab === 'VALIDADOR_RUC' && (
        <section className="studio-card rounded-[16px] p-5 lg:p-6 space-y-5">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Validador de RUC
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)] max-w-2xl">
              Verificá cualquier RUC paraguayo antes de registrar clientes o proveedores.
            </p>
          </div>

          <div className="max-w-xl space-y-3">
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)] block">
              <span>Ingresá un RUC en formato BASE-DV</span>
              <input
                type="text"
                value={rucPrueba}
                onChange={(e) => setRucPrueba(e.target.value)}
                placeholder="Ej: 80098765-9"
                className="w-full px-3 py-2.5 rounded-[9px] studio-elevated text-[16px] sm:text-[14px] font-mono font-bold text-[var(--studio-ink)] border border-[var(--studio-border)] outline-none focus:border-[#6E8B14]"
              />
            </label>

            {resultadoValidacion &&
              (resultadoValidacion.valid ? (
                <div className="p-4 rounded-[12px] bg-[#ECF4CE] dark:bg-[#243016]/50 border border-[#C5DE7A] dark:border-[#364720] text-[#243016] dark:text-[#EBF1DC] space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-[14px] text-[#495F08] dark:text-[#CBE766]">
                    <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                    <span>RUC válido según algoritmo Módulo 11</span>
                  </div>
                  <div className="text-[12.5px] font-mono space-y-0.5 tabular-nums">
                    <div>Base: <strong>{resultadoValidacion.base}</strong> · DV: <strong>-{resultadoValidacion.dvComputed}</strong></div>
                    <div>Formato normalizado: <strong>{resultadoValidacion.formatted}</strong></div>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-[12px] bg-[#FEF3F2] dark:bg-rose-950/50 border border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-[#FCA5A5] space-y-2">
                  <div className="flex items-center gap-2 font-bold text-[14px]">
                    <XCircle className="w-5 h-5" aria-hidden="true" />
                    <span>RUC inválido</span>
                  </div>
                  <p className="text-[12.5px]">{resultadoValidacion.error}</p>
                  {resultadoValidacion.base && resultadoValidacion.dvComputed !== undefined && (
                    <button
                      type="button"
                      onClick={() => setRucPrueba(resultadoValidacion.formatted)}
                      className="px-3 py-1.5 rounded-[8px] studio-elevated border border-[var(--studio-border)] text-[var(--studio-ink)] font-mono text-[12px] font-bold hover:border-[#6E8B14] cursor-pointer"
                    >
                      Aplicar formato válido: {resultadoValidacion.formatted}
                    </button>
                  )}
                </div>
              ))}
          </div>
        </section>
      )}

      {/* PESTAÑA 4: MONITOR E-KUATIA SIFEN */}
      {activeTab === 'SIFEN_EDOCS' && <Mod01SifenMonitorView />}

      {/* PESTAÑA 5: LIBROS RG 90 */}
      {activeTab === 'RG90_LIBROS' && (
        <section className="studio-card rounded-[16px] p-5 lg:p-6 space-y-3 border border-[var(--studio-border)]">
          <div className="flex items-center gap-2.5">
            <FileCode className="w-5 h-5 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              RG 90 y Formulario 120
            </h2>
          </div>
          <p className="text-[13px] text-[var(--studio-body)] max-w-3xl leading-relaxed">
            La exportación oficial de libros de Ventas, Compras, Retenciones y borrador mensual del Formulario 120 se conecta directamente
            con el Libro Mayor contable y las facturas contabilizadas en el <strong>Sprint 2 (Contabilidad, Bancos y Tributación PY)</strong>.
          </p>
        </section>
      )}

      {/* MODAL REGISTRAR NUEVO TIMBRADO */}
      {modalNuevoTimbrado && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Registrar Timbrado DNIT"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
        >
          <form
            onSubmit={(e) => void handleCrearTimbrado(e)}
            className="studio-card rounded-[16px] max-w-lg w-full max-h-[90dvh] overflow-y-auto p-5 space-y-4 shadow-2xl border border-[var(--studio-border)]"
          >
            <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-3">
              <h3 className="font-bold text-[16px] text-[var(--studio-ink)] flex items-center gap-2">
                <FileCheck className="w-5 h-5 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
                <span>Registrar Timbrado DNIT</span>
              </h3>
              <button
                type="button"
                onClick={() => setModalNuevoTimbrado(false)}
                aria-label="Cerrar modal timbrado"
                className="p-1.5 rounded-[8px] hover:bg-[var(--studio-elevated)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3 text-[12.5px]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 font-semibold text-[var(--studio-body)]">
                  <span>N° de Timbrado (8 dígitos)</span>
                  <input
                    type="text"
                    required
                    maxLength={8}
                    placeholder="16842519"
                    value={formTimbrado.timbradoNumber}
                    onChange={(e) => setFormTimbrado({ ...formTimbrado, timbradoNumber: e.target.value })}
                    className="w-full min-h-[40px] px-3 py-2 rounded-[8px] studio-elevated text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] border border-[var(--studio-border)] font-mono"
                  />
                </label>

                <label className="space-y-1 font-semibold text-[var(--studio-body)]">
                  <span>Tipo de Timbrado</span>
                  <select
                    value={formTimbrado.timbradoType}
                    onChange={(e) => setFormTimbrado({ ...formTimbrado, timbradoType: e.target.value as PyTimbradoType })}
                    className="w-full min-h-[40px] px-3 py-2 rounded-[8px] studio-elevated text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] border border-[var(--studio-border)]"
                  >
                    {Object.entries(PY_TIMBRADO_TYPE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="space-y-1 font-semibold text-[var(--studio-body)] block">
                <span>Documento Autorizado</span>
                <select
                  value={formTimbrado.docTypeCode}
                  onChange={(e) => setFormTimbrado({ ...formTimbrado, docTypeCode: e.target.value as PyDocTypeCode })}
                  className="w-full min-h-[40px] px-3 py-2 rounded-[8px] studio-elevated text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] border border-[var(--studio-border)]"
                >
                  {Object.entries(PY_DOC_TYPE_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>{lbl}</option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 font-semibold text-[var(--studio-body)]">
                  <span>Establecimiento (001)</span>
                  <input
                    type="text"
                    required
                    maxLength={3}
                    value={formTimbrado.establishmentCode}
                    onChange={(e) => setFormTimbrado({ ...formTimbrado, establishmentCode: e.target.value })}
                    className="w-full min-h-[40px] px-3 py-2 rounded-[8px] studio-elevated text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] border border-[var(--studio-border)] font-mono"
                  />
                </label>

                <label className="space-y-1 font-semibold text-[var(--studio-body)]">
                  <span>Punto Expedición (001)</span>
                  <input
                    type="text"
                    required
                    maxLength={3}
                    value={formTimbrado.emissionPointCode}
                    onChange={(e) => setFormTimbrado({ ...formTimbrado, emissionPointCode: e.target.value })}
                    className="w-full min-h-[40px] px-3 py-2 rounded-[8px] studio-elevated text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] border border-[var(--studio-border)] font-mono"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 font-semibold text-[var(--studio-body)]">
                  <span>Vigencia Desde</span>
                  <input
                    type="date"
                    required
                    value={formTimbrado.validFrom}
                    onChange={(e) => setFormTimbrado({ ...formTimbrado, validFrom: e.target.value })}
                    className="w-full min-h-[40px] px-3 py-2 rounded-[8px] studio-elevated text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] border border-[var(--studio-border)] font-mono"
                  />
                </label>

                <label className="space-y-1 font-semibold text-[var(--studio-body)]">
                  <span>Vigencia Hasta</span>
                  <input
                    type="date"
                    required
                    value={formTimbrado.validTo}
                    onChange={(e) => setFormTimbrado({ ...formTimbrado, validTo: e.target.value })}
                    className="w-full min-h-[40px] px-3 py-2 rounded-[8px] studio-elevated text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] border border-[var(--studio-border)] font-mono"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="space-y-1 font-semibold text-[var(--studio-body)]">
                  <span>Desde N°</span>
                  <input
                    type="number"
                    min={1}
                    required
                    value={formTimbrado.numberFrom}
                    onChange={(e) => setFormTimbrado({ ...formTimbrado, numberFrom: Number(e.target.value) })}
                    className="w-full min-h-[40px] px-3 py-2 rounded-[8px] studio-elevated text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] border border-[var(--studio-border)] font-mono tabular-nums"
                  />
                </label>
                <label className="space-y-1 font-semibold text-[var(--studio-body)]">
                  <span>Hasta N°</span>
                  <input
                    type="number"
                    min={1}
                    required
                    value={formTimbrado.numberTo}
                    onChange={(e) => setFormTimbrado({ ...formTimbrado, numberTo: Number(e.target.value) })}
                    className="w-full min-h-[40px] px-3 py-2 rounded-[8px] studio-elevated text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] border border-[var(--studio-border)] font-mono tabular-nums"
                  />
                </label>
                <label className="space-y-1 font-semibold text-[var(--studio-body)]">
                  <span>ID CSC (opcional)</span>
                  <input
                    type="text"
                    maxLength={10}
                    placeholder="0001"
                    value={formTimbrado.cscId}
                    onChange={(e) => setFormTimbrado({ ...formTimbrado, cscId: e.target.value })}
                    className="w-full min-h-[40px] px-3 py-2 rounded-[8px] studio-elevated text-[16px] sm:text-[12.5px] text-[var(--studio-ink)] border border-[var(--studio-border)] font-mono"
                  />
                </label>
              </div>

              <label className="flex items-center gap-2 font-medium text-[var(--studio-body)] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={formTimbrado.isContingency}
                  onChange={(e) => setFormTimbrado({ ...formTimbrado, isContingency: e.target.checked })}
                  className="accent-[#6E8B14]"
                />
                <span>Serie habilitada para contingencia SIFEN</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--studio-border)]">
              <button
                type="button"
                onClick={() => setModalNuevoTimbrado(false)}
                className="px-4 py-2 rounded-[8px] studio-elevated text-[12.5px] font-medium text-[var(--studio-ink)] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 py-2 rounded-[8px] bg-[#6E8B14] hover:bg-[#556D10] text-white font-bold text-[12.5px] cursor-pointer transition-colors"
              >
                Guardar Timbrado
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
