// ============================================================================
// SITTO ERP KERNEL — IDENTIDAD, SESIONES Y SEGURIDAD DE PRODUCCIÓN (ZERO-SEED)
// PBKDF2-SHA256 con salt CSPRNG, rate limit persistente, tokens hasheados en DB
// y aislamiento estricto multi-tenant. Cero cuentas ficticias precargadas.
// ============================================================================

import { normalizarUsernameSitto, esUsernameValidoSitto } from '@/domain/micromodulos/auth-equipo-onboarding';
import type { ErpPersistenceDriver, VersionedTenantEntity } from '../../persistence/driver';
import {
  generateSecureId,
  generateSecureRandomHex,
  hashPasswordSecure,
  sha256Hex,
  verifyPasswordSecure,
  type PasswordHashRecord,
} from '../crypto';
import { createDefaultTenantModules } from '../feature-flags';
import { collectGrantsForRoleCodes } from '../roles';
import { evaluateErpAuthorization } from '../security';
import type {
  CurrencyCode,
  ErpActorContext,
  ErpRoleDefinition,
  TenantId,
  TenantModuleConfig,
  UserId,
} from '../types';
import { AuditLedgerService } from './audit-ledger.service';

export interface TenantRecord extends VersionedTenantEntity {
  name: string;
  legalName?: string;
  taxIdOpt?: string; // Opcional en V1 (sin requerimiento de RUC)
  planTier: 'DEMO' | 'COMERCIAL';
  baseCurrency: CurrencyCode;
  timezone: string;
  status: 'ACTIVE' | 'SUSPENDED';
}

export interface PersistedTenantModuleRecord
  extends TenantModuleConfig,
    VersionedTenantEntity {}

export interface UserAccountRecord extends VersionedTenantEntity {
  username: string;
  email: string;
  fullName: string;
  password: PasswordHashRecord;
  roleCodes: ErpRoleDefinition['code'][];
  branchIds: string[];
  teamIds: string[];
  failedAttempts: number;
  lockedUntilUtc: string | null;
  active: boolean;
}

export interface AuthSessionRecord extends VersionedTenantEntity {
  userId: UserId;
  /** Solo almacenamos SHA-256 del token de sesión (jamás el token crudo en DB). */
  tokenHash: string;
  expiresAtUtc: string;
  revokedAtUtc: string | null;
}

export interface InvitationRecord extends VersionedTenantEntity {
  teamId?: string;
  code: string;
  roleCode: ErpRoleDefinition['code'];
  createdByUserId: UserId;
  acceptedByUserId: UserId | null;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  expiresAtUtc: string;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;

export class AuthKernelService {
  private readonly audit: AuditLedgerService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
  }

