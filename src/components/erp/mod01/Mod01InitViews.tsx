'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarRange,
  CheckCircle2,
  FileKey2,
  ImagePlus,
  Lock,
  Plus,
  RefreshCw,
  Scale,
  Shield,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { GoldenArrowLink, JournalPreviewModal, type JournalPreviewData } from '@/components/erp/core';
import { getErpDocumentTypeLabel } from '@/erp/navigation/erp-document-labels';
import {
  MOD01_DOCUMENT_TYPES,
  type DataOwnershipPermission,
  type LicenseType,
  type Mod01BranchDto,
  type Mod01CompanyDto,
  type Mod01CompanySettingsDto,
  type Mod01DocumentSeriesDto,
  type Mod01PostingPeriodDto,
  type Mod01UserDto,
  type PeriodStatus,
  type PermissionLevel,
} from '@/modules/administration/mod01-shared';
import {
  PY_DEPARTMENTS_SIFEN,
  PY_LEGAL_ENTITY_LABELS,
  PY_TAX_REGIME_LABELS,
  validateEntityTypeAndRegime,
  validateParaguayRuc,
  type PyLegalEntityType,
  type PyTaxRegime,
} from '@/lib/paraguay-catalog-2026';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import {
  mod01FetchJson,
  preventSubmitDefault,
  setActiveMod01CompanyId,
} from './mod01-client';
import { Mod01RbacGovernancePanel } from './Mod01RbacGovernancePanel';

const BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
const BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer';
const INPUT_CLS =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

