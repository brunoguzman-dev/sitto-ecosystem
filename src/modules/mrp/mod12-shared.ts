import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export class Mod12ApiError extends Error {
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
    this.name = 'Mod12ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export type ForecastMethod =
  | 'BASIC'
  | 'INTELLIGENT_TESM'
  | 'INTELLIGENT_LRDTS'
  | 'HISTORICAL_COPY';
export type ForecastViewBucket = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type MrpRunScope = 'BY_COMPANY' | 'BY_WAREHOUSE';
export type InventoryLevelPolicy =
  | 'NONE'
  | 'MIN_LEVEL'
  | 'MAX_LEVEL'
  | 'MIN_AND_MAX'
  | 'REQUIRED_LEVEL';
export type MrpOrderType =
  | 'PURCHASE_ORDER'
  | 'PURCHASE_QUOTATION'
  | 'PURCHASE_REQUEST'
  | 'PRODUCTION_ORDER'
  | 'INVENTORY_TRANSFER_REQ';
export type PoConsolidationMode =
  | 'CONSOLIDATE_PO_BY_VENDOR'
  | 'CONSOLIDATE_PO_BY_VENDOR_AND_DATE'
  | 'ONE_DOC_PER_RECOMMENDATION';
export type ForecastConsumptionMode = 'BACKWARD_THEN_FORWARD' | 'FORWARD_THEN_BACKWARD';

export interface BomGraphEdgeInput {
  parentItemCode: string;
  children: Array<{ itemCode: string }>;
}

/**
 * Ordenamiento topológico DFS + detección de ciclos en grafo de BOMs.
 * Calcula Low-Level Code = profundidad máxima desde cualquier producto raíz.
 */
export function computeLowLevelCodesAndDetectCycles(boms: BomGraphEdgeInput[]): {
  llcByItemCode: Map<string, number>;
  maxDepth: number;
} {
  const adj = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  const allNodes = new Set<string>();

  for (const b of boms) {
    const p = b.parentItemCode.trim();
    allNodes.add(p);
    if (!inDegree.has(p)) inDegree.set(p, 0);
    const chList = adj.get(p) ?? [];
    for (const c of b.children) {
      const child = c.itemCode.trim();
      allNodes.add(child);
      chList.push(child);
      inDegree.set(child, (inDegree.get(child) ?? 0) + 1);
    }
    adj.set(p, chList);
  }

  // DFS 3-colores para detectar ciclos
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];

  const dfs = (u: string) => {
    state.set(u, 1);
    stack.push(u);
    for (const v of adj.get(u) ?? []) {
      const st = state.get(v) ?? 0;
      if (st === 1) {
        const idx = stack.indexOf(v);
        const cycle = idx >= 0 ? [...stack.slice(idx), v] : [u, v];
        throw new Mod12ApiError(
          422,
          'MRP_CIRCULAR_BOM_DETECTED',
          `Ciclo circular detectado en BOM: ${cycle.join(' -> ')}.`,
          { cycle }
        );
      }
      if (st === 0) {
        dfs(v);
      }
    }
    stack.pop();
    state.set(u, 2);
  };

  for (const node of Array.from(allNodes)) {
    if ((state.get(node) ?? 0) === 0) {
      dfs(node);
    }
  }

  // Kahn topological relaxation para calcular max depth (Low-Level Code)
  const llc = new Map<string, number>();
  const deg = new Map<string, number>();
  const queue: string[] = [];
  for (const n of Array.from(allNodes)) {
    llc.set(n, 0);
    const d = inDegree.get(n) ?? 0;
    deg.set(n, d);
    if (d === 0) queue.push(n);
  }

  let head = 0;
  let maxDepth = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const uDepth = llc.get(u) ?? 0;
    if (uDepth > maxDepth) maxDepth = uDepth;
    for (const v of adj.get(u) ?? []) {
      const cand = uDepth + 1;
      if (cand > (llc.get(v) ?? 0)) {
        llc.set(v, cand);
        if (cand > maxDepth) maxDepth = cand;
      }
      const nextDeg = (deg.get(v) ?? 1) - 1;
      deg.set(v, nextDeg);
      if (nextDeg === 0) {
        queue.push(v);
      }
    }
  }

  return { llcByItemCode: llc, maxDepth };
}

