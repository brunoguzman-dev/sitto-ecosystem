import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export class Mod15ApiError extends Error {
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
    this.name = 'Mod15ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export type ProjectType = 'EXTERNAL' | 'INTERNAL';
export type ProjectBillingModel =
  | 'TIME_AND_MATERIALS'
  | 'FIXED_PRICE_MILESTONE'
  | 'HYBRID'
  | 'NON_BILLABLE';
export type ProjectStatus = 'STARTED' | 'PAUSED' | 'STOPPED' | 'FINISHED' | 'CANCELLED';
export type ProjectRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type CompletionCalcMode =
  | 'MANUAL'
  | 'WEIGHTED_BY_COST'
  | 'WEIGHTED_BY_HOURS'
  | 'SIMPLE_AVERAGE';
export type StageDependencyType = 'FS' | 'SS' | 'FF' | 'SF';
export type IssuePriority = 'LOW' | 'MEDIUM' | 'HIGH';
export type LinkedDocCategory =
  | 'SALES_DOC'
  | 'PURCHASING_DOC'
  | 'INVENTORY_DOC'
  | 'JOURNAL_ENTRY'
  | 'PRODUCTION_ORDER'
  | 'SERVICE_CALL'
  | 'ACTIVITY'
  | 'TIMESHEET'
  | 'OPPORTUNITY';
export type FinancialDirection =
  | 'REVENUE'
  | 'COST'
  | 'COMMITTED_COST'
  | 'OPEN_REVENUE'
  | 'INFO_ONLY';
export type RevRecCalcMethod = 'COST_TO_COST' | 'PHYSICAL_COMPLETION';
export type ProjectSetupCatalog =
  | 'financial-projects'
  | 'stages'
  | 'tasks'
  | 'issue-areas';
export type ProjectReportKey =
  | 'stage-analysis'
  | 'open-issues'
  | 'resources-timesheets'
  | 'profitability'
  | 'evm-portfolio'
  | 'budget-vs-actual';

export interface CpmStageNodeInput {
  stageId: number;
  stageOrder: number;
  description: string;
  startDate: string;
  closeDate: string;
  isFinished: boolean;
  completionPct: string;
}

export interface CpmDependencyEdge {
  stageId: number;
  predecessorStageId: number;
  dependencyType: StageDependencyType;
  lagDays: number;
}

export interface CpmGanttStageResult extends CpmStageNodeInput {
  durationDays: number;
  earlyStartDay: number;
  earlyFinishDay: number;
  lateStartDay: number;
  lateFinishDay: number;
  totalFloatDays: number;
  isCriticalPath: boolean;
  predecessors: CpmDependencyEdge[];
}

export function diffDaysInclusive(startIso: string, endIso: string): number {
  const s = new Date(`${startIso}T00:00:00Z`).getTime();
  const e = new Date(`${endIso}T00:00:00Z`).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 1;
  return Math.round((e - s) / 86_400_000) + 1;
}

export function nextMonthFirstDayIso(dateIso: string): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const next = new Date(Date.UTC(year, month + 1, 1));
  return next.toISOString().slice(0, 10);
}

export function detectStageDependencyCycle(
  stageIds: number[],
  edges: CpmDependencyEdge[]
): number[] {
  const adj = new Map<number, number[]>();
  const inDeg = new Map<number, number>();
  for (const id of stageIds) {
    adj.set(id, []);
    inDeg.set(id, 0);
  }
  for (const e of edges) {
    if (!adj.has(e.predecessorStageId) || !adj.has(e.stageId)) continue;
    adj.get(e.predecessorStageId)!.push(e.stageId);
    inDeg.set(e.stageId, (inDeg.get(e.stageId) ?? 0) + 1);
  }

  const queue: number[] = [];
  for (const id of stageIds) {
    if ((inDeg.get(id) ?? 0) === 0) queue.push(id);
  }

  const topo: number[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    topo.push(u);
    for (const v of adj.get(u) ?? []) {
      const nextDeg = (inDeg.get(v) ?? 0) - 1;
      inDeg.set(v, nextDeg);
      if (nextDeg === 0) queue.push(v);
    }
  }

  if (topo.length < stageIds.length) {
    throw new Mod15ApiError(
      422,
      'PRJ_CIRCULAR_STAGE_DEPENDENCY',
      'Dependencia circular detectada entre etapas del proyecto.'
    );
  }

  return topo;
}

