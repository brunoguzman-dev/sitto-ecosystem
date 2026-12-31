'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Box,
  Boxes,
  Check,
  ChevronDown,
  Circle,
  ImagePlus,
  Layers,
  Lock,
  Monitor,
  Moon,
  PenTool,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { SittoBotDefenseField, useSittoBotDefense } from '@/components/common/SittoBotDefenseField';
import { ConfirmLogoutModal } from '@/components/common/ConfirmLogoutModal';
import { SittoProfileGlassBanner } from '@/components/common/SittoProfileGlassBanner';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import {
  buscarCuentaRegistradaPorIdentificador,
  calcularInicialesNombre,
  normalizarUsernameSitto,
  type IdPlantillaEquipo,
  type MiembroPorIdentificadorInput,
} from '@/lib/ops-logic';
import { ORDEN_ZONAS, ZONAS } from '@/data/sitto-catalog';
import type {
  DiaSemana,
  ModalidadUbicacion,
  RolOperativo,
} from '@/types/sitto-ops';
import { SittoIcon } from '@/components/brand/SittoIcon';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { compressAvatarToDataUrl } from '@/lib/client-media-compress';
import {
  SITTO_CITIES_PY,
  SITTO_COMPANY_SECTORS,
  SITTO_COMPANY_TEAM_SIZES,
  type SittoAccountProfiling,
  type SittoAccountSegment,
} from '@/iam/sitto-id-domain';

interface AuthOnboardingModalProps {
  abierto: boolean;
  modoPantallaCompleta?: boolean;
  onCerrar?: () => void;
  initialTab?: 'LOGIN' | 'REGISTRO' | 'CUENTA';
  initialInviteCode?: string;
  initialPlantillaId?: IdPlantillaEquipo;
  initialRol?: RolOperativo;
  initialPilotoRef?: string;
  initialOAuthError?: string | null;
  googleRedirectNext?: string;
  targetProduct?: 'HOME' | 'ERP' | 'WORKSPACES';
}

type ModoOnboarding = 'INVITACION' | 'CREAR_ESPACIO' | 'CUENTA_SOLA';

const DIAS_LABORALES: DiaSemana[] = ['LUN', 'MAR', 'MIE', 'JUE', 'VIE'];

const ETIQUETA_ROL: Record<RolOperativo, string> = {
  LIDER_EQUIPO: 'Líder de Equipo',
  COLABORADOR: 'Colaborador',
  ADMIN_CORP: 'Administrador Corp.',
};

const AVATAR_ACCENTS = [
  '#6E8B14',
  '#B45309',
  '#1D4ED8',
  '#7C3AED',
  '#0F766E',
  '#334155',
] as const;

const WORKSPACE_ACCENTS = [
  '#6E8B14',
  '#143D2E',
  '#0EA5E9',
  '#D97706',
  '#7C3AED',
  '#E11D48',
] as const;

const EMAIL_SIMPLE_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const ONBOARDING_ROLE_OPTIONS = [
  { id: 'Product Manager', label: 'Product Manager', icon: Box },
  { id: 'Engineering Manager', label: 'Engineering Manager', icon: Layers },
  { id: 'Diseñador', label: 'Diseñador', icon: PenTool },
  { id: 'Desarrollador', label: 'Desarrollador', icon: Monitor },
  { id: 'Fundador / Dirección', label: 'Fundador / Dirección', icon: Rocket },
  { id: 'Operaciones / Administración', label: 'Operaciones / Administración', icon: RefreshCw },
  { id: 'Otro', label: 'Otro', icon: Boxes },
] as const;

const INPUT_CLASS =
  'w-full px-3.5 py-2.5 rounded-[11px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus:border-[#6E8B14] focus:ring-2 focus:ring-[#6E8B14]/15 transition-colors';

const SELECT_CLASS =
  'w-full appearance-none pl-3.5 pr-9 py-2.5 rounded-[11px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] font-medium text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14] focus:ring-2 focus:ring-[#6E8B14]/15 cursor-pointer transition-colors';

