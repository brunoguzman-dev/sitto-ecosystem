import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import {
  getMod02Pool,
  isoDate,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import { Mod06PurchasingPgService } from '@/modules/purchasing/mod06-postgres.service';
import { Mod11ProductionPgService } from '@/modules/production/mod11-postgres.service';
import {
  resolveDefaultWarehouseCodeInTx,
  syncMod09CatalogToOperationalInTx,
} from '@/modules/inventory/mod09-operational-sync';
import { nextAtomicDocNumInTx } from '@/modules/shared/erp-doc-sequence';
import {
  applyMrpLotSizing,
  computeLowLevelCodesAndDetectCycles,
  consumeForecastWithSalesOrders,
  generateIntelligentForecastSeries,
  Mod12ApiError,
  subtractWorkingDaysUtc,
  type BomGraphEdgeInput,
  type ForecastConsumptionMode,
  type ForecastMethod,
  type ForecastViewBucket,
  type InventoryLevelPolicy,
  type MrpOrderType,
  type MrpRunScope,
  type PoConsolidationMode,
} from './mod12-shared';

let mod12SchemaInitPromise: Promise<void> | null = null;

const MRP_DATE_COLUMNS = [
  'release_date',
  'due_date',
  'bucket_date',
  'event_date',
  'start_date',
  'end_date',
  'reference_date',
  'posting_date',
  'forecast_date',
  'historical_start_date',
  'historical_end_date',
] as const;

function normalizeMrpRowDates<T extends Record<string, unknown>>(row: T): T {
  const copy: Record<string, unknown> = { ...row };
  for (const col of MRP_DATE_COLUMNS) {
    if (copy[col] instanceof Date || (typeof copy[col] === 'string' && copy[col])) {
      copy[col] = isoDate(copy[col]);
    }
  }
  return copy as T;
}

interface TimelineEvent {
  eventDate: string;
  rawDate: string;
  isPastDue: boolean;
  flowDirection: 'SUPPLY' | 'DEMAND';
  sourceType: string;
  sourceObjType: number | null;
  sourceDocEntry: number | null;
  sourceDocNum: number | null;
  sourceLineNum: number | null;
  parentRecommendationId: number | null;
  bpCode: string | null;
  quantity: ErpDecimal;
  consumedForecastQty: ErpDecimal;
  itemCode: string;
  warehouseCode: string;
}

export class Mod12MrpPgService {
  private readonly pool: Pool;
  private readonly purchasing: Mod06PurchasingPgService;
  private readonly production: Mod11ProductionPgService;

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
    this.purchasing = new Mod06PurchasingPgService(this.pool);
    this.production = new Mod11ProductionPgService(this.pool);
  }

  getPool(): Pool {
    return this.pool;
  }

  async ensureMod12SchemaInitialized(): Promise<void> {
    if (!mod12SchemaInitPromise) {
      mod12SchemaInitPromise = (async () => {
        const chkCol = await this.pool.query(
          `SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'demo_items' AND column_name = 'planning_system'
           LIMIT 1`
        );
        const chkTbl = await this.pool.query(
          `SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'mrp_transfer_requests'
           LIMIT 1`
        );
        if (chkCol.rows.length > 0 && chkTbl.rows.length > 0) return;

        await this.production.ensureMod11SchemaInitialized();
        const ddl = readBootstrapSqlOrThrow(
          'prisma/erp_mod12_mrp.sql',
          'tablas MRP (Mod 12)'
        );
        await this.pool.query(ddl);
      })().catch((err) => {
        mod12SchemaInitPromise = null;
        throw err;
      });
    }
    await mod12SchemaInitPromise;
  }

  async ensureCompanyMrpBootstrapped(ctx: Mod02Context): Promise<void> {
    await this.ensureMod12SchemaInitialized();
    await this.production.ensureCompanyProductionBootstrapped(ctx);

    const needDemo = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const whCnt = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM mrp_warehouses WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (Number(whCnt.rows[0]?.cnt ?? 0) === 0) {
        const defaultWhs: Array<[string, string, boolean]> = [
          ['ALM-PLANTA-01', 'Almacén Planta Principal Villeta', true],
          ['ALM-CENTRAL-02', 'Centro Distribución Asunción', true],
          ['ALM-CUARENTENA', 'Almacén Cuarentena Calidad (No Neteable)', false],
        ];
        for (const [code, name, nettable] of defaultWhs) {
          await client.query(
            `INSERT INTO mrp_warehouses (company_id, warehouse_code, name, is_nettable)
             VALUES ($1, $2, $3, $4) ON CONFLICT (company_id, warehouse_code) DO NOTHING`,
            [ctx.companyId, code, name, nettable]
          );
        }
      }

      const intCnt = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM mrp_order_intervals WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (Number(intCnt.rows[0]?.cnt ?? 0) === 0) {
        await client.query(
          `INSERT INTO mrp_order_intervals (company_id, code, name, frequency_type, interval_days, day_of_week, day_of_month)
           VALUES
             ($1, 'SEMANAL-LUN', 'Semanal Lunes', 'WEEKLY', 7, 1, NULL),
             ($1, 'QUINCENAL-15', 'Cada 14 Días', 'EVERY_N_DAYS', 14, NULL, NULL),
             ($1, 'MENSUAL-01', 'Mensual Día 1', 'MONTHLY', 30, NULL, 1)
           ON CONFLICT (company_id, code) DO NOTHING`,
          [ctx.companyId]
        );
      }

      const compRes = await client.query(
        `SELECT company_code FROM adm_companies WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (String(compRes.rows[0]?.company_code ?? '') !== 'GRUPO-IND-SUR-PY') return false;
      const scCnt = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM mrp_scenarios WHERE company_id = $1`,
        [ctx.companyId]
      );
      return Number(scCnt.rows[0]?.cnt ?? 0) === 0;
    });

    if (needDemo) {
      await this.seedGrupoIndustrialSurMrpDemo(ctx);
    }
  }

  private async seedGrupoIndustrialSurMrpDemo(ctx: Mod02Context): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `UPDATE demo_items
         SET procurement_method = 'MAKE', lead_time_days = 2, min_stock_qty = 4, max_stock_qty = 12,
             min_order_qty = 2, planning_system = 'MRP'
         WHERE company_id = $1 AND item_code = 'IND-001'`,
        [ctx.companyId]
      );
      await client.query(
        `UPDATE demo_items
         SET procurement_method = 'BUY', lead_time_days = 3, min_stock_qty = 10, max_stock_qty = 50,
             preferred_vendor_code = 'P-SUR-01', planning_system = 'MRP'
         WHERE company_id = $1 AND item_code IN ('MP-CARCASA-01', 'MP-ROTOR-01', 'MP-MOTOR-15HP')`,
        [ctx.companyId]
      );
    });

    const fct = await this.createOrUpdateForecast(ctx, {
      code: 'FCT-Q4-2026',
      name: 'Previsión Bombas Industriales Q4 2026',
      forecastMethod: 'BASIC',
      viewBucket: 'MONTHLY',
      startDate: '2026-11-01',
      endDate: '2027-01-31',
      lines: [
        { itemCode: 'IND-001', warehouseCode: 'ALM-PLANTA-01', forecastDate: '2026-12-01', quantity: '14' },
        { itemCode: 'IND-001', warehouseCode: 'ALM-PLANTA-01', forecastDate: '2027-01-01', quantity: '10' },
      ],
    });

    const sc = await this.createOrUpdateScenario(ctx, {
      name: 'MRP Semanal Planta Villeta',
      description: 'Planificación maestra Bombas 15HP y abastecimiento de insumos',
      startDate: '2026-11-15',
      endDate: '2027-01-31',
      displayBucket: 'WEEKLY',
      runScope: 'BY_COMPANY',
      inventoryLevelPolicy: 'MIN_LEVEL',
      forecastId: Number(fct.forecast_id),
      considerHolidaysProd: true,
      considerHolidaysPurch: true,
      autoIncludeBomComponents: true,
      explicitItemCodes: ['IND-001'],
      itemSelectionMode: 'EXPLICIT_LIST',
    });

    await this.runScenario(ctx, Number(sc.scenario_id), { referenceDate: '2026-11-22' });
  }

  // --------------------------------------------------------------------------
  // 1. Setup: Intervalos de Pedido, Almacenes y Eventos
  // --------------------------------------------------------------------------

  async listOrderIntervals(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM mrp_order_intervals WHERE company_id = $1 ORDER BY interval_id ASC`,
        [ctx.companyId]
      );
      return r.rows;
    });
  }

  async createOrderInterval(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      frequencyType: 'EVERY_N_DAYS' | 'WEEKLY' | 'MONTHLY';
      intervalDays?: number | null;
      dayOfWeek?: number | null;
      dayOfMonth?: number | null;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    const code = input.code.trim().toUpperCase();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `INSERT INTO mrp_order_intervals (
           company_id, code, name, frequency_type, interval_days, day_of_week, day_of_month
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (company_id, code) DO UPDATE SET
           name = EXCLUDED.name,
           frequency_type = EXCLUDED.frequency_type,
           interval_days = EXCLUDED.interval_days,
           day_of_week = EXCLUDED.day_of_week,
           day_of_month = EXCLUDED.day_of_month
         RETURNING *`,
        [
          ctx.companyId,
          code,
          input.name.trim() || code,
          input.frequencyType,
          input.intervalDays ?? null,
          input.dayOfWeek ?? null,
          input.dayOfMonth ?? null,
        ]
      );
      return r.rows[0];
    });
  }

  async upsertWarehouse(
    ctx: Mod02Context,
    input: { warehouseCode: string; name?: string; isNettable?: boolean; isDropShip?: boolean }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    const code = input.warehouseCode.trim();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `INSERT INTO mrp_warehouses (company_id, warehouse_code, name, is_nettable, is_drop_ship)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (company_id, warehouse_code) DO UPDATE SET
           name = EXCLUDED.name,
           is_nettable = EXCLUDED.is_nettable,
           is_drop_ship = EXCLUDED.is_drop_ship
         RETURNING *`,
        [ctx.companyId, code, input.name?.trim() || code, input.isNettable ?? true, input.isDropShip ?? false]
      );
      return r.rows[0];
    });
  }

  async upsertItemWarehouseStock(
    ctx: Mod02Context,
    input: {
      itemCode: string;
      warehouseCode: string;
      inStockQty: string | number;
      minStockQty?: string | number;
      maxStockQty?: string | number;
      reorderPointQty?: string | number;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const itRes = await client.query(
        `SELECT item_id, item_code FROM demo_items WHERE company_id = $1 AND item_code = $2`,
        [ctx.companyId, input.itemCode.trim()]
      );
      if (!itRes.rows.length) {
        throw new Mod12ApiError(404, 'MRP_ITEM_NOT_FOUND', `Artículo ${input.itemCode} no encontrado.`);
      }
      const itemId = Number(itRes.rows[0].item_id);
      const wh = input.warehouseCode.trim();
      await client.query(
        `INSERT INTO mrp_warehouses (company_id, warehouse_code, name, is_nettable)
         VALUES ($1, $2, $3, TRUE) ON CONFLICT (company_id, warehouse_code) DO NOTHING`,
        [ctx.companyId, wh, wh]
      );
      const r = await client.query(
        `INSERT INTO mrp_item_warehouse_stock (
           company_id, item_id, item_code, warehouse_code, in_stock_qty,
           min_stock_qty, max_stock_qty, reorder_point_qty
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (company_id, item_id, warehouse_code) DO UPDATE SET
           in_stock_qty = EXCLUDED.in_stock_qty,
           min_stock_qty = EXCLUDED.min_stock_qty,
           max_stock_qty = EXCLUDED.max_stock_qty,
           reorder_point_qty = EXCLUDED.reorder_point_qty
         RETURNING *`,
        [
          ctx.companyId,
          itemId,
          String(itRes.rows[0].item_code),
          wh,
          ErpDecimal.from(input.inStockQty, 6).toFixed(6),
          ErpDecimal.from(input.minStockQty ?? 0, 6).toFixed(6),
          ErpDecimal.from(input.maxStockQty ?? 0, 6).toFixed(6),
          ErpDecimal.from(input.reorderPointQty ?? 0, 6).toFixed(6),
        ]
      );
      return r.rows[0];
    });
  }

  async recordDemandSupplyEvent(
    ctx: Mod02Context,
    input: {
      itemCode: string;
      warehouseCode?: string;
      eventDate: string;
      flowDirection: 'SUPPLY' | 'DEMAND';
      sourceType: string;
      sourceObjType?: number;
      sourceDocEntry?: number;
      sourceDocNum?: number;
      bpCode?: string | null;
      quantity: string | number;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const itRes = await client.query(
        `SELECT item_id, item_code, default_warehouse_code FROM demo_items WHERE company_id = $1 AND item_code = $2`,
        [ctx.companyId, input.itemCode.trim()]
      );
      if (!itRes.rows.length) {
        throw new Mod12ApiError(404, 'MRP_ITEM_NOT_FOUND', `Artículo ${input.itemCode} no encontrado.`);
      }
      const qty = ErpDecimal.from(input.quantity, 6);
      if (qty.lte(0)) {
        throw new Mod12ApiError(400, 'MRP_INVALID_EVENT_QTY', 'quantity debe ser > 0.');
      }
      const r = await client.query(
        `INSERT INTO mrp_demand_supply_events (
           company_id, item_id, item_code, warehouse_code, event_date,
           flow_direction, source_type, source_obj_type, source_doc_entry, source_doc_num, bp_code, quantity
         ) VALUES ($1, $2, $3, $4, $5::DATE, $6, $7, $8, $9, $10, $11, $12)
         RETURNING *`,
        [
          ctx.companyId,
          Number(itRes.rows[0].item_id),
          String(itRes.rows[0].item_code),
          input.warehouseCode?.trim() ||
            String(itRes.rows[0].default_warehouse_code || '').trim() ||
            (await resolveDefaultWarehouseCodeInTx(client, ctx.companyId)),
          input.eventDate.slice(0, 10),
          input.flowDirection,
          input.sourceType,
          input.sourceObjType ?? (input.flowDirection === 'DEMAND' ? 17 : 22),
          input.sourceDocEntry ?? 0,
          input.sourceDocNum ?? 0,
          input.bpCode ?? null,
          qty.toFixed(6),
        ]
      );
      return r.rows[0];
    });
  }

  // --------------------------------------------------------------------------
  // 2. Previsiones de Demanda (ObjType 198 — Básica e Inteligente TESM/LRDTS)
  // --------------------------------------------------------------------------

  async listForecasts(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hdrs = await client.query(
        `SELECT * FROM mrp_forecasts WHERE company_id = $1 ORDER BY forecast_id DESC`,
        [ctx.companyId]
      );
      const lines = await client.query(
        `SELECT * FROM mrp_forecast_lines WHERE company_id = $1 ORDER BY forecast_id DESC, forecast_date ASC, line_num ASC`,
        [ctx.companyId]
      );
      const byFct = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lines.rows) {
        const fid = Number(l.forecast_id);
        const arr = byFct.get(fid) ?? [];
        arr.push(normalizeMrpRowDates(l));
        byFct.set(fid, arr);
      }
      return hdrs.rows.map((h) => ({ ...normalizeMrpRowDates(h), lines: byFct.get(Number(h.forecast_id)) ?? [] }));
    });
  }

  async createOrUpdateForecast(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      forecastMethod?: ForecastMethod;
      viewBucket?: ForecastViewBucket;
      startDate: string;
      endDate: string;
      growthFactorPct?: string | number;
      outlierSensitivityPct?: string | number;
      accuracyMapePct?: string | number | null;
      remarks?: string | null;
      lines: Array<{
        itemCode: string;
        warehouseCode?: string | null;
        forecastDate: string;
        quantity: string | number;
        isManualOverride?: boolean;
      }>;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    const code = input.code.trim().toUpperCase();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hdr = await client.query(
        `INSERT INTO mrp_forecasts (
           company_id, code, name, forecast_method, view_bucket, start_date, end_date,
           growth_factor_pct, outlier_sensitivity_pct, accuracy_mape_pct, remarks, created_by, updated_by
         ) VALUES ($1, $2, $3, $4, $5, $6::DATE, $7::DATE, $8, $9, $10, $11, $12, $12)
         ON CONFLICT (company_id, code) DO UPDATE SET
           name = EXCLUDED.name,
           forecast_method = EXCLUDED.forecast_method,
           view_bucket = EXCLUDED.view_bucket,
           start_date = EXCLUDED.start_date,
           end_date = EXCLUDED.end_date,
           growth_factor_pct = EXCLUDED.growth_factor_pct,
           outlier_sensitivity_pct = EXCLUDED.outlier_sensitivity_pct,
           accuracy_mape_pct = EXCLUDED.accuracy_mape_pct,
           remarks = EXCLUDED.remarks,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW(),
           version = mrp_forecasts.version + 1
         RETURNING *`,
        [
          ctx.companyId,
          code,
          input.name.trim() || code,
          input.forecastMethod ?? 'BASIC',
          input.viewBucket ?? 'MONTHLY',
          input.startDate.slice(0, 10),
          input.endDate.slice(0, 10),
          ErpDecimal.from(input.growthFactorPct ?? 0, 2).toFixed(2),
          ErpDecimal.from(input.outlierSensitivityPct ?? 25, 2).toFixed(2),
          input.accuracyMapePct !== undefined && input.accuracyMapePct !== null
            ? ErpDecimal.from(input.accuracyMapePct, 2).toFixed(2)
            : null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const fid = Number(hdr.rows[0].forecast_id);
      await client.query(`DELETE FROM mrp_forecast_lines WHERE forecast_id = $1`, [fid]);

      const inserted: Array<Record<string, unknown>> = [];
      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const itRes = await client.query(
          `SELECT item_id, item_code FROM demo_items WHERE company_id = $1 AND item_code = $2`,
          [ctx.companyId, l.itemCode.trim()]
        );
        if (!itRes.rows.length) {
          throw new Mod12ApiError(404, 'MRP_ITEM_NOT_FOUND', `Artículo ${l.itemCode} no existe.`);
        }
        const ins = await client.query(
          `INSERT INTO mrp_forecast_lines (
             forecast_id, line_num, company_id, item_id, item_code, warehouse_code, forecast_date, quantity, is_manual_override
           ) VALUES ($1, $2, $3, $4, $5, $6, $7::DATE, $8, $9) RETURNING *`,
          [
            fid,
            i,
            ctx.companyId,
            Number(itRes.rows[0].item_id),
            String(itRes.rows[0].item_code),
            l.warehouseCode ?? null,
            l.forecastDate.slice(0, 10),
            ErpDecimal.from(l.quantity, 6).toFixed(6),
            Boolean(l.isManualOverride),
          ]
        );
        inserted.push(normalizeMrpRowDates(ins.rows[0]));
      }

      return { ...normalizeMrpRowDates(hdr.rows[0]), lines: inserted };
    });
  }

  async deleteForecast(ctx: Mod02Context, forecastId: number): Promise<{ deleted: boolean }> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `DELETE FROM mrp_forecasts WHERE company_id = $1 AND forecast_id = $2 RETURNING forecast_id`,
        [ctx.companyId, forecastId]
      );
      return { deleted: r.rows.length > 0 };
    });
  }

  async generateIntelligentForecast(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      itemCode: string;
      warehouseCode?: string | null;
      method?: 'INTELLIGENT_TESM' | 'INTELLIGENT_LRDTS' | 'HISTORICAL_COPY';
      viewBucket?: ForecastViewBucket;
      horizonBuckets?: number;
      startDate?: string;
      growthFactorPct?: number;
      outlierSensitivityPct?: number;
      historicalSeries?: Array<{ date: string; qty: number }>;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    const method = input.method ?? 'INTELLIGENT_TESM';
    const bucket = input.viewBucket ?? 'MONTHLY';
    const horizon = input.horizonBuckets ?? 6;
    const startDate = input.startDate ?? new Date().toISOString().slice(0, 10);

    let series = input.historicalSeries ?? [];
    if (series.length === 0) {
      series = await withMod02CompanyTx(this.pool, ctx, async (client) => {
        const tblChk = await client.query<{ has_inv_hdr: boolean; has_inv_ln: boolean }>(
          `SELECT
             to_regclass('public.sls_invoices') IS NOT NULL AS has_inv_hdr,
             to_regclass('public.sls_invoice_lines') IS NOT NULL AS has_inv_ln`
        );
        if (tblChk.rows[0]?.has_inv_hdr && tblChk.rows[0]?.has_inv_ln) {
          const invHist = await client.query(
            `SELECT DATE_TRUNC('month', i.posting_date)::DATE::TEXT AS bucket_dt,
                    SUM(l.quantity)::NUMERIC AS qty
             FROM sls_invoices i
             JOIN sls_invoice_lines l ON l.doc_entry = i.doc_entry
             WHERE i.company_id = $1
               AND l.item_code = $2
               AND i.doc_status <> 'CANCELLED'
               AND COALESCE(i.cancel_status, 'NONE') = 'NONE'
               AND COALESCE(i.doc_type, 'ITEM') = 'ITEM'
             GROUP BY DATE_TRUNC('month', i.posting_date)
             ORDER BY bucket_dt ASC`,
            [ctx.companyId, input.itemCode.trim()]
          );
          if (invHist.rows.length > 0) {
            return invHist.rows.map((row) => ({ date: String(row.bucket_dt), qty: Number(row.qty) }));
          }
        }
        const r = await client.query(
          `SELECT DATE_TRUNC('month', event_date)::DATE::TEXT AS bucket_dt, SUM(quantity)::NUMERIC AS qty
           FROM mrp_demand_supply_events
           WHERE company_id = $1 AND item_code = $2 AND flow_direction = 'DEMAND'
           GROUP BY DATE_TRUNC('month', event_date)
           ORDER BY bucket_dt ASC`,
          [ctx.companyId, input.itemCode.trim()]
        );
        return r.rows.map((row) => ({ date: String(row.bucket_dt), qty: Number(row.qty) }));
      });
    }

    const stats = generateIntelligentForecastSeries({
      historicalSeries: series,
      horizonBuckets: horizon,
      method,
      growthFactorPct: input.growthFactorPct ?? 0,
      outlierSensitivityPct: input.outlierSensitivityPct ?? 25,
    });

    const lines: Array<{
      itemCode: string;
      warehouseCode?: string | null;
      forecastDate: string;
      quantity: string;
    }> = [];

    const baseDt = new Date(`${startDate.slice(0, 10)}T12:00:00Z`);
    let lastDate = startDate.slice(0, 10);
    for (let i = 0; i < stats.predictions.length; i++) {
      const dt = new Date(baseDt);
      if (bucket === 'DAILY') dt.setUTCDate(dt.getUTCDate() + i);
      else if (bucket === 'WEEKLY') dt.setUTCDate(dt.getUTCDate() + i * 7);
      else dt.setUTCMonth(dt.getUTCMonth() + i);
      lastDate = dt.toISOString().slice(0, 10);
      lines.push({
        itemCode: input.itemCode.trim(),
        warehouseCode: input.warehouseCode ?? null,
        forecastDate: lastDate,
        quantity: stats.predictions[i].toFixed(6),
      });
    }

    const saved = await this.createOrUpdateForecast(ctx, {
      code: input.code,
      name: input.name,
      forecastMethod: method,
      viewBucket: bucket,
      startDate,
      endDate: lastDate,
      growthFactorPct: input.growthFactorPct ?? 0,
      outlierSensitivityPct: input.outlierSensitivityPct ?? 25,
      accuracyMapePct: stats.accuracyMapePct,
      remarks: `Generado con ${method} · MAPE=${stats.accuracyMapePct}%`,
      lines,
    });

    return {
      forecast: saved,
      stats,
    };
  }

  // --------------------------------------------------------------------------
  // 3. Escenarios y Motor del Asistente MRP de 6 Pasos
  // --------------------------------------------------------------------------

  async listScenarios(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM mrp_scenarios WHERE company_id = $1 ORDER BY scenario_id DESC`,
        [ctx.companyId]
      );
      return r.rows.map(normalizeMrpRowDates);
    });
  }

  async createOrUpdateScenario(
    ctx: Mod02Context,
    input: {
      name: string;
      description?: string | null;
      isSimulation?: boolean;
      startDate: string;
      endDate: string;
      displayBucket?: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'FULL_HORIZON';
      ignorePastDueData?: boolean;
      considerHolidaysProd?: boolean;
      considerHolidaysPurch?: boolean;
      displayItemsNoReq?: boolean;
      itemSelectionMode?: 'ALL_MRP' | 'FILTER_CRITERIA' | 'EXPLICIT_LIST';
      explicitItemCodes?: string[];
      autoIncludeBomComponents?: boolean;
      runScope?: MrpRunScope;
      selectedWarehouseCodes?: string[];
      includeExistingInventory?: boolean;
      includeDemand?: boolean;
      includeSupply?: boolean;
      inventoryLevelPolicy?: InventoryLevelPolicy;
      docSources?: Partial<{
        salesOrders: boolean;
        arReserveInvoices: boolean;
        purchaseOrders: boolean;
        productionOrders: boolean;
        inventoryTransferRequests: boolean;
        consumeForecast: boolean;
        forecastConsumptionMode: ForecastConsumptionMode;
        backwardConsumptionDays: number;
        forwardConsumptionDays: number;
      }>;
      forecastId?: number | null;
      recommendationTargetPurch?: 'PURCHASE_ORDER' | 'PURCHASE_QUOTATION' | 'PURCHASE_REQUEST';
      considerWhseTransferFirst?: boolean;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    const defaultSources = {
      salesQuotations: false,
      salesOrders: true,
      arReserveInvoices: true,
      salesBlanketAgreements: true,
      purchaseOrders: true,
      apReserveInvoices: true,
      productionOrders: true,
      inventoryTransferRequests: true,
      consumeForecast: true,
      forecastConsumptionMode: 'BACKWARD_THEN_FORWARD',
      backwardConsumptionDays: 7,
      forwardConsumptionDays: 7,
      ...(input.docSources ?? {}),
    };

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `INSERT INTO mrp_scenarios (
           company_id, name, description, is_simulation, start_date, end_date, display_bucket,
           ignore_past_due_data, consider_holidays_prod, consider_holidays_purch, display_items_no_req,
           item_selection_mode, explicit_item_codes, auto_include_bom_components,
           run_scope, selected_warehouse_codes, include_existing_inventory, include_demand, include_supply,
           inventory_level_policy, doc_sources_json, forecast_id, recommendation_target_purch,
           consider_whse_transfer_first, created_by, updated_by
         ) VALUES (
           $1, $2, $3, $4, $5::DATE, $6::DATE, $7,
           $8, $9, $10, $11,
           $12, $13::varchar[], $14,
           $15, $16::varchar[], $17, $18, $19,
           $20, $21::jsonb, $22, $23,
           $24, $25, $25
         )
         ON CONFLICT (company_id, name) DO UPDATE SET
           description = EXCLUDED.description,
           is_simulation = EXCLUDED.is_simulation,
           start_date = EXCLUDED.start_date,
           end_date = EXCLUDED.end_date,
           display_bucket = EXCLUDED.display_bucket,
           ignore_past_due_data = EXCLUDED.ignore_past_due_data,
           consider_holidays_prod = EXCLUDED.consider_holidays_prod,
           consider_holidays_purch = EXCLUDED.consider_holidays_purch,
           display_items_no_req = EXCLUDED.display_items_no_req,
           item_selection_mode = EXCLUDED.item_selection_mode,
           explicit_item_codes = EXCLUDED.explicit_item_codes,
           auto_include_bom_components = EXCLUDED.auto_include_bom_components,
           run_scope = EXCLUDED.run_scope,
           selected_warehouse_codes = EXCLUDED.selected_warehouse_codes,
           include_existing_inventory = EXCLUDED.include_existing_inventory,
           include_demand = EXCLUDED.include_demand,
           include_supply = EXCLUDED.include_supply,
           inventory_level_policy = EXCLUDED.inventory_level_policy,
           doc_sources_json = EXCLUDED.doc_sources_json,
           forecast_id = EXCLUDED.forecast_id,
           recommendation_target_purch = EXCLUDED.recommendation_target_purch,
           consider_whse_transfer_first = EXCLUDED.consider_whse_transfer_first,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW(),
           version = mrp_scenarios.version + 1
         RETURNING *`,
        [
          ctx.companyId,
          input.name.trim(),
          input.description ?? null,
          Boolean(input.isSimulation),
          input.startDate.slice(0, 10),
          input.endDate.slice(0, 10),
          input.displayBucket ?? 'WEEKLY',
          Boolean(input.ignorePastDueData),
          input.considerHolidaysProd !== false,
          input.considerHolidaysPurch !== false,
          Boolean(input.displayItemsNoReq),
          input.itemSelectionMode ?? 'ALL_MRP',
          input.explicitItemCodes ?? [],
          input.autoIncludeBomComponents !== false,
          input.runScope ?? 'BY_COMPANY',
          input.selectedWarehouseCodes ?? [],
          input.includeExistingInventory !== false,
          input.includeDemand !== false,
          input.includeSupply !== false,
          input.inventoryLevelPolicy ?? 'MIN_LEVEL',
          JSON.stringify(defaultSources),
          input.forecastId ?? null,
          input.recommendationTargetPurch ?? 'PURCHASE_ORDER',
          Boolean(input.considerWhseTransferFirst),
          ctx.userId,
        ]
      );
      return normalizeMrpRowDates(r.rows[0]);
    });
  }

  async deleteScenario(ctx: Mod02Context, scenarioId: number): Promise<{ deleted: boolean }> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `DELETE FROM mrp_scenarios WHERE company_id = $1 AND scenario_id = $2 RETURNING scenario_id`,
        [ctx.companyId, scenarioId]
      );
      return { deleted: r.rows.length > 0 };
    });
  }

  async runScenario(
    ctx: Mod02Context,
    scenarioId: number,
    options: { referenceDate?: string } = {}
  ): Promise<{
    run: Record<string, unknown>;
    recommendations: Array<Record<string, unknown>>;
    results: Array<Record<string, unknown>>;
    pegging: Array<Record<string, unknown>>;
  }> {
    await this.ensureCompanyMrpBootstrapped(ctx);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const scRes = await client.query(
        `SELECT * FROM mrp_scenarios WHERE company_id = $1 AND scenario_id = $2 LIMIT 1`,
        [ctx.companyId, scenarioId]
      );
      if (!scRes.rows.length) {
        throw new Mod12ApiError(404, 'MRP_SCENARIO_NOT_FOUND', `Escenario MRP #${scenarioId} no encontrado.`);
      }
      const sc = scRes.rows[0];
      const scStart = isoDate(sc.start_date);
      const scEnd = isoDate(sc.end_date);
      const runScope = String(sc.run_scope) as MrpRunScope;
      const policy = String(sc.inventory_level_policy) as InventoryLevelPolicy;
      const docSources = (sc.doc_sources_json ?? {}) as Record<string, unknown>;

      const curDtRes = await client.query(`SELECT CURRENT_DATE::TEXT AS cur_dt`);
      const refToday = options.referenceDate?.slice(0, 10) || String(curDtRes.rows[0].cur_dt);

      // 1) Sincronizar inventario real Mod 09 y verificar tablas disponibles
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      const defaultWh = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId);
      const regRes = await client.query<{
        has_inv_items: boolean;
        has_inv_wh: boolean;
        has_inv_stock: boolean;
        has_prod_bom: boolean;
        has_holidays: boolean;
        has_bp: boolean;
        has_pur_orders: boolean;
        has_prod_orders: boolean;
        has_sls_orders: boolean;
        has_sls_invoices: boolean;
      }>(
        `SELECT
           to_regclass('public.inv_items') IS NOT NULL AS has_inv_items,
           to_regclass('public.inv_warehouses') IS NOT NULL AS has_inv_wh,
           to_regclass('public.inv_item_warehouse_stock') IS NOT NULL AS has_inv_stock,
           (to_regclass('public.prod_bom_headers') IS NOT NULL AND to_regclass('public.prod_bom_lines') IS NOT NULL) AS has_prod_bom,
           to_regclass('public.rsc_plant_holidays') IS NOT NULL AS has_holidays,
           to_regclass('public.bp_master') IS NOT NULL AS has_bp,
           (to_regclass('public.pur_orders') IS NOT NULL AND to_regclass('public.pur_order_lines') IS NOT NULL) AS has_pur_orders,
           (to_regclass('public.prod_orders') IS NOT NULL AND to_regclass('public.prod_order_lines') IS NOT NULL) AS has_prod_orders,
           (to_regclass('public.sls_orders') IS NOT NULL AND to_regclass('public.sls_order_lines') IS NOT NULL) AS has_sls_orders,
           (to_regclass('public.sls_invoices') IS NOT NULL AND to_regclass('public.sls_invoice_lines') IS NOT NULL) AS has_sls_invoices`
      );
      const reg = regRes.rows[0] ?? {};

      const runIns = await client.query(
        `INSERT INTO mrp_runs (company_id, scenario_id, status, executed_by)
         VALUES ($1, $2, 'RUNNING', $3) RETURNING *`,
        [ctx.companyId, scenarioId, ctx.userId]
      );
      const runId = Number(runIns.rows[0].run_id);

      // 2) Cargar BOMs activas, detectar ciclos y calcular Low-Level Codes (LLC)
      const bomHdrsRes = reg.has_prod_bom
        ? await client.query(
            `SELECT h.*, p.is_phantom_item AS parent_is_phantom
             FROM prod_bom_headers h
             JOIN demo_items p ON p.company_id = h.company_id AND p.item_id = h.parent_item_id
             WHERE h.company_id = $1 AND h.is_active = TRUE AND h.bom_type = 'PRODUCTION'`,
            [ctx.companyId]
          )
        : { rows: [] as Record<string, unknown>[] };
      const bomLinesRes = reg.has_prod_bom
        ? await client.query(
            `SELECT l.*, c.item_code AS child_item_code, c.is_phantom_item AS child_is_phantom
             FROM prod_bom_lines l
             JOIN prod_bom_headers h ON h.bom_id = l.bom_id
             JOIN demo_items c ON c.company_id = l.company_id AND c.item_id = l.item_id
             WHERE l.company_id = $1 AND h.is_active = TRUE AND h.bom_type = 'PRODUCTION'
               AND l.line_type = 'ITEM' AND l.item_id IS NOT NULL`,
            [ctx.companyId]
          )
        : { rows: [] as Record<string, unknown>[] };

      interface BomChildEdge {
        itemId: number;
        itemCode: string;
        isPhantom: boolean;
        quantity: ErpDecimal;
        scrapPct: ErpDecimal;
        warehouseCode: string | null;
      }
      const bomMap = new Map<
        string,
        { parentItemCode: string; baseQuantity: ErpDecimal; children: BomChildEdge[] }
      >();
      const bomEdgesForGraph: BomGraphEdgeInput[] = [];

      const linesByBomId = new Map<number, BomChildEdge[]>();
      for (const l of bomLinesRes.rows) {
        const bid = Number(l.bom_id);
        const arr = linesByBomId.get(bid) ?? [];
        arr.push({
          itemId: Number(l.item_id),
          itemCode: String(l.child_item_code),
          isPhantom: Boolean(l.child_is_phantom),
          quantity: ErpDecimal.from(String(l.quantity ?? 0), 6),
          scrapPct: ErpDecimal.from(String(l.scrap_pct ?? 0), 2),
          warehouseCode: l.warehouse_code ? String(l.warehouse_code) : null,
        });
        linesByBomId.set(bid, arr);
      }

      for (const h of bomHdrsRes.rows) {
        const pCode = String(h.parent_item_code);
        const ch = linesByBomId.get(Number(h.bom_id)) ?? [];
        bomMap.set(pCode, {
          parentItemCode: pCode,
          baseQuantity: ErpDecimal.from(String(h.base_quantity || 1), 6),
          children: ch,
        });
        bomEdgesForGraph.push({
          parentItemCode: pCode,
          children: ch.map((x) => ({ itemCode: x.itemCode })),
        });
      }

      const { llcByItemCode, maxDepth } = computeLowLevelCodesAndDetectCycles(bomEdgesForGraph);

      // 3) Cargar maestros de artículos MRP (demo_items + overlay directo de inv_items >5000 SKUs), almacenes, feriados y proveedores
      const itemsRes = await client.query(
        `SELECT * FROM demo_items WHERE company_id = $1 AND is_active = TRUE`,
        [ctx.companyId]
      );
      const itemByCode = new Map<string, Record<string, unknown>>();
      for (const it of itemsRes.rows) {
        itemByCode.set(String(it.item_code), it);
      }
      if (reg.has_inv_items) {
        const invItemsRes = await client.query(
          `SELECT i.item_id, i.item_code, i.item_name AS name, COALESCE(u.uom_code, 'UN') AS unit_measure,
                  i.procurement_method, i.lead_time_days, i.min_order_qty, i.order_multiple,
                  i.min_stock_qty, i.max_stock_qty, i.reorder_point_qty,
                  i.default_warehouse_code, i.preferred_vendor_code, i.avg_cost_pyg, i.standard_cost_lc
           FROM inv_items i
           LEFT JOIN inv_uoms u ON u.uom_id = i.inv_uom_id
           WHERE i.company_id = $1 AND i.is_active = TRUE`,
          [ctx.companyId]
        );
        for (const it of invItemsRes.rows) {
          const code = String(it.item_code);
          if (!itemByCode.has(code)) {
            itemByCode.set(code, { ...it, planning_system: 'MRP', is_phantom_item: false, qty_on_hand: 0 });
          }
        }
      }

      const whRes = await client.query(
        `SELECT * FROM mrp_warehouses WHERE company_id = $1 AND is_active = TRUE`,
        [ctx.companyId]
      );
      const whNettableMap = new Map<string, boolean>();
      for (const w of whRes.rows) {
        whNettableMap.set(String(w.warehouse_code), Boolean(w.is_nettable));
      }
      if (reg.has_inv_wh) {
        const invWhRes = await client.query(
          `SELECT warehouse_code, is_nettable FROM inv_warehouses WHERE company_id = $1 AND is_active = TRUE`,
          [ctx.companyId]
        );
        for (const w of invWhRes.rows) {
          whNettableMap.set(String(w.warehouse_code), Boolean(w.is_nettable));
        }
      }

      const holidayRes = reg.has_holidays
        ? await client.query(
            `SELECT holiday_date::TEXT AS dt, capacity_multiplier FROM rsc_plant_holidays WHERE company_id = $1`,
            [ctx.companyId]
          )
        : { rows: [] as Record<string, unknown>[] };
      const holidaySet = new Set<string>();
      for (const h of holidayRes.rows) {
        if (Number(h.capacity_multiplier ?? 0) === 0) {
          holidaySet.add(String(h.dt).slice(0, 10));
        }
      }

      const vendorRes = reg.has_bp
        ? await client.query(
            `SELECT bp_id, bp_code FROM bp_master WHERE company_id = $1 AND bp_type = 'VENDOR'`,
            [ctx.companyId]
          )
        : { rows: [] as Record<string, unknown>[] };
      const vendorIdByCode = new Map<string, number>();
      for (const v of vendorRes.rows) {
        vendorIdByCode.set(String(v.bp_code), Number(v.bp_id));
      }

      const stockWhRes = await client.query(
        `SELECT * FROM mrp_item_warehouse_stock WHERE company_id = $1`,
        [ctx.companyId]
      );
      const stockByItem = new Map<string, Array<Record<string, unknown>>>();
      for (const s of stockWhRes.rows) {
        const arr = stockByItem.get(String(s.item_code)) ?? [];
        arr.push(s);
        stockByItem.set(String(s.item_code), arr);
      }
      if (reg.has_inv_items && reg.has_inv_stock && reg.has_inv_wh) {
        const invStockRes = await client.query(
          `SELECT i.item_code, w.warehouse_code, s.in_stock_qty, s.min_stock_qty, s.max_stock_qty
           FROM inv_item_warehouse_stock s
           JOIN inv_items i ON i.company_id = s.company_id AND i.item_id = s.item_id
           JOIN inv_warehouses w ON w.company_id = s.company_id AND w.warehouse_id = s.warehouse_id
           WHERE s.company_id = $1`,
          [ctx.companyId]
        );
        for (const s of invStockRes.rows) {
          const code = String(s.item_code);
          const wc = String(s.warehouse_code);
          const arr = stockByItem.get(code) ?? [];
          const idx = arr.findIndex((x) => String(x.warehouse_code) === wc);
          if (idx >= 0) {
            arr[idx] = { ...arr[idx], ...s };
          } else {
            arr.push(s);
          }
          stockByItem.set(code, arr);
        }
      }

      // Selección de artículos elegibles (con expansión automática BOM si aplica)
      const selectedItemCodes = new Set<string>();
      const mode = String(sc.item_selection_mode);
      if (mode === 'EXPLICIT_LIST' && Array.isArray(sc.explicit_item_codes) && sc.explicit_item_codes.length > 0) {
        for (const c of sc.explicit_item_codes) {
          if (itemByCode.has(String(c))) selectedItemCodes.add(String(c));
        }
      } else {
        for (const [code, it] of Array.from(itemByCode.entries())) {
          if (String(it.planning_system || 'MRP') === 'MRP') {
            selectedItemCodes.add(code);
          }
        }
      }

      if (Boolean(sc.auto_include_bom_components)) {
        const expandSelected = (code: string, seen = new Set<string>()) => {
          if (seen.has(code)) return;
          seen.add(code);
          const b = bomMap.get(code);
          if (!b) return;
          for (const ch of b.children) {
            selectedItemCodes.add(ch.itemCode);
            expandSelected(ch.itemCode, seen);
          }
        };
        for (const c of Array.from(selectedItemCodes)) expandSelected(c);
      }

      // Almacenes seleccionados
      const selectedWhsRaw: string[] = Array.isArray(sc.selected_warehouse_codes)
        ? sc.selected_warehouse_codes.map(String).filter(Boolean)
        : [];
      const isWhNettable = (wh: string) => whNettableMap.get(wh) !== false;

      // 4) Cargar todos los eventos de Oferta y Demanda desde tablas vivas y mrp_demand_supply_events
      const rawEvents: TimelineEvent[] = [];

      const customEventsRes = await client.query(
        `SELECT * FROM mrp_demand_supply_events WHERE company_id = $1 AND event_date <= $2::DATE ORDER BY event_date ASC`,
        [ctx.companyId, scEnd]
      );
      for (const ev of customEventsRes.rows) {
        const dt = isoDate(ev.event_date);
        const isPast = dt < scStart;
        if (isPast && Boolean(sc.ignore_past_due_data)) continue;
        const src = String(ev.source_type);
        if (src === 'SALES_ORDER' && !docSources.salesOrders) continue;
        if (src === 'AR_RESERVE_INV' && !docSources.arReserveInvoices) continue;
        if (src === 'PURCHASE_ORDER' && !docSources.purchaseOrders) continue;
        if (src === 'PRODUCTION_ORDER_SUPPLY' && !docSources.productionOrders) continue;

        rawEvents.push({
          eventDate: isPast ? scStart : dt,
          rawDate: dt,
          isPastDue: isPast,
          flowDirection: String(ev.flow_direction) as 'SUPPLY' | 'DEMAND',
          sourceType: src,
          sourceObjType: Number(ev.source_obj_type ?? 0),
          sourceDocEntry: Number(ev.source_doc_entry ?? 0),
          sourceDocNum: Number(ev.source_doc_num ?? 0),
          sourceLineNum: Number(ev.source_line_num ?? 0),
          parentRecommendationId: null,
          bpCode: ev.bp_code ? String(ev.bp_code) : null,
          quantity: ErpDecimal.from(String(ev.quantity), 6),
          consumedForecastQty: ErpDecimal.zero(6),
          itemCode: String(ev.item_code),
          warehouseCode: runScope === 'BY_COMPANY' ? 'ALL' : String(ev.warehouse_code),
        });
      }

      // Pedidos de Venta abiertos (Mod 05 sls_orders)
      if (docSources.salesOrders && reg.has_sls_orders) {
        const soRes = await client.query(
          `SELECT o.doc_entry, o.doc_num, COALESCE(o.due_date, o.posting_date) AS req_date, o.bp_code,
                  l.line_num, l.item_code, l.open_quantity, l.warehouse_code
           FROM sls_orders o
           JOIN sls_order_lines l ON l.doc_entry = o.doc_entry
           WHERE o.company_id = $1
             AND o.doc_status = 'OPEN'
             AND COALESCE(o.cancel_status, 'NONE') = 'NONE'
             AND COALESCE(l.line_status, 'OPEN') = 'OPEN'
             AND l.item_code IS NOT NULL
             AND l.open_quantity > 0
             AND COALESCE(o.due_date, o.posting_date) <= $2::DATE`,
          [ctx.companyId, scEnd]
        );
        for (const r of soRes.rows) {
          const dt = isoDate(r.req_date);
          const isPast = dt < scStart;
          if (isPast && Boolean(sc.ignore_past_due_data)) continue;
          const it = itemByCode.get(String(r.item_code));
          const wh = r.warehouse_code
            ? String(r.warehouse_code)
            : it
              ? String(it.default_warehouse_code || defaultWh)
              : defaultWh;
          rawEvents.push({
            eventDate: isPast ? scStart : dt,
            rawDate: dt,
            isPastDue: isPast,
            flowDirection: 'DEMAND',
            sourceType: 'SALES_ORDER',
            sourceObjType: 17,
            sourceDocEntry: Number(r.doc_entry),
            sourceDocNum: Number(r.doc_num),
            sourceLineNum: Number(r.line_num),
            parentRecommendationId: null,
            bpCode: r.bp_code ? String(r.bp_code) : null,
            quantity: ErpDecimal.from(String(r.open_quantity), 6),
            consumedForecastQty: ErpDecimal.zero(6),
            itemCode: String(r.item_code),
            warehouseCode: runScope === 'BY_COMPANY' ? 'ALL' : wh,
          });
        }
      }

      // Facturas de Reserva de Clientes abiertas (Mod 05 sls_invoices is_reserve_invoice)
      if (docSources.arReserveInvoices && reg.has_sls_invoices) {
        const resInvRes = await client.query(
          `SELECT i.doc_entry, i.doc_num, COALESCE(i.due_date, i.posting_date) AS req_date, i.bp_code,
                  l.line_num, l.item_code, l.open_reserve_deliv_qty, l.warehouse_code
           FROM sls_invoices i
           JOIN sls_invoice_lines l ON l.doc_entry = i.doc_entry
           WHERE i.company_id = $1
             AND i.is_reserve_invoice = TRUE
             AND i.doc_status = 'OPEN'
             AND COALESCE(i.cancel_status, 'NONE') = 'NONE'
             AND l.item_code IS NOT NULL
             AND l.open_reserve_deliv_qty > 0
             AND COALESCE(i.due_date, i.posting_date) <= $2::DATE`,
          [ctx.companyId, scEnd]
        );
        for (const r of resInvRes.rows) {
          const dt = isoDate(r.req_date);
          const isPast = dt < scStart;
          if (isPast && Boolean(sc.ignore_past_due_data)) continue;
          const it = itemByCode.get(String(r.item_code));
          const wh = r.warehouse_code
            ? String(r.warehouse_code)
            : it
              ? String(it.default_warehouse_code || defaultWh)
              : defaultWh;
          rawEvents.push({
            eventDate: isPast ? scStart : dt,
            rawDate: dt,
            isPastDue: isPast,
            flowDirection: 'DEMAND',
            sourceType: 'AR_RESERVE_INV',
            sourceObjType: 13,
            sourceDocEntry: Number(r.doc_entry),
            sourceDocNum: Number(r.doc_num),
            sourceLineNum: Number(r.line_num),
            parentRecommendationId: null,
            bpCode: r.bp_code ? String(r.bp_code) : null,
            quantity: ErpDecimal.from(String(r.open_reserve_deliv_qty), 6),
            consumedForecastQty: ErpDecimal.zero(6),
            itemCode: String(r.item_code),
            warehouseCode: runScope === 'BY_COMPANY' ? 'ALL' : wh,
          });
        }
      }

      // Pedidos de Compra abiertos (Doc 06)
      if (docSources.purchaseOrders && reg.has_pur_orders) {
        const poRes = await client.query(
          `SELECT o.doc_entry, o.doc_num, o.delivery_date, o.bp_code, l.line_num, l.item_code, l.open_qty
           FROM pur_orders o
           JOIN pur_order_lines l ON l.doc_entry = o.doc_entry
           WHERE o.company_id = $1 AND o.doc_status = 'OPEN' AND l.item_code IS NOT NULL AND l.open_qty > 0
             AND o.delivery_date <= $2::DATE`,
          [ctx.companyId, scEnd]
        );
        for (const r of poRes.rows) {
          const dt = isoDate(r.delivery_date);
          const isPast = dt < scStart;
          if (isPast && Boolean(sc.ignore_past_due_data)) continue;
          const it = itemByCode.get(String(r.item_code));
          const wh = it ? String(it.default_warehouse_code || defaultWh) : defaultWh;
          rawEvents.push({
            eventDate: isPast ? scStart : dt,
            rawDate: dt,
            isPastDue: isPast,
            flowDirection: 'SUPPLY',
            sourceType: 'PURCHASE_ORDER',
            sourceObjType: 22,
            sourceDocEntry: Number(r.doc_entry),
            sourceDocNum: Number(r.doc_num),
            sourceLineNum: Number(r.line_num),
            parentRecommendationId: null,
            bpCode: r.bp_code ? String(r.bp_code) : null,
            quantity: ErpDecimal.from(String(r.open_qty), 6),
            consumedForecastQty: ErpDecimal.zero(6),
            itemCode: String(r.item_code),
            warehouseCode: runScope === 'BY_COMPANY' ? 'ALL' : wh,
          });
        }
      }

      // Órdenes de Fabricación abiertas (Doc 11)
      if (docSources.productionOrders && reg.has_prod_orders) {
        const prodOrdRes = await client.query(
          `SELECT doc_entry, doc_num, parent_item_code, warehouse_code, due_date,
                  GREATEST(0, planned_qty - completed_qty - rejected_qty) AS rem_qty
           FROM prod_orders
           WHERE company_id = $1 AND status IN ('PLANNED', 'RELEASED') AND due_date <= $2::DATE`,
          [ctx.companyId, scEnd]
        );
        for (const r of prodOrdRes.rows) {
          const rem = ErpDecimal.from(String(r.rem_qty), 6);
          if (rem.lte(0)) continue;
          const dt = isoDate(r.due_date);
          const isPast = dt < scStart;
          if (isPast && Boolean(sc.ignore_past_due_data)) continue;
          rawEvents.push({
            eventDate: isPast ? scStart : dt,
            rawDate: dt,
            isPastDue: isPast,
            flowDirection: 'SUPPLY',
            sourceType: 'PRODUCTION_ORDER_SUPPLY',
            sourceObjType: 202,
            sourceDocEntry: Number(r.doc_entry),
            sourceDocNum: Number(r.doc_num),
            sourceLineNum: 0,
            parentRecommendationId: null,
            bpCode: null,
            quantity: rem,
            consumedForecastQty: ErpDecimal.zero(6),
            itemCode: String(r.parent_item_code),
            warehouseCode: runScope === 'BY_COMPANY' ? 'ALL' : String(r.warehouse_code),
          });
        }

        const prodLinesRes = await client.query(
          `SELECT l.doc_entry, o.doc_num, l.line_num, l.item_code, l.warehouse_code, o.start_date, GREATEST(0, l.open_qty) AS rem_open
           FROM prod_order_lines l
           JOIN prod_orders o ON o.doc_entry = l.doc_entry
           WHERE l.company_id = $1 AND o.status IN ('PLANNED', 'RELEASED') AND l.line_type = 'ITEM'
             AND l.open_qty > 0 AND o.start_date <= $2::DATE`,
          [ctx.companyId, scEnd]
        );
        for (const r of prodLinesRes.rows) {
          const rem = ErpDecimal.from(String(r.rem_open), 6);
          if (rem.lte(0)) continue;
          const dt = isoDate(r.start_date);
          const isPast = dt < scStart;
          if (isPast && Boolean(sc.ignore_past_due_data)) continue;
          rawEvents.push({
            eventDate: isPast ? scStart : dt,
            rawDate: dt,
            isPastDue: isPast,
            flowDirection: 'DEMAND',
            sourceType: 'PRODUCTION_ORDER_COMPONENT',
            sourceObjType: 202,
            sourceDocEntry: Number(r.doc_entry),
            sourceDocNum: Number(r.doc_num),
            sourceLineNum: Number(r.line_num),
            parentRecommendationId: null,
            bpCode: null,
            quantity: rem,
            consumedForecastQty: ErpDecimal.zero(6),
            itemCode: String(r.item_code),
            warehouseCode: runScope === 'BY_COMPANY' ? 'ALL' : String(r.warehouse_code || defaultWh),
          });
        }
      }

      // Solicitudes de Traslado abiertas
      if (docSources.inventoryTransferRequests) {
        const trRes = await client.query(
          `SELECT * FROM mrp_transfer_requests WHERE company_id = $1 AND status = 'OPEN' AND due_date <= $2::DATE`,
          [ctx.companyId, scEnd]
        );
        for (const r of trRes.rows) {
          const dt = isoDate(r.due_date);
          const isPast = dt < scStart;
          if (isPast && Boolean(sc.ignore_past_due_data)) continue;
          if (runScope === 'BY_WAREHOUSE') {
            rawEvents.push({
              eventDate: isPast ? scStart : dt,
              rawDate: dt,
              isPastDue: isPast,
              flowDirection: 'SUPPLY',
              sourceType: 'TRANSFER_REQ_IN',
              sourceObjType: 1250000001,
              sourceDocEntry: Number(r.doc_entry),
              sourceDocNum: Number(r.doc_num),
              sourceLineNum: 0,
              parentRecommendationId: null,
              bpCode: null,
              quantity: ErpDecimal.from(String(r.quantity), 6),
              consumedForecastQty: ErpDecimal.zero(6),
              itemCode: String(r.item_code),
              warehouseCode: String(r.to_warehouse_code),
            });
            rawEvents.push({
              eventDate: isPast ? scStart : dt,
              rawDate: dt,
              isPastDue: isPast,
              flowDirection: 'DEMAND',
              sourceType: 'TRANSFER_REQ_OUT',
              sourceObjType: 1250000001,
              sourceDocEntry: Number(r.doc_entry),
              sourceDocNum: Number(r.doc_num),
              sourceLineNum: 0,
              parentRecommendationId: null,
              bpCode: null,
              quantity: ErpDecimal.from(String(r.quantity), 6),
              consumedForecastQty: ErpDecimal.zero(6),
              itemCode: String(r.item_code),
              warehouseCode: String(r.from_warehouse_code),
            });
          }
        }
      }

      // Previsión de Demanda + Consumo Automático por Pedidos de Venta (Sección 3.2)
      if (sc.forecast_id && Boolean(sc.include_demand)) {
        const fctLinesRes = await client.query(
          `SELECT * FROM mrp_forecast_lines
           WHERE company_id = $1 AND forecast_id = $2 AND forecast_date <= $3::DATE
           ORDER BY forecast_date ASC`,
          [ctx.companyId, Number(sc.forecast_id), scEnd]
        );

        const fallbackRunWh = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId);
        const fctByItem = new Map<string, Array<{ key: string; warehouseCode: string; forecastDate: string; quantity: string }>>();
        for (const fl of fctLinesRes.rows) {
          const code = String(fl.item_code);
          const arr = fctByItem.get(code) ?? [];
          arr.push({
            key: String(fl.line_num),
            warehouseCode:
              runScope === 'BY_COMPANY' ? 'ALL' : String(fl.warehouse_code || '').trim() || fallbackRunWh,
            forecastDate: isoDate(fl.forecast_date),
            quantity: String(fl.quantity),
          });
          fctByItem.set(code, arr);
        }

        const consumeMode = String(
          docSources.forecastConsumptionMode || 'BACKWARD_THEN_FORWARD'
        ) as ForecastConsumptionMode;
        const bDays = Number(docSources.backwardConsumptionDays ?? 7);
        const fDays = Number(docSources.forwardConsumptionDays ?? 7);
        const doConsume = docSources.consumeForecast !== false;

        for (const [itemCode, fLines] of Array.from(fctByItem.entries())) {
          const itemSos = doConsume
            ? rawEvents
                .filter((e) => e.itemCode === itemCode && e.flowDirection === 'DEMAND' && e.sourceType === 'SALES_ORDER')
                .map((e) => ({
                  warehouseCode: e.warehouseCode,
                  orderDate: e.rawDate,
                  quantity: e.quantity.toFixed(6),
                }))
            : [];

          const consumedRes = consumeForecastWithSalesOrders({
            forecastLines: fLines,
            salesOrders: itemSos,
            mode: consumeMode,
            backwardDays: bDays,
            forwardDays: fDays,
            ignoreWarehouseBoundary: runScope === 'BY_COMPANY',
          });

          for (const ul of consumedRes.lines) {
            const uncons = ErpDecimal.from(ul.unconsumedQty, 6);
            if (uncons.lte(0)) continue;
            const isPast = ul.forecastDate < scStart;
            if (isPast && Boolean(sc.ignore_past_due_data)) continue;
            rawEvents.push({
              eventDate: isPast ? scStart : ul.forecastDate,
              rawDate: ul.forecastDate,
              isPastDue: isPast,
              flowDirection: 'DEMAND',
              sourceType: 'FORECAST_NET',
              sourceObjType: 198,
              sourceDocEntry: Number(sc.forecast_id),
              sourceDocNum: Number(sc.forecast_id),
              sourceLineNum: Number(ul.key),
              parentRecommendationId: null,
              bpCode: null,
              quantity: uncons,
              consumedForecastQty: ErpDecimal.from(ul.consumedQty, 6),
              itemCode,
              warehouseCode: ul.warehouseCode,
            });
          }
        }
      }

      // Mapear eventos por (itemCode, warehouseCode) -> mutable para recibir demanda dependiente de BOM entre niveles LLC
      const eventsByKey = new Map<string, TimelineEvent[]>();
      const pushEvent = (ev: TimelineEvent) => {
        const k = `${ev.itemCode}||${ev.warehouseCode}`;
        const arr = eventsByKey.get(k) ?? [];
        arr.push(ev);
        eventsByKey.set(k, arr);
      };
      for (const ev of rawEvents) {
        if (!selectedItemCodes.has(ev.itemCode)) continue;
        if (ev.flowDirection === 'DEMAND' && !Boolean(sc.include_demand)) continue;
        if (ev.flowDirection === 'SUPPLY' && !Boolean(sc.include_supply)) continue;
        pushEvent(ev);
      }

      // Helper para calcular stock inicial + políticas de nivel por (itemCode, scopeWh)
      const getOpeningAndTargets = (itemCode: string, scopeWh: string) => {
        const it = itemByCode.get(itemCode)!;
        const whRows = stockByItem.get(itemCode) ?? [];

        let opening = ErpDecimal.zero(6);
        let minStock = ErpDecimal.from(String(it.min_stock_qty ?? 0), 6);
        let maxStock = ErpDecimal.from(String(it.max_stock_qty ?? 0), 6);
        const reqStock = ErpDecimal.from(String(it.reorder_point_qty ?? 0), 6);

        if (runScope === 'BY_COMPANY') {
          if (Boolean(sc.include_existing_inventory)) {
            if (whRows.length > 0) {
              for (const w of whRows) {
                const wc = String(w.warehouse_code);
                if (selectedWhsRaw.length > 0 && !selectedWhsRaw.includes(wc)) continue;
                if (!isWhNettable(wc)) continue;
                opening = opening.add(ErpDecimal.from(String(w.in_stock_qty ?? 0), 6));
              }
            } else {
              const defWh = String(it.default_warehouse_code || defaultWh);
              if (isWhNettable(defWh)) {
                opening = ErpDecimal.from(String(it.qty_on_hand ?? 0), 6);
              }
            }
          }
        } else {
          const matchRow = whRows.find((w) => String(w.warehouse_code) === scopeWh);
          if (matchRow) {
            if (Boolean(sc.include_existing_inventory) && isWhNettable(scopeWh)) {
              opening = ErpDecimal.from(String(matchRow.in_stock_qty ?? 0), 6);
            }
            if (Number(matchRow.min_stock_qty ?? 0) > 0) {
              minStock = ErpDecimal.from(String(matchRow.min_stock_qty), 6);
            }
            if (Number(matchRow.max_stock_qty ?? 0) > 0) {
              maxStock = ErpDecimal.from(String(matchRow.max_stock_qty), 6);
            }
          } else if (Boolean(sc.include_existing_inventory) && String(it.default_warehouse_code || defaultWh) === scopeWh && isWhNettable(scopeWh)) {
            opening = ErpDecimal.from(String(it.qty_on_hand ?? 0), 6);
          }
        }

        return { opening, minStock, maxStock, reqStock };
      };

      // Determinar alcances de almacén por artículo
      const getItemScopes = (itemCode: string): string[] => {
        if (runScope === 'BY_COMPANY') return ['ALL'];
        const whSet = new Set<string>();
        for (const wc of selectedWhsRaw) {
          if (isWhNettable(wc)) whSet.add(wc);
        }
        for (const w of stockByItem.get(itemCode) ?? []) {
          const wc = String(w.warehouse_code);
          if ((selectedWhsRaw.length === 0 || selectedWhsRaw.includes(wc)) && isWhNettable(wc)) {
            whSet.add(wc);
          }
        }
        for (const ev of rawEvents) {
          if (ev.itemCode === itemCode && ev.warehouseCode !== 'ALL' && isWhNettable(ev.warehouseCode)) {
            if (selectedWhsRaw.length === 0 || selectedWhsRaw.includes(ev.warehouseCode)) {
              whSet.add(ev.warehouseCode);
            }
          }
        }
        if (whSet.size === 0) {
          const defWh = String(itemByCode.get(itemCode)?.default_warehouse_code || defaultWh);
          if (isWhNettable(defWh)) whSet.add(defWh);
        }
        return Array.from(whSet).sort();
      };

      // Mapa de excedentes entre almacenes para transfer_first
      const surplusByItemWh = new Map<string, Map<string, ErpDecimal>>();
      if (Boolean(sc.consider_whse_transfer_first) && runScope === 'BY_WAREHOUSE') {
        for (const code of Array.from(selectedItemCodes)) {
          const map = new Map<string, ErpDecimal>();
          for (const wh of getItemScopes(code)) {
            const { opening, minStock } = getOpeningAndTargets(code, wh);
            const evs = eventsByKey.get(`${code}||${wh}`) ?? [];
            let net = opening;
            for (const e of evs) {
              net = e.flowDirection === 'SUPPLY' ? net.add(e.quantity) : net.sub(e.quantity);
            }
            const excess = net.sub(minStock);
            map.set(wh, excess.gt(0) ? excess : ErpDecimal.zero(6));
          }
          surplusByItemWh.set(code, map);
        }
      }

      // Organizar artículos estrictamente por Low-Level Code (0 -> maxDepth)
      const itemsByLlc = new Map<number, string[]>();
      for (const code of Array.from(selectedItemCodes)) {
        const l = llcByItemCode.get(code) ?? 0;
        const arr = itemsByLlc.get(l) ?? [];
        arr.push(code);
        itemsByLlc.set(l, arr);
      }

      const insertedResults: Array<Record<string, unknown>> = [];
      const insertedPegging: Array<Record<string, unknown>> = [];
      const insertedRecs: Array<Record<string, unknown>> = [];
      let pastDueCount = 0;

      // Explode BOM children helper (atraviesa Fantasmas inmediatamente)
      const injectBomDependentDemand = (
        parentCode: string,
        parentOrderQty: ErpDecimal,
        releaseDate: string,
        parentRecId: number,
        targetScopeWh: string
      ) => {
        const bom = bomMap.get(parentCode);
        if (!bom) return;
        for (const ch of bom.children) {
          if (ch.quantity.lte(0)) continue; // ignorar subproductos
          const factor = ErpDecimal.from(1, 6).add(
            ch.scrapPct.div(ErpDecimal.from(100, 6), 8, 'HALF_UP')
          );
          const needQty = parentOrderQty
            .div(bom.baseQuantity, 8, 'HALF_UP')
            .mul(ch.quantity, 8, 'HALF_UP')
            .mul(factor, 6, 'HALF_UP');
          if (needQty.lte(0)) continue;

          if (ch.isPhantom) {
            injectBomDependentDemand(ch.itemCode, needQty, releaseDate, parentRecId, targetScopeWh);
            continue;
          }

          selectedItemCodes.add(ch.itemCode);
          const chWh =
            runScope === 'BY_COMPANY'
              ? 'ALL'
              : ch.warehouseCode || (targetScopeWh !== 'ALL' ? targetScopeWh : defaultWh);
          const isPast = releaseDate < scStart;
          pushEvent({
            eventDate: isPast ? scStart : releaseDate,
            rawDate: releaseDate,
            isPastDue: isPast,
            flowDirection: 'DEMAND',
            sourceType: 'BOM_DEPENDENT_DEMAND',
            sourceObjType: 199,
            sourceDocEntry: parentRecId,
            sourceDocNum: parentRecId,
            sourceLineNum: 0,
            parentRecommendationId: parentRecId,
            bpCode: null,
            quantity: needQty,
            consumedForecastQty: ErpDecimal.zero(6),
            itemCode: ch.itemCode,
            warehouseCode: chWh,
          });
        }
      };

      // Barrido nivel por nivel (LLC = 0 .. maxDepth)
      for (let level = 0; level <= maxDepth; level++) {
        const levelCodes = (itemsByLlc.get(level) ?? []).sort();
        for (const itemCode of levelCodes) {
          const item = itemByCode.get(itemCode);
          if (!item) continue;
          const isPhantomItem = Boolean(item.is_phantom_item);
          const scopes = getItemScopes(itemCode);

          for (const scopeWh of scopes) {
            const evs = [...(eventsByKey.get(`${itemCode}||${scopeWh}`) ?? [])].sort((a, b) =>
              a.eventDate.localeCompare(b.eventDate)
            );
            const { opening, minStock, maxStock, reqStock } = getOpeningAndTargets(itemCode, scopeWh);

            // Si es fantasma sin stock aprovechable: pasar su demanda neta directo a su BOM sin recomendación propia
            if (isPhantomItem && opening.lte(0)) {
              for (const ev of evs) {
                if (ev.flowDirection === 'DEMAND') {
                  injectBomDependentDemand(itemCode, ev.quantity, ev.eventDate, 0, scopeWh);
                }
              }
              continue;
            }

            if (opening.gt(0)) {
              const pegOpen = await client.query(
                `INSERT INTO mrp_run_pegging (
                   run_id, company_id, item_id, item_code, warehouse_code, event_date,
                   flow_direction, source_type, quantity
                 ) VALUES ($1, $2, $3, $4, $5, $6::DATE, 'SUPPLY', 'INITIAL_STOCK', $7) RETURNING *`,
                [runId, ctx.companyId, Number(item.item_id), itemCode, scopeWh, scStart, opening.toFixed(6)]
              );
              insertedPegging.push(normalizeMrpRowDates(pegOpen.rows[0]));
            }

            // Registrar pegging de eventos de demanda/oferta existentes
            for (const ev of evs) {
              const peg = await client.query(
                `INSERT INTO mrp_run_pegging (
                   run_id, company_id, item_id, item_code, warehouse_code, event_date,
                   flow_direction, source_type, source_obj_type, source_doc_entry, source_doc_num,
                   source_line_num, parent_recommendation_id, bp_code, quantity, consumed_forecast_qty
                 ) VALUES ($1, $2, $3, $4, $5, $6::DATE, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
                 RETURNING *`,
                [
                  runId,
                  ctx.companyId,
                  Number(item.item_id),
                  itemCode,
                  scopeWh,
                  ev.rawDate,
                  ev.flowDirection,
                  ev.sourceType,
                  ev.sourceObjType,
                  ev.sourceDocEntry,
                  ev.sourceDocNum,
                  ev.sourceLineNum,
                  ev.parentRecommendationId,
                  ev.bpCode,
                  ev.quantity.toFixed(6),
                  ev.consumedForecastQty.toFixed(6),
                ]
              );
              insertedPegging.push(normalizeMrpRowDates(peg.rows[0]));
            }

            // Agrupar eventos por bucket fecha
            const uniqueDates = Array.from(new Set(evs.map((e) => e.eventDate))).sort();
            if (uniqueDates.length === 0 && (Boolean(sc.display_items_no_req) || policy !== 'NONE')) {
              uniqueDates.push(scStart);
            }

            let projected = opening;
            const absorbedFutureSupplyDates = new Set<string>();
            const toleranceDays = Number(item.tolerance_days ?? 0);

            for (const d of uniqueDates) {
              const daySupplyRaw = evs
                .filter((e) => e.eventDate === d && e.flowDirection === 'SUPPLY')
                .reduce((acc, e) => acc.add(e.quantity), ErpDecimal.zero(6));
              const daySupply = absorbedFutureSupplyDates.has(d) ? ErpDecimal.zero(6) : daySupplyRaw;
              const dayDemand = evs
                .filter((e) => e.eventDate === d && e.flowDirection === 'DEMAND')
                .reduce((acc, e) => acc.add(e.quantity), ErpDecimal.zero(6));

              const openingForBucket = projected;
              projected = projected.add(daySupply).sub(dayDemand);

              // Revisar días de tolerancia (Sección 3.3 #3): absorber oferta programada cercana si cubre el déficit
              if (toleranceDays > 0 && projected.lt(minStock)) {
                const tolEnd = new Date(`${d}T12:00:00Z`);
                tolEnd.setUTCDate(tolEnd.getUTCDate() + toleranceDays);
                const tolEndIso = tolEnd.toISOString().slice(0, 10);
                for (const fd of uniqueDates) {
                  if (fd > d && fd <= tolEndIso && !absorbedFutureSupplyDates.has(fd)) {
                    const futSup = evs
                      .filter((e) => e.eventDate === fd && e.flowDirection === 'SUPPLY')
                      .reduce((acc, e) => acc.add(e.quantity), ErpDecimal.zero(6));
                    if (futSup.gt(0)) {
                      projected = projected.add(futSup);
                      absorbedFutureSupplyDates.add(fd);
                    }
                  }
                }
              }

              const lot = applyMrpLotSizing({
                projectedBeforeOrder: projected.toFixed(6),
                policy,
                minStockQty: minStock.toFixed(6),
                maxStockQty: maxStock.toFixed(6),
                reorderPointQty: reqStock.toFixed(6),
                minOrderQty: String(item.min_order_qty ?? 0),
                orderMultiple: String(item.order_multiple ?? 0),
              });

              let recReceipt = ErpDecimal.zero(6);
              if (lot.triggered) {
                const orderQty = ErpDecimal.from(lot.orderQty, 6);
                recReceipt = orderQty;
                projected = projected.add(orderQty);

                const destWh =
                  scopeWh === 'ALL' ? String(item.default_warehouse_code || defaultWh) : scopeWh;

                let orderType: MrpOrderType =
                  String(item.procurement_method || 'BUY') === 'MAKE'
                    ? 'PRODUCTION_ORDER'
                    : (String(sc.recommendation_target_purch || 'PURCHASE_ORDER') as MrpOrderType);
                let fromWh: string | null = null;
                let exceptionCode: string | null = null;

                // Evaluar Solicitud de Traslado desde otro almacén con excedente si consider_whse_transfer_first = TRUE
                if (Boolean(sc.consider_whse_transfer_first) && runScope === 'BY_WAREHOUSE') {
                  const whSurplusMap = surplusByItemWh.get(itemCode);
                  if (whSurplusMap) {
                    for (const [candWh, exc] of Array.from(whSurplusMap.entries())) {
                      if (candWh !== destWh && exc.gte(orderQty)) {
                        orderType = 'INVENTORY_TRANSFER_REQ';
                        fromWh = candWh;
                        whSurplusMap.set(candWh, exc.sub(orderQty));
                        break;
                      }
                    }
                  }
                }

                const lt = Number(item.lead_time_days ?? 0);
                const considerHol =
                  orderType === 'PRODUCTION_ORDER'
                    ? Boolean(sc.consider_holidays_prod)
                    : Boolean(sc.consider_holidays_purch);
                const releaseDate = subtractWorkingDaysUtc({
                  dueDate: d,
                  leadTimeDays: orderType === 'INVENTORY_TRANSFER_REQ' ? 0 : lt,
                  considerHolidays: considerHol,
                  holidayDates: holidaySet,
                });

                const isPastDue = releaseDate < refToday;
                if (isPastDue) {
                  exceptionCode = 'PAST_DUE_RELEASE';
                  pastDueCount++;
                }

                if (orderType === 'PRODUCTION_ORDER' && !bomMap.has(itemCode)) {
                  exceptionCode = exceptionCode ?? 'MISSING_BOM';
                }

                const vendorCode =
                  orderType === 'PURCHASE_ORDER' ||
                  orderType === 'PURCHASE_QUOTATION' ||
                  orderType === 'PURCHASE_REQUEST'
                    ? item.preferred_vendor_code
                      ? String(item.preferred_vendor_code)
                      : null
                    : null;
                const vendorId = vendorCode ? vendorIdByCode.get(vendorCode) ?? null : null;
                const unitPrice = ErpDecimal.from(
                  String(item.avg_cost_pyg || item.standard_cost_lc || item.unit_price_pyg || 0),
                  4
                );
                const lineTotal = orderQty.mul(unitPrice, 2, 'HALF_UP');

                const recIns = await client.query(
                  `INSERT INTO mrp_recommendations (
                     run_id, scenario_id, company_id, order_type, item_id, item_code, item_name,
                     warehouse_code, from_warehouse_code, vendor_bp_id, vendor_bp_code,
                     uom_code, recommended_qty, user_adjusted_qty, release_date, due_date,
                     is_past_due_release, unit_price_doc, currency_code, line_total_doc, exception_code
                   ) VALUES (
                     $1, $2, $3, $4, $5, $6, $7,
                     $8, $9, $10, $11,
                     $12, $13, $13, $14::DATE, $15::DATE,
                     $16, $17, 'PYG', $18, $19
                   ) RETURNING *`,
                  [
                    runId,
                    scenarioId,
                    ctx.companyId,
                    orderType,
                    Number(item.item_id),
                    itemCode,
                    String(item.name),
                    destWh,
                    fromWh,
                    vendorId,
                    vendorCode,
                    String(item.unit_measure || 'UN'),
                    orderQty.toFixed(6),
                    releaseDate,
                    d,
                    isPastDue,
                    unitPrice.toFixed(4),
                    lineTotal.toFixed(2),
                    exceptionCode,
                  ]
                );
                const recRow = normalizeMrpRowDates(recIns.rows[0]);
                insertedRecs.push(recRow);

                const pegRec = await client.query(
                  `INSERT INTO mrp_run_pegging (
                     run_id, company_id, item_id, item_code, warehouse_code, event_date,
                     flow_direction, source_type, source_obj_type, source_doc_entry, quantity
                   ) VALUES ($1, $2, $3, $4, $5, $6::DATE, 'SUPPLY', 'MRP_RECOMMENDATION', 199, $7, $8)
                   RETURNING *`,
                  [
                    runId,
                    ctx.companyId,
                    Number(item.item_id),
                    itemCode,
                    scopeWh,
                    d,
                    Number(recRow.recommendation_id),
                    orderQty.toFixed(6),
                  ]
                );
                insertedPegging.push(normalizeMrpRowDates(pegRec.rows[0]));

                if (orderType === 'INVENTORY_TRANSFER_REQ' && fromWh) {
                  await client.query(
                    `INSERT INTO mrp_run_pegging (
                       run_id, company_id, item_id, item_code, warehouse_code, event_date,
                       flow_direction, source_type, source_obj_type, source_doc_entry, quantity
                     ) VALUES ($1, $2, $3, $4, $5, $6::DATE, 'DEMAND', 'TRANSFER_REQ_OUT', 199, $7, $8)`,
                    [
                      runId,
                      ctx.companyId,
                      Number(item.item_id),
                      itemCode,
                      fromWh,
                      d,
                      Number(recRow.recommendation_id),
                      orderQty.toFixed(6),
                    ]
                  );
                }

                // Propagar Demanda Dependiente BOM hacia niveles > L
                if (orderType === 'PRODUCTION_ORDER' && bomMap.has(itemCode)) {
                  injectBomDependentDemand(
                    itemCode,
                    orderQty,
                    releaseDate,
                    Number(recRow.recommendation_id),
                    destWh
                  );
                }
              }

              const resIns = await client.query(
                `INSERT INTO mrp_run_results (
                   run_id, company_id, item_id, item_code, warehouse_code, low_level_code,
                   bucket_date, is_past_due_bucket, opening_stock_qty, supply_qty,
                   gross_demand_qty, net_requirement_qty, recommended_receipt_qty,
                   closing_stock_qty, safety_stock_target_qty
                 ) VALUES (
                   $1, $2, $3, $4, $5, $6,
                   $7::DATE, $8, $9, $10,
                   $11, $12, $13,
                   $14, $15
                 ) RETURNING *`,
                [
                  runId,
                  ctx.companyId,
                  Number(item.item_id),
                  itemCode,
                  scopeWh,
                  level,
                  d,
                  evs.some((e) => e.eventDate === d && e.isPastDue),
                  openingForBucket.toFixed(6),
                  daySupply.toFixed(6),
                  dayDemand.toFixed(6),
                  lot.netRequirementQty,
                  recReceipt.toFixed(6),
                  projected.toFixed(6),
                  lot.safetyTargetQty,
                ]
              );
              insertedResults.push(normalizeMrpRowDates(resIns.rows[0]));
            }
          }
        }
      }

      const finRun = await client.query(
        `UPDATE mrp_runs
         SET status = 'COMPLETED',
             finished_at = NOW(),
             items_processed = $3,
             max_bom_depth = $4,
             recommendations_count = $5,
             past_due_warnings_count = $6
         WHERE run_id = $1 AND company_id = $2
         RETURNING *`,
        [runId, ctx.companyId, selectedItemCodes.size, maxDepth, insertedRecs.length, pastDueCount]
      );
      await client.query(
        `UPDATE mrp_scenarios SET last_run_id = $3, last_run_at = NOW() WHERE company_id = $1 AND scenario_id = $2`,
        [ctx.companyId, scenarioId, runId]
      );

      return {
        run: normalizeMrpRowDates(finRun.rows[0]),
        recommendations: insertedRecs,
        results: insertedResults,
        pegging: insertedPegging,
      };
    });
  }

  async getRunDetail(ctx: Mod02Context, runId: number) {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM mrp_runs WHERE company_id = $1 AND run_id = $2 LIMIT 1`,
        [ctx.companyId, runId]
      );
      if (!r.rows.length) {
        throw new Mod12ApiError(404, 'MRP_RUN_NOT_FOUND', `Corrida MRP #${runId} no encontrada.`);
      }
      return normalizeMrpRowDates(r.rows[0]);
    });
  }

  async getRunResults(ctx: Mod02Context, runId: number): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM mrp_run_results
         WHERE company_id = $1 AND run_id = $2
         ORDER BY low_level_code ASC, item_code ASC, warehouse_code ASC, bucket_date ASC`,
        [ctx.companyId, runId]
      );
      return r.rows.map(normalizeMrpRowDates);
    });
  }

  async getRunPegging(
    ctx: Mod02Context,
    runId: number,
    filters: { itemCode?: string } = {}
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = filters.itemCode
        ? await client.query(
            `SELECT * FROM mrp_run_pegging
             WHERE company_id = $1 AND run_id = $2 AND item_code = $3
             ORDER BY event_date ASC, pegging_id ASC`,
            [ctx.companyId, runId, filters.itemCode.trim()]
          )
        : await client.query(
            `SELECT * FROM mrp_run_pegging
             WHERE company_id = $1 AND run_id = $2
             ORDER BY item_code ASC, event_date ASC, pegging_id ASC`,
            [ctx.companyId, runId]
          );
      return r.rows.map(normalizeMrpRowDates);
    });
  }

  // --------------------------------------------------------------------------
  // 4. Recomendaciones y Conversión Masiva con SAVEPOINT + Consolidación PO
  // --------------------------------------------------------------------------

  async listRecommendations(
    ctx: Mod02Context,
    runId: number
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM mrp_recommendations
         WHERE company_id = $1 AND run_id = $2
         ORDER BY recommendation_id ASC`,
        [ctx.companyId, runId]
      );
      return r.rows.map(normalizeMrpRowDates);
    });
  }

  async updateRecommendation(
    ctx: Mod02Context,
    recommendationId: number,
    patch: {
      userAdjustedQty?: string | number;
      vendorBpCode?: string | null;
      releaseDate?: string;
      dueDate?: string;
      status?: 'RECOMMENDED' | 'SELECTED' | 'DISMISSED';
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ex = await client.query(
        `SELECT * FROM mrp_recommendations WHERE company_id = $1 AND recommendation_id = $2 FOR UPDATE`,
        [ctx.companyId, recommendationId]
      );
      if (!ex.rows.length) {
        throw new Mod12ApiError(404, 'MRP_REC_NOT_FOUND', `Recomendación #${recommendationId} no encontrada.`);
      }
      if (String(ex.rows[0].status) === 'CONVERTED') {
        throw new Mod12ApiError(
          409,
          'MRP_RECOMMENDATION_ALREADY_CONVERTED',
          `La recomendación #${recommendationId} ya fue convertida.`
        );
      }

      let vendorId = ex.rows[0].vendor_bp_id ? Number(ex.rows[0].vendor_bp_id) : null;
      let vendorCode = ex.rows[0].vendor_bp_code ? String(ex.rows[0].vendor_bp_code) : null;
      if (patch.vendorBpCode !== undefined) {
        vendorCode = patch.vendorBpCode;
        if (vendorCode) {
          const vr = await client.query(
            `SELECT bp_id FROM bp_master WHERE company_id = $1 AND bp_code = $2`,
            [ctx.companyId, vendorCode.trim()]
          );
          vendorId = vr.rows.length ? Number(vr.rows[0].bp_id) : null;
        } else {
          vendorId = null;
        }
      }

      const upd = await client.query(
        `UPDATE mrp_recommendations
         SET user_adjusted_qty = COALESCE($3, user_adjusted_qty),
             vendor_bp_id = $4,
             vendor_bp_code = $5,
             release_date = COALESCE($6::DATE, release_date),
             due_date = COALESCE($7::DATE, due_date),
             status = COALESCE($8, status),
             version = version + 1
         WHERE company_id = $1 AND recommendation_id = $2
         RETURNING *`,
        [
          ctx.companyId,
          recommendationId,
          patch.userAdjustedQty !== undefined ? ErpDecimal.from(patch.userAdjustedQty, 6).toFixed(6) : null,
          vendorId,
          vendorCode,
          patch.releaseDate ?? null,
          patch.dueDate ?? null,
          patch.status ?? null,
        ]
      );
      return normalizeMrpRowDates(upd.rows[0]);
    });
  }

  async convertRecommendations(
    ctx: Mod02Context,
    runId: number,
    input: {
      recommendationIds: number[];
      poConsolidationMode?: PoConsolidationMode;
      postingDate?: string;
      continueOnError?: boolean;
    }
  ): Promise<{
    convertedCount: number;
    failedCount: number;
    purchaseOrdersCreated: Array<{ docEntry: number; docNum: number; vendorBpCode: string; linesCount: number }>;
    productionOrdersCreated: Array<{ docEntry: number; docNum: number; itemCode: string }>;
    transferRequestsCreated: Array<{ docEntry: number; docNum: number; itemCode: string }>;
    recommendations: Array<Record<string, unknown>>;
  }> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    await this.purchasing.ensureCompanyPurchasingBootstrapped(ctx);
    const ids = input.recommendationIds ?? [];
    if (ids.length === 0) {
      throw new Mod12ApiError(400, 'MRP_CONVERT_EMPTY', 'Debe seleccionar al menos una recomendación.');
    }

    const consMode = input.poConsolidationMode ?? 'CONSOLIDATE_PO_BY_VENDOR';
    const postDate = input.postingDate ?? new Date().toISOString().slice(0, 10);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const scChk = await client.query(
        `SELECT s.is_simulation
         FROM mrp_runs r
         JOIN mrp_scenarios s ON s.scenario_id = r.scenario_id
         WHERE r.company_id = $1 AND r.run_id = $2`,
        [ctx.companyId, runId]
      );
      if (!scChk.rows.length) {
        throw new Mod12ApiError(404, 'MRP_RUN_NOT_FOUND', `Corrida #${runId} no encontrada.`);
      }
      if (Boolean(scChk.rows[0].is_simulation)) {
        throw new Mod12ApiError(
          409,
          'MRP_SIMULATION_CANNOT_CONVERT',
          'No se pueden generar documentos reales desde un escenario en modo Simulación.'
        );
      }

      // Bloqueo pesimista SELECT ... FOR UPDATE (Edge Case #2 Concurrencia)
      const recsRes = await client.query(
        `SELECT * FROM mrp_recommendations
         WHERE company_id = $1 AND run_id = $2 AND recommendation_id = ANY($3::bigint[])
         ORDER BY recommendation_id ASC
         FOR UPDATE`,
        [ctx.companyId, runId, ids]
      );
      if (recsRes.rows.length !== ids.length) {
        throw new Mod12ApiError(404, 'MRP_REC_NOT_FOUND', 'Una o más recomendaciones no existen.');
      }

      for (const r of recsRes.rows) {
        if (String(r.status) === 'CONVERTED') {
          throw new Mod12ApiError(
            409,
            'MRP_RECOMMENDATION_ALREADY_CONVERTED',
            `La recomendación #${r.recommendation_id} (${r.item_code}) ya fue convertida previamente.`
          );
        }
        if (String(r.status) === 'DISMISSED') {
          throw new Mod12ApiError(
            409,
            'MRP_RECOMMENDATION_DISMISSED',
            `La recomendación #${r.recommendation_id} está descartada.`
          );
        }
      }

      const posCreated: Array<{ docEntry: number; docNum: number; vendorBpCode: string; linesCount: number }> = [];
      const prodOrdersCreated: Array<{ docEntry: number; docNum: number; itemCode: string }> = [];
      const transfersCreated: Array<{ docEntry: number; docNum: number; itemCode: string }> = [];
      let convertedCount = 0;
      let failedCount = 0;

      // Agrupar Purchase Orders según consMode
      const poGroups = new Map<string, Array<Record<string, unknown>>>();
      const nonPoRecs: Array<Record<string, unknown>> = [];

      for (const rec of recsRes.rows) {
        if (String(rec.order_type) === 'PURCHASE_ORDER') {
          const vCode = rec.vendor_bp_code ? String(rec.vendor_bp_code) : '';
          const groupKey =
            consMode === 'CONSOLIDATE_PO_BY_VENDOR'
              ? `V:${vCode}`
              : consMode === 'CONSOLIDATE_PO_BY_VENDOR_AND_DATE'
                ? `VD:${vCode}:${isoDate(rec.release_date)}:${isoDate(rec.due_date)}`
                : `ONE:${rec.recommendation_id}`;
          const arr = poGroups.get(groupKey) ?? [];
          arr.push(rec);
          poGroups.set(groupKey, arr);
        } else {
          nonPoRecs.push(rec);
        }
      }

      let spIdx = 0;
      // A) Convertir grupos de Pedidos de Compra (`ObjType 22`)
      for (const [, grp] of Array.from(poGroups.entries())) {
        const spName = `sp_mrp_conv_${++spIdx}`;
        await client.query(`SAVEPOINT ${spName}`);
        try {
          const vCode = grp[0].vendor_bp_code ? String(grp[0].vendor_bp_code) : '';
          if (!vCode) {
            throw new Mod12ApiError(422, 'MISSING_VENDOR', 'Recomendación de compra sin proveedor asignado.');
          }
          const deliveryDt = isoDate(grp[0].due_date);
          const createdPo = await this.purchasing.createOrderInTx(client, ctx, {
            bpCode: vCode,
            postingDate: postDate,
            deliveryDate: deliveryDt,
            currencyCode: String(grp[0].currency_code || 'PYG'),
            remarks: `Consolidado MRP Corrida #${runId}`,
            lines: grp.map((g) => ({
              itemId: Number(g.item_id),
              itemCode: String(g.item_code),
              description: String(g.item_name || g.item_code),
              unitMeasure: String(g.uom_code || 'UN'),
              quantity: String(g.user_adjusted_qty),
              unitPriceFc: String(g.unit_price_doc || 0),
              taxCode: 'IVA10',
            })),
          });

          for (const g of grp) {
            await client.query(
              `UPDATE mrp_recommendations
               SET status = 'CONVERTED',
                   converted_obj_type = 22,
                   converted_doc_entry = $3,
                   converted_at = NOW(),
                   converted_by = $4,
                   version = version + 1
               WHERE company_id = $1 AND recommendation_id = $2`,
              [ctx.companyId, Number(g.recommendation_id), createdPo.docEntry, ctx.userId]
            );
            convertedCount++;
          }
          posCreated.push({
            docEntry: createdPo.docEntry,
            docNum: createdPo.docNum,
            vendorBpCode: vCode,
            linesCount: grp.length,
          });
          await client.query(`RELEASE SAVEPOINT ${spName}`);
        } catch (err) {
          await client.query(`ROLLBACK TO SAVEPOINT ${spName}`);
          await client.query(`RELEASE SAVEPOINT ${spName}`);
          const msg = err instanceof Error ? err.message : 'Error convirtiendo Pedido de Compra.';
          if (!input.continueOnError) throw err;
          for (const g of grp) {
            await client.query(
              `UPDATE mrp_recommendations SET status = 'FAILED', conversion_error = $3 WHERE company_id = $1 AND recommendation_id = $2`,
              [ctx.companyId, Number(g.recommendation_id), msg]
            );
            failedCount++;
          }
        }
      }

      // B) Convertir Órdenes de Fabricación (202), Traslados (1250000001) u otros
      for (const rec of nonPoRecs) {
        const spName = `sp_mrp_conv_${++spIdx}`;
        await client.query(`SAVEPOINT ${spName}`);
        try {
          const ot = String(rec.order_type) as MrpOrderType;
          if (ot === 'PRODUCTION_ORDER') {
            const bomChk = await client.query(
              `SELECT 1 FROM prod_bom_headers
               WHERE company_id = $1 AND parent_item_id = $2 AND is_active = TRUE AND bom_type = 'PRODUCTION' LIMIT 1`,
              [ctx.companyId, Number(rec.item_id)]
            );
            const ord = await this.production.createOrderInTx(client, ctx, {
              orderType: bomChk.rows.length ? 'STANDARD' : 'SPECIAL',
              parentItemId: Number(rec.item_id),
              parentItemCode: String(rec.item_code),
              plannedQty: String(rec.user_adjusted_qty),
              warehouseCode: String(rec.warehouse_code),
              postingDate: postDate,
              startDate: isoDate(rec.release_date),
              dueDate: isoDate(rec.due_date),
              originType: 'MRP',
              mrpRecommendationId: Number(rec.recommendation_id),
              remarks: `Generado desde MRP Corrida #${runId}`,
              autoRelease: false,
            } as Parameters<Mod11ProductionPgService['createOrderInTx']>[2]);

            const ordEntry = Number(ord.doc_entry);
            const ordNum = Number(ord.doc_num);
            await client.query(
              `UPDATE mrp_recommendations
               SET status = 'CONVERTED',
                   converted_obj_type = 202,
                   converted_doc_entry = $3,
                   converted_at = NOW(),
                   converted_by = $4,
                   version = version + 1
               WHERE company_id = $1 AND recommendation_id = $2`,
              [ctx.companyId, Number(rec.recommendation_id), ordEntry, ctx.userId]
            );
            prodOrdersCreated.push({ docEntry: ordEntry, docNum: ordNum, itemCode: String(rec.item_code) });
            convertedCount++;
          } else if (ot === 'INVENTORY_TRANSFER_REQ') {
            if (!rec.from_warehouse_code || rec.from_warehouse_code === rec.warehouse_code) {
              throw new Mod12ApiError(422, 'INVALID_TRANSFER_WAREHOUSES', 'Almacén origen y destino inválidos.');
            }
            const trNum = await nextAtomicDocNumInTx(client, {
              companyId: ctx.companyId,
              scopeKey: 'mrp_transfer_requests',
              fallbackTable: 'mrp_transfer_requests',
            });
            const trIns = await client.query(
              `INSERT INTO mrp_transfer_requests (
                 company_id, doc_num, posting_date, due_date, from_warehouse_code, to_warehouse_code,
                 item_id, item_code, quantity, mrp_recommendation_id
               ) VALUES ($1, $2, $3::DATE, $4::DATE, $5, $6, $7, $8, $9, $10) RETURNING doc_entry`,
              [
                ctx.companyId,
                trNum,
                postDate,
                isoDate(rec.due_date),
                String(rec.from_warehouse_code),
                String(rec.warehouse_code),
                Number(rec.item_id),
                String(rec.item_code),
                String(rec.user_adjusted_qty),
                Number(rec.recommendation_id),
              ]
            );
            const trEntry = Number(trIns.rows[0].doc_entry);
            await client.query(
              `UPDATE mrp_recommendations
               SET status = 'CONVERTED',
                   converted_obj_type = 1250000001,
                   converted_doc_entry = $3,
                   converted_at = NOW(),
                   converted_by = $4,
                   version = version + 1
               WHERE company_id = $1 AND recommendation_id = $2`,
              [ctx.companyId, Number(rec.recommendation_id), trEntry, ctx.userId]
            );
            transfersCreated.push({ docEntry: trEntry, docNum: trNum, itemCode: String(rec.item_code) });
            convertedCount++;
          } else {
            // PURCHASE_QUOTATION / PURCHASE_REQUEST en la misma transacción
            const req = await this.purchasing.createRequestInTx(client, ctx, {
              requesterName: 'Planificación MRP',
              departmentCode: 'MRP',
              postingDate: postDate,
              reqDate: isoDate(rec.due_date),
              currencyCode: String(rec.currency_code || 'PYG'),
              lines: [
                {
                  itemId: Number(rec.item_id),
                  itemCode: String(rec.item_code),
                  quantity: String(rec.user_adjusted_qty),
                  estUnitPriceFc: String(rec.unit_price_doc || 0),
                },
              ],
            });
            await client.query(
              `UPDATE mrp_recommendations
               SET status = 'CONVERTED',
                   converted_obj_type = 1470000113,
                   converted_doc_entry = $3,
                   converted_at = NOW(),
                   converted_by = $4,
                   version = version + 1
               WHERE company_id = $1 AND recommendation_id = $2`,
              [ctx.companyId, Number(rec.recommendation_id), req.docEntry, ctx.userId]
            );
            convertedCount++;
          }
          await client.query(`RELEASE SAVEPOINT ${spName}`);
        } catch (err) {
          await client.query(`ROLLBACK TO SAVEPOINT ${spName}`);
          await client.query(`RELEASE SAVEPOINT ${spName}`);
          const msg = err instanceof Error ? err.message : 'Error convirtiendo recomendación MRP.';
          if (!input.continueOnError) throw err;
          await client.query(
            `UPDATE mrp_recommendations SET status = 'FAILED', conversion_error = $3 WHERE company_id = $1 AND recommendation_id = $2`,
            [ctx.companyId, Number(rec.recommendation_id), msg]
          );
          failedCount++;
        }
      }

      const finalRecs = await client.query(
        `SELECT * FROM mrp_recommendations WHERE company_id = $1 AND run_id = $2 ORDER BY recommendation_id ASC`,
        [ctx.companyId, runId]
      );

      return {
        convertedCount,
        failedCount,
        purchaseOrdersCreated: posCreated,
        productionOrdersCreated: prodOrdersCreated,
        transferRequestsCreated: transfersCreated,
        recommendations: finalRecs.rows.map(normalizeMrpRowDates),
      };
    });
  }

  // --------------------------------------------------------------------------
  // 5. Overview e Informes MRP (Excepciones, MAPE, Gasto Proyectado y Carga)
  // --------------------------------------------------------------------------

  async getOverview(ctx: Mod02Context) {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const intervals = await client.query(
        `SELECT * FROM mrp_order_intervals WHERE company_id = $1 ORDER BY interval_id ASC`,
        [ctx.companyId]
      );
      const invChk = await client.query<{ has_inv_items: boolean; has_inv_wh: boolean }>(
        `SELECT
           to_regclass('public.inv_items') IS NOT NULL AS has_inv_items,
           to_regclass('public.inv_warehouses') IS NOT NULL AS has_inv_wh`
      );
      const warehouses = await client.query(
        `SELECT * FROM mrp_warehouses WHERE company_id = $1 ORDER BY warehouse_id ASC`,
        [ctx.companyId]
      );
      let mergedWarehouses = warehouses.rows;
      if (invChk.rows[0]?.has_inv_wh) {
        const invWhRes = await client.query(
          `SELECT warehouse_id, warehouse_code, name, is_nettable, is_active FROM inv_warehouses
           WHERE company_id = $1 AND is_active = TRUE ORDER BY warehouse_id ASC`,
          [ctx.companyId]
        );
        const byWhCode = new Map<string, Record<string, unknown>>();
        for (const w of warehouses.rows) byWhCode.set(String(w.warehouse_code), w);
        for (const w of invWhRes.rows) {
          if (!byWhCode.has(String(w.warehouse_code))) {
            byWhCode.set(String(w.warehouse_code), w);
          }
        }
        mergedWarehouses = Array.from(byWhCode.values());
      }
      const forecasts = await client.query(
        `SELECT * FROM mrp_forecasts WHERE company_id = $1 ORDER BY forecast_id DESC`,
        [ctx.companyId]
      );
      const scenarios = await client.query(
        `SELECT * FROM mrp_scenarios WHERE company_id = $1 ORDER BY scenario_id DESC`,
        [ctx.companyId]
      );
      const latestRun = await client.query(
        `SELECT * FROM mrp_runs WHERE company_id = $1 ORDER BY run_id DESC LIMIT 1`,
        [ctx.companyId]
      );
      const openRecs = await client.query(
        `SELECT COUNT(*)::INT AS cnt, COALESCE(SUM(line_total_doc), 0)::NUMERIC AS total_spend
         FROM mrp_recommendations
         WHERE company_id = $1 AND status IN ('RECOMMENDED', 'SELECTED')`,
        [ctx.companyId]
      );
      const items = await client.query(
        `SELECT item_id, item_code, name, procurement_method, lead_time_days, min_stock_qty, max_stock_qty, is_phantom_item
         FROM demo_items WHERE company_id = $1 AND is_active = TRUE ORDER BY item_code ASC LIMIT 200`,
        [ctx.companyId]
      );
      let mergedItems = items.rows;
      if (invChk.rows[0]?.has_inv_items) {
        const invItRes = await client.query(
          `SELECT item_id, item_code, item_name AS name, procurement_method, lead_time_days,
                  min_stock_qty, max_stock_qty, FALSE AS is_phantom_item
           FROM inv_items WHERE company_id = $1 AND is_active = TRUE ORDER BY item_code ASC LIMIT 200`,
          [ctx.companyId]
        );
        const byCode = new Map<string, Record<string, unknown>>();
        for (const it of items.rows) byCode.set(String(it.item_code), it);
        for (const it of invItRes.rows) {
          if (!byCode.has(String(it.item_code))) byCode.set(String(it.item_code), it);
        }
        mergedItems = Array.from(byCode.values()).sort((a, b) =>
          String(a.item_code).localeCompare(String(b.item_code))
        );
      }

      return {
        kpis: {
          forecastsCount: forecasts.rows.length,
          scenariosCount: scenarios.rows.length,
          intervalsCount: intervals.rows.length,
          openRecommendationsCount: Number(openRecs.rows[0]?.cnt ?? 0),
          projectedSpendLc: String(openRecs.rows[0]?.total_spend ?? '0'),
          lastRunId: latestRun.rows[0]?.run_id ? Number(latestRun.rows[0].run_id) : null,
          pastDueWarningsCount: Number(latestRun.rows[0]?.past_due_warnings_count ?? 0),
        },
        intervals: intervals.rows,
        warehouses: mergedWarehouses,
        forecasts: forecasts.rows.map(normalizeMrpRowDates),
        scenarios: scenarios.rows.map(normalizeMrpRowDates),
        latestRun: latestRun.rows[0] ? normalizeMrpRowDates(latestRun.rows[0]) : null,
        items: mergedItems,
      };
    });
  }

  async getReport(
    ctx: Mod02Context,
    reportType: string,
    params: { runId?: number | null } = {}
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyMrpBootstrapped(ctx);
    const kind = reportType.trim().toLowerCase();

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      let targetRunId = params.runId ?? null;
      if (!targetRunId) {
        const lr = await client.query(
          `SELECT run_id FROM mrp_runs WHERE company_id = $1 AND status = 'COMPLETED' ORDER BY run_id DESC LIMIT 1`,
          [ctx.companyId]
        );
        targetRunId = lr.rows[0]?.run_id ? Number(lr.rows[0].run_id) : null;
      }

      if (kind === 'exceptions') {
        if (!targetRunId) return { reportType: kind, runId: null, rows: [] };
        const r = await client.query(
          `SELECT recommendation_id, order_type, item_code, item_name, warehouse_code,
                  recommended_qty, release_date, due_date, is_past_due_release, exception_code, status
           FROM mrp_recommendations
           WHERE company_id = $1 AND run_id = $2
             AND (is_past_due_release = TRUE OR exception_code IS NOT NULL)
           ORDER BY release_date ASC, recommendation_id ASC`,
          [ctx.companyId, targetRunId]
        );
        return { reportType: kind, runId: targetRunId, rows: r.rows.map(normalizeMrpRowDates) };
      }

      if (kind === 'forecast-accuracy') {
        const r = await client.query(
          `SELECT f.forecast_id, f.code, f.name, f.forecast_method, f.view_bucket,
                  f.accuracy_mape_pct, f.start_date, f.end_date,
                  COUNT(l.line_num)::INT AS lines_count,
                  COALESCE(SUM(l.quantity), 0)::NUMERIC AS total_forecast_qty
           FROM mrp_forecasts f
           LEFT JOIN mrp_forecast_lines l ON l.forecast_id = f.forecast_id
           WHERE f.company_id = $1
           GROUP BY f.forecast_id
           ORDER BY f.forecast_id DESC`,
          [ctx.companyId]
        );
        return { reportType: kind, rows: r.rows.map(normalizeMrpRowDates) };
      }

      if (kind === 'projected-spend') {
        if (!targetRunId) return { reportType: kind, runId: null, rows: [] };
        const r = await client.query(
          `SELECT COALESCE(vendor_bp_code, 'SIN-PROVEEDOR') AS vendor_bp_code,
                  order_type,
                  COUNT(*)::INT AS recommendations_count,
                  SUM(user_adjusted_qty)::NUMERIC AS total_qty,
                  SUM(line_total_doc)::NUMERIC AS total_spend_lc
           FROM mrp_recommendations
           WHERE company_id = $1 AND run_id = $2
             AND order_type IN ('PURCHASE_ORDER', 'PURCHASE_QUOTATION', 'PURCHASE_REQUEST')
           GROUP BY COALESCE(vendor_bp_code, 'SIN-PROVEEDOR'), order_type
           ORDER BY total_spend_lc DESC`,
          [ctx.companyId, targetRunId]
        );
        return { reportType: kind, runId: targetRunId, rows: r.rows };
      }

      if (kind === 'capacity-preview') {
        if (!targetRunId) return { reportType: kind, runId: null, rows: [] };
        const r = await client.query(
          `SELECT r.item_code, r.item_name, r.release_date, r.due_date, r.user_adjusted_qty AS planned_make_qty,
                  COALESCE(res.resource_code, 'SIN-RECURSO') AS resource_code,
                  COALESCE(bl.quantity, 0) * r.user_adjusted_qty AS projected_resource_hours
           FROM mrp_recommendations r
           LEFT JOIN prod_bom_headers bh ON bh.company_id = r.company_id AND bh.parent_item_id = r.item_id AND bh.bom_type = 'PRODUCTION'
           LEFT JOIN prod_bom_lines bl ON bl.bom_id = bh.bom_id AND bl.line_type = 'RESOURCE'
           LEFT JOIN rsc_master res ON res.resource_id = bl.resource_id
           WHERE r.company_id = $1 AND r.run_id = $2 AND r.order_type = 'PRODUCTION_ORDER'
           ORDER BY r.release_date ASC`,
          [ctx.companyId, targetRunId]
        );
        return { reportType: kind, runId: targetRunId, rows: r.rows.map(normalizeMrpRowDates) };
      }

      throw new Mod12ApiError(404, 'MRP_REPORT_NOT_FOUND', `Informe MRP '${reportType}' no soportado.`);
    });
  }

  async getQuickReplenishment(ctx: Mod02Context) {
    await this.ensureCompanyMrpBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);

      const itemsRes = await client.query(
        `SELECT item_id, item_code, name, unit_measure,
                qty_on_hand, qty_committed, qty_ordered,
                avg_cost_pyg, standard_cost_lc,
                procurement_method, min_stock_qty, max_stock_qty, reorder_point_qty,
                preferred_vendor_code, default_warehouse_code
         FROM demo_items
         WHERE company_id = $1 AND is_active = TRUE
         ORDER BY item_code ASC LIMIT 200`,
        [ctx.companyId]
      );

      const bomRes = await client.query(
        `SELECT parent_item_id FROM prod_bom_headers
         WHERE company_id = $1 AND is_active = TRUE AND bom_type = 'PRODUCTION'`,
        [ctx.companyId]
      );
      const bomParents = new Set(bomRes.rows.map((r) => Number(r.parent_item_id)));

      const rules: Array<{
        itemId: number;
        itemCode: string;
        itemName: string;
        uomCode: string;
        warehouseCode: string;
        inStockQty: number;
        committedQty: number;
        orderedQty: number;
        availableQty: number;
        minStockQty: number;
        reorderPointQty: number;
        maxStockQty: number;
        shortageQty: number;
        suggestedQty: number;
        needsReplenishment: boolean;
        routeType: 'MAKE' | 'BUY';
        unitCostLc: number;
        estimatedTotalLc: number;
        preferredVendorCode: string | null;
      }> = [];

      let itemsBelowMin = 0;
      let buyCount = 0;
      let makeCount = 0;
      let estimatedSpendLc = 0;

      const fallbackWh = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId);

      for (const r of itemsRes.rows) {
        const itemId = Number(r.item_id);
        const inStockQty = Number(r.qty_on_hand ?? 0);
        const committedQty = Number(r.qty_committed ?? 0);
        const orderedQty = Number(r.qty_ordered ?? 0);
        const availableQty = inStockQty + orderedQty - committedQty;
        const minStockQty = Number(r.min_stock_qty ?? 0);
        const reorderPointQty = Number(r.reorder_point_qty ?? 0);
        const maxStockQty = Number(r.max_stock_qty ?? 0);

        const triggerLevel = Math.max(minStockQty, reorderPointQty);
        const targetLevel = maxStockQty > triggerLevel ? maxStockQty : triggerLevel;
        const needsReplenishment = triggerLevel > 0 && availableQty < triggerLevel;
        const shortageQty = needsReplenishment
          ? Math.max(0, Number((targetLevel - availableQty).toFixed(2)))
          : 0;
        const suggestedQty = shortageQty > 0 ? Math.ceil(shortageQty) : 0;

        const hasBom = bomParents.has(itemId);
        const routeType: 'MAKE' | 'BUY' =
          String(r.procurement_method ?? 'BUY').toUpperCase() === 'MAKE' || hasBom ? 'MAKE' : 'BUY';
        const unitCostLc = Math.max(
          0,
          Number(r.avg_cost_pyg || 0) > 0 ? Number(r.avg_cost_pyg) : Number(r.standard_cost_lc || 0)
        );
        const estimatedTotalLc = Math.round(suggestedQty * unitCostLc);

        if (needsReplenishment) {
          itemsBelowMin += 1;
          if (routeType === 'MAKE') makeCount += 1;
          else buyCount += 1;
          estimatedSpendLc += estimatedTotalLc;
        }

        rules.push({
          itemId,
          itemCode: String(r.item_code),
          itemName: String(r.name),
          uomCode: String(r.unit_measure || 'UN'),
          warehouseCode: String(r.default_warehouse_code || fallbackWh),
          inStockQty,
          committedQty,
          orderedQty,
          availableQty,
          minStockQty,
          reorderPointQty,
          maxStockQty,
          shortageQty,
          suggestedQty,
          needsReplenishment,
          routeType,
          unitCostLc,
          estimatedTotalLc,
          preferredVendorCode: r.preferred_vendor_code ? String(r.preferred_vendor_code) : null,
        });
      }

      rules.sort((a, b) => {
        if (a.needsReplenishment !== b.needsReplenishment) {
          return a.needsReplenishment ? -1 : 1;
        }
        if (b.shortageQty !== a.shortageQty) return b.shortageQty - a.shortageQty;
        return a.itemCode.localeCompare(b.itemCode);
      });

      return {
        summary: {
          totalEvaluated: rules.length,
          itemsBelowMin,
          buyCount,
          makeCount,
          estimatedSpendLc,
        },
        rules,
      };
    });
  }

  async executeQuickReplenishment(
    ctx: Mod02Context,
    input: {
      postingDate?: string;
      dueDate?: string;
      remarks?: string;
      lines: Array<{
        itemCode: string;
        warehouseCode?: string | null;
        quantity: string | number;
        routeType: 'BUY' | 'MAKE';
        vendorBpCode?: string | null;
      }>;
    }
  ) {
    await this.ensureCompanyMrpBootstrapped(ctx);
    const lines = (input.lines ?? []).filter((l) => Number(l.quantity || 0) > 0);
    if (!lines.length) {
      throw new Mod12ApiError(
        400,
        'MRP_REPLENISH_EMPTY',
        'Seleccioná al menos un artículo con cantidad mayor a cero para reponer.'
      );
    }

    const postingDate = input.postingDate?.slice(0, 10) || new Date().toISOString().slice(0, 10);
    const dueDate = input.dueDate?.slice(0, 10) || postingDate;

    const productionOrdersCreated: Array<{ docEntry: number; docNum: number; itemCode: string }> = [];
    const purchaseOrdersCreated: Array<{ docEntry: number; docNum: number; itemCode: string; kind: 'ORDER' | 'REQUEST' }> = [];

    const makeLines = lines.filter((l) => l.routeType === 'MAKE');
    const buyLines = lines.filter((l) => l.routeType === 'BUY');
    if (buyLines.length > 0) {
      await this.purchasing.ensureCompanyPurchasingBootstrapped(ctx);
    }

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      const defaultWh = await resolveDefaultWarehouseCodeInTx(client, ctx.companyId);

      for (const ml of makeLines) {
        const itRes = await client.query(
          `SELECT item_id, item_code, default_warehouse_code FROM demo_items
           WHERE company_id = $1 AND item_code = $2 LIMIT 1`,
          [ctx.companyId, ml.itemCode.trim()]
        );
        if (!itRes.rows.length) {
          throw new Mod12ApiError(404, 'MRP_ITEM_NOT_FOUND', `Artículo '${ml.itemCode}' no encontrado.`);
        }
        const itemId = Number(itRes.rows[0].item_id);
        const bomChk = await client.query(
          `SELECT 1 FROM prod_bom_headers
           WHERE company_id = $1 AND parent_item_id = $2 AND is_active = TRUE AND bom_type = 'PRODUCTION' LIMIT 1`,
          [ctx.companyId, itemId]
        );
        const ord = await this.production.createOrderInTx(client, ctx, {
          orderType: bomChk.rows.length ? 'STANDARD' : 'SPECIAL',
          parentItemId: itemId,
          parentItemCode: String(itRes.rows[0].item_code),
          plannedQty: String(ml.quantity),
          warehouseCode: ml.warehouseCode?.trim() || String(itRes.rows[0].default_warehouse_code || defaultWh),
          postingDate,
          startDate: postingDate,
          dueDate,
          originType: 'MRP',
          remarks: input.remarks ?? 'Reposición rápida desde Planificación',
          autoRelease: false,
        } as Parameters<Mod11ProductionPgService['createOrderInTx']>[2]);

        productionOrdersCreated.push({
          docEntry: Number(ord.doc_entry),
          docNum: Number(ord.doc_num),
          itemCode: String(itRes.rows[0].item_code),
        });
      }

      if (buyLines.length > 0) {
        const byVendor = new Map<string, typeof buyLines>();
        const noVendor: typeof buyLines = [];
        for (const bl of buyLines) {
          const vc = bl.vendorBpCode?.trim() || '';
          if (vc) {
            const arr = byVendor.get(vc) ?? [];
            arr.push(bl);
            byVendor.set(vc, arr);
          } else {
            noVendor.push(bl);
          }
        }

        for (const [vCode, grp] of Array.from(byVendor.entries())) {
          const codes = grp.map((g) => g.itemCode.trim());
          const costRes = await client.query(
            `SELECT item_code, avg_cost_pyg, standard_cost_lc
             FROM demo_items WHERE company_id = $1 AND item_code = ANY($2::text[])`,
            [ctx.companyId, codes]
          );
          const costMap = new Map<string, string>();
          for (const row of costRes.rows) {
            const eff =
              Number(row.avg_cost_pyg ?? 0) > 0
                ? String(row.avg_cost_pyg)
                : String(row.standard_cost_lc ?? '0');
            costMap.set(String(row.item_code), eff);
          }
          const po = await this.purchasing.createOrderInTx(client, ctx, {
            bpCode: vCode,
            postingDate,
            deliveryDate: dueDate,
            currencyCode: 'PYG',
            remarks: input.remarks ?? 'Reposición rápida desde Planificación',
            lines: grp.map((g) => ({
              itemCode: g.itemCode.trim(),
              quantity: String(g.quantity),
              unitPriceFc: costMap.get(g.itemCode.trim()) ?? '0',
              taxCode: 'IVA10',
            })),
          });
          purchaseOrdersCreated.push({
            docEntry: po.docEntry,
            docNum: po.docNum,
            itemCode: grp.map((x) => x.itemCode).join(', '),
            kind: 'ORDER',
          });
        }

        if (noVendor.length > 0) {
          const req = await this.purchasing.createRequestInTx(client, ctx, {
            requesterName: 'Reposición Rápida',
            departmentCode: 'INV',
            postingDate,
            reqDate: dueDate,
            currencyCode: 'PYG',
            remarks: input.remarks ?? 'Solicitud automática por reposición rápida',
            lines: noVendor.map((g) => ({
              itemCode: g.itemCode.trim(),
              quantity: String(g.quantity),
            })),
          });
          purchaseOrdersCreated.push({
            docEntry: req.docEntry,
            docNum: req.docNum,
            itemCode: noVendor.map((x) => x.itemCode).join(', '),
            kind: 'REQUEST',
          });
        }
      }
    });

    return {
      productionOrdersCreated,
      purchaseOrdersCreated,
      totalCreated: productionOrdersCreated.length + purchaseOrdersCreated.length,
    };
  }
}
