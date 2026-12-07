import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export class Mod06ApiError extends Error {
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
    this.name = 'Mod06ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export type LandedCostAllocMethod =
  | 'CASH_VALUE_BEFORE_CUSTOMS'
  | 'CASH_VALUE_AFTER_CUSTOMS'
  | 'QUANTITY'
  | 'WEIGHT'
  | 'VOLUME'
  | 'EQUAL';

export type PurchasingDocStatus = 'OPEN' | 'CLOSED' | 'CANCELLED';

export interface GrpoVarianceInput {
  quantity: string;
  grpoUnitPriceFc: string;
  grpoRate: string;
  grpoLineTotalLc?: string;
  invoiceUnitPriceFc: string;
  invoiceRate: string;
  invoiceLineTotalLc?: string;
  qtyStillInStock: string;
  currentStockValueLc: string;
  decimals?: number;
}

export interface GrpoVarianceResult {
  grpoTotalLc: string;
  invoiceTotalLc: string;
  allocClearLc: string;
  totalDiffLc: string;
  fxDiffLc: string;
  priceDiffLc: string;
  invPortionLc: string;
  cogsPortionLc: string;
}

/**
 * Calcula y desglosa las diferencias de Precio y Tipo de Cambio entre GRPO (20)
 * y Factura de Proveedores (18) con prorrateo exacto entre Inventario remanente y Varianza/COGS.
 */
export function computeGrpoToInvoiceVariance(
  input: GrpoVarianceInput
): GrpoVarianceResult {
  const dec = input.decimals ?? 0;
  const qty = ErpDecimal.from(input.quantity, 6);
  const p1 = ErpDecimal.from(input.grpoUnitPriceFc, 6);
  const r1 = ErpDecimal.from(input.grpoRate, 8);
  const p2 = ErpDecimal.from(input.invoiceUnitPriceFc, 6);
  const r2 = ErpDecimal.from(input.invoiceRate, 8);

  const grpoTotalLc = input.grpoLineTotalLc
    ? ErpDecimal.from(input.grpoLineTotalLc, dec)
    : qty.mul(p1, 8, 'HALF_UP').mul(r1, dec, 'HALF_UP');

  const invoiceTotalLc = input.invoiceLineTotalLc
    ? ErpDecimal.from(input.invoiceLineTotalLc, dec)
    : qty.mul(p2, 8, 'HALF_UP').mul(r2, dec, 'HALF_UP');

  const allocClearLc = grpoTotalLc;
  const totalDiffLc = invoiceTotalLc.sub(grpoTotalLc);
  const fxDiffLc = qty
    .mul(p1, 8, 'HALF_UP')
    .mul(r2.sub(r1), dec, 'HALF_UP');
  const priceDiffLc = totalDiffLc.sub(fxDiffLc);

  let invPortionLc = ErpDecimal.zero(dec);
  const qtyStock = ErpDecimal.from(input.qtyStillInStock, 6);
  if (qty.gt(0) && qtyStock.gt(0) && !priceDiffLc.isZero()) {
    const effStock = qtyStock.gt(qty) ? qty : qtyStock;
    invPortionLc = priceDiffLc
      .mul(effStock, 8, 'HALF_UP')
      .div(qty, dec, 'HALF_UP');

    // Guardia Edge Case #3: nunca volver negativo el valor del inventario
    if (invPortionLc.lt(0)) {
      const stockVal = ErpDecimal.from(input.currentStockValueLc, dec);
      if (stockVal.add(invPortionLc).lt(0)) {
        invPortionLc = stockVal.gt(0) ? stockVal.negate() : ErpDecimal.zero(dec);
      }
    }
  }

  const cogsPortionLc = priceDiffLc.sub(invPortionLc);

  return {
    grpoTotalLc: grpoTotalLc.toFixed(dec),
    invoiceTotalLc: invoiceTotalLc.toFixed(dec),
    allocClearLc: allocClearLc.toFixed(dec),
    totalDiffLc: totalDiffLc.toFixed(dec),
    fxDiffLc: fxDiffLc.toFixed(dec),
    priceDiffLc: priceDiffLc.toFixed(dec),
    invPortionLc: invPortionLc.toFixed(dec),
    cogsPortionLc: cogsPortionLc.toFixed(dec),
  };
}

export interface LandedCostCalcLineInput {
  lineKey: string;
  lineQty: string;
  qtyStillInStock: string;
  fobValueLc: string;
  customsRatePct: string;
  weightTotal: string;
  volumeTotal: string;
  currentStockValueLc?: string;
}

export interface LandedCostCalcChargeInput {
  lcTypeCode: string;
  allocMethod: LandedCostAllocMethod;
  includeForCustoms: boolean;
  amountLc: string;
}

export interface LandedCostCalcLineResult {
  lineKey: string;
  fobValueLc: string;
  allocBeforeCustomsLc: string;
  cifValueLc: string;
  customsDutyLc: string;
  allocAfterCustomsLc: string;
  totalLandedAddedLc: string;
  addedToInventoryLc: string;
  addedToVarianceLc: string;
}

export interface LandedCostCalcResult {
  totalFobLc: string;
  totalBeforeCustomsLc: string;
  projectedCustomsLc: string;
  actualCustomsLc: string;
  totalAfterCustomsLc: string;
  totalAddedToInventoryLc: string;
  totalAddedToVarianceLc: string;
  lines: LandedCostCalcLineResult[];
}

function distributeAmountByWeights(
  totalLc: ErpDecimal,
  weights: ErpDecimal[],
  dec: number
): ErpDecimal[] {
  const n = weights.length;
  if (n === 0) return [];
  if (totalLc.isZero()) return weights.map(() => ErpDecimal.zero(dec));

  let sumW = ErpDecimal.zero(6);
  let maxIdx = 0;
  for (let i = 0; i < n; i++) {
    const w = weights[i].gt(0) ? weights[i] : ErpDecimal.zero(6);
    sumW = sumW.add(w);
    if (w.gt(weights[maxIdx])) maxIdx = i;
  }

  const effWeights =
    sumW.gt(0) ? weights.map((w) => (w.gt(0) ? w : ErpDecimal.zero(6))) : weights.map(() => ErpDecimal.from(1, 6));
  const effSum = sumW.gt(0) ? sumW : ErpDecimal.from(n, 6);

  const allocs: ErpDecimal[] = [];
  let running = ErpDecimal.zero(dec);
  for (let i = 0; i < n; i++) {
    const share = totalLc.mul(effWeights[i], 8, 'HALF_UP').div(effSum, dec, 'HALF_UP');
    allocs.push(share);
    running = running.add(share);
  }
  const residual = totalLc.sub(running);
  if (!residual.isZero()) {
    allocs[maxIdx] = allocs[maxIdx].add(residual);
  }
  return allocs;
}

/**
 * Motor exacto de Precios de Entrega (Landed Costs ObjType 69) en 5 fases:
 * 1. FOB Base -> 2. Gastos Grupo A (Pre-Aduana) -> 3. Base CIF & Arancel Aduanero ->
 * 4. Gastos Grupo B (Post-Aduana) -> 5. Prorrateo Inventario Remanente vs Varianza (Edge Case #1).
 */
export function computeLandedCostsAllocation(input: {
  lines: LandedCostCalcLineInput[];
  charges: LandedCostCalcChargeInput[];
  actualCustomsLc?: string | null;
  decimals?: number;
}): LandedCostCalcResult {
  const dec = input.decimals ?? 0;
  const n = input.lines.length;
  if (n === 0) {
    throw new Mod06ApiError(400, 'PUR_LC_EMPTY_LINES', 'Landed Costs requiere al menos una línea de artículo.');
  }

  const fobs = input.lines.map((l) => ErpDecimal.from(l.fobValueLc, dec));
  const qtys = input.lines.map((l) => ErpDecimal.from(l.lineQty, 6));
  const inStockQtys = input.lines.map((l) => ErpDecimal.from(l.qtyStillInStock, 6));
  const weights = input.lines.map((l) => ErpDecimal.from(l.weightTotal || '1', 6));
  const volumes = input.lines.map((l) => ErpDecimal.from(l.volumeTotal || '1', 6));
  const customsRates = input.lines.map((l) => ErpDecimal.from(l.customsRatePct || '0', 6));

  const pickWeights = (method: LandedCostAllocMethod, afterBasis: ErpDecimal[]): ErpDecimal[] => {
    switch (method) {
      case 'CASH_VALUE_BEFORE_CUSTOMS':
        return fobs;
      case 'CASH_VALUE_AFTER_CUSTOMS':
        return afterBasis;
      case 'QUANTITY':
        return qtys;
      case 'WEIGHT':
        return weights;
      case 'VOLUME':
        return volumes;
      case 'EQUAL':
      default:
        return input.lines.map(() => ErpDecimal.from(1, 6));
    }
  };

  // Fase 2: Gastos Grupo A (Include for Customs = TRUE)
  const beforeCustomsPerLine = input.lines.map(() => ErpDecimal.zero(dec));
  let totalBeforeCustomsLc = ErpDecimal.zero(dec);
  for (const ch of input.charges.filter((c) => c.includeForCustoms)) {
    const amt = ErpDecimal.from(ch.amountLc, dec);
    totalBeforeCustomsLc = totalBeforeCustomsLc.add(amt);
    const shares = distributeAmountByWeights(amt, pickWeights(ch.allocMethod, fobs), dec);
    for (let i = 0; i < n; i++) {
      beforeCustomsPerLine[i] = beforeCustomsPerLine[i].add(shares[i]);
    }
  }

  // Fase 3: Base CIF + Arancel Aduanero Proyectado vs Real
  const cifs = fobs.map((f, i) => f.add(beforeCustomsPerLine[i]));
  const projectedDuties = cifs.map((cif, i) =>
    cif.mul(customsRates[i], 8, 'HALF_UP').div(100, dec, 'HALF_UP')
  );
  let projectedCustomsLc = ErpDecimal.zero(dec);
  for (const d of projectedDuties) projectedCustomsLc = projectedCustomsLc.add(d);

  const actualCustomsTotal =
    input.actualCustomsLc !== undefined &&
    input.actualCustomsLc !== null &&
    String(input.actualCustomsLc).trim() !== ''
      ? ErpDecimal.from(input.actualCustomsLc, dec)
      : projectedCustomsLc;

  const actualDuties =
    input.actualCustomsLc !== undefined &&
    input.actualCustomsLc !== null &&
    String(input.actualCustomsLc).trim() !== ''
      ? distributeAmountByWeights(
          actualCustomsTotal,
          projectedCustomsLc.gt(0) ? projectedDuties : cifs,
          dec
        )
      : projectedDuties;

  // Fase 4: Gastos Grupo B (Include for Customs = FALSE)
  const afterCustomsBasis = cifs.map((cif, i) => cif.add(actualDuties[i]));
  const afterCustomsPerLine = input.lines.map(() => ErpDecimal.zero(dec));
  let totalAfterCustomsLc = ErpDecimal.zero(dec);
  for (const ch of input.charges.filter((c) => !c.includeForCustoms)) {
    const amt = ErpDecimal.from(ch.amountLc, dec);
    totalAfterCustomsLc = totalAfterCustomsLc.add(amt);
    const shares = distributeAmountByWeights(amt, pickWeights(ch.allocMethod, afterCustomsBasis), dec);
    for (let i = 0; i < n; i++) {
      afterCustomsPerLine[i] = afterCustomsPerLine[i].add(shares[i]);
    }
  }

  // Fase 5: División Stock Remanente vs Varianza (Edge Case #1)
  let totalFobLc = ErpDecimal.zero(dec);
  let totalAddedToInventoryLc = ErpDecimal.zero(dec);
  let totalAddedToVarianceLc = ErpDecimal.zero(dec);
  const outLines: LandedCostCalcLineResult[] = [];

  for (let i = 0; i < n; i++) {
    totalFobLc = totalFobLc.add(fobs[i]);
    const totalLineAdded = beforeCustomsPerLine[i]
      .add(actualDuties[i])
      .add(afterCustomsPerLine[i]);

    const q = qtys[i];
    const qStock = inStockQtys[i];
    let toInv = ErpDecimal.zero(dec);
    if (q.gt(0) && qStock.gt(0) && !totalLineAdded.isZero()) {
      const eff = qStock.gt(q) ? q : qStock;
      toInv = totalLineAdded.mul(eff, 8, 'HALF_UP').div(q, dec, 'HALF_UP');
    }
    const toVar = totalLineAdded.sub(toInv);
    totalAddedToInventoryLc = totalAddedToInventoryLc.add(toInv);
    totalAddedToVarianceLc = totalAddedToVarianceLc.add(toVar);

    outLines.push({
      lineKey: input.lines[i].lineKey,
      fobValueLc: fobs[i].toFixed(dec),
      allocBeforeCustomsLc: beforeCustomsPerLine[i].toFixed(dec),
      cifValueLc: cifs[i].toFixed(dec),
      customsDutyLc: actualDuties[i].toFixed(dec),
      allocAfterCustomsLc: afterCustomsPerLine[i].toFixed(dec),
      totalLandedAddedLc: totalLineAdded.toFixed(dec),
      addedToInventoryLc: toInv.toFixed(dec),
      addedToVarianceLc: toVar.toFixed(dec),
    });
  }

  return {
    totalFobLc: totalFobLc.toFixed(dec),
    totalBeforeCustomsLc: totalBeforeCustomsLc.toFixed(dec),
    projectedCustomsLc: projectedCustomsLc.toFixed(dec),
    actualCustomsLc: actualCustomsTotal.toFixed(dec),
    totalAfterCustomsLc: totalAfterCustomsLc.toFixed(dec),
    totalAddedToInventoryLc: totalAddedToInventoryLc.toFixed(dec),
    totalAddedToVarianceLc: totalAddedToVarianceLc.toFixed(dec),
    lines: outLines,
  };
}

export interface RfqComparisonQuoteRow {
  quotationDocEntry: number;
  quotationDocNum: number;
  lineNum: number;
  bpId: number;
  bpCode: string;
  bpName: string;
  currencyCode: string;
  exchangeRate: string;
  itemId: number | null;
  itemCode: string | null;
  description: string;
  requestedQty: string;
  quotedQty: string;
  quotedUnitPriceFc: string;
  unitPriceLc: string;
  leadTimeDays: number;
  docStatus: string;
}

export interface RfqComparisonItemMatrix {
  itemKey: string;
  itemCode: string | null;
  description: string;
  requestedQty: string;
  recommendedDocEntry: number | null;
  recommendedLineNum: number | null;
  offers: Array<
    RfqComparisonQuoteRow & {
      score: number;
      isBestPrice: boolean;
      isFastestLeadTime: boolean;
      isRecommended: boolean;
    }
  >;
}

/**
 * Matriz comparativa RFQ con normalización a Moneda Local y puntaje ponderado.
 */
export function computeRfqComparisonMatrix(
  rows: RfqComparisonQuoteRow[],
  weights: { priceWeight?: number; leadTimeWeight?: number; qtyWeight?: number } = {}
): RfqComparisonItemMatrix[] {
  const pw = weights.priceWeight ?? 0.6;
  const lw = weights.leadTimeWeight ?? 0.25;
  const qw = weights.qtyWeight ?? 0.15;

  const grouped = new Map<string, RfqComparisonQuoteRow[]>();
  for (const row of rows) {
    const key = row.itemCode?.trim() || row.description.trim();
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }

  const out: RfqComparisonItemMatrix[] = [];
  for (const [key, list] of Array.from(grouped.entries())) {
    const validPrices = list
      .map((r) => Number(r.unitPriceLc))
      .filter((p) => Number.isFinite(p) && p > 0);
    const minPrice = validPrices.length ? Math.min(...validPrices) : 0;
    const minLead = Math.min(...list.map((r) => Math.max(0, r.leadTimeDays)));

    const scored = list.map((r) => {
      const price = Number(r.unitPriceLc);
      const reqQ = Number(r.requestedQty);
      const quotQ = Number(r.quotedQty);
      const priceScore =
        price > 0 && minPrice > 0 ? Math.min(1, minPrice / price) * 100 : 0;
      const leadScore =
        minLead === 0
          ? r.leadTimeDays === 0
            ? 100
            : Math.max(20, 100 - r.leadTimeDays * 5)
          : Math.min(1, minLead / Math.max(1, r.leadTimeDays)) * 100;
      const qtyScore =
        reqQ > 0 ? Math.min(1, Math.max(0, quotQ) / reqQ) * 100 : 100;
      const totalScore = Number((priceScore * pw + leadScore * lw + qtyScore * qw).toFixed(2));
      return {
        ...r,
        score: totalScore,
        isBestPrice: minPrice > 0 && price === minPrice,
        isFastestLeadTime: r.leadTimeDays === minLead,
        isRecommended: false,
      };
    });

    scored.sort((a, b) => b.score - a.score || Number(a.unitPriceLc) - Number(b.unitPriceLc));
    if (scored.length > 0 && Number(scored[0].unitPriceLc) > 0) {
      scored[0].isRecommended = true;
    }

    out.push({
      itemKey: key,
      itemCode: list[0]?.itemCode ?? null,
      description: list[0]?.description ?? key,
      requestedQty: list[0]?.requestedQty ?? '0',
      recommendedDocEntry: scored[0]?.isRecommended ? scored[0].quotationDocEntry : null,
      recommendedLineNum: scored[0]?.isRecommended ? scored[0].lineNum : null,
      offers: scored,
    });
  }

  return out;
}

export interface PyAutofacturaCreateInput {
  sellerName: string;
  sellerCi: string;
  sellerDocType?: 'CI' | 'RUC';
  sellerAddress?: string;
  regime: 'PEQUENO_PRODUCTOR_3' | 'REGIMEN_GENERAL_4_5';
  postingDate?: string;
  voucherNumber?: string | null;
  ownTimbradoNumber?: string | null;
  timbradoId?: number | null;
  establishmentCode?: string;
  emissionPointCode?: string;
  remarks?: string | null;
  lines: Array<{
    itemId?: number | null;
    itemCode?: string | null;
    description: string;
    quantity: string | number;
    unitPricePyg: string | number;
    expenseAccountCode?: string | null;
  }>;
}

export interface PyCustomsImportClearanceInput {
  bpId?: number | null;
  bpCode?: string | null;
  brokerBpCode?: string | null;
  sofiaDispatchNumber: string;
  customsOffice?: string;
  postingDate?: string;
  customsExchangeRatePyg: string | number;
  fobUsd: string | number;
  freightUsd: string | number;
  insuranceUsd: string | number;
  tariffRatePct: string | number;
  valuationFeePct?: string | number;
  consularFeeUsd?: string | number;
  indiRateOnConsularPct?: string | number;
  localBrokerAndPortPyg?: string | number;
  vatRatePct?: 10 | 5 | 0;
  applyIreAdvance?: boolean;
  simulate?: boolean;
  remarks?: string | null;
  baseLines: Array<{
    baseObjType?: number;
    baseDocEntry: number;
    baseLineNum: number;
    customsRatePct?: string | number;
    weightTotal?: string | number;
    volumeTotal?: string | number;
  }>;
}