function NoticeBanner({
  error,
  ok,
}: {
  error: string | null;
  ok: string | null;
}) {
  if (!error && !ok) return null;
  return (
    <div
      role="status"
      className={`rounded-[10px] px-4 py-2.5 text-[13px] font-medium flex items-center gap-2 border ${
        error
          ? 'bg-[#B42318]/10 border-[#B42318]/40 text-[#B42318] dark:text-[#FCA5A5]'
          : 'bg-[#556D10]/12 border-[#556D10]/40 text-[#3B4D0B] dark:text-[#D9F99D]'
      }`}
    >
      {error ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
      <span>{error ?? ok}</span>
    </div>
  );
}

function ParaguayRucBadge({
  value,
  onApplyFormatted,
}: {
  value: string;
  onApplyFormatted: (formatted: string) => void;
}) {
  if (!value.trim()) return null;
  const check = validateParaguayRuc(value);
  if (check.valid) {
    return (
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11.5px] font-medium text-[#495F08] dark:text-[#CBE766]">
        <span>RUC válido (Módulo 11 · DV -{check.dvComputed})</span>
        <span className="font-mono font-bold">{check.formatted}</span>
      </div>
    );
  }
  return (
    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-medium text-[#B42318] dark:text-[#FCA5A5]">
      <span>{check.error}</span>
      {check.base && check.dvComputed !== undefined && (
        <button
          type="button"
          onClick={() => onApplyFormatted(check.formatted)}
          className="px-2 py-0.5 rounded-[6px] studio-elevated border border-[var(--studio-border)] text-[var(--studio-ink)] font-mono font-bold hover:border-[#6E8B14] cursor-pointer"
        >
          Aplicar {check.formatted}
        </button>
      )}
    </div>
  );
}

export function Mod01OverviewHub() {
  const [loaded, setLoaded] = useState(false);
  const [readiness, setReadiness] = useState<{
    completedSteps: number;
    totalSteps: number;
    progressPct: number;
    steps: Array<{
      key: string;
      label: string;
      description: string;
      completed: boolean;
      href: string;
      metricLabel: string;
    }>;
  } | null>(null);
  const [data, setData] = useState<{
    overview?: {
      company: Mod01CompanyDto | null;
      settings: Mod01CompanySettingsDto | null;
      branchesCount: number;
      periodsCount: number;
      seriesCount: number;
      usersCount: number;
      alertsCount: number;
    } | null;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      mod01FetchJson<NonNullable<typeof data>>('/api/v1/admin/companies'),
      mod01FetchJson<NonNullable<typeof readiness>>('/api/v1/admin/readiness').catch(() => null),
    ])
      .then(([res, rdy]) => {
        setData(res);
        if (rdy) setReadiness(rdy);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  const ov = data?.overview;
  const quickCards = [
    { href: '/erp/admin/companies', title: 'Selección de sociedad', desc: 'Cambiar sociedad activa o dar de alta una nueva base fiscal.' },
    { href: '/erp/admin/init/company-details', title: 'Detalles de la sociedad', desc: 'Razón social, identificador fiscal, sucursal matriz y contabilidad básica.' },
    { href: '/erp/admin/init/general-settings', title: 'Parametrizaciones generales', desc: 'Monedas, inventario perpetuo, decimales, límites y candados post-transacción.' },
    { href: '/erp/admin/init/posting-periods', title: 'Períodos contables', desc: 'Generación de ejercicio fiscal, subperíodos mensuales y control de bloqueo.' },
    { href: '/erp/admin/init/document-numbering', title: 'Numeración documental', desc: 'Series correlativas sin huecos por sucursal y tipo de objeto.' },
    { href: '/erp/admin/init/document-settings', title: 'Configuración documental', desc: 'Cálculo de ganancia bruta, alertas de stock mínimo y glosas.' },
    { href: '/erp/admin/init/users', title: 'Usuarios y licencias', desc: 'Alta de usuarios, licencias nominativas y protección de superusuarios.' },
    { href: '/erp/admin/init/authorizations', title: 'Autorizaciones RBAC', desc: 'Grupos transversales y matriz de permisos por objeto del sistema.' },
    { href: '/erp/admin/init/data-ownership', title: 'Propiedad de datos', desc: 'Jerarquía comercial entre pares/subordinados y aislamiento por sucursal.' },
    { href: '/erp/admin/init/opening-balances', title: 'Saldos iniciales', desc: 'Carga de apertura de Mayor, Socios e Inventario (FIFO / Promedio).' },
    { href: '/erp/admin/definitions', title: 'Definiciones maestras', desc: 'Sucursales, condiciones de pago 100%, gastos y determinación G/L.' },
    { href: '/erp/admin/exchange-rates', title: 'Tipos de cambio', desc: 'Tasas diarias Directa / Indirecta con aritmética decimal exacta.' },
    { href: '/erp/admin/approvals', title: 'Aprobaciones y sustitutos', desc: 'Etapas, modelos de autorización y delegación temporal auditable.' },
    { href: '/erp/admin/alerts', title: 'Gestión de alertas', desc: 'Consultas en sandbox PostgreSQL de solo lectura y mensajería interna.' },
    { href: '/erp/admin/customization', title: 'Personalización', desc: 'Campos de usuario (UDF), tablas de usuario (UDT) y búsquedas formateadas.' },
    { href: '/erp/admin/utilities', title: 'Utilidades e integridad', desc: 'Auditoría contable 4 invariantes, privacidad GDPR/LGPD y Quick Copy.' },
  ];

  return (
    <div className="space-y-5">
      {readiness && (
        <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                Puesta en marcha MiPyME
              </h2>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Verificación en vivo de los 5 requisitos mínimos para facturar, controlar stock y operar sin fricción.
              </p>
            </div>
            <span className="tabular-nums text-[13px] font-bold text-[#495F08] dark:text-[#CBE766]">
              {readiness.completedSteps} / {readiness.totalSteps} ({readiness.progressPct}%)
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--studio-border)] overflow-hidden">
            <div
              className="h-full bg-[#6E8B14] transition-all"
              style={{ width: `${readiness.progressPct}%` }}
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
            {readiness.steps.map((st) => (
              <Link
                key={st.key}
                href={st.href}
                className={`rounded-[10px] p-3 border transition-colors flex flex-col justify-between gap-1.5 ${
                  st.completed
                    ? 'border-[#6E8B14]/45 bg-[#ECF4CE]/35 dark:bg-[#B4D927]/10'
                    : 'border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14]'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <span className="text-[12.5px] font-bold text-[var(--studio-ink)] leading-snug">
                    {st.label}
                  </span>
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 ${
                      st.completed ? 'text-[#6E8B14]' : 'text-[var(--studio-muted)]/40'
                    }`}
                  />
                </div>
                <span className="text-[11px] font-mono text-[var(--studio-muted)] tabular-nums">
                  {st.metricLabel}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
        <div className="studio-card rounded-[13px] p-4 space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Sociedad activa</p>
          <p className="text-[15px] font-bold text-[var(--studio-ink)] truncate">
            {ov?.company?.legalName ?? (loaded ? 'Sin sociedad configurada' : 'Cargando...')}
          </p>
          <p className="text-[12px] font-mono text-[var(--studio-muted)]">
            {ov?.company?.companyCode ?? '---'} · {ov?.settings?.localCurrency ?? 'PYG'}/{ov?.settings?.systemCurrency ?? 'USD'}
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Estado estructural</p>
          <p className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
            <Lock className="w-4 h-4 text-[#556D10]" />
            <span>{ov?.company?.hasPostedTransactions ? 'Contabilización iniciada' : 'Pre-transaccional editable'}</span>
          </p>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Multi-Sucursal: {ov?.settings?.isMultiBranchEnabled ? 'Activo' : 'Centralizado'}
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Períodos y Series</p>
          <p className="text-[18px] font-bold text-[var(--studio-ink)] tabular-nums">
            {ov?.periodsCount ?? 0} períodos · {ov?.seriesCount ?? 0} series
          </p>
          <p className="text-[12px] text-[var(--studio-muted)]">{ov?.branchesCount ?? 0} sucursales activas</p>
        </div>
        <div className="studio-card rounded-[13px] p-4 space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Gobernanza y Alertas</p>
          <p className="text-[18px] font-bold text-[var(--studio-ink)] tabular-nums">
            {ov?.usersCount ?? 0} usuarios · {ov?.alertsCount ?? 0} alertas
          </p>
          <p className="text-[12px] text-[var(--studio-muted)]">RLS forzado por empresa</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {quickCards.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="studio-card rounded-[13px] p-4 flex flex-col justify-between gap-2 hover:border-[#556D10] transition-colors"
          >
            <div className="space-y-1">
              <p className="text-[14px] font-bold text-[var(--studio-ink)]">{c.title}</p>
              <p className="text-[12.5px] text-[var(--studio-body)] leading-snug">{c.desc}</p>
            </div>
            <span className="text-[12px] font-bold text-[#556D10] dark:text-[#A3E635] inline-flex items-center gap-1 pt-1">
              <span>Abrir submódulo</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function Mod01CompaniesScreen() {
  const [companies, setCompanies] = useState<Mod01CompanyDto[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [companyCode, setCompanyCode] = useState('');
  const [legalName, setLegalName] = useState('');
  const [taxId, setTaxId] = useState('');
  const [legalEntityType, setLegalEntityType] = useState<PyLegalEntityType>('SA');
  const [taxRegime, setTaxRegime] = useState<PyTaxRegime>('IRE_GENERAL');
  const [pyDepartmentCode, setPyDepartmentCode] = useState<number>(1);
  const [pyCityName, setPyCityName] = useState('Asunción');
  const [economicActivityCode, setEconomicActivityCode] = useState('');
  const [economicActivityDesc, setEconomicActivityDesc] = useState('');
  const [localCurrency, setLocalCurrency] = useState('PYG');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod01FetchJson<{
        activeContext: { companyId: number } | null;
        companies: Mod01CompanyDto[];
      }>('/api/v1/admin/companies');
      setCompanies(res.companies);
      setActiveId(res.activeContext ? res.activeContext.companyId : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando sociedades');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSelect = (cid: number) => {
    setActiveMod01CompanyId(cid);
    setActiveId(cid);
    setOk(`Sociedad #${cid} seleccionada como contexto activo de Gestión.`);
    setError(null);
  };

  const handleEntityChange = (nextEntity: PyLegalEntityType) => {
    setLegalEntityType(nextEntity);
    const check = validateEntityTypeAndRegime(nextEntity, taxRegime);
    if (!check.valid) {
      setTaxRegime('IRE_GENERAL');
    }
  };

  const regimeValidation = validateEntityTypeAndRegime(legalEntityType, taxRegime);
  const rucValidation = taxId.trim() ? validateParaguayRuc(taxId) : null;

  const handleCreate = async () => {
    setError(null);
    setOk(null);
    if (!regimeValidation.valid) {
      setError(regimeValidation.error ?? 'Régimen tributario incompatible con el tipo societario.');
      return;
    }
    if (rucValidation && !rucValidation.valid) {
      setError(rucValidation.error ?? 'RUC inválido.');
      return;
    }
    try {
      const created = await mod01FetchJson<{ company: Mod01CompanyDto }>('/api/v1/admin/companies', {
        method: 'POST',
        body: JSON.stringify({
          companyCode,
          legalName,
          taxId: rucValidation ? rucValidation.formatted : taxId,
          legalEntityType,
          taxRegime,
          pyDepartmentCode,
          pyCityName,
          economicActivityCode,
          economicActivityDesc,
          localCurrency,
          systemCurrency: 'USD',
          syncToMod02: true,
        }),
      });
      setActiveMod01CompanyId(created.company.companyId);
      setCompanyCode('');
      setLegalName('');
      setTaxId('');
      setEconomicActivityCode('');
      setEconomicActivityDesc('');
      setOk(`Sociedad ${created.company.companyCode} creada y activada en PostgreSQL.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al crear sociedad');
    }
  };

  return (
    <div className="space-y-4">
      <NoticeBanner error={error} ok={ok} />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 studio-card rounded-[14px] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#556D10] dark:text-[#CBE766]" />
              <span>Sociedades registradas en la instancia ERP</span>
            </h2>
            <button type="button" onClick={load} className={BTN_SECONDARY}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualizar</span>
            </button>
          </div>
          {companies.length === 0 ? (
            <div className="p-6 rounded-[12px] studio-elevated border border-[var(--studio-border)] text-center space-y-2">
              <Building2 className="w-7 h-7 mx-auto text-[#6E8B14]" aria-hidden="true" />
              <p className="text-[14px] font-bold text-[var(--studio-ink)]">
                Base operativa limpia — Configurá tu primera sociedad paraguaya
              </p>
              <p className="text-[12.5px] text-[var(--studio-muted)] max-w-md mx-auto">
                Completá el formulario lateral con Razón Social, Tipo Societario, Régimen IRE 2026 y RUC validado (Módulo 11) para iniciar operaciones.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                    <th className="py-2 pr-3">Código</th>
                    <th className="py-2 pr-3">Razón Social</th>
                    <th className="py-2 pr-3">RUC</th>
                    <th className="py-2 pr-3">Régimen PY</th>
                    <th className="py-2 pr-3">Estado</th>
                    <th className="py-2 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {companies.map((c) => {
                    const selected = c.companyId === activeId;
                    return (
                      <tr key={c.companyId} className="border-b border-[var(--studio-border)]/60">
                        <td className="py-2.5 pr-3 font-mono font-bold text-[var(--studio-ink)]">{c.companyCode}</td>
                        <td className="py-2.5 pr-3 text-[var(--studio-ink)]">
                          <div className="font-semibold">{c.legalName}</div>
                          <div className="text-[11px] text-[var(--studio-muted)]">{c.legalEntityType} · {c.pyCityName ?? 'Paraguay'}</div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[var(--studio-muted)]">{c.taxId}</td>
                        <td className="py-2.5 pr-3 font-mono text-[11.5px] text-[var(--studio-body)]">{c.taxRegime}</td>
                        <td className="py-2.5 pr-3">
                          <span className="text-[12px] font-semibold">
                            {c.hasPostedTransactions ? 'Transaccional' : 'Pre-Transaccional'}
                          </span>
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleSelect(c.companyId)}
                            className={selected ? BTN_PRIMARY : BTN_SECONDARY}
                          >
                            {selected ? 'Activa' : 'Seleccionar'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <form onSubmit={(e) => { preventSubmitDefault(e); handleCreate(); }} className="studio-card rounded-[14px] p-5 space-y-3">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">Alta de sociedad Paraguay</h2>
          <div className="space-y-2.5">
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Código único de sociedad</span>
              <input value={companyCode} onChange={(e) => setCompanyCode(e.target.value)} placeholder="EJ: MI-EMPRESA-PY" required className={INPUT_CLS} />
            </label>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Razón social legal</span>
              <input value={legalName} onChange={(e) => setLegalName(e.target.value)} placeholder="Industrias del Paraguay S.A." required className={INPUT_CLS} />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Tipo societario</span>
                <select value={legalEntityType} onChange={(e) => handleEntityChange(e.target.value as PyLegalEntityType)} className={INPUT_CLS}>
                  {Object.entries(PY_LEGAL_ENTITY_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>{lbl}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Régimen tributario</span>
                <select value={taxRegime} onChange={(e) => setTaxRegime(e.target.value as PyTaxRegime)} className={INPUT_CLS}>
                  {Object.entries(PY_TAX_REGIME_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>{lbl}</option>
                  ))}
                </select>
              </label>
            </div>
            {!regimeValidation.valid && (
              <p className="text-[11.5px] font-medium text-[#B42318] dark:text-[#FCA5A5]">
                {regimeValidation.error}
              </p>
            )}
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>RUC DNIT (Módulo 11)</span>
              <input value={taxId} onChange={(e) => setTaxId(e.target.value)} placeholder="80098765-9" required className={`${INPUT_CLS} font-mono`} />
              <ParaguayRucBadge value={taxId} onApplyFormatted={setTaxId} />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Departamento (SIFEN)</span>
                <select
                  value={pyDepartmentCode}
                  onChange={(e) => {
                    const code = Number(e.target.value);
                    setPyDepartmentCode(code);
                    const found = PY_DEPARTMENTS_SIFEN.find((d) => d.code === code);
                    if (found) setPyCityName(found.principalCity);
                  }}
                  className={INPUT_CLS}
                >
                  {PY_DEPARTMENTS_SIFEN.map((d) => (
                    <option key={d.code} value={d.code}>{String(d.code).padStart(2, '0')} · {d.name}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Ciudad</span>
                <input value={pyCityName} onChange={(e) => setPyCityName(e.target.value)} placeholder="Asunción" className={INPUT_CLS} />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Cód. Act. DNIT</span>
                <input value={economicActivityCode} onChange={(e) => setEconomicActivityCode(e.target.value)} placeholder="46900" className={`${INPUT_CLS} font-mono`} />
              </label>
              <label className="sm:col-span-2 block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Actividad económica principal</span>
                <input value={economicActivityDesc} onChange={(e) => setEconomicActivityDesc(e.target.value)} placeholder="Comercio al por mayor" className={INPUT_CLS} />
              </label>
            </div>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Moneda local (ISO 4217)</span>
              <select value={localCurrency} onChange={(e) => setLocalCurrency(e.target.value)} className={INPUT_CLS}>
                <option value="PYG">PYG — Guaraní Paraguayo</option>
                <option value="USD">USD — Dólar Estadounidense</option>
                <option value="BRL">BRL — Real Brasileño</option>
                <option value="EUR">EUR — Euro</option>
              </select>
            </label>
          </div>
          <button type="submit" className={BTN_PRIMARY}>
            <Plus className="w-4 h-4" />
            <span>Crear sociedad</span>
          </button>
        </form>
      </div>
    </div>
  );
}

export function Mod01CompanyDetailsScreen() {
  const [company, setCompany] = useState<Mod01CompanyDto | null>(null);
  const [settings, setSettings] = useState<Mod01CompanySettingsDto | null>(null);
  const [notProvisioned, setNotProvisioned] = useState(false);
  const [legalName, setLegalName] = useState('');
  const [tradeName, setTradeName] = useState('');
  const [taxId, setTaxId] = useState('');
  const [legalEntityType, setLegalEntityType] = useState<PyLegalEntityType>('SA');
  const [taxRegime, setTaxRegime] = useState<PyTaxRegime>('IRE_GENERAL');
  const [economicActivityCode, setEconomicActivityCode] = useState('');
  const [economicActivityDesc, setEconomicActivityDesc] = useState('');
  const [secondaryActivityCode, setSecondaryActivityCode] = useState('');
  const [secondaryActivityDesc, setSecondaryActivityDesc] = useState('');
  const [pyDepartmentCode, setPyDepartmentCode] = useState<number>(1);
  const [pyDistrictName, setPyDistrictName] = useState('');
  const [pyCityName, setPyCityName] = useState('');
  const [addressStreet, setAddressStreet] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [legalRepresentativeName, setLegalRepresentativeName] = useState('');
  const [legalRepresentativeDoc, setLegalRepresentativeDoc] = useState('');
  const [accountantName, setAccountantName] = useState('');
  const [accountantRuc, setAccountantRuc] = useState('');
  const [accountantLicense, setAccountantLicense] = useState('');
  const [isWithholdingAgentIva, setIsWithholdingAgentIva] = useState(false);
  const [isWithholdingAgentIre, setIsWithholdingAgentIre] = useState(false);
  const [isSifenObligated, setIsSifenObligated] = useState(false);
  const [isRg90Obligated, setIsRg90Obligated] = useState(true);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [headerImageUrl, setHeaderImageUrl] = useState<string | null>(null);
  const [documentFooterNote, setDocumentFooterNote] = useState('');
  const [defaultPaperFormat, setDefaultPaperFormat] = useState<'A4' | 'OFICIO'>('A4');
  const [brandingBusy, setBrandingBusy] = useState<'logo' | 'header' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setNotProvisioned(false);
      const res = await mod01FetchJson<{
        company: Mod01CompanyDto;
        settings: Mod01CompanySettingsDto;
      }>('/api/v1/admin/company-settings');
      const c = res.company;
      setCompany(c);
      setSettings(res.settings);
      setLegalName(c.legalName);
      setTradeName(c.tradeName ?? '');
      setTaxId(c.taxId ?? '');
      setLegalEntityType(c.legalEntityType ?? 'SA');
      setTaxRegime(c.taxRegime ?? 'IRE_GENERAL');
      setEconomicActivityCode(c.economicActivityCode ?? '');
      setEconomicActivityDesc(c.economicActivityDesc ?? '');
      setSecondaryActivityCode(c.secondaryActivityCode ?? '');
      setSecondaryActivityDesc(c.secondaryActivityDesc ?? '');
      setPyDepartmentCode(c.pyDepartmentCode ?? 1);
      setPyDistrictName(c.pyDistrictName ?? '');
      setPyCityName(c.pyCityName ?? c.addressCity ?? '');
      setAddressStreet(c.addressStreet ?? '');
      setPhone(c.phone ?? '');
      setEmail(c.email ?? '');
      setLegalRepresentativeName(c.legalRepresentativeName ?? '');
      setLegalRepresentativeDoc(c.legalRepresentativeDoc ?? '');
      setAccountantName(c.accountantName ?? '');
      setAccountantRuc(c.accountantRuc ?? '');
      setAccountantLicense(c.accountantLicense ?? '');
      setIsWithholdingAgentIva(Boolean(c.isWithholdingAgentIva));
      setIsWithholdingAgentIre(Boolean(c.isWithholdingAgentIre));
      setIsSifenObligated(Boolean(c.isSifenObligated));
      setIsRg90Obligated(c.isRg90Obligated !== undefined ? Boolean(c.isRg90Obligated) : true);
      setLogoUrl(c.logoUrl ?? null);
      setHeaderImageUrl(c.headerImageUrl ?? null);
      setDocumentFooterNote(c.documentFooterNote ?? '');
      setDefaultPaperFormat(c.defaultPaperFormat === 'OFICIO' ? 'OFICIO' : 'A4');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error cargando detalles';
      if (msg.includes('No existe una sociedad') || msg.includes('COMPANY_NOT_PROVISIONED')) {
        setNotProvisioned(true);
      } else {
        setError(msg);
      }
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const regimeCheck = validateEntityTypeAndRegime(legalEntityType, taxRegime);

  const handleSave = async () => {
    setError(null);
    setOk(null);
    if (!regimeCheck.valid) {
      setError(regimeCheck.error ?? 'Régimen tributario inválido para este tipo societario.');
      return;
    }
    try {
      const res = await mod01FetchJson<{ company: Mod01CompanyDto }>('/api/v1/admin/company-settings', {
        method: 'PATCH',
        body: JSON.stringify({
          target: 'COMPANY_DETAILS',
          payload: {
            legalName,
            tradeName: tradeName || null,
            taxId,
            legalEntityType,
            taxRegime,
            economicActivityCode: economicActivityCode || null,
            economicActivityDesc: economicActivityDesc || null,
            secondaryActivityCode: secondaryActivityCode || null,
            secondaryActivityDesc: secondaryActivityDesc || null,
            pyDepartmentCode,
            pyDistrictName: pyDistrictName || null,
            pyCityName: pyCityName || null,
            addressCity: pyCityName || null,
            addressStreet: addressStreet || null,
            phone: phone || null,
            email: email || null,
            legalRepresentativeName: legalRepresentativeName || null,
            legalRepresentativeDoc: legalRepresentativeDoc || null,
            accountantName: accountantName || null,
            accountantRuc: accountantRuc || null,
            accountantLicense: accountantLicense || null,
            isWithholdingAgentIva,
            isWithholdingAgentIre,
            isSifenObligated,
            isRg90Obligated,
            documentFooterNote: documentFooterNote.trim() || null,
            defaultPaperFormat,
            syncToMod02: true,
          },
        }),
      });
      setCompany(res.company);
      setOk('Ficha societaria, identidad documental y perfil tributario actualizados.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al actualizar');
    }
  };

  const handleUploadBranding = async (slot: 'logo' | 'header', file: File | null) => {
    if (!file) return;
    setError(null);
    setOk(null);
    setBrandingBusy(slot);
    try {
      const form = new FormData();
      form.append('slot', slot);
      form.append('file', file);
      const res = await mod01FetchJson<{
        company: Mod01CompanyDto;
        stats?: { savedPercent?: number };
      }>('/api/v1/admin/company-branding', {
        method: 'POST',
        body: form,
      });
      setCompany(res.company);
      setLogoUrl(res.company.logoUrl ?? null);
      setHeaderImageUrl(res.company.headerImageUrl ?? null);
      setOk(
        slot === 'logo'
          ? 'Logotipo optimizado y guardado para encabezados de facturas y remitos.'
          : 'Imagen de encabezado corporativo optimizada y guardada.'
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo subir la imagen corporativa.');
    } finally {
      setBrandingBusy(null);
    }
  };

  const handleRemoveBranding = async (slot: 'logo' | 'header') => {
    setError(null);
    setOk(null);
    setBrandingBusy(slot);
    try {
      const res = await mod01FetchJson<{ company: Mod01CompanyDto }>(
        `/api/v1/admin/company-branding?slot=${slot}`,
        { method: 'DELETE' }
      );
      setCompany(res.company);
      setLogoUrl(res.company.logoUrl ?? null);
      setHeaderImageUrl(res.company.headerImageUrl ?? null);
      setOk(slot === 'logo' ? 'Logotipo removido.' : 'Imagen de encabezado removida.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error quitando imagen corporativa.');
    } finally {
      setBrandingBusy(null);
    }
  };

  if (notProvisioned) {
    return (
      <div className="studio-card rounded-[14px] p-6 text-center space-y-3">
        <Building2 className="w-8 h-8 mx-auto text-[#6E8B14]" aria-hidden="true" />
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">No hay una sociedad activa</h2>
        <p className="text-[13px] text-[var(--studio-muted)]">
          Creá tu primera sociedad paraguaya antes de configurar sus detalles legales y tributarios.
        </p>
        <Link href="/erp/admin/companies" className={BTN_PRIMARY}>
          <span>Ir a Selección y Alta de Sociedad</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => { preventSubmitDefault(e); handleSave(); }} className="space-y-4">
      <NoticeBanner error={error} ok={ok} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="studio-card rounded-[14px] p-5 space-y-3">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">Identidad legal y fiscal (Paraguay)</h2>
          <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Razón Social</span>
            <input value={legalName} onChange={(e) => setLegalName(e.target.value)} className={INPUT_CLS} required />
          </label>
          <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Nombre de Fantasía / Comercial</span>
            <input value={tradeName} onChange={(e) => setTradeName(e.target.value)} className={INPUT_CLS} />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Tipo Societario</span>
              <select
                value={legalEntityType}
                onChange={(e) => {
                  const val = e.target.value as PyLegalEntityType;
                  setLegalEntityType(val);
                  if (!validateEntityTypeAndRegime(val, taxRegime).valid) {
                    setTaxRegime('IRE_GENERAL');
                  }
                }}
                className={INPUT_CLS}
              >
                {Object.entries(PY_LEGAL_ENTITY_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>{lbl}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Régimen Tributario 2026</span>
              <select value={taxRegime} onChange={(e) => setTaxRegime(e.target.value as PyTaxRegime)} className={INPUT_CLS}>
                {Object.entries(PY_TAX_REGIME_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>{lbl}</option>
                ))}
              </select>
            </label>
          </div>
          {!regimeCheck.valid && (
            <p className="text-[11.5px] font-medium text-[#B42318] dark:text-[#FCA5A5]">{regimeCheck.error}</p>
          )}
          <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>RUC DNIT (Módulo 11)</span>
            <input value={taxId} onChange={(e) => setTaxId(e.target.value)} className={`${INPUT_CLS} font-mono`} required />
            <ParaguayRucBadge value={taxId} onApplyFormatted={setTaxId} />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Departamento SIFEN</span>
              <select value={pyDepartmentCode} onChange={(e) => setPyDepartmentCode(Number(e.target.value))} className={INPUT_CLS}>
                {PY_DEPARTMENTS_SIFEN.map((d) => (
                  <option key={d.code} value={d.code}>{String(d.code).padStart(2, '0')} · {d.name}</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Distrito</span>
              <input value={pyDistrictName} onChange={(e) => setPyDistrictName(e.target.value)} placeholder="Asunción" className={INPUT_CLS} />
            </label>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Ciudad</span>
              <input value={pyCityName} onChange={(e) => setPyCityName(e.target.value)} placeholder="Asunción" className={INPUT_CLS} />
            </label>
          </div>
          <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Dirección fiscal (Casa Matriz)</span>
            <input value={addressStreet} onChange={(e) => setAddressStreet(e.target.value)} placeholder="Avda. Aviadores del Chaco 2890" className={INPUT_CLS} />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Teléfono</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className={INPUT_CLS} />
            </label>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Correo corporativo</span>
              <input value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT_CLS} />
            </label>
          </div>
        </div>

        <div className="space-y-4">
          <div className="studio-card rounded-[14px] p-5 space-y-3">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">Actividad económica, Representante y Contador</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Cód. Act. Principal</span>
                <input value={economicActivityCode} onChange={(e) => setEconomicActivityCode(e.target.value)} placeholder="46900" className={`${INPUT_CLS} font-mono`} />
              </label>
              <label className="sm:col-span-2 block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Descripción Actividad Principal</span>
                <input value={economicActivityDesc} onChange={(e) => setEconomicActivityDesc(e.target.value)} className={INPUT_CLS} />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Cód. Act. Secundaria</span>
                <input value={secondaryActivityCode} onChange={(e) => setSecondaryActivityCode(e.target.value)} className={`${INPUT_CLS} font-mono`} />
              </label>
              <label className="sm:col-span-2 block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Descripción Act. Secundaria</span>
                <input value={secondaryActivityDesc} onChange={(e) => setSecondaryActivityDesc(e.target.value)} className={INPUT_CLS} />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Representante Legal</span>
                <input value={legalRepresentativeName} onChange={(e) => setLegalRepresentativeName(e.target.value)} className={INPUT_CLS} />
              </label>
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>CI / Doc. Representante</span>
                <input value={legalRepresentativeDoc} onChange={(e) => setLegalRepresentativeDoc(e.target.value)} className={`${INPUT_CLS} font-mono`} />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Contador Responsable</span>
                <input value={accountantName} onChange={(e) => setAccountantName(e.target.value)} className={INPUT_CLS} />
              </label>
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>RUC Contador</span>
                <input value={accountantRuc} onChange={(e) => setAccountantRuc(e.target.value)} placeholder="1234567-8" className={`${INPUT_CLS} font-mono`} />
              </label>
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Matrícula / CCP</span>
                <input value={accountantLicense} onChange={(e) => setAccountantLicense(e.target.value)} className={`${INPUT_CLS} font-mono`} />
              </label>
            </div>
            <ParaguayRucBadge value={accountantRuc} onApplyFormatted={setAccountantRuc} />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
              <label className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--studio-body)] cursor-pointer">
                <input type="checkbox" checked={isWithholdingAgentIva} onChange={(e) => setIsWithholdingAgentIva(e.target.checked)} className="accent-[#6E8B14]" />
                <span>Agente de Retención IVA</span>
              </label>
              <label className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--studio-body)] cursor-pointer">
                <input type="checkbox" checked={isWithholdingAgentIre} onChange={(e) => setIsWithholdingAgentIre(e.target.checked)} className="accent-[#6E8B14]" />
                <span>Agente de Retención IRE</span>
              </label>
              <label className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--studio-body)] cursor-pointer">
                <input type="checkbox" checked={isSifenObligated} onChange={(e) => setIsSifenObligated(e.target.checked)} className="accent-[#6E8B14]" />
                <span>Obligado Facturación SIFEN</span>
              </label>
              <label className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--studio-body)] cursor-pointer">
                <input type="checkbox" checked={isRg90Obligated} onChange={(e) => setIsRg90Obligated(e.target.checked)} className="accent-[#6E8B14]" />
                <span>Obligado Registro RG 90</span>
              </label>
            </div>

            <div className="pt-2">
              <button type="submit" className={BTN_PRIMARY}>Guardar ficha societaria</button>
            </div>
          </div>

          <div className="studio-card rounded-[14px] p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                Identidad y documentación visual (A4 / Oficio)
              </h2>
              <p className="text-[12.5px] text-[var(--studio-muted)]">
                El logotipo e imagen corporativa se incrustan automáticamente en facturas, notas de remisión y comprobantes impresos.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3 space-y-2.5">
                <span className="block text-[12px] font-semibold text-[var(--studio-ink)]">
                  Logotipo del negocio
                </span>
                <div className="h-24 rounded-[8px] border border-dashed border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-center overflow-hidden p-2">
                  {logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={logoUrl}
                      alt="Logotipo corporativo"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <div className="text-center text-[11.5px] text-[var(--studio-muted)] space-y-1">
                      <ImagePlus className="w-5 h-5 mx-auto opacity-70" aria-hidden="true" />
                      <span>Sin logotipo</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className={`${BTN_SECONDARY} text-[11.5px]`}>
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{brandingBusy === 'logo' ? 'Optimizando...' : 'Subir logo'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={brandingBusy !== null}
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null;
                        e.target.value = '';
                        void handleUploadBranding('logo', f);
                      }}
                      className="sr-only"
                    />
                  </label>
                  {logoUrl && (
                    <button
                      type="button"
                      disabled={brandingBusy !== null}
                      onClick={() => void handleRemoveBranding('logo')}
                      className={`${BTN_SECONDARY} text-[11.5px] text-rose-600 dark:text-rose-400`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Quitar</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3 space-y-2.5">
                <span className="block text-[12px] font-semibold text-[var(--studio-ink)]">
                  Imagen de encabezado opcional
                </span>
                <div className="h-24 rounded-[8px] border border-dashed border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-center overflow-hidden p-2">
                  {headerImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={headerImageUrl}
                      alt="Encabezado corporativo"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <div className="text-center text-[11.5px] text-[var(--studio-muted)] space-y-1">
                      <ImagePlus className="w-5 h-5 mx-auto opacity-70" aria-hidden="true" />
                      <span>Membrete superior</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className={`${BTN_SECONDARY} text-[11.5px]`}>
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{brandingBusy === 'header' ? 'Optimizando...' : 'Subir membrete'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={brandingBusy !== null}
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null;
                        e.target.value = '';
                        void handleUploadBranding('header', f);
                      }}
                      className="sr-only"
                    />
                  </label>
                  {headerImageUrl && (
                    <button
                      type="button"
                      disabled={brandingBusy !== null}
                      onClick={() => void handleRemoveBranding('header')}
                      className={`${BTN_SECONDARY} text-[11.5px] text-rose-600 dark:text-rose-400`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Quitar</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Formato de hoja predeterminado</span>
                <select
                  value={defaultPaperFormat}
                  onChange={(e) =>
                    setDefaultPaperFormat(e.target.value === 'OFICIO' ? 'OFICIO' : 'A4')
                  }
                  className={INPUT_CLS}
                >
                  <option value="A4">A4 (210 × 297 mm)</option>
                  <option value="OFICIO">Oficio (216 × 330 mm)</option>
                </select>
              </label>
              <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Pie legal / nota comercial</span>
                <input
                  value={documentFooterNote}
                  onChange={(e) => setDocumentFooterNote(e.target.value)}
                  placeholder="Ej. Gracias por su preferencia — Garantía 6 meses"
                  className={INPUT_CLS}
                />
              </label>
            </div>

            <div className="rounded-[10px] border border-[var(--studio-border)] bg-white text-zinc-900 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold text-zinc-500">
                <span>Vista previa de membrete ({defaultPaperFormat})</span>
                <span className="font-mono">{taxId || 'RUC pendiente'}</span>
              </div>
              {headerImageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={headerImageUrl}
                  alt="Vista previa encabezado"
                  className="w-full max-h-14 object-cover rounded"
                />
              )}
              <div className="flex items-center gap-3">
                {logoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logoUrl}
                    alt="Vista previa logo"
                    className="h-10 w-10 object-contain shrink-0"
                  />
                )}
                <div className="min-w-0 text-[12px] leading-tight">
                  <p className="font-bold text-zinc-900 truncate">
                    {legalName || 'Razón Social de la Empresa'}
                  </p>
                  <p className="text-[11px] text-zinc-600 truncate">
                    {[addressStreet, pyCityName, phone].filter(Boolean).join(' · ') ||
                      'Domicilio fiscal y teléfono comercial'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="studio-card rounded-[14px] p-5 space-y-3">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#556D10] dark:text-[#CBE766]" />
              <span>Inicialización contable básica (bloqueada post-contabilización)</span>
            </h2>
            <dl className="divide-y divide-[var(--studio-border)] text-[13px]">
              <div className="py-2 flex justify-between"><dt className="text-[var(--studio-muted)]">Moneda Local (LC)</dt><dd className="font-mono font-bold text-[var(--studio-ink)]">{settings?.localCurrency ?? 'PYG'}</dd></div>
              <div className="py-2 flex justify-between"><dt className="text-[var(--studio-muted)]">Moneda Sistema (SC)</dt><dd className="font-mono font-bold text-[var(--studio-ink)]">{settings?.systemCurrency ?? 'USD'}</dd></div>
              <div className="py-2 flex justify-between"><dt className="text-[var(--studio-muted)]">Visualización Tasa Cambio</dt><dd className="font-mono font-bold text-[var(--studio-ink)]">{settings?.exchangeRateDisplayMode ?? 'DIRECT'}</dd></div>
              <div className="py-2 flex justify-between"><dt className="text-[var(--studio-muted)]">Inventario Perpetuo</dt><dd className="font-semibold text-[var(--studio-ink)]">{settings?.usePerpetualInventory ? 'Sí (En línea G/L)' : 'No'}</dd></div>
              <div className="py-2 flex justify-between"><dt className="text-[var(--studio-muted)]">Valoración por Defecto</dt><dd className="font-mono font-bold text-[var(--studio-ink)]">{settings?.defaultValuationMethod ?? 'MOVING_AVERAGE'}</dd></div>
              <div className="py-2 flex justify-between"><dt className="text-[var(--studio-muted)]">Determinación Cuentas G/L</dt><dd className="font-mono font-bold text-[var(--studio-ink)]">{settings?.glDeterminationMode ?? 'ADVANCED'}</dd></div>
              <div className="py-2 flex justify-between"><dt className="text-[var(--studio-muted)]">Primera transacción contabilizada</dt><dd className="font-bold text-[var(--studio-ink)]">{company?.hasPostedTransactions ? 'BLOQUEO ACTIVO' : 'Aún editable'}</dd></div>
            </dl>
          </div>
        </div>
      </div>
    </form>
  );
}

export function Mod01GeneralSettingsScreen() {
  const [company, setCompany] = useState<Mod01CompanyDto | null>(null);
  const [settings, setSettings] = useState<Mod01CompanySettingsDto | null>(null);
  const [tab, setTab] = useState<'CONTABLE' | 'INVENTARIO' | 'SOCIOS' | 'SEGURIDAD'>('CONTABLE');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod01FetchJson<{ company: Mod01CompanyDto; settings: Mod01CompanySettingsDto }>(
        '/api/v1/admin/company-settings'
      );
      setCompany(res.company);
      setSettings(res.settings);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando parametrizaciones');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSave = async () => {
    if (!settings) return;
    setError(null);
    setOk(null);
    try {
      const res = await mod01FetchJson<{ settings: Mod01CompanySettingsDto }>(
        '/api/v1/admin/company-settings',
        {
          method: 'PATCH',
          body: JSON.stringify(settings),
        }
      );
      setSettings(res.settings);
      setOk('Parametrizaciones generales guardadas en PostgreSQL.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando parametrizaciones');
    }
  };

  if (!settings) {
    return <p className="text-[13px] text-[var(--studio-muted)]">Cargando parametrizaciones generales...</p>;
  }

  const locked = Boolean(company?.hasPostedTransactions);

  return (
    <div className="space-y-4">
      <NoticeBanner error={error} ok={ok} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(['CONTABLE', 'INVENTARIO', 'SOCIOS', 'SEGURIDAD'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={tab === t ? BTN_PRIMARY : BTN_SECONDARY}
            >
              {t === 'CONTABLE'
                ? 'Contabilidad y Monedas'
                : t === 'INVENTARIO'
                ? 'Inventario y Costos'
                : t === 'SOCIOS'
                ? 'Socios y Crédito'
                : 'Aprobaciones y Seguridad'}
            </button>
          ))}
        </div>
        <button type="button" onClick={handleSave} className={BTN_PRIMARY}>Guardar cambios</button>
      </div>

      <div className="studio-card rounded-[14px] p-5 space-y-4">
        {locked && (
          <div className="rounded-[9px] bg-[#B54708]/10 border border-[#B54708]/30 px-3.5 py-2 text-[12.5px] font-semibold text-[#B54708] dark:text-[#FDBA74] flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" />
            <span>La sociedad ya posee transacciones contabilizadas: Moneda Local, Sistema, Inventario Perpetuo y Método de Valoración son inmutables (HTTP 409).</span>
          </div>
        )}

        {tab === 'CONTABLE' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Moneda Local (LC)</span>
              <input value={settings.localCurrency} onChange={(e) => setSettings({ ...settings, localCurrency: e.target.value.toUpperCase() })} className={INPUT_CLS} />
            </label>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Modo Visualización Tasa Cambio</span>
              <select value={settings.exchangeRateDisplayMode} onChange={(e) => setSettings({ ...settings, exchangeRateDisplayMode: e.target.value as 'DIRECT' | 'INDIRECT' })} className={INPUT_CLS}>
                <option value="DIRECT">DIRECT (Extranjera × Tasa)</option>
                <option value="INDIRECT">INDIRECT (Extranjera ÷ Tasa)</option>
              </select>
            </label>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Decimales en Importes</span>
              <input type="number" min={0} max={4} value={settings.decimalsAmounts} onChange={(e) => setSettings({ ...settings, decimalsAmounts: Number(e.target.value) })} className={INPUT_CLS} />
            </label>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)] cursor-pointer">
              <input type="checkbox" checked={settings.blockPostingIfRateMissing} onChange={(e) => setSettings({ ...settings, blockPostingIfRateMissing: e.target.checked })} />
              <span>Bloquear contabilización si falta tasa del día</span>
            </label>
          </div>
        )}

        {tab === 'INVENTARIO' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Método de Valoración por Defecto</span>
              <select value={settings.defaultValuationMethod} onChange={(e) => setSettings({ ...settings, defaultValuationMethod: e.target.value as Mod01CompanySettingsDto['defaultValuationMethod'] })} className={INPUT_CLS}>
                <option value="MOVING_AVERAGE">MOVING_AVERAGE (Promedio Ponderado)</option>
                <option value="FIFO">FIFO (Capas por Lote)</option>
                <option value="STANDARD">STANDARD (Costo Estándar)</option>
                <option value="SERIAL_BATCH">SERIAL_BATCH (Serie / Lote)</option>
              </select>
            </label>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Stock Negativo</span>
              <select value={settings.allowNegativeStock} onChange={(e) => setSettings({ ...settings, allowNegativeStock: e.target.value as 'BLOCK' | 'WARN' | 'ALLOW' })} className={INPUT_CLS}>
                <option value="BLOCK">BLOCK — Bloquear estrictamente</option>
                <option value="WARN">WARN — Advertencia</option>
                <option value="ALLOW">ALLOW — Permitido</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)] cursor-pointer">
              <input type="checkbox" checked={settings.usePerpetualInventory} onChange={(e) => setSettings({ ...settings, usePerpetualInventory: e.target.checked })} />
              <span>Usar Inventario Perpetuo</span>
            </label>
          </div>
        )}

        {tab === 'SOCIOS' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)] cursor-pointer">
              <input type="checkbox" checked={settings.checkCreditLimit} onChange={(e) => setSettings({ ...settings, checkCreditLimit: e.target.checked })} />
              <span>Verificar Límite de Crédito del Cliente</span>
            </label>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)] cursor-pointer">
              <input type="checkbox" checked={settings.checkCommitmentLimit} onChange={(e) => setSettings({ ...settings, checkCommitmentLimit: e.target.checked })} />
              <span>Verificar Límite de Compromiso (incluye cheques en cartera)</span>
            </label>
            <label className="block space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Días máx. anulación documentos</span>
              <input type="number" min={0} value={settings.maxDaysForCancellingDocs} onChange={(e) => setSettings({ ...settings, maxDaysForCancellingDocs: Number(e.target.value) })} className={INPUT_CLS} />
            </label>
          </div>
        )}

        {tab === 'SEGURIDAD' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)] cursor-pointer">
              <input type="checkbox" checked={settings.enableApprovalProcess} onChange={(e) => setSettings({ ...settings, enableApprovalProcess: e.target.checked })} />
              <span>Habilitar Flujos de Aprobación</span>
            </label>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)] cursor-pointer">
              <input type="checkbox" checked={settings.enableDataOwnership} onChange={(e) => setSettings({ ...settings, enableDataOwnership: e.target.checked })} />
              <span>Habilitar Propiedad de Datos (Data Ownership)</span>
            </label>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)] cursor-pointer">
              <input type="checkbox" checked={settings.enablePersonalDataProtection} onChange={(e) => setSettings({ ...settings, enablePersonalDataProtection: e.target.checked })} />
              <span>Habilitar Protección de Datos PII (GDPR / LGPD)</span>
            </label>
          </div>
        )}
      </div>
    </div>
  );
}

export function Mod01PostingPeriodsScreen() {
  const [periods, setPeriods] = useState<Mod01PostingPeriodDto[]>([]);
  const [fiscalYear, setFiscalYear] = useState(2027);
  const [subperiodType, setSubperiodType] = useState<'YEAR' | 'QUARTER' | 'MONTH'>('MONTH');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod01FetchJson<{ periods: Mod01PostingPeriodDto[] }>('/api/v1/admin/posting-periods');
      setPeriods(res.periods);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando períodos');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleGenerate = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod01FetchJson<{ periods: Mod01PostingPeriodDto[] }>(
        '/api/v1/admin/posting-periods/generate-fiscal-year',
        {
          method: 'POST',
          body: JSON.stringify({ fiscalYear, subperiodType }),
        }
      );
      setOk(`Generados ${res.periods.length} subperíodos fiscales para ${fiscalYear}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error generando ejercicio');
    }
  };

  const handleStatusChange = async (periodId: number, periodStatus: PeriodStatus) => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson('/api/v1/admin/posting-periods', {
        method: 'PATCH',
        body: JSON.stringify({ periodId, periodStatus }),
      });
      setOk(`Estado del período #${periodId} actualizado a ${periodStatus}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cambiando estado');
    }
  };

  return (
    <div className="space-y-4">
      <NoticeBanner error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 flex flex-wrap items-end gap-3 justify-between">
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Ejercicio fiscal</span>
            <input type="number" value={fiscalYear} onChange={(e) => setFiscalYear(Number(e.target.value))} className={`${INPUT_CLS} w-28`} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Subperíodos</span>
            <select value={subperiodType} onChange={(e) => setSubperiodType(e.target.value as 'YEAR' | 'QUARTER' | 'MONTH')} className={`${INPUT_CLS} w-44`}>
              <option value="MONTH">MONTH (12 meses)</option>
              <option value="QUARTER">QUARTER (4 trimestres)</option>
              <option value="YEAR">YEAR (1 anual)</option>
            </select>
          </label>
          <button type="button" onClick={handleGenerate} className={BTN_PRIMARY}>
            <CalendarRange className="w-4 h-4" />
            <span>Generar ejercicio fiscal</span>
          </button>
        </div>
        <span className="text-[12px] text-[var(--studio-muted)] font-mono">{periods.length} subperíodos registrados</span>
      </div>

      <div className="studio-card rounded-[14px] p-5 overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Código</th>
              <th className="py-2 pr-3">Nombre</th>
              <th className="py-2 pr-3">Contabilización</th>
              <th className="py-2 pr-3">Estado de Control</th>
            </tr>
          </thead>
          <tbody>
            {periods.map((p) => (
              <tr key={p.periodId} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 font-mono font-bold text-[var(--studio-ink)]">{p.periodCode}</td>
                <td className="py-2 pr-3 text-[var(--studio-ink)]">{p.periodName}</td>
                <td className="py-2 pr-3 font-mono text-[var(--studio-muted)]">{p.postingDateFrom} .. {p.postingDateTo}</td>
                <td className="py-2 pr-3">
                  <select
                    aria-label={`Estado período ${p.periodCode}`}
                    value={p.periodStatus}
                    onChange={(e) => handleStatusChange(p.periodId, e.target.value as PeriodStatus)}
                    className={`${INPUT_CLS} max-w-[240px] py-1 text-[12px]`}
                  >
                    <option value="UNLOCKED">UNLOCKED — Desbloqueado</option>
                    <option value="UNLOCKED_EXCEPT_SALES">UNLOCKED_EXCEPT_SALES — Ventas bloqueadas</option>
                    <option value="CLOSING_PERIOD">CLOSING_PERIOD — Solo cierre</option>
                    <option value="LOCKED">LOCKED — Cerrado total</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Mod01DocumentNumberingScreen() {
  const [series, setSeries] = useState<Mod01DocumentSeriesDto[]>([]);
  const [objType, setObjType] = useState(13);
  const [seriesName, setSeriesName] = useState('F-ELECT');
  const [prefix, setPrefix] = useState('001-001-');
  const [initialNum, setInitialNum] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod01FetchJson<{ series: Mod01DocumentSeriesDto[] }>('/api/v1/admin/document-series');
      setSeries(res.series);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando series');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod01FetchJson<{ series: Mod01DocumentSeriesDto }>('/api/v1/admin/document-series', {
        method: 'POST',
        body: JSON.stringify({ objType, seriesName, prefix, initialNum }),
      });
      setOk(`Serie '${res.series.seriesName}' creada para ${getErpDocumentTypeLabel(res.series.objType)}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando serie');
    }
  };

  return (
    <div className="space-y-4">
      <NoticeBanner error={error} ok={ok} />
      <form onSubmit={(e) => { preventSubmitDefault(e); handleCreate(); }} className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)] md:col-span-2">
          <span>Tipo de documento</span>
          <select value={objType} onChange={(e) => setObjType(Number(e.target.value))} className={INPUT_CLS}>
            {MOD01_DOCUMENT_TYPES.map((d) => (
              <option key={d.objType} value={d.objType}>{d.label}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Nombre serie</span>
          <input value={seriesName} onChange={(e) => setSeriesName(e.target.value)} required className={INPUT_CLS} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Prefijo / Inicial</span>
          <div className="flex gap-1.5">
            <input value={prefix} onChange={(e) => setPrefix(e.target.value)} className={INPUT_CLS} />
            <input type="number" min={1} value={initialNum} onChange={(e) => setInitialNum(Number(e.target.value))} className={`${INPUT_CLS} w-20`} />
          </div>
        </label>
        <button type="submit" className={BTN_PRIMARY}>
          <FileKey2 className="w-4 h-4" />
          <span>Crear serie</span>
        </button>
      </form>

      <div className="studio-card rounded-[14px] p-5 overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Tipo de documento</th>
              <th className="py-2 pr-3">Serie</th>
              <th className="py-2 pr-3">Prefijo</th>
              <th className="py-2 pr-3">Inicial</th>
              <th className="py-2 pr-3">Siguiente</th>
              <th className="py-2">Estado</th>
            </tr>
          </thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.seriesId} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 font-medium text-[var(--studio-ink)]">{getErpDocumentTypeLabel(s.objType)}</td>
                <td className="py-2 pr-3 font-semibold text-[var(--studio-ink)]">{s.seriesName}</td>
                <td className="py-2 pr-3 font-mono text-[var(--studio-muted)]">{s.prefix || '-'}</td>
                <td className="py-2 pr-3 font-mono tabular-nums">{s.initialNum}</td>
                <td className="py-2 pr-3 font-mono font-bold tabular-nums text-[#556D10] dark:text-[#A3E635]">{s.nextNum}</td>
                <td className="py-2 text-[12px]">{s.isLocked ? 'Bloqueada' : 'Activa'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Mod01DocumentSettingsScreen() {
  const [objType, setObjType] = useState(13);
  const [calcGrossProfit, setCalcGrossProfit] = useState(true);
  const [minInventoryResponse, setMinInventoryResponse] = useState<'BLOCK' | 'WARN' | 'IGNORE'>('WARN');
  const [allowPartialDelivery, setAllowPartialDelivery] = useState(true);
  const [edocumentEnabled, setEdocumentEnabled] = useState(true);
  const [remarkTpl, setRemarkTpl] = useState('Facturación automática #{docNum}');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async (targetObjType: number) => {
    try {
      const res = await mod01FetchJson<{
        setting: {
          calc_gross_profit?: boolean;
          min_inventory_response?: 'BLOCK' | 'WARN' | 'IGNORE';
          allow_partial_delivery?: boolean;
          edocument_enabled?: boolean;
          default_journal_remark_tpl?: string | null;
        } | null;
      }>(`/api/v1/admin/document-settings/${targetObjType}`);
      if (res.setting) {
        setCalcGrossProfit(Boolean(res.setting.calc_gross_profit));
        setMinInventoryResponse(res.setting.min_inventory_response ?? 'WARN');
        setAllowPartialDelivery(Boolean(res.setting.allow_partial_delivery));
        setEdocumentEnabled(Boolean(res.setting.edocument_enabled));
        setRemarkTpl(res.setting.default_journal_remark_tpl ?? '');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando configuración');
    }
  }, []);

  useEffect(() => {
    load(objType);
  }, [objType, load]);

  const handleSave = async () => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson(`/api/v1/admin/document-settings/${objType}`, {
        method: 'PUT',
        body: JSON.stringify({
          calcGrossProfit,
          minInventoryResponse,
          allowPartialDelivery,
          edocumentEnabled,
          defaultJournalRemarkTpl: remarkTpl,
        }),
      });
      setOk(`Parametrizaciones para ${getErpDocumentTypeLabel(objType)} guardadas.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando configuración');
    }
  };

  return (
    <div className="space-y-4">
      <NoticeBanner error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)] max-w-md w-full">
            <span>Tipo de documento</span>
            <select value={objType} onChange={(e) => setObjType(Number(e.target.value))} className={INPUT_CLS}>
              {MOD01_DOCUMENT_TYPES.map((d) => (
                <option key={d.objType} value={d.objType}>{d.label}</option>
              ))}
            </select>
          </label>
          <button type="button" onClick={handleSave} className={BTN_PRIMARY}>Guardar parametrización</button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--studio-border)]">
          <label className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)] cursor-pointer">
            <input type="checkbox" checked={calcGrossProfit} onChange={(e) => setCalcGrossProfit(e.target.checked)} />
            <span>Calcular Ganancia Bruta en líneas</span>
          </label>
          <label className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)] cursor-pointer">
            <input type="checkbox" checked={allowPartialDelivery} onChange={(e) => setAllowPartialDelivery(e.target.checked)} />
            <span>Permitir entregas / recepciones parciales</span>
          </label>
          <label className="flex items-center gap-2 text-[13px] font-semibold text-[var(--studio-ink)] cursor-pointer">
            <input type="checkbox" checked={edocumentEnabled} onChange={(e) => setEdocumentEnabled(e.target.checked)} />
            <span>Emitir documento electrónico fiscal al contabilizar</span>
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Respuesta bajo stock mínimo</span>
            <select value={minInventoryResponse} onChange={(e) => setMinInventoryResponse(e.target.value as 'BLOCK' | 'WARN' | 'IGNORE')} className={INPUT_CLS}>
              <option value="BLOCK">BLOCK — Impedir creación</option>
              <option value="WARN">WARN — Advertencia operativa</option>
              <option value="IGNORE">IGNORE — Ignorar alerta</option>
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)] md:col-span-2">
            <span>Plantilla de glosa contable automática</span>
            <input value={remarkTpl} onChange={(e) => setRemarkTpl(e.target.value)} className={INPUT_CLS} />
          </label>
        </div>
      </div>
    </div>
  );
}

export function Mod01UsersScreen() {
  const [users, setUsers] = useState<Mod01UserDto[]>([]);
  const [branches, setBranches] = useState<Mod01BranchDto[]>([]);
  const [userCode, setUserCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [licenseType, setLicenseType] = useState<LicenseType>('PROFESSIONAL');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod01FetchJson<{ users: Mod01UserDto[]; branches: Mod01BranchDto[] }>('/api/v1/admin/users');
      setUsers(res.users);
      setBranches(res.branches);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando usuarios');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async () => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson('/api/v1/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          userCode,
          fullName,
          email,
          licenseType,
          defaultBranchId: branches[0]?.branchId ?? null,
        }),
      });
      setUserCode('');
      setFullName('');
      setEmail('');
      setOk('Usuario creado y asignado a sucursal.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando usuario');
    }
  };

  const handleToggleActive = async (u: Mod01UserDto) => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson('/api/v1/admin/users', {
        method: 'PATCH',
        body: JSON.stringify({ userId: u.userId, isActive: !u.isActive }),
      });
      setOk(`Usuario ${u.userCode} actualizado.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Protección último superusuario activa');
    }
  };

  return (
    <div className="space-y-4">
      <Mod01RbacGovernancePanel />
      <NoticeBanner error={error} ok={ok} />
      <form onSubmit={(e) => { preventSubmitDefault(e); handleCreate(); }} className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Código</span>
          <input value={userCode} onChange={(e) => setUserCode(e.target.value)} placeholder="vend02" required className={INPUT_CLS} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Nombre completo</span>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Lucía Benítez" required className={INPUT_CLS} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Correo Sitto ID</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="lucia@empresa.py" required className={INPUT_CLS} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Licencia nominativa</span>
          <select value={licenseType} onChange={(e) => setLicenseType(e.target.value as LicenseType)} className={INPUT_CLS}>
            <option value="PROFESSIONAL">PROFESSIONAL</option>
            <option value="LIMITED_FINANCIALS">LIMITED_FINANCIALS</option>
            <option value="LIMITED_LOGISTICS">LIMITED_LOGISTICS</option>
            <option value="LIMITED_CRM">LIMITED_CRM</option>
            <option value="INDIRECT_ACCESS">INDIRECT_ACCESS</option>
          </select>
        </label>
        <button type="submit" className={BTN_PRIMARY}>
          <Users className="w-4 h-4" />
          <span>Crear usuario</span>
        </button>
      </form>

      <div className="studio-card rounded-[14px] p-5 overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Código</th>
              <th className="py-2 pr-3">Nombre</th>
              <th className="py-2 pr-3">Licencia</th>
              <th className="py-2 pr-3">Rol</th>
              <th className="py-2 pr-3">Estado</th>
              <th className="py-2 text-right">Control</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.userId} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2.5 pr-3 font-mono font-bold text-[var(--studio-ink)]">{u.userCode}</td>
                <td className="py-2.5 pr-3 text-[var(--studio-ink)]">{u.fullName}</td>
                <td className="py-2.5 pr-3 font-mono text-[12px]">{u.licenseType}</td>
                <td className="py-2.5 pr-3">{u.isSuperuser ? 'Superusuario' : 'Operativo'}</td>
                <td className="py-2.5 pr-3">{u.isActive ? 'Activo' : 'Inactivo'}</td>
                <td className="py-2.5 text-right">
                  <button type="button" onClick={() => handleToggleActive(u)} className={BTN_SECONDARY}>
                    {u.isActive ? 'Desactivar' : 'Reactivar'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Mod01AuthorizationsScreen() {
  const [users, setUsers] = useState<Mod01UserDto[]>([]);
  const [objects, setObjects] = useState<Array<{ perm_obj_id: string; module_code: string }>>([]);
  const [perms, setPerms] = useState<Array<{ subject_type: string; subject_id: number; perm_obj_id: string; access_level: PermissionLevel }>>([]);
  const [subjectId, setSubjectId] = useState<number>(1);
  const [permObjId, setPermObjId] = useState('ADM.PERIOD.POST_CLOSING_PERIOD');
  const [accessLevel, setAccessLevel] = useState<PermissionLevel>('FULL');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [uRes, aRes] = await Promise.all([
        mod01FetchJson<{ users: Mod01UserDto[] }>('/api/v1/admin/users'),
        mod01FetchJson<{ objects: typeof objects; permissions: typeof perms }>('/api/v1/admin/authorizations'),
      ]);
      setUsers(uRes.users);
      setObjects(aRes.objects);
      setPerms(aRes.permissions);
      if (uRes.users.length) setSubjectId(uRes.users[0].userId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando autorizaciones');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAssign = async () => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson('/api/v1/admin/authorizations', {
        method: 'PUT',
        body: JSON.stringify({
          subjectType: 'USER',
          subjectId,
          permObjId,
          accessLevel,
        }),
      });
      setOk(`Permiso ${permObjId} -> ${accessLevel} asignado.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error asignando permiso');
    }
  };

  return (
    <div className="space-y-4">
      <NoticeBanner error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Usuario</span>
          <select value={subjectId} onChange={(e) => setSubjectId(Number(e.target.value))} className={INPUT_CLS}>
            {users.map((u) => (
              <option key={u.userId} value={u.userId}>{u.userCode} — {u.fullName}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Objeto de autorización</span>
          <select value={permObjId} onChange={(e) => setPermObjId(e.target.value)} className={INPUT_CLS}>
            {objects.map((o) => (
              <option key={o.perm_obj_id} value={o.perm_obj_id}>{o.perm_obj_id}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Nivel de acceso</span>
          <select value={accessLevel} onChange={(e) => setAccessLevel(e.target.value as PermissionLevel)} className={INPUT_CLS}>
            <option value="FULL">FULL — Autorización total</option>
            <option value="READ_ONLY">READ_ONLY — Solo lectura</option>
            <option value="NONE">NONE — Sin autorización</option>
          </select>
        </label>
        <button type="button" onClick={handleAssign} className={BTN_PRIMARY}>
          <Shield className="w-4 h-4" />
          <span>Asignar permiso</span>
        </button>
      </div>

      <div className="studio-card rounded-[14px] p-5 overflow-x-auto">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)] mb-3">Matriz efectiva registrada</h2>
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Sujeto</th>
              <th className="py-2 pr-3">ID Sujeto</th>
              <th className="py-2 pr-3">Objeto RBAC</th>
              <th className="py-2">Nivel</th>
            </tr>
          </thead>
          <tbody>
            {perms.map((p, idx) => (
              <tr key={`${p.subject_type}-${p.subject_id}-${p.perm_obj_id}-${idx}`} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 font-mono">{p.subject_type}</td>
                <td className="py-2 pr-3 font-mono">#{p.subject_id}</td>
                <td className="py-2 pr-3 font-mono font-bold text-[var(--studio-ink)]">{p.perm_obj_id}</td>
                <td className="py-2 font-bold text-[#556D10] dark:text-[#A3E635]">{p.access_level}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Mod01DataOwnershipScreen() {
  const [relationship, setRelationship] = useState<'SELF' | 'PEER' | 'SUBORDINATE' | 'MANAGER'>('PEER');
  const [accessLevel, setAccessLevel] = useState<DataOwnershipPermission>('NONE');
  const [matrix, setMatrix] = useState<Array<{ obj_type: number; relationship: string; access_level: DataOwnershipPermission }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod01FetchJson<{ matrix: typeof matrix }>('/api/v1/admin/data-ownership/matrix');
      setMatrix(res.matrix);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando propiedad de datos');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveRule = async () => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson('/api/v1/admin/data-ownership/matrix', {
        method: 'PUT',
        body: JSON.stringify({
          rules: [{ objType: 17, relationship, accessLevel }],
        }),
      });
      setOk(`Regla ${relationship} = ${accessLevel} aplicada a Pedidos de Clientes.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando matriz');
    }
  };

  return (
    <div className="space-y-4">
      <NoticeBanner error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Relación jerárquica (Pedidos de Clientes)</span>
          <select value={relationship} onChange={(e) => setRelationship(e.target.value as typeof relationship)} className={INPUT_CLS}>
            <option value="SELF">SELF — Propietario directo</option>
            <option value="SUBORDINATE">SUBORDINATE — Subordinado</option>
            <option value="PEER">PEER — Mismo gerente / par</option>
            <option value="MANAGER">MANAGER — Superior directo</option>
          </select>
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Nivel permitido</span>
          <select value={accessLevel} onChange={(e) => setAccessLevel(e.target.value as DataOwnershipPermission)} className={INPUT_CLS}>
            <option value="FULL">FULL — Ver y Editar</option>
            <option value="READ_ONLY">READ_ONLY — Solo lectura</option>
            <option value="NONE">NONE — Ocultar registro</option>
          </select>
        </label>
        <button type="button" onClick={handleSaveRule} className={BTN_PRIMARY}>Guardar regla</button>
      </div>

      <div className="studio-card rounded-[14px] p-5">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Documento</th>
              <th className="py-2 pr-3">Relación</th>
              <th className="py-2">Permiso Efectivo</th>
            </tr>
          </thead>
          <tbody>
            {matrix.map((m, idx) => (
              <tr key={`${m.obj_type}-${m.relationship}-${idx}`} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 font-medium text-[var(--studio-ink)]">{getErpDocumentTypeLabel(m.obj_type)}</td>
                <td className="py-2 pr-3 font-bold text-[var(--studio-ink)]">{m.relationship}</td>
                <td className="py-2 font-mono">{m.access_level}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Mod01OpeningBalancesScreen() {
  const [obTab, setObTab] = useState<'gl-accounts' | 'bp' | 'inventory'>('gl-accounts');
  const [accounts, setAccounts] = useState<Array<{ account_id: number; account_code: string; account_name: string; is_control_account: boolean; balance_lc: string }>>([]);
  const [bps, setBps] = useState<Array<{ bp_id: number; bp_code: string; bp_name: string; balance_lc: string }>>([]);
  const [warehouses, setWarehouses] = useState<Array<{ warehouse_id: number; warehouse_code: string; name: string }>>([]);
  const [history, setHistory] = useState<Array<{ ob_id: number; ob_type: string; posting_date: string; journal_entry_id: number | null; total_debit_lc: string | null }>>([]);
  const [postingDate, setPostingDate] = useState('2026-01-01');
  const [offsetAccountId, setOffsetAccountId] = useState<number>(0);
  const [targetAccountId, setTargetAccountId] = useState<number>(0);
  const [debitLc, setDebitLc] = useState('15000000');
  const [bpId, setBpId] = useState<number>(0);
  const [warehouseId, setWarehouseId] = useState<number>(0);
  const [itemId, setItemId] = useState<number>(101);
  const [qty, setQty] = useState('25');
  const [unitCost, setUnitCost] = useState('120000');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod01FetchJson<{
        history: typeof history;
        accounts: typeof accounts;
        warehouses: typeof warehouses;
        businessPartners: typeof bps;
      }>('/api/v1/admin/opening-balances/gl-accounts');
      setHistory(res.history);
      setAccounts(res.accounts);
      setWarehouses(res.warehouses);
      setBps(res.businessPartners);
      const bridge = res.accounts.find((a) => a.account_code === '310000001') ?? res.accounts[0];
      const regular = res.accounts.find((a) => !a.is_control_account && a.account_code !== '310000001') ?? res.accounts[0];
      if (bridge) setOffsetAccountId(bridge.account_id);
      if (regular) setTargetAccountId(regular.account_id);
      if (res.businessPartners[0]) setBpId(res.businessPartners[0].bp_id);
      if (res.warehouses[0]) setWarehouseId(res.warehouses[0].warehouse_id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando saldos iniciales');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handlePost = async () => {
    setError(null);
    setOk(null);
    try {
      const payload =
        obTab === 'gl-accounts'
          ? { postingDate, offsetAccountId, remarks: 'Apertura Cuentas G/L', lines: [{ accountId: targetAccountId, debitLc, creditLc: '0' }] }
          : obTab === 'bp'
          ? { postingDate, offsetAccountId, remarks: 'Apertura Socios de Negocio', lines: [{ bpId, debitLc, creditLc: '0' }] }
          : {
              postingDate,
              offsetAccountId,
              remarks: 'Apertura Inventario Valorado',
              lines: [{ itemId, itemCode: `ART-${itemId}`, warehouseId, valuationMethod: 'FIFO', quantity: qty, unitCostLc: unitCost }],
            };

      const res = await mod01FetchJson<{ obId: number; journalEntryId: number | null; postedTotalLc: string }>(
        `/api/v1/admin/opening-balances/${obTab}`,
        { method: 'POST', body: JSON.stringify(payload) }
      );
      setOk(`Saldo inicial #${res.obId} contabilizado (Asiento #${res.journalEntryId ?? 'N/A'} · Total ${res.postedTotalLc}).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error contabilizando saldo inicial');
    }
  };

  const previewAmount =
    obTab === 'inventory'
      ? ErpDecimal.from(qty || '0', 6).mul(ErpDecimal.from(unitCost || '0', 6), 0, 'HALF_UP').toFixed(0)
      : ErpDecimal.from(debitLc || '0', 0).toFixed(0);

  const previewData: JournalPreviewData = {
    postingDateIso: postingDate,
    dueDateIso: postingDate,
    memo: `Vista previa Saldo Inicial (${obTab})`,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    totalDebitLc: previewAmount,
    totalCreditLc: previewAmount,
    totalDebitSc: '0.00',
    totalCreditSc: '0.00',
    lines: [
      {
        lineId: 1,
        accountCode: accounts.find((a) => a.account_id === targetAccountId)?.account_code ?? '110100001',
        accountName: 'Cuenta / Submayor Destino',
        debitLc: previewAmount,
        creditLc: '0',
        debitSc: '0.00',
        creditSc: '0.00',
      },
      {
        lineId: 2,
        accountCode: accounts.find((a) => a.account_id === offsetAccountId)?.account_code ?? '310000001',
        accountName: 'Cuenta Puente Saldos Iniciales',
        debitLc: '0',
        creditLc: previewAmount,
        debitSc: '0.00',
        creditSc: '0.00',
      },
    ],
  };

  return (
    <div className="space-y-4">
      <NoticeBanner error={error} ok={ok} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setObTab('gl-accounts')} className={obTab === 'gl-accounts' ? BTN_PRIMARY : BTN_SECONDARY}>Cuentas G/L</button>
          <button type="button" onClick={() => setObTab('bp')} className={obTab === 'bp' ? BTN_PRIMARY : BTN_SECONDARY}>Socios de Negocio</button>
          <button type="button" onClick={() => setObTab('inventory')} className={obTab === 'inventory' ? BTN_PRIMARY : BTN_SECONDARY}>Inventario (FIFO / Promedio)</button>
        </div>
        <button type="button" onClick={() => setPreviewOpen(true)} className={BTN_SECONDARY}>
          <Scale className="w-3.5 h-3.5" />
          <span>Vista previa de asiento</span>
        </button>
      </div>

      <div className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Fecha de apertura</span>
          <input type="date" value={postingDate} onChange={(e) => setPostingDate(e.target.value)} className={INPUT_CLS} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Cuenta puente</span>
          <select value={offsetAccountId} onChange={(e) => setOffsetAccountId(Number(e.target.value))} className={INPUT_CLS}>
            {accounts.map((a) => (
              <option key={a.account_id} value={a.account_id}>{a.account_code} — {a.account_name}</option>
            ))}
          </select>
        </label>

        {obTab === 'gl-accounts' && (
          <>
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Cuenta contable (no control)</span>
              <select value={targetAccountId} onChange={(e) => setTargetAccountId(Number(e.target.value))} className={INPUT_CLS}>
                {accounts.map((a) => (
                  <option key={a.account_id} value={a.account_id}>
                    {a.account_code} {a.is_control_account ? '(CONTROL)' : ''} — {a.account_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Importe Debe (LC)</span>
              <input value={debitLc} onChange={(e) => setDebitLc(e.target.value)} className={INPUT_CLS} />
            </label>
          </>
        )}

        {obTab === 'bp' && (
          <>
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Socio de negocio</span>
              <select value={bpId} onChange={(e) => setBpId(Number(e.target.value))} className={INPUT_CLS}>
                {bps.map((b) => (
                  <option key={b.bp_id} value={b.bp_id}>{b.bp_code} — {b.bp_name}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Saldo Deudor (LC)</span>
              <input value={debitLc} onChange={(e) => setDebitLc(e.target.value)} className={INPUT_CLS} />
            </label>
          </>
        )}

        {obTab === 'inventory' && (
          <>
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Almacén / Artículo ID</span>
              <div className="flex gap-1.5">
                <select value={warehouseId} onChange={(e) => setWarehouseId(Number(e.target.value))} className={INPUT_CLS}>
                  {warehouses.map((w) => (
                    <option key={w.warehouse_id} value={w.warehouse_id}>{w.warehouse_code} — {w.name}</option>
                  ))}
                </select>
                <input type="number" value={itemId} onChange={(e) => setItemId(Number(e.target.value))} className={`${INPUT_CLS} w-20`} />
              </div>
            </label>
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Cantidad / Costo Unitario</span>
              <div className="flex gap-1.5">
                <input value={qty} onChange={(e) => setQty(e.target.value)} className={INPUT_CLS} />
                <input value={unitCost} onChange={(e) => setUnitCost(e.target.value)} className={INPUT_CLS} />
              </div>
            </label>
          </>
        )}
      </div>

      <div className="flex justify-end">
        <button type="button" onClick={handlePost} className={BTN_PRIMARY}>Contabilizar saldo inicial (TransType -2)</button>
      </div>

      <div className="studio-card rounded-[14px] p-5 space-y-2">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Saldos contabilizados en PostgreSQL</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Apertura #</th>
                <th className="py-2 pr-3">Tipo</th>
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 pr-3">Asiento</th>
                <th className="py-2 text-right">Total Debe LC</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.ob_id} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-3 font-mono font-bold">OB-{h.ob_id}</td>
                  <td className="py-2 pr-3">{h.ob_type}</td>
                  <td className="py-2 pr-3 font-mono">{String(h.posting_date).slice(0, 10)}</td>
                  <td className="py-2 pr-3">
                    {h.journal_entry_id ? (
                      <GoldenArrowLink code={`JDT-${h.journal_entry_id}`} entityType="DOCUMENT" />
                    ) : (
                      'Sin asiento'
                    )}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums">{h.total_debit_lc ?? '0'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <JournalPreviewModal open={previewOpen} onClose={() => setPreviewOpen(false)} preview={previewData} />
    </div>
  );
}
