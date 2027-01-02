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

export interface CrmTeamMemberDto {
  userId: number;
  userCode: string;
  fullName: string;
  roleCode: string;
}

export interface CrmOverviewPayload {
  companyId: number;
  catalogs: CrmSetupCatalogsDto;
  opportunities: CrmOpportunityDto[];
  activities: CrmActivityDto[];
  targetGroups: CrmTargetGroupDto[];
  campaigns: CrmCampaignDto[];
  businessPartners: CrmBusinessPartnerSummaryDto[];
  teamMembers?: CrmTeamMemberDto[];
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
  taxId?: string | null;
  infoSourceId?: number | null;
  salespersonId?: number | null;
  allowDuplicate?: boolean;
}

export interface CrmContactPersonDto {
  contactId: number;
  bpId: number;
  contactCode: string;
  fullName: string;
  firstName: string;
  lastName: string | null;
  position: string | null;
  phone: string | null;
  mobilePhone: string | null;
  email: string | null;
  isDefault: boolean;
  remarks: string | null;
}

export interface CrmDuplicateMatchDto {
  bpId: number;
  bpCode: string;
  bpName: string;
  bpType: string;
  matchField: 'taxId' | 'phone' | 'email';
  matchedValue: string;
}

export interface CrmBulkImportLeadRow {
  rowNumber: number;
  contactOrCompanyName: string;
  phone: string | null;
  email: string | null;
  city: string | null;
  taxId: string | null;
  estimatedAmount: number;
  currencyCode: 'PYG' | 'USD';
  notes: string | null;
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
  salespersonId?: number | 'ALL';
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

export function parseCrmAmountInput(
  raw: number | string | null | undefined
): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? raw : Number.NaN;
  }

  let cleaned = String(raw)
    .trim()
    .replace(/^(Gs\.?|PYG|USD|\$)\s*/i, '')
    .replace(/\s+/g, '');
  if (!cleaned) return null;

  const hasDot = cleaned.includes('.');
  const hasComma = cleaned.includes(',');

  if (hasDot && hasComma) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasDot) {
    if (/^\d{1,3}(\.\d{3})+$/.test(cleaned) || (cleaned.match(/\./g) ?? []).length > 1) {
      cleaned = cleaned.replace(/\./g, '');
    }
  } else if (hasComma) {
    if (/^\d{1,3}(,\d{3})+$/.test(cleaned) || (cleaned.match(/,/g) ?? []).length > 1) {
      cleaned = cleaned.replace(/,/g, '');
    } else {
      cleaned = cleaned.replace(',', '.');
    }
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return Number.NaN;
  return parsed;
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

  const parsedAmount = parseCrmAmountInput(input.estimatedAmount);
  if (parsedAmount !== null && Number.isNaN(parsedAmount)) {
    return {
      ok: false,
      error: 'El monto estimado debe ser un número igual o mayor a 0.',
    };
  }
  const estimatedAmount = parsedAmount ?? 0;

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

  const parsedAmount = parseCrmAmountInput(input.estimatedAmount);
  if (parsedAmount !== null && Number.isNaN(parsedAmount)) {
    return {
      ok: false,
      error: 'El monto estimado debe ser igual o mayor a 0.',
    };
  }
  const estimatedAmount = parsedAmount;

  const defaultClosing = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const predictedClosingDate = (input.predictedClosingDate ?? '').trim() || defaultClosing;

  return {
    ok: true,
    data: {
      fiscalDocType: docType,
      normalizedTaxId,
      promoteToCustomer: Boolean(
        input.promoteToCustomer ?? (docType === 'RUC' || docType === 'CI')
      ),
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
  const salespersonFilter =
    typeof filters.salespersonId === 'number' && Number.isFinite(filters.salespersonId)
      ? filters.salespersonId
      : null;

  const filtered = opportunities.filter((opp) => {
    if (opp.oppType !== 'SALES') return false;
    if (statusFilter !== 'ALL' && opp.status !== statusFilter) return false;
    if (salespersonFilter !== null && opp.salespersonId !== salespersonFilter) return false;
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

export function normalizeParaguayPhoneToWaMe(
  phone: string | null | undefined
): string | null {
  if (!phone) return null;
  let digits = phone.replace(/[^0-9]/g, '');
  if (!digits) return null;

  if (digits.startsWith('00595')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('5950')) {
    digits = `595${digits.slice(4)}`;
  }
  if (digits.startsWith('595')) {
    if (digits.length >= 11 && digits.length <= 15) return digits;
    return null;
  }
  if (digits.startsWith('09') && digits.length >= 9 && digits.length <= 11) {
    digits = `595${digits.slice(1)}`;
    return digits.length >= 11 && digits.length <= 15 ? digits : null;
  }
  if (digits.startsWith('9') && digits.length === 9) {
    return `595${digits}`;
  }
  // Líneas bajas Paraguay (Asunción 021 e interior 061, 071, 02x..08x)
  if (/^0[2-8]\d{7,9}$/.test(digits)) {
    const normalized = `595${digits.slice(1)}`;
    return normalized.length >= 11 && normalized.length <= 15 ? normalized : null;
  }
  return null;
}

export function buildWhatsAppCommercialUrl(
  phone: string | null | undefined,
  prefillText?: string
): string | null {
  const digits = normalizeParaguayPhoneToWaMe(phone);
  if (!digits) return null;
  const base = `https://wa.me/${digits}`;
  if (prefillText && prefillText.trim()) {
    return `${base}?text=${encodeURIComponent(prefillText.trim())}`;
  }
  return base;
}

export function normalizeLeadDuplicateKeys(input: {
  taxId?: string | null;
  phone?: string | null;
  email?: string | null;
}): {
  normalizedTaxId: string | null;
  normalizedPhoneTail: string | null;
  normalizedEmail: string | null;
} {
  const rawTax = (input.taxId ?? '').replace(/[\s.]/g, '').toUpperCase();
  const normalizedTaxId = rawTax.length >= 5 ? rawTax : null;

  const phoneDigits = (input.phone ?? '').replace(/[^0-9]/g, '');
  const normalizedPhoneTail =
    phoneDigits.length >= 8 ? phoneDigits.slice(-8) : null;

  const rawEmail = (input.email ?? '').trim().toLowerCase();
  const normalizedEmail = rawEmail.includes('@') ? rawEmail : null;

  return { normalizedTaxId, normalizedPhoneTail, normalizedEmail };
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeCsvHeader(header: string): string {
  return header
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function parseCrmLeadsCsv(
  csvText: string,
  maxRows = 100
): {
  rows: CrmBulkImportLeadRow[];
  errors: Array<{ rowNumber: number; message: string }>;
  truncated: boolean;
} {
  const cleanText = csvText.replace(/^\uFEFF/, '').trim();
  if (!cleanText) {
    return {
      rows: [],
      errors: [{ rowNumber: 1, message: 'El archivo CSV está vacío.' }],
      truncated: false,
    };
  }

  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    return {
      rows: [],
      errors: [
        {
          rowNumber: 1,
          message: 'El CSV debe incluir encabezado y al menos una fila de datos.',
        },
      ],
      truncated: false,
    };
  }

  const headerLine = lines[0];
  const commaCount = (headerLine.match(/,/g) ?? []).length;
  const semiCount = (headerLine.match(/;/g) ?? []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const headers = splitCsvLine(headerLine, delimiter).map(normalizeCsvHeader);
  const findCol = (aliases: string[]): number =>
    headers.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));

  const nameIdx = findCol(['nombre', 'comercio', 'razon_social', 'empresa', 'cliente', 'name']);
  const phoneIdx = findCol(['telefono', 'celular', 'whatsapp', 'phone', 'movil', 'tel']);
  const emailIdx = findCol(['correo', 'email', 'mail']);
  const cityIdx = findCol(['ciudad', 'localidad', 'city']);
  const taxIdx = findCol(['ruc', 'ci', 'documento', 'tax_id', 'cedula']);
  const amtIdx = findCol(['monto', 'importe', 'valor', 'amount', 'presupuesto']);
  const curIdx = findCol(['moneda', 'currency', 'divisa']);
  const notesIdx = findCol(['nota', 'observacion', 'comentario', 'notes']);

  if (nameIdx === -1) {
    return {
      rows: [],
      errors: [
        {
          rowNumber: 1,
          message:
            'Falta la columna de nombre (ej. "Nombre", "Comercio" o "Razón social").',
        },
      ],
      truncated: false,
    };
  }

  const rows: CrmBulkImportLeadRow[] = [];
  const errors: Array<{ rowNumber: number; message: string }> = [];
  const dataLines = lines.slice(1);
  const truncated = dataLines.length > maxRows;
  const slice = dataLines.slice(0, maxRows);

  for (let i = 0; i < slice.length; i += 1) {
    const rowNumber = i + 2;
    const cols = splitCsvLine(slice[i], delimiter);
    const contactOrCompanyName = (cols[nameIdx] ?? '').trim();
    const phone = phoneIdx >= 0 ? (cols[phoneIdx] ?? '').trim() || null : null;
    const email = emailIdx >= 0 ? (cols[emailIdx] ?? '').trim() || null : null;
    const city = cityIdx >= 0 ? (cols[cityIdx] ?? '').trim() || null : null;
    const taxId = taxIdx >= 0 ? (cols[taxIdx] ?? '').trim() || null : null;
    const rawAmt = amtIdx >= 0 ? (cols[amtIdx] ?? '').trim() : '';
    const rawCur = curIdx >= 0 ? (cols[curIdx] ?? '').trim().toUpperCase() : 'PYG';
    const notes = notesIdx >= 0 ? (cols[notesIdx] ?? '').trim() || null : null;
    const currencyCode: 'PYG' | 'USD' = rawCur === 'USD' ? 'USD' : 'PYG';

    const check = validateQuickLeadInput({
      contactOrCompanyName,
      phone,
      email,
      city,
      estimatedAmount: rawAmt,
      currencyCode,
      notes,
    });
    if (!check.ok || !check.data) {
      errors.push({
        rowNumber,
        message: check.error ?? 'Fila inválida.',
      });
      continue;
    }

    rows.push({
      rowNumber,
      contactOrCompanyName: check.data.contactOrCompanyName,
      phone: check.data.phone,
      email: check.data.email,
      city: check.data.city,
      taxId,
      estimatedAmount: check.data.estimatedAmount,
      currencyCode: check.data.currencyCode,
      notes: check.data.notes,
    });
  }

  return { rows, errors, truncated };
}

function escapeCsvCell(value: string | null | undefined): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCrmContactsCsv(
  rows: readonly CrmBusinessPartnerSummaryDto[]
): string {
  const header = 'Codigo,Nombre,Tipo,Documento,Telefono,Correo,Ciudad,Notas';
  const lines = rows.map((r) =>
    [
      r.bpCode,
      r.bpName,
      r.bpType.toUpperCase() === 'LEAD' ? 'Prospecto' : 'Cliente',
      r.taxId ?? '',
      r.phone ?? '',
      r.email ?? '',
      r.pyCityName ?? '',
      r.remarks ?? '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return `\uFEFF${[header, ...lines].join('\r\n')}`;
}
