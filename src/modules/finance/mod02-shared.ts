import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export const FIN_DRAWERS = [
  { code: 'ASSETS', label: '1. Activo', accountType: 'OTHER' as const },
  { code: 'LIABILITIES', label: '2. Pasivo', accountType: 'OTHER' as const },
  { code: 'EQUITY', label: '3. Patrimonio Neto', accountType: 'OTHER' as const },
  { code: 'REVENUES', label: '4. Ingresos', accountType: 'REVENUE' as const },
  { code: 'COST_OF_SALES', label: '5. Costo de Ventas', accountType: 'EXPENSE' as const },
  { code: 'EXPENSES', label: '6. Gastos Operativos', accountType: 'EXPENSE' as const },
  { code: 'FINANCING', label: '7. Finanzas', accountType: 'EXPENSE' as const },
  { code: 'OTHER_REV_EXP', label: '8. Otros Ingresos y Gastos', accountType: 'OTHER' as const },
] as const;

export type DrawerCode = (typeof FIN_DRAWERS)[number]['code'];
export type CoaAccountType = 'REVENUE' | 'EXPENSE' | 'OTHER';
export type ControlBpType = 'CUSTOMER' | 'VENDOR' | 'BOTH' | null;
export type IvaAffectationDefault = 'IVA_10' | 'IVA_5' | 'EXENTO' | 'NO_DEDUCIBLE' | 'NA';
export type BudgetDeviationAction = 'BLOCK' | 'WARN' | 'IGNORE';
export type DepMethod =
  | 'NO_DEPRECIATION'
  | 'STRAIGHT_LINE'
  | 'STRAIGHT_LINE_PERIOD_CONTROL'
  | 'DECLINING_BALANCE'
  | 'MULTILEVEL'
  | 'IMMEDIATE_WRITE_OFF'
  | 'SPECIAL_DEPRECIATION'
  | 'MANUAL_DEPRECIATION'
  | 'UNITS_OF_PRODUCTION';

export type AcquisitionConvention =
  | 'PRORATA_TEMPORIS'
  | 'FIRST_DAY_OF_CURRENT_PERIOD'
  | 'FIRST_DAY_OF_NEXT_PERIOD'
  | 'HALF_YEAR'
  | 'FULL_YEAR';

export class Mod02ApiError extends Error {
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
    this.name = 'Mod02ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface Mod02AccountDto {
  accountId: number;
  companyId: number;
  accountCode: string;
  formatCode: string;
  externalCode: string | null;
  name: string;
  drawerCode: DrawerCode;
  accountType: CoaAccountType;
  parentAccountId: number | null;
  levelNum: number;
  sortOrder: number;
  isPostable: boolean;
  currencyCode: string;
  isControlAccount: boolean;
  controlBpType: ControlBpType;
  isCashAccount: boolean;
  isCashFlowRelevant: boolean;
  isRevalCurrency: boolean;
  isBudgetRelevant: boolean;
  isConfidential: boolean;
  allowManualPosting: boolean;
  isFixedAssetAccount: boolean;
  rg49RubroCode: string | null;
  dnit948Code: string | null;
  isIreDeductible: boolean;
  ivaAffectationDefault: IvaAffectationDefault;
  isCurrentSection: boolean;
  defaultDim1Code: string | null;
  defaultDim2Code: string | null;
  defaultDim3Code: string | null;
  defaultDim4Code: string | null;
  defaultDim5Code: string | null;
  mandatoryDims: number[];
  isActive: boolean;
  activeFrom: string | null;
  activeTo: string | null;
  isFrozen: boolean;
  frozenFrom: string | null;
  frozenTo: string | null;
  branchId: number | null;
  balanceLc: string;
  balanceSc: string;
  balanceFc: string;
  confidentialMasked?: boolean;
  rolledUpBalanceLc?: string;
}

export interface JournalEntryLineInput {
  accountCode: string;
  bpId?: number | null;
  bpCode?: string | null;
  debitLC?: string;
  creditLC?: string;
  debitSC?: string;
  creditSC?: string;
  debitFC?: string;
  creditFC?: string;
  fcCurrency?: string | null;
  taxCode?: string | null;
  dim1Code?: string | null;
  dim2Code?: string | null;
  dim3Code?: string | null;
  dim4Code?: string | null;
  dim5Code?: string | null;
  projectCode?: string | null;
  branchId?: number | null;
  dueDate?: string | null;
  lineMemo?: string | null;
}

