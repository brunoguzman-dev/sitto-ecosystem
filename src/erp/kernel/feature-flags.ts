// ============================================================================
// SITTO ERP KERNEL — ACTIVACIÓN PROGRESIVA DE MÓDULOS POR EMPRESA (FEATURE FLAGS)
// Permite iniciar con un núcleo +humano y habilitar módulos ERP avanzados sin migrar.
// ============================================================================

import type { ErpModuleKey, TenantModuleConfig } from './types';

export interface ErpModuleDescriptor {
  key: ErpModuleKey;
  title: string;
  category: 'CORE_SITTO' | 'ERP_MERCADO';
  enabledByDefaultOnSignup: boolean;
  dependencies: ErpModuleKey[];
  summary: string;
}

export const ERP_MODULE_CATALOG: Record<ErpModuleKey, ErpModuleDescriptor> = {
  CORE_ORG: {
    key: 'CORE_ORG',
    title: 'Organización y Datos Maestros (MDM)',
    category: 'CORE_SITTO',
    enabledByDefaultOnSignup: true,
    dependencies: [],
    summary: 'Empresas, sucursales, centros de costo, socios de negocio e ítems.',
  },
  HR_OPERATIONS: {
    key: 'HR_OPERATIONS',
    title: 'Equipos, Personal y Modalidad L–V',
    category: 'CORE_SITTO',
    enabledByDefaultOnSignup: true,
    dependencies: ['CORE_ORG'],
    summary: 'Directorio de personal, horarios, asistencia, ausencias y modalidad híbrida.',
  },
  PROJECTS_TASKS: {
    key: 'PROJECTS_TASKS',
    title: 'Tareas, Metas, Sesiones y Documentos',
    category: 'CORE_SITTO',
    enabledByDefaultOnSignup: true,
    dependencies: ['CORE_ORG', 'HR_OPERATIONS'],
    summary: 'Objetivos/OKRs, sesiones sincronizadas, Kanban WIP=1, bloqueos SLA y chats.',
  },
  SITTO_WORKSPACES: {
    key: 'SITTO_WORKSPACES',
    title: 'Sitto Workspaces · Red en Central y Beneficios',
    category: 'CORE_SITTO',
    enabledByDefaultOnSignup: true,
    dependencies: ['CORE_ORG', 'PROJECTS_TASKS'],
    summary:
      'Catálogo en Central (Cafeterías check-in/out sin Wallet, Coworkings y Oficinas con reserva Wallet), asientos por plantilla y comisiones 5%–18%.',
  },
  SITTO_WALLET_INTERNAL: {
    key: 'SITTO_WALLET_INTERNAL',
    title: 'Sitto Wallet · Créditos de Equipo (Opcional)',
    category: 'CORE_SITTO',
    enabledByDefaultOnSignup: true,
    dependencies: ['CORE_ORG'],
    summary:
      'Billetera de créditos desacoplada para presupuestos de equipo y reservas Workspaces (su no-uso no afecta el ERP ni la contabilidad).',
  },
  INVENTORY_LOGISTICS: {
    key: 'INVENTORY_LOGISTICS',
    title: 'Inventario Multi-Almacén, Kardex y Activos',
    category: 'ERP_MERCADO',
    enabledByDefaultOnSignup: false,
    dependencies: ['CORE_ORG'],
    summary: 'Stock por depósito, Kardex valorizado CPP, punto de reorden y custodia de activos.',
  },
  PURCHASING_P2P: {
    key: 'PURCHASING_P2P',
    title: 'Compras y Abastecimiento (P2P)',
    category: 'ERP_MERCADO',
    enabledByDefaultOnSignup: false,
    dependencies: ['CORE_ORG', 'INVENTORY_LOGISTICS'],
    summary: 'Solicitudes, aprobaciones SoD, Órdenes de Compra, Recepción y 3-Way Match.',
  },
  SALES_CRM_O2C: {
    key: 'SALES_CRM_O2C',
    title: 'Ventas Operativas y CRM (O2C)',
    category: 'ERP_MERCADO',
    enabledByDefaultOnSignup: false,
    dependencies: ['CORE_ORG', 'INVENTORY_LOGISTICS'],
    summary: 'Pipeline comercial, cotizaciones, pedidos con reserva ATP y órdenes de despacho.',
  },
  ACCOUNTING_INTERNAL: {
    key: 'ACCOUNTING_INTERNAL',
    title: 'Contabilidad de Gestión (Diario Universal ACDOCA)',
    category: 'ERP_MERCADO',
    enabledByDefaultOnSignup: false,
    dependencies: ['CORE_ORG'],
    summary:
      'Plan de cuentas, partida doble automática Debe=Haber, P&L y cierre de períodos (100% independiente de Sitto Wallet).',
  },
  ANALYTICS_BI: {
    key: 'ANALYTICS_BI',
    title: 'BI Ejecutivo y Auditoría Ledger',
    category: 'CORE_SITTO',
    enabledByDefaultOnSignup: true,
    dependencies: ['CORE_ORG'],
    summary: 'Usuarios activos, Demos confirmadas, Tasa de redención e integridad SHA-256.',
  },
};

export function createDefaultTenantModules(
  nowIso: string = new Date().toISOString()
): TenantModuleConfig[] {
  return (Object.values(ERP_MODULE_CATALOG) as ErpModuleDescriptor[]).map((mod) => ({
    moduleKey: mod.key,
    enabled: mod.enabledByDefaultOnSignup,
    enabledAtUtc: mod.enabledByDefaultOnSignup ? nowIso : undefined,
  }));
}

/**
 * Valida dependencias antes de activar o desactivar un módulo ERP en una empresa.
 */
export function validateTenantModuleToggle(
  current: TenantModuleConfig[],
  targetModule: ErpModuleKey,
  nextEnabled: boolean
): { ok: boolean; error?: string } {
  const enabledSet = new Set(current.filter((m) => m.enabled).map((m) => m.moduleKey));

  if (nextEnabled) {
    const missingDeps = ERP_MODULE_CATALOG[targetModule].dependencies.filter(
      (dep) => !enabledSet.has(dep)
    );
    if (missingDeps.length > 0) {
      return {
        ok: false,
        error: `Para activar ${targetModule} primero debés activar: ${missingDeps.join(', ')}.`,
      };
    }
    return { ok: true };
  }

  if (targetModule === 'CORE_ORG') {
    return {
      ok: false,
      error: 'El módulo núcleo CORE_ORG no puede desactivarse.',
    };
  }

  const activeDependents = (Object.values(ERP_MODULE_CATALOG) as ErpModuleDescriptor[])
    .filter(
      (mod) =>
        mod.key !== targetModule &&
        enabledSet.has(mod.key) &&
        mod.dependencies.includes(targetModule)
    )
    .map((mod) => mod.key);

  if (activeDependents.length > 0) {
    return {
      ok: false,
      error: `No podés desactivar ${targetModule} mientras sigan activos: ${activeDependents.join(', ')}.`,
    };
  }

  return { ok: true };
}
