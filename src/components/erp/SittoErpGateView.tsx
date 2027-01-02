'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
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
import { ERP_INPUT } from '@/components/erp/ErpUiPrimitives';
import { ConfirmLogoutModal } from '@/components/common/ConfirmLogoutModal';
import { ErpAccessRequestView } from '@/components/erp/ErpAccessRequestView';
import type { ErpAccessRequestDto } from '@/iam/erp-access-requests-pg.service';
import type { SittoProductEntitlementsDto } from '@/iam/sitto-id-domain';
import {
  PY_LEGAL_ENTITY_LABELS,
  validateEntityTypeAndRegime,
  type PyLegalEntityType,
} from '@/lib/paraguay-catalog-2026';
import {
  clearActiveErpCompanyId,
  setActiveErpCompanyId,
  sittoErpFetch,
} from '@/lib/sitto-http-client';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

type TabGateErp = 'PORTAL' | 'NUEVA';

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
    hasPassword?: boolean;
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
  companies: Array<unknown>;
  activeSession: GateActiveSession | null;
  latestRequest: ErpAccessRequestDto | null;
}

interface SetupPendingState {
  companyCode: string;
  legalName: string;
  setupMode: 'CREATOR_FIRST_LOGIN' | 'ROTATE_ASSIGNED_CREDENTIAL';
  initialCredential: string;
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
  ATC_SELLER: 'ATC / Vendedor PDV',
  INVENTORY_OPS: 'Inventario / Logística',
  EXTERNAL_ACCOUNTANT: 'Contador Externo',
};

const INPUT_CLS = ERP_INPUT;

