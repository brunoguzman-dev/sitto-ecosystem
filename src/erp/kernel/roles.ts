// ============================================================================
// SITTO ERP KERNEL — CATÁLOGO DE ROLES EMPRESARIALES (RBAC + ABAC)
// Define permisos granulares por módulo y topes de aprobación monetaria.
// ============================================================================

import type { RolOperativo } from '@/types/sitto-ops';
import type {
  ErpModuleKey,
  ErpPermissionGrant,
  ErpRoleDefinition,
} from './types';

const ALL_MODULES: ErpModuleKey[] = [
  'CORE_ORG',
  'HR_OPERATIONS',
  'PROJECTS_TASKS',
  'SITTO_WORKSPACES',
  'SITTO_WALLET_INTERNAL',
  'INVENTORY_LOGISTICS',
  'PURCHASING_P2P',
  'SALES_CRM_O2C',
  'ACCOUNTING_INTERNAL',
  'ANALYTICS_BI',
];

function fullAdminGrants(): ErpPermissionGrant[] {
  return ALL_MODULES.map((module) => ({
    module,
    resource: '*',
    actions: ['read', 'create', 'update', 'approve', 'post', 'void', 'export', 'admin'],
    scope: 'TENANT',
  }));
}

export const ERP_ROLE_CATALOG: Record<ErpRoleDefinition['code'], ErpRoleDefinition> = {
  SUPER_ADMIN: {
    id: 'role-super-admin',
    code: 'SUPER_ADMIN',
    name: 'Super Administrador de Plataforma',
    grants: fullAdminGrants(),
  },
  ERP_ADMIN: {
    id: 'role-erp-admin',
    code: 'ERP_ADMIN',
    name: 'Administrador Corporativo ERP',
    grants: fullAdminGrants(),
  },
  FINANCE_CONTROLLER: {
    id: 'role-finance-controller',
    code: 'FINANCE_CONTROLLER',
    name: 'Controller Financiero y Presupuestos',
    grants: [
      { module: 'CORE_ORG', resource: '*', actions: ['read', 'export'], scope: 'TENANT' },
      {
        module: 'SITTO_WALLET_INTERNAL',
        resource: '*',
        actions: ['read', 'create', 'update', 'approve', 'post', 'export'],
        maxApprovalAmountPyg: 25_000_000,
        scope: 'TENANT',
      },
      {
        module: 'PURCHASING_P2P',
        resource: '*',
        actions: ['read', 'approve', 'export'],
        maxApprovalAmountPyg: 25_000_000,
        scope: 'TENANT',
      },
      {
        module: 'SALES_CRM_O2C',
        resource: '*',
        actions: ['read', 'approve', 'export'],
        maxApprovalAmountPyg: 50_000_000,
        scope: 'TENANT',
      },
      {
        module: 'ACCOUNTING_INTERNAL',
        resource: '*',
        actions: ['read', 'create', 'update', 'approve', 'post', 'void', 'export'],
        scope: 'TENANT',
      },
      { module: 'ANALYTICS_BI', resource: '*', actions: ['read', 'export'], scope: 'TENANT' },
    ],
  },
  TEAM_LEADER: {
    id: 'role-team-leader',
    code: 'TEAM_LEADER',
    name: 'Líder de Equipo / Área',
    grants: [
      { module: 'CORE_ORG', resource: '*', actions: ['read'], scope: 'TENANT' },
      { module: 'CORE_ORG', resource: 'invitation', actions: ['read', 'create'], scope: 'TEAM' },
      { module: 'HR_OPERATIONS', resource: 'attendance', actions: ['read', 'create'], scope: 'SELF' },
      { module: 'HR_OPERATIONS', resource: 'leave_request', actions: ['read', 'create'], scope: 'SELF' },
      { module: 'HR_OPERATIONS', resource: 'attendance', actions: ['read', 'update', 'approve'], scope: 'TEAM' },
      { module: 'HR_OPERATIONS', resource: 'leave_request', actions: ['read', 'approve'], scope: 'TEAM' },
      { module: 'PROJECTS_TASKS', resource: '*', actions: ['read', 'create', 'update', 'approve', 'export'], scope: 'TEAM' },
      { module: 'SITTO_WORKSPACES', resource: '*', actions: ['read', 'create', 'update'], scope: 'TEAM' },
      {
        module: 'SITTO_WALLET_INTERNAL',
        resource: 'allocation',
        actions: ['read', 'approve'],
        maxApprovalAmountPyg: 3_000_000,
        scope: 'TEAM',
      },
      {
        module: 'PURCHASING_P2P',
        resource: 'purchase_requisition',
        actions: ['read', 'create', 'update', 'approve'],
        maxApprovalAmountPyg: 3_000_000,
        scope: 'TEAM',
      },
      { module: 'ANALYTICS_BI', resource: 'team_kpi', actions: ['read', 'export'], scope: 'TEAM' },
    ],
  },
  OPERATIONS_BUYER: {
    id: 'role-operations-buyer',
    code: 'OPERATIONS_BUYER',
    name: 'Comprador / Abastecimiento',
    grants: [
      { module: 'CORE_ORG', resource: 'business_partner', actions: ['read', 'create', 'update'], scope: 'TENANT' },
      { module: 'CORE_ORG', resource: 'item', actions: ['read', 'create', 'update'], scope: 'TENANT' },
      {
        module: 'PURCHASING_P2P',
        resource: '*',
        actions: ['read', 'create', 'update', 'approve'],
        maxApprovalAmountPyg: 2_000_000,
        scope: 'BRANCH',
      },
      { module: 'INVENTORY_LOGISTICS', resource: '*', actions: ['read'], scope: 'BRANCH' },
    ],
  },
  SALES_EXEC: {
    id: 'role-sales-exec',
    code: 'SALES_EXEC',
    name: 'Ejecutivo Comercial / Ventas',
    grants: [
      { module: 'CORE_ORG', resource: 'business_partner', actions: ['read', 'create', 'update'], scope: 'TENANT' },
      { module: 'CORE_ORG', resource: 'item', actions: ['read'], scope: 'TENANT' },
      {
        module: 'SALES_CRM_O2C',
        resource: '*',
        actions: ['read', 'create', 'update'],
        scope: 'BRANCH',
      },
      { module: 'INVENTORY_LOGISTICS', resource: 'stock_atp', actions: ['read'], scope: 'BRANCH' },
    ],
  },
  WAREHOUSE_OP: {
    id: 'role-warehouse-op',
    code: 'WAREHOUSE_OP',
    name: 'Operador de Depósito y Logística',
    grants: [
      { module: 'CORE_ORG', resource: 'item', actions: ['read'], scope: 'TENANT' },
      {
        module: 'INVENTORY_LOGISTICS',
        resource: '*',
        actions: ['read', 'create', 'update', 'post'],
        scope: 'BRANCH',
      },
      { module: 'PURCHASING_P2P', resource: 'goods_receipt', actions: ['read', 'create', 'post'], scope: 'BRANCH' },
      { module: 'SALES_CRM_O2C', resource: 'delivery_note', actions: ['read', 'create', 'post'], scope: 'BRANCH' },
    ],
  },
  COLLABORATOR: {
    id: 'role-collaborator',
    code: 'COLLABORATOR',
    name: 'Colaborador Operativo',
    grants: [
      { module: 'CORE_ORG', resource: 'directory_public', actions: ['read'], scope: 'TENANT' },
      { module: 'HR_OPERATIONS', resource: 'attendance', actions: ['read', 'create'], scope: 'SELF' },
      { module: 'HR_OPERATIONS', resource: 'leave_request', actions: ['read', 'create'], scope: 'SELF' },
      { module: 'PROJECTS_TASKS', resource: 'objective', actions: ['read'], scope: 'TEAM' },
      { module: 'PROJECTS_TASKS', resource: 'session', actions: ['read'], scope: 'TEAM' },
      { module: 'PROJECTS_TASKS', resource: 'task', actions: ['read', 'update'], scope: 'TEAM' },
      { module: 'PROJECTS_TASKS', resource: 'chat', actions: ['read', 'create'], scope: 'TEAM' },
      { module: 'PROJECTS_TASKS', resource: 'document', actions: ['read', 'create'], scope: 'TEAM' },
      { module: 'SITTO_WORKSPACES', resource: 'reservation', actions: ['read', 'create'], scope: 'SELF' },
      { module: 'SITTO_WORKSPACES', resource: 'cafe_visit', actions: ['read', 'create', 'update'], scope: 'SELF' },
    ],
  },
  PARTNER_HOST: {
    id: 'role-partner-host',
    code: 'PARTNER_HOST',
    name: 'Anfitrión de Espacio Aliado',
    grants: [
      { module: 'SITTO_WORKSPACES', resource: 'redemption_voucher', actions: ['read', 'update', 'post'], scope: 'BRANCH' },
      { module: 'SITTO_WORKSPACES', resource: 'partner_space', actions: ['read', 'update'], scope: 'BRANCH' },
      { module: 'SITTO_WORKSPACES', resource: 'cafe_visit', actions: ['read', 'create', 'update'], scope: 'BRANCH' },
    ],
  },
  AUDITOR_READONLY: {
    id: 'role-auditor-readonly',
    code: 'AUDITOR_READONLY',
    name: 'Auditor Interno / Externo (Solo Lectura)',
    grants: ALL_MODULES.map((module) => ({
      module,
      resource: '*',
      actions: ['read', 'export'],
      scope: 'TENANT',
    })),
  },
};

export function collectGrantsForRoleCodes(
  roleCodes: ErpRoleDefinition['code'][]
): ErpPermissionGrant[] {
  return roleCodes.flatMap((code) => ERP_ROLE_CATALOG[code]?.grants ?? []);
}

export function mapLegacyRolToErpRoleCode(
  rol: RolOperativo
): ErpRoleDefinition['code'] {
  if (rol === 'ADMIN_CORP') return 'ERP_ADMIN';
  if (rol === 'LIDER_EQUIPO') return 'TEAM_LEADER';
  return 'COLLABORATOR';
}