export interface CreateJournalEntryInput {
  seriesId?: number | null;
  transType?: number;
  postingDate: string;
  dueDate?: string;
  taxDate?: string;
  memo?: string;
  ref1?: string | null;
  ref2?: string | null;
  ref3?: string | null;
  projectCode?: string | null;
  branchId?: number | null;
  autoTax?: boolean;
  autoStorno?: boolean;
  stornoDate?: string | null;
  isAdjustingPeriod?: boolean;
  confirmBudgetOverride?: boolean;
  lines: JournalEntryLineInput[];
}

export interface FixedAssetSchedulePeriodRow {
  monthIndex: number;
  fiscalYear: number;
  depreciationAmountLc: string;
  accumulatedDepLc: string;
  netBookValueLc: string;
  methodUsed: 'DECLINING_BALANCE' | 'STRAIGHT_LINE' | 'IMMEDIATE_WRITE_OFF' | 'NO_DEPRECIATION';
}

/**
 * Simula la tabla completa de depreciación NIC 16 con precisión ErpDecimal (sin IEEE-754).
 * Soporta DECLINING_BALANCE con cambio automático a STRAIGHT_LINE y convergencia exacta al valor residual.
 */
export function simulateFixedAssetSchedule(params: {
  apcLc: string;
  salvageValueLc?: string;
  usefulLifeMonths: number;
  method: DepMethod;
  decliningFactor?: string;
  decliningPct?: string | null;
  switchToStraightLine?: boolean;
  startYear?: number;
  decimals?: number;
}): FixedAssetSchedulePeriodRow[] {
  const decimals = params.decimals ?? 2;
  const apc = ErpDecimal.from(params.apcLc, 4);
  const salvage = ErpDecimal.from(params.salvageValueLc ?? '0', 4);
  const lifeMonths = params.usefulLifeMonths;
  const startYear = params.startYear ?? 2026;
  const switchToSl = params.switchToStraightLine ?? true;

  if (lifeMonths <= 0 || apc.lte(salvage)) {
    return [];
  }

  const rows: FixedAssetSchedulePeriodRow[] = [];
  let accumDep = ErpDecimal.zero(4);
  let nbv = apc;

  if (params.method === 'NO_DEPRECIATION') {
    for (let m = 1; m <= lifeMonths; m++) {
      rows.push({
        monthIndex: m,
        fiscalYear: startYear + Math.floor((m - 1) / 12),
        depreciationAmountLc: ErpDecimal.zero(decimals).toFixed(decimals),
        accumulatedDepLc: accumDep.toFixed(decimals),
        netBookValueLc: nbv.toFixed(decimals),
        methodUsed: 'NO_DEPRECIATION',
      });
    }
    return rows;
  }

  if (params.method === 'IMMEDIATE_WRITE_OFF') {
    const dep = apc.sub(salvage).round(decimals, 'HALF_UP');
    accumDep = dep;
    nbv = apc.sub(dep);
    rows.push({
      monthIndex: 1,
      fiscalYear: startYear,
      depreciationAmountLc: dep.toFixed(decimals),
      accumulatedDepLc: accumDep.toFixed(decimals),
      netBookValueLc: nbv.toFixed(decimals),
      methodUsed: 'IMMEDIATE_WRITE_OFF',
    });
    return rows;
  }

  const factor = ErpDecimal.from(params.decliningFactor ?? '2', 8);
  const lifeYears = ErpDecimal.from(lifeMonths, 8).div(12, 8, 'HALF_UP');
  const annualDeclRate =
    params.decliningPct && ErpDecimal.from(params.decliningPct, 8).gt(0)
      ? ErpDecimal.from(params.decliningPct, 8).div(100, 8, 'HALF_UP')
      : ErpDecimal.from(1, 8).div(lifeYears, 8, 'HALF_UP').mul(factor, 8, 'HALF_UP');

  let monthIdx = 1;
  while (monthIdx <= lifeMonths) {
    const yearIdx = Math.floor((monthIdx - 1) / 12);
    const fiscalYear = startYear + yearIdx;
    const monthsRemaining = lifeMonths - monthIdx + 1;
    const monthsThisYear = Math.min(12, monthsRemaining);

    const nbvStartYear = nbv;
    const remDepreciable = nbvStartYear.sub(salvage);

    let targetAnnual = ErpDecimal.zero(4);
    let activeMethod: 'DECLINING_BALANCE' | 'STRAIGHT_LINE' = 'STRAIGHT_LINE';

    if (params.method === 'DECLINING_BALANCE') {
      const decliningAnnual = nbvStartYear.mul(annualDeclRate, 4, 'HALF_UP');
      const slAnnual = remDepreciable
        .mul(12, 8, 'HALF_UP')
        .div(monthsRemaining, 4, 'HALF_UP');

      if (switchToSl && slAnnual.gte(decliningAnnual)) {
        targetAnnual = slAnnual;
        activeMethod = 'STRAIGHT_LINE';
      } else {
        targetAnnual = decliningAnnual;
        activeMethod = 'DECLINING_BALANCE';
      }
    } else {
      targetAnnual = remDepreciable
        .mul(12, 8, 'HALF_UP')
        .div(monthsRemaining, 4, 'HALF_UP');
      activeMethod = 'STRAIGHT_LINE';
    }

    if (targetAnnual.gt(remDepreciable)) {
      targetAnnual = remDepreciable;
    }

    let yearAccum = ErpDecimal.zero(4);
    for (let mInY = 1; mInY <= monthsThisYear; mInY++) {
      const isFinalAssetMonth = monthIdx === lifeMonths;
      let depMonth: ErpDecimal;

      if (isFinalAssetMonth) {
        depMonth = nbv.sub(salvage).round(decimals, 'HALF_UP');
      } else {
        const expectedCumYear = targetAnnual
          .mul(mInY, 8, 'HALF_UP')
          .div(12, decimals, 'HALF_UP');
        depMonth = expectedCumYear.sub(yearAccum).round(decimals, 'HALF_UP');
      }

      if (depMonth.lt(0)) depMonth = ErpDecimal.zero(decimals);
      const maxAllowable = nbv.sub(salvage).round(decimals, 'HALF_UP');
      if (depMonth.gt(maxAllowable)) depMonth = maxAllowable;

      yearAccum = yearAccum.add(depMonth);
      accumDep = accumDep.add(depMonth);
      nbv = nbv.sub(depMonth);

      rows.push({
        monthIndex: monthIdx,
        fiscalYear,
        depreciationAmountLc: depMonth.toFixed(decimals),
        accumulatedDepLc: accumDep.toFixed(decimals),
        netBookValueLc: nbv.toFixed(decimals),
        methodUsed: activeMethod,
      });

      monthIdx++;
    }
  }

  return rows;
}

