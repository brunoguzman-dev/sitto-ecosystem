'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  KeyRound,
  LogOut,
  Moon,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { AuthOnboardingModal } from '@/components/auth/AuthOnboardingModal';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { ConfirmLogoutModal } from '@/components/common/ConfirmLogoutModal';
import { ErpAccessRequestView } from '@/components/erp/ErpAccessRequestView';
import type { ErpAccessRequestDto } from '@/iam/erp-access-requests-pg.service';
import type { SittoProductEntitlementsDto } from '@/iam/sitto-id-domain';
import { setActiveErpCompanyId, sittoErpFetch } from '@/lib/sitto-http-client';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

type TabGateErp = 'EMPRESA' | 'TOKEN' | 'NUEVA';

interface GateCompanySummary {
  companyId: number;
  companyCode: string;
  legalName: string;
  taxId: string | null;
  isTaxReady: boolean;
  userId: number;
  roleCode: string;
  isPrimaryOwner: boolean;
  dataScope: string;
  landingRoute: string;
  sessionEpoch: number;
}

interface GateStatePayload {
  authenticated: boolean;
  account: {
    sittoAccountId: string;
    handle: string;
    fullName: string;
    email: string;
    mfaEnabled: boolean;
  } | null;
  entitlements: {
    canCreateErpCompany: boolean;
    canAccessErp: boolean;
    erpAccess: boolean;
    erpMembershipsCount: number;
    erpBlockedReason: string | null;
  } | null;
  companies: GateCompanySummary[];
  latestRequest: ErpAccessRequestDto | null;
}

interface InvitePreview {
  inviteId: string;
  companyName: string;
  companyCode: string;
  presetRoleCode: string;
  presetDataScope: string;
  presetPosRegisters: string[];
  privacyDisclosureNotice: string;
  expiresAt: string;
}

