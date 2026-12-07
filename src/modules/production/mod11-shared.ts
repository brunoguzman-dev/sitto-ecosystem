import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export class Mod11ApiError extends Error {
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
    this.name = 'Mod11ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export type BomType = 'PRODUCTION' | 'SALES' | 'ASSEMBLY' | 'TEMPLATE';
export type BomLineType = 'ITEM' | 'RESOURCE' | 'ROUTE_STAGE' | 'TEXT';
export type ProdOrderType = 'STANDARD' | 'SPECIAL' | 'DISASSEMBLY';
export type ProdOrderStatus = 'PLANNED' | 'RELEASED' | 'CLOSED' | 'CANCELLED';
export type ProdIssueMethod = 'MANUAL' | 'BACKFLUSH';
export type RouteCalcMethod =
  | 'ON_START_DATE'
  | 'ON_END_DATE'
  | 'START_DATE_FORWARD'
  | 'END_DATE_BACKWARD'
  | 'MANUAL';

export type ProdReportType =
  | 'open-orders'
  | 'variance-analysis'
  | 'component-shortage'
  | 'bom-explosion'
  | 'batch-genealogy';

export function computePlannedComponentQty(input: {
  baseQty: string | number;
  orderPlannedQty: string | number;
  scrapPct?: string | number;
  additionalQty?: string | number;
}): string {
  const base = ErpDecimal.from(input.baseQty, 6);
  const ord = ErpDecimal.from(input.orderPlannedQty, 6);
  if (base.lt(0)) {
    return base.mul(ord, 6, 'HALF_UP').toFixed(6);
  }
  const scrap = ErpDecimal.from(input.scrapPct ?? 0, 6);
  const add = ErpDecimal.from(input.additionalQty ?? 0, 6);
  const factor = ErpDecimal.from(1, 6).add(scrap.div(ErpDecimal.from(100, 6), 8, 'HALF_UP'));
  const variable = base.mul(ord, 8, 'HALF_UP').mul(factor, 6, 'HALF_UP');
  return variable.add(add).toFixed(6);
}

export function computeBackflushQtyForReceipt(input: {
  baseQty: string | number;
  scrapPct?: string | number;
  additionalQty?: string | number;
  qtyReceivedNow: string | number;
  prevCompletedPlusRejected: string | number;
}): string {
  const base = ErpDecimal.from(input.baseQty, 6);
  const scrap = ErpDecimal.from(input.scrapPct ?? 0, 6);
  const add = ErpDecimal.from(input.additionalQty ?? 0, 6);
  const rcv = ErpDecimal.from(input.qtyReceivedNow, 6);
  const prev = ErpDecimal.from(input.prevCompletedPlusRejected, 6);
  const factor = ErpDecimal.from(1, 6).add(scrap.div(ErpDecimal.from(100, 6), 8, 'HALF_UP'));
  const varQty = base.mul(rcv, 8, 'HALF_UP').mul(factor, 6, 'HALF_UP');
  const fixedPart = prev.lte(0) ? add : ErpDecimal.zero(6);
  return varQty.add(fixedPart).toFixed(6);
}

export function computeWipVarianceSplit(input: {
  wipBalanceLc: string | number;
  valuationMethod: string;
  completedQty: string | number;
  qtyStillInStock: string | number;
  decimals?: number;
}): {
  inventoryRevalLc: string;
  varianceExpenseLc: string;
} {
  const dec = input.decimals ?? 0;
  const wip = ErpDecimal.from(input.wipBalanceLc, dec);
  if (wip.isZero()) {
    return {
      inventoryRevalLc: ErpDecimal.zero(dec).toFixed(dec),
      varianceExpenseLc: ErpDecimal.zero(dec).toFixed(dec),
    };
  }
  const comp = ErpDecimal.from(input.completedQty, 6);
  const stock = ErpDecimal.from(input.qtyStillInStock, 6);
  const method = input.valuationMethod.trim().toUpperCase();

  if (method === 'STANDARD' || comp.lte(0) || stock.lte(0)) {
    return {
      inventoryRevalLc: ErpDecimal.zero(dec).toFixed(dec),
      varianceExpenseLc: wip.toFixed(dec),
    };
  }

  const effInStock = stock.lt(comp) ? stock : comp;
  const ratio = effInStock.div(comp, 8, 'HALF_UP');
  const invReval = wip.mul(ratio, dec, 'HALF_UP');
  const varExp = wip.sub(invReval);
  return {
    inventoryRevalLc: invReval.toFixed(dec),
    varianceExpenseLc: varExp.toFixed(dec),
  };
}

export const MOD11_ORDER_STATUS_LABELS: Record<ProdOrderStatus, string> = {
  PLANNED: 'Planificado',
  RELEASED: 'Liberado',
  CLOSED: 'Cerrado',
  CANCELLED: 'Cancelado',
};

export const MOD11_BOM_TYPE_LABELS: Record<BomType, string> = {
  PRODUCTION: 'Producción',
  SALES: 'Ventas',
  ASSEMBLY: 'Montaje',
  TEMPLATE: 'Plantilla',
};
