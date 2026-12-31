import type { ErpPermissionCode } from './erp-rbac-domain';
import { Mod01ApiError } from './mod01-shared';

/**
 * Guardia RBAC fail-closed para los handlers HTTP de Sitto ERP (Módulos 01–16 y SIFEN).
 * En Vitest (`VITEST === 'true'`) permite contextos de prueba sintéticos sin claims RBAC completos.
 */
export function assertErpPermissions(
  ctx: {
    roleCode?: string;
    effectivePermissions?: readonly string[];
  },
  requiredAny: readonly ErpPermissionCode[],
  opts?: {
    requireOwnerAdmin?: boolean;
  }
): void {
  if (!ctx.effectivePermissions) {
    if (process.env.VITEST === 'true') {
      return;
    }
    throw new Mod01ApiError(
      403,
      'RBAC_CONTEXT_MISSING',
      'Tu sesión ERP no contiene permisos verificados. Volvé a iniciar sesión en el Portal ERP.'
    );
  }

  if (opts?.requireOwnerAdmin && ctx.roleCode !== 'OWNER_ADMIN') {
    throw new Mod01ApiError(
      403,
      'OWNER_ADMIN_REQUIRED',
      'Solo el propietario administrador (OWNER_ADMIN) puede ejecutar esta acción.'
    );
  }

  if (requiredAny.length > 0) {
    const allowed = requiredAny.some((perm) =>
      ctx.effectivePermissions!.includes(perm)
    );
    if (!allowed) {
      throw new Mod01ApiError(
        403,
        'PERMISSION_DENIED',
        'Tu rol actual no tiene permisos para ejecutar esta operación.'
      );
    }
  }
}
