// ============================================================================
// SITTO ID — DOMINIO PURO: ESTADOS DE CUENTA, KYC, FACTURACIÓN PY Y PRIVACIDAD 3 EJES
// Sin dependencias de Node.js/pg para poder reutilizar tipos y validadores en UI y API.
// ============================================================================

import { validateParaguayRuc } from '@/lib/paraguay-ruc';
import type {
  CompanyRoleDto,
  IamAccountDto,
  IamCompanySummaryDto,
  IamOrgInviteDto,
  IamPendingOrgInviteDto,
  IamActiveSessionDto,
  ZonaDto,
} from '@/iam/iam-postgres.service';

export type SittoAccountStatus =
  | 'ACTIVE'
  | 'PENDING_VERIFICATION'
  | 'LOCKED'
  | 'SUSPENDED'
  | 'DEACTIVATED'
  | 'DELETED';

export type SittoKycStatus =
  | 'UNVERIFIED'
  | 'PENDING_REVIEW'
  | 'VERIFIED'
  | 'REJECTED';

export type SittoKycLevel =
  | 'BASIC'
  | 'VERIFIED_IDENTITY'
  | 'VERIFIED_BUSINESS';

export type SittoPlatformRole =
  | 'USER'
  | 'PLATFORM_OPERATOR'
  | 'PLATFORM_ADMIN';

export type SittoAccountTier = 'PERSONAL' | 'PROFESSIONAL' | 'ENTERPRISE';

export const SITTO_BETA_MAX_WORKSPACES_PER_USER = 2;
export const SITTO_HANDLE_CHANGE_COOLDOWN_DAYS = 14;

export interface HandleChangeCooldownStatus {
  canChange: boolean;
  daysRemaining: number;
  nextAllowedAt: string | null;
}

export function evaluateHandleChangeCooldown(
  handleChangedAt: string | Date | null | undefined,
  nowMs: number = Date.now(),
  cooldownDays: number = SITTO_HANDLE_CHANGE_COOLDOWN_DAYS
): HandleChangeCooldownStatus {
  if (!handleChangedAt) {
    return { canChange: true, daysRemaining: 0, nextAllowedAt: null };
  }
  const changedMs =
    handleChangedAt instanceof Date
      ? handleChangedAt.getTime()
      : Date.parse(String(handleChangedAt));
  if (!Number.isFinite(changedMs)) {
    return { canChange: true, daysRemaining: 0, nextAllowedAt: null };
  }
  const cooldownMs = cooldownDays * 86_400_000;
  const unlockMs = changedMs + cooldownMs;
  if (nowMs >= unlockMs) {
    return { canChange: true, daysRemaining: 0, nextAllowedAt: null };
  }
  const daysRemaining = Math.max(1, Math.ceil((unlockMs - nowMs) / 86_400_000));
  return {
    canChange: false,
    daysRemaining,
    nextAllowedAt: new Date(unlockMs).toISOString(),
  };
}

export type SittoAccountSegment = 'COMPANY' | 'INDIVIDUAL' | 'UNSPECIFIED';

export interface SittoAccountProfiling {
  companyName?: string;
  industry?: string;
  teamSize?: string;
  city?: string;
  roleInCompany?: string;
  occupation?: string;
  primaryGoal?: string;
}

export const SITTO_COMPANY_SECTORS = [
  'Servicios profesionales',
  'Comercio / Retail',
  'Tecnología / Software',
  'Gastronomía / Espacios',
  'Industria / Construcción',
  'Salud / Educación',
  'Otro',
] as const;

export const SITTO_COMPANY_TEAM_SIZES = ['1-5', '6-15', '16-50', '51+'] as const;

export const SITTO_CITIES_PY = [
  'Asunción',
  'Gran Asunción',
  'Ciudad del Este',
  'Encarnación',
  'Otra',
] as const;

export function normalizeAccountSegment(raw: unknown): SittoAccountSegment {
  const upper = String(raw ?? '').trim().toUpperCase();
  if (upper === 'COMPANY' || upper === 'INDIVIDUAL') return upper;
  return 'UNSPECIFIED';
}

