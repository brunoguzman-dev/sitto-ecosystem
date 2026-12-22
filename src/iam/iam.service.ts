// ============================================================================
// SITTO ID — SERVICIO CENTRAL DE IDENTIDAD OAuth 2.1 + OIDC + PKCE + MFA (Doc 17)
// Servicio 100% independiente (`https://iam.sitto.app`). Zero-Seed humano.
// Prohibido importar módulos de `src/erp/` o `src/modules/workspaces|wallet/`.
// ============================================================================

import {
  checkPasswordBreached,
  computePkceChallengeS256,
  executeDummyPasswordWork,
  generateEs256SigningKeyPair,
  generateTotpSecretBase32,
  generateUuidV7,
  hashIamPassword,
  hmacSha256Hex,
  randomBase64Url,
  randomHex,
  sha256Hex,
  signJwtEs256,
  timingSafeEqualStr,
  verifyIamPassword,
  verifyJwtWithJwks,
  verifyTotpCode,
  type HibpRangeLookup,
} from './crypto';
import { generateAvailableHandle, normalizeIamHandle, validateIamHandle } from './handle';
import {
  IamServiceError,
  type BackchannelLogoutDispatcher,
  type BackchannelLogoutPayload,
  type IamAccountRecord,
  type IamActionTokenRecord,
  type IamAuthorizationCodeRecord,
  type IamAuthMethod,
  type IamFederatedIdentityRecord,
  type IamFederatedProvider,
  type IamJwtClaims,
  type IamMfaChallengeRecord,
  type IamOAuthClientRecord,
  type IamPublicJwk,
  type IamRefreshTokenRecord,
  type IamSecurityAuditEvent,
  type IamSessionRecord,
  type IamSigningKeyRecord,
} from './types';

export interface SittoIamServiceOptions {
  issuer?: string;
  minFailureDelayMs?: number;
  hibpLookup?: HibpRangeLookup;
  backchannelDispatcher?: BackchannelLogoutDispatcher;
  clientSecrets?: {
    'sitto-workspaces'?: string;
    'sitto-erp'?: string;
  };
}

