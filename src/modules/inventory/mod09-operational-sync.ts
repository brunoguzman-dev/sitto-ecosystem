import type { PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

interface SyncCapabilityCache {
  hasInvItems: boolean;
  hasDemoItems: boolean;
  hasMrpTables: boolean;
  hasMod11Cols: boolean;
  hasMod12Cols: boolean;
  hasMod13Cols: boolean;
}

let cachedSyncCapabilities: SyncCapabilityCache | null = null;

async function resolveSyncCapabilities(client: PoolClient): Promise<SyncCapabilityCache> {
  if (cachedSyncCapabilities) return cachedSyncCapabilities;
  const tblRes = await client.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name IN ('inv_items', 'demo_items', 'mrp_warehouses', 'mrp_item_warehouse_stock')`
  );
  const tables = new Set(tblRes.rows.map((r) => String(r.table_name)));
  const hasInvItems = tables.has('inv_items');
  const hasDemoItems = tables.has('demo_items');
  const hasMrpTables =
    tables.has('mrp_warehouses') && tables.has('mrp_item_warehouse_stock');

  let cols = new Set<string>();
  if (hasDemoItems) {
    const colRes = await client.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'demo_items'`
    );
    cols = new Set(colRes.rows.map((r) => String(r.column_name)));
  }

  const resolved: SyncCapabilityCache = {
    hasInvItems,
    hasDemoItems,
    hasMrpTables,
    hasMod11Cols:
      cols.has('qty_ordered') &&
      cols.has('valuation_method') &&
      cols.has('standard_cost_lc') &&
      cols.has('is_phantom_item') &&
      cols.has('manage_by_batches') &&
      cols.has('issue_method'),
    hasMod12Cols:
      cols.has('planning_system') &&
      cols.has('procurement_method') &&
      cols.has('lead_time_days') &&
      cols.has('min_stock_qty') &&
      cols.has('max_stock_qty') &&
      cols.has('reorder_point_qty'),
    hasMod13Cols: cols.has('tracking_method'),
  };
  if (
    resolved.hasInvItems &&
    resolved.hasDemoItems &&
    resolved.hasMrpTables &&
    resolved.hasMod11Cols &&
    resolved.hasMod12Cols &&
    resolved.hasMod13Cols
  ) {
    cachedSyncCapabilities = resolved;
  }
  return resolved;
}

/**
 * Sincroniza el catálogo real de Inventario (Mod 09: `inv_items`, `inv_item_warehouse_stock`,
 * `inv_warehouses`) hacia las tablas operativas compartidas (`demo_items`, `mrp_warehouses`,
 * `mrp_item_warehouse_stock`) mediante lotes set-based (sin escrituras N+1 ni pisa `qty_ordered`).
 */