export function sanitizeAccountProfiling(raw: unknown): SittoAccountProfiling {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const clean = (k: string, max = 100): string | undefined => {
    const v = typeof obj[k] === 'string' ? obj[k].trim().slice(0, max) : '';
    return v || undefined;
  };
  return {
    companyName: clean('companyName', 120),
    industry: clean('industry', 80),
    teamSize: clean('teamSize', 24),
    city: clean('city', 60),
    roleInCompany: clean('roleInCompany', 80),
    occupation: clean('occupation', 80),
    primaryGoal: clean('primaryGoal', 100),
  };
}

export type SittoSubscriptionPlanCode = 'FREE' | 'CORE' | 'PRO' | 'ENTERPRISE';

export type SittoSubscriptionStatus =
  | 'ACTIVE'
  | 'TRIAL'
  | 'PAST_DUE'
  | 'SUSPENDED'
  | 'CANCELLED';

const PLAN_RANK: Record<SittoSubscriptionPlanCode, number> = {
  FREE: 0,
  CORE: 1,
  PRO: 2,
  ENTERPRISE: 3,
};

export function isPaidSubscriptionPlan(
  planCode: SittoSubscriptionPlanCode | string,
  status: SittoSubscriptionStatus | string
): boolean {
  const cleanPlan = String(planCode ?? 'FREE').toUpperCase();
  const cleanStatus = String(status ?? 'ACTIVE').toUpperCase();
  return (
    (cleanPlan === 'CORE' || cleanPlan === 'PRO' || cleanPlan === 'ENTERPRISE') &&
    (cleanStatus === 'ACTIVE' || cleanStatus === 'TRIAL')
  );
}

export interface SittoProductEntitlementsDto {
  effectivePlanCode: SittoSubscriptionPlanCode;
  effectivePlanStatus: SittoSubscriptionStatus;
  workspacesAccess: boolean;
  /** True si puede crear sociedades ERP propias (plan pago o solicitud aprobada). */
  canCreateErpCompany: boolean;
  /** Máximo de empresas ERP que la cuenta puede crear según su plan o tope personalizado. */
  maxErpCompanies: number;
  /** Tope personalizado acordado comercialmente (null = usa límite base del plan). */
  maxErpCompaniesOverride: number | null;
  /** True si puede ingresar al ERP (puede crear empresa O es miembro invitado activo incluso con plan FREE). */
  canAccessErp: boolean;
  /** Cantidad de membresías ERP activas proyectadas desde adm_iam_sync_outbox. */
  erpMembershipsCount: number;
  /** Alias retrocompatible igual a canAccessErp. */
  erpAccess: boolean;
  erpBlockedReason: string | null;
  paidOrgIds: string[];
  linkedErpOrgIds: string[];
}

export function resolveMaxErpCompaniesForPlan(params: {
  canCreateErpCompany: boolean;
  effectivePlanCode: SittoSubscriptionPlanCode | string;
  approvedRequestedPlan?: SittoSubscriptionPlanCode | string | null;
  overrideLimit?: number | null;
}): number {
  if (!params.canCreateErpCompany) return 0;

  if (
    typeof params.overrideLimit === 'number' &&
    Number.isInteger(params.overrideLimit) &&
    params.overrideLimit >= 1
  ) {
    return params.overrideLimit;
  }

  const plan = String(params.effectivePlanCode ?? 'FREE').toUpperCase();
  if (plan === 'PRO') return 1;
  if (plan === 'CORE' || plan === 'ENTERPRISE') return 2;

  const requested = String(params.approvedRequestedPlan ?? '').toUpperCase();
  if (requested === 'PRO') return 1;
  if (requested === 'CORE' || requested === 'ENTERPRISE') return 2;
  return 1;
}

export type SittoTaxpayerType =
  | 'PERSONA_FISICA'
  | 'PERSONA_JURIDICA'
  | 'NO_CONTRIBUYENTE';

export type SittoDocumentType = 'CI_PY' | 'PASAPORTE' | 'RUC_EMPRESA';

export type SittoConsentKey =
  | 'security_alerts_mandatory'
  | 'telemetry_analytics'
  | 'product_communications'
  | 'ai_assistant_context'
  | 'kyc_document_retention';

export interface SittoAccountStatusMeta {
  status: SittoAccountStatus;
  label: string;
  description: string;
  canLogin: boolean;
  httpStatus: number;
  errorCode: string;
  loginMessage: string;
  recoveryHint: string;
  tone: 'ok' | 'warn' | 'err' | 'muted';
}

