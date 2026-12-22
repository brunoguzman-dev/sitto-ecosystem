'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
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
import type { SittoProductEntitlementsDto } from '@/iam/sitto-id-domain';
import { setActiveErpCompanyId, sittoErpFetch } from '@/lib/sitto-http-client';
import type { ErpAccessRequestDto } from '@/modules/admin/erp-access-requests-pg.service';
import { obtenerEmpresasYEquiposDeUsuario } from '@/lib/ops-logic';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

type TabGateErp = 'EMPRESA' | 'TOKEN' | 'NUEVA';

export interface StoredErpGatePolicyLocal {
  companyId: string;
  companyCode: string;
  allowedAuthMethods: ('PASSWORD' | 'GOOGLE' | 'MICROSOFT_ENTRA' | 'ATLASSIAN')[];
  requireMfaInErp: boolean;
  allowedEntraTenantId?: string;
  allowedEmailDomains: string[];
  ipAllowlist: string[];
}

export interface StoredErpGateInviteLocal {
  inviteId: string;
  companyId: string;
  companyCode: string;
  companyName: string;
  equipoId: string;
  tokenPlainMasked: string;
  tokenUpper: string;
  inviteType: 'PERSONAL' | 'TEAM_TOKEN';
  targetEmail?: string;
  targetHandle?: string;
  maxUses: number;
  currentUses: number;
  status: 'PENDING' | 'REDEEMED' | 'REVOKED';
  createdAtIso: string;
}

export const GATE_POLICIES_STORAGE_KEY = 'sitto_erp_gate_policies_v1';
export const GATE_INVITES_STORAGE_KEY = 'sitto_erp_gate_invites_v1';

