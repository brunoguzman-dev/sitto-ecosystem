import type { ErpModuleRoot } from './erp-sidebar-tree';

export type ErpExperienceMode = 'CORE_MIPYME' | 'AVANZADO';

export const ERP_EXPERIENCE_MODE_STORAGE_KEY = 'sitto:erp:experience-mode';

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
    title: 'Consultá la guía para Dueños de MiPyME',
    description: 'Resumen práctico para operar en modo Core MiPyME o Avanzado.',
    href: '/docs/guides/dueno-mipyme',
    ctaLabel: 'Leer guía',
  },
] as const;

export const CRM_ONBOARDING_STEPS: readonly OnboardingStepItem[] = [
  {
    id: 'crm-quick-lead',
    title: 'Registrá un prospecto sin RUC',
    description: 'Capturá nombre y teléfono en segundos desde cualquier pantalla.',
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
    title: 'Leé la guía rápida de CRM',
    description: 'Buenas prácticas móviles, calificaciones y puente hacia Sitto ERP.',
    href: '/docs/guides/equipo-comercial-crm',
    ctaLabel: 'Leer guía',
  },
] as const;