export async function syncMod09CatalogToOperationalInTx(
  client: PoolClient,
  companyId: number
): Promise<number> {
  const caps = await resolveSyncCapabilities(client);
  if (!caps.hasInvItems || !caps.hasDemoItems) {
    return 0;
  }

  let lastItemId = 0;
  let totalSynced = 0;
  const PAGE_SIZE = 1000;
  const MAX_SYNC_ITEMS = 5000;

  while (totalSynced < MAX_SYNC_ITEMS) {
    const batchRes = await client.query(
      `WITH batch_inv AS (
         SELECT i.item_id,
                i.item_code,
                i.item_name,
                COALESCE(u.uom_code, 'UN') AS uom_code,
                COALESCE(NULLIF(UPPER(TRIM(i.default_tax_code)), ''), 'IVA10') AS tax_code,
                i.valuation_method,
                i.tracking_method,
                i.is_phantom_item,
                i.planning_system,
                i.procurement_method,
                i.lead_time_days,
                i.min_inventory_global,
                i.max_inventory_global,
                i.reorder_level_global,
                i.standard_cost_lc,
                i.issue_method_prod,
                i.is_active
         FROM inv_items i
         LEFT JOIN inv_uoms u ON u.uom_id = i.inv_uom_id
         WHERE i.company_id = $1 AND i.item_id > $2
         ORDER BY i.item_id ASC
         LIMIT $3
       ),
       stock_agg AS (
         SELECT s.item_id,
                COALESCE(SUM(s.in_stock_qty), 0) AS total_in_stock,
                COALESCE(SUM(s.committed_qty), 0) AS total_committed,
                COALESCE(SUM(s.ordered_qty), 0) AS total_ordered,
                MAX(NULLIF(s.avg_unit_cost_lc, 0)) AS max_avg_cost_lc
         FROM inv_item_warehouse_stock s
         WHERE s.company_id = $1
           AND s.item_id IN (SELECT item_id FROM batch_inv)
         GROUP BY s.item_id
       ),
       price_agg AS (
         SELECT DISTINCT ON (ip.item_id)
                ip.item_id,
                ip.price AS sales_price_lc
         FROM prc_item_prices ip
         JOIN prc_price_lists pl
           ON pl.company_id = ip.company_id AND pl.price_list_id = ip.price_list_id
         WHERE ip.company_id = $1
           AND ip.item_id IN (SELECT item_id FROM batch_inv)
         ORDER BY ip.item_id, pl.list_num ASC, ip.price_list_id ASC
       ),
       upserted AS (
         INSERT INTO demo_items (
           company_id, item_code, name, unit_measure, unit_price_pyg,
           qty_on_hand, qty_committed, avg_cost_pyg, tax_rate_pct, tax_code, is_active
         )
         SELECT $1,
                b.item_code,
                LEFT(b.item_name, 200),
                LEFT(b.uom_code, 20),
                COALESCE(p.sales_price_lc, 0),
                COALESCE(st.total_in_stock, 0),
                COALESCE(st.total_committed, 0),
                COALESCE(st.max_avg_cost_lc, b.standard_cost_lc, 0),
                CASE WHEN b.tax_code = 'IVA5' THEN 5 WHEN b.tax_code IN ('EXENTA', 'EXENTO') THEN 0 ELSE 10 END,
                b.tax_code,
                b.is_active
         FROM batch_inv b
         LEFT JOIN stock_agg st ON st.item_id = b.item_id
         LEFT JOIN price_agg p ON p.item_id = b.item_id
         ON CONFLICT (company_id, item_code) DO UPDATE SET
           name = EXCLUDED.name,
           unit_measure = EXCLUDED.unit_measure,
           unit_price_pyg = CASE WHEN EXCLUDED.unit_price_pyg > 0 THEN EXCLUDED.unit_price_pyg ELSE demo_items.unit_price_pyg END,
           qty_on_hand = EXCLUDED.qty_on_hand,
           qty_committed = EXCLUDED.qty_committed,
           avg_cost_pyg = CASE WHEN EXCLUDED.avg_cost_pyg > 0 THEN EXCLUDED.avg_cost_pyg ELSE demo_items.avg_cost_pyg END,
           tax_rate_pct = EXCLUDED.tax_rate_pct,
           tax_code = EXCLUDED.tax_code,
           is_active = EXCLUDED.is_active
         RETURNING item_id
       )
       SELECT MAX(item_id)::BIGINT AS max_inv_id, COUNT(*)::INT AS batch_count
       FROM batch_inv`,
      [companyId, lastItemId, PAGE_SIZE]
    );

    const batchCount = Number(batchRes.rows[0]?.batch_count ?? 0);
    if (batchCount === 0) {
      break;
    }

    const nextLastId = Number(batchRes.rows[0]?.max_inv_id ?? lastItemId);
    const setClauses: string[] = [];
    if (caps.hasMod11Cols) {
      setClauses.push(
        `qty_ordered = GREATEST(d.qty_ordered, COALESCE(st.total_ordered, 0))`,
        `valuation_method = CASE WHEN i.valuation_method = 'SERIAL_BATCH' THEN 'MOVING_AVERAGE' ELSE COALESCE(i.valuation_method, 'MOVING_AVERAGE') END`,
        `standard_cost_lc = COALESCE(i.standard_cost_lc, 0)`,
        `is_phantom_item = COALESCE(i.is_phantom_item, FALSE)`,
        `manage_by_batches = (COALESCE(i.tracking_method, 'NONE') = 'BATCH')`,
        `issue_method = COALESCE(i.issue_method_prod, 'BACKFLUSH')`
      );
    }
    if (caps.hasMod12Cols) {
      setClauses.push(
        `planning_system = COALESCE(i.planning_system, 'MRP')`,
        `procurement_method = COALESCE(i.procurement_method, 'BUY')`,
        `lead_time_days = COALESCE(i.lead_time_days, 0)`,
        `min_stock_qty = COALESCE(i.min_inventory_global, 0)`,
        `max_stock_qty = COALESCE(i.max_inventory_global, 0)`,
        `reorder_point_qty = COALESCE(i.reorder_level_global, 0)`
      );
    }
    if (caps.hasMod13Cols) {
      setClauses.push(`tracking_method = COALESCE(i.tracking_method, 'NONE')`);
    }

    if (setClauses.length > 0) {
      await client.query(
        `UPDATE demo_items d
         SET ${setClauses.join(', ')}
         FROM inv_items i
         LEFT JOIN (
           SELECT item_id, COALESCE(SUM(ordered_qty), 0) AS total_ordered
           FROM inv_item_warehouse_stock
           WHERE company_id = $1 AND item_id > $2 AND item_id <= $3
           GROUP BY item_id
         ) st ON st.item_id = i.item_id
         WHERE d.company_id = $1
           AND i.company_id = $1
           AND i.item_id > $2
           AND i.item_id <= $3
           AND d.item_code = i.item_code`,
        [companyId, lastItemId, nextLastId]
      );
    }

    totalSynced += batchCount;
    lastItemId = nextLastId;
    if (batchCount < PAGE_SIZE) {
      break;
    }
  }

  if (totalSynced === 0) {
    return 0;
  }

  if (caps.hasMrpTables) {
    await client.query(
      `INSERT INTO mrp_warehouses (company_id, warehouse_code, name, is_nettable, is_drop_ship, is_active)
       SELECT company_id, warehouse_code, name, is_nettable, is_drop_ship, is_active
       FROM inv_warehouses
       WHERE company_id = $1
       ON CONFLICT (company_id, warehouse_code) DO UPDATE SET
         name = EXCLUDED.name,
         is_nettable = EXCLUDED.is_nettable,
         is_active = EXCLUDED.is_active`,
      [companyId]
    );

    await client.query(
      `INSERT INTO mrp_item_warehouse_stock (
         company_id, item_id, item_code, warehouse_code,
         in_stock_qty, committed_qty, ordered_qty,
         min_stock_qty, max_stock_qty, reorder_point_qty
       )
       SELECT s.company_id,
              d.item_id,
              i.item_code,
              w.warehouse_code,
              s.in_stock_qty,
              s.committed_qty,
              s.ordered_qty,
              GREATEST(s.min_stock_qty, i.min_inventory_global),
              GREATEST(s.max_stock_qty, i.max_inventory_global),
              GREATEST(s.reorder_point_qty, i.reorder_level_global)
       FROM inv_item_warehouse_stock s
       JOIN inv_items i ON i.company_id = s.company_id AND i.item_id = s.item_id
       JOIN inv_warehouses w ON w.company_id = s.company_id AND w.warehouse_id = s.warehouse_id
       JOIN demo_items d ON d.company_id = s.company_id AND d.item_code = i.item_code
       WHERE s.company_id = $1
       ON CONFLICT (company_id, item_id, warehouse_code) DO UPDATE SET
         in_stock_qty = EXCLUDED.in_stock_qty,
         committed_qty = EXCLUDED.committed_qty,
         ordered_qty = GREATEST(mrp_item_warehouse_stock.ordered_qty, EXCLUDED.ordered_qty),
         min_stock_qty = EXCLUDED.min_stock_qty,
         max_stock_qty = EXCLUDED.max_stock_qty,
         reorder_point_qty = EXCLUDED.reorder_point_qty`,
      [companyId]
    );
  }

  return totalSynced;
}

/**
 * Registra en la misma transacción la trazabilidad contable/FIFO en Mod 09
 * (`inv_audit_log` e `inv_fifo_layers`) cuando un movimiento comercial impacta stock.
 */