export function slugifyErpCompanyCode(raw: string): string {
  return raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const ROLE_LABELS: Record<string, string> = {
  OWNER_ADMIN: 'Propietario / Admin',
  GENERAL_MANAGER: 'Gerente General',
  SALES_LEAD: 'Líder Comercial',
  SALES_REP: 'Vendedor / CRM',
  CASHIER_POS: 'Cajero PDV',
  INVENTORY_OPS: 'Inventario / Logística',
  EXTERNAL_ACCOUNTANT: 'Contador Externo',
};

export function SittoErpGateView({
  onEnteredErp,
}: {
  onEnteredErp?: () => void;
}) {
  const { sesionAuthActiva, temaVisual, setTemaVisual } = useSittoOpsStore();
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const [tab, setTab] = useState<TabGateErp>('EMPRESA');
  const [loading, setLoading] = useState(true);
  const [gateData, setGateData] = useState<GateStatePayload | null>(null);
  const [gateError, setGateError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Canje de invitación (con vista previa y consentimiento explícito de privacidad)
  const [inviteToken, setInviteToken] = useState('');
  const [invitePreview, setInvitePreview] = useState<InvitePreview | null>(null);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);

  // Creación atómica de sociedad (RUC opcional en borrador)
  const [newLegalName, setNewLegalName] = useState('');
  const [newCompanyCode, setNewCompanyCode] = useState('');
  const [newTaxId, setNewTaxId] = useState('');
  const [newTaxRegime, setNewTaxRegime] = useState<'IRE_GENERAL' | 'IRE_SIMPLE' | 'RESIMPLE'>('IRE_GENERAL');

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const isDark = temaVisual !== 'CLARO';
    root.classList.remove('sitto-high-contrast');
    root.classList.toggle('sitto-dark', isDark);
    const color = isDark ? '#090A0C' : '#F7F8FA';
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute('content', color);
    });
  }, [temaVisual]);

  const loadGateState = useCallback(async () => {
    setLoading(true);
    setGateError(null);
    try {
      const data = await sittoErpFetch<GateStatePayload>(
        '/api/v1/erp/gate/my-companies'
      );
      setGateData(data);
      if (data.companies.length > 0) {
        setTab('EMPRESA');
      } else if (data.entitlements?.canCreateErpCompany) {
        setTab('NUEVA');
      } else {
        setTab('TOKEN');
      }
    } catch (err) {
      setGateError(
        err instanceof Error
          ? err.message
          : 'No se pudo consultar tus empresas ERP en el servidor.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (sesionAuthActiva) {
      void loadGateState();
    } else {
      setLoading(false);
    }
  }, [sesionAuthActiva, loadGateState]);

  const handleEnterCompany = async (company: GateCompanySummary) => {
    setBusy(true);
    setGateError(null);
    try {
      const res = await sittoErpFetch<{
        ok: boolean;
        companyId: number;
        landingRoute: string;
      }>('/api/v1/erp/gate/enter-company', {
        method: 'POST',
        body: JSON.stringify({ companyId: company.companyId }),
      });
      setActiveErpCompanyId(res.companyId);
      if (onEnteredErp) {
        onEnteredErp();
      } else if (typeof window !== 'undefined') {
        window.location.assign(res.landingRoute || '/erp');
      }
    } catch (err) {
      setGateError(
        err instanceof Error
          ? err.message
          : 'No se pudo iniciar la sesión en esta empresa.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewInvite = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const clean = inviteToken.trim();
    if (!clean) {
      setGateError('Pegá el token de invitación que te envió tu empresa.');
      return;
    }
    setBusy(true);
    setGateError(null);
    setInvitePreview(null);
    setAcceptPrivacy(false);
    try {
      const res = await sittoErpFetch<{ ok: boolean; preview: InvitePreview }>(
        `/api/v1/erp/gate/redeem-invite?token=${encodeURIComponent(clean)}`
      );
      setInvitePreview(res.preview);
    } catch (err) {
      setGateError(
        err instanceof Error ? err.message : 'Token de invitación inválido o vencido.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRedeemInvite = async () => {
    if (!invitePreview) return;
    if (!acceptPrivacy) {
      setGateError(
        'Aceptá explícitamente compartir tu handle, nombre y correo operativo con la empresa para continuar.'
      );
      return;
    }
    setBusy(true);
    setGateError(null);
    try {
      const res = await sittoErpFetch<{
        ok: boolean;
        companyId: number;
        landingRoute: string;
      }>('/api/v1/erp/gate/redeem-invite', {
        method: 'POST',
        body: JSON.stringify({
          token: inviteToken.trim(),
          acceptPrivacyConsent: true,
        }),
      });
      setActiveErpCompanyId(res.companyId);
      if (onEnteredErp) {
        onEnteredErp();
      } else if (typeof window !== 'undefined') {
        window.location.assign(res.landingRoute || '/erp');
      }
    } catch (err) {
      setGateError(
        err instanceof Error ? err.message : 'No se pudo canjear la invitación.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCompany = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!newLegalName.trim()) {
      setGateError('Ingresá la razón social de tu empresa.');
      return;
    }
    const cleanCode = (newCompanyCode.trim() || slugifyErpCompanyCode(newLegalName)).toUpperCase();
    if (!cleanCode) {
      setGateError('Definí un código identificador válido para la empresa.');
      return;
    }

    setBusy(true);
    setGateError(null);
    try {
      const res = await sittoErpFetch<{
        company: { companyId: number };
        landingRoute?: string;
      }>('/api/v1/admin/companies', {
        method: 'POST',
        body: JSON.stringify({
          companyCode: cleanCode,
          legalName: newLegalName.trim(),
          taxId: newTaxId.trim() || null,
          taxRegime: newTaxRegime,
          countryCode: 'PY',
          localCurrency: 'PYG',
          systemCurrency: 'USD',
        }),
      });
      setActiveErpCompanyId(res.company.companyId);
      if (onEnteredErp) {
        onEnteredErp();
      } else if (typeof window !== 'undefined') {
        window.location.assign(res.landingRoute || '/erp');
      }
    } catch (err) {
      setGateError(
        err instanceof Error ? err.message : 'No se pudo crear la sociedad ERP.'
      );
    } finally {
      setBusy(false);
    }
  };

  if (!sesionAuthActiva) {
    return (
      <AuthOnboardingModal
        abierto={true}
        modoPantallaCompleta={true}
        initialTab="LOGIN"
        targetProduct="ERP"
        onCerrar={() => {
          if (typeof window !== 'undefined') window.location.assign('/erp');
        }}
      />
    );
  }

  const isDark = temaVisual !== 'CLARO';
  const canCreate = Boolean(gateData?.entitlements?.canCreateErpCompany);
  const companies = gateData?.companies ?? [];

  if (
    !loading &&
    gateData?.account &&
    gateData?.entitlements &&
    !gateData.entitlements.canAccessErp &&
    tab !== 'TOKEN'
  ) {
    const reqEntitlements: SittoProductEntitlementsDto = {
      effectivePlanCode: 'FREE',
      effectivePlanStatus: 'ACTIVE',
      workspacesAccess: true,
      canCreateErpCompany: false,
      canAccessErp: false,
      erpMembershipsCount: 0,
      erpAccess: false,
      erpBlockedReason: gateData.entitlements.erpBlockedReason,
      paidOrgIds: [],
      linkedErpOrgIds: [],
    };
    return (
      <div className="min-h-dvh studio-canvas flex flex-col">
        <div className="max-w-3xl w-full mx-auto px-4 pt-6 flex justify-end">
          <button
            type="button"
            onClick={() => setTab('TOKEN')}
            className="min-h-[40px] px-4 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[13px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-2"
          >
            <KeyRound className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
            <span>Tengo una invitación</span>
          </button>
        </div>
        <ErpAccessRequestView
          account={gateData.account}
          entitlements={reqEntitlements}
          latestRequest={gateData.latestRequest}
          onRefresh={loadGateState}
        />
      </div>
    );
  }

  return (
    <div className="min-h-dvh studio-canvas flex flex-col">
      <header className="w-full border-b border-[var(--studio-border)] bg-[var(--studio-surface)]">
        <div className="max-w-4xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/overview" aria-label="Volver a Overview" className="shrink-0">
              <SittoLogo variant="color" className="h-5 w-auto" />
            </Link>
            <span className="text-[var(--studio-border)]">/</span>
            <span className="text-[13px] font-semibold text-[var(--studio-ink)] truncate">
              Acceso ERP
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTemaVisual(isDark ? 'CLARO' : 'OSCURO')}
              aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className="min-h-[40px] min-w-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center justify-center text-[var(--studio-ink)]"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(true)}
              aria-label="Cerrar sesión"
              className="min-h-[40px] px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 py-8 sm:py-10 space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
            Seleccioná tu empresa en Sitto ERP
          </h1>
          <p className="text-[13.5px] text-[var(--studio-body)] max-w-2xl leading-relaxed">
            Cada sesión queda validada en PostgreSQL según tu rol, sucursales y cajas asignadas. Al ingresar aterrizás automáticamente en tu módulo principal.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Opciones de ingreso ERP"
          className="flex flex-wrap gap-2 border-b border-[var(--studio-border)] pb-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'EMPRESA'}
            onClick={() => {
              setTab('EMPRESA');
              setGateError(null);
            }}
            className={`min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold inline-flex items-center gap-2 border transition-colors ${
              tab === 'EMPRESA'
                ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-ink)]'
            }`}
          >
            <Building2 className="w-4 h-4" aria-hidden="true" />
            <span>Mis empresas ({companies.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'TOKEN'}
            onClick={() => {
              setTab('TOKEN');
              setGateError(null);
            }}
            className={`min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold inline-flex items-center gap-2 border transition-colors ${
              tab === 'TOKEN'
                ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-ink)]'
            }`}
          >
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            <span>Canjear invitación</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'NUEVA'}
            onClick={() => {
              setTab('NUEVA');
              setGateError(null);
            }}
            className={`min-h-[40px] px-4 rounded-[10px] text-[13px] font-semibold inline-flex items-center gap-2 border transition-colors ${
              tab === 'NUEVA'
                ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-ink)]'
            }`}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Crear empresa</span>
          </button>
        </div>

        {gateError && (
          <div
            role="alert"
            className="rounded-[12px] border border-rose-500/40 bg-rose-500/10 p-4 flex items-start gap-2.5 text-[13px] text-rose-700 dark:text-rose-200"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{gateError}</span>
          </div>
        )}

        {loading ? (
          <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-8 text-center text-[13px] text-[var(--studio-muted)]">
            Consultando membresías activas en PostgreSQL...
          </div>
        ) : tab === 'EMPRESA' ? (
          companies.length === 0 ? (
            <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-3">
              <p className="text-[14px] font-semibold text-[var(--studio-ink)]">
                Todavía no formás parte de ninguna empresa ERP.
              </p>
              <p className="text-[13px] text-[var(--studio-body)]">
                Si recibiste un token de invitación, podés canjearlo incluso con tu cuenta gratuita. Si tu cuenta tiene plan activo, creá tu sociedad desde la pestaña &ldquo;Crear empresa&rdquo;.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {companies.map((c) => (
                <div
                  key={c.companyId}
                  className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                          {c.legalName}
                        </h2>
                        <p className="text-[12px] font-mono text-[var(--studio-muted)]">
                          {c.companyCode} · {c.taxId ? `RUC ${c.taxId}` : 'RUC pendiente (borrador)'}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[11px] font-semibold text-[var(--studio-ink)] shrink-0">
                        {ROLE_LABELS[c.roleCode] ?? c.roleCode}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--studio-body)] tabular-nums">
                      Alcance: <span className="font-semibold">{c.dataScope}</span> · Inicio:{' '}
                      <span className="font-mono">{c.landingRoute}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleEnterCompany(c)}
                    className="min-h-[40px] w-full px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                  >
                    <span>Entrar a {c.companyCode}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )
        ) : tab === 'TOKEN' ? (
          <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-5">
            <form onSubmit={handlePreviewInvite} className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-[12.5px] font-semibold text-[var(--studio-ink)]">
                  Token de invitación
                </span>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={inviteToken}
                    onChange={(e) => {
                      setInviteToken(e.target.value);
                      setInvitePreview(null);
                      setAcceptPrivacy(false);
                    }}
                    placeholder="inv_..."
                    className="flex-1 min-h-[42px] px-3.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] font-mono text-[13px] text-[var(--studio-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-[42px] px-4 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[13px] font-semibold text-[var(--studio-ink)] disabled:opacity-60"
                  >
                    {busy ? 'Validando...' : 'Revisar invitación'}
                  </button>
                </div>
              </label>
            </form>

            {invitePreview && (
              <div className="rounded-[12px] border border-[#6E8B14]/40 bg-[var(--studio-elevated)] p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-[#6E8B14] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                      {invitePreview.companyName} ({invitePreview.companyCode})
                    </h2>
                    <p className="text-[12.5px] text-[var(--studio-body)]">
                      Rol asignado: <strong>{ROLE_LABELS[invitePreview.presetRoleCode] ?? invitePreview.presetRoleCode}</strong> · Alcance: <strong>{invitePreview.presetDataScope}</strong>
                      {invitePreview.presetPosRegisters.length > 0 && (
                        <> · Cajas: <span className="font-mono">{invitePreview.presetPosRegisters.join(', ')}</span></>
                      )}
                    </p>
                  </div>
                </div>

                <p className="text-[12.5px] text-[var(--studio-body)] leading-relaxed border-t border-[var(--studio-border)] pt-3">
                  {invitePreview.privacyDisclosureNotice}
                </p>

                <label className="flex items-start gap-2.5 text-[12.5px] text-[var(--studio-ink)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptPrivacy}
                    onChange={(e) => setAcceptPrivacy(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#6E8B14]"
                  />
                  <span>
                    Acepto compartir mi handle, nombre y correo operativo con esta empresa para operar en Sitto ERP.
                  </span>
                </label>

                <button
                  type="button"
                  disabled={busy || !acceptPrivacy}
                  onClick={() => void handleRedeemInvite()}
                  className="min-h-[42px] px-5 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[13px] font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Aceptar e ingresar</span>
                </button>
              </div>
            )}
          </div>
        ) : !canCreate ? (
          <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-3">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Plan requerido para crear empresas propias
            </h2>
            <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
              Con tu cuenta gratuita podés operar como miembro invitado en empresas existentes usando un token de invitación. Para crear una sociedad nueva necesitás un plan pago o una solicitud aprobada.
            </p>
            <Link
              href="/overview"
              className="min-h-[40px] px-4 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[13px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5"
            >
              <span>Volver a Overview</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <form
            onSubmit={handleCreateCompany}
            className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>Razón social</span>
                <input
                  type="text"
                  required
                  value={newLegalName}
                  onChange={(e) => {
                    setNewLegalName(e.target.value);
                    if (!newCompanyCode) {
                      setNewCompanyCode(slugifyErpCompanyCode(e.target.value).toUpperCase().slice(0, 30));
                    }
                  }}
                  placeholder="Comercial Guaraní S.A."
                  className="w-full min-h-[42px] px-3.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)]"
                />
              </label>

              <label className="space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>Código de empresa</span>
                <input
                  type="text"
                  required
                  value={newCompanyCode}
                  onChange={(e) => setNewCompanyCode(e.target.value.toUpperCase())}
                  placeholder="GUARANI-PY"
                  className="w-full min-h-[42px] px-3.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] font-mono text-[13px] text-[var(--studio-ink)]"
                />
              </label>

              <label className="space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>RUC paraguayo (opcional en borrador)</span>
                <input
                  type="text"
                  value={newTaxId}
                  onChange={(e) => setNewTaxId(e.target.value)}
                  placeholder="Ej. 80012345-7 (obligatorio al timbrar)"
                  className="w-full min-h-[42px] px-3.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] font-mono text-[13px] text-[var(--studio-ink)]"
                />
              </label>

              <label className="space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>Régimen tributario PY</span>
                <select
                  value={newTaxRegime}
                  onChange={(e) =>
                    setNewTaxRegime(e.target.value as 'IRE_GENERAL' | 'IRE_SIMPLE' | 'RESIMPLE')
                  }
                  className="w-full min-h-[42px] px-3.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)]"
                >
                  <option value="IRE_GENERAL">IRE General</option>
                  <option value="IRE_SIMPLE">IRE Simple</option>
                  <option value="RESIMPLE">RESIMPLE</option>
                </select>
              </label>
            </div>

            <p className="text-[12px] text-[var(--studio-body)] leading-relaxed">
              En una sola transacción se crean la sociedad, sucursal <span className="font-mono">001</span>, configuración fiscal base (<span className="font-mono">PYG/USD</span>), cliente real <span className="font-mono">CF-0001</span> (Consumidor Final / Innominado) y tu membresía fundadora <strong>OWNER_ADMIN</strong>.
            </p>

            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] px-5 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[13px] font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Creando sociedad...' : 'Crear sociedad e ingresar'}</span>
            </button>
          </form>
        )}
      </main>

      <ConfirmLogoutModal
        open={logoutConfirmOpen}
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirmed={() => {
          setLogoutConfirmOpen(false);
          if (typeof window !== 'undefined') window.location.assign('/acceso');
        }}
      />
    </div>
  );
}