export function computeCriticalPathCpm(
  stages: CpmStageNodeInput[],
  edges: CpmDependencyEdge[]
): {
  stages: CpmGanttStageResult[];
  criticalStageIds: number[];
  projectDurationDays: number;
} {
  if (stages.length === 0) {
    return { stages: [], criticalStageIds: [], projectDurationDays: 0 };
  }

  const byId = new Map<number, CpmStageNodeInput>();
  const predsByStage = new Map<number, CpmDependencyEdge[]>();
  const succsByStage = new Map<number, CpmDependencyEdge[]>();

  for (const st of stages) {
    byId.set(st.stageId, st);
    predsByStage.set(st.stageId, []);
    succsByStage.set(st.stageId, []);
  }
  for (const e of edges) {
    predsByStage.get(e.stageId)?.push(e);
    succsByStage.get(e.predecessorStageId)?.push(e);
  }

  const topo = detectStageDependencyCycle(
    stages.map((s) => s.stageId),
    edges
  );

  const durationById = new Map<number, number>();
  const es = new Map<number, number>();
  const ef = new Map<number, number>();

  for (const id of topo) {
    const st = byId.get(id)!;
    const dur = diffDaysInclusive(st.startDate, st.closeDate);
    durationById.set(id, dur);

    let earlyStart = 0;
    for (const pred of predsByStage.get(id) ?? []) {
      const pEs = es.get(pred.predecessorStageId) ?? 0;
      const pEf = ef.get(pred.predecessorStageId) ?? 0;
      if (pred.dependencyType === 'FS') {
        earlyStart = Math.max(earlyStart, pEf + pred.lagDays);
      } else if (pred.dependencyType === 'SS') {
        earlyStart = Math.max(earlyStart, pEs + pred.lagDays);
      } else if (pred.dependencyType === 'FF') {
        earlyStart = Math.max(earlyStart, pEf + pred.lagDays - dur);
      } else {
        earlyStart = Math.max(earlyStart, pEs + pred.lagDays - dur);
      }
    }
    es.set(id, earlyStart);
    ef.set(id, earlyStart + dur);
  }

  let projectDurationDays = 0;
  for (const v of Array.from(ef.values())) {
    if (v > projectDurationDays) projectDurationDays = v;
  }

  const ls = new Map<number, number>();
  const lf = new Map<number, number>();
  for (let i = topo.length - 1; i >= 0; i--) {
    const id = topo[i];
    const dur = durationById.get(id)!;
    let lateFinish = projectDurationDays;

    for (const succ of succsByStage.get(id) ?? []) {
      const sLs = ls.get(succ.stageId) ?? projectDurationDays;
      const sLf = lf.get(succ.stageId) ?? projectDurationDays;
      if (succ.dependencyType === 'FS') {
        lateFinish = Math.min(lateFinish, sLs - succ.lagDays);
      } else if (succ.dependencyType === 'SS') {
        lateFinish = Math.min(lateFinish, sLs - succ.lagDays + dur);
      } else if (succ.dependencyType === 'FF') {
        lateFinish = Math.min(lateFinish, sLf - succ.lagDays);
      } else {
        lateFinish = Math.min(lateFinish, sLf - succ.lagDays + dur);
      }
    }

    lf.set(id, lateFinish);
    ls.set(id, lateFinish - dur);
  }

  const criticalStageIds: number[] = [];
  const results: CpmGanttStageResult[] = stages.map((st) => {
    const id = st.stageId;
    const durationDays = durationById.get(id) ?? 1;
    const earlyStartDay = es.get(id) ?? 0;
    const earlyFinishDay = ef.get(id) ?? durationDays;
    const lateStartDay = ls.get(id) ?? 0;
    const lateFinishDay = lf.get(id) ?? durationDays;
    const totalFloatDays = lateStartDay - earlyStartDay;
    const isCriticalPath = totalFloatDays === 0;
    if (isCriticalPath) criticalStageIds.push(id);

    return {
      ...st,
      durationDays,
      earlyStartDay,
      earlyFinishDay,
      lateStartDay,
      lateFinishDay,
      totalFloatDays,
      isCriticalPath,
      predecessors: predsByStage.get(id) ?? [],
    };
  });

  return {
    stages: results,
    criticalStageIds,
    projectDurationDays,
  };
}