function SelectChevron() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className="w-4 h-4 text-stone-500 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
    >
      <path
        d="M5.5 7.5L10 12L14.5 7.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function EyeToggleIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className="w-4 h-4"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 3l18 18" />
      <path d="M10.58 10.58a2 2 0 002.83 2.83" />
      <path d="M9.88 5.09A9.77 9.77 0 0112 4.88c5.05 0 9.27 3.11 10.5 7.12a10.48 10.48 0 01-2.61 4.19" />
      <path d="M6.61 6.61A10.52 10.52 0 001.5 12c1.23 4.01 5.45 7.12 10.5 7.12 1.79 0 3.48-.44 4.94-1.22" />
    </svg>
  ) : (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className="w-4 h-4"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M1.5 12C2.73 7.99 6.95 4.88 12 4.88c5.05 0 9.27 3.11 10.5 7.12-1.23 4.01-5.45 7.12-10.5 7.12-5.05 0-9.27-3.11-10.5-7.12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function AuthOnboardingModal({
  abierto,
  modoPantallaCompleta = false,
  onCerrar,
  initialTab,
  initialInviteCode = '',
  initialPlantillaId,
  initialRol,
  initialPilotoRef,
  initialOAuthError,
  googleRedirectNext = '/overview',
  targetProduct = 'HOME',
}: AuthOnboardingModalProps) {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const temaVisual = useSittoOpsStore((s) => s.temaVisual);
  const setTemaVisual = useSittoOpsStore((s) => s.setTemaVisual);
  const esOscuro = temaVisual === 'OSCURO';
  const cuentasRegistradas = useSittoOpsStore((s) => s.cuentasRegistradas);
  const invitacionesEquipo = useSittoOpsStore((s) => s.invitacionesEquipo);
  const equipos = useSittoOpsStore((s) => s.equipos);
  const empresas = useSittoOpsStore((s) => s.empresas);
  const politicaModalidad = useSittoOpsStore((s) => s.politicaModalidad);
  const iniciarSesionAuth = useSittoOpsStore((s) => s.iniciarSesionAuth);
  const hidratarSesionDesdeServidor = useSittoOpsStore(
    (s) => s.hidratarSesionDesdeServidor
  );
  const registrarCuentaPersonal = useSittoOpsStore(
    (s) => s.registrarCuentaPersonal
  );
  const registrarCuentaYEquipo = useSittoOpsStore(
    (s) => s.registrarCuentaYEquipo
  );
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const tabPorDefecto =
    initialTab ?? (sesionAuthActiva ? 'CUENTA' : 'LOGIN');
  const [tab, setTab] = useState<'LOGIN' | 'REGISTRO' | 'CUENTA'>(tabPorDefecto);
  const loginBot = useSittoBotDefense('LOGIN', abierto && tab === 'LOGIN');
  const regBot = useSittoBotDefense('REGISTER', abierto && tab === 'REGISTRO');

  // Estado Login
  const [loginIdentificador, setLoginIdentificador] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginTouched, setLoginTouched] = useState<{
    ident: boolean;
    password: boolean;
  }>({ ident: false, password: false });
  const [mostrarLoginPass, setMostrarLoginPass] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState<{
    challengeToken: string;
    handle: string;
    fullName: string;
  } | null>(null);
  const [mfaCodeInput, setMfaCodeInput] = useState('');
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState<'REQUEST' | 'CONFIRM'>('REQUEST');
  const [recoveryIdentifier, setRecoveryIdentifier] = useState('');
  const [recoveryToken, setRecoveryToken] = useState('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);

  // Estado Registro Secuencial estilo Plane (4 pasos)
  // Paso 1: Tu perfil + credenciales Sitto ID
  // Paso 2: Tu rol operativo (opcional / omitible)
  // Paso 3: Tu espacio (Personal FREE Workspaces / Crear organización / Código invitación)
  // Paso 4: Sumar integrantes iniciales (opcional, solo al crear espacio)
  const [pasoWizard, setPasoWizard] = useState<1 | 2 | 3 | 4>(1);
  const [regNombre, setRegNombre] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [usernameEditadoManual, setUsernameEditadoManual] = useState(false);
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [mostrarRegPass, setMostrarRegPass] = useState(false);
  const [mostrarAvatarOpcional, setMostrarAvatarOpcional] = useState(false);
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regAvatarAccent, setRegAvatarAccent] = useState<string>('#6E8B14');
  const [regAvatarUrl, setRegAvatarUrl] = useState<string>('');
  const [regDisplayTitle, setRegDisplayTitle] = useState<string>('');
  const [regMarketingConsent, setRegMarketingConsent] = useState(false);
  const [regWsBrandColor, setRegWsBrandColor] = useState<string>('#6E8B14');
  const [regTouched, setRegTouched] = useState<{
    nombre: boolean;
    username: boolean;
    email: boolean;
    password: boolean;
  }>({ nombre: false, username: false, email: false, password: false });
  const [handleCheckState, setHandleCheckState] = useState<{
    status: 'IDLE' | 'CHECKING' | 'AVAILABLE' | 'TAKEN' | 'INVALID';
    reason?: string;
  }>({ status: 'IDLE' });

  const modoInicialPorProps: ModoOnboarding = initialInviteCode
    ? 'INVITACION'
    : initialRol === 'COLABORADOR'
      ? 'CUENTA_SOLA'
      : 'CUENTA_SOLA';

  const [modoOnboarding, setModoOnboarding] =
    useState<ModoOnboarding>(modoInicialPorProps);
  const [regRolCreador, setRegRolCreador] = useState<'LIDER_EQUIPO' | 'ADMIN_CORP'>(
    initialRol === 'ADMIN_CORP' ? 'ADMIN_CORP' : 'LIDER_EQUIPO'
  );
  const [regCodigoInvitacion, setRegCodigoInvitacion] = useState(initialInviteCode);
  const [regEspecialidad, setRegEspecialidad] = useState('');
  const [regSegment, setRegSegment] = useState<'COMPANY' | 'INDIVIDUAL'>('COMPANY');
  const [regCompanyName, setRegCompanyName] = useState('');
  const [regIndustry, setRegIndustry] = useState<string>(SITTO_COMPANY_SECTORS[0]);
  const [regTeamSize, setRegTeamSize] = useState<string>(SITTO_COMPANY_TEAM_SIZES[0]);
  const [regCity, setRegCity] = useState<string>(SITTO_CITIES_PY[0]);
  const [regPrimaryGoal, setRegPrimaryGoal] = useState('Organizar equipo en Workspace');
  const [regZonaPreferida, setRegZonaPreferida] =
    useState<ModalidadUbicacion>('OFICINA_PROPIA');

  // Configuración del nuevo espacio (Paso 2 - Crear espacio)
  const plantillaId: IdPlantillaEquipo = initialPlantillaId ?? 'STARTUP_TECH';
  const [organizacionNombre, setOrganizacionNombre] = useState('');
  const [nombreEquipo, setNombreEquipo] = useState('');
  const [mostrarAjustesAvanzados, setMostrarAjustesAvanzados] = useState(false);
  const [horarioPersonalizado, setHorarioPersonalizado] = useState('09:30 a 16:30');
  const [diasMinimosPresenciales, setDiasMinimosPresenciales] = useState(3);
  const [presupuestoSugerido, setPresupuestoSugerido] = useState(500_000);
  const [matrizCustom, setMatrizCustom] = useState<Record<DiaSemana, ModalidadUbicacion>>({
    LUN: 'HOME',
    MAR: 'COWORKING',
    MIE: 'COWORKING',
    JUE: 'CAFETERIA',
    VIE: 'HOME',
  });

  // Paso 3: Integrantes a vincular por @usuario / correo (opcional)
  const [miembrosDraft, setMiembrosDraft] = useState<
    (MiembroPorIdentificadorInput & {
      idUsuario: string;
      nombre: string;
      username: string;
      email: string;
      especialidad: string;
      rol: RolOperativo;
    })[]
  >([]);
  const [busquedaIdentificador, setBusquedaIdentificador] = useState('');
  const [mZona, setMZona] = useState<ModalidadUbicacion>('COWORKING');
  const [mHorario, setMHorario] = useState('09:30 a 16:30');
  const [regError, setRegError] = useState<string | null>(null);

  useEffect(() => {
    if (initialOAuthError) {
      setLoginError(initialOAuthError);
    }
  }, [initialOAuthError]);

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (initialInviteCode) {
      setTab('REGISTRO');
      setModoOnboarding('INVITACION');
      setRegCodigoInvitacion(initialInviteCode);
    }
  }, [initialInviteCode]);

  useEffect(() => {
    if (initialRol && !initialInviteCode) {
      if (initialRol === 'COLABORADOR') {
        setModoOnboarding('CUENTA_SOLA');
      } else {
        setModoOnboarding('CREAR_ESPACIO');
        setRegRolCreador(initialRol === 'ADMIN_CORP' ? 'ADMIN_CORP' : 'LIDER_EQUIPO');
      }
    }
  }, [initialRol, initialInviteCode]);

  useEffect(() => {
    if (!sesionAuthActiva && tab === 'CUENTA') {
      setTab(initialTab && initialTab !== 'CUENTA' ? initialTab : 'LOGIN');
    }
  }, [sesionAuthActiva, tab, initialTab]);

  const usernameNormalizadoPreview = useMemo(
    () => normalizarUsernameSitto(regUsername),
    [regUsername]
  );

  const usernameDuplicado = useMemo(() => {
    if (!usernameNormalizadoPreview || usernameNormalizadoPreview.length < 3) {
      return false;
    }
    return cuentasRegistradas.some(
      (c) => c.username.toLowerCase() === usernameNormalizadoPreview.toLowerCase()
    );
  }, [cuentasRegistradas, usernameNormalizadoPreview]);

  const emailDuplicado = useMemo(() => {
    const emailLimpio = regEmail.trim().toLowerCase();
    if (!emailLimpio.includes('@')) return false;
    return cuentasRegistradas.some((c) => c.email.toLowerCase() === emailLimpio);
  }, [cuentasRegistradas, regEmail]);

  const invitacionDetectada = useMemo(() => {
    const code = regCodigoInvitacion.trim().toUpperCase();
    if (!code) return null;
    const inv = invitacionesEquipo.find(
      (i) => i.codigo.toUpperCase() === code && i.estado === 'PENDIENTE'
    );
    if (!inv) return null;
    const eq = equipos.find((e) => e.id === inv.equipoId);
    const emp = eq ? empresas.find((em) => em.id === eq.empresaId) : undefined;
    return {
      invitacion: inv,
      equipoNombre: eq?.nombre || politicaModalidad.nombreEquipo || 'Equipo Sitto',
      empresaNombre:
        emp?.nombre || politicaModalidad.organizacionNombre || 'Organización Sitto',
    };
  }, [equipos, empresas, invitacionesEquipo, politicaModalidad, regCodigoInvitacion]);

  const cuentaCoincidentePaso3 = useMemo(() => {
    if (!busquedaIdentificador.trim()) return undefined;
    return buscarCuentaRegistradaPorIdentificador(
      busquedaIdentificador,
      cuentasRegistradas
    );
  }, [busquedaIdentificador, cuentasRegistradas]);

  // Validación en vivo contra PostgreSQL de disponibilidad de @handle (debounced 350ms)
  useEffect(() => {
    if (!abierto || tab !== 'REGISTRO' || pasoWizard !== 1) return;
    const raw = regUsername.trim();
    const normalized = usernameNormalizadoPreview;

    if (!raw && !regNombre.trim()) {
      setHandleCheckState({ status: 'IDLE' });
      return;
    }
    if (normalized.length < 3) {
      setHandleCheckState({
        status: 'INVALID',
        reason: 'Mínimo 3 caracteres alfanuméricos o puntos.',
      });
      return;
    }
    if (usernameDuplicado) {
      setHandleCheckState({
        status: 'TAKEN',
        reason: `@${normalized} ya está en uso.`,
      });
      return;
    }

    const controller = new AbortController();
    setHandleCheckState({ status: 'CHECKING' });
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/v1/iam/check-handle?handle=${encodeURIComponent(normalized)}`,
          { signal: controller.signal, cache: 'no-store' }
        );
        if (!res.ok) {
          setHandleCheckState({ status: 'AVAILABLE' });
          return;
        }
        const data = (await res.json()) as {
          available?: boolean;
          reason?: string;
        };
        if (data.available === false) {
          setHandleCheckState({
            status: 'TAKEN',
            reason: data.reason ?? `@${normalized} no está disponible.`,
          });
        } else {
          setHandleCheckState({ status: 'AVAILABLE' });
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setHandleCheckState({ status: 'AVAILABLE' });
        }
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    abierto,
    tab,
    pasoWizard,
    regUsername,
    regNombre,
    usernameNormalizadoPreview,
    usernameDuplicado,
  ]);

  const regEmailValid = EMAIL_SIMPLE_RE.test(regEmail.trim());
  const regPwdChecks = useMemo(
    () => ({
      minLen: regPassword.length >= 10,
      mixedCase: /[a-z]/.test(regPassword) && /[A-Z]/.test(regPassword),
      numOrSym: /[\d\W_]/.test(regPassword),
    }),
    [regPassword]
  );
  const regPwdStrength =
    (regPwdChecks.minLen ? 2 : regPassword.length >= 6 ? 1 : 0) +
    (regPwdChecks.mixedCase ? 1 : 0) +
    (regPwdChecks.numOrSym ? 1 : 0);

  const loginIdentClean = loginIdentificador.trim().replace(/^@+/, '');
  const loginIdentValid =
    loginIdentClean.includes('@')
      ? EMAIL_SIMPLE_RE.test(loginIdentClean)
      : loginIdentClean.length >= 3;

  const marcarOnboardingCompletado = () => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('sitto_ws_first_tour_pending', '1');
      } catch {
        // ignore storage errors
      }
    }
    emitSittoToast({
      nivel: 'success',
      titulo: '¡Bienvenido a Sitto!',
      mensaje: 'Tu cuenta Sitto ID está lista.',
    });
  };

  if (!abierto) return null;

  const handleCambioNombre = (valor: string) => {
    setRegNombre(valor);
    if (!usernameEditadoManual) {
      const sugerido = normalizarUsernameSitto(valor.trim().replace(/\s+/g, '.'));
      setRegUsername(sugerido);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginSubmitting(true);
    try {
      await loginBot.ensureToken();
      const response = await fetch('/api/v1/iam/db-login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: loginIdentificador,
          password: loginPassword,
          ...loginBot.buildPayload(),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        code?: string;
        challenge?: { token: string; requireInteractive: boolean; prompt?: string };
        mfaRequired?: boolean;
        challengeToken?: string;
        accountHint?: { handle?: string; fullName?: string };
        account?: Parameters<typeof hidratarSesionDesdeServidor>[0]['account'];
        companies?: Parameters<typeof hidratarSesionDesdeServidor>[0]['companies'];
        teammates?: Parameters<typeof hidratarSesionDesdeServidor>[0]['teammates'];
      };

      if (response.ok && data.ok && data.mfaRequired && data.challengeToken) {
        setMfaChallenge({
          challengeToken: data.challengeToken,
          handle: data.accountHint?.handle ?? '',
          fullName: data.accountHint?.fullName ?? '',
        });
        setMfaCodeInput('');
        return;
      }

      if (response.ok && data.ok && data.account) {
        hidratarSesionDesdeServidor({
          account: data.account,
          companies: data.companies ?? [],
          teammates: data.teammates ?? [],
        });
        emitSittoToast({ nivel: 'success', titulo: 'Sesión iniciada' });
        onCerrar?.();
        return;
      }

      if (data.code === 'BOT_CHALLENGE_REQUIRED' && data.challenge) {
        loginBot.applyServerChallenge(data.challenge);
        setLoginError(data.error ?? 'Completá la verificación de seguridad.');
        return;
      }

      // Nunca omitir bloqueos de seguridad, estado de cuenta o rate limiting con fallback local
      if (
        response.status === 423 ||
        response.status === 429 ||
        data.code === 'BOT_UNAVAILABLE' ||
        (response.status === 403 &&
          data.code &&
          data.code.startsWith('IAM_ACCOUNT_'))
      ) {
        setLoginError(data.error ?? 'Acceso bloqueado temporalmente por seguridad.');
        return;
      }

      const localRes = iniciarSesionAuth(loginIdentificador, loginPassword);
      if (localRes.ok) {
        onCerrar?.();
        return;
      }

      setLoginError(
        data.error ??
          localRes.error ??
          'Credenciales inválidas. Verificá tu usuario/correo y contraseña.'
      );
    } catch {
      const localRes = iniciarSesionAuth(loginIdentificador, loginPassword);
      if (localRes.ok) {
        onCerrar?.();
        return;
      }
      setLoginError(
        localRes.error ??
          'No se pudo validar las credenciales con el servidor. Verificá tu conexión.'
      );
    } finally {
      setLoginSubmitting(false);
      loginBot.afterSubmit();
    }
  };

  const handleMfaLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaChallenge) return;
    setLoginError(null);
    setLoginSubmitting(true);
    try {
      const response = await fetch('/api/v1/iam/id/mfa-login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken: mfaChallenge.challengeToken,
          code: mfaCodeInput,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        account?: Parameters<typeof hidratarSesionDesdeServidor>[0]['account'];
        companies?: Parameters<typeof hidratarSesionDesdeServidor>[0]['companies'];
        teammates?: Parameters<typeof hidratarSesionDesdeServidor>[0]['teammates'];
      };
      if (response.ok && data.ok && data.account) {
        hidratarSesionDesdeServidor({
          account: data.account,
          companies: data.companies ?? [],
          teammates: data.teammates ?? [],
        });
        setMfaChallenge(null);
        emitSittoToast({ nivel: 'success', titulo: 'Sesión verificada' });
        onCerrar?.();
        return;
      }
      setLoginError(data.error ?? 'Código MFA inválido.');
    } catch {
      setLoginError('No se pudo verificar el segundo factor en este momento.');
    } finally {
      setLoginSubmitting(false);
    }
  };

  const handleRequestPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setRecoveryNotice(null);
    setRecoveryBusy(true);
    try {
      const res = await fetch('/api/v1/iam/id/recovery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'request-password-reset',
          identifier: recoveryIdentifier,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
        devRecoveryToken?: string;
      };
      if (!res.ok || !data.ok) {
        setLoginError(data.error ?? 'No se pudo iniciar la recuperación.');
        return;
      }
      if (data.devRecoveryToken) {
        setRecoveryToken(data.devRecoveryToken);
      }
      setRecoveryNotice(
        data.message ??
          'Token de recuperación generado. Ingresalo junto a tu nueva contraseña.'
      );
      setRecoveryStep('CONFIRM');
    } catch {
      setLoginError('Error de red al solicitar recuperación.');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleConfirmPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setRecoveryNotice(null);
    setRecoveryBusy(true);
    try {
      const res = await fetch('/api/v1/iam/id/recovery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'confirm-password-reset',
          token: recoveryToken,
          newPassword: recoveryNewPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        unlockedAccount?: boolean;
      };
      if (!res.ok || !data.ok) {
        setLoginError(data.error ?? 'No se pudo restablecer la contraseña.');
        return;
      }
      setRecoveryOpen(false);
      setRecoveryStep('REQUEST');
      setRecoveryNewPassword('');
      setRecoveryToken('');
      setRecoveryNotice(
        data.unlockedAccount
          ? 'Contraseña restablecida y cuenta desbloqueada. Ya podés iniciar sesión.'
          : 'Contraseña restablecida. Ya podés iniciar sesión con tu nueva clave.'
      );
    } catch {
      setLoginError('Error de red al confirmar recuperación.');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compactDataUrl = await compressAvatarToDataUrl(file);
      setRegAvatarUrl(compactDataUrl);
      setRegError(null);
    } catch (err) {
      setRegError(
        err instanceof Error
          ? err.message
          : 'No se pudo procesar la imagen seleccionada (máx. 12 MB).'
      );
    }
  };

  const handlePaso1Continuar = (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    setRegTouched({ nombre: true, username: true, email: true, password: true });
    if (regNombre.trim().length < 2) {
      setRegError('Ingresá tu nombre y apellido completos.');
      return;
    }
    if (!usernameNormalizadoPreview || usernameNormalizadoPreview.length < 3) {
      setRegError(
        'Definí un @usuario único de al menos 3 caracteres alfanuméricos (ej. carlos.vega).'
      );
      return;
    }
    if (usernameDuplicado || handleCheckState.status === 'TAKEN') {
      setRegError(
        handleCheckState.reason ??
          `El usuario @${usernameNormalizadoPreview} ya existe. Elegí otro identificador.`
      );
      return;
    }
    if (!regEmailValid) {
      setRegError('Ingresá un correo electrónico válido.');
      return;
    }
    if (emailDuplicado) {
      setRegError('Ya existe una cuenta registrada con ese correo electrónico.');
      return;
    }
    if (regPassword.length < 10) {
      setRegError('La contraseña debe tener mínimo 10 caracteres.');
      return;
    }
    if (regPassword.length > 128) {
      setRegError('La contraseña no puede superar los 128 caracteres.');
      return;
    }
    setPasoWizard(2);
  };

  const handleFinalizarCuentaPersonal = async (conInvitacion: boolean) => {
    if (regSubmitting) return;
    setRegError(null);
    if (conInvitacion) {
      const codigoLimpio = regCodigoInvitacion.trim().toUpperCase();
      if (!codigoLimpio) {
        setRegError(
          'Ingresá tu código de invitación o elegí "Solo crear mi cuenta personal".'
        );
        return;
      }
    }

    setRegSubmitting(true);
    try {
      // 1. Intentar persistencia real en PostgreSQL (Centro ID) si no es una invitación local únicamente en navegador
      const usarSoloLocalInvite = Boolean(conInvitacion && invitacionDetectada);
      if (!usarSoloLocalInvite) {
        try {
          await regBot.ensureToken();
          const resDb = await fetch('/api/v1/iam/db-register', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fullName: regNombre,
              handle: usernameNormalizadoPreview,
              email: regEmail,
              password: regPassword,
              especialidad:
                regEspecialidad.trim() ||
                regDisplayTitle ||
                'Colaborador operativo',
              rolOperativo: 'COLABORADOR',
              zonaPreferida: regZonaPreferida,
              horarioHabitual: '09:00 a 17:00',
              mode: conInvitacion ? 'INVITACION' : 'CUENTA_SOLA',
              ...regBot.buildPayload(),
              inviteToken: conInvitacion ? regCodigoInvitacion.trim() : undefined,
              avatarAccent: regAvatarAccent,
              avatarUrl: regAvatarUrl || undefined,
              displayTitle: regDisplayTitle || regEspecialidad.trim() || undefined,
              marketingConsent: regMarketingConsent,
              accountSegment: regSegment as SittoAccountSegment,
              accountProfiling: (regSegment === 'COMPANY'
                ? {
                    companyName: regCompanyName.trim() || undefined,
                    industry: regIndustry,
                    teamSize: regTeamSize,
                    city: regCity,
                    primaryGoal: regPrimaryGoal,
                  }
                : {
                    occupation: regEspecialidad.trim() || regDisplayTitle || undefined,
                    city: regCity,
                    primaryGoal: regPrimaryGoal,
                  }) as SittoAccountProfiling,
            }),
          });
          const dataDb = (await resDb.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
            account?: Parameters<typeof hidratarSesionDesdeServidor>[0]['account'];
            companies?: Parameters<typeof hidratarSesionDesdeServidor>[0]['companies'];
            teammates?: Parameters<typeof hidratarSesionDesdeServidor>[0]['teammates'];
          };

          if (resDb.ok && dataDb.ok && dataDb.account) {
            hidratarSesionDesdeServidor({
              account: dataDb.account,
              companies: dataDb.companies ?? [],
              teammates: dataDb.teammates ?? [],
            });
            marcarOnboardingCompletado();
            onCerrar?.();
            return;
          }

          const botResPersonal = dataDb as {
            code?: string;
            challenge?: { token: string; requireInteractive: boolean; prompt?: string };
          };
          if (botResPersonal.code === 'BOT_CHALLENGE_REQUIRED' && botResPersonal.challenge) {
            regBot.applyServerChallenge(botResPersonal.challenge);
            setRegError(dataDb.error ?? 'Completá la verificación de seguridad.');
            return;
          }
          regBot.afterSubmit();

          if (resDb.status >= 400 && resDb.status < 500 && dataDb.error) {
            setRegError(dataDb.error);
            return;
          }
        } catch {
          // Fallback local si el backend de BD no está disponible
        }
      }

      if (conInvitacion && !invitacionDetectada) {
        setRegError(
          'Ese código no corresponde a una invitación activa. Verificalo o elegí "Solo crear mi cuenta personal".'
        );
        return;
      }

      const res = registrarCuentaPersonal({
        nombreUsuario: regNombre,
        username: usernameNormalizadoPreview,
        email: regEmail,
        password: regPassword,
        especialidad: regEspecialidad.trim() || 'Colaborador operativo',
        rol: 'COLABORADOR',
        dedicacion: 'FULL_TIME',
        zonaPreferida: regZonaPreferida,
        horarioHabitual: '09:00 a 17:00',
        codigoInvitacion: conInvitacion ? regCodigoInvitacion.trim() : undefined,
      });
      if (!res.ok) {
        setRegError(res.error ?? 'No se pudo crear tu cuenta personal.');
        return;
      }
      marcarOnboardingCompletado();
      onCerrar?.();
    } finally {
      setRegSubmitting(false);
    }
  };

  const validarEspacioPaso2 = () => {
    setRegError(null);
    if (organizacionNombre.trim().length < 2 || nombreEquipo.trim().length < 2) {
      setRegError('Ingresá el nombre de tu empresa/organización y del primer equipo.');
      return false;
    }
    return true;
  };

  const handlePaso3ASumarMiembros = () => {
    if (!validarEspacioPaso2()) return;
    setPasoWizard(4);
  };

  const handleSumarMiembroRegistrado = () => {
    setRegError(null);
    const limpio = busquedaIdentificador.trim();
    if (!limpio) {
      setRegError('Ingresá el @usuario único o correo del integrante registrado.');
      return;
    }
    const cuenta = buscarCuentaRegistradaPorIdentificador(
      limpio,
      cuentasRegistradas
    );
    if (!cuenta) {
      setRegError(
        'No encontramos ninguna cuenta registrada con ese @usuario o correo en este dispositivo. Podés crear el equipo ahora e invitarlo luego con un enlace.'
      );
      return;
    }
    if (
      cuenta.email.toLowerCase() === regEmail.trim().toLowerCase() ||
      cuenta.username.toLowerCase() === usernameNormalizadoPreview
    ) {
      setRegError('Tu propia cuenta ya se incorpora automáticamente como titular.');
      return;
    }
    if (miembrosDraft.some((m) => m.idUsuario === cuenta.idUsuario)) {
      setRegError(`@${cuenta.username} ya está en la lista.`);
      return;
    }

    setMiembrosDraft((prev) => [
      ...prev,
      {
        idUsuario: cuenta.idUsuario,
        nombre: cuenta.nombre,
        username: cuenta.username,
        email: cuenta.email,
        especialidad: cuenta.especialidad,
        rol: cuenta.rol,
        identificador: cuenta.username,
        zonaActual: mZona,
        horarioHabitual: mHorario || horarioPersonalizado,
      },
    ]);
    setBusquedaIdentificador('');
  };

  const handleFinalizarRegistroEquipo = async () => {
    if (!validarEspacioPaso2()) return;
    try {
      await regBot.ensureToken();
      const resDb = await fetch('/api/v1/iam/db-register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: regNombre,
          handle: usernameNormalizadoPreview,
          email: regEmail,
          password: regPassword,
          especialidad:
            regEspecialidad.trim() ||
            regDisplayTitle ||
            (regRolCreador === 'ADMIN_CORP'
              ? 'Administrador Corporativo'
              : 'Líder de Equipo'),
          rolOperativo: regRolCreador,
          zonaPreferida: regZonaPreferida,
          horarioHabitual: horarioPersonalizado,
          mode: 'CREAR_ESPACIO',
          ...regBot.buildPayload(),
            organizationName: organizacionNombre,
            teamName: nombreEquipo,
            brandColor: regWsBrandColor,
            avatarAccent: regAvatarAccent,
            avatarUrl: regAvatarUrl || undefined,
            displayTitle: regDisplayTitle || regEspecialidad.trim() || undefined,
            marketingConsent: regMarketingConsent,
            accountSegment: regSegment as SittoAccountSegment,
            accountProfiling: (regSegment === 'COMPANY'
              ? {
                  companyName: regCompanyName.trim() || organizacionNombre.trim() || undefined,
                  industry: regIndustry,
                  teamSize: regTeamSize,
                  city: regCity,
                  primaryGoal: regPrimaryGoal,
                }
              : {
                  occupation: regEspecialidad.trim() || regDisplayTitle || undefined,
                  city: regCity,
                  primaryGoal: regPrimaryGoal,
                }) as SittoAccountProfiling,
          }),
        });
        const dataDb = (await resDb.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          account?: Parameters<typeof hidratarSesionDesdeServidor>[0]['account'];
          companies?: Parameters<typeof hidratarSesionDesdeServidor>[0]['companies'];
          teammates?: Parameters<typeof hidratarSesionDesdeServidor>[0]['teammates'];
        };
        if (resDb.ok && dataDb.ok && dataDb.account) {
          hidratarSesionDesdeServidor({
            account: dataDb.account,
            companies: dataDb.companies ?? [],
            teammates: dataDb.teammates ?? [],
          });
          marcarOnboardingCompletado();
          onCerrar?.();
          return;
        }
      const botResTeam = dataDb as {
        code?: string;
        challenge?: { token: string; requireInteractive: boolean; prompt?: string };
      };
      if (botResTeam.code === 'BOT_CHALLENGE_REQUIRED' && botResTeam.challenge) {
        regBot.applyServerChallenge(botResTeam.challenge);
        setRegError(dataDb.error ?? 'Completá la verificación de seguridad.');
        return;
      }
      regBot.afterSubmit();
      if (resDb.status >= 400 && resDb.status < 500 && dataDb.error) {
        setRegError(dataDb.error);
        return;
      }
    } catch {
      // Fallback local si no hay PostgreSQL disponible
    }

    const res = registrarCuentaYEquipo({
      nombreUsuario: regNombre,
      username: usernameNormalizadoPreview,
      email: regEmail,
      password: regPassword,
      especialidad:
        regEspecialidad.trim() ||
        (regRolCreador === 'ADMIN_CORP'
          ? 'Administrador Corporativo'
          : 'Líder de Equipo'),
      dedicacion: 'FULL_TIME',
      zonaPreferida: regZonaPreferida,
      horarioHabitual: horarioPersonalizado,
      rolCreador: regRolCreador,
      organizacionNombre,
      nombreEquipo,
      plantillaId,
      horarioNucleoSincrono: horarioPersonalizado,
      diasMinimosPresenciales,
      matrizDiasSemana: matrizCustom,
      presupuestoAutorizadoGuaranies: presupuestoSugerido,
      identificadoresMiembros: miembrosDraft.map((m) => ({
        identificador: m.identificador,
        zonaActual: m.zonaActual,
        horarioHabitual: m.horarioHabitual,
      })),
    });

    if (!res.ok) {
      setRegError(res.error ?? 'No se pudo crear la cuenta y el equipo.');
      return;
    }
    marcarOnboardingCompletado();
    onCerrar?.();
  };

  const totalPasosRegistro = modoOnboarding === 'CREAR_ESPACIO' ? 4 : 3;
  const subtituloCabecera =
    tab === 'LOGIN'
      ? targetProduct === 'ERP'
        ? 'Ingresá con tu cuenta personal de Sitto · Sitto ERP'
        : targetProduct === 'WORKSPACES'
          ? 'Ingresá con tu cuenta personal de Sitto · Workspace'
          : 'Ingresá con tu cuenta personal de Sitto'
      : tab === 'CUENTA' && sesionAuthActiva
        ? `Sesión activa: @${sesionAuthActiva.username}`
        : pasoWizard === 1
          ? 'Creá tu perfil y credenciales de Centro ID'
          : pasoWizard === 2
            ? '¿Usás Sitto como empresa o usuario?'
            : pasoWizard === 3
              ? 'Elegí cómo comenzar en Sitto'
              : 'Sumá integrantes iniciales (opcional)';

  const usaSplitDesktop = modoPantallaCompleta && tab !== 'CUENTA';

  const anchoModalClass =
    tab === 'CUENTA' ? 'max-w-2xl' : 'max-w-[440px]';

  const contenedorClase = modoPantallaCompleta
    ? 'flex-1 studio-canvas flex flex-col items-center justify-center px-4 py-6 sm:p-8'
    : 'fixed inset-0 z-50 bg-[#090A0C]/70 flex items-start sm:items-center justify-center px-4 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] overflow-y-auto';

  const initialsPreview = calcularInicialesNombre(regNombre || regUsername || 'ST');

  return (
    <div className={contenedorClase}>
      {modoPantallaCompleta && (
        <div
          className={`w-full ${
            usaSplitDesktop ? 'max-w-5xl' : anchoModalClass
          } mb-5 flex items-center justify-between gap-3`}
        >
          <Link href="/home" aria-label="Sitto Inicio" className="inline-flex items-center shrink-0">
            <SittoLogo variant="color" className="h-6 w-auto" />
          </Link>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTemaVisual(esOscuro ? 'CLARO' : 'OSCURO')}
              aria-label={esOscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[var(--studio-border-strong)] text-[var(--studio-ink)] cursor-pointer transition-colors"
            >
              {esOscuro ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <Link
              href="/home"
              className="min-h-[36px] inline-flex items-center px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[var(--studio-border-strong)] text-[12px] font-semibold text-[var(--studio-ink)] transition-colors"
            >
              Volver a inicio
            </Link>
          </div>
        </div>
      )}

      <div
        className={
          usaSplitDesktop
            ? 'w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch my-auto'
            : 'w-full flex justify-center my-auto'
        }
      >
        {usaSplitDesktop && (
          <aside className="hidden lg:flex lg:col-span-6 flex-col justify-between p-8 rounded-[20px] border border-[var(--studio-border)] bg-[var(--studio-rail)]">
            <div className="space-y-6">
              <div className="space-y-2.5">
                <h2 className="text-[1.75rem] font-bold tracking-[-0.035em] leading-[1.12] text-[var(--studio-ink)]">
                  {targetProduct === 'ERP'
                    ? 'Identidad verificada para Sitto ERP'
                    : 'Una sola cuenta para todo tu ecosistema Sitto'}
                </h2>
                <p className="text-[13.5px] leading-relaxed text-[var(--studio-body)]">
                  {targetProduct === 'ERP'
                    ? 'Centralizá tu @usuario en Centro ID para operar Sitto ERP y CRM con sesiones aisladas.'
                    : 'Administrá tu identidad en Centro ID y movete entre soluciones sin duplicar usuarios.'}
                </p>
              </div>

              <ul className="space-y-3.5 text-[13px] text-[var(--studio-body)]">
                <li className="border-t border-[var(--studio-border)] pt-3.5 flex items-start gap-3">
                  <Layers
                    className="w-4 h-4 text-[#6E8B14] dark:text-[#B4D927] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-[var(--studio-ink)]">
                      Centro ID unificado
                    </p>
                    <p className="text-[12px] text-[var(--studio-muted)] mt-0.5">
                      {targetProduct === 'ERP'
                        ? 'Acceso 1 a 1 con @usuario único para ingresar a Sitto ERP y CRM según tu empresa.'
                        : 'Tu @usuario único conecta Workspace, Connect, CRM y Sitto ERP en un mismo perfil.'}
                    </p>
                  </div>
                </li>
                <li className="border-t border-[var(--studio-border)] pt-3.5 flex items-start gap-3">
                  <Lock
                    className="w-4 h-4 text-[#6E8B14] dark:text-[#B4D927] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-[var(--studio-ink)]">
                      Privacidad por defecto
                    </p>
                    <p className="text-[12px] text-[var(--studio-muted)] mt-0.5">
                      Tu correo electrónico y datos privados permanecen ocultos hasta que decidas mostrarlos.
                    </p>
                  </div>
                </li>
                <li className="border-t border-[var(--studio-border)] pt-3.5 flex items-start gap-3">
                  <ShieldCheck
                    className="w-4 h-4 text-[#6E8B14] dark:text-[#B4D927] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold text-[var(--studio-ink)]">
                      Control total de sesiones
                    </p>
                    <p className="text-[12px] text-[var(--studio-muted)] mt-0.5">
                      Activá verificación 2FA TOTP y revocá dispositivos conectados en un clic.
                    </p>
                  </div>
                </li>
              </ul>
            </div>

            <p className="border-t border-[var(--studio-border)] pt-4 text-[12px] text-[var(--studio-muted)]">
              Hecho para MiPymes y equipos en Paraguay · Sin spam.
            </p>
          </aside>
        )}

        <div className={usaSplitDesktop ? 'lg:col-span-6 flex flex-col justify-center min-w-0' : 'w-full flex justify-center min-w-0'}>
          <div
            role={!modoPantallaCompleta ? 'dialog' : undefined}
            aria-modal={!modoPantallaCompleta ? true : undefined}
            aria-label={!modoPantallaCompleta ? 'Cuenta y acceso Centro ID' : undefined}
            className={`w-full ${anchoModalClass} ${
              usaSplitDesktop ? 'mx-auto lg:ml-auto lg:mr-0' : 'my-auto'
            } bg-[var(--studio-surface)] rounded-[18px] border border-[var(--studio-border)] shadow-sm overflow-hidden transition-all`}
          >
            <div className="flex flex-col min-w-0">
              {/* Cabecera limpia Precision Studio */}
              <div className="px-5 sm:px-6 py-4 bg-[var(--studio-rail)] border-b border-[var(--studio-border)] space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    {!modoPantallaCompleta && (
                      <SittoLogo variant="color" className="h-6 w-auto" />
                    )}
                    {modoPantallaCompleta ? (
                      <h1 className="sitto-h2 text-[var(--studio-ink)]">
                        {tab === 'LOGIN'
                          ? 'Iniciá sesión en Centro ID'
                          : tab === 'REGISTRO'
                            ? pasoWizard === 1
                              ? 'Creá tu cuenta'
                              : pasoWizard === 2
                                ? 'Tu perfil de cuenta'
                                : pasoWizard === 3
                                  ? 'Configurá tu espacio'
                                  : 'Invitá a tu equipo'
                            : 'Tu cuenta Centro ID'}
                      </h1>
                    ) : (
                      <h2 className="sitto-h2 text-[var(--studio-ink)]">
                        {tab === 'LOGIN'
                          ? 'Iniciá sesión en Centro ID'
                          : tab === 'REGISTRO'
                            ? pasoWizard === 1
                              ? 'Creá tu cuenta'
                              : pasoWizard === 2
                                ? 'Tu perfil de cuenta'
                                : pasoWizard === 3
                                  ? 'Configurá tu espacio'
                                  : 'Invitá a tu equipo'
                            : 'Tu cuenta Centro ID'}
                      </h2>
                    )}
                    <p className="text-[12px] text-[var(--studio-muted)] truncate">
                      {subtituloCabecera}
                    </p>
                    {initialPilotoRef && !sesionAuthActiva && (
                      <p className="inline-block px-2 py-0.5 rounded-[6px] bg-[#B4D927]/15 border border-[#6E8B14]/35 text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] tabular-nums">
                        Piloto activo: {initialPilotoRef}
                      </p>
                    )}
                  </div>

                  {onCerrar && !modoPantallaCompleta && sesionAuthActiva && (
                    <button
                      type="button"
                      onClick={onCerrar}
                      className="w-8 h-8 rounded-[9px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] flex items-center justify-center cursor-pointer shrink-0"
                      aria-label="Cerrar"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex rounded-[10px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] p-1 w-full">
                    <button
                      type="button"
                      onClick={() => {
                        setTab('LOGIN');
                        setLoginError(null);
                        setMfaChallenge(null);
                        setRecoveryOpen(false);
                      }}
                      className={`flex-1 min-h-[36px] px-3 py-1.5 rounded-[8px] text-[12px] font-semibold cursor-pointer transition-colors ${
                        tab === 'LOGIN'
                          ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                          : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                      }`}
                    >
                      Iniciar sesión
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('REGISTRO');
                        setRegError(null);
                      }}
                      className={`flex-1 min-h-[36px] px-3 py-1.5 rounded-[8px] text-[12px] font-semibold cursor-pointer transition-colors ${
                        tab === 'REGISTRO'
                          ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                          : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                      }`}
                    >
                      Crear cuenta
                    </button>
                    {sesionAuthActiva && (
                      <button
                        type="button"
                        onClick={() => setTab('CUENTA')}
                        className={`flex-1 min-h-[36px] px-3 py-1.5 rounded-[8px] text-[12px] font-semibold cursor-pointer transition-colors ${
                          tab === 'CUENTA'
                            ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                            : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                        }`}
                      >
                        Mi cuenta
                      </button>
                    )}
                  </div>
                </div>
              </div>

        {/* Contenido Principal */}
        <div
          className={`p-5 sm:p-6 space-y-5 ${
            modoPantallaCompleta ? '' : 'max-h-[82vh] overflow-y-auto'
          }`}
        >
          {/* TAB 1: MI CUENTA ACTUAL (resumida y directa a Centro Sitto ID) */}
          {tab === 'CUENTA' && sesionAuthActiva && (
            <div className="space-y-4">
              <div className="relative isolate rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-rail)] overflow-hidden">
                <SittoProfileGlassBanner
                  avatarUrl={sesionAuthActiva.avatarUrl}
                  heightClass="h-20"
                />
                <div className="relative z-10 p-4 sm:p-5 -mt-9 space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="flex items-end gap-3 min-w-0">
                      <SittoUserAvatar
                        name={sesionAuthActiva.nombre}
                        avatarUrl={sesionAuthActiva.avatarUrl}
                        size="xl"
                        className="relative z-10 ring-2 ring-[var(--studio-surface)] shadow-md"
                      />
                      <div className="min-w-0 pt-10">
                        <h3 className="text-[18px] font-bold text-[var(--studio-ink)] leading-tight truncate">
                          {sesionAuthActiva.nombre}
                        </h3>
                        <p className="text-[12.5px] text-[var(--studio-body)] truncate mt-0.5">
                          <span className="font-semibold font-mono text-[#495F08] dark:text-[#B4D927]">
                            @{sesionAuthActiva.username}
                          </span>{' '}
                          · {sesionAuthActiva.email}
                        </p>
                      </div>
                    </div>
                  </div>

                  <p className="text-[12px] text-[var(--studio-muted)] leading-relaxed">
                    Para ver o editar tu perfil, seguridad 2FA, sesiones activas, organizaciones y privacidad, abrí Centro ID.
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Link
                      href="/id"
                      onClick={() => onCerrar?.()}
                      className="min-h-[40px] px-4 py-2 rounded-[11px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold inline-flex items-center transition-colors"
                    >
                      Abrir Centro ID
                    </Link>
                    <Link
                      href="/workspaces"
                      onClick={() => onCerrar?.()}
                      className="min-h-[40px] px-4 py-2 rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[12.5px] font-semibold text-[var(--studio-ink)] inline-flex items-center transition-colors"
                    >
                      Ir a Workspaces
                    </Link>
                    <button
                      type="button"
                      onClick={() => setLogoutConfirmOpen(true)}
                      className="min-h-[40px] px-4 py-2 rounded-[11px] border border-rose-500/40 bg-rose-500/10 text-[#B42318] dark:text-rose-300 text-[12.5px] font-semibold hover:opacity-90 cursor-pointer"
                    >
                      Cerrar sesión
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          <ConfirmLogoutModal
            open={logoutConfirmOpen}
            userName={sesionAuthActiva?.nombre}
            userHandle={sesionAuthActiva?.username}
            onCancel={() => setLogoutConfirmOpen(false)}
            onConfirmed={() => setTab('LOGIN')}
          />

          {/* TAB 2: INICIAR SESIÓN + DESAFÍO 2FA TOTP + RECUPERACIÓN */}
          {tab === 'LOGIN' && mfaChallenge && (
            <form onSubmit={handleMfaLoginSubmit} className="space-y-4">
              <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-rail)] space-y-1">
                <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                  Verificación en dos pasos requerida
                </p>
                <p className="text-[12px] text-[var(--studio-muted)]">
                  Ingresá el código de 6 dígitos de tu app autenticadora (o código de respaldo) para{' '}
                  <strong className="font-mono text-[var(--studio-ink)]">
                    @{mfaChallenge.handle}
                  </strong>
                  .
                </p>
              </div>

              <div>
                <label
                  htmlFor="sitto-login-mfa-code"
                  className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1.5"
                >
                  Código TOTP o de respaldo
                </label>
                <input
                  id="sitto-login-mfa-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  value={mfaCodeInput}
                  onChange={(e) => setMfaCodeInput(e.target.value)}
                  placeholder="000000 o XXXX-XXXX"
                  className={`${INPUT_CLASS} font-mono tabular-nums tracking-wider`}
                />
              </div>

              {loginError && (
                <div
                  role="alert"
                  className="p-3 rounded-[12px] bg-rose-500/10 border border-rose-500/40 text-[#B42318] dark:text-rose-300 text-[12px] font-medium flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{loginError}</span>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={loginSubmitting}
                  className="flex-1 py-2.5 px-5 rounded-[12px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold cursor-pointer transition-colors disabled:opacity-60"
                >
                  {loginSubmitting ? 'Validando MFA...' : 'Verificar y entrar'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMfaChallenge(null);
                    setLoginError(null);
                  }}
                  className="px-4 py-2.5 rounded-[12px] border border-[var(--studio-border)] text-[var(--studio-body)] text-[12.5px] font-semibold cursor-pointer"
                >
                  Volver
                </button>
              </div>
            </form>
          )}

          {tab === 'LOGIN' && !mfaChallenge && recoveryOpen && (
            <div className="space-y-4">
              {recoveryStep === 'REQUEST' ? (
                <form onSubmit={handleRequestPasswordReset} className="space-y-3.5">
                  <p className="text-[12.5px] text-[var(--studio-body)]">
                    Recuperá acceso o desbloqueá tu cuenta de Centro ID con un token temporal.
                  </p>
                  <div>
                    <label
                      htmlFor="sitto-rec-ident"
                      className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1.5"
                    >
                      @usuario o correo electrónico
                    </label>
                    <input
                      id="sitto-rec-ident"
                      type="text"
                      required
                      value={recoveryIdentifier}
                      onChange={(e) => setRecoveryIdentifier(e.target.value)}
                      placeholder="@usuario o nombre@empresa.com"
                      className={INPUT_CLASS}
                    />
                  </div>
                  {loginError && (
                    <div className="p-3 rounded-[12px] bg-rose-500/10 border border-rose-500/40 text-[#B42318] dark:text-rose-300 text-[12px] font-medium">
                      {loginError}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={recoveryBusy}
                      className="flex-1 py-2.5 px-4 rounded-[12px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold cursor-pointer"
                    >
                      {recoveryBusy ? 'Generando...' : 'Generar token de recuperación'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecoveryOpen(false)}
                      className="px-4 py-2.5 rounded-[12px] border border-[var(--studio-border)] text-[var(--studio-body)] text-[12.5px] font-semibold cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleConfirmPasswordReset} className="space-y-3.5">
                  {recoveryNotice && (
                    <div className="p-3 rounded-[12px] border border-[#6E8B14]/40 bg-[#B4D927]/12 text-[#3B4F08] dark:text-[#CBE766] text-[12px]">
                      {recoveryNotice}
                    </div>
                  )}
                  <div>
                    <label
                      htmlFor="sitto-rec-token"
                      className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1.5"
                    >
                      Token de recuperación
                    </label>
                    <input
                      id="sitto-rec-token"
                      type="text"
                      required
                      value={recoveryToken}
                      onChange={(e) => setRecoveryToken(e.target.value)}
                      placeholder="REC-..."
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="sitto-rec-newpass"
                      className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1.5"
                    >
                      Nueva contraseña (mínimo 10 caracteres)
                    </label>
                    <input
                      id="sitto-rec-newpass"
                      type="password"
                      required
                      minLength={10}
                      value={recoveryNewPassword}
                      onChange={(e) => setRecoveryNewPassword(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  {loginError && (
                    <div className="p-3 rounded-[12px] bg-rose-500/10 border border-rose-500/40 text-[#B42318] dark:text-rose-300 text-[12px] font-medium">
                      {loginError}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={recoveryBusy}
                      className="flex-1 py-2.5 px-4 rounded-[12px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold cursor-pointer"
                    >
                      {recoveryBusy ? 'Guardando...' : 'Restablecer contraseña'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRecoveryOpen(false);
                        setRecoveryStep('REQUEST');
                      }}
                      className="px-4 py-2.5 rounded-[12px] border border-[var(--studio-border)] text-[var(--studio-body)] text-[12.5px] font-semibold cursor-pointer"
                    >
                      Volver
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {tab === 'LOGIN' && !mfaChallenge && !recoveryOpen && (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <SittoBotDefenseField
                honeypot={loginBot.botHoneypot}
                onHoneypotChange={loginBot.setBotHoneypot}
                requireInteractive={loginBot.requireInteractive}
                prompt={loginBot.prompt}
                answer={loginBot.botAnswer}
                onAnswerChange={loginBot.setBotAnswer}
              />
              {recoveryNotice && (
                <div className="p-3 rounded-[12px] border border-[#6E8B14]/40 bg-[#B4D927]/12 text-[#3B4F08] dark:text-[#CBE766] text-[12px]">
                  {recoveryNotice}
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="sitto-login-identificador"
                    className="block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1"
                  >
                    Correo electrónico o @usuario
                  </label>
                  <input
                    id="sitto-login-identificador"
                    type="text"
                    autoComplete="username"
                    value={loginIdentificador}
                    onChange={(e) => setLoginIdentificador(e.target.value)}
                    onBlur={() => setLoginTouched((p) => ({ ...p, ident: true }))}
                    placeholder="nombre@empresa.com o @usuario"
                    required
                    className={INPUT_CLASS}
                  />
                  {loginTouched.ident && !loginIdentValid && (
                    <p className="mt-1 text-[11px] font-medium text-[#B42318] dark:text-rose-300">
                      Ingresá un correo válido o un @usuario de al menos 3 caracteres.
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="sitto-login-password"
                      className="text-[11.5px] font-semibold text-[var(--studio-body)]"
                    >
                      Contraseña
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setRecoveryOpen(true);
                        setRecoveryStep('REQUEST');
                        setRecoveryIdentifier(loginIdentificador);
                        setLoginError(null);
                      }}
                      className="text-[11px] font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline cursor-pointer"
                    >
                      ¿Olvidaste tu contraseña?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="sitto-login-password"
                      type={mostrarLoginPass ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      onBlur={() => setLoginTouched((p) => ({ ...p, password: true }))}
                      placeholder="Ingresá tu contraseña"
                      required
                      className={`${INPUT_CLASS} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setMostrarLoginPass((v) => !v)}
                      aria-label={
                        mostrarLoginPass
                          ? 'Ocultar contraseña'
                          : 'Mostrar contraseña'
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                    >
                      <EyeToggleIcon visible={mostrarLoginPass} />
                    </button>
                  </div>
                  {loginTouched.password && loginPassword.length === 0 && (
                    <p className="mt-1 text-[11px] font-medium text-[#B42318] dark:text-rose-300">
                      Ingresá tu contraseña para continuar.
                    </p>
                  )}
                </div>
              </div>

              {loginError && (
                <div
                  role="alert"
                  className="p-3 rounded-[12px] bg-rose-500/10 border border-rose-500/40 text-[#B42318] dark:text-rose-300 text-[12px] font-medium flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{loginError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loginSubmitting}
                className="w-full min-h-[42px] py-2.5 px-5 rounded-[11px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold cursor-pointer transition-colors disabled:opacity-60"
              >
                {loginSubmitting ? 'Iniciando sesión...' : 'Iniciar sesión'}
              </button>

              <p className="text-[11px] text-[var(--studio-muted)] flex items-center justify-center gap-1.5 text-center">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[#6E8B14] dark:text-[#B4D927]" aria-hidden="true" />
                <span>Tu correo queda oculto por defecto en Centro ID.</span>
              </p>

              {targetProduct !== 'ERP' && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center gap-3 text-[11px] text-[var(--studio-muted)]">
                    <span className="h-px flex-1 bg-[var(--studio-border)]" aria-hidden="true" />
                    <span>o</span>
                    <span className="h-px flex-1 bg-[var(--studio-border)]" aria-hidden="true" />
                  </div>
                  <a
                    href={`/api/v1/iam/google/start?next=${encodeURIComponent(googleRedirectNext)}`}
                    className="w-full min-h-[42px] py-2.5 px-5 rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[var(--studio-ink)] text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1Z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62Z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z" />
                    </svg>
                    <span>Continuar con Google</span>
                  </a>
                </div>
              )}

              <div className="pt-2 border-t border-[var(--studio-border)] flex items-center justify-between gap-2 text-[12px]">
                <span className="text-[var(--studio-muted)]">¿Primera vez en Sitto?</span>
                <button
                  type="button"
                  onClick={() => {
                    setTab('REGISTRO');
                    setPasoWizard(1);
                    setRegError(null);
                  }}
                  className="font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline cursor-pointer"
                >
                  Creá tu cuenta →
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: REGISTRO SECUENCIAL ESTILO PLANE */}
          {tab === 'REGISTRO' && (
            <div className="space-y-4">
              {/* Indicador secuencial limpio */}
              <div
                aria-label="Progreso de registro"
                className="flex flex-wrap items-center gap-1.5"
              >
                {(modoOnboarding === 'CREAR_ESPACIO'
                  ? [
                      { n: 1 as const, label: '1. Tu cuenta' },
                      { n: 2 as const, label: '2. Tu rol' },
                      { n: 3 as const, label: '3. Tu espacio' },
                      { n: 4 as const, label: '4. Miembros' },
                    ]
                  : [
                      { n: 1 as const, label: '1. Tu cuenta' },
                      { n: 2 as const, label: '2. Tu rol' },
                      { n: 3 as const, label: '3. Tu espacio' },
                    ]
                ).map((s) => {
                  const activo = pasoWizard === s.n;
                  const completado = pasoWizard > s.n;
                  return (
                    <button
                      key={s.n}
                      type="button"
                      disabled={!completado}
                      onClick={() => {
                        if (completado) {
                          setRegError(null);
                          setPasoWizard(s.n);
                        }
                      }}
                      className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold border transition-colors inline-flex items-center gap-1 ${
                        activo
                          ? 'bg-[#243016] text-[#EBF1DC] border-[#364720]'
                          : completado
                            ? 'bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766] border-[#6E8B14]/40 cursor-pointer'
                            : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-muted)]'
                      }`}
                    >
                      {completado && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                      <span>{s.label}</span>
                    </button>
                  );
                })}
              </div>

              {regError && (
                <div
                  role="alert"
                  className="p-3 rounded-[11px] bg-rose-500/10 border border-rose-500/40 text-[#B42318] dark:text-rose-300 text-[12px] font-medium flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{regError}</span>
                </div>
              )}

              {/* PASO 1: CREÁ TU PERFIL Y CREDENCIALES */}
              {pasoWizard === 1 && (
                <form onSubmit={handlePaso1Continuar} className="space-y-4">
                  <SittoBotDefenseField
                    honeypot={regBot.botHoneypot}
                    onHoneypotChange={regBot.setBotHoneypot}
                    requireInteractive={regBot.requireInteractive}
                    prompt={regBot.prompt}
                    answer={regBot.botAnswer}
                    onAnswerChange={regBot.setBotAnswer}
                  />

                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="sitto-reg-nombre"
                        className="block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Nombre y apellido
                      </label>
                      <input
                        id="sitto-reg-nombre"
                        type="text"
                        autoComplete="name"
                        value={regNombre}
                        onChange={(e) => handleCambioNombre(e.target.value)}
                        onBlur={() => setRegTouched((p) => ({ ...p, nombre: true }))}
                        placeholder="Ej. Carlos Vega"
                        className={INPUT_CLASS}
                      />
                      {regTouched.nombre && regNombre.trim().length < 2 && (
                        <p className="mt-1 text-[11px] font-medium text-[#B42318] dark:text-rose-300">
                          Ingresá al menos 2 caracteres para tu nombre.
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1 gap-2">
                        <label
                          htmlFor="sitto-reg-username"
                          className="text-[11.5px] font-semibold text-[var(--studio-body)]"
                        >
                          Usuario único (@handle)
                        </label>
                        {handleCheckState.status === 'CHECKING' ? (
                          <span className="text-[10.5px] font-semibold text-[var(--studio-muted)]">
                            Verificando...
                          </span>
                        ) : handleCheckState.status === 'TAKEN' ||
                          handleCheckState.status === 'INVALID' ||
                          usernameDuplicado ? (
                          <span className="text-[10.5px] font-semibold text-[#B42318] dark:text-rose-300 truncate">
                            {handleCheckState.reason ??
                              `@${usernameNormalizadoPreview} ya está en uso`}
                          </span>
                        ) : usernameNormalizadoPreview.length >= 3 ? (
                          <span className="text-[10.5px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                            @{usernameNormalizadoPreview} disponible
                          </span>
                        ) : null}
                      </div>
                      <div className="relative">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[13px] font-bold text-[var(--studio-muted)]">
                          @
                        </span>
                        <input
                          id="sitto-reg-username"
                          type="text"
                          autoComplete="username"
                          value={regUsername}
                          onChange={(e) => {
                            setUsernameEditadoManual(true);
                            setRegUsername(e.target.value);
                          }}
                          onBlur={() => setRegTouched((p) => ({ ...p, username: true }))}
                          placeholder="carlos.vega"
                          className={`${INPUT_CLASS} pl-8 font-mono`}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="sitto-reg-email"
                          className="text-[11.5px] font-semibold text-[var(--studio-body)]"
                        >
                          Correo electrónico
                        </label>
                        {emailDuplicado ? (
                          <span className="text-[10.5px] font-semibold text-[#B42318] dark:text-rose-300">
                            Correo ya registrado
                          </span>
                        ) : regEmail.trim().length > 0 && regEmailValid ? (
                          <span className="text-[10.5px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                            Correo válido
                          </span>
                        ) : null}
                      </div>
                      <input
                        id="sitto-reg-email"
                        type="email"
                        autoComplete="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        onBlur={() => setRegTouched((p) => ({ ...p, email: true }))}
                        placeholder="carlos@empresa.com"
                        className={INPUT_CLASS}
                      />
                      <p className="mt-1 text-[11px] text-[var(--studio-muted)]">
                        Tu correo permanece oculto por defecto en Centro ID.
                      </p>
                      {regTouched.email && regEmail.trim().length > 0 && !regEmailValid && (
                        <p className="mt-1 text-[11px] font-medium text-[#B42318] dark:text-rose-300">
                          Ingresá un formato de correo válido (ej. nombre@empresa.com).
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="sitto-reg-password"
                        className="block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Contraseña (mínimo 10 caracteres)
                      </label>
                      <div className="relative">
                        <input
                          id="sitto-reg-password"
                          type={mostrarRegPass ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          onBlur={() => setRegTouched((p) => ({ ...p, password: true }))}
                          placeholder="Creá una clave segura"
                          className={`${INPUT_CLASS} pr-10`}
                        />
                        <button
                          type="button"
                          onClick={() => setMostrarRegPass((v) => !v)}
                          aria-label={
                            mostrarRegPass
                              ? 'Ocultar contraseña'
                              : 'Mostrar contraseña'
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                        >
                          <EyeToggleIcon visible={mostrarRegPass} />
                        </button>
                      </div>
                      {(regPassword.length > 0 || regTouched.password) && (
                        <div className="mt-2 space-y-1.5">
                          <div className="grid grid-cols-4 gap-1" aria-hidden="true">
                            {[1, 2, 3, 4].map((bar) => (
                              <span
                                key={bar}
                                className={`h-1 rounded-full transition-colors ${
                                  regPwdStrength >= bar
                                    ? regPwdStrength >= 3
                                      ? 'bg-[#6E8B14]'
                                      : 'bg-amber-500'
                                    : 'bg-[var(--studio-border)]'
                                }`}
                              />
                            ))}
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10.5px]">
                            <span
                              className={`inline-flex items-center gap-1 ${
                                regPwdChecks.minLen
                                  ? 'text-[#495F08] dark:text-[#CBE766] font-semibold'
                                  : 'text-[var(--studio-muted)]'
                              }`}
                            >
                              {regPwdChecks.minLen ? (
                                <Check className="w-3 h-3" aria-hidden="true" />
                              ) : (
                                <Circle className="w-2.5 h-2.5" aria-hidden="true" />
                              )}
                              <span>10+ caracteres</span>
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 ${
                                regPwdChecks.mixedCase
                                  ? 'text-[#495F08] dark:text-[#CBE766] font-semibold'
                                  : 'text-[var(--studio-muted)]'
                              }`}
                            >
                              {regPwdChecks.mixedCase ? (
                                <Check className="w-3 h-3" aria-hidden="true" />
                              ) : (
                                <Circle className="w-2.5 h-2.5" aria-hidden="true" />
                              )}
                              <span>Mayúscula y minúscula</span>
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 ${
                                regPwdChecks.numOrSym
                                  ? 'text-[#495F08] dark:text-[#CBE766] font-semibold'
                                  : 'text-[var(--studio-muted)]'
                              }`}
                            >
                              {regPwdChecks.numOrSym ? (
                                <Check className="w-3 h-3" aria-hidden="true" />
                              ) : (
                                <Circle className="w-2.5 h-2.5" aria-hidden="true" />
                              )}
                              <span>Número o símbolo</span>
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Personalización de avatar colapsable por defecto para reducir fricción */}
                  <div className="rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-rail)] px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setMostrarAvatarOpcional((prev) => !prev)}
                      aria-expanded={mostrarAvatarOpcional}
                      className="w-full flex items-center justify-between gap-2 text-[11.5px] font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] cursor-pointer"
                    >
                      <span>Personalizar foto y color (opcional)</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          mostrarAvatarOpcional ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {mostrarAvatarOpcional && (
                      <div className="pt-3 mt-2 border-t border-[var(--studio-border)] flex items-center gap-3.5">
                        <div
                          className="w-12 h-12 rounded-full text-white font-bold text-[15px] flex items-center justify-center shrink-0 overflow-hidden border border-[var(--studio-border)]"
                          style={{ backgroundColor: regAvatarAccent }}
                        >
                          {regAvatarUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={regAvatarUrl}
                              alt="Vista previa de perfil"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span>{initialsPreview}</span>
                          )}
                        </div>

                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-ink)] cursor-pointer transition-colors">
                              <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Subir foto</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                onChange={handleAvatarUpload}
                                className="sr-only"
                              />
                            </label>
                            {regAvatarUrl && (
                              <button
                                type="button"
                                onClick={() => setRegAvatarUrl('')}
                                className="text-[11px] font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                              >
                                Quitar
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {AVATAR_ACCENTS.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                aria-label={`Color de avatar ${hex}`}
                                onClick={() => setRegAvatarAccent(hex)}
                                className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                                  regAvatarAccent === hex
                                    ? 'ring-2 ring-offset-1 ring-[#6E8B14] scale-110'
                                    : 'opacity-80 hover:opacity-100'
                                }`}
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <label className="flex items-start gap-2.5 text-[12px] text-[var(--studio-body)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={regMarketingConsent}
                      onChange={(e) => setRegMarketingConsent(e.target.checked)}
                      className="mt-0.5 rounded border-[var(--studio-border)] accent-[#6E8B14]"
                    />
                    <span>Acepto recibir comunicaciones y novedades de Sitto.</span>
                  </label>

                  <button
                    type="submit"
                    className="w-full min-h-[42px] py-2.5 px-5 rounded-[11px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold cursor-pointer transition-colors"
                  >
                    Continuar
                  </button>

                  {targetProduct !== 'ERP' && (
                    <div className="space-y-3 pt-1">
                      <div className="flex items-center gap-3 text-[11px] text-[var(--studio-muted)]">
                        <span className="h-px flex-1 bg-[var(--studio-border)]" aria-hidden="true" />
                        <span>o</span>
                        <span className="h-px flex-1 bg-[var(--studio-border)]" aria-hidden="true" />
                      </div>
                      <a
                        href={`/api/v1/iam/google/start?next=${encodeURIComponent(googleRedirectNext)}`}
                        className="w-full min-h-[42px] py-2.5 px-5 rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[var(--studio-ink)] text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1Z" />
                          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z" />
                          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62Z" />
                          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z" />
                        </svg>
                        <span>Continuar con Google</span>
                      </a>
                    </div>
                  )}

                  <div className="pt-2 border-t border-[var(--studio-border)] flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-[var(--studio-muted)]">¿Ya tenés una cuenta?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('LOGIN');
                        setRegError(null);
                      }}
                      className="font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline cursor-pointer"
                    >
                      Iniciar sesión
                    </button>
                  </div>
                </form>
              )}

              {/* PASO 2: ¿CUÁL ES TU ROL? (ESTILO PLANE) */}
              {pasoWizard === 2 && (
                <div className="space-y-4">
                  <SittoBotDefenseField
                    honeypot={regBot.botHoneypot}
                    onHoneypotChange={regBot.setBotHoneypot}
                    requireInteractive={regBot.requireInteractive}
                    prompt={regBot.prompt}
                    answer={regBot.botAnswer}
                    onAnswerChange={regBot.setBotAnswer}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRegSegment('COMPANY');
                        setRegPrimaryGoal('Organizar equipo en Workspace');
                      }}
                      className={`min-h-[52px] rounded-[11px] border px-3 py-2 text-left cursor-pointer transition-colors ${
                        regSegment === 'COMPANY'
                          ? 'border-[#6E8B14] bg-[var(--studio-elevated)]'
                          : 'border-[var(--studio-border)] bg-[var(--studio-canvas)]'
                      }`}
                    >
                      <p className="text-[12.5px] font-bold text-[var(--studio-ink)]">Empresa</p>
                      <p className="text-[11px] text-[var(--studio-muted)]">Equipo o negocio</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRegSegment('INDIVIDUAL');
                        setRegPrimaryGoal('Proyectos personales o freelance');
                      }}
                      className={`min-h-[52px] rounded-[11px] border px-3 py-2 text-left cursor-pointer transition-colors ${
                        regSegment === 'INDIVIDUAL'
                          ? 'border-[#6E8B14] bg-[var(--studio-elevated)]'
                          : 'border-[var(--studio-border)] bg-[var(--studio-canvas)]'
                      }`}
                    >
                      <p className="text-[12.5px] font-bold text-[var(--studio-ink)]">Usuario</p>
                      <p className="text-[11px] text-[var(--studio-muted)]">Cuenta personal</p>
                    </button>
                  </div>

                  {regSegment === 'COMPANY' ? (
                    <div className="space-y-3">
                      <div>
                        <label
                          htmlFor="sitto-reg-company-p2"
                          className="block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1"
                        >
                          Nombre de la empresa
                        </label>
                        <input
                          id="sitto-reg-company-p2"
                          type="text"
                          value={regCompanyName}
                          maxLength={120}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRegCompanyName(val);
                            if (!organizacionNombre.trim()) setOrganizacionNombre(val);
                          }}
                          placeholder="Ej. Estudio Guaraní S.A."
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label
                            htmlFor="sitto-reg-industry-p2"
                            className="block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1"
                          >
                            Rubro
                          </label>
                          <select
                            id="sitto-reg-industry-p2"
                            value={regIndustry}
                            onChange={(e) => setRegIndustry(e.target.value)}
                            className={INPUT_CLASS}
                          >
                            {SITTO_COMPANY_SECTORS.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label
                            htmlFor="sitto-reg-size-p2"
                            className="block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1"
                          >
                            Equipo
                          </label>
                          <select
                            id="sitto-reg-size-p2"
                            value={regTeamSize}
                            onChange={(e) => setRegTeamSize(e.target.value)}
                            className={INPUT_CLASS}
                          >
                            {SITTO_COMPANY_TEAM_SIZES.map((s) => (
                              <option key={s} value={s}>
                                {s} personas
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="space-y-1">
                        <p className="text-[12px] font-semibold text-[var(--studio-muted)]">
                          Tu perfil o rol
                        </p>
                        <div className="space-y-2">
                          {ONBOARDING_ROLE_OPTIONS.map((roleOpt) => {
                            const RoleIcon = roleOpt.icon;
                            const selected = regDisplayTitle === roleOpt.id;
                            return (
                              <button
                                key={roleOpt.id}
                                type="button"
                                onClick={() => {
                                  setRegDisplayTitle(roleOpt.id);
                                  if (!regEspecialidad.trim()) {
                                    setRegEspecialidad(roleOpt.label);
                                  }
                                }}
                                className={`w-full px-3.5 py-2.5 rounded-[11px] border flex items-center gap-3 text-left cursor-pointer transition-colors ${
                                  selected
                                    ? 'border-[#6E8B14] bg-[var(--studio-elevated)]'
                                    : 'border-[var(--studio-border)] bg-[var(--studio-canvas)] hover:border-[var(--studio-muted)]'
                                }`}
                              >
                                <span
                                  className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 ${
                                    selected
                                      ? 'bg-[#6E8B14] border-[#6E8B14] text-white'
                                      : 'border-[var(--studio-border)] bg-[var(--studio-surface)]'
                                  }`}
                                >
                                  {selected && <Check className="w-3 h-3" aria-hidden="true" />}
                                </span>
                                <RoleIcon className="w-4 h-4 text-[var(--studio-muted)] shrink-0" aria-hidden="true" />
                                <span className="text-[13px] font-medium text-[var(--studio-ink)]">
                                  {roleOpt.label}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor="sitto-reg-especialidad-p2"
                          className="block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1"
                        >
                          Ocupación o especialidad (opcional)
                        </label>
                        <input
                          id="sitto-reg-especialidad-p2"
                          type="text"
                          value={regEspecialidad}
                          onChange={(e) => setRegEspecialidad(e.target.value)}
                          placeholder="Ej. Producto digital, Operaciones, Finanzas"
                          className={INPUT_CLASS}
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="sitto-reg-city-p2"
                        className="block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Ciudad
                      </label>
                      <select
                        id="sitto-reg-city-p2"
                        value={regCity}
                        onChange={(e) => setRegCity(e.target.value)}
                        className={INPUT_CLASS}
                      >
                        {SITTO_CITIES_PY.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="sitto-reg-goal-p2"
                        className="block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Objetivo
                      </label>
                      <select
                        id="sitto-reg-goal-p2"
                        value={regPrimaryGoal}
                        onChange={(e) => setRegPrimaryGoal(e.target.value)}
                        className={INPUT_CLASS}
                      >
                        {(regSegment === 'COMPANY'
                          ? [
                              'Organizar equipo en Workspace',
                              'Encontrar servicios o espacios en Connect',
                              'Ambos (Workspace + Connect)',
                              'Prepararme para Sitto ERP',
                            ]
                          : [
                              'Proyectos personales o freelance',
                              'Buscar servicios o espacios en Connect',
                              'Sumarme como aliado en Connect',
                              'Colaborar con un equipo',
                            ]
                        ).map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={regSubmitting}
                      onClick={() => void handleFinalizarCuentaPersonal(false)}
                      className="w-full min-h-[42px] py-2.5 px-4 rounded-[11px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold cursor-pointer transition-colors disabled:opacity-60"
                    >
                      {regSubmitting ? 'Creando cuenta...' : 'Crear cuenta y entrar directo'}
                    </button>
                    <button
                      type="button"
                      disabled={regSubmitting}
                      onClick={() => setPasoWizard(3)}
                      className="w-full min-h-[40px] py-2 px-4 rounded-[11px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[12.5px] font-semibold text-[var(--studio-ink)] cursor-pointer transition-colors disabled:opacity-60"
                    >
                      Configurar espacio o invitación →
                    </button>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setPasoWizard(1)}
                        className="text-[12px] font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer py-1.5"
                      >
                        ← Atrás
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {(pasoWizard === 3 || pasoWizard === 4) && tab === 'REGISTRO' && (
                <div className="mb-3">
                  <SittoBotDefenseField
                    honeypot={regBot.botHoneypot}
                    onHoneypotChange={regBot.setBotHoneypot}
                    requireInteractive={regBot.requireInteractive}
                    prompt={regBot.prompt}
                    answer={regBot.botAnswer}
                    onAnswerChange={regBot.setBotAnswer}
                  />
                </div>
              )}

              {/* PASO 3: ¿CÓMO EMPEZÁS EN SITTO? */}
              {pasoWizard === 3 && (
                <div className="space-y-4">
                  <div className="px-3.5 py-2.5 rounded-[11px] bg-[var(--studio-rail)] border border-[var(--studio-border)] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[12px] font-bold text-[var(--studio-ink)] truncate">
                        {regNombre} ·{' '}
                        <span className="font-mono text-[#495F08] dark:text-[#CBE766]">
                          @{usernameNormalizadoPreview}
                        </span>
                      </p>
                      <p className="text-[11px] text-[var(--studio-muted)] truncate">
                        {regEmail}{regDisplayTitle ? ` · ${regDisplayTitle}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRegError(null);
                        setPasoWizard(1);
                      }}
                      className="text-[11.5px] font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] underline shrink-0 cursor-pointer"
                    >
                      Editar
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {/* OPCIÓN A: CUENTA PERSONAL FREE WORKSPACES */}
                    <div
                      className={`rounded-[13px] border transition-colors ${
                        modoOnboarding === 'CUENTA_SOLA'
                          ? 'border-[#6E8B14] bg-[var(--studio-elevated)]'
                          : 'border-[var(--studio-border)] bg-[var(--studio-canvas)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setModoOnboarding('CUENTA_SOLA');
                          setRegError(null);
                        }}
                        className="w-full p-3.5 text-left flex items-start justify-between gap-3 cursor-pointer"
                      >
                        <div>
                          <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                            Empezar en Sitto Workspaces
                          </p>
                          <p className="text-[11.5px] text-[var(--studio-muted)] mt-0.5">
                            Activá tu perfil @{usernameNormalizadoPreview || 'usuario'} y creá o sumate a un workspace cuando quieras.
                          </p>
                        </div>
                        <span
                          className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 ${
                            modoOnboarding === 'CUENTA_SOLA'
                              ? 'border-[#6E8B14] bg-[#6E8B14]'
                              : 'border-[var(--studio-border)]'
                          }`}
                        />
                      </button>

                      {modoOnboarding === 'CUENTA_SOLA' && (
                        <div className="px-3.5 pb-3.5 pt-2 space-y-3 border-t border-[var(--studio-border)]">
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setPasoWizard(2)}
                              className="px-3.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] font-semibold text-[var(--studio-body)] cursor-pointer"
                            >
                              ← Atrás
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFinalizarCuentaPersonal(false)}
                              className="px-4 py-2.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold cursor-pointer"
                            >
                              Crear mi cuenta →
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* OPCIÓN B: UNIRME CON INVITACIÓN */}
                    <div
                      className={`rounded-[13px] border transition-colors ${
                        modoOnboarding === 'INVITACION'
                          ? 'border-[#6E8B14] bg-[var(--studio-elevated)]'
                          : 'border-[var(--studio-border)] bg-[var(--studio-canvas)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setModoOnboarding('INVITACION');
                          setRegError(null);
                        }}
                        className="w-full p-3.5 text-left flex items-start justify-between gap-3 cursor-pointer"
                      >
                        <div>
                          <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                            Tengo un código de invitación
                          </p>
                          <p className="text-[11.5px] text-[var(--studio-muted)] mt-0.5">
                            Unite directo a una organización, equipo o proyecto existente.
                          </p>
                        </div>
                        <span
                          className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 ${
                            modoOnboarding === 'INVITACION'
                              ? 'border-[#6E8B14] bg-[#6E8B14]'
                              : 'border-[var(--studio-border)]'
                          }`}
                        />
                      </button>

                      {modoOnboarding === 'INVITACION' && (
                        <div className="px-3.5 pb-3.5 pt-2 space-y-3 border-t border-[var(--studio-border)]">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1">
                                Código de invitación
                              </label>
                              <input
                                type="text"
                                value={regCodigoInvitacion}
                                onChange={(e) => setRegCodigoInvitacion(e.target.value)}
                                placeholder="Ej. INV-... o PRJ-..."
                                className={`${INPUT_CLASS} font-mono`}
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1">
                                Cargo o especialidad
                              </label>
                              <input
                                type="text"
                                value={regEspecialidad}
                                onChange={(e) => setRegEspecialidad(e.target.value)}
                                placeholder="Ej. Diseño UX, Backend"
                                className={INPUT_CLASS}
                              />
                            </div>
                          </div>

                          {invitacionDetectada ? (
                            <div className="px-3 py-2 rounded-[10px] bg-[#B4D927]/15 border border-[#6E8B14]/40 text-[12px] text-[#495F08] dark:text-[#CBE766]">
                              Invitación activa para{' '}
                              <strong>{invitacionDetectada.empresaNombre}</strong> ·{' '}
                              <strong>{invitacionDetectada.equipoNombre}</strong>
                            </div>
                          ) : regCodigoInvitacion.trim().length > 0 ? (
                            <div className="px-3 py-2 rounded-[10px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[11.5px] text-[var(--studio-muted)]">
                              El token será validado directamente contra el servidor Sitto ID al completar el registro.
                            </div>
                          ) : null}

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setPasoWizard(2)}
                              className="px-3.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] font-semibold text-[var(--studio-body)] cursor-pointer"
                            >
                              ← Atrás
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFinalizarCuentaPersonal(true)}
                              className="px-4 py-2.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold cursor-pointer"
                            >
                              Crear cuenta
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* OPCIÓN C: CREAR ORGANIZACIÓN O EQUIPO */}
                    <div
                      className={`rounded-[13px] border transition-colors ${
                        modoOnboarding === 'CREAR_ESPACIO'
                          ? 'border-[#6E8B14] bg-[var(--studio-elevated)]'
                          : 'border-[var(--studio-border)] bg-[var(--studio-canvas)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setModoOnboarding('CREAR_ESPACIO');
                          setRegError(null);
                        }}
                        className="w-full p-3.5 text-left flex items-start justify-between gap-3 cursor-pointer"
                      >
                        <div>
                          <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                            Crear mi Workspace ahora (opcional)
                          </p>
                          <p className="text-[11.5px] text-[var(--studio-muted)] mt-0.5">
                            Iniciá un workspace nuevo para tu empresa o equipo y elegí su color identificatorio.
                          </p>
                        </div>
                        <span
                          className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 ${
                            modoOnboarding === 'CREAR_ESPACIO'
                              ? 'border-[#6E8B14] bg-[#6E8B14]'
                              : 'border-[var(--studio-border)]'
                          }`}
                        />
                      </button>

                      {modoOnboarding === 'CREAR_ESPACIO' && (
                        <div className="px-3.5 pb-3.5 pt-2 space-y-3.5 border-t border-[var(--studio-border)]">
                          <div>
                            <label className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1.5">
                              Tu rol organizacional
                            </label>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {(
                                [
                                  {
                                    rol: 'LIDER_EQUIPO' as const,
                                    titulo: 'Líder de Equipo',
                                    desc: 'Crea proyectos, tareas y coordina personas.',
                                  },
                                  {
                                    rol: 'ADMIN_CORP' as const,
                                    titulo: 'Administrador Corp.',
                                    desc: 'Gobernanza multi-equipo, permisos y accesos.',
                                  },
                                ] as const
                              ).map((item) => {
                                const activo = regRolCreador === item.rol;
                                return (
                                  <button
                                    key={item.rol}
                                    type="button"
                                    onClick={() => setRegRolCreador(item.rol)}
                                    className={`p-2.5 rounded-[10px] border text-left cursor-pointer transition-colors ${
                                      activo
                                        ? 'border-[#6E8B14] bg-[var(--studio-surface)] ring-1 ring-[#6E8B14]'
                                        : 'border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[var(--studio-muted)]'
                                    }`}
                                  >
                                    <p className="text-[12px] font-bold text-[var(--studio-ink)]">
                                      {item.titulo}
                                    </p>
                                    <p className="text-[10.5px] text-[var(--studio-muted)] mt-0.5 leading-snug">
                                      {item.desc}
                                    </p>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1">
                                Empresa u organización
                              </label>
                              <input
                                type="text"
                                value={organizacionNombre}
                                onChange={(e) => setOrganizacionNombre(e.target.value)}
                                placeholder="Ej. Estudio Norte S.A."
                                className={INPUT_CLASS}
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1">
                                Primer equipo
                              </label>
                              <input
                                type="text"
                                value={nombreEquipo}
                                onChange={(e) => setNombreEquipo(e.target.value)}
                                placeholder="Ej. Producto Core"
                                className={INPUT_CLASS}
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-semibold text-[var(--studio-body)]">
                              Color del workspace:
                            </span>
                            {WORKSPACE_ACCENTS.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                aria-label={`Color de workspace ${hex}`}
                                onClick={() => setRegWsBrandColor(hex)}
                                className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                                  regWsBrandColor === hex
                                    ? 'ring-2 ring-offset-1 ring-[#6E8B14] scale-110'
                                    : 'opacity-80 hover:opacity-100'
                                }`}
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>

                          <div>
                            <button
                              type="button"
                              onClick={() => setMostrarAjustesAvanzados((v) => !v)}
                              className="text-[11.5px] font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline cursor-pointer"
                            >
                              {mostrarAjustesAvanzados
                                ? 'Ocultar configuración semanal'
                                : 'Personalizar días y horario de trabajo (opcional)'}
                            </button>

                            {mostrarAjustesAvanzados && (
                              <div className="mt-2.5 p-3 rounded-[11px] bg-[var(--studio-surface)] border border-[var(--studio-border)] space-y-3">
                                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                                  {DIAS_LABORALES.map((d) => (
                                    <div key={d}>
                                      <label className="block text-[10px] font-bold text-[var(--studio-muted)] uppercase mb-1">
                                        {d}
                                      </label>
                                      <div className="relative">
                                        <select
                                          value={matrizCustom[d]}
                                          onChange={(e) =>
                                            setMatrizCustom((prev) => ({
                                              ...prev,
                                              [d]: e.target.value as ModalidadUbicacion,
                                            }))
                                          }
                                          className="w-full appearance-none pl-2.5 pr-7 py-1.5 rounded-[8px] bg-[var(--studio-canvas)] border border-[var(--studio-border)] text-[11px] font-semibold text-[var(--studio-ink)] cursor-pointer"
                                        >
                                          {ORDEN_ZONAS.map((z) => (
                                            <option key={z} value={z}>
                                              {ZONAS[z].corto}
                                            </option>
                                          ))}
                                        </select>
                                        <SelectChevron />
                                      </div>
                                    </div>
                                  ))}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                  <div>
                                    <label className="block text-[10.5px] font-semibold text-[var(--studio-body)] mb-1">
                                      Horario núcleo
                                    </label>
                                    <input
                                      type="text"
                                      value={horarioPersonalizado}
                                      onChange={(e) =>
                                        setHorarioPersonalizado(e.target.value)
                                      }
                                      className={INPUT_CLASS}
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10.5px] font-semibold text-[var(--studio-body)] mb-1">
                                      Días presenciales
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={5}
                                      value={diasMinimosPresenciales}
                                      onChange={(e) =>
                                        setDiasMinimosPresenciales(Number(e.target.value))
                                      }
                                      className={INPUT_CLASS}
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10.5px] font-semibold text-[var(--studio-body)] mb-1">
                                      Presupuesto (Gs.)
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      step={50000}
                                      value={presupuestoSugerido}
                                      onChange={(e) =>
                                        setPresupuestoSugerido(Number(e.target.value))
                                      }
                                      className={INPUT_CLASS}
                                    />
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setPasoWizard(2)}
                              className="px-3.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] font-semibold text-[var(--studio-body)] cursor-pointer"
                            >
                              ← Atrás
                            </button>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={handleFinalizarRegistroEquipo}
                                className="px-3.5 py-2 rounded-[10px] border border-[#6E8B14]/45 bg-[var(--studio-surface)] text-[#495F08] dark:text-[#CBE766] text-[12px] font-semibold cursor-pointer"
                              >
                                Crear espacio ahora
                              </button>
                              <button
                                type="button"
                                onClick={handlePaso3ASumarMiembros}
                                className="px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold cursor-pointer"
                              >
                                Miembros (opcional) →
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* PASO 4: SUMAR INTEGRANTES (SOLO AL CREAR ESPACIO, OPCIONAL) */}
              {pasoWizard === 4 && modoOnboarding === 'CREAR_ESPACIO' && (
                <div className="space-y-4">
                  <div className="px-4 py-3 rounded-[12px] bg-[var(--studio-rail)] border border-[var(--studio-border)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[12.5px] font-bold text-[var(--studio-ink)]">
                        {organizacionNombre} · {nombreEquipo}
                      </p>
                      <p className="text-[11px] text-[var(--studio-muted)]">
                        {ETIQUETA_ROL[regRolCreador]}
                      </p>
                    </div>
                    <span className="text-[10.5px] font-semibold px-2.5 py-1 rounded-full bg-[#B4D927]/15 border border-[#6E8B14]/35 text-[#495F08] dark:text-[#CBE766]">
                      Paso opcional
                    </span>
                  </div>

                  <div className="p-3.5 rounded-[13px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] space-y-3">
                    <div className="space-y-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1">
                          Buscar cuenta registrada (@usuario o correo)
                        </label>
                        <input
                          type="text"
                          value={busquedaIdentificador}
                          onChange={(e) => setBusquedaIdentificador(e.target.value)}
                          placeholder="@ana.lopez o ana@correo.com"
                          className={INPUT_CLASS}
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
                        <div>
                          <label className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1">
                            Modalidad inicial
                          </label>
                          <div className="relative">
                            <select
                              value={mZona}
                              onChange={(e) =>
                                setMZona(e.target.value as ModalidadUbicacion)
                              }
                              className={SELECT_CLASS}
                            >
                              {ORDEN_ZONAS.map((z) => (
                                <option key={z} value={z}>
                                  {ZONAS[z].nombre}
                                </option>
                              ))}
                            </select>
                            <SelectChevron />
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleSumarMiembroRegistrado}
                          className="min-h-[40px] py-2 px-3.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold cursor-pointer transition-colors"
                        >
                          + Añadir
                        </button>
                      </div>
                    </div>

                    {busquedaIdentificador.trim().length >= 3 && (
                      <div
                        className={`px-3 py-2 rounded-[10px] text-[12px] ${
                          cuentaCoincidentePaso3
                            ? 'bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766] border border-[#6E8B14]/40'
                            : 'bg-[var(--studio-elevated)] text-[var(--studio-muted)] border border-[var(--studio-border)]'
                        }`}
                      >
                        {cuentaCoincidentePaso3 ? (
                          <span>
                            Cuenta encontrada:{' '}
                            <strong>{cuentaCoincidentePaso3.nombre}</strong> (@
                            {cuentaCoincidentePaso3.username} ·{' '}
                            {cuentaCoincidentePaso3.especialidad})
                          </span>
                        ) : (
                          <span>
                            Sin coincidencia local. Podés crear el equipo ahora y generar un enlace de invitación desde el panel.
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold text-[var(--studio-muted)]">
                      Integrantes iniciales ({miembrosDraft.length + 1})
                    </p>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      <div className="flex items-center justify-between gap-3 p-2.5 rounded-[10px] bg-[#B4D927]/15 border border-[#6E8B14]/40">
                        <div className="min-w-0">
                          <p className="text-[12.5px] font-bold text-[var(--studio-ink)] truncate">
                            {regNombre} · @{usernameNormalizadoPreview}
                          </p>
                          <p className="text-[11px] text-[var(--studio-body)]">
                            {ETIQUETA_ROL[regRolCreador]}
                          </p>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[#495F08] dark:text-[#CBE766] shrink-0">
                          Titular
                        </span>
                      </div>

                      {miembrosDraft.map((m, idx) => (
                        <div
                          key={m.idUsuario}
                          className="flex items-center justify-between gap-3 p-2.5 rounded-[10px] bg-[var(--studio-canvas)] border border-[var(--studio-border)]"
                        >
                          <div className="min-w-0">
                            <p className="text-[12.5px] font-bold text-[var(--studio-ink)] truncate">
                              {m.nombre}{' '}
                              <span className="text-[var(--studio-muted)] font-normal">
                                (@{m.username})
                              </span>
                            </p>
                            <p className="text-[11px] text-[var(--studio-muted)] truncate">
                              {ZONAS[m.zonaActual ?? 'COWORKING'].corto} ·{' '}
                              {m.horarioHabitual}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setMiembrosDraft((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="text-[11px] font-semibold text-[#B42318] dark:text-rose-300 hover:underline cursor-pointer shrink-0"
                          >
                            Quitar
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="px-3 py-2.5 rounded-[10px] bg-[var(--studio-rail)] border border-[var(--studio-border)] flex items-center gap-2 text-[11px] text-[var(--studio-muted)]">
                    <SittoIcon name="link" className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Al ingresar tendrás disponible un enlace de invitación para sumar más personas en cualquier momento.
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setPasoWizard(3)}
                      className="px-4 py-2 rounded-[10px] border border-[var(--studio-border)] text-[12px] font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] cursor-pointer"
                    >
                      ← Atrás
                    </button>

                    <button
                      type="button"
                      onClick={handleFinalizarRegistroEquipo}
                      className="px-5 py-2.5 rounded-[11px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-semibold cursor-pointer shadow-sm"
                    >
                      {miembrosDraft.length === 0
                        ? 'Omitir y crear equipo →'
                        : `Crear equipo (${miembrosDraft.length + 1}) →`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          </div>
        </div>
      </div>
      </div>
      </div>
    </div>
  );
}