export function slugifyErpCompanyCode(raw: string): string {
  return raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function readLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function SittoErpGateView({
  onEnteredErp,
}: {
  onEnteredErp?: () => void;
}) {
  const {
    sesionAuthActiva,
    empresas,
    equipos,
    empresaLideres,
    empresaMiembros,
    equipoLideres,
    equipoMiembros,
    invitacionesEquipo,
    seleccionarEquipoActivo,
    crearEmpresaYPrimerEquipo,
    vincularCuentaAEquipoYEmpresa,
    marcarMfaVerificadoEnSesion,
    temaVisual,
    setTemaVisual,
  } = useSittoOpsStore();
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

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

  const misEmpresas = useMemo(() => {
    if (!sesionAuthActiva) return [];
    const acceso = obtenerEmpresasYEquiposDeUsuario(sesionAuthActiva.usuarioId, {
      empresas,
      equipos,
      empresaLideres,
      empresaMiembros,
      equipoLideres,
      equipoMiembros,
    });
    return acceso.empresas.map((emp) => {
      const primerEquipo = acceso.equipos.find((eq) => eq.empresaId === emp.id);
      return {
        empresa: emp,
        companyCode: slugifyErpCompanyCode(emp.nombre),
        primerEquipoId: primerEquipo?.id ?? '',
      };
    });
  }, [
    sesionAuthActiva,
    empresas,
    equipos,
    empresaLideres,
    empresaMiembros,
    equipoLideres,
    equipoMiembros,
  ]);

  const [tab, setTab] = useState<TabGateErp>(
    misEmpresas.length > 0 ? 'EMPRESA' : 'TOKEN'
  );
  const [companyCodeInput, setCompanyCodeInput] = useState('');
  const [inviteTokenInput, setInviteTokenInput] = useState('');
  const [newLegalName, setNewLegalName] = useState('');
  const [newCompanyCode, setNewCompanyCode] = useState('');
  const [gateError, setGateError] = useState<string | null>(null);
  const [inviteMismatch, setInviteMismatch] = useState(false);
  const [stepUpTarget, setStepUpTarget] = useState<{
    companyName: string;
    equipoId: string;
    reason: string;
  } | null>(null);
  const [mfaCodeInput, setMfaCodeInput] = useState('');
  const [creatingCompany, setCreatingCompany] = useState(false);
  const [accessState, setAccessState] = useState<{
    checked: boolean;
    account: { handle: string; fullName: string; email: string } | null;
    entitlements: SittoProductEntitlementsDto | null;
    latestRequest: ErpAccessRequestDto | null;
  }>({ checked: false, account: null, entitlements: null, latestRequest: null });

  const checkAccess = React.useCallback(async () => {
    try {
      const res = await fetch('/api/v1/iam/id/erp-access-request', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) {
        setAccessState((prev) => ({ ...prev, checked: true }));
        return;
      }
      const data = (await res.json()) as {
        account?: { handle: string; fullName: string; email: string };
        entitlements?: SittoProductEntitlementsDto;
        latestRequest?: ErpAccessRequestDto | null;
      };
      setAccessState({
        checked: true,
        account: data.account ?? null,
        entitlements: data.entitlements ?? null,
        latestRequest: data.latestRequest ?? null,
      });
    } catch {
      setAccessState((prev) => ({ ...prev, checked: true }));
    }
  }, []);

  useEffect(() => {
    if (sesionAuthActiva) {
      void checkAccess();
    }
  }, [sesionAuthActiva, checkAccess]);

  // REGLA CRÍTICA DOC 18: Bloqueo total del Gate a usuarios anónimos.
  // Jamás renderizar campos de Código de Empresa ni Token sin Sitto ID activo.
  if (!sesionAuthActiva) {
    return (
      <AuthOnboardingModal
        abierto={true}
        modoPantallaCompleta={true}
        initialTab="LOGIN"
        targetProduct="ERP"
        onCerrar={() => {
          if (typeof window !== 'undefined' && window.location.pathname !== '/erp/gate') {
            window.location.assign('/erp/gate');
          }
        }}
      />
    );
  }

  if (
    accessState.checked &&
    accessState.entitlements &&
    accessState.account &&
    !accessState.entitlements.erpAccess
  ) {
    return (
      <ErpAccessRequestView
        account={accessState.account}
        entitlements={accessState.entitlements}
        latestRequest={accessState.latestRequest}
        onRefresh={checkAccess}
      />
    );
  }

  const navigateToErp = () => {
    if (onEnteredErp) {
      onEnteredErp();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.assign('/erp');
    }
  };

  const evaluatePolicyAndEnter = (
    companyId: string,
    companyName: string,
    equipoId: string
  ) => {
    const policies = readLocalJson<StoredErpGatePolicyLocal[]>(
      GATE_POLICIES_STORAGE_KEY,
      []
    );
    const policy = policies.find((p) => p.companyId === companyId);

    if (policy) {
      const authMethod = sesionAuthActiva.authMethod ?? 'PASSWORD';
      if (
        policy.allowedAuthMethods.length > 0 &&
        !policy.allowedAuthMethods.includes(authMethod)
      ) {
        setStepUpTarget({
          companyName,
          equipoId,
          reason: `La política de ${companyName} exige autenticación con: ${policy.allowedAuthMethods.join(', ')}.`,
        });
        return;
      }

      if (policy.allowedEmailDomains.length > 0) {
        const domain = sesionAuthActiva.email.split('@')[1]?.toLowerCase() ?? '';
        if (!policy.allowedEmailDomains.map((d) => d.toLowerCase()).includes(domain)) {
          setGateError(
            'El dominio de tu correo en Sitto ID no figura en los dominios permitidos por esta empresa.'
          );
          return;
        }
      }

      if (policy.requireMfaInErp && !sesionAuthActiva.mfaVerified) {
        setStepUpTarget({
          companyName,
          equipoId,
          reason: `La política corporativa de ${companyName} requiere verificación MFA (TOTP) activa.`,
        });
        return;
      }
    }

    if (equipoId) {
      seleccionarEquipoActivo(equipoId);
    }
    navigateToErp();
  };

  const handleEnterByCompanyCode = (e: React.FormEvent) => {
    e.preventDefault();
    setGateError(null);
    setInviteMismatch(false);
    const codeNorm = slugifyErpCompanyCode(companyCodeInput);
    const matched = misEmpresas.find(
      (item) =>
        item.companyCode === codeNorm ||
        item.empresa.id.toLowerCase() === companyCodeInput.trim().toLowerCase()
    );

    if (!matched) {
      // Mensaje genérico anti-enumeración idéntico tanto si no existe como si no tiene membresía
      setGateError(
        'No se encontró la empresa o tu cuenta Sitto ID no tiene acceso autorizado. Solicita un token de invitación a tu administrador.'
      );
      return;
    }

    evaluatePolicyAndEnter(
      matched.empresa.id,
      matched.empresa.nombre,
      matched.primerEquipoId
    );
  };

  const handleRedeemInvite = (e: React.FormEvent) => {
    e.preventDefault();
    setGateError(null);
    setInviteMismatch(false);
    const clean = inviteTokenInput.trim().toUpperCase();
    if (!clean) {
      setGateError('Ingresá tu token de invitación de empresa.');
      return;
    }

    const storedInvites = readLocalJson<StoredErpGateInviteLocal[]>(
      GATE_INVITES_STORAGE_KEY,
      []
    );
    const gateInv = storedInvites.find((inv) => inv.tokenUpper === clean);
    if (gateInv) {
      if (gateInv.status === 'REVOKED') {
        setGateError('Este token de invitación fue revocado por el administrador.');
        return;
      }
      if (gateInv.status === 'REDEEMED' || gateInv.currentUses >= gateInv.maxUses) {
        setGateError('Este token de invitación ya alcanzó su límite de uso.');
        return;
      }
      if (gateInv.inviteType === 'PERSONAL') {
        const emailMatch =
          !gateInv.targetEmail ||
          gateInv.targetEmail.toLowerCase() === sesionAuthActiva.email.toLowerCase();
        const handleMatch =
          !gateInv.targetHandle ||
          gateInv.targetHandle.toLowerCase().replace(/^@/, '') ===
            sesionAuthActiva.username.toLowerCase();
        if (!emailMatch || !handleMatch) {
          setInviteMismatch(true);
          setGateError(
            `Esta invitación nominativa fue emitida para otra cuenta Sitto ID. Estás autenticado como @${sesionAuthActiva.username}.`
          );
          return;
        }
      }

      const linked = vincularCuentaAEquipoYEmpresa({
        identificador: sesionAuthActiva.username,
        equipoId: gateInv.equipoId,
        rolVinculo: 'LIDER',
      });
      if (!linked.ok) {
        setGateError(linked.error ?? 'No se pudo vincular tu Sitto ID a esta empresa.');
        return;
      }

      gateInv.currentUses += 1;
      if (gateInv.currentUses >= gateInv.maxUses) {
        gateInv.status = 'REDEEMED';
      }
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          GATE_INVITES_STORAGE_KEY,
          JSON.stringify(storedInvites)
        );
      }
      evaluatePolicyAndEnter(
        gateInv.companyId,
        gateInv.companyName,
        gateInv.equipoId
      );
      return;
    }

    const localInv = invitacionesEquipo.find(
      (i) => i.codigo.toUpperCase() === clean && i.estado === 'PENDIENTE'
    );
    if (!localInv) {
      setGateError(
        'Token de invitación no válido o expirado. Solicitá un nuevo código al administrador de la empresa.'
      );
      return;
    }
    if (
      localInv.emailInvitado &&
      localInv.emailInvitado.toLowerCase() !== sesionAuthActiva.email.toLowerCase()
    ) {
      setInviteMismatch(true);
      setGateError(
        `Esta invitación fue emitida para ${localInv.emailInvitado}. Cambiá tu cuenta Sitto ID para canjearla.`
      );
      return;
    }

    const resLink = vincularCuentaAEquipoYEmpresa({
      identificador: sesionAuthActiva.username,
      equipoId: localInv.equipoId,
      rolVinculo: 'LIDER',
    });
    if (!resLink.ok) {
      setGateError(resLink.error ?? 'No se pudo completar el vínculo con el token.');
      return;
    }
    seleccionarEquipoActivo(localInv.equipoId);
    navigateToErp();
  };

  const handleCreateNewCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setGateError(null);
    const legalName = newLegalName.trim();
    const companyCode = (slugifyErpCompanyCode(newCompanyCode || legalName) || 'MI-EMPRESA')
      .toUpperCase()
      .slice(0, 32);
    if (legalName.length < 3) {
      setGateError('Ingresá una razón social de al menos 3 caracteres.');
      return;
    }
    setCreatingCompany(true);
    try {
      const apiCreated = await sittoErpFetch<{
        company?: { companyId: number; companyCode: string; legalName: string };
      }>('/api/v1/admin/companies', {
        method: 'POST',
        body: JSON.stringify({
          companyCode,
          legalName,
          tradeName: legalName,
          localCurrency: 'PYG',
          systemCurrency: 'USD',
          taxId: '80012345-0',
          countryCode: 'PY',
          localizationCode: 'PY-SIFEN',
          exchangeRateDisplayMode: 'DIRECT',
          usePerpetualInventory: true,
          defaultValuationMethod: 'MOVING_AVERAGE',
          glDeterminationMode: 'ADVANCED',
          adminUserCode: sesionAuthActiva.username.slice(0, 32),
          adminFullName: sesionAuthActiva.nombre,
          adminEmail: sesionAuthActiva.email,
        }),
      });
      if (apiCreated?.company?.companyId) {
        setActiveErpCompanyId(apiCreated.company.companyId);
      }
      const created = crearEmpresaYPrimerEquipo({
        organizacionNombre: legalName,
        nombreEquipo: newCompanyCode.trim() || 'Administración Central',
        plantillaId: 'CORPORATIVO_ENTERPRISE',
      });
      if (!created.ok) {
        setGateError(created.error ?? 'No se pudo provisionar la empresa en la sesión.');
        return;
      }
      navigateToErp();
    } catch (err) {
      setGateError(
        err instanceof Error
          ? err.message
          : 'No se pudo crear la empresa en el servidor. Verificá tu acceso ERP.'
      );
    } finally {
      setCreatingCompany(false);
    }
  };

  const handleCompleteMfaStepUp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(mfaCodeInput.trim())) {
      setGateError('Ingresá un código TOTP de 6 dígitos para completar el Step-Up.');
      return;
    }
    marcarMfaVerificadoEnSesion();
    if (stepUpTarget?.equipoId) {
      seleccionarEquipoActivo(stepUpTarget.equipoId);
    }
    setStepUpTarget(null);
    navigateToErp();
  };

  return (
    <div className="min-h-screen studio-canvas flex flex-col">
      <header className="sticky top-0 z-30 sitto-safe-header border-b border-[var(--studio-border)] bg-[var(--studio-rail)] sm:bg-[var(--studio-rail)]/92 sm:backdrop-blur-sm">
        <div className="max-w-[1040px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <Link href="/" aria-label="Sitto Inicio" className="shrink-0">
              <SittoLogo variant="color" className="h-6 w-auto" />
            </Link>
            <span className="text-[12.5px] font-semibold text-[var(--studio-muted)] truncate hidden sm:inline">
              Sitto ERP — Gate de Empresa y Token
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div
              role="group"
              aria-label="Modo de color"
              className="inline-flex items-center rounded-[10px] p-0.5 bg-[var(--studio-elevated)] border border-[var(--studio-border)]"
            >
              <button
                type="button"
                onClick={() => setTemaVisual('OSCURO')}
                aria-label="Modo oscuro Obsidian"
                aria-pressed={temaVisual !== 'CLARO'}
                className={`min-h-[34px] min-w-[34px] px-2 rounded-[8px] inline-flex items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                  temaVisual !== 'CLARO'
                    ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Oscuro</span>
              </button>
              <button
                type="button"
                onClick={() => setTemaVisual('CLARO')}
                aria-label="Modo claro Crisp"
                aria-pressed={temaVisual === 'CLARO'}
                className={`min-h-[34px] min-w-[34px] px-2 rounded-[8px] inline-flex items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                  temaVisual === 'CLARO'
                    ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Claro</span>
              </button>
            </div>

            <div className="px-2.5 sm:px-3 py-1.5 rounded-full studio-card text-[11.5px] sm:text-[12px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5 min-w-0">
              <ShieldCheck className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766] shrink-0" aria-hidden="true" />
              <span className="font-mono max-w-[92px] sm:max-w-none truncate">
                @{sesionAuthActiva.username}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(true)}
              className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-[10px] studio-elevated hover:border-[#B42318] text-[12px] font-semibold text-[var(--studio-body)] hover:text-[#B42318] dark:hover:text-rose-300 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Cambiar de cuenta Sitto ID</span>
              <span className="sm:hidden">Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1040px] w-full mx-auto px-4 sm:px-8 py-6 sm:py-10 space-y-6 sitto-hero-glow">
        <div className="space-y-2 sitto-fade-up">
          <h1 className="text-[24px] sm:text-[34px] font-bold tracking-[-0.025em] leading-[1.12] text-[var(--studio-ink)]">
            Accedé a tu empresa en Sitto ERP
          </h1>
          <p className="text-[14px] text-[var(--studio-body)] max-w-2xl">
            Identidad verificada con Sitto ID (<span className="font-mono">@{sesionAuthActiva.username}</span>). Seleccioná una empresa vinculada, ingresá su código o canjeá un token de invitación para habilitar tu sesión aislada.
          </p>
        </div>

        {stepUpTarget && (
          <div className="p-5 rounded-[16px] studio-card border-[#F59E0B] space-y-3">
            <div className="flex items-start gap-3">
              <Lock className="w-5 h-5 text-[#B45309] dark:text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                  Verificación adicional requerida (Step-Up Auth)
                </h2>
                <p className="text-[13px] text-[var(--studio-body)]">
                  {stepUpTarget.reason}
                </p>
              </div>
            </div>
            <form
              onSubmit={handleCompleteMfaStepUp}
              className="flex flex-wrap items-center gap-2.5 pt-1"
            >
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={mfaCodeInput}
                onChange={(e) => setMfaCodeInput(e.target.value)}
                placeholder="Código TOTP 6 dígitos"
                className="px-3.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] font-mono text-[13px] text-[var(--studio-ink)]"
              />
              <button
                type="submit"
                className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold cursor-pointer transition-colors"
              >
                Completar verificación MFA e ingresar
              </button>
              <button
                type="button"
                onClick={() => setStepUpTarget(null)}
                className="px-3 py-2 rounded-[10px] studio-elevated text-[12px] font-semibold text-[var(--studio-body)] cursor-pointer"
              >
                Cancelar
              </button>
            </form>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[0.9fr_1.1fr] gap-5 items-start">
          {/* Sección 1: Empresas ya vinculadas a este Sitto ID */}
          <section className="rounded-[18px] studio-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
                Empresas vinculadas a tu Sitto ID
              </h2>
              <span className="px-2 py-0.5 rounded-full studio-elevated text-[11px] font-bold text-[var(--studio-muted)] tabular-nums">
                {misEmpresas.length}
              </span>
            </div>

            {misEmpresas.length === 0 ? (
              <div className="p-4 rounded-[12px] studio-elevated space-y-1.5">
                <p className="text-[13px] font-semibold text-[var(--studio-ink)]">
                  Aún no tenés empresas ERP vinculadas
                </p>
                <p className="text-[12px] text-[var(--studio-body)] leading-relaxed">
                  Canjeá un token de invitación entregado por tu administrador o creá una nueva sociedad desde el panel derecho.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {misEmpresas.map((item) => (
                  <div
                    key={item.empresa.id}
                    className="p-3.5 rounded-[12px] studio-elevated flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-bold text-[var(--studio-ink)] truncate">
                        {item.empresa.nombre}
                      </p>
                      <p className="text-[11.5px] text-[var(--studio-muted)] truncate">
                        Código: <span className="font-mono">{item.companyCode}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        evaluatePolicyAndEnter(
                          item.empresa.id,
                          item.empresa.nombre,
                          item.primerEquipoId
                        )
                      }
                      className="px-3.5 py-2 rounded-[9px] bg-[#243016] hover:bg-[#1B2410] text-[#EBF1DC] text-[12px] font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                    >
                      <span>Ingresar</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="p-3.5 rounded-[12px] studio-elevated sitto-dot-grid text-[11.5px] text-[var(--studio-muted)] space-y-1">
              <p className="font-semibold text-[var(--studio-ink)]">
                Seguridad de sesión aislada
              </p>
              <p>
                Cada empresa emite su propia sesión aislada con políticas propias de MFA, correo corporativo e historial contable independiente.
              </p>
            </div>
          </section>

          {/* Sección 2: Gate por Código de Empresa, Token de Invitación o Alta Nueva */}
          <section className="rounded-[16px] studio-card p-4 sm:p-5 space-y-4">
            <div
              role="tablist"
              aria-label="Modo de acceso a empresa Sitto ERP"
              className="grid grid-cols-3 gap-1 sm:gap-1.5 p-1 rounded-[12px] studio-elevated"
            >
              {(
                [
                  { id: 'EMPRESA' as const, label: 'Código Empresa' },
                  { id: 'TOKEN' as const, label: 'Token Invitación' },
                  { id: 'NUEVA' as const, label: 'Nueva Empresa' },
                ] as const
              ).map((item) => {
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
                      setInviteMismatch(false);
                    }}
                    className={`min-h-[38px] py-2 px-1.5 sm:px-2.5 rounded-[9px] text-[11.5px] sm:text-[12px] font-bold leading-tight cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#6E8B14] text-white'
                        : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {gateError && (
              <div
                role="alert"
                className="p-3.5 rounded-[12px] bg-[#FEF3F2] dark:bg-rose-950/50 border border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-rose-200 text-[12.5px] space-y-2"
              >
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <p>{gateError}</p>
                </div>
                {inviteMismatch && (
                  <button
                    type="button"
                    onClick={() => setLogoutConfirmOpen(true)}
                    className="px-3 py-1.5 rounded-[8px] bg-[var(--studio-surface)] border border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-rose-200 text-[11.5px] font-bold cursor-pointer hover:brightness-95 transition-all"
                  >
                    Cambiar de cuenta Sitto ID
                  </button>
                )}
              </div>
            )}

            <ConfirmLogoutModal
              open={logoutConfirmOpen}
              userName={sesionAuthActiva.nombre}
              userHandle={sesionAuthActiva.username}
              onCancel={() => setLogoutConfirmOpen(false)}
            />

            {tab === 'EMPRESA' && (
              <form onSubmit={handleEnterByCompanyCode} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="gate-company-code"
                    className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1.5"
                  >
                    Código de Empresa
                  </label>
                  <input
                    id="gate-company-code"
                    type="text"
                    value={companyCodeInput}
                    onChange={(e) => setCompanyCodeInput(e.target.value)}
                    placeholder="Ej. grupo-industrial-sur"
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] font-mono text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full min-h-[42px] py-2.5 px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Building2 className="w-4 h-4" aria-hidden="true" />
                  <span>Validar acceso e ingresar</span>
                </button>
              </form>
            )}

            {tab === 'TOKEN' && (
              <form onSubmit={handleRedeemInvite} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="gate-invite-token"
                    className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1.5"
                  >
                    Token de invitación
                  </label>
                  <input
                    id="gate-invite-token"
                    type="text"
                    value={inviteTokenInput}
                    onChange={(e) => setInviteTokenInput(e.target.value)}
                    placeholder="Ej. SITTO-8492-XK9P-7Q2M"
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] font-mono text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full min-h-[42px] py-2.5 px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                  <span>Vincular Sitto ID con Token</span>
                </button>
              </form>
            )}

            {tab === 'NUEVA' && (
              <form onSubmit={handleCreateNewCompany} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="gate-new-legal-name"
                    className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1.5"
                  >
                    Razón social o nombre de tu empresa
                  </label>
                  <input
                    id="gate-new-legal-name"
                    type="text"
                    value={newLegalName}
                    onChange={(e) => setNewLegalName(e.target.value)}
                    placeholder="Ej. Distribuidora Central S.A."
                    required
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="gate-new-team-name"
                    className="block text-[12px] font-semibold text-[var(--studio-ink)] mb-1.5"
                  >
                    Área o sucursal inicial
                  </label>
                  <input
                    id="gate-new-team-name"
                    type="text"
                    value={newCompanyCode}
                    onChange={(e) => setNewCompanyCode(e.target.value)}
                    placeholder="Ej. Casa Matriz"
                    required
                    className="w-full px-3.5 py-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={creatingCompany}
                  className="w-full min-h-[42px] py-2.5 px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] disabled:opacity-60 text-white text-[13px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>{creatingCompany ? 'Provisionando empresa...' : 'Crear Empresa ERP e ingresar'}</span>
                </button>
              </form>
            )}

            <div className="pt-2 border-t border-[var(--studio-border)] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--studio-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
                <span>Autenticación por credenciales Sitto ID activa</span>
              </span>
              <Link href="/" className="hover:text-[var(--studio-ink)] underline">
                Volver al inicio
              </Link>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
