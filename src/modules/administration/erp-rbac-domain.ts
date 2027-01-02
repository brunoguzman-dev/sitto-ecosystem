// ============================================================================
// SITTO ERP — DOMINIO RBAC, ALCANCE DE DATOS, ANTI-ESCALADA Y LANDING POR ROL
// Fuente única de verdad pura y determinista para ERP, CRM y Caja PDV.
// ============================================================================

export type ErpRoleCode =
  | 'OWNER_ADMIN'
  | 'GENERAL_MANAGER'
  | 'SALES_LEAD'
  | 'SALES_REP'
  | 'CASHIER_POS'
  | 'ATC_SELLER'
  | 'INVENTORY_OPS'
  | 'EXTERNAL_ACCOUNTANT';

export type ErpDataScope = 'OWN' | 'BRANCH' | 'COMPANY';

export type ErpMembershipStatus = 'ACTIVE' | 'SUSPENDED' | 'REVOKED';

export type ErpPermissionEffect = 'GRANT' | 'DENY';

export type ErpPermissionCode =
  | 'ADM.COMPANY.MANAGE'
  | 'ADM.USERS.MANAGE'
  | 'ADM.INVITES.MANAGE'
  | 'ADM.SECURITY.MANAGE'
  | 'ADM.TIMBRADOS.MANAGE'
  | 'ERP.DASHBOARD.VIEW'
  | 'FIN.LEDGER.READ'
  | 'FIN.LEDGER.POST'
  | 'FIN.TAX_CLOSE.READ'
  | 'FIN.TAX_CLOSE.POST'
  | 'FIN.TAX_CLOSE.EXPORT'
  | 'BNK.RECON.WRITE'
  | 'CRM.ACCESS'
  | 'CRM.LEADS.WRITE'
  | 'CRM.OPPORTUNITIES.WRITE'
  | 'CRM.ALL_COMPANY.READ'
  | 'SALES.DOCS.READ'
  | 'SALES.DOCS.WRITE'
  | 'POS.OPERATE'
  | 'POS.SESSION.MANAGE'
  | 'INV.STOCK.READ'
  | 'INV.STOCK.WRITE'
  | 'PURCH.DOCS.WRITE'
  | 'RPT.STANDARD.READ'
  | 'RPT.CONFIDENTIAL.READ'
  | 'RPT.HR_SALARY.READ';

export interface ErpPermissionOverride {
  permissionCode: ErpPermissionCode | string;
  effect: ErpPermissionEffect;
  reason?: string;
}

export interface ErpRoleDefinition {
  code: ErpRoleCode;
  label: string;
  description: string;
  rank: number;
  defaultScope: ErpDataScope;
  landingRoute: string;
  basePermissions: readonly ErpPermissionCode[];
}

export const ALL_ERP_PERMISSIONS: readonly ErpPermissionCode[] = [
  'ADM.COMPANY.MANAGE',
  'ADM.USERS.MANAGE',
  'ADM.INVITES.MANAGE',
  'ADM.SECURITY.MANAGE',
  'ADM.TIMBRADOS.MANAGE',
  'ERP.DASHBOARD.VIEW',
  'FIN.LEDGER.READ',
  'FIN.LEDGER.POST',
  'FIN.TAX_CLOSE.READ',
  'FIN.TAX_CLOSE.POST',
  'FIN.TAX_CLOSE.EXPORT',
  'BNK.RECON.WRITE',
  'CRM.ACCESS',
  'CRM.LEADS.WRITE',
  'CRM.OPPORTUNITIES.WRITE',
  'CRM.ALL_COMPANY.READ',
  'SALES.DOCS.READ',
  'SALES.DOCS.WRITE',
  'POS.OPERATE',
  'POS.SESSION.MANAGE',
  'INV.STOCK.READ',
  'INV.STOCK.WRITE',
  'PURCH.DOCS.WRITE',
  'RPT.STANDARD.READ',
  'RPT.CONFIDENTIAL.READ',
  'RPT.HR_SALARY.READ',
];

