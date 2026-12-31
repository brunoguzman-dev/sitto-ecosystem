// ============================================================================
// SITTO ECOSYSTEMS — CATÁLOGO ESTRATÉGICO DE PRECIOS Y CUPOS (PARAGUAY 2026)
// Alineado a estructura financiera (NEG-01 Rev 5.0):
//   - Costo directo variable estimado por empresa: ~Gs. 85.000/mes
//   - Break-even técnico con 4–5 PyMEs y margen de contribución >80%
//   - Escalera coherente de valor: FREE (0 emp.) -> CORE (1 emp.) -> PRO (2 emp.) -> ENTERPRISE (3+)
// ============================================================================

export type SittoPricingPlanCode = 'FREE' | 'CORE' | 'PRO' | 'ENTERPRISE';

export interface SittoPricingPlanSpec {
  planCode: SittoPricingPlanCode;
  name: string;
  tagline: string;
  pricePerSeatPyg: number;
  annualPricePerSeatPyg: number;
  includedBaseSeats: number;
  minMonthlyBasePyg: number;
  seatLimit: number;
  maxProjects: number;
  maxErpCompanies: number;
  highlighted?: boolean;
  erpScopeLabel: string;
  workspacesScopeLabel: string;
  highlights: readonly string[];
}

export const SITTO_PRICING_FINANCE_MODEL = {
  currency: 'PYG',
  estimatedDirectCogsPerCompanyPyg: 85_000,
  annualDiscountPct: 15,
  enterpriseAnnualDiscountPct: 20,
  connectCafeCommissionPct: 12,
  connectCoworkCommissionPct: 18,
} as const;

export const SITTO_PRICING_PLANS: readonly SittoPricingPlanSpec[] = [
  {
    planCode: 'FREE',
    name: 'Plan Free',
    tagline: 'Para profesionales independientes, pilotos iniciales e invitados ERP.',
    pricePerSeatPyg: 0,
    annualPricePerSeatPyg: 0,
    includedBaseSeats: 5,
    minMonthlyBasePyg: 0,
    seatLimit: 5,
    maxProjects: 3,
    maxErpCompanies: 0,
    erpScopeLabel: 'Operación como invitado en empresas ERP vigentes',
    workspacesScopeLabel: 'Hasta 5 asientos · 3 proyectos activos',
    highlights: [
      'Acceso gratuito a Sitto Workspaces, Connect y Centro ID',
      'Hasta 5 asientos y 3 proyectos activos por organización',
      'Operá como colaborador o cajero invitado dentro de Sitto ERP',
    ],
  },
  {
    planCode: 'CORE',
    name: 'Plan Core MiPyME',
    tagline: 'Para negocios, comercios y estudios paraguayos en su primera empresa formal.',
    pricePerSeatPyg: 55_000,
    annualPricePerSeatPyg: 46_750,
    includedBaseSeats: 4,
    minMonthlyBasePyg: 220_000,
    seatLimit: 25,
    maxProjects: 20,
    maxErpCompanies: 1,
    erpScopeLabel: 'Hasta 1 empresa ERP propia · Core MiPyME (7 módulos + PDV + RG 90)',
    workspacesScopeLabel: 'Hasta 25 asientos · 20 proyectos activos',
    highlights: [
      '1 sociedad ERP propia con sucursales, Caja PDV y Libro IVA RG 90',
      'Base operativa desde 4 asientos (Gs. 220.000/mes), escalable hasta 25',
      'Descuento anual del 15% (Gs. 46.750 / usuario / mes)',
    ],
  },
  {
    planCode: 'PRO',
    name: 'Plan Pro Crecimiento',
    tagline: 'Para empresas en expansión, distribuidoras, agencias y multi-razón social.',
    pricePerSeatPyg: 85_000,
    annualPricePerSeatPyg: 72_250,
    includedBaseSeats: 5,
    minMonthlyBasePyg: 425_000,
    seatLimit: 100,
    maxProjects: 100,
    maxErpCompanies: 2,
    highlighted: true,
    erpScopeLabel: 'Hasta 2 empresas ERP propias · 16 módulos completos + SIFEN + BI',
    workspacesScopeLabel: 'Hasta 100 asientos · 100 proyectos activos',
    highlights: [
      'Hasta 2 sociedades ERP independientes con acceso curado 1 a 1 en Portal Gate',
      '16 módulos completos (CRM, Producción, MRP, Servicio, RR. HH., BI)',
      'Descuento anual del 15% (Gs. 72.250 / usuario / mes)',
    ],
  },
  {
    planCode: 'ENTERPRISE',
    name: 'Plan Enterprise',
    tagline: 'Para grupos económicos, franquicias e industrias multi-sucursal.',
    pricePerSeatPyg: 125_000,
    annualPricePerSeatPyg: 100_000,
    includedBaseSeats: 10,
    minMonthlyBasePyg: 1_250_000,
    seatLimit: 500,
    maxProjects: 1_000,
    maxErpCompanies: 3,
    erpScopeLabel: 'Desde 3 empresas ERP (ampliable según demanda y precio a convenir)',
    workspacesScopeLabel: 'Hasta 500+ asientos · 1.000 proyectos activos',
    highlights: [
      'Desde 3 sociedades ERP base, ampliable según demanda corporativa',
      'Onboarding asistido, gobierno RBAC avanzado e integraciones API',
      'Tarifa anual corporativa -20% (Gs. 100.000 / usuario / mes)',
    ],
  },
] as const;

export const SITTO_PRICING_PLAN_BY_CODE: Record<SittoPricingPlanCode, SittoPricingPlanSpec> = {
  FREE: SITTO_PRICING_PLANS[0],
  CORE: SITTO_PRICING_PLANS[1],
  PRO: SITTO_PRICING_PLANS[2],
  ENTERPRISE: SITTO_PRICING_PLANS[3],
};

export function getSittoPlanSpec(planCode: string | null | undefined): SittoPricingPlanSpec {
  const clean = String(planCode ?? 'FREE').trim().toUpperCase();
  if (clean === 'CORE' || clean === 'PRO' || clean === 'ENTERPRISE') {
    return SITTO_PRICING_PLAN_BY_CODE[clean];
  }
  return SITTO_PRICING_PLAN_BY_CODE.FREE;
}

export function formatSittoPlanPriceLine(planCode: SittoPricingPlanCode): string {
  const spec = getSittoPlanSpec(planCode);
  if (spec.pricePerSeatPyg === 0) {
    return 'Gs. 0 / mes (acceso inicial)';
  }
  const perSeat = spec.pricePerSeatPyg.toLocaleString('es-PY');
  const minBase = spec.minMonthlyBasePyg.toLocaleString('es-PY');
  return `Gs. ${perSeat} / usuario / mes · Base ${spec.includedBaseSeats} usuarios: Gs. ${minBase}/mes`;
}