const ISSUER_DEFAULT = 'https://iam.sitto.app';
const LOCKOUT_DURATIONS_MS = [5 * 60_000, 15 * 60_000, 60 * 60_000];
const AUTH_CODE_TTL_MS = 60_000;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class SittoIamService {
  private readonly issuer: string;
  private readonly minFailureDelayMs: number;
  private readonly hibpLookup?: HibpRangeLookup;
  private backchannelDispatcher?: BackchannelLogoutDispatcher;

  private accounts: IamAccountRecord[] = [];
  private federatedIdentities: IamFederatedIdentityRecord[] = [];
  private oauthClients: IamOAuthClientRecord[] = [];
  private authCodes: IamAuthorizationCodeRecord[] = [];
  private refreshTokens: IamRefreshTokenRecord[] = [];
  private signingKeys: IamSigningKeyRecord[] = [];
  private actionTokens: IamActionTokenRecord[] = [];
  private auditLog: IamSecurityAuditEvent[] = [];
  private mfaChallenges: IamMfaChallengeRecord[] = [];
  private sessions: IamSessionRecord[] = [];

  private ipRequests = new Map<string, number[]>();
  private backchannelHandlers = new Map<string, BackchannelLogoutDispatcher>();
  private initPromise: Promise<void> | null = null;
  private fedSeq = 1;
  private auditSeq = 1;

  constructor(options: SittoIamServiceOptions = {}) {
    this.issuer = options.issuer ?? ISSUER_DEFAULT;
    this.minFailureDelayMs = options.minFailureDelayMs ?? 180;
    this.hibpLookup = options.hibpLookup;
    this.backchannelDispatcher = options.backchannelDispatcher;

    const isProdNonTest =
      process.env.NODE_ENV === 'production' && process.env.VITEST !== 'true';
    const configuredWsSecret =
      options.clientSecrets?.['sitto-workspaces'] ?? process.env.SITTO_WS_BACKCHANNEL_SECRET;
    const configuredErpSecret =
      options.clientSecrets?.['sitto-erp'] ?? process.env.SITTO_ERP_BACKCHANNEL_SECRET;

    if (isProdNonTest && !configuredWsSecret) {
      console.warn(
        '[INV-11] SITTO_WS_BACKCHANNEL_SECRET no configurado en producción; usando secreto efímero en memoria.'
      );
    }
    if (isProdNonTest && !configuredErpSecret) {
      console.warn(
        '[INV-11] SITTO_ERP_BACKCHANNEL_SECRET no configurado en producción; usando secreto efímero en memoria.'
      );
    }

    const wsSecret =
      configuredWsSecret ??
      (isProdNonTest ? randomHex(32) : 'sitto-ws-backchannel-hmac-2026-dev-secret');
    const erpSecret =
      configuredErpSecret ??
      (isProdNonTest ? randomHex(32) : 'sitto-erp-backchannel-hmac-2026-dev-secret');

    const now = new Date().toISOString();
    this.oauthClients = [
      {
        clientId: 'sitto-workspaces',
        clientName: 'Sitto Workspaces',
        targetAudience: 'sitto-workspaces',
        allowedRedirectUris: [
          'https://workspaces.sitto.app/auth/callback',
          'http://localhost:3000/workspaces',
          'http://localhost:3000/acceso',
        ],
        allowedOrigins: ['https://workspaces.sitto.app', 'http://localhost:3000'],
        backchannelLogoutUri:
          'https://workspaces.sitto.app/api/v1/workspaces/backchannel-logout',
        webhookSecret: wsSecret,
        accessTokenTtlSec: 900, // 15 min
        isActive: true,
        createdAt: now,
      },
      {
        clientId: 'sitto-erp',
        clientName: 'Sitto ERP',
        targetAudience: 'sitto-erp-gate',
        allowedRedirectUris: [
          'https://erp.sitto.app/gate/callback',
          'https://erp.sitto.app/gate',
          'http://localhost:3000/erp/gate',
          'http://localhost:3000/erp',
        ],
        allowedOrigins: ['https://erp.sitto.app', 'http://localhost:3000'],
        backchannelLogoutUri: 'https://erp.sitto.app/api/v1/auth/backchannel-logout',
        webhookSecret: erpSecret,
        accessTokenTtlSec: 300, // 5 min (Gate ERP)
        isActive: true,
        createdAt: now,
      },
    ];
  }

  async ensureInitialized(): Promise<void> {
    if (this.signingKeys.length > 0) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const pair = await generateEs256SigningKeyPair('sitto-iam-2026-q4');
        const now = new Date();
        const expires = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
        this.signingKeys.push({
          kid: pair.kid,
          algorithm: 'ES256',
          publicJwk: pair.publicJwk,
          privateJwk: pair.privateJwk,
          status: 'ACTIVE',
          activatedAt: now.toISOString(),
          expiresAt: expires.toISOString(),
        });
      })();
    }
    await this.initPromise;
  }

  registerBackchannelHandler(
    clientId: string,
    handler: BackchannelLogoutDispatcher
  ): void {
    this.backchannelHandlers.set(clientId, handler);
  }

  getClientWebhookSecret(clientId: string): string {
    const client = this.oauthClients.find((c) => c.clientId === clientId);
    if (!client) {
      throw new IamServiceError(404, 'IAM_CLIENT_NOT_FOUND', 'Cliente OAuth no encontrado.');
    }
    return client.webhookSecret;
  }

  getOpenIdConfiguration(baseUrl: string = this.issuer) {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    return {
      issuer: this.issuer,
      authorization_endpoint: `${cleanBase}/api/v1/iam/oauth/authorize`,
      token_endpoint: `${cleanBase}/api/v1/iam/oauth/token`,
      jwks_uri: `${cleanBase}/.well-known/jwks.json`,
      userinfo_endpoint: `${cleanBase}/api/v1/iam/me/security/profile`,
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['ES256'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      backchannel_logout_supported: true,
      backchannel_logout_session_supported: true,
      claims_supported: [
        'sub',
        'iss',
        'aud',
        'exp',
        'iat',
        'jti',
        'handle',
        'name',
        'email',
        'email_verified',
        'amr',
        'auth_method',
        'idp_tid',
        'mfa_verified',
      ],
    };
  }

  async getPublicJwks(): Promise<{ keys: IamPublicJwk[] }> {
    await this.ensureInitialized();
    const keys = this.signingKeys
      .filter((k) => k.status === 'ACTIVE' || k.status === 'VERIFY_ONLY')
      .map((k) => k.publicJwk);
    return { keys };
  }

  private enforceIpRateLimit(clientIp: string, maxPerMin = 20, nowMs = Date.now()): void {
    const key = clientIp || 'unknown';
    const history = (this.ipRequests.get(key) ?? []).filter((ts) => nowMs - ts < 60_000);
    if (history.length >= maxPerMin) {
      throw new IamServiceError(
        429,
        'IAM_RATE_LIMIT_EXCEEDED',
        'Demasiadas solicitudes desde esta dirección IP. Intentá nuevamente en un minuto.'
      );
    }
    history.push(nowMs);
    this.ipRequests.set(key, history);
  }

  private recordAudit(params: {
    sittoAccountId?: string | null;
    clientId?: string | null;
    eventType: IamSecurityAuditEvent['eventType'];
    provider?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
    metadataJson?: Record<string, unknown>;
  }): IamSecurityAuditEvent {
    const ev: IamSecurityAuditEvent = {
      eventId: this.auditSeq++,
      sittoAccountId: params.sittoAccountId ?? null,
      clientId: params.clientId ?? null,
      eventType: params.eventType,
      provider: params.provider ?? null,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      metadataJson: params.metadataJson ?? {},
      createdAt: new Date().toISOString(),
    };
    this.auditLog.push(ev);
    return ev;
  }

  getAuditLog(sittoAccountId?: string): IamSecurityAuditEvent[] {
    return sittoAccountId
      ? this.auditLog.filter((e) => e.sittoAccountId === sittoAccountId)
      : [...this.auditLog];
  }

  checkHandleAvailability(rawHandle: string, clientIp = '127.0.0.1', nowMs = Date.now()) {
    this.enforceIpRateLimit(clientIp, 20, nowMs);
    const validation = validateIamHandle(rawHandle);
    if (!validation.ok) {
      return {
        available: false,
        normalizedHandle: validation.normalized,
        reason: validation.reason,
      };
    }
    const taken = this.accounts.some(
      (a) => a.handle.toLowerCase() === validation.normalized && a.status !== 'DELETED'
    );
    return {
      available: !taken,
      normalizedHandle: validation.normalized,
      reason: taken ? `El identificador @${validation.normalized} ya está en uso.` : undefined,
    };
  }

  async registerLocalAccount(params: {
    fullName: string;
    handle: string;
    email: string;
    password: string;
    clientIp?: string;
    userAgent?: string;
  }): Promise<{
    account: Omit<IamAccountRecord, 'passwordHash' | 'mfaTotpSecretEnc' | 'mfaRecoveryHashes'>;
    emailVerificationToken: string;
  }> {
    await this.ensureInitialized();
    const clientIp = params.clientIp ?? '127.0.0.1';
    this.enforceIpRateLimit(clientIp, 20);

    const fullName = params.fullName.trim();
    if (fullName.length < 2 || fullName.length > 150) {
      throw new IamServiceError(
        422,
        'IAM_INVALID_FULL_NAME',
        'Ingresá tu nombre y apellido completos.'
      );
    }

    const handleCheck = validateIamHandle(params.handle);
    if (!handleCheck.ok) {
      throw new IamServiceError(
        422,
        'IAM_INVALID_HANDLE',
        handleCheck.reason ?? 'Identificador @handle inválido.'
      );
    }

    const email = params.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new IamServiceError(
        422,
        'IAM_INVALID_EMAIL',
        'Ingresá un correo electrónico válido.'
      );
    }

    if (params.password.length < 10) {
      throw new IamServiceError(
        422,
        'IAM_PASSWORD_TOO_SHORT',
        'La contraseña debe tener mínimo 10 caracteres.'
      );
    }
    if (params.password.length > 128) {
      throw new IamServiceError(
        422,
        'IAM_PASSWORD_TOO_LONG',
        'La contraseña no puede superar los 128 caracteres.'
      );
    }

    const breached = await checkPasswordBreached(params.password, this.hibpLookup);
    if (breached) {
      throw new IamServiceError(
        422,
        'IAM_PASSWORD_BREACHED',
        'Esta contraseña apareció en filtraciones públicas conocidas. Elegí una clave única.'
      );
    }

    const handleExists = this.accounts.some(
      (a) => a.handle.toLowerCase() === handleCheck.normalized && a.status !== 'DELETED'
    );
    if (handleExists) {
      throw new IamServiceError(
        409,
        'IAM_HANDLE_TAKEN',
        `El usuario único @${handleCheck.normalized} ya está registrado.`
      );
    }

    const emailExists = this.accounts.some(
      (a) => a.primaryEmail.toLowerCase() === email && a.status !== 'DELETED'
    );
    if (emailExists) {
      throw new IamServiceError(
        409,
        'IAM_EMAIL_TAKEN',
        'Ya existe una cuenta registrada con ese correo electrónico.'
      );
    }

    const nowIso = new Date().toISOString();
    const sittoAccountId = generateUuidV7();
    const passwordHash = await hashIamPassword(params.password);

    const record: IamAccountRecord = {
      sittoAccountId,
      handle: handleCheck.normalized,
      fullName,
      primaryEmail: email,
      isEmailVerified: false,
      emailVerifiedAt: null,
      passwordHash,
      passwordUpdatedAt: nowIso,
      locale: 'es-PY',
      timezoneIana: 'America/Asuncion',
      mfaEnabled: false,
      mfaTotpSecretEnc: null,
      mfaRecoveryHashes: [],
      mfaEnrolledAt: null,
      status: 'ACTIVE',
      failedLoginCount: 0,
      lockoutStrikes: 0,
      lockedUntil: null,
      lastLoginAt: null,
      lastLoginIp: clientIp,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.accounts.push(record);

    const rawVerifyToken = randomBase64Url(32);
    this.actionTokens.push({
      tokenHashSha256: await sha256Hex(rawVerifyToken),
      sittoAccountId,
      actionType: 'VERIFY_EMAIL',
      targetValue: email,
      isUsed: false,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      createdAt: nowIso,
    });

    this.recordAudit({
      sittoAccountId,
      eventType: 'REGISTER',
      provider: 'PASSWORD',
      ipAddress: clientIp,
      userAgent: params.userAgent ?? null,
      metadataJson: { handle: record.handle },
    });

    return {
      account: this.sanitizeAccount(record),
      emailVerificationToken: rawVerifyToken,
    };
  }

  async verifyEmail(rawToken: string): Promise<{ verified: true; sittoAccountId: string }> {
    const hash = await sha256Hex(rawToken.trim());
    const token = this.actionTokens.find(
      (t) => t.tokenHashSha256 === hash && t.actionType === 'VERIFY_EMAIL'
    );
    if (!token || token.isUsed || Date.parse(token.expiresAt) <= Date.now()) {
      throw new IamServiceError(
        400,
        'IAM_INVALID_ACTION_TOKEN',
        'El enlace de verificación es inválido o expiró.'
      );
    }
    const account = this.accounts.find((a) => a.sittoAccountId === token.sittoAccountId);
    if (!account) {
      throw new IamServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta no encontrada.');
    }
    const nowIso = new Date().toISOString();
    token.isUsed = true;
    account.isEmailVerified = true;
    account.emailVerifiedAt = nowIso;
    account.updatedAt = nowIso;
    account.version += 1;

    this.recordAudit({
      sittoAccountId: account.sittoAccountId,
      eventType: 'EMAIL_VERIFIED',
    });

    return { verified: true, sittoAccountId: account.sittoAccountId };
  }

  private findAccountByIdentifier(identifier: string): IamAccountRecord | undefined {
    const trimmed = identifier.trim().toLowerCase();
    if (!trimmed) return undefined;
    if (trimmed.includes('@') && !trimmed.startsWith('@')) {
      return this.accounts.find(
        (a) => a.primaryEmail.toLowerCase() === trimmed && a.status !== 'DELETED'
      );
    }
    const cleanHandle = normalizeIamHandle(trimmed);
    return this.accounts.find(
      (a) => a.handle.toLowerCase() === cleanHandle && a.status !== 'DELETED'
    );
  }

  private async padFailureDelay(startedAtMs: number): Promise<void> {
    const elapsed = Date.now() - startedAtMs;
    const remaining = this.minFailureDelayMs - elapsed;
    if (remaining > 0) {
      await sleep(remaining);
    }
  }

  async loginWithPassword(params: {
    identifier: string;
    password: string;
    clientIp?: string;
    userAgent?: string;
    captchaToken?: string;
    nowMs?: number;
  }): Promise<
    | {
        authenticated: true;
        mfaRequired: false;
        iamSessionToken: string;
        account: ReturnType<SittoIamService['sanitizeAccount']>;
      }
    | {
        authenticated: false;
        mfaRequired: true;
        mfaChallengeToken: string;
      }
  > {
    await this.ensureInitialized();
    const startedAtMs = Date.now();
    const nowMs = params.nowMs ?? Date.now();
    const clientIp = params.clientIp ?? '127.0.0.1';

    this.enforceIpRateLimit(clientIp, 20, nowMs);

    const account = this.findAccountByIdentifier(params.identifier);
    if (!account || account.status === 'SUSPENDED' || account.status === 'DELETED') {
      await executeDummyPasswordWork(params.password);
      this.recordAudit({
        eventType: 'LOGIN_FAILED',
        provider: 'PASSWORD',
        ipAddress: clientIp,
        userAgent: params.userAgent ?? null,
        metadataJson: { reason: 'UNKNOWN_OR_INACTIVE' },
      });
      await this.padFailureDelay(startedAtMs);
      throw new IamServiceError(401, 'IAM_INVALID_CREDENTIALS', 'Credenciales inválidas.');
    }

    if (account.lockedUntil && Date.parse(account.lockedUntil) > nowMs) {
      await this.padFailureDelay(startedAtMs);
      throw new IamServiceError(
        423,
        'IAM_ACCOUNT_LOCKED',
        'Cuenta bloqueada temporalmente tras múltiples intentos fallidos.',
        { lockedUntil: account.lockedUntil, captchaRequired: true }
      );
    }

    if (!account.passwordHash) {
      await executeDummyPasswordWork(params.password);
      this.recordAudit({
        sittoAccountId: account.sittoAccountId,
        eventType: 'LOGIN_FAILED',
        provider: 'PASSWORD',
        ipAddress: clientIp,
        metadataJson: { reason: 'NO_LOCAL_PASSWORD' },
      });
      await this.padFailureDelay(startedAtMs);
      throw new IamServiceError(401, 'IAM_INVALID_CREDENTIALS', 'Credenciales inválidas.');
    }

    const valid = await verifyIamPassword(params.password, account.passwordHash);
    if (!valid) {
      account.failedLoginCount += 1;
      account.updatedAt = new Date(nowMs).toISOString();

      if (account.failedLoginCount >= 5) {
        const strikeIndex = Math.min(account.lockoutStrikes, LOCKOUT_DURATIONS_MS.length - 1);
        const lockDuration = LOCKOUT_DURATIONS_MS[strikeIndex];
        account.lockoutStrikes += 1;
        account.lockedUntil = new Date(nowMs + lockDuration).toISOString();
        account.status = 'LOCKED';
        this.recordAudit({
          sittoAccountId: account.sittoAccountId,
          eventType: 'ACCOUNT_LOCKED',
          ipAddress: clientIp,
          metadataJson: {
            lockDurationMs: lockDuration,
            failedAttempts: account.failedLoginCount,
            captchaRequired: true,
          },
        });
        await this.padFailureDelay(startedAtMs);
        throw new IamServiceError(
          423,
          'IAM_ACCOUNT_LOCKED',
          'Demasiados intentos fallidos. Tu cuenta fue bloqueada temporalmente y requiere verificación adicional.',
          { lockedUntil: account.lockedUntil, captchaRequired: true }
        );
      }

      this.recordAudit({
        sittoAccountId: account.sittoAccountId,
        eventType: 'LOGIN_FAILED',
        provider: 'PASSWORD',
        ipAddress: clientIp,
        userAgent: params.userAgent ?? null,
      });
      await this.padFailureDelay(startedAtMs);
      throw new IamServiceError(401, 'IAM_INVALID_CREDENTIALS', 'Credenciales inválidas.');
    }

    account.failedLoginCount = 0;
    account.lockoutStrikes = 0;
    account.lockedUntil = null;
    account.status = 'ACTIVE';
    account.lastLoginAt = new Date(nowMs).toISOString();
    account.lastLoginIp = clientIp;
    account.version += 1;

    if (account.mfaEnabled) {
      const rawChallenge = randomBase64Url(32);
      this.mfaChallenges.push({
        challengeTokenHash: await sha256Hex(rawChallenge),
        sittoAccountId: account.sittoAccountId,
        authMethodUsed: 'PASSWORD',
        idpTenantId: null,
        ipAddress: clientIp,
        userAgent: params.userAgent ?? null,
        expiresAt: new Date(nowMs + 5 * 60_000).toISOString(),
        consumed: false,
      });
      return {
        authenticated: false,
        mfaRequired: true,
        mfaChallengeToken: rawChallenge,
      };
    }

    const sessionToken = await this.createIamSession({
      account,
      authMethodUsed: 'PASSWORD',
      idpTenantId: null,
      mfaVerified: false,
      ipAddress: clientIp,
      userAgent: params.userAgent ?? null,
      nowMs,
    });

    this.recordAudit({
      sittoAccountId: account.sittoAccountId,
      eventType: 'LOGIN_SUCCESS',
      provider: 'PASSWORD',
      ipAddress: clientIp,
      userAgent: params.userAgent ?? null,
    });

    return {
      authenticated: true,
      mfaRequired: false,
      iamSessionToken: sessionToken,
      account: this.sanitizeAccount(account),
    };
  }

  private async createIamSession(params: {
    account: IamAccountRecord;
    authMethodUsed: IamAuthMethod;
    idpTenantId: string | null;
    mfaVerified: boolean;
    ipAddress: string | null;
    userAgent: string | null;
    nowMs?: number;
  }): Promise<string> {
    const nowMs = params.nowMs ?? Date.now();
    const rawSession = randomBase64Url(32);
    const sessionHash = await sha256Hex(rawSession);
    this.sessions.push({
      sessionId: generateUuidV7(nowMs),
      sessionHashSha256: sessionHash,
      sittoAccountId: params.account.sittoAccountId,
      authMethodUsed: params.authMethodUsed,
      idpTenantId: params.idpTenantId,
      mfaVerified: params.mfaVerified,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      isRevoked: false,
      expiresAt: new Date(nowMs + SESSION_TTL_MS).toISOString(),
      createdAt: new Date(nowMs).toISOString(),
    });
    return rawSession;
  }

  async enrollTotpMfa(sittoAccountId: string): Promise<{
    secretBase32: string;
    otpauthUri: string;
    recoveryCodes: string[];
  }> {
    const account = this.requireAccount(sittoAccountId);
    const secretBase32 = generateTotpSecretBase32();
    const recoveryCodes = Array.from({ length: 10 }, () =>
      `${randomHex(2).toUpperCase()}-${randomHex(2).toUpperCase()}`
    );
    const recoveryHashes = await Promise.all(recoveryCodes.map((c) => sha256Hex(c)));

    account.mfaTotpSecretEnc = secretBase32;
    account.mfaRecoveryHashes = recoveryHashes;
    account.updatedAt = new Date().toISOString();

    return {
      secretBase32,
      otpauthUri: `otpauth://totp/SittoID:${encodeURIComponent(account.handle)}?secret=${secretBase32}&issuer=Sitto%20ID`,
      recoveryCodes,
    };
  }

  async confirmTotpMfa(
    sittoAccountId: string,
    totpCode: string,
    nowMs: number = Date.now()
  ): Promise<{ mfaEnabled: true }> {
    const account = this.requireAccount(sittoAccountId);
    if (!account.mfaTotpSecretEnc) {
      throw new IamServiceError(400, 'IAM_MFA_NOT_INITIALIZED', 'Primero iniciá el enrolamiento TOTP.');
    }
    const ok = await verifyTotpCode(account.mfaTotpSecretEnc, totpCode, nowMs);
    if (!ok) {
      throw new IamServiceError(401, 'IAM_MFA_INVALID_CODE', 'Código TOTP incorrecto.');
    }
    account.mfaEnabled = true;
    account.mfaEnrolledAt = new Date(nowMs).toISOString();
    account.updatedAt = account.mfaEnrolledAt;
    account.version += 1;

    this.recordAudit({
      sittoAccountId,
      eventType: 'MFA_ENABLED',
      metadataJson: { method: 'TOTP_RFC6238' },
    });

    return { mfaEnabled: true };
  }

  async verifyMfaChallenge(params: {
    mfaChallengeToken: string;
    code: string;
    nowMs?: number;
  }): Promise<{
    authenticated: true;
    mfaVerified: true;
    iamSessionToken: string;
    account: ReturnType<SittoIamService['sanitizeAccount']>;
  }> {
    const nowMs = params.nowMs ?? Date.now();
    const hash = await sha256Hex(params.mfaChallengeToken.trim());
    const challenge = this.mfaChallenges.find((c) => c.challengeTokenHash === hash);
    if (!challenge || challenge.consumed || Date.parse(challenge.expiresAt) <= nowMs) {
      throw new IamServiceError(401, 'IAM_MFA_CHALLENGE_EXPIRED', 'Desafío MFA inválido o expirado.');
    }
    const account = this.requireAccount(challenge.sittoAccountId);
    const verified = await this.verifyMfaCodeForAccount(account, params.code, nowMs);
    if (!verified) {
      throw new IamServiceError(401, 'IAM_MFA_INVALID_CODE', 'Código MFA inválido.');
    }

    challenge.consumed = true;
    const sessionToken = await this.createIamSession({
      account,
      authMethodUsed: challenge.authMethodUsed,
      idpTenantId: challenge.idpTenantId,
      mfaVerified: true,
      ipAddress: challenge.ipAddress,
      userAgent: challenge.userAgent,
      nowMs,
    });

    this.recordAudit({
      sittoAccountId: account.sittoAccountId,
      eventType: 'MFA_VERIFIED',
      ipAddress: challenge.ipAddress,
    });

    return {
      authenticated: true,
      mfaVerified: true,
      iamSessionToken: sessionToken,
      account: this.sanitizeAccount(account),
    };
  }

  private async verifyMfaCodeForAccount(
    account: IamAccountRecord,
    code: string,
    nowMs: number
  ): Promise<boolean> {
    if (account.mfaTotpSecretEnc) {
      const totpOk = await verifyTotpCode(account.mfaTotpSecretEnc, code, nowMs);
      if (totpOk) return true;
    }
    const cleanRecovery = code.trim().toUpperCase();
    const recHash = await sha256Hex(cleanRecovery);
    const idx = account.mfaRecoveryHashes.findIndex((h) => timingSafeEqualStr(h, recHash));
    if (idx !== -1) {
      account.mfaRecoveryHashes.splice(idx, 1);
      return true;
    }
    return false;
  }

  startOAuthFlow(params: {
    provider: IamFederatedProvider;
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    codeChallengeMethod: string;
    state?: string;
    nonce?: string;
  }) {
    const client = this.requireActiveOAuthClient(params.clientId, params.redirectUri);
    if (params.codeChallengeMethod !== 'S256' || params.codeChallenge.length < 43) {
      throw new IamServiceError(
        400,
        'IAM_PKCE_S256_REQUIRED',
        'OAuth 2.1 exige PKCE con code_challenge_method=S256.'
      );
    }
    const providerEndpoints: Record<IamFederatedProvider, string> = {
      GOOGLE: 'https://accounts.google.com/o/oauth2/v2/auth',
      MICROSOFT_ENTRA: 'https://login.microsoftonline.com/common/v2.0/authorize',
      ATLASSIAN: 'https://auth.atlassian.com/authorize',
    };
    const state = params.state || randomBase64Url(32);
    const nonce = params.nonce || randomBase64Url(16);
    const authorizeUrl = new URL(providerEndpoints[params.provider]);
    authorizeUrl.searchParams.set('client_id', client.clientId);
    authorizeUrl.searchParams.set('redirect_uri', params.redirectUri);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('code_challenge', params.codeChallenge);
    authorizeUrl.searchParams.set('code_challenge_method', 'S256');
    authorizeUrl.searchParams.set('state', state);
    authorizeUrl.searchParams.set('nonce', nonce);

    return {
      provider: params.provider,
      authorizeUrl: authorizeUrl.toString(),
      state,
      nonce,
    };
  }

  /**
   * Callback federado OIDC + regla estricta anti-Pre-Account-Takeover + emisión de authorization_code PKCE.
   */
  async completeFederatedCallback(params: {
    provider: IamFederatedProvider;
    providerSubjectId: string;
    providerEmail: string;
    emailVerified: boolean;
    fullName: string;
    providerTenantId?: string | null;
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    codeChallengeMethod?: string;
    nonce?: string | null;
    mfaVerified?: boolean;
    clientIp?: string;
    userAgent?: string;
  }): Promise<{
    authorizationCode: string;
    redirectUrl: string;
    sittoAccountId: string;
    handle: string;
    iamSessionToken: string;
  }> {
    await this.ensureInitialized();
    const client = this.requireActiveOAuthClient(params.clientId, params.redirectUri);
    const method = params.codeChallengeMethod ?? 'S256';
    if (method !== 'S256' || !params.codeChallenge || params.codeChallenge.length < 43) {
      throw new IamServiceError(400, 'IAM_PKCE_S256_REQUIRED', 'PKCE S256 obligatorio.');
    }

    if (params.emailVerified !== true) {
      throw new IamServiceError(
        403,
        'IAM_PROVIDER_EMAIL_UNVERIFIED',
        'El proveedor externo no confirmó la verificación del correo electrónico.'
      );
    }

    const email = params.providerEmail.trim().toLowerCase();
    const nowIso = new Date().toISOString();
    const clientIp = params.clientIp ?? '127.0.0.1';

    let federated = this.federatedIdentities.find(
      (f) => f.provider === params.provider && f.providerSubjectId === params.providerSubjectId
    );
    let account: IamAccountRecord | undefined;

    if (federated) {
      account = this.accounts.find((a) => a.sittoAccountId === federated!.sittoAccountId);
      if (account && account.status !== 'DELETED') {
        federated.lastUsedAt = nowIso;
        federated.providerEmail = email;
        if (params.providerTenantId !== undefined) {
          federated.providerTenantId = params.providerTenantId;
        }
      }
    }

    if (!account) {
      account = this.accounts.find(
        (a) => a.primaryEmail.toLowerCase() === email && a.status !== 'DELETED'
      );

      if (account) {
        // Regla Anti-Pre-Account-Takeover: si la cuenta local no estaba verificada,
        // anular password_hash = NULL y marcar is_email_verified = TRUE.
        if (!account.isEmailVerified) {
          account.passwordHash = null;
          account.passwordUpdatedAt = null;
          account.isEmailVerified = true;
          account.emailVerifiedAt = nowIso;
        }
        account.updatedAt = nowIso;
        account.version += 1;

        federated = {
          fedId: this.fedSeq++,
          sittoAccountId: account.sittoAccountId,
          provider: params.provider,
          providerTenantId: params.providerTenantId ?? null,
          providerSubjectId: params.providerSubjectId,
          providerEmail: email,
          emailVerifiedAtLink: true,
          linkedAt: nowIso,
          lastUsedAt: nowIso,
        };
        this.federatedIdentities.push(federated);

        this.recordAudit({
          sittoAccountId: account.sittoAccountId,
          clientId: client.clientId,
          eventType: 'OAUTH_LINKED',
          provider: params.provider,
          ipAddress: clientIp,
          metadataJson: {
            antiPreTakeoverTriggered: account.passwordHash === null,
            providerTenantId: params.providerTenantId ?? null,
          },
        });
      } else {
        const sittoAccountId = generateUuidV7();
        const generatedHandle = generateAvailableHandle(params.fullName || email, (candidate) =>
          this.accounts.some(
            (a) => a.handle.toLowerCase() === candidate && a.status !== 'DELETED'
          )
        );
        account = {
          sittoAccountId,
          handle: generatedHandle,
          fullName: params.fullName.trim() || generatedHandle,
          primaryEmail: email,
          isEmailVerified: true,
          emailVerifiedAt: nowIso,
          passwordHash: null,
          passwordUpdatedAt: null,
          locale: 'es-PY',
          timezoneIana: 'America/Asuncion',
          mfaEnabled: false,
          mfaTotpSecretEnc: null,
          mfaRecoveryHashes: [],
          mfaEnrolledAt: null,
          status: 'ACTIVE',
          failedLoginCount: 0,
          lockoutStrikes: 0,
          lockedUntil: null,
          lastLoginAt: nowIso,
          lastLoginIp: clientIp,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        this.accounts.push(account);

        federated = {
          fedId: this.fedSeq++,
          sittoAccountId,
          provider: params.provider,
          providerTenantId: params.providerTenantId ?? null,
          providerSubjectId: params.providerSubjectId,
          providerEmail: email,
          emailVerifiedAtLink: true,
          linkedAt: nowIso,
          lastUsedAt: nowIso,
        };
        this.federatedIdentities.push(federated);

        this.recordAudit({
          sittoAccountId,
          clientId: client.clientId,
          eventType: 'REGISTER',
          provider: params.provider,
          ipAddress: clientIp,
          metadataJson: { handle: generatedHandle },
        });
        this.recordAudit({
          sittoAccountId,
          clientId: client.clientId,
          eventType: 'OAUTH_LINKED',
          provider: params.provider,
          ipAddress: clientIp,
        });
      }
    }

    account.lastLoginAt = nowIso;
    account.lastLoginIp = clientIp;

    const effectiveMfa = Boolean(params.mfaVerified);
    const iamSessionToken = await this.createIamSession({
      account,
      authMethodUsed: params.provider,
      idpTenantId: params.providerTenantId ?? null,
      mfaVerified: effectiveMfa,
      ipAddress: clientIp,
      userAgent: params.userAgent ?? null,
    });

    const authorizationCode = await this.issueAuthorizationCode({
      sittoAccountId: account.sittoAccountId,
      clientId: client.clientId,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      authMethodUsed: params.provider,
      idpTenantId: params.providerTenantId ?? null,
      mfaVerified: effectiveMfa,
      nonce: params.nonce ?? null,
    });

    this.recordAudit({
      sittoAccountId: account.sittoAccountId,
      clientId: client.clientId,
      eventType: 'LOGIN_SUCCESS',
      provider: params.provider,
      ipAddress: clientIp,
      userAgent: params.userAgent ?? null,
    });

    const redirect = new URL(params.redirectUri);
    redirect.searchParams.set('code', authorizationCode);

    return {
      authorizationCode,
      redirectUrl: redirect.toString(),
      sittoAccountId: account.sittoAccountId,
      handle: account.handle,
      iamSessionToken,
    };
  }

  async authorizeSilent(params: {
    iamSessionToken: string;
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    codeChallengeMethod?: string;
    nonce?: string | null;
    mfaStepUpCode?: string;
  }): Promise<{ authorizationCode: string; expiresInSec: number }> {
    await this.ensureInitialized();
    const client = this.requireActiveOAuthClient(params.clientId, params.redirectUri);
    const method = params.codeChallengeMethod ?? 'S256';
    if (method !== 'S256' || !params.codeChallenge || params.codeChallenge.length < 43) {
      throw new IamServiceError(400, 'IAM_PKCE_S256_REQUIRED', 'PKCE S256 obligatorio.');
    }

    const sessionHash = await sha256Hex(params.iamSessionToken.trim());
    const session = this.sessions.find((s) => s.sessionHashSha256 === sessionHash);
    if (!session || session.isRevoked || Date.parse(session.expiresAt) <= Date.now()) {
      throw new IamServiceError(
        401,
        'IAM_SESSION_REQUIRED',
        'No existe una sesión activa de Sitto ID.'
      );
    }

    const account = this.requireAccount(session.sittoAccountId);
    let mfaVerified = session.mfaVerified;

    if (params.mfaStepUpCode) {
      const ok = await this.verifyMfaCodeForAccount(account, params.mfaStepUpCode, Date.now());
      if (!ok) {
        throw new IamServiceError(401, 'IAM_MFA_INVALID_CODE', 'Código MFA inválido.');
      }
      mfaVerified = true;
      session.mfaVerified = true;
      this.recordAudit({
        sittoAccountId: account.sittoAccountId,
        clientId: client.clientId,
        eventType: 'MFA_VERIFIED',
      });
    }

    const authorizationCode = await this.issueAuthorizationCode({
      sittoAccountId: account.sittoAccountId,
      clientId: client.clientId,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      authMethodUsed: session.authMethodUsed,
      idpTenantId: session.idpTenantId,
      mfaVerified,
      nonce: params.nonce ?? null,
    });

    return { authorizationCode, expiresInSec: Math.floor(AUTH_CODE_TTL_MS / 1000) };
  }

  private async issueAuthorizationCode(params: {
    sittoAccountId: string;
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    authMethodUsed: IamAuthMethod;
    idpTenantId: string | null;
    mfaVerified: boolean;
    nonce: string | null;
  }): Promise<string> {
    const rawCode = randomBase64Url(32);
    const nowIso = new Date().toISOString();
    this.authCodes.push({
      codeHashSha256: await sha256Hex(rawCode),
      sittoAccountId: params.sittoAccountId,
      clientId: params.clientId,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      authMethodUsed: params.authMethodUsed,
      idpTenantId: params.idpTenantId,
      mfaVerified: params.mfaVerified,
      mfaVerifiedAt: params.mfaVerified ? nowIso : null,
      nonce: params.nonce,
      isUsed: false,
      expiresAt: new Date(Date.now() + AUTH_CODE_TTL_MS).toISOString(),
      createdAt: nowIso,
    });
    return rawCode;
  }

  async exchangeAuthorizationCode(params: {
    clientId: string;
    code: string;
    redirectUri: string;
    codeVerifier: string;
    clientIp?: string;
    userAgent?: string;
  }): Promise<{
    accessToken: string;
    idToken: string;
    refreshToken: string;
    tokenType: 'Bearer';
    expiresIn: number;
    audience: string;
    claims: IamJwtClaims;
  }> {
    await this.ensureInitialized();
    const codeHash = await sha256Hex(params.code.trim());
    const authCode = this.authCodes.find((c) => c.codeHashSha256 === codeHash);
    if (!authCode || authCode.isUsed || Date.parse(authCode.expiresAt) <= Date.now()) {
      throw new IamServiceError(
        400,
        'IAM_INVALID_AUTH_CODE',
        'Código de autorización inválido, expirado o ya consumido.'
      );
    }

    if (authCode.clientId !== params.clientId || authCode.redirectUri !== params.redirectUri) {
      throw new IamServiceError(
        400,
        'IAM_CLIENT_REDIRECT_MISMATCH',
        'El cliente o redirect_uri no coincide con la solicitud original.'
      );
    }

    const computedChallenge = await computePkceChallengeS256(params.codeVerifier);
    if (!timingSafeEqualStr(computedChallenge, authCode.codeChallenge)) {
      throw new IamServiceError(
        400,
        'IAM_INVALID_PKCE_VERIFIER',
        'Verificación PKCE fallida: code_verifier incorrecto.'
      );
    }

    authCode.isUsed = true;
    const client = this.requireActiveOAuthClient(authCode.clientId, authCode.redirectUri);
    const account = this.requireAccount(authCode.sittoAccountId);

    const { token, claims } = await this.mintClientJwt({
      account,
      client,
      authMethodUsed: authCode.authMethodUsed,
      idpTenantId: authCode.idpTenantId,
      mfaVerified: authCode.mfaVerified,
    });

    const rawRefreshToken = randomBase64Url(32);
    const familyId = generateUuidV7();
    const nowIso = new Date().toISOString();
    this.refreshTokens.push({
      tokenId: generateUuidV7(),
      familyId,
      sittoAccountId: account.sittoAccountId,
      clientId: client.clientId,
      tokenHashSha256: await sha256Hex(rawRefreshToken),
      authMethodUsed: authCode.authMethodUsed,
      idpTenantId: authCode.idpTenantId,
      mfaVerified: authCode.mfaVerified,
      userAgent: params.userAgent ?? null,
      ipAddress: params.clientIp ?? null,
      isRevoked: false,
      revokedReason: null,
      replacedByTokenId: null,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS).toISOString(),
      createdAt: nowIso,
    });

    this.recordAudit({
      sittoAccountId: account.sittoAccountId,
      clientId: client.clientId,
      eventType: 'TOKEN_EXCHANGED',
      provider: authCode.authMethodUsed,
      ipAddress: params.clientIp ?? null,
      metadataJson: { audience: client.targetAudience },
    });

    return {
      accessToken: token,
      idToken: token,
      refreshToken: rawRefreshToken,
      tokenType: 'Bearer',
      expiresIn: client.accessTokenTtlSec,
      audience: client.targetAudience,
      claims,
    };
  }

  async refreshAccessToken(params: {
    rawRefreshToken: string;
    clientIp?: string;
    userAgent?: string;
  }): Promise<{
    accessToken: string;
    refreshToken: string;
    tokenType: 'Bearer';
    expiresIn: number;
    audience: string;
    claims: IamJwtClaims;
  }> {
    await this.ensureInitialized();
    const tokenHash = await sha256Hex(params.rawRefreshToken.trim());
    const rt = this.refreshTokens.find((t) => t.tokenHashSha256 === tokenHash);
    if (!rt) {
      throw new IamServiceError(401, 'IAM_INVALID_REFRESH_TOKEN', 'Refresh token inválido.');
    }

    // Detección estricta de Token Reuse: revocar toda la familia + Back-Channel Logout
    if (rt.isRevoked) {
      for (const item of this.refreshTokens) {
        if (item.familyId === rt.familyId && !item.isRevoked) {
          item.isRevoked = true;
          item.revokedReason = 'TOKEN_REUSE_DETECTED';
        }
      }
      for (const s of this.sessions) {
        if (s.sittoAccountId === rt.sittoAccountId) {
          s.isRevoked = true;
        }
      }

      this.recordAudit({
        sittoAccountId: rt.sittoAccountId,
        clientId: rt.clientId,
        eventType: 'TOKEN_REUSE_DETECTED',
        ipAddress: params.clientIp ?? null,
        metadataJson: { familyId: rt.familyId, reusedTokenId: rt.tokenId },
      });

      await this.dispatchBackchannelLogout(rt.sittoAccountId, 'TOKEN_REUSE_DETECTED');

      throw new IamServiceError(
        401,
        'IAM_REFRESH_TOKEN_REUSE',
        'Se detectó reuso anómalo del refresh token. Toda la familia de sesiones fue revocada.'
      );
    }

    if (Date.parse(rt.expiresAt) <= Date.now()) {
      rt.isRevoked = true;
      rt.revokedReason = 'EXPIRED';
      throw new IamServiceError(401, 'IAM_REFRESH_TOKEN_EXPIRED', 'Refresh token expirado.');
    }

    const client = this.oauthClients.find((c) => c.clientId === rt.clientId && c.isActive);
    if (!client) {
      throw new IamServiceError(401, 'IAM_CLIENT_INACTIVE', 'Cliente OAuth inactivo.');
    }
    const account = this.requireAccount(rt.sittoAccountId);

    const nextRawRt = randomBase64Url(32);
    const nextTokenId = generateUuidV7();
    rt.isRevoked = true;
    rt.revokedReason = 'ROTATED';
    rt.replacedByTokenId = nextTokenId;

    this.refreshTokens.push({
      tokenId: nextTokenId,
      familyId: rt.familyId,
      sittoAccountId: rt.sittoAccountId,
      clientId: rt.clientId,
      tokenHashSha256: await sha256Hex(nextRawRt),
      authMethodUsed: rt.authMethodUsed,
      idpTenantId: rt.idpTenantId,
      mfaVerified: rt.mfaVerified,
      userAgent: params.userAgent ?? rt.userAgent,
      ipAddress: params.clientIp ?? rt.ipAddress,
      isRevoked: false,
      revokedReason: null,
      replacedByTokenId: null,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS).toISOString(),
      createdAt: new Date().toISOString(),
    });

    const { token, claims } = await this.mintClientJwt({
      account,
      client,
      authMethodUsed: rt.authMethodUsed,
      idpTenantId: rt.idpTenantId,
      mfaVerified: rt.mfaVerified,
    });

    return {
      accessToken: token,
      refreshToken: nextRawRt,
      tokenType: 'Bearer',
      expiresIn: client.accessTokenTtlSec,
      audience: client.targetAudience,
      claims,
    };
  }

  async logoutGlobal(params: {
    sittoAccountId?: string;
    iamSessionToken?: string;
    clientIp?: string;
    userAgent?: string;
  }): Promise<{ revoked: true; notifiedClients: string[] }> {
    let targetAccountId = params.sittoAccountId;
    if (!targetAccountId && params.iamSessionToken) {
      const sHash = await sha256Hex(params.iamSessionToken.trim());
      const sess = this.sessions.find((s) => s.sessionHashSha256 === sHash);
      targetAccountId = sess?.sittoAccountId;
    }
    if (!targetAccountId) {
      throw new IamServiceError(400, 'IAM_LOGOUT_TARGET_REQUIRED', 'Cuenta o sesión requerida.');
    }

    for (const s of this.sessions) {
      if (s.sittoAccountId === targetAccountId) {
        s.isRevoked = true;
      }
    }
    for (const rt of this.refreshTokens) {
      if (rt.sittoAccountId === targetAccountId && !rt.isRevoked) {
        rt.isRevoked = true;
        rt.revokedReason = 'LOGOUT_GLOBAL';
      }
    }

    this.recordAudit({
      sittoAccountId: targetAccountId,
      eventType: 'LOGOUT_GLOBAL',
      ipAddress: params.clientIp ?? null,
      userAgent: params.userAgent ?? null,
    });

    const notifiedClients = await this.dispatchBackchannelLogout(
      targetAccountId,
      'LOGOUT_GLOBAL'
    );
    return { revoked: true, notifiedClients };
  }

  private async dispatchBackchannelLogout(
    sittoAccountId: string,
    reason: string
  ): Promise<string[]> {
    const activeClients = this.oauthClients.filter((c) => c.isActive);
    const notified: string[] = [];

    await Promise.all(
      activeClients.map(async (client) => {
        const payload: BackchannelLogoutPayload = {
          event: 'backchannel_logout',
          client_id: client.clientId,
          sitto_account_id: sittoAccountId,
          reason,
          issued_at: new Date().toISOString(),
        };
        const rawBody = JSON.stringify(payload);
        const signatureHex = await hmacSha256Hex(client.webhookSecret, rawBody);

        const directHandler = this.backchannelHandlers.get(client.clientId);
        if (directHandler) {
          await directHandler({
            clientId: client.clientId,
            uri: client.backchannelLogoutUri,
            rawBody,
            signatureHex,
            payload,
          });
          notified.push(client.clientId);
          return;
        }
        if (this.backchannelDispatcher) {
          await this.backchannelDispatcher({
            clientId: client.clientId,
            uri: client.backchannelLogoutUri,
            rawBody,
            signatureHex,
            payload,
          });
          notified.push(client.clientId);
        }
      })
    );

    return notified;
  }

  async changePassword(params: {
    sittoAccountId: string;
    currentPassword?: string;
    newPassword: string;
  }): Promise<{ changed: true }> {
    const account = this.requireAccount(params.sittoAccountId);
    if (account.passwordHash) {
      if (!params.currentPassword) {
        throw new IamServiceError(400, 'IAM_CURRENT_PASSWORD_REQUIRED', 'Ingresá tu contraseña actual.');
      }
      const ok = await verifyIamPassword(params.currentPassword, account.passwordHash);
      if (!ok) {
        throw new IamServiceError(401, 'IAM_INVALID_CREDENTIALS', 'Contraseña actual incorrecta.');
      }
    }
    if (params.newPassword.length < 10 || params.newPassword.length > 128) {
      throw new IamServiceError(
        422,
        'IAM_PASSWORD_TOO_SHORT',
        'La nueva contraseña debe tener entre 10 y 128 caracteres.'
      );
    }
    if (await checkPasswordBreached(params.newPassword, this.hibpLookup)) {
      throw new IamServiceError(
        422,
        'IAM_PASSWORD_BREACHED',
        'Esta contraseña apareció en filtraciones públicas conocidas.'
      );
    }

    const nowIso = new Date().toISOString();
    account.passwordHash = await hashIamPassword(params.newPassword);
    account.passwordUpdatedAt = nowIso;
    account.updatedAt = nowIso;
    account.version += 1;

    this.recordAudit({
      sittoAccountId: account.sittoAccountId,
      eventType: 'PASSWORD_CHANGED',
    });

    await this.dispatchBackchannelLogout(account.sittoAccountId, 'PASSWORD_CHANGED');
    return { changed: true };
  }

  unlinkFederatedProvider(
    sittoAccountId: string,
    provider: IamFederatedProvider
  ): { unlinked: true } {
    const account = this.requireAccount(sittoAccountId);
    const linked = this.federatedIdentities.filter(
      (f) => f.sittoAccountId === sittoAccountId
    );
    const targetIdx = this.federatedIdentities.findIndex(
      (f) => f.sittoAccountId === sittoAccountId && f.provider === provider
    );
    if (targetIdx === -1) {
      throw new IamServiceError(
        404,
        'IAM_PROVIDER_NOT_LINKED',
        'Ese proveedor no está vinculado a tu cuenta.'
      );
    }

    const remainingProviders = linked.filter((f) => f.provider !== provider).length;
    if (remainingProviders === 0 && !account.passwordHash) {
      throw new IamServiceError(
        409,
        'IAM_CANNOT_UNLINK_LAST_AUTH_METHOD',
        'No podés desvincular tu único método de acceso sin definir primero una contraseña.'
      );
    }

    this.federatedIdentities.splice(targetIdx, 1);
    this.recordAudit({
      sittoAccountId,
      eventType: 'OAUTH_UNLINKED',
      provider,
    });
    return { unlinked: true };
  }

  getSecurityProfile(sittoAccountId: string) {
    const account = this.requireAccount(sittoAccountId);
    const providers = this.federatedIdentities.filter(
      (f) => f.sittoAccountId === sittoAccountId
    );
    const activeSessions = this.sessions.filter(
      (s) => s.sittoAccountId === sittoAccountId && !s.isRevoked
    );
    return {
      account: this.sanitizeAccount(account),
      hasPassword: account.passwordHash !== null,
      linkedProviders: providers.map((p) => ({
        provider: p.provider,
        providerEmail: p.providerEmail,
        providerTenantId: p.providerTenantId,
        linkedAt: p.linkedAt,
        lastUsedAt: p.lastUsedAt,
      })),
      activeSessions: activeSessions.map((s) => ({
        sessionId: s.sessionId,
        authMethodUsed: s.authMethodUsed,
        mfaVerified: s.mfaVerified,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
      })),
    };
  }

  revokeSessionById(sittoAccountId: string, sessionId: string): { revoked: boolean } {
    const sess = this.sessions.find(
      (s) => s.sittoAccountId === sittoAccountId && s.sessionId === sessionId
    );
    if (!sess) return { revoked: false };
    sess.isRevoked = true;
    return { revoked: true };
  }

  private async mintClientJwt(params: {
    account: IamAccountRecord;
    client: IamOAuthClientRecord;
    authMethodUsed: IamAuthMethod;
    idpTenantId: string | null;
    mfaVerified: boolean;
  }): Promise<{ token: string; claims: IamJwtClaims }> {
    const activeKey = this.signingKeys.find((k) => k.status === 'ACTIVE');
    if (!activeKey) {
      throw new IamServiceError(500, 'IAM_NO_SIGNING_KEY', 'Sin clave JWKS activa.');
    }
    const iat = Math.floor(Date.now() / 1000);
    const amr: string[] = [params.authMethodUsed];
    if (params.mfaVerified) amr.push('MFA_TOTP');

    const claims: IamJwtClaims = {
      iss: this.issuer,
      sub: params.account.sittoAccountId,
      aud: params.client.targetAudience,
      iat,
      exp: iat + params.client.accessTokenTtlSec,
      jti: generateUuidV7(),
      handle: params.account.handle,
      name: params.account.fullName,
      email: params.account.primaryEmail,
      email_verified: params.account.isEmailVerified,
      amr,
      auth_method: params.authMethodUsed,
      idp_tid: params.idpTenantId,
      mfa_verified: params.mfaVerified,
    };

    const token = await signJwtEs256(claims, activeKey.kid, activeKey.privateJwk);
    return { token, claims };
  }

  async resolveAccountIdFromAuth(params: {
    authorizationHeader?: string | null;
    iamSessionToken?: string | null;
  }): Promise<string> {
    await this.ensureInitialized();
    const bearer = params.authorizationHeader?.trim().toLowerCase().startsWith('bearer ')
      ? params.authorizationHeader.trim().slice(7).trim()
      : null;

    if (bearer) {
      const jwks = await this.getPublicJwks();
      const verified = await verifyJwtWithJwks<IamJwtClaims>(bearer, jwks, {
        expectedIssuer: this.issuer,
      });
      if (!verified.valid) {
        throw new IamServiceError(401, 'IAM_INVALID_TOKEN', 'Token Sitto ID inválido.');
      }
      return verified.claims.sub;
    }

    if (params.iamSessionToken) {
      const hash = await sha256Hex(params.iamSessionToken.trim());
      const sess = this.sessions.find((s) => s.sessionHashSha256 === hash);
      if (sess && !sess.isRevoked && Date.parse(sess.expiresAt) > Date.now()) {
        return sess.sittoAccountId;
      }
    }

    throw new IamServiceError(401, 'IAM_UNAUTHORIZED', 'Sesión de Sitto ID requerida.');
  }

  private requireAccount(sittoAccountId: string): IamAccountRecord {
    const found = this.accounts.find(
      (a) => a.sittoAccountId === sittoAccountId && a.status !== 'DELETED'
    );
    if (!found) {
      throw new IamServiceError(404, 'IAM_ACCOUNT_NOT_FOUND', 'Cuenta Sitto ID no encontrada.');
    }
    return found;
  }

  private requireActiveOAuthClient(
    clientId: string,
    redirectUri: string
  ): IamOAuthClientRecord {
    const client = this.oauthClients.find((c) => c.clientId === clientId && c.isActive);
    if (!client) {
      throw new IamServiceError(400, 'IAM_INVALID_CLIENT', 'Cliente OAuth no registrado.');
    }
    // Exact match estricto (prohibido wildcards)
    if (!client.allowedRedirectUris.includes(redirectUri)) {
      throw new IamServiceError(
        400,
        'IAM_INVALID_REDIRECT_URI',
        'redirect_uri no autorizada para este cliente OAuth.'
      );
    }
    return client;
  }

  private sanitizeAccount(account: IamAccountRecord) {
    const {
      passwordHash: _ph,
      mfaTotpSecretEnc: _sec,
      mfaRecoveryHashes: _rec,
      ...rest
    } = account;
    void _ph;
    void _sec;
    void _rec;
    return rest;
  }
}