function addCalendarDaysUtc(dateIso: string, deltaDays: number): string {
  const dt = new Date(`${dateIso.slice(0, 10)}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

/**
 * Consumo de Previsiones por Pedidos de Venta (BACKWARD_THEN_FORWARD / FORWARD_THEN_BACKWARD)
 * evitando contabilizar doblemente pronóstico + pedido real.
 */
export function consumeForecastWithSalesOrders(input: {
  forecastLines: Array<{
    key: string;
    warehouseCode: string;
    forecastDate: string;
    quantity: string | number;
  }>;
  salesOrders: Array<{
    docEntry?: number;
    warehouseCode: string;
    orderDate: string;
    quantity: string | number;
  }>;
  mode: ForecastConsumptionMode;
  backwardDays: number;
  forwardDays: number;
  ignoreWarehouseBoundary?: boolean;
}): {
  lines: Array<{
    key: string;
    warehouseCode: string;
    forecastDate: string;
    originalQty: string;
    consumedQty: string;
    unconsumedQty: string;
  }>;
  totalConsumedQty: string;
} {
  const state = input.forecastLines
    .map((f) => ({
      key: f.key,
      warehouseCode: f.warehouseCode,
      forecastDate: f.forecastDate.slice(0, 10),
      orig: ErpDecimal.from(f.quantity, 6),
      rem: ErpDecimal.from(f.quantity, 6),
    }))
    .filter((f) => f.orig.gt(0));

  const sortedSos = [...input.salesOrders]
    .map((s) => ({
      warehouseCode: s.warehouseCode,
      orderDate: s.orderDate.slice(0, 10),
      qty: ErpDecimal.from(s.quantity, 6),
    }))
    .filter((s) => s.qty.gt(0))
    .sort((a, b) => a.orderDate.localeCompare(b.orderDate));

  let totalConsumed = ErpDecimal.zero(6);

  for (const so of sortedSos) {
    let remSo = so.qty;
    const minBack = addCalendarDaysUtc(so.orderDate, -Math.max(0, input.backwardDays));
    const maxFwd = addCalendarDaysUtc(so.orderDate, Math.max(0, input.forwardDays));

    const matchWh = (wh: string) => input.ignoreWarehouseBoundary || wh === so.warehouseCode;

    const consumeBackward = () => {
      const cands = state
        .filter(
          (f) =>
            f.rem.gt(0) &&
            matchWh(f.warehouseCode) &&
            f.forecastDate >= minBack &&
            f.forecastDate <= so.orderDate
        )
        .sort((a, b) => b.forecastDate.localeCompare(a.forecastDate));
      for (const f of cands) {
        if (remSo.lte(0)) break;
        const take = remSo.lt(f.rem) ? remSo : f.rem;
        f.rem = f.rem.sub(take);
        remSo = remSo.sub(take);
        totalConsumed = totalConsumed.add(take);
      }
    };

    const consumeForward = () => {
      const cands = state
        .filter(
          (f) =>
            f.rem.gt(0) &&
            matchWh(f.warehouseCode) &&
            f.forecastDate > so.orderDate &&
            f.forecastDate <= maxFwd
        )
        .sort((a, b) => a.forecastDate.localeCompare(b.forecastDate));
      for (const f of cands) {
        if (remSo.lte(0)) break;
        const take = remSo.lt(f.rem) ? remSo : f.rem;
        f.rem = f.rem.sub(take);
        remSo = remSo.sub(take);
        totalConsumed = totalConsumed.add(take);
      }
    };

    if (input.mode === 'FORWARD_THEN_BACKWARD') {
      consumeForward();
      if (remSo.gt(0)) consumeBackward();
    } else {
      consumeBackward();
      if (remSo.gt(0)) consumeForward();
    }
  }

  return {
    lines: state.map((f) => ({
      key: f.key,
      warehouseCode: f.warehouseCode,
      forecastDate: f.forecastDate,
      originalQty: f.orig.toFixed(6),
      consumedQty: f.orig.sub(f.rem).toFixed(6),
      unconsumedQty: f.rem.toFixed(6),
    })),
    totalConsumedQty: totalConsumed.toFixed(6),
  };
}

const MICRO_SCALE = BigInt(1000000);
const MICRO_ZERO = BigInt(0);
const MICRO_ONE = BigInt(1);

function decimalToMicroBigInt(d: ErpDecimal): bigint {
  const s = d.toFixed(6);
  const neg = s.startsWith('-');
  const clean = neg ? s.slice(1) : s;
  const [intPart, fracPart = ''] = clean.split('.');
  const paddedFrac = fracPart.padEnd(6, '0').slice(0, 6);
  const absVal = BigInt(intPart || '0') * MICRO_SCALE + BigInt(paddedFrac || '0');
  return neg ? -absVal : absVal;
}

function microBigIntToFixed6(v: bigint): string {
  const neg = v < MICRO_ZERO;
  const absVal = neg ? -v : v;
  const whole = absVal / MICRO_SCALE;
  const frac = (absVal % MICRO_SCALE).toString().padStart(6, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

/**
 * Reglas de loteo MRP: política de inventario, minOrderQty y orderMultiple exacto.
 */
export function applyMrpLotSizing(input: {
  projectedBeforeOrder: string | number;
  policy: InventoryLevelPolicy;
  minStockQty?: string | number;
  maxStockQty?: string | number;
  reorderPointQty?: string | number;
  minOrderQty?: string | number;
  orderMultiple?: string | number;
}): {
  triggered: boolean;
  safetyTargetQty: string;
  netRequirementQty: string;
  orderQty: string;
} {
  const projected = ErpDecimal.from(input.projectedBeforeOrder, 6);
  const minLvl = ErpDecimal.from(input.minStockQty ?? 0, 6);
  const maxLvl = ErpDecimal.from(input.maxStockQty ?? 0, 6);
  const reqLvl = ErpDecimal.from(input.reorderPointQty ?? 0, 6);
  const minOrd = ErpDecimal.from(input.minOrderQty ?? 0, 6);
  const mult = ErpDecimal.from(input.orderMultiple ?? 0, 6);

  let triggerLevel = ErpDecimal.zero(6);
  let targetLevel = ErpDecimal.zero(6);

  switch (input.policy) {
    case 'NONE':
      triggerLevel = ErpDecimal.zero(6);
      targetLevel = ErpDecimal.zero(6);
      break;
    case 'MIN_LEVEL':
      triggerLevel = minLvl;
      targetLevel = minLvl;
      break;
    case 'MAX_LEVEL':
      triggerLevel = maxLvl;
      targetLevel = maxLvl;
      break;
    case 'REQUIRED_LEVEL':
      triggerLevel = reqLvl;
      targetLevel = reqLvl;
      break;
    case 'MIN_AND_MAX':
      triggerLevel = minLvl;
      targetLevel = maxLvl.gt(minLvl) ? maxLvl : minLvl;
      break;
  }

  if (!projected.lt(triggerLevel)) {
    return {
      triggered: false,
      safetyTargetQty: triggerLevel.toFixed(6),
      netRequirementQty: '0.000000',
      orderQty: '0.000000',
    };
  }

  const netReq = targetLevel.sub(projected);
  let orderQty = minOrd.gt(netReq) ? minOrd : netReq;

  if (mult.gt(0) && orderQty.gt(0)) {
    const qtyMicro = decimalToMicroBigInt(orderQty);
    const multMicro = decimalToMicroBigInt(mult);
    const packs = (qtyMicro + multMicro - MICRO_ONE) / multMicro;
    orderQty = ErpDecimal.from(microBigIntToFixed6(packs * multMicro), 6);
  }

  return {
    triggered: true,
    safetyTargetQty: triggerLevel.toFixed(6),
    netRequirementQty: netReq.toFixed(6),
    orderQty: orderQty.toFixed(6),
  };
}

/**
 * Retrocede `leadTimeDays` días hábiles desde `dueDate`, saltando Sábados, Domingos y `holidayDates`.
 */
export function subtractWorkingDaysUtc(input: {
  dueDate: string;
  leadTimeDays: number;
  considerHolidays: boolean;
  holidayDates?: Set<string>;
}): string {
  const cleanDue = input.dueDate.slice(0, 10);
  const lt = Math.max(0, Math.floor(input.leadTimeDays));
  if (lt === 0) return cleanDue;

  if (!input.considerHolidays) {
    return addCalendarDaysUtc(cleanDue, -lt);
  }

  const holidays = input.holidayDates ?? new Set<string>();
  const cursor = new Date(`${cleanDue}T12:00:00Z`);
  let remaining = lt;
  let guard = 0;

  while (remaining > 0 && guard < 1500) {
    guard++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    const dow = cursor.getUTCDay();
    const iso = cursor.toISOString().slice(0, 10);
    if (dow === 0 || dow === 6 || holidays.has(iso)) {
      continue;
    }
    remaining--;
  }
  return cursor.toISOString().slice(0, 10);
}

/**
 * Motor estadístico para Previsión Inteligente (TESM Holt-Winters / LRDTS / Histórico).
 */
export function generateIntelligentForecastSeries(input: {
  historicalSeries: Array<{ date: string; qty: number }>;
  horizonBuckets: number;
  method: Exclude<ForecastMethod, 'BASIC'>;
  growthFactorPct?: number;
  outlierSensitivityPct?: number;
}): {
  predictions: number[];
  accuracyMapePct: number;
  seasonalPeakIndex: number;
  outliersAdjustedCount: number;
} {
  const n = input.historicalSeries.length;
  const horizon = Math.max(1, input.horizonBuckets);
  if (n === 0) {
    return {
      predictions: Array.from({ length: horizon }, () => 0),
      accuracyMapePct: 0,
      seasonalPeakIndex: 0,
      outliersAdjustedCount: 0,
    };
  }

  const raw = input.historicalSeries.map((p) => Math.max(0, Number(p.qty) || 0));

  // Limpieza IQR de outliers manteniendo picos estacionales legítimos cuando se repiten
  const sorted = [...raw].sort((a, b) => a - b);
  const q1 = sorted[Math.floor(sorted.length * 0.25)];
  const q3 = sorted[Math.floor(sorted.length * 0.75)];
  const iqr = Math.max(1e-6, q3 - q1);
  const k = Math.max(1.2, 2.5 - (input.outlierSensitivityPct ?? 25) / 50);
  const lowFence = Math.max(0, q1 - k * iqr);
  const highFence = q3 + k * iqr;

  let outliersAdjusted = 0;
  const doClean = (input.outlierSensitivityPct ?? 25) > 0 && n >= 6;
  const cleaned = raw.map((val, idx) => {
    if (!doClean || (val >= lowFence && val <= highFence)) return val;
    const sameSeasonPrev = idx >= 12 ? raw[idx - 12] : 0;
    const sameSeasonNext = idx + 12 < n ? raw[idx + 12] : 0;
    if (sameSeasonPrev >= highFence * 0.7 || sameSeasonNext >= highFence * 0.7) {
      return val;
    }
    const prev = idx > 0 ? raw[idx - 1] : val;
    const next = idx < n - 1 ? raw[idx + 1] : val;
    outliersAdjusted++;
    return (prev + next) / 2;
  });

  const growthMul = 1 + (input.growthFactorPct ?? 0) / 100;

  if (input.method === 'HISTORICAL_COPY') {
    const preds = Array.from({ length: horizon }, (_, h) =>
      Math.max(0, Number((cleaned[h % n] * growthMul).toFixed(2)))
    );
    return {
      predictions: preds,
      accuracyMapePct: 5.0,
      seasonalPeakIndex: preds.indexOf(Math.max(...preds)),
      outliersAdjustedCount: outliersAdjusted,
    };
  }

  // Holt-Winters Aditivo (TESM) o Tendencia Amortiguada + Estacionalidad (LRDTS)
  const seasonLen = n >= 24 ? 12 : Math.max(2, Math.min(12, Math.floor(n / 2)));
  const alpha = input.method === 'INTELLIGENT_TESM' ? 0.35 : 0.25;
  const beta = input.method === 'INTELLIGENT_TESM' ? 0.15 : 0.12;
  const gamma = 0.45;
  const phi = input.method === 'INTELLIGENT_LRDTS' ? 0.85 : 1.0;

  let level =
    cleaned.slice(0, seasonLen).reduce((acc, v) => acc + v, 0) / Math.max(1, Math.min(n, seasonLen));
  let trend = 0;
  if (n >= seasonLen * 2) {
    const avg1 = cleaned.slice(0, seasonLen).reduce((a, b) => a + b, 0) / seasonLen;
    const avg2 = cleaned.slice(seasonLen, seasonLen * 2).reduce((a, b) => a + b, 0) / seasonLen;
    trend = (avg2 - avg1) / seasonLen;
  } else if (n >= 2) {
    trend = (cleaned[n - 1] - cleaned[0]) / (n - 1);
  }

  const seasonal = Array.from({ length: seasonLen }, (_, s) => {
    const vals: number[] = [];
    for (let i = s; i < n; i += seasonLen) vals.push(cleaned[i]);
    const meanS = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
    const meanAll = cleaned.reduce((a, b) => a + b, 0) / n;
    return meanS - meanAll;
  });

  const fitted: number[] = [];
  for (let t = 0; t < n; t++) {
    const sIdx = t % seasonLen;
    const yHat = Math.max(0, level + phi * trend + seasonal[sIdx]);
    fitted.push(yHat);
    const y = cleaned[t];
    const prevLevel = level;
    level = alpha * (y - seasonal[sIdx]) + (1 - alpha) * (level + phi * trend);
    trend = beta * (level - prevLevel) + (1 - beta) * phi * trend;
    seasonal[sIdx] = gamma * (y - level) + (1 - gamma) * seasonal[sIdx];
  }

  const evalStart = Math.max(1, n - Math.min(12, Math.floor(n / 2)));
  let mapeSum = 0;
  let mapeCount = 0;
  for (let t = evalStart; t < n; t++) {
    const actual = cleaned[t];
    if (actual > 0) {
      mapeSum += (Math.abs(actual - fitted[t]) / actual) * 100;
      mapeCount++;
    }
  }
  const mape = mapeCount > 0 ? Number((mapeSum / mapeCount).toFixed(2)) : 0;

  const predictions: number[] = [];
  for (let h = 1; h <= horizon; h++) {
    const dampedTrend = phi === 1 ? trend * h : trend * ((1 - Math.pow(phi, h)) / (1 - phi));
    const sIdx = (n + h - 1) % seasonLen;
    const rawForecast = Math.max(0, (level + dampedTrend + seasonal[sIdx]) * growthMul);
    predictions.push(Number(rawForecast.toFixed(2)));
  }

  const maxPred = Math.max(...predictions);
  const seasonalPeakIndex = predictions.indexOf(maxPred);

  return {
    predictions,
    accuracyMapePct: mape,
    seasonalPeakIndex,
    outliersAdjustedCount: outliersAdjusted,
  };
}