export async function recordMod09AuditAndFifoInTx(
  client: PoolClient,
  params: {
    companyId: number;
    itemId: number;
    itemCode: string;
    warehouseId: number;
    warehouseCode?: string | null;
    deltaQty: string | number;
    unitCostLc: string | number;
    postingDate: string;
    objType: number;
    docEntry: number;
    docNum: number;
    lineNum: number;
    jeId?: number | null;
  }
): Promise<void> {
  const delta = ErpDecimal.from(String(params.deltaQty ?? '0'), 6);
  if (delta.isZero()) return;

  const regRes = await client.query<{ has_audit: boolean; has_fifo: boolean }>(
    `SELECT
       to_regclass('public.inv_audit_log') IS NOT NULL AS has_audit,
       to_regclass('public.inv_fifo_layers') IS NOT NULL AS has_fifo`
  );
  const hasAudit = Boolean(regRes.rows[0]?.has_audit);
  const hasFifo = Boolean(regRes.rows[0]?.has_fifo);
  if (!hasAudit && !hasFifo) return;

  const qtyMag = delta.abs();
  const unitCost = ErpDecimal.from(String(params.unitCostLc ?? '0'), 6);
  const transAbsVal = qtyMag.mul(unitCost, 4);

  if (hasFifo) {
    if (delta.gt(0)) {
      await client.query(
        `INSERT INTO inv_fifo_layers (
           company_id, item_id, warehouse_id, orig_doc_obj_type, orig_doc_entry, orig_line_num,
           posting_date, orig_qty, open_qty, unit_cost_lc, open_value_lc, is_closed
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::DATE, $8, $8, $9, $10, FALSE)`,
        [
          params.companyId,
          params.itemId,
          params.warehouseId,
          params.objType,
          params.docEntry,
          params.lineNum,
          params.postingDate,
          qtyMag.toFixed(6),
          unitCost.toFixed(6),
          transAbsVal.toFixed(2),
        ]
      );
    } else {
      let rem = qtyMag;
      const openLayers = await client.query(
        `SELECT layer_id, open_qty, unit_cost_lc, open_value_lc
         FROM inv_fifo_layers
         WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3
           AND is_closed = FALSE AND open_qty > 0
         ORDER BY posting_date ASC, layer_id ASC
         FOR UPDATE`,
        [params.companyId, params.itemId, params.warehouseId]
      );
      for (const lr of openLayers.rows) {
        if (rem.lte(0)) break;
        const avail = ErpDecimal.from(String(lr.open_qty), 6);
        const take = rem.gt(avail) ? avail : rem;
        const nextOpen = avail.sub(take);
        const layerCost = ErpDecimal.from(String(lr.unit_cost_lc ?? '0'), 6);
        const layerVal = ErpDecimal.from(String(lr.open_value_lc ?? '0'), 4);
        const deductVal = nextOpen.lte(0) ? layerVal : take.mul(layerCost, 4);
        const nextVal = layerVal.sub(deductVal);
        const safeVal = nextVal.lt(0) ? ErpDecimal.zero(2) : nextVal;
        await client.query(
          `UPDATE inv_fifo_layers
           SET open_qty = $3,
               open_value_lc = $4,
               is_closed = ($3::NUMERIC <= 0)
           WHERE company_id = $1 AND layer_id = $2`,
          [
            params.companyId,
            Number(lr.layer_id),
            nextOpen.toFixed(6),
            safeVal.toFixed(2),
          ]
        );
        rem = rem.sub(take);
      }
    }
  }

  if (hasAudit) {
    let whCode = params.warehouseCode?.trim() || '';
    if (!whCode) {
      const wRes = await client.query(
        `SELECT warehouse_code FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2 LIMIT 1`,
        [params.companyId, params.warehouseId]
      );
      whCode = wRes.rows[0]?.warehouse_code ? String(wRes.rows[0].warehouse_code) : 'DEP-01';
    }
    const wsRes = await client.query(
      `SELECT in_stock_qty, stock_value_lc
       FROM inv_item_warehouse_stock
       WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3
       LIMIT 1`,
      [params.companyId, params.itemId, params.warehouseId]
    );
    const qtyAfter = wsRes.rows.length
      ? ErpDecimal.from(String(wsRes.rows[0].in_stock_qty ?? '0'), 6)
      : delta.gt(0)
        ? qtyMag
        : ErpDecimal.zero(6);
    const valueAfter = wsRes.rows.length
      ? ErpDecimal.from(String(wsRes.rows[0].stock_value_lc ?? '0'), 4)
      : qtyAfter.mul(unitCost, 4);

    await client.query(
      `INSERT INTO inv_audit_log (
         company_id, posting_date, obj_type, doc_entry, doc_num, line_num,
         item_id, item_code, warehouse_id, warehouse_code,
         in_qty, out_qty, unit_cost_lc, trans_value_lc, qty_after, value_after_lc,
         je_id, gl_account_code
       ) VALUES (
         $1, $2::DATE, $3, $4, $5, $6,
         $7, $8, $9, $10,
         $11, $12, $13, $14, $15, $16,
         $17, '1.1.04.001'
       )`,
      [
        params.companyId,
        params.postingDate,
        params.objType,
        params.docEntry,
        params.docNum,
        params.lineNum,
        params.itemId,
        params.itemCode,
        params.warehouseId,
        whCode,
        delta.gt(0) ? qtyMag.toFixed(6) : '0',
        delta.lt(0) ? qtyMag.toFixed(6) : '0',
        unitCost.toFixed(6),
        delta.gt(0) ? transAbsVal.toFixed(2) : `-${transAbsVal.toFixed(2)}`,
        qtyAfter.toFixed(6),
        valueAfter.toFixed(2),
        params.jeId ?? null,
      ]
    );
  }
}

/**
 * Revaluación solo-valor en Mod 09 (Landed Costs ObjType 69 y varianzas de costo):
 * ajusta `inv_item_warehouse_stock`, última capa abierta `inv_fifo_layers` e inserta traza en `inv_audit_log`.
 */
