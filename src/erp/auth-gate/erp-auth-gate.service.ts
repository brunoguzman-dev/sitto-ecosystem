// ============================================================================
// SITTO ERP — COMPANY & TOKEN GATE + TENANT ACCESS CONTROL (Doc 18)
// Validación criptográfica JWKS contra Sitto ID (`aud=sitto-erp-gate`),
// emisión de sesiones aisladas (`aud=sitto-erp`, `tid`), anti-enumeración,
// Step-Up Auth (MFA / Entra ID), tokens de invitación y Back-Channel Logout.
// CERO acoplamiento con otros productos del ecosistema.
// ============================================================================

import {
  generateEs256SigningKeyPair,
  generateUuidV7,
  randomBase64Url,
  randomBytes,
  sha256Hex,
  signJwtEs256,
  verifyHmacSha256Hex,
  verifyJwtWithJwks,
} from '@/iam/crypto';
import type { IamJwtClaims, IamPublicJwk } from '@/iam/types';
import { isIpAllowedByPolicy } from './cidr';
import {
  ErpGateError,
  type AdmCompanyAccessInviteRecord,
  type AdmCompanyAuthPolicyRecord,
  type AdmCompanyInviteRedemptionRecord,
  type AdmCompanyRecord,
  type AdmErpSessionRecord,
  type AdmErpUserRecord,
  type ErpAuthMethod,
  type ErpInviteType,
  type ErpLicenseType,
  type ErpRlsContext,
  type ErpSessionJwtClaims,
} from './types';

export interface ErpAuthGateOptions {
  iamIssuer?: string;
  erpIssuer?: string;
  iamBaseUrl?: string;
  minAntiEnumDelayMs?: number;
  backchannelWebhookSecret: string;
  getIamJwks: () => Promise<{ keys: IamPublicJwk[] }>;
}

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function generateHighEntropyInviteToken(): string {
  // 4 bloques x 4 chars base32 (5 bits/char) = 80 bits reales de entropía CSPRNG
  const bytes = randomBytes(16);
  const chars: string[] = [];
  for (let i = 0; i < 16; i++) {
    chars.push(INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length]);
  }
  return `SITTO-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}-${chars.slice(12, 16).join('')}`;
}

