import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import {
  getCompanyFinanceSettingsInTx,
  getMod02Pool,
  isoDate,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import {
  mirrorCommittedOrderedDeltaToMod09InTx,
  mirrorStockDeltaToMod09InTx,
  mirrorValueRevaluationToMod09InTx,
  resolveDefaultWarehouseCodeInTx,
  syncMod09CatalogToOperationalInTx,
} from '@/modules/inventory/mod09-operational-sync';
import { Mod06PurchasingPgService } from '@/modules/purchasing/mod06-postgres.service';
import { Mod10ResourcesPgService } from '@/modules/resources/mod10-postgres.service';
import { nextAtomicDocNumInTx } from '@/modules/shared/erp-doc-sequence';
import {
  computeBackflushQtyForReceipt,
  computePlannedComponentQty,
  computeWipVarianceSplit,
  Mod11ApiError,
  type BomLineType,
  type BomType,
  type ProdIssueMethod,
  type ProdOrderStatus,
  type ProdOrderType,
  type RouteCalcMethod,
} from './mod11-shared';

let mod11SchemaInitPromise: Promise<void> | null = null;

export interface Mod11BomLineInput {
  lineType: BomLineType;
  itemCode?: string | null;
  itemId?: number | null;
  resourceCode?: string | null;
  resourceId?: number | null;
  routeStageCode?: string | null;
  routeStageId?: number | null;
  description?: string | null;
  quantity?: string | number;
  additionalQty?: string | number;
  scrapPct?: string | number;
  uomCode?: string | null;
  warehouseCode?: string | null;
  issueMethod?: ProdIssueMethod;
  wipAccountCode?: string | null;
  unitPriceLc?: string | number;
  waitingDays?: number;
  dim1Code?: string | null;
  projectCode?: string | null;
}

export interface Mod11IssueLineInput {
  orderLineNum?: number;
  lineType?: 'ITEM' | 'RESOURCE' | 'PARENT_ITEM';
  itemCode?: string | null;
  resourceCode?: string | null;
  quantity: string | number;
  warehouseCode?: string | null;
  batchNumber?: string | null;
  binCode?: string | null;
}

export interface Mod11ReceiptByProductInput {
  lineNum?: number;
  itemCode?: string | null;
  quantity: string | number;
  unitCostLc?: string | number | null;
  warehouseCode?: string | null;
  batchNumber?: string | null;
  binCode?: string | null;
}

export class Mod11ProductionPgService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;
  private readonly purchasing: Mod06PurchasingPgService;
  private readonly resources: Mod10ResourcesPgService;

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
    this.finance = new Mod02FinancePgService(this.pool);
    this.purchasing = new Mod06PurchasingPgService(this.pool);
    this.resources = new Mod10ResourcesPgService(this.pool);
  }

  getPool(): Pool {
    return this.pool;
  }

  async ensureMod11SchemaInitialized(): Promise<void> {
    if (!mod11SchemaInitPromise) {
      mod11SchemaInitPromise = (async () => {
        const chk = await this.pool.query(
          `SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'demo_items'
             AND column_name = 'is_phantom_item'
           LIMIT 1`
        );
        const tblChk = await this.pool.query(
          `SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'prod_batch_serial_log'
           LIMIT 1`
        );
        if (chk.rows.length > 0 && tblChk.rows.length > 0) return;

        await this.purchasing.ensureMod06SchemaInitialized();
        await this.resources.ensureMod10SchemaInitialized();

        const ddl = readBootstrapSqlOrThrow(
          'prisma/erp_mod11_production.sql',
          'tablas Producción (Mod 11)'
        );
        await this.pool.query(ddl);
      })().catch((err) => {
        mod11SchemaInitPromise = null;
        throw err;
      });
    }
    await mod11SchemaInitPromise;
  }

  async ensureCompanyProductionBootstrapped(ctx: Mod02Context): Promise<void> {
    await this.ensureMod11SchemaInitialized();
    await this.resources.ensureCompanyResourcesBootstrapped(ctx);

    const needSeed = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const findParent = async (code: string) => {
        const r = await client.query(
          `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2 LIMIT 1`,
          [ctx.companyId, code]
        );
        return r.rows.length ? Number(r.rows[0].account_id) : null;
      };
      const pAssets = await findParent('1.0.00.000');
      const pCogs = await findParent('5.0.00.000');

      const accts: Array<{
        code: string;
        name: string;
        parentId: number | null;
        drawer: string;
        type: 'OTHER' | 'EXPENSE';
      }> = [
        { code: '1.1.04.001', name: 'Mercaderías / Inventario General', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER' },
        { code: '1.1.04.002', name: 'Inventario en Proceso (WIP Producción)', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER' },
        { code: '5.1.04.001', name: 'Varianzas de Producción y Desviación WIP', parentId: pCogs, drawer: 'COST_OF_SALES', type: 'EXPENSE' },
      ];

      for (const a of accts) {
        await client.query(
          `INSERT INTO fin_chart_of_accounts (
             company_id, account_code, format_code, name, parent_account_id,
             drawer_code, level_num, is_postable, account_type, currency_code
           ) VALUES ($1, $2::erp_code, $3::varchar, $4, $5, $6, 2, TRUE, $7, 'ALL')
           ON CONFLICT (company_id, account_code) DO UPDATE SET currency_code = 'ALL'`,
          [ctx.companyId, a.code, a.code, a.name, a.parentId, a.drawer, a.type]
        );
      }

      const stCnt = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM prod_route_stages WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (Number(stCnt.rows[0]?.cnt ?? 0) === 0) {
        const defaultStages: Array<[string, string, number]> = [
          ['CORTE', 'Corte y Mecanizado CNC', 0],
          ['ENSAMBLE', 'Ensamble e Integración Electromecánica', 1],
          ['PINTURA', 'Tratamiento Térmico y Pintura Epoxi', 1],
          ['CONTROL-CALIDAD', 'Pruebas Hidráulicas y Control de Calidad', 0],
        ];
        for (const [code, desc, waitDays] of defaultStages) {
          await client.query(
            `INSERT INTO prod_route_stages (company_id, code, description, default_waiting_days)
             VALUES ($1, $2, $3, $4) ON CONFLICT (company_id, code) DO NOTHING`,
            [ctx.companyId, code, desc, waitDays]
          );
        }
      }

      const compRes = await client.query(
        `SELECT company_code FROM adm_companies WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (String(compRes.rows[0]?.company_code ?? '') !== 'GRUPO-IND-SUR-PY') return false;
      const bomCnt = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM prod_bom_headers WHERE company_id = $1`,
        [ctx.companyId]
      );
      return Number(bomCnt.rows[0]?.cnt ?? 0) === 0;
    });

    if (needSeed) {
      await this.seedGrupoIndustrialSurProdDemo(ctx);
    }
  }

  private async seedGrupoIndustrialSurProdDemo(ctx: Mod02Context): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const items: Array<{ code: string; name: string; price: number; avg: number; qty: number }> = [
        { code: 'MP-CARCASA-01', name: 'Carcasa Fundición Hierro Gris Ø150', price: 2450000, avg: 1850000, qty: 40 },
        { code: 'MP-ROTOR-01', name: 'Eje e Impulsor Bronce Balanceado', price: 3200000, avg: 2300000, qty: 35 },
        { code: 'MP-MOTOR-15HP', name: 'Motor Trifásico IE3 15HP 380V', price: 4850000, avg: 3650000, qty: 25 },
      ];
      for (const it of items) {
        await client.query(
          `INSERT INTO demo_items (
             company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
             qty_on_hand, avg_cost_pyg, valuation_method, default_warehouse_code
           ) VALUES ($1, $2, $3, 'UN', $4, ROUND($7::NUMERIC / 7550.0, 2), $5, $6, 'MOVING_AVERAGE', 'ALM-PLANTA-01')
           ON CONFLICT (company_id, item_code) DO NOTHING`,
          [ctx.companyId, it.code, it.name, it.price, it.qty, it.avg, it.price]
        );
      }

      const ind001 = await client.query(
        `SELECT item_id FROM demo_items WHERE company_id = $1 AND item_code = 'IND-001' LIMIT 1`,
        [ctx.companyId]
      );
      if (ind001.rows.length === 0) {
        await client.query(
          `INSERT INTO demo_items (
             company_id, item_code, name, unit_measure, unit_price_pyg, unit_price_usd,
             qty_on_hand, avg_cost_pyg, valuation_method, default_warehouse_code
           ) VALUES ($1, 'IND-001', 'Bomba Centrífuga Industrial 15HP', 'UN', 12500000, 1655.63, 6, 8250000, 'MOVING_AVERAGE', 'ALM-PLANTA-01')
           ON CONFLICT (company_id, item_code) DO NOTHING`,
          [ctx.companyId]
        );
      }
    });

    await this.createOrUpdateBom(ctx, {
      parentItemCode: 'IND-001',
      bomType: 'PRODUCTION',
      baseQuantity: '1',
      defaultWarehouseCode: 'ALM-PLANTA-01',
      remarks: 'BOM estándar Bomba Centrífuga 15HP — Planta Villeta',
      lines: [
        { lineType: 'ROUTE_STAGE', routeStageCode: 'CORTE', waitingDays: 0 },
        { lineType: 'ITEM', itemCode: 'MP-CARCASA-01', quantity: '1', scrapPct: '0', issueMethod: 'BACKFLUSH' },
        { lineType: 'RESOURCE', resourceCode: 'MAQ-CNC-01', quantity: '2', issueMethod: 'BACKFLUSH' },
        { lineType: 'ROUTE_STAGE', routeStageCode: 'ENSAMBLE', waitingDays: 1 },
        { lineType: 'ITEM', itemCode: 'MP-ROTOR-01', quantity: '1', issueMethod: 'BACKFLUSH' },
        { lineType: 'ITEM', itemCode: 'MP-MOTOR-15HP', quantity: '1', issueMethod: 'BACKFLUSH' },
        { lineType: 'RESOURCE', resourceCode: 'MO-ENSAMBLE-01', quantity: '3', issueMethod: 'BACKFLUSH' },
      ],
    });

    await this.createOrder(ctx, {
      orderType: 'STANDARD',
      parentItemCode: 'IND-001',
      plannedQty: '4',
      warehouseCode: 'ALM-PLANTA-01',
      postingDate: '2026-11-20',
      startDate: '2026-11-23',
      dueDate: '2026-11-25',
      routeCalcMethod: 'ON_START_DATE',
      remarks: 'Lote de fabricación Q4 Bombas 15HP Planta Villeta',
      autoRelease: true,
    });
  }

  // --------------------------------------------------------------------------
  // Helpers Internos ACID: Items, Inventario Audit Log, Asientos Cuadrados LC/SC
  // --------------------------------------------------------------------------

  private async resolveItemInTx(
    client: PoolClient,
    companyId: number,
    ref: { itemId?: number | null; itemCode?: string | null },
    forUpdate = false
  ) {
    if (!ref.itemId && !ref.itemCode) {
      throw new Mod11ApiError(400, 'PROD_ITEM_REQUIRED', 'Debe especificar itemId o itemCode.');
    }
    const lock = forUpdate ? 'FOR UPDATE' : '';
    let r = ref.itemId
      ? await client.query(
          `SELECT * FROM demo_items WHERE company_id = $1 AND item_id = $2 LIMIT 1 ${lock}`,
          [companyId, ref.itemId]
        )
      : await client.query(
          `SELECT * FROM demo_items WHERE company_id = $1 AND item_code = $2 LIMIT 1 ${lock}`,
          [companyId, String(ref.itemCode).trim()]
        );
    if (!r.rows.length) {
      await syncMod09CatalogToOperationalInTx(client, companyId);
      r = ref.itemId
        ? await client.query(
            `SELECT * FROM demo_items WHERE company_id = $1 AND item_id = $2 LIMIT 1 ${lock}`,
            [companyId, ref.itemId]
          )
        : await client.query(
            `SELECT * FROM demo_items WHERE company_id = $1 AND item_code = $2 LIMIT 1 ${lock}`,
            [companyId, String(ref.itemCode).trim()]
          );
    }
    if (!r.rows.length) {
      throw new Mod11ApiError(
        404,
        'PROD_ITEM_NOT_FOUND',
        `Artículo '${ref.itemCode ?? ref.itemId}' no encontrado.`
      );
    }
    return r.rows[0];
  }

  private async resolveResourceInTx(
    client: PoolClient,
    companyId: number,
    ref: { resourceId?: number | null; resourceCode?: string | null }
  ) {
    if (!ref.resourceId && !ref.resourceCode) {
      throw new Mod11ApiError(400, 'PROD_RESOURCE_REQUIRED', 'Debe especificar resourceId o resourceCode.');
    }
    const r = ref.resourceId
      ? await client.query(
          `SELECT * FROM rsc_master WHERE company_id = $1 AND resource_id = $2 LIMIT 1`,
          [companyId, ref.resourceId]
        )
      : await client.query(
          `SELECT * FROM rsc_master WHERE company_id = $1 AND resource_code = $2 LIMIT 1`,
          [companyId, String(ref.resourceCode).trim()]
        );
    if (!r.rows.length) {
      throw new Mod11ApiError(
        404,
        'PROD_RESOURCE_NOT_FOUND',
        `Recurso '${ref.resourceCode ?? ref.resourceId}' no encontrado.`
      );
    }
    return r.rows[0];
  }

  private async postProdJeInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      postingDate: string;
      memo: string;
      sourceObjType: number;
      sourceDocEntry: number;
      lines: Array<{
        accountCode: string;
        debitLc: string;
        creditLc: string;
        lineMemo: string;
        dim1Code?: string | null;
        projectCode?: string | null;
      }>;
    }
  ): Promise<number | null> {
    const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
    const dec = settings.decimalsAmounts;

    const clean = input.lines
      .map((l) => ({
        ...l,
        d: ErpDecimal.from(l.debitLc || '0', dec),
        c: ErpDecimal.from(l.creditLc || '0', dec),
      }))
      .filter((l) => l.d.gt(0) || l.c.gt(0));
    if (clean.length === 0) return null;

    const rateRes = await client.query(
      `SELECT rate FROM adm_exchange_rates
       WHERE company_id = $1 AND currency_code = $2::erp_currency AND rate_date <= $3::DATE
       ORDER BY rate_date DESC LIMIT 1`,
      [ctx.companyId, settings.systemCurrency, input.postingDate]
    );
    const scRate = rateRes.rows.length
      ? ErpDecimal.from(String(rateRes.rows[0].rate), 8)
      : ErpDecimal.from(7550, 8);

    const toSc = (amt: ErpDecimal) => {
      if (amt.isZero()) return ErpDecimal.zero(2);
      if (settings.systemCurrency === settings.localCurrency) return amt.round(2, 'HALF_UP');
      return settings.exchangeRateDisplayMode === 'DIRECT'
        ? amt.div(scRate, 2, 'HALF_UP')
        : amt.mul(scRate, 2, 'HALF_UP');
    };

    const withSc = clean.map((l) => ({ ...l, dSc: toSc(l.d), cSc: toSc(l.c) }));
    let sumDSc = ErpDecimal.zero(2);
    let sumCSc = ErpDecimal.zero(2);
    for (const l of withSc) {
      sumDSc = sumDSc.add(l.dSc);
      sumCSc = sumCSc.add(l.cSc);
    }
    const diffSc = sumDSc.sub(sumCSc);
    if (!diffSc.isZero()) {
      const target =
        withSc.find((l) => (diffSc.gt(0) ? l.cSc.gt(0) : l.dSc.gt(0))) ?? withSc[withSc.length - 1];
      if (diffSc.gt(0)) target.cSc = target.cSc.add(diffSc);
      else target.dSc = target.dSc.add(diffSc.abs());
    }

    const je = await this.finance.postJournalEntryInTx(
      client,
      ctx,
      {
        transType: input.sourceObjType,
        postingDate: input.postingDate,
        dueDate: input.postingDate,
        taxDate: input.postingDate,
        memo: input.memo,
        lines: withSc.map((l) => ({
          accountCode: l.accountCode,
          debitLC: l.d.toFixed(dec),
          creditLC: l.c.toFixed(dec),
          debitSC: l.dSc.toFixed(2),
          creditSC: l.cSc.toFixed(2),
          lineMemo: l.lineMemo,
          dim1Code: l.dim1Code ?? null,
          projectCode: l.projectCode ?? null,
        })),
      },
      { bypassBudgetCheck: true, sourceObjType: input.sourceObjType, sourceDocEntry: input.sourceDocEntry }
    );
    return je.transId;
  }

  private async mutateItemInventoryInTx(
    client: PoolClient,
    input: {
      companyId: number;
      itemId: number;
      inQty?: string;
      outQty?: string;
      orderedDelta?: string;
      committedDelta?: string;
      valueDeltaLc: string;
      objType: number;
      docEntry: number;
      docNum: number;
      lineNum: number;
      sourceProdOrderId?: number | null;
      warehouseCode: string;
      batchNumber?: string | null;
      expirationDate?: string | null;
      jeId: number | null;
      postingDate: string;
      decimals: number;
      skipMod09Mirror?: boolean;
    }
  ): Promise<{ qtyAfter: string; avgCostAfter: string; transValueLc: string }> {
    const itRes = await client.query(
      `SELECT item_id, item_code, qty_on_hand, qty_ordered, qty_committed, avg_cost_pyg, valuation_method
       FROM demo_items WHERE company_id = $1 AND item_id = $2 FOR UPDATE`,
      [input.companyId, input.itemId]
    );
    if (!itRes.rows.length) {
      throw new Mod11ApiError(404, 'PROD_ITEM_NOT_FOUND', `Artículo #${input.itemId} no existe.`);
    }
    const row = itRes.rows[0];
    const oldQty = ErpDecimal.from(String(row.qty_on_hand ?? '0'), 6);
    const oldOrd = ErpDecimal.from(String(row.qty_ordered ?? '0'), 6);
    const oldComm = ErpDecimal.from(String(row.qty_committed ?? '0'), 6);
    const oldAvg = ErpDecimal.from(String(row.avg_cost_pyg ?? '0'), 4);
    const oldVal = oldQty.mul(oldAvg, input.decimals, 'HALF_UP');

    const inQ = ErpDecimal.from(input.inQty ?? '0', 6);
    const outQ = ErpDecimal.from(input.outQty ?? '0', 6);
    const ordDelta = ErpDecimal.from(input.orderedDelta ?? '0', 6);
    const commDelta = ErpDecimal.from(input.committedDelta ?? '0', 6);
    const valDelta = ErpDecimal.from(input.valueDeltaLc || '0', input.decimals);

    const newQty = oldQty.add(inQ).sub(outQ);
    if (newQty.lt(0)) {
      throw new Mod11ApiError(
        422,
        'PROD_INSUFFICIENT_STOCK',
        `Stock insuficiente para ${row.item_code}: disponible ${oldQty.toFixed(2)}, requerido ${outQ.toFixed(2)}.`
      );
    }

    const rawNewOrd = oldOrd.add(ordDelta);
    const newOrd = rawNewOrd.lt(0) ? ErpDecimal.zero(6) : rawNewOrd;
    const rawNewComm = oldComm.add(commDelta);
    const newComm = rawNewComm.lt(0) ? ErpDecimal.zero(6) : rawNewComm;

    const rawNewVal = oldVal.add(valDelta);
    const newVal = rawNewVal.lt(0) ? ErpDecimal.zero(input.decimals) : rawNewVal;

    const netQChange = inQ.sub(outQ);
    let newAvg = oldAvg;
    if (newQty.gt(0)) {
      newAvg = newVal.div(newQty, 4, 'HALF_UP');
    } else if (!valDelta.isZero() && inQ.gt(0)) {
      newAvg = valDelta.div(inQ, 4, 'HALF_UP');
    }

    const effectiveUnitCost = !netQChange.isZero()
      ? valDelta.abs().div(netQChange.abs(), 4, 'HALF_UP')
      : newAvg;

    await client.query(
      `UPDATE demo_items
       SET qty_on_hand = $3,
           qty_ordered = $4,
           qty_committed = $5,
           avg_cost_pyg = $6
       WHERE company_id = $1 AND item_id = $2`,
      [
        input.companyId,
        input.itemId,
        newQty.toFixed(6),
        newOrd.toFixed(6),
        newComm.toFixed(6),
        newAvg.toFixed(4),
      ]
    );

    if (!inQ.isZero() || !outQ.isZero() || !valDelta.isZero()) {
      const resolvedWh = await resolveDefaultWarehouseCodeInTx(client, input.companyId, input.warehouseCode);
      await client.query(
        `INSERT INTO pur_inventory_audit_log (
           company_id, obj_type, doc_entry, doc_num, line_num,
           item_id, item_code, warehouse_code, in_qty, out_qty,
           unit_cost_lc, trans_value_lc, qty_after, value_after_lc, avg_cost_after_lc,
           je_id, posting_date, source_prod_order_id
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10,
           $11, $12, $13, $14, $15,
           $16, $17::DATE, $18
         )`,
        [
          input.companyId,
          input.objType,
          input.docEntry,
          input.docNum,
          input.lineNum,
          input.itemId,
          String(row.item_code),
          resolvedWh,
          inQ.toFixed(6),
          outQ.toFixed(6),
          effectiveUnitCost.toFixed(6),
          valDelta.toFixed(4),
          newQty.toFixed(6),
          newVal.toFixed(4),
          newAvg.toFixed(4),
          input.jeId,
          input.postingDate,
          input.sourceProdOrderId ?? null,
        ]
      );

      if (!input.skipMod09Mirror) {
        if (inQ.gt(0) || outQ.gt(0)) {
          await mirrorStockDeltaToMod09InTx(client, {
            companyId: input.companyId,
            itemCode: String(row.item_code),
            warehouseCode: resolvedWh,
            deltaQty: inQ.gt(0) ? inQ.toFixed(6) : outQ.negate().toFixed(6),
            unitCostLc: effectiveUnitCost.toFixed(6),
            postingDate: input.postingDate,
            moveType: inQ.gt(0) ? 'RECEIPT' : 'DELIVERY',
            reasonCode: inQ.gt(0) ? 'PROD_RECEIPT' : 'PROD_ISSUE',
            objType: input.objType,
            docEntry: input.docEntry,
            docNum: input.docNum,
            lineNum: input.lineNum,
            batchNumber: input.batchNumber ?? null,
            expirationDate: input.expirationDate ?? null,
            remarks: `Producción OP #${input.docNum}`,
            jeId: input.jeId,
          });
        } else if (!valDelta.isZero()) {
          await mirrorValueRevaluationToMod09InTx(client, {
            companyId: input.companyId,
            itemCode: String(row.item_code),
            warehouseCode: resolvedWh,
            valueDeltaLc: valDelta.toFixed(4),
            postingDate: input.postingDate,
            objType: input.objType,
            docEntry: input.docEntry,
            docNum: input.docNum,
            lineNum: input.lineNum,
            jeId: input.jeId,
          });
        }
      }
    }

    if (!commDelta.isZero() || !ordDelta.isZero()) {
      const resolvedWh = await resolveDefaultWarehouseCodeInTx(client, input.companyId, input.warehouseCode);
      await mirrorCommittedOrderedDeltaToMod09InTx(client, {
        companyId: input.companyId,
        itemCode: String(row.item_code),
        warehouseCode: resolvedWh,
        committedDelta: commDelta.toFixed(6),
        orderedDelta: ordDelta.toFixed(6),
      });
    }

    return {
      qtyAfter: newQty.toFixed(6),
      avgCostAfter: newAvg.toFixed(4),
      transValueLc: valDelta.toFixed(input.decimals),
    };
  }

  private async getCompanySettingsProdInTx(client: PoolClient, companyId: number) {
    const fin = await getCompanyFinanceSettingsInTx(client, companyId);
    const extra = await client.query(
      `SELECT use_perpetual_inventory, allow_over_production, allow_zero_cost_receipt
       FROM adm_company_settings WHERE company_id = $1`,
      [companyId]
    );
    const row = extra.rows[0] ?? {};
    return {
      ...fin,
      usePerpetualInventory: row.use_perpetual_inventory !== false,
      allowOverProduction: row.allow_over_production !== false,
      allowZeroCostReceipt: Boolean(row.allow_zero_cost_receipt),
    };
  }

  private async nextDocNumInTx(client: PoolClient, table: string, companyId: number): Promise<number> {
    return nextAtomicDocNumInTx(client, {
      companyId,
      scopeKey: table,
      fallbackTable: table,
    });
  }

  private async verifyNoBomCyclesInTx(
    client: PoolClient,
    companyId: number,
    rootParentItemId: number,
    rootParentItemCode: string
  ): Promise<void> {
    const cyc = await client.query(
      `WITH RECURSIVE bom_walk AS (
         SELECT h.parent_item_id, l.item_id, 1 AS depth, ARRAY[h.parent_item_id, l.item_id] AS path
         FROM prod_bom_headers h
         JOIN prod_bom_lines l ON l.bom_id = h.bom_id
         WHERE h.company_id = $1
           AND h.parent_item_id = $2
           AND l.line_type = 'ITEM'
           AND l.item_id IS NOT NULL
         UNION ALL
         SELECT bw.parent_item_id, l2.item_id, bw.depth + 1, bw.path || l2.item_id
         FROM bom_walk bw
         JOIN prod_bom_headers h2 ON h2.company_id = $1 AND h2.parent_item_id = bw.item_id
         JOIN prod_bom_lines l2 ON l2.bom_id = h2.bom_id
         WHERE l2.line_type = 'ITEM'
           AND l2.item_id IS NOT NULL
           AND NOT (l2.item_id = ANY(bw.path))
           AND bw.depth < 25
       )
       SELECT h2.parent_item_id AS loop_from, l2.item_id AS loop_to
       FROM (
         SELECT DISTINCT item_id FROM bom_walk
       ) reachable
       JOIN prod_bom_headers h2 ON h2.company_id = $1 AND h2.parent_item_id = reachable.item_id
       JOIN prod_bom_lines l2 ON l2.bom_id = h2.bom_id
       WHERE l2.line_type = 'ITEM'
         AND l2.item_id = $2
       LIMIT 1`,
      [companyId, rootParentItemId]
    );

    const directSelf = await client.query(
      `SELECT 1 FROM prod_bom_headers h
       JOIN prod_bom_lines l ON l.bom_id = h.bom_id
       WHERE h.company_id = $1 AND h.parent_item_id = $2
         AND l.line_type = 'ITEM' AND l.item_id = $2
       LIMIT 1`,
      [companyId, rootParentItemId]
    );

    if (cyc.rows.length > 0 || directSelf.rows.length > 0) {
      throw new Mod11ApiError(
        422,
        'PROD_CIRCULAR_BOM_DETECTED',
        `Ciclo circular detectado en BOM para el artículo ${rootParentItemCode}.`
      );
    }
  }

  // --------------------------------------------------------------------------
  // 1. Etapas de Ruta y Maestro de BOM (ObjType 66)
  // --------------------------------------------------------------------------

  async listRouteStages(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM prod_route_stages WHERE company_id = $1 ORDER BY route_stage_id ASC`,
        [ctx.companyId]
      );
      return r.rows;
    });
  }

  async createRouteStage(
    ctx: Mod02Context,
    input: { code: string; description: string; defaultWaitingDays?: number; isActive?: boolean }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    const code = input.code.trim().toUpperCase();
    if (!code) {
      throw new Mod11ApiError(400, 'PROD_STAGE_CODE_REQUIRED', 'Código de etapa requerido.');
    }
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `INSERT INTO prod_route_stages (
           company_id, code, description, default_waiting_days, is_active
         ) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (company_id, code) DO UPDATE SET
           description = EXCLUDED.description,
           default_waiting_days = EXCLUDED.default_waiting_days,
           is_active = EXCLUDED.is_active
         RETURNING *`,
        [
          ctx.companyId,
          code,
          input.description.trim() || code,
          input.defaultWaitingDays ?? 0,
          input.isActive ?? true,
        ]
      );
      return r.rows[0];
    });
  }

  async listBoms(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hdrs = await client.query(
        `SELECT * FROM prod_bom_headers WHERE company_id = $1 ORDER BY bom_id DESC`,
        [ctx.companyId]
      );
      const lines = await client.query(
        `SELECT * FROM prod_bom_lines WHERE company_id = $1 ORDER BY bom_id ASC, line_num ASC`,
        [ctx.companyId]
      );
      const byBom = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lines.rows) {
        const bid = Number(l.bom_id);
        const arr = byBom.get(bid) ?? [];
        arr.push(l);
        byBom.set(bid, arr);
      }
      return hdrs.rows.map((h) => ({
        ...h,
        lines: byBom.get(Number(h.bom_id)) ?? [],
      }));
    });
  }

  async createOrUpdateBom(
    ctx: Mod02Context,
    input: {
      parentItemCode?: string | null;
      parentItemId?: number | null;
      bomType?: BomType;
      baseQuantity?: string | number;
      defaultWarehouseCode?: string;
      priceListCode?: string;
      plannedAvgProdSize?: string | number;
      hideComponentsPrint?: boolean;
      projectCode?: string | null;
      dim1Code?: string | null;
      remarks?: string | null;
      isActive?: boolean;
      lines: Mod11BomLineInput[];
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    const bomType = (input.bomType ?? 'PRODUCTION').toUpperCase() as BomType;
    if (!['PRODUCTION', 'SALES', 'ASSEMBLY', 'TEMPLATE'].includes(bomType)) {
      throw new Mod11ApiError(400, 'PROD_INVALID_BOM_TYPE', `Tipo BOM inválido: ${bomType}.`);
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const parent = await this.resolveItemInTx(client, ctx.companyId, {
        itemId: input.parentItemId,
        itemCode: input.parentItemCode,
      });
      const parentItemId = Number(parent.item_id);
      const parentItemCode = String(parent.item_code);
      const baseQty = ErpDecimal.from(input.baseQuantity ?? 1, 6);
      if (baseQty.lte(0)) {
        throw new Mod11ApiError(400, 'PROD_INVALID_BASE_QTY', 'baseQuantity debe ser > 0.');
      }

      const hdrRes = await client.query(
        `INSERT INTO prod_bom_headers (
           company_id, parent_item_id, parent_item_code, parent_item_name, bom_type,
           base_quantity, default_warehouse_code, price_list_code, planned_avg_prod_size,
           hide_components_print, project_code, dim1_code, remarks, is_active,
           created_by, updated_by
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9,
           $10, $11, $12, $13, $14,
           $15, $15
         )
         ON CONFLICT (company_id, parent_item_id) DO UPDATE SET
           parent_item_code = EXCLUDED.parent_item_code,
           parent_item_name = EXCLUDED.parent_item_name,
           bom_type = EXCLUDED.bom_type,
           base_quantity = EXCLUDED.base_quantity,
           default_warehouse_code = EXCLUDED.default_warehouse_code,
           price_list_code = EXCLUDED.price_list_code,
           planned_avg_prod_size = EXCLUDED.planned_avg_prod_size,
           hide_components_print = EXCLUDED.hide_components_print,
           project_code = EXCLUDED.project_code,
           dim1_code = EXCLUDED.dim1_code,
           remarks = EXCLUDED.remarks,
           is_active = EXCLUDED.is_active,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW(),
           version = prod_bom_headers.version + 1
         RETURNING *`,
        [
          ctx.companyId,
          parentItemId,
          parentItemCode,
          String(parent.name),
          bomType,
          baseQty.toFixed(6),
          await resolveDefaultWarehouseCodeInTx(
            client,
            ctx.companyId,
            input.defaultWarehouseCode?.trim() || (parent.default_warehouse_code ? String(parent.default_warehouse_code) : null)
          ),
          input.priceListCode?.trim() || 'STANDARD',
          ErpDecimal.from(input.plannedAvgProdSize ?? 1, 6).toFixed(6),
          Boolean(input.hideComponentsPrint),
          input.projectCode ?? null,
          input.dim1Code ?? null,
          input.remarks ?? null,
          input.isActive ?? true,
          ctx.userId,
        ]
      );
      const bomHeader = hdrRes.rows[0];
      const bomId = Number(bomHeader.bom_id);

      await client.query(`DELETE FROM prod_bom_lines WHERE bom_id = $1`, [bomId]);

      let currentStageId: number | null = null;
      let currentStageCode: string | null = null;
      let currentStageSeq = 0;

      const insertedLines: Array<Record<string, unknown>> = [];
      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const lt = l.lineType;

        if (bomType !== 'PRODUCTION' && (lt === 'RESOURCE' || lt === 'ROUTE_STAGE')) {
          throw new Mod11ApiError(
            422,
            'PROD_INVALID_BOM_LINE_FOR_TYPE',
            `BOM tipo ${bomType} no admite líneas de tipo ${lt}.`
          );
        }

        if (lt === 'ROUTE_STAGE') {
          let stRow;
          if (l.routeStageId) {
            stRow = await client.query(
              `SELECT * FROM prod_route_stages WHERE company_id = $1 AND route_stage_id = $2`,
              [ctx.companyId, l.routeStageId]
            );
          } else {
            const stCode = String(l.routeStageCode || '').trim().toUpperCase();
            if (!stCode) {
              throw new Mod11ApiError(400, 'PROD_STAGE_REQUIRED', 'routeStageCode requerido en línea ROUTE_STAGE.');
            }
            stRow = await client.query(
              `SELECT * FROM prod_route_stages WHERE company_id = $1 AND code = $2`,
              [ctx.companyId, stCode]
            );
            if (!stRow.rows.length) {
              stRow = await client.query(
                `INSERT INTO prod_route_stages (company_id, code, description, default_waiting_days)
                 VALUES ($1, $2, $3, $4) RETURNING *`,
                [ctx.companyId, stCode, l.description?.trim() || stCode, l.waitingDays ?? 0]
              );
            }
          }
          if (!stRow.rows.length) {
            throw new Mod11ApiError(404, 'PROD_STAGE_NOT_FOUND', 'Etapa de ruta no encontrada.');
          }
          currentStageSeq += 1;
          currentStageId = Number(stRow.rows[0].route_stage_id);
          currentStageCode = String(stRow.rows[0].code);
          const ins = await client.query(
            `INSERT INTO prod_bom_lines (
               bom_id, line_num, visual_order, company_id, line_type,
               route_stage_id, route_stage_code, stage_seq_num, description,
               waiting_days, dim1_code, project_code
             ) VALUES ($1, $2, $2, $3, 'ROUTE_STAGE', $4, $5, $6, $7, $8, $9, $10)
             RETURNING *`,
            [
              bomId,
              i,
              ctx.companyId,
              currentStageId,
              currentStageCode,
              currentStageSeq,
              l.description?.trim() || String(stRow.rows[0].description),
              l.waitingDays ?? Number(stRow.rows[0].default_waiting_days ?? 0),
              l.dim1Code ?? null,
              l.projectCode ?? null,
            ]
          );
          insertedLines.push(ins.rows[0]);
          continue;
        }

        if (lt === 'TEXT') {
          const ins = await client.query(
            `INSERT INTO prod_bom_lines (
               bom_id, line_num, visual_order, company_id, line_type,
               route_stage_id, route_stage_code, stage_seq_num, description
             ) VALUES ($1, $2, $2, $3, 'TEXT', $4, $5, $6, $7) RETURNING *`,
            [
              bomId,
              i,
              ctx.companyId,
              currentStageId,
              currentStageCode,
              currentStageSeq || null,
              l.description?.trim() || 'Nota de fabricación',
            ]
          );
          insertedLines.push(ins.rows[0]);
          continue;
        }

        const q = ErpDecimal.from(l.quantity ?? 1, 6);
        if (q.isZero()) {
          throw new Mod11ApiError(400, 'PROD_ZERO_BOM_QTY', 'La cantidad de componente no puede ser 0.');
        }

        if (lt === 'ITEM') {
          if (bomType !== 'PRODUCTION' && q.lt(0)) {
            throw new Mod11ApiError(
              422,
              'PROD_INVALID_BOM_LINE_FOR_TYPE',
              `BOM tipo ${bomType} no admite subproductos negativos.`
            );
          }
          const child = await this.resolveItemInTx(client, ctx.companyId, {
            itemId: l.itemId,
            itemCode: l.itemCode,
          });
          const ins = await client.query(
            `INSERT INTO prod_bom_lines (
               bom_id, line_num, visual_order, company_id, line_type,
               item_id, item_code, route_stage_id, route_stage_code, stage_seq_num, description,
               quantity, additional_qty, scrap_pct, uom_code, warehouse_code,
               issue_method, wip_account_code, unit_price_lc, dim1_code, project_code
             ) VALUES (
               $1, $2, $2, $3, 'ITEM',
               $4, $5, $6, $7, $8, $9,
               $10, $11, $12, $13, $14,
               $15, $16, $17, $18, $19
             ) RETURNING *`,
            [
              bomId,
              i,
              ctx.companyId,
              Number(child.item_id),
              String(child.item_code),
              currentStageId,
              currentStageCode,
              currentStageSeq || null,
              l.description?.trim() || String(child.name),
              q.toFixed(6),
              ErpDecimal.from(l.additionalQty ?? 0, 6).toFixed(6),
              ErpDecimal.from(l.scrapPct ?? 0, 2).toFixed(2),
              l.uomCode?.trim() || String(child.unit_measure || 'UN'),
              l.warehouseCode?.trim() || String(child.default_warehouse_code || bomHeader.default_warehouse_code),
              l.issueMethod ?? (String(child.issue_method || 'BACKFLUSH') as ProdIssueMethod),
              l.wipAccountCode ?? String(child.wip_account_code || '1.1.04.002'),
              ErpDecimal.from(l.unitPriceLc ?? child.unit_price_pyg ?? child.avg_cost_pyg ?? 0, 4).toFixed(4),
              l.dim1Code ?? null,
              l.projectCode ?? null,
            ]
          );
          insertedLines.push(ins.rows[0]);
          continue;
        }

        if (lt === 'RESOURCE') {
          if (q.lt(0)) {
            throw new Mod11ApiError(422, 'PROD_NEGATIVE_RESOURCE_QTY', 'Un recurso no puede tener cantidad negativa.');
          }
          const rsc = await this.resolveResourceInTx(client, ctx.companyId, {
            resourceId: l.resourceId,
            resourceCode: l.resourceCode,
          });
          const ins = await client.query(
            `INSERT INTO prod_bom_lines (
               bom_id, line_num, visual_order, company_id, line_type,
               resource_id, resource_code, route_stage_id, route_stage_code, stage_seq_num, description,
               quantity, additional_qty, scrap_pct, uom_code, warehouse_code,
               issue_method, wip_account_code, unit_price_lc, dim1_code, project_code
             ) VALUES (
               $1, $2, $2, $3, 'RESOURCE',
               $4, $5, $6, $7, $8, $9,
               $10, $11, 0, $12, $13,
               $14, $15, $16, $17, $18
             ) RETURNING *`,
            [
              bomId,
              i,
              ctx.companyId,
              Number(rsc.resource_id),
              String(rsc.resource_code),
              currentStageId,
              currentStageCode,
              currentStageSeq || null,
              l.description?.trim() || String(rsc.resource_name),
              q.toFixed(6),
              ErpDecimal.from(l.additionalQty ?? 0, 6).toFixed(6),
              l.uomCode?.trim() || String(rsc.uom_text || 'HORA'),
              l.warehouseCode?.trim() || String(rsc.default_warehouse_code || bomHeader.default_warehouse_code),
              l.issueMethod ?? (String(rsc.issue_method || 'BACKFLUSH') as ProdIssueMethod),
              l.wipAccountCode ?? String(rsc.wip_account_code || '1.1.04.002'),
              ErpDecimal.from(l.unitPriceLc ?? rsc.total_std_cost_lc ?? 0, 4).toFixed(4),
              l.dim1Code ?? null,
              l.projectCode ?? null,
            ]
          );
          insertedLines.push(ins.rows[0]);
        }
      }

      // Validación estricta de grafo acíclico con WITH RECURSIVE
      await this.verifyNoBomCyclesInTx(client, ctx.companyId, parentItemId, parentItemCode);

      return {
        ...bomHeader,
        lines: insertedLines,
      };
    });
  }

  async deleteBom(ctx: Mod02Context, parentItemId: number): Promise<{ deleted: boolean }> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `DELETE FROM prod_bom_headers WHERE company_id = $1 AND parent_item_id = $2 RETURNING bom_id`,
        [ctx.companyId, parentItemId]
      );
      return { deleted: r.rows.length > 0 };
    });
  }

  async explodeBom(
    ctx: Mod02Context,
    parentRef: { parentItemId?: number | null; parentItemCode?: string | null },
    qtyMultiplier = 1
  ): Promise<{
    parentItemId: number;
    parentItemCode: string;
    parentItemName: string;
    qtyMultiplier: string;
    estimatedTotalCostLc: string;
    nodes: Array<Record<string, unknown>>;
  }> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const parent = await this.resolveItemInTx(client, ctx.companyId, {
        itemId: parentRef.parentItemId,
        itemCode: parentRef.parentItemCode,
      });

      const nodes: Array<Record<string, unknown>> = [];
      let totalCost = ErpDecimal.zero(dec);

      const walk = async (
        itemId: number,
        level: number,
        factor: ErpDecimal,
        seen: Set<number>
      ): Promise<void> => {
        if (seen.has(itemId) || level > 15) return;
        const bomRes = await client.query(
          `SELECT * FROM prod_bom_headers WHERE company_id = $1 AND parent_item_id = $2 LIMIT 1`,
          [ctx.companyId, itemId]
        );
        if (!bomRes.rows.length) return;
        const hdr = bomRes.rows[0];
        const baseQ = ErpDecimal.from(String(hdr.base_quantity), 6);
        const linesRes = await client.query(
          `SELECT l.*, i.name AS item_name, i.avg_cost_pyg, i.standard_cost_lc, i.valuation_method, i.is_phantom_item,
                  r.resource_name, r.total_std_cost_lc
           FROM prod_bom_lines l
           LEFT JOIN demo_items i ON i.company_id = l.company_id AND i.item_id = l.item_id
           LEFT JOIN rsc_master r ON r.company_id = l.company_id AND r.resource_id = l.resource_id
           WHERE l.bom_id = $1
           ORDER BY l.line_num ASC`,
          [Number(hdr.bom_id)]
        );
        const nextSeen = new Set(seen);
        nextSeen.add(itemId);

        for (const ln of linesRes.rows) {
          if (ln.line_type === 'TEXT' || ln.line_type === 'ROUTE_STAGE') continue;
          const lineQty = ErpDecimal.from(String(ln.quantity ?? 0), 6);
          const scrap = ErpDecimal.from(String(ln.scrap_pct ?? 0), 6);
          const scrapMul = ErpDecimal.from(1, 6).add(scrap.div(ErpDecimal.from(100, 6), 8, 'HALF_UP'));
          const effQty = lineQty
            .div(baseQ, 8, 'HALF_UP')
            .mul(factor, 8, 'HALF_UP')
            .mul(scrapMul, 6, 'HALF_UP');

          const unitCost =
            ln.line_type === 'RESOURCE'
              ? ErpDecimal.from(String(ln.total_std_cost_lc ?? ln.unit_price_lc ?? 0), 4)
              : ErpDecimal.from(
                  String(
                    String(ln.valuation_method || '') === 'STANDARD'
                      ? ln.standard_cost_lc ?? ln.avg_cost_pyg ?? 0
                      : ln.avg_cost_pyg ?? ln.standard_cost_lc ?? 0
                  ),
                  4
                );
          const extCost = effQty.mul(unitCost, dec, 'HALF_UP');

          let hasChildBom = false;
          if (ln.line_type === 'ITEM' && ln.item_id) {
            const sub = await client.query(
              `SELECT 1 FROM prod_bom_headers WHERE company_id = $1 AND parent_item_id = $2 LIMIT 1`,
              [ctx.companyId, Number(ln.item_id)]
            );
            hasChildBom = sub.rows.length > 0;
          }

          if (!hasChildBom) {
            totalCost = totalCost.add(extCost);
          }

          nodes.push({
            level,
            parentItemCode: hdr.parent_item_code,
            lineType: ln.line_type,
            code: ln.line_type === 'RESOURCE' ? ln.resource_code : ln.item_code,
            name: ln.line_type === 'RESOURCE' ? ln.resource_name : ln.item_name ?? ln.description,
            isPhantom: Boolean(ln.is_phantom_item),
            hasSubBom: hasChildBom,
            effectiveQty: effQty.toFixed(6),
            uomCode: ln.uom_code,
            unitCostLc: unitCost.toFixed(4),
            extendedCostLc: extCost.toFixed(dec),
            issueMethod: ln.issue_method,
            stageCode: ln.route_stage_code,
          });

          if (hasChildBom && ln.item_id) {
            await walk(Number(ln.item_id), level + 1, effQty, nextSeen);
          }
        }
      };

      const mul = ErpDecimal.from(qtyMultiplier, 6);
      await walk(Number(parent.item_id), 1, mul, new Set());

      return {
        parentItemId: Number(parent.item_id),
        parentItemCode: String(parent.item_code),
        parentItemName: String(parent.name),
        qtyMultiplier: mul.toFixed(6),
        estimatedTotalCostLc: totalCost.toFixed(dec),
        nodes,
      };
    });
  }

  async getWhereUsed(
    ctx: Mod02Context,
    targetCode: string
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    const code = targetCode.trim();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `WITH RECURSIVE wu AS (
           SELECT h.bom_id, h.parent_item_id, h.parent_item_code, h.parent_item_name, h.bom_type,
                  l.line_type, l.item_code, l.resource_code, l.quantity, h.base_quantity, 1 AS level,
                  ARRAY[h.parent_item_id] AS path
           FROM prod_bom_lines l
           JOIN prod_bom_headers h ON h.bom_id = l.bom_id
           WHERE l.company_id = $1 AND (l.item_code = $2 OR l.resource_code = $2)
           UNION ALL
           SELECT h2.bom_id, h2.parent_item_id, h2.parent_item_code, h2.parent_item_name, h2.bom_type,
                  wu.line_type, wu.item_code, wu.resource_code,
                  (wu.quantity * l2.quantity / NULLIF(h2.base_quantity, 0))::erp_qty AS quantity,
                  h2.base_quantity,
                  wu.level + 1,
                  wu.path || h2.parent_item_id
           FROM wu
           JOIN prod_bom_lines l2 ON l2.company_id = $1 AND l2.item_id = wu.parent_item_id AND l2.line_type = 'ITEM'
           JOIN prod_bom_headers h2 ON h2.bom_id = l2.bom_id
           WHERE NOT (h2.parent_item_id = ANY(wu.path)) AND wu.level < 15
         )
         SELECT DISTINCT bom_id, parent_item_id, parent_item_code, parent_item_name, bom_type, level, quantity, base_quantity
         FROM wu
         ORDER BY level ASC, parent_item_code ASC`,
        [ctx.companyId, code]
      );
      return r.rows;
    });
  }

  async bulkManageBomComponents(
    ctx: Mod02Context,
    input: {
      action: 'REPLACE' | 'ADD' | 'REMOVE';
      targetItemCode?: string | null;
      replacementItemCode?: string | null;
      quantity?: string | number;
      bomParentCodes?: string[];
    }
  ): Promise<{ updatedBomsCount: number; affectedParents: string[] }> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const target = input.targetItemCode
        ? await this.resolveItemInTx(client, ctx.companyId, { itemCode: input.targetItemCode })
        : null;
      const replacement = input.replacementItemCode
        ? await this.resolveItemInTx(client, ctx.companyId, { itemCode: input.replacementItemCode })
        : null;

      let bomsRes;
      if (input.bomParentCodes && input.bomParentCodes.length > 0) {
        bomsRes = await client.query(
          `SELECT * FROM prod_bom_headers WHERE company_id = $1 AND parent_item_code = ANY($2::varchar[])`,
          [ctx.companyId, input.bomParentCodes]
        );
      } else if (target) {
        bomsRes = await client.query(
          `SELECT DISTINCT h.*
           FROM prod_bom_headers h
           JOIN prod_bom_lines l ON l.bom_id = h.bom_id
           WHERE h.company_id = $1 AND l.line_type = 'ITEM' AND l.item_id = $2`,
          [ctx.companyId, Number(target.item_id)]
        );
      } else {
        bomsRes = await client.query(`SELECT * FROM prod_bom_headers WHERE company_id = $1`, [ctx.companyId]);
      }

      const affected: string[] = [];
      for (const h of bomsRes.rows) {
        const bomId = Number(h.bom_id);
        if (input.action === 'REPLACE') {
          if (!target || !replacement) {
            throw new Mod11ApiError(400, 'PROD_BULK_PARAMS_REQUIRED', 'REPLACE requiere targetItemCode y replacementItemCode.');
          }
          const upd = await client.query(
            `UPDATE prod_bom_lines
             SET item_id = $3, item_code = $4, description = $5
             WHERE bom_id = $1 AND line_type = 'ITEM' AND item_id = $2
             RETURNING line_num`,
            [bomId, Number(target.item_id), Number(replacement.item_id), String(replacement.item_code), String(replacement.name)]
          );
          if (upd.rows.length > 0) {
            affected.push(String(h.parent_item_code));
          }
        } else if (input.action === 'REMOVE') {
          if (!target) {
            throw new Mod11ApiError(400, 'PROD_BULK_PARAMS_REQUIRED', 'REMOVE requiere targetItemCode.');
          }
          const del = await client.query(
            `DELETE FROM prod_bom_lines WHERE bom_id = $1 AND line_type = 'ITEM' AND item_id = $2 RETURNING line_num`,
            [bomId, Number(target.item_id)]
          );
          if (del.rows.length > 0) {
            affected.push(String(h.parent_item_code));
          }
        } else if (input.action === 'ADD') {
          const itemToAdd = replacement ?? target;
          if (!itemToAdd) {
            throw new Mod11ApiError(400, 'PROD_BULK_PARAMS_REQUIRED', 'ADD requiere replacementItemCode o targetItemCode.');
          }
          const maxLnRes = await client.query(
            `SELECT COALESCE(MAX(line_num), -1) + 1 AS next_ln FROM prod_bom_lines WHERE bom_id = $1`,
            [bomId]
          );
          const nextLn = Number(maxLnRes.rows[0]?.next_ln ?? 0);
          await client.query(
            `INSERT INTO prod_bom_lines (
               bom_id, line_num, visual_order, company_id, line_type,
               item_id, item_code, description, quantity, uom_code, warehouse_code, issue_method
             ) VALUES ($1, $2, $2, $3, 'ITEM', $4, $5, $6, $7, $8, $9, 'BACKFLUSH')`,
            [
              bomId,
              nextLn,
              ctx.companyId,
              Number(itemToAdd.item_id),
              String(itemToAdd.item_code),
              String(itemToAdd.name),
              ErpDecimal.from(input.quantity ?? 1, 6).toFixed(6),
              String(itemToAdd.unit_measure || 'UN'),
              await resolveDefaultWarehouseCodeInTx(
                client,
                ctx.companyId,
                h.default_warehouse_code ? String(h.default_warehouse_code) : null
              ),
            ]
          );
          affected.push(String(h.parent_item_code));
        }

        await this.verifyNoBomCyclesInTx(
          client,
          ctx.companyId,
          Number(h.parent_item_id),
          String(h.parent_item_code)
        );
      }

      return {
        updatedBomsCount: affected.length,
        affectedParents: affected,
      };
    });
  }

  async rollupParentItemPrices(
    ctx: Mod02Context,
    input: { dryRun?: boolean; parentItemCodes?: string[] } = {}
  ): Promise<{
    dryRun: boolean;
    items: Array<{
      parentItemCode: string;
      parentItemName: string;
      oldPriceLc: string;
      newPriceLc: string;
      updated: boolean;
    }>;
  }> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    const dryRun = input.dryRun ?? false;

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await this.getCompanySettingsProdInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;

      const bomsRes = await client.query(
        `SELECT h.*, i.unit_price_pyg AS current_price_lc
         FROM prod_bom_headers h
         JOIN demo_items i ON i.company_id = h.company_id AND i.item_id = h.parent_item_id
         WHERE h.company_id = $1 AND h.is_active = TRUE
         ORDER BY h.bom_id ASC`,
        [ctx.companyId]
      );

      const linesRes = await client.query(
        `SELECT l.*, i.unit_price_pyg, i.avg_cost_pyg, r.total_std_cost_lc
         FROM prod_bom_lines l
         LEFT JOIN demo_items i ON i.company_id = l.company_id AND i.item_id = l.item_id
         LEFT JOIN rsc_master r ON r.company_id = l.company_id AND r.resource_id = l.resource_id
         WHERE l.company_id = $1 AND l.line_type IN ('ITEM', 'RESOURCE')`,
        [ctx.companyId]
      );

      const linesByBom = new Map<number, Array<Record<string, unknown>>>();
      for (const l of linesRes.rows) {
        const bid = Number(l.bom_id);
        const arr = linesByBom.get(bid) ?? [];
        arr.push(l);
        linesByBom.set(bid, arr);
      }

      // Orden topológico inverso: hojas primero, raíces al final
      const bomByParentId = new Map<number, Record<string, unknown>>();
      for (const h of bomsRes.rows) {
        bomByParentId.set(Number(h.parent_item_id), h);
      }

      const depthCache = new Map<number, number>();
      const getDepth = (parentId: number, seen = new Set<number>()): number => {
        if (depthCache.has(parentId)) return depthCache.get(parentId)!;
        if (seen.has(parentId)) return 0;
        const h = bomByParentId.get(parentId);
        if (!h) return 0;
        const lines = linesByBom.get(Number(h.bom_id)) ?? [];
        const nextSeen = new Set(seen);
        nextSeen.add(parentId);
        let maxChild = 0;
        for (const ln of lines) {
          if (ln.line_type === 'ITEM' && ln.item_id && bomByParentId.has(Number(ln.item_id))) {
            maxChild = Math.max(maxChild, 1 + getDepth(Number(ln.item_id), nextSeen));
          }
        }
        depthCache.set(parentId, maxChild);
        return maxChild;
      };

      const sortedBoms = [...bomsRes.rows].sort(
        (a, b) => getDepth(Number(a.parent_item_id)) - getDepth(Number(b.parent_item_id))
      );

      const workingPrices = new Map<number, ErpDecimal>();
      for (const l of linesRes.rows) {
        if (l.line_type === 'ITEM' && l.item_id && !workingPrices.has(Number(l.item_id))) {
          const p = Number(l.unit_price_pyg ?? 0) > 0 ? l.unit_price_pyg : l.avg_cost_pyg ?? 0;
          workingPrices.set(Number(l.item_id), ErpDecimal.from(String(p), 4));
        }
      }

      const filterSet = input.parentItemCodes?.length
        ? new Set(input.parentItemCodes.map((c) => c.trim()))
        : null;

      const results: Array<{
        parentItemCode: string;
        parentItemName: string;
        oldPriceLc: string;
        newPriceLc: string;
        updated: boolean;
      }> = [];

      for (const h of sortedBoms) {
        const bomId = Number(h.bom_id);
        const pid = Number(h.parent_item_id);
        const lines = linesByBom.get(bomId) ?? [];
        let sumComp = ErpDecimal.zero(4);

        for (const ln of lines) {
          const q = ErpDecimal.from(String(ln.quantity ?? 0), 6);
          if (ln.line_type === 'ITEM' && ln.item_id) {
            const p = workingPrices.get(Number(ln.item_id)) ?? ErpDecimal.from(String(ln.unit_price_pyg ?? ln.avg_cost_pyg ?? 0), 4);
            sumComp = sumComp.add(q.mul(p, 4, 'HALF_UP'));
          } else if (ln.line_type === 'RESOURCE') {
            const rp = ErpDecimal.from(String(ln.total_std_cost_lc ?? ln.unit_price_lc ?? 0), 4);
            sumComp = sumComp.add(q.mul(rp, 4, 'HALF_UP'));
          }
        }

        const baseQ = ErpDecimal.from(String(h.base_quantity || 1), 6);
        const newPrice = sumComp.div(baseQ, dec, 'HALF_UP');
        workingPrices.set(pid, newPrice);

        const oldPrice = ErpDecimal.from(String(h.current_price_lc ?? 0), dec);
        const shouldUpdate = !dryRun && (!filterSet || filterSet.has(String(h.parent_item_code)));
        if (shouldUpdate) {
          await client.query(
            `UPDATE demo_items SET unit_price_pyg = $3 WHERE company_id = $1 AND item_id = $2`,
            [ctx.companyId, pid, newPrice.toFixed(dec)]
          );
        }

        if (!filterSet || filterSet.has(String(h.parent_item_code))) {
          results.push({
            parentItemCode: String(h.parent_item_code),
            parentItemName: String(h.parent_item_name),
            oldPriceLc: oldPrice.toFixed(dec),
            newPriceLc: newPrice.toFixed(dec),
            updated: shouldUpdate,
          });
        }
      }

      return { dryRun, items: results };
    });
  }

  // --------------------------------------------------------------------------
  // 2. Órdenes de Fabricación (ObjType 202 — Creación, Liberación, Cancelación)
  // --------------------------------------------------------------------------

  private async loadOrderDetailInTx(client: PoolClient, companyId: number, docEntry: number) {
    const hdr = await client.query(
      `SELECT * FROM prod_orders WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
      [companyId, docEntry]
    );
    if (!hdr.rows.length) {
      throw new Mod11ApiError(404, 'PROD_ORDER_NOT_FOUND', `Orden de Fabricación #${docEntry} no encontrada.`);
    }
    const stages = await client.query(
      `SELECT * FROM prod_order_stages WHERE company_id = $1 AND doc_entry = $2 ORDER BY stage_seq_num ASC`,
      [companyId, docEntry]
    );
    const lines = await client.query(
      `SELECT l.*, i.name AS item_name, i.valuation_method AS item_valuation_method,
              i.qty_on_hand AS item_qty_on_hand, i.avg_cost_pyg AS item_avg_cost_lc,
              r.resource_name, r.total_std_cost_lc AS rsc_std_cost_lc
       FROM prod_order_lines l
       LEFT JOIN demo_items i ON i.company_id = l.company_id AND i.item_id = l.item_id
       LEFT JOIN rsc_master r ON r.company_id = l.company_id AND r.resource_id = l.resource_id
       WHERE l.company_id = $1 AND l.doc_entry = $2
       ORDER BY l.line_num ASC`,
      [companyId, docEntry]
    );
    const txs = await client.query(
      `SELECT * FROM prod_transactions WHERE company_id = $1 AND prod_order_entry = $2 ORDER BY trans_entry DESC`,
      [companyId, docEntry]
    );
    return {
      ...hdr.rows[0],
      stages: stages.rows,
      lines: lines.rows,
      transactions: txs.rows,
    };
  }

  async listOrders(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const orders = await client.query(
        `SELECT * FROM prod_orders WHERE company_id = $1 ORDER BY doc_entry DESC`,
        [ctx.companyId]
      );
      const lines = await client.query(
        `SELECT * FROM prod_order_lines WHERE company_id = $1 ORDER BY doc_entry DESC, line_num ASC`,
        [ctx.companyId]
      );
      const stages = await client.query(
        `SELECT * FROM prod_order_stages WHERE company_id = $1 ORDER BY doc_entry DESC, stage_seq_num ASC`,
        [ctx.companyId]
      );
      const linesByOrder = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lines.rows) {
        const de = Number(l.doc_entry);
        const arr = linesByOrder.get(de) ?? [];
        arr.push(l);
        linesByOrder.set(de, arr);
      }
      const stagesByOrder = new Map<number, Array<Record<string, unknown>>>();
      for (const s of stages.rows) {
        const de = Number(s.doc_entry);
        const arr = stagesByOrder.get(de) ?? [];
        arr.push(s);
        stagesByOrder.set(de, arr);
      }
      return orders.rows.map((o) => ({
        ...o,
        stages: stagesByOrder.get(Number(o.doc_entry)) ?? [],
        lines: linesByOrder.get(Number(o.doc_entry)) ?? [],
      }));
    });
  }

  async getOrderDetail(ctx: Mod02Context, docEntry: number) {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.loadOrderDetailInTx(client, ctx.companyId, docEntry)
    );
  }

  async createOrder(
    ctx: Mod02Context,
    input: {
      orderType?: ProdOrderType;
      parentItemCode?: string | null;
      parentItemId?: number | null;
      plannedQty: string | number;
      warehouseCode?: string;
      priority?: number;
      postingDate?: string;
      startDate?: string;
      dueDate?: string;
      routeCalcMethod?: RouteCalcMethod;
      originType?: 'MANUAL' | 'MRP' | 'SALES_ORDER';
      linkedSalesOrderEntry?: number | null;
      linkedSalesOrderLine?: number | null;
      bpCode?: string | null;
      projectCode?: string | null;
      dim1Code?: string | null;
      remarks?: string | null;
      autoRelease?: boolean;
      lines?: Array<{
        lineType: 'ITEM' | 'RESOURCE' | 'TEXT';
        itemCode?: string | null;
        resourceCode?: string | null;
        description?: string | null;
        baseQty?: string | number;
        additionalQty?: string | number;
        scrapPct?: string | number;
        warehouseCode?: string | null;
        issueMethod?: ProdIssueMethod;
        wipAccountCode?: string | null;
      }>;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.createOrderInTx(client, ctx, input)
    );
  }

  async createOrderInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      orderType?: ProdOrderType;
      parentItemCode?: string | null;
      parentItemId?: number | null;
      plannedQty: string | number;
      warehouseCode?: string;
      priority?: number;
      postingDate?: string;
      startDate?: string;
      dueDate?: string;
      routeCalcMethod?: RouteCalcMethod;
      originType?: 'MANUAL' | 'MRP' | 'SALES_ORDER';
      linkedSalesOrderEntry?: number | null;
      linkedSalesOrderLine?: number | null;
      bpCode?: string | null;
      projectCode?: string | null;
      dim1Code?: string | null;
      remarks?: string | null;
      autoRelease?: boolean;
      lines?: Array<{
        lineType: 'ITEM' | 'RESOURCE' | 'TEXT';
        itemCode?: string | null;
        resourceCode?: string | null;
        description?: string | null;
        baseQty?: string | number;
        additionalQty?: string | number;
        scrapPct?: string | number;
        warehouseCode?: string | null;
        issueMethod?: ProdIssueMethod;
        wipAccountCode?: string | null;
      }>;
    }
  ): Promise<Record<string, unknown>> {
    const orderType = (input.orderType ?? 'STANDARD').toUpperCase() as ProdOrderType;
    const orderPlanned = ErpDecimal.from(input.plannedQty, 6);
    if (orderPlanned.lte(0)) {
      throw new Mod11ApiError(400, 'PROD_INVALID_PLANNED_QTY', 'plannedQty debe ser > 0.');
    }

    const postingDate = input.postingDate ?? new Date().toISOString().slice(0, 10);
    const startDate = input.startDate ?? postingDate;
    const dueDate = input.dueDate ?? startDate;
    if (startDate > dueDate) {
      throw new Mod11ApiError(400, 'PROD_INVALID_DATES', 'startDate debe ser <= dueDate.');
    }

    let createdDocEntry = 0;

      const parent = await this.resolveItemInTx(client, ctx.companyId, {
        itemId: input.parentItemId,
        itemCode: input.parentItemCode,
      });
      const parentItemId = Number(parent.item_id);
      const wh = await resolveDefaultWarehouseCodeInTx(
        client,
        ctx.companyId,
        input.warehouseCode?.trim() || (parent.default_warehouse_code ? String(parent.default_warehouse_code) : null)
      );
      const docNum = await this.nextDocNumInTx(client, 'prod_orders', ctx.companyId);

      const hdrIns = await client.query(
        `INSERT INTO prod_orders (
           company_id, series_id, doc_num, doc_num_formatted, order_type, status,
           parent_item_id, parent_item_code, parent_item_name, uom_code,
           planned_qty, warehouse_code, priority, posting_date, start_date, due_date,
           route_calc_method, origin_type, linked_sales_order_entry, linked_sales_order_line,
           bp_code, project_code, dim1_code, remarks, created_by, updated_by
         ) VALUES (
           $1, 1, $2, $3, $4, 'PLANNED',
           $5, $6, $7, $8,
           $9, $10, $11, $12::DATE, $13::DATE, $14::DATE,
           $15, $16, $17, $18,
           $19, $20, $21, $22, $23, $23
         ) RETURNING *`,
        [
          ctx.companyId,
          docNum,
          `OF-${String(docNum).padStart(6, '0')}`,
          orderType,
          parentItemId,
          String(parent.item_code),
          String(parent.name),
          String(parent.unit_measure || 'UN'),
          orderPlanned.toFixed(6),
          wh,
          input.priority ?? 100,
          postingDate,
          startDate,
          dueDate,
          input.routeCalcMethod ?? 'ON_START_DATE',
          input.originType ?? 'MANUAL',
          input.linkedSalesOrderEntry ?? null,
          input.linkedSalesOrderLine ?? null,
          input.bpCode ?? null,
          input.projectCode ?? null,
          input.dim1Code ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      createdDocEntry = Number(hdrIns.rows[0].doc_entry);

      // Recolectar líneas: desde input.lines (SPECIAL/DISASSEMBLY ad-hoc) o desde BOM (STANDARD / DISASSEMBLY con BOM)
      const stageIdBySeq = new Map<number, number>();
      interface PreparedOrderLine {
        lineType: 'ITEM' | 'RESOURCE' | 'TEXT';
        itemId: number | null;
        itemCode: string | null;
        resourceId: number | null;
        resourceCode: string | null;
        orderStageId: number | null;
        stageSeqNum: number | null;
        description: string;
        baseQty: string;
        additionalQty: string;
        scrapPct: string;
        plannedQty: string;
        uomCode: string;
        warehouseCode: string;
        issueMethod: ProdIssueMethod;
        wipAccountCode: string;
        dim1Code: string | null;
        projectCode: string | null;
      }

      const preparedLines: PreparedOrderLine[] = [];

      if (input.lines && input.lines.length > 0 && orderType !== 'STANDARD') {
        for (const l of input.lines) {
          if (l.lineType === 'TEXT') {
            preparedLines.push({
              lineType: 'TEXT',
              itemId: null,
              itemCode: null,
              resourceId: null,
              resourceCode: null,
              orderStageId: null,
              stageSeqNum: null,
              description: l.description?.trim() || 'Nota',
              baseQty: '0',
              additionalQty: '0',
              scrapPct: '0',
              plannedQty: '0',
              uomCode: 'UN',
              warehouseCode: wh,
              issueMethod: 'BACKFLUSH',
              wipAccountCode: '1.1.04.002',
              dim1Code: input.dim1Code ?? null,
              projectCode: input.projectCode ?? null,
            });
            continue;
          }

          const baseQ = ErpDecimal.from(l.baseQty ?? 1, 6);
          const addQ = ErpDecimal.from(l.additionalQty ?? 0, 6);
          const scrap = ErpDecimal.from(l.scrapPct ?? 0, 2);
          const plannedQ = computePlannedComponentQty({
            baseQty: baseQ.toFixed(6),
            orderPlannedQty: orderPlanned.toFixed(6),
            scrapPct: scrap.toFixed(2),
            additionalQty: addQ.toFixed(6),
          });

          if (l.lineType === 'ITEM') {
            const it = await this.resolveItemInTx(client, ctx.companyId, { itemCode: l.itemCode });
            preparedLines.push({
              lineType: 'ITEM',
              itemId: Number(it.item_id),
              itemCode: String(it.item_code),
              resourceId: null,
              resourceCode: null,
              orderStageId: null,
              stageSeqNum: null,
              description: l.description?.trim() || String(it.name),
              baseQty: baseQ.toFixed(6),
              additionalQty: addQ.toFixed(6),
              scrapPct: scrap.toFixed(2),
              plannedQty: plannedQ,
              uomCode: String(it.unit_measure || 'UN'),
              warehouseCode: l.warehouseCode?.trim() || String(it.default_warehouse_code || wh),
              issueMethod: l.issueMethod ?? (String(it.issue_method || 'BACKFLUSH') as ProdIssueMethod),
              wipAccountCode: l.wipAccountCode ?? String(it.wip_account_code || '1.1.04.002'),
              dim1Code: input.dim1Code ?? null,
              projectCode: input.projectCode ?? null,
            });
          } else {
            const rsc = await this.resolveResourceInTx(client, ctx.companyId, { resourceCode: l.resourceCode });
            preparedLines.push({
              lineType: 'RESOURCE',
              itemId: null,
              itemCode: null,
              resourceId: Number(rsc.resource_id),
              resourceCode: String(rsc.resource_code),
              orderStageId: null,
              stageSeqNum: null,
              description: l.description?.trim() || String(rsc.resource_name),
              baseQty: baseQ.toFixed(6),
              additionalQty: addQ.toFixed(6),
              scrapPct: '0.00',
              plannedQty: plannedQ,
              uomCode: String(rsc.uom_text || 'HORA'),
              warehouseCode: l.warehouseCode?.trim() || String(rsc.default_warehouse_code || wh),
              issueMethod: l.issueMethod ?? (String(rsc.issue_method || 'BACKFLUSH') as ProdIssueMethod),
              wipAccountCode: l.wipAccountCode ?? String(rsc.wip_account_code || '1.1.04.002'),
              dim1Code: input.dim1Code ?? null,
              projectCode: input.projectCode ?? null,
            });
          }
        }
      } else {
        const bomRes = await client.query(
          `SELECT * FROM prod_bom_headers WHERE company_id = $1 AND parent_item_id = $2 LIMIT 1`,
          [ctx.companyId, parentItemId]
        );
        if (!bomRes.rows.length && (!input.lines || input.lines.length === 0)) {
          throw new Mod11ApiError(
            404,
            'PROD_BOM_NOT_FOUND',
            `El artículo ${parent.item_code} no tiene Lista de Materiales (BOM).`
          );
        }

        // Explosión recursiva de Artículos Fantasma (is_phantom_item = TRUE)
        const expandBom = async (
          itemId: number,
          ratioMul: ErpDecimal,
          inheritedStageId: number | null,
          inheritedStageSeq: number | null,
          isRoot: boolean,
          seen: Set<number>
        ): Promise<void> => {
          if (seen.has(itemId)) return;
          const bRes = await client.query(
            `SELECT * FROM prod_bom_headers WHERE company_id = $1 AND parent_item_id = $2 LIMIT 1`,
            [ctx.companyId, itemId]
          );
          if (!bRes.rows.length) return;
          const bHdr = bRes.rows[0];
          const bBase = ErpDecimal.from(String(bHdr.base_quantity || 1), 6);
          const blRes = await client.query(
            `SELECT l.*, i.name AS item_name, i.unit_measure AS item_uom, i.is_phantom_item,
                    i.default_warehouse_code AS item_wh, i.wip_account_code AS item_wip,
                    r.resource_name, r.uom_text AS rsc_uom, r.default_warehouse_code AS rsc_wh,
                    r.wip_account_code AS rsc_wip
             FROM prod_bom_lines l
             LEFT JOIN demo_items i ON i.company_id = l.company_id AND i.item_id = l.item_id
             LEFT JOIN rsc_master r ON r.company_id = l.company_id AND r.resource_id = l.resource_id
             WHERE l.bom_id = $1
             ORDER BY l.line_num ASC`,
            [Number(bHdr.bom_id)]
          );
          const nextSeen = new Set(seen);
          nextSeen.add(itemId);

          let activeStageId = inheritedStageId;
          let activeStageSeq = inheritedStageSeq;

          for (const bl of blRes.rows) {
            if (bl.line_type === 'ROUTE_STAGE') {
              if (isRoot && bl.stage_seq_num != null) {
                const stSeq = Number(bl.stage_seq_num);
                let orderStageId = stageIdBySeq.get(stSeq);
                if (!orderStageId) {
                  const stIns = await client.query(
                    `INSERT INTO prod_order_stages (
                       doc_entry, stage_seq_num, company_id, route_stage_id,
                       route_stage_code, name, start_date, end_date, waiting_days
                     ) VALUES ($1, $2, $3, $4, $5, $6, $7::DATE, $8::DATE, $9)
                     RETURNING order_stage_id`,
                    [
                      createdDocEntry,
                      stSeq,
                      ctx.companyId,
                      bl.route_stage_id ?? null,
                      bl.route_stage_code || `ET-${stSeq}`,
                      bl.description || bl.route_stage_code || `Etapa ${stSeq}`,
                      startDate,
                      dueDate,
                      Number(bl.waiting_days ?? 0),
                    ]
                  );
                  orderStageId = Number(stIns.rows[0].order_stage_id);
                  stageIdBySeq.set(stSeq, orderStageId);
                }
                activeStageId = orderStageId;
                activeStageSeq = stSeq;
              }
              continue;
            }

            if (bl.line_type === 'TEXT') {
              if (isRoot) {
                preparedLines.push({
                  lineType: 'TEXT',
                  itemId: null,
                  itemCode: null,
                  resourceId: null,
                  resourceCode: null,
                  orderStageId: activeStageId,
                  stageSeqNum: activeStageSeq,
                  description: String(bl.description || 'Nota'),
                  baseQty: '0',
                  additionalQty: '0',
                  scrapPct: '0',
                  plannedQty: '0',
                  uomCode: 'UN',
                  warehouseCode: wh,
                  issueMethod: 'BACKFLUSH',
                  wipAccountCode: '1.1.04.002',
                  dim1Code: bl.dim1_code ? String(bl.dim1_code) : null,
                  projectCode: bl.project_code ? String(bl.project_code) : null,
                });
              }
              continue;
            }

            const rawPerUnit = ErpDecimal.from(String(bl.quantity ?? 0), 6).div(bBase, 8, 'HALF_UP');
            const scaledBase = rawPerUnit.mul(ratioMul, 6, 'HALF_UP');
            const addQ = ErpDecimal.from(String(bl.additional_qty ?? 0), 6);
            const scrap = ErpDecimal.from(String(bl.scrap_pct ?? 0), 2);

            if (bl.line_type === 'ITEM' && bl.item_id) {
              // Explotar artículos fantasma directamente sin agregar el fantasma a prod_order_lines
              if (Boolean(bl.is_phantom_item)) {
                await expandBom(
                  Number(bl.item_id),
                  scaledBase,
                  activeStageId,
                  activeStageSeq,
                  false,
                  nextSeen
                );
                continue;
              }

              const plannedQ = computePlannedComponentQty({
                baseQty: scaledBase.toFixed(6),
                orderPlannedQty: orderPlanned.toFixed(6),
                scrapPct: scrap.toFixed(2),
                additionalQty: addQ.toFixed(6),
              });
              preparedLines.push({
                lineType: 'ITEM',
                itemId: Number(bl.item_id),
                itemCode: String(bl.item_code),
                resourceId: null,
                resourceCode: null,
                orderStageId: activeStageId,
                stageSeqNum: activeStageSeq,
                description: String(bl.description || bl.item_name || bl.item_code),
                baseQty: scaledBase.toFixed(6),
                additionalQty: addQ.toFixed(6),
                scrapPct: scrap.toFixed(2),
                plannedQty: plannedQ,
                uomCode: String(bl.uom_code || bl.item_uom || 'UN'),
                warehouseCode: String(bl.warehouse_code || bl.item_wh || wh),
                issueMethod: (bl.issue_method as ProdIssueMethod) ?? 'BACKFLUSH',
                wipAccountCode: String(bl.wip_account_code || bl.item_wip || '1.1.04.002'),
                dim1Code: bl.dim1_code ? String(bl.dim1_code) : null,
                projectCode: bl.project_code ? String(bl.project_code) : null,
              });
            } else if (bl.line_type === 'RESOURCE' && bl.resource_id) {
              const plannedQ = computePlannedComponentQty({
                baseQty: scaledBase.toFixed(6),
                orderPlannedQty: orderPlanned.toFixed(6),
                scrapPct: '0',
                additionalQty: addQ.toFixed(6),
              });
              preparedLines.push({
                lineType: 'RESOURCE',
                itemId: null,
                itemCode: null,
                resourceId: Number(bl.resource_id),
                resourceCode: String(bl.resource_code),
                orderStageId: activeStageId,
                stageSeqNum: activeStageSeq,
                description: String(bl.description || bl.resource_name || bl.resource_code),
                baseQty: scaledBase.toFixed(6),
                additionalQty: addQ.toFixed(6),
                scrapPct: '0.00',
                plannedQty: plannedQ,
                uomCode: String(bl.uom_code || bl.rsc_uom || 'HORA'),
                warehouseCode: String(bl.warehouse_code || bl.rsc_wh || wh),
                issueMethod: (bl.issue_method as ProdIssueMethod) ?? 'BACKFLUSH',
                wipAccountCode: String(bl.wip_account_code || bl.rsc_wip || '1.1.04.002'),
                dim1Code: bl.dim1_code ? String(bl.dim1_code) : null,
                projectCode: bl.project_code ? String(bl.project_code) : null,
              });
            }
          }
        };

        await expandBom(parentItemId, ErpDecimal.from(1, 6), null, null, true, new Set());
      }

      for (let idx = 0; idx < preparedLines.length; idx++) {
        const pl = preparedLines[idx];
        await client.query(
          `INSERT INTO prod_order_lines (
             doc_entry, line_num, visual_order, company_id, line_type,
             item_id, item_code, resource_id, resource_code,
             order_stage_id, stage_seq_num, description,
             base_qty, additional_qty, scrap_pct, planned_qty, issued_qty,
             uom_code, warehouse_code, issue_method, start_date, end_date,
             wip_account_code, dim1_code, project_code
           ) VALUES (
             $1, $2, $2, $3, $4,
             $5, $6, $7, $8,
             $9, $10, $11,
             $12, $13, $14, $15, 0,
             $16, $17, $18, $19::DATE, $20::DATE,
             $21, $22, $23
           )`,
          [
            createdDocEntry,
            idx,
            ctx.companyId,
            pl.lineType,
            pl.itemId,
            pl.itemCode,
            pl.resourceId,
            pl.resourceCode,
            pl.orderStageId,
            pl.stageSeqNum,
            pl.description,
            pl.baseQty,
            pl.additionalQty,
            pl.scrapPct,
            pl.plannedQty,
            pl.uomCode,
            pl.warehouseCode,
            pl.issueMethod,
            startDate,
            dueDate,
            pl.wipAccountCode,
            pl.dim1Code,
            pl.projectCode,
          ]
        );
      }

      if (input.autoRelease) {
        await this.releaseOrderInTx(client, ctx, createdDocEntry);
      }

    return this.loadOrderDetailInTx(client, ctx.companyId, createdDocEntry);
  }

  async releaseOrder(ctx: Mod02Context, docEntry: number) {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await this.releaseOrderInTx(client, ctx, docEntry);
      return this.loadOrderDetailInTx(client, ctx.companyId, docEntry);
    });
  }

  private async releaseOrderInTx(client: PoolClient, ctx: Mod02Context, docEntry: number): Promise<void> {
    const hdrRes = await client.query(
      `SELECT * FROM prod_orders WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
      [ctx.companyId, docEntry]
    );
    if (!hdrRes.rows.length) {
      throw new Mod11ApiError(404, 'PROD_ORDER_NOT_FOUND', `Orden #${docEntry} no encontrada.`);
    }
    const order = hdrRes.rows[0];
    if (String(order.status) !== 'PLANNED') {
      throw new Mod11ApiError(
        409,
        'PROD_INVALID_TRANSITION',
        `Solo se puede liberar una orden en estado PLANNED (actual: ${order.status}).`
      );
    }

    const orderType = String(order.order_type) as ProdOrderType;
    const plannedQty = ErpDecimal.from(String(order.planned_qty), 6);
    const parentId = Number(order.parent_item_id);
    const parentCode = String(order.parent_item_code);
    const orderWh = await resolveDefaultWarehouseCodeInTx(
      client,
      ctx.companyId,
      order.warehouse_code ? String(order.warehouse_code) : null
    );

    if (orderType === 'DISASSEMBLY') {
      await client.query(
        `UPDATE demo_items SET qty_committed = qty_committed + $3 WHERE company_id = $1 AND item_id = $2`,
        [ctx.companyId, parentId, plannedQty.toFixed(6)]
      );
      await mirrorCommittedOrderedDeltaToMod09InTx(client, {
        companyId: ctx.companyId,
        itemCode: parentCode,
        warehouseCode: orderWh,
        committedDelta: plannedQty.toFixed(6),
      });
    } else {
      await client.query(
        `UPDATE demo_items SET qty_ordered = qty_ordered + $3 WHERE company_id = $1 AND item_id = $2`,
        [ctx.companyId, parentId, plannedQty.toFixed(6)]
      );
      await mirrorCommittedOrderedDeltaToMod09InTx(client, {
        companyId: ctx.companyId,
        itemCode: parentCode,
        warehouseCode: orderWh,
        orderedDelta: plannedQty.toFixed(6),
      });
    }

    const linesRes = await client.query(
      `SELECT * FROM prod_order_lines WHERE company_id = $1 AND doc_entry = $2 ORDER BY line_num ASC`,
      [ctx.companyId, docEntry]
    );

    const routeMethod = String(order.route_calc_method || 'ON_START_DATE');
    const allocMethod =
      routeMethod === 'MANUAL'
        ? 'ON_START_DATE'
        : (routeMethod as 'ON_START_DATE' | 'ON_END_DATE' | 'START_DATE_FORWARD' | 'END_DATE_BACKWARD');

    for (const ln of linesRes.rows) {
      const lp = ErpDecimal.from(String(ln.planned_qty ?? 0), 6);
      if (ln.line_type === 'ITEM' && ln.item_id && lp.gt(0)) {
        const lineWh = await resolveDefaultWarehouseCodeInTx(
          client,
          ctx.companyId,
          ln.warehouse_code ? String(ln.warehouse_code) : orderWh
        );
        if (orderType === 'DISASSEMBLY') {
          await client.query(
            `UPDATE demo_items SET qty_ordered = qty_ordered + $3 WHERE company_id = $1 AND item_id = $2`,
            [ctx.companyId, Number(ln.item_id), lp.toFixed(6)]
          );
          if (ln.item_code) {
            await mirrorCommittedOrderedDeltaToMod09InTx(client, {
              companyId: ctx.companyId,
              itemCode: String(ln.item_code),
              warehouseCode: lineWh,
              orderedDelta: lp.toFixed(6),
            });
          }
        } else {
          await client.query(
            `UPDATE demo_items SET qty_committed = qty_committed + $3 WHERE company_id = $1 AND item_id = $2`,
            [ctx.companyId, Number(ln.item_id), lp.toFixed(6)]
          );
          if (ln.item_code) {
            await mirrorCommittedOrderedDeltaToMod09InTx(client, {
              companyId: ctx.companyId,
              itemCode: String(ln.item_code),
              warehouseCode: lineWh,
              committedDelta: lp.toFixed(6),
            });
          }
        }
      } else if (ln.line_type === 'RESOURCE' && ln.resource_id && lp.gt(0)) {
        const rscWh = await resolveDefaultWarehouseCodeInTx(
          client,
          ctx.companyId,
          ln.warehouse_code ? String(ln.warehouse_code) : orderWh
        );
        await this.resources.commitResourceCapacityInTx(client, ctx, {
          resourceId: Number(ln.resource_id),
          warehouseCode: rscWh,
          requiredQty: lp.toFixed(6),
          startDate: isoDate(ln.start_date || order.start_date),
          endDate: isoDate(ln.end_date || order.due_date),
          allocMethod,
          sourceObjType: 202,
          sourceDocEntry: docEntry,
          sourceLineNum: Number(ln.line_num),
          remarks: `Reserva Orden Fabricación ${order.doc_num_formatted}`,
        });
      }
    }

    await client.query(
      `UPDATE prod_orders
       SET status = 'RELEASED', updated_at = NOW(), updated_by = $3, version = version + 1
       WHERE company_id = $1 AND doc_entry = $2`,
      [ctx.companyId, docEntry, ctx.userId]
    );
  }

  async updateOrder(
    ctx: Mod02Context,
    docEntry: number,
    patch: { plannedQty?: string | number; priority?: number; dueDate?: string; remarks?: string }
  ) {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hdrRes = await client.query(
        `SELECT * FROM prod_orders WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!hdrRes.rows.length) {
        throw new Mod11ApiError(404, 'PROD_ORDER_NOT_FOUND', `Orden #${docEntry} no encontrada.`);
      }
      const order = hdrRes.rows[0];
      const status = String(order.status) as ProdOrderStatus;
      if (status === 'CLOSED' || status === 'CANCELLED') {
        throw new Mod11ApiError(409, 'PROD_ORDER_LOCKED', `No se puede editar una orden ${status}.`);
      }

      if (patch.plannedQty !== undefined) {
        const oldPlanned = ErpDecimal.from(String(order.planned_qty), 6);
        const newPlanned = ErpDecimal.from(patch.plannedQty, 6);
        const minRequired = ErpDecimal.from(String(order.completed_qty), 6).add(
          ErpDecimal.from(String(order.rejected_qty), 6)
        );
        if (newPlanned.lte(0) || newPlanned.lt(minRequired)) {
          throw new Mod11ApiError(
            422,
            'PROD_INVALID_PLANNED_QTY',
            `plannedQty debe ser >= completado + rechazado (${minRequired.toFixed(2)}).`
          );
        }

        const deltaOrder = newPlanned.sub(oldPlanned);
        const orderType = String(order.order_type) as ProdOrderType;

        if (status === 'RELEASED' && !deltaOrder.isZero()) {
          if (orderType === 'DISASSEMBLY') {
            await client.query(
              `UPDATE demo_items SET qty_committed = GREATEST(0, qty_committed + $3) WHERE company_id = $1 AND item_id = $2`,
              [ctx.companyId, Number(order.parent_item_id), deltaOrder.toFixed(6)]
            );
            await mirrorCommittedOrderedDeltaToMod09InTx(client, {
              companyId: ctx.companyId,
              itemCode: String(order.parent_item_code),
              warehouseCode: String(order.warehouse_code),
              committedDelta: deltaOrder.toFixed(6),
            });
          } else {
            await client.query(
              `UPDATE demo_items SET qty_ordered = GREATEST(0, qty_ordered + $3) WHERE company_id = $1 AND item_id = $2`,
              [ctx.companyId, Number(order.parent_item_id), deltaOrder.toFixed(6)]
            );
            await mirrorCommittedOrderedDeltaToMod09InTx(client, {
              companyId: ctx.companyId,
              itemCode: String(order.parent_item_code),
              warehouseCode: String(order.warehouse_code),
              orderedDelta: deltaOrder.toFixed(6),
            });
          }
        }

        const linesRes = await client.query(
          `SELECT * FROM prod_order_lines WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, docEntry]
        );
        for (const ln of linesRes.rows) {
          if (ln.line_type === 'TEXT') continue;
          const oldLinePlan = ErpDecimal.from(String(ln.planned_qty), 6);
          const newLinePlan = ErpDecimal.from(
            computePlannedComponentQty({
              baseQty: String(ln.base_qty),
              orderPlannedQty: newPlanned.toFixed(6),
              scrapPct: String(ln.scrap_pct),
              additionalQty: String(ln.additional_qty),
            }),
            6
          );
          const deltaLine = newLinePlan.sub(oldLinePlan);

          await client.query(
            `UPDATE prod_order_lines SET planned_qty = $3 WHERE doc_entry = $1 AND line_num = $2`,
            [docEntry, Number(ln.line_num), newLinePlan.toFixed(6)]
          );

          if (status === 'RELEASED' && !deltaLine.isZero() && ln.line_type === 'ITEM' && ln.item_id) {
            const col = orderType === 'DISASSEMBLY' ? 'qty_ordered' : 'qty_committed';
            await client.query(
              `UPDATE demo_items SET ${col} = GREATEST(0, ${col} + $3) WHERE company_id = $1 AND item_id = $2`,
              [ctx.companyId, Number(ln.item_id), deltaLine.toFixed(6)]
            );
            if (ln.item_code) {
              await mirrorCommittedOrderedDeltaToMod09InTx(client, {
                companyId: ctx.companyId,
                itemCode: String(ln.item_code),
                warehouseCode: String(ln.warehouse_code || order.warehouse_code),
                ...(orderType === 'DISASSEMBLY'
                  ? { orderedDelta: deltaLine.toFixed(6) }
                  : { committedDelta: deltaLine.toFixed(6) }),
              });
            }
          }
        }

        await client.query(
          `UPDATE prod_orders SET planned_qty = $3, updated_at = NOW(), version = version + 1 WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, docEntry, newPlanned.toFixed(6)]
        );
      }

      if (patch.priority !== undefined || patch.dueDate !== undefined || patch.remarks !== undefined) {
        await client.query(
          `UPDATE prod_orders
           SET priority = COALESCE($3, priority),
               due_date = COALESCE($4::DATE, due_date),
               remarks = COALESCE($5, remarks),
               updated_at = NOW()
           WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, docEntry, patch.priority ?? null, patch.dueDate ?? null, patch.remarks ?? null]
        );
      }

      return this.loadOrderDetailInTx(client, ctx.companyId, docEntry);
    });
  }

  async cancelOrder(ctx: Mod02Context, docEntry: number) {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hdrRes = await client.query(
        `SELECT * FROM prod_orders WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!hdrRes.rows.length) {
        throw new Mod11ApiError(404, 'PROD_ORDER_NOT_FOUND', `Orden #${docEntry} no encontrada.`);
      }
      const order = hdrRes.rows[0];
      const status = String(order.status) as ProdOrderStatus;
      if (status === 'CLOSED' || status === 'CANCELLED') {
        throw new Mod11ApiError(409, 'PROD_INVALID_TRANSITION', `La orden ya se encuentra en estado ${status}.`);
      }

      const comp = ErpDecimal.from(String(order.completed_qty), 6);
      const rej = ErpDecimal.from(String(order.rejected_qty), 6);
      const txSumRes = await client.query(
        `SELECT COALESCE(SUM(ABS(issued_qty)), 0) AS total_issued FROM prod_order_lines WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      const totalIssued = ErpDecimal.from(String(txSumRes.rows[0]?.total_issued ?? 0), 6);

      if (comp.gt(0) || rej.gt(0) || totalIssued.gt(0)) {
        throw new Mod11ApiError(
          409,
          'PROD_CANNOT_CANCEL_WITH_TRANSACTIONS',
          `No se puede cancelar la orden #${order.doc_num_formatted} porque ya posee emisiones o recibos registrados.`
        );
      }

      if (status === 'RELEASED') {
        const orderType = String(order.order_type) as ProdOrderType;
        const planned = ErpDecimal.from(String(order.planned_qty), 6);
        const parentCol = orderType === 'DISASSEMBLY' ? 'qty_committed' : 'qty_ordered';
        await client.query(
          `UPDATE demo_items SET ${parentCol} = GREATEST(0, ${parentCol} - $3) WHERE company_id = $1 AND item_id = $2`,
          [ctx.companyId, Number(order.parent_item_id), planned.toFixed(6)]
        );
        await mirrorCommittedOrderedDeltaToMod09InTx(client, {
          companyId: ctx.companyId,
          itemCode: String(order.parent_item_code),
          warehouseCode: String(order.warehouse_code),
          ...(orderType === 'DISASSEMBLY'
            ? { committedDelta: planned.negate().toFixed(6) }
            : { orderedDelta: planned.negate().toFixed(6) }),
        });

        const linesRes = await client.query(
          `SELECT * FROM prod_order_lines WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, docEntry]
        );
        const lineCol = orderType === 'DISASSEMBLY' ? 'qty_ordered' : 'qty_committed';
        for (const ln of linesRes.rows) {
          const lp = ErpDecimal.from(String(ln.planned_qty ?? 0), 6);
          if (ln.line_type === 'ITEM' && ln.item_id && lp.gt(0)) {
            await client.query(
              `UPDATE demo_items SET ${lineCol} = GREATEST(0, ${lineCol} - $3) WHERE company_id = $1 AND item_id = $2`,
              [ctx.companyId, Number(ln.item_id), lp.toFixed(6)]
            );
            if (ln.item_code) {
              await mirrorCommittedOrderedDeltaToMod09InTx(client, {
                companyId: ctx.companyId,
                itemCode: String(ln.item_code),
                warehouseCode: String(ln.warehouse_code || order.warehouse_code),
                ...(orderType === 'DISASSEMBLY'
                  ? { orderedDelta: lp.negate().toFixed(6) }
                  : { committedDelta: lp.negate().toFixed(6) }),
              });
            }
          }
        }
        await this.resources.releaseRemainingResourceCommitmentsInTx(client, ctx, docEntry);
      }

      await client.query(
        `UPDATE prod_orders SET status = 'CANCELLED', updated_at = NOW(), updated_by = $3, version = version + 1
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, ctx.userId]
      );

      return this.loadOrderDetailInTx(client, ctx.companyId, docEntry);
    });
  }

  // --------------------------------------------------------------------------
  // 3. Ejecución de Planta: Emisión (60), Devolución (59) y Recibo + Backflush (59)
  // --------------------------------------------------------------------------

  async issueForProduction(
    ctx: Mod02Context,
    docEntry: number,
    input: {
      postingDate?: string;
      remarks?: string;
      issueParentQty?: string | number;
      lines?: Mod11IssueLineInput[];
    }
  ) {
    await this.ensureCompanyProductionBootstrapped(ctx);
    const postingDate = input.postingDate ?? new Date().toISOString().slice(0, 10);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await this.getCompanySettingsProdInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;

      const ordRes = await client.query(
        `SELECT * FROM prod_orders WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!ordRes.rows.length) {
        throw new Mod11ApiError(404, 'PROD_ORDER_NOT_FOUND', `Orden #${docEntry} no encontrada.`);
      }
      const order = ordRes.rows[0];
      if (String(order.status) !== 'RELEASED') {
        throw new Mod11ApiError(
          409,
          'PROD_ORDER_NOT_RELEASED',
          `La orden #${order.doc_num_formatted} debe estar en estado RELEASED para emitir consumos.`
        );
      }

      const transNum = await this.nextDocNumInTx(client, 'prod_transactions', ctx.companyId);
      const transHdr = await client.query(
        `INSERT INTO prod_transactions (
           company_id, obj_type, trans_subtype, doc_num, prod_order_entry,
           posting_date, warehouse_code, remarks, created_by
         ) VALUES ($1, 60, 'ISSUE', $2, $3, $4::DATE, $5, $6, $7) RETURNING trans_entry`,
        [
          ctx.companyId,
          transNum,
          docEntry,
          postingDate,
          String(order.warehouse_code),
          input.remarks ?? `Emisión Orden ${order.doc_num_formatted}`,
          ctx.userId,
        ]
      );
      const transEntry = Number(transHdr.rows[0].trans_entry);

      const requestLines: Mod11IssueLineInput[] = [...(input.lines ?? [])];
      if (input.issueParentQty !== undefined) {
        requestLines.push({
          lineType: 'PARENT_ITEM',
          itemCode: String(order.parent_item_code),
          quantity: input.issueParentQty,
          warehouseCode: String(order.warehouse_code),
        });
      }
      if (requestLines.length === 0) {
        throw new Mod11ApiError(400, 'PROD_ISSUE_LINES_REQUIRED', 'Debe indicar al menos una línea a emitir.');
      }

      let addedItemCost = ErpDecimal.zero(dec);
      let addedRscCost = ErpDecimal.zero(dec);
      let mainJeId: number | null = null;

      const orderLinesRes = await client.query(
        `SELECT * FROM prod_order_lines WHERE company_id = $1 AND doc_entry = $2 ORDER BY line_num ASC FOR UPDATE`,
        [ctx.companyId, docEntry]
      );

      for (let i = 0; i < requestLines.length; i++) {
        const reqLn = requestLines[i];
        const qty = ErpDecimal.from(reqLn.quantity, 6);
        if (qty.lte(0)) {
          throw new Mod11ApiError(400, 'PROD_INVALID_ISSUE_QTY', 'Cantidad de emisión debe ser > 0.');
        }

        // Caso especial DISASSEMBLY: emisión del producto padre hacia WIP
        if (reqLn.lineType === 'PARENT_ITEM' || (String(order.order_type) === 'DISASSEMBLY' && reqLn.itemCode === String(order.parent_item_code))) {
          const parentItem = await this.resolveItemInTx(
            client,
            ctx.companyId,
            { itemId: Number(order.parent_item_id) },
            true
          );
          const unitCost =
            String(parentItem.valuation_method) === 'STANDARD' && Number(parentItem.standard_cost_lc) > 0
              ? ErpDecimal.from(String(parentItem.standard_cost_lc), 4)
              : ErpDecimal.from(String(parentItem.avg_cost_pyg || parentItem.standard_cost_lc || 0), 4);
          const totalCost = qty.mul(unitCost, dec, 'HALF_UP');
          const wh = reqLn.warehouseCode?.trim() || String(order.warehouse_code);
          const wipAcct = String(parentItem.wip_account_code || '1.1.04.002');
          const invAcct = String(parentItem.inventory_account_code || '1.1.04.001');

          let lineJeId: number | null = null;
          if (settings.usePerpetualInventory && totalCost.gt(0)) {
            lineJeId = await this.postProdJeInTx(client, ctx, {
              postingDate,
              memo: `Emisión Desmontaje Padre ${parentItem.item_code} -> WIP (${order.doc_num_formatted})`,
              sourceObjType: 60,
              sourceDocEntry: docEntry,
              lines: [
                {
                  accountCode: wipAcct,
                  debitLc: totalCost.toFixed(dec),
                  creditLc: '0',
                  lineMemo: `WIP Desmontaje ${parentItem.item_code}`,
                  dim1Code: order.dim1_code ? String(order.dim1_code) : null,
                },
                {
                  accountCode: invAcct,
                  debitLc: '0',
                  creditLc: totalCost.toFixed(dec),
                  lineMemo: `Salida ${parentItem.item_code} para Desmontaje`,
                  dim1Code: order.dim1_code ? String(order.dim1_code) : null,
                },
              ],
            });
            mainJeId = mainJeId ?? lineJeId;
          }

          await this.mutateItemInventoryInTx(client, {
            companyId: ctx.companyId,
            itemId: Number(parentItem.item_id),
            outQty: qty.toFixed(6),
            committedDelta: qty.negate().toFixed(6),
            valueDeltaLc: totalCost.negate().toFixed(dec),
            objType: 60,
            docEntry: transEntry,
            docNum: transNum,
            lineNum: i,
            sourceProdOrderId: docEntry,
            warehouseCode: wh,
            batchNumber: reqLn.batchNumber?.trim() || null,
            jeId: lineJeId,
            postingDate,
            decimals: dec,
          });

          if (reqLn.batchNumber) {
            await client.query(
              `INSERT INTO prod_batch_serial_log (
                 company_id, batch_number, item_id, item_code, item_name,
                 direction, quantity, warehouse_code, bin_code,
                 source_obj_type, source_doc_entry, source_prod_order_id, posting_date
               ) VALUES ($1, $2, $3, $4, $5, 'OUT', $6, $7, $8, 60, $9, $10, $11::DATE)`,
              [
                ctx.companyId,
                reqLn.batchNumber.trim(),
                Number(parentItem.item_id),
                String(parentItem.item_code),
                String(parentItem.name),
                qty.toFixed(6),
                wh,
                reqLn.binCode ?? null,
                transEntry,
                docEntry,
                postingDate,
              ]
            );
          }

          await client.query(
            `INSERT INTO prod_transaction_lines (
               trans_entry, line_num, company_id, prod_order_entry, line_type,
               item_id, item_code, description, quantity, unit_cost_lc, total_cost_lc,
               warehouse_code, batch_number, bin_code, journal_entry_id
             ) VALUES ($1, $2, $3, $4, 'PARENT_ITEM', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
            [
              transEntry,
              i,
              ctx.companyId,
              docEntry,
              Number(parentItem.item_id),
              String(parentItem.item_code),
              String(parentItem.name),
              qty.toFixed(6),
              unitCost.toFixed(4),
              totalCost.toFixed(dec),
              wh,
              reqLn.batchNumber ?? null,
              reqLn.binCode ?? null,
              lineJeId,
            ]
          );
          addedItemCost = addedItemCost.add(totalCost);
          continue;
        }

        const matchedOrderLine =
          reqLn.orderLineNum !== undefined
            ? orderLinesRes.rows.find((ol) => Number(ol.line_num) === Number(reqLn.orderLineNum))
            : orderLinesRes.rows.find(
                (ol) =>
                  (reqLn.itemCode && ol.line_type === 'ITEM' && String(ol.item_code) === reqLn.itemCode.trim()) ||
                  (reqLn.resourceCode && ol.line_type === 'RESOURCE' && String(ol.resource_code) === reqLn.resourceCode.trim())
              );

        const resolvedLineType = reqLn.lineType ?? (matchedOrderLine ? String(matchedOrderLine.line_type) : reqLn.resourceCode ? 'RESOURCE' : 'ITEM');

        if (resolvedLineType === 'ITEM') {
          const item = await this.resolveItemInTx(
            client,
            ctx.companyId,
            {
              itemId: matchedOrderLine?.item_id ? Number(matchedOrderLine.item_id) : null,
              itemCode: reqLn.itemCode ?? (matchedOrderLine?.item_code ? String(matchedOrderLine.item_code) : null),
            },
            true
          );
          const unitCost =
            String(item.valuation_method) === 'STANDARD' && Number(item.standard_cost_lc) > 0
              ? ErpDecimal.from(String(item.standard_cost_lc), 4)
              : ErpDecimal.from(String(item.avg_cost_pyg || item.standard_cost_lc || 0), 4);
          const totalCost = qty.mul(unitCost, dec, 'HALF_UP');
          const wh = reqLn.warehouseCode?.trim() || String(matchedOrderLine?.warehouse_code || order.warehouse_code);
          const wipAcct = String(matchedOrderLine?.wip_account_code || item.wip_account_code || '1.1.04.002');
          const invAcct = String(item.inventory_account_code || '1.1.04.001');

          let committedRel = ErpDecimal.zero(6);
          if (matchedOrderLine) {
            const linePlan = ErpDecimal.from(String(matchedOrderLine.planned_qty ?? 0), 6);
            const lineIssued = ErpDecimal.from(String(matchedOrderLine.issued_qty ?? 0), 6);
            const openComm = linePlan.sub(lineIssued);
            if (openComm.gt(0)) {
              committedRel = qty.lt(openComm) ? qty : openComm;
            }
          }

          let itemJeId: number | null = null;
          if (settings.usePerpetualInventory && totalCost.gt(0)) {
            itemJeId = await this.postProdJeInTx(client, ctx, {
              postingDate,
              memo: `Emisión Material ${item.item_code} Orden ${order.doc_num_formatted}`,
              sourceObjType: 60,
              sourceDocEntry: docEntry,
              lines: [
                {
                  accountCode: wipAcct,
                  debitLc: totalCost.toFixed(dec),
                  creditLc: '0',
                  lineMemo: `Consumo MP ${item.item_code} -> WIP`,
                  dim1Code: matchedOrderLine?.dim1_code ? String(matchedOrderLine.dim1_code) : null,
                },
                {
                  accountCode: invAcct,
                  debitLc: '0',
                  creditLc: totalCost.toFixed(dec),
                  lineMemo: `Baja Inventario ${item.item_code}`,
                  dim1Code: matchedOrderLine?.dim1_code ? String(matchedOrderLine.dim1_code) : null,
                },
              ],
            });
            mainJeId = mainJeId ?? itemJeId;
          }

          await this.mutateItemInventoryInTx(client, {
            companyId: ctx.companyId,
            itemId: Number(item.item_id),
            outQty: qty.toFixed(6),
            committedDelta: committedRel.negate().toFixed(6),
            valueDeltaLc: totalCost.negate().toFixed(dec),
            objType: 60,
            docEntry: transEntry,
            docNum: transNum,
            lineNum: i,
            sourceProdOrderId: docEntry,
            warehouseCode: wh,
            batchNumber: reqLn.batchNumber?.trim() || null,
            jeId: itemJeId,
            postingDate,
            decimals: dec,
          });

          if (reqLn.batchNumber) {
            await client.query(
              `INSERT INTO prod_batch_serial_log (
                 company_id, batch_number, item_id, item_code, item_name,
                 direction, quantity, warehouse_code, bin_code,
                 source_obj_type, source_doc_entry, source_prod_order_id, posting_date
               ) VALUES ($1, $2, $3, $4, $5, 'OUT', $6, $7, $8, 60, $9, $10, $11::DATE)`,
              [
                ctx.companyId,
                reqLn.batchNumber.trim(),
                Number(item.item_id),
                String(item.item_code),
                String(item.name),
                qty.toFixed(6),
                wh,
                reqLn.binCode ?? null,
                transEntry,
                docEntry,
                postingDate,
              ]
            );
          }

          if (matchedOrderLine) {
            await client.query(
              `UPDATE prod_order_lines
               SET issued_qty = issued_qty + $3,
                   actual_issued_cost_lc = actual_issued_cost_lc + $4
               WHERE doc_entry = $1 AND line_num = $2`,
              [docEntry, Number(matchedOrderLine.line_num), qty.toFixed(6), totalCost.toFixed(dec)]
            );
          }

          await client.query(
            `INSERT INTO prod_transaction_lines (
               trans_entry, line_num, company_id, prod_order_entry, order_line_num, line_type,
               item_id, item_code, description, quantity, unit_cost_lc, total_cost_lc,
               warehouse_code, batch_number, bin_code, journal_entry_id
             ) VALUES ($1, $2, $3, $4, $5, 'ITEM', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
            [
              transEntry,
              i,
              ctx.companyId,
              docEntry,
              matchedOrderLine ? Number(matchedOrderLine.line_num) : null,
              Number(item.item_id),
              String(item.item_code),
              String(item.name),
              qty.toFixed(6),
              unitCost.toFixed(4),
              totalCost.toFixed(dec),
              wh,
              reqLn.batchNumber ?? null,
              reqLn.binCode ?? null,
              itemJeId,
            ]
          );

          addedItemCost = addedItemCost.add(totalCost);
        } else if (resolvedLineType === 'RESOURCE') {
          const rsc = await this.resolveResourceInTx(client, ctx.companyId, {
            resourceId: matchedOrderLine?.resource_id ? Number(matchedOrderLine.resource_id) : null,
            resourceCode: reqLn.resourceCode ?? (matchedOrderLine?.resource_code ? String(matchedOrderLine.resource_code) : null),
          });
          const wh = reqLn.warehouseCode?.trim() || String(matchedOrderLine?.warehouse_code || order.warehouse_code);
          const wipAcct = matchedOrderLine?.wip_account_code ? String(matchedOrderLine.wip_account_code) : null;

          const consumed = await this.resources.consumeResourceCapacityInTx(client, ctx, {
            resourceId: Number(rsc.resource_id),
            warehouseCode: wh,
            postingDate,
            consumedQty: qty.toFixed(6),
            prodOrderEntry: docEntry,
            prodLineNum: matchedOrderLine ? Number(matchedOrderLine.line_num) : 0,
            sourceObjType: 60,
            wipAccountCode: wipAcct,
            remarks: `Emisión Recurso ${rsc.resource_code} -> Orden ${order.doc_num_formatted}`,
            skipJournal: !settings.usePerpetualInventory,
          });
          const rscCost = ErpDecimal.from(consumed.wipDebitLc, dec);
          mainJeId = mainJeId ?? consumed.journalEntryId;

          if (matchedOrderLine) {
            await client.query(
              `UPDATE prod_order_lines
               SET issued_qty = issued_qty + $3,
                   actual_issued_cost_lc = actual_issued_cost_lc + $4
               WHERE doc_entry = $1 AND line_num = $2`,
              [docEntry, Number(matchedOrderLine.line_num), qty.toFixed(6), rscCost.toFixed(dec)]
            );
          }

          await client.query(
            `INSERT INTO prod_transaction_lines (
               trans_entry, line_num, company_id, prod_order_entry, order_line_num, line_type,
               resource_id, resource_code, description, quantity, unit_cost_lc, total_cost_lc,
               warehouse_code, journal_entry_id
             ) VALUES ($1, $2, $3, $4, $5, 'RESOURCE', $6, $7, $8, $9, $10, $11, $12, $13)`,
            [
              transEntry,
              i,
              ctx.companyId,
              docEntry,
              matchedOrderLine ? Number(matchedOrderLine.line_num) : null,
              Number(rsc.resource_id),
              String(rsc.resource_code),
              String(rsc.resource_name),
              qty.toFixed(6),
              String(rsc.total_std_cost_lc ?? 0),
              rscCost.toFixed(dec),
              wh,
              consumed.journalEntryId,
            ]
          );

          addedRscCost = addedRscCost.add(rscCost);
        }
      }

      const totalDeltaWip = addedItemCost.add(addedRscCost);
      await client.query(
        `UPDATE prod_transactions SET total_value_lc = $3, journal_entry_id = $4 WHERE trans_entry = $1 AND company_id = $2`,
        [transEntry, ctx.companyId, totalDeltaWip.toFixed(dec), mainJeId]
      );

      await client.query(
        `UPDATE prod_orders
         SET actual_item_comp_cost_lc = actual_item_comp_cost_lc + $3,
             actual_resource_cost_lc = actual_resource_cost_lc + $4,
             wip_balance_lc = wip_balance_lc + $5,
             updated_at = NOW(),
             version = version + 1
         WHERE company_id = $1 AND doc_entry = $2`,
        [
          ctx.companyId,
          docEntry,
          addedItemCost.toFixed(dec),
          addedRscCost.toFixed(dec),
          totalDeltaWip.toFixed(dec),
        ]
      );

      return {
        transEntry,
        objType: 60,
        issuedItemCostLc: addedItemCost.toFixed(dec),
        issuedResourceCostLc: addedRscCost.toFixed(dec),
        wipDeltaLc: totalDeltaWip.toFixed(dec),
        order: await this.loadOrderDetailInTx(client, ctx.companyId, docEntry),
      };
    });
  }

  async returnComponents(
    ctx: Mod02Context,
    docEntry: number,
    input: {
      postingDate?: string;
      remarks?: string;
      lines: Array<{
        orderLineNum?: number;
        itemCode?: string | null;
        quantity: string | number;
        warehouseCode?: string | null;
      }>;
    }
  ) {
    await this.ensureCompanyProductionBootstrapped(ctx);
    const postingDate = input.postingDate ?? new Date().toISOString().slice(0, 10);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await this.getCompanySettingsProdInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;

      const ordRes = await client.query(
        `SELECT * FROM prod_orders WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!ordRes.rows.length) {
        throw new Mod11ApiError(404, 'PROD_ORDER_NOT_FOUND', `Orden #${docEntry} no encontrada.`);
      }
      const order = ordRes.rows[0];
      if (String(order.status) !== 'RELEASED') {
        throw new Mod11ApiError(409, 'PROD_ORDER_NOT_RELEASED', 'La orden debe estar RELEASED para devolver componentes.');
      }

      const transNum = await this.nextDocNumInTx(client, 'prod_transactions', ctx.companyId);
      const transHdr = await client.query(
        `INSERT INTO prod_transactions (
           company_id, obj_type, trans_subtype, doc_num, prod_order_entry,
           posting_date, warehouse_code, remarks, created_by
         ) VALUES ($1, 59, 'RETURN_COMPONENT', $2, $3, $4::DATE, $5, $6, $7) RETURNING trans_entry`,
        [
          ctx.companyId,
          transNum,
          docEntry,
          postingDate,
          String(order.warehouse_code),
          input.remarks ?? `Devolución componentes Orden ${order.doc_num_formatted}`,
          ctx.userId,
        ]
      );
      const transEntry = Number(transHdr.rows[0].trans_entry);

      const orderLinesRes = await client.query(
        `SELECT * FROM prod_order_lines WHERE company_id = $1 AND doc_entry = $2 AND line_type = 'ITEM' FOR UPDATE`,
        [ctx.companyId, docEntry]
      );

      let totalRetCost = ErpDecimal.zero(dec);
      let mainJeId: number | null = null;

      for (let i = 0; i < input.lines.length; i++) {
        const reqLn = input.lines[i];
        const qty = ErpDecimal.from(reqLn.quantity, 6);
        if (qty.lte(0)) {
          throw new Mod11ApiError(400, 'PROD_INVALID_QTY', 'Cantidad a devolver debe ser > 0.');
        }

        const matched =
          reqLn.orderLineNum !== undefined
            ? orderLinesRes.rows.find((ol) => Number(ol.line_num) === Number(reqLn.orderLineNum))
            : orderLinesRes.rows.find((ol) => reqLn.itemCode && String(ol.item_code) === reqLn.itemCode.trim());
        if (!matched) {
          throw new Mod11ApiError(404, 'PROD_ORDER_LINE_NOT_FOUND', 'Línea de componente no encontrada en la orden.');
        }

        const prevIssued = ErpDecimal.from(String(matched.issued_qty ?? 0), 6);
        if (qty.gt(prevIssued)) {
          throw new Mod11ApiError(
            422,
            'PROD_RETURN_EXCEEDS_ISSUED',
            `No se puede devolver ${qty.toFixed(2)} porque solo se emitieron ${prevIssued.toFixed(2)}.`
          );
        }

        const item = await this.resolveItemInTx(client, ctx.companyId, { itemId: Number(matched.item_id) }, true);
        const prevCost = ErpDecimal.from(String(matched.actual_issued_cost_lc ?? 0), dec);
        const unitCost = prevIssued.gt(0)
          ? prevCost.div(prevIssued, 4, 'HALF_UP')
          : ErpDecimal.from(String(item.avg_cost_pyg || item.standard_cost_lc || 0), 4);
        const retVal = qty.mul(unitCost, dec, 'HALF_UP');
        const wh = reqLn.warehouseCode?.trim() || String(matched.warehouse_code || order.warehouse_code);

        let jeId: number | null = null;
        if (settings.usePerpetualInventory && retVal.gt(0)) {
          jeId = await this.postProdJeInTx(client, ctx, {
            postingDate,
            memo: `Devolución sobrante ${item.item_code} Orden ${order.doc_num_formatted}`,
            sourceObjType: 59,
            sourceDocEntry: docEntry,
            lines: [
              {
                accountCode: String(item.inventory_account_code || '1.1.04.001'),
                debitLc: retVal.toFixed(dec),
                creditLc: '0',
                lineMemo: `Reingreso Inventario ${item.item_code}`,
              },
              {
                accountCode: String(matched.wip_account_code || item.wip_account_code || '1.1.04.002'),
                debitLc: '0',
                creditLc: retVal.toFixed(dec),
                lineMemo: `Reversión WIP ${item.item_code}`,
              },
            ],
          });
          mainJeId = mainJeId ?? jeId;
        }

        await this.mutateItemInventoryInTx(client, {
          companyId: ctx.companyId,
          itemId: Number(item.item_id),
          inQty: qty.toFixed(6),
          committedDelta: qty.toFixed(6),
          valueDeltaLc: retVal.toFixed(dec),
          objType: 59,
          docEntry: transEntry,
          docNum: transNum,
          lineNum: i,
          sourceProdOrderId: docEntry,
          warehouseCode: wh,
          jeId,
          postingDate,
          decimals: dec,
        });

        await client.query(
          `UPDATE prod_order_lines
           SET issued_qty = issued_qty - $3,
               actual_issued_cost_lc = GREATEST(0, actual_issued_cost_lc - $4)
           WHERE doc_entry = $1 AND line_num = $2`,
          [docEntry, Number(matched.line_num), qty.toFixed(6), retVal.toFixed(dec)]
        );

        await client.query(
          `INSERT INTO prod_transaction_lines (
             trans_entry, line_num, company_id, prod_order_entry, order_line_num, line_type,
             item_id, item_code, description, quantity, unit_cost_lc, total_cost_lc, warehouse_code, journal_entry_id
           ) VALUES ($1, $2, $3, $4, $5, 'ITEM', $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            transEntry,
            i,
            ctx.companyId,
            docEntry,
            Number(matched.line_num),
            Number(item.item_id),
            String(item.item_code),
            String(item.name),
            qty.toFixed(6),
            unitCost.toFixed(4),
            retVal.toFixed(dec),
            wh,
            jeId,
          ]
        );

        totalRetCost = totalRetCost.add(retVal);
      }

      await client.query(
        `UPDATE prod_transactions SET total_value_lc = $3, journal_entry_id = $4 WHERE trans_entry = $1 AND company_id = $2`,
        [transEntry, ctx.companyId, totalRetCost.toFixed(dec), mainJeId]
      );
      await client.query(
        `UPDATE prod_orders
         SET actual_item_comp_cost_lc = actual_item_comp_cost_lc - $3,
             wip_balance_lc = wip_balance_lc - $3,
             updated_at = NOW()
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, totalRetCost.toFixed(dec)]
      );

      return {
        transEntry,
        returnedValueLc: totalRetCost.toFixed(dec),
        order: await this.loadOrderDetailInTx(client, ctx.companyId, docEntry),
      };
    });
  }

  async receiptFromProduction(
    ctx: Mod02Context,
    docEntry: number,
    input: {
      postingDate?: string;
      receiptType?: 'COMPLETED' | 'REJECTED';
      qtyReceived: string | number;
      warehouseCode?: string;
      manualUnitCostLc?: string | number | null;
      allocations?: Array<{
        batchNumber: string;
        manufacturingDate?: string | null;
        expirationDate?: string | null;
        binCode?: string | null;
        quantity: string | number;
      }>;
      componentBatches?: Record<string, string>;
      byProducts?: Mod11ReceiptByProductInput[];
      recoveredComponents?: Array<{
        lineNum?: number;
        itemCode?: string | null;
        quantity: string | number;
        unitCostLc?: string | number | null;
        warehouseCode?: string | null;
      }>;
      autoCloseIfFullyReceived?: boolean;
      remarks?: string;
    }
  ) {
    await this.ensureCompanyProductionBootstrapped(ctx);
    const postingDate = input.postingDate ?? new Date().toISOString().slice(0, 10);
    const receiptType = input.receiptType ?? 'COMPLETED';
    const qtyRcv = ErpDecimal.from(input.qtyReceived, 6);
    if (qtyRcv.lte(0)) {
      throw new Mod11ApiError(400, 'PROD_INVALID_RECEIPT_QTY', 'qtyReceived debe ser > 0.');
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await this.getCompanySettingsProdInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;

      const ordRes = await client.query(
        `SELECT * FROM prod_orders WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!ordRes.rows.length) {
        throw new Mod11ApiError(404, 'PROD_ORDER_NOT_FOUND', `Orden #${docEntry} no encontrada.`);
      }
      const order = ordRes.rows[0];
      if (String(order.status) !== 'RELEASED') {
        throw new Mod11ApiError(
          409,
          'PROD_ORDER_NOT_RELEASED',
          `La orden #${order.doc_num_formatted} debe estar RELEASED para recibir producción.`
        );
      }

      const orderType = String(order.order_type) as ProdOrderType;
      const wh = input.warehouseCode?.trim() || String(order.warehouse_code);
      const prevCompleted = ErpDecimal.from(String(order.completed_qty), 6);
      const prevRejected = ErpDecimal.from(String(order.rejected_qty), 6);
      const prevTotalRcv = prevCompleted.add(prevRejected);
      const plannedOrdQty = ErpDecimal.from(String(order.planned_qty), 6);

      if (!settings.allowOverProduction && prevTotalRcv.add(qtyRcv).gt(plannedOrdQty)) {
        throw new Mod11ApiError(
          422,
          'PROD_OVER_PRODUCTION_BLOCKED',
          `Recibo excede la cantidad planificada (${plannedOrdQty.toFixed(2)}).`
        );
      }

      const transNum = await this.nextDocNumInTx(client, 'prod_transactions', ctx.companyId);
      const transHdr = await client.query(
        `INSERT INTO prod_transactions (
           company_id, obj_type, trans_subtype, doc_num, prod_order_entry,
           posting_date, receipt_type, warehouse_code, remarks, created_by
         ) VALUES ($1, 59, 'RECEIPT', $2, $3, $4::DATE, $5, $6, $7, $8) RETURNING trans_entry`,
        [
          ctx.companyId,
          transNum,
          docEntry,
          postingDate,
          receiptType,
          wh,
          input.remarks ?? `Recibo Producción ${order.doc_num_formatted}`,
          ctx.userId,
        ]
      );
      const transEntry = Number(transHdr.rows[0].trans_entry);

      const orderLinesRes = await client.query(
        `SELECT * FROM prod_order_lines WHERE company_id = $1 AND doc_entry = $2 ORDER BY line_num ASC FOR UPDATE`,
        [ctx.companyId, docEntry]
      );

      let txLineCounter = 0;
      let addedItemWip = ErpDecimal.zero(dec);
      let addedRscWip = ErpDecimal.zero(dec);
      let byproductsCreditWip = ErpDecimal.zero(dec);
      let mainJeId: number | null = null;

      if (orderType === 'DISASSEMBLY') {
        // Recuperar componentes en orden DISASSEMBLY
        const recoverDefs = input.recoveredComponents?.length
          ? input.recoveredComponents
          : orderLinesRes.rows
              .filter((ol) => ol.line_type === 'ITEM' && Number(ol.planned_qty) > 0)
              .map((ol) => ({
                lineNum: Number(ol.line_num),
                itemCode: String(ol.item_code),
                quantity: ErpDecimal.from(String(ol.base_qty), 6).mul(qtyRcv, 6, 'HALF_UP').toFixed(6),
                unitCostLc: null as string | null,
                warehouseCode: String(ol.warehouse_code || wh),
              }));

        for (const rec of recoverDefs) {
          const rQty = ErpDecimal.from(rec.quantity, 6);
          if (rQty.lte(0)) continue;
          const matchedLine =
            rec.lineNum !== undefined
              ? orderLinesRes.rows.find((ol) => Number(ol.line_num) === Number(rec.lineNum))
              : orderLinesRes.rows.find((ol) => rec.itemCode && String(ol.item_code) === rec.itemCode.trim());
          const compItem = await this.resolveItemInTx(
            client,
            ctx.companyId,
            { itemId: matchedLine?.item_id ? Number(matchedLine.item_id) : null, itemCode: rec.itemCode ?? null },
            true
          );

          const uCost =
            rec.unitCostLc !== undefined && rec.unitCostLc !== null
              ? ErpDecimal.from(rec.unitCostLc, 4)
              : Number(compItem.standard_cost_lc) > 0
                ? ErpDecimal.from(String(compItem.standard_cost_lc), 4)
                : ErpDecimal.from(String(compItem.avg_cost_pyg || compItem.unit_price_pyg || 0), 4);
          const totalRecVal = rQty.mul(uCost, dec, 'HALF_UP');
          const cWh = rec.warehouseCode?.trim() || wh;

          let jeId: number | null = null;
          if (settings.usePerpetualInventory && totalRecVal.gt(0)) {
            jeId = await this.postProdJeInTx(client, ctx, {
              postingDate,
              memo: `Recuperación Desmontaje ${compItem.item_code} (${order.doc_num_formatted})`,
              sourceObjType: 59,
              sourceDocEntry: docEntry,
              lines: [
                {
                  accountCode: String(compItem.inventory_account_code || '1.1.04.001'),
                  debitLc: totalRecVal.toFixed(dec),
                  creditLc: '0',
                  lineMemo: `Ingreso Componente ${compItem.item_code}`,
                },
                {
                  accountCode: String(matchedLine?.wip_account_code || compItem.wip_account_code || '1.1.04.002'),
                  debitLc: '0',
                  creditLc: totalRecVal.toFixed(dec),
                  lineMemo: `Descarga WIP Desmontaje ${compItem.item_code}`,
                },
              ],
            });
            mainJeId = mainJeId ?? jeId;
          }

          await this.mutateItemInventoryInTx(client, {
            companyId: ctx.companyId,
            itemId: Number(compItem.item_id),
            inQty: rQty.toFixed(6),
            orderedDelta: rQty.negate().toFixed(6),
            valueDeltaLc: totalRecVal.toFixed(dec),
            objType: 59,
            docEntry: transEntry,
            docNum: transNum,
            lineNum: txLineCounter,
            sourceProdOrderId: docEntry,
            warehouseCode: cWh,
            jeId,
            postingDate,
            decimals: dec,
          });

          if (matchedLine) {
            await client.query(
              `UPDATE prod_order_lines
               SET issued_qty = issued_qty + $3,
                   actual_issued_cost_lc = actual_issued_cost_lc + $4
               WHERE doc_entry = $1 AND line_num = $2`,
              [docEntry, Number(matchedLine.line_num), rQty.toFixed(6), totalRecVal.toFixed(dec)]
            );
          }

          await client.query(
            `INSERT INTO prod_transaction_lines (
               trans_entry, line_num, company_id, prod_order_entry, order_line_num, line_type,
               item_id, item_code, description, quantity, unit_cost_lc, total_cost_lc, warehouse_code, journal_entry_id
             ) VALUES ($1, $2, $3, $4, $5, 'PARENT_ITEM', $6, $7, $8, $9, $10, $11, $12, $13)`,
            [
              transEntry,
              txLineCounter++,
              ctx.companyId,
              docEntry,
              matchedLine ? Number(matchedLine.line_num) : null,
              Number(compItem.item_id),
              String(compItem.item_code),
              String(compItem.name),
              rQty.toFixed(6),
              uCost.toFixed(4),
              totalRecVal.toFixed(dec),
              cWh,
              jeId,
            ]
          );

          byproductsCreditWip = byproductsCreditWip.add(totalRecVal);
        }

        const compAdd = receiptType === 'COMPLETED' ? qtyRcv : ErpDecimal.zero(6);
        const rejAdd = receiptType === 'REJECTED' ? qtyRcv : ErpDecimal.zero(6);

        await client.query(
          `UPDATE prod_orders
           SET completed_qty = completed_qty + $3,
               rejected_qty = rejected_qty + $4,
               actual_product_cost_lc = actual_product_cost_lc + $5,
               wip_balance_lc = wip_balance_lc - $5,
               updated_at = NOW(),
               version = version + 1
           WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, docEntry, compAdd.toFixed(6), rejAdd.toFixed(6), byproductsCreditWip.toFixed(dec)]
        );
        await client.query(
          `UPDATE prod_transactions SET total_value_lc = $3, journal_entry_id = $4 WHERE trans_entry = $1 AND company_id = $2`,
          [transEntry, ctx.companyId, byproductsCreditWip.toFixed(dec), mainJeId]
        );

        let closedDetail = null;
        if (input.autoCloseIfFullyReceived && prevTotalRcv.add(qtyRcv).gte(plannedOrdQty)) {
          closedDetail = await this.closeOrderInTx(client, ctx, docEntry, { closingDate: postingDate });
        }

        return {
          transEntry,
          objType: 59,
          receivedTotalValueLc: byproductsCreditWip.toFixed(dec),
          byproductsValueLc: '0',
          backflushItemCostLc: '0',
          backflushResourceCostLc: '0',
          order: closedDetail ?? (await this.loadOrderDetailInTx(client, ctx.companyId, docEntry)),
        };
      }

      // A) BACKFLUSH AUTOMÁTICO ATÓMICO (antes de valorar el producto recibido — Sección 3.3 B & 3.4)
      for (const ol of orderLinesRes.rows) {
        if (String(ol.issue_method) !== 'BACKFLUSH') continue;
        const plannedLn = ErpDecimal.from(String(ol.planned_qty ?? 0), 6);
        if (plannedLn.lte(0)) continue;

        const bfQtyStr = computeBackflushQtyForReceipt({
          baseQty: String(ol.base_qty ?? 0),
          scrapPct: String(ol.scrap_pct ?? 0),
          additionalQty: String(ol.additional_qty ?? 0),
          qtyReceivedNow: qtyRcv.toFixed(6),
          prevCompletedPlusRejected: prevTotalRcv.toFixed(6),
        });
        const bfQty = ErpDecimal.from(bfQtyStr, 6);
        if (bfQty.lte(0)) continue;

        if (ol.line_type === 'ITEM' && ol.item_id) {
          const item = await this.resolveItemInTx(client, ctx.companyId, { itemId: Number(ol.item_id) }, true);
          const batchProvided = input.componentBatches?.[String(item.item_code)] ?? null;
          if (Boolean(item.manage_by_batches) && !batchProvided) {
            throw new Mod11ApiError(
              422,
              'PROD_BACKFLUSH_ALLOCATION_REQUIRED',
              `El componente ${item.item_code} requiere asignación explícita de lote para Backflush.`
            );
          }

          const unitCost =
            String(item.valuation_method) === 'STANDARD' && Number(item.standard_cost_lc) > 0
              ? ErpDecimal.from(String(item.standard_cost_lc), 4)
              : ErpDecimal.from(String(item.avg_cost_pyg || item.standard_cost_lc || 0), 4);
          const costLc = bfQty.mul(unitCost, dec, 'HALF_UP');
          const cWh = String(ol.warehouse_code || wh);
          const lineIssued = ErpDecimal.from(String(ol.issued_qty ?? 0), 6);
          const openComm = plannedLn.sub(lineIssued);
          const commRel = openComm.gt(0) ? (bfQty.lt(openComm) ? bfQty : openComm) : ErpDecimal.zero(6);

          let bfJeId: number | null = null;
          if (settings.usePerpetualInventory && costLc.gt(0)) {
            bfJeId = await this.postProdJeInTx(client, ctx, {
              postingDate,
              memo: `Backflush Material ${item.item_code} Orden ${order.doc_num_formatted}`,
              sourceObjType: 59,
              sourceDocEntry: docEntry,
              lines: [
                {
                  accountCode: String(ol.wip_account_code || item.wip_account_code || '1.1.04.002'),
                  debitLc: costLc.toFixed(dec),
                  creditLc: '0',
                  lineMemo: `Backflush MP ${item.item_code} -> WIP`,
                  dim1Code: ol.dim1_code ? String(ol.dim1_code) : null,
                },
                {
                  accountCode: String(item.inventory_account_code || '1.1.04.001'),
                  debitLc: '0',
                  creditLc: costLc.toFixed(dec),
                  lineMemo: `Consumo Automático ${item.item_code}`,
                  dim1Code: ol.dim1_code ? String(ol.dim1_code) : null,
                },
              ],
            });
            mainJeId = mainJeId ?? bfJeId;
          }

          await this.mutateItemInventoryInTx(client, {
            companyId: ctx.companyId,
            itemId: Number(item.item_id),
            outQty: bfQty.toFixed(6),
            committedDelta: commRel.negate().toFixed(6),
            valueDeltaLc: costLc.negate().toFixed(dec),
            objType: 60,
            docEntry: transEntry,
            docNum: transNum,
            lineNum: txLineCounter,
            sourceProdOrderId: docEntry,
            warehouseCode: cWh,
            batchNumber: batchProvided,
            jeId: bfJeId,
            postingDate,
            decimals: dec,
          });

          if (batchProvided) {
            await client.query(
              `INSERT INTO prod_batch_serial_log (
                 company_id, batch_number, item_id, item_code, item_name,
                 direction, quantity, warehouse_code,
                 source_obj_type, source_doc_entry, source_prod_order_id, posting_date
               ) VALUES ($1, $2, $3, $4, $5, 'OUT', $6, $7, 60, $8, $9, $10::DATE)`,
              [
                ctx.companyId,
                batchProvided.trim(),
                Number(item.item_id),
                String(item.item_code),
                String(item.name),
                bfQty.toFixed(6),
                cWh,
                transEntry,
                docEntry,
                postingDate,
              ]
            );
          }

          await client.query(
            `UPDATE prod_order_lines
             SET issued_qty = issued_qty + $3,
                 actual_issued_cost_lc = actual_issued_cost_lc + $4
             WHERE doc_entry = $1 AND line_num = $2`,
            [docEntry, Number(ol.line_num), bfQty.toFixed(6), costLc.toFixed(dec)]
          );

          await client.query(
            `INSERT INTO prod_transaction_lines (
               trans_entry, line_num, company_id, prod_order_entry, order_line_num, line_type,
               item_id, item_code, description, quantity, unit_cost_lc, total_cost_lc, warehouse_code, batch_number, journal_entry_id
             ) VALUES ($1, $2, $3, $4, $5, 'ITEM', $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
            [
              transEntry,
              txLineCounter++,
              ctx.companyId,
              docEntry,
              Number(ol.line_num),
              Number(item.item_id),
              String(item.item_code),
              String(item.name),
              bfQty.toFixed(6),
              unitCost.toFixed(4),
              costLc.toFixed(dec),
              cWh,
              batchProvided,
              bfJeId,
            ]
          );

          addedItemWip = addedItemWip.add(costLc);
        } else if (ol.line_type === 'RESOURCE' && ol.resource_id) {
          const rsc = await this.resolveResourceInTx(client, ctx.companyId, { resourceId: Number(ol.resource_id) });
          const cWh = String(ol.warehouse_code || wh);
          const consumed = await this.resources.consumeResourceCapacityInTx(client, ctx, {
            resourceId: Number(rsc.resource_id),
            warehouseCode: cWh,
            postingDate,
            consumedQty: bfQty.toFixed(6),
            prodOrderEntry: docEntry,
            prodLineNum: Number(ol.line_num),
            sourceObjType: 59,
            wipAccountCode: ol.wip_account_code ? String(ol.wip_account_code) : null,
            remarks: `Backflush Recurso ${rsc.resource_code} -> Orden ${order.doc_num_formatted}`,
            skipJournal: !settings.usePerpetualInventory,
          });
          const rscCost = ErpDecimal.from(consumed.wipDebitLc, dec);
          mainJeId = mainJeId ?? consumed.journalEntryId;

          await client.query(
            `UPDATE prod_order_lines
             SET issued_qty = issued_qty + $3,
                 actual_issued_cost_lc = actual_issued_cost_lc + $4
             WHERE doc_entry = $1 AND line_num = $2`,
            [docEntry, Number(ol.line_num), bfQty.toFixed(6), rscCost.toFixed(dec)]
          );

          await client.query(
            `INSERT INTO prod_transaction_lines (
               trans_entry, line_num, company_id, prod_order_entry, order_line_num, line_type,
               resource_id, resource_code, description, quantity, unit_cost_lc, total_cost_lc, warehouse_code, journal_entry_id
             ) VALUES ($1, $2, $3, $4, $5, 'RESOURCE', $6, $7, $8, $9, $10, $11, $12, $13)`,
            [
              transEntry,
              txLineCounter++,
              ctx.companyId,
              docEntry,
              Number(ol.line_num),
              Number(rsc.resource_id),
              String(rsc.resource_code),
              String(rsc.resource_name),
              bfQty.toFixed(6),
              String(rsc.total_std_cost_lc ?? 0),
              rscCost.toFixed(dec),
              cWh,
              consumed.journalEntryId,
            ]
          );

          addedRscWip = addedRscWip.add(rscCost);
        }
      }

      // Actualizar WIP de materiales + recursos backflush en cabecera antes de valorar Producto Terminado / Subproductos
      let runningWipBalance = ErpDecimal.from(String(order.wip_balance_lc ?? 0), dec)
        .add(addedItemWip)
        .add(addedRscWip);

      // B) SUBPRODUCTOS (Líneas con planned_qty < 0 o payload explícito byProducts)
      const byProductsToReceive: Mod11ReceiptByProductInput[] = input.byProducts?.length
        ? input.byProducts
        : orderLinesRes.rows
            .filter((ol) => ol.line_type === 'ITEM' && Number(ol.planned_qty) < 0 && String(ol.issue_method) === 'BACKFLUSH')
            .map((ol) => ({
              lineNum: Number(ol.line_num),
              itemCode: String(ol.item_code),
              quantity: ErpDecimal.from(String(ol.base_qty), 6).abs().mul(qtyRcv, 6, 'HALF_UP').toFixed(6),
              warehouseCode: String(ol.warehouse_code || wh),
            }));

      for (const bp of byProductsToReceive) {
        const bpQty = ErpDecimal.from(bp.quantity, 6);
        if (bpQty.lte(0)) continue;
        const matchedBpLine =
          bp.lineNum !== undefined
            ? orderLinesRes.rows.find((ol) => Number(ol.line_num) === Number(bp.lineNum))
            : orderLinesRes.rows.find((ol) => bp.itemCode && String(ol.item_code) === bp.itemCode.trim());
        const bpItem = await this.resolveItemInTx(
          client,
          ctx.companyId,
          {
            itemId: matchedBpLine?.item_id ? Number(matchedBpLine.item_id) : null,
            itemCode: bp.itemCode ?? (matchedBpLine?.item_code ? String(matchedBpLine.item_code) : null),
          },
          true
        );

        const bpUnitCost =
          bp.unitCostLc !== undefined && bp.unitCostLc !== null
            ? ErpDecimal.from(bp.unitCostLc, 4)
            : Number(bpItem.standard_cost_lc) > 0
              ? ErpDecimal.from(String(bpItem.standard_cost_lc), 4)
              : ErpDecimal.from(String(bpItem.avg_cost_pyg || bpItem.unit_price_pyg || 0), 4);
        const bpTotalVal = bpQty.mul(bpUnitCost, dec, 'HALF_UP');
        const bpWh = bp.warehouseCode?.trim() || wh;

        let bpJeId: number | null = null;
        if (settings.usePerpetualInventory && bpTotalVal.gt(0)) {
          bpJeId = await this.postProdJeInTx(client, ctx, {
            postingDate,
            memo: `Subproducto ${bpItem.item_code} Orden ${order.doc_num_formatted}`,
            sourceObjType: 59,
            sourceDocEntry: docEntry,
            lines: [
              {
                accountCode: String(bpItem.inventory_account_code || '1.1.04.001'),
                debitLc: bpTotalVal.toFixed(dec),
                creditLc: '0',
                lineMemo: `Ingreso Subproducto ${bpItem.item_code}`,
              },
              {
                accountCode: String(matchedBpLine?.wip_account_code || bpItem.wip_account_code || '1.1.04.002'),
                debitLc: '0',
                creditLc: bpTotalVal.toFixed(dec),
                lineMemo: `Crédito WIP por Subproducto ${bpItem.item_code}`,
              },
            ],
          });
          mainJeId = mainJeId ?? bpJeId;
        }

        await this.mutateItemInventoryInTx(client, {
          companyId: ctx.companyId,
          itemId: Number(bpItem.item_id),
          inQty: bpQty.toFixed(6),
          valueDeltaLc: bpTotalVal.toFixed(dec),
          objType: 59,
          docEntry: transEntry,
          docNum: transNum,
          lineNum: txLineCounter,
          sourceProdOrderId: docEntry,
          warehouseCode: bpWh,
          batchNumber: bp.batchNumber ?? null,
          jeId: bpJeId,
          postingDate,
          decimals: dec,
        });

        if (matchedBpLine) {
          await client.query(
            `UPDATE prod_order_lines
             SET issued_qty = issued_qty - $3,
                 actual_issued_cost_lc = actual_issued_cost_lc - $4
             WHERE doc_entry = $1 AND line_num = $2`,
            [docEntry, Number(matchedBpLine.line_num), bpQty.toFixed(6), bpTotalVal.toFixed(dec)]
          );
        }

        await client.query(
          `INSERT INTO prod_transaction_lines (
             trans_entry, line_num, company_id, prod_order_entry, order_line_num, line_type,
             item_id, item_code, description, quantity, unit_cost_lc, total_cost_lc, warehouse_code, batch_number, journal_entry_id
           ) VALUES ($1, $2, $3, $4, $5, 'BYPRODUCT', $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            transEntry,
            txLineCounter++,
            ctx.companyId,
            docEntry,
            matchedBpLine ? Number(matchedBpLine.line_num) : null,
            Number(bpItem.item_id),
            String(bpItem.item_code),
            String(bpItem.name),
            bpQty.toFixed(6),
            bpUnitCost.toFixed(4),
            bpTotalVal.toFixed(dec),
            bpWh,
            bp.batchNumber ?? null,
            bpJeId,
          ]
        );

        byproductsCreditWip = byproductsCreditWip.add(bpTotalVal);
        runningWipBalance = runningWipBalance.sub(bpTotalVal);
      }

      // C) PRODUCTO TERMINADO PRINCIPAL
      const parentItem = await this.resolveItemInTx(
        client,
        ctx.companyId,
        { itemId: Number(order.parent_item_id) },
        true
      );
      const valMethod = String(parentItem.valuation_method || 'MOVING_AVERAGE').toUpperCase();

      let receiptUnitCost = ErpDecimal.zero(4);
      let receiptTotalVal = ErpDecimal.zero(dec);

      if (input.manualUnitCostLc !== undefined && input.manualUnitCostLc !== null) {
        receiptUnitCost = ErpDecimal.from(input.manualUnitCostLc, 4);
        receiptTotalVal = qtyRcv.mul(receiptUnitCost, dec, 'HALF_UP');
      } else if (valMethod === 'STANDARD') {
        receiptUnitCost = ErpDecimal.from(String(parentItem.standard_cost_lc || 0), 4);
        receiptTotalVal = qtyRcv.mul(receiptUnitCost, dec, 'HALF_UP');
      } else {
        const wipAvailable = runningWipBalance.gt(0) ? runningWipBalance : ErpDecimal.zero(dec);
        if (prevTotalRcv.add(qtyRcv).gte(plannedOrdQty)) {
          receiptTotalVal = wipAvailable.round(dec, 'HALF_UP');
          receiptUnitCost = receiptTotalVal.div(qtyRcv, 4, 'HALF_UP');
        } else {
          const openPlannedUnits = plannedOrdQty.sub(prevTotalRcv);
          const remUnits = qtyRcv.gt(openPlannedUnits) ? qtyRcv : openPlannedUnits;
          receiptUnitCost = wipAvailable.div(remUnits, 4, 'HALF_UP');
          receiptTotalVal = qtyRcv.mul(receiptUnitCost, dec, 'HALF_UP');
        }
      }

      const openOrdUnits = plannedOrdQty.sub(prevTotalRcv);
      const orderedReduction = openOrdUnits.gt(0)
        ? qtyRcv.lt(openOrdUnits)
          ? qtyRcv
          : openOrdUnits
        : ErpDecimal.zero(6);

      let parentJeId: number | null = null;
      if (settings.usePerpetualInventory && receiptTotalVal.gt(0)) {
        parentJeId = await this.postProdJeInTx(client, ctx, {
          postingDate,
          memo: `Recibo Producto Terminado ${parentItem.item_code} (${order.doc_num_formatted})`,
          sourceObjType: 59,
          sourceDocEntry: docEntry,
          lines: [
            {
              accountCode: String(parentItem.inventory_account_code || '1.1.04.001'),
              debitLc: receiptTotalVal.toFixed(dec),
              creditLc: '0',
              lineMemo: `Ingreso PT ${parentItem.item_code} (${qtyRcv.toFixed(2)})`,
              dim1Code: order.dim1_code ? String(order.dim1_code) : null,
            },
            {
              accountCode: String(parentItem.wip_account_code || '1.1.04.002'),
              debitLc: '0',
              creditLc: receiptTotalVal.toFixed(dec),
              lineMemo: `Descarga WIP Orden ${order.doc_num_formatted}`,
              dim1Code: order.dim1_code ? String(order.dim1_code) : null,
            },
          ],
        });
        mainJeId = mainJeId ?? parentJeId;
      }

      const multiBatchAllocations = (input.allocations ?? []).filter((al) => Boolean(al.batchNumber?.trim()));
      const isMultiAlloc = multiBatchAllocations.length > 1;

      await this.mutateItemInventoryInTx(client, {
        companyId: ctx.companyId,
        itemId: Number(parentItem.item_id),
        inQty: qtyRcv.toFixed(6),
        orderedDelta: orderedReduction.negate().toFixed(6),
        valueDeltaLc: receiptTotalVal.toFixed(dec),
        objType: 59,
        docEntry: transEntry,
        docNum: transNum,
        lineNum: txLineCounter,
        sourceProdOrderId: docEntry,
        warehouseCode: wh,
        batchNumber: input.allocations?.[0]?.batchNumber ?? null,
        expirationDate: input.allocations?.[0]?.expirationDate ?? null,
        jeId: parentJeId,
        postingDate,
        decimals: dec,
        skipMod09Mirror: isMultiAlloc,
      });

      if (isMultiAlloc) {
        if (!orderedReduction.isZero()) {
          await mirrorCommittedOrderedDeltaToMod09InTx(client, {
            companyId: ctx.companyId,
            itemCode: String(parentItem.item_code),
            warehouseCode: wh,
            orderedDelta: orderedReduction.negate().toFixed(6),
          });
        }
        for (let idxAl = 0; idxAl < multiBatchAllocations.length; idxAl++) {
          const al = multiBatchAllocations[idxAl];
          const alQty = ErpDecimal.from(al.quantity, 6);
          if (alQty.lte(0)) continue;
          await mirrorStockDeltaToMod09InTx(client, {
            companyId: ctx.companyId,
            itemCode: String(parentItem.item_code),
            warehouseCode: wh,
            deltaQty: alQty.toFixed(6),
            unitCostLc: receiptUnitCost.toFixed(6),
            postingDate,
            moveType: 'RECEIPT',
            reasonCode: 'PROD_RECEIPT',
            objType: 59,
            docEntry: transEntry,
            docNum: transNum,
            lineNum: txLineCounter + idxAl,
            batchNumber: al.batchNumber.trim(),
            expirationDate: al.expirationDate ?? null,
            remarks: `Producción OP #${transNum} Lote ${al.batchNumber.trim()}`,
            jeId: parentJeId,
          });
        }
      }

      for (const al of input.allocations ?? []) {
        if (!al.batchNumber) continue;
        await client.query(
          `INSERT INTO prod_batch_serial_log (
             company_id, batch_number, item_id, item_code, item_name,
             direction, quantity, warehouse_code, bin_code,
             source_obj_type, source_doc_entry, source_prod_order_id,
             manufacturing_date, expiration_date, posting_date
           ) VALUES ($1, $2, $3, $4, $5, 'IN', $6, $7, $8, 59, $9, $10, $11::DATE, $12::DATE, $13::DATE)`,
          [
            ctx.companyId,
            al.batchNumber.trim(),
            Number(parentItem.item_id),
            String(parentItem.item_code),
            String(parentItem.name),
            ErpDecimal.from(al.quantity, 6).toFixed(6),
            wh,
            al.binCode ?? null,
            transEntry,
            docEntry,
            al.manufacturingDate ?? null,
            al.expirationDate ?? null,
            postingDate,
          ]
        );
      }

      await client.query(
        `INSERT INTO prod_transaction_lines (
           trans_entry, line_num, company_id, prod_order_entry, line_type,
           item_id, item_code, description, quantity, unit_cost_lc, total_cost_lc,
           warehouse_code, batch_number, bin_code, journal_entry_id
         ) VALUES ($1, $2, $3, $4, 'PARENT_ITEM', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          transEntry,
          txLineCounter++,
          ctx.companyId,
          docEntry,
          Number(parentItem.item_id),
          String(parentItem.item_code),
          String(parentItem.name),
          qtyRcv.toFixed(6),
          receiptUnitCost.toFixed(4),
          receiptTotalVal.toFixed(dec),
          wh,
          input.allocations?.[0]?.batchNumber ?? null,
          input.allocations?.[0]?.binCode ?? null,
          parentJeId,
        ]
      );

      runningWipBalance = runningWipBalance.sub(receiptTotalVal);
      const compAdd = receiptType === 'COMPLETED' ? qtyRcv : ErpDecimal.zero(6);
      const rejAdd = receiptType === 'REJECTED' ? qtyRcv : ErpDecimal.zero(6);

      await client.query(
        `UPDATE prod_orders
         SET completed_qty = completed_qty + $3,
             rejected_qty = rejected_qty + $4,
             actual_item_comp_cost_lc = actual_item_comp_cost_lc + $5,
             actual_resource_cost_lc = actual_resource_cost_lc + $6,
             actual_product_cost_lc = actual_product_cost_lc + $7,
             actual_byproduct_cost_lc = actual_byproduct_cost_lc + $8,
             wip_balance_lc = (actual_item_comp_cost_lc + $5 + actual_resource_cost_lc + $6 + actual_additional_cost_lc)
                              - (actual_product_cost_lc + $7 + actual_byproduct_cost_lc + $8),
             updated_at = NOW(),
             version = version + 1
         WHERE company_id = $1 AND doc_entry = $2`,
        [
          ctx.companyId,
          docEntry,
          compAdd.toFixed(6),
          rejAdd.toFixed(6),
          addedItemWip.toFixed(dec),
          addedRscWip.toFixed(dec),
          receiptTotalVal.toFixed(dec),
          byproductsCreditWip.toFixed(dec),
        ]
      );

      await client.query(
        `UPDATE prod_transactions SET total_value_lc = $3, journal_entry_id = $4 WHERE trans_entry = $1 AND company_id = $2`,
        [transEntry, ctx.companyId, receiptTotalVal.add(byproductsCreditWip).toFixed(dec), mainJeId]
      );

      let closedDetail = null;
      if (input.autoCloseIfFullyReceived && prevTotalRcv.add(qtyRcv).gte(plannedOrdQty)) {
        closedDetail = await this.closeOrderInTx(client, ctx, docEntry, { closingDate: postingDate });
      }

      return {
        transEntry,
        objType: 59,
        receivedTotalValueLc: receiptTotalVal.toFixed(dec),
        receivedUnitCostLc: receiptUnitCost.toFixed(4),
        byproductsValueLc: byproductsCreditWip.toFixed(dec),
        backflushItemCostLc: addedItemWip.toFixed(dec),
        backflushResourceCostLc: addedRscWip.toFixed(dec),
        wipBalanceAfterLc: runningWipBalance.toFixed(dec),
        order: closedDetail ?? (await this.loadOrderDetailInTx(client, ctx.companyId, docEntry)),
      };
    });
  }

  // --------------------------------------------------------------------------
  // 4. Cierre de Orden y Liquidación Exacta de Varianzas WIP (Sección 3.5)
  // --------------------------------------------------------------------------

  async closeOrder(
    ctx: Mod02Context,
    docEntry: number,
    input: { closingDate?: string } = {}
  ) {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.closeOrderInTx(client, ctx, docEntry, input)
    );
  }

  private async closeOrderInTx(
    client: PoolClient,
    ctx: Mod02Context,
    docEntry: number,
    input: { closingDate?: string } = {}
  ) {
    const settings = await this.getCompanySettingsProdInTx(client, ctx.companyId);
    const dec = settings.decimalsAmounts;
    const closingDate = input.closingDate ?? new Date().toISOString().slice(0, 10);

    const hdrRes = await client.query(
      `SELECT * FROM prod_orders WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
      [ctx.companyId, docEntry]
    );
    if (!hdrRes.rows.length) {
      throw new Mod11ApiError(404, 'PROD_ORDER_NOT_FOUND', `Orden #${docEntry} no encontrada.`);
    }
    const order = hdrRes.rows[0];
    if (String(order.status) !== 'RELEASED') {
      throw new Mod11ApiError(
        409,
        'PROD_INVALID_TRANSITION',
        `Solo se puede cerrar una orden en estado RELEASED (actual: ${order.status}).`
      );
    }

    const orderType = String(order.order_type) as ProdOrderType;
    const plannedOrd = ErpDecimal.from(String(order.planned_qty), 6);
    const completed = ErpDecimal.from(String(order.completed_qty), 6);
    const rejected = ErpDecimal.from(String(order.rejected_qty), 6);
    const openParent = plannedOrd.sub(completed).sub(rejected);

    // 1) Liberar remanentes de ordered_qty / committed_qty y capacidades
    if (openParent.gt(0)) {
      const parentCol = orderType === 'DISASSEMBLY' ? 'qty_committed' : 'qty_ordered';
      await client.query(
        `UPDATE demo_items SET ${parentCol} = GREATEST(0, ${parentCol} - $3) WHERE company_id = $1 AND item_id = $2`,
        [ctx.companyId, Number(order.parent_item_id), openParent.toFixed(6)]
      );
      await mirrorCommittedOrderedDeltaToMod09InTx(client, {
        companyId: ctx.companyId,
        itemCode: String(order.parent_item_code),
        warehouseCode: String(order.warehouse_code),
        ...(orderType === 'DISASSEMBLY'
          ? { committedDelta: openParent.negate().toFixed(6) }
          : { orderedDelta: openParent.negate().toFixed(6) }),
      });
    }

    const linesRes = await client.query(
      `SELECT * FROM prod_order_lines WHERE company_id = $1 AND doc_entry = $2`,
      [ctx.companyId, docEntry]
    );
    const lineCol = orderType === 'DISASSEMBLY' ? 'qty_ordered' : 'qty_committed';
    for (const ln of linesRes.rows) {
      if (ln.line_type === 'ITEM' && ln.item_id) {
        const rem = ErpDecimal.from(String(ln.planned_qty ?? 0), 6).sub(
          ErpDecimal.from(String(ln.issued_qty ?? 0), 6)
        );
        if (rem.gt(0)) {
          await client.query(
            `UPDATE demo_items SET ${lineCol} = GREATEST(0, ${lineCol} - $3) WHERE company_id = $1 AND item_id = $2`,
            [ctx.companyId, Number(ln.item_id), rem.toFixed(6)]
          );
          if (ln.item_code) {
            await mirrorCommittedOrderedDeltaToMod09InTx(client, {
              companyId: ctx.companyId,
              itemCode: String(ln.item_code),
              warehouseCode: String(ln.warehouse_code || order.warehouse_code),
              ...(orderType === 'DISASSEMBLY'
                ? { orderedDelta: rem.negate().toFixed(6) }
                : { committedDelta: rem.negate().toFixed(6) }),
            });
          }
        }
      }
    }

    await this.resources.releaseRemainingResourceCommitmentsInTx(client, ctx, docEntry);

    // 2) Calcular WIP exacto vivo y liquidar Varianzas a 0.0000
    const wipBalance = ErpDecimal.from(String(order.actual_item_comp_cost_lc), dec)
      .add(ErpDecimal.from(String(order.actual_resource_cost_lc), dec))
      .add(ErpDecimal.from(String(order.actual_additional_cost_lc), dec))
      .sub(ErpDecimal.from(String(order.actual_product_cost_lc), dec))
      .sub(ErpDecimal.from(String(order.actual_byproduct_cost_lc), dec));

    const parentItem = await this.resolveItemInTx(
      client,
      ctx.companyId,
      { itemId: Number(order.parent_item_id) },
      true
    );

    let closingJeId: number | null = null;
    if (!wipBalance.isZero()) {
      const split =
        orderType === 'DISASSEMBLY'
          ? { inventoryRevalLc: ErpDecimal.zero(dec).toFixed(dec), varianceExpenseLc: wipBalance.toFixed(dec) }
          : computeWipVarianceSplit({
              wipBalanceLc: wipBalance.toFixed(dec),
              valuationMethod: String(parentItem.valuation_method || 'MOVING_AVERAGE'),
              completedQty: completed.toFixed(6),
              qtyStillInStock: String(parentItem.qty_on_hand ?? '0'),
              decimals: dec,
            });

      const invReval = ErpDecimal.from(split.inventoryRevalLc, dec);
      const varExp = ErpDecimal.from(split.varianceExpenseLc, dec);
      const wipAcct = String(parentItem.wip_account_code || '1.1.04.002');
      const invAcct = String(parentItem.inventory_account_code || '1.1.04.001');
      const varAcct = String(parentItem.wip_variance_account_code || '5.1.04.001');

      if (settings.usePerpetualInventory) {
        const jeLines: Array<{ accountCode: string; debitLc: string; creditLc: string; lineMemo: string }> = [];

        if (!invReval.isZero()) {
          jeLines.push({
            accountCode: invAcct,
            debitLc: invReval.gt(0) ? invReval.toFixed(dec) : '0',
            creditLc: invReval.lt(0) ? invReval.abs().toFixed(dec) : '0',
            lineMemo: `Revalorización Inventario Cierre ${order.doc_num_formatted}`,
          });
        }
        if (!varExp.isZero()) {
          jeLines.push({
            accountCode: varAcct,
            debitLc: varExp.gt(0) ? varExp.toFixed(dec) : '0',
            creditLc: varExp.lt(0) ? varExp.abs().toFixed(dec) : '0',
            lineMemo: `Liquidación Varianza WIP ${order.doc_num_formatted}`,
          });
        }
        jeLines.push({
          accountCode: wipAcct,
          debitLc: wipBalance.lt(0) ? wipBalance.abs().toFixed(dec) : '0',
          creditLc: wipBalance.gt(0) ? wipBalance.toFixed(dec) : '0',
          lineMemo: `Cierre Saldo WIP Orden ${order.doc_num_formatted}`,
        });

        closingJeId = await this.postProdJeInTx(client, ctx, {
          postingDate: closingDate,
          memo: `Cierre Orden Fabricación ${order.doc_num_formatted} — Liquidación WIP`,
          sourceObjType: 202,
          sourceDocEntry: docEntry,
          lines: jeLines,
        });
      }

      if (!invReval.isZero()) {
        await this.mutateItemInventoryInTx(client, {
          companyId: ctx.companyId,
          itemId: Number(parentItem.item_id),
          inQty: '0',
          outQty: '0',
          valueDeltaLc: invReval.toFixed(dec),
          objType: 202,
          docEntry,
          docNum: Number(order.doc_num),
          lineNum: 0,
          sourceProdOrderId: docEntry,
          warehouseCode: String(order.warehouse_code),
          jeId: closingJeId,
          postingDate: closingDate,
          decimals: dec,
        });
      }
    }

    await client.query(
      `UPDATE prod_orders
       SET status = 'CLOSED',
           closing_date = $3::DATE,
           total_variance_lc = $4,
           wip_balance_lc = 0,
           closing_journal_entry_id = $5,
           updated_at = NOW(),
           updated_by = $6,
           version = version + 1
       WHERE company_id = $1 AND doc_entry = $2`,
      [ctx.companyId, docEntry, closingDate, wipBalance.toFixed(dec), closingJeId, ctx.userId]
    );

    return this.loadOrderDetailInTx(client, ctx.companyId, docEntry);
  }

  async getOrderCostSummary(ctx: Mod02Context, docEntry: number) {
    const order = await this.getOrderDetail(ctx, docEntry);
    return {
      docEntry: order.doc_entry,
      docNumFormatted: order.doc_num_formatted,
      status: order.status,
      orderType: order.order_type,
      parentItemCode: order.parent_item_code,
      plannedQty: order.planned_qty,
      completedQty: order.completed_qty,
      rejectedQty: order.rejected_qty,
      actualItemCompCostLc: order.actual_item_comp_cost_lc,
      actualResourceCostLc: order.actual_resource_cost_lc,
      actualAdditionalCostLc: order.actual_additional_cost_lc,
      actualProductCostLc: order.actual_product_cost_lc,
      actualByproductCostLc: order.actual_byproduct_cost_lc,
      wipBalanceLc: order.wip_balance_lc,
      totalVarianceLc: order.total_variance_lc,
      closingJournalEntryId: order.closing_journal_entry_id,
      lines: order.lines,
    };
  }

  // --------------------------------------------------------------------------
  // 5. Trazabilidad Bidireccional de Lotes (Genealogía Recall) e Informes
  // --------------------------------------------------------------------------

  async recordBatchMovement(
    ctx: Mod02Context,
    input: {
      batchNumber: string;
      itemCode: string;
      direction: 'IN' | 'OUT';
      quantity: string | number;
      warehouseCode?: string;
      binCode?: string | null;
      sourceObjType: number;
      sourceDocEntry?: number;
      sourceProdOrderId?: number | null;
      bpCode?: string | null;
      bpName?: string | null;
      postingDate?: string;
      adjustStock?: boolean;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await this.getCompanySettingsProdInTx(client, ctx.companyId);
      const item = await this.resolveItemInTx(client, ctx.companyId, { itemCode: input.itemCode }, true);
      const qty = ErpDecimal.from(input.quantity, 6);
      const postingDate = input.postingDate ?? new Date().toISOString().slice(0, 10);
      const wh = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId, input.warehouseCode);

      if (input.adjustStock) {
        const unitCost = ErpDecimal.from(String(item.avg_cost_pyg || item.standard_cost_lc || 0), 4);
        const valDelta = qty.mul(unitCost, settings.decimalsAmounts, 'HALF_UP');
        await this.mutateItemInventoryInTx(client, {
          companyId: ctx.companyId,
          itemId: Number(item.item_id),
          inQty: input.direction === 'IN' ? qty.toFixed(6) : '0',
          outQty: input.direction === 'OUT' ? qty.toFixed(6) : '0',
          valueDeltaLc: input.direction === 'IN' ? valDelta.toFixed(settings.decimalsAmounts) : valDelta.negate().toFixed(settings.decimalsAmounts),
          objType: input.sourceObjType,
          docEntry: input.sourceDocEntry ?? 0,
          docNum: input.sourceDocEntry ?? 0,
          lineNum: 0,
          sourceProdOrderId: input.sourceProdOrderId ?? null,
          warehouseCode: wh,
          jeId: null,
          postingDate,
          decimals: settings.decimalsAmounts,
        });
      }

      const r = await client.query(
        `INSERT INTO prod_batch_serial_log (
           company_id, batch_number, item_id, item_code, item_name,
           direction, quantity, warehouse_code, bin_code,
           source_obj_type, source_doc_entry, source_prod_order_id,
           bp_code, bp_name, posting_date
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::DATE)
         RETURNING *`,
        [
          ctx.companyId,
          input.batchNumber.trim(),
          Number(item.item_id),
          String(item.item_code),
          String(item.name),
          input.direction,
          qty.toFixed(6),
          wh,
          input.binCode ?? null,
          input.sourceObjType,
          input.sourceDocEntry ?? 0,
          input.sourceProdOrderId ?? null,
          input.bpCode ?? null,
          input.bpName ?? null,
          postingDate,
        ]
      );
      return r.rows[0];
    });
  }

  async getBatchGenealogy(ctx: Mod02Context, batchNumber: string) {
    await this.ensureCompanyProductionBootstrapped(ctx);
    const batch = batchNumber.trim();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const seedEvents = await client.query(
        `SELECT * FROM prod_batch_serial_log WHERE company_id = $1 AND batch_number = $2 ORDER BY log_id ASC`,
        [ctx.companyId, batch]
      );

      const prodOrderIds = new Set<number>();
      for (const ev of seedEvents.rows) {
        if (ev.source_prod_order_id) prodOrderIds.add(Number(ev.source_prod_order_id));
      }

      // Expandir recursivamente si hay múltiples etapas o lotes vinculados a las mismas órdenes
      const allBatchNumbers = new Set<string>([batch]);
      if (prodOrderIds.size > 0) {
        const linkedEvents = await client.query(
          `SELECT * FROM prod_batch_serial_log
           WHERE company_id = $1 AND source_prod_order_id = ANY($2::bigint[])
           ORDER BY log_id ASC`,
          [ctx.companyId, Array.from(prodOrderIds)]
        );
        for (const le of linkedEvents.rows) {
          allBatchNumbers.add(String(le.batch_number));
        }
      }

      const fullTimelineRes = await client.query(
        `SELECT l.*, o.doc_num_formatted AS prod_order_num, o.parent_item_code AS prod_parent_code
         FROM prod_batch_serial_log l
         LEFT JOIN prod_orders o ON o.company_id = l.company_id AND o.doc_entry = l.source_prod_order_id
         WHERE l.company_id = $1 AND l.batch_number = ANY($2::varchar[])
         ORDER BY l.posting_date ASC, l.log_id ASC`,
        [ctx.companyId, Array.from(allBatchNumbers)]
      );

      const events = fullTimelineRes.rows;
      const suppliers = Array.from(
        new Set(
          events
            .filter((e) => e.direction === 'IN' && !e.source_prod_order_id && e.bp_code)
            .map((e) => `${e.bp_code}${e.bp_name ? ` (${e.bp_name})` : ''}`)
        )
      );
      const customers = Array.from(
        new Set(
          events
            .filter((e) => e.direction === 'OUT' && !e.source_prod_order_id && e.bp_code)
            .map((e) => `${e.bp_code}${e.bp_name ? ` (${e.bp_name})` : ''}`)
        )
      );
      const orders = Array.from(
        new Set(events.filter((e) => e.prod_order_num).map((e) => String(e.prod_order_num)))
      );

      return {
        batchNumber: batch,
        relatedBatches: Array.from(allBatchNumbers),
        suppliers,
        productionOrders: orders,
        productionOrderIds: Array.from(prodOrderIds),
        customers,
        events,
      };
    });
  }

  async getOverview(ctx: Mod02Context) {
    await this.ensureCompanyProductionBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const stages = await client.query(
        `SELECT * FROM prod_route_stages WHERE company_id = $1 ORDER BY route_stage_id ASC`,
        [ctx.companyId]
      );
      const boms = await client.query(
        `SELECT * FROM prod_bom_headers WHERE company_id = $1 ORDER BY bom_id DESC`,
        [ctx.companyId]
      );
      const orders = await client.query(
        `SELECT * FROM prod_orders WHERE company_id = $1 ORDER BY doc_entry DESC`,
        [ctx.companyId]
      );
      const txs = await client.query(
        `SELECT t.*, o.doc_num_formatted AS order_doc_num
         FROM prod_transactions t
         JOIN prod_orders o ON o.doc_entry = t.prod_order_entry
         WHERE t.company_id = $1 ORDER BY t.trans_entry DESC LIMIT 30`,
        [ctx.companyId]
      );
      const itemsRes = await client.query(
        `SELECT item_id, item_code, name, unit_measure, qty_on_hand, qty_committed, qty_ordered,
                avg_cost_pyg, standard_cost_lc, unit_price_pyg, valuation_method, is_phantom_item
         FROM demo_items WHERE company_id = $1 AND is_active = TRUE ORDER BY item_code ASC LIMIT 200`,
        [ctx.companyId]
      );
      const tblRes = await client.query<{
        has_inv_wh: boolean;
        has_mrp_wh: boolean;
        has_inv_items: boolean;
        has_inv_stock: boolean;
      }>(
        `SELECT
           to_regclass('public.inv_warehouses') IS NOT NULL AS has_inv_wh,
           to_regclass('public.mrp_warehouses') IS NOT NULL AS has_mrp_wh,
           to_regclass('public.inv_items') IS NOT NULL AS has_inv_items,
           to_regclass('public.inv_item_warehouse_stock') IS NOT NULL AS has_inv_stock`
      );
      let warehouses: Array<{ warehouseCode: string; name: string }> = [];
      if (tblRes.rows[0]?.has_inv_wh) {
        const wRes = await client.query<{ warehouse_code: string; name: string }>(
          `SELECT warehouse_code, name FROM inv_warehouses
           WHERE company_id = $1 AND is_active = TRUE
           ORDER BY warehouse_id ASC LIMIT 100`,
          [ctx.companyId]
        );
        warehouses = wRes.rows.map((w) => ({
          warehouseCode: String(w.warehouse_code),
          name: String(w.name ?? w.warehouse_code),
        }));
      }
      if (warehouses.length === 0 && tblRes.rows[0]?.has_mrp_wh) {
        const mwRes = await client.query<{ warehouse_code: string; warehouse_name: string }>(
          `SELECT warehouse_code, warehouse_name FROM mrp_warehouses
           WHERE company_id = $1 AND is_active = TRUE
           ORDER BY warehouse_code ASC LIMIT 100`,
          [ctx.companyId]
        );
        warehouses = mwRes.rows.map((w) => ({
          warehouseCode: String(w.warehouse_code),
          name: String(w.warehouse_name ?? w.warehouse_code),
        }));
      }
      let mergedItems = itemsRes.rows;
      if (tblRes.rows[0]?.has_inv_items) {
        const invRes = await client.query(
          `SELECT i.item_id, i.item_code, i.item_name AS name, COALESCE(u.uom_code, 'UN') AS unit_measure,
                  ${
                    tblRes.rows[0]?.has_inv_stock
                      ? `COALESCE((SELECT SUM(s.in_stock_qty) FROM inv_item_warehouse_stock s WHERE s.company_id = i.company_id AND s.item_id = i.item_id), 0)`
                      : '0'
                  } AS qty_on_hand,
                  0 AS qty_committed, 0 AS qty_ordered,
                  0 AS avg_cost_pyg, 0 AS standard_cost_lc, 0 AS unit_price_pyg,
                  COALESCE(i.valuation_method, 'MOVING_AVERAGE') AS valuation_method,
                  FALSE AS is_phantom_item
           FROM inv_items i
           LEFT JOIN inv_uoms u ON u.uom_id = i.inv_uom_id
           WHERE i.company_id = $1 AND i.is_active = TRUE
           ORDER BY i.item_code ASC LIMIT 200`,
          [ctx.companyId]
        );
        const byCode = new Map<string, Record<string, unknown>>();
        for (const r of itemsRes.rows) byCode.set(String(r.item_code), r);
        for (const r of invRes.rows) {
          if (!byCode.has(String(r.item_code))) {
            byCode.set(String(r.item_code), r);
          }
        }
        mergedItems = Array.from(byCode.values()).sort((a, b) =>
          String(a.item_code).localeCompare(String(b.item_code))
        );
      }
      const rscRes = await client.query(
        `SELECT resource_id, resource_code, resource_name, resource_type, uom_text, total_std_cost_lc, issue_method
         FROM rsc_master WHERE company_id = $1 AND is_active = TRUE ORDER BY resource_code ASC LIMIT 200`,
        [ctx.companyId]
      );

      const settings = await this.getCompanySettingsProdInTx(client, ctx.companyId);
      let totalWip = ErpDecimal.zero(settings.decimalsAmounts);
      let totalVar = ErpDecimal.zero(settings.decimalsAmounts);
      let planned = 0;
      let released = 0;
      let closed = 0;
      for (const o of orders.rows) {
        if (o.status === 'PLANNED') planned++;
        else if (o.status === 'RELEASED') released++;
        else if (o.status === 'CLOSED') closed++;
        totalWip = totalWip.add(ErpDecimal.from(String(o.wip_balance_lc ?? 0), settings.decimalsAmounts));
        totalVar = totalVar.add(ErpDecimal.from(String(o.total_variance_lc ?? 0), settings.decimalsAmounts));
      }

      return {
        kpis: {
          bomsCount: boms.rows.length,
          routeStagesCount: stages.rows.length,
          plannedOrders: planned,
          releasedOrders: released,
          closedOrders: closed,
          totalWipBalanceLc: totalWip.toFixed(settings.decimalsAmounts),
          totalVarianceLc: totalVar.toFixed(settings.decimalsAmounts),
        },
        routeStages: stages.rows,
        boms: boms.rows,
        orders: orders.rows,
        items: mergedItems,
        resources: rscRes.rows,
        warehouses,
        recentTransactions: txs.rows,
      };
    });
  }

  async getReport(
    ctx: Mod02Context,
    reportType: string,
    params: { parentItemCode?: string; batchNumber?: string } = {}
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyProductionBootstrapped(ctx);
    const kind = reportType.trim().toLowerCase();

    if (kind === 'bom-explosion') {
      const boms = await this.listBoms(ctx);
      const targetCode = params.parentItemCode?.trim() || (boms[0]?.parent_item_code ? String(boms[0].parent_item_code) : '');
      if (!targetCode) {
        return { reportType: kind, rows: [], explosion: null };
      }
      const explosion = await this.explodeBom(ctx, { parentItemCode: targetCode }, 1);
      return { reportType: kind, rows: explosion.nodes, explosion };
    }

    if (kind === 'batch-genealogy') {
      if (params.batchNumber?.trim()) {
        const gen = await this.getBatchGenealogy(ctx, params.batchNumber.trim());
        return { reportType: kind, genealogy: gen, rows: gen.events };
      }
      const latest = await withMod02CompanyTx(this.pool, ctx, async (client) => {
        const r = await client.query(
          `SELECT * FROM prod_batch_serial_log WHERE company_id = $1 ORDER BY log_id DESC LIMIT 50`,
          [ctx.companyId]
        );
        return r.rows;
      });
      return { reportType: kind, rows: latest };
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (kind === 'open-orders') {
        const r = await client.query(
          `SELECT doc_entry, doc_num_formatted, order_type, status, parent_item_code, parent_item_name,
                  planned_qty, completed_qty, rejected_qty, start_date, due_date, warehouse_code, wip_balance_lc,
                  ROUND(CASE WHEN planned_qty > 0 THEN ((completed_qty + rejected_qty) / planned_qty) * 100 ELSE 0 END, 2) AS progress_pct
           FROM prod_orders
           WHERE company_id = $1 AND status IN ('PLANNED', 'RELEASED')
           ORDER BY due_date ASC, doc_entry DESC`,
          [ctx.companyId]
        );
        return { reportType: kind, rows: r.rows };
      }

      if (kind === 'variance-analysis') {
        const r = await client.query(
          `SELECT doc_entry, doc_num_formatted, order_type, status, parent_item_code, parent_item_name,
                  planned_qty, completed_qty, actual_item_comp_cost_lc, actual_resource_cost_lc,
                  actual_additional_cost_lc, actual_product_cost_lc, actual_byproduct_cost_lc,
                  wip_balance_lc, total_variance_lc, closing_date
           FROM prod_orders
           WHERE company_id = $1
           ORDER BY doc_entry DESC`,
          [ctx.companyId]
        );
        return { reportType: kind, rows: r.rows };
      }

      if (kind === 'component-shortage') {
        const r = await client.query(
          `SELECT l.item_code, i.name AS item_name,
                  SUM(GREATEST(0, l.open_qty)) AS required_open_qty,
                  MAX(i.qty_on_hand) AS on_hand_qty,
                  MAX(i.qty_committed) AS committed_qty,
                  GREATEST(0, MAX(i.qty_on_hand) - MAX(i.qty_committed)) AS free_available_qty,
                  GREATEST(0, SUM(GREATEST(0, l.open_qty)) - GREATEST(0, MAX(i.qty_on_hand) - MAX(i.qty_committed))) AS shortage_qty
           FROM prod_order_lines l
           JOIN prod_orders o ON o.doc_entry = l.doc_entry
           JOIN demo_items i ON i.company_id = l.company_id AND i.item_id = l.item_id
           WHERE l.company_id = $1
             AND o.status IN ('PLANNED', 'RELEASED')
             AND l.line_type = 'ITEM'
             AND l.planned_qty > 0
           GROUP BY l.item_code, i.name
           ORDER BY shortage_qty DESC, l.item_code ASC`,
          [ctx.companyId]
        );
        return { reportType: kind, rows: r.rows };
      }

      throw new Mod11ApiError(404, 'PROD_REPORT_NOT_FOUND', `Informe '${reportType}' no soportado.`);
    });
  }

  async quickProduceOrder(
    ctx: Mod02Context,
    docEntry: number,
    input: {
      quantity?: string | number | null;
      warehouseCode?: string | null;
      batchNumber?: string | null;
      expirationDate?: string | null;
      postingDate?: string | null;
      closeWhenComplete?: boolean;
      componentBatches?: Record<string, string>;
      remarks?: string | null;
    } = {}
  ) {
    await this.ensureCompanyProductionBootstrapped(ctx);
    const postingDate = input.postingDate?.slice(0, 10) || new Date().toISOString().slice(0, 10);

    let detail = await this.getOrderDetail(ctx, docEntry);
    const status = String(detail.status);
    if (status === 'CLOSED' || status === 'CANCELLED') {
      throw new Mod11ApiError(
        409,
        'PROD_ORDER_NOT_ACTIVE',
        `La orden #${detail.doc_num_formatted} ya está en estado ${status}.`
      );
    }

    if (status === 'PLANNED') {
      detail = await this.releaseOrder(ctx, docEntry);
    }

    const plannedQty = ErpDecimal.from(String(detail.planned_qty ?? '0'), 6);
    const completedQty = ErpDecimal.from(String(detail.completed_qty ?? '0'), 6);
    const rejectedQty = ErpDecimal.from(String(detail.rejected_qty ?? '0'), 6);
    const remainingQty = plannedQty.sub(completedQty).sub(rejectedQty);
    const qtyToProduce =
      input.quantity !== undefined && input.quantity !== null && String(input.quantity).trim() !== ''
        ? ErpDecimal.from(String(input.quantity), 6)
        : remainingQty;

    if (qtyToProduce.lte(0)) {
      throw new Mod11ApiError(
        422,
        'PROD_NOTHING_TO_PRODUCE',
        'La cantidad a producir debe ser mayor a cero.'
      );
    }

    const orderLines = (detail.lines ?? []) as Array<Record<string, unknown>>;
    const ratio = plannedQty.gt(0) ? qtyToProduce.div(plannedQty, 6) : ErpDecimal.from('1', 6);
    const manualLinesToIssue: Mod11IssueLineInput[] = [];

    for (const ol of orderLines) {
      const lType = String(ol.line_type);
      if (lType === 'TEXT' || String(ol.issue_method) !== 'MANUAL') continue;
      const linePlan = ErpDecimal.from(String(ol.planned_qty ?? '0'), 6);
      const lineIssued = ErpDecimal.from(String(ol.issued_qty ?? '0'), 6);
      const targetLineTotal = linePlan.mul(ratio, 6).add(lineIssued);
      const cappedTarget = targetLineTotal.gt(linePlan) ? linePlan : targetLineTotal;
      const deltaIssue = cappedTarget.sub(lineIssued);
      if (deltaIssue.lte(0)) continue;

      manualLinesToIssue.push({
        orderLineNum: Number(ol.line_num),
        lineType: lType as Mod11IssueLineInput['lineType'],
        itemCode: ol.item_code ? String(ol.item_code) : null,
        resourceCode: ol.resource_code ? String(ol.resource_code) : null,
        quantity: deltaIssue.toFixed(6),
        warehouseCode: ol.warehouse_code ? String(ol.warehouse_code) : String(detail.warehouse_code),
      });
    }

    if (manualLinesToIssue.length > 0) {
      await this.issueForProduction(ctx, docEntry, {
        postingDate,
        remarks: input.remarks ?? `Consumo automático orden ${detail.doc_num_formatted}`,
        lines: manualLinesToIssue,
      });
    }

    // Pre-resolver lotes FEFO para componentes BACKFLUSH con control de lote si no vinieron explícitos
    const resolvedCompBatches: Record<string, string> = { ...(input.componentBatches ?? {}) };
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const tblChk = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'inv_batch_stock' LIMIT 1`
      );
      if (!tblChk.rows.length) return;
      for (const ol of orderLines) {
        if (String(ol.line_type) !== 'ITEM' || !ol.item_code) continue;
        const code = String(ol.item_code);
        if (resolvedCompBatches[code]) continue;
        const bRes = await client.query(
          `SELECT b.batch_number
           FROM inv_batch_stock bs
           JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
           JOIN inv_items i ON i.company_id = bs.company_id AND i.item_id = bs.item_id
           WHERE bs.company_id = $1 AND i.item_code = $2 AND bs.on_hand_qty > 0 AND b.status = 'RELEASED'
           ORDER BY b.expiration_date ASC NULLS LAST, b.admission_date ASC, b.batch_id ASC LIMIT 1`,
          [ctx.companyId, code]
        );
        if (bRes.rows.length) {
          resolvedCompBatches[code] = String(bRes.rows[0].batch_number);
        }
      }
    });

    const batchNum = input.batchNumber?.trim() || null;
    const receiptRes = await this.receiptFromProduction(ctx, docEntry, {
      postingDate,
      qtyReceived: qtyToProduce.toFixed(6),
      warehouseCode: input.warehouseCode?.trim() || String(detail.warehouse_code),
      allocations: batchNum
        ? [
            {
              batchNumber: batchNum,
              expirationDate: input.expirationDate?.trim() || null,
              quantity: qtyToProduce.toFixed(6),
            },
          ]
        : undefined,
      componentBatches: resolvedCompBatches,
      autoCloseIfFullyReceived: input.closeWhenComplete !== false,
      remarks: input.remarks ?? `Producción rápida ${detail.doc_num_formatted}`,
    });

    return receiptRes;
  }
}
