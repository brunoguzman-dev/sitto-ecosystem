import type { PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

/**
 * Sincroniza el catálogo real de Inventario (Mod 09: `inv_items`, `inv_item_warehouse_stock`,
 * `inv_warehouses`) hacia las tablas operativas compartidas (`demo_items`, `mrp_warehouses`,
 * `mrp_item_warehouse_stock`) sin sobrescribir artículos legados que no existan en `inv_items`.
 */
export async function syncMod09CatalogToOperationalInTx(
  client: PoolClient,
  companyId: number
): Promise<number> {
  const tblRes = await client.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name IN ('inv_items', 'demo_items', 'mrp_warehouses', 'mrp_item_warehouse_stock')`
  );
  const tables = new Set(tblRes.rows.map((r) => String(r.table_name)));
  if (!tables.has('inv_items') || !tables.has('demo_items')) {
    return 0;
  }

  const invRowsRes = await client.query(
    `SELECT i.item_id AS inv_item_id,
            i.item_code,
            i.item_name,
            COALESCE(u.uom_code, 'UN') AS uom_code,
            COALESCE(i.default_tax_code, 'IVA10') AS default_tax_code,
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
            i.is_active,
            COALESCE((
              SELECT ip.price
              FROM prc_item_prices ip
              JOIN prc_price_lists pl ON pl.company_id = ip.company_id AND pl.price_list_id = ip.price_list_id
              WHERE ip.company_id = i.company_id AND ip.item_id = i.item_id
              ORDER BY pl.list_num ASC, ip.price_list_id ASC LIMIT 1
            ), 0) AS sales_price_lc,
            COALESCE((
              SELECT SUM(s.in_stock_qty) FROM inv_item_warehouse_stock s
              WHERE s.company_id = i.company_id AND s.item_id = i.item_id
            ), 0) AS total_in_stock,
            COALESCE((
              SELECT SUM(s.committed_qty) FROM inv_item_warehouse_stock s
              WHERE s.company_id = i.company_id AND s.item_id = i.item_id
            ), 0) AS total_committed,
            COALESCE((
              SELECT SUM(s.ordered_qty) FROM inv_item_warehouse_stock s
              WHERE s.company_id = i.company_id AND s.item_id = i.item_id
            ), 0) AS total_ordered,
            COALESCE((
              SELECT MAX(NULLIF(s.avg_unit_cost_lc, 0)) FROM inv_item_warehouse_stock s
              WHERE s.company_id = i.company_id AND s.item_id = i.item_id
            ), i.standard_cost_lc, 0) AS eff_cost_lc
     FROM inv_items i
     LEFT JOIN inv_uoms u ON u.uom_id = i.inv_uom_id
     WHERE i.company_id = $1
     ORDER BY i.item_id ASC
     LIMIT 200`,
    [companyId]
  );

  if (!invRowsRes.rows.length) {
    return 0;
  }

  const colRes = await client.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'demo_items'`
  );
  const cols = new Set(colRes.rows.map((r) => String(r.column_name)));

  const hasMod11Cols = cols.has('valuation_method') && cols.has('standard_cost_lc');
  const hasMod12Cols = cols.has('planning_system') && cols.has('min_stock_qty');
  const hasMod13Cols = cols.has('tracking_method');

  for (const r of invRowsRes.rows) {
    const taxCode = String(r.default_tax_code ?? 'IVA10').trim().toUpperCase();
    const taxRate = taxCode === 'IVA5' ? 5 : taxCode === 'EXENTA' || taxCode === 'EXENTO' ? 0 : 10;

    const upRes = await client.query(
      `INSERT INTO demo_items (
         company_id, item_code, name, unit_measure, unit_price_pyg,
         qty_on_hand, qty_committed, avg_cost_pyg, tax_rate_pct, tax_code, is_active
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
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
       RETURNING item_id`,
      [
        companyId,
        String(r.item_code),
        String(r.item_name).slice(0, 200),
        String(r.uom_code || 'UN').slice(0, 20),
        Number(r.sales_price_lc ?? 0),
        String(r.total_in_stock ?? '0'),
        String(r.total_committed ?? '0'),
        Number(r.eff_cost_lc ?? 0),
        taxRate,
        taxCode || 'IVA10',
        Boolean(r.is_active),
      ]
    );

    const demoItemId = Number(upRes.rows[0].item_id);

    if (hasMod11Cols) {
      const valMthd = String(r.valuation_method ?? 'MOVING_AVERAGE');
      const mappedVal = valMthd === 'SERIAL_BATCH' ? 'MOVING_AVERAGE' : valMthd;
      await client.query(
        `UPDATE demo_items
         SET qty_ordered = $3,
             valuation_method = $4,
             standard_cost_lc = $5,
             is_phantom_item = $6,
             manage_by_batches = $7,
             issue_method = $8
         WHERE company_id = $1 AND item_id = $2`,
        [
          companyId,
          demoItemId,
          String(r.total_ordered ?? '0'),
          mappedVal,
          Number(r.standard_cost_lc ?? 0),
          Boolean(r.is_phantom_item),
          String(r.tracking_method ?? 'NONE') === 'BATCH',
          String(r.issue_method_prod ?? 'BACKFLUSH'),
        ]
      );
    }

    if (hasMod12Cols) {
      await client.query(
        `UPDATE demo_items
         SET planning_system = $3,
             procurement_method = $4,
             lead_time_days = $5,
             min_stock_qty = $6,
             max_stock_qty = $7,
             reorder_point_qty = $8
         WHERE company_id = $1 AND item_id = $2`,
        [
          companyId,
          demoItemId,
          String(r.planning_system ?? 'MRP'),
          String(r.procurement_method ?? 'BUY'),
          Number(r.lead_time_days ?? 0),
          String(r.min_inventory_global ?? '0'),
          String(r.max_inventory_global ?? '0'),
          String(r.reorder_level_global ?? '0'),
        ]
      );
    }

    if (hasMod13Cols) {
      await client.query(
        `UPDATE demo_items SET tracking_method = $3 WHERE company_id = $1 AND item_id = $2`,
        [companyId, demoItemId, String(r.tracking_method ?? 'NONE')]
      );
    }
  }

  if (tables.has('mrp_warehouses') && tables.has('mrp_item_warehouse_stock')) {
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
         ordered_qty = EXCLUDED.ordered_qty,
         min_stock_qty = EXCLUDED.min_stock_qty,
         max_stock_qty = EXCLUDED.max_stock_qty,
         reorder_point_qty = EXCLUDED.reorder_point_qty`,
      [companyId]
    );
  }

  return invRowsRes.rows.length;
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
    remarks?: string | null;
    userId?: number;
  }
): Promise<void> {
  const delta = ErpDecimal.from(String(params.deltaQty ?? '0'), 6);
  if (delta.isZero()) return;

  const tblRes = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'inv_items' LIMIT 1`
  );
  if (!tblRes.rows.length) return;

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

  const qtyMag = delta.abs();
  const unitCost = ErpDecimal.from(String(params.unitCostLc ?? '0'), 6);
  const batchMovements: Array<{ batchNumber: string | null; qty: ErpDecimal }> = [];

  if (delta.lt(0)) {
    const wsRes = await client.query(
      `SELECT in_stock_qty, avg_unit_cost_lc FROM inv_item_warehouse_stock
       WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 FOR UPDATE`,
      [params.companyId, invItemId, whId]
    );
    if (wsRes.rows.length) {
      const curWh = ErpDecimal.from(String(wsRes.rows[0].in_stock_qty ?? '0'), 6);
      const nextWh = curWh.sub(qtyMag);
      const safeNext = nextWh.lt(0) ? ErpDecimal.zero(6) : nextWh;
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
          safeNext.toFixed(6),
          safeNext.mul(whAvg, 4).toFixed(2),
        ]
      );
    }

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
        await client.query(
          `UPDATE inv_batch_stock SET on_hand_qty = on_hand_qty - $5::NUMERIC
           WHERE company_id = $1 AND batch_id = $2 AND item_id = $3 AND warehouse_id = $4 AND bin_id = $6`,
          [params.companyId, bId, invItemId, whId, take.toFixed(6), Number(r.bin_id)]
        );
        batchMovements.push({ batchNumber: String(r.batch_number), qty: take });
        rem = rem.sub(take);
      }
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
         VALUES ($1, $2, $3, $4, 0, $5)
         ON CONFLICT (company_id, batch_id, warehouse_id, bin_id) DO UPDATE SET
           on_hand_qty = inv_batch_stock.on_hand_qty + EXCLUDED.on_hand_qty`,
        [params.companyId, batchId, invItemId, whId, qtyMag.toFixed(6)]
      );
      batchMovements.push({ batchNumber: bNum, qty: qtyMag });
    }
  }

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
  const partnerUsage = params.reasonCode.startsWith('SVC') ? 'CUSTOMER' : 'PRODUCTION';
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