export interface EvmSummaryDto {
  bacLc: string;
  acLc: string;
  pvLc: string;
  evLc: string;
  cvLc: string;
  svLc: string;
  cpi: string | null;
  spi: string | null;
  eacLc: string | null;
  plannedRevenueLc: string;
  invoicedRevenueLc: string;
  grossProfitLc: string;
  grossMarginPct: string | null;
}

export function computeEvmMetrics(params: {
  plannedCostLc: string;
  actualTotalCostLc: string;
  plannedRevenueLc: string;
  invoicedRevenueLc: string;
  completionPct: string;
  stages: Array<{ startDate: string; closeDate: string; plannedCostLc: string }>;
  cutoffDate?: string;
  decimals?: number;
}): EvmSummaryDto {
  const dec = params.decimals ?? 2;
  const bac = ErpDecimal.from(params.plannedCostLc || '0', dec);
  const ac = ErpDecimal.from(params.actualTotalCostLc || '0', dec);
  const pct = ErpDecimal.from(params.completionPct || '0', 6);
  const ev = bac.mul(pct, 8, 'HALF_UP').div(100, dec, 'HALF_UP');

  const cutoffIso = params.cutoffDate ?? new Date().toISOString().slice(0, 10);
  const cutoffMs = new Date(`${cutoffIso}T00:00:00Z`).getTime();

  let pv = ErpDecimal.zero(dec);
  if (params.stages.length > 0) {
    for (const st of params.stages) {
      const sCost = ErpDecimal.from(st.plannedCostLc || '0', dec);
      const sStart = new Date(`${st.startDate}T00:00:00Z`).getTime();
      const sEnd = new Date(`${st.closeDate}T00:00:00Z`).getTime();
      if (cutoffMs >= sEnd) {
        pv = pv.add(sCost);
      } else if (cutoffMs > sStart && sEnd >= sStart) {
        const totalDur = sEnd - sStart + 86_400_000;
        const elapsed = cutoffMs - sStart + 86_400_000;
        const ratio = Math.min(1, Math.max(0, elapsed / totalDur));
        pv = pv.add(sCost.mul(ErpDecimal.from(ratio.toFixed(6), 6), dec, 'HALF_UP'));
      }
    }
  } else {
    pv = bac.mul(pct, 8, 'HALF_UP').div(100, dec, 'HALF_UP');
  }

  const cv = ev.sub(ac).round(dec, 'HALF_UP');
  const sv = ev.sub(pv).round(dec, 'HALF_UP');
  const cpiDec = ac.gt(0) ? ev.div(ac, 4, 'HALF_UP') : null;
  const spiDec = pv.gt(0) ? ev.div(pv, 4, 'HALF_UP') : null;
  const eacDec = cpiDec && cpiDec.gt(0) ? bac.div(cpiDec, dec, 'HALF_UP') : null;

  const planRev = ErpDecimal.from(params.plannedRevenueLc || '0', dec);
  const invRev = ErpDecimal.from(params.invoicedRevenueLc || '0', dec);
  const grossProfit = invRev.sub(ac).round(dec, 'HALF_UP');
  const grossMargin = invRev.gt(0)
    ? grossProfit.mul(100, 6, 'HALF_UP').div(invRev, 2, 'HALF_UP')
    : null;

  return {
    bacLc: bac.toFixed(dec),
    acLc: ac.toFixed(dec),
    pvLc: pv.round(dec, 'HALF_UP').toFixed(dec),
    evLc: ev.toFixed(dec),
    cvLc: cv.toFixed(dec),
    svLc: sv.toFixed(dec),
    cpi: cpiDec ? cpiDec.toFixed(4) : null,
    spi: spiDec ? spiDec.toFixed(4) : null,
    eacLc: eacDec ? eacDec.toFixed(dec) : null,
    plannedRevenueLc: planRev.toFixed(dec),
    invoicedRevenueLc: invRev.toFixed(dec),
    grossProfitLc: grossProfit.toFixed(dec),
    grossMarginPct: grossMargin ? grossMargin.toFixed(2) : null,
  };
}
