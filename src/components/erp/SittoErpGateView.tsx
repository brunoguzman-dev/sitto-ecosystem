'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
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
import {
  clearActiveErpCompanyId,
  setActiveErpCompanyId,
  sittoErpFetch,
} from '@/lib/sitto-http-client';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

type TabGateErp = 'PORTAL' | 'TOKEN' | 'NUEVA';

interface GateCompanySummary {
  companyId: number;
  companyCode: string;
  legalName: string;
  taxId: string | null;
  isTaxReady: boolean;
  userId: number;
  userCode: string;
  roleCode: string;
  isPrimaryOwner: boolean;
  dataScope: string;
  landingRoute: string;
  sessionEpoch: number;
  hasErpCredentials?: boolean;
}

interface GateActiveSession {
  erpSessionId: string;
  companyId: number;
  companyCode: string;
  legalName: string;
  userId: number;
  userCode: string;
  roleCode: string;
  dataScope: string;
  landingRoute: string;
  sessionEpoch: number;
  expiresAt: string | null;
  fromCurrentBrowser: boolean;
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
    effectivePlanCode?: string;
    canCreateErpCompany: boolean;
    maxErpCompanies?: number;
    maxErpCompaniesOverride?: number | null;
    ownedErpCompaniesCount?: number;
    remainingErpCompanySlots?: number;
    canAccessErp: boolean;
    erpAccess: boolean;
    erpMembershipsCount: number;
    erpBlockedReason: string | null;
  } | null;
  companies: GateCompanySummary[];
  activeSession: GateActiveSession | null;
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

const INPUT_CLS =
  'w-full min-h-[42px] px-3.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]';

