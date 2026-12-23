import type { ErpModuleRoot } from './erp-sidebar-tree';

export type ErpExperienceMode = 'CORE_MIPYME' | 'AVANZADO';

export const ERP_EXPERIENCE_MODE_STORAGE_KEY = 'sitto:erp:experience-mode';

const ERP_MODULE_DOC_ANCHORS: Readonly<Record<string, string>> = {
  '01': 'modulo-01-gestion-y-administracion-de-empresas-erpadmin',
  '02': 'modulo-02-finanzas-y-contabilidad-erpfinance',
  '03': 'modulo-03-crm-comercial-interno-erpcrm',
  '04': 'modulo-04-oportunidades-erpopportunities',
  '05': 'modulo-05-ventas-clientes-y-caja-pdv-erpsales-y-erppos',
  '06': 'modulo-06-compras-y-proveedores-erppurchasing',
  '07': 'modulo-07-socios-de-negocios-erpbusiness-partners',
  '08': 'modulo-08-gestion-de-bancos-erpbanking',
  '09': 'modulo-09-inventario-y-logistica-erpinventory',
  '10': 'modulo-10-recursos-erpresources',
  '11': 'modulo-11-produccion-erpproduction',
  '12': 'modulo-12-mrp-planificacion-de-materiales-erpmrp',
  '13': 'modulo-13-servicio-y-postventa-erpservice',
  '14': 'modulo-14-recursos-humanos-erphr',
  '15': 'modulo-15-gestion-de-proyectos-erpprojects',
  '16': 'modulo-16-informes-bi-ia-erpreports',
};

export function getErpModuleDocHref(moduleCode?: string): string {
  const anchor = moduleCode ? ERP_MODULE_DOC_ANCHORS[moduleCode] : undefined;
  return anchor ? `/docs/guides/sitto-erp#${anchor}` : '/docs/guides/sitto-erp';
}

export const CORE_MIPYME_MODULE_CODES = [
  '01', // Gestión
  '02', // Finanzas
  '05', // Ventas
  '06', // Compras
  '07', // Socios de Negocio
  '08', // Bancos
  '09', // Inventario
] as const;

const CORE_CODE_SET = new Set<string>(CORE_MIPYME_MODULE_CODES);

export function filterErpModulesByMode(
  modules: readonly ErpModuleRoot[],
  mode: ErpExperienceMode
): readonly ErpModuleRoot[] {
  if (mode === 'AVANZADO') {
    return modules;
  }
  return modules.filter((mod) => CORE_CODE_SET.has(mod.moduleCode));
}

export interface OnboardingStepItem {
  id: string;
  title: string;
  description: string;
  href: string;
  ctaLabel: string;
}

export const ERP_ONBOARDING_STEPS: readonly OnboardingStepItem[] = [
  {
    id: 'erp-company-timbrado',
    title: 'Revisá datos fiscales y timbrados',
    description: 'Verificá RUC con DV Módulo 11, razón social y vigencia del timbrado.',
    href: '/erp/admin/init/company-details',
    ctaLabel: 'Abrir Gestión',
  },
  {
    id: 'erp-pos-ready',
    title: 'Probá la Caja PDV ágil',
    description: 'Cobros mixtos (Efectivo, SIPAP/QR, Tarjeta), sangría y Corte X/Z.',
    href: '/erp/pos',
    ctaLabel: 'Abrir Caja PDV',
  },
  {
    id: 'erp-rg90-check',
    title: 'Validá el Checklist Pre-Marangatu',
    description: 'Revisá el cuadre contable y descargá el Libro IVA RG 90 en CSV.',
    href: '/erp/accounting/tax-close',
    ctaLabel: 'Portal Contador',
  },
  {
    id: 'erp-read-guide',
    title: 'Consultá la documentación completa de los 16 módulos',
    description: 'Uso detallado de cada módulo ERP, límites por plan y acceso Gate 1 a 1.',
    href: '/docs/guides/sitto-erp',
    ctaLabel: 'Manual ERP (.md)',
  },
] as const;

export const CRM_ONBOARDING_STEPS: readonly OnboardingStepItem[] = [
  {
    id: 'crm-quick-lead',
    title: 'Registrá un prospecto sin RUC',
    description: 'Capturá nombre y teléfono o correo en segundos desde cualquier pantalla.',
    href: '/crm/leads',
    ctaLabel: 'Ver Prospectos',
  },
  {
    id: 'crm-qualify-pipeline',
    title: 'Calificá y mové etapas en el Pipeline',
    description: 'Validá RUC/CI con Módulo 11 al pasar de prospecto a oportunidad.',
    href: '/crm',
    ctaLabel: 'Ir al Pipeline',
  },
  {
    id: 'crm-activities-follow',
    title: 'Controlá tu semáforo de seguimiento',
    description: 'Atendé llamadas y reuniones vencidas o previstas para hoy.',
    href: '/crm/activities',
    ctaLabel: 'Abrir Agenda',
  },
  {
    id: 'crm-read-guide',
    title: 'Leé la documentación de Sitto CRM',
    description: 'Submódulos, segmentación Empresa/Usuario, Mobile First y puente hacia ERP.',
    href: '/docs/guides/sitto-crm',
    ctaLabel: 'Manual CRM (.md)',
  },
] as const;