function normalizeCompanySlug(raw: string): string {
  return raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export class ErpAuthGateService {
  private readonly iamIssuer: string;
  private readonly erpIssuer: string;
  private readonly iamBaseUrl: string;
  private readonly minAntiEnumDelayMs: number;
  private readonly backchannelWebhookSecret: string;
  private readonly getIamJwks: () => Promise<{ keys: IamPublicJwk[] }>;

  private companies: AdmCompanyRecord[] = [];
  private erpUsers: AdmErpUserRecord[] = [];
  private authPolicies: AdmCompanyAuthPolicyRecord[] = [];
  private invites: AdmCompanyAccessInviteRecord[] = [];
  private redemptions: AdmCompanyInviteRedemptionRecord[] = [];
  private erpSessions: AdmErpSessionRecord[] = [];

  private inviteRateWindow = new Map<string, number[]>();
  private erpSigningKey: {
    kid: string;
    publicJwk: IamPublicJwk;
    privateJwk: JsonWebKey;
  } | null = null;
  private initPromise: Promise<void> | null = null;

  private companySeq = 1;
  private userSeq = 1;
  private redemptionSeq = 1;

  // Datos de negocio de demostración por compañía para probar aislamiento multi-pestaña en API
  private sampleInvoicesByCompany = new Map<string, { invoiceId: string; totalMinor: number }[]>();

  constructor(options: ErpAuthGateOptions) {
    this.iamIssuer = options.iamIssuer ?? 'https://iam.sitto.app';
    this.erpIssuer = options.erpIssuer ?? 'https://erp.sitto.app';
    this.iamBaseUrl = options.iamBaseUrl ?? 'https://iam.sitto.app';
    this.minAntiEnumDelayMs = options.minAntiEnumDelayMs ?? 150;
    this.backchannelWebhookSecret = options.backchannelWebhookSecret;
    this.getIamJwks = options.getIamJwks;
  }

  async ensureInitialized(): Promise<void> {
    if (this.erpSigningKey) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        this.erpSigningKey = await generateEs256SigningKeyPair('sitto-erp-2026-01');
      })();
    }
    await this.initPromise;
  }

  async getErpPublicJwks(): Promise<{ keys: IamPublicJwk[] }> {
    await this.ensureInitialized();
    return { keys: this.erpSigningKey ? [this.erpSigningKey.publicJwk] : [] };
  }

  private extractBearer(authorizationHeader?: string | null): string | null {
    if (!authorizationHeader) return null;
    const trimmed = authorizationHeader.trim();
    if (!trimmed.toLowerCase().startsWith('bearer ')) return null;
    return trimmed.slice(7).trim() || null;
  }

  /**
   * Middleware RequireSittoGateAuth: acepta únicamente JWT emitido por Sitto ID con `aud === 'sitto-erp-gate'`.
   */
  async requireSittoGateAuth(authorizationHeader?: string | null): Promise<IamJwtClaims> {
    const token = this.extractBearer(authorizationHeader);
    if (!token) {
      throw new ErpGateError(
        401,
        'AUTH_SITTO_GATE_TOKEN_REQUIRED',
        'Autenticación en Sitto ID requerida antes de acceder al Gate ERP.'
      );
    }

    const jwks = await this.getIamJwks();
    const res = await verifyJwtWithJwks<IamJwtClaims>(token, jwks, {
      expectedIssuer: this.iamIssuer,
      expectedAudience: 'sitto-erp-gate',
    });
    if (!res.valid) {
      throw new ErpGateError(
        401,
        'AUTH_SITTO_GATE_TOKEN_REQUIRED',
        `Token de Sitto ID Gate inválido (${res.reason}).`
      );
    }
    return res.claims;
  }

  /**
   * Middleware RequireErpTenantAuth: obligatorio en todos los endpoints operativos ERP.
   * Valida `iss`, `aud === 'sitto-erp'`, estado activo de sesión/usuario/empresa y coincidencia `X-Company-Id` vs `jwt.tid`.
   */
  async requireErpTenantAuth(params: {
    authorizationHeader?: string | null;
    headerCompanyId?: string | null;
    selectedBranchId?: string | null;
  }): Promise<{
    claims: ErpSessionJwtClaims;
    user: AdmErpUserRecord;
    company: AdmCompanyRecord;
    rlsContext: ErpRlsContext;
  }> {
    await this.ensureInitialized();
    const token = this.extractBearer(params.authorizationHeader);
    if (!token) {
      throw new ErpGateError(
        401,
        'AUTH_ERP_TENANT_TOKEN_REQUIRED',
        'Se requiere un token de sesión ERP emitido para tu empresa.'
      );
    }

    const erpJwks = await this.getErpPublicJwks();
    const verified = await verifyJwtWithJwks<ErpSessionJwtClaims>(token, erpJwks, {
      expectedIssuer: this.erpIssuer,
      expectedAudience: 'sitto-erp',
    });

    if (!verified.valid) {
      throw new ErpGateError(
        401,
        'AUTH_ERP_TENANT_TOKEN_REQUIRED',
        `Token ERP rechazado (${verified.reason}).`
      );
    }

    const claims = verified.claims;
    const session = this.erpSessions.find((s) => s.sessionId === claims.sid);
    if (!session || session.isRevoked || Date.parse(session.expiresAt) <= Date.now()) {
      throw new ErpGateError(
        401,
        'AUTH_ERP_SESSION_REVOKED',
        'La sesión ERP fue revocada o expiró.'
      );
    }

    const company = this.companies.find((c) => c.companyId === claims.tid);
    if (!company || company.status !== 'ACTIVE') {
      throw new ErpGateError(
        401,
        'AUTH_ERP_SESSION_REVOKED',
        'La empresa ERP no se encuentra activa.'
      );
    }

    const user = this.erpUsers.find(
      (u) => u.userId === claims.uid && u.companyId === claims.tid
    );
    if (!user || !user.isActive) {
      throw new ErpGateError(
        401,
        'AUTH_ERP_SESSION_REVOKED',
        'Tu acceso a esta empresa fue desactivado.'
      );
    }

    // Protección Multi-Pestaña: X-Company-Id DEBE coincidir exactamente con claims.tid
    if (
      params.headerCompanyId !== undefined &&
      params.headerCompanyId !== null &&
      String(params.headerCompanyId).trim() !== '' &&
      String(params.headerCompanyId).trim() !== String(claims.tid)
    ) {
      throw new ErpGateError(
        409,
        'ERP_TENANT_CONTEXT_MISMATCH',
        'El contexto de empresa de la pestaña (X-Company-Id) no coincide con el token activo.'
      );
    }

    session.lastActivityAt = new Date().toISOString();
    const branchId =
      params.selectedBranchId && user.allowedBranchIds.includes(params.selectedBranchId)
        ? params.selectedBranchId
        : user.defaultBranchId;

    return {
      claims,
      user,
      company,
      rlsContext: {
        currentCompanyId: claims.tid,
        currentUserId: claims.uid,
        currentBranchId: branchId,
        sqlSetLocalStatements: [
          `SET LOCAL app.current_company_id = '${claims.tid}';`,
          `SET LOCAL app.current_user_id = '${claims.uid}';`,
          `SET LOCAL app.current_branch_id = '${branchId}';`,
        ],
      },
    };
  }

  listMyCompanies(gateClaims: IamJwtClaims) {
    const memberships = this.erpUsers.filter(
      (u) => u.sittoAccountId === gateClaims.sub && u.isActive
    );
    return memberships
      .map((u) => {
        const company = this.companies.find(
          (c) => c.companyId === u.companyId && c.status === 'ACTIVE'
        );
        if (!company) return null;
        return {
          companyId: company.companyId,
          companyCode: company.companyCode,
          legalName: company.legalName,
          userCode: u.userCode,
          isSuperuser: u.isSuperuser,
          licenseType: u.licenseType,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }

  async createCompany(
    gateClaims: IamJwtClaims,
    params: {
      companyCode: string;
      legalName: string;
      requireMfaInErp?: boolean;
      clientIp?: string;
      userAgent?: string;
    }
  ) {
    await this.ensureInitialized();
    const code = normalizeCompanySlug(params.companyCode || params.legalName);
    const legalName = params.legalName.trim();
    if (!code || code.length < 2) {
      throw new ErpGateError(422, 'ERP_INVALID_COMPANY_CODE', 'Código de empresa inválido.');
    }
    if (legalName.length < 2) {
      throw new ErpGateError(422, 'ERP_INVALID_LEGAL_NAME', 'Nombre legal de empresa requerido.');
    }
    if (this.companies.some((c) => c.companyCode === code)) {
      throw new ErpGateError(409, 'ERP_COMPANY_CODE_TAKEN', `El código '${code}' ya está en uso.`);
    }

    const nowIso = new Date().toISOString();
    const companyId = String(100 + this.companySeq++);
    const userId = String(10 + this.userSeq++);

    const company: AdmCompanyRecord = {
      companyId,
      companyCode: code,
      legalName,
      status: 'ACTIVE',
      baseCurrency: 'PYG',
      createdAt: nowIso,
    };
    this.companies.push(company);

    const adminUser: AdmErpUserRecord = {
      userId,
      companyId,
      sittoAccountId: gateClaims.sub,
      sittoHandleCached: `@${gateClaims.handle}`,
      userCode: gateClaims.handle,
      fullName: gateClaims.name,
      email: gateClaims.email,
      isSuperuser: true,
      permissions: ['ADM.USER.MANAGE', 'ADM.AUTH.MANAGE', 'FIN.GL.READ', 'SLS.INV.WRITE'],
      groupIds: ['GRP_ADMIN'],
      defaultBranchId: '1',
      allowedBranchIds: ['1'],
      employeeId: null,
      licenseType: 'PROFESSIONAL',
      isActive: true,
      linkedAt: nowIso,
    };
    this.erpUsers.push(adminUser);

    const policy: AdmCompanyAuthPolicyRecord = {
      companyId,
      allowedAuthMethods: ['PASSWORD', 'GOOGLE', 'MICROSOFT_ENTRA', 'ATLASSIAN'],
      allowedEntraTenantId: null,
      allowedAtlassianCloudId: null,
      allowedEmailDomains: [],
      requireVerifiedEmail: false,
      requireMfaInErp: params.requireMfaInErp ?? false,
      ipAllowlist: [],
      erpAccessTokenTtlSec: 900,
      erpSessionMaxHours: 12,
      allowCompanyCodeLookup: true,
      updatedAt: nowIso,
      updatedBy: userId,
    };
    this.authPolicies.push(policy);

    return this.issueErpSessionResponse({
      company,
      user: adminUser,
      gateClaims,
      policy,
      clientIp: params.clientIp ?? null,
      userAgent: params.userAgent ?? null,
    });
  }

  async enterCompany(
    gateClaims: IamJwtClaims,
    params: {
      companyCode: string;
      clientIp?: string;
      userAgent?: string;
    }
  ) {
    await this.ensureInitialized();
    const startedAtMs = Date.now();
    const code = normalizeCompanySlug(params.companyCode);
    const company = this.companies.find(
      (c) => c.companyCode === code && c.status === 'ACTIVE'
    );
    const policy = company
      ? this.authPolicies.find((p) => p.companyId === company.companyId)
      : undefined;
    const user = company
      ? this.erpUsers.find(
          (u) =>
            u.companyId === company.companyId &&
            u.sittoAccountId === gateClaims.sub &&
            u.isActive
        )
      : undefined;

    // Anti-enumeración: empresa inexistente, lookup deshabilitado o sin membresía devuelven exactamente el mismo 403 con retardo >= 150ms
    if (!company || (policy && !policy.allowCompanyCodeLookup) || !user) {
      const remaining = this.minAntiEnumDelayMs - (Date.now() - startedAtMs);
      if (remaining > 0) await sleep(remaining);
      throw new ErpGateError(
        403,
        'ERP_COMPANY_ACCESS_DENIED',
        'No se encontró la empresa o tu cuenta Sitto ID no tiene acceso autorizado. Solicita un token de invitación a tu administrador.'
      );
    }

    const effectivePolicy = policy ?? this.createDefaultPolicyRecord(company.companyId, user.userId);
    this.validateCompanyPolicies({
      policy: effectivePolicy,
      gateClaims,
      clientIp: params.clientIp ?? null,
    });

    user.sittoHandleCached = `@${gateClaims.handle}`;
    return this.issueErpSessionResponse({
      company,
      user,
      gateClaims,
      policy: effectivePolicy,
      clientIp: params.clientIp ?? null,
      userAgent: params.userAgent ?? null,
    });
  }

  async redeemInvite(
    gateClaims: IamJwtClaims,
    params: {
      inviteToken: string;
      clientIp?: string;
      userAgent?: string;
    }
  ) {
    await this.ensureInitialized();
    const rateKey = `${gateClaims.sub}:${params.clientIp ?? 'ip'}`;
    const nowMs = Date.now();
    const history = (this.inviteRateWindow.get(rateKey) ?? []).filter(
      (ts) => nowMs - ts < 15 * 60_000
    );
    if (history.length >= 5) {
      throw new ErpGateError(
        429,
        'ERP_INVITE_RATE_LIMIT',
        'Demasiados intentos de canje de token. Intentá nuevamente en 15 minutos.'
      );
    }

    const cleanToken = params.inviteToken.trim().toUpperCase();
    const codeHash = await sha256Hex(cleanToken);
    const invite = this.invites.find((i) => i.inviteCodeHash === codeHash);
    if (!invite) {
      history.push(nowMs);
      this.inviteRateWindow.set(rateKey, history);
      throw new ErpGateError(
        404,
        'ERP_INVITE_INVALID',
        'Token de invitación inválido.'
      );
    }

    if (invite.status === 'REVOKED') {
      throw new ErpGateError(403, 'ERP_INVITE_REVOKED', 'El token de invitación fue revocado.');
    }
    if (Date.parse(invite.expiresAt) <= nowMs || invite.status === 'EXPIRED') {
      invite.status = 'EXPIRED';
      throw new ErpGateError(410, 'ERP_INVITE_EXPIRED', 'El token de invitación ha expirado.');
    }
    if (invite.status === 'REDEEMED' || invite.currentUses >= invite.maxUses) {
      throw new ErpGateError(
        409,
        'ERP_INVITE_ALREADY_REDEEMED',
        'Este token de invitación ya fue utilizado.'
      );
    }

    const company = this.companies.find(
      (c) => c.companyId === invite.companyId && c.status === 'ACTIVE'
    );
    if (!company) {
      throw new ErpGateError(403, 'ERP_COMPANY_ACCESS_DENIED', 'Empresa inactiva.');
    }

    const policy =
      this.authPolicies.find((p) => p.companyId === company.companyId) ??
      this.createDefaultPolicyRecord(company.companyId, '0');

    // Validación de invitación nominativa vs cuenta Sitto ID activa
    if (invite.inviteType === 'PERSONAL') {
      const emailOk =
        !invite.targetEmail ||
        invite.targetEmail.toLowerCase() === gateClaims.email.toLowerCase();
      const handleOk =
        !invite.targetHandle ||
        invite.targetHandle.toLowerCase().replace(/^@/, '') === gateClaims.handle.toLowerCase();
      if (!emailOk || !handleOk) {
        invite.failedAttempts += 1;
        if (invite.failedAttempts >= 5) {
          invite.status = 'REVOKED';
        }
        history.push(nowMs);
        this.inviteRateWindow.set(rateKey, history);
        throw new ErpGateError(
          403,
          'ERP_INVITE_ACCOUNT_MISMATCH',
          'Esta invitación nominativa fue emitida para otra cuenta Sitto ID.'
        );
      }
    } else if (invite.inviteType === 'TEAM_TOKEN' && policy.allowedEmailDomains.length > 0) {
      const domain = gateClaims.email.split('@')[1]?.toLowerCase() ?? '';
      if (!policy.allowedEmailDomains.map((d) => d.toLowerCase()).includes(domain)) {
        throw new ErpGateError(
          403,
          'ERP_EMAIL_DOMAIN_NOT_ALLOWED',
          'Tu correo Sitto ID no pertenece a los dominios autorizados por esta empresa.'
        );
      }
    }

    this.validateCompanyPolicies({
      policy,
      gateClaims,
      clientIp: params.clientIp ?? null,
    });

    const alreadyRedeemedByUser = this.redemptions.some(
      (r) => r.inviteId === invite.inviteId && r.sittoAccountId === gateClaims.sub
    );
    if (alreadyRedeemedByUser) {
      throw new ErpGateError(
        409,
        'ERP_INVITE_ALREADY_REDEEMED',
        'Tu cuenta ya canjeó esta invitación.'
      );
    }

    let user = this.erpUsers.find(
      (u) => u.companyId === company.companyId && u.sittoAccountId === gateClaims.sub
    );
    const nowIso = new Date().toISOString();

    if (!user) {
      user = {
        userId: String(10 + this.userSeq++),
        companyId: company.companyId,
        sittoAccountId: gateClaims.sub,
        sittoHandleCached: `@${gateClaims.handle}`,
        userCode: invite.presetUserCode || gateClaims.handle,
        fullName: gateClaims.name,
        email: gateClaims.email,
        isSuperuser: false,
        permissions:
          invite.presetLicenseType === 'LIMITED'
            ? ['FIN.GL.READ']
            : ['FIN.GL.READ', 'SLS.INV.WRITE'],
        groupIds: [...invite.presetGroupIds],
        defaultBranchId: invite.presetBranchIds[0] ?? '1',
        allowedBranchIds:
          invite.presetBranchIds.length > 0 ? [...invite.presetBranchIds] : ['1'],
        employeeId: invite.presetEmployeeId,
        licenseType:
          invite.inviteType === 'TEAM_TOKEN' ? 'LIMITED' : invite.presetLicenseType,
        isActive: true,
        linkedAt: nowIso,
      };
      this.erpUsers.push(user);
    } else {
      user.isActive = true;
      user.sittoHandleCached = `@${gateClaims.handle}`;
    }

    this.redemptions.push({
      redemptionId: this.redemptionSeq++,
      inviteId: invite.inviteId,
      companyId: company.companyId,
      sittoAccountId: gateClaims.sub,
      createdErpUserId: user.userId,
      redeemedIp: params.clientIp ?? null,
      redeemedAt: nowIso,
    });

    invite.currentUses += 1;
    if (invite.currentUses >= invite.maxUses) {
      invite.status = 'REDEEMED';
    }

    return this.issueErpSessionResponse({
      company,
      user,
      gateClaims,
      policy,
      clientIp: params.clientIp ?? null,
      userAgent: params.userAgent ?? null,
    });
  }

  private validateCompanyPolicies(params: {
    policy: AdmCompanyAuthPolicyRecord;
    gateClaims: IamJwtClaims;
    clientIp: string | null;
  }) {
    const { policy, gateClaims, clientIp } = params;

    if (policy.requireVerifiedEmail && !gateClaims.email_verified) {
      throw new ErpGateError(
        403,
        'ERP_VERIFIED_EMAIL_REQUIRED',
        'La empresa exige que tu correo en Sitto ID esté verificado.'
      );
    }

    if (policy.allowedEmailDomains.length > 0) {
      const domain = gateClaims.email.split('@')[1]?.toLowerCase() ?? '';
      if (!policy.allowedEmailDomains.map((d) => d.toLowerCase()).includes(domain)) {
        throw new ErpGateError(
          403,
          'ERP_EMAIL_DOMAIN_NOT_ALLOWED',
          'El dominio de tu correo no está autorizado por las políticas de esta empresa.'
        );
      }
    }

    if (!isIpAllowedByPolicy(clientIp, policy.ipAllowlist)) {
      throw new ErpGateError(
        403,
        'ERP_IP_NOT_ALLOWED',
        'Acceso bloqueado: tu dirección IP no figura en la lista corporativa permitida.'
      );
    }

    const requiredActions: string[] = [];
    const methodAllowed = policy.allowedAuthMethods.includes(gateClaims.auth_method);
    if (!methodAllowed) {
      if (policy.allowedAuthMethods.includes('MICROSOFT_ENTRA')) {
        requiredActions.push('MICROSOFT_ENTRA');
      } else {
        requiredActions.push(policy.allowedAuthMethods[0] ?? 'SSO');
      }
    }

    if (
      gateClaims.auth_method === 'MICROSOFT_ENTRA' &&
      policy.allowedEntraTenantId &&
      gateClaims.idp_tid !== policy.allowedEntraTenantId
    ) {
      throw new ErpGateError(
        403,
        'ERP_ENTRA_TENANT_MISMATCH',
        'El Tenant corporativo de Microsoft Entra ID no coincide con la configuración de esta empresa.'
      );
    }

    if (
      gateClaims.auth_method === 'ATLASSIAN' &&
      policy.allowedAtlassianCloudId &&
      gateClaims.idp_tid !== policy.allowedAtlassianCloudId
    ) {
      throw new ErpGateError(
        403,
        'ERP_ATLASSIAN_CLOUD_MISMATCH',
        'El Cloud ID de Atlassian no coincide con el autorizado para esta empresa.'
      );
    }

    if (policy.requireMfaInErp && !gateClaims.mfa_verified) {
      requiredActions.push('MFA_TOTP');
    }

    if (requiredActions.length > 0) {
      const providerSlug = requiredActions.includes('MICROSOFT_ENTRA')
        ? 'microsoft'
        : 'google';
      throw new ErpGateError(
        403,
        'ERP_STEP_UP_REQUIRED',
        'La política de seguridad de la empresa exige autenticación adicional (SSO corporativo / MFA).',
        {
          requiredActions,
          stepUpAuthorizeUrl: `${this.iamBaseUrl}/api/v1/iam/oauth/${providerSlug}/start?client_id=sitto-erp&acr_values=mfa`,
        }
      );
    }
  }

  private async issueErpSessionResponse(params: {
    company: AdmCompanyRecord;
    user: AdmErpUserRecord;
    gateClaims: IamJwtClaims;
    policy: AdmCompanyAuthPolicyRecord;
    clientIp: string | null;
    userAgent: string | null;
  }) {
    if (!this.erpSigningKey) {
      throw new ErpGateError(500, 'ERP_SIGNING_KEY_MISSING', 'Clave ERP no inicializada.');
    }

    const sessionId = generateUuidV7();
    const rawErpRefresh = randomBase64Url(32);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const iat = Math.floor(nowMs / 1000);
    const exp = iat + params.policy.erpAccessTokenTtlSec;

    const sessionRecord: AdmErpSessionRecord = {
      sessionId,
      companyId: params.company.companyId,
      userId: params.user.userId,
      sittoAccountId: params.gateClaims.sub,
      authMethodUsed: params.gateClaims.auth_method,
      mfaVerified: params.gateClaims.mfa_verified,
      ipAddress: params.clientIp,
      userAgent: params.userAgent,
      refreshTokenHashSha256: await sha256Hex(rawErpRefresh),
      isRevoked: false,
      revokedReason: null,
      expiresAt: new Date(
        nowMs + params.policy.erpSessionMaxHours * 60 * 60 * 1000
      ).toISOString(),
      lastActivityAt: nowIso,
      createdAt: nowIso,
    };
    this.erpSessions.push(sessionRecord);

    const claims: ErpSessionJwtClaims = {
      iss: this.erpIssuer,
      aud: 'sitto-erp',
      sub: params.gateClaims.sub,
      tid: params.company.companyId,
      uid: params.user.userId,
      sid: sessionId,
      iat,
      exp,
      jti: generateUuidV7(),
      handle: params.gateClaims.handle,
      user_code: params.user.userCode,
      auth_method: params.gateClaims.auth_method,
      mfa_verified: params.gateClaims.mfa_verified,
      default_branch_id: params.user.defaultBranchId,
      allowed_branch_ids: params.user.allowedBranchIds,
    };

    const erpAccessToken = await signJwtEs256(
      claims,
      this.erpSigningKey.kid,
      this.erpSigningKey.privateJwk
    );

    return {
      erpAccessToken,
      erpRefreshToken: rawErpRefresh,
      tokenType: 'Bearer' as const,
      expiresIn: params.policy.erpAccessTokenTtlSec,
      company: {
        companyId: params.company.companyId,
        companyCode: params.company.companyCode,
        legalName: params.company.legalName,
      },
      user: {
        erpUserId: params.user.userId,
        userCode: params.user.userCode,
        sittoHandle: params.user.sittoHandleCached,
        isSuperuser: params.user.isSuperuser,
        defaultBranchId: params.user.defaultBranchId,
        allowedBranchIds: params.user.allowedBranchIds,
      },
      claims,
    };
  }

  async refreshErpSession(rawErpRefreshToken: string) {
    await this.ensureInitialized();
    const hash = await sha256Hex(rawErpRefreshToken.trim());
    const session = this.erpSessions.find((s) => s.refreshTokenHashSha256 === hash);
    if (!session || session.isRevoked || Date.parse(session.expiresAt) <= Date.now()) {
      throw new ErpGateError(
        401,
        'AUTH_ERP_SESSION_REVOKED',
        'La sesión ERP expiró o fue revocada.'
      );
    }

    const company = this.companies.find(
      (c) => c.companyId === session.companyId && c.status === 'ACTIVE'
    );
    const user = this.erpUsers.find(
      (u) => u.userId === session.userId && u.companyId === session.companyId && u.isActive
    );
    if (!company || !user || !this.erpSigningKey) {
      throw new ErpGateError(401, 'AUTH_ERP_SESSION_REVOKED', 'Acceso revocado.');
    }

    const policy =
      this.authPolicies.find((p) => p.companyId === company.companyId) ??
      this.createDefaultPolicyRecord(company.companyId, user.userId);

    const nextRefresh = randomBase64Url(32);
    session.refreshTokenHashSha256 = await sha256Hex(nextRefresh);
    session.lastActivityAt = new Date().toISOString();

    const iat = Math.floor(Date.now() / 1000);
    const claims: ErpSessionJwtClaims = {
      iss: this.erpIssuer,
      aud: 'sitto-erp',
      sub: user.sittoAccountId,
      tid: company.companyId,
      uid: user.userId,
      sid: session.sessionId,
      iat,
      exp: iat + policy.erpAccessTokenTtlSec,
      jti: generateUuidV7(),
      handle: user.sittoHandleCached.replace(/^@/, ''),
      user_code: user.userCode,
      auth_method: session.authMethodUsed,
      mfa_verified: session.mfaVerified,
      default_branch_id: user.defaultBranchId,
      allowed_branch_ids: user.allowedBranchIds,
    };

    const erpAccessToken = await signJwtEs256(
      claims,
      this.erpSigningKey.kid,
      this.erpSigningKey.privateJwk
    );

    return {
      erpAccessToken,
      erpRefreshToken: nextRefresh,
      tokenType: 'Bearer' as const,
      expiresIn: policy.erpAccessTokenTtlSec,
    };
  }

  async switchCompany(
    currentClaims: ErpSessionJwtClaims | IamJwtClaims,
    params: {
      companyCode: string;
      clientIp?: string;
      userAgent?: string;
    }
  ) {
    const pseudoGateClaims: IamJwtClaims =
      'tid' in currentClaims
        ? {
            iss: this.iamIssuer,
            sub: currentClaims.sub,
            aud: 'sitto-erp-gate',
            iat: currentClaims.iat,
            exp: currentClaims.exp,
            jti: currentClaims.jti,
            handle: currentClaims.handle,
            name: currentClaims.user_code,
            email:
              this.erpUsers.find((u) => u.sittoAccountId === currentClaims.sub)?.email ??
              '',
            email_verified: true,
            amr: [currentClaims.auth_method],
            auth_method: currentClaims.auth_method,
            idp_tid: null,
            mfa_verified: currentClaims.mfa_verified,
          }
        : currentClaims;

    return this.enterCompany(pseudoGateClaims, params);
  }

  logoutErpSession(sessionId: string): { revoked: boolean } {
    const session = this.erpSessions.find((s) => s.sessionId === sessionId);
    if (!session) return { revoked: false };
    session.isRevoked = true;
    session.revokedReason = 'ERP_LOGOUT';
    return { revoked: true };
  }

  /**
   * Offboarding por empresa (Doc 13 / Doc 18): revoca únicamente sesiones de (sittoAccountId, companyId).
   * El usuario conserva acceso en otras empresas ERP vinculadas.
   */
  deactivateCompanyUser(params: {
    actor: ErpSessionJwtClaims;
    targetUserId: string;
  }): { deactivated: true; revokedSessions: number } {
    this.requireAdminPermission(params.actor, 'ADM.USER.MANAGE');
    const target = this.erpUsers.find(
      (u) => u.companyId === params.actor.tid && u.userId === params.targetUserId
    );
    if (!target) {
      throw new ErpGateError(404, 'ERP_USER_NOT_FOUND', 'Usuario no encontrado en esta empresa.');
    }
    target.isActive = false;
    let count = 0;
    for (const s of this.erpSessions) {
      if (
        s.companyId === params.actor.tid &&
        s.sittoAccountId === target.sittoAccountId &&
        !s.isRevoked
      ) {
        s.isRevoked = true;
        s.revokedReason = 'USER_DEACTIVATED';
        count += 1;
      }
    }
    return { deactivated: true, revokedSessions: count };
  }

  /**
   * Receptor de Back-Channel Logout desde Sitto ID (`POST /api/v1/auth/backchannel-logout`).
   */
  async handleBackchannelLogout(params: {
    rawBody: string;
    signatureHex: string;
  }): Promise<{ ok: true; revokedSessions: number; sittoAccountId: string }> {
    const validSig = await verifyHmacSha256Hex(
      this.backchannelWebhookSecret,
      params.rawBody,
      params.signatureHex
    );
    if (!validSig) {
      throw new ErpGateError(
        401,
        'AUTH_INVALID_WEBHOOK_SIGNATURE',
        'Firma HMAC-SHA256 de Back-Channel Logout inválida.'
      );
    }

    const parsed = JSON.parse(params.rawBody) as {
      sitto_account_id?: string;
      reason?: string;
    };
    const sittoAccountId = parsed.sitto_account_id;
    if (!sittoAccountId) {
      throw new ErpGateError(400, 'AUTH_INVALID_WEBHOOK_PAYLOAD', 'Falta sitto_account_id.');
    }

    let revokedSessions = 0;
    for (const s of this.erpSessions) {
      if (s.sittoAccountId === sittoAccountId && !s.isRevoked) {
        s.isRevoked = true;
        s.revokedReason = parsed.reason ?? 'BACKCHANNEL_LOGOUT';
        revokedSessions += 1;
      }
    }

    return { ok: true, revokedSessions, sittoAccountId };
  }

  // ============================================================================
  // ADMINISTRACIÓN DE INVITACIONES Y POLÍTICAS POR EMPRESA (`/api/v1/admin/*`)
  // ============================================================================

  async createInvite(
    actor: ErpSessionJwtClaims,
    params: {
      inviteType?: ErpInviteType;
      targetEmail?: string | null;
      targetHandle?: string | null;
      presetUserCode?: string | null;
      presetGroupIds?: string[];
      presetBranchIds?: string[];
      presetEmployeeId?: string | null;
      presetLicenseType?: ErpLicenseType;
      maxUses?: number;
      ttlHours?: number;
    }
  ): Promise<{ invite: AdmCompanyAccessInviteRecord; plainInviteToken: string }> {
    this.requireAdminPermission(actor, 'ADM.USER.MANAGE');

    const inviteType: ErpInviteType = params.inviteType ?? 'PERSONAL';
    if (inviteType === 'PERSONAL' && !params.targetEmail && !params.targetHandle) {
      throw new ErpGateError(
        422,
        'ERP_INVITE_TARGET_REQUIRED',
        'Las invitaciones nominativas requieren targetEmail o targetHandle.'
      );
    }

    const ttlHours = Math.min(7 * 24, Math.max(1, params.ttlHours ?? 48));
    const plainToken = generateHighEntropyInviteToken();
    const nowIso = new Date().toISOString();

    const record: AdmCompanyAccessInviteRecord = {
      inviteId: generateUuidV7(),
      companyId: actor.tid,
      inviteType,
      inviteCodeHash: await sha256Hex(plainToken),
      targetEmail: params.targetEmail?.trim().toLowerCase() ?? null,
      targetHandle: params.targetHandle?.trim().toLowerCase().replace(/^@/, '') ?? null,
      presetUserCode: params.presetUserCode ?? null,
      presetGroupIds: params.presetGroupIds ?? [],
      presetBranchIds: params.presetBranchIds ?? ['1'],
      presetEmployeeId: params.presetEmployeeId ?? null,
      presetLicenseType: params.presetLicenseType ?? 'PROFESSIONAL',
      maxUses: inviteType === 'PERSONAL' ? 1 : Math.max(1, params.maxUses ?? 10),
      currentUses: 0,
      failedAttempts: 0,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString(),
      createdBy: actor.uid,
      createdAt: nowIso,
    };
    this.invites.push(record);
    return { invite: record, plainInviteToken: plainToken };
  }

  listInvites(actor: ErpSessionJwtClaims): AdmCompanyAccessInviteRecord[] {
    this.requireAdminPermission(actor, 'ADM.USER.MANAGE');
    return this.invites.filter((i) => i.companyId === actor.tid);
  }

  revokeInvite(actor: ErpSessionJwtClaims, inviteId: string): { revoked: boolean } {
    this.requireAdminPermission(actor, 'ADM.USER.MANAGE');
    const invite = this.invites.find(
      (i) => i.companyId === actor.tid && i.inviteId === inviteId
    );
    if (!invite) return { revoked: false };
    invite.status = 'REVOKED';
    return { revoked: true };
  }

  getAuthPolicy(actor: ErpSessionJwtClaims): AdmCompanyAuthPolicyRecord {
    this.requireAdminPermission(actor, 'ADM.AUTH.MANAGE');
    const existing = this.authPolicies.find((p) => p.companyId === actor.tid);
    if (existing) return existing;
    return this.createDefaultPolicyRecord(actor.tid, actor.uid);
  }

  updateAuthPolicy(
    actor: ErpSessionJwtClaims,
    patch: Partial<{
      allowedAuthMethods: ErpAuthMethod[];
      allowedEntraTenantId: string | null;
      allowedAtlassianCloudId: string | null;
      allowedEmailDomains: string[];
      requireVerifiedEmail: boolean;
      requireMfaInErp: boolean;
      ipAllowlist: string[];
      erpAccessTokenTtlSec: number;
      erpSessionMaxHours: number;
      allowCompanyCodeLookup: boolean;
    }>
  ): AdmCompanyAuthPolicyRecord {
    this.requireAdminPermission(actor, 'ADM.AUTH.MANAGE');
    let policy = this.authPolicies.find((p) => p.companyId === actor.tid);
    if (!policy) {
      policy = this.createDefaultPolicyRecord(actor.tid, actor.uid);
      this.authPolicies.push(policy);
    }

    if (patch.allowedAuthMethods && patch.allowedAuthMethods.length > 0) {
      policy.allowedAuthMethods = [...patch.allowedAuthMethods];
    }
    if (patch.allowedEntraTenantId !== undefined) {
      policy.allowedEntraTenantId = patch.allowedEntraTenantId;
    }
    if (patch.allowedAtlassianCloudId !== undefined) {
      policy.allowedAtlassianCloudId = patch.allowedAtlassianCloudId;
    }
    if (patch.allowedEmailDomains !== undefined) {
      policy.allowedEmailDomains = [...patch.allowedEmailDomains];
    }
    if (patch.requireVerifiedEmail !== undefined) {
      policy.requireVerifiedEmail = patch.requireVerifiedEmail;
    }
    if (patch.requireMfaInErp !== undefined) {
      policy.requireMfaInErp = patch.requireMfaInErp;
    }
    if (patch.ipAllowlist !== undefined) {
      policy.ipAllowlist = [...patch.ipAllowlist];
    }
    if (patch.erpAccessTokenTtlSec !== undefined) {
      policy.erpAccessTokenTtlSec = Math.min(1800, Math.max(300, patch.erpAccessTokenTtlSec));
    }
    if (patch.erpSessionMaxHours !== undefined) {
      policy.erpSessionMaxHours = Math.min(24, Math.max(1, patch.erpSessionMaxHours));
    }
    if (patch.allowCompanyCodeLookup !== undefined) {
      policy.allowCompanyCodeLookup = patch.allowCompanyCodeLookup;
    }
    policy.updatedAt = new Date().toISOString();
    policy.updatedBy = actor.uid;
    return policy;
  }

  getSalesInvoicesForCompany(companyId: string) {
    return this.sampleInvoicesByCompany.get(companyId) ?? [];
  }

  addSalesInvoiceForCompany(companyId: string, invoice: { invoiceId: string; totalMinor: number }) {
    const list = this.sampleInvoicesByCompany.get(companyId) ?? [];
    list.push(invoice);
    this.sampleInvoicesByCompany.set(companyId, list);
    return invoice;
  }

  private createDefaultPolicyRecord(companyId: string, updatedBy: string): AdmCompanyAuthPolicyRecord {
    return {
      companyId,
      allowedAuthMethods: ['PASSWORD', 'GOOGLE', 'MICROSOFT_ENTRA', 'ATLASSIAN'],
      allowedEntraTenantId: null,
      allowedAtlassianCloudId: null,
      allowedEmailDomains: [],
      requireVerifiedEmail: false,
      requireMfaInErp: false,
      ipAllowlist: [],
      erpAccessTokenTtlSec: 900,
      erpSessionMaxHours: 12,
      allowCompanyCodeLookup: true,
      updatedAt: new Date().toISOString(),
      updatedBy,
    };
  }

  private requireAdminPermission(actor: ErpSessionJwtClaims, permission: string): AdmErpUserRecord {
    const user = this.erpUsers.find(
      (u) => u.companyId === actor.tid && u.userId === actor.uid && u.isActive
    );
    if (!user) {
      throw new ErpGateError(401, 'AUTH_ERP_SESSION_REVOKED', 'Usuario ERP inactivo.');
    }
    if (!user.isSuperuser && !user.permissions.includes(permission)) {
      throw new ErpGateError(
        403,
        'ERP_INSUFFICIENT_PERMISSION',
        `Permiso requerido: ${permission}.`
      );
    }
    return user;
  }
}