export function SittoErpGateView({
  onEnteredErp,
}: {
  onEnteredErp?: () => void;
}) {
  const { sesionAuthActiva, temaVisual, setTemaVisual } = useSittoOpsStore();
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const [tab, setTab] = useState<TabGateErp>('PORTAL');
  const [loading, setLoading] = useState(true);
  const [gateData, setGateData] = useState<GateStatePayload | null>(null);
  const [gateError, setGateError] = useState<string | null>(null);
  const [gateNotice, setGateNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Credenciales del portal curado 1 a 1
  const [portalCompanyCode, setPortalCompanyCode] = useState('');
  const [portalUserCode, setPortalUserCode] = useState('');
  const [portalPassword, setPortalPassword] = useState('');
  const [showPortalPassword, setShowPortalPassword] = useState(false);

  // Canje de invitación (privacidad + clave ERP)
  const [inviteToken, setInviteToken] = useState('');
  const [invitePreview, setInvitePreview] = useState<InvitePreview | null>(null);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
  const [inviteErpPassword, setInviteErpPassword] = useState('');

  // Creación atómica de sociedad (con credencial inicial fundadora)
  const [newLegalName, setNewLegalName] = useState('');
  const [newCompanyCode, setNewCompanyCode] = useState('');
  const [newTaxId, setNewTaxId] = useState('');
  const [newTaxRegime, setNewTaxRegime] = useState<'IRE_GENERAL' | 'IRE_SIMPLE' | 'RESIMPLE'>('IRE_GENERAL');
  const [newAdminUserCode, setNewAdminUserCode] = useState('');
  const [newAdminErpPassword, setNewAdminErpPassword] = useState('');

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
      if (data.account?.handle && !newAdminUserCode) {
        setNewAdminUserCode(data.account.handle.slice(0, 40));
      }
      if (data.companies.length > 0 && !portalCompanyCode) {
        setPortalCompanyCode(data.companies[0].companyCode);
        setPortalUserCode(data.companies[0].userCode);
      }
      if (data.activeSession || data.companies.length > 0) {
        setTab('PORTAL');
      } else if (data.entitlements?.canCreateErpCompany) {
        setTab('NUEVA');
      } else {
        setTab('TOKEN');
      }
    } catch (err) {
      setGateError(
        err instanceof Error
          ? err.message
          : 'No se pudo consultar el estado de acceso ERP en el servidor.'
      );
    } finally {
      setLoading(false);
    }
  }, [newAdminUserCode, portalCompanyCode]);

  useEffect(() => {
    if (sesionAuthActiva) {
      void loadGateState();
    } else {
      setLoading(false);
    }
  }, [sesionAuthActiva, loadGateState]);

  const handlePortalLogin = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const cleanCode = portalCompanyCode.trim().toUpperCase();
    const cleanUser = portalUserCode.trim();
    const cleanPassword = portalPassword.trim();

    if (!cleanCode) {
      setGateError('Ingresá el código de empresa.');
      return;
    }
    if (!cleanPassword) {
      setGateError('Ingresá tu clave de acceso ERP asignada por administración.');
      return;
    }

    setBusy(true);
    setGateError(null);
    setGateNotice(null);
    try {
      const res = await sittoErpFetch<{
        ok: boolean;
        companyId: number;
        landingRoute: string;
      }>('/api/v1/erp/gate/enter-company', {
        method: 'POST',
        body: JSON.stringify({
          companyCode: cleanCode,
          userCode: cleanUser || undefined,
          erpPassword: cleanPassword,
        }),
      });
      setPortalPassword('');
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

  const handleLogoutCompany = async () => {
    setBusy(true);
    setGateError(null);
    setGateNotice(null);
    try {
      await sittoErpFetch<{ ok: boolean }>('/api/v1/erp/gate/logout-company', {
        method: 'POST',
      });
      clearActiveErpCompanyId();
      setGateNotice('Sesión empresarial cerrada. Ya podés ingresar a otra empresa con sus credenciales.');
      await loadGateState();
    } catch (err) {
      setGateError(
        err instanceof Error ? err.message : 'No se pudo cerrar la sesión empresarial.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleContinueActiveSession = () => {
    const active = gateData?.activeSession;
    if (!active) return;
    if (!active.fromCurrentBrowser) {
      setGateNotice(
        'La sesión está abierta en otro dispositivo o pestaña. Cerrala aquí para iniciar una nueva sesión en este navegador.'
      );
      return;
    }
    setActiveErpCompanyId(active.companyId);
    if (onEnteredErp) {
      onEnteredErp();
    } else if (typeof window !== 'undefined') {
      window.location.assign(active.landingRoute || '/erp');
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
    if (inviteErpPassword.trim().length < 8) {
      setGateError(
        'Definí una clave de acceso ERP de al menos 8 caracteres para ingresar desde el Portal.'
      );
      return;
    }
    setBusy(true);
    setGateError(null);
    setGateNotice(null);
    try {
      const res = await sittoErpFetch<{
        ok: boolean;
        companyId: number;
        landingRoute: string;
        activeSessionConflict?: boolean;
        message?: string;
      }>('/api/v1/erp/gate/redeem-invite', {
        method: 'POST',
        body: JSON.stringify({
          token: inviteToken.trim(),
          acceptPrivacyConsent: true,
          erpPassword: inviteErpPassword.trim(),
        }),
      });
      setInviteErpPassword('');
      if (res.activeSessionConflict) {
        setGateNotice(
          res.message ??
            'Invitación canjeada. Cerrá tu sesión actual para ingresar a la nueva empresa.'
        );
        await loadGateState();
        setTab('PORTAL');
        return;
      }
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
    if (newAdminErpPassword.trim().length < 8) {
      setGateError(
        'Definí una clave de acceso ERP de al menos 8 caracteres para tu usuario administrador.'
      );
      return;
    }

    setBusy(true);
    setGateError(null);
    setGateNotice(null);
    try {
      const res = await sittoErpFetch<{
        company: { companyId: number };
        landingRoute?: string;
        activeSessionConflict?: boolean;
        message?: string;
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
          adminUserCode: newAdminUserCode.trim() || undefined,
          adminErpPassword: newAdminErpPassword.trim(),
        }),
      });
      setNewAdminErpPassword('');
      if (res.activeSessionConflict) {
        setGateNotice(
          res.message ??
            'Empresa creada. Cerrá tu sesión actual para ingresar a la nueva sociedad desde el Portal ERP.'
        );
        await loadGateState();
        setTab('PORTAL');
        return;
      }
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
  const maxCompanies = Number(gateData?.entitlements?.maxErpCompanies ?? 0);
  const ownedCompanies = Number(gateData?.entitlements?.ownedErpCompaniesCount ?? 0);
  const remainingSlots = Number(
    gateData?.entitlements?.remainingErpCompanySlots ??
      Math.max(0, maxCompanies - ownedCompanies)
  );
  const planCode = String(gateData?.entitlements?.effectivePlanCode ?? 'FREE');
  const companies = gateData?.companies ?? [];
  const activeSession = gateData?.activeSession ?? null;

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
      maxErpCompanies: 0,
      maxErpCompaniesOverride: null,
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
              Portal ERP
            </span>
          </div>

          <div className="flex items-center gap-2">
            {gateData?.account && (
              <span className="hidden sm:inline font-mono text-[12px] text-[var(--studio-muted)] px-2.5 py-1 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]">
                @{gateData.account.handle}
              </span>
            )}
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
              aria-label="Cerrar sesión Sitto ID"
              className="min-h-[40px] px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 py-8 sm:py-10 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1.5">
            <h1 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
              Portal de Acceso Sitto ERP
            </h1>
            <p className="text-[13.5px] text-[var(--studio-body)] max-w-2xl leading-relaxed">
              Acceso aislado 1 a 1: cada sesión Sitto ID opera en una sola empresa a la vez con las credenciales asignadas por su administración.
            </p>
          </div>
          {canCreate && (
            <div className="shrink-0 px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-body)] tabular-nums">
              Plan <strong className="text-[var(--studio-ink)]">{planCode}</strong> ·{' '}
              <strong className="text-[var(--studio-ink)]">{ownedCompanies}/{maxCompanies}</strong> empresas
            </div>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Opciones de ingreso ERP"
          className="flex flex-wrap gap-1 border-b border-[var(--studio-border)]"
        >
          {(
            [
              { id: 'PORTAL', label: 'Ingresar a empresa', icon: Lock },
              { id: 'TOKEN', label: 'Canjear invitación', icon: KeyRound },
              { id: 'NUEVA', label: 'Crear empresa', icon: Plus },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab(item.id);
                  setGateError(null);
                  setGateNotice(null);
                }}
                className={`min-h-[42px] px-4 -mb-px border-b-2 text-[13px] font-semibold inline-flex items-center gap-2 transition-colors ${
                  active
                    ? 'border-[#6E8B14] text-[var(--studio-ink)]'
                    : 'border-transparent text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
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

        {gateNotice && (
          <div
            role="status"
            className="rounded-[12px] border border-[#6E8B14]/40 bg-[#B4D927]/15 p-4 flex items-start gap-2.5 text-[13px] text-[#3B4F08] dark:text-[#CBE766]"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{gateNotice}</span>
          </div>
        )}

        {loading ? (
          <div className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-8 text-center text-[13px] text-[var(--studio-muted)]">
            Verificando sesión empresarial y credenciales en PostgreSQL...
          </div>
        ) : tab === 'PORTAL' ? (
          activeSession ? (
            <div className="rounded-[16px] border border-[#6E8B14]/50 bg-[var(--studio-surface)] p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                    <span className="h-2 w-2 rounded-full bg-[#6E8B14]" aria-hidden="true" />
                    Sesión 1 a 1 activa
                  </div>
                  <h2 className="text-[20px] font-bold text-[var(--studio-ink)]">
                    {activeSession.legalName || activeSession.companyCode}
                  </h2>
                  <p className="text-[12.5px] font-mono text-[var(--studio-muted)]">
                    {activeSession.companyCode} · usuario {activeSession.userCode} · {ROLE_LABELS[activeSession.roleCode] ?? activeSession.roleCode}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] font-mono text-[11.5px] font-semibold text-[var(--studio-ink)] shrink-0">
                  {activeSession.dataScope}
                </span>
              </div>

              <p className="text-[13px] text-[var(--studio-body)] leading-relaxed border-t border-[var(--studio-border)] pt-4">
                Por seguridad, tu Sitto ID solo puede mantener abierta una empresa por sesión. Para ingresar a otra sociedad, primero cerrá la sesión actual e iniciá con las credenciales asignadas a la nueva empresa.
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5">
                {activeSession.fromCurrentBrowser && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleContinueActiveSession}
                    className="min-h-[42px] px-5 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                  >
                    <span>Continuar en {activeSession.companyCode}</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleLogoutCompany()}
                  className="min-h-[42px] px-5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-rose-500/50 text-[13px] font-semibold text-[var(--studio-ink)] inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  <span>{busy ? 'Cerrando sesión...' : `Cerrar sesión de ${activeSession.companyCode}`}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <form
                onSubmit={handlePortalLogin}
                className="lg:col-span-7 rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-4"
              >
                <div className="space-y-1">
                  <h2 className="text-[17px] font-bold text-[var(--studio-ink)]">
                    Credenciales de empresa
                  </h2>
                  <p className="text-[12.5px] text-[var(--studio-muted)]">
                    Ingresá con el usuario y clave ERP asignados por el administrador de la sociedad vinculados a @{gateData?.account?.handle}.
                  </p>
                </div>

                <div className="space-y-3.5">
                  <label className="block space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                    <span>Código de empresa</span>
                    <input
                      type="text"
                      required
                      value={portalCompanyCode}
                      onChange={(e) => setPortalCompanyCode(e.target.value.toUpperCase())}
                      placeholder="EJ. SITTO-PY"
                      className={`${INPUT_CLS} font-mono`}
                    />
                  </label>

                  <label className="block space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                    <span>Usuario ERP</span>
                    <input
                      type="text"
                      value={portalUserCode}
                      onChange={(e) => setPortalUserCode(e.target.value)}
                      placeholder="Usuario asignado por administración"
                      className={`${INPUT_CLS} font-mono`}
                    />
                  </label>

                  <label className="block space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                    <span>Clave de acceso ERP</span>
                    <div className="relative">
                      <input
                        type={showPortalPassword ? 'text' : 'password'}
                        required
                        value={portalPassword}
                        onChange={(e) => setPortalPassword(e.target.value)}
                        placeholder="Mínimo 8 caracteres"
                        autoComplete="current-password"
                        className={`${INPUT_CLS} pr-11`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPortalPassword((prev) => !prev)}
                        aria-label={showPortalPassword ? 'Ocultar clave' : 'Mostrar clave'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
                      >
                        {showPortalPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[42px] w-full px-5 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  <Lock className="w-4 h-4" aria-hidden="true" />
                  <span>{busy ? 'Validando credenciales...' : 'Ingresar al ERP'}</span>
                </button>
              </form>

              <aside className="lg:col-span-5 rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                  <h2 className="text-[14px] font-bold text-[var(--studio-ink)]">
                    Empresas vinculadas ({companies.length})
                  </h2>
                </div>
                {companies.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--studio-body)] leading-relaxed">
                    Todavía no tenés sociedades vinculadas a tu Sitto ID. Canjeá una invitación o creá tu empresa si tu plan lo permite.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {companies.map((c) => {
                      const selected =
                        portalCompanyCode.trim().toUpperCase() === c.companyCode.toUpperCase();
                      return (
                        <button
                          key={c.companyId}
                          type="button"
                          onClick={() => {
                            setPortalCompanyCode(c.companyCode);
                            setPortalUserCode(c.userCode);
                            setGateError(null);
                          }}
                          className={`w-full text-left p-3 rounded-[10px] border transition-colors ${
                            selected
                              ? 'border-[#6E8B14] bg-[var(--studio-elevated)]'
                              : 'border-[var(--studio-border)] hover:border-[#6E8B14]/60 bg-[var(--studio-canvas)]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[13px] font-semibold text-[var(--studio-ink)]">
                              {c.legalName}
                            </span>
                            <span className="font-mono text-[11px] text-[var(--studio-muted)] shrink-0">
                              {c.companyCode}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px] text-[var(--studio-muted)]">
                            <span className="font-mono">{c.userCode}</span>
                            <span>{ROLE_LABELS[c.roleCode] ?? c.roleCode}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </aside>
            </div>
          )
        ) : tab === 'TOKEN' ? (
          <div className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-5">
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
                    className={`${INPUT_CLS} flex-1 font-mono`}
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

                <label className="block space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                  <span>Definí tu clave de acceso ERP para esta empresa</span>
                  <input
                    type="password"
                    minLength={8}
                    required
                    value={inviteErpPassword}
                    onChange={(e) => setInviteErpPassword(e.target.value)}
                    placeholder="Mínimo 8 caracteres"
                    className={INPUT_CLS}
                  />
                </label>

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
                  disabled={busy || !acceptPrivacy || inviteErpPassword.trim().length < 8}
                  onClick={() => void handleRedeemInvite()}
                  className="min-h-[42px] px-5 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[13px] font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Aceptar y configurar acceso</span>
                </button>
              </div>
            )}
          </div>
        ) : !canCreate ? (
          <div className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-3">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Plan requerido para crear empresas propias
            </h2>
            <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
              Con tu cuenta gratuita podés operar como miembro invitado usando un token o credenciales asignadas. Límites por plan: <strong>Pro</strong> hasta 1 empresa; <strong>Core</strong> y <strong>Enterprise</strong> hasta 2 empresas (ampliable según demanda y precio a convenir).
            </p>
            <Link
              href="/overview"
              className="min-h-[40px] px-4 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[13px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5"
            >
              <span>Volver a Overview</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        ) : remainingSlots <= 0 ? (
          <div className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-3">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Límite de empresas alcanzado ({ownedCompanies}/{maxCompanies})
            </h2>
            <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
              Tu plan <strong>{planCode}</strong> incluye hasta <strong>{maxCompanies}</strong> {maxCompanies === 1 ? 'empresa' : 'empresas'} (Pro: hasta 1; Core y Enterprise: hasta 2). Si necesitás registrar sociedades adicionales, escribinos a <span className="font-mono">sittoadministracion@gmail.com</span> para acordar un cupo a medida.
            </p>
          </div>
        ) : (
          <form
            onSubmit={handleCreateCompany}
            className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--studio-border)]">
              <span className="text-[13px] font-semibold text-[var(--studio-ink)]">
                Nueva sociedad ERP
              </span>
              <span className="text-[12px] text-[var(--studio-muted)] tabular-nums">
                Cupo disponible: {remainingSlots} de {maxCompanies} ({planCode})
              </span>
            </div>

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
                  className={INPUT_CLS}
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
                  className={`${INPUT_CLS} font-mono`}
                />
              </label>

              <label className="space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>RUC paraguayo (opcional en borrador)</span>
                <input
                  type="text"
                  value={newTaxId}
                  onChange={(e) => setNewTaxId(e.target.value)}
                  placeholder="Ej. 80012345-7 (obligatorio al timbrar)"
                  className={`${INPUT_CLS} font-mono`}
                />
              </label>

              <label className="space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>Régimen tributario PY</span>
                <select
                  value={newTaxRegime}
                  onChange={(e) =>
                    setNewTaxRegime(e.target.value as 'IRE_GENERAL' | 'IRE_SIMPLE' | 'RESIMPLE')
                  }
                  className={INPUT_CLS}
                >
                  <option value="IRE_GENERAL">IRE General</option>
                  <option value="IRE_SIMPLE">IRE Simple</option>
                  <option value="RESIMPLE">RESIMPLE</option>
                </select>
              </label>

              <label className="space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>Usuario ERP administrador</span>
                <input
                  type="text"
                  required
                  value={newAdminUserCode}
                  onChange={(e) => setNewAdminUserCode(e.target.value)}
                  placeholder="Ej. admin.guarani"
                  className={`${INPUT_CLS} font-mono`}
                />
              </label>

              <label className="space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>Clave de acceso ERP (mín. 8 caracteres)</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newAdminErpPassword}
                  onChange={(e) => setNewAdminErpPassword(e.target.value)}
                  placeholder="Definí una clave única para esta empresa"
                  autoComplete="new-password"
                  className={INPUT_CLS}
                />
              </label>
            </div>

            <p className="text-[12px] text-[var(--studio-body)] leading-relaxed">
              En una sola transacción se crean la sociedad, sucursal <span className="font-mono">001</span>, configuración fiscal base (<span className="font-mono">PYG/USD</span>), cliente real <span className="font-mono">CF-0001</span> (Consumidor Final / Innominado) y tu acceso fundador <strong>OWNER_ADMIN</strong> con credencial propia.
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