export const ACCOUNT_STATUS_META: Record<
  SittoAccountStatus,
  SittoAccountStatusMeta
> = {
  ACTIVE: {
    status: 'ACTIVE',
    label: 'Activa',
    description: 'Identidad operativa con acceso pleno a Sitto ID, Workspaces y Gate ERP.',
    canLogin: true,
    httpStatus: 200,
    errorCode: 'OK',
    loginMessage: 'Cuenta verificada y activa.',
    recoveryHint: 'Mantené tu MFA TOTP habilitado para proteger tus organizaciones.',
    tone: 'ok',
  },
  PENDING_VERIFICATION: {
    status: 'PENDING_VERIFICATION',
    label: 'Pendiente de verificación',
    description: 'Falta confirmar el correo electrónico titular para habilitar el inicio de sesión.',
    canLogin: false,
    httpStatus: 403,
    errorCode: 'IAM_ACCOUNT_PENDING_VERIFICATION',
    loginMessage:
      'Tu cuenta está pendiente de verificación de correo. Confirmá tu correo electrónico antes de iniciar sesión.',
    recoveryHint:
      'Solicitá un nuevo código de verificación desde el flujo de recuperación en /acceso o desde tu bandeja.',
    tone: 'warn',
  },
  LOCKED: {
    status: 'LOCKED',
    label: 'Bloqueada por seguridad',
    description: 'Bloqueo temporal automático tras múltiples intentos fallidos o alerta de seguridad.',
    canLogin: false,
    httpStatus: 423,
    errorCode: 'IAM_ACCOUNT_LOCKED',
    loginMessage:
      'Tu cuenta fue bloqueada temporalmente por seguridad. Recuperá el acceso restableciendo tu contraseña o aguardá el desbloqueo.',
    recoveryHint:
      'Usá "Restablecer contraseña" en /acceso para desbloquear la cuenta de inmediato y rotar credenciales.',
    tone: 'warn',
  },
  SUSPENDED: {
    status: 'SUSPENDED',
    label: 'Suspendida',
    description: 'Acceso suspendido administrativamente por plataforma u organización.',
    canLogin: false,
    httpStatus: 403,
    errorCode: 'IAM_ACCOUNT_SUSPENDED',
    loginMessage:
      'Esta cuenta Sitto ID se encuentra suspendida administrativamente.',
    recoveryHint:
      'Contactá a un Administrador de Plataforma Sitto para revisar el motivo y reactivar la cuenta.',
    tone: 'err',
  },
  DEACTIVATED: {
    status: 'DEACTIVATED',
    label: 'Desactivada',
    description: 'Desactivada voluntariamente por el titular; historial preservado y acceso pausado.',
    canLogin: false,
    httpStatus: 403,
    errorCode: 'IAM_ACCOUNT_DEACTIVATED',
    loginMessage:
      'Tu cuenta Sitto ID fue desactivada voluntariamente. Podés solicitar la reactivación mediante soporte o Administrador de Plataforma.',
    recoveryHint:
      'La desactivación preserva tus registros auditables y bloquea nuevos inicios de sesión.',
    tone: 'muted',
  },
  DELETED: {
    status: 'DELETED',
    label: 'Eliminada',
    description: 'Estado terminal cerrado. No admite inicios de sesión ni reactivación.',
    canLogin: false,
    httpStatus: 403,
    errorCode: 'IAM_ACCOUNT_DELETED',
    loginMessage:
      'Esta cuenta Sitto ID fue dada de baja definitivamente.',
    recoveryHint: 'Creá una nueva cuenta Sitto ID en /acceso?tab=registro si necesitás operar.',
    tone: 'err',
  },
};

export function normalizeAccountStatus(raw: string | null | undefined): SittoAccountStatus {
  const upper = String(raw ?? 'ACTIVE').trim().toUpperCase();
  if (
    upper === 'ACTIVE' ||
    upper === 'PENDING_VERIFICATION' ||
    upper === 'LOCKED' ||
    upper === 'SUSPENDED' ||
    upper === 'DEACTIVATED' ||
    upper === 'DELETED'
  ) {
    return upper;
  }
  return 'SUSPENDED';
}