export const ERP_ROLE_MATRIX: Record<ErpRoleCode, ErpRoleDefinition> = {
  OWNER_ADMIN: {
    code: 'OWNER_ADMIN',
    label: 'Propietario / Admin',
    description: 'Control total de la sociedad, seguridad, usuarios, finanzas, fiscal, CRM y PDV.',
    rank: 100,
    defaultScope: 'COMPANY',
    landingRoute: '/erp',
    basePermissions: ALL_ERP_PERMISSIONS,
  },
  GENERAL_MANAGER: {
    code: 'GENERAL_MANAGER',
    label: 'Gerente General',
    description: 'Gestión operativa integral excepto políticas críticas de seguridad ni rol propietario.',
    rank: 80,
    defaultScope: 'COMPANY',
    landingRoute: '/erp',
    basePermissions: ALL_ERP_PERMISSIONS.filter((p) => p !== 'ADM.SECURITY.MANAGE'),
  },
  SALES_LEAD: {
    code: 'SALES_LEAD',
    label: 'Líder Comercial',
    description: 'Supervisa pipeline CRM, prospectos de sucursal, ventas y reportes estándar.',
    rank: 60,
    defaultScope: 'BRANCH',
    landingRoute: '/crm',
    basePermissions: [
      'ERP.DASHBOARD.VIEW',
      'CRM.ACCESS',
      'CRM.LEADS.WRITE',
      'CRM.OPPORTUNITIES.WRITE',
      'CRM.ALL_COMPANY.READ',
      'SALES.DOCS.READ',
      'SALES.DOCS.WRITE',
      'POS.OPERATE',
      'RPT.STANDARD.READ',
    ],
  },
  EXTERNAL_ACCOUNTANT: {
    code: 'EXTERNAL_ACCOUNTANT',
    label: 'Contador Externo',
    description: 'Acceso contable, cierre fiscal, exportaciones tributarias y reportes financieros.',
    rank: 50,
    defaultScope: 'COMPANY',
    landingRoute: '/erp/accounting/tax-close',
    basePermissions: [
      'FIN.LEDGER.READ',
      'FIN.TAX_CLOSE.READ',
      'FIN.TAX_CLOSE.POST',
      'FIN.TAX_CLOSE.EXPORT',
      'BNK.RECON.WRITE',
      'RPT.STANDARD.READ',
      'RPT.CONFIDENTIAL.READ',
    ],
  },
  INVENTORY_OPS: {
    code: 'INVENTORY_OPS',
    label: 'Operador de Inventario',
    description: 'Gestión de stock, almacenes, compras y movimientos logísticos de su sucursal.',
    rank: 45,
    defaultScope: 'BRANCH',
    landingRoute: '/erp/inventory',
    basePermissions: [
      'ERP.DASHBOARD.VIEW',
      'INV.STOCK.READ',
      'INV.STOCK.WRITE',
      'PURCH.DOCS.WRITE',
      'RPT.STANDARD.READ',
    ],
  },
  SALES_REP: {
    code: 'SALES_REP',
    label: 'Vendedor / CRM',
    description: 'Gestiona sus propios prospectos, oportunidades y documentos comerciales.',
    rank: 40,
    defaultScope: 'OWN',
    landingRoute: '/crm',
    basePermissions: [
      'CRM.ACCESS',
      'CRM.LEADS.WRITE',
      'CRM.OPPORTUNITIES.WRITE',
      'SALES.DOCS.READ',
      'SALES.DOCS.WRITE',
    ],
  },
  CASHIER_POS: {
    code: 'CASHIER_POS',
    label: 'Cajero PDV',
    description: 'Opera las cajas asignadas, apertura/cierre de turno y comprobantes al contado.',
    rank: 35,
    defaultScope: 'BRANCH',
    landingRoute: '/erp/pos',
    basePermissions: [
      'POS.OPERATE',
      'POS.SESSION.MANAGE',
      'SALES.DOCS.READ',
      'SALES.DOCS.WRITE',
      'INV.STOCK.READ',
    ],
  },
  ATC_SELLER: {
    code: 'ATC_SELLER',
    label: 'ATC / Vendedor PDV',
    description: 'Atención al cliente y ventas en mostrador con acceso directo al PDV y consulta de stock.',
    rank: 32,
    defaultScope: 'BRANCH',
    landingRoute: '/erp/pos',
    basePermissions: [
      'POS.OPERATE',
      'SALES.DOCS.READ',
      'SALES.DOCS.WRITE',
      'INV.STOCK.READ',
      'CRM.ACCESS',
    ],
  },
};

