// ============================================================================
// SITTO ERP — TIPOS DEL AUTH GATE Y CONTROL DE ACCESO MULTI-TENANT (Doc 18)
// Cero conexión ni referencia con servicios externos al ERP excepto JWKS de Sitto ID.
// ============================================================================

import type { IamAuthMethod } from '@/iam/types';

export type ErpAuthMethod = IamAuthMethod;

export type ErpInviteType = 'PERSONAL' | 'TEAM_TOKEN';
export type ErpInviteStatus = 'PENDING' | 'REDEEMED' | 'REVOKED' | 'EXPIRED';
export type ErpLicenseType = 'PROFESSIONAL' | 'LIMITED' | 'FINANCIAL';

export interface AdmCompanyRecord {
  companyId: string;
  companyCode: string; // slug único ej. 'grupo-industrial-sur'
  legalName: string;
  status: 'ACTIVE' | 'SUSPENDED';
  baseCurrency: 'PYG' | 'USD';
  createdAt: string;
}

export interface AdmErpUserRecord {
  userId: string;
  companyId: string;
  sittoAccountId: string; // UUIDv7 inmutable de Sitto ID (sin passwordHash humano)
  sittoHandleCached: string;
  userCode: string;
  fullName: string;
  email: string;
  isSuperuser: boolean;
  permissions: string[]; // ej. ['ADM.USER.MANAGE', 'ADM.AUTH.MANAGE']
  groupIds: string[];
  defaultBranchId: string;
  allowedBranchIds: string[];
  employeeId: string | null;
  licenseType: ErpLicenseType;
  isActive: boolean;
  linkedAt: string;
}

export interface AdmCompanyAuthPolicyRecord {
  companyId: string;
  allowedAuthMethods: ErpAuthMethod[];
  allowedEntraTenantId: string | null;
  allowedAtlassianCloudId: string | null;
  allowedEmailDomains: string[];
  requireVerifiedEmail: boolean;
  requireMfaInErp: boolean;
  ipAllowlist: string[]; // CIDRs o IPs exactas
  erpAccessTokenTtlSec: number; // 300..1800
  erpSessionMaxHours: number; // 1..24
  allowCompanyCodeLookup: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface AdmCompanyAccessInviteRecord {
  inviteId: string;
  companyId: string;
  inviteType: ErpInviteType;
  inviteCodeHash: string; // SHA-256 únicamente
  targetEmail: string | null;
  targetHandle: string | null;
  presetUserCode: string | null;
  presetGroupIds: string[];
  presetBranchIds: string[];
  presetEmployeeId: string | null;
  presetLicenseType: ErpLicenseType;
  maxUses: number;
  currentUses: number;
  failedAttempts: number;
  status: ErpInviteStatus;
  expiresAt: string;
  createdBy: string;
  createdAt: string;
}

export interface AdmCompanyInviteRedemptionRecord {
  redemptionId: number;
  inviteId: string;
  companyId: string;
  sittoAccountId: string;
  createdErpUserId: string;
  redeemedIp: string | null;
  redeemedAt: string;
}

export interface AdmErpSessionRecord {
  sessionId: string; // Claim 'sid' del JWT ERP
  companyId: string;
  userId: string;
  sittoAccountId: string;
  authMethodUsed: ErpAuthMethod;
  mfaVerified: boolean;
  ipAddress: string | null;
  userAgent: string | null;
  refreshTokenHashSha256: string;
  isRevoked: boolean;
  revokedReason: string | null;
  expiresAt: string;
  lastActivityAt: string;
  createdAt: string;
}

export interface ErpSessionJwtClaims {
  iss: string; // 'https://erp.sitto.app'
  aud: 'sitto-erp';
  sub: string; // sittoAccountId UUIDv7
  tid: string; // companyId (obligatorio para RLS)
  uid: string; // adm_users.userId
  sid: string; // adm_erp_sessions.sessionId
  iat: number;
  exp: number;
  jti: string;
  handle: string;
  user_code: string;
  auth_method: ErpAuthMethod;
  mfa_verified: boolean;
  default_branch_id: string;
  allowed_branch_ids: string[];
}

export interface ErpRlsContext {
  currentCompanyId: string;
  currentUserId: string;
  currentBranchId: string;
  sqlSetLocalStatements: string[];
}

export class ErpGateError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly metadata?: {
      requiredActions?: string[];
      stepUpAuthorizeUrl?: string;
    }
  ) {
    super(message);
    this.name = 'ErpGateError';
  }
}
