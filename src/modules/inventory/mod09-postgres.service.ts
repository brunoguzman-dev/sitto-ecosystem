import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import { isDemoSeedingAllowed } from '@/lib/demo-mode';
import {
  assertPeriodOpenInTx,
  getCompanyFinanceSettingsInTx,
  getMod02Pool,
  isoDate,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import {
  allocatePyTimbradoInTx,
  PyTimbradoDomainError,
} from '@/modules/administration/py-timbrado-allocator';
import { nextAtomicDocNumInTx } from '@/modules/shared/erp-doc-sequence';
import {
  resolveSifenUomCode,
  validateParaguayNcmCode,
  validateParaguayRemisionInput,
  validateParaguayVoucherNumber,
  validateTimbradoNumber,
} from '@/lib/paraguay-catalog-2026';
import type {
  InvItemDetailPayload,
  InvItemMediaEntry,
  InvLocationDto,
  InvLocationUsageType,
  InvPyRemisionNoteDto,
  InvStockMoveDto,
  InvStockMoveType,
} from './mod09-shared';
import {
  Mod09ApiError,
  computeStockSemaphore,
  roundPriceWithMethod,
  type InvAllocationInput,
  type InvBatchDto,
  type InvBinLocationDto,
  type InvItemDto,
  type InvItemGroupDto,
  type InvPickListDto,
  type InvRoundingMethod,
  type InvSerialDto,
  type InvTrackingMethod,
  type InvUomDto,
  type InvUomGroupDto,
  type InvValuationMethod,
  type InvWarehouseDto,
  type PrcPriceListDto,
  type ResolvedPriceResult,
} from './mod09-shared';
import { syncMod09CatalogToOperationalInTx } from './mod09-operational-sync';

let mod09SchemaInitPromise: Promise<void> | null = null;

async function tableExistsInTx(client: PoolClient, tableName: string): Promise<boolean> {
  const res = await client.query(
    `SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = $1 LIMIT 1`,
    [tableName]
  );
  return res.rows.length > 0;
}

export class Mod09InventoryPgService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
    this.finance = new Mod02FinancePgService(this.pool);
  }

  getPool(): Pool {
    return this.pool;
  }

  async ensureMod09SchemaInitialized(): Promise<void> {
    if (!mod09SchemaInitPromise) {
      mod09SchemaInitPromise = (async () => {
        const chk = await this.pool.query(
          `SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'inv_py_remision_notes'
           LIMIT 1`
        );
        if (chk.rows.length > 0) return;
        const ddl = readBootstrapSqlOrThrow(
          'prisma/erp_mod09_inventory.sql',
          'tablas Inventario (Mod 09)'
        );
        await this.pool.query(ddl);
      })().catch((err) => {
        mod09SchemaInitPromise = null;
        throw err;
      });
    }
    await mod09SchemaInitPromise;
  }

  async ensureCompanyInventoryBootstrapped(ctx: Mod02Context): Promise<void> {
    await this.ensureMod09SchemaInitialized();

    const coaCount = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.0.00.000'`,
        [ctx.companyId]
      );
      return Number(r.rows[0]?.cnt ?? 0);
    });

    if (coaCount === 0) {
      await this.finance.seedStandard8DrawerAccounts(ctx);
    }

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const findParent = async (code: string): Promise<number | null> => {
        const r = await client.query(
          `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2 LIMIT 1`,
          [ctx.companyId, code]
        );
        return r.rows.length ? Number(r.rows[0].account_id) : null;
      };
      const pAssets = await findParent('1.0.00.000');
      const pEq = await findParent('3.0.00.000');
      const pCogs = await findParent('5.0.00.000');

      const requiredAccounts: Array<{
        code: string;
        name: string;
        parentId: number | null;
        drawer: string;
        type: 'OTHER' | 'EXPENSE' | 'REVENUE';
      }> = [
        { code: '1.1.04.001', name: 'Mercaderías / Inventario General', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER' },
        { code: '1.1.04.002', name: 'Inventario Sucursal / En Tránsito', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER' },
        { code: '1.1.04.003', name: 'Mercadería Entregada No Facturada (GSNI)', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER' },
        { code: '1.1.09.001', name: 'Compensación Multi-Sucursal', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER' },
        { code: '1.1.09.002', name: 'Cuenta Puente Inventario y Conteos', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER' },
        { code: '3.9.01.001', name: 'Saldos Iniciales de Inventario', parentId: pEq, drawer: 'EQUITY', type: 'OTHER' },
        { code: '5.1.01.001', name: 'Costo de Mercaderías Vendidas', parentId: pCogs, drawer: 'COST_OF_SALES', type: 'EXPENSE' },
        { code: '5.1.09.001', name: 'Variación por Revaluación de Inventario', parentId: pCogs, drawer: 'COST_OF_SALES', type: 'EXPENSE' },
        { code: '5.1.09.002', name: 'Diferencias y Ajustes de Inventario', parentId: pCogs, drawer: 'COST_OF_SALES', type: 'EXPENSE' },
      ];

      const colChk = await client.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'fin_chart_of_accounts' AND column_name = 'account_name' LIMIT 1`
      );
      const hasAccountName = colChk.rows.length > 0;
      for (const acc of requiredAccounts) {
        if (hasAccountName) {
          await client.query(
            `INSERT INTO fin_chart_of_accounts (
               company_id, account_code, format_code, name, account_name, drawer_code, account_type,
               parent_account_id, level_num, is_postable, currency_code,
               created_by, updated_by
             ) VALUES ($1, $2::erp_code, $2::VARCHAR, $3, $3, $4, $5, $6, 2, TRUE, 'ALL', $7, $7)
             ON CONFLICT (company_id, account_code) DO NOTHING`,
            [ctx.companyId, acc.code, acc.name, acc.drawer, acc.type, acc.parentId, ctx.userId]
          );
        } else {
          await client.query(
            `INSERT INTO fin_chart_of_accounts (
               company_id, account_code, format_code, name, drawer_code, account_type,
               parent_account_id, level_num, is_postable, currency_code,
               created_by, updated_by
             ) VALUES ($1, $2::erp_code, $2::VARCHAR, $3, $4, $5, $6, 2, TRUE, 'ALL', $7, $7)
             ON CONFLICT (company_id, account_code) DO NOTHING`,
            [ctx.companyId, acc.code, acc.name, acc.drawer, acc.type, acc.parentId, ctx.userId]
          );
        }
      }
    });
  }

  private async seedParaguayInventoryCatalogsInTx(
    client: PoolClient,
    ctx: Mod02Context
  ): Promise<{ uomsSeeded: number; itemGroupsSeeded: number; warehousesSeeded: number; priceListsSeeded: number }> {
    const pyUoms: Array<{ code: string; name: string; sifen: string; weight: number }> = [
      { code: 'UN', name: 'Unidad', sifen: '77', weight: 1 },
      { code: 'KG', name: 'Kilogramo', sifen: '83', weight: 1 },
      { code: 'LT', name: 'Litro', sifen: '95', weight: 1 },
      { code: 'M', name: 'Metro', sifen: '86', weight: 1 },
      { code: 'M2', name: 'Metro cuadrado', sifen: '87', weight: 1 },
      { code: 'CAJA12', name: 'Caja x 12 Unidades', sifen: '89', weight: 12 },
      { code: 'SER', name: 'Hora / Servicio', sifen: '99', weight: 0 },
    ];
    let uomsSeeded = 0;
    const uomIds = new Map<string, number>();
    for (const u of pyUoms) {
      const res = await client.query(
        `INSERT INTO inv_uoms (company_id, uom_code, uom_name, sifen_uom_code, weight_val)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (company_id, uom_code) DO UPDATE
           SET sifen_uom_code = EXCLUDED.sifen_uom_code
         RETURNING uom_id, (xmax = 0) AS inserted`,
        [ctx.companyId, u.code, u.name, u.sifen, u.weight]
      );
      uomIds.set(u.code, Number(res.rows[0].uom_id));
      if (Boolean(res.rows[0].inserted)) uomsSeeded += 1;
    }

    const unId = uomIds.get('UN')!;
    const boxId = uomIds.get('CAJA12')!;
    const grp = await client.query(
      `INSERT INTO inv_uom_groups (company_id, code, name, base_uom_id)
       VALUES ($1, 'UG-STD', 'Grupo Estándar Unidades y Cajas', $2)
       ON CONFLICT (company_id, code) DO UPDATE SET base_uom_id = EXCLUDED.base_uom_id
       RETURNING uom_group_id`,
      [ctx.companyId, unId]
    );
    const uomGrpId = Number(grp.rows[0].uom_group_id);
    await client.query(
      `INSERT INTO inv_uom_group_lines (uom_group_id, alt_uom_id, company_id, alt_qty, base_qty)
       VALUES ($1, $2, $4, 1, 1), ($1, $3, $4, 1, 12)
       ON CONFLICT (uom_group_id, alt_uom_id) DO NOTHING`,
      [uomGrpId, unId, boxId, ctx.companyId]
    );

    const igRes = await client.query(
      `INSERT INTO inv_item_groups (
         company_id, code, name, default_gl_method, default_valuation_mthd, default_uom_group_id, gl_accounts_json
       ) VALUES
         ($1, 'MERC', 'Mercaderías Generales Gravadas', 'WAREHOUSE', 'MOVING_AVERAGE', $2, '{"inventory":"1.1.04.001","cogs":"5.1.01.001","variance":"5.1.09.001"}'::JSONB),
         ($1, 'MP-IND', 'Materias Primas e Insumos Industriales', 'WAREHOUSE', 'MOVING_AVERAGE', $2, '{"inventory":"1.1.04.001","cogs":"5.1.01.001","variance":"5.1.09.001"}'::JSONB),
         ($1, 'LOTE', 'Productos Controlados por Lote / Vencimiento', 'WAREHOUSE', 'FIFO', $2, '{"inventory":"1.1.04.001","cogs":"5.1.01.001","variance":"5.1.09.001"}'::JSONB),
         ($1, 'IMP', 'Mercaderías Importadas (Despacho DNA)', 'WAREHOUSE', 'FIFO', $2, '{"inventory":"1.1.04.001","cogs":"5.1.01.001","variance":"5.1.09.001"}'::JSONB)
       ON CONFLICT (company_id, code) DO NOTHING
       RETURNING item_group_id`,
      [ctx.companyId, uomGrpId]
    );

    const brRes = await client.query(
      `SELECT branch_id FROM adm_branches WHERE company_id = $1 ORDER BY is_main_branch DESC, branch_id ASC`,
      [ctx.companyId]
    );
    const mainBr = brRes.rows[0] ? Number(brRes.rows[0].branch_id) : null;
    const whIns = await client.query(
      `INSERT INTO inv_warehouses (
         company_id, warehouse_code, name, branch_id, enable_bin_locations, gl_inventory_acct_code,
         gl_accounts_json, department_code, city_name, street_address, created_by, updated_by
       ) VALUES
         ($1, 'WH-01', 'Almacén Central Casa Matriz', $2, FALSE, '1.1.04.001',
          '{"inventory":"1.1.04.001","cogs":"5.1.01.001","variance":"5.1.09.001","offset":"5.1.09.002"}'::JSONB,
          1, 'Asunción', 'Av. Aviadores del Chaco, Asunción', $3, $3),
         ($1, 'WH-02', 'Almacén Logístico Sucursal Central', $2, FALSE, '1.1.04.002',
          '{"inventory":"1.1.04.002","cogs":"5.1.01.001","variance":"5.1.09.001","offset":"5.1.09.002"}'::JSONB,
          12, 'Luque', 'Ruta Gral. Aquino, Luque', $3, $3)
       ON CONFLICT (company_id, warehouse_code) DO NOTHING
       RETURNING warehouse_id`,
      [ctx.companyId, mainBr, ctx.userId]
    );

    let priceListsSeeded = 0;
    const plCount = await client.query(
      `SELECT COUNT(*)::INT AS cnt FROM prc_price_lists WHERE company_id = $1`,
      [ctx.companyId]
    );
    if (Number(plCount.rows[0]?.cnt ?? 0) === 0) {
      const base = await client.query(
        `INSERT INTO prc_price_lists (company_id, list_num, name, factor, rounding_method, primary_currency)
         VALUES ($1, 1, 'Lista Precio Base', 1.00000000, 'NO_ROUNDING', 'PYG') RETURNING price_list_id`,
        [ctx.companyId]
      );
      const baseId = Number(base.rows[0].price_list_id);
      const plSub = await client.query(
        `INSERT INTO prc_price_lists (company_id, list_num, name, base_price_list_id, factor, rounding_method, primary_currency)
         VALUES
           ($1, 2, 'Lista Mayorista (-10%)', $2, 0.90000000, 'FIXED_INTERVAL', 'PYG'),
           ($1, 3, 'Lista Minorista (+20%)', $2, 1.20000000, 'FIXED_ENDING_90', 'PYG')
         ON CONFLICT (company_id, list_num) DO NOTHING
         RETURNING price_list_id`,
        [ctx.companyId, baseId]
      );
      priceListsSeeded = 1 + plSub.rows.length;
    }

    return {
      uomsSeeded,
      itemGroupsSeeded: igRes.rows.length,
      warehousesSeeded: whIns.rows.length,
      priceListsSeeded,
    };
  }

  private async ensureMinUomAndGroupInTx(client: PoolClient, ctx: Mod02Context): Promise<void> {
    const uUn = await client.query(
      `INSERT INTO inv_uoms (company_id, uom_code, uom_name, sifen_uom_code, weight_val)
       VALUES ($1, 'UN', 'Unidad', '77', 1)
       ON CONFLICT (company_id, uom_code) DO UPDATE SET sifen_uom_code = EXCLUDED.sifen_uom_code
       RETURNING uom_id`,
      [ctx.companyId]
    );
    const unId = Number(uUn.rows[0].uom_id);
    const grp = await client.query(
      `INSERT INTO inv_uom_groups (company_id, code, name, base_uom_id)
       VALUES ($1, 'UG-STD', 'Grupo Estándar Unidades y Cajas', $2)
       ON CONFLICT (company_id, code) DO UPDATE SET base_uom_id = EXCLUDED.base_uom_id
       RETURNING uom_group_id`,
      [ctx.companyId, unId]
    );
    const uomGrpId = Number(grp.rows[0].uom_group_id);
    await client.query(
      `INSERT INTO inv_uom_group_lines (uom_group_id, alt_uom_id, company_id, alt_qty, base_qty)
       VALUES ($1, $2, $3, 1, 1)
       ON CONFLICT (uom_group_id, alt_uom_id) DO NOTHING`,
      [uomGrpId, unId, ctx.companyId]
    );
    await client.query(
      `INSERT INTO inv_item_groups (
         company_id, code, name, default_gl_method, default_valuation_mthd, default_uom_group_id, gl_accounts_json
       ) VALUES
         ($1, 'MERC', 'Mercaderías Generales Gravadas', 'WAREHOUSE', 'MOVING_AVERAGE', $2, '{"inventory":"1.1.04.001","cogs":"5.1.01.001","variance":"5.1.09.001"}'::JSONB)
       ON CONFLICT (company_id, code) DO NOTHING`,
      [ctx.companyId, uomGrpId]
    );
  }

  async seedParaguayInventoryCatalogs(ctx: Mod02Context): Promise<{
    uomsSeeded: number;
    itemGroupsSeeded: number;
    warehousesSeeded: number;
    priceListsSeeded: number;
  }> {
    await this.ensureCompanyInventoryBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      return this.seedParaguayInventoryCatalogsInTx(client, ctx);
    });
  }

  async ensureSeedData(ctx: Mod02Context): Promise<void> {
    await this.ensureCompanyInventoryBootstrapped(ctx);
    if (!isDemoSeedingAllowed()) return;
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await this.seedParaguayInventoryCatalogsInTx(client, ctx);
    });
  }

  private async resolveAccountIdInTx(client: PoolClient, companyId: number, code: string): Promise<number> {
    const res = await client.query(
      `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2 LIMIT 1`,
      [companyId, code]
    );
    if (!res.rows.length) {
      throw new Mod09ApiError(422, 'INV_ACCOUNT_NOT_FOUND', `Cuenta contable '${code}' no existe.`);
    }
    return Number(res.rows[0].account_id);
  }

  private async resolveUomFactorInTx(
    client: PoolClient,
    companyId: number,
    uomGroupId: number,
    uomId: number
  ): Promise<ErpDecimal> {
    const grpRes = await client.query(
      `SELECT base_uom_id FROM inv_uom_groups WHERE company_id = $1 AND uom_group_id = $2`,
      [companyId, uomGroupId]
    );
    if (!grpRes.rows.length) return ErpDecimal.from(1, 6);
    if (Number(grpRes.rows[0].base_uom_id) === uomId) return ErpDecimal.from(1, 6);
    const lineRes = await client.query(
      `SELECT alt_qty, base_qty FROM inv_uom_group_lines
       WHERE company_id = $1 AND uom_group_id = $2 AND alt_uom_id = $3`,
      [companyId, uomGroupId, uomId]
    );
    if (!lineRes.rows.length) {
      throw new Mod09ApiError(422, 'INV_UOM_NOT_IN_GROUP', `La UoM #${uomId} no pertenece al grupo #${uomGroupId}.`);
    }
    const baseQty = ErpDecimal.from(String(lineRes.rows[0].base_qty), 6);
    const altQty = ErpDecimal.from(String(lineRes.rows[0].alt_qty), 6);
    return baseQty.div(altQty, 6, 'HALF_UP');
  }

  // --------------------------------------------------------------------------
  // Overview (for UI cockpit)
  // --------------------------------------------------------------------------
  async getOverview(ctx: Mod02Context) {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await this.ensureDefaultLocationsInTx(client, ctx);
      const uomsRes = await client.query(`SELECT * FROM inv_uoms WHERE company_id = $1 ORDER BY uom_id`, [ctx.companyId]);
      const uomGrpsRes = await client.query(`SELECT * FROM inv_uom_groups WHERE company_id = $1 ORDER BY uom_group_id`, [ctx.companyId]);
      const uomLinesRes = await client.query(`SELECT * FROM inv_uom_group_lines WHERE company_id = $1`, [ctx.companyId]);
      const itemGrpsRes = await client.query(`SELECT * FROM inv_item_groups WHERE company_id = $1 ORDER BY item_group_id`, [ctx.companyId]);
      const itemsRes = await client.query(
        `SELECT i.*,
                g.name AS group_name,
                (SELECT ip.price
                   FROM prc_item_prices ip
                   JOIN prc_price_lists pl ON pl.company_id = ip.company_id AND pl.price_list_id = ip.price_list_id
                  WHERE ip.company_id = i.company_id AND ip.item_id = i.item_id
                  ORDER BY pl.list_num ASC, ip.price_list_id ASC
                  LIMIT 1) AS sales_price_lc,
                COALESCE((SELECT SUM(s.in_stock_qty) FROM inv_item_warehouse_stock s WHERE s.company_id = i.company_id AND s.item_id = i.item_id), 0) AS total_in_stock,
                COALESCE((SELECT SUM(s.committed_qty) FROM inv_item_warehouse_stock s WHERE s.company_id = i.company_id AND s.item_id = i.item_id), 0) AS total_committed,
                COALESCE((SELECT SUM(s.ordered_qty) FROM inv_item_warehouse_stock s WHERE s.company_id = i.company_id AND s.item_id = i.item_id), 0) AS total_ordered,
                COALESCE((SELECT SUM(s.stock_value_lc) FROM inv_item_warehouse_stock s WHERE s.company_id = i.company_id AND s.item_id = i.item_id), 0) AS total_val_lc
         FROM inv_items i
         LEFT JOIN inv_item_groups g ON g.company_id = i.company_id AND g.item_group_id = i.item_group_id
         WHERE i.company_id = $1 ORDER BY i.item_id DESC LIMIT 100`,
        [ctx.companyId]
      );
      const whRes = await client.query(`SELECT * FROM inv_warehouses WHERE company_id = $1 ORDER BY warehouse_id`, [ctx.companyId]);
      const binRes = await client.query(`SELECT * FROM inv_bin_locations WHERE company_id = $1 ORDER BY warehouse_id, bin_code LIMIT 200`, [ctx.companyId]);
      const batchRes = await client.query(
        `SELECT b.*, i.item_code, COALESCE((SELECT SUM(bs.on_hand_qty) FROM inv_batch_stock bs WHERE bs.batch_id = b.batch_id), 0) AS on_hand_qty
         FROM inv_batches b JOIN inv_items i ON i.item_id = b.item_id
         WHERE b.company_id = $1 ORDER BY b.batch_id DESC LIMIT 200`,
        [ctx.companyId]
      );
      const batchStockRes = await client.query(
        `SELECT bs.batch_id, bs.item_id, bs.warehouse_id, w.warehouse_code,
                b.batch_number, b.expiration_date, b.status,
                SUM(bs.on_hand_qty) AS on_hand_qty
         FROM inv_batch_stock bs
         JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
         JOIN inv_warehouses w ON w.company_id = bs.company_id AND w.warehouse_id = bs.warehouse_id
         WHERE bs.company_id = $1 AND bs.on_hand_qty > 0
         GROUP BY bs.batch_id, bs.item_id, bs.warehouse_id, w.warehouse_code, b.batch_number, b.expiration_date, b.status
         ORDER BY b.expiration_date ASC NULLS LAST, bs.batch_id ASC
         LIMIT 200`,
        [ctx.companyId]
      );
      const serRes = await client.query(
        `SELECT s.*, i.item_code FROM inv_serials s JOIN inv_items i ON i.item_id = s.item_id
         WHERE s.company_id = $1 ORDER BY s.serial_id DESC LIMIT 80`,
        [ctx.companyId]
      );
      const adjRes = await client.query(
        `SELECT * FROM inv_stock_adjustments WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 50`,
        [ctx.companyId]
      );
      const trfRes = await client.query(
        `SELECT * FROM inv_stock_transfers WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 50`,
        [ctx.companyId]
      );
      const cntRes = await client.query(
        `SELECT * FROM inv_countings WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 40`,
        [ctx.companyId]
      );
      const cntIds = cntRes.rows.map((r) => Number(r.doc_entry)).filter((id) => Number.isFinite(id));
      const cntLinesRes = cntIds.length
        ? await client.query(
            `SELECT cl.*, i.item_code, w.warehouse_code
             FROM inv_counting_lines cl
             JOIN inv_items i ON i.item_id = cl.item_id
             JOIN inv_warehouses w ON w.warehouse_id = cl.warehouse_id
             WHERE cl.company_id = $1 AND cl.doc_entry = ANY($2::BIGINT[])
             ORDER BY cl.doc_entry DESC, cl.line_num`,
            [ctx.companyId, cntIds]
          )
        : { rows: [] as Array<Record<string, unknown>> };
      const pstRes = await client.query(
        `SELECT * FROM inv_stock_postings WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 40`,
        [ctx.companyId]
      );
      const revRes = await client.query(
        `SELECT * FROM inv_revaluations WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 40`,
        [ctx.companyId]
      );
      const plRes = await client.query(
        `SELECT * FROM prc_price_lists WHERE company_id = $1 ORDER BY list_num`,
        [ctx.companyId]
      );
      const ipRes = await client.query(
        `SELECT ip.*, i.item_code, u.uom_code
         FROM prc_item_prices ip
         JOIN inv_items i ON i.item_id = ip.item_id
         JOIN inv_uoms u ON u.uom_id = ip.uom_id
         WHERE ip.company_id = $1 ORDER BY ip.price_list_id, i.item_code LIMIT 500`,
        [ctx.companyId]
      );
      const pkRes = await client.query(
        `SELECT * FROM inv_pick_lists WHERE company_id = $1 ORDER BY pick_entry DESC LIMIT 40`,
        [ctx.companyId]
      );
      const pickIds = pkRes.rows.map((r) => Number(r.pick_entry)).filter((id) => Number.isFinite(id));
      const pklRes = pickIds.length
        ? await client.query(
            `SELECT pl.*, i.item_code FROM inv_pick_list_lines pl JOIN inv_items i ON i.item_id = pl.item_id
             WHERE pl.company_id = $1 AND pl.pick_entry = ANY($2::BIGINT[])
             ORDER BY pl.pick_entry DESC, pl.line_num`,
            [ctx.companyId, pickIds]
          )
        : { rows: [] as Array<Record<string, unknown>> };
      const itemIdsForOverview = itemsRes.rows
        .map((r) => Number(r.item_id))
        .filter((id) => Number.isFinite(id) && id > 0);
      const whStockRes = itemIdsForOverview.length
        ? await client.query(
            `SELECT s.*, i.item_code, i.item_name, w.warehouse_code
             FROM inv_item_warehouse_stock s
             JOIN inv_items i ON i.item_id = s.item_id
             JOIN inv_warehouses w ON w.warehouse_id = s.warehouse_id
             WHERE s.company_id = $1 AND s.item_id = ANY($2::BIGINT[])
             ORDER BY i.item_code, w.warehouse_code`,
            [ctx.companyId, itemIdsForOverview]
          )
        : { rows: [] as Array<Record<string, unknown>> };
      const totValRes = await client.query(
        `SELECT COALESCE(SUM(stock_value_lc), 0)::TEXT AS total_val
         FROM inv_item_warehouse_stock WHERE company_id = $1`,
        [ctx.companyId]
      );
      const remRes = await client.query(
        `SELECT * FROM inv_py_remision_notes WHERE company_id = $1 ORDER BY remision_id DESC LIMIT 50`,
        [ctx.companyId]
      );
      const remIds = remRes.rows.map((r) => Number(r.remision_id));
      const remLinesRes = remIds.length
        ? await client.query(
            `SELECT * FROM inv_py_remision_lines
             WHERE company_id = $1 AND remision_id = ANY($2::BIGINT[])
             ORDER BY remision_id, line_num`,
            [ctx.companyId, remIds]
          )
        : { rows: [] as Array<Record<string, unknown>> };
      const locRes = await client.query(
        `SELECT * FROM inv_locations WHERE company_id = $1 ORDER BY usage_type ASC, location_code ASC`,
        [ctx.companyId]
      );
      const movesRes = await client.query(
        `SELECT m.*, i.item_name,
                src.location_code AS src_code, src.name AS src_name, src.usage_type AS src_usage,
                dst.location_code AS dst_code, dst.name AS dst_name, dst.usage_type AS dst_usage
         FROM inv_stock_moves m
         JOIN inv_items i ON i.company_id = m.company_id AND i.item_id = m.item_id
         JOIN inv_locations src ON src.company_id = m.company_id AND src.location_id = m.source_location_id
         JOIN inv_locations dst ON dst.company_id = m.company_id AND dst.location_id = m.dest_location_id
         WHERE m.company_id = $1
         ORDER BY m.move_id DESC
         LIMIT 60`,
        [ctx.companyId]
      );
      const movesCntRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM inv_stock_moves WHERE company_id = $1`,
        [ctx.companyId]
      );

      const totalStockValueLc = ErpDecimal.from(String(totValRes.rows[0]?.total_val ?? '0'), 2);
      const mappedItems = itemsRes.rows.map((r) => this.mapItem(r));
      const lowStockItems = mappedItems.filter((it) => it.stockSemaphore === 'YELLOW').length;
      const criticalStockItems = mappedItems.filter((it) => it.stockSemaphore === 'RED').length;

      return {
        uoms: uomsRes.rows.map((r) => ({
          uomId: Number(r.uom_id),
          uomCode: String(r.uom_code),
          uomName: String(r.uom_name),
          sifenUomCode: String(r.sifen_uom_code ?? '77'),
          weightVal: String(r.weight_val),
          volumeVal: String(r.volume_val),
          isActive: Boolean(r.is_active),
        })),
        uomGroups: uomGrpsRes.rows.map((r) => ({
          uomGroupId: Number(r.uom_group_id),
          code: String(r.code),
          name: String(r.name),
          baseUomId: Number(r.base_uom_id),
          lines: uomLinesRes.rows.filter((l) => Number(l.uom_group_id) === Number(r.uom_group_id)),
        })),
        itemGroups: itemGrpsRes.rows.map((r) => ({
          itemGroupId: Number(r.item_group_id),
          code: String(r.code),
          name: String(r.name),
          defaultGlMethod: String(r.default_gl_method),
          defaultValuationMthd: String(r.default_valuation_mthd),
          glAccountsJson: (r.gl_accounts_json ?? {}) as Record<string, string>,
        })),
        items: mappedItems,
        warehouses: whRes.rows.map((r) => this.mapWarehouse(r)),
        bins: binRes.rows.map((r) => this.mapBin(r)),
        warehouseStock: whStockRes.rows.map((r) => ({
          itemId: Number(r.item_id),
          itemCode: String(r.item_code),
          itemName: String(r.item_name),
          warehouseId: Number(r.warehouse_id),
          warehouseCode: String(r.warehouse_code),
          inStockQty: String(r.in_stock_qty),
          committedQty: String(r.committed_qty),
          orderedQty: String(r.ordered_qty),
          avgUnitCostLc: String(r.avg_unit_cost_lc),
          stockValueLc: String(r.stock_value_lc),
          isLocked: Boolean(r.is_locked),
        })),
        batches: batchRes.rows.map((r) => ({
          batchId: Number(r.batch_id),
          itemId: Number(r.item_id),
          itemCode: String(r.item_code),
          batchNumber: String(r.batch_number),
          status: String(r.status),
          admissionDate: isoDate(r.admission_date),
          expirationDate: r.expiration_date ? isoDate(r.expiration_date) : null,
          unitCostLc: String(r.unit_cost_lc),
          openValueLc: String(r.open_value_lc),
          onHandQty: String(r.on_hand_qty),
        })),
        batchStock: batchStockRes.rows.map((r) => ({
          batchId: Number(r.batch_id),
          itemId: Number(r.item_id),
          warehouseId: Number(r.warehouse_id),
          warehouseCode: String(r.warehouse_code),
          batchNumber: String(r.batch_number),
          expirationDate: r.expiration_date ? isoDate(r.expiration_date) : null,
          status: String(r.status),
          onHandQty: String(r.on_hand_qty),
        })),
        serials: serRes.rows.map((r) => ({
          serialId: Number(r.serial_id),
          itemId: Number(r.item_id),
          itemCode: String(r.item_code),
          serialNumber: String(r.serial_number),
          status: String(r.status),
          currentWarehouseId: r.current_warehouse_id !== null ? Number(r.current_warehouse_id) : null,
          currentBinId: r.current_bin_id !== null ? Number(r.current_bin_id) : null,
          admissionDate: isoDate(r.admission_date),
          expirationDate: r.expiration_date ? isoDate(r.expiration_date) : null,
          unitCostLc: String(r.unit_cost_lc),
        })),
        adjustments: adjRes.rows.map((r) => ({
          docEntry: Number(r.doc_entry),
          objType: Number(r.obj_type),
          docNum: Number(r.doc_num),
          docNumFormatted: String(r.doc_num_formatted),
          postingDate: isoDate(r.posting_date),
          totalValueLc: String(r.total_value_lc),
          journalEntryId: r.journal_entry_id !== null ? Number(r.journal_entry_id) : null,
          remarks: r.remarks ? String(r.remarks) : null,
        })),
        transfers: trfRes.rows.map((r) => ({
          docEntry: Number(r.doc_entry),
          objType: Number(r.obj_type),
          docNum: Number(r.doc_num),
          docNumFormatted: String(r.doc_num_formatted),
          docStatus: String(r.doc_status),
          postingDate: isoDate(r.posting_date),
          fromWarehouseId: Number(r.from_warehouse_id),
          toWarehouseId: Number(r.to_warehouse_id),
          totalValueLc: String(r.total_value_lc),
          journalEntryId: r.journal_entry_id !== null ? Number(r.journal_entry_id) : null,
          remarks: r.remarks ? String(r.remarks) : null,
        })),
        countings: cntRes.rows.map((r) => ({
          docEntry: Number(r.doc_entry),
          docNum: Number(r.doc_num),
          countingType: String(r.counting_type),
          countDate: isoDate(r.count_date),
          status: String(r.status),
          remarks: r.remarks ? String(r.remarks) : null,
          lines: cntLinesRes.rows
            .filter((cl) => Number(cl.doc_entry) === Number(r.doc_entry))
            .map((cl) => ({
              lineNum: Number(cl.line_num),
              itemId: Number(cl.item_id),
              itemCode: String(cl.item_code),
              warehouseId: Number(cl.warehouse_id),
              warehouseCode: String(cl.warehouse_code),
              inWhseQtySnapshot: String(cl.in_whse_qty_snapshot),
              countedQty: String(cl.counted_qty),
              varianceQty: String(cl.variance_qty),
              isCounted: Boolean(cl.is_counted),
              isFrozenItem: Boolean(cl.is_frozen_item),
              lineStatus: String(cl.line_status),
            })),
        })),
        stockPostings: pstRes.rows.map((r) => ({
          docEntry: Number(r.doc_entry),
          docNum: Number(r.doc_num),
          postingDate: isoDate(r.posting_date),
          countDate: isoDate(r.count_date),
          totalVarianceValLc: String(r.total_variance_val_lc),
          journalEntryId: r.journal_entry_id !== null ? Number(r.journal_entry_id) : null,
        })),
        revaluations: revRes.rows.map((r) => ({
          docEntry: Number(r.doc_entry),
          docNum: Number(r.doc_num),
          revalType: String(r.reval_type),
          postingDate: isoDate(r.posting_date),
          totalRevalValueLc: String(r.total_reval_value_lc),
          journalEntryId: r.journal_entry_id !== null ? Number(r.journal_entry_id) : null,
        })),
        priceLists: plRes.rows.map((r) => this.mapPriceList(r)),
        itemPrices: ipRes.rows.map((r) => ({
          priceListId: Number(r.price_list_id),
          itemId: Number(r.item_id),
          itemCode: String(r.item_code),
          uomId: Number(r.uom_id),
          uomCode: String(r.uom_code),
          currencyCode: String(r.currency_code).trim(),
          price: String(r.price),
          isManualOverride: Boolean(r.is_manual_override),
        })),
        pickLists: pkRes.rows.map((r) => ({
          pickEntry: Number(r.pick_entry),
          pickDate: isoDate(r.pick_date),
          pickerName: r.picker_name ? String(r.picker_name) : null,
          status: String(r.status),
          lines: pklRes.rows
            .filter((pl) => Number(pl.pick_entry) === Number(r.pick_entry))
            .map((pl) => ({
              lineNum: Number(pl.line_num),
              baseObjType: Number(pl.base_obj_type),
              baseDocEntry: Number(pl.base_doc_entry),
              baseLineNum: Number(pl.base_line_num),
              itemId: Number(pl.item_id),
              itemCode: String(pl.item_code),
              warehouseId: Number(pl.warehouse_id),
              releasedQty: String(pl.released_qty),
              pickedQty: String(pl.picked_qty),
              deliveredQty: String(pl.delivered_qty),
              lineStatus: String(pl.line_status),
            })),
        })),
        remisionNotes: this.mapRemisionNotes(remRes.rows, remLinesRes.rows),
        locations: locRes.rows.map((r) => this.mapLocationRow(r)),
        stockMoves: movesRes.rows.map((r) => this.mapStockMoveRow(r)),
        kpis: {
          totalItems: mappedItems.length,
          totalWarehouses: whRes.rows.length,
          totalStockValueLc: totalStockValueLc.toFixed(2),
          quarantineBatches: batchRes.rows.filter((b) => String(b.status) === 'NOT_ACCESSIBLE').length,
          openPickLists: pkRes.rows.filter((p) => !['CLOSED', 'CANCELLED'].includes(String(p.status))).length,
          lowStockItems,
          criticalStockItems,
          totalMovesCount: Number(movesCntRes.rows[0]?.cnt ?? 0),
        },
      };
    });
  }

  private mapRemisionNotes(
    noteRows: Array<Record<string, unknown>>,
    lineRows: Array<Record<string, unknown>>
  ): InvPyRemisionNoteDto[] {
    return noteRows.map((r) => {
      const remisionId = Number(r.remision_id);
      return {
        remisionId,
        remisionNumber: String(r.remision_number),
        timbradoNumber: String(r.timbrado_number),
        timbradoId: r.timbrado_id !== null && r.timbrado_id !== undefined ? Number(r.timbrado_id) : null,
        issueDate: isoDate(r.issue_date),
        transferStartDate: isoDate(r.transfer_start_date),
        transferEndDate: isoDate(r.transfer_end_date),
        reasonCode: String(r.reason_code),
        originWarehouseId:
          r.origin_warehouse_id !== null && r.origin_warehouse_id !== undefined ? Number(r.origin_warehouse_id) : null,
        destWarehouseId:
          r.dest_warehouse_id !== null && r.dest_warehouse_id !== undefined ? Number(r.dest_warehouse_id) : null,
        originDepartmentCode: Number(r.origin_department_code ?? 1),
        originAddress: String(r.origin_address),
        destDepartmentCode: Number(r.dest_department_code ?? 1),
        destAddress: String(r.dest_address),
        recipientBpId:
          r.recipient_bp_id !== null && r.recipient_bp_id !== undefined ? Number(r.recipient_bp_id) : null,
        recipientTaxId: r.recipient_tax_id ? String(r.recipient_tax_id) : null,
        recipientName: r.recipient_name ? String(r.recipient_name) : null,
        carrierTaxId: r.carrier_tax_id ? String(r.carrier_tax_id) : null,
        carrierName: r.carrier_name ? String(r.carrier_name) : null,
        driverDocNumber: String(r.driver_doc_number),
        driverName: String(r.driver_name),
        vehiclePlate: String(r.vehicle_plate),
        trailerPlate: r.trailer_plate ? String(r.trailer_plate) : null,
        linkedTransferEntry:
          r.linked_transfer_entry !== null && r.linked_transfer_entry !== undefined
            ? Number(r.linked_transfer_entry)
            : null,
        status: String(r.status) as InvPyRemisionNoteDto['status'],
        remarks: r.remarks ? String(r.remarks) : null,
        lines: lineRows
          .filter((l) => Number(l.remision_id) === remisionId)
          .map((l) => ({
            lineNum: Number(l.line_num),
            itemId: l.item_id !== null && l.item_id !== undefined ? Number(l.item_id) : null,
            itemCode: String(l.item_code),
            description: String(l.description),
            sifenUomCode: String(l.sifen_uom_code ?? '77'),
            uomCode: String(l.uom_code ?? 'UN'),
            ncmCode: l.ncm_code ? String(l.ncm_code) : null,
            quantity: String(l.quantity),
          })),
      };
    });
  }

  private parseMediaGallery(raw: unknown, fallbackImageUrl?: string | null): InvItemMediaEntry[] {
    let entries: InvItemMediaEntry[] = [];
    if (Array.isArray(raw)) {
      entries = raw
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .map((e, idx) => ({
          id: String(e.id ?? `media-${idx + 1}`),
          url: String(e.url ?? ''),
          ...(e.caption ? { caption: String(e.caption) } : {}),
          ...(e.isPrimary !== undefined ? { isPrimary: Boolean(e.isPrimary) } : {}),
        }))
        .filter((e) => e.url.trim().length > 0);
    }
    if (entries.length === 0 && fallbackImageUrl) {
      entries = [{ id: 'primary', url: fallbackImageUrl, isPrimary: true }];
    }
    return entries;
  }

  private mapItem(r: Record<string, unknown>): InvItemDto {
    const qty = Number(r.total_in_stock ?? 0);
    const val = Number(r.total_val_lc ?? 0);
    const minStockQty = String(r.min_inventory_global ?? '0');
    const reorderPointQty = String(r.reorder_level_global ?? '0');
    const standardCostLc = String(r.standard_cost_lc ?? '0');
    const avgCostLc = qty > 0 ? ErpDecimal.from(val / qty, 4).toFixed(4) : '0.0000';
    const effectiveCostLc = Number(avgCostLc) > 0 ? avgCostLc : ErpDecimal.from(standardCostLc, 4).toFixed(4);
    const semaphore = computeStockSemaphore({
      inStockQty: String(r.total_in_stock ?? '0'),
      minStockQty,
      reorderPointQty,
    });
    const taxCode = String(r.default_tax_code ?? 'IVA10').toUpperCase();
    const taxRatePct = taxCode === 'IVA5' ? 5 : taxCode.startsWith('EXENT') ? 0 : 10;
    const imageUrl = r.image_url ? String(r.image_url) : null;
    const mediaGallery = this.parseMediaGallery(r.media_gallery_json, imageUrl);
    return {
      itemId: Number(r.item_id),
      itemCode: String(r.item_code),
      itemName: String(r.item_name),
      itemType: String(r.item_type) as InvItemDto['itemType'],
      itemGroupId: Number(r.item_group_id),
      ...(r.group_name ? { groupName: String(r.group_name) } : {}),
      uomGroupId: Number(r.uom_group_id),
      defaultBarcode: r.default_barcode ? String(r.default_barcode) : null,
      ncmCode: r.ncm_code ? String(r.ncm_code) : null,
      sifenUomCode: String(r.sifen_uom_code ?? '77'),
      defaultTaxCode: taxCode,
      taxRatePct,
      countryOfOrigin: String(r.country_of_origin ?? 'PRY').trim(),
      valuationMethod: String(r.valuation_method) as InvValuationMethod,
      trackingMethod: String(r.tracking_method) as InvTrackingMethod,
      glMethod: String(r.gl_method) as InvItemDto['glMethod'],
      invUomId: Number(r.inv_uom_id),
      salesUomId: Number(r.sales_uom_id),
      purchUomId: Number(r.purch_uom_id),
      isInventoryItem: Boolean(r.is_inventory_item),
      isSalesItem: Boolean(r.is_sales_item),
      isPurchaseItem: Boolean(r.is_purchase_item),
      isActive: Boolean(r.is_active),
      isFrozen: Boolean(r.is_frozen),
      imageUrl,
      mediaGallery,
      description: r.description ? String(r.description) : null,
      brand: r.brand ? String(r.brand) : null,
      model: r.model ? String(r.model) : null,
      ...(r.sales_price_lc !== undefined && r.sales_price_lc !== null
        ? { salesPriceLc: String(r.sales_price_lc) }
        : {}),
      minStockQty,
      reorderPointQty,
      standardCostLc,
      effectiveCostLc,
      stockSemaphore: semaphore.status,
      totalInStockQty: String(r.total_in_stock ?? '0'),
      totalCommittedQty: String(r.total_committed ?? '0'),
      totalOrderedQty: String(r.total_ordered ?? '0'),
      avgCostLc,
      stockValueLc: String(r.total_val_lc ?? '0.00'),
    };
  }

  private mapWarehouse(r: Record<string, unknown>): InvWarehouseDto {
    return {
      warehouseId: Number(r.warehouse_id),
      warehouseCode: String(r.warehouse_code),
      name: String(r.name),
      branchId: r.branch_id !== null && r.branch_id !== undefined ? Number(r.branch_id) : null,
      departmentCode: Number(r.department_code ?? 1),
      cityName: String(r.city_name ?? 'Asunción'),
      streetAddress: r.street_address ? String(r.street_address) : null,
      isDropShip: Boolean(r.is_drop_ship),
      isNettable: Boolean(r.is_nettable),
      enableBinLocations: Boolean(r.enable_bin_locations),
      binSeparator: String(r.bin_separator),
      defaultBinId: r.default_bin_id !== null && r.default_bin_id !== undefined ? Number(r.default_bin_id) : null,
      enforceDefaultBin: Boolean(r.enforce_default_bin),
      enableReceivingBins: Boolean(r.enable_receiving_bins),
      autoAllocOnReceipt: String(r.auto_alloc_on_receipt),
      autoAllocOnIssue: String(r.auto_alloc_on_issue),
      glInventoryAcctCode: String(r.gl_inventory_acct_code),
      glAccountsJson: (r.gl_accounts_json ?? {}) as Record<string, string>,
      isActive: Boolean(r.is_active),
    };
  }

  private mapBin(r: Record<string, unknown>): InvBinLocationDto {
    return {
      binId: Number(r.bin_id),
      warehouseId: Number(r.warehouse_id),
      binCode: String(r.bin_code),
      sublevel1Code: r.sublevel1_code ? String(r.sublevel1_code) : null,
      sublevel2Code: r.sublevel2_code ? String(r.sublevel2_code) : null,
      sublevel3Code: r.sublevel3_code ? String(r.sublevel3_code) : null,
      sublevel4Code: r.sublevel4_code ? String(r.sublevel4_code) : null,
      altSortCode: r.alt_sort_code ? String(r.alt_sort_code) : null,
      barcode: r.barcode ? String(r.barcode) : null,
      isSystemBin: Boolean(r.is_system_bin),
      isReceivingBin: Boolean(r.is_receiving_bin),
      isInactive: Boolean(r.is_inactive),
      excludeFromAutoAlloc: Boolean(r.exclude_from_auto_alloc),
      maxLevelQty: r.max_level_qty !== null && r.max_level_qty !== undefined ? String(r.max_level_qty) : null,
      itemRestriction: String(r.item_restriction),
      restrictedItemId: r.restricted_item_id !== null ? Number(r.restricted_item_id) : null,
      restrictedGroupId: r.restricted_group_id !== null ? Number(r.restricted_group_id) : null,
      uomRestriction: String(r.uom_restriction),
      restrictedUomId: r.restricted_uom_id !== null ? Number(r.restricted_uom_id) : null,
      transactionRestriction: String(r.transaction_restriction),
    };
  }

  private mapPriceList(r: Record<string, unknown>): PrcPriceListDto {
    return {
      priceListId: Number(r.price_list_id),
      listNum: Number(r.list_num),
      name: String(r.name),
      basePriceListId: r.base_price_list_id !== null ? Number(r.base_price_list_id) : null,
      factor: String(r.factor),
      roundingMethod: String(r.rounding_method) as InvRoundingMethod,
      primaryCurrency: String(r.primary_currency).trim(),
      isGrossPrice: Boolean(r.is_gross_price),
      isActive: Boolean(r.is_active),
    };
  }

  private async syncItemToDemoCatalogInTx(
    client: PoolClient,
    ctx: Mod02Context,
    item: {
      itemCode: string;
      itemName: string;
      uomCode: string;
      defaultTaxCode: string;
      isActive: boolean;
    }
  ): Promise<void> {
    const chk = await client.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'demo_items' LIMIT 1`
    );
    if (!chk.rows.length) return;
    const taxClean = item.defaultTaxCode.trim().toUpperCase();
    const taxRatePct = taxClean === 'IVA5' ? 5.0 : taxClean === 'EXENTA' ? 0.0 : 10.0;
    await client.query(
      `INSERT INTO demo_items (
         company_id, item_code, name, unit_measure, tax_rate_pct, tax_code, is_active
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (company_id, item_code) DO UPDATE
         SET name = EXCLUDED.name,
             unit_measure = EXCLUDED.unit_measure,
             tax_rate_pct = EXCLUDED.tax_rate_pct,
             tax_code = EXCLUDED.tax_code,
             is_active = EXCLUDED.is_active`,
      [
        ctx.companyId,
        item.itemCode.trim(),
        item.itemName.trim(),
        item.uomCode.trim().slice(0, 20) || 'UN',
        taxRatePct,
        taxClean || 'IVA10',
        item.isActive,
      ]
    );
  }

  // --------------------------------------------------------------------------
  // UoM, UoM Groups, Item Groups, Item Master & Barcodes
  // --------------------------------------------------------------------------
  async createUom(
    ctx: Mod02Context,
    input: {
      uomCode: string;
      uomName: string;
      sifenUomCode?: string;
      weightVal?: number | string;
      volumeVal?: number | string;
    }
  ): Promise<InvUomDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const sifenCode = resolveSifenUomCode(input.sifenUomCode ?? input.uomCode);
      const res = await client.query(
        `INSERT INTO inv_uoms (company_id, uom_code, uom_name, sifen_uom_code, weight_val, volume_val)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (company_id, uom_code) DO UPDATE
           SET uom_name = EXCLUDED.uom_name,
               sifen_uom_code = EXCLUDED.sifen_uom_code
         RETURNING *`,
        [ctx.companyId, input.uomCode.trim(), input.uomName.trim(), sifenCode, input.weightVal ?? 0, input.volumeVal ?? 0]
      );
      const r = res.rows[0];
      return {
        uomId: Number(r.uom_id),
        uomCode: String(r.uom_code),
        uomName: String(r.uom_name),
        sifenUomCode: String(r.sifen_uom_code ?? sifenCode),
        weightVal: String(r.weight_val),
        volumeVal: String(r.volume_val),
        isActive: Boolean(r.is_active),
      };
    });
  }

  async createUomGroup(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      baseUomId: number;
      lines: Array<{ altUomId: number; altQty: number | string; baseQty: number | string }>;
    }
  ): Promise<InvUomGroupDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const gRes = await client.query(
        `INSERT INTO inv_uom_groups (company_id, code, name, base_uom_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name, base_uom_id = EXCLUDED.base_uom_id
         RETURNING *`,
        [ctx.companyId, input.code.trim(), input.name.trim(), input.baseUomId]
      );
      const uomGroupId = Number(gRes.rows[0].uom_group_id);
      await client.query(`DELETE FROM inv_uom_group_lines WHERE company_id = $1 AND uom_group_id = $2`, [
        ctx.companyId,
        uomGroupId,
      ]);
      const allLines = [{ altUomId: input.baseUomId, altQty: 1, baseQty: 1 }, ...input.lines];
      const seen = new Set<number>();
      for (const l of allLines) {
        if (seen.has(l.altUomId)) continue;
        seen.add(l.altUomId);
        await client.query(
          `INSERT INTO inv_uom_group_lines (uom_group_id, alt_uom_id, company_id, alt_qty, base_qty)
           VALUES ($1, $2, $3, $4, $5)`,
          [uomGroupId, l.altUomId, ctx.companyId, l.altQty, l.baseQty]
        );
      }
      return {
        uomGroupId,
        code: String(gRes.rows[0].code),
        name: String(gRes.rows[0].name),
        baseUomId: input.baseUomId,
        baseUomCode: '',
        lines: [],
      };
    });
  }

  async createItemGroup(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      defaultGlMethod?: 'WAREHOUSE' | 'ITEM_GROUP' | 'ITEM_LEVEL';
      defaultValuationMthd?: InvValuationMethod;
      defaultUomGroupId?: number | null;
      glAccountsJson?: Record<string, string>;
    }
  ): Promise<InvItemGroupDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO inv_item_groups (
           company_id, code, name, default_gl_method, default_valuation_mthd, default_uom_group_id, gl_accounts_json
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::JSONB)
         ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING *`,
        [
          ctx.companyId,
          input.code.trim(),
          input.name.trim(),
          input.defaultGlMethod ?? 'WAREHOUSE',
          input.defaultValuationMthd ?? 'MOVING_AVERAGE',
          input.defaultUomGroupId ?? null,
          JSON.stringify(input.glAccountsJson ?? { inventory: '1.1.04.001', cogs: '5.1.01.001', variance: '5.1.09.001' }),
        ]
      );
      const r = res.rows[0];
      return {
        itemGroupId: Number(r.item_group_id),
        code: String(r.code),
        name: String(r.name),
        defaultGlMethod: String(r.default_gl_method) as InvItemGroupDto['defaultGlMethod'],
        defaultValuationMthd: String(r.default_valuation_mthd) as InvValuationMethod,
        glAccountsJson: (r.gl_accounts_json ?? {}) as Record<string, string>,
      };
    });
  }

  private async createItemInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      itemCode: string;
      itemName: string;
      itemType?: 'ITEMS' | 'LABOR' | 'TRAVEL' | 'FIXED_ASSET';
      itemGroupId?: number;
      uomGroupId?: number;
      invUomId?: number;
      salesUomId?: number;
      purchUomId?: number;
      valuationMethod?: InvValuationMethod;
      trackingMethod?: InvTrackingMethod;
      glMethod?: 'WAREHOUSE' | 'ITEM_GROUP' | 'ITEM_LEVEL';
      defaultBarcode?: string | null;
      ncmCode?: string | null;
      sifenUomCode?: string;
      defaultTaxCode?: string;
      countryOfOrigin?: string;
      description?: string | null;
      brand?: string | null;
      model?: string | null;
      salesPriceLc?: string | number | null;
      minStockQty?: string | number | null;
      reorderPointQty?: string | number | null;
      standardCostLc?: string | number | null;
      barcodes?: Array<{ uomId: number; barcode: string; isDefaultForUom?: boolean }>;
      glAccountsJson?: Record<string, string>;
    }
  ): Promise<InvItemDto> {
    let normalizedNcm: string | null = null;
    if (input.ncmCode !== undefined && input.ncmCode !== null && input.ncmCode.trim() !== '') {
      const ncmCheck = validateParaguayNcmCode(input.ncmCode);
      if (!ncmCheck.valid) {
        throw new Mod09ApiError(
          422,
          'INV_INVALID_NCM_CODE',
          ncmCheck.error ?? 'La Partida Arancelaria NCM debe tener exactamente 8 dígitos.'
        );
      }
      normalizedNcm = ncmCheck.formatted;
    }

    let grpId = input.itemGroupId;
    if (!grpId) {
      let gRes = await client.query(
        `SELECT item_group_id FROM inv_item_groups WHERE company_id = $1 ORDER BY item_group_id LIMIT 1`,
        [ctx.companyId]
      );
      if (!gRes.rows.length) {
        await this.ensureMinUomAndGroupInTx(client, ctx);
        gRes = await client.query(
          `SELECT item_group_id FROM inv_item_groups WHERE company_id = $1 ORDER BY item_group_id LIMIT 1`,
          [ctx.companyId]
        );
      }
      grpId = Number(gRes.rows[0].item_group_id);
    }
    let uomGrpId = input.uomGroupId;
    if (!uomGrpId) {
      let ugRes = await client.query(
        `SELECT uom_group_id FROM inv_uom_groups WHERE company_id = $1 ORDER BY uom_group_id LIMIT 1`,
        [ctx.companyId]
      );
      if (!ugRes.rows.length) {
        await this.ensureMinUomAndGroupInTx(client, ctx);
        ugRes = await client.query(
          `SELECT uom_group_id FROM inv_uom_groups WHERE company_id = $1 ORDER BY uom_group_id LIMIT 1`,
          [ctx.companyId]
        );
      }
      uomGrpId = Number(ugRes.rows[0].uom_group_id);
    }
    const baseRes = await client.query(
      `SELECT base_uom_id FROM inv_uom_groups WHERE company_id = $1 AND uom_group_id = $2`,
      [ctx.companyId, uomGrpId]
    );
    const baseUomId = Number(baseRes.rows[0].base_uom_id);
    const invUomId = input.invUomId ?? baseUomId;
    const salesUomId = input.salesUomId ?? invUomId;
    const purchUomId = input.purchUomId ?? invUomId;

    const uomMetaRes = await client.query(
      `SELECT uom_code, sifen_uom_code FROM inv_uoms WHERE company_id = $1 AND uom_id = $2 LIMIT 1`,
      [ctx.companyId, invUomId]
    );
    const uomCode = uomMetaRes.rows[0] ? String(uomMetaRes.rows[0].uom_code) : 'UN';
    const resolvedSifenUom =
      input.sifenUomCode?.trim() ||
      (uomMetaRes.rows[0]?.sifen_uom_code
        ? String(uomMetaRes.rows[0].sifen_uom_code)
        : resolveSifenUomCode(uomCode));
    const defaultTaxCode = (input.defaultTaxCode ?? 'IVA10').trim().toUpperCase() || 'IVA10';
    const countryOfOrigin = (input.countryOfOrigin ?? 'PRY').trim().toUpperCase().slice(0, 3) || 'PRY';

    const minStockVal = ErpDecimal.from(String(input.minStockQty ?? 0), 6).toFixed(6);
    const reorderVal = ErpDecimal.from(String(input.reorderPointQty ?? 0), 6).toFixed(6);
    const stdCostVal = ErpDecimal.from(String(input.standardCostLc ?? 0), 6).toFixed(6);

    const ins = await client.query(
      `INSERT INTO inv_items (
         company_id, item_code, item_name, item_type, item_group_id, uom_group_id, default_barcode,
         ncm_code, sifen_uom_code, default_tax_code, country_of_origin,
         description, brand, model,
         min_inventory_global, reorder_level_global, standard_cost_lc,
         gl_method, valuation_method, tracking_method, inv_uom_id, sales_uom_id, purch_uom_id,
         gl_accounts_json, created_by, updated_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24::JSONB, $25, $25)
       RETURNING *`,
      [
        ctx.companyId,
        input.itemCode.trim(),
        input.itemName.trim(),
        input.itemType ?? 'ITEMS',
        grpId,
        uomGrpId,
        input.defaultBarcode ?? null,
        normalizedNcm,
        resolvedSifenUom,
        defaultTaxCode,
        countryOfOrigin,
        input.description?.trim() || null,
        input.brand?.trim() || null,
        input.model?.trim() || null,
        minStockVal,
        reorderVal,
        stdCostVal,
        input.glMethod ?? 'WAREHOUSE',
        input.valuationMethod ?? 'MOVING_AVERAGE',
        input.trackingMethod ?? 'NONE',
        invUomId,
        salesUomId,
        purchUomId,
        JSON.stringify(input.glAccountsJson ?? {}),
        ctx.userId,
      ]
    );
    const itemId = Number(ins.rows[0].item_id);

    if (input.salesPriceLc !== undefined && input.salesPriceLc !== null && String(input.salesPriceLc).trim() !== '') {
      const parsedPrice = Number(input.salesPriceLc);
      if (Number.isFinite(parsedPrice) && parsedPrice >= 0) {
        await this.upsertDefaultSalesPriceInTx(client, ctx.companyId, itemId, salesUomId, String(parsedPrice));
      }
    }

    if (input.defaultBarcode) {
      await client.query(
        `INSERT INTO inv_item_barcodes (company_id, item_id, uom_id, barcode, is_default_for_uom)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (company_id, barcode) DO NOTHING`,
        [ctx.companyId, itemId, invUomId, input.defaultBarcode.trim()]
      );
    }
    for (const bc of input.barcodes ?? []) {
      await client.query(
        `INSERT INTO inv_item_barcodes (company_id, item_id, uom_id, barcode, is_default_for_uom)
         VALUES ($1, $2, $3, $4, $5)`,
        [ctx.companyId, itemId, bc.uomId, bc.barcode.trim(), Boolean(bc.isDefaultForUom)]
      );
    }

    await this.syncItemToDemoCatalogInTx(client, ctx, {
      itemCode: String(ins.rows[0].item_code),
      itemName: String(ins.rows[0].item_name),
      uomCode,
      defaultTaxCode,
      isActive: Boolean(ins.rows[0].is_active),
    });

    return this.mapItem(ins.rows[0]);
  }

  async createItem(
    ctx: Mod02Context,
    input: {
      itemCode: string;
      itemName: string;
      itemType?: 'ITEMS' | 'LABOR' | 'TRAVEL' | 'FIXED_ASSET';
      itemGroupId?: number;
      uomGroupId?: number;
      invUomId?: number;
      salesUomId?: number;
      purchUomId?: number;
      valuationMethod?: InvValuationMethod;
      trackingMethod?: InvTrackingMethod;
      glMethod?: 'WAREHOUSE' | 'ITEM_GROUP' | 'ITEM_LEVEL';
      defaultBarcode?: string | null;
      ncmCode?: string | null;
      sifenUomCode?: string;
      defaultTaxCode?: string;
      countryOfOrigin?: string;
      description?: string | null;
      brand?: string | null;
      model?: string | null;
      salesPriceLc?: string | number | null;
      minStockQty?: string | number | null;
      reorderPointQty?: string | number | null;
      standardCostLc?: string | number | null;
      barcodes?: Array<{ uomId: number; barcode: string; isDefaultForUom?: boolean }>;
      glAccountsJson?: Record<string, string>;
    }
  ): Promise<InvItemDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const created = await this.createItemInTx(client, ctx, input);
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      return created;
    });
  }

  async createItemsBulk(
    ctx: Mod02Context,
    input: {
      items: Array<{
        itemCode: string;
        itemName: string;
        itemType?: 'ITEMS' | 'LABOR' | 'TRAVEL' | 'FIXED_ASSET';
        itemGroupId?: number;
        itemGroupCode?: string;
        valuationMethod?: InvValuationMethod;
        trackingMethod?: InvTrackingMethod;
        defaultBarcode?: string | null;
        ncmCode?: string | null;
        sifenUomCode?: string;
        defaultTaxCode?: string;
        countryOfOrigin?: string;
        description?: string | null;
        brand?: string | null;
        model?: string | null;
        salesPriceLc?: string | number | null;
        minStockQty?: string | number | null;
        reorderPointQty?: string | number | null;
        standardCostLc?: string | number | null;
      }>;
      skipDuplicates?: boolean;
    }
  ): Promise<{
    createdCount: number;
    skippedCount: number;
    created: InvItemDto[];
    skipped: Array<{ rowIndex: number; itemCode: string; reason: string }>;
  }> {
    const items = Array.isArray(input?.items) ? input.items : [];
    if (items.length === 0) {
      throw new Mod09ApiError(422, 'INV_BULK_EMPTY', 'Indicá al menos un artículo para la carga masiva.');
    }
    if (items.length > 200) {
      throw new Mod09ApiError(422, 'INV_BULK_LIMIT_EXCEEDED', 'La carga masiva admite hasta 200 artículos por lote.');
    }

    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await this.ensureMinUomAndGroupInTx(client, ctx);

      const grpRes = await client.query(
        `SELECT item_group_id, code, name FROM inv_item_groups WHERE company_id = $1`,
        [ctx.companyId]
      );
      const groupByKey = new Map<string, number>();
      for (const g of grpRes.rows) {
        groupByKey.set(String(g.code).trim().toLowerCase(), Number(g.item_group_id));
        groupByKey.set(String(g.name).trim().toLowerCase(), Number(g.item_group_id));
      }

      const existingRes = await client.query(
        `SELECT UPPER(item_code) AS code FROM inv_items WHERE company_id = $1`,
        [ctx.companyId]
      );
      const existingCodes = new Set(existingRes.rows.map((r) => String(r.code).trim()));
      const seenCodes = new Set<string>();

      const created: InvItemDto[] = [];
      const skipped: Array<{ rowIndex: number; itemCode: string; reason: string }> = [];

      for (let i = 0; i < items.length; i += 1) {
        const row = items[i];
        const rawCode = String(row.itemCode ?? '').trim();
        const rawName = String(row.itemName ?? '').trim();
        if (!rawCode || !rawName) {
          throw new Mod09ApiError(
            422,
            'INV_BULK_INVALID_ROW',
            `Fila ${i + 1}: el código SKU y el nombre del producto son obligatorios.`
          );
        }

        const trk = row.trackingMethod ?? 'NONE';
        if (!['NONE', 'BATCH', 'SERIAL'].includes(trk)) {
          throw new Mod09ApiError(
            422,
            'INV_BULK_INVALID_ROW',
            `Fila ${i + 1} (${rawCode}): método de control '${trk}' inválido (use NONE, BATCH o SERIAL).`
          );
        }

        const val = row.valuationMethod ?? 'MOVING_AVERAGE';
        if (!['MOVING_AVERAGE', 'FIFO', 'STANDARD'].includes(val)) {
          throw new Mod09ApiError(
            422,
            'INV_BULK_INVALID_ROW',
            `Fila ${i + 1} (${rawCode}): método de valuación '${val}' inválido.`
          );
        }

        const codeUpper = rawCode.toUpperCase();
        if (existingCodes.has(codeUpper) || seenCodes.has(codeUpper)) {
          if (input.skipDuplicates) {
            skipped.push({
              rowIndex: i + 1,
              itemCode: rawCode,
              reason: existingCodes.has(codeUpper)
                ? 'SKU ya existe en el catálogo'
                : 'SKU repetido en el lote',
            });
            continue;
          }
          throw new Mod09ApiError(
            409,
            'INV_DUPLICATE_ITEM_CODE',
            `Fila ${i + 1}: el código SKU '${rawCode}' ya existe o está duplicado en el lote.`
          );
        }

        seenCodes.add(codeUpper);
        const resolvedGroupId =
          row.itemGroupId ??
          (row.itemGroupCode ? groupByKey.get(row.itemGroupCode.trim().toLowerCase()) : undefined);

        const item = await this.createItemInTx(client, ctx, {
          ...row,
          itemCode: rawCode,
          itemName: rawName,
          itemGroupId: resolvedGroupId,
          trackingMethod: trk,
          valuationMethod: val,
        });
        created.push(item);
      }

      if (created.length > 0) {
        await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      }

      return {
        createdCount: created.length,
        skippedCount: skipped.length,
        created,
        skipped,
      };
    });
  }

  async patchItem(
    ctx: Mod02Context,
    itemId: number,
    input: {
      itemName?: string;
      itemGroupId?: number;
      trackingMethod?: InvTrackingMethod;
      valuationMethod?: InvValuationMethod;
      uomGroupId?: number;
      glMethod?: 'WAREHOUSE' | 'ITEM_GROUP' | 'ITEM_LEVEL';
      ncmCode?: string | null;
      sifenUomCode?: string;
      defaultTaxCode?: string;
      countryOfOrigin?: string;
      description?: string | null;
      brand?: string | null;
      model?: string | null;
      salesPriceLc?: string | number | null;
      minStockQty?: string | number | null;
      reorderPointQty?: string | number | null;
      standardCostLc?: string | number | null;
      isFrozen?: boolean;
      isActive?: boolean;
    }
  ): Promise<InvItemDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const itRes = await client.query(
        `SELECT * FROM inv_items WHERE company_id = $1 AND item_id = $2 FOR UPDATE`,
        [ctx.companyId, itemId]
      );
      if (!itRes.rows.length) {
        throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Artículo #${itemId} no encontrado.`);
      }
      const cur = itRes.rows[0];

      const hasNcmUpdate = input.ncmCode !== undefined;
      let nextNcmCode: string | null = cur.ncm_code ? String(cur.ncm_code) : null;
      if (hasNcmUpdate) {
        const rawNcm = input.ncmCode;
        if (rawNcm === null || rawNcm === undefined || rawNcm.trim() === '') {
          nextNcmCode = null;
        } else {
          const ncmCheck = validateParaguayNcmCode(rawNcm);
          if (!ncmCheck.valid) {
            throw new Mod09ApiError(
              422,
              'INV_INVALID_NCM_CODE',
              ncmCheck.error ?? 'La Partida Arancelaria NCM debe tener exactamente 8 dígitos.'
            );
          }
          nextNcmCode = ncmCheck.formatted;
        }
      }

      const auditRes = await client.query(
        `SELECT 1 FROM inv_audit_log WHERE company_id = $1 AND item_id = $2 LIMIT 1`,
        [ctx.companyId, itemId]
      );
      const stkRes = await client.query(
        `SELECT COALESCE(SUM(in_stock_qty), 0)::NUMERIC AS tot FROM inv_item_warehouse_stock WHERE company_id = $1 AND item_id = $2`,
        [ctx.companyId, itemId]
      );
      const hasTx = auditRes.rows.length > 0;
      const hasStock = Number(stkRes.rows[0].tot) > 0;

      if (input.trackingMethod && input.trackingMethod !== String(cur.tracking_method) && (hasTx || hasStock)) {
        throw new Mod09ApiError(
          409,
          'INV_TRACKING_METHOD_LOCKED',
          `No se puede cambiar trackingMethod de '${cur.item_code}' después de registrar transacciones o existencias.`
        );
      }
      if (input.valuationMethod && input.valuationMethod !== String(cur.valuation_method) && hasStock) {
        throw new Mod09ApiError(
          409,
          'INV_VALUATION_METHOD_LOCKED_STOCK_NOT_ZERO',
          `No se puede cambiar valuationMethod de '${cur.item_code}' mientras tenga stock distinto de cero.`
        );
      }
      if (input.uomGroupId && input.uomGroupId !== Number(cur.uom_group_id) && hasTx) {
        throw new Mod09ApiError(
          409,
          'INV_UOM_GROUP_LOCKED',
          `No se puede cambiar uomGroupId de '${cur.item_code}' tras registrar movimientos.`
        );
      }

      const upd = await client.query(
        `UPDATE inv_items
         SET item_name = COALESCE($3, item_name),
             tracking_method = COALESCE($4, tracking_method),
             valuation_method = COALESCE($5, valuation_method),
             uom_group_id = COALESCE($6, uom_group_id),
             gl_method = COALESCE($7, gl_method),
             is_frozen = COALESCE($8, is_frozen),
             is_active = COALESCE($9, is_active),
             ncm_code = CASE WHEN $10::BOOLEAN THEN $11 ELSE ncm_code END,
             sifen_uom_code = COALESCE($12, sifen_uom_code),
             default_tax_code = COALESCE($13, default_tax_code),
             country_of_origin = COALESCE($14, country_of_origin),
             description = CASE WHEN $16::BOOLEAN THEN $17 ELSE description END,
             brand = CASE WHEN $18::BOOLEAN THEN $19 ELSE brand END,
             model = CASE WHEN $20::BOOLEAN THEN $21 ELSE model END,
             item_group_id = COALESCE($22, item_group_id),
             min_inventory_global = CASE WHEN $23::BOOLEAN THEN $24::NUMERIC ELSE min_inventory_global END,
             reorder_level_global = CASE WHEN $25::BOOLEAN THEN $26::NUMERIC ELSE reorder_level_global END,
             standard_cost_lc = CASE WHEN $27::BOOLEAN THEN $28::NUMERIC ELSE standard_cost_lc END,
             updated_at = NOW(), updated_by = $15, version = version + 1
         WHERE company_id = $1 AND item_id = $2
         RETURNING *`,
        [
          ctx.companyId,
          itemId,
          input.itemName ?? null,
          input.trackingMethod ?? null,
          input.valuationMethod ?? null,
          input.uomGroupId ?? null,
          input.glMethod ?? null,
          input.isFrozen ?? null,
          input.isActive ?? null,
          hasNcmUpdate,
          nextNcmCode,
          input.sifenUomCode?.trim() || null,
          input.defaultTaxCode?.trim().toUpperCase() || null,
          input.countryOfOrigin ? input.countryOfOrigin.trim().toUpperCase().slice(0, 3) : null,
          ctx.userId,
          input.description !== undefined,
          input.description?.trim() || null,
          input.brand !== undefined,
          input.brand?.trim() || null,
          input.model !== undefined,
          input.model?.trim() || null,
          input.itemGroupId ?? null,
          input.minStockQty !== undefined && input.minStockQty !== null && String(input.minStockQty).trim() !== '',
          input.minStockQty !== undefined && input.minStockQty !== null && String(input.minStockQty).trim() !== ''
            ? ErpDecimal.from(String(input.minStockQty), 6).toFixed(6)
            : '0',
          input.reorderPointQty !== undefined && input.reorderPointQty !== null && String(input.reorderPointQty).trim() !== '',
          input.reorderPointQty !== undefined && input.reorderPointQty !== null && String(input.reorderPointQty).trim() !== ''
            ? ErpDecimal.from(String(input.reorderPointQty), 6).toFixed(6)
            : '0',
          input.standardCostLc !== undefined && input.standardCostLc !== null && String(input.standardCostLc).trim() !== '',
          input.standardCostLc !== undefined && input.standardCostLc !== null && String(input.standardCostLc).trim() !== ''
            ? ErpDecimal.from(String(input.standardCostLc), 6).toFixed(6)
            : '0',
        ]
      );
      if (input.salesPriceLc !== undefined && input.salesPriceLc !== null && String(input.salesPriceLc).trim() !== '') {
        const parsedPrice = Number(input.salesPriceLc);
        if (Number.isFinite(parsedPrice) && parsedPrice >= 0) {
          await this.upsertDefaultSalesPriceInTx(
            client,
            ctx.companyId,
            itemId,
            Number(upd.rows[0].sales_uom_id),
            String(parsedPrice)
          );
        }
      }
      const uomMetaRes = await client.query(
        `SELECT uom_code FROM inv_uoms WHERE company_id = $1 AND uom_id = $2 LIMIT 1`,
        [ctx.companyId, Number(upd.rows[0].inv_uom_id)]
      );
      await this.syncItemToDemoCatalogInTx(client, ctx, {
        itemCode: String(upd.rows[0].item_code),
        itemName: String(upd.rows[0].item_name),
        uomCode: uomMetaRes.rows[0] ? String(uomMetaRes.rows[0].uom_code) : 'UN',
        defaultTaxCode: String(upd.rows[0].default_tax_code ?? 'IVA10'),
        isActive: Boolean(upd.rows[0].is_active),
      });
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      return this.mapItem(upd.rows[0]);
    });
  }

  private async upsertDefaultSalesPriceInTx(
    client: PoolClient,
    companyId: number,
    itemId: number,
    uomId: number,
    priceRaw: string
  ): Promise<void> {
    let plRes = await client.query(
      `SELECT price_list_id, primary_currency FROM prc_price_lists WHERE company_id = $1 ORDER BY list_num ASC LIMIT 1`,
      [companyId]
    );
    if (!plRes.rows.length) {
      plRes = await client.query(
        `INSERT INTO prc_price_lists (company_id, list_num, name, primary_currency)
         VALUES ($1, 1, 'Lista General', 'PYG')
         ON CONFLICT (company_id, list_num) DO UPDATE SET name = prc_price_lists.name
         RETURNING price_list_id, primary_currency`,
        [companyId]
      );
    }
    const plId = Number(plRes.rows[0].price_list_id);
    const curCode = String(plRes.rows[0].primary_currency ?? 'PYG');
    const cleanPrice = ErpDecimal.from(priceRaw, 2).toFixed(2);
    await client.query(
      `INSERT INTO prc_item_prices (company_id, price_list_id, item_id, uom_id, currency_code, price, is_manual_override)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)
       ON CONFLICT (company_id, price_list_id, item_id, uom_id) DO UPDATE SET
         price = EXCLUDED.price,
         is_manual_override = TRUE`,
      [companyId, plId, itemId, uomId, curCode, cleanPrice]
    );
  }

  async getItemDetail(ctx: Mod02Context, itemId: number): Promise<InvItemDetailPayload> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const itRes = await client.query(
        `SELECT i.*,
                g.name AS group_name,
                (SELECT ip.price
                   FROM prc_item_prices ip
                   JOIN prc_price_lists pl ON pl.company_id = ip.company_id AND pl.price_list_id = ip.price_list_id
                  WHERE ip.company_id = i.company_id AND ip.item_id = i.item_id
                  ORDER BY pl.list_num ASC, ip.price_list_id ASC
                  LIMIT 1) AS sales_price_lc,
                COALESCE((SELECT SUM(s.in_stock_qty) FROM inv_item_warehouse_stock s WHERE s.company_id = i.company_id AND s.item_id = i.item_id), 0) AS total_in_stock,
                COALESCE((SELECT SUM(s.committed_qty) FROM inv_item_warehouse_stock s WHERE s.company_id = i.company_id AND s.item_id = i.item_id), 0) AS total_committed,
                COALESCE((SELECT SUM(s.ordered_qty) FROM inv_item_warehouse_stock s WHERE s.company_id = i.company_id AND s.item_id = i.item_id), 0) AS total_ordered,
                COALESCE((SELECT SUM(s.stock_value_lc) FROM inv_item_warehouse_stock s WHERE s.company_id = i.company_id AND s.item_id = i.item_id), 0) AS total_val_lc
         FROM inv_items i
         LEFT JOIN inv_item_groups g ON g.company_id = i.company_id AND g.item_group_id = i.item_group_id
         WHERE i.company_id = $1 AND i.item_id = $2
         LIMIT 1`,
        [ctx.companyId, itemId]
      );
      if (!itRes.rows.length) {
        throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Artículo #${itemId} no encontrado.`);
      }
      const item = this.mapItem(itRes.rows[0]);

      const [whRes, prcRes, bcRes, bRes, sRes, audRes, movesRes] = await Promise.all([
        client.query(
          `SELECT s.*, w.warehouse_code, w.name AS warehouse_name
             FROM inv_item_warehouse_stock s
             JOIN inv_warehouses w ON w.company_id = s.company_id AND w.warehouse_id = s.warehouse_id
            WHERE s.company_id = $1 AND s.item_id = $2
            ORDER BY w.warehouse_code`,
          [ctx.companyId, itemId]
        ),
        client.query(
          `SELECT ip.*, pl.name AS list_name, u.uom_code
             FROM prc_item_prices ip
             JOIN prc_price_lists pl ON pl.company_id = ip.company_id AND pl.price_list_id = ip.price_list_id
             JOIN inv_uoms u ON u.uom_id = ip.uom_id
            WHERE ip.company_id = $1 AND ip.item_id = $2
            ORDER BY pl.list_num ASC`,
          [ctx.companyId, itemId]
        ),
        client.query(
          `SELECT b.barcode_id, b.barcode, b.is_default_for_uom, u.uom_code
             FROM inv_item_barcodes b
             JOIN inv_uoms u ON u.uom_id = b.uom_id
            WHERE b.company_id = $1 AND b.item_id = $2
            ORDER BY b.is_default_for_uom DESC, b.barcode_id ASC`,
          [ctx.companyId, itemId]
        ),
        client.query(
          `SELECT b.batch_id, b.batch_number, b.status, b.expiration_date,
                  COALESCE((SELECT SUM(bs.on_hand_qty) FROM inv_batch_stock bs WHERE bs.batch_id = b.batch_id), 0) AS on_hand_qty
             FROM inv_batches b
            WHERE b.company_id = $1 AND b.item_id = $2
            ORDER BY b.batch_id DESC LIMIT 20`,
          [ctx.companyId, itemId]
        ),
        client.query(
          `SELECT serial_id, serial_number, status, admission_date, unit_cost_lc
             FROM inv_serials
            WHERE company_id = $1 AND item_id = $2
            ORDER BY serial_id DESC LIMIT 20`,
          [ctx.companyId, itemId]
        ),
        client.query(
          `SELECT trans_seq, posting_date, obj_type, doc_entry, doc_num, warehouse_code,
                  in_qty, out_qty, unit_cost_lc, trans_value_lc, qty_after, value_after_lc, je_id
             FROM inv_audit_log
            WHERE company_id = $1 AND item_id = $2
            ORDER BY trans_seq DESC LIMIT 30`,
          [ctx.companyId, itemId]
        ),
        client.query(
          `SELECT m.*, i.item_name,
                  src.location_code AS src_code, src.name AS src_name, src.usage_type AS src_usage,
                  dst.location_code AS dst_code, dst.name AS dst_name, dst.usage_type AS dst_usage
             FROM inv_stock_moves m
             JOIN inv_items i ON i.company_id = m.company_id AND i.item_id = m.item_id
             JOIN inv_locations src ON src.company_id = m.company_id AND src.location_id = m.source_location_id
             JOIN inv_locations dst ON dst.company_id = m.company_id AND dst.location_id = m.dest_location_id
            WHERE m.company_id = $1 AND m.item_id = $2
            ORDER BY m.move_id DESC LIMIT 30`,
          [ctx.companyId, itemId]
        ),
      ]);

      return {
        item,
        warehouseStock: whRes.rows.map((r) => ({
          warehouseId: Number(r.warehouse_id),
          warehouseCode: String(r.warehouse_code),
          warehouseName: String(r.warehouse_name),
          inStockQty: String(r.in_stock_qty ?? '0'),
          committedQty: String(r.committed_qty ?? '0'),
          orderedQty: String(r.ordered_qty ?? '0'),
          avgUnitCostLc: String(r.avg_unit_cost_lc ?? '0'),
          standardCostLc: String(r.standard_cost_lc ?? '0'),
          stockValueLc: String(r.stock_value_lc ?? '0'),
          minStockQty: String(r.min_stock_qty ?? '0'),
          maxStockQty: String(r.max_stock_qty ?? '0'),
          reorderPointQty: String(r.reorder_point_qty ?? '0'),
          isLocked: Boolean(r.is_locked),
        })),
        prices: prcRes.rows.map((r) => ({
          priceListId: Number(r.price_list_id),
          listName: String(r.list_name),
          uomCode: String(r.uom_code),
          price: String(r.price),
          currencyCode: String(r.currency_code),
          isManualOverride: Boolean(r.is_manual_override),
        })),
        barcodes: bcRes.rows.map((r) => ({
          barcodeId: Number(r.barcode_id),
          barcode: String(r.barcode),
          uomCode: String(r.uom_code),
          isDefaultForUom: Boolean(r.is_default_for_uom),
        })),
        batches: bRes.rows.map((r) => ({
          batchId: Number(r.batch_id),
          batchNumber: String(r.batch_number),
          status: String(r.status),
          expirationDate: r.expiration_date ? isoDate(r.expiration_date) : null,
          onHandQty: String(r.on_hand_qty ?? '0'),
        })),
        serials: sRes.rows.map((r) => ({
          serialId: Number(r.serial_id),
          serialNumber: String(r.serial_number),
          status: String(r.status),
          admissionDate: isoDate(r.admission_date),
          unitCostLc: String(r.unit_cost_lc ?? '0'),
        })),
        recentAuditLog: audRes.rows.map((r) => ({
          transSeq: Number(r.trans_seq),
          postingDate: isoDate(r.posting_date),
          objType: Number(r.obj_type),
          docEntry: Number(r.doc_entry),
          docNum: Number(r.doc_num),
          warehouseCode: String(r.warehouse_code ?? ''),
          inQty: String(r.in_qty ?? '0'),
          outQty: String(r.out_qty ?? '0'),
          unitCostLc: String(r.unit_cost_lc ?? '0'),
          transValueLc: String(r.trans_value_lc ?? '0'),
          qtyAfter: String(r.qty_after ?? '0'),
          valueAfterLc: String(r.value_after_lc ?? '0'),
          jeId: r.je_id !== null && r.je_id !== undefined ? Number(r.je_id) : null,
        })),
        stockMoves: movesRes.rows.map((r) => this.mapStockMoveRow(r)),
      };
    });
  }

  async addItemMedia(
    ctx: Mod02Context,
    itemId: number,
    input: { dataUrl: string; caption?: string; setAsPrimary?: boolean }
  ): Promise<InvItemDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const itRes = await client.query(
        `SELECT * FROM inv_items WHERE company_id = $1 AND item_id = $2 FOR UPDATE`,
        [ctx.companyId, itemId]
      );
      if (!itRes.rows.length) {
        throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Artículo #${itemId} no encontrado.`);
      }
      const cur = itRes.rows[0];
      const existing = this.parseMediaGallery(
        cur.media_gallery_json,
        cur.image_url ? String(cur.image_url) : null
      );
      if (existing.length >= 6) {
        throw new Mod09ApiError(
          422,
          'INV_MEDIA_LIMIT_REACHED',
          'Se permite un máximo de 6 imágenes por producto.'
        );
      }

      const id = `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const isPrimary = input.setAsPrimary !== false || existing.length === 0;
      const nextGallery: InvItemMediaEntry[] = [
        ...existing.map((e) => ({
          ...e,
          isPrimary: isPrimary ? false : e.isPrimary,
        })),
        {
          id,
          url: input.dataUrl,
          ...(input.caption ? { caption: input.caption } : {}),
          isPrimary,
        },
      ];
      const primaryUrl =
        nextGallery.find((e) => e.isPrimary)?.url ?? nextGallery[0]?.url ?? null;

      const upd = await client.query(
        `UPDATE inv_items
            SET image_url = $3,
                media_gallery_json = $4::JSONB,
                updated_at = NOW(),
                updated_by = $5,
                version = version + 1
          WHERE company_id = $1 AND item_id = $2
          RETURNING *`,
        [ctx.companyId, itemId, primaryUrl, JSON.stringify(nextGallery), ctx.userId]
      );
      return this.mapItem(upd.rows[0]);
    });
  }

  async removeItemMedia(
    ctx: Mod02Context,
    itemId: number,
    mediaId: string
  ): Promise<InvItemDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const itRes = await client.query(
        `SELECT * FROM inv_items WHERE company_id = $1 AND item_id = $2 FOR UPDATE`,
        [ctx.companyId, itemId]
      );
      if (!itRes.rows.length) {
        throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Artículo #${itemId} no encontrado.`);
      }
      const cur = itRes.rows[0];
      const existing = this.parseMediaGallery(
        cur.media_gallery_json,
        cur.image_url ? String(cur.image_url) : null
      );
      const filtered = existing.filter((e) => e.id !== mediaId);
      if (filtered.length > 0 && !filtered.some((e) => e.isPrimary)) {
        filtered[0] = { ...filtered[0], isPrimary: true };
      }
      const primaryUrl =
        filtered.find((e) => e.isPrimary)?.url ?? filtered[0]?.url ?? null;

      const upd = await client.query(
        `UPDATE inv_items
            SET image_url = $3,
                media_gallery_json = $4::JSONB,
                updated_at = NOW(),
                updated_by = $5,
                version = version + 1
          WHERE company_id = $1 AND item_id = $2
          RETURNING *`,
        [ctx.companyId, itemId, primaryUrl, JSON.stringify(filtered), ctx.userId]
      );
      return this.mapItem(upd.rows[0]);
    });
  }

  async lookupBarcode(
    ctx: Mod02Context,
    barcode: string,
    opts?: { bpId?: number | null; quantity?: number }
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bcRes = await client.query(
        `SELECT b.uom_id, u.uom_code, u.uom_name, i.*
         FROM inv_item_barcodes b
         JOIN inv_items i ON i.company_id = b.company_id AND i.item_id = b.item_id
         JOIN inv_uoms u ON u.uom_id = b.uom_id
         WHERE b.company_id = $1 AND b.barcode = $2 LIMIT 1`,
        [ctx.companyId, barcode.trim()]
      );
      if (!bcRes.rows.length) {
        throw new Mod09ApiError(404, 'INV_BARCODE_NOT_FOUND', `Código de barras '${barcode}' no encontrado.`);
      }
      const r = bcRes.rows[0];
      const itemId = Number(r.item_id);
      const uomId = Number(r.uom_id);
      const factor = await this.resolveUomFactorInTx(client, ctx.companyId, Number(r.uom_group_id), uomId);
      const price = await this.resolvePriceInTx(client, ctx, {
        itemId,
        uomId,
        bpId: opts?.bpId ?? null,
        quantity: opts?.quantity ?? 1,
        date: new Date().toISOString().slice(0, 10),
      });
      return {
        barcode: barcode.trim(),
        item: this.mapItem(r),
        uomId,
        uomCode: String(r.uom_code),
        uomName: String(r.uom_name),
        numPerUom: factor.toFixed(6),
        resolvedPrice: price,
      };
    });
  }

  // --------------------------------------------------------------------------
  // Warehouses & Bin Locations (ObjType 64)
  // --------------------------------------------------------------------------
  async createWarehouse(
    ctx: Mod02Context,
    input: {
      warehouseCode: string;
      name: string;
      branchId?: number | null;
      departmentCode?: number;
      cityName?: string;
      streetAddress?: string | null;
      enableBinLocations?: boolean;
      autoAllocOnIssue?: string;
      glInventoryAcctCode?: string;
    }
  ): Promise<InvWarehouseDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const acctCode = input.glInventoryAcctCode ?? '1.1.04.001';
      await this.resolveAccountIdInTx(client, ctx.companyId, acctCode);
      const ins = await client.query(
        `INSERT INTO inv_warehouses (
           company_id, warehouse_code, name, branch_id, department_code, city_name, street_address,
           enable_bin_locations, auto_alloc_on_issue, gl_inventory_acct_code, gl_accounts_json,
           created_by, updated_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::JSONB, $12, $12)
         RETURNING *`,
        [
          ctx.companyId,
          input.warehouseCode.trim(),
          input.name.trim(),
          input.branchId ?? null,
          Number(input.departmentCode ?? 1),
          (input.cityName ?? 'Asunción').trim() || 'Asunción',
          input.streetAddress?.trim() || null,
          Boolean(input.enableBinLocations),
          input.autoAllocOnIssue ?? 'BIN_CODE_ASC',
          acctCode,
          JSON.stringify({ inventory: acctCode, cogs: '5.1.01.001', variance: '5.1.09.001', offset: '5.1.09.002' }),
          ctx.userId,
        ]
      );
      const wh = ins.rows[0];
      if (Boolean(wh.enable_bin_locations)) {
        const sysBin = await client.query(
          `INSERT INTO inv_bin_locations (
             company_id, warehouse_id, bin_code, sublevel1_code, is_system_bin
           ) VALUES ($1, $2, $3, 'SYSTEM', TRUE) RETURNING bin_id`,
          [ctx.companyId, Number(wh.warehouse_id), `${String(wh.warehouse_code)}-SYSTEM-BIN`]
        );
        await client.query(
          `UPDATE inv_warehouses SET default_bin_id = $3 WHERE company_id = $1 AND warehouse_id = $2`,
          [ctx.companyId, Number(wh.warehouse_id), Number(sysBin.rows[0].bin_id)]
        );
        wh.default_bin_id = Number(sysBin.rows[0].bin_id);
      }
      await this.ensureDefaultLocationsInTx(client, ctx);
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      return this.mapWarehouse(wh);
    });
  }

  async enableBinLocationsLate(ctx: Mod02Context, warehouseId: number): Promise<{ warehouse: InvWarehouseDto; systemBin: InvBinLocationDto; migratedQty: string }> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const whRes = await client.query(
        `SELECT * FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2 FOR UPDATE`,
        [ctx.companyId, warehouseId]
      );
      if (!whRes.rows.length) {
        throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Almacén #${warehouseId} no encontrado.`);
      }
      const wh = whRes.rows[0];
      const sysCode = `${String(wh.warehouse_code)}-SYSTEM-BIN`;
      let sysBinRes = await client.query(
        `SELECT * FROM inv_bin_locations WHERE company_id = $1 AND bin_code = $2 LIMIT 1`,
        [ctx.companyId, sysCode]
      );
      if (!sysBinRes.rows.length) {
        sysBinRes = await client.query(
          `INSERT INTO inv_bin_locations (company_id, warehouse_id, bin_code, sublevel1_code, is_system_bin)
           VALUES ($1, $2, $3, 'SYSTEM', TRUE) RETURNING *`,
          [ctx.companyId, warehouseId, sysCode]
        );
      }
      const sysBinId = Number(sysBinRes.rows[0].bin_id);

      const stkRes = await client.query(
        `SELECT item_id, in_stock_qty FROM inv_item_warehouse_stock
         WHERE company_id = $1 AND warehouse_id = $2 AND in_stock_qty > 0`,
        [ctx.companyId, warehouseId]
      );
      let migrated = ErpDecimal.zero(4);
      for (const s of stkRes.rows) {
        const itemId = Number(s.item_id);
        const totalInWhse = ErpDecimal.from(String(s.in_stock_qty), 4);
        const curBinSumRes = await client.query(
          `SELECT COALESCE(SUM(on_hand_qty), 0)::NUMERIC AS cur FROM inv_bin_stock
           WHERE company_id = $1 AND warehouse_id = $2 AND item_id = $3`,
          [ctx.companyId, warehouseId, itemId]
        );
        const alreadyInBins = ErpDecimal.from(String(curBinSumRes.rows[0].cur), 4);
        const diff = totalInWhse.sub(alreadyInBins);
        if (diff.gt(ErpDecimal.zero(4))) {
          await client.query(
            `INSERT INTO inv_bin_stock (company_id, item_id, warehouse_id, bin_id, on_hand_qty)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (company_id, item_id, warehouse_id, bin_id)
             DO UPDATE SET on_hand_qty = inv_bin_stock.on_hand_qty + EXCLUDED.on_hand_qty, last_receipt_at = NOW()`,
            [ctx.companyId, itemId, warehouseId, sysBinId, diff.toFixed(6)]
          );
          migrated = migrated.add(diff);
        }
        await client.query(
          `UPDATE inv_batch_stock SET bin_id = $4
           WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 AND bin_id = 0`,
          [ctx.companyId, itemId, warehouseId, sysBinId]
        );
      }

      const updWh = await client.query(
        `UPDATE inv_warehouses
         SET enable_bin_locations = TRUE, default_bin_id = COALESCE(default_bin_id, $3), updated_at = NOW(), version = version + 1
         WHERE company_id = $1 AND warehouse_id = $2
         RETURNING *`,
        [ctx.companyId, warehouseId, sysBinId]
      );
      return {
        warehouse: this.mapWarehouse(updWh.rows[0]),
        systemBin: this.mapBin(sysBinRes.rows[0]),
        migratedQty: migrated.toFixed(4),
      };
    });
  }

  async createOrGenerateBins(
    ctx: Mod02Context,
    warehouseId: number,
    input: {
      singleBin?: {
        sublevel1Code: string;
        sublevel2Code?: string | null;
        sublevel3Code?: string | null;
        sublevel4Code?: string | null;
        maxLevelQty?: number | string | null;
        itemRestriction?: string;
        restrictedItemId?: number | null;
        restrictedGroupId?: number | null;
        uomRestriction?: string;
        restrictedUomId?: number | null;
        transactionRestriction?: string;
      };
      bulk?: {
        sublevel1List: string[];
        sublevel2List?: string[];
        sublevel3List?: string[];
        sublevel4List?: string[];
        maxLevelQty?: number | string | null;
      };
    }
  ): Promise<InvBinLocationDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const whRes = await client.query(
        `SELECT * FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2`,
        [ctx.companyId, warehouseId]
      );
      if (!whRes.rows.length) {
        throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Almacén #${warehouseId} no encontrado.`);
      }
      const wh = whRes.rows[0];
      const sep = String(wh.bin_separator || '-');
      const created: InvBinLocationDto[] = [];

      if (input.singleBin) {
        const s = input.singleBin;
        const parts = [String(wh.warehouse_code), s.sublevel1Code, s.sublevel2Code, s.sublevel3Code, s.sublevel4Code].filter(Boolean);
        const binCode = parts.join(sep);
        const res = await client.query(
          `INSERT INTO inv_bin_locations (
             company_id, warehouse_id, bin_code, sublevel1_code, sublevel2_code, sublevel3_code, sublevel4_code,
             max_level_qty, item_restriction, restricted_item_id, restricted_group_id,
             uom_restriction, restricted_uom_id, transaction_restriction
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           ON CONFLICT (company_id, bin_code) DO UPDATE
             SET max_level_qty = EXCLUDED.max_level_qty,
                 item_restriction = EXCLUDED.item_restriction,
                 restricted_item_id = EXCLUDED.restricted_item_id,
                 transaction_restriction = EXCLUDED.transaction_restriction
           RETURNING *`,
          [
            ctx.companyId,
            warehouseId,
            binCode,
            s.sublevel1Code,
            s.sublevel2Code ?? null,
            s.sublevel3Code ?? null,
            s.sublevel4Code ?? null,
            s.maxLevelQty ?? null,
            s.itemRestriction ?? 'NONE',
            s.restrictedItemId ?? null,
            s.restrictedGroupId ?? null,
            s.uomRestriction ?? 'NONE',
            s.restrictedUomId ?? null,
            s.transactionRestriction ?? 'NONE',
          ]
        );
        created.push(this.mapBin(res.rows[0]));
      }

      if (input.bulk) {
        const l1 = input.bulk.sublevel1List;
        const l2 = input.bulk.sublevel2List?.length ? input.bulk.sublevel2List : [''];
        const l3 = input.bulk.sublevel3List?.length ? input.bulk.sublevel3List : [''];
        const l4 = input.bulk.sublevel4List?.length ? input.bulk.sublevel4List : [''];
        for (const a of l1) {
          for (const b of l2) {
            for (const c of l3) {
              for (const d of l4) {
                const parts = [String(wh.warehouse_code), a, b || null, c || null, d || null].filter(Boolean);
                const binCode = parts.join(sep);
                const ins = await client.query(
                  `INSERT INTO inv_bin_locations (
                     company_id, warehouse_id, bin_code, sublevel1_code, sublevel2_code, sublevel3_code, sublevel4_code, max_level_qty
                   ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                   ON CONFLICT (company_id, bin_code) DO NOTHING
                   RETURNING *`,
                  [ctx.companyId, warehouseId, binCode, a, b || null, c || null, d || null, input.bulk.maxLevelQty ?? null]
                );
                if (ins.rows.length) created.push(this.mapBin(ins.rows[0]));
              }
            }
          }
        }
      }

      return created;
    });
  }

  private async validateBinForMoveInTx(
    client: PoolClient,
    companyId: number,
    warehouseId: number,
    binId: number,
    itemId: number,
    uomId: number,
    direction: 'IN' | 'OUT',
    qty: ErpDecimal,
    isCounting = false
  ): Promise<void> {
    const bRes = await client.query(
      `SELECT * FROM inv_bin_locations WHERE company_id = $1 AND warehouse_id = $2 AND bin_id = $3 FOR UPDATE`,
      [companyId, warehouseId, binId]
    );
    if (!bRes.rows.length) {
      throw new Mod09ApiError(404, 'INV_BIN_NOT_FOUND', `Ubicación #${binId} no pertenece al almacén #${warehouseId}.`);
    }
    const bin = bRes.rows[0];
    if (Boolean(bin.is_inactive)) {
      throw new Mod09ApiError(422, 'INV_BIN_INACTIVE', `La ubicación '${bin.bin_code}' está inactiva.`);
    }
    const txRest = String(bin.transaction_restriction);
    if (txRest === 'ALL_TRANSACTIONS') {
      throw new Mod09ApiError(422, 'INV_BIN_RESTRICTED', `Ubicación '${bin.bin_code}' bloqueada para transacciones.`);
    }
    if (txRest === 'INBOUND_ONLY' && direction === 'OUT') {
      throw new Mod09ApiError(422, 'INV_BIN_RESTRICTED', `Ubicación '${bin.bin_code}' restringida a solo entradas.`);
    }
    if (txRest === 'OUTBOUND_ONLY' && direction === 'IN') {
      throw new Mod09ApiError(422, 'INV_BIN_RESTRICTED', `Ubicación '${bin.bin_code}' restringida a solo salidas.`);
    }
    if (txRest === 'ALL_EXCEPT_COUNTING' && !isCounting) {
      throw new Mod09ApiError(422, 'INV_BIN_RESTRICTED', `Ubicación '${bin.bin_code}' solo admite conteos.`);
    }

    if (direction === 'IN') {
      const itemRest = String(bin.item_restriction);
      if (itemRest === 'SPECIFIC_ITEM' && Number(bin.restricted_item_id) !== itemId) {
        throw new Mod09ApiError(422, 'INV_BIN_ITEM_RESTRICTION', `Ubicación '${bin.bin_code}' solo admite el artículo #${bin.restricted_item_id}.`);
      }
      if (itemRest === 'SINGLE_ITEM_ONLY') {
        const otherRes = await client.query(
          `SELECT item_id FROM inv_bin_stock
           WHERE company_id = $1 AND warehouse_id = $2 AND bin_id = $3 AND on_hand_qty > 0 AND item_id <> $4 LIMIT 1`,
          [companyId, warehouseId, binId, itemId]
        );
        if (otherRes.rows.length) {
          throw new Mod09ApiError(
            422,
            'INV_BIN_SINGLE_ITEM_VIOLATION',
            `Ubicación '${bin.bin_code}' tiene restricción SINGLE_ITEM_ONLY y ya contiene otro artículo (#${otherRes.rows[0].item_id}).`
          );
        }
      }
      if (itemRest === 'SPECIFIC_ITEM_GROUP') {
        const itGrp = await client.query(`SELECT item_group_id FROM inv_items WHERE company_id = $1 AND item_id = $2`, [companyId, itemId]);
        if (Number(itGrp.rows[0]?.item_group_id) !== Number(bin.restricted_group_id)) {
          throw new Mod09ApiError(422, 'INV_BIN_GROUP_RESTRICTION', `Ubicación '${bin.bin_code}' restringida a otro grupo de artículos.`);
        }
      }
      if (String(bin.uom_restriction) === 'SPECIFIC_UOM' && Number(bin.restricted_uom_id) !== uomId) {
        throw new Mod09ApiError(422, 'INV_BIN_UOM_RESTRICTION', `Ubicación '${bin.bin_code}' restringida a otra UoM.`);
      }
      if (bin.max_level_qty !== null) {
        const capRes = await client.query(
          `SELECT COALESCE(SUM(on_hand_qty), 0)::NUMERIC AS cur FROM inv_bin_stock
           WHERE company_id = $1 AND warehouse_id = $2 AND bin_id = $3`,
          [companyId, warehouseId, binId]
        );
        const currentQty = ErpDecimal.from(String(capRes.rows[0].cur), 6);
        const maxQty = ErpDecimal.from(String(bin.max_level_qty), 6);
        if (currentQty.add(qty).gt(maxQty)) {
          throw new Mod09ApiError(
            422,
            'INV_BIN_MAX_CAPACITY_EXCEEDED',
            `Capacidad máxima (${maxQty.toFixed(2)}) de ubicación '${bin.bin_code}' excedida (actual ${currentQty.toFixed(2)} + ${qty.toFixed(2)}).`
          );
        }
      }
    }
  }

  private async autoAllocateOutboundBinsInTx(
    client: PoolClient,
    companyId: number,
    warehouseId: number,
    itemId: number,
    invQtyNeeded: ErpDecimal,
    strategy: string
  ): Promise<Array<{ binId: number; qty: ErpDecimal }>> {
    const orderClause =
      strategy === 'FIFO_BIN'
        ? 'bs.first_receipt_at ASC, b.bin_code ASC'
        : strategy === 'LIFO_BIN'
          ? 'bs.last_receipt_at DESC, b.bin_code ASC'
          : strategy === 'ASCENDING_QTY'
            ? 'bs.on_hand_qty ASC, b.bin_code ASC'
            : strategy === 'DESCENDING_QTY'
              ? 'bs.on_hand_qty DESC, b.bin_code ASC'
              : strategy === 'BIN_CODE_DESC'
                ? 'b.bin_code DESC'
                : 'b.bin_code ASC';

    const candRes = await client.query(
      `SELECT bs.bin_id, bs.on_hand_qty
       FROM inv_bin_stock bs
       JOIN inv_bin_locations b ON b.bin_id = bs.bin_id
       WHERE bs.company_id = $1 AND bs.warehouse_id = $2 AND bs.item_id = $3
         AND bs.on_hand_qty > 0
         AND b.is_inactive = FALSE AND b.exclude_from_auto_alloc = FALSE AND b.is_receiving_bin = FALSE
         AND b.transaction_restriction NOT IN ('ALL_TRANSACTIONS', 'INBOUND_ONLY', 'ALL_EXCEPT_COUNTING')
       ORDER BY ${orderClause}
       FOR UPDATE OF bs`,
      [companyId, warehouseId, itemId]
    );

    let remaining = invQtyNeeded;
    const out: Array<{ binId: number; qty: ErpDecimal }> = [];
    for (const c of candRes.rows) {
      if (!remaining.gt(ErpDecimal.zero(6))) break;
      const avail = ErpDecimal.from(String(c.on_hand_qty), 6);
      const take = remaining.gte(avail) ? avail : remaining;
      out.push({ binId: Number(c.bin_id), qty: take });
      remaining = remaining.sub(take);
    }
    if (remaining.gt(ErpDecimal.zero(6))) {
      throw new Mod09ApiError(
        422,
        'INV_INSUFFICIENT_BIN_STOCK',
        `Stock disponible en ubicaciones habilitadas insuficiente (faltan ${remaining.toFixed(4)} unidades).`
      );
    }
    return out;
  }

  // --------------------------------------------------------------------------
  // Batches (10000044), Serials (10000045) & Recall Traceability
  // --------------------------------------------------------------------------
  async updateBatchStatus(
    ctx: Mod02Context,
    batchId: number,
    status: 'RELEASED' | 'NOT_ACCESSIBLE' | 'LOCKED'
  ): Promise<InvBatchDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `UPDATE inv_batches SET status = $3, version = version + 1
         WHERE company_id = $1 AND batch_id = $2 RETURNING *`,
        [ctx.companyId, batchId, status]
      );
      if (!res.rows.length) {
        throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Lote #${batchId} no encontrado.`);
      }
      const r = res.rows[0];
      return {
        batchId: Number(r.batch_id),
        itemId: Number(r.item_id),
        batchNumber: String(r.batch_number),
        status: String(r.status) as InvBatchDto['status'],
        admissionDate: isoDate(r.admission_date),
        expirationDate: r.expiration_date ? isoDate(r.expiration_date) : null,
        unitCostLc: String(r.unit_cost_lc),
        openValueLc: String(r.open_value_lc),
        onHandQty: '0',
      };
    });
  }

  async traceBatchOrSerial(
    ctx: Mod02Context,
    trackingType: 'BATCH' | 'SERIAL',
    codeOrId: string
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (trackingType === 'BATCH') {
        const bRes = await client.query(
          `SELECT b.*, i.item_code, i.item_name
           FROM inv_batches b JOIN inv_items i ON i.item_id = b.item_id
           WHERE b.company_id = $1 AND (b.batch_number = $2 OR b.batch_id::TEXT = $2)
           LIMIT 1`,
          [ctx.companyId, codeOrId]
        );
        if (!bRes.rows.length) {
          throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Lote '${codeOrId}' no encontrado.`);
        }
        const batch = bRes.rows[0];
        const logRes = await client.query(
          `SELECT l.*, w.warehouse_code, w.name AS warehouse_name
           FROM inv_batch_serial_log l
           JOIN inv_warehouses w ON w.warehouse_id = l.warehouse_id
           WHERE l.company_id = $1 AND l.batch_id = $2
           ORDER BY l.posting_date ASC, l.log_id ASC`,
          [ctx.companyId, Number(batch.batch_id)]
        );
        const stkRes = await client.query(
          `SELECT bs.*, w.warehouse_code FROM inv_batch_stock bs
           JOIN inv_warehouses w ON w.warehouse_id = bs.warehouse_id
           WHERE bs.company_id = $1 AND bs.batch_id = $2 AND bs.on_hand_qty > 0`,
          [ctx.companyId, Number(batch.batch_id)]
        );
        return {
          trackingType: 'BATCH',
          batch: {
            batchId: Number(batch.batch_id),
            batchNumber: String(batch.batch_number),
            itemId: Number(batch.item_id),
            itemCode: String(batch.item_code),
            itemName: String(batch.item_name),
            status: String(batch.status),
            expirationDate: batch.expiration_date ? isoDate(batch.expiration_date) : null,
          },
          currentStock: stkRes.rows,
          traceLog: logRes.rows.map((l) => ({
            logId: Number(l.log_id),
            postingDate: isoDate(l.posting_date),
            objType: Number(l.obj_type),
            docEntry: Number(l.doc_entry),
            docNum: Number(l.doc_num),
            warehouseCode: String(l.warehouse_code),
            direction: String(l.direction),
            quantity: String(l.quantity),
            bpId: l.bp_id !== null ? Number(l.bp_id) : null,
            bpName: l.bp_name ? String(l.bp_name) : null,
          })),
        };
      }

      const sRes = await client.query(
        `SELECT s.*, i.item_code, i.item_name
         FROM inv_serials s JOIN inv_items i ON i.item_id = s.item_id
         WHERE s.company_id = $1 AND (s.serial_number = $2 OR s.serial_id::TEXT = $2)
         LIMIT 1`,
        [ctx.companyId, codeOrId]
      );
      if (!sRes.rows.length) {
        throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Serie '${codeOrId}' no encontrada.`);
      }
      const ser = sRes.rows[0];
      const logRes = await client.query(
        `SELECT l.*, w.warehouse_code FROM inv_batch_serial_log l
         JOIN inv_warehouses w ON w.warehouse_id = l.warehouse_id
         WHERE l.company_id = $1 AND l.serial_id = $2
         ORDER BY l.posting_date ASC, l.log_id ASC`,
        [ctx.companyId, Number(ser.serial_id)]
      );
      return {
        trackingType: 'SERIAL',
        serial: ser,
        traceLog: logRes.rows,
      };
    });
  }

  // --------------------------------------------------------------------------
  // Double-Entry Inventory Engine (Locations + Conservation Moves)
  // --------------------------------------------------------------------------
  private mapLocationRow(r: Record<string, unknown>): InvLocationDto {
    return {
      locationId: Number(r.location_id),
      locationCode: String(r.location_code),
      name: String(r.name),
      usageType: String(r.usage_type) as InvLocationUsageType,
      warehouseId: r.warehouse_id !== null && r.warehouse_id !== undefined ? Number(r.warehouse_id) : null,
      isScrapLocation: Boolean(r.is_scrap_location),
      isActive: Boolean(r.is_active),
    };
  }

  private mapStockMoveRow(r: Record<string, unknown>): InvStockMoveDto {
    return {
      moveId: Number(r.move_id),
      postingDate: isoDate(r.posting_date),
      moveType: String(r.move_type) as InvStockMoveType,
      reasonCode: r.reason_code ? String(r.reason_code) : null,
      objType: Number(r.obj_type),
      docEntry: Number(r.doc_entry),
      docNum: Number(r.doc_num),
      docRef: r.doc_ref ? String(r.doc_ref) : null,
      lineNum: Number(r.line_num ?? 1),
      itemId: Number(r.item_id),
      itemCode: String(r.item_code),
      ...(r.item_name ? { itemName: String(r.item_name) } : {}),
      sourceLocationId: Number(r.source_location_id),
      sourceLocationCode: String(r.src_code ?? ''),
      sourceLocationName: String(r.src_name ?? ''),
      sourceUsageType: String(r.src_usage ?? 'INTERNAL') as InvLocationUsageType,
      destLocationId: Number(r.dest_location_id),
      destLocationCode: String(r.dst_code ?? ''),
      destLocationName: String(r.dst_name ?? ''),
      destUsageType: String(r.dst_usage ?? 'INTERNAL') as InvLocationUsageType,
      quantity: String(r.quantity),
      unitCostLc: String(r.unit_cost_lc ?? '0'),
      totalValueLc: String(r.total_value_lc ?? '0'),
      batchNumber: r.batch_number ? String(r.batch_number) : null,
      serialNumber: r.serial_number ? String(r.serial_number) : null,
      journalEntryId: r.journal_entry_id !== null && r.journal_entry_id !== undefined ? Number(r.journal_entry_id) : null,
      remarks: r.remarks ? String(r.remarks) : null,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at ?? ''),
    };
  }

  private async ensureDefaultLocationsInTx(
    client: PoolClient,
    ctx: Mod02Context
  ): Promise<Map<string, number>> {
    const virtuals: Array<{ code: string; name: string; usage: InvLocationUsageType; scrap: boolean }> = [
      { code: 'VIRTUAL/SUPPLIER', name: 'Proveedores', usage: 'SUPPLIER', scrap: false },
      { code: 'VIRTUAL/CUSTOMER', name: 'Clientes', usage: 'CUSTOMER', scrap: false },
      { code: 'VIRTUAL/LOSS', name: 'Ajustes y Mermas', usage: 'INVENTORY_LOSS', scrap: true },
      { code: 'VIRTUAL/PRODUCTION', name: 'Producción', usage: 'PRODUCTION', scrap: false },
      { code: 'VIRTUAL/TRANSIT', name: 'Tránsito entre Depósitos', usage: 'TRANSIT', scrap: false },
    ];
    const map = new Map<string, number>();
    for (const v of virtuals) {
      const r = await client.query(
        `INSERT INTO inv_locations (company_id, location_code, name, usage_type, is_scrap_location)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (company_id, location_code) DO UPDATE SET name = inv_locations.name
         RETURNING location_id, location_code`,
        [ctx.companyId, v.code, v.name, v.usage, v.scrap]
      );
      map.set(String(r.rows[0].location_code), Number(r.rows[0].location_id));
    }

    const whs = await client.query(
      `SELECT warehouse_id, warehouse_code, name FROM inv_warehouses WHERE company_id = $1`,
      [ctx.companyId]
    );
    for (const w of whs.rows) {
      const locCode = `WH/${String(w.warehouse_code)}`;
      const r = await client.query(
        `INSERT INTO inv_locations (company_id, location_code, name, usage_type, warehouse_id, is_scrap_location)
         VALUES ($1, $2, $3, 'INTERNAL', $4, FALSE)
         ON CONFLICT (company_id, location_code) DO UPDATE
           SET name = EXCLUDED.name, warehouse_id = EXCLUDED.warehouse_id
         RETURNING location_id, location_code`,
        [ctx.companyId, locCode, String(w.name), Number(w.warehouse_id)]
      );
      map.set(String(r.rows[0].location_code), Number(r.rows[0].location_id));
    }
    return map;
  }

  private async recordDoubleEntryMoveInTx(
    client: PoolClient,
    ctx: Mod02Context,
    params: {
      postingDate: string;
      moveType: InvStockMoveType;
      reasonCode?: string | null;
      objType: number;
      docEntry: number;
      docNum: number;
      docRef?: string | null;
      lineNum: number;
      itemId: number;
      itemCode: string;
      sourceCode: string;
      destCode: string;
      quantity: ErpDecimal;
      uomId?: number | null;
      unitCostLc: ErpDecimal;
      totalValueLc: ErpDecimal;
      batchNumber?: string | null;
      serialNumber?: string | null;
      journalEntryId?: number | null;
      remarks?: string | null;
    }
  ): Promise<void> {
    if (params.quantity.lte(ErpDecimal.zero(6))) return;
    const locMap = await this.ensureDefaultLocationsInTx(client, ctx);
    const srcId = locMap.get(params.sourceCode);
    const dstId = locMap.get(params.destCode);
    if (!srcId || !dstId || srcId === dstId) return;

    await client.query(
      `INSERT INTO inv_stock_moves (
         company_id, posting_date, move_type, reason_code, obj_type, doc_entry, doc_num, doc_ref, line_num,
         item_id, item_code, source_location_id, dest_location_id, quantity, uom_id,
         unit_cost_lc, total_value_lc, batch_number, serial_number, journal_entry_id, remarks, created_by
       ) VALUES ($1, $2::DATE, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)`,
      [
        ctx.companyId,
        params.postingDate,
        params.moveType,
        params.reasonCode ?? null,
        params.objType,
        params.docEntry,
        params.docNum,
        params.docRef ?? null,
        params.lineNum,
        params.itemId,
        params.itemCode,
        srcId,
        dstId,
        params.quantity.toFixed(6),
        params.uomId ?? null,
        params.unitCostLc.toFixed(4),
        params.totalValueLc.toFixed(4),
        params.batchNumber ?? null,
        params.serialNumber ?? null,
        params.journalEntryId ?? null,
        params.remarks ?? null,
        ctx.userId,
      ]
    );
  }

  // --------------------------------------------------------------------------
  // Core Stock Movement Engine (Stock + Bins + Batches/Serials + FIFO + Audit)
  // --------------------------------------------------------------------------
  async applyStockInInTx(
    client: PoolClient,
    ctx: Mod02Context,
    params: {
      objType: number;
      docEntry: number;
      docNum: number;
      lineNum: number;
      postingDate: string;
      itemId: number;
      warehouseId: number;
      uomId: number;
      invQty: ErpDecimal;
      unitCostLc: ErpDecimal;
      preserveFifoPostingDate?: string | null;
      jeId?: number | null;
      bpId?: number | null;
      bpName?: string | null;
      allocations?: InvAllocationInput[];
      isCounting?: boolean;
    }
  ): Promise<{ totalValueLc: ErpDecimal; glInventoryAcctCode: string }> {
    const itRes = await client.query(
      `SELECT * FROM inv_items WHERE company_id = $1 AND item_id = $2 FOR UPDATE`,
      [ctx.companyId, params.itemId]
    );
    const item = itRes.rows[0];
    const whRes = await client.query(
      `SELECT * FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2 FOR UPDATE`,
      [ctx.companyId, params.warehouseId]
    );
    const wh = whRes.rows[0];
    const glAcctCode = String(wh.gl_inventory_acct_code ?? '1.1.04.001');

    // Lock / init inv_item_warehouse_stock
    await client.query(
      `INSERT INTO inv_item_warehouse_stock (company_id, item_id, warehouse_id, in_stock_qty, avg_unit_cost_lc, stock_value_lc)
       VALUES ($1, $2, $3, 0, 0, 0) ON CONFLICT (company_id, item_id, warehouse_id) DO NOTHING`,
      [ctx.companyId, params.itemId, params.warehouseId]
    );
    const stkRes = await client.query(
      `SELECT * FROM inv_item_warehouse_stock WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 FOR UPDATE`,
      [ctx.companyId, params.itemId, params.warehouseId]
    );
    const stk = stkRes.rows[0];
    const oldQty = ErpDecimal.from(String(stk.in_stock_qty), 6);
    const oldVal = ErpDecimal.from(String(stk.stock_value_lc), 4);
    const inVal = params.invQty.mul(params.unitCostLc, 4, 'HALF_UP');
    const newQty = oldQty.add(params.invQty);
    const newVal = oldVal.add(inVal);
    const newAvg = newQty.gt(ErpDecimal.zero(6)) ? newVal.div(newQty, 4, 'HALF_UP') : params.unitCostLc;

    await client.query(
      `UPDATE inv_item_warehouse_stock
       SET in_stock_qty = $4, avg_unit_cost_lc = $5, stock_value_lc = $6
       WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
      [ctx.companyId, params.itemId, params.warehouseId, newQty.toFixed(6), newAvg.toFixed(4), newVal.toFixed(4)]
    );

    // Always create FIFO layer on inflow (supports FIFO valuation & simulation)
    await client.query(
      `INSERT INTO inv_fifo_layers (
         company_id, item_id, warehouse_id, orig_doc_obj_type, orig_doc_entry, orig_line_num,
         posting_date, orig_qty, open_qty, unit_cost_lc, open_value_lc, is_closed
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::DATE, $8, $9, $10, $11, FALSE)`,
      [
        ctx.companyId,
        params.itemId,
        params.warehouseId,
        params.objType,
        params.docEntry,
        params.lineNum,
        params.preserveFifoPostingDate ?? params.postingDate,
        params.invQty.toFixed(6),
        params.invQty.toFixed(6),
        params.unitCostLc.toFixed(4),
        inVal.toFixed(4),
      ]
    );

    // Bin & Batch/Serial allocations
    const allocs = params.allocations?.length
      ? params.allocations
      : [{ binId: wh.default_bin_id !== null ? Number(wh.default_bin_id) : null, quantity: params.invQty.toFixed(6) }];

    const binsEnabled = Boolean(wh.enable_bin_locations);
    let allocatedToBins = ErpDecimal.zero(6);

    for (const a of allocs) {
      const aQty = ErpDecimal.from(a.quantity, 6);
      let targetBinId = a.binId ?? (wh.default_bin_id !== null ? Number(wh.default_bin_id) : null);
      if (binsEnabled) {
        if (!targetBinId) {
          const defBin = await client.query(
            `SELECT bin_id FROM inv_bin_locations WHERE company_id = $1 AND warehouse_id = $2 AND is_inactive = FALSE ORDER BY is_system_bin DESC, bin_id ASC LIMIT 1`,
            [ctx.companyId, params.warehouseId]
          );
          if (!defBin.rows.length) {
            throw new Mod09ApiError(422, 'INV_BIN_REQUIRED', `El almacén '${wh.warehouse_code}' exige ubicación obligatoria.`);
          }
          targetBinId = Number(defBin.rows[0].bin_id);
        }
        await this.validateBinForMoveInTx(
          client,
          ctx.companyId,
          params.warehouseId,
          targetBinId,
          params.itemId,
          params.uomId,
          'IN',
          aQty,
          Boolean(params.isCounting)
        );
        await client.query(
          `INSERT INTO inv_bin_stock (company_id, item_id, warehouse_id, bin_id, on_hand_qty)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (company_id, item_id, warehouse_id, bin_id)
           DO UPDATE SET on_hand_qty = inv_bin_stock.on_hand_qty + EXCLUDED.on_hand_qty, last_receipt_at = NOW()`,
          [ctx.companyId, params.itemId, params.warehouseId, targetBinId, aQty.toFixed(6)]
        );
        allocatedToBins = allocatedToBins.add(aQty);
      }

      // Batch handling
      if (String(item.tracking_method) === 'BATCH' || a.batchNumber || a.batchId) {
        let batchId = a.batchId ?? null;
        if (!batchId && a.batchNumber) {
          const bRes = await client.query(
            `INSERT INTO inv_batches (
               company_id, item_id, batch_number, status, admission_date, expiration_date, unit_cost_lc, open_value_lc
             ) VALUES ($1, $2, $3, 'RELEASED', $4::DATE, $5::DATE, $6, $7)
             ON CONFLICT (company_id, item_id, batch_number) DO UPDATE
               SET expiration_date = COALESCE(EXCLUDED.expiration_date, inv_batches.expiration_date),
                   open_value_lc = inv_batches.open_value_lc + EXCLUDED.open_value_lc
             RETURNING batch_id`,
            [
              ctx.companyId,
              params.itemId,
              a.batchNumber.trim(),
              params.postingDate,
              a.expirationDate ?? null,
              params.unitCostLc.toFixed(4),
              aQty.mul(params.unitCostLc, 4, 'HALF_UP').toFixed(4),
            ]
          );
          batchId = Number(bRes.rows[0].batch_id);
        } else if (!batchId && String(item.tracking_method) === 'BATCH') {
          throw new Mod09ApiError(422, 'INV_BATCH_REQUIRED', `Artículo '${item.item_code}' exige número de lote.`);
        }
        if (batchId) {
          const binKey = binsEnabled && targetBinId ? targetBinId : 0;
          await client.query(
            `INSERT INTO inv_batch_stock (company_id, batch_id, item_id, warehouse_id, bin_id, on_hand_qty)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (company_id, batch_id, warehouse_id, bin_id)
             DO UPDATE SET on_hand_qty = inv_batch_stock.on_hand_qty + EXCLUDED.on_hand_qty`,
            [ctx.companyId, batchId, params.itemId, params.warehouseId, binKey, aQty.toFixed(6)]
          );
          await client.query(
            `INSERT INTO inv_batch_serial_log (
               company_id, posting_date, obj_type, doc_entry, doc_num, line_num,
               item_id, warehouse_id, bin_id, bp_id, bp_name, tracking_type, batch_id, direction, quantity
             ) VALUES ($1, $2::DATE, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'BATCH', $12, 'IN', $13)`,
            [
              ctx.companyId,
              params.postingDate,
              params.objType,
              params.docEntry,
              params.docNum,
              params.lineNum,
              params.itemId,
              params.warehouseId,
              binKey || null,
              params.bpId ?? null,
              params.bpName ?? null,
              batchId,
              aQty.toFixed(6),
            ]
          );
        }
      }

      // Serial handling
      if (String(item.tracking_method) === 'SERIAL' && a.serialNumbers?.length) {
        for (const sn of a.serialNumbers) {
          const sRes = await client.query(
            `INSERT INTO inv_serials (
               company_id, item_id, serial_number, status, current_warehouse_id, current_bin_id,
               admission_date, unit_cost_lc
             ) VALUES ($1, $2, $3, 'AVAILABLE', $4, $5, $6::DATE, $7)
             ON CONFLICT (company_id, item_id, serial_number) DO UPDATE
               SET status = 'AVAILABLE', current_warehouse_id = $4, current_bin_id = $5
             RETURNING serial_id`,
            [ctx.companyId, params.itemId, sn.trim(), params.warehouseId, targetBinId ?? null, params.postingDate, params.unitCostLc.toFixed(4)]
          );
          await client.query(
            `INSERT INTO inv_batch_serial_log (
               company_id, posting_date, obj_type, doc_entry, doc_num, line_num,
               item_id, warehouse_id, bin_id, bp_id, bp_name, tracking_type, serial_id, direction, quantity
             ) VALUES ($1, $2::DATE, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'SERIAL', $12, 'IN', 1)`,
            [
              ctx.companyId,
              params.postingDate,
              params.objType,
              params.docEntry,
              params.docNum,
              params.lineNum,
              params.itemId,
              params.warehouseId,
              targetBinId ?? null,
              params.bpId ?? null,
              params.bpName ?? null,
              Number(sRes.rows[0].serial_id),
            ]
          );
        }
      }
    }

    await client.query(
      `INSERT INTO inv_audit_log (
         company_id, posting_date, obj_type, doc_entry, doc_num, line_num,
         item_id, item_code, warehouse_id, warehouse_code,
         in_qty, out_qty, unit_cost_lc, trans_value_lc, qty_after, value_after_lc, je_id, gl_account_code
       ) VALUES ($1, $2::DATE, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0, $12, $13, $14, $15, $16, $17)`,
      [
        ctx.companyId,
        params.postingDate,
        params.objType,
        params.docEntry,
        params.docNum,
        params.lineNum,
        params.itemId,
        String(item.item_code),
        params.warehouseId,
        String(wh.warehouse_code),
        params.invQty.toFixed(6),
        params.unitCostLc.toFixed(4),
        inVal.toFixed(4),
        newQty.toFixed(6),
        newVal.toFixed(4),
        params.jeId ?? null,
        glAcctCode,
      ]
    );

    if (![59, 60, 67, 10000071].includes(params.objType)) {
      const srcCode = params.objType === 202 ? 'VIRTUAL/PRODUCTION' : 'VIRTUAL/SUPPLIER';
      await this.recordDoubleEntryMoveInTx(client, ctx, {
        postingDate: params.postingDate,
        moveType: 'RECEIPT',
        objType: params.objType,
        docEntry: params.docEntry,
        docNum: params.docNum,
        lineNum: params.lineNum,
        itemId: params.itemId,
        itemCode: String(item.item_code),
        sourceCode: srcCode,
        destCode: `WH/${String(wh.warehouse_code)}`,
        quantity: params.invQty,
        uomId: params.uomId,
        unitCostLc: params.unitCostLc,
        totalValueLc: inVal,
        batchNumber: params.allocations?.[0]?.batchNumber ?? null,
        serialNumber: params.allocations?.[0]?.serialNumbers?.join(', ') ?? null,
        journalEntryId: params.jeId ?? null,
      });
    }

    return { totalValueLc: inVal, glInventoryAcctCode: glAcctCode };
  }

  async applyStockOutInTx(
    client: PoolClient,
    ctx: Mod02Context,
    params: {
      objType: number;
      docEntry: number;
      docNum: number;
      lineNum: number;
      postingDate: string;
      itemId: number;
      warehouseId: number;
      uomId: number;
      invQty: ErpDecimal;
      jeId?: number | null;
      bpId?: number | null;
      bpName?: string | null;
      allocations?: InvAllocationInput[];
      isCounting?: boolean;
    }
  ): Promise<{
    unitCostLc: ErpDecimal;
    totalValueLc: ErpDecimal;
    glInventoryAcctCode: string;
    consumedFifoSlices: Array<{ origPostingDate: string; qty: ErpDecimal; unitCostLc: ErpDecimal }>;
    consumedBatches: Array<{ batchId: number; batchNumber: string; qty: ErpDecimal }>;
  }> {
    const itRes = await client.query(
      `SELECT * FROM inv_items WHERE company_id = $1 AND item_id = $2 FOR UPDATE`,
      [ctx.companyId, params.itemId]
    );
    const item = itRes.rows[0];
    const whRes = await client.query(
      `SELECT * FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2 FOR UPDATE`,
      [ctx.companyId, params.warehouseId]
    );
    const wh = whRes.rows[0];
    const glAcctCode = String(wh.gl_inventory_acct_code ?? '1.1.04.001');

    const stkRes = await client.query(
      `SELECT * FROM inv_item_warehouse_stock WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 FOR UPDATE`,
      [ctx.companyId, params.itemId, params.warehouseId]
    );
    if (!stkRes.rows.length) {
      throw new Mod09ApiError(422, 'INV_INSUFFICIENT_STOCK', `Artículo '${item.item_code}' sin existencia en '${wh.warehouse_code}'.`);
    }
    const stk = stkRes.rows[0];
    const oldQty = ErpDecimal.from(String(stk.in_stock_qty), 6);
    const oldVal = ErpDecimal.from(String(stk.stock_value_lc), 4);
    if (oldQty.lt(params.invQty)) {
      throw new Mod09ApiError(
        422,
        'INV_INSUFFICIENT_STOCK',
        `Stock insuficiente para '${item.item_code}' en '${wh.warehouse_code}' (disponible ${oldQty.toFixed(2)}, requerido ${params.invQty.toFixed(2)}).`
      );
    }

    // Consume FIFO layers regardless (exact cost if FIFO, parallel layer drain otherwise)
    const fifoRes = await client.query(
      `SELECT * FROM inv_fifo_layers
       WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 AND is_closed = FALSE AND open_qty > 0
       ORDER BY posting_date ASC, layer_id ASC FOR UPDATE`,
      [ctx.companyId, params.itemId, params.warehouseId]
    );
    let remFifo = params.invQty;
    let fifoCostTotal = ErpDecimal.zero(4);
    const consumedSlices: Array<{ origPostingDate: string; qty: ErpDecimal; unitCostLc: ErpDecimal }> = [];
    const consumedBatches: Array<{ batchId: number; batchNumber: string; qty: ErpDecimal }> = [];

    for (const fl of fifoRes.rows) {
      if (!remFifo.gt(ErpDecimal.zero(6))) break;
      const openQ = ErpDecimal.from(String(fl.open_qty), 6);
      const takeQ = remFifo.gte(openQ) ? openQ : remFifo;
      const layerCost = ErpDecimal.from(String(fl.unit_cost_lc), 4);
      const takeVal = takeQ.mul(layerCost, 4, 'HALF_UP');
      fifoCostTotal = fifoCostTotal.add(takeVal);
      consumedSlices.push({
        origPostingDate: isoDate(fl.posting_date),
        qty: takeQ,
        unitCostLc: layerCost,
      });

      const nextOpenQ = openQ.sub(takeQ);
      const rawOpenVal = ErpDecimal.from(String(fl.open_value_lc), 4).sub(takeVal);
      const nextOpenVal = rawOpenVal.gt(ErpDecimal.zero(4)) ? rawOpenVal : ErpDecimal.zero(4);
      const isLayerClosed = nextOpenQ.lte(ErpDecimal.zero(6));
      await client.query(
        `UPDATE inv_fifo_layers
         SET open_qty = $3, open_value_lc = $4, is_closed = $5
         WHERE company_id = $1 AND layer_id = $2`,
        [ctx.companyId, Number(fl.layer_id), nextOpenQ.toFixed(6), nextOpenVal.toFixed(4), isLayerClosed]
      );
      remFifo = remFifo.sub(takeQ);
    }

    let totalOutVal: ErpDecimal;
    const valMethod = String(item.valuation_method);
    if (valMethod === 'FIFO' && fifoCostTotal.gt(ErpDecimal.zero(4))) {
      totalOutVal = fifoCostTotal;
    } else if (valMethod === 'STANDARD') {
      totalOutVal = params.invQty.mul(ErpDecimal.from(String(stk.standard_cost_lc), 4), 4, 'HALF_UP');
    } else {
      const avgUnit = ErpDecimal.from(String(stk.avg_unit_cost_lc), 4);
      totalOutVal = params.invQty.mul(avgUnit, 4, 'HALF_UP');
    }
    if (oldQty.sub(params.invQty).isZero()) {
      totalOutVal = oldVal;
    }
    const outUnitCost = params.invQty.gt(ErpDecimal.zero(6))
      ? totalOutVal.div(params.invQty, 4, 'HALF_UP')
      : ErpDecimal.zero(4);

    const newQty = oldQty.sub(params.invQty);
    const newVal = oldVal.sub(totalOutVal).gt(ErpDecimal.zero(4)) ? oldVal.sub(totalOutVal) : ErpDecimal.zero(4);
    const newAvg = newQty.gt(ErpDecimal.zero(6)) ? newVal.div(newQty, 4, 'HALF_UP') : outUnitCost;

    await client.query(
      `UPDATE inv_item_warehouse_stock
       SET in_stock_qty = $4, avg_unit_cost_lc = $5, stock_value_lc = $6
       WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
      [ctx.companyId, params.itemId, params.warehouseId, newQty.toFixed(6), newAvg.toFixed(4), newVal.toFixed(4)]
    );

    // Bins handling
    const binsEnabled = Boolean(wh.enable_bin_locations);
    if (binsEnabled) {
      let binMoves: Array<{ binId: number; qty: ErpDecimal }> = [];
      if (params.allocations?.some((a) => a.binId)) {
        for (const a of params.allocations!) {
          if (!a.binId) continue;
          const q = ErpDecimal.from(a.quantity, 6);
          await this.validateBinForMoveInTx(
            client,
            ctx.companyId,
            params.warehouseId,
            a.binId,
            params.itemId,
            params.uomId,
            'OUT',
            q,
            Boolean(params.isCounting)
          );
          binMoves.push({ binId: a.binId, qty: q });
        }
      } else {
        binMoves = await this.autoAllocateOutboundBinsInTx(
          client,
          ctx.companyId,
          params.warehouseId,
          params.itemId,
          params.invQty,
          String(wh.auto_alloc_on_issue)
        );
      }

      for (const bm of binMoves) {
        const curBinRes = await client.query(
          `SELECT on_hand_qty FROM inv_bin_stock
           WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 AND bin_id = $4 FOR UPDATE`,
          [ctx.companyId, params.itemId, params.warehouseId, bm.binId]
        );
        const curQ = curBinRes.rows.length ? ErpDecimal.from(String(curBinRes.rows[0].on_hand_qty), 6) : ErpDecimal.zero(6);
        if (curQ.lt(bm.qty)) {
          throw new Mod09ApiError(422, 'INV_INSUFFICIENT_BIN_STOCK', `Stock insuficiente en ubicación #${bm.binId}.`);
        }
        await client.query(
          `UPDATE inv_bin_stock SET on_hand_qty = on_hand_qty - $5::NUMERIC
           WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 AND bin_id = $4`,
          [ctx.companyId, params.itemId, params.warehouseId, bm.binId, bm.qty.toFixed(6)]
        );
      }
    }

    // Batch handling with strict Quarantine guard & FEFO auto-allocation
    if (String(item.tracking_method) === 'BATCH') {
      const explicitBatches = (params.allocations ?? []).filter((a) => a.batchId || a.batchNumber);
      if (explicitBatches.length) {
        for (const eb of explicitBatches) {
          const q = ErpDecimal.from(eb.quantity, 6);
          const bRes = eb.batchId
            ? await client.query(`SELECT * FROM inv_batches WHERE company_id = $1 AND batch_id = $2 FOR UPDATE`, [ctx.companyId, eb.batchId])
            : await client.query(
                `SELECT * FROM inv_batches WHERE company_id = $1 AND item_id = $2 AND batch_number = $3 FOR UPDATE`,
                [ctx.companyId, params.itemId, String(eb.batchNumber)]
              );
          if (!bRes.rows.length) {
            throw new Mod09ApiError(404, 'INV_BATCH_NOT_FOUND', `Lote no encontrado para '${item.item_code}'.`);
          }
          const b = bRes.rows[0];
          if (String(b.status) !== 'RELEASED') {
            throw new Mod09ApiError(
              422,
              'INV_BATCH_NOT_RELEASED',
              `Lote '${b.batch_number}' en estado '${b.status}' (cuarentena/bloqueado) y no puede consumirse ni entregarse.`
            );
          }
          const bsRes = await client.query(
            `SELECT bin_id, on_hand_qty FROM inv_batch_stock
             WHERE company_id = $1 AND batch_id = $2 AND warehouse_id = $3 AND on_hand_qty > 0
             ORDER BY on_hand_qty DESC FOR UPDATE`,
            [ctx.companyId, Number(b.batch_id), params.warehouseId]
          );
          let remB = q;
          for (const bs of bsRes.rows) {
            if (!remB.gt(ErpDecimal.zero(6))) break;
            const avail = ErpDecimal.from(String(bs.on_hand_qty), 6);
            const take = remB.gte(avail) ? avail : remB;
            await client.query(
              `UPDATE inv_batch_stock SET on_hand_qty = on_hand_qty - $5::NUMERIC
               WHERE company_id = $1 AND batch_id = $2 AND warehouse_id = $3 AND bin_id = $4`,
              [ctx.companyId, Number(b.batch_id), params.warehouseId, Number(bs.bin_id), take.toFixed(6)]
            );
            remB = remB.sub(take);
          }
          if (remB.gt(ErpDecimal.zero(6))) {
            throw new Mod09ApiError(422, 'INV_INSUFFICIENT_BATCH_STOCK', `Stock insuficiente en lote '${b.batch_number}'.`);
          }
          await client.query(
            `INSERT INTO inv_batch_serial_log (
               company_id, posting_date, obj_type, doc_entry, doc_num, line_num,
               item_id, warehouse_id, bp_id, bp_name, tracking_type, batch_id, direction, quantity
             ) VALUES ($1, $2::DATE, $3, $4, $5, $6, $7, $8, $9, $10, 'BATCH', $11, 'OUT', $12)`,
            [
              ctx.companyId,
              params.postingDate,
              params.objType,
              params.docEntry,
              params.docNum,
              params.lineNum,
              params.itemId,
              params.warehouseId,
              params.bpId ?? null,
              params.bpName ?? null,
              Number(b.batch_id),
              q.toFixed(6),
            ]
          );
          consumedBatches.push({
            batchId: Number(b.batch_id),
            batchNumber: String(b.batch_number),
            qty: q,
          });
        }
      } else {
        // Auto-allocate RELEASED batches via FEFO
        const fefoRes = await client.query(
          `SELECT bs.batch_id, bs.bin_id, bs.on_hand_qty, b.batch_number
           FROM inv_batch_stock bs
           JOIN inv_batches b ON b.batch_id = bs.batch_id
           WHERE bs.company_id = $1 AND bs.item_id = $2 AND bs.warehouse_id = $3
             AND bs.on_hand_qty > 0 AND b.status = 'RELEASED'
           ORDER BY b.expiration_date ASC NULLS LAST, b.admission_date ASC, b.batch_id ASC
           FOR UPDATE OF bs`,
          [ctx.companyId, params.itemId, params.warehouseId]
        );
        let remFefo = params.invQty;
        for (const row of fefoRes.rows) {
          if (!remFefo.gt(ErpDecimal.zero(6))) break;
          const avail = ErpDecimal.from(String(row.on_hand_qty), 6);
          const take = remFefo.gte(avail) ? avail : remFefo;
          await client.query(
            `UPDATE inv_batch_stock SET on_hand_qty = on_hand_qty - $5::NUMERIC
             WHERE company_id = $1 AND batch_id = $2 AND warehouse_id = $3 AND bin_id = $4`,
            [ctx.companyId, Number(row.batch_id), params.warehouseId, Number(row.bin_id), take.toFixed(6)]
          );
          await client.query(
            `INSERT INTO inv_batch_serial_log (
               company_id, posting_date, obj_type, doc_entry, doc_num, line_num,
               item_id, warehouse_id, bp_id, bp_name, tracking_type, batch_id, direction, quantity
             ) VALUES ($1, $2::DATE, $3, $4, $5, $6, $7, $8, $9, $10, 'BATCH', $11, 'OUT', $12)`,
            [
              ctx.companyId,
              params.postingDate,
              params.objType,
              params.docEntry,
              params.docNum,
              params.lineNum,
              params.itemId,
              params.warehouseId,
              params.bpId ?? null,
              params.bpName ?? null,
              Number(row.batch_id),
              take.toFixed(6),
            ]
          );
          consumedBatches.push({
            batchId: Number(row.batch_id),
            batchNumber: String(row.batch_number),
            qty: take,
          });
          remFefo = remFefo.sub(take);
        }
        if (remFefo.gt(ErpDecimal.zero(6))) {
          throw new Mod09ApiError(
            422,
            'INV_BATCH_NOT_RELEASED',
            `Stock liberado (RELEASED) insuficiente para '${item.item_code}'; verifique lotes en cuarentena.`
          );
        }
      }
    }

    // Serial handling
    if (String(item.tracking_method) === 'SERIAL') {
      const serNums = (params.allocations ?? []).flatMap((a) => a.serialNumbers ?? []);
      if (serNums.length) {
        for (const sn of serNums) {
          const sr = await client.query(
            `UPDATE inv_serials SET status = 'UNAVAILABLE', current_warehouse_id = NULL, current_bin_id = NULL
             WHERE company_id = $1 AND item_id = $2 AND serial_number = $3
               AND current_warehouse_id = $4 AND status IN ('AVAILABLE', 'ALLOCATED')
             RETURNING serial_id`,
            [ctx.companyId, params.itemId, sn.trim(), params.warehouseId]
          );
          if (!sr.rows.length) {
            throw new Mod09ApiError(422, 'INV_SERIAL_UNAVAILABLE', `Serie '${sn}' no disponible en inventario.`);
          }
          await client.query(
            `INSERT INTO inv_batch_serial_log (
               company_id, posting_date, obj_type, doc_entry, doc_num, line_num,
               item_id, warehouse_id, bp_id, bp_name, tracking_type, serial_id, direction, quantity
             ) VALUES ($1, $2::DATE, $3, $4, $5, $6, $7, $8, $9, $10, 'SERIAL', $11, 'OUT', 1)`,
            [
              ctx.companyId,
              params.postingDate,
              params.objType,
              params.docEntry,
              params.docNum,
              params.lineNum,
              params.itemId,
              params.warehouseId,
              params.bpId ?? null,
              params.bpName ?? null,
              Number(sr.rows[0].serial_id),
            ]
          );
        }
      }
    }

    await client.query(
      `INSERT INTO inv_audit_log (
         company_id, posting_date, obj_type, doc_entry, doc_num, line_num,
         item_id, item_code, warehouse_id, warehouse_code,
         in_qty, out_qty, unit_cost_lc, trans_value_lc, qty_after, value_after_lc, je_id, gl_account_code
       ) VALUES ($1, $2::DATE, $3, $4, $5, $6, $7, $8, $9, $10, 0, $11, $12, $13, $14, $15, $16, $17)`,
      [
        ctx.companyId,
        params.postingDate,
        params.objType,
        params.docEntry,
        params.docNum,
        params.lineNum,
        params.itemId,
        String(item.item_code),
        params.warehouseId,
        String(wh.warehouse_code),
        params.invQty.toFixed(6),
        outUnitCost.toFixed(4),
        ErpDecimal.zero(4).sub(totalOutVal).toFixed(4),
        newQty.toFixed(6),
        newVal.toFixed(4),
        params.jeId ?? null,
        glAcctCode,
      ]
    );

    if (![59, 60, 67, 10000071].includes(params.objType)) {
      const dstCode = params.objType === 202 ? 'VIRTUAL/PRODUCTION' : 'VIRTUAL/CUSTOMER';
      await this.recordDoubleEntryMoveInTx(client, ctx, {
        postingDate: params.postingDate,
        moveType: 'DELIVERY',
        objType: params.objType,
        docEntry: params.docEntry,
        docNum: params.docNum,
        lineNum: params.lineNum,
        itemId: params.itemId,
        itemCode: String(item.item_code),
        sourceCode: `WH/${String(wh.warehouse_code)}`,
        destCode: dstCode,
        quantity: params.invQty,
        uomId: params.uomId,
        unitCostLc: outUnitCost,
        totalValueLc: totalOutVal,
        batchNumber: params.allocations?.[0]?.batchNumber ?? null,
        serialNumber: params.allocations?.[0]?.serialNumbers?.join(', ') ?? null,
        journalEntryId: params.jeId ?? null,
      });
    }

    return {
      unitCostLc: outUnitCost,
      totalValueLc: totalOutVal,
      glInventoryAcctCode: glAcctCode,
      consumedFifoSlices: consumedSlices,
      consumedBatches,
    };
  }

  // --------------------------------------------------------------------------
  // Goods Receipt (59) & Goods Issue (60)
  // --------------------------------------------------------------------------
  async createGoodsReceipt(
    ctx: Mod02Context,
    input: {
      postingDate: string;
      reasonCode?: string;
      remarks?: string | null;
      lines: Array<{
        itemId?: number;
        itemCode?: string;
        warehouseId?: number;
        warehouseCode?: string;
        uomId?: number;
        quantity: number | string;
        unitCostLc: number | string;
        offsetAccountCode?: string;
        allocations?: InvAllocationInput[];
      }>;
    }
  ): Promise<Record<string, unknown>> {
    const lines = Array.isArray(input?.lines) ? input.lines : [];
    if (lines.length === 0) {
      throw new Mod09ApiError(422, 'INV_BULK_EMPTY', 'Indicá al menos una línea de recepción de mercancía.');
    }
    if (lines.length > 200) {
      throw new Mod09ApiError(422, 'INV_BULK_LIMIT_EXCEEDED', 'La recepción admite hasta 200 líneas por comprobante.');
    }
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await assertPeriodOpenInTx(client, ctx.companyId, input.postingDate, ctx.userId);
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;

      const docNum = await nextAtomicDocNumInTx(client, {
        companyId: ctx.companyId,
        scopeKey: 'inv_stock_adjustments:obj_type:59',
        fallbackTable: 'inv_stock_adjustments',
        fallbackFilter: { col: 'obj_type', value: 59 },
      });
      const formatted = `EM-${String(docNum).padStart(6, '0')}`;

      const hdrRes = await client.query(
        `INSERT INTO inv_stock_adjustments (
           company_id, obj_type, series_id, doc_num, doc_num_formatted, posting_date, doc_date, remarks, created_by
         ) VALUES ($1, 59, 59, $2, $3, $4::DATE, $4::DATE, $5, $6) RETURNING doc_entry`,
        [ctx.companyId, docNum, formatted, input.postingDate, input.remarks ?? null, ctx.userId]
      );
      const docEntry = Number(hdrRes.rows[0].doc_entry);

      const jeLines: Array<{ accountCode: string; debitLC?: string; creditLC?: string; lineMemo?: string }> = [];
      let totalVal = ErpDecimal.zero(4);

      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        const itRes = l.itemId
          ? await client.query(`SELECT * FROM inv_items WHERE company_id = $1 AND item_id = $2`, [ctx.companyId, l.itemId])
          : await client.query(`SELECT * FROM inv_items WHERE company_id = $1 AND UPPER(item_code) = UPPER($2)`, [ctx.companyId, String(l.itemCode ?? '').trim()]);
        if (!itRes.rows.length) {
          throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Línea ${i + 1}: artículo no encontrado en el catálogo.`);
        }
        const item = itRes.rows[0];
        const resolvedItemId = Number(item.item_id);

        const whMeta = l.warehouseId
          ? await client.query(
              `SELECT warehouse_id, warehouse_code FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2`,
              [ctx.companyId, l.warehouseId]
            )
          : await client.query(
              `SELECT warehouse_id, warehouse_code FROM inv_warehouses WHERE company_id = $1 AND UPPER(warehouse_code) = UPPER($2)`,
              [ctx.companyId, String(l.warehouseCode ?? '').trim()]
            );
        if (!whMeta.rows.length) {
          throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Línea ${i + 1}: depósito no encontrado.`);
        }
        const resolvedWhId = Number(whMeta.rows[0].warehouse_id);
        const whCode = String(whMeta.rows[0].warehouse_code);

        const uomId = l.uomId ?? Number(item.inv_uom_id);
        const factor = await this.resolveUomFactorInTx(client, ctx.companyId, Number(item.uom_group_id), uomId);
        const qtyDoc = ErpDecimal.from(l.quantity, 6);
        const invQty = qtyDoc.mul(factor, 6, 'HALF_UP');
        const unitCostInvLc = ErpDecimal.from(l.unitCostLc, 4).div(factor, 4, 'HALF_UP');
        const offsetCode = l.offsetAccountCode ?? '3.9.01.001';
        const offsetAcctId = await this.resolveAccountIdInTx(client, ctx.companyId, offsetCode);

        const move = await this.applyStockInInTx(client, ctx, {
          objType: 59,
          docEntry,
          docNum,
          lineNum: i + 1,
          postingDate: input.postingDate,
          itemId: resolvedItemId,
          warehouseId: resolvedWhId,
          uomId,
          invQty,
          unitCostLc: unitCostInvLc,
          allocations: l.allocations,
        });

        await client.query(
          `INSERT INTO inv_stock_adjustment_lines (
             doc_entry, line_num, company_id, item_id, warehouse_id, quantity, uom_id, num_per_uom,
             inv_quantity, unit_cost_lc, line_total_lc, offset_account_id, offset_account_code, allocations_json
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::JSONB)`,
          [
            docEntry,
            i + 1,
            ctx.companyId,
            resolvedItemId,
            resolvedWhId,
            qtyDoc.toFixed(6),
            uomId,
            factor.toFixed(6),
            invQty.toFixed(6),
            unitCostInvLc.toFixed(4),
            move.totalValueLc.toFixed(4),
            offsetAcctId,
            offsetCode,
            JSON.stringify(l.allocations ?? []),
          ]
        );

        totalVal = totalVal.add(move.totalValueLc);
        const isAdjGain = input.reasonCode === 'AJUSTE_POSITIVO';
        const batchSummary = l.allocations?.map((a) => a.batchNumber).filter(Boolean).join(', ') || null;
        await this.recordDoubleEntryMoveInTx(client, ctx, {
          postingDate: input.postingDate,
          moveType: isAdjGain ? 'ADJUSTMENT_GAIN' : 'RECEIPT',
          reasonCode: input.reasonCode ?? 'RECEPCION_MERCADERIA',
          objType: 59,
          docEntry,
          docNum,
          docRef: formatted,
          lineNum: i + 1,
          itemId: resolvedItemId,
          itemCode: String(item.item_code),
          sourceCode: isAdjGain ? 'VIRTUAL/LOSS' : 'VIRTUAL/SUPPLIER',
          destCode: `WH/${whCode}`,
          quantity: invQty,
          uomId,
          unitCostLc: unitCostInvLc,
          totalValueLc: move.totalValueLc,
          batchNumber: batchSummary,
          serialNumber: l.allocations?.[0]?.serialNumbers?.join(', ') ?? null,
          remarks: input.remarks ?? null,
        });
        jeLines.push({
          accountCode: move.glInventoryAcctCode,
          debitLC: move.totalValueLc.toFixed(dec),
          lineMemo: `Entrada Inventario ${formatted} - ${item.item_code}`,
        });
        jeLines.push({
          accountCode: offsetCode,
          creditLC: move.totalValueLc.toFixed(dec),
          lineMemo: `Contrapartida ${formatted}`,
        });
      }

      const je = await this.finance.postJournalEntryInTx(
        client,
        ctx,
        {
          transType: 59,
          postingDate: input.postingDate,
          dueDate: input.postingDate,
          taxDate: input.postingDate,
          memo: `Entrada de Mercancías ${formatted}`,
          lines: jeLines,
        },
        { bypassBudgetCheck: true, sourceObjType: 59, sourceDocEntry: docEntry }
      );

      await client.query(
        `UPDATE inv_stock_adjustments SET journal_entry_id = $3, total_value_lc = $4
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, je.transId, totalVal.toFixed(4)]
      );
      await client.query(
        `UPDATE inv_audit_log SET je_id = $3 WHERE company_id = $1 AND obj_type = 59 AND doc_entry = $2`,
        [ctx.companyId, docEntry, je.transId]
      );
      await client.query(
        `UPDATE inv_stock_moves SET journal_entry_id = $3 WHERE company_id = $1 AND obj_type = 59 AND doc_entry = $2`,
        [ctx.companyId, docEntry, je.transId]
      );
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);

      return { docEntry, objType: 59, docNum, docNumFormatted: formatted, lineCount: lines.length, totalValueLc: totalVal.toFixed(2), journalEntryId: je.transId };
    });
  }

  async createGoodsIssue(
    ctx: Mod02Context,
    input: {
      postingDate: string;
      reasonCode?: string;
      remarks?: string | null;
      lines: Array<{
        itemId: number;
        warehouseId: number;
        uomId?: number;
        quantity: number | string;
        offsetAccountCode?: string;
        allocations?: InvAllocationInput[];
      }>;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await assertPeriodOpenInTx(client, ctx.companyId, input.postingDate, ctx.userId);
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;

      const docNum = await nextAtomicDocNumInTx(client, {
        companyId: ctx.companyId,
        scopeKey: 'inv_stock_adjustments:obj_type:60',
        fallbackTable: 'inv_stock_adjustments',
        fallbackFilter: { col: 'obj_type', value: 60 },
      });
      const formatted = `SM-${String(docNum).padStart(6, '0')}`;

      const hdrRes = await client.query(
        `INSERT INTO inv_stock_adjustments (
           company_id, obj_type, series_id, doc_num, doc_num_formatted, posting_date, doc_date, remarks, created_by
         ) VALUES ($1, 60, 60, $2, $3, $4::DATE, $4::DATE, $5, $6) RETURNING doc_entry`,
        [ctx.companyId, docNum, formatted, input.postingDate, input.remarks ?? null, ctx.userId]
      );
      const docEntry = Number(hdrRes.rows[0].doc_entry);

      const jeLines: Array<{ accountCode: string; debitLC?: string; creditLC?: string; lineMemo?: string }> = [];
      let totalVal = ErpDecimal.zero(4);

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const itRes = await client.query(`SELECT * FROM inv_items WHERE company_id = $1 AND item_id = $2`, [ctx.companyId, l.itemId]);
        const item = itRes.rows[0];
        const uomId = l.uomId ?? Number(item.inv_uom_id);
        const factor = await this.resolveUomFactorInTx(client, ctx.companyId, Number(item.uom_group_id), uomId);
        const qtyDoc = ErpDecimal.from(l.quantity, 6);
        const invQty = qtyDoc.mul(factor, 6, 'HALF_UP');
        const offsetCode = l.offsetAccountCode ?? '5.1.09.002';
        const offsetAcctId = await this.resolveAccountIdInTx(client, ctx.companyId, offsetCode);

        const move = await this.applyStockOutInTx(client, ctx, {
          objType: 60,
          docEntry,
          docNum,
          lineNum: i + 1,
          postingDate: input.postingDate,
          itemId: l.itemId,
          warehouseId: l.warehouseId,
          uomId,
          invQty,
          allocations: l.allocations,
        });

        await client.query(
          `INSERT INTO inv_stock_adjustment_lines (
             doc_entry, line_num, company_id, item_id, warehouse_id, quantity, uom_id, num_per_uom,
             inv_quantity, unit_cost_lc, line_total_lc, offset_account_id, offset_account_code, allocations_json
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::JSONB)`,
          [
            docEntry,
            i + 1,
            ctx.companyId,
            l.itemId,
            l.warehouseId,
            qtyDoc.toFixed(6),
            uomId,
            factor.toFixed(6),
            invQty.toFixed(6),
            move.unitCostLc.toFixed(4),
            move.totalValueLc.toFixed(4),
            offsetAcctId,
            offsetCode,
            JSON.stringify(l.allocations ?? []),
          ]
        );

        totalVal = totalVal.add(move.totalValueLc);
        const whMeta = await client.query(
          `SELECT warehouse_code FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2`,
          [ctx.companyId, l.warehouseId]
        );
        const whCode = whMeta.rows[0] ? String(whMeta.rows[0].warehouse_code) : 'WH-01';
        const isCustomerDelivery = input.reasonCode === 'DESPACHO_CLIENTE';
        await this.recordDoubleEntryMoveInTx(client, ctx, {
          postingDate: input.postingDate,
          moveType: isCustomerDelivery ? 'DELIVERY' : 'ADJUSTMENT_LOSS',
          reasonCode: input.reasonCode ?? 'MERMA_ROTURA',
          objType: 60,
          docEntry,
          docNum,
          docRef: formatted,
          lineNum: i + 1,
          itemId: l.itemId,
          itemCode: String(item.item_code),
          sourceCode: `WH/${whCode}`,
          destCode: isCustomerDelivery ? 'VIRTUAL/CUSTOMER' : 'VIRTUAL/LOSS',
          quantity: invQty,
          uomId,
          unitCostLc: move.unitCostLc,
          totalValueLc: move.totalValueLc,
          batchNumber: l.allocations?.[0]?.batchNumber ?? null,
          serialNumber: l.allocations?.[0]?.serialNumbers?.join(', ') ?? null,
          remarks: input.remarks ?? null,
        });
        jeLines.push({
          accountCode: offsetCode,
          debitLC: move.totalValueLc.toFixed(dec),
          lineMemo: `Salida Inventario ${formatted} - ${item.item_code}`,
        });
        jeLines.push({
          accountCode: move.glInventoryAcctCode,
          creditLC: move.totalValueLc.toFixed(dec),
          lineMemo: `Descargo Inventario ${formatted}`,
        });
      }

      const je = await this.finance.postJournalEntryInTx(
        client,
        ctx,
        {
          transType: 60,
          postingDate: input.postingDate,
          dueDate: input.postingDate,
          taxDate: input.postingDate,
          memo: `Salida de Mercancías ${formatted}`,
          lines: jeLines,
        },
        { bypassBudgetCheck: true, sourceObjType: 60, sourceDocEntry: docEntry }
      );

      await client.query(
        `UPDATE inv_stock_adjustments SET journal_entry_id = $3, total_value_lc = $4
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, je.transId, totalVal.toFixed(4)]
      );
      await client.query(
        `UPDATE inv_audit_log SET je_id = $3 WHERE company_id = $1 AND obj_type = 60 AND doc_entry = $2`,
        [ctx.companyId, docEntry, je.transId]
      );
      await client.query(
        `UPDATE inv_stock_moves SET journal_entry_id = $3 WHERE company_id = $1 AND obj_type = 60 AND doc_entry = $2`,
        [ctx.companyId, docEntry, je.transId]
      );
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);

      return { docEntry, objType: 60, docNum, docNumFormatted: formatted, totalValueLc: totalVal.toFixed(2), journalEntryId: je.transId };
    });
  }

  // --------------------------------------------------------------------------
  // Transfer Request (1250000001) & Stock Transfer (67)
  // --------------------------------------------------------------------------
  async createStockTransferOrRequest(
    ctx: Mod02Context,
    objType: 1250000001 | 67,
    input: {
      postingDate: string;
      fromWarehouseId: number;
      toWarehouseId: number;
      remarks?: string | null;
      lines: Array<{
        itemId: number;
        uomId?: number;
        quantity: number | string;
        fromBinId?: number | null;
        toBinId?: number | null;
        batchId?: number | null;
        batchNumber?: string;
        expirationDate?: string | null;
        serialNumbers?: string[];
      }>;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await assertPeriodOpenInTx(client, ctx.companyId, input.postingDate, ctx.userId);
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;

      const fromWhRes = await client.query(`SELECT * FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2`, [ctx.companyId, input.fromWarehouseId]);
      const toWhRes = await client.query(`SELECT * FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2`, [ctx.companyId, input.toWarehouseId]);
      if (!fromWhRes.rows.length || !toWhRes.rows.length) {
        throw new Mod09ApiError(404, 'INV_NOT_FOUND', 'Almacén origen o destino no encontrado.');
      }
      const fromWh = fromWhRes.rows[0];
      const toWh = toWhRes.rows[0];

      const docNum = await nextAtomicDocNumInTx(client, {
        companyId: ctx.companyId,
        scopeKey: `inv_stock_transfers:obj_type:${objType}`,
        fallbackTable: 'inv_stock_transfers',
        fallbackFilter: { col: 'obj_type', value: objType },
      });
      const formatted = `${objType === 67 ? 'TR' : 'ST'}-${String(docNum).padStart(6, '0')}`;

      const hdrRes = await client.query(
        `INSERT INTO inv_stock_transfers (
           company_id, obj_type, series_id, doc_num, doc_num_formatted, doc_status,
           posting_date, due_date, tax_date, from_warehouse_id, to_warehouse_id,
           from_branch_id, to_branch_id, remarks, created_by, updated_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::DATE, $7::DATE, $7::DATE, $8, $9, $10, $11, $12, $13, $13)
         RETURNING doc_entry`,
        [
          ctx.companyId,
          objType,
          objType === 67 ? 67 : 125,
          docNum,
          formatted,
          objType === 67 ? 'CLOSED' : 'OPEN',
          input.postingDate,
          input.fromWarehouseId,
          input.toWarehouseId,
          fromWh.branch_id ?? null,
          toWh.branch_id ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(hdrRes.rows[0].doc_entry);

      let totalVal = ErpDecimal.zero(4);
      const jeLines: Array<{
        accountCode: string;
        debitLC?: string;
        creditLC?: string;
        branchId?: number | null;
        lineMemo?: string;
      }> = [];

      const sameWarehouse = input.fromWarehouseId === input.toWarehouseId;
      const differentBranch =
        fromWh.branch_id !== null &&
        toWh.branch_id !== null &&
        Number(fromWh.branch_id) !== Number(toWh.branch_id);

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const itRes = await client.query(`SELECT * FROM inv_items WHERE company_id = $1 AND item_id = $2`, [ctx.companyId, l.itemId]);
        const item = itRes.rows[0];
        const uomId = l.uomId ?? Number(item.inv_uom_id);
        const factor = await this.resolveUomFactorInTx(client, ctx.companyId, Number(item.uom_group_id), uomId);
        const qtyDoc = ErpDecimal.from(l.quantity, 6);
        const invQty = qtyDoc.mul(factor, 6, 'HALF_UP');

        if (objType === 67) {
          if (sameWarehouse) {
            // Scenario A: Intra-warehouse bin-to-bin move — zero JE, zero warehouse total change
            if (!l.fromBinId || !l.toBinId) {
              throw new Mod09ApiError(422, 'INV_BIN_REQUIRED', 'Transferencia intra-almacén exige ubicación origen y destino.');
            }
            if (l.fromBinId === l.toBinId) {
              throw new Mod09ApiError(422, 'INV_SAME_BIN_TRANSFER', 'La ubicación origen y destino deben ser diferentes.');
            }
            await this.validateBinForMoveInTx(client, ctx.companyId, input.fromWarehouseId, l.fromBinId, l.itemId, uomId, 'OUT', invQty);
            await this.validateBinForMoveInTx(client, ctx.companyId, input.toWarehouseId, l.toBinId, l.itemId, uomId, 'IN', invQty);

            const srcBinRes = await client.query(
              `SELECT on_hand_qty FROM inv_bin_stock
               WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 AND bin_id = $4 FOR UPDATE`,
              [ctx.companyId, l.itemId, input.fromWarehouseId, l.fromBinId]
            );
            const curQ = srcBinRes.rows.length ? ErpDecimal.from(String(srcBinRes.rows[0].on_hand_qty), 6) : ErpDecimal.zero(6);
            if (curQ.lt(invQty)) {
              throw new Mod09ApiError(422, 'INV_INSUFFICIENT_BIN_STOCK', `Stock insuficiente en ubicación origen #${l.fromBinId}.`);
            }
            await client.query(
              `UPDATE inv_bin_stock SET on_hand_qty = on_hand_qty - $5::NUMERIC
               WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 AND bin_id = $4`,
              [ctx.companyId, l.itemId, input.fromWarehouseId, l.fromBinId, invQty.toFixed(6)]
            );
            await client.query(
              `INSERT INTO inv_bin_stock (company_id, item_id, warehouse_id, bin_id, on_hand_qty)
               VALUES ($1, $2, $3, $4, $5)
               ON CONFLICT (company_id, item_id, warehouse_id, bin_id)
               DO UPDATE SET on_hand_qty = inv_bin_stock.on_hand_qty + EXCLUDED.on_hand_qty, last_receipt_at = NOW()`,
              [ctx.companyId, l.itemId, input.toWarehouseId, l.toBinId, invQty.toFixed(6)]
            );
            let effectiveBatchId = l.batchId ?? null;
            if (!effectiveBatchId && l.batchNumber?.trim()) {
              const bLook = await client.query(
                `SELECT batch_id FROM inv_batches
                 WHERE company_id = $1 AND item_id = $2 AND batch_number = $3 LIMIT 1`,
                [ctx.companyId, l.itemId, l.batchNumber.trim()]
              );
              if (bLook.rows.length) {
                effectiveBatchId = Number(bLook.rows[0].batch_id);
              }
            }
            if (String(item.tracking_method) === 'BATCH' && !effectiveBatchId) {
              throw new Mod09ApiError(
                422,
                'INV_BATCH_REQUIRED',
                `Transferencia intra-almacén para '${item.item_code}' exige número de lote válido.`
              );
            }
            if (effectiveBatchId) {
              const bsSrc = await client.query(
                `SELECT on_hand_qty FROM inv_batch_stock
                 WHERE company_id = $1 AND batch_id = $2 AND warehouse_id = $3 AND bin_id = $4 FOR UPDATE`,
                [ctx.companyId, effectiveBatchId, input.fromWarehouseId, l.fromBinId]
              );
              const curBatchQ = bsSrc.rows.length
                ? ErpDecimal.from(String(bsSrc.rows[0].on_hand_qty ?? '0'), 6)
                : ErpDecimal.zero(6);
              if (curBatchQ.lt(invQty)) {
                throw new Mod09ApiError(
                  422,
                  'INV_INSUFFICIENT_BATCH_STOCK',
                  `Stock de lote insuficiente en ubicación origen #${l.fromBinId} (disponible ${curBatchQ.toFixed(2)}, requerido ${invQty.toFixed(2)}).`
                );
              }
              await client.query(
                `UPDATE inv_batch_stock SET on_hand_qty = on_hand_qty - $5::NUMERIC
                 WHERE company_id = $1 AND batch_id = $2 AND warehouse_id = $3 AND bin_id = $4`,
                [ctx.companyId, effectiveBatchId, input.fromWarehouseId, l.fromBinId, invQty.toFixed(6)]
              );
              await client.query(
                `INSERT INTO inv_batch_stock (company_id, batch_id, item_id, warehouse_id, bin_id, on_hand_qty)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 ON CONFLICT (company_id, batch_id, warehouse_id, bin_id)
                 DO UPDATE SET on_hand_qty = inv_batch_stock.on_hand_qty + EXCLUDED.on_hand_qty`,
                [ctx.companyId, effectiveBatchId, l.itemId, input.toWarehouseId, l.toBinId, invQty.toFixed(6)]
              );
            }
            if (String(item.tracking_method) === 'SERIAL') {
              const serList = (l.serialNumbers ?? []).map((s) => s.trim()).filter(Boolean);
              const expectedCount = Math.round(Number(invQty.toFixed(6)));
              if (serList.length !== expectedCount) {
                throw new Mod09ApiError(
                  422,
                  'INV_SERIAL_COUNT_MISMATCH',
                  `Artículo '${item.item_code}' requiere ${expectedCount} serie(s) para transferir entre ubicaciones.`
                );
              }
              for (const sn of serList) {
                const sUpd = await client.query(
                  `UPDATE inv_serials
                   SET current_bin_id = $4
                   WHERE company_id = $1 AND item_id = $2 AND serial_number = $3
                     AND current_warehouse_id = $5
                     AND status IN ('AVAILABLE', 'ALLOCATED')
                     AND (current_bin_id IS NULL OR current_bin_id = $6)
                   RETURNING serial_id`,
                  [ctx.companyId, l.itemId, sn, l.toBinId, input.fromWarehouseId, l.fromBinId]
                );
                if (!sUpd.rows.length) {
                  throw new Mod09ApiError(
                    422,
                    'INV_SERIAL_UNAVAILABLE',
                    `Serie '${sn}' no disponible en la ubicación origen #${l.fromBinId}.`
                  );
                }
              }
            }
          } else {
            // Scenario B / C: Inter-warehouse transfer preserving FIFO layer dates & costs
            const outMove = await this.applyStockOutInTx(client, ctx, {
              objType: 67,
              docEntry,
              docNum,
              lineNum: i + 1,
              postingDate: input.postingDate,
              itemId: l.itemId,
              warehouseId: input.fromWarehouseId,
              uomId,
              invQty,
              allocations: [
                {
                  binId: l.fromBinId ?? null,
                  batchId: l.batchId ?? null,
                  batchNumber: l.batchNumber,
                  serialNumbers: l.serialNumbers,
                  quantity: invQty.toFixed(6),
                },
              ],
            });

            const hasExplicitBatch = Boolean(l.batchId || l.batchNumber?.trim());
            const buildInBatchAllocs = (
              sliceQty: ErpDecimal,
              serials?: string[]
            ): InvAllocationInput[] => {
              if (!hasExplicitBatch && outMove.consumedBatches.length > 0) {
                if (outMove.consumedBatches.length === 1 || sliceQty.eq(invQty)) {
                  return outMove.consumedBatches.map((cb, cbIdx) => ({
                    binId: l.toBinId ?? null,
                    batchId: cb.batchId,
                    batchNumber: cb.batchNumber,
                    expirationDate: l.expirationDate,
                    ...(cbIdx === 0 && serials?.length ? { serialNumbers: serials } : {}),
                    quantity: cb.qty.toFixed(6),
                  }));
                }
                // Si FIFO partió en múltiples slices, distribuir el primer lote proporcionalmente
                const firstB = outMove.consumedBatches[0];
                return [
                  {
                    binId: l.toBinId ?? null,
                    batchId: firstB.batchId,
                    batchNumber: firstB.batchNumber,
                    expirationDate: l.expirationDate,
                    ...(serials?.length ? { serialNumbers: serials } : {}),
                    quantity: sliceQty.toFixed(6),
                  },
                ];
              }
              return [
                {
                  binId: l.toBinId ?? null,
                  batchId: l.batchId ?? null,
                  batchNumber: l.batchNumber,
                  expirationDate: l.expirationDate,
                  ...(serials?.length ? { serialNumbers: serials } : {}),
                  quantity: sliceQty.toFixed(6),
                },
              ];
            };

            if (outMove.consumedFifoSlices.length && String(item.valuation_method) === 'FIFO') {
              let serialCursor = 0;
              const serialList = l.serialNumbers ?? [];
              for (let sIdx = 0; sIdx < outMove.consumedFifoSlices.length; sIdx++) {
                const slice = outMove.consumedFifoSlices[sIdx];
                const sliceTakeCount =
                  sIdx === outMove.consumedFifoSlices.length - 1
                    ? serialList.length - serialCursor
                    : Math.max(0, Math.min(serialList.length - serialCursor, Math.round(Number(slice.qty.toFixed(6)))));
                const sliceSerials = sliceTakeCount > 0 ? serialList.slice(serialCursor, serialCursor + sliceTakeCount) : undefined;
                serialCursor += sliceTakeCount;
                await this.applyStockInInTx(client, ctx, {
                  objType: 67,
                  docEntry,
                  docNum,
                  lineNum: i + 1,
                  postingDate: input.postingDate,
                  preserveFifoPostingDate: slice.origPostingDate,
                  itemId: l.itemId,
                  warehouseId: input.toWarehouseId,
                  uomId,
                  invQty: slice.qty,
                  unitCostLc: slice.unitCostLc,
                  allocations: buildInBatchAllocs(slice.qty, sliceSerials),
                });
              }
            } else {
              await this.applyStockInInTx(client, ctx, {
                objType: 67,
                docEntry,
                docNum,
                lineNum: i + 1,
                postingDate: input.postingDate,
                itemId: l.itemId,
                warehouseId: input.toWarehouseId,
                uomId,
                invQty,
                unitCostLc: outMove.unitCostLc,
                allocations: buildInBatchAllocs(invQty, l.serialNumbers),
              });
            }

            totalVal = totalVal.add(outMove.totalValueLc);
            await this.recordDoubleEntryMoveInTx(client, ctx, {
              postingDate: input.postingDate,
              moveType: 'INTERNAL_TRANSFER',
              reasonCode: 'TRASLADO_DEPOSITOS',
              objType: 67,
              docEntry,
              docNum,
              docRef: formatted,
              lineNum: i + 1,
              itemId: l.itemId,
              itemCode: String(item.item_code),
              sourceCode: `WH/${String(fromWh.warehouse_code)}`,
              destCode: `WH/${String(toWh.warehouse_code)}`,
              quantity: invQty,
              uomId,
              unitCostLc: outMove.unitCostLc,
              totalValueLc: outMove.totalValueLc,
              batchNumber: l.batchNumber ?? null,
              remarks: input.remarks ?? null,
            });
            const fromAcct = String(fromWh.gl_inventory_acct_code ?? '1.1.04.001');
            const toAcct = String(toWh.gl_inventory_acct_code ?? '1.1.04.001');
            const clrAcct = settings.interbranchClearingAcctCode ?? '1.1.09.001';

            if (differentBranch) {
              const fb = Number(fromWh.branch_id);
              const tb = Number(toWh.branch_id);
              jeLines.push({ accountCode: clrAcct, branchId: fb, debitLC: outMove.totalValueLc.toFixed(dec), lineMemo: `Compensación Sucursal Origen #${fb}` });
              jeLines.push({ accountCode: fromAcct, branchId: fb, creditLC: outMove.totalValueLc.toFixed(dec), lineMemo: `Salida Sucursal #${fb} ${formatted}` });
              jeLines.push({ accountCode: toAcct, branchId: tb, debitLC: outMove.totalValueLc.toFixed(dec), lineMemo: `Entrada Sucursal #${tb} ${formatted}` });
              jeLines.push({ accountCode: clrAcct, branchId: tb, creditLC: outMove.totalValueLc.toFixed(dec), lineMemo: `Compensación Sucursal Destino #${tb}` });
            } else if (fromAcct !== toAcct) {
              jeLines.push({ accountCode: toAcct, debitLC: outMove.totalValueLc.toFixed(dec), lineMemo: `Transferencia ${formatted}` });
              jeLines.push({ accountCode: fromAcct, creditLC: outMove.totalValueLc.toFixed(dec), lineMemo: `Transferencia ${formatted}` });
            }
          }
        }

        await client.query(
          `INSERT INTO inv_stock_transfer_lines (
             doc_entry, line_num, company_id, line_status, item_id, from_warehouse_id, to_warehouse_id,
             quantity, open_quantity, uom_id, num_per_uom, inv_quantity, unit_cost_lc, line_total_lc
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 0, 0)`,
          [
            docEntry,
            i + 1,
            ctx.companyId,
            objType === 67 ? 'CLOSED' : 'OPEN',
            l.itemId,
            input.fromWarehouseId,
            input.toWarehouseId,
            qtyDoc.toFixed(6),
            objType === 67 ? 0 : qtyDoc.toFixed(6),
            uomId,
            factor.toFixed(6),
            invQty.toFixed(6),
          ]
        );
      }

      let jeId: number | null = null;
      if (objType === 67 && jeLines.length > 0) {
        const je = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: 67,
            postingDate: input.postingDate,
            dueDate: input.postingDate,
            taxDate: input.postingDate,
            memo: `Transferencia de Stock ${formatted}`,
            lines: jeLines,
          },
          { bypassBudgetCheck: true, sourceObjType: 67, sourceDocEntry: docEntry }
        );
        jeId = je.transId;
        await client.query(
          `UPDATE inv_stock_transfers SET journal_entry_id = $3, total_value_lc = $4 WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, docEntry, jeId, totalVal.toFixed(4)]
        );
        await client.query(
          `UPDATE inv_stock_moves SET journal_entry_id = $3 WHERE company_id = $1 AND obj_type = 67 AND doc_entry = $2`,
          [ctx.companyId, docEntry, jeId]
        );
      }

      if (objType === 67) {
        await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      }

      return { docEntry, objType, docNum, docNumFormatted: formatted, totalValueLc: totalVal.toFixed(2), journalEntryId: jeId };
    });
  }

  // --------------------------------------------------------------------------
  // Inventory Counting (1470000065) & Stock Posting (10000071)
  // --------------------------------------------------------------------------
  async createCounting(
    ctx: Mod02Context,
    input: {
      countDate: string;
      countingType?: 'SINGLE_COUNTER' | 'MULTIPLE_COUNTERS';
      freezeItems?: boolean;
      remarks?: string | null;
      lines: Array<{ itemId: number; warehouseId: number; binId?: number | null; countedQty?: number | string }>;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const docNum = await nextAtomicDocNumInTx(client, {
        companyId: ctx.companyId,
        scopeKey: 'inv_countings',
        fallbackTable: 'inv_countings',
      });
      const cntHdr = await client.query(
        `INSERT INTO inv_countings (
           company_id, doc_num, counting_type, count_date, status, remarks, created_by
         ) VALUES ($1, $2, $3, $4::DATE, 'OPEN', $5, $6) RETURNING *`,
        [ctx.companyId, docNum, input.countingType ?? 'SINGLE_COUNTER', input.countDate, input.remarks ?? null, ctx.userId]
      );
      const docEntry = Number(cntHdr.rows[0].doc_entry);

      const linesOut: Array<Record<string, unknown>> = [];
      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const itRes = await client.query(`SELECT inv_uom_id FROM inv_items WHERE company_id = $1 AND item_id = $2`, [ctx.companyId, l.itemId]);
        const stkRes = l.binId
          ? await client.query(
              `SELECT COALESCE(on_hand_qty, 0)::NUMERIC AS qty FROM inv_bin_stock WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 AND bin_id = $4`,
              [ctx.companyId, l.itemId, l.warehouseId, l.binId]
            )
          : await client.query(
              `SELECT COALESCE(in_stock_qty, 0)::NUMERIC AS qty FROM inv_item_warehouse_stock WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
              [ctx.companyId, l.itemId, l.warehouseId]
            );
        const snapQty = ErpDecimal.from(String(stkRes.rows[0]?.qty ?? 0), 6);
        const hasCounted = l.countedQty !== undefined;
        const cQty = ErpDecimal.from(l.countedQty ?? 0, 6);
        const vQty = hasCounted ? cQty.sub(snapQty) : ErpDecimal.zero(6);

        if (input.freezeItems) {
          await client.query(
            `UPDATE inv_item_warehouse_stock SET is_locked = TRUE WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
            [ctx.companyId, l.itemId, l.warehouseId]
          );
        }

        await client.query(
          `INSERT INTO inv_counting_lines (
             doc_entry, line_num, company_id, item_id, warehouse_id, bin_id, is_frozen_item,
             in_whse_qty_snapshot, is_counted, counted_qty, variance_qty, uom_id, line_status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'OPEN')`,
          [
            docEntry,
            i + 1,
            ctx.companyId,
            l.itemId,
            l.warehouseId,
            l.binId ?? null,
            Boolean(input.freezeItems),
            snapQty.toFixed(6),
            hasCounted,
            cQty.toFixed(6),
            vQty.toFixed(6),
            Number(itRes.rows[0].inv_uom_id),
          ]
        );
        linesOut.push({ lineNum: i + 1, itemId: l.itemId, warehouseId: l.warehouseId, inWhseQtySnapshot: snapQty.toFixed(6), countedQty: cQty.toFixed(6), varianceQty: vQty.toFixed(6) });
      }
      return { docEntry, docNum, countDate: input.countDate, lines: linesOut };
    });
  }

  async recordCountingResults(
    ctx: Mod02Context,
    docEntry: number,
    input: {
      lines: Array<{
        lineNum: number;
        countedQty: number | string;
        counterType?: 'USER' | 'EMPLOYEE' | 'TEAM';
        counterId?: number;
      }>;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      for (const l of input.lines) {
        const curRes = await client.query(
          `SELECT * FROM inv_counting_lines WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3 FOR UPDATE`,
          [ctx.companyId, docEntry, l.lineNum]
        );
        if (!curRes.rows.length) continue;
        const cl = curRes.rows[0];
        const cQty = ErpDecimal.from(l.countedQty, 6);
        const snap = ErpDecimal.from(String(cl.in_whse_qty_snapshot), 6);
        const vQty = cQty.sub(snap);

        await client.query(
          `UPDATE inv_counting_lines
           SET is_counted = TRUE, counted_qty = $4, variance_qty = $5
           WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
          [ctx.companyId, docEntry, l.lineNum, cQty.toFixed(6), vQty.toFixed(6)]
        );
        if (l.counterType && l.counterId) {
          await client.query(
            `INSERT INTO inv_counting_multi_entries (doc_entry, line_num, counter_type, counter_id, company_id, counted_qty)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (doc_entry, line_num, counter_type, counter_id) DO UPDATE SET counted_qty = EXCLUDED.counted_qty`,
            [docEntry, l.lineNum, l.counterType, l.counterId, ctx.companyId, cQty.toFixed(6)]
          );
        }
      }
      return { docEntry, updated: input.lines.length };
    });
  }

  async createStockPosting(
    ctx: Mod02Context,
    input: {
      countingDocEntry: number;
      postingDate: string;
      offsetAccountCode?: string;
      remarks?: string | null;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await assertPeriodOpenInTx(client, ctx.companyId, input.postingDate, ctx.userId);
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;

      const cntRes = await client.query(
        `SELECT * FROM inv_countings WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, input.countingDocEntry]
      );
      if (!cntRes.rows.length) {
        throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Conteo #${input.countingDocEntry} no encontrado.`);
      }
      const cnt = cntRes.rows[0];
      if (String(cnt.status) === 'CLOSED') {
        throw new Mod09ApiError(409, 'INV_COUNTING_ALREADY_CLOSED', `Conteo #${cnt.doc_num} ya contabilizado.`);
      }

      const linesRes = await client.query(
        `SELECT * FROM inv_counting_lines WHERE company_id = $1 AND doc_entry = $2 AND is_counted = TRUE ORDER BY line_num FOR UPDATE`,
        [ctx.companyId, input.countingDocEntry]
      );
      const docNum = await nextAtomicDocNumInTx(client, {
        companyId: ctx.companyId,
        scopeKey: 'inv_stock_postings',
        fallbackTable: 'inv_stock_postings',
      });

      const postHdr = await client.query(
        `INSERT INTO inv_stock_postings (
           company_id, doc_num, posting_date, count_date, remarks, created_by
         ) VALUES ($1, $2, $3::DATE, $4::DATE, $5, $6) RETURNING doc_entry`,
        [ctx.companyId, docNum, input.postingDate, isoDate(cnt.count_date), input.remarks ?? null, ctx.userId]
      );
      const docEntry = Number(postHdr.rows[0].doc_entry);

      const offsetCode = input.offsetAccountCode ?? '5.1.09.002';
      const offsetAcctId = await this.resolveAccountIdInTx(client, ctx.companyId, offsetCode);
      const jeLines: Array<{ accountCode: string; debitLC?: string; creditLC?: string; lineMemo?: string }> = [];
      let totalVarVal = ErpDecimal.zero(4);

      for (const cl of linesRes.rows) {
        const varQty = ErpDecimal.from(String(cl.variance_qty), 6);
        const itemId = Number(cl.item_id);
        const whId = Number(cl.warehouse_id);

        await client.query(
          `UPDATE inv_item_warehouse_stock SET is_locked = FALSE WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
          [ctx.companyId, itemId, whId]
        );

        if (varQty.isZero()) continue;

        let varUnitCost = ErpDecimal.zero(4);
        let varValLc = ErpDecimal.zero(4);
        if (varQty.gt(ErpDecimal.zero(6))) {
          const stkCur = await client.query(
            `SELECT avg_unit_cost_lc FROM inv_item_warehouse_stock WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
            [ctx.companyId, itemId, whId]
          );
          varUnitCost = ErpDecimal.from(String(stkCur.rows[0]?.avg_unit_cost_lc ?? 0), 4);
          const itemTrkRes = await client.query(
            `SELECT tracking_method FROM inv_items WHERE company_id = $1 AND item_id = $2 LIMIT 1`,
            [ctx.companyId, itemId]
          );
          const trkMethod = String(itemTrkRes.rows[0]?.tracking_method ?? 'NONE');
          const isBatchTracked = trkMethod === 'BATCH';
          const isSerialTracked = trkMethod === 'SERIAL';
          const countBatchNumber = isBatchTracked ? `LOTE-CONTEO-${cnt.doc_num}-${cl.line_num}` : undefined;
          const countSerialNumbers = isSerialTracked
            ? Array.from(
                { length: Math.max(1, Math.round(Number(varQty.toFixed(6)))) },
                (_, idx) => `SER-CONTEO-${cnt.doc_num}-${cl.line_num}-${idx + 1}`
              )
            : undefined;
          const sobranteAlloc =
            cl.bin_id || countBatchNumber || countSerialNumbers?.length
              ? [
                  {
                    ...(cl.bin_id ? { binId: Number(cl.bin_id) } : {}),
                    ...(countBatchNumber ? { batchNumber: countBatchNumber } : {}),
                    ...(countSerialNumbers?.length ? { serialNumbers: countSerialNumbers } : {}),
                    quantity: varQty.toFixed(6),
                  },
                ]
              : undefined;
          const mv = await this.applyStockInInTx(client, ctx, {
            objType: 10000071,
            docEntry,
            docNum,
            lineNum: Number(cl.line_num),
            postingDate: input.postingDate,
            itemId,
            warehouseId: whId,
            uomId: Number(cl.uom_id),
            invQty: varQty,
            unitCostLc: varUnitCost,
            allocations: sobranteAlloc,
            isCounting: true,
          });
          varValLc = mv.totalValueLc;
          const whMeta = await client.query(
            `SELECT warehouse_code FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2`,
            [ctx.companyId, whId]
          );
          const itemMeta = await client.query(
            `SELECT item_code FROM inv_items WHERE company_id = $1 AND item_id = $2`,
            [ctx.companyId, itemId]
          );
          await this.recordDoubleEntryMoveInTx(client, ctx, {
            postingDate: input.postingDate,
            moveType: 'COUNT_VARIANCE',
            reasonCode: 'SOBRANTE_CONTEO',
            objType: 10000071,
            docEntry,
            docNum,
            docRef: `CONT-${cnt.doc_num}`,
            lineNum: Number(cl.line_num),
            itemId,
            itemCode: String(itemMeta.rows[0]?.item_code ?? itemId),
            sourceCode: 'VIRTUAL/LOSS',
            destCode: `WH/${String(whMeta.rows[0]?.warehouse_code ?? 'WH-01')}`,
            quantity: varQty,
            uomId: Number(cl.uom_id),
            unitCostLc: varUnitCost,
            totalValueLc: varValLc,
            remarks: input.remarks ?? null,
          });
          jeLines.push({ accountCode: mv.glInventoryAcctCode, debitLC: varValLc.toFixed(dec), lineMemo: `Sobrante Conteo #${cnt.doc_num}` });
          jeLines.push({ accountCode: offsetCode, creditLC: varValLc.toFixed(dec), lineMemo: `Sobrante Conteo #${cnt.doc_num}` });
        } else {
          const absQ = varQty.abs();
          const mv = await this.applyStockOutInTx(client, ctx, {
            objType: 10000071,
            docEntry,
            docNum,
            lineNum: Number(cl.line_num),
            postingDate: input.postingDate,
            itemId,
            warehouseId: whId,
            uomId: Number(cl.uom_id),
            invQty: absQ,
            allocations: cl.bin_id ? [{ binId: Number(cl.bin_id), quantity: absQ.toFixed(6) }] : undefined,
            isCounting: true,
          });
          varUnitCost = mv.unitCostLc;
          varValLc = ErpDecimal.zero(4).sub(mv.totalValueLc);
          const whMeta = await client.query(
            `SELECT warehouse_code FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2`,
            [ctx.companyId, whId]
          );
          const itemMeta = await client.query(
            `SELECT item_code FROM inv_items WHERE company_id = $1 AND item_id = $2`,
            [ctx.companyId, itemId]
          );
          await this.recordDoubleEntryMoveInTx(client, ctx, {
            postingDate: input.postingDate,
            moveType: 'COUNT_VARIANCE',
            reasonCode: 'FALTANTE_CONTEO',
            objType: 10000071,
            docEntry,
            docNum,
            docRef: `CONT-${cnt.doc_num}`,
            lineNum: Number(cl.line_num),
            itemId,
            itemCode: String(itemMeta.rows[0]?.item_code ?? itemId),
            sourceCode: `WH/${String(whMeta.rows[0]?.warehouse_code ?? 'WH-01')}`,
            destCode: 'VIRTUAL/LOSS',
            quantity: absQ,
            uomId: Number(cl.uom_id),
            unitCostLc: varUnitCost,
            totalValueLc: mv.totalValueLc,
            remarks: input.remarks ?? null,
          });
          jeLines.push({ accountCode: offsetCode, debitLC: mv.totalValueLc.toFixed(dec), lineMemo: `Faltante Conteo #${cnt.doc_num}` });
          jeLines.push({ accountCode: mv.glInventoryAcctCode, creditLC: mv.totalValueLc.toFixed(dec), lineMemo: `Faltante Conteo #${cnt.doc_num}` });
        }

        totalVarVal = totalVarVal.add(varValLc);
        await client.query(
          `INSERT INTO inv_stock_posting_lines (
             doc_entry, line_num, company_id, base_counting_entry, base_counting_line,
             item_id, warehouse_id, bin_id, in_whse_qty_on_count, counted_qty, variance_qty,
             unit_cost_lc, variance_value_lc, offset_account_id
           ) VALUES ($1, $2, $3, $4, $2, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            docEntry,
            Number(cl.line_num),
            ctx.companyId,
            input.countingDocEntry,
            itemId,
            whId,
            cl.bin_id ?? null,
            String(cl.in_whse_qty_snapshot),
            String(cl.counted_qty),
            varQty.toFixed(6),
            varUnitCost.toFixed(4),
            varValLc.toFixed(4),
            offsetAcctId,
          ]
        );
      }

      let jeId: number | null = null;
      if (jeLines.length > 0) {
        const je = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: 10000071,
            postingDate: input.postingDate,
            dueDate: input.postingDate,
            taxDate: input.postingDate,
            memo: `Contabilización Stock Conteo #${cnt.doc_num}`,
            lines: jeLines,
          },
          { bypassBudgetCheck: true, sourceObjType: 10000071, sourceDocEntry: docEntry }
        );
        jeId = je.transId;
        await client.query(`UPDATE inv_audit_log SET je_id = $3 WHERE company_id = $1 AND obj_type = 10000071 AND doc_entry = $2`, [
          ctx.companyId,
          docEntry,
          jeId,
        ]);
        await client.query(`UPDATE inv_stock_moves SET journal_entry_id = $3 WHERE company_id = $1 AND obj_type = 10000071 AND doc_entry = $2`, [
          ctx.companyId,
          docEntry,
          jeId,
        ]);
      }

      await client.query(
        `UPDATE inv_stock_postings SET journal_entry_id = $3, total_variance_val_lc = $4 WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, jeId, totalVarVal.toFixed(4)]
      );
      await client.query(
        `UPDATE inv_countings SET status = 'CLOSED', version = version + 1 WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, input.countingDocEntry]
      );
      await client.query(
        `UPDATE inv_counting_lines SET line_status = 'CLOSED' WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, input.countingDocEntry]
      );
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);

      return { docEntry, docNum, totalVarianceValLc: totalVarVal.toFixed(2), journalEntryId: jeId };
    });
  }

  // --------------------------------------------------------------------------
  // Inventory Revaluation (ObjType 162)
  // --------------------------------------------------------------------------
  async createRevaluation(
    ctx: Mod02Context,
    input: {
      revalType: 'PRICE_CHANGE' | 'INVENTORY_DEBIT_CREDIT';
      postingDate: string;
      remarks?: string | null;
      lines: Array<{
        itemId: number;
        warehouseId: number;
        fifoLayerId?: number | null;
        newUnitCostLc?: number | string;
        debitCreditAmountLc?: number | string;
        varianceAccountCode?: string;
      }>;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await assertPeriodOpenInTx(client, ctx.companyId, input.postingDate, ctx.userId);
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;

      const docNum = await nextAtomicDocNumInTx(client, {
        companyId: ctx.companyId,
        scopeKey: 'inv_revaluations',
        fallbackTable: 'inv_revaluations',
      });
      const hdr = await client.query(
        `INSERT INTO inv_revaluations (
           company_id, doc_num, reval_type, posting_date, doc_date, remarks, created_by
         ) VALUES ($1, $2, $3, $4::DATE, $4::DATE, $5, $6) RETURNING doc_entry`,
        [ctx.companyId, docNum, input.revalType, input.postingDate, input.remarks ?? null, ctx.userId]
      );
      const docEntry = Number(hdr.rows[0].doc_entry);

      let totalReval = ErpDecimal.zero(4);
      const jeLines: Array<{ accountCode: string; debitLC?: string; creditLC?: string; lineMemo?: string }> = [];

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const itRes = await client.query(`SELECT * FROM inv_items WHERE company_id = $1 AND item_id = $2 FOR UPDATE`, [ctx.companyId, l.itemId]);
        const whRes = await client.query(`SELECT * FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2`, [ctx.companyId, l.warehouseId]);
        const stkRes = await client.query(
          `SELECT * FROM inv_item_warehouse_stock WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 FOR UPDATE`,
          [ctx.companyId, l.itemId, l.warehouseId]
        );
        if (!itRes.rows.length || !whRes.rows.length || !stkRes.rows.length) {
          throw new Mod09ApiError(404, 'INV_NOT_FOUND', 'Artículo/Almacén/Stock no encontrado para revaluación.');
        }
        const item = itRes.rows[0];
        const wh = whRes.rows[0];
        const stk = stkRes.rows[0];
        const invAcct = String(wh.gl_inventory_acct_code ?? '1.1.04.001');
        const varAcct = l.varianceAccountCode ?? '5.1.09.001';
        const varAcctId = await this.resolveAccountIdInTx(client, ctx.companyId, varAcct);

        const curQty = ErpDecimal.from(String(stk.in_stock_qty), 6);
        const curVal = ErpDecimal.from(String(stk.stock_value_lc), 4);
        const oldCost = ErpDecimal.from(String(stk.avg_unit_cost_lc), 4);
        let newCost = oldCost;
        let qtyAffected = curQty;
        let diffVal = ErpDecimal.zero(4);

        if (input.revalType === 'PRICE_CHANGE') {
          const targetUnit = ErpDecimal.from(l.newUnitCostLc ?? 0, 4);
          newCost = targetUnit;
          if (l.fifoLayerId) {
            const flRes = await client.query(
              `SELECT * FROM inv_fifo_layers WHERE company_id = $1 AND layer_id = $2 AND item_id = $3 AND warehouse_id = $4 FOR UPDATE`,
              [ctx.companyId, l.fifoLayerId, l.itemId, l.warehouseId]
            );
            if (!flRes.rows.length) {
              throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Capa FIFO #${l.fifoLayerId} no encontrada.`);
            }
            const fl = flRes.rows[0];
            qtyAffected = ErpDecimal.from(String(fl.open_qty), 6);
            const flOldVal = ErpDecimal.from(String(fl.open_value_lc), 4);
            const flNewVal = qtyAffected.mul(targetUnit, 4, 'HALF_UP');
            diffVal = flNewVal.sub(flOldVal);
            await client.query(
              `UPDATE inv_fifo_layers SET unit_cost_lc = $3, open_value_lc = $4 WHERE company_id = $1 AND layer_id = $2`,
              [ctx.companyId, l.fifoLayerId, targetUnit.toFixed(4), flNewVal.toFixed(4)]
            );
            const nextWhVal = curVal.add(diffVal);
            const nextAvg = curQty.gt(ErpDecimal.zero(6)) ? nextWhVal.div(curQty, 4, 'HALF_UP') : targetUnit;
            await client.query(
              `UPDATE inv_item_warehouse_stock SET stock_value_lc = $4, avg_unit_cost_lc = $5
               WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
              [ctx.companyId, l.itemId, l.warehouseId, nextWhVal.toFixed(4), nextAvg.toFixed(4)]
            );
          } else {
            const targetVal = curQty.mul(targetUnit, 4, 'HALF_UP');
            diffVal = targetVal.sub(curVal);
            await client.query(
              `UPDATE inv_item_warehouse_stock SET stock_value_lc = $4, avg_unit_cost_lc = $5
               WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
              [ctx.companyId, l.itemId, l.warehouseId, targetVal.toFixed(4), targetUnit.toFixed(4)]
            );
          }
        } else {
          diffVal = ErpDecimal.from(l.debitCreditAmountLc ?? 0, 4);
          const nextWhVal = curVal.add(diffVal);
          newCost = curQty.gt(ErpDecimal.zero(6)) ? nextWhVal.div(curQty, 4, 'HALF_UP') : oldCost;
          await client.query(
            `UPDATE inv_item_warehouse_stock SET stock_value_lc = $4, avg_unit_cost_lc = $5
             WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
            [ctx.companyId, l.itemId, l.warehouseId, nextWhVal.toFixed(4), newCost.toFixed(4)]
          );
        }

        const finalWhVal = curVal.add(diffVal);
        await client.query(
          `INSERT INTO inv_audit_log (
             company_id, posting_date, obj_type, doc_entry, doc_num, line_num,
             item_id, item_code, warehouse_id, warehouse_code,
             in_qty, out_qty, unit_cost_lc, trans_value_lc, qty_after, value_after_lc, gl_account_code
           ) VALUES ($1, $2::DATE, 162, $3, $4, $5, $6, $7, $8, $9, 0, 0, $10, $11, $12, $13, $14)`,
          [
            ctx.companyId,
            input.postingDate,
            docEntry,
            docNum,
            i + 1,
            l.itemId,
            String(item.item_code),
            l.warehouseId,
            String(wh.warehouse_code),
            newCost.toFixed(4),
            diffVal.toFixed(4),
            curQty.toFixed(6),
            finalWhVal.toFixed(4),
            invAcct,
          ]
        );

        await client.query(
          `INSERT INTO inv_revaluation_lines (
             doc_entry, line_num, company_id, item_id, warehouse_id, fifo_layer_id,
             quantity_affected, old_unit_cost_lc, new_unit_cost_lc, debit_credit_amount_lc,
             increase_acct_id, decrease_acct_id
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)`,
          [
            docEntry,
            i + 1,
            ctx.companyId,
            l.itemId,
            l.warehouseId,
            l.fifoLayerId ?? null,
            qtyAffected.toFixed(6),
            oldCost.toFixed(4),
            newCost.toFixed(4),
            diffVal.toFixed(4),
            varAcctId,
          ]
        );

        totalReval = totalReval.add(diffVal);
        if (diffVal.gt(ErpDecimal.zero(4))) {
          jeLines.push({ accountCode: invAcct, debitLC: diffVal.toFixed(dec), lineMemo: `Revaluación (+) #${docNum}` });
          jeLines.push({ accountCode: varAcct, creditLC: diffVal.toFixed(dec), lineMemo: `Revaluación (+) #${docNum}` });
        } else if (diffVal.lt(ErpDecimal.zero(4))) {
          const absD = diffVal.abs();
          jeLines.push({ accountCode: varAcct, debitLC: absD.toFixed(dec), lineMemo: `Revaluación (-) #${docNum}` });
          jeLines.push({ accountCode: invAcct, creditLC: absD.toFixed(dec), lineMemo: `Revaluación (-) #${docNum}` });
        }
      }

      let jeId: number | null = null;
      if (jeLines.length) {
        const je = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: 162,
            postingDate: input.postingDate,
            dueDate: input.postingDate,
            taxDate: input.postingDate,
            memo: `Revaluación de Inventario #${docNum} (${input.revalType})`,
            lines: jeLines,
          },
          { bypassBudgetCheck: true, sourceObjType: 162, sourceDocEntry: docEntry }
        );
        jeId = je.transId;
        await client.query(`UPDATE inv_audit_log SET je_id = $3 WHERE company_id = $1 AND obj_type = 162 AND doc_entry = $2`, [
          ctx.companyId,
          docEntry,
          jeId,
        ]);
      }

      await client.query(
        `UPDATE inv_revaluations SET journal_entry_id = $3, total_reval_value_lc = $4 WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, jeId, totalReval.toFixed(4)]
      );
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);

      return { docEntry, docNum, totalRevalValueLc: totalReval.toFixed(2), journalEntryId: jeId };
    });
  }

  // --------------------------------------------------------------------------
  // 6-Level Pricing Engine, Derived Lists + Cascade & Circular Guard
  // --------------------------------------------------------------------------
  private async assertNoPriceListCycleInTx(
    client: PoolClient,
    companyId: number,
    candidateId: number,
    basePriceListId: number | null
  ): Promise<void> {
    let cursor = basePriceListId;
    const visited = new Set<number>([candidateId]);
    while (cursor !== null) {
      if (visited.has(cursor)) {
        throw new Mod09ApiError(
          422,
          'PRC_CIRCULAR_PRICE_LIST_DEPENDENCY',
          `Dependencia circular detectada entre listas de precios (#${candidateId} -> #${cursor}).`
        );
      }
      visited.add(cursor);
      const r = await client.query(
        `SELECT base_price_list_id FROM prc_price_lists WHERE company_id = $1 AND price_list_id = $2`,
        [companyId, cursor]
      );
      cursor = r.rows.length && r.rows[0].base_price_list_id !== null ? Number(r.rows[0].base_price_list_id) : null;
    }
  }

  async createPriceList(
    ctx: Mod02Context,
    input: {
      name: string;
      basePriceListId?: number | null;
      factor?: number | string;
      roundingMethod?: InvRoundingMethod;
      primaryCurrency?: string;
    }
  ): Promise<PrcPriceListDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const nextNum = await client.query(
        `SELECT COALESCE(MAX(list_num), 0)::INT + 1 AS n FROM prc_price_lists WHERE company_id = $1`,
        [ctx.companyId]
      );
      const res = await client.query(
        `INSERT INTO prc_price_lists (
           company_id, list_num, name, base_price_list_id, factor, rounding_method, primary_currency
         ) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [
          ctx.companyId,
          Number(nextNum.rows[0].n),
          input.name.trim(),
          input.basePriceListId ?? null,
          input.factor ?? 1,
          input.roundingMethod ?? 'NO_ROUNDING',
          (input.primaryCurrency ?? 'PYG').toUpperCase(),
        ]
      );
      const pl = res.rows[0];
      if (input.basePriceListId) {
        await this.assertNoPriceListCycleInTx(client, ctx.companyId, Number(pl.price_list_id), input.basePriceListId);
        await this.cascadeDerivedPricesForItemOrListInTx(client, ctx.companyId, input.basePriceListId, null);
      }
      return this.mapPriceList(pl);
    });
  }

  async patchPriceList(
    ctx: Mod02Context,
    priceListId: number,
    input: { name?: string; basePriceListId?: number | null; factor?: number | string; roundingMethod?: InvRoundingMethod }
  ): Promise<PrcPriceListDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (input.basePriceListId !== undefined && input.basePriceListId !== null) {
        await this.assertNoPriceListCycleInTx(client, ctx.companyId, priceListId, input.basePriceListId);
      }
      const upd = await client.query(
        `UPDATE prc_price_lists
         SET name = COALESCE($3, name),
             base_price_list_id = COALESCE($4, base_price_list_id),
             factor = COALESCE($5, factor),
             rounding_method = COALESCE($6, rounding_method)
         WHERE company_id = $1 AND price_list_id = $2
         RETURNING *`,
        [
          ctx.companyId,
          priceListId,
          input.name ?? null,
          input.basePriceListId === undefined ? null : input.basePriceListId,
          input.factor ?? null,
          input.roundingMethod ?? null,
        ]
      );
      if (!upd.rows.length) {
        throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Lista de precios #${priceListId} no encontrada.`);
      }
      await this.cascadeDerivedPricesForItemOrListInTx(client, ctx.companyId, priceListId, null);
      return this.mapPriceList(upd.rows[0]);
    });
  }

  private async cascadeDerivedPricesForItemOrListInTx(
    client: PoolClient,
    companyId: number,
    parentListId: number,
    onlyItemId: number | null
  ): Promise<void> {
    const queue = [parentListId];
    const visited = new Set<number>([parentListId]);
    while (queue.length > 0) {
      const curId = queue.shift()!;
      const children = await client.query(
        `SELECT * FROM prc_price_lists WHERE company_id = $1 AND base_price_list_id = $2`,
        [companyId, curId]
      );
      if (!children.rows.length) continue;

      const parentPrices = onlyItemId
        ? await client.query(
            `SELECT * FROM prc_item_prices WHERE company_id = $1 AND price_list_id = $2 AND item_id = $3`,
            [companyId, curId, onlyItemId]
          )
        : await client.query(
            `SELECT * FROM prc_item_prices WHERE company_id = $1 AND price_list_id = $2`,
            [companyId, curId]
          );

      for (const child of children.rows) {
        const childId = Number(child.price_list_id);
        const factor = ErpDecimal.from(String(child.factor), 8);
        const roundMethod = String(child.rounding_method) as InvRoundingMethod;

        for (const pp of parentPrices.rows) {
          const itemId = Number(pp.item_id);
          const uomId = Number(pp.uom_id);
          const existing = await client.query(
            `SELECT is_manual_override FROM prc_item_prices
             WHERE company_id = $1 AND price_list_id = $2 AND item_id = $3 AND uom_id = $4`,
            [companyId, childId, itemId, uomId]
          );
          if (existing.rows.length && Boolean(existing.rows[0].is_manual_override)) {
            continue;
          }
          const rawPrice = ErpDecimal.from(String(pp.price), 4).mul(factor, 4, 'HALF_UP');
          const rounded = roundPriceWithMethod(rawPrice, roundMethod);
          await client.query(
            `INSERT INTO prc_item_prices (
               company_id, price_list_id, item_id, uom_id, currency_code, price, is_manual_override
             ) VALUES ($1, $2, $3, $4, $5, $6, FALSE)
             ON CONFLICT (company_id, price_list_id, item_id, uom_id)
             DO UPDATE SET price = EXCLUDED.price, currency_code = EXCLUDED.currency_code
             WHERE prc_item_prices.is_manual_override = FALSE`,
            [companyId, childId, itemId, uomId, String(child.primary_currency), rounded.toFixed(4)]
          );
        }

        if (!visited.has(childId)) {
          visited.add(childId);
          queue.push(childId);
        }
      }
    }
  }

  async upsertItemPrice(
    ctx: Mod02Context,
    input: {
      priceListId: number;
      itemId: number;
      uomId?: number;
      price: number | string;
      currencyCode?: string;
      isManualOverride?: boolean;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      let uomId = input.uomId;
      if (!uomId) {
        const itRes = await client.query(`SELECT inv_uom_id FROM inv_items WHERE company_id = $1 AND item_id = $2`, [ctx.companyId, input.itemId]);
        uomId = Number(itRes.rows[0].inv_uom_id);
      }
      const plRes = await client.query(`SELECT primary_currency FROM prc_price_lists WHERE company_id = $1 AND price_list_id = $2`, [ctx.companyId, input.priceListId]);
      const cur = (input.currencyCode ?? String(plRes.rows[0]?.primary_currency ?? 'PYG')).toUpperCase();

      const res = await client.query(
        `INSERT INTO prc_item_prices (
           company_id, price_list_id, item_id, uom_id, currency_code, price, is_manual_override
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (company_id, price_list_id, item_id, uom_id)
         DO UPDATE SET price = EXCLUDED.price, is_manual_override = EXCLUDED.is_manual_override
         RETURNING *`,
        [ctx.companyId, input.priceListId, input.itemId, uomId, cur, ErpDecimal.from(input.price, 4).toFixed(4), Boolean(input.isManualOverride)]
      );
      await this.cascadeDerivedPricesForItemOrListInTx(client, ctx.companyId, input.priceListId, input.itemId);
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      return res.rows[0];
    });
  }

  async bulkUpdatePrices(
    ctx: Mod02Context,
    input: { priceListId: number; factor?: number | string; pctChange?: number | string }
  ): Promise<{ updatedCount: number }> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const mult =
        input.factor !== undefined
          ? ErpDecimal.from(input.factor, 6)
          : ErpDecimal.from(1, 6).add(ErpDecimal.from(input.pctChange ?? 0, 6).div(ErpDecimal.from(100, 6), 6, 'HALF_UP'));
      const plRes = await client.query(`SELECT rounding_method FROM prc_price_lists WHERE company_id = $1 AND price_list_id = $2`, [ctx.companyId, input.priceListId]);
      const rnd = String(plRes.rows[0]?.rounding_method ?? 'NO_ROUNDING') as InvRoundingMethod;
      const rows = await client.query(
        `SELECT * FROM prc_item_prices WHERE company_id = $1 AND price_list_id = $2 AND is_manual_override = FALSE`,
        [ctx.companyId, input.priceListId]
      );
      for (const r of rows.rows) {
        const nextP = roundPriceWithMethod(ErpDecimal.from(String(r.price), 4).mul(mult, 4, 'HALF_UP'), rnd);
        await client.query(
          `UPDATE prc_item_prices SET price = $5 WHERE company_id = $1 AND price_list_id = $2 AND item_id = $3 AND uom_id = $4`,
          [ctx.companyId, input.priceListId, Number(r.item_id), Number(r.uom_id), nextP.toFixed(4)]
        );
      }
      await this.cascadeDerivedPricesForItemOrListInTx(client, ctx.companyId, input.priceListId, null);
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      return { updatedCount: rows.rows.length };
    });
  }

  async upsertSpecialPrice(
    ctx: Mod02Context,
    input: {
      bpId?: number | null;
      priceListId?: number | null;
      itemId: number;
      uomId?: number;
      baseDiscountPct?: number | string;
      fixedPrice?: number | string | null;
      periods?: Array<{
        validFrom: string;
        validTo?: string | null;
        discountPct?: number | string;
        fixedPrice?: number | string | null;
        scales?: Array<{ minQty: number; discountPct?: number; fixedPrice?: number }>;
      }>;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      let uomId = input.uomId;
      if (!uomId) {
        const it = await client.query(`SELECT inv_uom_id FROM inv_items WHERE company_id = $1 AND item_id = $2`, [ctx.companyId, input.itemId]);
        uomId = Number(it.rows[0].inv_uom_id);
      }
      const existing = await client.query(
        `SELECT special_price_id FROM prc_special_prices
         WHERE company_id = $1 AND COALESCE(bp_id, 0) = COALESCE($2, 0)
           AND COALESCE(price_list_id, 0) = COALESCE($3, 0) AND item_id = $4 AND uom_id = $5`,
        [ctx.companyId, input.bpId ?? null, input.priceListId ?? null, input.itemId, uomId]
      );
      let spId: number;
      if (existing.rows.length) {
        spId = Number(existing.rows[0].special_price_id);
        await client.query(
          `UPDATE prc_special_prices SET base_discount_pct = $2, fixed_price = $3 WHERE special_price_id = $1`,
          [spId, input.baseDiscountPct ?? 0, input.fixedPrice ?? null]
        );
      } else {
        const ins = await client.query(
          `INSERT INTO prc_special_prices (
             company_id, bp_id, price_list_id, item_id, uom_id, base_discount_pct, fixed_price
           ) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING special_price_id`,
          [ctx.companyId, input.bpId ?? null, input.priceListId ?? null, input.itemId, uomId, input.baseDiscountPct ?? 0, input.fixedPrice ?? null]
        );
        spId = Number(ins.rows[0].special_price_id);
      }
      if (input.periods) {
        await client.query(`DELETE FROM prc_special_price_periods WHERE company_id = $1 AND special_price_id = $2`, [ctx.companyId, spId]);
        for (const p of input.periods) {
          await client.query(
            `INSERT INTO prc_special_price_periods (
               special_price_id, company_id, valid_from, valid_to, discount_pct, fixed_price, scales_json
             ) VALUES ($1, $2, $3::DATE, $4::DATE, $5, $6, $7::JSONB)`,
            [spId, ctx.companyId, p.validFrom, p.validTo ?? null, p.discountPct ?? 0, p.fixedPrice ?? null, JSON.stringify(p.scales ?? [])]
          );
        }
      }
      return { specialPriceId: spId };
    });
  }

  async createDiscountGroup(
    ctx: Mod02Context,
    input: {
      name: string;
      scopeType: 'ALL_BP' | 'BP_GROUP' | 'SPECIFIC_BP';
      bpGroupId?: number | null;
      bpId?: number | null;
      validFrom?: string | null;
      validTo?: string | null;
      rules: Array<{
        targetType: 'ITEM_GROUP' | 'ITEM_PROPERTY' | 'MANUFACTURER' | 'SPECIFIC_ITEM';
        targetId: number;
        discountType: 'PERCENTAGE' | 'PAID_FREE_QTY';
        discountPct?: number | string;
        paidQty?: number | string | null;
        freeQty?: number | string | null;
        maxFreeQty?: number | string | null;
      }>;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const grpRes = await client.query(
        `INSERT INTO prc_discount_groups (company_id, name, scope_type, bp_group_id, bp_id, valid_from, valid_to)
         VALUES ($1, $2, $3, $4, $5, $6::DATE, $7::DATE) RETURNING disc_group_id`,
        [ctx.companyId, input.name.trim(), input.scopeType, input.bpGroupId ?? null, input.bpId ?? null, input.validFrom ?? null, input.validTo ?? null]
      );
      const discGroupId = Number(grpRes.rows[0].disc_group_id);
      for (const r of input.rules) {
        await client.query(
          `INSERT INTO prc_discount_group_rules (
             disc_group_id, company_id, target_type, target_id, discount_type,
             discount_pct, paid_qty, free_qty, max_free_qty
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [discGroupId, ctx.companyId, r.targetType, r.targetId, r.discountType, r.discountPct ?? 0, r.paidQty ?? null, r.freeQty ?? null, r.maxFreeQty ?? null]
        );
      }
      return { discGroupId, name: input.name.trim() };
    });
  }

  async resolvePrice(
    ctx: Mod02Context,
    input: { bpId?: number | null; itemId: number; uomId?: number; quantity?: number | string; date?: string }
  ): Promise<ResolvedPriceResult> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      return this.resolvePriceInTx(client, ctx, input);
    });
  }

  private async resolvePriceInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: { bpId?: number | null; itemId: number; uomId?: number; quantity?: number | string; date?: string }
  ): Promise<ResolvedPriceResult> {
    const itRes = await client.query(`SELECT * FROM inv_items WHERE company_id = $1 AND item_id = $2`, [ctx.companyId, input.itemId]);
    if (!itRes.rows.length) {
      throw new Mod09ApiError(404, 'INV_NOT_FOUND', `Artículo #${input.itemId} no encontrado.`);
    }
    const item = itRes.rows[0];
    const targetUomId = input.uomId ?? Number(item.sales_uom_id);
    const qty = ErpDecimal.from(input.quantity ?? 1, 6);
    const date = input.date ?? new Date().toISOString().slice(0, 10);

    let bpPriceListId: number | null = null;
    let bpGroupId: number | null = null;
    if (input.bpId) {
      const bpRes = await client.query(`SELECT price_list_id, bp_group_id FROM bp_master WHERE company_id = $1 AND bp_id = $2`, [ctx.companyId, input.bpId]);
      if (bpRes.rows.length) {
        bpPriceListId = bpRes.rows[0].price_list_id !== null ? Number(bpRes.rows[0].price_list_id) : null;
        bpGroupId = bpRes.rows[0].bp_group_id !== null ? Number(bpRes.rows[0].bp_group_id) : null;
      }
    }
    if (!bpPriceListId) {
      const defPl = await client.query(`SELECT price_list_id FROM prc_price_lists WHERE company_id = $1 ORDER BY list_num ASC LIMIT 1`, [ctx.companyId]);
      bpPriceListId = defPl.rows.length ? Number(defPl.rows[0].price_list_id) : null;
    }

    // Level 4 & 5 Base Price List Price
    let grossPrice = ErpDecimal.zero(4);
    let listCurrency = 'PYG';
    let listSource: ResolvedPriceResult['sourceLevel'] = 'NONE';

    if (bpPriceListId) {
      const exactP = await client.query(
        `SELECT price, currency_code FROM prc_item_prices WHERE company_id = $1 AND price_list_id = $2 AND item_id = $3 AND uom_id = $4`,
        [ctx.companyId, bpPriceListId, input.itemId, targetUomId]
      );
      if (exactP.rows.length) {
        grossPrice = ErpDecimal.from(String(exactP.rows[0].price), 4);
        listCurrency = String(exactP.rows[0].currency_code).trim();
        listSource = 'PRICE_LIST';
      } else {
        const grpRes = await client.query(`SELECT base_uom_id FROM inv_uom_groups WHERE company_id = $1 AND uom_group_id = $2`, [ctx.companyId, Number(item.uom_group_id)]);
        const baseUomId = grpRes.rows.length ? Number(grpRes.rows[0].base_uom_id) : targetUomId;
        const baseP = await client.query(
          `SELECT price, currency_code FROM prc_item_prices WHERE company_id = $1 AND price_list_id = $2 AND item_id = $3 AND uom_id = $4`,
          [ctx.companyId, bpPriceListId, input.itemId, baseUomId]
        );
        if (baseP.rows.length) {
          const factor = await this.resolveUomFactorInTx(client, ctx.companyId, Number(item.uom_group_id), targetUomId);
          grossPrice = ErpDecimal.from(String(baseP.rows[0].price), 4).mul(factor, 4, 'HALF_UP');
          listCurrency = String(baseP.rows[0].currency_code).trim();
          listSource = 'BASE_UOM_CONVERSION';
        }
      }
    }

    // Level 1 & 2: Special Prices & Period/Volume Discounts
    if (input.bpId) {
      const spRes = await client.query(
        `SELECT * FROM prc_special_prices WHERE company_id = $1 AND bp_id = $2 AND item_id = $3 AND uom_id = $4 LIMIT 1`,
        [ctx.companyId, input.bpId, input.itemId, targetUomId]
      );
      if (spRes.rows.length) {
        const sp = spRes.rows[0];
        const perRes = await client.query(
          `SELECT * FROM prc_special_price_periods
           WHERE company_id = $1 AND special_price_id = $2
             AND $3::DATE >= valid_from AND (valid_to IS NULL OR $3::DATE <= valid_to)
           ORDER BY valid_from DESC LIMIT 1`,
          [ctx.companyId, Number(sp.special_price_id), date]
        );
        if (perRes.rows.length) {
          const per = perRes.rows[0];
          const scales = Array.isArray(per.scales_json)
            ? (per.scales_json as Array<{ minQty: number; discountPct?: number; fixedPrice?: number }>)
            : [];
          const matchingScale = scales
            .filter((s) => Number(qty.toFixed(4)) >= Number(s.minQty))
            .sort((a, b) => Number(b.minQty) - Number(a.minQty))[0];

          const discPct = matchingScale?.discountPct !== undefined
            ? ErpDecimal.from(matchingScale.discountPct, 4)
            : ErpDecimal.from(String(per.discount_pct ?? sp.base_discount_pct ?? 0), 4);
          const fixedP = matchingScale?.fixedPrice !== undefined
            ? ErpDecimal.from(matchingScale.fixedPrice, 4)
            : per.fixed_price !== null
              ? ErpDecimal.from(String(per.fixed_price), 4)
              : sp.fixed_price !== null
                ? ErpDecimal.from(String(sp.fixed_price), 4)
                : null;
          const netP =
            fixedP ??
            grossPrice.mul(ErpDecimal.from(100, 4).sub(discPct), 4, 'HALF_UP').div(ErpDecimal.from(100, 4), 4, 'HALF_UP');
          return {
            itemId: input.itemId,
            itemCode: String(item.item_code),
            uomId: targetUomId,
            quantity: qty.toFixed(4),
            grossUnitPrice: (fixedP ?? grossPrice).toFixed(4),
            discountPct: discPct.toFixed(2),
            freeQty: '0',
            netUnitPrice: netP.toFixed(4),
            currencyCode: String(sp.currency_code || listCurrency).trim(),
            sourceLevel: 'PERIOD_AND_VOLUME_DISCOUNT',
            priceListId: bpPriceListId,
          };
        }

        const spDisc = ErpDecimal.from(String(sp.base_discount_pct ?? 0), 4);
        const spFixed = sp.fixed_price !== null ? ErpDecimal.from(String(sp.fixed_price), 4) : null;
        const netP =
          spFixed ??
          grossPrice.mul(ErpDecimal.from(100, 4).sub(spDisc), 4, 'HALF_UP').div(ErpDecimal.from(100, 4), 4, 'HALF_UP');
        return {
          itemId: input.itemId,
          itemCode: String(item.item_code),
          uomId: targetUomId,
          quantity: qty.toFixed(4),
          grossUnitPrice: (spFixed ?? grossPrice).toFixed(4),
          discountPct: spDisc.toFixed(2),
          freeQty: '0',
          netUnitPrice: netP.toFixed(4),
          currencyCode: String(sp.currency_code || listCurrency).trim(),
          sourceLevel: 'SPECIAL_PRICE',
          priceListId: bpPriceListId,
        };
      }
    }

    // Level 3: Discount Groups
    const dgRes = await client.query(
      `SELECT r.*, g.scope_type, g.bp_group_id, g.bp_id
       FROM prc_discount_group_rules r
       JOIN prc_discount_groups g ON g.disc_group_id = r.disc_group_id
       WHERE r.company_id = $1 AND g.is_active = TRUE
         AND (g.valid_from IS NULL OR $2::DATE >= g.valid_from)
         AND (g.valid_to IS NULL OR $2::DATE <= g.valid_to)
         AND (
           g.scope_type = 'ALL_BP' OR
           (g.scope_type = 'BP_GROUP' AND g.bp_group_id = $3) OR
           (g.scope_type = 'SPECIFIC_BP' AND g.bp_id = $4)
         )
         AND (
           (r.target_type = 'SPECIFIC_ITEM' AND r.target_id = $5) OR
           (r.target_type = 'ITEM_GROUP' AND r.target_id = $6)
         )
       ORDER BY CASE g.scope_type WHEN 'SPECIFIC_BP' THEN 1 WHEN 'BP_GROUP' THEN 2 ELSE 3 END
       LIMIT 1`,
      [ctx.companyId, date, bpGroupId, input.bpId ?? null, input.itemId, Number(item.item_group_id)]
    );
    if (dgRes.rows.length) {
      const rule = dgRes.rows[0];
      if (String(rule.discount_type) === 'PAID_FREE_QTY' && Number(rule.paid_qty) > 0 && Number(rule.free_qty) > 0) {
        const blocks = Math.floor(Number(qty.toFixed(4)) / Number(rule.paid_qty));
        let free = blocks * Number(rule.free_qty);
        if (rule.max_free_qty !== null) free = Math.min(free, Number(rule.max_free_qty));
        return {
          itemId: input.itemId,
          itemCode: String(item.item_code),
          uomId: targetUomId,
          quantity: qty.toFixed(4),
          grossUnitPrice: grossPrice.toFixed(4),
          discountPct: '0.00',
          freeQty: String(free),
          netUnitPrice: grossPrice.toFixed(4),
          currencyCode: listCurrency,
          sourceLevel: 'DISCOUNT_GROUP',
          priceListId: bpPriceListId,
        };
      }
      const dPct = ErpDecimal.from(String(rule.discount_pct ?? 0), 4);
      const netP = grossPrice.mul(ErpDecimal.from(100, 4).sub(dPct), 4, 'HALF_UP').div(ErpDecimal.from(100, 4), 4, 'HALF_UP');
      return {
        itemId: input.itemId,
        itemCode: String(item.item_code),
        uomId: targetUomId,
        quantity: qty.toFixed(4),
        grossUnitPrice: grossPrice.toFixed(4),
        discountPct: dPct.toFixed(2),
        freeQty: '0',
        netUnitPrice: netP.toFixed(4),
        currencyCode: listCurrency,
        sourceLevel: 'DISCOUNT_GROUP',
        priceListId: bpPriceListId,
      };
    }

    return {
      itemId: input.itemId,
      itemCode: String(item.item_code),
      uomId: targetUomId,
      quantity: qty.toFixed(4),
      grossUnitPrice: grossPrice.toFixed(4),
      discountPct: '0.00',
      freeQty: '0',
      netUnitPrice: grossPrice.toFixed(4),
      currencyCode: listCurrency,
      sourceLevel: listSource,
      priceListId: bpPriceListId,
    };
  }

  // --------------------------------------------------------------------------
  // Pick & Pack Manager (ObjType 156)
  // --------------------------------------------------------------------------
  async createPickList(
    ctx: Mod02Context,
    input: {
      pickDate: string;
      pickerName?: string | null;
      remarks?: string | null;
      lines: Array<{
        baseObjType: 17 | 13 | 1250000001 | 202;
        baseDocEntry: number;
        baseLineNum: number;
        itemId: number;
        warehouseId: number;
        releasedQty: number | string;
      }>;
    }
  ): Promise<InvPickListDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hdr = await client.query(
        `INSERT INTO inv_pick_lists (company_id, pick_date, picker_user_id, picker_name, status, remarks, created_by, updated_by)
         VALUES ($1, $2::DATE, $3, $4, 'RELEASED', $5, $3, $3) RETURNING *`,
        [ctx.companyId, input.pickDate, ctx.userId, input.pickerName ?? null, input.remarks ?? null]
      );
      const pickEntry = Number(hdr.rows[0].pick_entry);
      const linesOut: InvPickListDto['lines'] = [];

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const relQty = ErpDecimal.from(l.releasedQty, 6);
        await client.query(
          `INSERT INTO inv_pick_list_lines (
             pick_entry, line_num, company_id, base_obj_type, base_doc_entry, base_line_num,
             item_id, warehouse_id, released_qty, picked_qty, delivered_qty, line_status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, 0, 'RELEASED')`,
          [pickEntry, i + 1, ctx.companyId, l.baseObjType, l.baseDocEntry, l.baseLineNum, l.itemId, l.warehouseId, relQty.toFixed(6)]
        );
        if (l.baseObjType === 17 && (await tableExistsInTx(client, 'sls_order_lines'))) {
          await client.query(
            `UPDATE sls_order_lines SET released_pick_qty = released_pick_qty + $4::NUMERIC
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, l.baseDocEntry, l.baseLineNum, relQty.toFixed(6)]
          );
          await client.query(
            `UPDATE sls_orders SET pick_status = 'RELEASED', updated_at = NOW()
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, l.baseDocEntry]
          );
        }
        linesOut.push({
          lineNum: i + 1,
          baseObjType: l.baseObjType,
          baseDocEntry: l.baseDocEntry,
          baseLineNum: l.baseLineNum,
          itemId: l.itemId,
          warehouseId: l.warehouseId,
          releasedQty: relQty.toFixed(4),
          pickedQty: '0.0000',
          deliveredQty: '0.0000',
          lineStatus: 'RELEASED',
          allocationsJson: [],
          generatedDocEntry: null,
        });
      }

      return {
        pickEntry,
        pickDate: input.pickDate,
        pickerName: input.pickerName ?? null,
        status: 'RELEASED',
        remarks: input.remarks ?? null,
        lines: linesOut,
      };
    });
  }

  async pickQuantities(
    ctx: Mod02Context,
    pickEntry: number,
    input: { lines: Array<{ lineNum: number; pickedQty: number | string; allocations?: InvAllocationInput[] }> }
  ): Promise<InvPickListDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      for (const l of input.lines) {
        const plRes = await client.query(
          `SELECT * FROM inv_pick_list_lines WHERE company_id = $1 AND pick_entry = $2 AND line_num = $3 FOR UPDATE`,
          [ctx.companyId, pickEntry, l.lineNum]
        );
        if (!plRes.rows.length) continue;
        const pl = plRes.rows[0];
        const pQty = ErpDecimal.from(l.pickedQty, 6);
        const relQty = ErpDecimal.from(String(pl.released_qty), 6);
        if (pQty.gt(relQty)) {
          throw new Mod09ApiError(422, 'INV_PICK_EXCEEDS_RELEASED', `Cantidad pickeada (${pQty.toFixed(2)}) excede liberada (${relQty.toFixed(2)}).`);
        }
        for (const al of l.allocations ?? []) {
          if (al.batchId || al.batchNumber) {
            const bRes = al.batchId
              ? await client.query(`SELECT status, batch_number FROM inv_batches WHERE company_id = $1 AND batch_id = $2`, [ctx.companyId, al.batchId])
              : await client.query(`SELECT status, batch_number FROM inv_batches WHERE company_id = $1 AND item_id = $2 AND batch_number = $3`, [ctx.companyId, Number(pl.item_id), al.batchNumber]);
            if (bRes.rows.length && String(bRes.rows[0].status) !== 'RELEASED') {
              throw new Mod09ApiError(422, 'INV_BATCH_NOT_RELEASED', `Lote '${bRes.rows[0].batch_number}' está en cuarentena/bloqueado.`);
            }
          }
        }
        const nextLineStatus = pQty.gte(relQty) ? 'PICKED' : 'RELEASED';
        await client.query(
          `UPDATE inv_pick_list_lines
           SET picked_qty = $4, line_status = $5, allocations_json = $6::JSONB
           WHERE company_id = $1 AND pick_entry = $2 AND line_num = $3`,
          [ctx.companyId, pickEntry, l.lineNum, pQty.toFixed(6), nextLineStatus, JSON.stringify(l.allocations ?? [])]
        );
        if (Number(pl.base_obj_type) === 17 && (await tableExistsInTx(client, 'sls_order_lines'))) {
          await client.query(
            `UPDATE sls_order_lines SET picked_quantity = $4 WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, Number(pl.base_doc_entry), Number(pl.base_line_num), pQty.toFixed(6)]
          );
          await client.query(
            `UPDATE sls_orders SET pick_status = 'PICKED', updated_at = NOW() WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(pl.base_doc_entry)]
          );
        }
      }
      await client.query(`UPDATE inv_pick_lists SET status = 'PICKED', updated_at = NOW() WHERE company_id = $1 AND pick_entry = $2`, [ctx.companyId, pickEntry]);
      const finalLines = await client.query(`SELECT * FROM inv_pick_list_lines WHERE company_id = $1 AND pick_entry = $2 ORDER BY line_num`, [ctx.companyId, pickEntry]);
      const hdr = await client.query(`SELECT * FROM inv_pick_lists WHERE company_id = $1 AND pick_entry = $2`, [ctx.companyId, pickEntry]);
      return {
        pickEntry,
        pickDate: isoDate(hdr.rows[0].pick_date),
        pickerName: hdr.rows[0].picker_name ? String(hdr.rows[0].picker_name) : null,
        status: String(hdr.rows[0].status) as InvPickListDto['status'],
        remarks: hdr.rows[0].remarks ? String(hdr.rows[0].remarks) : null,
        lines: finalLines.rows.map((r) => ({
          lineNum: Number(r.line_num),
          baseObjType: Number(r.base_obj_type),
          baseDocEntry: Number(r.base_doc_entry),
          baseLineNum: Number(r.base_line_num),
          itemId: Number(r.item_id),
          warehouseId: Number(r.warehouse_id),
          releasedQty: String(r.released_qty),
          pickedQty: String(r.picked_qty),
          deliveredQty: String(r.delivered_qty),
          lineStatus: String(r.line_status) as 'RELEASED' | 'PICKED' | 'CLOSED',
          allocationsJson: (r.allocations_json ?? []) as InvAllocationInput[],
          generatedDocEntry: r.generated_doc_entry !== null ? Number(r.generated_doc_entry) : null,
        })),
      };
    });
  }

  async generatePickDeliveries(
    ctx: Mod02Context,
    pickEntry: number,
    postingDate: string
  ): Promise<{ pickEntry: number; generatedDeliveries: number[]; journalEntryIds: number[] }> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await assertPeriodOpenInTx(client, ctx.companyId, postingDate, ctx.userId);
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;

      const linesRes = await client.query(
        `SELECT * FROM inv_pick_list_lines WHERE company_id = $1 AND pick_entry = $2 AND picked_qty > delivered_qty ORDER BY line_num FOR UPDATE`,
        [ctx.companyId, pickEntry]
      );
      if (!linesRes.rows.length) {
        throw new Mod09ApiError(422, 'INV_NOTHING_TO_DELIVER', 'No hay cantidades pickeadas pendientes de entregar.');
      }

      const generatedDeliveries: number[] = [];
      const journalEntryIds: number[] = [];

      // Group sales order lines by baseDocEntry (Sales Order)
      const bySo = new Map<number, Array<Record<string, unknown>>>();
      for (const pl of linesRes.rows) {
        if (Number(pl.base_obj_type) === 17) {
          const bid = Number(pl.base_doc_entry);
          const arr = bySo.get(bid) ?? [];
          arr.push(pl);
          bySo.set(bid, arr);
        }
      }

      for (const [soEntry, pLines] of Array.from(bySo.entries())) {
        if (!(await tableExistsInTx(client, 'sls_orders'))) continue;
        const soRes = await client.query(`SELECT * FROM sls_orders WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`, [ctx.companyId, soEntry]);
        if (!soRes.rows.length) continue;
        const so = soRes.rows[0];
        const delNum = await nextAtomicDocNumInTx(client, {
          companyId: ctx.companyId,
          scopeKey: 'sls_deliveries',
          fallbackTable: 'sls_deliveries',
        });

        const delHdr = await client.query(
          `INSERT INTO sls_deliveries (
             company_id, doc_num, doc_status, bp_id, bp_code, bp_name, posting_date, due_date, tax_date,
             currency_code, exchange_rate, branch_id, base_obj_type, base_doc_entry, remarks, created_by
           ) VALUES ($1, $2, 'OPEN', $3, $4, $5, $6::DATE, $6::DATE, $6::DATE, $7, $8, $9, 17, $10, $11, $12)
           RETURNING doc_entry`,
          [
            ctx.companyId,
            delNum,
            Number(so.bp_id),
            String(so.bp_code),
            String(so.bp_name),
            postingDate,
            String(so.currency_code),
            String(so.exchange_rate),
            so.branch_id ?? null,
            soEntry,
            `Entrega generada desde Pick & Pack #${pickEntry}`,
            ctx.userId,
          ]
        );
        const delEntry = Number(delHdr.rows[0].doc_entry);
        let cogsTotal = ErpDecimal.zero(4);
        let subDoc = ErpDecimal.zero(4);
        let taxDoc = ErpDecimal.zero(4);
        const jeLines: Array<{ accountCode: string; debitLC?: string; creditLC?: string; lineMemo?: string }> = [];

        for (let idx = 0; idx < pLines.length; idx++) {
          const pl = pLines[idx];
          const qtyToDel = ErpDecimal.from(String(pl.picked_qty), 6).sub(ErpDecimal.from(String(pl.delivered_qty), 6));
          const soLineRes = await client.query(
            `SELECT * FROM sls_order_lines WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3 FOR UPDATE`,
            [ctx.companyId, soEntry, Number(pl.base_line_num)]
          );
          const sol = soLineRes.rows[0];
          const itRes = await client.query(`SELECT inv_uom_id FROM inv_items WHERE company_id = $1 AND item_id = $2`, [ctx.companyId, Number(pl.item_id)]);

          const mv = await this.applyStockOutInTx(client, ctx, {
            objType: 15,
            docEntry: delEntry,
            docNum: delNum,
            lineNum: idx + 1,
            postingDate,
            itemId: Number(pl.item_id),
            warehouseId: Number(pl.warehouse_id),
            uomId: Number(itRes.rows[0].inv_uom_id),
            invQty: qtyToDel,
            bpId: Number(so.bp_id),
            bpName: String(so.bp_name),
            allocations: Array.isArray(pl.allocations_json) ? (pl.allocations_json as InvAllocationInput[]) : undefined,
          });

          const unitP = ErpDecimal.from(String(sol?.unit_price ?? 0), 4);
          const lTotal = qtyToDel.mul(unitP, dec, 'HALF_UP');
          const lTax = lTotal.mul(ErpDecimal.from(String(sol?.tax_rate_pct ?? 10), 4), dec, 'HALF_UP').div(ErpDecimal.from(100, 4), dec, 'HALF_UP');
          subDoc = subDoc.add(lTotal);
          taxDoc = taxDoc.add(lTax);
          cogsTotal = cogsTotal.add(mv.totalValueLc);

          await client.query(
            `INSERT INTO sls_delivery_lines (
               doc_entry, line_num, company_id, line_status, item_id, item_code, description,
               quantity, open_quantity, unit_price, line_total_doc, tax_amount_doc,
               unit_cost_lc, cogs_amount_lc, base_obj_type, base_doc_entry, base_line_num
             ) VALUES ($1, $2, $3, 'OPEN', $4, $5, $6, $7, $7, $8, $9, $10, $11, $12, 17, $13, $14)`,
            [
              delEntry,
              idx + 1,
              ctx.companyId,
              Number(pl.item_id),
              sol?.item_code ?? null,
              String(sol?.description ?? 'Item Picked'),
              qtyToDel.toFixed(6),
              unitP.toFixed(4),
              lTotal.toFixed(4),
              lTax.toFixed(4),
              mv.unitCostLc.toFixed(4),
              mv.totalValueLc.toFixed(4),
              soEntry,
              Number(pl.base_line_num),
            ]
          );

          await client.query(
            `UPDATE sls_order_lines
             SET open_quantity = GREATEST(0, open_quantity - $4::NUMERIC),
                 line_status = CASE WHEN open_quantity - $4::NUMERIC <= 0 THEN 'CLOSED' ELSE 'OPEN' END
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, soEntry, Number(pl.base_line_num), qtyToDel.toFixed(6)]
          );

          await client.query(
            `UPDATE inv_pick_list_lines
             SET delivered_qty = picked_qty, line_status = 'CLOSED', generated_doc_entry = $4
             WHERE company_id = $1 AND pick_entry = $2 AND line_num = $3`,
            [ctx.companyId, pickEntry, Number(pl.line_num), delEntry]
          );

          jeLines.push({ accountCode: '5.1.01.001', debitLC: mv.totalValueLc.toFixed(dec), lineMemo: `COGS Entrega #${delNum}` });
          jeLines.push({ accountCode: mv.glInventoryAcctCode, creditLC: mv.totalValueLc.toFixed(dec), lineMemo: `Salida Inventario Entrega #${delNum}` });
        }

        const je = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: 15,
            postingDate,
            dueDate: postingDate,
            taxDate: postingDate,
            memo: `COGS Entrega Pick & Pack #${delNum}`,
            lines: jeLines,
          },
          { bypassBudgetCheck: true, sourceObjType: 15, sourceDocEntry: delEntry }
        );
        journalEntryIds.push(je.transId);

        const docTot = subDoc.add(taxDoc);
        await client.query(
          `UPDATE sls_deliveries SET subtotal_doc = $3, tax_total_doc = $4, doc_total_doc = $5, doc_total_lc = $5, cogs_total_lc = $6, journal_entry_id = $7
           WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, delEntry, subDoc.toFixed(4), taxDoc.toFixed(4), docTot.toFixed(4), cogsTotal.toFixed(4), je.transId]
        );
        await client.query(
          `UPDATE inv_audit_log SET je_id = $3 WHERE company_id = $1 AND obj_type = 15 AND doc_entry = $2`,
          [ctx.companyId, delEntry, je.transId]
        );

        const remOpenRes = await client.query(
          `SELECT COUNT(*)::INT AS cnt FROM sls_order_lines WHERE company_id = $1 AND doc_entry = $2 AND line_status = 'OPEN'`,
          [ctx.companyId, soEntry]
        );
        if (Number(remOpenRes.rows[0].cnt) === 0) {
          await client.query(`UPDATE sls_orders SET doc_status = 'CLOSED', updated_at = NOW() WHERE company_id = $1 AND doc_entry = $2`, [ctx.companyId, soEntry]);
        }
        generatedDeliveries.push(delEntry);
      }

      await client.query(`UPDATE inv_pick_lists SET status = 'CLOSED', updated_at = NOW() WHERE company_id = $1 AND pick_entry = $2`, [ctx.companyId, pickEntry]);
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      return { pickEntry, generatedDeliveries, journalEntryIds };
    });
  }

  // --------------------------------------------------------------------------
  // Notas de Remisión Electrónica DNIT (NRE) — Traslados Paraguay 2026
  // --------------------------------------------------------------------------
  private async resolveMod01RemisionTimbradoInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      asOfDate: string;
      timbradoId?: number | null;
      timbradoNumber?: string | null;
      remisionNumber?: string | null;
      establishmentCode?: string;
      emissionPointCode?: string;
    }
  ): Promise<{ timbradoId: number | null; timbradoNumber: string; remisionNumber: string }> {
    const est = (input.establishmentCode ?? '001').trim().padStart(3, '0');
    const pun = (input.emissionPointCode ?? '001').trim().padStart(3, '0');

    if (!input.timbradoNumber || input.timbradoId) {
      try {
        const alloc = await allocatePyTimbradoInTx(client, ctx, {
          docTypeCode: 'NRE',
          asOfDate: input.asOfDate,
          timbradoId: input.timbradoId ?? null,
          establishmentCode: est,
          emissionPointCode: pun,
          manualVoucherNumber: input.remisionNumber?.trim() || null,
        });
        if (alloc) {
          return {
            timbradoId: alloc.timbradoId,
            timbradoNumber: alloc.timbradoNumber,
            remisionNumber: alloc.voucherNumber,
          };
        }
      } catch (err) {
        if (err instanceof PyTimbradoDomainError) {
          const mappedCode =
            err.code === 'TIMBRADO_INACTIVE'
              ? 'INV_TIMBRADO_INACTIVE'
              : err.code === 'TIMBRADO_EXPIRED'
                ? 'INV_TIMBRADO_EXPIRED'
                : 'INV_TIMBRADO_EXHAUSTED';
          throw new Mod09ApiError(
            422,
            mappedCode,
            err.message.replace(/^El timbrado /, 'El timbrado NRE ').replace(/^Timbrado /, 'Timbrado NRE ')
          );
        }
        throw err;
      }
    }

    const manualTim = (input.timbradoNumber ?? '').trim();
    const manualNum = (input.remisionNumber ?? '').trim();
    if (!manualTim || !validateTimbradoNumber(manualTim)) {
      throw new Mod09ApiError(
        422,
        'INV_REMISION_TIMBRADO_REQUIRED',
        'Debe configurar un Timbrado DNIT vigente (8 dígitos) para Notas de Remisión (NRE) en Administración o ingresarlo manualmente.'
      );
    }
    const vCheck = validateParaguayVoucherNumber(manualNum);
    if (!vCheck.valid) {
      throw new Mod09ApiError(
        422,
        'INV_INVALID_REMISION_NUMBER',
        vCheck.error ?? 'Número de Nota de Remisión DNIT inválido (requiere EEE-PPP-NNNNNNN).'
      );
    }
    return { timbradoId: null, timbradoNumber: manualTim, remisionNumber: vCheck.formatted };
  }

  async listRemisionNotes(ctx: Mod02Context): Promise<InvPyRemisionNoteDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM inv_py_remision_notes WHERE company_id = $1 ORDER BY remision_id DESC LIMIT 80`,
        [ctx.companyId]
      );
      const ids = res.rows.map((r) => Number(r.remision_id));
      const linesRes = ids.length
        ? await client.query(
            `SELECT * FROM inv_py_remision_lines WHERE company_id = $1 AND remision_id = ANY($2::BIGINT[]) ORDER BY remision_id, line_num`,
            [ctx.companyId, ids]
          )
        : { rows: [] as Array<Record<string, unknown>> };
      return this.mapRemisionNotes(res.rows, linesRes.rows);
    });
  }

  async createRemisionNote(
    ctx: Mod02Context,
    input: {
      issueDate?: string;
      transferStartDate?: string;
      transferEndDate?: string;
      reasonCode: string;
      timbradoId?: number | null;
      timbradoNumber?: string | null;
      remisionNumber?: string | null;
      establishmentCode?: string;
      emissionPointCode?: string;
      originWarehouseId?: number | null;
      destWarehouseId?: number | null;
      originDepartmentCode?: number;
      originAddress?: string;
      destDepartmentCode?: number;
      destAddress?: string;
      recipientBpId?: number | null;
      recipientTaxId?: string | null;
      recipientName?: string | null;
      carrierTaxId?: string | null;
      carrierName?: string | null;
      driverDocNumber: string;
      driverName: string;
      vehiclePlate: string;
      trailerPlate?: string | null;
      linkedTransferEntry?: number | null;
      remarks?: string | null;
      lines?: Array<{
        itemId?: number | null;
        itemCode?: string;
        description?: string;
        sifenUomCode?: string;
        uomCode?: string;
        ncmCode?: string | null;
        quantity: number | string;
      }>;
    }
  ): Promise<InvPyRemisionNoteDto> {
    await this.ensureSeedData(ctx);
    const created = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const today = new Date().toISOString().slice(0, 10);
      const issueDate = (input.issueDate ?? today).slice(0, 10);
      const transferStartDate = (input.transferStartDate ?? issueDate).slice(0, 10);
      const transferEndDate = (input.transferEndDate ?? transferStartDate).slice(0, 10);

      let originWarehouseId = input.originWarehouseId ?? null;
      let destWarehouseId = input.destWarehouseId ?? null;
      let resolvedLines = [...(input.lines ?? [])];

      if (input.linkedTransferEntry) {
        const trfRes = await client.query(
          `SELECT doc_entry, from_warehouse_id, to_warehouse_id FROM inv_stock_transfers WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
          [ctx.companyId, input.linkedTransferEntry]
        );
        if (!trfRes.rows.length) {
          throw new Mod09ApiError(
            404,
            'INV_TRANSFER_NOT_FOUND',
            `Transferencia de Stock #${input.linkedTransferEntry} no encontrada.`
          );
        }
        originWarehouseId = originWarehouseId ?? Number(trfRes.rows[0].from_warehouse_id);
        destWarehouseId = destWarehouseId ?? Number(trfRes.rows[0].to_warehouse_id);

        if (resolvedLines.length === 0) {
          const tlRes = await client.query(
            `SELECT l.item_id, i.item_code, i.item_name, i.ncm_code, i.sifen_uom_code, u.uom_code, l.quantity
             FROM inv_stock_transfer_lines l
             JOIN inv_items i ON i.item_id = l.item_id
             LEFT JOIN inv_uoms u ON u.uom_id = l.uom_id
             WHERE l.company_id = $1 AND l.doc_entry = $2
             ORDER BY l.line_num`,
            [ctx.companyId, input.linkedTransferEntry]
          );
          resolvedLines = tlRes.rows.map((r) => ({
            itemId: Number(r.item_id),
            itemCode: String(r.item_code),
            description: String(r.item_name),
            sifenUomCode: String(r.sifen_uom_code ?? '77'),
            uomCode: String(r.uom_code ?? 'UN'),
            ncmCode: r.ncm_code ? String(r.ncm_code) : null,
            quantity: Number(r.quantity),
          }));
        }
      }

      let originDept = input.originDepartmentCode;
      let originAddr = input.originAddress?.trim() ?? '';
      if (originWarehouseId) {
        const ow = await client.query(
          `SELECT department_code, city_name, street_address, name FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2 LIMIT 1`,
          [ctx.companyId, originWarehouseId]
        );
        if (ow.rows.length > 0) {
          originDept = originDept ?? Number(ow.rows[0].department_code ?? 1);
          if (!originAddr) {
            originAddr =
              String(ow.rows[0].street_address || ow.rows[0].city_name || ow.rows[0].name).trim();
          }
        }
      }

      let destDept = input.destDepartmentCode;
      let destAddr = input.destAddress?.trim() ?? '';
      if (destWarehouseId) {
        const dw = await client.query(
          `SELECT department_code, city_name, street_address, name FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2 LIMIT 1`,
          [ctx.companyId, destWarehouseId]
        );
        if (dw.rows.length > 0) {
          destDept = destDept ?? Number(dw.rows[0].department_code ?? 1);
          if (!destAddr) {
            destAddr =
              String(dw.rows[0].street_address || dw.rows[0].city_name || dw.rows[0].name).trim();
          }
        }
      }

      const finalOriginDept = Number(originDept ?? 1);
      const finalDestDept = Number(destDept ?? 1);
      const valCheck = validateParaguayRemisionInput({
        reasonCode: input.reasonCode,
        originDepartmentCode: finalOriginDept,
        originAddress: originAddr,
        destDepartmentCode: finalDestDept,
        destAddress: destAddr,
        driverName: input.driverName,
        driverDocNumber: input.driverDocNumber,
        vehiclePlate: input.vehiclePlate,
        transferStartDate,
        transferEndDate,
      });
      if (!valCheck.valid) {
        throw new Mod09ApiError(422, 'INV_INVALID_REMISION', valCheck.error ?? 'Datos de remisión inválidos.');
      }

      if (resolvedLines.length === 0) {
        throw new Mod09ApiError(
          422,
          'INV_REMISION_EMPTY_LINES',
          'La Nota de Remisión debe incluir al menos un ítem con cantidad positiva.'
        );
      }

      const hydratedLines: Array<{
        itemId: number | null;
        itemCode: string;
        description: string;
        sifenUomCode: string;
        uomCode: string;
        ncmCode: string | null;
        quantity: number;
      }> = [];

      for (const l of resolvedLines) {
        const qty = Number(l.quantity);
        if (!Number.isFinite(qty) || qty <= 0) {
          throw new Mod09ApiError(422, 'INV_INVALID_REMISION_QTY', 'Todas las cantidades de la remisión deben ser mayores a cero.');
        }
        let itemRow: Record<string, unknown> | null = null;
        if (l.itemId) {
          const ir = await client.query(
            `SELECT i.*, u.uom_code FROM inv_items i LEFT JOIN inv_uoms u ON u.uom_id = i.inv_uom_id WHERE i.company_id = $1 AND i.item_id = $2 LIMIT 1`,
            [ctx.companyId, l.itemId]
          );
          if (ir.rows.length > 0) itemRow = ir.rows[0];
        } else if (l.itemCode) {
          const ir = await client.query(
            `SELECT i.*, u.uom_code FROM inv_items i LEFT JOIN inv_uoms u ON u.uom_id = i.inv_uom_id WHERE i.company_id = $1 AND i.item_code = $2 LIMIT 1`,
            [ctx.companyId, l.itemCode.trim()]
          );
          if (ir.rows.length > 0) itemRow = ir.rows[0];
        }

        let cleanNcm: string | null = l.ncmCode ?? (itemRow?.ncm_code ? String(itemRow.ncm_code) : null);
        if (cleanNcm && cleanNcm.trim() !== '') {
          const ncmVal = validateParaguayNcmCode(cleanNcm);
          if (!ncmVal.valid) {
            throw new Mod09ApiError(422, 'INV_INVALID_NCM_CODE', ncmVal.error ?? 'Partida NCM inválida en línea de remisión.');
          }
          cleanNcm = ncmVal.formatted;
        } else {
          cleanNcm = null;
        }

        const itemCode = (l.itemCode ?? (itemRow ? String(itemRow.item_code) : '')).trim();
        const description = (l.description ?? (itemRow ? String(itemRow.item_name) : '')).trim();
        if (!itemCode || !description) {
          throw new Mod09ApiError(422, 'INV_INVALID_REMISION_LINE', 'Cada línea de remisión requiere código y descripción.');
        }
        const uomCode = (l.uomCode ?? (itemRow?.uom_code ? String(itemRow.uom_code) : 'UN')).trim();
        const sifenUomCode =
          l.sifenUomCode?.trim() ||
          (itemRow?.sifen_uom_code ? String(itemRow.sifen_uom_code) : resolveSifenUomCode(uomCode));

        hydratedLines.push({
          itemId: itemRow ? Number(itemRow.item_id) : (l.itemId ?? null),
          itemCode,
          description,
          sifenUomCode,
          uomCode,
          ncmCode: cleanNcm,
          quantity: qty,
        });
      }

      const timbrado = await this.resolveMod01RemisionTimbradoInTx(client, ctx, {
        asOfDate: issueDate,
        timbradoId: input.timbradoId ?? null,
        timbradoNumber: input.timbradoNumber ?? null,
        remisionNumber: input.remisionNumber ?? null,
        establishmentCode: input.establishmentCode,
        emissionPointCode: input.emissionPointCode,
      });

      const hdrIns = await client.query(
        `INSERT INTO inv_py_remision_notes (
           company_id, remision_number, timbrado_number, timbrado_id,
           issue_date, transfer_start_date, transfer_end_date, reason_code,
           origin_warehouse_id, dest_warehouse_id,
           origin_department_code, origin_address, dest_department_code, dest_address,
           recipient_bp_id, recipient_tax_id, recipient_name,
           carrier_tax_id, carrier_name, driver_doc_number, driver_name,
           vehicle_plate, trailer_plate, linked_transfer_entry,
           status, remarks, created_by
         ) VALUES (
           $1, $2, $3, $4,
           $5::DATE, $6::DATE, $7::DATE, $8,
           $9, $10,
           $11, $12, $13, $14,
           $15, $16, $17,
           $18, $19, $20, $21,
           $22, $23, $24,
           'EMITIDA', $25, $26
         ) RETURNING *`,
        [
          ctx.companyId,
          timbrado.remisionNumber,
          timbrado.timbradoNumber,
          timbrado.timbradoId,
          issueDate,
          transferStartDate,
          transferEndDate,
          input.reasonCode,
          originWarehouseId,
          destWarehouseId,
          finalOriginDept,
          originAddr,
          finalDestDept,
          destAddr,
          input.recipientBpId ?? null,
          input.recipientTaxId?.trim() || null,
          input.recipientName?.trim() || null,
          input.carrierTaxId?.trim() || null,
          input.carrierName?.trim() || null,
          input.driverDocNumber.replace(/\D/g, ''),
          input.driverName.trim(),
          input.vehiclePlate.trim().toUpperCase(),
          input.trailerPlate ? input.trailerPlate.trim().toUpperCase() : null,
          input.linkedTransferEntry ?? null,
          input.remarks?.trim() || null,
          ctx.userId,
        ]
      );
      const remId = Number(hdrIns.rows[0].remision_id);
      const insertedLines: Array<Record<string, unknown>> = [];

      for (let idx = 0; idx < hydratedLines.length; idx += 1) {
        const l = hydratedLines[idx];
        const lRes = await client.query(
          `INSERT INTO inv_py_remision_lines (
             remision_id, line_num, company_id, item_id, item_code,
             description, sifen_uom_code, uom_code, ncm_code, quantity
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING *`,
          [
            remId,
            idx + 1,
            ctx.companyId,
            l.itemId,
            l.itemCode,
            l.description,
            l.sifenUomCode,
            l.uomCode,
            l.ncmCode,
            l.quantity,
          ]
        );
        insertedLines.push(lRes.rows[0]);
      }

      return this.mapRemisionNotes([hdrIns.rows[0]], insertedLines)[0];
    });

    try {
      const { getSifenService } = await import('@/modules/sifen/sifen-http');
      await getSifenService().autoEmitSifenIfElectronic(ctx, {
        sourceModule: 'MOD09',
        sourceObjType: 67,
        sourceDocEntry: created.remisionId,
        docTypeCode: 'NRE',
        timbradoId: created.timbradoId,
        timbradoNumber: created.timbradoNumber,
      });
    } catch {
      // No bloquea la remisión si el certificado offline no está disponible
    }
    return created;
  }

  async updateRemisionStatus(
    ctx: Mod02Context,
    remisionId: number,
    status: 'EMITIDA' | 'EN_TRANSITO' | 'ENTREGADA' | 'ANULADA',
    remarks?: string
  ): Promise<InvPyRemisionNoteDto> {
    await this.ensureSeedData(ctx);
    const validStatuses = ['EMITIDA', 'EN_TRANSITO', 'ENTREGADA', 'ANULADA'];
    if (!validStatuses.includes(status)) {
      throw new Mod09ApiError(422, 'INV_INVALID_REMISION_STATUS', `Estado de remisión '${status}' inválido.`);
    }
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const curRes = await client.query(
        `SELECT * FROM inv_py_remision_notes WHERE company_id = $1 AND remision_id = $2 FOR UPDATE`,
        [ctx.companyId, remisionId]
      );
      if (!curRes.rows.length) {
        throw new Mod09ApiError(404, 'INV_REMISION_NOT_FOUND', `Nota de Remisión #${remisionId} no encontrada.`);
      }
      const cur = curRes.rows[0];
      if (String(cur.status) === 'ANULADA' && status !== 'ANULADA') {
        throw new Mod09ApiError(
          409,
          'INV_REMISION_CANCELLED',
          `No se puede reactivar una Nota de Remisión ANULADA (#${remisionId}).`
        );
      }
      const updRes = await client.query(
        `UPDATE inv_py_remision_notes
         SET status = $3,
             remarks = COALESCE(NULLIF($4, ''), remarks)
         WHERE company_id = $1 AND remision_id = $2
         RETURNING *`,
        [ctx.companyId, remisionId, status, remarks?.trim() ?? null]
      );
      const linesRes = await client.query(
        `SELECT * FROM inv_py_remision_lines WHERE company_id = $1 AND remision_id = $2 ORDER BY line_num`,
        [ctx.companyId, remisionId]
      );
      return this.mapRemisionNotes([updRes.rows[0]], linesRes.rows)[0];
    });
  }

  // --------------------------------------------------------------------------
  // Inventory Reports (Historical Audit Reconciled to GL, Valuation Sim, Status, Ley 1034/83)
  // --------------------------------------------------------------------------
  async runInventoryReport(
    ctx: Mod02Context,
    type:
      | 'historical-audit'
      | 'valuation-simulation'
      | 'stock-status'
      | 'kardex'
      | 'bin-content'
      | 'expiring-batches'
      | 'abc-inactive'
      | 'libro-inventario-ley1034',
    params?: { asOfDate?: string; itemId?: number; warehouseId?: number; daysAhead?: number }
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (type === 'libro-inventario-ley1034') {
        const asOf = params?.asOfDate ?? new Date().toISOString().slice(0, 10);
        const rowsRes = await client.query(
          `SELECT i.item_id, i.item_code, i.item_name, i.ncm_code, i.sifen_uom_code,
                  COALESCE(u.uom_code, 'UN') AS uom_code, i.valuation_method,
                  w.warehouse_code, a.gl_account_code,
                  SUM(a.in_qty - a.out_qty)::NUMERIC(19,4) AS qty_as_of,
                  CASE
                    WHEN SUM(a.in_qty - a.out_qty) > 0
                      THEN ROUND(SUM(a.trans_value_lc) / SUM(a.in_qty - a.out_qty), 4)
                    ELSE 0
                  END::NUMERIC(19,4) AS unit_cost_lc,
                  SUM(a.trans_value_lc)::NUMERIC(19,2) AS value_as_of_lc
           FROM inv_audit_log a
           JOIN inv_items i ON i.item_id = a.item_id
           LEFT JOIN inv_uoms u ON u.uom_id = i.inv_uom_id
           JOIN inv_warehouses w ON w.warehouse_id = a.warehouse_id
           WHERE a.company_id = $1 AND a.posting_date <= $2::DATE
           GROUP BY i.item_id, i.item_code, i.item_name, i.ncm_code, i.sifen_uom_code,
                    u.uom_code, i.valuation_method, w.warehouse_code, a.gl_account_code
           HAVING SUM(a.in_qty - a.out_qty) <> 0 OR SUM(a.trans_value_lc) <> 0
           ORDER BY i.item_code, w.warehouse_code`,
          [ctx.companyId, asOf]
        );
        let bookTotalLc = ErpDecimal.zero(2);
        for (const r of rowsRes.rows) {
          bookTotalLc = bookTotalLc.add(ErpDecimal.from(String(r.value_as_of_lc), 2));
        }
        const glRes = await client.query(
          `SELECT COALESCE(SUM(jl.debit_lc - jl.credit_lc), 0)::NUMERIC(19,2) AS gl_bal
           FROM fin_journal_entry_lines jl
           JOIN fin_journal_entries je ON je.trans_id = jl.trans_id AND je.company_id = jl.company_id
           JOIN fin_chart_of_accounts a ON a.account_id = jl.account_id AND a.company_id = jl.company_id
           WHERE jl.company_id = $1 AND je.posting_date <= $2::DATE AND a.account_code LIKE '1.1.04.%'`,
          [ctx.companyId, asOf]
        );
        const glBalanceLc = ErpDecimal.from(String(glRes.rows[0]?.gl_bal ?? '0.00'), 2);
        return {
          reportType: type,
          legalBasis:
            'Ley N.° 1.034/83 Del Comerciante Art. 74-78 y Ley N.° 6.380/2019 IRE (Costo Promedio Ponderado / FIFO)',
          asOfDate: asOf,
          rows: rowsRes.rows,
          bookTotalValueLc: bookTotalLc.toFixed(2),
          glInventoryBalanceLc: glBalanceLc.toFixed(2),
          reconciliationDiffLc: bookTotalLc.sub(glBalanceLc).toFixed(2),
        };
      }

      if (type === 'historical-audit') {
        const asOf = params?.asOfDate ?? new Date().toISOString().slice(0, 10);
        const rowsRes = await client.query(
          `SELECT i.item_id, i.item_code, i.item_name, w.warehouse_code, a.gl_account_code,
                  SUM(a.in_qty - a.out_qty)::NUMERIC(19,4) AS qty_as_of,
                  SUM(a.trans_value_lc)::NUMERIC(19,4) AS value_as_of_lc
           FROM inv_audit_log a
           JOIN inv_items i ON i.item_id = a.item_id
           JOIN inv_warehouses w ON w.warehouse_id = a.warehouse_id
           WHERE a.company_id = $1 AND a.posting_date <= $2::DATE
           GROUP BY i.item_id, i.item_code, i.item_name, w.warehouse_code, a.gl_account_code
           HAVING SUM(a.in_qty - a.out_qty) <> 0 OR SUM(a.trans_value_lc) <> 0
           ORDER BY i.item_code, w.warehouse_code`,
          [ctx.companyId, asOf]
        );

        let auditTotalLc = ErpDecimal.zero(2);
        const acctCodesSet = new Set<string>(['1.1.04.001']);
        for (const r of rowsRes.rows) {
          auditTotalLc = auditTotalLc.add(ErpDecimal.from(String(r.value_as_of_lc), 2));
          acctCodesSet.add(String(r.gl_account_code));
        }
        const acctCodes = Array.from(acctCodesSet);
        const glRes = await client.query(
          `SELECT COALESCE(SUM(jl.debit_lc - jl.credit_lc), 0)::NUMERIC(19,2) AS gl_bal
           FROM fin_journal_entry_lines jl
           JOIN fin_journal_entries je ON je.trans_id = jl.trans_id AND je.company_id = jl.company_id
           JOIN fin_chart_of_accounts a ON a.account_id = jl.account_id AND a.company_id = jl.company_id
           WHERE jl.company_id = $1 AND je.posting_date <= $2::DATE AND a.account_code = ANY($3::TEXT[])`,
          [ctx.companyId, asOf, acctCodes]
        );
        const glBalanceLc = ErpDecimal.from(String(glRes.rows[0]?.gl_bal ?? '0.00'), 2);
        return {
          reportType: type,
          asOfDate: asOf,
          rows: rowsRes.rows,
          auditTotalValueLc: auditTotalLc.toFixed(2),
          glAccountBalanceLc: glBalanceLc.toFixed(2),
          reconciliationDiffLc: auditTotalLc.sub(glBalanceLc).toFixed(2),
        };
      }

      if (type === 'valuation-simulation') {
        const res = await client.query(
          `SELECT i.item_code, i.item_name, i.valuation_method,
                  SUM(s.in_stock_qty)::NUMERIC(19,4) AS total_qty,
                  SUM(s.stock_value_lc)::NUMERIC(19,2) AS book_value_lc,
                  COALESCE((SELECT SUM(fl.open_value_lc) FROM inv_fifo_layers fl WHERE fl.company_id = $1 AND fl.item_id = i.item_id AND fl.is_closed = FALSE), 0)::NUMERIC(19,2) AS fifo_sim_value_lc
           FROM inv_item_warehouse_stock s
           JOIN inv_items i ON i.item_id = s.item_id
           WHERE s.company_id = $1
           GROUP BY i.item_id, i.item_code, i.item_name, i.valuation_method
           ORDER BY i.item_code`,
          [ctx.companyId]
        );
        return { reportType: type, rows: res.rows };
      }

      if (type === 'bin-content') {
        const res = await client.query(
          `SELECT b.bin_code, w.warehouse_code, i.item_code, i.item_name, bs.on_hand_qty
           FROM inv_bin_stock bs
           JOIN inv_bin_locations b ON b.bin_id = bs.bin_id
           JOIN inv_warehouses w ON w.warehouse_id = bs.warehouse_id
           JOIN inv_items i ON i.item_id = bs.item_id
           WHERE bs.company_id = $1 AND bs.on_hand_qty > 0
           ORDER BY w.warehouse_code, b.bin_code, i.item_code`,
          [ctx.companyId]
        );
        return { reportType: type, rows: res.rows };
      }

      if (type === 'expiring-batches') {
        const days = Number(params?.daysAhead ?? 60);
        const res = await client.query(
          `SELECT b.batch_number, i.item_code, i.item_name, b.status, b.expiration_date,
                  COALESCE(SUM(bs.on_hand_qty), 0)::NUMERIC(19,4) AS on_hand_qty
           FROM inv_batches b
           JOIN inv_items i ON i.item_id = b.item_id
           LEFT JOIN inv_batch_stock bs ON bs.batch_id = b.batch_id
           WHERE b.company_id = $1 AND b.expiration_date IS NOT NULL
             AND b.expiration_date <= (CURRENT_DATE + ($2 || ' days')::INTERVAL)::DATE
           GROUP BY b.batch_id, b.batch_number, i.item_code, i.item_name, b.status, b.expiration_date
           ORDER BY b.expiration_date ASC`,
          [ctx.companyId, days]
        );
        return { reportType: type, rows: res.rows };
      }

      if (type === 'kardex') {
        const res = await client.query(
          `SELECT a.*, w.warehouse_code FROM inv_audit_log a
           JOIN inv_warehouses w ON w.warehouse_id = a.warehouse_id
           WHERE a.company_id = $1
           ORDER BY a.posting_date DESC, a.audit_id DESC LIMIT 200`,
          [ctx.companyId]
        );
        return { reportType: type, rows: res.rows };
      }

      // stock-status or abc-inactive
      const res = await client.query(
        `SELECT i.item_code, i.item_name, w.warehouse_code, s.in_stock_qty, s.committed_qty,
                s.ordered_qty, (s.in_stock_qty - s.committed_qty + s.ordered_qty) AS available_qty,
                s.avg_unit_cost_lc, s.stock_value_lc
         FROM inv_item_warehouse_stock s
         JOIN inv_items i ON i.item_id = s.item_id
         JOIN inv_warehouses w ON w.warehouse_id = s.warehouse_id
         WHERE s.company_id = $1
         ORDER BY s.stock_value_lc DESC, i.item_code`,
        [ctx.companyId]
      );
      return { reportType: type, rows: res.rows };
    });
  }
}