export const ERP_ROLE_LIST: readonly ErpRoleDefinition[] = Object.values(ERP_ROLE_MATRIX).sort(
  (a, b) => b.rank - a.rank
);

export function normalizeErpRoleCode(raw: string | null | undefined): ErpRoleCode {
  const upper = String(raw ?? '').trim().toUpperCase();
  if (upper in ERP_ROLE_MATRIX) {
    return upper as ErpRoleCode;
  }
  return 'SALES_REP';
}

export function normalizeErpDataScope(
  raw: string | null | undefined,
  fallbackRole: ErpRoleCode = 'SALES_REP'
): ErpDataScope {
  const upper = String(raw ?? '').trim().toUpperCase();
  if (upper === 'OWN' || upper === 'BRANCH' || upper === 'COMPANY') {
    return upper;
  }
  return ERP_ROLE_MATRIX[fallbackRole].defaultScope;
}

export function normalizeErpMembershipStatus(
  raw: string | null | undefined
): ErpMembershipStatus {
  const upper = String(raw ?? '').trim().toUpperCase();
  if (upper === 'SUSPENDED' || upper === 'REVOKED') {
    return upper;
  }
  return 'ACTIVE';
}

/**
 * Precedencia estricta: DENY > GRANT > basePermissions del rol.
 */
export function resolveEffectivePermissions(
  roleCode: ErpRoleCode,
  overrides: readonly ErpPermissionOverride[] = []
): ErpPermissionCode[] {
  const def = ERP_ROLE_MATRIX[roleCode] ?? ERP_ROLE_MATRIX.SALES_REP;
  const effective = new Set<string>(def.basePermissions);
  const denied = new Set<string>();

  for (const ov of overrides) {
    const code = String(ov.permissionCode ?? '').trim().toUpperCase();
    if (!code) continue;
    if (ov.effect === 'DENY') {
      denied.add(code);
    } else if (ov.effect === 'GRANT') {
      effective.add(code);
    }
  }

  denied.forEach((d) => {
    effective.delete(d);
  });

  return Array.from(effective) as ErpPermissionCode[];
}

export function hasErpPermission(
  effectivePermissions: readonly string[] | null | undefined,
  permission: ErpPermissionCode
): boolean {
  if (!effectivePermissions) return false;
  return effectivePermissions.includes(permission);
}

export function resolveErpLandingRoute(roleCode: ErpRoleCode): string {
  return (ERP_ROLE_MATRIX[roleCode] ?? ERP_ROLE_MATRIX.SALES_REP).landingRoute;
}

export class ErpRbacError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'ErpRbacError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Anti-escalada de privilegios:
 * - Solo OWNER_ADMIN puede asignar o modificar el rol OWNER_ADMIN.
 * - Nadie puede asignar un rol con rango superior al propio.
 * - Nadie puede otorgar un override GRANT sobre un permiso que no posee.
 */