export function SittoErpGateView({
  onEnteredErp,
  defaultDestination,
}: {
  onEnteredErp?: () => void;
  defaultDestination?: '/erp' | '/crm';
}) {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const temaVisual = useSittoOpsStore((s) => s.temaVisual);
  const setTemaVisual = useSittoOpsStore((s) => s.setTemaVisual);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const [tab, setTab] = useState<TabGateErp>('PORTAL');
  const [loading, setLoading] = useState(true);
  const [gateData, setGateData] = useState<GateStatePayload | null>(null);
  const [gateError, setGateError] = useState<string | null>(null);
  const [gateNotice, setGateNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Contraseña inicial Centro ID si la cuenta OAuth aún no definió una
  const [centerNewPassword, setCenterNewPassword] = useState('');
  const [centerConfirmPassword, setCenterConfirmPassword] = useState('');

  // Paso 1: Portal 1 a 1 (solo Código de Empresa + Credencial)
  const [portalCompanyCode, setPortalCompanyCode] = useState('');
  const [portalPassword, setPortalPassword] = useState('');
  const [showPortalPassword, setShowPortalPassword] = useState(false);

  // Paso 2: Registro obligatorio de Credencial ERP en primer ingreso
  const [setupPending, setSetupPending] = useState<SetupPendingState | null>(null);
  const [newErpCred, setNewErpCred] = useState('');
  const [confirmErpCred, setConfirmErpCred] = useState('');
  const [showSetupCred, setShowSetupCred] = useState(false);

  // Creación atómica de sociedad (únicamente datos societarios)
  const [newLegalName, setNewLegalName] = useState('');
  const [newCompanyCode, setNewCompanyCode] = useState('');
  const [codeEditedManually, setCodeEditedManually] = useState(false);
  const [newTaxId, setNewTaxId] = useState('');
  const [newLegalEntityType, setNewLegalEntityType] = useState<PyLegalEntityType>('SA');
  const [newTaxRegime, setNewTaxRegime] = useState<'IRE_GENERAL' | 'IRE_SIMPLE' | 'IRE_RESIMPLE'>(
    'IRE_GENERAL'
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const isDark = temaVisual === 'OSCURO';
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
      const data = await sittoErpFetch<GateStatePayload>('/api/v1/erp/gate/my-companies');
      setGateData(data);
    } catch (err) {
      setGateError(
        err instanceof Error
          ? err.message
          : 'No se pudo consultar el estado de acceso en el servidor.'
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

  const navigateAfterEntry = (companyId: number, landingRoute?: string) => {
    setActiveErpCompanyId(companyId);
    if (onEnteredErp) {
      onEnteredErp();
    } else if (typeof window !== 'undefined') {
      window.location.assign(defaultDestination ?? landingRoute ?? '/erp');
    }
  };

  const handleSetCenterPassword = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setGateError(null);
    setGateNotice(null);
    if (centerNewPassword.length < 10) {
      setGateError('Tu contraseña de Centro ID debe tener al menos 10 caracteres.');
      return;
    }
    if (centerNewPassword !== centerConfirmPassword) {
      setGateError('Las contraseñas ingresadas no coinciden.');
      return;
    }
    setBusy(true);
    try {
      await sittoErpFetch<{ ok: boolean }>('/api/v1/iam/id/security/password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: '',
          newPassword: centerNewPassword,
          revokeOtherSessions: false,
        }),
      });
      setCenterNewPassword('');
      setCenterConfirmPassword('');
      setGateNotice('Contraseña de Centro ID configurada. Ya podés operar en el Portal ERP.');
      await loadGateState();
    } catch (err) {
      setGateError(
        err instanceof Error ? err.message : 'No se pudo registrar tu contraseña de Centro ID.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePortalLogin = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const cleanCode = portalCompanyCode.trim().toUpperCase();
    const cleanCredential = portalPassword.trim();

    if (!cleanCode) {
      setGateError('Ingresá el Código de Empresa.');
      return;
    }
    if (!cleanCredential) {
      setGateError('Ingresá tu credencial de acceso.');
      return;
    }

    setBusy(true);
    setGateError(null);
    setGateNotice(null);
    try {
      const res = await sittoErpFetch<
        | {
            ok: boolean;
            requireCredentialSetup: true;
            setupMode: 'CREATOR_FIRST_LOGIN' | 'ROTATE_ASSIGNED_CREDENTIAL';
            companyCode: string;
            legalName: string;
          }
        | {
            ok: boolean;
            requireCredentialSetup?: false;
            companyId: number;
            landingRoute: string;
          }
      >('/api/v1/erp/gate/enter-company', {
        method: 'POST',
        body: JSON.stringify({
          companyCode: cleanCode,
          credential: cleanCredential,
        }),
      });

      if ('requireCredentialSetup' in res && res.requireCredentialSetup) {
        setSetupPending({
          companyCode: res.companyCode,
          legalName: res.legalName,
          setupMode: res.setupMode,
          initialCredential: cleanCredential,
        });
        setPortalPassword('');
        setNewErpCred('');
        setConfirmErpCred('');
        return;
      }

      if ('companyId' in res && res.companyId) {
        setPortalPassword('');
        navigateAfterEntry(res.companyId, res.landingRoute);
      }
    } catch (err) {
      setGateError(
        err instanceof Error ? err.message : 'No se pudo iniciar sesión en esta empresa.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteCredentialSetup = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!setupPending) return;
    setGateError(null);
    setGateNotice(null);

    const nextCred = newErpCred.trim();
    if (nextCred.length < 8) {
      setGateError('Tu Credencial ERP debe tener al menos 8 caracteres.');
      return;
    }
    if (nextCred !== confirmErpCred.trim()) {
      setGateError('Las credenciales ERP ingresadas no coinciden.');
      return;
    }
    if (nextCred === setupPending.initialCredential) {
      setGateError(
        'Tu Credencial ERP debe ser distinta a tu contraseña de Centro ID o clave inicial.'
      );
      return;
    }

    setBusy(true);
    try {
      const res = await sittoErpFetch<{
        ok: boolean;
        companyId: number;
        landingRoute: string;
      }>('/api/v1/erp/gate/setup-credential', {
        method: 'POST',
        body: JSON.stringify({
          companyCode: setupPending.companyCode,
          currentCredential: setupPending.initialCredential,
          newErpPassword: nextCred,
        }),
      });
      setSetupPending(null);
      setNewErpCred('');
      setConfirmErpCred('');
      navigateAfterEntry(res.companyId, res.landingRoute);
    } catch (err) {
      setGateError(
        err instanceof Error ? err.message : 'No se pudo registrar tu Credencial ERP.'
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
      setGateNotice(
        'Sesión empresarial cerrada. Ya podés ingresar a otra empresa con sus credenciales.'
      );
      await loadGateState();
    } catch (err) {
      setGateError(
        err instanceof Error ? err.message : 'No se pudo cerrar la sesión empresarial.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleContinueActiveSession = (destOverride?: string) => {
    const active = gateData?.activeSession;
    if (!active) return;
    if (!active.fromCurrentBrowser) {
      setGateNotice(
        'La sesión está abierta en otro dispositivo o pestaña. Cerrala aquí para iniciar una nueva sesión en este navegador.'
      );
      return;
    }
    navigateAfterEntry(active.companyId, destOverride ?? active.landingRoute);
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
    setGateNotice(null);
    try {
      const regimeCheck = validateEntityTypeAndRegime(newLegalEntityType, newTaxRegime);
      if (!regimeCheck.valid) {
        setGateError(regimeCheck.error ?? 'Régimen tributario incompatible con el tipo societario.');
        setBusy(false);
        return;
      }
      const res = await sittoErpFetch<{
        company: { companyId: number; companyCode: string };
        requiresFirstLoginSetup?: boolean;
        companyCode?: string;
        message?: string;
      }>('/api/v1/admin/companies', {
        method: 'POST',
        body: JSON.stringify({
          companyCode: cleanCode,
          legalName: newLegalName.trim(),
          taxId: newTaxId.trim() || null,
          legalEntityType: newLegalEntityType,
          taxRegime: newTaxRegime,
          countryCode: 'PY',
          localCurrency: 'PYG',
          systemCurrency: 'USD',
        }),
      });
      const createdCode = (res.companyCode ?? res.company?.companyCode ?? cleanCode).toUpperCase();
      setNewLegalName('');
      setNewCompanyCode('');
      setCodeEditedManually(false);
      setNewTaxId('');
      setPortalCompanyCode(createdCode);
      setPortalPassword('');
      setSetupPending(null);
      setTab('PORTAL');
      setGateNotice(
        res.message ??
          `Sociedad ${createdCode} creada. Ingresá en el Portal con tu contraseña de Centro ID para definir tu Credencial ERP.`
      );
      await loadGateState();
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

  const isDark = temaVisual === 'OSCURO';
  const canCreate = Boolean(gateData?.entitlements?.canCreateErpCompany);
  const maxCompanies = Number(gateData?.entitlements?.maxErpCompanies ?? 0);
  const ownedCompanies = Number(gateData?.entitlements?.ownedErpCompaniesCount ?? 0);
  const remainingSlots = Number(
    gateData?.entitlements?.remainingErpCompanySlots ??
      Math.max(0, maxCompanies - ownedCompanies)
  );
  const planCode = String(gateData?.entitlements?.effectivePlanCode ?? 'FREE');
  const activeSession = gateData?.activeSession ?? null;
  const accountHasPassword = gateData?.account?.hasPassword !== false;

  if (!loading && gateData?.account && gateData?.entitlements && !gateData.entitlements.canAccessErp) {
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
        <ErpAccessRequestView
          account={gateData.account}
          entitlements={reqEntitlements}
          latestRequest={gateData.latestRequest}
          onRefresh={loadGateState}
        />
      </div>
    );
  }

  const showCreateTab = loading || !gateData || canCreate;

  return (
    <div className="min-h-dvh studio-canvas flex flex-col">
      <header className="w-full border-b border-[var(--studio-border)] bg-[var(--studio-surface)]">
        <div className="max-w-3xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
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
              aria-label="Cerrar sesión Centro ID"
              className="min-h-[40px] px-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 py-8 sm:py-10 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1.5">
            <h1 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
              Portal de Acceso Sitto ERP
            </h1>
            <p className="text-[13.5px] text-[var(--studio-body)] max-w-xl leading-relaxed">
              Acceso aislado 1 a 1 para Sitto ERP y CRM Comercial. Autenticá tu identidad con el Código de Empresa y tu Credencial ERP.{' '}
              <Link
                href="/docs/guides/acceso-gate-y-privacidad"
                className="font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline whitespace-nowrap"
              >
                Cómo funciona
              </Link>
            </p>
          </div>
          {canCreate && (
            <div className="shrink-0 px-3 py-1.5 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-body)] tabular-nums">
              Plan <strong className="text-[var(--studio-ink)]">{planCode}</strong> ·{' '}
              <strong className="text-[var(--studio-ink)]">
                {ownedCompanies}/{maxCompanies}
              </strong>{' '}
              empresas
            </div>
          )}
        </div>

        {showCreateTab && accountHasPassword && (
          <div
            role="tablist"
            aria-label="Opciones de ingreso ERP"
            className="flex flex-wrap gap-1 border-b border-[var(--studio-border)]"
          >
            {(
              [
                { id: 'PORTAL', label: 'Ingresar a empresa', icon: Lock },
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
        )}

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
            Verificando sesión y permisos en Centro ID...
          </div>
        ) : !accountHasPassword ? (
          <form
            onSubmit={handleSetCenterPassword}
            className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-4 max-w-lg"
          >
            <div className="flex items-start gap-3">
              <KeyRound className="w-5 h-5 text-[#6E8B14] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h2 className="text-[17px] font-bold text-[var(--studio-ink)]">
                  Definí tu contraseña de Centro ID
                </h2>
                <p className="text-[12.5px] text-[var(--studio-body)] leading-relaxed">
                  Tu cuenta @{gateData?.account?.handle} se inició con federación externa y todavía no tiene una contraseña propia. Es obligatoria para ingresar a Sitto ERP y CRM.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>Contraseña de Centro ID (mínimo 10 caracteres)</span>
                <input
                  type="password"
                  required
                  minLength={10}
                  value={centerNewPassword}
                  onChange={(e) => setCenterNewPassword(e.target.value)}
                  placeholder="Mínimo 10 caracteres"
                  className={INPUT_CLS}
                />
              </label>

              <label className="block space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>Confirmar contraseña</span>
                <input
                  type="password"
                  required
                  minLength={10}
                  value={centerConfirmPassword}
                  onChange={(e) => setCenterConfirmPassword(e.target.value)}
                  placeholder="Repetí tu contraseña"
                  className={INPUT_CLS}
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] px-5 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[13px] font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Guardando...' : 'Guardar contraseña y continuar'}</span>
            </button>
          </form>
        ) : tab === 'PORTAL' ? (
          activeSession ? (
            <div className="rounded-[16px] border border-[#6E8B14]/50 bg-[var(--studio-surface)] p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-[20px] font-bold text-[var(--studio-ink)]">
                    {activeSession.legalName || activeSession.companyCode}
                  </h2>
                  <p className="text-[12.5px] font-mono text-[var(--studio-muted)]">
                    {activeSession.companyCode} · @{gateData?.account?.handle ?? activeSession.userCode} ·{' '}
                    {ROLE_LABELS[activeSession.roleCode] ?? activeSession.roleCode}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] border border-[#6E8B14]/40 bg-[#6E8B14]/10 text-[11.5px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                    <span className="h-2 w-2 rounded-full bg-[#6E8B14]" aria-hidden="true" />
                    Sesión 1 a 1 activa
                  </span>
                  <span className="px-2.5 py-1 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] font-mono text-[11.5px] font-semibold text-[var(--studio-ink)]">
                    {activeSession.dataScope}
                  </span>
                </div>
              </div>

              <p className="text-[13px] text-[var(--studio-body)] leading-relaxed border-t border-[var(--studio-border)] pt-4">
                Tu sesión actual está vinculada exclusivamente a esta empresa. Para operar en otra sociedad, primero cerrá esta sesión e ingresá con el Código de Empresa correspondiente.
              </p>

              <div className="flex flex-col sm:flex-row flex-wrap gap-2.5">
                {activeSession.fromCurrentBrowser && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleContinueActiveSession()}
                      className="min-h-[42px] px-5 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                    >
                      <span>
                        {defaultDestination === '/crm'
                          ? `Continuar en CRM (${activeSession.companyCode})`
                          : `Continuar en ${activeSession.companyCode}`}
                      </span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <Link
                      href={defaultDestination === '/crm' ? '/erp' : '/crm'}
                      className="min-h-[42px] px-4 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[13px] font-semibold text-[var(--studio-ink)] inline-flex items-center justify-center gap-1.5"
                    >
                      <span>{defaultDestination === '/crm' ? 'Abrir ERP' : 'Abrir CRM'}</span>
                    </Link>
                  </>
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
          ) : setupPending ? (
            <form
              onSubmit={handleCompleteCredentialSetup}
              className="rounded-[16px] border border-[#6E8B14]/45 bg-[var(--studio-surface)] p-6 space-y-4 max-w-lg"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
                    Registrá tu Credencial ERP
                  </h2>
                  <div className="inline-flex items-center gap-1.5 text-[11.5px] font-mono text-[#495F08] dark:text-[#CBE766]">
                    <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{setupPending.companyCode}</span>
                  </div>
                  <p className="text-[12.5px] text-[var(--studio-body)] leading-relaxed">
                    {setupPending.setupMode === 'CREATOR_FIRST_LOGIN'
                      ? `Identidad verificada para ${setupPending.legalName}. Definí ahora la Credencial ERP dedicada que usarás en tus próximos ingresos.`
                      : `Tu administración en ${setupPending.legalName} requiere que definas tu Credencial ERP personal en este primer ingreso.`}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <label className="block space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                  <span>Nueva Credencial ERP (mínimo 8 caracteres)</span>
                  <div className="relative">
                    <input
                      type={showSetupCred ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={newErpCred}
                      onChange={(e) => setNewErpCred(e.target.value)}
                      placeholder="Distinta a tu contraseña de Centro ID"
                      autoComplete="new-password"
                      className={`${INPUT_CLS} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowSetupCred((prev) => !prev)}
                      aria-label={showSetupCred ? 'Ocultar credencial' : 'Mostrar credencial'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] inline-flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)]"
                    >
                      {showSetupCred ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </label>

                <label className="block space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                  <span>Confirmar Credencial ERP</span>
                  <input
                    type={showSetupCred ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmErpCred}
                    onChange={(e) => setConfirmErpCred(e.target.value)}
                    placeholder="Repetí tu nueva Credencial ERP"
                    autoComplete="new-password"
                    className={INPUT_CLS}
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSetupPending(null);
                    setNewErpCred('');
                    setConfirmErpCred('');
                    setGateError(null);
                  }}
                  className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Volver</span>
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[42px] px-5 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[13px] font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60"
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>{busy ? 'Guardando credencial...' : 'Guardar e ingresar'}</span>
                </button>
              </div>
            </form>
          ) : (
            <form
              onSubmit={handlePortalLogin}
              className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-4 max-w-lg"
            >
              <div className="space-y-1">
                <h2 className="text-[17px] font-bold text-[var(--studio-ink)]">
                  Ingreso por Código de Empresa
                </h2>
                <p className="text-[12.5px] text-[var(--studio-muted)] leading-relaxed">
                  Tu identidad de Centro ID se valida automáticamente. Escribí el Código de Empresa y la credencial asignada.
                </p>
              </div>

              <div className="space-y-3.5">
                <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[var(--studio-muted)]">
                    Usuario (Centro ID)
                  </span>
                  <span className="font-mono text-[13px] font-semibold text-[var(--studio-ink)]">
                    @{gateData?.account?.handle ?? sesionAuthActiva.username}
                  </span>
                </div>

                <label className="block space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                  <span>Código de Empresa</span>
                  <input
                    type="text"
                    required
                    value={portalCompanyCode}
                    onChange={(e) => setPortalCompanyCode(e.target.value.toUpperCase())}
                    placeholder="EJ. SITTO-GRAN-ASUNCION"
                    className={`${INPUT_CLS} font-mono`}
                  />
                </label>

                <label className="block space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                  <span>Credencial de acceso</span>
                  <div className="relative">
                    <input
                      type={showPortalPassword ? 'text' : 'password'}
                      required
                      value={portalPassword}
                      onChange={(e) => setPortalPassword(e.target.value)}
                      placeholder="Credencial ERP o contraseña Centro ID en 1.º ingreso"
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
                  <span className="block text-[11.5px] font-normal text-[var(--studio-muted)]">
                    Si creaste la empresa y es tu primer ingreso, usá tu contraseña de Centro ID para configurar tu Credencial ERP.
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="min-h-[42px] w-full px-5 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
                <span>{busy ? 'Validando acceso...' : 'Ingresar a empresa'}</span>
              </button>
            </form>
          )
        ) : !canCreate ? (
          <div className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-3">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Plan requerido para crear empresas propias
            </h2>
            <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
              Tu cuenta puede operar como miembro invitado ingresando el Código de Empresa y las credenciales asignadas por su administración. Límites por plan: <strong>Core</strong> hasta 1 empresa; <strong>Pro</strong> hasta 2 empresas; <strong>Enterprise</strong> desde 3 empresas.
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
              Tu plan <strong>{planCode}</strong> incluye hasta <strong>{maxCompanies}</strong>{' '}
              {maxCompanies === 1 ? 'empresa' : 'empresas'}. Si necesitás registrar sociedades adicionales, escribinos a{' '}
              <span className="font-mono">sittoadministracion@gmail.com</span>.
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
                    const nextName = e.target.value;
                    setNewLegalName(nextName);
                    if (!codeEditedManually) {
                      setNewCompanyCode(
                        slugifyErpCompanyCode(nextName).toUpperCase().slice(0, 30)
                      );
                    }
                  }}
                  placeholder="Comercial Guaraní S.A."
                  className={INPUT_CLS}
                />
              </label>

              <label className="space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>Código de Empresa</span>
                <input
                  type="text"
                  required
                  value={newCompanyCode}
                  onChange={(e) => {
                    const val = e.target.value.toUpperCase();
                    setNewCompanyCode(val);
                    setCodeEditedManually(val.trim().length > 0);
                  }}
                  placeholder="SITTO-GRAN-ASUNCION"
                  className={`${INPUT_CLS} font-mono`}
                />
              </label>

              <label className="space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>Tipo societario PY</span>
                <select
                  value={newLegalEntityType}
                  onChange={(e) => {
                    const nextEntity = e.target.value as PyLegalEntityType;
                    setNewLegalEntityType(nextEntity);
                    if (!validateEntityTypeAndRegime(nextEntity, newTaxRegime).valid) {
                      setNewTaxRegime('IRE_GENERAL');
                    }
                  }}
                  className={INPUT_CLS}
                >
                  {(Object.keys(PY_LEGAL_ENTITY_LABELS) as PyLegalEntityType[]).map((code) => (
                    <option key={code} value={code}>
                      {PY_LEGAL_ENTITY_LABELS[code]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>Régimen tributario PY</span>
                <select
                  value={newTaxRegime}
                  onChange={(e) => {
                    const nextRegime = e.target.value as
                      | 'IRE_GENERAL'
                      | 'IRE_SIMPLE'
                      | 'IRE_RESIMPLE';
                    setNewTaxRegime(nextRegime);
                    if (!validateEntityTypeAndRegime(newLegalEntityType, nextRegime).valid) {
                      setNewLegalEntityType('UNIPERSONAL');
                    }
                  }}
                  className={INPUT_CLS}
                >
                  <option value="IRE_GENERAL">IRE General</option>
                  <option value="IRE_SIMPLE">IRE Simple (Unipersonal)</option>
                  <option value="IRE_RESIMPLE">IRE Resimple (Unipersonal)</option>
                </select>
              </label>

              <label className="sm:col-span-2 space-y-1.5 text-[12.5px] font-semibold text-[var(--studio-ink)]">
                <span>RUC paraguayo (opcional en borrador)</span>
                <input
                  type="text"
                  value={newTaxId}
                  onChange={(e) => setNewTaxId(e.target.value)}
                  placeholder="Ej. 80012345-7 (obligatorio al timbrar)"
                  className={`${INPUT_CLS} font-mono`}
                />
              </label>
            </div>

            <p className="text-[12px] text-[var(--studio-body)] leading-relaxed">
              En una sola transacción se crean la sociedad, sucursal <span className="font-mono">001</span>, configuración fiscal base (<span className="font-mono">PYG/USD</span>), cliente real <span className="font-mono">CF-0001</span> y tu membresía fundadora <strong>OWNER_ADMIN</strong> asociada a @{gateData?.account?.handle ?? sesionAuthActiva.username}. Luego realizarás tu primer ingreso en el Portal para definir tu Credencial ERP.
            </p>

            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] px-5 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7310] text-white text-[13px] font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Creando sociedad...' : 'Crear empresa'}</span>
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
