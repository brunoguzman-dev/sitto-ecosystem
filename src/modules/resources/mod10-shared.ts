import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export class Mod10ApiError extends Error {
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
    this.name = 'Mod10ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export type ResourceType = 'MACHINE' | 'LABOR' | 'OTHER';
export type ResourceIssueMethod = 'BACKFLUSH' | 'MANUAL';
export type OverloadMode = 'BLOCK' | 'WARN' | 'ALLOW';
export type CapacityAllocMethod =
  | 'ON_START_DATE'
  | 'ON_END_DATE'
  | 'START_DATE_FORWARD'
  | 'END_DATE_BACKWARD';

export interface DailyCapacityRuleInput {
  weekdayNum: number; // 1=Lun .. 7=Dom
  isWorkingDay: boolean;
  factor1: string | number;
  factor2: string | number;
  factor3: string | number;
  factor4: string | number;
  singleRunCap?: string | number;
  remarks?: string | null;
}

export interface DayAllocationInputSlot {
  capacityDate: string;
  internalCap: string;
  committedCap: string;
  consumedCap: string;
  availableCap: string;
  singleRunCap: string;
}

export interface AllocationDayResult {
  capacityDate: string;
  allocatedQty: string;
  overloadQty: string;
  remainingAvailableAfter: string;
}

export interface CapacityAllocationSimulationResult {
  allocMethod: CapacityAllocMethod;
  requiredQty: string;
  totalAllocated: string;
  totalOverloadQty: string;
  capacityOverloadWarning: string | null;
  allocations: AllocationDayResult[];
}

export function enumerateDateRangeUtc(dateFrom: string, dateTo: string): string[] {
  const start = new Date(`${dateFrom.slice(0, 10)}T12:00:00Z`);
  const end = new Date(`${dateTo.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    throw new Mod10ApiError(
      400,
      'RSC_INVALID_DATE_RANGE',
      `Rango de fechas inválido: ${dateFrom} a ${dateTo}.`
    );
  }
  const dates: string[] = [];
  const cur = new Date(start);
  let safety = 0;
  while (cur <= end && safety < 740) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
    safety++;
  }
  return dates;
}

export function getIsoWeekdayUtc(dateStr: string): number {
  const d = new Date(`${dateStr.slice(0, 10)}T12:00:00Z`);
  const dow = d.getUTCDay();
  return dow === 0 ? 7 : dow;
}

/**
 * Calcula Capacidad Interna Diaria (4 Factores) y Single Run Cap aplicando opcionalmente multiplicador de feriado.
 */
export function computeDailyInternalCapacity(
  rule: {
    isWorkingDay: boolean;
    factor1: string | number;
    factor2: string | number;
    factor3: string | number;
    factor4: string | number;
    singleRunCap?: string | number;
  },
  holidayMultiplier?: string | number | null
): { internalCap: string; singleRunCap: string } {
  if (!rule.isWorkingDay) {
    return { internalCap: '0.000000', singleRunCap: '0.000000' };
  }
  const f1 = ErpDecimal.from(rule.factor1, 6);
  const f2 = ErpDecimal.from(rule.factor2, 6);
  const f3 = ErpDecimal.from(rule.factor3, 6);
  const f4 = ErpDecimal.from(rule.factor4, 6);
  const baseCap = f1
    .mul(f2, 8, 'HALF_UP')
    .mul(f3, 8, 'HALF_UP')
    .mul(f4, 6, 'HALF_UP');

  const rawSingle = ErpDecimal.from(rule.singleRunCap ?? '0', 6);
  const baseSingle =
    rawSingle.gt(0) && rawSingle.lte(baseCap) ? rawSingle : baseCap;

  if (holidayMultiplier !== undefined && holidayMultiplier !== null) {
    const mult = ErpDecimal.from(holidayMultiplier, 8);
    const effInternal = baseCap.mul(mult, 6, 'HALF_UP');
    const scaledSingle = baseSingle.mul(mult, 6, 'HALF_UP');
    const effSingle = scaledSingle.gt(effInternal) ? effInternal : scaledSingle;
    return {
      internalCap: effInternal.toFixed(6),
      singleRunCap: effSingle.toFixed(6),
    };
  }

  return {
    internalCap: baseCap.toFixed(6),
    singleRunCap: baseSingle.toFixed(6),
  };
}

/**
 * Motor exacto de Asignación de Capacidad (4 Métodos: ON_START_DATE, ON_END_DATE,
 * START_DATE_FORWARD, END_DATE_BACKWARD) con control de sobrecarga BLOCK/WARN/ALLOW.
 */
export function simulateCapacityAllocation(input: {
  requiredQty: string | number;
  startDate: string;
  endDate: string;
  allocMethod: CapacityAllocMethod;
  allowOverloadMode: OverloadMode;
  slots: DayAllocationInputSlot[];
}): CapacityAllocationSimulationResult {
  const req = ErpDecimal.from(input.requiredQty, 6);
  if (req.lte(0)) {
    throw new Mod10ApiError(400, 'RSC_INVALID_QTY', 'La cantidad requerida de capacidad debe ser > 0.');
  }
  if (!input.slots.length) {
    throw new Mod10ApiError(400, 'RSC_EMPTY_RANGE', 'El rango de fechas no contiene días.');
  }

  const slotMap = new Map<string, DayAllocationInputSlot>();
  for (const s of input.slots) slotMap.set(s.capacityDate, s);
  const dates = input.slots.map((s) => s.capacityDate).sort();

  const allocMap = new Map<string, ErpDecimal>();
  const overloadMap = new Map<string, ErpDecimal>();

  const takeFromDay = (dateKey: string, maxTake: ErpDecimal, forceFull = false) => {
    const s = slotMap.get(dateKey)!;
    const avail = ErpDecimal.from(s.availableCap, 6);
    const single = ErpDecimal.from(s.singleRunCap, 6);
    const internal = ErpDecimal.from(s.internalCap, 6);
    const effSingle = single.gt(0) ? single : internal;

    if (forceFull) {
      const capLimit = effSingle.gt(0) && effSingle.lt(avail) ? effSingle : avail;
      const overload = capLimit.lt(maxTake)
        ? maxTake.sub(capLimit.gt(0) ? capLimit : ErpDecimal.zero(6))
        : ErpDecimal.zero(6);
      allocMap.set(dateKey, maxTake);
      if (overload.gt(0)) overloadMap.set(dateKey, overload);
      return maxTake;
    }

    const positiveAvail = avail.gt(0) ? avail : ErpDecimal.zero(6);
    const dayCap = effSingle.gt(0) && effSingle.lt(positiveAvail) ? effSingle : positiveAvail;
    const take = maxTake.lt(dayCap) ? maxTake : dayCap;
    if (take.gt(0)) {
      allocMap.set(dateKey, (allocMap.get(dateKey) ?? ErpDecimal.zero(6)).add(take));
    }
    return take;
  };

  if (input.allocMethod === 'ON_START_DATE') {
    const d0 = dates[0];
    const s = slotMap.get(d0)!;
    const avail = ErpDecimal.from(s.availableCap, 6);
    const single = ErpDecimal.from(s.singleRunCap, 6);
    const effSingle = single.gt(0) ? single : ErpDecimal.from(s.internalCap, 6);
    const maxNoOverload = avail.lt(effSingle) ? avail : effSingle;
    const overloadNeeded = maxNoOverload.lt(req)
      ? req.sub(maxNoOverload.gt(0) ? maxNoOverload : ErpDecimal.zero(6))
      : ErpDecimal.zero(6);
    if (overloadNeeded.gt(0) && input.allowOverloadMode === 'BLOCK') {
      throw new Mod10ApiError(
        422,
        'RSC_CAPACITY_OVERLOAD',
        `Sobrecarga de capacidad el ${d0}: faltan ${overloadNeeded.toFixed(2)} unidades (disponible ${avail.toFixed(2)}).`,
        { date: d0, deficitQty: overloadNeeded.toFixed(6) }
      );
    }
    takeFromDay(d0, req, true);
  } else if (input.allocMethod === 'ON_END_DATE') {
    const dEnd = dates[dates.length - 1];
    const s = slotMap.get(dEnd)!;
    const avail = ErpDecimal.from(s.availableCap, 6);
    const single = ErpDecimal.from(s.singleRunCap, 6);
    const effSingle = single.gt(0) ? single : ErpDecimal.from(s.internalCap, 6);
    const maxNoOverload = avail.lt(effSingle) ? avail : effSingle;
    const overloadNeeded = maxNoOverload.lt(req)
      ? req.sub(maxNoOverload.gt(0) ? maxNoOverload : ErpDecimal.zero(6))
      : ErpDecimal.zero(6);
    if (overloadNeeded.gt(0) && input.allowOverloadMode === 'BLOCK') {
      throw new Mod10ApiError(
        422,
        'RSC_CAPACITY_OVERLOAD',
        `Sobrecarga de capacidad el ${dEnd}: faltan ${overloadNeeded.toFixed(2)} unidades (disponible ${avail.toFixed(2)}).`,
        { date: dEnd, deficitQty: overloadNeeded.toFixed(6) }
      );
    }
    takeFromDay(dEnd, req, true);
  } else {
    const ordered =
      input.allocMethod === 'START_DATE_FORWARD' ? dates : [...dates].reverse();
    let remaining = req;
    for (const d of ordered) {
      if (remaining.lte(0)) break;
      const taken = takeFromDay(d, remaining, false);
      remaining = remaining.sub(taken);
    }
    if (remaining.gt(0)) {
      const boundaryDate = ordered[ordered.length - 1];
      if (input.allowOverloadMode === 'BLOCK') {
        throw new Mod10ApiError(
          422,
          'RSC_CAPACITY_OVERLOAD',
          `Capacidad insuficiente en el rango [${dates[0]} .. ${dates[dates.length - 1]}]: déficit de ${remaining.toFixed(2)} unidades.`,
          { date: boundaryDate, deficitQty: remaining.toFixed(6) }
        );
      }
      allocMap.set(
        boundaryDate,
        (allocMap.get(boundaryDate) ?? ErpDecimal.zero(6)).add(remaining)
      );
      overloadMap.set(
        boundaryDate,
        (overloadMap.get(boundaryDate) ?? ErpDecimal.zero(6)).add(remaining)
      );
    }
  }

  let totalOverload = ErpDecimal.zero(6);
  let totalAllocated = ErpDecimal.zero(6);
  const allocations: AllocationDayResult[] = [];
  for (const d of dates) {
    const al = allocMap.get(d) ?? ErpDecimal.zero(6);
    const ov = overloadMap.get(d) ?? ErpDecimal.zero(6);
    if (al.gt(0)) {
      const s = slotMap.get(d)!;
      const remAfter = ErpDecimal.from(s.availableCap, 6).sub(al);
      totalAllocated = totalAllocated.add(al);
      totalOverload = totalOverload.add(ov);
      allocations.push({
        capacityDate: d,
        allocatedQty: al.toFixed(6),
        overloadQty: ov.toFixed(6),
        remainingAvailableAfter: remAfter.toFixed(6),
      });
    }
  }

  return {
    allocMethod: input.allocMethod,
    requiredQty: req.toFixed(6),
    totalAllocated: totalAllocated.toFixed(6),
    totalOverloadQty: totalOverload.toFixed(6),
    capacityOverloadWarning: totalOverload.gt(0)
      ? `Advertencia: sobrecarga de ${totalOverload.toFixed(2)} unidades en el período.`
      : null,
    allocations,
  };
}

export interface WipComponentCreditLine {
  componentNum: number;
  name: string;
  glAccountCode: string;
  amountLc: string;
}

/**
 * Desglose contable de los 10 Componentes de Costo Estándar de Recursos hacia WIP (Edge Case #8).
 * Garantiza SUM(compCredits) === wipDebitLc ajustando el residuo de redondeo sobre el componente mayor.
 */
export function computeResourceWipCostBreakdown(input: {
  consumedQty: string | number;
  components: Array<{
    componentNum: number;
    name: string;
    unitCostLc: string | number;
    glAccountCode: string;
  }>;
  decimals?: number;
}): {
  wipDebitLc: string;
  unitTotalCostLc: string;
  credits: WipComponentCreditLine[];
} {
  const dec = input.decimals ?? 0;
  const qty = ErpDecimal.from(input.consumedQty, 6);

  let unitTotal = ErpDecimal.zero(6);
  for (const c of input.components) {
    unitTotal = unitTotal.add(ErpDecimal.from(c.unitCostLc, 6));
  }

  const wipDebit = qty.mul(unitTotal, dec, 'HALF_UP');
  const activeComps = input.components.filter((c) => ErpDecimal.from(c.unitCostLc, 6).gt(0));
  if (activeComps.length === 0 || wipDebit.isZero()) {
    return {
      wipDebitLc: wipDebit.toFixed(dec),
      unitTotalCostLc: unitTotal.toFixed(6),
      credits: [],
    };
  }

  const rawCredits = activeComps.map((c) => ({
    componentNum: c.componentNum,
    name: c.name,
    glAccountCode: c.glAccountCode,
    amt: qty.mul(ErpDecimal.from(c.unitCostLc, 6), dec, 'HALF_UP'),
  }));

  let sumCredits = ErpDecimal.zero(dec);
  let maxIdx = 0;
  for (let i = 0; i < rawCredits.length; i++) {
    sumCredits = sumCredits.add(rawCredits[i].amt);
    if (rawCredits[i].amt.gt(rawCredits[maxIdx].amt)) maxIdx = i;
  }

  const residual = wipDebit.sub(sumCredits);
  if (!residual.isZero()) {
    rawCredits[maxIdx].amt = rawCredits[maxIdx].amt.add(residual);
  }

  return {
    wipDebitLc: wipDebit.toFixed(dec),
    unitTotalCostLc: unitTotal.toFixed(6),
    credits: rawCredits
      .filter((c) => c.amt.gt(0))
      .map((c) => ({
        componentNum: c.componentNum,
        name: c.name,
        glAccountCode: c.glAccountCode,
        amountLc: c.amt.toFixed(dec),
      })),
  };
}
