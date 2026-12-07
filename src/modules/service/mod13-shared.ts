import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export class Mod13ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'Mod13ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export type SvcCardType = 'SALES' | 'PURCHASING';
export type SvcEquipmentStatus =
  | 'ACTIVE'
  | 'RETURNED'
  | 'TERMINATED'
  | 'LOANED'
  | 'IN_REPAIR_LAB';

export type SvcContractType = 'CUSTOMER' | 'ITEM_GROUP' | 'SERIAL_NUMBER';
export type SvcContractClass = 'WARRANTY' | 'REGULAR' | 'PREVENTIVE' | 'VIP';
export type SvcContractStatus = 'DRAFT' | 'APPROVED' | 'ON_HOLD' | 'TERMINATED';
export type SvcSlaTimeUnit = 'MINUTES' | 'HOURS' | 'DAYS';
export type SvcSolutionStatus = 'PUBLISH' | 'REVIEW' | 'INTERNAL';
export type SvcCallCategory = 'SALES' | 'PURCHASING';
export type SvcCallPriority = 'LOW' | 'MEDIUM' | 'HIGH';
export type SvcExpenseCategory = 'PARTS' | 'LABOR' | 'TRAVEL' | 'OTHER';
export type SvcTransferDirection = 'TO_TECHNICIAN' | 'FROM_TECHNICIAN' | 'TO_CUSTOMER';

export interface SvcCoverageWindow {
  weekdayNum: number; // 1=Lun .. 7=Dom (ISO DOW)
  isCovered: boolean;
  startTime: string; // 'HH:MM' o 'HH:MM:SS'
  endTime: string;
}

export const DEFAULT_WEEKDAY_COVERAGE: SvcCoverageWindow[] = [
  { weekdayNum: 1, isCovered: true, startTime: '08:00:00', endTime: '18:00:00' },
  { weekdayNum: 2, isCovered: true, startTime: '08:00:00', endTime: '18:00:00' },
  { weekdayNum: 3, isCovered: true, startTime: '08:00:00', endTime: '18:00:00' },
  { weekdayNum: 4, isCovered: true, startTime: '08:00:00', endTime: '18:00:00' },
  { weekdayNum: 5, isCovered: true, startTime: '08:00:00', endTime: '18:00:00' },
  { weekdayNum: 6, isCovered: false, startTime: '08:00:00', endTime: '12:00:00' },
  { weekdayNum: 7, isCovered: false, startTime: '08:00:00', endTime: '12:00:00' },
];

export function resolveTimezoneOffsetMinutes(timezoneIana?: string | null): number {
  const tz = (timezoneIana ?? 'America/Asuncion').trim();
  if (tz === 'UTC' || tz === 'Etc/UTC') return 0;
  if (tz === 'America/Argentina/Buenos_Aires' || tz === 'America/Sao_Paulo') return -180;
  if (tz === 'America/Asuncion') return -180;
  if (tz === 'America/New_York') return -300;
  return -180;
}

function parseTimeHmsToSeconds(hms: string): number {
  const parts = String(hms || '08:00:00')
    .trim()
    .split(':')
    .map((p) => Number(p) || 0);
  const h = parts[0] ?? 0;
  const m = parts[1] ?? 0;
  const s = parts[2] ?? 0;
  return h * 3600 + m * 60 + s;
}

export function slaDurationToSeconds(value: number, unit: SvcSlaTimeUnit): number {
  const v = Math.max(0, Math.round(value));
  if (unit === 'MINUTES') return v * 60;
  if (unit === 'DAYS') return v * 86400;
  return v * 3600;
}

export function buildCoverageMap(
  windows?: SvcCoverageWindow[] | null
): Map<number, { isCovered: boolean; startSec: number; endSec: number }> {
  const src = windows && windows.length > 0 ? windows : DEFAULT_WEEKDAY_COVERAGE;
  const map = new Map<number, { isCovered: boolean; startSec: number; endSec: number }>();
  for (const w of src) {
    map.set(w.weekdayNum, {
      isCovered: Boolean(w.isCovered),
      startSec: parseTimeHmsToSeconds(w.startTime),
      endSec: parseTimeHmsToSeconds(w.endTime),
    });
  }
  return map;
}

