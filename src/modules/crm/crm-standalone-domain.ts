import {
  validateParaguayPartnerIdentity,
  type PyTaxDocType,
} from '@/lib/paraguay-catalog-2026';
import type {
  CrmActivityDto,
  CrmCampaignDto,
  CrmOpportunityDto,
  CrmSetupCatalogsDto,
  CrmStageDefDto,
  CrmTargetGroupDto,
} from './mod03-shared';

export type CrmTrafficLight = 'OVERDUE' | 'TODAY' | 'UPCOMING' | 'CLOSED' | 'NONE';

export type CrmLeadFiscalMode = 'INNOMINADO' | 'CI' | 'RUC';

export interface CrmBusinessPartnerSummaryDto {
  bpId: number;
  bpCode: string;
  bpName: string;
  bpType: string;
  taxId?: string | null;
  consentMarketing: boolean;
  email: string | null;
  phone: string | null;
  pyCityName?: string | null;
  pyDepartmentCode?: number | null;
  remarks?: string | null;
}

export interface CrmOverviewPayload {
  companyId: number;
  catalogs: CrmSetupCatalogsDto;
  opportunities: CrmOpportunityDto[];
  activities: CrmActivityDto[];
  targetGroups: CrmTargetGroupDto[];
  campaigns: CrmCampaignDto[];
  businessPartners: CrmBusinessPartnerSummaryDto[];
}

export interface CrmQuickLeadInput {
  contactOrCompanyName: string;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  departmentCode?: number | null;
  estimatedAmount?: number | string | null;
  currencyCode?: 'PYG' | 'USD';
  notes?: string | null;
  opportunityName?: string | null;
  createOpportunity?: boolean;
}

export interface CrmQualifyLeadInput {
  opportunityId?: number | null;
  fiscalDocType?: CrmLeadFiscalMode;
  taxId?: string | null;
  promoteToCustomer?: boolean;
  stageDefId?: number | null;
  predictedClosingDate?: string | null;
  estimatedAmount?: number | string | null;
  currencyCode?: 'PYG' | 'USD';
  opportunityName?: string | null;
  notes?: string | null;
}

export interface CrmPipelineFilterState {
  search?: string;
  status?: 'OPEN' | 'WON' | 'LOST' | 'ALL';
  currency?: 'PYG' | 'USD' | 'ALL';
  trafficLight?: 'OVERDUE' | 'TODAY' | 'ALL';
}

export interface CrmOpportunityNextActivity {
  activity: CrmActivityDto | null;
  trafficLight: CrmTrafficLight;
  label: string;
}

export interface CrmStageColumnBucket {
  stage: CrmStageDefDto;
  items: CrmOpportunityDto[];
  visibleItems: CrmOpportunityDto[];
  totalCount: number;
  hasMore: boolean;
  potentialTotalLc: number;
  weightedTotalLc: number;
}

export interface CrmValidationResult<T> {
  ok: boolean;
  error?: string;
  data?: T;
}

export const CRM_DEFAULT_KANBAN_LIMIT = 8;
export const CRM_DEFAULT_PAGE_SIZE = 20;

export const PY_QUICK_CITIES: readonly string[] = [
  'Asunción',
  'Luque',
  'San Lorenzo',
  'Fernando de la Mora',
  'Lambaré',
  'Capiatá',
  'Mariano Roque Alonso',
  'Ñemby',
  'Ciudad del Este',
  'Encarnación',
  'Hernandarias',
  'Coronel Oviedo',
  'Pedro Juan Caballero',
  'Villarrica',
] as const;

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function classifyActivityTrafficLight(
  activity: Pick<CrmActivityDto, 'isClosed' | 'startDatetime' | 'endDatetime'>,
  now: Date = new Date()
): CrmTrafficLight {
  if (activity.isClosed) return 'CLOSED';

  const rawDate = activity.endDatetime || activity.startDatetime;
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return 'UPCOMING';

  const todayStart = startOfLocalDay(now).getTime();
  const actDayStart = startOfLocalDay(parsed).getTime();

  if (actDayStart < todayStart) return 'OVERDUE';
  if (actDayStart === todayStart) return 'TODAY';
  return 'UPCOMING';
}