/**
 * Distribuye un importe anual entre 12 meses según pesos garantizando suma exacta sin pérdida de centavos.
 */
export function distributeBudgetAnnualAmount(
  annualAmount: string,
  weights: string[],
  decimals = 2
): string[] {
  const normalized = weights.length === 12 ? weights : Array(12).fill('1');
  const total = ErpDecimal.from(annualAmount || '0', decimals);
  const weightDecimals = normalized.map((w) => ErpDecimal.from(w, 6));
  let sumWeight = ErpDecimal.zero(6);
  for (const w of weightDecimals) sumWeight = sumWeight.add(w);
  if (sumWeight.lte(0)) {
    throw new Mod02ApiError(400, 'FIN_VALIDATION_ERROR', 'La suma de pesos presupuestarios debe ser positiva.');
  }

  const out: string[] = [];
  let allocated = ErpDecimal.zero(decimals);
  for (let i = 0; i < 12; i++) {
    if (i === 11) {
      out.push(total.sub(allocated).round(decimals, 'HALF_UP').toFixed(decimals));
    } else {
      const share = total
        .mul(weightDecimals[i], 8, 'HALF_UP')
        .div(sumWeight, decimals, 'HALF_UP');
      allocated = allocated.add(share);
      out.push(share.toFixed(decimals));
    }
  }
  return out;
}