export function assertCanAssignRole(params: {
  actorRole: ErpRoleCode;
  actorPermissions: readonly string[];
  targetRole: ErpRoleCode;
  currentTargetRole?: ErpRoleCode | null;
  requestedOverrides?: readonly ErpPermissionOverride[];
}): void {
  const actorDef = ERP_ROLE_MATRIX[params.actorRole];
  const targetDef = ERP_ROLE_MATRIX[params.targetRole];

  if (!actorDef || !targetDef) {
    throw new ErpRbacError(422, 'INVALID_ROLE_CODE', 'Rol ERP inválido.');
  }

  if (
    params.actorRole !== 'OWNER_ADMIN' &&
    (params.targetRole === 'OWNER_ADMIN' || params.currentTargetRole === 'OWNER_ADMIN')
  ) {
    throw new ErpRbacError(
      403,
      'PRIVILEGE_ESCALATION_BLOCKED',
      'Solo un OWNER_ADMIN puede asignar o modificar el rol propietario.'
    );
  }

  if (targetDef.rank > actorDef.rank) {
    throw new ErpRbacError(
      403,
      'PRIVILEGE_ESCALATION_BLOCKED',
      `No podés asignar el rol ${targetDef.code} porque supera tu nivel jerárquico.`
    );
  }

  if (
    params.currentTargetRole &&
    ERP_ROLE_MATRIX[params.currentTargetRole].rank > actorDef.rank
  ) {
    throw new ErpRbacError(
      403,
      'PRIVILEGE_ESCALATION_BLOCKED',
      `No podés modificar un miembro con rol superior (${params.currentTargetRole}).`
    );
  }

  for (const ov of params.requestedOverrides ?? []) {
    if (ov.effect === 'GRANT' && !params.actorPermissions.includes(ov.permissionCode)) {
      throw new ErpRbacError(
        403,
        'PRIVILEGE_ESCALATION_BLOCKED',
        `No podés conceder el permiso '${ov.permissionCode}' porque tu rol no lo posee.`
      );
    }
  }
}

/**
 * Valida restricción por sucursales y cajas PDV asignadas al miembro.
 * Lista vacía significa sin restricción explícita sobre ese eje (acceso global dentro del scope).
 */
export function assertBranchAndPosAllowed(params: {
  allowedBranchIds?: readonly number[] | null;
  allowedPosRegisters?: readonly string[] | null;
  branchId?: number | null;
  registerCode?: string | null;
}): void {
  const branches = params.allowedBranchIds ?? [];
  if (
    branches.length > 0 &&
    params.branchId !== null &&
    params.branchId !== undefined &&
    !branches.includes(Number(params.branchId))
  ) {
    throw new ErpRbacError(
      403,
      'BRANCH_ACCESS_DENIED',
      `Tu usuario no tiene acceso autorizado a la sucursal #${params.branchId}.`
    );
  }

  const registers = (params.allowedPosRegisters ?? [])
    .map((r) => r.trim().toUpperCase())
    .filter(Boolean);
  if (registers.length > 0 && params.registerCode) {
    const cleanReg = params.registerCode.trim().toUpperCase();
    if (!registers.includes(cleanReg)) {
      throw new ErpRbacError(
        403,
        'POS_REGISTER_FORBIDDEN',
        `Tu usuario no está habilitado para operar la caja '${cleanReg}'. Cajas permitidas: ${registers.join(', ')}.`
      );
    }
  }
}

export function extractRbacErrorPayload(err: unknown): {
  statusCode: number;
  code: string;
  message: string;
} | null {
  if (err instanceof ErpRbacError) {
    return { statusCode: err.statusCode, code: err.code, message: err.message };
  }
  return null;
}

export interface ErpActorRbacContext {
  userId: number;
  companyId: number;
  roleCode: ErpRoleCode;
  isPrimaryOwner: boolean;
  dataScope: ErpDataScope;
  allowedBranchIds: number[];
  allowedPosRegisters: string[];
  effectivePermissions: ErpPermissionCode[];
  sessionEpoch: number;
  landingRoute: string;
}