export function formatShortDateEsPy(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

export function computeOpportunityNextActivity(
  opp: Pick<CrmOpportunityDto, 'oppId' | 'bpId'>,
  activities: readonly CrmActivityDto[],
  now: Date = new Date()
): CrmOpportunityNextActivity {
  const openLinked = activities
    .filter(
      (a) =>
        !a.isClosed &&
        !a.isInactive &&
        ((a.linkedDocEntry !== null && a.linkedDocEntry === opp.oppId) ||
          (a.bpId !== null && a.bpId === opp.bpId))
    )
    .sort((a, b) => {
      const ta = new Date(a.startDatetime || a.endDatetime).getTime();
      const tb = new Date(b.startDatetime || b.endDatetime).getTime();
      return (Number.isNaN(ta) ? Infinity : ta) - (Number.isNaN(tb) ? Infinity : tb);
    });

  if (openLinked.length === 0) {
    return {
      activity: null,
      trafficLight: 'NONE',
      label: 'Sin seguimiento',
    };
  }

  const next = openLinked[0];
  const light = classifyActivityTrafficLight(next, now);
  const label =
    light === 'OVERDUE'
      ? 'Vencida'
      : light === 'TODAY'
        ? 'Hoy'
        : formatShortDateEsPy(next.startDatetime || next.endDatetime);

  return { activity: next, trafficLight: light, label };
}

export function validateQuickLeadInput(input: CrmQuickLeadInput): CrmValidationResult<{
  contactOrCompanyName: string;
  phone: string | null;
  email: string | null;
  city: string | null;
  departmentCode: number | null;
  estimatedAmount: number;
  currencyCode: 'PYG' | 'USD';
  notes: string | null;
  opportunityName: string;
  createOpportunity: boolean;
}> {
  const name = (input.contactOrCompanyName ?? '').trim();
  if (name.length < 2) {
    return {
      ok: false,
      error: 'Ingresá el nombre del contacto o comercio (mínimo 2 caracteres).',
    };
  }

  const phone = (input.phone ?? '').trim() || null;
  const email = (input.email ?? '').trim() || null;

  if (!phone && !email) {
    return {
      ok: false,
      error: 'Ingresá al menos un teléfono o correo electrónico para poder contactar.',
    };
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      ok: false,
      error: 'El formato del correo electrónico no es válido.',
    };
  }

  const rawAmount = input.estimatedAmount;
  let estimatedAmount = 0;
  if (rawAmount !== null && rawAmount !== undefined && String(rawAmount).trim() !== '') {
    const cleaned = String(rawAmount).replace(/\s/g, '').replace(',', '.');
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return {
        ok: false,
        error: 'El monto estimado debe ser un número igual o mayor a 0.',
      };
    }
    estimatedAmount = parsed;
  }

  const currencyCode: 'PYG' | 'USD' = input.currencyCode === 'USD' ? 'USD' : 'PYG';
  const city = (input.city ?? '').trim() || null;
  const notes = (input.notes ?? '').trim() || null;
  const opportunityName = (input.opportunityName ?? '').trim() || name;

  return {
    ok: true,
    data: {
      contactOrCompanyName: name,
      phone,
      email,
      city,
      departmentCode:
        typeof input.departmentCode === 'number' && Number.isInteger(input.departmentCode)
          ? input.departmentCode
          : null,
      estimatedAmount,
      currencyCode,
      notes,
      opportunityName,
      createOpportunity: input.createOpportunity !== false,
    },
  };
}

export function validateLeadQualificationInput(
  input: CrmQualifyLeadInput
): CrmValidationResult<{
  fiscalDocType: CrmLeadFiscalMode;
  normalizedTaxId: string | null;
  promoteToCustomer: boolean;
  stageDefId: number | null;
  predictedClosingDate: string;
  estimatedAmount: number | null;
  currencyCode: 'PYG' | 'USD';
  opportunityName: string | null;
  notes: string | null;
}> {
  const docType: CrmLeadFiscalMode = input.fiscalDocType ?? 'INNOMINADO';
  const rawTaxId = (input.taxId ?? '').trim();
  let normalizedTaxId: string | null = null;

  if (docType === 'RUC') {
    if (!rawTaxId) {
      return {
        ok: false,
        error: 'Ingresá el RUC o cambiá la opción a "Sin documento ahora".',
      };
    }
    const validation = validateParaguayPartnerIdentity('RUC' as PyTaxDocType, rawTaxId);
    if (!validation.valid) {
      return {
        ok: false,
        error: validation.error ?? 'El RUC ingresado no supera la validación Módulo 11.',
      };
    }
    normalizedTaxId = validation.formatted;
  } else if (docType === 'CI' && rawTaxId) {
    const validation = validateParaguayPartnerIdentity('CI' as PyTaxDocType, rawTaxId);
    if (!validation.valid) {
      return {
        ok: false,
        error: validation.error ?? 'La Cédula de Identidad debe tener entre 5 y 9 dígitos.',
      };
    }
    normalizedTaxId = validation.formatted;
  } else if (docType === 'INNOMINADO' && rawTaxId) {
    normalizedTaxId = rawTaxId;
  }

  let estimatedAmount: number | null = null;
  if (
    input.estimatedAmount !== null &&
    input.estimatedAmount !== undefined &&
    String(input.estimatedAmount).trim() !== ''
  ) {
    const parsed = Number(String(input.estimatedAmount).replace(/\s/g, '').replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0) {
      return {
        ok: false,
        error: 'El monto estimado debe ser igual o mayor a 0.',
      };
    }
    estimatedAmount = parsed;
  }

  const defaultClosing = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const predictedClosingDate = (input.predictedClosingDate ?? '').trim() || defaultClosing;

  return {
    ok: true,
    data: {
      fiscalDocType: docType,
      normalizedTaxId,
      promoteToCustomer: Boolean(input.promoteToCustomer ?? docType === 'RUC'),
      stageDefId:
        typeof input.stageDefId === 'number' && input.stageDefId > 0
          ? input.stageDefId
          : null,
      predictedClosingDate,
      estimatedAmount,
      currencyCode: input.currencyCode === 'USD' ? 'USD' : 'PYG',
      opportunityName: (input.opportunityName ?? '').trim() || null,
      notes: (input.notes ?? '').trim() || null,
    },
  };
}