function getLocalComponents(localMs: number): {
  year: number;
  month: number;
  day: number;
  dateIso: string;
  isoDow: number;
  dayStartMs: number;
} {
  const d = new Date(localMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const dateIso = `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const rawDow = d.getUTCDay();
  const isoDow = rawDow === 0 ? 7 : rawDow;
  const dayStartMs = Date.UTC(year, month, day, 0, 0, 0);
  return { year, month, day, dateIso, isoDow, dayStartMs };
}

/**
 * Calcula fecha objetivo sumando segundos hábiles reales dentro de la matriz Lun–Dom
 * y excluyendo feriados cuando `includeHolidays === false`.
 */
export function addBusinessDuration(input: {
  startIso: string;
  durationSeconds: number;
  windows?: SvcCoverageWindow[] | null;
  includeHolidays?: boolean;
  holidayDates?: Set<string>;
  timezoneIana?: string | null;
}): string {
  const startUtcMs = Date.parse(input.startIso);
  if (Number.isNaN(startUtcMs)) {
    throw new Mod13ApiError(400, 'SVC_INVALID_TIMESTAMP', `Fecha ISO inválida: ${input.startIso}`);
  }

  const offsetMin = resolveTimezoneOffsetMinutes(input.timezoneIana);
  const offsetMs = offsetMin * 60_000;
  const coverage = buildCoverageMap(input.windows);
  const includeHolidays = Boolean(input.includeHolidays);
  const holidays = input.holidayDates ?? new Set<string>();

  let cursorLocalMs = startUtcMs + offsetMs;
  let remainingSec = Math.max(0, Math.round(input.durationSeconds));

  if (remainingSec === 0) {
    return new Date(startUtcMs).toISOString();
  }

  for (let iter = 0; iter < 3650 && remainingSec > 0; iter++) {
    const info = getLocalComponents(cursorLocalMs);
    if (!includeHolidays && holidays.has(info.dateIso)) {
      cursorLocalMs = Date.UTC(info.year, info.month, info.day + 1, 0, 0, 0);
      continue;
    }

    const win = coverage.get(info.isoDow);
    if (!win || !win.isCovered || win.endSec <= win.startSec) {
      cursorLocalMs = Date.UTC(info.year, info.month, info.day + 1, 0, 0, 0);
      continue;
    }

    const winStartMs = info.dayStartMs + win.startSec * 1000;
    const winEndMs = info.dayStartMs + win.endSec * 1000;

    if (cursorLocalMs < winStartMs) {
      cursorLocalMs = winStartMs;
    }
    if (cursorLocalMs >= winEndMs) {
      cursorLocalMs = Date.UTC(info.year, info.month, info.day + 1, 0, 0, 0);
      continue;
    }

    const availSec = Math.floor((winEndMs - cursorLocalMs) / 1000);
    if (remainingSec <= availSec) {
      cursorLocalMs += remainingSec * 1000;
      remainingSec = 0;
    } else {
      remainingSec -= availSec;
      cursorLocalMs = Date.UTC(info.year, info.month, info.day + 1, 0, 0, 0);
    }
  }

  return new Date(cursorLocalMs - offsetMs).toISOString();
}

/**
 * Cuenta únicamente los segundos hábiles transcurridos entre `startIso` y `endIso`
 * dentro de las ventanas de cobertura del contrato (para pausas SLA exactas).
 */
export function countBusinessSeconds(input: {
  startIso: string;
  endIso: string;
  windows?: SvcCoverageWindow[] | null;
  includeHolidays?: boolean;
  holidayDates?: Set<string>;
  timezoneIana?: string | null;
}): number {
  const startUtcMs = Date.parse(input.startIso);
  const endUtcMs = Date.parse(input.endIso);
  if (Number.isNaN(startUtcMs) || Number.isNaN(endUtcMs) || endUtcMs <= startUtcMs) {
    return 0;
  }

  const offsetMin = resolveTimezoneOffsetMinutes(input.timezoneIana);
  const offsetMs = offsetMin * 60_000;
  const coverage = buildCoverageMap(input.windows);
  const includeHolidays = Boolean(input.includeHolidays);
  const holidays = input.holidayDates ?? new Set<string>();

  let cursorLocalMs = startUtcMs + offsetMs;
  const endLocalMs = endUtcMs + offsetMs;
  let totalSec = 0;

  for (let iter = 0; iter < 3650 && cursorLocalMs < endLocalMs; iter++) {
    const info = getLocalComponents(cursorLocalMs);
    const nextDayStartMs = Date.UTC(info.year, info.month, info.day + 1, 0, 0, 0);

    if (!includeHolidays && holidays.has(info.dateIso)) {
      cursorLocalMs = nextDayStartMs;
      continue;
    }

    const win = coverage.get(info.isoDow);
    if (!win || !win.isCovered || win.endSec <= win.startSec) {
      cursorLocalMs = nextDayStartMs;
      continue;
    }

    const winStartMs = info.dayStartMs + win.startSec * 1000;
    const winEndMs = info.dayStartMs + win.endSec * 1000;

    const effStart = Math.max(cursorLocalMs, winStartMs);
    const effEnd = Math.min(endLocalMs, winEndMs);
    if (effEnd > effStart) {
      totalSec += Math.floor((effEnd - effStart) / 1000);
    }

    cursorLocalMs = nextDayStartMs;
  }

  return totalSec;
}

export interface ContractCoveragePolicy {
  status: SvcContractStatus;
  includeParts: boolean;
  includeLabor: boolean;
  includeTravel: boolean;
  partsDiscountPct: string | number;
  laborDiscountPct: string | number;
  travelDiscountPct: string | number;
}

export interface ServiceExpenseCoverageLineInput {
  itemCode: string;
  expenseCategory: SvcExpenseCategory;
  quantity: string | number;
  unitPriceLc?: string | number;
}

export interface ComputedExpenseLineCoverage {
  itemCode: string;
  expenseCategory: SvcExpenseCategory;
  quantity: string;
  unitPriceLc: string;
  grossAmountLc: string;
  isCoveredByContract: boolean;
  discountPctApplied: string;
  coveredAmountLc: string;
  netBillableLc: string;
}

export function computeContractExpenseCoverage(
  lines: ServiceExpenseCoverageLineInput[],
  contract: ContractCoveragePolicy | null,
  applyContractCoverage = true
): {
  lines: ComputedExpenseLineCoverage[];
  totalGrossLc: string;
  totalCoveredLc: string;
  totalNetBillableLc: string;
} {
  let totalGross = ErpDecimal.zero(4);
  let totalCovered = ErpDecimal.zero(4);
  let totalNet = ErpDecimal.zero(4);

  const isContractActive =
    applyContractCoverage && contract !== null && contract.status === 'APPROVED';

  const computed: ComputedExpenseLineCoverage[] = lines.map((line) => {
    const qty = ErpDecimal.from(line.quantity, 6);
    const price = ErpDecimal.from(line.unitPriceLc ?? 0, 6);
    const gross = qty.mul(price, 4, 'HALF_UP');

    let discountPct = ErpDecimal.zero(6);
    if (isContractActive && contract) {
      if (line.expenseCategory === 'PARTS' && contract.includeParts) {
        discountPct = ErpDecimal.from(contract.partsDiscountPct, 6);
      } else if (line.expenseCategory === 'LABOR' && contract.includeLabor) {
        discountPct = ErpDecimal.from(contract.laborDiscountPct, 6);
      } else if (line.expenseCategory === 'TRAVEL' && contract.includeTravel) {
        discountPct = ErpDecimal.from(contract.travelDiscountPct, 6);
      }
    }

    if (discountPct.gt(100)) discountPct = ErpDecimal.from('100', 6);
    if (discountPct.lt(0)) discountPct = ErpDecimal.zero(6);

    const covered = gross.mul(discountPct).div(ErpDecimal.from('100', 6), 4, 'HALF_UP');
    const net = gross.sub(covered);

    totalGross = totalGross.add(gross);
    totalCovered = totalCovered.add(covered);
    totalNet = totalNet.add(net);

    return {
      itemCode: line.itemCode,
      expenseCategory: line.expenseCategory,
      quantity: qty.toFixed(6),
      unitPriceLc: price.toFixed(6),
      grossAmountLc: gross.toFixed(4),
      isCoveredByContract: discountPct.gt(0),
      discountPctApplied: discountPct.toFixed(2),
      coveredAmountLc: covered.toFixed(4),
      netBillableLc: net.toFixed(4),
    };
  });

  return {
    lines: computed,
    totalGrossLc: totalGross.toFixed(4),
    totalCoveredLc: totalCovered.toFixed(4),
    totalNetBillableLc: totalNet.toFixed(4),
  };
}

export function addMonthsToIsoDate(isoDateStr: string, months: number): string {
  const clean = String(isoDateStr).slice(0, 10);
  const [yStr, mStr, dStr] = clean.split('-');
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const d = Number(dStr);
  const targetMonthTotal = y * 12 + m + Math.max(0, Math.round(months));
  const ny = Math.floor(targetMonthTotal / 12);
  const nm = targetMonthTotal % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const nd = Math.min(d, lastDayOfTargetMonth);
  return `${String(ny).padStart(4, '0')}-${String(nm + 1).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
}