  /**
   * Registra una nueva empresa (Tenant) con su usuario titular ERP_ADMIN y
   * habilita únicamente los módulos núcleo por defecto (Feature Flags).
   */
  async registerTenantAndAdmin(params: {
    tenantName: string;
    planTier?: 'DEMO' | 'COMERCIAL';
    fullName: string;
    username: string;
    email: string;
    password: string;
    roleCode?: 'ERP_ADMIN' | 'TEAM_LEADER';
  }): Promise<{
    tenant: TenantRecord;
    user: Omit<UserAccountRecord, 'password'>;
    rawSessionToken: string;
    session: AuthSessionRecord;
  }> {
    const tenantName = params.tenantName.trim();
    const fullName = params.fullName.trim();
    const username = normalizarUsernameSitto(params.username);
    const email = params.email.trim().toLowerCase();

    if (tenantName.length < 2) {
      throw new Error('Ingresá el nombre de tu empresa u organización.');
    }
    if (fullName.length < 2) {
      throw new Error('Ingresá tu nombre y apellido completos.');
    }
    if (!esUsernameValidoSitto(username)) {
      throw new Error('Definí un @usuario válido (mínimo 3 caracteres alfanuméricos).');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Ingresá un correo electrónico válido.');
    }
    if (params.password.length < 8) {
      throw new Error('La contraseña de producción debe tener al menos 8 caracteres.');
    }

    const usersCol = this.driver.collection<UserAccountRecord>('users');
    const existingUsers = await usersCol.findAllUnscoped(
      (u) => u.username === username || u.email === email
    );
    if (existingUsers.some((u) => u.email === email)) {
      throw new Error('Ya existe una cuenta registrada con ese correo electrónico.');
    }
    if (existingUsers.some((u) => u.username === username)) {
      throw new Error(`El identificador @${username} ya está en uso.`);
    }

    const passwordHash = await hashPasswordSecure(params.password);
    const nowUtc = new Date().toISOString();
    const tenantId = generateSecureId('ten');
    const userId = generateSecureId('usr');
    const rawSessionToken = generateSecureRandomHex(32);
    const tokenHash = await sha256Hex(rawSessionToken);
    const expiresAtUtc = new Date(Date.now() + SESSION_TTL_MS).toISOString();

    return this.driver.runInTransaction(async () => {
      const tenantsCol = this.driver.collection<TenantRecord>('tenants');
      const modulesCol =
        this.driver.collection<PersistedTenantModuleRecord>('tenant_modules');
      const sessionsCol = this.driver.collection<AuthSessionRecord>('auth_sessions');

      const tenant = await tenantsCol.insert({
        id: tenantId,
        tenantId,
        name: tenantName,
        planTier: params.planTier ?? 'DEMO',
        baseCurrency: 'PYG',
        timezone: 'America/Asuncion',
        status: 'ACTIVE',
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      const defaultMods = createDefaultTenantModules(nowUtc);
      for (const mod of defaultMods) {
        await modulesCol.insert({
          id: `mod_${tenantId}_${mod.moduleKey}`,
          tenantId,
          ...mod,
          enabledByUserId: mod.enabled ? userId : undefined,
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });
      }

      const roleCode = params.roleCode ?? 'ERP_ADMIN';
      const userRecord = await usersCol.insert({
        id: userId,
        tenantId,
        username,
        email,
        fullName,
        password: passwordHash,
        roleCodes: [roleCode],
        branchIds: [],
        teamIds: [],
        failedAttempts: 0,
        lockedUntilUtc: null,
        active: true,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      const session = await sessionsCol.insert({
        id: generateSecureId('ses'),
        tenantId,
        userId,
        tokenHash,
        expiresAtUtc,
        revokedAtUtc: null,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId,
        actorUserId: userId,
        module: 'CORE_ORG',
        entityType: 'TENANT',
        entityId: tenantId,
        action: 'REGISTER_TENANT_ADMIN',
        after: { tenantId, name: tenantName, planTier: tenant.planTier, username },
      });

      const { password: _omitted, ...safeUser } = userRecord;
      void _omitted;
      return { tenant, user: safeUser, rawSessionToken, session };
    });
  }

  /**
   * Emite una invitación criptográfica segura dentro del tenant del actor.
   */
  async createInvitation(params: {
    actor: ErpActorContext;
    roleCode: ErpRoleDefinition['code'];
    teamId?: string;
    ttlHours?: number;
  }): Promise<InvitationRecord> {
    const auth = evaluateErpAuthorization({
      actor: params.actor,
      targetTenantId: params.actor.tenantId,
      module: 'CORE_ORG',
      resource: 'invitation',
      action: 'create',
      targetTeamId: params.teamId,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? 'Sin permisos para emitir invitaciones en esta empresa.');
    }

    const isSuperAdmin = params.actor.roleCodes.includes('SUPER_ADMIN');
    const isErpAdmin = isSuperAdmin || params.actor.roleCodes.includes('ERP_ADMIN');
    if (params.roleCode === 'SUPER_ADMIN' && !isSuperAdmin) {
      throw new Error('Escalamiento de privilegios bloqueado: solo SUPER_ADMIN puede invitar SUPER_ADMIN.');
    }
    if (params.roleCode !== 'COLLABORATOR' && !isErpAdmin) {
      throw new Error(
        `Escalamiento de privilegios bloqueado: solo ERP_ADMIN puede asignar el rol '${params.roleCode}'.`
      );
    }

    const col = this.driver.collection<InvitationRecord>('invitations');
    const nowUtc = new Date().toISOString();
    const expiresAtUtc = new Date(
      Date.now() + (params.ttlHours ?? 72) * 60 * 60 * 1000
    ).toISOString();
    const code = `SITTO-${generateSecureRandomHex(6).toUpperCase()}`;

    return this.driver.runInTransaction(async () => {
      const inv = await col.insert({
        id: generateSecureId('inv'),
        tenantId: params.actor.tenantId,
        teamId: params.teamId,
        code,
        roleCode: params.roleCode,
        createdByUserId: params.actor.userId,
        acceptedByUserId: null,
        status: 'PENDING',
        expiresAtUtc,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: params.actor.tenantId,
        actorUserId: params.actor.userId,
        module: 'CORE_ORG',
        entityType: 'INVITATION',
        entityId: inv.id,
        action: 'CREATE_INVITATION',
        after: { code: inv.code, roleCode: inv.roleCode, teamId: inv.teamId },
      });

      return inv;
    });
  }

  /**
   * Registra un usuario nuevo uniéndose a un Tenant existente mediante código de invitación válido.
   */
  async acceptInvitationAndRegister(params: {
    invitationCode: string;
    fullName: string;
    username: string;
    email: string;
    password: string;
  }): Promise<{
    user: Omit<UserAccountRecord, 'password'>;
    rawSessionToken: string;
    session: AuthSessionRecord;
  }> {
    const invCol = this.driver.collection<InvitationRecord>('invitations');
    const codeNorm = params.invitationCode.trim().toUpperCase();
    const matches = await invCol.findAllUnscoped((i) => i.code === codeNorm);
    const inv = matches[0];

    if (!inv || inv.status !== 'PENDING') {
      throw new Error('El código de invitación no es válido o ya fue utilizado.');
    }
    if (Date.parse(inv.expiresAtUtc) < Date.now()) {
      throw new Error('El código de invitación ha expirado.');
    }

    const username = normalizarUsernameSitto(params.username);
    const email = params.email.trim().toLowerCase();
    if (!esUsernameValidoSitto(username)) {
      throw new Error('Definí un @usuario válido (mínimo 3 caracteres).');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Ingresá un correo electrónico válido.');
    }
    if (params.password.length < 8) {
      throw new Error('La contraseña debe tener al menos 8 caracteres.');
    }

    const usersCol = this.driver.collection<UserAccountRecord>('users');
    const dup = await usersCol.findAllUnscoped(
      (u) => u.username === username || u.email === email
    );
    if (dup.length > 0) {
      throw new Error('El @usuario o correo electrónico ya se encuentra registrado.');
    }

    const passwordHash = await hashPasswordSecure(params.password);
    const nowUtc = new Date().toISOString();
    const userId = generateSecureId('usr');
    const rawSessionToken = generateSecureRandomHex(32);
    const tokenHash = await sha256Hex(rawSessionToken);
    const expiresAtUtc = new Date(Date.now() + SESSION_TTL_MS).toISOString();

    return this.driver.runInTransaction(async () => {
      const userRecord = await usersCol.insert({
        id: userId,
        tenantId: inv.tenantId,
        username,
        email,
        fullName: params.fullName.trim(),
        password: passwordHash,
        roleCodes: [inv.roleCode],
        branchIds: [],
        teamIds: inv.teamId ? [inv.teamId] : [],
        failedAttempts: 0,
        lockedUntilUtc: null,
        active: true,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await invCol.updateWithVersion(
        {
          ...inv,
          status: 'ACCEPTED',
          acceptedByUserId: userId,
          updatedAtUtc: nowUtc,
        },
        inv.version
      );

      const sessionsCol = this.driver.collection<AuthSessionRecord>('auth_sessions');
      const session = await sessionsCol.insert({
        id: generateSecureId('ses'),
        tenantId: inv.tenantId,
        userId,
        tokenHash,
        expiresAtUtc,
        revokedAtUtc: null,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.audit.record({
        tenantId: inv.tenantId,
        actorUserId: userId,
        module: 'CORE_ORG',
        entityType: 'USER',
        entityId: userId,
        action: 'ACCEPT_INVITATION',
        after: { username, roleCode: inv.roleCode, invitationId: inv.id },
      });

      const { password: _omitted, ...safeUser } = userRecord;
      void _omitted;
      return { user: safeUser, rawSessionToken, session };
    });
  }

  /**
   * Autentica credenciales con verificación PBKDF2-SHA256 en tiempo constante y rate-limit persistido.
   */
  async authenticate(
    identifier: string,
    password: string,
    nowMs: number = Date.now()
  ): Promise<{
    ok: boolean;
    error?: string;
    rawSessionToken?: string;
    actor?: ErpActorContext;
  }> {
    const trimmed = identifier.trim().toLowerCase();
    const clean = trimmed.includes('@') && !trimmed.startsWith('@')
      ? trimmed
      : normalizarUsernameSitto(trimmed);
    if (!clean || !password) {
      return { ok: false, error: 'Ingresá tu usuario/correo y contraseña.' };
    }

    const usersCol = this.driver.collection<UserAccountRecord>('users');
    const found = (
      await usersCol.findAllUnscoped(
        (u) => u.username === clean || u.email === clean
      )
    )[0];

    if (!found || !found.active) {
      return { ok: false, error: 'Credenciales inválidas.' };
    }

    if (found.lockedUntilUtc && Date.parse(found.lockedUntilUtc) > nowMs) {
      const waitSec = Math.ceil((Date.parse(found.lockedUntilUtc) - nowMs) / 1000);
      return {
        ok: false,
        error: `Demasiados intentos fallidos. Esperá ${waitSec}s antes de reintentar.`,
      };
    }

    const validPassword = await verifyPasswordSecure(password, found.password);
    const nowUtc = new Date(nowMs).toISOString();

    if (!validPassword) {
      const priorWindowExpired =
        found.lockedUntilUtc !== null && Date.parse(found.lockedUntilUtc) <= nowMs;
      const nextAttempts = (priorWindowExpired ? 0 : found.failedAttempts) + 1;
      const lockedUntilUtc =
        nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS
          ? new Date(nowMs + LOCKOUT_MS).toISOString()
          : null;
      await usersCol.updateWithVersion(
        {
          ...found,
          failedAttempts: nextAttempts,
          lockedUntilUtc,
          updatedAtUtc: nowUtc,
        },
        found.version
      );
      return {
        ok: false,
        error: lockedUntilUtc
          ? 'Demasiados intentos fallidos. Cuenta bloqueada temporalmente por 30 segundos.'
          : 'Credenciales inválidas.',
      };
    }

    const rawSessionToken = generateSecureRandomHex(32);
    const tokenHash = await sha256Hex(rawSessionToken);
    const expiresAtUtc = new Date(nowMs + SESSION_TTL_MS).toISOString();

    const session = await this.driver.runInTransaction(async () => {
      await usersCol.updateWithVersion(
        {
          ...found,
          failedAttempts: 0,
          lockedUntilUtc: null,
          updatedAtUtc: nowUtc,
        },
        found.version
      );

      const sessionsCol = this.driver.collection<AuthSessionRecord>('auth_sessions');
      return sessionsCol.insert({
        id: generateSecureId('ses'),
        tenantId: found.tenantId,
        userId: found.id,
        tokenHash,
        expiresAtUtc,
        revokedAtUtc: null,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
    });

    return {
      ok: true,
      rawSessionToken,
      actor: {
        tenantId: found.tenantId,
        userId: found.id,
        roleCodes: found.roleCodes,
        grants: collectGrantsForRoleCodes(found.roleCodes),
        branchIds: found.branchIds,
        teamIds: found.teamIds,
        sessionId: session.id,
      },
    };
  }

  /**
   * Valida un token de sesión crudo comparando su SHA-256 contra sesiones activas no revocadas.
   */
  async validateSessionToken(
    rawSessionToken: string,
    nowMs: number = Date.now()
  ): Promise<ErpActorContext | null> {
    if (!rawSessionToken.trim()) return null;
    const tokenHash = await sha256Hex(rawSessionToken);
    const sessionsCol = this.driver.collection<AuthSessionRecord>('auth_sessions');
    const session = (
      await sessionsCol.findAllUnscoped((s) => s.tokenHash === tokenHash)
    )[0];

    if (!session || session.revokedAtUtc !== null) return null;
    if (Date.parse(session.expiresAtUtc) <= nowMs) return null;

    const usersCol = this.driver.collection<UserAccountRecord>('users');
    const user = await usersCol.findById(session.tenantId, session.userId);
    if (!user || !user.active) return null;

    return {
      tenantId: user.tenantId,
      userId: user.id,
      roleCodes: user.roleCodes,
      grants: collectGrantsForRoleCodes(user.roleCodes),
      branchIds: user.branchIds,
      teamIds: user.teamIds,
      sessionId: session.id,
    };
  }

  async revokeSession(rawSessionToken: string): Promise<boolean> {
    const tokenHash = await sha256Hex(rawSessionToken);
    const sessionsCol = this.driver.collection<AuthSessionRecord>('auth_sessions');
    const session = (
      await sessionsCol.findAllUnscoped((s) => s.tokenHash === tokenHash)
    )[0];
    if (!session || session.revokedAtUtc !== null) return false;
    const nowUtc = new Date().toISOString();
    await sessionsCol.updateWithVersion(
      {
        ...session,
        revokedAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
      },
      session.version
    );
    return true;
  }
}
