// ============================================================================
// SITTO ERP KERNEL — MOTOR DE SEGURIDAD RBAC + ABAC + SEGREGACIÓN DE FUNCIONES
// Estándar OWASP ASVS L2 & Controles de Auditoría Interna (SoD estilo SAP GRC).
// ============================================================================

import type {
  ErpActorContext,
  ErpModuleKey,
  MinorUnitAmount,
  PermissionAction,
  TenantId,
} from './types';

export interface AuthorizationCheckInput {
  actor: ErpActorContext;
  targetTenantId: TenantId;
  module: ErpModuleKey;
  resource: string;
  action: PermissionAction;
  amountPyg?: MinorUnitAmount;
  targetBranchId?: string;
  targetTeamId?: string;
  targetOwnerUserId?: string;
}

export interface AuthorizationDecision {
  allowed: boolean;
  reason?: string;
}

/**
 * Evalúa autorización multi-tenant estricta (aislamiento de tenant + RBAC + ABAC).
 */
export function evaluateErpAuthorization(
  input: AuthorizationCheckInput
): AuthorizationDecision {
  const {
    actor,
    targetTenantId,
    module,
    resource,
    action,
    amountPyg,
    targetBranchId,
    targetTeamId,
    targetOwnerUserId,
  } = input;

  // 1. Aislamiento estricto Multi-Tenant (jamás cruzar tenants)
  if (!actor.tenantId || actor.tenantId !== targetTenantId) {
    return {
      allowed: false,
      reason: 'Acceso denegado: violación de aislamiento multi-empresa (tenant_id).',
    };
  }

  // 2. Super Admin / ERP Admin con permiso explícito dentro del mismo tenant
  const matchingGrants = actor.grants.filter(
    (g) =>
      g.module === module &&
      (g.resource === '*' || g.resource === resource) &&
      (g.actions.includes('admin') || g.actions.includes(action))
  );

  if (matchingGrants.length === 0) {
    return {
      allowed: false,
      reason: `Permiso insuficiente para ejecutar '${action}' sobre '${module}:${resource}'.`,
    };
  }

  // 3. Verificación ABAC (Alcance organizacional + límite monetario de aprobación)
  for (const grant of matchingGrants) {
    const scopeOk =
      grant.scope === 'TENANT' ||
      (grant.scope === 'BRANCH' &&
        (!targetBranchId || actor.branchIds.includes(targetBranchId))) ||
      (grant.scope === 'TEAM' &&
        (!targetTeamId || actor.teamIds.includes(targetTeamId))) ||
      (grant.scope === 'SELF' &&
        (!targetOwnerUserId || targetOwnerUserId === actor.userId));

    if (!scopeOk) continue;

    if (
      action === 'approve' &&
      typeof amountPyg === 'number' &&
      typeof grant.maxApprovalAmountPyg === 'number' &&
      amountPyg > grant.maxApprovalAmountPyg
    ) {
      continue;
    }

    return { allowed: true };
  }

  if (action === 'approve' && typeof amountPyg === 'number') {
    return {
      allowed: false,
      reason: `El monto (Gs. ${amountPyg}) excede tu límite de aprobación autorizado o tu alcance organizacional.`,
    };
  }

  return {
    allowed: false,
    reason: `Alcance organizacional insuficiente para '${module}:${resource}'.`,
  };
}

export interface SegregationOfDutiesInput {
  creatorUserId: string;
  approverUserId: string;
  amountPyg: MinorUnitAmount;
  /** Umbral desde el cual aplica SoD obligatorio (por defecto Gs. 1.000.000). */
  sodThresholdPyg?: MinorUnitAmount;
  /** Permite auto-aprobación controlada únicamente en microempresas de 1 administrador único. */
  allowSingleOwnerException?: boolean;
}

/**
 * Segregación de Funciones (SoD — Segregation of Duties):
 * Garantiza que quien crea un documento de gasto/compra no pueda auto-aprobarlo
 * cuando supera el umbral de control interno.
 */
export function validateSegregationOfDuties(
  input: SegregationOfDutiesInput
): AuthorizationDecision {
  const threshold = input.sodThresholdPyg ?? 1_000_000;
  if (input.creatorUserId !== input.approverUserId) {
    return { allowed: true };
  }
  if (input.amountPyg < threshold) {
    return { allowed: true };
  }
  if (input.allowSingleOwnerException) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Control SoD activo: el creador del documento no puede auto-aprobar montos iguales o superiores a Gs. ${threshold.toLocaleString('es-PY')}. Requiere aprobación de otro responsable.`,
  };
}