export function canTransitionAccountStatus(
  fromRaw: SittoAccountStatus,
  toRaw: SittoAccountStatus,
  actorIsPlatformAdmin: boolean
): { allowed: boolean; reason?: string } {
  if (fromRaw === toRaw) {
    return { allowed: true };
  }
  if (fromRaw === 'DELETED') {
    return {
      allowed: false,
      reason: 'Una cuenta en estado DELETED es terminal y no puede reactivarse.',
    };
  }
  if (actorIsPlatformAdmin) {
    return { allowed: true };
  }
  // Transiciones permitidas al propio titular
  if (fromRaw === 'ACTIVE' && toRaw === 'DEACTIVATED') {
    return { allowed: true };
  }
  if (fromRaw === 'PENDING_VERIFICATION' && toRaw === 'ACTIVE') {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Transición ${fromRaw} -> ${toRaw} restringida al Administrador de Plataforma Sitto.`,
  };
}

export interface SittoOrgVisibilitySettings {
  showEmailInProjects: boolean;
  showPhoneInOrganization: boolean;
  showZoneInProjects: boolean;
  showScheduleInProjects: boolean;
  showBioInDirectory: boolean;
  showBillingToOrgAdmins: boolean;
  showKycBadgeInDirectory: boolean;
  showActivityStatus: boolean;
}

export const DEFAULT_ORG_VISIBILITY_SETTINGS: SittoOrgVisibilitySettings = {
  showEmailInProjects: false,
  showPhoneInOrganization: false,
  showZoneInProjects: false,
  showScheduleInProjects: false,
  showBioInDirectory: true,
  showBillingToOrgAdmins: false,
  showKycBadgeInDirectory: true,
  showActivityStatus: true,
};

export function normalizeOrgVisibilitySettings(
  raw?: Partial<SittoOrgVisibilitySettings> | null
): SittoOrgVisibilitySettings {
  return {
    showEmailInProjects:
      raw?.showEmailInProjects !== undefined
        ? Boolean(raw.showEmailInProjects)
        : DEFAULT_ORG_VISIBILITY_SETTINGS.showEmailInProjects,
    showPhoneInOrganization:
      raw?.showPhoneInOrganization !== undefined
        ? Boolean(raw.showPhoneInOrganization)
        : DEFAULT_ORG_VISIBILITY_SETTINGS.showPhoneInOrganization,
    showZoneInProjects:
      raw?.showZoneInProjects !== undefined
        ? Boolean(raw.showZoneInProjects)
        : DEFAULT_ORG_VISIBILITY_SETTINGS.showZoneInProjects,
    showScheduleInProjects:
      raw?.showScheduleInProjects !== undefined
        ? Boolean(raw.showScheduleInProjects)
        : DEFAULT_ORG_VISIBILITY_SETTINGS.showScheduleInProjects,
    showBioInDirectory:
      raw?.showBioInDirectory !== undefined
        ? Boolean(raw.showBioInDirectory)
        : DEFAULT_ORG_VISIBILITY_SETTINGS.showBioInDirectory,
    showBillingToOrgAdmins:
      raw?.showBillingToOrgAdmins !== undefined
        ? Boolean(raw.showBillingToOrgAdmins)
        : DEFAULT_ORG_VISIBILITY_SETTINGS.showBillingToOrgAdmins,
    showKycBadgeInDirectory:
      raw?.showKycBadgeInDirectory !== undefined
        ? Boolean(raw.showKycBadgeInDirectory)
        : DEFAULT_ORG_VISIBILITY_SETTINGS.showKycBadgeInDirectory,
    showActivityStatus:
      raw?.showActivityStatus !== undefined
        ? Boolean(raw.showActivityStatus)
        : DEFAULT_ORG_VISIBILITY_SETTINGS.showActivityStatus,
  };
}

export interface SittoUiPreferences {
  theme: 'DARK' | 'LIGHT';
  density: 'COMFORTABLE' | 'COMPACT';
  textScale: 'NORMAL' | 'LARGE';
}

export const DEFAULT_UI_PREFERENCES: SittoUiPreferences = {
  theme: 'DARK',
  density: 'COMFORTABLE',
  textScale: 'NORMAL',
};

export function normalizeUiPreferences(
  raw?: Partial<SittoUiPreferences> | null
): SittoUiPreferences {
  const theme = raw?.theme === 'LIGHT' ? 'LIGHT' : 'DARK';
  const density = raw?.density === 'COMPACT' ? 'COMPACT' : 'COMFORTABLE';
  const textScale = raw?.textScale === 'LARGE' ? 'LARGE' : 'NORMAL';
  return { theme, density, textScale };
}

export interface SittoNotificationPreferences {
  securityEmails: boolean;
  productUpdates: boolean;
  orgInvites: boolean;
  taskDigest: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: SittoNotificationPreferences = {
  securityEmails: true,
  productUpdates: false,
  orgInvites: true,
  taskDigest: true,
};

export function normalizeNotificationPreferences(
  raw?: Partial<SittoNotificationPreferences> | null
): SittoNotificationPreferences {
  return {
    securityEmails:
      raw?.securityEmails !== undefined ? Boolean(raw.securityEmails) : true,
    productUpdates:
      raw?.productUpdates !== undefined ? Boolean(raw.productUpdates) : false,
    orgInvites:
      raw?.orgInvites !== undefined ? Boolean(raw.orgInvites) : true,
    taskDigest:
      raw?.taskDigest !== undefined ? Boolean(raw.taskDigest) : true,
  };
}

export const AVATAR_ACCENT_PRESETS = [
  '#6E8B14',
  '#243016',
  '#495F08',
  '#0F766E',
  '#B45309',
  '#334155',
] as const;

export const COVER_STYLE_OPTIONS = [
  { id: 'OBSIDIAN_GRID', label: 'Grilla Studio' },
  { id: 'CYPRESS_BAND', label: 'Banda Ciprés' },
  { id: 'MOSS_MINIMAL', label: 'Trazo Moss' },
] as const;

export interface SittoConsentDefinition {
  key: SittoConsentKey;
  title: string;
  description: string;
  mandatory: boolean;
  defaultGranted: boolean;
  dataUsed: string;
}

export const DEFAULT_SITTO_CONSENTS: SittoConsentDefinition[] = [
  {
    key: 'security_alerts_mandatory',
    title: 'Alertas de seguridad, sesiones y auditoría MFA',
    description:
      'Registro indispensable de inicios de sesión, bloqueos por intentos fallidos, cambios de contraseña y verificación TOTP.',
    mandatory: true,
    defaultGranted: true,
    dataUsed: 'IP, agente de usuario, marca temporal y eventos de acceso',
  },
  {
    key: 'telemetry_analytics',
    title: 'Telemetría de rendimiento y estabilidad de producto',
    description:
      'Métricas agregadas de latencia y errores UI para optimizar Sitto ERP y Sitto Workspaces sin exponer contenido comercial.',
    mandatory: false,
    defaultGranted: true,
    dataUsed: 'Tiempos de carga, módulo visitado y versión de navegador',
  },
  {
    key: 'product_communications',
    title: 'Novedades técnicas y cambios de plataforma',
    description:
      'Comunicaciones sobre actualizaciones normativas Paraguay, nuevas funciones y mantenimientos programados.',
    mandatory: false,
    defaultGranted: false,
    dataUsed: 'Correo principal e idioma preferido',
  },
  {
    key: 'ai_assistant_context',
    title: 'Contexto operativo en asistentes internos de Sitto',
    description:
      'Permite utilizar tu rol, área y preferencias de trabajo para personalizar resúmenes dentro de tu sesión autenticada.',
    mandatory: false,
    defaultGranted: false,
    dataUsed: 'Rol funcional, especialidad y preferencias de modalidad',
  },
  {
    key: 'kyc_document_retention',
    title: 'Resguardo cifrado de evidencia KYC y cumplimiento',
    description:
      'Autoriza el almacenamiento cifrado AES-256-GCM de la verificación documental para habilitar funciones corporativas.',
    mandatory: false,
    defaultGranted: true,
    dataUsed: 'Tipo documental, últimos 4 dígitos cifrados y estado KYC',
  },
];

export interface BillingInputPayload {
  taxpayerType: SittoTaxpayerType;
  legalName: string;
  ruc?: string | null;
  fiscalAddress?: string;
  city?: string;
  department?: string;
  countryCode?: string;
  billingEmail?: string | null;
  billingPhone?: string | null;
  invoiceNotes?: string;
}

export interface ValidatedBillingPayload {
  ok: boolean;
  error?: string;
  taxpayerType: SittoTaxpayerType;
  legalName: string;
  ruc: string | null;
  rucDv: string | null;
  fiscalAddress: string;
  city: string;
  department: string;
  countryCode: string;
  billingEmail: string | null;
  billingPhone: string | null;
  invoiceNotes: string;
}

export function validateParaguayBillingInput(
  input: BillingInputPayload
): ValidatedBillingPayload {
  const taxpayerType: SittoTaxpayerType =
    input.taxpayerType === 'PERSONA_FISICA' ||
    input.taxpayerType === 'PERSONA_JURIDICA' ||
    input.taxpayerType === 'NO_CONTRIBUYENTE'
      ? input.taxpayerType
      : 'NO_CONTRIBUYENTE';

  const legalName = (input.legalName ?? '').trim().slice(0, 180);
  const fiscalAddress = (input.fiscalAddress ?? '').trim().slice(0, 240);
  const city = ((input.city ?? '').trim() || 'Asunción').slice(0, 100);
  const department = ((input.department ?? '').trim() || 'Capital').slice(0, 100);
  const countryCode = ((input.countryCode ?? 'PY').trim().toUpperCase().slice(0, 2)) || 'PY';
  const billingEmail = input.billingEmail ? input.billingEmail.trim().toLowerCase().slice(0, 180) : null;
  const billingPhone = input.billingPhone ? input.billingPhone.trim().slice(0, 40) : null;
  const invoiceNotes = (input.invoiceNotes ?? '').trim().slice(0, 500);

  if (billingEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(billingEmail)) {
    return {
      ok: false,
      error: 'El correo de facturación no tiene un formato válido.',
      taxpayerType,
      legalName,
      ruc: null,
      rucDv: null,
      fiscalAddress,
      city,
      department,
      countryCode,
      billingEmail,
      billingPhone,
      invoiceNotes,
    };
  }

  const rawRuc = (input.ruc ?? '').trim().toUpperCase();
  if (taxpayerType === 'PERSONA_JURIDICA' && (!legalName || !rawRuc)) {
    return {
      ok: false,
      error: 'Para Persona Jurídica debés completar Razón Social y RUC paraguayo (BASE-DV).',
      taxpayerType,
      legalName,
      ruc: null,
      rucDv: null,
      fiscalAddress,
      city,
      department,
      countryCode,
      billingEmail,
      billingPhone,
      invoiceNotes,
    };
  }

  let ruc: string | null = null;
  let rucDv: string | null = null;

  if (rawRuc) {
    if (taxpayerType === 'NO_CONTRIBUYENTE') {
      return {
        ok: false,
        error: 'Seleccioná Persona Física o Persona Jurídica para registrar un RUC.',
        taxpayerType,
        legalName,
        ruc: null,
        rucDv: null,
        fiscalAddress,
        city,
        department,
        countryCode,
        billingEmail,
        billingPhone,
        invoiceNotes,
      };
    }
    const rucCheck = validateParaguayRuc(rawRuc);
    if (!rucCheck.valid) {
      return {
        ok: false,
        error: rucCheck.error ?? 'RUC paraguayo inválido.',
        taxpayerType,
        legalName,
        ruc: null,
        rucDv: null,
        fiscalAddress,
        city,
        department,
        countryCode,
        billingEmail,
        billingPhone,
        invoiceNotes,
      };
    }
    ruc = rucCheck.formatted;
    rucDv = String(rucCheck.dvComputed ?? 0);
  }

  return {
    ok: true,
    taxpayerType,
    legalName,
    ruc,
    rucDv,
    fiscalAddress,
    city,
    department,
    countryCode,
    billingEmail,
    billingPhone,
    invoiceNotes,
  };
}

export function maskDocumentNumber(raw: string): string {
  const clean = raw.replace(/\s+/g, '');
  if (!clean) return '••••';
  const last4 = clean.slice(-4);
  return `••••${last4}`;
}

export interface SittoIdBillingDto {
  taxpayerType: SittoTaxpayerType;
  legalName: string;
  ruc: string | null;
  rucDv: string | null;
  fiscalAddress: string;
  city: string;
  department: string;
  countryCode: string;
  billingEmail: string | null;
  billingPhone: string | null;
  invoiceNotes: string;
  updatedAt: string | null;
}

export interface SittoIdKycDto {
  kycId: string | null;
  documentType: SittoDocumentType | null;
  maskedDocument: string | null;
  issuingCountry: string;
  fullLegalName: string;
  birthOrIncorporationDate: string | null;
  requestedLevel: SittoKycLevel;
  status: SittoKycStatus;
  rejectionReason: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
}

export interface SittoIdConsentDto {
  key: SittoConsentKey;
  title: string;
  description: string;
  mandatory: boolean;
  granted: boolean;
  policyVersion: string;
  dataUsed: string;
  updatedAt: string | null;
}

export interface SittoIdThirdPartyGrantDto {
  grantId: string;
  partnerKey: string;
  partnerName: string;
  partnerCategory: string;
  scopes: string[];
  sharedFields: string[];
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
  grantedAt: string;
  lastAccessedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
}

export interface SittoIdAccountSubscriptionDto {
  planCode: 'FREE' | 'CORE' | 'PRO' | 'ENTERPRISE';
  status: 'ACTIVE' | 'TRIAL' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';
  erpAccessEnabled: boolean;
  workspacesAccessEnabled: boolean;
  maxErpCompaniesOverride?: number | null;
  validFrom: string;
  validUntil: string | null;
  activationChannel: string;
  notes: string;
}

export interface SittoIdOrgSubscriptionSnapshotDto {
  orgId: string;
  orgName: string;
  companyCode: string;
  roleInCompany: CompanyRoleDto;
  planCode: 'FREE' | 'CORE' | 'PRO' | 'ENTERPRISE';
  status: 'ACTIVE' | 'TRIAL' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';
  seatLimit: number;
  usedSeatsCount: number;
  maxProjects: number;
  activeProjectsCount: number;
  pricePerSeatPyg: number;
  validUntil: string | null;
  activationChannel: string;
  notes: string;
}

export interface SittoIdStatusHistoryEntryDto {
  historyId: string;
  prevStatus: string | null;
  nextStatus: string;
  reason: string;
  actorHandle: string | null;
  createdAt: string;
}

export interface SittoIdSecurityEventDto {
  eventId: string;
  eventType: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface SittoIdExtendedAccountDto extends IamAccountDto {
  status: SittoAccountStatus;
  statusReason: string;
  statusChangedAt: string | null;
  platformRole: SittoPlatformRole;
  isEmailVerified: boolean;
  emailVerifiedAt: string | null;
  kycStatus: SittoKycStatus;
  kycLevel: SittoKycLevel;
  accountTier: SittoAccountTier;
  locale: string;
  timezoneIana: string;
  createdAt: string;
  handleChangedAt?: string | null;
}

export interface SittoIdFullProfileDto {
  avatarUrl: string | null;
  displayTitle: string;
  avatarAccent: string;
  coverStyle: string;
  bio: string;
  especialidad: string;
  area: string;
  equipoNombre: string;
  zonaPreferida: ZonaDto;
  horarioHabitual: string;
  skills: string[];
  phonePrivate: string | null;
  activeOrgId: string | null;
  privacySettings: SittoOrgVisibilitySettings;
  uiPreferences: SittoUiPreferences;
  notificationPreferences: SittoNotificationPreferences;
  updatedAt: string;
}

export interface SittoIdOverviewDto {
  account: SittoIdExtendedAccountDto;
  profile: SittoIdFullProfileDto;
  billing: SittoIdBillingDto;
  kyc: SittoIdKycDto;
  organizations: IamCompanySummaryDto[];
  pendingInvites: IamPendingOrgInviteDto[];
  subscriptions: {
    personal: SittoIdAccountSubscriptionDto;
    organizations: SittoIdOrgSubscriptionSnapshotDto[];
  };
  entitlements: SittoProductEntitlementsDto;
  sessions: IamActiveSessionDto[];
  currentSessionId: string;
  consents: SittoIdConsentDto[];
  thirdPartyGrants: SittoIdThirdPartyGrantDto[];
  statusHistory: SittoIdStatusHistoryEntryDto[];
  recentSecurityEvents: SittoIdSecurityEventDto[];
  managedOrgInvites?: IamOrgInviteDto[];
}

export interface SittoIdPlatformAccountRowDto {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  email: string;
  status: SittoAccountStatus;
  statusReason: string;
  platformRole: SittoPlatformRole;
  isEmailVerified: boolean;
  mfaEnabled: boolean;
  kycStatus: SittoKycStatus;
  kycLevel: SittoKycLevel;
  accountTier: SittoAccountTier;
  planCode: SittoSubscriptionPlanCode;
  planStatus: SittoSubscriptionStatus;
  orgsCount: number;
  lastLoginAt: string | null;
  createdAt: string;
}

export function resolveProductEntitlements(params: {
  accountStatus?: SittoAccountStatus;
  personal: Pick<
    SittoIdAccountSubscriptionDto,
    'planCode' | 'status' | 'erpAccessEnabled' | 'workspacesAccessEnabled' | 'maxErpCompaniesOverride'
  >;
  organizations: Array<
    Pick<SittoIdOrgSubscriptionSnapshotDto, 'orgId' | 'planCode' | 'status'>
  >;
  linkedErpOrgIds: string[];
  approvedErpAccessRequest?: boolean;
  approvedRequestedPlan?: SittoSubscriptionPlanCode | string | null;
  activeErpCompanyIds?: number[];
}): SittoProductEntitlementsDto {
  const accountActive = (params.accountStatus ?? 'ACTIVE') === 'ACTIVE';
  const paidPersonal = isPaidSubscriptionPlan(
    params.personal.planCode,
    params.personal.status
  );
  const paidOrgIds = params.organizations
    .filter((o) => isPaidSubscriptionPlan(o.planCode, o.status))
    .map((o) => o.orgId);

  let effectivePlanCode: SittoSubscriptionPlanCode = params.personal.planCode;
  let effectivePlanStatus: SittoSubscriptionStatus = params.personal.status;

  for (const orgSub of params.organizations) {
    const orgActive = orgSub.status === 'ACTIVE' || orgSub.status === 'TRIAL';
    if (!orgActive) continue;
    const currentActive =
      effectivePlanStatus === 'ACTIVE' || effectivePlanStatus === 'TRIAL';
    if (
      !currentActive ||
      PLAN_RANK[orgSub.planCode] > PLAN_RANK[effectivePlanCode]
    ) {
      effectivePlanCode = orgSub.planCode;
      effectivePlanStatus = orgSub.status;
    }
  }

  const workspacesAccess =
    accountActive && params.personal.workspacesAccessEnabled !== false;
  const personalSubActive =
    params.personal.status === 'ACTIVE' || params.personal.status === 'TRIAL';
  const explicitPersonalErp =
    personalSubActive && Boolean(params.personal.erpAccessEnabled);
  const erpMembershipsCount = Array.isArray(params.activeErpCompanyIds)
    ? new Set(params.activeErpCompanyIds.filter((n) => Number.isInteger(n) && n > 0)).size
    : 0;

  const canCreateErpCompany =
    accountActive &&
    (paidPersonal ||
      explicitPersonalErp ||
      paidOrgIds.length > 0 ||
      Boolean(params.approvedErpAccessRequest));

  const canAccessErp = accountActive && (canCreateErpCompany || erpMembershipsCount > 0);
  const erpAccess = canAccessErp;
  const maxErpCompaniesOverride =
    typeof params.personal.maxErpCompaniesOverride === 'number' &&
    Number.isInteger(params.personal.maxErpCompaniesOverride) &&
    params.personal.maxErpCompaniesOverride >= 1
      ? params.personal.maxErpCompaniesOverride
      : null;
  const maxErpCompanies = resolveMaxErpCompaniesForPlan({
    canCreateErpCompany,
    effectivePlanCode,
    approvedRequestedPlan: params.approvedRequestedPlan,
    overrideLimit: maxErpCompaniesOverride,
  });

  return {
    effectivePlanCode,
    effectivePlanStatus,
    workspacesAccess,
    canCreateErpCompany,
    maxErpCompanies,
    maxErpCompaniesOverride,
    canAccessErp,
    erpMembershipsCount,
    erpAccess,
    erpBlockedReason: canAccessErp
      ? null
      : 'Tu cuenta Sitto ID aún no tiene acceso habilitado a Sitto ERP. Solicitá acceso para crear tu empresa o canjeá una invitación de una empresa existente.',
    paidOrgIds,
    linkedErpOrgIds: params.linkedErpOrgIds,
  };
}