export function groupOpportunitiesByStage(
  opportunities: readonly CrmOpportunityDto[],
  stages: readonly CrmStageDefDto[],
  filters: CrmPipelineFilterState = {},
  visibleCountByStage: Record<number, number> = {},
  defaultLimit: number = CRM_DEFAULT_KANBAN_LIMIT,
  activities: readonly CrmActivityDto[] = [],
  now: Date = new Date()
): CrmStageColumnBucket[] {
  const salesStages = [...stages]
    .filter((s) => s.isSalesStage && !s.isCancelled)
    .sort((a, b) => a.stageNum - b.stageNum);

  const q = (filters.search ?? '').trim().toLowerCase();
  const statusFilter = filters.status ?? 'OPEN';
  const currencyFilter = filters.currency ?? 'ALL';
  const lightFilter = filters.trafficLight ?? 'ALL';

  const filtered = opportunities.filter((opp) => {
    if (opp.oppType !== 'SALES') return false;
    if (statusFilter !== 'ALL' && opp.status !== statusFilter) return false;
    if (currencyFilter !== 'ALL' && opp.currencyCode.toUpperCase() !== currencyFilter) {
      return false;
    }
    if (q) {
      const hay = `${opp.name} ${opp.bpName} ${opp.bpCode} ${opp.remarks ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (lightFilter !== 'ALL') {
      const next = computeOpportunityNextActivity(opp, activities, now);
      if (lightFilter === 'OVERDUE' && next.trafficLight !== 'OVERDUE') return false;
      if (lightFilter === 'TODAY' && next.trafficLight !== 'TODAY') return false;
    }
    return true;
  });

  const firstStageId = salesStages[0]?.stageDefId ?? null;

  return salesStages.map((stage) => {
    const items = filtered.filter(
      (opp) =>
        opp.currentStageDefId === stage.stageDefId ||
        (opp.currentStageDefId === null && stage.stageDefId === firstStageId)
    );
    const limit = Math.max(defaultLimit, visibleCountByStage[stage.stageDefId] ?? defaultLimit);
    const visibleItems = items.slice(0, limit);
    const potentialTotalLc = items.reduce(
      (sum, o) => sum + (Number(o.potentialAmtLc || o.potentialAmtDoc) || 0),
      0
    );
    const weightedTotalLc = items.reduce(
      (sum, o) => sum + (Number(o.weightedAmtLc || o.weightedAmtDoc) || 0),
      0
    );

    return {
      stage,
      items,
      visibleItems,
      totalCount: items.length,
      hasMore: items.length > visibleItems.length,
      potentialTotalLc,
      weightedTotalLc,
    };
  });
}

export function paginateCrmItems<T>(
  items: readonly T[],
  page: number,
  pageSize: number = CRM_DEFAULT_PAGE_SIZE
): {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
} {
  const safeSize = Math.max(1, Math.trunc(pageSize));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Math.min(Math.max(1, Math.trunc(page)), totalPages);
  const start = (safePage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    page: safePage,
    pageSize: safeSize,
    totalItems,
    totalPages,
  };
}

export function formatCrmMoney(
  amount: string | number | null | undefined,
  currencyCode = 'PYG'
): string {
  const num = Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const cur = currencyCode.toUpperCase();
  if (cur === 'USD') {
    return `USD ${safe.toLocaleString('es-PY', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `Gs. ${Math.round(safe).toLocaleString('es-PY')}`;
}
