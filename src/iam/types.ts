// ============================================================================
// SITTO ID — TIPOS ESTRUCTURALES DEL PROVEEDOR CENTRAL DE IDENTIDAD (Doc 17)
// Servicio 100% aislado (sitto_iam_db). Cero acoplamiento con ERP o Workspaces.
// ============================================================================

export type IamFederatedProvider = 'GOOGLE' | 'MICROSOFT_ENTRA' | 'ATLASSIAN';

export type IamAuthMethod = 'PASSWORD' | IamFederatedProvider;

export type IamAccountStatus =
  | 'ACTIVE'
  | 'PENDING_VERIFICATION'
  | 'LOCKED'
  | 'SUSPENDED'
  | 'DELETED';

export type IamSigningKeyStatus = 'ACTIVE' | 'VERIFY_ONLY' | 'RETIRED';

export type IamActionTokenType = 'VERIFY_EMAIL' | 'RESET_PASSWORD' | 'CHANGE_EMAIL';

export type IamAuditEventType =
  | 'REGISTER'
  | 'EMAIL_VERIFIED'
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'OAUTH_LINKED'
  | 'OAUTH_UNLINKED'
  | 'PASSWORD_CHANGED'
  | 'PASSWORD_RESET'
  | 'MFA_ENABLED'
  | 'MFA_VERIFIED'
  | 'MFA_DISABLED'
  | 'TOKEN_EXCHANGED'
  | 'TOKEN_REUSE_DETECTED'
  | 'LOGOUT_GLOBAL'
  | 'ACCOUNT_LOCKED';

export interface IamPasswordDigest {
  algorithm: 'ARGON2ID';
  memoryKiB: number;
  iterations: number;
  parallelism: number;
  saltHex: string;
  hashHex: string;
  kdfEngine: 'PBKDF2-SHA256-120K';
}

export interface IamAccountRecord {
  sittoAccountId: string; // UUIDv7 inmutable (claim 'sub')
  handle: string; // Sin '@', minúsculas
  fullName: string;
  primaryEmail: string;
  isEmailVerified: boolean;
  emailVerifiedAt: string | null;
  passwordHash: IamPasswordDigest | null; // NULL si creada solo con SSO o anulada anti-Pre-Account-Takeover
  passwordUpdatedAt: string | null;
  avatarUrl?: string;
  locale: string;
  timezoneIana: string;

  mfaEnabled: boolean;
  mfaTotpSecretEnc: string | null;
  mfaRecoveryHashes: string[]; // hashes SHA-256 / salt de 10 códigos de un solo uso
  mfaEnrolledAt: string | null;

  status: IamAccountStatus;
  failedLoginCount: number;
  lockoutStrikes: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  lastLoginIp: string | null;
  version: number;

  createdAt: string;
  updatedAt: string;
}

export interface IamFederatedIdentityRecord {
  fedId: number;
  sittoAccountId: string;
  provider: IamFederatedProvider;
  providerTenantId: string | null; // Entra Tenant ID ('tid') o Atlassian Cloud ID
  providerSubjectId: string; // 'sub' o 'oid' inmutable
  providerEmail: string;
  emailVerifiedAtLink: boolean;
  linkedAt: string;
  lastUsedAt: string | null;
}

export interface IamWebAuthnCredentialRecord {
  credentialIdBase64Url: string;
  sittoAccountId: string;
  publicKeyCoseBase64: string;
  signCount: number;
  deviceLabel: string;
  transports: string[];
  lastUsedAt: string | null;
  createdAt: string;
}

export interface IamOAuthClientRecord {
  clientId: 'sitto-workspaces' | 'sitto-erp' | string;
  clientName: string;
  targetAudience: 'sitto-workspaces' | 'sitto-erp-gate' | string;
  allowedRedirectUris: string[];
  allowedOrigins: string[];
  backchannelLogoutUri: string;
  webhookSecret: string; // Secreto para firmar HMAC-SHA256 del Back-Channel Logout
  accessTokenTtlSec: number; // 300s sitto-erp-gate | 900s sitto-workspaces
  isActive: boolean;
  createdAt: string;
}

export interface IamAuthorizationCodeRecord {
  codeHashSha256: string;
  sittoAccountId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string; // S256
  authMethodUsed: IamAuthMethod;
  idpTenantId: string | null;
  mfaVerified: boolean;
  mfaVerifiedAt: string | null;
  nonce: string | null;
  isUsed: boolean;
  expiresAt: string;
  createdAt: string;
}

export interface IamRefreshTokenRecord {
  tokenId: string;
  familyId: string;
  sittoAccountId: string;
  clientId: string;
  tokenHashSha256: string;
  authMethodUsed: IamAuthMethod;
  idpTenantId: string | null;
  mfaVerified: boolean;
  userAgent: string | null;
  ipAddress: string | null;
  isRevoked: boolean;
  revokedReason: string | null;
  replacedByTokenId: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface IamPublicJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
  kid: string;
  use: 'sig';
  alg: 'ES256';
}

export interface IamSigningKeyRecord {
  kid: string;
  algorithm: 'ES256';
  publicJwk: IamPublicJwk;
  privateJwk: JsonWebKey;
  status: IamSigningKeyStatus;
  activatedAt: string;
  expiresAt: string;
}

export interface IamActionTokenRecord {
  tokenHashSha256: string;
  sittoAccountId: string;
  actionType: IamActionTokenType;
  targetValue: string | null;
  isUsed: boolean;
  expiresAt: string;
  createdAt: string;
}

export interface IamSecurityAuditEvent {
  eventId: number;
  sittoAccountId: string | null;
  clientId: string | null;
  eventType: IamAuditEventType;
  provider: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  metadataJson: Record<string, unknown>;
  createdAt: string;
}

export interface IamJwtClaims {
  iss: string;
  sub: string; // sittoAccountId UUIDv7
  aud: string; // 'sitto-workspaces' | 'sitto-erp-gate'
  iat: number;
  exp: number;
  jti: string;
  handle: string;
  name: string;
  email: string;
  email_verified: boolean;
  amr: string[];
  auth_method: IamAuthMethod;
  idp_tid: string | null;
  mfa_verified: boolean;
}

export interface IamMfaChallengeRecord {
  challengeTokenHash: string;
  sittoAccountId: string;
  authMethodUsed: IamAuthMethod;
  idpTenantId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: string;
  consumed: boolean;
}

export interface IamSessionRecord {
  sessionId: string;
  sessionHashSha256: string;
  sittoAccountId: string;
  authMethodUsed: IamAuthMethod;
  idpTenantId: string | null;
  mfaVerified: boolean;
  ipAddress: string | null;
  userAgent: string | null;
  isRevoked: boolean;
  expiresAt: string;
  createdAt: string;
}

export class IamServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'IamServiceError';
  }
}

export interface BackchannelLogoutPayload {
  event: 'backchannel_logout';
  client_id: string;
  sitto_account_id: string;
  reason: string;
  issued_at: string;
}

export type BackchannelLogoutDispatcher = (params: {
  clientId: string;
  uri: string;
  rawBody: string;
  signatureHex: string;
  payload: BackchannelLogoutPayload;
}) => Promise<void> | void;