export async function mirrorValueRevaluationToMod09InTx(
  client: PoolClient,
  params: {
    companyId: number;
    itemCode: string;
    warehouseCode?: string | null;
    valueDeltaLc: string | number;
    postingDate: string;
    objType: number;
    docEntry: number;
    docNum: number;
    lineNum: number;
    jeId?: number | null;
  }
): Promise<void> {
  const valDelta = ErpDecimal.from(String(params.valueDeltaLc ?? '0'), 4);
  if (valDelta.isZero()) return;

  const tblRes = await client.query<{ has_items: boolean; has_audit: boolean; has_fifo: boolean }>(
    `SELECT
       to_regclass('public.inv_items') IS NOT NULL AS has_items,
       to_regclass('public.inv_audit_log') IS NOT NULL AS has_audit,
       to_regclass('public.inv_fifo_layers') IS NOT NULL AS has_fifo`
  );
  if (!tblRes.rows[0]?.has_items) return;

  const itRes = await client.query(
    `SELECT item_id FROM inv_items WHERE company_id = $1 AND item_code = $2 LIMIT 1`,
    [params.companyId, params.itemCode]
  );
  if (!itRes.rows.length) return;
  const invItemId = Number(itRes.rows[0].item_id);

  let wsRowRes = params.warehouseCode?.trim()
    ? await client.query(
        `SELECT s.warehouse_id, w.warehouse_code, s.in_stock_qty, s.stock_value_lc, s.avg_unit_cost_lc
         FROM inv_item_warehouse_stock s
         JOIN inv_warehouses w ON w.company_id = s.company_id AND w.warehouse_id = s.warehouse_id
         WHERE s.company_id = $1 AND s.item_id = $2 AND w.warehouse_code = $3
         LIMIT 1 FOR UPDATE OF s`,
        [params.companyId, invItemId, params.warehouseCode.trim()]
      )
    : { rows: [] as Array<Record<string, unknown>> };

  if (!wsRowRes.rows.length) {
    wsRowRes = await client.query(
      `SELECT s.warehouse_id, w.warehouse_code, s.in_stock_qty, s.stock_value_lc, s.avg_unit_cost_lc
       FROM inv_item_warehouse_stock s
       JOIN inv_warehouses w ON w.company_id = s.company_id AND w.warehouse_id = s.warehouse_id
       WHERE s.company_id = $1 AND s.item_id = $2
       ORDER BY s.in_stock_qty DESC, s.warehouse_id ASC
       LIMIT 1 FOR UPDATE OF s`,
      [params.companyId, invItemId]
    );
  }
  if (!wsRowRes.rows.length) return;

  const row = wsRowRes.rows[0];
  const whId = Number(row.warehouse_id);
  const whCode = String(row.warehouse_code);
  const inStockQty = ErpDecimal.from(String(row.in_stock_qty ?? '0'), 6);
  const oldVal = ErpDecimal.from(String(row.stock_value_lc ?? '0'), 4);
  const rawNewVal = oldVal.add(valDelta);
  const nextVal = rawNewVal.lt(0) ? ErpDecimal.zero(2) : rawNewVal;
  const nextAvg = inStockQty.gt(0)
    ? nextVal.div(inStockQty, 6, 'HALF_UP')
    : ErpDecimal.from(String(row.avg_unit_cost_lc ?? '0'), 6);

  await client.query(
    `UPDATE inv_item_warehouse_stock
     SET stock_value_lc = $4,
         avg_unit_cost_lc = $5
     WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
    [params.companyId, invItemId, whId, nextVal.toFixed(2), nextAvg.toFixed(6)]
  );

  if (tblRes.rows[0]?.has_fifo) {
    const fifoRes = await client.query(
      `SELECT layer_id, open_qty, open_value_lc, unit_cost_lc
       FROM inv_fifo_layers
       WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3
         AND is_closed = FALSE AND open_qty > 0
       ORDER BY layer_id DESC LIMIT 1 FOR UPDATE`,
      [params.companyId, invItemId, whId]
    );
    if (fifoRes.rows.length) {
      const f = fifoRes.rows[0];
      const fQty = ErpDecimal.from(String(f.open_qty), 6);
      const rawFVal = ErpDecimal.from(String(f.open_value_lc ?? '0'), 4).add(valDelta);
      const nextFVal = rawFVal.lt(0) ? ErpDecimal.zero(2) : rawFVal;
      const nextFUnit = fQty.gt(0)
        ? nextFVal.div(fQty, 6, 'HALF_UP')
        : ErpDecimal.from(String(f.unit_cost_lc ?? '0'), 6);
      await client.query(
        `UPDATE inv_fifo_layers
         SET open_value_lc = $3,
             unit_cost_lc = $4
         WHERE company_id = $1 AND layer_id = $2`,
        [params.companyId, Number(f.layer_id), nextFVal.toFixed(2), nextFUnit.toFixed(6)]
      );
    }
  }

  if (tblRes.rows[0]?.has_audit) {
    await client.query(
      `INSERT INTO inv_audit_log (
         company_id, posting_date, obj_type, doc_entry, doc_num, line_num,
         item_id, item_code, warehouse_id, warehouse_code,
         in_qty, out_qty, unit_cost_lc, trans_value_lc, qty_after, value_after_lc,
         je_id, gl_account_code
       ) VALUES (
         $1, $2::DATE, $3, $4, $5, $6,
         $7, $8, $9, $10,
         0, 0, $11, $12, $13, $14,
         $15, '1.1.04.001'
       )`,
      [
        params.companyId,
        params.postingDate,
        params.objType,
        params.docEntry,
        params.docNum,
        params.lineNum,
        invItemId,
        params.itemCode,
        whId,
        whCode,
        nextAvg.toFixed(6),
        valDelta.toFixed(2),
        inStockQty.toFixed(6),
        nextVal.toFixed(2),
        params.jeId ?? null,
      ]
    );
  }
}

/**
 * Espeja una entrada o salida de inventario ejecutada en Mod 11 / Mod 13 hacia
 * `inv_item_warehouse_stock`, `inv_batches` / `inv_batch_stock` y `inv_stock_moves`
 * cuando el artículo existe en Mod 09 (`inv_items`).
 */
export async function mirrorStockDeltaToMod09InTx(
  client: PoolClient,
  params: {
    companyId: number;
    itemCode: string;
    warehouseCode?: string | null;
    deltaQty: string | number;
    unitCostLc?: string | number;
    postingDate: string;
    moveType: 'RECEIPT' | 'DELIVERY' | 'INTERNAL_TRANSFER';
    reasonCode: string;
    objType: number;
    docEntry: number;
    docNum: number;
    lineNum: number;
    batchNumber?: string | null;
    expirationDate?: string | null;
    serialNumbers?: string[] | null;
    remarks?: string | null;
    userId?: number;
    jeId?: number | null;
  }
): Promise<void> {
  const delta = ErpDecimal.from(String(params.deltaQty ?? '0'), 6);
  if (delta.isZero()) return;

  const caps = await resolveSyncCapabilities(client);
  if (!caps.hasInvItems) return;

  const itRes = await client.query(
    `SELECT item_id, tracking_method, inv_uom_id FROM inv_items
     WHERE company_id = $1 AND item_code = $2 FOR UPDATE`,
    [params.companyId, params.itemCode]
  );
  if (!itRes.rows.length) return;

  const invItemId = Number(itRes.rows[0].item_id);
  const trackingMethod = String(itRes.rows[0].tracking_method ?? 'NONE');
  const invUomId = itRes.rows[0].inv_uom_id ? Number(itRes.rows[0].inv_uom_id) : null;

  let whId: number | null = null;
  if (params.warehouseCode?.trim()) {
    const wRes = await client.query(
      `SELECT warehouse_id FROM inv_warehouses WHERE company_id = $1 AND warehouse_code = $2 LIMIT 1`,
      [params.companyId, params.warehouseCode.trim()]
    );
    if (wRes.rows.length) whId = Number(wRes.rows[0].warehouse_id);
  }
  if (!whId) {
    const wStock = await client.query(
      `SELECT warehouse_id FROM inv_item_warehouse_stock
       WHERE company_id = $1 AND item_id = $2
       ORDER BY in_stock_qty DESC, warehouse_id ASC LIMIT 1`,
      [params.companyId, invItemId]
    );
    if (wStock.rows.length) {
      whId = Number(wStock.rows[0].warehouse_id);
    } else {
      const wAny = await client.query(
        `SELECT warehouse_id FROM inv_warehouses WHERE company_id = $1 AND is_active = TRUE ORDER BY warehouse_id ASC LIMIT 1`,
        [params.companyId]
      );
      if (wAny.rows.length) whId = Number(wAny.rows[0].warehouse_id);
    }
  }
  if (!whId) return;

  const whMetaRes = await client.query(
    `SELECT enable_bin_locations, default_bin_id
     FROM inv_warehouses
     WHERE company_id = $1 AND warehouse_id = $2 LIMIT 1`,
    [params.companyId, whId]
  );
  const binsEnabled = Boolean(whMetaRes.rows[0]?.enable_bin_locations);
  let targetBinId =
    whMetaRes.rows[0]?.default_bin_id !== null && whMetaRes.rows[0]?.default_bin_id !== undefined
      ? Number(whMetaRes.rows[0].default_bin_id)
      : 0;
  if (binsEnabled && targetBinId <= 0) {
    const bFirst = await client.query(
      `SELECT bin_id FROM inv_bin_locations
       WHERE company_id = $1 AND warehouse_id = $2 AND is_inactive = FALSE
       ORDER BY is_receiving_bin DESC, bin_id ASC LIMIT 1`,
      [params.companyId, whId]
    );
    if (bFirst.rows.length) {
      targetBinId = Number(bFirst.rows[0].bin_id);
    }
  }

  const qtyMag = delta.abs();
  const unitCost = ErpDecimal.from(String(params.unitCostLc ?? '0'), 6);
  const batchMovements: Array<{ batchNumber: string | null; qty: ErpDecimal }> = [];
  const cleanSerials = (params.serialNumbers ?? []).map((s) => s.trim()).filter(Boolean);

  if (delta.lt(0)) {
    const wsRes = await client.query(
      `SELECT in_stock_qty, avg_unit_cost_lc FROM inv_item_warehouse_stock
       WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 FOR UPDATE`,
      [params.companyId, invItemId, whId]
    );
    let remShortfall = qtyMag;
    if (wsRes.rows.length) {
      const curWh = ErpDecimal.from(String(wsRes.rows[0].in_stock_qty ?? '0'), 6);
      const takeWh = curWh.gte(qtyMag) ? qtyMag : curWh.gt(0) ? curWh : ErpDecimal.zero(6);
      remShortfall = qtyMag.sub(takeWh);
      const nextWh = curWh.sub(takeWh);
      const whAvg = ErpDecimal.from(String(wsRes.rows[0].avg_unit_cost_lc ?? '0'), 6);
      await client.query(
        `UPDATE inv_item_warehouse_stock
         SET in_stock_qty = $4,
             stock_value_lc = $5
         WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
        [
          params.companyId,
          invItemId,
          whId,
          nextWh.toFixed(6),
          nextWh.mul(whAvg, 4).toFixed(2),
        ]
      );
    }
    if (remShortfall.gt(0)) {
      const otherWhRows = await client.query(
        `SELECT warehouse_id, in_stock_qty, avg_unit_cost_lc
         FROM inv_item_warehouse_stock
         WHERE company_id = $1 AND item_id = $2 AND warehouse_id <> $3 AND in_stock_qty > 0
         ORDER BY warehouse_id ASC FOR UPDATE`,
        [params.companyId, invItemId, whId]
      );
      for (const ow of otherWhRows.rows) {
        if (!remShortfall.gt(0)) break;
        const curOw = ErpDecimal.from(String(ow.in_stock_qty ?? '0'), 6);
        const takeOw = curOw.gte(remShortfall) ? remShortfall : curOw;
        const nextOw = curOw.sub(takeOw);
        const owAvg = ErpDecimal.from(String(ow.avg_unit_cost_lc ?? '0'), 6);
        await client.query(
          `UPDATE inv_item_warehouse_stock
           SET in_stock_qty = $4,
               stock_value_lc = $5
           WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
          [
            params.companyId,
            invItemId,
            Number(ow.warehouse_id),
            nextOw.toFixed(6),
            nextOw.mul(owAvg, 4).toFixed(2),
          ]
        );
        remShortfall = remShortfall.sub(takeOw);
      }
    }

    const binDeductions = new Map<number, ErpDecimal>();
    if (trackingMethod === 'BATCH') {
      let rem = qtyMag;
      const bsRows = params.batchNumber?.trim()
        ? await client.query(
            `SELECT bs.batch_id, bs.bin_id, bs.on_hand_qty, b.batch_number, b.unit_cost_lc
             FROM inv_batch_stock bs
             JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
             WHERE bs.company_id = $1 AND bs.item_id = $2 AND bs.warehouse_id = $3
               AND b.batch_number = $4 AND bs.on_hand_qty > 0
             ORDER BY bs.bin_id ASC FOR UPDATE OF bs`,
            [params.companyId, invItemId, whId, params.batchNumber.trim()]
          )
        : await client.query(
            `SELECT bs.batch_id, bs.bin_id, bs.on_hand_qty, b.batch_number, b.unit_cost_lc
             FROM inv_batch_stock bs
             JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
             WHERE bs.company_id = $1 AND bs.item_id = $2 AND bs.warehouse_id = $3
               AND bs.on_hand_qty > 0 AND b.status = 'RELEASED'
             ORDER BY b.expiration_date ASC NULLS LAST, b.admission_date ASC, b.batch_id ASC, bs.bin_id ASC
             FOR UPDATE OF bs`,
            [params.companyId, invItemId, whId]
          );

      for (const r of bsRows.rows) {
        if (rem.lte(0)) break;
        const avail = ErpDecimal.from(String(r.on_hand_qty), 6);
        const take = rem.gt(avail) ? avail : rem;
        const bId = Number(r.batch_id);
        const rBinId = Number(r.bin_id ?? 0);
        await client.query(
          `UPDATE inv_batch_stock SET on_hand_qty = on_hand_qty - $5::NUMERIC
           WHERE company_id = $1 AND batch_id = $2 AND item_id = $3 AND warehouse_id = $4 AND bin_id = $6`,
          [params.companyId, bId, invItemId, whId, take.toFixed(6), rBinId]
        );
        if (rBinId > 0) {
          binDeductions.set(rBinId, (binDeductions.get(rBinId) ?? ErpDecimal.zero(6)).add(take));
        }
        batchMovements.push({ batchNumber: String(r.batch_number), qty: take });
        rem = rem.sub(take);
      }
    }

    if (binDeductions.size > 0) {
      for (const [bId, takeQty] of Array.from(binDeductions.entries())) {
        await client.query(
          `UPDATE inv_bin_stock SET on_hand_qty = GREATEST(0, on_hand_qty - $5::NUMERIC)
           WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 AND bin_id = $4`,
          [params.companyId, invItemId, whId, bId, takeQty.toFixed(6)]
        );
      }
    } else {
      let remBin = qtyMag;
      const binRows = await client.query(
        `SELECT bin_id, on_hand_qty FROM inv_bin_stock
         WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 AND on_hand_qty > 0
         ORDER BY bin_id ASC FOR UPDATE`,
        [params.companyId, invItemId, whId]
      );
      for (const br of binRows.rows) {
        if (remBin.lte(0)) break;
        const avail = ErpDecimal.from(String(br.on_hand_qty ?? 0), 6);
        const take = remBin.gt(avail) ? avail : remBin;
        await client.query(
          `UPDATE inv_bin_stock SET on_hand_qty = on_hand_qty - $5::NUMERIC
           WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 AND bin_id = $4`,
          [params.companyId, invItemId, whId, Number(br.bin_id), take.toFixed(6)]
        );
        remBin = remBin.sub(take);
      }
    }

    if (trackingMethod === 'SERIAL' && cleanSerials.length > 0) {
      await client.query(
        `UPDATE inv_serials
         SET status = 'UNAVAILABLE', current_warehouse_id = NULL, current_bin_id = NULL
         WHERE company_id = $1 AND item_id = $2 AND serial_number = ANY($3::TEXT[])`,
        [params.companyId, invItemId, cleanSerials]
      );
    }
  } else {
    const wsRes = await client.query(
      `SELECT in_stock_qty, avg_unit_cost_lc, stock_value_lc FROM inv_item_warehouse_stock
       WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 FOR UPDATE`,
      [params.companyId, invItemId, whId]
    );
    const oldQty = wsRes.rows.length ? ErpDecimal.from(String(wsRes.rows[0].in_stock_qty ?? '0'), 6) : ErpDecimal.zero(6);
    const oldVal = wsRes.rows.length ? ErpDecimal.from(String(wsRes.rows[0].stock_value_lc ?? '0'), 4) : ErpDecimal.zero(4);
    const newQty = oldQty.add(qtyMag);
    const addVal = qtyMag.mul(unitCost, 4);
    const newVal = oldVal.add(addVal);
    const newAvg = newQty.gt(0) ? newVal.div(newQty, 6) : unitCost;

    await client.query(
      `INSERT INTO inv_item_warehouse_stock (
         company_id, item_id, warehouse_id, in_stock_qty, avg_unit_cost_lc, stock_value_lc
       ) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (company_id, item_id, warehouse_id) DO UPDATE SET
         in_stock_qty = $4,
         avg_unit_cost_lc = CASE WHEN $5 > 0 THEN $5 ELSE inv_item_warehouse_stock.avg_unit_cost_lc END,
         stock_value_lc = $6`,
      [params.companyId, invItemId, whId, newQty.toFixed(6), newAvg.toFixed(6), newVal.toFixed(2)]
    );

    if (targetBinId > 0) {
      await client.query(
        `INSERT INTO inv_bin_stock (company_id, item_id, warehouse_id, bin_id, on_hand_qty, last_receipt_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (company_id, item_id, warehouse_id, bin_id) DO UPDATE SET
           on_hand_qty = inv_bin_stock.on_hand_qty + EXCLUDED.on_hand_qty,
           last_receipt_at = NOW()`,
        [params.companyId, invItemId, whId, targetBinId, qtyMag.toFixed(6)]
      );
    }

    const bNum = params.batchNumber?.trim() || (trackingMethod === 'BATCH' ? `LOTE-OP-${params.docNum}` : '');
    if (bNum) {
      const bUp = await client.query(
        `INSERT INTO inv_batches (
           company_id, item_id, batch_number, status, admission_date, expiration_date, unit_cost_lc, open_value_lc
         ) VALUES ($1, $2, $3, 'RELEASED', $4::DATE, $5::DATE, $6, $7)
         ON CONFLICT (company_id, item_id, batch_number) DO UPDATE SET
           expiration_date = COALESCE(EXCLUDED.expiration_date, inv_batches.expiration_date),
           open_value_lc = inv_batches.open_value_lc + EXCLUDED.open_value_lc
         RETURNING batch_id`,
        [
          params.companyId,
          invItemId,
          bNum.slice(0, 80),
          params.postingDate,
          params.expirationDate?.trim() || null,
          unitCost.toFixed(6),
          addVal.toFixed(2),
        ]
      );
      const batchId = Number(bUp.rows[0].batch_id);
      await client.query(
        `INSERT INTO inv_batch_stock (company_id, batch_id, item_id, warehouse_id, bin_id, on_hand_qty)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (company_id, batch_id, warehouse_id, bin_id) DO UPDATE SET
           on_hand_qty = inv_batch_stock.on_hand_qty + EXCLUDED.on_hand_qty`,
        [params.companyId, batchId, invItemId, whId, targetBinId, qtyMag.toFixed(6)]
      );
      batchMovements.push({ batchNumber: bNum, qty: qtyMag });
    }

    if (trackingMethod === 'SERIAL' && cleanSerials.length > 0) {
      for (const sn of cleanSerials) {
        await client.query(
          `INSERT INTO inv_serials (
             company_id, item_id, serial_number, status, current_warehouse_id, current_bin_id,
             admission_date, unit_cost_lc
           ) VALUES ($1, $2, $3, 'AVAILABLE', $4, $5, $6::DATE, $7)
           ON CONFLICT (company_id, item_id, serial_number) DO UPDATE SET
             status = 'AVAILABLE',
             current_warehouse_id = EXCLUDED.current_warehouse_id,
             current_bin_id = EXCLUDED.current_bin_id
           WHERE inv_serials.status = 'UNAVAILABLE'`,
          [
            params.companyId,
            invItemId,
            sn.slice(0, 80),
            whId,
            targetBinId > 0 ? targetBinId : null,
            params.postingDate,
            unitCost.toFixed(4),
          ]
        );
      }
    }
  }

  const whCodeRow = await client.query(
    `SELECT warehouse_code FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2 LIMIT 1`,
    [params.companyId, whId]
  );
  const resolvedWhCode = whCodeRow.rows[0]?.warehouse_code
    ? String(whCodeRow.rows[0].warehouse_code)
    : params.warehouseCode?.trim() || 'DEP-01';

  await recordMod09AuditAndFifoInTx(client, {
    companyId: params.companyId,
    itemId: invItemId,
    itemCode: params.itemCode,
    warehouseId: whId,
    warehouseCode: resolvedWhCode,
    deltaQty: delta.toFixed(6),
    unitCostLc: unitCost.toFixed(6),
    postingDate: params.postingDate,
    objType: params.objType,
    docEntry: params.docEntry,
    docNum: params.docNum,
    lineNum: params.lineNum,
    jeId: params.jeId ?? null,
  });

  const movesTbl = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'inv_stock_moves' LIMIT 1`
  );
  if (!movesTbl.rows.length) return;

  const internalLocRes = await client.query(
    `SELECT location_id FROM inv_locations
     WHERE company_id = $1 AND usage_type = 'INTERNAL'
     ORDER BY CASE WHEN warehouse_id = $2 THEN 0 ELSE 1 END, location_id ASC LIMIT 1`,
    [params.companyId, whId]
  );
  const partnerUsage = params.reasonCode.startsWith('PUR_')
    ? 'SUPPLIER'
    : params.reasonCode.startsWith('SLS_') || params.reasonCode.startsWith('SVC')
      ? 'CUSTOMER'
      : 'PRODUCTION';
  const partnerLocRes = await client.query(
    `SELECT location_id FROM inv_locations
     WHERE company_id = $1 AND usage_type = $2
     ORDER BY location_id ASC LIMIT 1`,
    [params.companyId, partnerUsage]
  );

  if (!internalLocRes.rows.length || !partnerLocRes.rows.length) return;

  const intLocId = Number(internalLocRes.rows[0].location_id);
  const partLocId = Number(partnerLocRes.rows[0].location_id);
  const srcLocId = delta.lt(0) ? intLocId : partLocId;
  const dstLocId = delta.lt(0) ? partLocId : intLocId;
  if (srcLocId === dstLocId) return;

  const entries = batchMovements.length
    ? batchMovements
    : [{ batchNumber: params.batchNumber?.trim() || null, qty: qtyMag }];

  for (const mv of entries) {
    const val = mv.qty.mul(unitCost, 4);
    await client.query(
      `INSERT INTO inv_stock_moves (
         company_id, posting_date, move_type, reason_code, obj_type, doc_entry, doc_num,
         doc_ref, line_num, item_id, item_code, source_location_id, dest_location_id,
         quantity, uom_id, unit_cost_lc, total_value_lc, batch_number, remarks, created_by
       ) VALUES (
         $1, $2::DATE, $3, $4, $5, $6, $7,
         $8, $9, $10, $11, $12, $13,
         $14, $15, $16, $17, $18, $19, $20
       )`,
      [
        params.companyId,
        params.postingDate,
        params.moveType,
        params.reasonCode,
        params.objType,
        params.docEntry,
        params.docNum,
        `OP-${params.docNum}`,
        params.lineNum,
        invItemId,
        params.itemCode,
        srcLocId,
        dstLocId,
        mv.qty.toFixed(6),
        invUomId,
        unitCost.toFixed(6),
        val.toFixed(2),
        mv.batchNumber,
        params.remarks ?? params.reasonCode,
        params.userId ?? 0,
      ]
    );
  }
}

/**
 * Resuelve el código de almacén predeterminado activo de la empresa desde Mod 09 (`inv_warehouses`)
 * o desde `mrp_warehouses`, con fallback neutro a `'DEP-01'`.
 */
export async function resolveDefaultWarehouseCodeInTx(
  client: PoolClient,
  companyId: number,
  requestedWh?: string | null
): Promise<string> {
  const cleanReq = requestedWh?.trim();
  if (cleanReq) return cleanReq;

  const tblRes = await client.query<{ has_inv_wh: boolean; has_mrp_wh: boolean }>(
    `SELECT
       to_regclass('public.inv_warehouses') IS NOT NULL AS has_inv_wh,
       to_regclass('public.mrp_warehouses') IS NOT NULL AS has_mrp_wh`
  );
  if (tblRes.rows[0]?.has_inv_wh) {
    const wRes = await client.query<{ warehouse_code: string }>(
      `SELECT warehouse_code FROM inv_warehouses
       WHERE company_id = $1 AND is_active = TRUE
       ORDER BY warehouse_id ASC LIMIT 1`,
      [companyId]
    );
    if (wRes.rows.length && wRes.rows[0].warehouse_code) {
      return String(wRes.rows[0].warehouse_code);
    }
  }
  if (tblRes.rows[0]?.has_mrp_wh) {
    const mRes = await client.query<{ warehouse_code: string }>(
      `SELECT warehouse_code FROM mrp_warehouses
       WHERE company_id = $1 AND is_active = TRUE
       ORDER BY warehouse_code ASC LIMIT 1`,
      [companyId]
    );
    if (mRes.rows.length && mRes.rows[0].warehouse_code) {
      return String(mRes.rows[0].warehouse_code);
    }
  }
  return 'DEP-01';
}

/**
 * Garantiza que un almacén (p. ej. van de técnico o planta) exista en `inv_warehouses`
 * y posea una ubicación `INTERNAL` en `inv_locations`.
 */
export async function ensureInvWarehouseInTx(
  client: PoolClient,
  companyId: number,
  warehouseCode: string,
  warehouseName?: string
): Promise<number | null> {
  const cleanCode = warehouseCode.trim();
  if (!cleanCode) return null;

  const tblRes = await client.query<{ has_wh: boolean; has_loc: boolean }>(
    `SELECT
       to_regclass('public.inv_warehouses') IS NOT NULL AS has_wh,
       to_regclass('public.inv_locations') IS NOT NULL AS has_loc`
  );
  if (!tblRes.rows[0]?.has_wh) return null;

  let whId: number | null = null;
  const exWh = await client.query<{ warehouse_id: number }>(
    `SELECT warehouse_id FROM inv_warehouses
     WHERE company_id = $1 AND warehouse_code = $2 LIMIT 1`,
    [companyId, cleanCode]
  );
  if (exWh.rows.length) {
    whId = Number(exWh.rows[0].warehouse_id);
  } else {
    const insWh = await client.query<{ warehouse_id: number }>(
      `INSERT INTO inv_warehouses (company_id, warehouse_code, name)
       VALUES ($1, $2, $3)
       RETURNING warehouse_id`,
      [companyId, cleanCode.slice(0, 40), (warehouseName?.trim() || cleanCode).slice(0, 120)]
    );
    whId = insWh.rows.length ? Number(insWh.rows[0].warehouse_id) : null;
  }

  if (whId && tblRes.rows[0]?.has_loc) {
    const exLoc = await client.query<{ location_id: number }>(
      `SELECT location_id FROM inv_locations
       WHERE company_id = $1 AND warehouse_id = $2 AND usage_type = 'INTERNAL'
       ORDER BY location_id ASC LIMIT 1`,
      [companyId, whId]
    );
    if (!exLoc.rows.length) {
      const locCode = `INT-${cleanCode}`.slice(0, 60);
      await client.query(
        `INSERT INTO inv_locations (company_id, location_code, name, usage_type, warehouse_id)
         VALUES ($1, $2, $3, 'INTERNAL', $4)
         ON CONFLICT (company_id, location_code) DO NOTHING`,
        [companyId, locCode, `Interno ${warehouseName?.trim() || cleanCode}`.slice(0, 150), whId]
      );
    }
  }

  return whId;
}

/**
 * Espeja deltas de stock comprometido (`committed_qty`) y pedido/ordenado (`ordered_qty`)
 * hacia `inv_item_warehouse_stock` cuando Mod 11 libera, consume, recibe o cierra órdenes.
 */
export async function mirrorCommittedOrderedDeltaToMod09InTx(
  client: PoolClient,
  params: {
    companyId: number;
    itemCode: string;
    warehouseCode?: string | null;
    committedDelta?: string | number;
    orderedDelta?: string | number;
  }
): Promise<void> {
  const cDelta = ErpDecimal.from(String(params.committedDelta ?? '0'), 6);
  const oDelta = ErpDecimal.from(String(params.orderedDelta ?? '0'), 6);
  if (cDelta.isZero() && oDelta.isZero()) return;

  const tblRes = await client.query<{ has_items: boolean; has_stock: boolean; has_wh: boolean }>(
    `SELECT
       to_regclass('public.inv_items') IS NOT NULL AS has_items,
       to_regclass('public.inv_item_warehouse_stock') IS NOT NULL AS has_stock,
       to_regclass('public.inv_warehouses') IS NOT NULL AS has_wh`
  );
  if (!tblRes.rows[0]?.has_items || !tblRes.rows[0]?.has_stock || !tblRes.rows[0]?.has_wh) return;

  const itRes = await client.query<{ item_id: number }>(
    `SELECT item_id FROM inv_items WHERE company_id = $1 AND item_code = $2 LIMIT 1`,
    [params.companyId, params.itemCode]
  );
  if (!itRes.rows.length) return;
  const invItemId = Number(itRes.rows[0].item_id);

  let whId: number | null = null;
  if (params.warehouseCode?.trim()) {
    const wRes = await client.query<{ warehouse_id: number }>(
      `SELECT warehouse_id FROM inv_warehouses WHERE company_id = $1 AND warehouse_code = $2 LIMIT 1`,
      [params.companyId, params.warehouseCode.trim()]
    );
    if (wRes.rows.length) whId = Number(wRes.rows[0].warehouse_id);
  }
  if (!whId) {
    const wAny = await client.query<{ warehouse_id: number }>(
      `SELECT warehouse_id FROM inv_warehouses WHERE company_id = $1 AND is_active = TRUE ORDER BY warehouse_id ASC LIMIT 1`,
      [params.companyId]
    );
    if (wAny.rows.length) whId = Number(wAny.rows[0].warehouse_id);
  }
  if (!whId) return;

  await client.query(
    `INSERT INTO inv_item_warehouse_stock (company_id, item_id, warehouse_id, in_stock_qty, committed_qty, ordered_qty)
     VALUES ($1, $2, $3, 0, GREATEST(0, $4::NUMERIC), GREATEST(0, $5::NUMERIC))
     ON CONFLICT (company_id, item_id, warehouse_id) DO UPDATE SET
       committed_qty = GREATEST(0, inv_item_warehouse_stock.committed_qty + $4::NUMERIC),
       ordered_qty = GREATEST(0, inv_item_warehouse_stock.ordered_qty + $5::NUMERIC)`,
    [params.companyId, invItemId, whId, cDelta.toFixed(6), oDelta.toFixed(6)]
  );
}

/**
 * Espeja una transferencia directa entre dos almacenes (ej. Almacén Central <-> Van de Técnico)
 * actualizando ambos registros en `inv_item_warehouse_stock`, capas FIFO, auditoría e `inv_stock_moves`
 * (`INTERNAL_TRANSFER` entre dos ubicaciones `INTERNAL`).
 */
export async function mirrorWarehouseTransferToMod09InTx(
  client: PoolClient,
  params: {
    companyId: number;
    itemCode: string;
    fromWarehouseCode: string;
    toWarehouseCode: string;
    quantity: string | number;
    unitCostLc?: string | number;
    postingDate: string;
    reasonCode: string;
    objType: number;
    docEntry: number;
    docNum: number;
    lineNum: number;
    batchNumber?: string | null;
    remarks?: string | null;
    userId?: number;
    jeId?: number | null;
  }
): Promise<void> {
  const qty = ErpDecimal.from(String(params.quantity ?? '0'), 6);
  if (qty.lte(0)) return;
  if (params.fromWarehouseCode.trim() === params.toWarehouseCode.trim()) return;

  const caps = await resolveSyncCapabilities(client);
  if (!caps.hasInvItems) return;

  const itRes = await client.query<{ item_id: number; inv_uom_id: number | null }>(
    `SELECT item_id, inv_uom_id FROM inv_items
     WHERE company_id = $1 AND item_code = $2 FOR UPDATE`,
    [params.companyId, params.itemCode]
  );
  if (!itRes.rows.length) return;
  const invItemId = Number(itRes.rows[0].item_id);
  const invUomId = itRes.rows[0].inv_uom_id ? Number(itRes.rows[0].inv_uom_id) : null;

  const fromWhId = await ensureInvWarehouseInTx(client, params.companyId, params.fromWarehouseCode);
  const toWhId = await ensureInvWarehouseInTx(client, params.companyId, params.toWarehouseCode);
  if (!fromWhId || !toWhId) return;

  const fromStockRes = await client.query<{ in_stock_qty: string; avg_unit_cost_lc: string }>(
    `SELECT in_stock_qty, avg_unit_cost_lc FROM inv_item_warehouse_stock
     WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 FOR UPDATE`,
    [params.companyId, invItemId, fromWhId]
  );
  const fromQty = fromStockRes.rows.length
    ? ErpDecimal.from(String(fromStockRes.rows[0].in_stock_qty ?? '0'), 6)
    : ErpDecimal.zero(6);
  const explicitCost = ErpDecimal.from(String(params.unitCostLc ?? '0'), 6);
  const whAvgCost = fromStockRes.rows.length
    ? ErpDecimal.from(String(fromStockRes.rows[0].avg_unit_cost_lc ?? '0'), 6)
    : ErpDecimal.zero(6);
  const unitCost = explicitCost.gt(0) ? explicitCost : whAvgCost;

  if (fromStockRes.rows.length) {
    const nextFromQty = fromQty.gte(qty) ? fromQty.sub(qty) : ErpDecimal.zero(6);
    await client.query(
      `UPDATE inv_item_warehouse_stock
       SET in_stock_qty = $4,
           stock_value_lc = $5
       WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
      [
        params.companyId,
        invItemId,
        fromWhId,
        nextFromQty.toFixed(6),
        nextFromQty.mul(whAvgCost.gt(0) ? whAvgCost : unitCost, 4).toFixed(2),
      ]
    );
  }

  const toStockRes = await client.query<{
    in_stock_qty: string;
    avg_unit_cost_lc: string;
    stock_value_lc: string;
  }>(
    `SELECT in_stock_qty, avg_unit_cost_lc, stock_value_lc FROM inv_item_warehouse_stock
     WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 FOR UPDATE`,
    [params.companyId, invItemId, toWhId]
  );
  const oldToQty = toStockRes.rows.length
    ? ErpDecimal.from(String(toStockRes.rows[0].in_stock_qty ?? '0'), 6)
    : ErpDecimal.zero(6);
  const oldToVal = toStockRes.rows.length
    ? ErpDecimal.from(String(toStockRes.rows[0].stock_value_lc ?? '0'), 4)
    : ErpDecimal.zero(4);
  const newToQty = oldToQty.add(qty);
  const newToVal = oldToVal.add(qty.mul(unitCost, 4));
  const newToAvg = newToQty.gt(0) ? newToVal.div(newToQty, 6) : unitCost;

  await client.query(
    `INSERT INTO inv_item_warehouse_stock (
       company_id, item_id, warehouse_id, in_stock_qty, avg_unit_cost_lc, stock_value_lc
     ) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (company_id, item_id, warehouse_id) DO UPDATE SET
       in_stock_qty = $4,
       avg_unit_cost_lc = CASE WHEN $5 > 0 THEN $5 ELSE inv_item_warehouse_stock.avg_unit_cost_lc END,
       stock_value_lc = $6`,
    [params.companyId, invItemId, toWhId, newToQty.toFixed(6), newToAvg.toFixed(6), newToVal.toFixed(2)]
  );

  await recordMod09AuditAndFifoInTx(client, {
    companyId: params.companyId,
    itemId: invItemId,
    itemCode: params.itemCode,
    warehouseId: fromWhId,
    warehouseCode: params.fromWarehouseCode.trim(),
    deltaQty: qty.negate().toFixed(6),
    unitCostLc: unitCost.toFixed(6),
    postingDate: params.postingDate,
    objType: params.objType,
    docEntry: params.docEntry,
    docNum: params.docNum,
    lineNum: params.lineNum,
    jeId: params.jeId ?? null,
  });

  await recordMod09AuditAndFifoInTx(client, {
    companyId: params.companyId,
    itemId: invItemId,
    itemCode: params.itemCode,
    warehouseId: toWhId,
    warehouseCode: params.toWarehouseCode.trim(),
    deltaQty: qty.toFixed(6),
    unitCostLc: unitCost.toFixed(6),
    postingDate: params.postingDate,
    objType: params.objType,
    docEntry: params.docEntry,
    docNum: params.docNum,
    lineNum: params.lineNum + 1000,
    jeId: params.jeId ?? null,
  });

  const locTbl = await client.query<{ has_moves: boolean; has_loc: boolean }>(
    `SELECT
       to_regclass('public.inv_stock_moves') IS NOT NULL AS has_moves,
       to_regclass('public.inv_locations') IS NOT NULL AS has_loc`
  );
  if (!locTbl.rows[0]?.has_moves || !locTbl.rows[0]?.has_loc) return;

  const srcLoc = await client.query<{ location_id: number }>(
    `SELECT location_id FROM inv_locations
     WHERE company_id = $1 AND warehouse_id = $2 AND usage_type = 'INTERNAL'
     ORDER BY location_id ASC LIMIT 1`,
    [params.companyId, fromWhId]
  );
  const dstLoc = await client.query<{ location_id: number }>(
    `SELECT location_id FROM inv_locations
     WHERE company_id = $1 AND warehouse_id = $2 AND usage_type = 'INTERNAL'
     ORDER BY location_id ASC LIMIT 1`,
    [params.companyId, toWhId]
  );
  if (!srcLoc.rows.length || !dstLoc.rows.length) return;
  const srcLocId = Number(srcLoc.rows[0].location_id);
  const dstLocId = Number(dstLoc.rows[0].location_id);
  if (srcLocId === dstLocId) return;

  const moveVal = qty.mul(unitCost, 4);
  await client.query(
    `INSERT INTO inv_stock_moves (
       company_id, posting_date, move_type, reason_code, obj_type, doc_entry, doc_num,
       doc_ref, line_num, item_id, item_code, source_location_id, dest_location_id,
       quantity, uom_id, unit_cost_lc, total_value_lc, batch_number, remarks, created_by
     ) VALUES (
       $1, $2::DATE, 'INTERNAL_TRANSFER', $3, $4, $5, $6,
       $7, $8, $9, $10, $11, $12,
       $13, $14, $15, $16, $17, $18, $19
     )`,
    [
      params.companyId,
      params.postingDate,
      params.reasonCode,
      params.objType,
      params.docEntry,
      params.docNum,
      `OP-${params.docNum}`,
      params.lineNum,
      invItemId,
      params.itemCode,
      srcLocId,
      dstLocId,
      qty.toFixed(6),
      invUomId,
      unitCost.toFixed(6),
      moveVal.toFixed(2),
      params.batchNumber?.trim() || null,
      params.remarks ?? params.reasonCode,
      params.userId ?? 0,
    ]
  );
}
