import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import { isDemoSeedingAllowed } from '@/lib/demo-mode';
import {
  computeParaguayAutofactura2026,
  computeParaguayImportClearance2026,
  validateParaguayPartnerIdentity,
  validateParaguayVoucherNumber,
  validateSofiaDispatchNumber,
  validateTimbradoNumber,
} from '@/lib/paraguay-catalog-2026';
import {
  allocatePyTimbradoInTx,
  PyTimbradoDomainError,
} from '@/modules/administration/py-timbrado-allocator';
import { nextAtomicDocNumInTx } from '@/modules/shared/erp-doc-sequence';
import {
  getCompanyFinanceSettingsInTx,
  getMod02Pool,
  isoDate,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod02FixedAssetsPgService } from '@/modules/finance/mod02-fixed-assets.service';
import {
  mirrorStockDeltaToMod09InTx,
  mirrorValueRevaluationToMod09InTx,
  syncMod09CatalogToOperationalInTx,
} from '@/modules/inventory/mod09-operational-sync';
import {
  computeGrpoToInvoiceVariance,
  computeLandedCostsAllocation,
  computeRfqComparisonMatrix,
  Mod06ApiError,
  type LandedCostAllocMethod,
  type PyAutofacturaCreateInput,
  type PyCustomsImportClearanceInput,
  type RfqComparisonQuoteRow,
} from './mod06-shared';

let mod06SchemaInitPromise: Promise<void> | null = null;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function todayPlusDaysIso(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

export interface Mod06JeLineDraft {
  accountCode: string;
  bpId?: number | null;
  debitLc: string;
  creditLc: string;
  lineMemo?: string;
  taxCode?: string | null;
  dim1Code?: string | null;
  projectCode?: string | null;
}

export class Mod06PurchasingPgService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;
  private readonly fixedAssets: Mod02FixedAssetsPgService;

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
    this.finance = new Mod02FinancePgService(this.pool);
    this.fixedAssets = new Mod02FixedAssetsPgService(this.finance, this.pool);
  }

  getPool(): Pool {
    return this.pool;
  }

  async ensureMod06SchemaInitialized(): Promise<void> {
    if (!mod06SchemaInitPromise) {
      mod06SchemaInitPromise = (async () => {
        const chk = await this.pool.query(
          `SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'pur_landed_costs' AND column_name = 'sofia_dispatch_number'
           LIMIT 1`
        );
        if (chk.rows.length > 0) return;
        const ddl = readBootstrapSqlOrThrow(
          'prisma/erp_mod06_purchasing.sql',
          'tablas Compras (Mod 06)'
        );
        await this.pool.query(ddl);
      })().catch((err) => {
        mod06SchemaInitPromise = null;
        throw err;
      });
    }
    await mod06SchemaInitPromise;
  }

  async ensureCompanyPurchasingBootstrapped(ctx: Mod02Context): Promise<void> {
    await this.ensureMod06SchemaInitialized();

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
      const pLiab = await findParent('2.0.00.000');
      const pCogs = await findParent('5.0.00.000');
      const pExp = await findParent('6.0.00.000');

      const requiredAccounts: Array<{
        code: string;
        name: string;
        parentId: number | null;
        drawer: string;
        type: 'OTHER' | 'EXPENSE' | 'REVENUE';
        currency: string;
        isControl?: boolean;
        controlBpType?: 'VENDOR' | 'CUSTOMER' | null;
        isTax?: boolean;
      }> = [
        {
          code: '1.1.04.001',
          name: 'Mercaderías / Inventario General',
          parentId: pAssets,
          drawer: 'ASSETS',
          type: 'OTHER',
          currency: 'LOCAL',
        },
        {
          code: '1.1.05.001',
          name: 'IVA Crédito Fiscal 10%',
          parentId: pAssets,
          drawer: 'ASSETS',
          type: 'OTHER',
          currency: 'ALL',
          isTax: true,
        },
        {
          code: '1.1.05.002',
          name: 'IVA Crédito Fiscal 5%',
          parentId: pAssets,
          drawer: 'ASSETS',
          type: 'OTHER',
          currency: 'ALL',
          isTax: true,
        },
        {
          code: '1.1.05.004',
          name: 'Anticipos IRE Importación DNA',
          parentId: pAssets,
          drawer: 'ASSETS',
          type: 'OTHER',
          currency: 'ALL',
          isTax: true,
        },
        {
          code: '1.1.06.001',
          name: 'Anticipos a Proveedores',
          parentId: pAssets,
          drawer: 'ASSETS',
          type: 'OTHER',
          currency: 'ALL',
        },
        {
          code: '1.1.06.002',
          name: 'IVA Crédito Fiscal Anticipos Proveedores',
          parentId: pAssets,
          drawer: 'ASSETS',
          type: 'OTHER',
          currency: 'ALL',
          isTax: true,
        },
        {
          code: '2.1.01.001',
          name: 'Proveedores Control',
          parentId: pLiab,
          drawer: 'LIABILITIES',
          type: 'OTHER',
          currency: 'ALL',
          isControl: true,
          controlBpType: 'VENDOR',
        },
        {
          code: '2.1.06.001',
          name: 'Retenciones a Proveedores por Pagar',
          parentId: pLiab,
          drawer: 'LIABILITIES',
          type: 'OTHER',
          currency: 'ALL',
          isTax: true,
        },
        {
          code: '2.1.06.002',
          name: 'Retenciones IRE por Pagar (Autofacturas y Ley 6380)',
          parentId: pLiab,
          drawer: 'LIABILITIES',
          type: 'OTHER',
          currency: 'ALL',
          isTax: true,
        },
        {
          code: '2.1.05.004',
          name: 'Retenciones de IVA a Depositar (Tesakã)',
          parentId: pLiab,
          drawer: 'LIABILITIES',
          type: 'OTHER',
          currency: 'ALL',
          isTax: true,
        },
        {
          code: '2.1.05.007',
          name: 'Retenciones INR a Depositar (No Residentes)',
          parentId: pLiab,
          drawer: 'LIABILITIES',
          type: 'OTHER',
          currency: 'ALL',
          isTax: true,
        },
        {
          code: '2.1.09.001',
          name: 'Dotación Compras (GR/IR Clearing)',
          parentId: pLiab,
          drawer: 'LIABILITIES',
          type: 'OTHER',
          currency: 'ALL',
        },
        {
          code: '2.1.09.002',
          name: 'Puente Costos de Importación / Fletes',
          parentId: pLiab,
          drawer: 'LIABILITIES',
          type: 'OTHER',
          currency: 'ALL',
        },
        {
          code: '2.1.09.003',
          name: 'Puente Derechos Aduaneros',
          parentId: pLiab,
          drawer: 'LIABILITIES',
          type: 'OTHER',
          currency: 'ALL',
        },
        {
          code: '5.1.02.001',
          name: 'Diferencia de Precio y Varianza Compras',
          parentId: pCogs,
          drawer: 'COST_OF_SALES',
          type: 'EXPENSE',
          currency: 'ALL',
        },
        {
          code: '6.1.03.001',
          name: 'Gastos Generales y Servicios de Proveedores',
          parentId: pExp,
          drawer: 'EXPENSES',
          type: 'EXPENSE',
          currency: 'ALL',
        },
      ];

      for (const a of requiredAccounts) {
        await client.query(
          `INSERT INTO fin_chart_of_accounts (
             company_id, account_code, format_code, name, parent_account_id,
             drawer_code, level_num, is_postable, account_type, currency_code,
             is_control_account, control_bp_type, is_tax_account
           ) VALUES ($1, $2::erp_code, $2::varchar, $3, $4, $5, 2, TRUE, $6, $7, $8, $9, $10)
           ON CONFLICT (company_id, account_code) DO UPDATE
             SET currency_code = CASE WHEN EXCLUDED.currency_code = 'ALL' THEN 'ALL' ELSE fin_chart_of_accounts.currency_code END`,
          [
            ctx.companyId,
            a.code,
            a.name,
            a.parentId,
            a.drawer,
            a.type,
            a.currency,
            Boolean(a.isControl),
            a.controlBpType ?? null,
            Boolean(a.isTax),
          ]
        );
      }

      // Asegurar impuestos base de compras sin pisar tasas custom (como IVA10_ND50)
      await client.query(
        `INSERT INTO adm_tax_codes (company_id, tax_code, name, rate_pct, tax_type, tax_account_code, non_deductible_pct)
         VALUES
           ($1, 'IVA10', 'IVA Compras 10%', 10.000000, 'PURCH', '1.1.05.001', 0),
           ($1, 'IVA5', 'IVA Compras 5%', 5.000000, 'PURCH', '1.1.05.002', 0),
           ($1, 'EXENTO', 'Exento / Zona Franca 0%', 0.000000, 'PURCH', '1.1.05.001', 0)
         ON CONFLICT (company_id, tax_code) DO NOTHING`,
        [ctx.companyId]
      );

      // Códigos de retención Paraguay por defecto (IVA, Autofactura IRE y No Residentes INR)
      await client.query(
        `INSERT INTO pur_wht_codes (company_id, code, name, category, base_type, rate_pct, threshold_amount_lc, gl_account_code)
         VALUES
           ($1, 'RET-IVA-30', 'Retención IVA 30% s/ IVA Facturado', 'INVOICE', 'VAT', 30.000000, 0, '2.1.06.001'),
           ($1, 'RET-IVA-70', 'Retención IVA 70% s/ IVA Servicios', 'INVOICE', 'VAT', 70.000000, 0, '2.1.06.001'),
           ($1, 'RET-IVA-100', 'Retención IVA 100% No Domiciliados / Digitales', 'INVOICE', 'VAT', 100.000000, 0, '2.1.05.004'),
           ($1, 'RET-IRE-2', 'Retención IRE 2% s/ Neto Gravado', 'INVOICE', 'NET', 2.000000, 5000000, '2.1.06.002'),
           ($1, 'RET-IRE-3-AF', 'Retención IRE 3% Autofactura Pequeño Productor', 'INVOICE', 'NET', 3.000000, 0, '2.1.06.002'),
           ($1, 'RET-IRE-45-AF', 'Retención IRE 4,5% Autofactura Régimen General', 'INVOICE', 'NET', 4.500000, 0, '2.1.06.002'),
           ($1, 'RET-INR-30', 'Retención INR Base Presunta 30% (4,5% efectivo)', 'INVOICE', 'NET', 4.500000, 0, '2.1.05.007'),
           ($1, 'RET-INR-50', 'Retención INR Base Presunta 50% (7,5% efectivo)', 'INVOICE', 'NET', 7.500000, 0, '2.1.05.007'),
           ($1, 'RET-INR-70', 'Retención INR Base Presunta 70% (10,5% efectivo)', 'INVOICE', 'NET', 10.500000, 0, '2.1.05.007'),
           ($1, 'RET-INR-100', 'Retención INR Base Presunta 100% (15% efectivo)', 'INVOICE', 'NET', 15.000000, 0, '2.1.05.007')
         ON CONFLICT (company_id, code) DO NOTHING`,
        [ctx.companyId]
      );

      // Tipos de gastos de importación (Landed Costs + SOFIA/DNA)
      await client.query(
        `INSERT INTO pur_landed_cost_types (company_id, code, name, default_alloc_method, clearing_account_code, include_for_customs_def)
         VALUES
           ($1, 'FLETE-INT', 'Flete Marítimo / Internacional', 'CASH_VALUE_BEFORE_CUSTOMS', '2.1.09.002', TRUE),
           ($1, 'SEGURO-INT', 'Seguro de Carga Internacional', 'CASH_VALUE_BEFORE_CUSTOMS', '2.1.09.002', TRUE),
           ($1, 'VALORACION-DNA', 'Servicio de Valoración Aduanera DNA (0,5%)', 'CASH_VALUE_BEFORE_CUSTOMS', '2.1.09.002', FALSE),
           ($1, 'CONSULAR-INDI', 'Arancel Consular y Tasa INDI (7%)', 'CASH_VALUE_BEFORE_CUSTOMS', '2.1.09.002', FALSE),
           ($1, 'DESPACHO-LOC', 'Honorarios Despacho y Acarreo Local', 'EQUAL', '2.1.09.002', FALSE),
           ($1, 'ALMACENAJE-PORT', 'Almacenaje Portuario y Gastos Terminal', 'VOLUME', '2.1.09.002', FALSE)
         ON CONFLICT (company_id, code) DO NOTHING`,
        [ctx.companyId]
      );

      // Sembrar proveedores realistas y ejemplo operativo inicial SOLO en modo demo permitido y GRUPO-IND-SUR-PY
      if (isDemoSeedingAllowed()) {
        const compRes = await client.query(
          `SELECT company_code FROM adm_companies WHERE company_id = $1`,
          [ctx.companyId]
        );
        if (String(compRes.rows[0]?.company_code ?? '') === 'GRUPO-IND-SUR-PY') {
          const vendCnt = await client.query(
            `SELECT COUNT(*)::INT AS cnt FROM bp_master WHERE company_id = $1 AND bp_type = 'VENDOR'`,
            [ctx.companyId]
          );
          if (Number(vendCnt.rows[0]?.cnt ?? 0) === 0) {
            const apCtrl = await findParent('2.1.01.001');
            for (const v of [
              { code: 'P-SUR-01', name: 'Importadora Industrial Mercosur S.A. (RUC 80019283-4)', cur: 'MULTI', tax: '80019283-4' },
              { code: 'P-SUR-02', name: 'Aceros & Bombas del Paraná S.R.L. (RUC 80033812-1)', cur: 'MULTI', tax: '80033812-1' },
              { code: 'P-SUR-03', name: 'Despachante & Logística Aduanera Paraguay S.A. (RUC 80054119-0)', cur: 'MULTI', tax: '80054119-0' },
              { code: 'P-SUR-04', name: 'Insumos Eléctricos Alto Paraná S.A. (RUC 80071204-8)', cur: 'LOCAL', tax: '80071204-8' },
            ]) {
              await client.query(
                `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code, control_account_id, tax_id)
                 VALUES ($1, $2, $3, 'VENDOR', $4, $5, $6)
                 ON CONFLICT (company_id, bp_code) DO NOTHING`,
                [ctx.companyId, v.code, v.name, v.cur, apCtrl, v.tax]
              );
            }
          }
        }
      }
    });

    if (!isDemoSeedingAllowed()) return;

    // Sembrar circuito P2P de ejemplo idempotente para GRUPO-IND-SUR-PY
    const isDemoCompany = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const compRes = await client.query(
        `SELECT company_code FROM adm_companies WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (String(compRes.rows[0]?.company_code ?? '') !== 'GRUPO-IND-SUR-PY') return false;
      const prCnt = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM pur_requests WHERE company_id = $1`,
        [ctx.companyId]
      );
      return Number(prCnt.rows[0]?.cnt ?? 0) === 0;
    });

    if (isDemoCompany) {
      await this.seedGrupoIndustrialSurP2pDemo(ctx);
    }
  }

  private async seedGrupoIndustrialSurP2pDemo(ctx: Mod02Context): Promise<void> {
    const req1 = await this.createRequest(ctx, {
      requesterName: 'Ingeniería Planta Villeta',
      departmentCode: 'PROD',
      postingDate: '2026-11-10',
      reqDate: '2026-11-18',
      currencyCode: 'PYG',
      remarks: 'Reposición planificada de stock industrial para cierre Q4',
      lines: [
        { itemCode: 'IND-001', quantity: '4', estUnitPriceFc: '8100000' },
        { itemCode: 'IND-002', quantity: '3', estUnitPriceFc: '11500000' },
      ],
    });

    await this.generateRfqBatchWizard(ctx, {
      rfqGroupNum: 'RFQ-2026-SUR-01',
      basePrDocEntry: req1.docEntry,
      vendorCodes: ['P-SUR-01', 'P-SUR-02', 'P-SUR-04'],
      postingDate: '2026-11-11',
      validUntil: '2026-11-25',
      reqDate: '2026-11-18',
      currencyCode: 'PYG',
      quoteOverrides: {
        'P-SUR-01': [
          { lineNum: 0, quotedUnitPriceFc: '7950000', leadTimeDays: 4 },
          { lineNum: 1, quotedUnitPriceFc: '11250000', leadTimeDays: 4 },
        ],
        'P-SUR-02': [
          { lineNum: 0, quotedUnitPriceFc: '8300000', leadTimeDays: 6 },
          { lineNum: 1, quotedUnitPriceFc: '10900000', leadTimeDays: 5 },
        ],
        'P-SUR-04': [
          { lineNum: 0, quotedUnitPriceFc: '8150000', leadTimeDays: 3 },
          { lineNum: 1, quotedUnitPriceFc: '11800000', leadTimeDays: 7 },
        ],
      },
    });
  }

  // --------------------------------------------------------------------------
  // Utilidades Internas de BD, Moneda, Numeración y Asientos Cuadrados LC/SC
  // --------------------------------------------------------------------------

  private async nextDocNumInTx(
    client: PoolClient,
    table: string,
    companyId: number
  ): Promise<number> {
    return nextAtomicDocNumInTx(client, {
      companyId,
      scopeKey: table,
      fallbackTable: table,
    });
  }

  private async resolveVendorInTx(
    client: PoolClient,
    companyId: number,
    bpRef: { bpId?: number | null; bpCode?: string | null }
  ): Promise<{ bpId: number; bpCode: string; bpName: string; currencyCode: string; taxId: string | null }> {
    let res;
    if (bpRef.bpId) {
      res = await client.query(
        `SELECT bp_id, bp_code, bp_name, bp_type, currency_code, tax_id, is_active, is_frozen
         FROM bp_master WHERE company_id = $1 AND bp_id = $2 LIMIT 1`,
        [companyId, bpRef.bpId]
      );
    } else if (bpRef.bpCode) {
      res = await client.query(
        `SELECT bp_id, bp_code, bp_name, bp_type, currency_code, tax_id, is_active, is_frozen
         FROM bp_master WHERE company_id = $1 AND bp_code = $2 LIMIT 1`,
        [companyId, bpRef.bpCode.trim()]
      );
    } else {
      throw new Mod06ApiError(400, 'PUR_VENDOR_REQUIRED', 'Debe especificar un proveedor (bpId o bpCode).');
    }

    if (!res.rows.length) {
      throw new Mod06ApiError(404, 'PUR_VENDOR_NOT_FOUND', 'Proveedor no encontrado.');
    }
    const row = res.rows[0];
    if (String(row.bp_type) !== 'VENDOR') {
      throw new Mod06ApiError(
        422,
        'PUR_BP_NOT_VENDOR',
        `El socio '${row.bp_code}' tiene tipo '${row.bp_type}'; solo se admiten socios VENDOR en Compras.`
      );
    }
    if (row.is_active === false || row.is_frozen === true) {
      throw new Mod06ApiError(
        422,
        'PUR_VENDOR_INACTIVE',
        `El proveedor '${row.bp_code}' se encuentra ${row.is_frozen ? 'congelado' : 'inactivo'} y no admite nuevas compras.`
      );
    }
    return {
      bpId: Number(row.bp_id),
      bpCode: String(row.bp_code),
      bpName: String(row.bp_name),
      currencyCode: String(row.currency_code).trim(),
      taxId: row.tax_id ? String(row.tax_id).trim() : null,
    };
  }

  private async resolveRateInTx(
    client: PoolClient,
    companyId: number,
    currencyCode: string,
    localCurrency: string,
    refDate: string,
    explicitRate?: string | number | null
  ): Promise<string> {
    const cur = currencyCode.trim().toUpperCase();
    const lc = localCurrency.trim().toUpperCase();
    if (cur === lc) return '1.00000000';
    if (explicitRate !== undefined && explicitRate !== null && Number(explicitRate) > 0) {
      return ErpDecimal.from(explicitRate, 8).toFixed(8);
    }
    const exact = await client.query(
      `SELECT rate FROM adm_exchange_rates
       WHERE company_id = $1 AND currency_code = $2::erp_currency AND rate_date <= $3::DATE
       ORDER BY rate_date DESC LIMIT 1`,
      [companyId, cur, refDate]
    );
    if (exact.rows.length) return String(exact.rows[0].rate);

    const anyLatest = await client.query(
      `SELECT rate FROM adm_exchange_rates
       WHERE company_id = $1 AND currency_code = $2::erp_currency
       ORDER BY rate_date DESC LIMIT 1`,
      [companyId, cur]
    );
    if (anyLatest.rows.length) return String(anyLatest.rows[0].rate);

    if (cur === 'USD' && lc === 'PYG') return '7550.00000000';
    if (cur === 'EUR' && lc === 'PYG') return '8200.00000000';
    return '1.00000000';
  }

  private async resolveItemInTx(
    client: PoolClient,
    companyId: number,
    itemRef: { itemId?: number | null; itemCode?: string | null },
    forUpdate = false
  ): Promise<{
    itemId: number;
    itemCode: string;
    name: string;
    unitMeasure: string;
    qtyOnHand: string;
    qtyOrdered: string;
    avgCostPyg: string;
    taxCode: string;
    taxRatePct: string;
    isFixedAsset: boolean;
    isVirtualAsset: boolean;
    faClassCode: string | null;
    overReceiptTolPct: string;
    dim1Code: string | null;
  } | null> {
    if (!itemRef.itemId && !itemRef.itemCode) return null;
    const lock = forUpdate ? 'FOR UPDATE' : '';
    let r = itemRef.itemId
      ? await client.query(
          `SELECT * FROM demo_items WHERE company_id = $1 AND item_id = $2 LIMIT 1 ${lock}`,
          [companyId, itemRef.itemId]
        )
      : await client.query(
          `SELECT * FROM demo_items WHERE company_id = $1 AND item_code = $2 LIMIT 1 ${lock}`,
          [companyId, String(itemRef.itemCode).trim()]
        );

    // Sincronización automática desde el Maestro de Inventario Mod 09 (inv_items) si se pasó itemCode
    if (!r.rows.length && itemRef.itemCode && (await this.tableExistsInTx(client, 'inv_items'))) {
      const invIt = await client.query(
        `SELECT i.item_code, i.item_name, i.default_tax_code, COALESCE(u.uom_code, 'UN') AS uom_code, i.is_fixed_asset
         FROM inv_items i
         LEFT JOIN inv_uoms u ON u.uom_id = i.inv_uom_id AND u.company_id = i.company_id
         WHERE i.company_id = $1 AND i.item_code = $2 LIMIT 1`,
        [companyId, String(itemRef.itemCode).trim()]
      );
      if (invIt.rows.length) {
        const src = invIt.rows[0];
        const tCode = String(src.default_tax_code ?? 'IVA10').toUpperCase();
        const tRate = tCode === 'EXENTO' ? '0' : tCode === 'IVA5' ? '5' : '10';
        await client.query(
          `INSERT INTO demo_items (company_id, item_code, name, unit_measure, tax_code, tax_rate_pct, is_fixed_asset)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (company_id, item_code) DO UPDATE SET name = EXCLUDED.name`,
          [
            companyId,
            String(src.item_code),
            String(src.item_name),
            String(src.uom_code),
            tCode,
            tRate,
            Boolean(src.is_fixed_asset),
          ]
        );
        r = await client.query(
          `SELECT * FROM demo_items WHERE company_id = $1 AND item_code = $2 LIMIT 1 ${lock}`,
          [companyId, String(src.item_code)]
        );
      }
    }

    if (!r.rows.length) {
      throw new Mod06ApiError(
        404,
        'PUR_ITEM_NOT_FOUND',
        `Artículo '${itemRef.itemCode ?? itemRef.itemId}' no encontrado.`
      );
    }
    const row = r.rows[0];
    return {
      itemId: Number(row.item_id),
      itemCode: String(row.item_code),
      name: String(row.name),
      unitMeasure: String(row.unit_measure ?? 'UN'),
      qtyOnHand: String(row.qty_on_hand ?? '0'),
      qtyOrdered: String(row.qty_ordered ?? '0'),
      avgCostPyg: String(row.avg_cost_pyg ?? '0'),
      taxCode: String(row.tax_code ?? 'IVA10'),
      taxRatePct: String(row.tax_rate_pct ?? '10'),
      isFixedAsset: Boolean(row.is_fixed_asset),
      isVirtualAsset: Boolean(row.is_virtual_asset),
      faClassCode: row.fa_class_code ? String(row.fa_class_code) : null,
      overReceiptTolPct: String(row.over_receipt_tolerance_pct ?? '0'),
      dim1Code: row.dim1_code ? String(row.dim1_code) : null,
    };
  }

  private async tableExistsInTx(client: PoolClient, tableName: string): Promise<boolean> {
    const r = await client.query(
      `SELECT to_regclass($1) AS tbl`,
      [`public.${tableName}`]
    );
    return r.rows[0]?.tbl !== null;
  }

  private async resolveMod01TimbradoForDocInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      docTypeCode: 'AFE' | 'NRE';
      asOfDate: string;
      timbradoId?: number | null;
      ownTimbradoNumber?: string | null;
      voucherNumber?: string | null;
      establishmentCode?: string;
      emissionPointCode?: string;
    }
  ): Promise<{ timbradoId: number | null; timbradoNumber: string; voucherNumber: string }> {
    const est = (input.establishmentCode ?? '001').trim().padStart(3, '0');
    const pun = (input.emissionPointCode ?? '001').trim().padStart(3, '0');

    if (!input.ownTimbradoNumber || input.timbradoId) {
      try {
        const alloc = await allocatePyTimbradoInTx(client, ctx, {
          docTypeCode: input.docTypeCode,
          asOfDate: input.asOfDate,
          timbradoId: input.timbradoId ?? null,
          establishmentCode: est,
          emissionPointCode: pun,
          manualVoucherNumber: input.voucherNumber?.trim() || null,
        });
        if (alloc) return alloc;
      } catch (err) {
        if (err instanceof PyTimbradoDomainError) {
          throw new Mod06ApiError(422, err.code, err.message);
        }
        throw err;
      }
    }

    const manualTim = (input.ownTimbradoNumber ?? '').trim();
    const manualNum = (input.voucherNumber ?? '').trim();
    if (!manualTim || !validateTimbradoNumber(manualTim)) {
      throw new Mod06ApiError(
        422,
        'PUR_AUTOFACTURA_TIMBRADO_REQUIRED',
        'Debe registrar un Timbrado DNIT (8 dígitos) vigente para Autofactura (AFE) en Administración o ingresarlo manualmente.'
      );
    }
    const vCheck = validateParaguayVoucherNumber(manualNum);
    if (!vCheck.valid) {
      throw new Mod06ApiError(
        422,
        'PUR_INVALID_VOUCHER_NUMBER',
        vCheck.error ?? 'Número de comprobante DNIT inválido.'
      );
    }
    return { timbradoId: null, timbradoNumber: manualTim, voucherNumber: vCheck.formatted };
  }

  private async syncPurchaseDocToRg90AndWhtInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      docEntry: number;
      docNum: number;
      pyVoucherType: 'FACTURA' | 'AUTOFACTURA' | 'DESPACHO_IMPORTACION' | 'BOLETA_RESIMPLE';
      voucherTypeCode: '109' | '101' | '103' | '110';
      sourceType: string;
      bpId: number;
      bpTaxId: string | null;
      bpName: string;
      idTypeCode?: '11' | '12';
      timbradoNumber: string | null;
      voucherNumber: string | null;
      issueDate: string;
      saleCondition: 'CONTADO' | 'CREDITO';
      gravado10Lc: string;
      iva10Lc: string;
      gravado5Lc: string;
      iva5Lc: string;
      exentoLc: string;
      totalLc: string;
      imputaIva: boolean;
      imputaIre: boolean;
      whtLines?: Array<{
        code: string;
        baseType: string;
        taxableLc: string;
        ratePct: string;
        whtAmountLc: string;
      }>;
      journalEntryId: number | null;
    }
  ): Promise<void> {
    if (input.voucherNumber && input.voucherNumber.trim().length > 0 && (await this.tableExistsInTx(client, 'fin_py_rg90_ledger'))) {
      const periodYear = Number(input.issueDate.slice(0, 4));
      const periodMonth = Number(input.issueDate.slice(5, 7));
      const rawTaxId = (input.bpTaxId ?? '').trim();
      const idTypeCode =
        input.idTypeCode ?? (rawTaxId.includes('-') ? '11' : /^\d{5,9}$/.test(rawTaxId) ? '12' : '11');
      const counterpartyTaxId = rawTaxId || '80000001-3';
      const timbrado =
        input.timbradoNumber && validateTimbradoNumber(input.timbradoNumber)
          ? input.timbradoNumber.trim()
          : '00000000';

      await client.query(
        `INSERT INTO fin_py_rg90_ledger (
           company_id, period_year, period_month, book_type, source_type, source_doc_entry,
           id_type_code, counterparty_tax_id, counterparty_name, voucher_type_code,
           issue_date, timbrado_number, voucher_number,
           gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc,
           sale_condition, imputa_iva, imputa_ire, imputa_irp, status
         ) VALUES (
           $1, $2, $3, 'COMPRAS', $4, $5,
           $6, $7, $8, $9,
           $10::DATE, $11, $12,
           $13, $14, $15, $16, $17, $18,
           $19, $20, $21, FALSE, 'VALIDATED'
         )
         ON CONFLICT (company_id, book_type, timbrado_number, voucher_number, counterparty_tax_id)
         DO UPDATE SET
           source_type = EXCLUDED.source_type,
           source_doc_entry = EXCLUDED.source_doc_entry,
           voucher_type_code = EXCLUDED.voucher_type_code,
           gravado_10_lc = EXCLUDED.gravado_10_lc,
           iva_10_lc = EXCLUDED.iva_10_lc,
           gravado_5_lc = EXCLUDED.gravado_5_lc,
           iva_5_lc = EXCLUDED.iva_5_lc,
           exento_lc = EXCLUDED.exento_lc,
           total_lc = EXCLUDED.total_lc,
           imputa_iva = EXCLUDED.imputa_iva,
           imputa_ire = EXCLUDED.imputa_ire,
           status = 'VALIDATED'`,
        [
          ctx.companyId,
          periodYear,
          periodMonth,
          input.sourceType,
          input.docEntry,
          idTypeCode,
          counterpartyTaxId,
          input.bpName.slice(0, 200),
          input.voucherTypeCode,
          input.issueDate,
          timbrado,
          input.voucherNumber.trim().slice(0, 30),
          input.gravado10Lc,
          input.iva10Lc,
          input.gravado5Lc,
          input.iva5Lc,
          input.exentoLc,
          input.totalLc,
          input.saleCondition,
          input.imputaIva,
          input.imputaIre,
        ]
      );
    }

    if (input.whtLines?.length && (await this.tableExistsInTx(client, 'fin_py_wht_certificates'))) {
      const counterpartyTaxId = (input.bpTaxId ?? '').trim() || '80000001-3';
      for (const wl of input.whtLines) {
        if (Number(wl.whtAmountLc) <= 0) continue;
        const certNo = `RET-${input.issueDate.slice(0, 4)}-AP${input.docNum}-${wl.code}`.slice(0, 40);
        const taxType = wl.baseType === 'VAT' ? 'IVA' : 'IRE';
        await client.query(
          `INSERT INTO fin_py_wht_certificates (
             company_id, direction, certificate_number, timbrado_number, issue_date,
             bp_id, bp_tax_id, bp_name, tax_type, wht_code, invoice_ref,
             base_amount_lc, rate_pct, retained_amount_lc, source_obj_type, source_doc_entry,
             journal_entry_id, status, remarks, created_by
           ) VALUES (
             $1, 'EMITIDA', $2, $3, $4::DATE,
             $5, $6, $7, $8, $9, $10,
             $11, $12, $13, 18, $14,
             $15, 'POSTED', $16, $17
           )
           ON CONFLICT (company_id, direction, certificate_number) DO NOTHING`,
          [
            ctx.companyId,
            certNo,
            input.timbradoNumber && validateTimbradoNumber(input.timbradoNumber) ? input.timbradoNumber.trim() : null,
            input.issueDate,
            input.bpId,
            counterpartyTaxId,
            input.bpName.slice(0, 200),
            taxType,
            wl.code,
            input.voucherNumber ?? `AP-${input.docNum}`,
            wl.taxableLc,
            wl.ratePct,
            wl.whtAmountLc,
            input.docEntry,
            input.journalEntryId,
            `Retención automática ${input.pyVoucherType} #${input.docNum}`,
            ctx.userId,
          ]
        );
      }
    }
  }

  private async resolveTaxInTx(
    client: PoolClient,
    companyId: number,
    taxCodeRaw?: string | null
  ): Promise<{
    taxCode: string;
    ratePct: string;
    nonDeductiblePct: string;
    taxAccountCode: string;
    nonDeductibleAccountCode: string | null;
  }> {
    const code = (taxCodeRaw || 'IVA10').trim().toUpperCase();
    const r = await client.query(
      `SELECT tax_code, rate_pct, non_deductible_pct, tax_account_code, non_deductible_account_code
       FROM adm_tax_codes WHERE company_id = $1 AND tax_code = $2 LIMIT 1`,
      [companyId, code]
    );
    if (r.rows.length) {
      const row = r.rows[0];
      return {
        taxCode: String(row.tax_code),
        ratePct: String(row.rate_pct ?? '10'),
        nonDeductiblePct: String(row.non_deductible_pct ?? '0'),
        taxAccountCode: String(row.tax_account_code ?? '1.1.05.001'),
        nonDeductibleAccountCode: row.non_deductible_account_code
          ? String(row.non_deductible_account_code)
          : null,
      };
    }
    if (code === 'EXENTO') {
      return {
        taxCode: 'EXENTO',
        ratePct: '0',
        nonDeductiblePct: '0',
        taxAccountCode: '1.1.05.001',
        nonDeductibleAccountCode: null,
      };
    }
    if (code === 'IVA5') {
      return {
        taxCode: 'IVA5',
        ratePct: '5',
        nonDeductiblePct: '0',
        taxAccountCode: '1.1.05.002',
        nonDeductibleAccountCode: null,
      };
    }
    return {
      taxCode: 'IVA10',
      ratePct: '10',
      nonDeductiblePct: '0',
      taxAccountCode: '1.1.05.001',
      nonDeductibleAccountCode: null,
    };
  }

  private async postPurchaseJeInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      transType: number;
      postingDate: string;
      dueDate?: string;
      memo: string;
      ref1?: string | null;
      sourceObjType: number;
      sourceDocEntry: number;
      bpIdForControl?: number | null;
      lines: Mod06JeLineDraft[];
    }
  ): Promise<number | null> {
    const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
    const dec = settings.decimalsAmounts;

    // Filtrar líneas en cero y asegurar monto positivo en debitLc o creditLc
    const clean = input.lines
      .map((l) => ({
        ...l,
        d: ErpDecimal.from(l.debitLc || '0', dec),
        c: ErpDecimal.from(l.creditLc || '0', dec),
      }))
      .filter((l) => l.d.gt(0) || l.c.gt(0));

    if (clean.length === 0) return null;

    let sumDLc = ErpDecimal.zero(dec);
    let sumCLc = ErpDecimal.zero(dec);
    for (const l of clean) {
      sumDLc = sumDLc.add(l.d);
      sumCLc = sumCLc.add(l.c);
    }

    if (!sumDLc.eq(sumCLc)) {
      const diff = sumDLc.sub(sumCLc);
      if (diff.abs().lte(ErpDecimal.from('1', dec))) {
        // Ajuste de redondeo <= 1 unidad local sobre la línea mayor contraria
        const last = clean[clean.length - 1];
        if (diff.gt(0)) {
          last.c = last.c.add(diff);
        } else {
          last.d = last.d.add(diff.abs());
        }
      } else {
        throw new Mod06ApiError(
          422,
          'PUR_JE_UNBALANCED',
          `Asiento P2P desbalanceado LC: Debe=${sumDLc.toFixed(dec)} vs Haber=${sumCLc.toFixed(dec)}.`
        );
      }
    }

    const scRateStr = await this.resolveRateInTx(
      client,
      ctx.companyId,
      settings.systemCurrency,
      settings.localCurrency,
      input.postingDate
    );
    const scRate = ErpDecimal.from(scRateStr, 8);

    const toSc = (amt: ErpDecimal): ErpDecimal => {
      if (amt.isZero()) return ErpDecimal.zero(2);
      if (settings.systemCurrency === settings.localCurrency) return amt.round(2, 'HALF_UP');
      return settings.exchangeRateDisplayMode === 'DIRECT'
        ? amt.div(scRate, 2, 'HALF_UP')
        : amt.mul(scRate, 2, 'HALF_UP');
    };

    const withSc = clean.map((l) => ({
      ...l,
      dSc: toSc(l.d),
      cSc: toSc(l.c),
    }));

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

    // Resolver cuentas control que exijan bpId
    const preparedLines = [];
    for (const l of withSc) {
      const acctRes = await client.query(
        `SELECT is_control_account FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2`,
        [ctx.companyId, l.accountCode.trim()]
      );
      const isControl = Boolean(acctRes.rows[0]?.is_control_account);
      preparedLines.push({
        accountCode: l.accountCode.trim(),
        bpId: l.bpId ?? (isControl ? input.bpIdForControl ?? null : null),
        debitLC: l.d.toFixed(dec),
        creditLC: l.c.toFixed(dec),
        debitSC: l.dSc.toFixed(2),
        creditSC: l.cSc.toFixed(2),
        lineMemo: l.lineMemo ?? input.memo,
        taxCode: l.taxCode ?? null,
        dim1Code: l.dim1Code ?? null,
        projectCode: l.projectCode ?? null,
      });
    }

    const je = await this.finance.postJournalEntryInTx(
      client,
      ctx,
      {
        transType: input.transType,
        postingDate: input.postingDate,
        dueDate: input.dueDate ?? input.postingDate,
        taxDate: input.postingDate,
        memo: input.memo,
        ref1: input.ref1 ?? null,
        lines: preparedLines,
      },
      {
        bypassBudgetCheck: true,
        sourceObjType: input.sourceObjType,
        sourceDocEntry: input.sourceDocEntry,
      }
    );
    return je.transId;
  }

  private async reverseJournalEntryInTx(
    client: PoolClient,
    ctx: Mod02Context,
    origTransId: number,
    reversalDate: string,
    memo: string,
    sourceObjType: number,
    sourceDocEntry: number
  ): Promise<number> {
    const jeRes = await client.query(
      `SELECT * FROM fin_journal_entries WHERE company_id = $1 AND trans_id = $2 FOR UPDATE`,
      [ctx.companyId, origTransId]
    );
    if (!jeRes.rows.length) {
      throw new Mod06ApiError(404, 'PUR_JE_NOT_FOUND', `Asiento #${origTransId} no encontrado.`);
    }
    const orig = jeRes.rows[0];
    if (Boolean(orig.is_reversed)) {
      throw new Mod06ApiError(409, 'PUR_JE_ALREADY_REVERSED', `Asiento #${origTransId} ya revertido.`);
    }

    const linesRes = await client.query(
      `SELECT jel.*, coa.account_code
       FROM fin_journal_entry_lines jel
       JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
       WHERE jel.company_id = $1 AND jel.trans_id = $2
       ORDER BY jel.line_id ASC`,
      [ctx.companyId, origTransId]
    );

    const rev = await this.finance.postJournalEntryInTx(
      client,
      ctx,
      {
        transType: Number(orig.trans_type),
        postingDate: reversalDate,
        dueDate: reversalDate,
        taxDate: reversalDate,
        memo,
        ref1: orig.ref1 ? String(orig.ref1) : null,
        lines: linesRes.rows.map((r) => ({
          accountCode: String(r.account_code),
          bpId: r.bp_id !== null ? Number(r.bp_id) : null,
          debitLC: String(r.credit_lc),
          creditLC: String(r.debit_lc),
          debitSC: String(r.credit_sc),
          creditSC: String(r.debit_sc),
          lineMemo: `Reversión: ${memo}`,
          dim1Code: r.dim1_code ? String(r.dim1_code) : null,
          projectCode: r.project_code ? String(r.project_code) : null,
        })),
      },
      {
        bypassBudgetCheck: true,
        stornoToTransId: origTransId,
        sourceObjType,
        sourceDocEntry,
      }
    );

    await client.query(
      `UPDATE fin_journal_entries
       SET is_reversed = TRUE, reversed_by_trans_id = $3
       WHERE company_id = $1 AND trans_id = $2`,
      [ctx.companyId, origTransId, rev.transId]
    );

    return rev.transId;
  }

  private async addDocRelationInTx(
    client: PoolClient,
    companyId: number,
    rel: {
      baseObjType: number;
      baseDocEntry: number;
      baseDocNum: number;
      targetObjType: number;
      targetDocEntry: number;
      targetDocNum: number;
      relationType?: string;
    }
  ): Promise<void> {
    await client.query(
      `INSERT INTO pur_document_relations (
         company_id, base_obj_type, base_doc_entry, base_doc_num,
         target_obj_type, target_doc_entry, target_doc_num, relation_type
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (company_id, base_obj_type, base_doc_entry, target_obj_type, target_doc_entry)
       DO NOTHING`,
      [
        companyId,
        rel.baseObjType,
        rel.baseDocEntry,
        rel.baseDocNum,
        rel.targetObjType,
        rel.targetDocEntry,
        rel.targetDocNum,
        rel.relationType ?? 'COPIED_TO',
      ]
    );
  }

  private async adjustInvOrderedQtyInTx(
    client: PoolClient,
    companyId: number,
    itemCode: string,
    warehouseCode: string | null,
    deltaStr: string
  ): Promise<void> {
    const delta = Number(deltaStr || 0);
    if (!Number.isFinite(delta) || delta === 0) return;

    const tblRes = await client.query(
      `SELECT
         to_regclass('public.inv_items') IS NOT NULL AS has_items,
         to_regclass('public.inv_warehouses') IS NOT NULL AS has_wh,
         to_regclass('public.inv_item_warehouse_stock') IS NOT NULL AS has_iws`
    );
    const caps = tblRes.rows[0];
    if (!caps?.has_items || !caps?.has_wh || !caps?.has_iws) return;

    const itemRes = await client.query(
      `SELECT item_id FROM inv_items WHERE company_id = $1 AND item_code = $2 LIMIT 1`,
      [companyId, itemCode]
    );
    if (!itemRes.rows.length) return;
    const itemId = Number(itemRes.rows[0].item_id);

    let whId: number | null = null;
    if (warehouseCode) {
      const whRes = await client.query(
        `SELECT warehouse_id FROM inv_warehouses WHERE company_id = $1 AND warehouse_code = $2 LIMIT 1`,
        [companyId, warehouseCode]
      );
      if (whRes.rows.length) whId = Number(whRes.rows[0].warehouse_id);
    }
    if (!whId) {
      const fallbackWhRes = await client.query(
        `SELECT warehouse_id FROM inv_warehouses WHERE company_id = $1 ORDER BY warehouse_id ASC LIMIT 1`,
        [companyId]
      );
      if (!fallbackWhRes.rows.length) return;
      whId = Number(fallbackWhRes.rows[0].warehouse_id);
    }

    if (delta > 0) {
      await client.query(
        `INSERT INTO inv_item_warehouse_stock (company_id, item_id, warehouse_id, in_stock_qty, committed_qty, ordered_qty)
         VALUES ($1, $2, $3, 0, 0, GREATEST(0, $4::NUMERIC))
         ON CONFLICT (company_id, item_id, warehouse_id) DO UPDATE
         SET ordered_qty = GREATEST(0, inv_item_warehouse_stock.ordered_qty + $4::NUMERIC)`,
        [companyId, itemId, whId, deltaStr]
      );
      return;
    }

    // Decremento asimétrico: primero descontar de whId, y si el saldo ordenado vive en otro depósito (ej. PO sin depósito fijo), descontar el remanente de los depósitos con ordered_qty > 0.
    let remToClear = Math.abs(delta);
    const targetRow = await client.query(
      `SELECT ordered_qty FROM inv_item_warehouse_stock
       WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 FOR UPDATE`,
      [companyId, itemId, whId]
    );
    if (targetRow.rows.length) {
      const curOrd = Number(targetRow.rows[0].ordered_qty ?? 0);
      const take = Math.min(curOrd, remToClear);
      if (take > 0) {
        await client.query(
          `UPDATE inv_item_warehouse_stock
           SET ordered_qty = GREATEST(0, ordered_qty - $4::NUMERIC)
           WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
          [companyId, itemId, whId, take.toFixed(6)]
        );
        remToClear -= take;
      }
    }
    if (remToClear > 0.000001) {
      const otherOrd = await client.query(
        `SELECT warehouse_id, ordered_qty FROM inv_item_warehouse_stock
         WHERE company_id = $1 AND item_id = $2 AND warehouse_id <> $3 AND ordered_qty > 0
         ORDER BY warehouse_id ASC FOR UPDATE`,
        [companyId, itemId, whId]
      );
      for (const row of otherOrd.rows) {
        if (remToClear <= 0.000001) break;
        const curOrd = Number(row.ordered_qty ?? 0);
        const take = Math.min(curOrd, remToClear);
        if (take > 0) {
          await client.query(
            `UPDATE inv_item_warehouse_stock
             SET ordered_qty = GREATEST(0, ordered_qty - $4::NUMERIC)
             WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
            [companyId, itemId, Number(row.warehouse_id), take.toFixed(6)]
          );
          remToClear -= take;
        }
      }
    }
  }

  private async applyInventoryDeltaInTx(
    client: PoolClient,
    input: {
      companyId: number;
      itemId: number;
      warehouseCode?: string | null;
      batchNumber?: string | null;
      expirationDate?: string | null;
      userId?: number;
      remarks?: string | null;
      inQty?: string;
      outQty?: string;
      orderedDelta?: string;
      valueDeltaLc: string;
      lastPurchaseUnitCostLc?: string | null;
      objType: number;
      docEntry: number;
      docNum: number;
      lineNum: number;
      jeId: number | null;
      postingDate: string;
      decimals: number;
    }
  ): Promise<{ qtyAfter: string; avgCostAfter: string }> {
    const itRes = await client.query(
      `SELECT item_id, item_code, qty_on_hand, qty_ordered, avg_cost_pyg
       FROM demo_items WHERE company_id = $1 AND item_id = $2 FOR UPDATE`,
      [input.companyId, input.itemId]
    );
    if (!itRes.rows.length) {
      throw new Mod06ApiError(404, 'PUR_ITEM_NOT_FOUND', `Artículo #${input.itemId} no existe.`);
    }
    const row = itRes.rows[0];
    const oldQty = ErpDecimal.from(String(row.qty_on_hand ?? '0'), 6);
    const oldOrd = ErpDecimal.from(String(row.qty_ordered ?? '0'), 6);
    const oldAvg = ErpDecimal.from(String(row.avg_cost_pyg ?? '0'), 4);
    const oldVal = oldQty.mul(oldAvg, input.decimals, 'HALF_UP');

    const inQ = ErpDecimal.from(input.inQty ?? '0', 6);
    const outQ = ErpDecimal.from(input.outQty ?? '0', 6);
    const ordDelta = ErpDecimal.from(input.orderedDelta ?? '0', 6);
    const valDelta = ErpDecimal.from(input.valueDeltaLc || '0', input.decimals);

    const newQty = oldQty.add(inQ).sub(outQ);
    if (newQty.lt(0)) {
      throw new Mod06ApiError(
        422,
        'PUR_NEGATIVE_STOCK_BLOCKED',
        `Stock insuficiente para artículo ${row.item_code}: actual ${oldQty.toFixed(2)}, salida ${outQ.toFixed(2)}.`
      );
    }

    const rawNewOrd = oldOrd.add(ordDelta);
    const newOrd = rawNewOrd.lt(0) ? ErpDecimal.zero(6) : rawNewOrd;
    const rawNewVal = oldVal.add(valDelta);
    const newVal = rawNewVal.lt(0) ? ErpDecimal.zero(input.decimals) : rawNewVal;

    const netQChange = inQ.sub(outQ);
    let newAvg = oldAvg;
    if (newQty.gt(0)) {
      newAvg = newVal.div(newQty, 4, 'HALF_UP');
    } else if (!valDelta.isZero() && inQ.gt(0)) {
      newAvg = valDelta.div(inQ, 4, 'HALF_UP');
    }

    const effectiveUnitCost =
      !netQChange.isZero()
        ? valDelta.abs().div(netQChange.abs(), 4, 'HALF_UP')
        : ErpDecimal.zero(4);

    if (input.lastPurchaseUnitCostLc !== undefined && input.lastPurchaseUnitCostLc !== null) {
      await client.query(
        `UPDATE demo_items
         SET qty_on_hand = $3,
             qty_ordered = $4,
             avg_cost_pyg = $5,
             last_purchase_price_lc = $6
         WHERE company_id = $1 AND item_id = $2`,
        [
          input.companyId,
          input.itemId,
          newQty.toFixed(6),
          newOrd.toFixed(6),
          newAvg.toFixed(4),
          ErpDecimal.from(input.lastPurchaseUnitCostLc, 6).toFixed(6),
        ]
      );
    } else {
      await client.query(
        `UPDATE demo_items
         SET qty_on_hand = $3,
             qty_ordered = $4,
             avg_cost_pyg = $5
         WHERE company_id = $1 AND item_id = $2`,
        [input.companyId, input.itemId, newQty.toFixed(6), newOrd.toFixed(6), newAvg.toFixed(4)]
      );
    }

    if (ordDelta && !ErpDecimal.from(ordDelta, 6).isZero()) {
      await this.adjustInvOrderedQtyInTx(
        client,
        input.companyId,
        String(row.item_code),
        input.warehouseCode ?? null,
        ordDelta.toFixed(6)
      );
    }

    const effectiveWarehouseCode = input.warehouseCode?.trim() || 'WH-01';
    if (!netQChange.isZero()) {
      await mirrorStockDeltaToMod09InTx(client, {
        companyId: input.companyId,
        itemCode: String(row.item_code),
        warehouseCode: input.warehouseCode ?? null,
        deltaQty: netQChange.toFixed(6),
        unitCostLc: effectiveUnitCost.toFixed(6),
        postingDate: input.postingDate,
        moveType: netQChange.gt(0) ? 'RECEIPT' : 'DELIVERY',
        reasonCode:
          input.objType === 20
            ? 'PUR_GRPO'
            : input.objType === 21
              ? 'PUR_RETURN'
              : input.objType === 19
                ? 'PUR_CREDIT_MEMO'
                : 'PUR_AP_INVOICE',
        objType: input.objType,
        docEntry: input.docEntry,
        docNum: input.docNum,
        lineNum: input.lineNum,
        batchNumber: input.batchNumber ?? null,
        expirationDate: input.expirationDate ?? null,
        remarks: input.remarks ?? null,
        userId: input.userId ?? 0,
        jeId: input.jeId ?? null,
      });
    } else if (!valDelta.isZero()) {
      await mirrorValueRevaluationToMod09InTx(client, {
        companyId: input.companyId,
        itemCode: String(row.item_code),
        warehouseCode: input.warehouseCode ?? null,
        valueDeltaLc: valDelta.toFixed(4),
        postingDate: input.postingDate,
        objType: input.objType,
        docEntry: input.docEntry,
        docNum: input.docNum,
        lineNum: input.lineNum,
        jeId: input.jeId ?? null,
      });
    }

    if (!inQ.isZero() || !outQ.isZero() || !valDelta.isZero()) {
      await client.query(
        `INSERT INTO pur_inventory_audit_log (
           company_id, obj_type, doc_entry, doc_num, line_num,
           item_id, item_code, warehouse_code, in_qty, out_qty,
           unit_cost_lc, trans_value_lc, qty_after, value_after_lc, avg_cost_after_lc,
           je_id, posting_date
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $17, $8, $9,
           $10, $11, $12, $13, $14,
           $15, $16::DATE
         )`,
        [
          input.companyId,
          input.objType,
          input.docEntry,
          input.docNum,
          input.lineNum,
          input.itemId,
          String(row.item_code),
          inQ.toFixed(6),
          outQ.toFixed(6),
          effectiveUnitCost.toFixed(6),
          valDelta.toFixed(4),
          newQty.toFixed(6),
          newVal.toFixed(4),
          newAvg.toFixed(4),
          input.jeId,
          input.postingDate,
          effectiveWarehouseCode,
        ]
      );
    }

    return {
      qtyAfter: newQty.toFixed(6),
      avgCostAfter: newAvg.toFixed(4),
    };
  }

  /**
   * Auxiliar público para simular despacho/salida de stock desde pruebas Gate 05
   * (maintaining exact GL <-> pur_inventory_audit_log sync).
   */
  async simulateInventoryOutbound(
    ctx: Mod02Context,
    input: { itemCode: string; quantity: string; postingDate: string; memo?: string }
  ): Promise<{ qtyAfter: string; cogsLc: string; journalEntryId: number | null }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const item = await this.resolveItemInTx(client, ctx.companyId, { itemCode: input.itemCode }, true);
      if (!item) throw new Mod06ApiError(404, 'PUR_ITEM_NOT_FOUND', 'Artículo no encontrado.');
      const qty = ErpDecimal.from(input.quantity, 6);
      const avg = ErpDecimal.from(item.avgCostPyg, 4);
      const cogs = qty.mul(avg, dec, 'HALF_UP');

      const jeId = await this.postPurchaseJeInTx(client, ctx, {
        transType: 15,
        postingDate: input.postingDate,
        memo: input.memo ?? `Entrega / Baja inventario ${item.itemCode}`,
        sourceObjType: 15,
        sourceDocEntry: item.itemId,
        lines: [
          { accountCode: '5.1.01.001', debitLc: cogs.toFixed(dec), creditLc: '0' },
          { accountCode: '1.1.04.001', debitLc: '0', creditLc: cogs.toFixed(dec) },
        ],
      });

      const inv = await this.applyInventoryDeltaInTx(client, {
        companyId: ctx.companyId,
        itemId: item.itemId,
        outQty: qty.toFixed(6),
        valueDeltaLc: cogs.negate().toFixed(dec),
        objType: 15,
        docEntry: item.itemId,
        docNum: item.itemId,
        lineNum: 0,
        jeId,
        postingDate: input.postingDate,
        decimals: dec,
      });

      return { qtyAfter: inv.qtyAfter, cogsLc: cogs.toFixed(dec), journalEntryId: jeId };
    });
  }

  // --------------------------------------------------------------------------
  // 1. Overview & Maestros P2P
  // --------------------------------------------------------------------------

  async getOverview(ctx: Mod02Context): Promise<{
    companyId: number;
    vendors: Array<{ bpId: number; bpCode: string; bpName: string; currencyCode: string; balanceLc: string }>;
    items: Array<{
      itemId: number;
      itemCode: string;
      name: string;
      unitMeasure: string;
      qtyOnHand: string;
      qtyOrdered: string;
      avgCostPyg: string;
      lastPurchasePriceLc: string;
      taxCode: string;
      isFixedAsset: boolean;
      isVirtualAsset: boolean;
      faClassCode: string | null;
      overReceiptTolPct: string;
    }>;
    whtCodes: Array<Record<string, unknown>>;
    landedCostTypes: Array<Record<string, unknown>>;
    taxCodes: Array<Record<string, unknown>>;
    warehouses: Array<{ warehouseCode: string; name: string }>;
    counts: Record<string, number>;
    kpis: {
      openPrCount: number;
      openRfqCount: number;
      openPoCount: number;
      openGrpoCount: number;
      openApInvoicesCount: number;
      openApBalanceLc: string;
      monthPurchasesLc: string;
      allocationClearingBalanceLc: string;
    };
    recentAuditLogs: Array<Record<string, unknown>>;
  }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const vendorsRes = await client.query(
        `SELECT bp_id, bp_code, bp_name, currency_code, balance_lc
         FROM bp_master WHERE company_id = $1 AND bp_type = 'VENDOR' ORDER BY bp_code ASC`,
        [ctx.companyId]
      );
      const itemsRes = await client.query(
        `SELECT item_id, item_code, name, unit_measure, qty_on_hand, qty_ordered,
                avg_cost_pyg, last_purchase_price_lc, tax_code,
                is_fixed_asset, is_virtual_asset, fa_class_code, over_receipt_tolerance_pct
         FROM demo_items WHERE company_id = $1 AND is_active = TRUE ORDER BY item_code ASC`,
        [ctx.companyId]
      );
      const whtRes = await client.query(
        `SELECT * FROM pur_wht_codes WHERE company_id = $1 AND is_active = TRUE ORDER BY code ASC`,
        [ctx.companyId]
      );
      const lctRes = await client.query(
        `SELECT * FROM pur_landed_cost_types WHERE company_id = $1 AND is_active = TRUE ORDER BY lc_type_id ASC`,
        [ctx.companyId]
      );
      const taxRes = await client.query(
        `SELECT * FROM adm_tax_codes WHERE company_id = $1 ORDER BY tax_code ASC`,
        [ctx.companyId]
      );
      let warehouses: Array<{ warehouseCode: string; name: string }> = [
        { warehouseCode: 'WH-01', name: 'Almacén Principal' },
      ];
      if (await this.tableExistsInTx(client, 'inv_warehouses')) {
        const whRes = await client.query(
          `SELECT warehouse_code, name FROM inv_warehouses
           WHERE company_id = $1 AND is_active = TRUE ORDER BY warehouse_id ASC LIMIT 100`,
          [ctx.companyId]
        );
        if (whRes.rows.length) {
          warehouses = whRes.rows.map((w) => ({
            warehouseCode: String(w.warehouse_code),
            name: String(w.name),
          }));
        }
      }
      const countsRes = await client.query(
        `SELECT
           (SELECT COUNT(*)::INT FROM pur_requests WHERE company_id = $1 AND doc_status = 'OPEN') AS open_pr,
           (SELECT COUNT(*)::INT FROM pur_quotations WHERE company_id = $1 AND doc_status = 'OPEN') AS open_rfq,
           (SELECT COUNT(*)::INT FROM pur_orders WHERE company_id = $1 AND doc_status = 'OPEN' AND cancel_status = 'NONE') AS open_po,
           (SELECT COUNT(*)::INT FROM pur_goods_receipts WHERE company_id = $1 AND doc_status = 'OPEN' AND cancel_status = 'NONE') AS open_grpo,
           (SELECT COUNT(*)::INT FROM pur_invoices WHERE company_id = $1 AND doc_status = 'OPEN' AND cancel_status = 'NONE') AS open_inv,
           (SELECT COUNT(*)::INT FROM pur_return_requests WHERE company_id = $1 AND doc_status = 'OPEN') AS open_rma,
           (SELECT COUNT(*)::INT FROM pur_goods_returns WHERE company_id = $1) AS total_ret,
           (SELECT COUNT(*)::INT FROM pur_down_payments WHERE company_id = $1 AND doc_status = 'OPEN') AS open_dp,
           (SELECT COUNT(*)::INT FROM pur_credit_memos WHERE company_id = $1) AS total_cm,
           (SELECT COUNT(*)::INT FROM pur_landed_costs WHERE company_id = $1 AND cancel_status = 'NONE') AS total_lc,
           (SELECT COUNT(*)::INT FROM pur_recurring_templates WHERE company_id = $1 AND is_active = TRUE) AS active_rec`,
        [ctx.companyId]
      );
      const kpiRes = await client.query(
        `SELECT
           COALESCE((SELECT SUM(net_payable_lc - paid_to_date_lc) FROM pur_invoices
                     WHERE company_id = $1 AND doc_status = 'OPEN' AND cancel_status = 'NONE'), 0) AS open_ap,
           COALESCE((SELECT SUM(total_lc) FROM pur_invoices
                     WHERE company_id = $1 AND cancel_status = 'NONE'), 0) AS total_purch,
           COALESCE((SELECT balance_lc FROM fin_chart_of_accounts
                     WHERE company_id = $1 AND account_code = '2.1.09.001' LIMIT 1), 0) AS alloc_bal`,
        [ctx.companyId]
      );
      const logsRes = await client.query(
        `SELECT * FROM pur_inventory_audit_log WHERE company_id = $1 ORDER BY audit_id DESC LIMIT 20`,
        [ctx.companyId]
      );

      const c = countsRes.rows[0] ?? {};
      const k = kpiRes.rows[0] ?? {};
      return {
        companyId: ctx.companyId,
        vendors: vendorsRes.rows.map((v) => ({
          bpId: Number(v.bp_id),
          bpCode: String(v.bp_code),
          bpName: String(v.bp_name),
          currencyCode: String(v.currency_code).trim(),
          balanceLc: String(v.balance_lc ?? '0'),
        })),
        items: itemsRes.rows.map((it) => ({
          itemId: Number(it.item_id),
          itemCode: String(it.item_code),
          name: String(it.name),
          unitMeasure: String(it.unit_measure),
          qtyOnHand: String(it.qty_on_hand ?? '0'),
          qtyOrdered: String(it.qty_ordered ?? '0'),
          avgCostPyg: String(it.avg_cost_pyg ?? '0'),
          lastPurchasePriceLc: String(it.last_purchase_price_lc ?? '0'),
          taxCode: String(it.tax_code ?? 'IVA10'),
          isFixedAsset: Boolean(it.is_fixed_asset),
          isVirtualAsset: Boolean(it.is_virtual_asset),
          faClassCode: it.fa_class_code ? String(it.fa_class_code) : null,
          overReceiptTolPct: String(it.over_receipt_tolerance_pct ?? '0'),
        })),
        whtCodes: whtRes.rows,
        landedCostTypes: lctRes.rows,
        taxCodes: taxRes.rows,
        warehouses,
        counts: {
          openPr: Number(c.open_pr ?? 0),
          openRfq: Number(c.open_rfq ?? 0),
          openPo: Number(c.open_po ?? 0),
          openGrpo: Number(c.open_grpo ?? 0),
          openInv: Number(c.open_inv ?? 0),
          openRma: Number(c.open_rma ?? 0),
          totalRet: Number(c.total_ret ?? 0),
          openDp: Number(c.open_dp ?? 0),
          totalCm: Number(c.total_cm ?? 0),
          totalLc: Number(c.total_lc ?? 0),
          activeRec: Number(c.active_rec ?? 0),
        },
        kpis: {
          openPrCount: Number(c.open_pr ?? 0),
          openRfqCount: Number(c.open_rfq ?? 0),
          openPoCount: Number(c.open_po ?? 0),
          openGrpoCount: Number(c.open_grpo ?? 0),
          openApInvoicesCount: Number(c.open_inv ?? 0),
          openApBalanceLc: String(k.open_ap ?? '0'),
          monthPurchasesLc: String(k.total_purch ?? '0'),
          allocationClearingBalanceLc: String(k.alloc_bal ?? '0'),
        },
        recentAuditLogs: logsRes.rows,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 2. Solicitudes de Compra (ObjType 1470000113)
  // --------------------------------------------------------------------------

  async listRequests(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hRes = await client.query(
        `SELECT * FROM pur_requests WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 200`,
        [ctx.companyId]
      );
      const lRes = await client.query(
        `SELECT * FROM pur_request_lines WHERE company_id = $1 ORDER BY doc_entry DESC, line_num ASC`,
        [ctx.companyId]
      );
      const linesByDoc = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lRes.rows) {
        const de = Number(l.doc_entry);
        const arr = linesByDoc.get(de) ?? [];
        arr.push(l);
        linesByDoc.set(de, arr);
      }
      return hRes.rows.map((h) => ({
        ...h,
        posting_date: isoDate(h.posting_date),
        req_date: isoDate(h.req_date),
        valid_until: h.valid_until ? isoDate(h.valid_until) : null,
        lines: (linesByDoc.get(Number(h.doc_entry)) ?? []).map((ln) => ({
          ...ln,
          req_date: isoDate(ln.req_date),
        })),
      }));
    });
  }

  async createRequestInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      requesterName?: string;
      departmentCode?: string | null;
      postingDate?: string;
      reqDate?: string;
      validUntil?: string | null;
      currencyCode?: string;
      exchangeRate?: string | number | null;
      remarks?: string | null;
      lines: Array<{
        itemId?: number | null;
        itemCode?: string | null;
        description?: string;
        unitMeasure?: string;
        quantity: string | number;
        reqDate?: string;
        lineVendorCode?: string | null;
        estUnitPriceFc?: string | number;
        taxCode?: string;
        dim1Code?: string | null;
      }>;
    }
  ): Promise<{ docEntry: number; docNum: number }> {
    if (!input.lines?.length) {
      throw new Mod06ApiError(400, 'PUR_PR_EMPTY', 'La solicitud de compra requiere al menos una línea.');
    }

    const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const postDate = input.postingDate ?? todayIso();
      const reqDate = input.reqDate ?? postDate;
      const cur = (input.currencyCode ?? settings.localCurrency).trim().toUpperCase();
      const rateStr = await this.resolveRateInTx(
        client,
        ctx.companyId,
        cur,
        settings.localCurrency,
        postDate,
        input.exchangeRate
      );
      const rate = ErpDecimal.from(rateStr, 8);
      const docNum = await this.nextDocNumInTx(client, 'pur_requests', ctx.companyId);

      let totalEstLc = ErpDecimal.zero(dec);
      const preparedLines: Array<{
        lineNum: number;
        itemId: number | null;
        itemCode: string | null;
        description: string;
        unitMeasure: string;
        qty: string;
        reqDate: string;
        vendorId: number | null;
        vendorCode: string | null;
        estPriceFc: string;
        taxCode: string;
        dim1Code: string | null;
      }> = [];

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const it = await this.resolveItemInTx(client, ctx.companyId, {
          itemId: l.itemId,
          itemCode: l.itemCode,
        });
        const qty = ErpDecimal.from(l.quantity, 6);
        if (qty.lte(0)) {
          throw new Mod06ApiError(400, 'PUR_INVALID_QTY', `Cantidad inválida en línea ${i + 1}.`);
        }
        const estP = ErpDecimal.from(l.estUnitPriceFc ?? '0', 6);
        totalEstLc = totalEstLc.add(qty.mul(estP, 8, 'HALF_UP').mul(rate, dec, 'HALF_UP'));

        let vendorId: number | null = null;
        let vendorCode: string | null = null;
        if (l.lineVendorCode?.trim()) {
          const v = await this.resolveVendorInTx(client, ctx.companyId, { bpCode: l.lineVendorCode });
          vendorId = v.bpId;
          vendorCode = v.bpCode;
        }

        preparedLines.push({
          lineNum: i,
          itemId: it?.itemId ?? null,
          itemCode: it?.itemCode ?? l.itemCode ?? null,
          description: l.description?.trim() || it?.name || `Ítem solicitud #${i + 1}`,
          unitMeasure: l.unitMeasure ?? it?.unitMeasure ?? 'UN',
          qty: qty.toFixed(6),
          reqDate: l.reqDate ?? reqDate,
          vendorId,
          vendorCode,
          estPriceFc: estP.toFixed(6),
          taxCode: l.taxCode ?? it?.taxCode ?? 'IVA10',
          dim1Code: l.dim1Code ?? it?.dim1Code ?? null,
        });
      }

      const hRes = await client.query(
        `INSERT INTO pur_requests (
           company_id, doc_num, requester_user_id, requester_name, department_code,
           posting_date, req_date, valid_until, currency_code, exchange_rate,
           total_estimated_lc, branch_id, remarks, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6::DATE, $7::DATE, $8::DATE, $9::erp_currency, $10, $11, $12, $13, $3)
         RETURNING doc_entry, doc_num`,
        [
          ctx.companyId,
          docNum,
          ctx.userId,
          input.requesterName?.trim() || 'Compras Internas',
          input.departmentCode ?? null,
          postDate,
          reqDate,
          input.validUntil ?? null,
          cur,
          rateStr,
          totalEstLc.toFixed(dec),
          ctx.branchId ?? null,
          input.remarks ?? null,
        ]
      );
      const docEntry = Number(hRes.rows[0].doc_entry);

      for (const pl of preparedLines) {
        await client.query(
          `INSERT INTO pur_request_lines (
             doc_entry, line_num, company_id, item_id, item_code, description, unit_measure,
             quantity, open_qty, req_date, line_vendor_id, line_vendor_code,
             est_unit_price_fc, tax_code, dim1_code
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9::DATE, $10, $11, $12, $13, $14)`,
          [
            docEntry,
            pl.lineNum,
            ctx.companyId,
            pl.itemId,
            pl.itemCode,
            pl.description,
            pl.unitMeasure,
            pl.qty,
            pl.reqDate,
            pl.vendorId,
            pl.vendorCode,
            pl.estPriceFc,
            pl.taxCode,
            pl.dim1Code,
          ]
        );
      }

    return { docEntry, docNum };
  }

  async createRequest(
    ctx: Mod02Context,
    input: Parameters<Mod06PurchasingPgService['createRequestInTx']>[2]
  ): Promise<{ docEntry: number; docNum: number }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      return this.createRequestInTx(client, ctx, input);
    });
  }

  async cancelOrCloseRequest(
    ctx: Mod02Context,
    docEntry: number,
    action: 'CLOSE' | 'CANCEL'
  ): Promise<{ docEntry: number; docStatus: string }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const nextStatus = action === 'CLOSE' ? 'CLOSED' : 'CANCELLED';
      const r = await client.query(
        `UPDATE pur_requests
         SET doc_status = $3, updated_at = NOW()
         WHERE company_id = $1 AND doc_entry = $2
         RETURNING doc_entry, doc_status`,
        [ctx.companyId, docEntry, nextStatus]
      );
      if (!r.rows.length) {
        throw new Mod06ApiError(404, 'PUR_PR_NOT_FOUND', `Solicitud #${docEntry} no encontrada.`);
      }
      await client.query(
        `UPDATE pur_request_lines SET line_status = $3 WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, nextStatus]
      );
      return { docEntry, docStatus: nextStatus };
    });
  }

  // --------------------------------------------------------------------------
  // 3. Ofertas de Compra / RFQ (540000006) + Wizard + Comparación + Adjudicación
  // --------------------------------------------------------------------------

  async listQuotations(
    ctx: Mod02Context,
    rfqGroupNum?: string | null
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hRes = rfqGroupNum
        ? await client.query(
            `SELECT * FROM pur_quotations WHERE company_id = $1 AND rfq_group_num = $2 ORDER BY doc_entry DESC LIMIT 200`,
            [ctx.companyId, rfqGroupNum.trim()]
          )
        : await client.query(
            `SELECT * FROM pur_quotations WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 200`,
            [ctx.companyId]
          );

      const lRes = await client.query(
        `SELECT * FROM pur_quotation_lines WHERE company_id = $1 ORDER BY doc_entry DESC, line_num ASC`,
        [ctx.companyId]
      );
      const map = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lRes.rows) {
        const de = Number(l.doc_entry);
        const arr = map.get(de) ?? [];
        arr.push(l);
        map.set(de, arr);
      }
      return hRes.rows.map((h) => ({
        ...h,
        posting_date: isoDate(h.posting_date),
        valid_until: isoDate(h.valid_until),
        req_date: isoDate(h.req_date),
        lines: map.get(Number(h.doc_entry)) ?? [],
      }));
    });
  }

  async createQuotation(
    ctx: Mod02Context,
    input: {
      bpId?: number | null;
      bpCode?: string | null;
      rfqGroupNum?: string | null;
      postingDate?: string;
      validUntil?: string;
      reqDate?: string;
      currencyCode?: string;
      exchangeRate?: string | number | null;
      baseObjType?: number | null;
      baseDocEntry?: number | null;
      remarks?: string | null;
      lines: Array<{
        itemId?: number | null;
        itemCode?: string | null;
        description?: string;
        unitMeasure?: string;
        requestedQty: string | number;
        quotedQty?: string | number;
        quotedUnitPriceFc: string | number;
        leadTimeDays?: number;
        taxCode?: string;
        baseObjType?: number | null;
        baseDocEntry?: number | null;
        baseLineNum?: number | null;
      }>;
    }
  ): Promise<{ docEntry: number; docNum: number; rfqGroupNum: string | null }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    if (!input.lines?.length) {
      throw new Mod06ApiError(400, 'PUR_RFQ_EMPTY', 'La RFQ requiere al menos una línea.');
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const vendor = await this.resolveVendorInTx(client, ctx.companyId, {
        bpId: input.bpId,
        bpCode: input.bpCode,
      });

      const postDate = input.postingDate ?? todayIso();
      const validUntil = input.validUntil ?? postDate;
      const reqDate = input.reqDate ?? postDate;
      const cur = (input.currencyCode ?? settings.localCurrency).trim().toUpperCase();
      const rateStr = await this.resolveRateInTx(
        client,
        ctx.companyId,
        cur,
        settings.localCurrency,
        postDate,
        input.exchangeRate
      );
      const rate = ErpDecimal.from(rateStr, 8);
      const docNum = await this.nextDocNumInTx(client, 'pur_quotations', ctx.companyId);

      let subFc = ErpDecimal.zero(dec);
      let subLc = ErpDecimal.zero(dec);
      let vatLc = ErpDecimal.zero(dec);
      const prep: Array<{
        lineNum: number;
        itemId: number | null;
        itemCode: string | null;
        description: string;
        unitMeasure: string;
        reqQty: string;
        quotQty: string;
        unitFc: string;
        unitLc: string;
        leadTimeDays: number;
        taxCode: string;
        taxRatePct: string;
        lineTotalLc: string;
        baseObjType: number | null;
        baseDocEntry: number | null;
        baseLineNum: number | null;
      }> = [];

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const it = await this.resolveItemInTx(client, ctx.companyId, {
          itemId: l.itemId,
          itemCode: l.itemCode,
        });
        const tax = await this.resolveTaxInTx(client, ctx.companyId, l.taxCode ?? it?.taxCode ?? 'IVA10');
        const reqQ = ErpDecimal.from(l.requestedQty, 6);
        const quotQ = ErpDecimal.from(l.quotedQty ?? l.requestedQty, 6);
        const uFc = ErpDecimal.from(l.quotedUnitPriceFc, 6);
        const uLc = uFc.mul(rate, 6, 'HALF_UP');
        const lSubFc = quotQ.mul(uFc, dec, 'HALF_UP');
        const lSubLc = quotQ.mul(uFc, 8, 'HALF_UP').mul(rate, dec, 'HALF_UP');
        const lVatLc = lSubLc.mul(ErpDecimal.from(tax.ratePct, 6), 8, 'HALF_UP').div(100, dec, 'HALF_UP');
        const lTotLc = lSubLc.add(lVatLc);

        subFc = subFc.add(lSubFc);
        subLc = subLc.add(lSubLc);
        vatLc = vatLc.add(lVatLc);

        prep.push({
          lineNum: i,
          itemId: it?.itemId ?? null,
          itemCode: it?.itemCode ?? l.itemCode ?? null,
          description: l.description?.trim() || it?.name || `Oferta línea ${i + 1}`,
          unitMeasure: l.unitMeasure ?? it?.unitMeasure ?? 'UN',
          reqQty: reqQ.toFixed(6),
          quotQty: quotQ.toFixed(6),
          unitFc: uFc.toFixed(6),
          unitLc: uLc.toFixed(6),
          leadTimeDays: Math.max(0, Math.trunc(l.leadTimeDays ?? 5)),
          taxCode: tax.taxCode,
          taxRatePct: tax.ratePct,
          lineTotalLc: lTotLc.toFixed(dec),
          baseObjType: l.baseObjType ?? input.baseObjType ?? null,
          baseDocEntry: l.baseDocEntry ?? input.baseDocEntry ?? null,
          baseLineNum: l.baseLineNum ?? null,
        });
      }

      const totLc = subLc.add(vatLc);
      const rfqGroupNum = input.rfqGroupNum?.trim() || `RFQ-GRP-${docNum}`;
      const hRes = await client.query(
        `INSERT INTO pur_quotations (
           company_id, doc_num, rfq_group_num, bp_id, bp_code, bp_name,
           posting_date, valid_until, req_date, currency_code, exchange_rate,
           subtotal_fc, subtotal_lc, vat_lc, total_lc,
           base_obj_type, base_doc_entry, branch_id, remarks, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7::DATE, $8::DATE, $9::DATE, $10::erp_currency, $11,
           $12, $13, $14, $15,
           $16, $17, $18, $19, $20
         ) RETURNING doc_entry`,
        [
          ctx.companyId,
          docNum,
          rfqGroupNum,
          vendor.bpId,
          vendor.bpCode,
          vendor.bpName,
          postDate,
          validUntil,
          reqDate,
          cur,
          rateStr,
          subFc.toFixed(dec),
          subLc.toFixed(dec),
          vatLc.toFixed(dec),
          totLc.toFixed(dec),
          input.baseObjType ?? null,
          input.baseDocEntry ?? null,
          ctx.branchId ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(hRes.rows[0].doc_entry);

      for (const pl of prep) {
        await client.query(
          `INSERT INTO pur_quotation_lines (
             doc_entry, line_num, company_id, item_id, item_code, description, unit_measure,
             requested_qty, quoted_qty, open_qty, quoted_unit_price_fc, unit_price_lc,
             lead_time_days, tax_code, tax_rate_pct, line_total_lc,
             base_obj_type, base_doc_entry, base_line_num
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
          [
            docEntry,
            pl.lineNum,
            ctx.companyId,
            pl.itemId,
            pl.itemCode,
            pl.description,
            pl.unitMeasure,
            pl.reqQty,
            pl.quotQty,
            pl.unitFc,
            pl.unitLc,
            pl.leadTimeDays,
            pl.taxCode,
            pl.taxRatePct,
            pl.lineTotalLc,
            pl.baseObjType,
            pl.baseDocEntry,
            pl.baseLineNum,
          ]
        );
      }

      if (input.baseObjType && input.baseDocEntry) {
        await this.addDocRelationInTx(client, ctx.companyId, {
          baseObjType: input.baseObjType,
          baseDocEntry: input.baseDocEntry,
          baseDocNum: input.baseDocEntry,
          targetObjType: 540000006,
          targetDocEntry: docEntry,
          targetDocNum: docNum,
        });
      }

      return { docEntry, docNum, rfqGroupNum };
    });
  }

  async generateRfqBatchWizard(
    ctx: Mod02Context,
    input: {
      rfqGroupNum?: string;
      basePrDocEntry?: number | null;
      vendorCodes: string[];
      postingDate?: string;
      validUntil?: string;
      reqDate?: string;
      currencyCode?: string;
      vendorCurrencies?: Record<string, string>;
      items?: Array<{ itemCode: string; quantity: string; estUnitPriceFc?: string }>;
      quoteOverrides?: Record<
        string,
        Array<{ lineNum: number; quotedUnitPriceFc: string; leadTimeDays?: number; quotedQty?: string }>
      >;
    }
  ): Promise<{
    rfqGroupNum: string;
    quotations: Array<{ docEntry: number; docNum: number; bpCode: string }>;
  }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    if (!input.vendorCodes?.length) {
      throw new Mod06ApiError(400, 'PUR_WIZARD_NO_VENDORS', 'Seleccione al menos un proveedor para generar RFQ.');
    }

    const rfqGroupNum = input.rfqGroupNum?.trim() || `RFQ-GRP-${Date.now()}`;
    let baseLines: Array<{
      itemCode: string | null;
      itemId: number | null;
      description: string;
      unitMeasure: string;
      quantity: string;
      estUnitPriceFc: string;
      taxCode: string;
      baseLineNum: number | null;
    }> = [];

    if (input.basePrDocEntry) {
      const prs = await this.listRequests(ctx);
      const pr = prs.find((p) => Number(p.doc_entry) === Number(input.basePrDocEntry));
      if (!pr) {
        throw new Mod06ApiError(404, 'PUR_PR_NOT_FOUND', `Solicitud #${input.basePrDocEntry} no encontrada.`);
      }
      baseLines = (pr.lines as Array<Record<string, unknown>>).map((l) => ({
        itemId: l.item_id ? Number(l.item_id) : null,
        itemCode: l.item_code ? String(l.item_code) : null,
        description: String(l.description),
        unitMeasure: String(l.unit_measure ?? 'UN'),
        quantity: String(l.open_qty ?? l.quantity),
        estUnitPriceFc: String(l.est_unit_price_fc ?? '0'),
        taxCode: String(l.tax_code ?? 'IVA10'),
        baseLineNum: Number(l.line_num),
      }));
    } else if (input.items?.length) {
      baseLines = input.items.map((it, idx) => ({
        itemId: null,
        itemCode: it.itemCode,
        description: it.itemCode,
        unitMeasure: 'UN',
        quantity: it.quantity,
        estUnitPriceFc: it.estUnitPriceFc ?? '0',
        taxCode: 'IVA10',
        baseLineNum: idx,
      }));
    } else {
      throw new Mod06ApiError(400, 'PUR_WIZARD_NO_ITEMS', 'Indique basePrDocEntry o items[] para generar RFQs.');
    }

    const created: Array<{ docEntry: number; docNum: number; bpCode: string }> = [];
    for (const vCode of input.vendorCodes) {
      const overrides = input.quoteOverrides?.[vCode] ?? [];
      const q = await this.createQuotation(ctx, {
        bpCode: vCode,
        rfqGroupNum,
        postingDate: input.postingDate ?? todayIso(),
        validUntil: input.validUntil ?? todayPlusDaysIso(10),
        reqDate: input.reqDate ?? todayPlusDaysIso(5),
        currencyCode: input.vendorCurrencies?.[vCode] ?? input.currencyCode ?? 'PYG',
        baseObjType: input.basePrDocEntry ? 1470000113 : null,
        baseDocEntry: input.basePrDocEntry ?? null,
        remarks: `Lote comparativo ${rfqGroupNum}`,
        lines: baseLines.map((bl, idx) => {
          const ov = overrides.find((o) => o.lineNum === idx);
          return {
            itemId: bl.itemId,
            itemCode: bl.itemCode,
            description: bl.description,
            unitMeasure: bl.unitMeasure,
            requestedQty: bl.quantity,
            quotedQty: ov?.quotedQty ?? bl.quantity,
            quotedUnitPriceFc: ov?.quotedUnitPriceFc ?? bl.estUnitPriceFc ?? '0',
            leadTimeDays: ov?.leadTimeDays ?? 5 + idx,
            taxCode: bl.taxCode,
            baseObjType: input.basePrDocEntry ? 1470000113 : null,
            baseDocEntry: input.basePrDocEntry ?? null,
            baseLineNum: bl.baseLineNum,
          };
        }),
      });
      created.push({ docEntry: q.docEntry, docNum: q.docNum, bpCode: vCode });
    }

    return { rfqGroupNum, quotations: created };
  }

  async compareRfqGroup(ctx: Mod02Context, rfqGroupNum: string) {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const qRes = await client.query(
        `SELECT q.doc_entry, q.doc_num, q.bp_id, q.bp_code, q.bp_name,
                q.currency_code, q.exchange_rate, q.doc_status,
                ql.line_num, ql.item_id, ql.item_code, ql.description,
                ql.requested_qty, ql.quoted_qty, ql.quoted_unit_price_fc,
                ql.unit_price_lc, ql.lead_time_days
         FROM pur_quotations q
         JOIN pur_quotation_lines ql ON ql.doc_entry = q.doc_entry AND ql.company_id = q.company_id
         WHERE q.company_id = $1 AND q.rfq_group_num = $2
         ORDER BY q.doc_entry ASC, ql.line_num ASC`,
        [ctx.companyId, rfqGroupNum.trim()]
      );
      if (!qRes.rows.length) {
        throw new Mod06ApiError(404, 'PUR_RFQ_GROUP_NOT_FOUND', `Grupo RFQ '${rfqGroupNum}' no encontrado.`);
      }

      const rows: RfqComparisonQuoteRow[] = qRes.rows.map((r) => ({
        quotationDocEntry: Number(r.doc_entry),
        quotationDocNum: Number(r.doc_num),
        lineNum: Number(r.line_num),
        bpId: Number(r.bp_id),
        bpCode: String(r.bp_code),
        bpName: String(r.bp_name),
        currencyCode: String(r.currency_code).trim(),
        exchangeRate: String(r.exchange_rate),
        itemId: r.item_id !== null ? Number(r.item_id) : null,
        itemCode: r.item_code ? String(r.item_code) : null,
        description: String(r.description),
        requestedQty: String(r.requested_qty),
        quotedQty: String(r.quoted_qty),
        quotedUnitPriceFc: String(r.quoted_unit_price_fc),
        unitPriceLc: String(r.unit_price_lc),
        leadTimeDays: Number(r.lead_time_days),
        docStatus: String(r.doc_status),
      }));

      return {
        rfqGroupNum: rfqGroupNum.trim(),
        quotationsCount: new Set(rows.map((r) => r.quotationDocEntry)).size,
        matrix: computeRfqComparisonMatrix(rows),
      };
    });
  }

  async awardRfqGroup(
    ctx: Mod02Context,
    rfqGroupNum: string,
    input: {
      postingDate?: string;
      deliveryDate?: string;
      closeLosingRfqs?: boolean;
      selections: Array<{
        quotationDocEntry: number;
        lineNum: number;
        awardQty?: string;
      }>;
    }
  ): Promise<{
    rfqGroupNum: string;
    createdOrders: Array<{ docEntry: number; docNum: number; bpCode: string; totalLc: string }>;
    closedQuotationDocEntries: number[];
  }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    if (!input.selections?.length) {
      throw new Mod06ApiError(400, 'PUR_AWARD_EMPTY', 'Debe seleccionar al menos una línea ganadora para adjudicar.');
    }

    const closeLosers = input.closeLosingRfqs !== false;
    const postingDate = input.postingDate ?? todayIso();
    const deliveryDate = input.deliveryDate ?? todayPlusDaysIso(7);

    // Cargar todas las RFQs del grupo y agrupar selecciones por proveedor/cotización
    const groupQuotes = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT q.*, ql.line_num, ql.item_id, ql.item_code, ql.description AS line_desc,
                ql.unit_measure, ql.quoted_qty, ql.quoted_unit_price_fc, ql.tax_code, ql.base_doc_entry AS pr_entry
         FROM pur_quotations q
         JOIN pur_quotation_lines ql ON ql.doc_entry = q.doc_entry AND ql.company_id = q.company_id
         WHERE q.company_id = $1 AND q.rfq_group_num = $2`,
        [ctx.companyId, rfqGroupNum.trim()]
      );
      if (!r.rows.length) {
        throw new Mod06ApiError(404, 'PUR_RFQ_GROUP_NOT_FOUND', `Grupo RFQ '${rfqGroupNum}' no encontrado.`);
      }
      return r.rows;
    });

    const groupedByQuote = new Map<number, typeof groupQuotes>();
    for (const sel of input.selections) {
      const match = groupQuotes.find(
        (r) =>
          Number(r.doc_entry) === Number(sel.quotationDocEntry) &&
          Number(r.line_num) === Number(sel.lineNum)
      );
      if (!match) {
        throw new Mod06ApiError(
          404,
          'PUR_RFQ_LINE_NOT_FOUND',
          `Línea RFQ (${sel.quotationDocEntry}, ${sel.lineNum}) no pertenece al grupo ${rfqGroupNum}.`
        );
      }
      const arr = groupedByQuote.get(sel.quotationDocEntry) ?? [];
      arr.push({ ...match, __awardQty: sel.awardQty ?? String(match.quoted_qty) });
      groupedByQuote.set(sel.quotationDocEntry, arr);
    }

    const createdOrders: Array<{ docEntry: number; docNum: number; bpCode: string; totalLc: string }> = [];
    const winningEntries = new Set<number>(groupedByQuote.keys());

    for (const [qDocEntry, qRows] of Array.from(groupedByQuote.entries())) {
      const first = qRows[0];
      const po = await this.createOrder(ctx, {
        bpId: Number(first.bp_id),
        postingDate,
        deliveryDate,
        currencyCode: String(first.currency_code).trim(),
        exchangeRate: String(first.exchange_rate),
        baseObjType: 540000006,
        baseDocEntry: qDocEntry,
        remarks: `Adjudicación RFQ grupo ${rfqGroupNum}`,
        lines: qRows.map((r) => ({
          itemId: r.item_id !== null ? Number(r.item_id) : null,
          itemCode: r.item_code ? String(r.item_code) : null,
          description: String(r.line_desc),
          unitMeasure: String(r.unit_measure ?? 'UN'),
          quantity: String((r as Record<string, unknown>).__awardQty ?? r.quoted_qty),
          unitPriceFc: String(r.quoted_unit_price_fc),
          taxCode: String(r.tax_code ?? 'IVA10'),
          baseObjType: 540000006,
          baseDocEntry: qDocEntry,
          baseLineNum: Number(r.line_num),
        })),
      });
      createdOrders.push({
        docEntry: po.docEntry,
        docNum: po.docNum,
        bpCode: String(first.bp_code),
        totalLc: po.totalLc,
      });
    }

    const closedQuotationDocEntries: number[] = [];
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const allEntries = Array.from(new Set(groupQuotes.map((r) => Number(r.doc_entry))));
      for (const de of allEntries) {
        if (winningEntries.has(de)) {
          await client.query(
            `UPDATE pur_quotations
             SET doc_status = 'CLOSED', award_status = 'AWARDED', updated_at = NOW()
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, de]
          );
          await client.query(
            `UPDATE pur_quotation_lines SET line_status = 'CLOSED'
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, de]
          );
          closedQuotationDocEntries.push(de);
        } else if (closeLosers) {
          await client.query(
            `UPDATE pur_quotations
             SET doc_status = 'CLOSED', award_status = 'LOST', updated_at = NOW()
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, de]
          );
          await client.query(
            `UPDATE pur_quotation_lines SET line_status = 'CLOSED'
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, de]
          );
          closedQuotationDocEntries.push(de);
        }
      }
    });

    return { rfqGroupNum: rfqGroupNum.trim(), createdOrders, closedQuotationDocEntries };
  }

  // --------------------------------------------------------------------------
  // 4. Pedido de Compra (ObjType 22 — Purchase Order)
  // --------------------------------------------------------------------------

  async listOrders(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hRes = await client.query(
        `SELECT * FROM pur_orders WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 200`,
        [ctx.companyId]
      );
      const lRes = await client.query(
        `SELECT * FROM pur_order_lines WHERE company_id = $1 ORDER BY doc_entry DESC, line_num ASC`,
        [ctx.companyId]
      );
      const map = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lRes.rows) {
        const de = Number(l.doc_entry);
        const arr = map.get(de) ?? [];
        arr.push(l);
        map.set(de, arr);
      }
      return hRes.rows.map((h) => ({
        ...h,
        posting_date: isoDate(h.posting_date),
        delivery_date: isoDate(h.delivery_date),
        lines: map.get(Number(h.doc_entry)) ?? [],
      }));
    });
  }

  async createOrder(
    ctx: Mod02Context,
    input: {
      bpId?: number | null;
      bpCode?: string | null;
      docType?: 'ITEM' | 'SERVICE';
      postingDate?: string;
      deliveryDate?: string;
      currencyCode?: string;
      exchangeRate?: string | number | null;
      isDropShipPo?: boolean;
      linkedSoDocEntry?: number | null;
      baseObjType?: number | null;
      baseDocEntry?: number | null;
      dim1Code?: string | null;
      remarks?: string | null;
      lines: Array<{
        itemId?: number | null;
        itemCode?: string | null;
        description?: string;
        unitMeasure?: string;
        quantity: string | number;
        unitPriceFc: string | number;
        taxCode?: string;
        overReceiptTolPct?: string | number;
        expenseAccountCode?: string | null;
        baseObjType?: number | null;
        baseDocEntry?: number | null;
        baseLineNum?: number | null;
        dim1Code?: string | null;
      }>;
    }
  ): Promise<{ docEntry: number; docNum: number; totalLc: string }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.createOrderInTx(client, ctx, input)
    );
  }

  async createOrderInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      bpId?: number | null;
      bpCode?: string | null;
      docType?: 'ITEM' | 'SERVICE';
      postingDate?: string;
      deliveryDate?: string;
      currencyCode?: string;
      exchangeRate?: string | number | null;
      isDropShipPo?: boolean;
      linkedSoDocEntry?: number | null;
      baseObjType?: number | null;
      baseDocEntry?: number | null;
      dim1Code?: string | null;
      remarks?: string | null;
      lines: Array<{
        itemId?: number | null;
        itemCode?: string | null;
        description?: string;
        unitMeasure?: string;
        quantity: string | number;
        unitPriceFc: string | number;
        taxCode?: string;
        overReceiptTolPct?: string | number;
        expenseAccountCode?: string | null;
        baseObjType?: number | null;
        baseDocEntry?: number | null;
        baseLineNum?: number | null;
        dim1Code?: string | null;
      }>;
    }
  ): Promise<{ docEntry: number; docNum: number; totalLc: string }> {
    if (!input.lines?.length) {
      throw new Mod06ApiError(400, 'PUR_PO_EMPTY', 'El pedido de compra requiere al menos una línea.');
    }

    const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const vendor = await this.resolveVendorInTx(client, ctx.companyId, {
        bpId: input.bpId,
        bpCode: input.bpCode,
      });
      const postDate = input.postingDate ?? todayIso();
      const deliveryDate = input.deliveryDate ?? postDate;
      const cur = (input.currencyCode ?? settings.localCurrency).trim().toUpperCase();
      const rateStr = await this.resolveRateInTx(
        client,
        ctx.companyId,
        cur,
        settings.localCurrency,
        postDate,
        input.exchangeRate
      );
      const rate = ErpDecimal.from(rateStr, 8);
      const docNum = await this.nextDocNumInTx(client, 'pur_orders', ctx.companyId);

      let subFc = ErpDecimal.zero(dec);
      let subLc = ErpDecimal.zero(dec);
      let vatFc = ErpDecimal.zero(dec);
      let vatLc = ErpDecimal.zero(dec);

      const prep: Array<{
        lineNum: number;
        itemId: number | null;
        itemCode: string | null;
        description: string;
        unitMeasure: string;
        qty: string;
        uFc: string;
        uLc: string;
        taxCode: string;
        taxRatePct: string;
        lSubFc: string;
        lSubLc: string;
        lVatLc: string;
        lTotLc: string;
        tolPct: string;
        expAcct: string | null;
        baseObjType: number | null;
        baseDocEntry: number | null;
        baseLineNum: number | null;
        dim1Code: string | null;
      }> = [];

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const it = await this.resolveItemInTx(
          client,
          ctx.companyId,
          { itemId: l.itemId, itemCode: l.itemCode },
          true
        );
        const tax = await this.resolveTaxInTx(client, ctx.companyId, l.taxCode ?? it?.taxCode ?? 'IVA10');
        const qty = ErpDecimal.from(l.quantity, 6);
        if (qty.lte(0)) {
          throw new Mod06ApiError(400, 'PUR_INVALID_QTY', `Cantidad inválida en línea ${i + 1}.`);
        }
        const uFc = ErpDecimal.from(l.unitPriceFc, 6);
        const uLc = uFc.mul(rate, 6, 'HALF_UP');
        const lSubFc = qty.mul(uFc, dec, 'HALF_UP');
        const lSubLc = qty.mul(uFc, 8, 'HALF_UP').mul(rate, dec, 'HALF_UP');
        const lVatFc = lSubFc.mul(ErpDecimal.from(tax.ratePct, 6), 8, 'HALF_UP').div(100, dec, 'HALF_UP');
        const lVatLc = lSubLc.mul(ErpDecimal.from(tax.ratePct, 6), 8, 'HALF_UP').div(100, dec, 'HALF_UP');

        subFc = subFc.add(lSubFc);
        subLc = subLc.add(lSubLc);
        vatFc = vatFc.add(lVatFc);
        vatLc = vatLc.add(lVatLc);

        prep.push({
          lineNum: i,
          itemId: it?.itemId ?? null,
          itemCode: it?.itemCode ?? l.itemCode ?? null,
          description: l.description?.trim() || it?.name || `Ítem pedido #${i + 1}`,
          unitMeasure: l.unitMeasure ?? it?.unitMeasure ?? 'UN',
          qty: qty.toFixed(6),
          uFc: uFc.toFixed(6),
          uLc: uLc.toFixed(6),
          taxCode: tax.taxCode,
          taxRatePct: tax.ratePct,
          lSubFc: lSubFc.toFixed(dec),
          lSubLc: lSubLc.toFixed(dec),
          lVatLc: lVatLc.toFixed(dec),
          lTotLc: lSubLc.add(lVatLc).toFixed(dec),
          tolPct: ErpDecimal.from(l.overReceiptTolPct ?? it?.overReceiptTolPct ?? '0', 6).toFixed(6),
          expAcct: l.expenseAccountCode ?? null,
          baseObjType: l.baseObjType ?? input.baseObjType ?? null,
          baseDocEntry: l.baseDocEntry ?? input.baseDocEntry ?? null,
          baseLineNum: l.baseLineNum ?? null,
          dim1Code: l.dim1Code ?? it?.dim1Code ?? input.dim1Code ?? null,
        });
      }

      const totFc = subFc.add(vatFc);
      const totLc = subLc.add(vatLc);

      const hRes = await client.query(
        `INSERT INTO pur_orders (
           company_id, doc_num, bp_id, bp_code, bp_name, doc_type,
           posting_date, delivery_date, currency_code, exchange_rate,
           subtotal_fc, subtotal_lc, vat_fc, vat_lc, total_fc, total_lc,
           is_drop_ship_po, linked_so_doc_entry, base_obj_type, base_doc_entry,
           branch_id, dim1_code, remarks, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7::DATE, $8::DATE, $9::erp_currency, $10,
           $11, $12, $13, $14, $15, $16,
           $17, $18, $19, $20, $21, $22, $23, $24
         ) RETURNING doc_entry`,
        [
          ctx.companyId,
          docNum,
          vendor.bpId,
          vendor.bpCode,
          vendor.bpName,
          input.docType ?? 'ITEM',
          postDate,
          deliveryDate,
          cur,
          rateStr,
          subFc.toFixed(dec),
          subLc.toFixed(dec),
          vatFc.toFixed(dec),
          vatLc.toFixed(dec),
          totFc.toFixed(dec),
          totLc.toFixed(dec),
          Boolean(input.isDropShipPo),
          input.linkedSoDocEntry ?? null,
          input.baseObjType ?? null,
          input.baseDocEntry ?? null,
          ctx.branchId ?? null,
          input.dim1Code ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(hRes.rows[0].doc_entry);

      for (const pl of prep) {
        await client.query(
          `INSERT INTO pur_order_lines (
             doc_entry, line_num, company_id, item_id, item_code, description, unit_measure,
             quantity, open_qty, unit_price_fc, unit_price_lc, tax_code, tax_rate_pct,
             line_subtotal_fc, line_subtotal_lc, line_vat_lc, line_total_lc,
             expense_account_code, over_receipt_tol_pct,
             base_obj_type, base_doc_entry, base_line_num, dim1_code
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7,
             $8, $8, $9, $10, $11, $12,
             $13, $14, $15, $16, $17, $18, $19, $20, $21, $22
           )`,
          [
            docEntry,
            pl.lineNum,
            ctx.companyId,
            pl.itemId,
            pl.itemCode,
            pl.description,
            pl.unitMeasure,
            pl.qty,
            pl.uFc,
            pl.uLc,
            pl.taxCode,
            pl.taxRatePct,
            pl.lSubFc,
            pl.lSubLc,
            pl.lVatLc,
            pl.lTotLc,
            pl.expAcct,
            pl.tolPct,
            pl.baseObjType,
            pl.baseDocEntry,
            pl.baseLineNum,
            pl.dim1Code,
          ]
        );

        // Incrementar qty_ordered para artículos inventariables no drop-ship
        if (pl.itemId && !input.isDropShipPo) {
          await client.query(
            `UPDATE demo_items SET qty_ordered = qty_ordered + $3::NUMERIC
             WHERE company_id = $1 AND item_id = $2`,
            [ctx.companyId, pl.itemId, pl.qty]
          );
          if (pl.itemCode) {
            await this.adjustInvOrderedQtyInTx(
              client,
              ctx.companyId,
              pl.itemCode,
              null,
              pl.qty
            );
          }
        }

        // Cerrar línea base en Solicitud de Compra (1470000113) si proviene de PR
        if (pl.baseObjType === 1470000113 && pl.baseDocEntry !== null && pl.baseLineNum !== null) {
          await client.query(
            `UPDATE pur_request_lines
             SET open_qty = GREATEST(0, open_qty - $4::NUMERIC),
                 line_status = CASE WHEN GREATEST(0, open_qty - $4::NUMERIC) = 0 THEN 'CLOSED' ELSE line_status END
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, pl.baseDocEntry, pl.baseLineNum, pl.qty]
          );
        }
      }

      if (input.baseObjType && input.baseDocEntry) {
        await this.addDocRelationInTx(client, ctx.companyId, {
          baseObjType: input.baseObjType,
          baseDocEntry: input.baseDocEntry,
          baseDocNum: input.baseDocEntry,
          targetObjType: 22,
          targetDocEntry: docEntry,
          targetDocNum: docNum,
        });
        if (input.baseObjType === 1470000113) {
          await client.query(
            `UPDATE pur_requests
             SET doc_status = CASE WHEN NOT EXISTS (
               SELECT 1 FROM pur_request_lines WHERE company_id = $1 AND doc_entry = $2 AND open_qty > 0
             ) THEN 'CLOSED' ELSE doc_status END
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, input.baseDocEntry]
          );
        }
      }

      return { docEntry, docNum, totalLc: totLc.toFixed(dec) };
  }

  async cancelOrCloseOrder(
    ctx: Mod02Context,
    docEntry: number,
    action: 'CLOSE' | 'CANCEL'
  ): Promise<{ docEntry: number; docStatus: string }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hRes = await client.query(
        `SELECT * FROM pur_orders WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!hRes.rows.length) {
        throw new Mod06ApiError(404, 'PUR_PO_NOT_FOUND', `Pedido #${docEntry} no encontrado.`);
      }
      const nextStatus = action === 'CLOSE' ? 'CLOSED' : 'CANCELLED';
      const lRes = await client.query(
        `SELECT * FROM pur_order_lines WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      for (const l of lRes.rows) {
        const oq = ErpDecimal.from(String(l.open_qty ?? '0'), 6);
        if (l.item_id && oq.gt(0) && !Boolean(hRes.rows[0].is_drop_ship_po)) {
          await client.query(
            `UPDATE demo_items SET qty_ordered = GREATEST(0, qty_ordered - $3::NUMERIC)
             WHERE company_id = $1 AND item_id = $2`,
            [ctx.companyId, Number(l.item_id), oq.toFixed(6)]
          );
          if (l.item_code) {
            await this.adjustInvOrderedQtyInTx(
              client,
              ctx.companyId,
              String(l.item_code),
              null,
              oq.negate().toFixed(6)
            );
          }
        }
      }

      await client.query(
        `UPDATE pur_orders
         SET doc_status = $3,
             cancel_status = $4,
             updated_at = NOW()
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, nextStatus, action === 'CANCEL' ? 'CANCELLED_ORIG' : 'NONE']
      );
      await client.query(
        `UPDATE pur_order_lines
         SET open_qty = 0, line_status = $3
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, nextStatus]
      );

      return { docEntry, docStatus: nextStatus };
    });
  }

  // --------------------------------------------------------------------------
  // 5. Entrada de Mercancías OP / GRPO (ObjType 20)
  // --------------------------------------------------------------------------

  async listGoodsReceipts(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hRes = await client.query(
        `SELECT * FROM pur_goods_receipts WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 200`,
        [ctx.companyId]
      );
      const lRes = await client.query(
        `SELECT * FROM pur_goods_receipt_lines WHERE company_id = $1 ORDER BY doc_entry DESC, line_num ASC`,
        [ctx.companyId]
      );
      const map = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lRes.rows) {
        const de = Number(l.doc_entry);
        const arr = map.get(de) ?? [];
        arr.push(l);
        map.set(de, arr);
      }
      return hRes.rows.map((h) => ({
        ...h,
        posting_date: isoDate(h.posting_date),
        due_date: isoDate(h.due_date),
        lines: map.get(Number(h.doc_entry)) ?? [],
      }));
    });
  }

  async createGoodsReceipt(
    ctx: Mod02Context,
    input: {
      bpId?: number | null;
      bpCode?: string | null;
      bpRefNum?: string | null;
      postingDate?: string;
      dueDate?: string;
      currencyCode?: string;
      exchangeRate?: string | number | null;
      freightCapLc?: string | number | null;
      usePerpetualInventory?: boolean;
      baseObjType?: number | null;
      baseDocEntry?: number | null;
      warehouseCode?: string | null;
      remarks?: string | null;
      lines: Array<{
        itemId?: number | null;
        itemCode?: string | null;
        description?: string;
        quantity: string | number;
        unitPriceFc?: string | number;
        taxCode?: string;
        warehouseCode?: string | null;
        batchNumber?: string | null;
        expirationDate?: string | null;
        weightTotal?: string | number;
        volumeTotal?: string | number;
        baseObjType?: number | null;
        baseDocEntry?: number | null;
        baseLineNum?: number | null;
        dim1Code?: string | null;
      }>;
    }
  ): Promise<{
    docEntry: number;
    docNum: number;
    totalInventoryLc: string;
    journalEntryId: number | null;
  }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    if (!input.lines?.length) {
      throw new Mod06ApiError(400, 'PUR_GRPO_EMPTY', 'La entrada de mercancías requiere al menos una línea.');
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const vendor = await this.resolveVendorInTx(client, ctx.companyId, {
        bpId: input.bpId,
        bpCode: input.bpCode,
      });

      const postDate = input.postingDate ?? todayIso();
      const dueDate = input.dueDate ?? postDate;
      const cur = (input.currencyCode ?? settings.localCurrency).trim().toUpperCase();
      const rateStr = await this.resolveRateInTx(
        client,
        ctx.companyId,
        cur,
        settings.localCurrency,
        postDate,
        input.exchangeRate
      );
      const rate = ErpDecimal.from(rateStr, 8);
      const usePerpetual = input.usePerpetualInventory !== false;
      const docNum = await this.nextDocNumInTx(client, 'pur_goods_receipts', ctx.companyId);

      const totalFreightCap = ErpDecimal.from(input.freightCapLc ?? '0', dec);

      let subFc = ErpDecimal.zero(dec);
      let subLc = ErpDecimal.zero(dec);
      let nonDedVatTotal = ErpDecimal.zero(dec);

      const prepLines: Array<{
        lineNum: number;
        itemId: number | null;
        itemCode: string | null;
        description: string;
        qty: ErpDecimal;
        uFc: ErpDecimal;
        uLc: ErpDecimal;
        taxCode: string;
        taxRatePct: string;
        nonDedPct: string;
        nonDedCostLc: ErpDecimal;
        lSubFc: ErpDecimal;
        lSubLc: ErpDecimal;
        weightTotal: string;
        volumeTotal: string;
        baseObjType: number | null;
        baseDocEntry: number | null;
        baseLineNum: number | null;
        isFromReserveInvoice: boolean;
        dim1Code: string | null;
        warehouseCode: string | null;
        batchNumber: string | null;
        expirationDate: string | null;
      }> = [];

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const bObjType = l.baseObjType ?? input.baseObjType ?? null;
        const bDocEntry = l.baseDocEntry ?? input.baseDocEntry ?? null;
        const bLineNum = l.baseLineNum ?? null;
        const qty = ErpDecimal.from(l.quantity, 6);
        if (qty.lte(0)) {
          throw new Mod06ApiError(400, 'PUR_INVALID_QTY', `Cantidad inválida en línea ${i + 1}.`);
        }

        let inheritedItemCode = l.itemCode ?? null;
        let inheritedItemId = l.itemId ?? null;
        let inheritedPriceFc = l.unitPriceFc;
        let inheritedTaxCode = l.taxCode;
        let isFromReserveInvoice = false;

        // Validar documento base (PO 22 o Factura de Reserva 18R)
        if (bObjType === 22 && bDocEntry !== null && bLineNum !== null) {
          const poLineRes = await client.query(
            `SELECT * FROM pur_order_lines WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3 FOR UPDATE`,
            [ctx.companyId, bDocEntry, bLineNum]
          );
          if (!poLineRes.rows.length) {
            throw new Mod06ApiError(404, 'PUR_PO_LINE_NOT_FOUND', `Línea PO (${bDocEntry}, ${bLineNum}) no existe.`);
          }
          const poLine = poLineRes.rows[0];
          const openQ = ErpDecimal.from(String(poLine.open_qty), 6);
          const origQ = ErpDecimal.from(String(poLine.quantity), 6);
          const tolPct = ErpDecimal.from(String(poLine.over_receipt_tol_pct ?? '0'), 6);
          const maxAllowed = openQ.add(origQ.mul(tolPct, 8, 'HALF_UP').div(100, 6, 'HALF_UP'));
          if (qty.gt(maxAllowed)) {
            throw new Mod06ApiError(
              422,
              'PUR_OVER_RECEIPT_NOT_ALLOWED',
              `Cantidad recibida (${qty.toFixed(2)}) excede el saldo abierto + tolerancia (${maxAllowed.toFixed(2)}) del Pedido #${bDocEntry}.`
            );
          }
          inheritedItemId = poLine.item_id ? Number(poLine.item_id) : inheritedItemId;
          inheritedItemCode = poLine.item_code ? String(poLine.item_code) : inheritedItemCode;
          if (inheritedPriceFc === undefined) inheritedPriceFc = String(poLine.unit_price_fc);
          if (!inheritedTaxCode) inheritedTaxCode = String(poLine.tax_code);
        } else if (bObjType === 18 && bDocEntry !== null && bLineNum !== null) {
          const invRes = await client.query(
            `SELECT i.is_reserve_invoice, i.exchange_rate, il.*
             FROM pur_invoices i
             JOIN pur_invoice_lines il ON il.doc_entry = i.doc_entry AND il.company_id = i.company_id
             WHERE i.company_id = $1 AND i.doc_entry = $2 AND il.line_num = $3 FOR UPDATE`,
            [ctx.companyId, bDocEntry, bLineNum]
          );
          if (!invRes.rows.length || !Boolean(invRes.rows[0].is_reserve_invoice)) {
            throw new Mod06ApiError(
              422,
              'PUR_INVALID_RESERVE_INVOICE_BASE',
              `Solo se permite recibir mercancía desde una Factura de Reserva de Proveedor (18R) válida.`
            );
          }
          const il = invRes.rows[0];
          const openQ = ErpDecimal.from(String(il.open_qty), 6);
          if (qty.gt(openQ)) {
            throw new Mod06ApiError(
              422,
              'PUR_OVER_RECEIPT_NOT_ALLOWED',
              `Cantidad recibida (${qty.toFixed(2)}) supera pendiente de entrega (${openQ.toFixed(2)}) en Factura de Reserva.`
            );
          }
          isFromReserveInvoice = true;
          inheritedItemId = il.item_id ? Number(il.item_id) : inheritedItemId;
          inheritedItemCode = il.item_code ? String(il.item_code) : inheritedItemCode;
          if (inheritedPriceFc === undefined) inheritedPriceFc = String(il.unit_price_fc);
          if (!inheritedTaxCode) inheritedTaxCode = String(il.tax_code);
        }

        const it = await this.resolveItemInTx(
          client,
          ctx.companyId,
          { itemId: inheritedItemId, itemCode: inheritedItemCode },
          true
        );
        const tax = await this.resolveTaxInTx(client, ctx.companyId, inheritedTaxCode ?? it?.taxCode ?? 'IVA10');
        const uFc = ErpDecimal.from(inheritedPriceFc ?? '0', 6);
        const uLc = uFc.mul(rate, 6, 'HALF_UP');
        const lSubFc = qty.mul(uFc, dec, 'HALF_UP');
        const lSubLc = qty.mul(uFc, 8, 'HALF_UP').mul(rate, dec, 'HALF_UP');

        // IVA No Deducible capitalizable al costo del inventario (Test 8)
        const totalTaxLc = lSubLc
          .mul(ErpDecimal.from(tax.ratePct, 6), 8, 'HALF_UP')
          .div(100, dec, 'HALF_UP');
        const nonDedPct = ErpDecimal.from(tax.nonDeductiblePct, 6);
        const nonDedCostLc =
          nonDedPct.gt(0) && !tax.nonDeductibleAccountCode
            ? totalTaxLc.mul(nonDedPct, 8, 'HALF_UP').div(100, dec, 'HALF_UP')
            : ErpDecimal.zero(dec);

        subFc = subFc.add(lSubFc);
        subLc = subLc.add(lSubLc);
        nonDedVatTotal = nonDedVatTotal.add(nonDedCostLc);

        prepLines.push({
          lineNum: i,
          itemId: it?.itemId ?? null,
          itemCode: it?.itemCode ?? inheritedItemCode ?? null,
          description: l.description?.trim() || it?.name || `Recepción línea ${i + 1}`,
          qty,
          uFc,
          uLc,
          taxCode: tax.taxCode,
          taxRatePct: tax.ratePct,
          nonDedPct: tax.nonDeductiblePct,
          nonDedCostLc,
          lSubFc,
          lSubLc,
          weightTotal: String(l.weightTotal ?? '1'),
          volumeTotal: String(l.volumeTotal ?? '1'),
          baseObjType: bObjType,
          baseDocEntry: bDocEntry,
          baseLineNum: bLineNum,
          isFromReserveInvoice,
          dim1Code: l.dim1Code ?? it?.dim1Code ?? null,
          warehouseCode: l.warehouseCode?.trim() || input.warehouseCode?.trim() || null,
          batchNumber: l.batchNumber?.trim() || null,
          expirationDate: l.expirationDate?.trim() || null,
        });
      }

      // Prorrateo proporcional de flete capitalizable en GRPO
      const totalInvLc = subLc.add(totalFreightCap).add(nonDedVatTotal);
      let allocFreightRem = totalFreightCap;
      const freightByLine = prepLines.map((pl, idx) => {
        if (totalFreightCap.isZero() || subLc.isZero()) return ErpDecimal.zero(dec);
        if (idx === prepLines.length - 1) return allocFreightRem;
        const share = totalFreightCap.mul(pl.lSubLc, 8, 'HALF_UP').div(subLc, dec, 'HALF_UP');
        allocFreightRem = allocFreightRem.sub(share);
        return share;
      });

      const hRes = await client.query(
        `INSERT INTO pur_goods_receipts (
           company_id, doc_num, bp_id, bp_code, bp_name, bp_ref_num,
           doc_status, posting_date, due_date, currency_code, exchange_rate,
           subtotal_fc, subtotal_lc, freight_cap_lc, non_deductible_vat_lc,
           total_inventory_lc, total_lc, use_perpetual_inv,
           base_obj_type, base_doc_entry, branch_id, remarks, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           'OPEN', $7::DATE, $8::DATE, $9::erp_currency, $10,
           $11, $12, $13, $14,
           $15, $15, $16,
           $17, $18, $19, $20, $21
         ) RETURNING doc_entry`,
        [
          ctx.companyId,
          docNum,
          vendor.bpId,
          vendor.bpCode,
          vendor.bpName,
          input.bpRefNum ?? null,
          postDate,
          dueDate,
          cur,
          rateStr,
          subFc.toFixed(dec),
          subLc.toFixed(dec),
          totalFreightCap.toFixed(dec),
          nonDedVatTotal.toFixed(dec),
          totalInvLc.toFixed(dec),
          usePerpetual,
          input.baseObjType ?? null,
          input.baseDocEntry ?? null,
          ctx.branchId ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(hRes.rows[0].doc_entry);

      // Asiento de Inventario Perpetuo (DR Inventario / CR Dotación 2.1.09.001 + Flete Puente 2.1.09.002)
      let journalEntryId: number | null = null;
      if (usePerpetual && totalInvLc.gt(0)) {
        const jeLines: Mod06JeLineDraft[] = [
          {
            accountCode: '1.1.04.001',
            debitLc: totalInvLc.toFixed(dec),
            creditLc: '0',
            lineMemo: `Entrada Inventario GRPO #${docNum}`,
          },
          {
            accountCode: '2.1.09.001',
            debitLc: '0',
            creditLc: subLc.add(nonDedVatTotal).toFixed(dec),
            lineMemo: `Dotación por Facturar GRPO #${docNum}`,
          },
        ];
        if (totalFreightCap.gt(0)) {
          jeLines.push({
            accountCode: '2.1.09.002',
            debitLc: '0',
            creditLc: totalFreightCap.toFixed(dec),
            lineMemo: `Flete Capitalizado GRPO #${docNum}`,
          });
        }
        journalEntryId = await this.postPurchaseJeInTx(client, ctx, {
          transType: 20,
          postingDate: postDate,
          dueDate,
          memo: `GRPO #${docNum} - ${vendor.bpName}`,
          ref1: input.bpRefNum ?? `GRPO-${docNum}`,
          sourceObjType: 20,
          sourceDocEntry: docEntry,
          lines: jeLines,
        });
        await client.query(
          `UPDATE pur_goods_receipts SET journal_entry_id = $3 WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, docEntry, journalEntryId]
        );
      }

      let hasUnbilledLines = false;
      for (let i = 0; i < prepLines.length; i++) {
        const pl = prepLines[i];
        const fAlloc = freightByLine[i];
        const stockVal = pl.lSubLc.add(pl.nonDedCostLc).add(fAlloc);
        const unitStockCost = pl.qty.gt(0) ? stockVal.div(pl.qty, 4, 'HALF_UP') : ErpDecimal.zero(4);

        const openQtyForBilling = pl.isFromReserveInvoice ? ErpDecimal.zero(6) : pl.qty;
        if (openQtyForBilling.gt(0)) hasUnbilledLines = true;

        await client.query(
          `INSERT INTO pur_goods_receipt_lines (
             doc_entry, line_num, company_id, item_id, item_code, description,
             quantity, open_qty, unit_price_fc, unit_price_lc, exchange_rate,
             tax_code, tax_rate_pct, non_deductible_pct, non_deductible_cost_lc,
             freight_alloc_lc, line_subtotal_fc, line_subtotal_lc, stock_value_lc,
             weight_total, volume_total, line_status,
             base_obj_type, base_doc_entry, base_line_num, dim1_code
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10, $11,
             $12, $13, $14, $15,
             $16, $17, $18, $19,
             $20, $21, $22,
             $23, $24, $25, $26
           )`,
          [
            docEntry,
            pl.lineNum,
            ctx.companyId,
            pl.itemId,
            pl.itemCode,
            pl.description,
            pl.qty.toFixed(6),
            openQtyForBilling.toFixed(6),
            pl.uFc.toFixed(6),
            pl.uLc.toFixed(6),
            rateStr,
            pl.taxCode,
            pl.taxRatePct,
            pl.nonDedPct,
            pl.nonDedCostLc.toFixed(dec),
            fAlloc.toFixed(dec),
            pl.lSubFc.toFixed(dec),
            pl.lSubLc.toFixed(dec),
            stockVal.toFixed(dec),
            pl.weightTotal,
            pl.volumeTotal,
            openQtyForBilling.isZero() ? 'CLOSED' : 'OPEN',
            pl.baseObjType,
            pl.baseDocEntry,
            pl.baseLineNum,
            pl.dim1Code,
          ]
        );

        let orderedDelta = '0';
        if (pl.baseObjType === 22 && pl.baseDocEntry !== null && pl.baseLineNum !== null) {
          const poLineUpd = await client.query(
            `UPDATE pur_order_lines
             SET open_qty = GREATEST(0, open_qty - $4::NUMERIC),
                 line_status = CASE WHEN GREATEST(0, open_qty - $4::NUMERIC) = 0 THEN 'CLOSED' ELSE line_status END
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3
             RETURNING open_qty`,
            [ctx.companyId, pl.baseDocEntry, pl.baseLineNum, pl.qty.toFixed(6)]
          );
          orderedDelta = pl.qty.negate().toFixed(6);
          if (poLineUpd.rows.length) {
            await client.query(
              `UPDATE pur_orders
               SET doc_status = CASE WHEN NOT EXISTS (
                 SELECT 1 FROM pur_order_lines WHERE company_id = $1 AND doc_entry = $2 AND open_qty > 0
               ) THEN 'CLOSED' ELSE doc_status END,
               updated_at = NOW()
               WHERE company_id = $1 AND doc_entry = $2`,
              [ctx.companyId, pl.baseDocEntry]
            );
          }
        } else if (pl.baseObjType === 18 && pl.baseDocEntry !== null && pl.baseLineNum !== null) {
          await client.query(
            `UPDATE pur_invoice_lines
             SET open_qty = GREATEST(0, open_qty - $4::NUMERIC),
                 line_status = CASE WHEN GREATEST(0, open_qty - $4::NUMERIC) = 0 THEN 'CLOSED' ELSE line_status END
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, pl.baseDocEntry, pl.baseLineNum, pl.qty.toFixed(6)]
          );
        }

        if (pl.itemId) {
          await this.applyInventoryDeltaInTx(client, {
            companyId: ctx.companyId,
            itemId: pl.itemId,
            warehouseCode: pl.warehouseCode,
            batchNumber: pl.batchNumber,
            expirationDate: pl.expirationDate,
            userId: ctx.userId,
            remarks: input.remarks ?? `Recepción compra #${docNum}`,
            inQty: pl.qty.toFixed(6),
            orderedDelta,
            valueDeltaLc: stockVal.toFixed(dec),
            lastPurchaseUnitCostLc: unitStockCost.toFixed(4),
            objType: 20,
            docEntry,
            docNum,
            lineNum: pl.lineNum,
            jeId: journalEntryId,
            postingDate: postDate,
            decimals: dec,
          });
        }

        if (pl.baseObjType && pl.baseDocEntry !== null) {
          await this.addDocRelationInTx(client, ctx.companyId, {
            baseObjType: pl.baseObjType,
            baseDocEntry: pl.baseDocEntry,
            baseDocNum: pl.baseDocEntry,
            targetObjType: 20,
            targetDocEntry: docEntry,
            targetDocNum: docNum,
          });
        }
      }

      if (!hasUnbilledLines) {
        await client.query(
          `UPDATE pur_goods_receipts SET doc_status = 'CLOSED' WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, docEntry]
        );
      }

      return {
        docEntry,
        docNum,
        totalInventoryLc: totalInvLc.toFixed(dec),
        journalEntryId,
      };
    });
  }

  async cancelGoodsReceipt(
    ctx: Mod02Context,
    docEntry: number,
    reason?: string
  ): Promise<{ cancelledDocEntry: number; reversalJeId: number | null }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const gRes = await client.query(
        `SELECT * FROM pur_goods_receipts WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!gRes.rows.length) {
        throw new Mod06ApiError(404, 'PUR_GRPO_NOT_FOUND', `GRPO #${docEntry} no encontrado.`);
      }
      const grpo = gRes.rows[0];
      if (String(grpo.cancel_status) !== 'NONE') {
        throw new Mod06ApiError(409, 'PUR_ALREADY_CANCELLED', `GRPO #${grpo.doc_num} ya fue cancelado.`);
      }

      // Edge Case #2: Bloquear cancelación si ya tiene Factura (18) o Landed Cost (69) activo
      const invRef = await client.query(
        `SELECT il.doc_entry
         FROM pur_invoice_lines il
         JOIN pur_invoices i ON i.doc_entry = il.doc_entry AND i.company_id = il.company_id
         WHERE il.company_id = $1 AND il.base_obj_type = 20 AND il.base_doc_entry = $2
           AND i.cancel_status = 'NONE'
         LIMIT 1`,
        [ctx.companyId, docEntry]
      );
      if (invRef.rows.length) {
        throw new Mod06ApiError(
          409,
          'PUR_GRPO_HAS_TARGET_DOCS',
          `No se puede cancelar la GRPO #${grpo.doc_num} porque está referenciada por la Factura #${invRef.rows[0].doc_entry}. Cancele primero la factura.`
        );
      }

      const lcRef = await client.query(
        `SELECT lci.doc_entry
         FROM pur_landed_cost_items lci
         JOIN pur_landed_costs lc ON lc.doc_entry = lci.doc_entry AND lc.company_id = lci.company_id
         WHERE lci.company_id = $1 AND lci.base_obj_type = 20 AND lci.base_doc_entry = $2
           AND lc.cancel_status = 'NONE'
         LIMIT 1`,
        [ctx.companyId, docEntry]
      );
      if (lcRef.rows.length) {
        throw new Mod06ApiError(
          409,
          'PUR_GRPO_HAS_TARGET_DOCS',
          `No se puede cancelar la GRPO #${grpo.doc_num} porque tiene Precios de Entrega (#${lcRef.rows[0].doc_entry}) activos asociados.`
        );
      }

      let reversalJeId: number | null = null;
      const postDate = isoDate(grpo.posting_date);
      if (grpo.journal_entry_id) {
        reversalJeId = await this.reverseJournalEntryInTx(
          client,
          ctx,
          Number(grpo.journal_entry_id),
          postDate,
          reason ?? `Cancelación GRPO #${grpo.doc_num}`,
          20,
          docEntry
        );
      }

      const lRes = await client.query(
        `SELECT * FROM pur_goods_receipt_lines WHERE company_id = $1 AND doc_entry = $2 ORDER BY line_num ASC FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      for (const l of lRes.rows) {
        if (l.item_id) {
          await this.applyInventoryDeltaInTx(client, {
            companyId: ctx.companyId,
            itemId: Number(l.item_id),
            outQty: String(l.quantity),
            orderedDelta: l.base_obj_type === 22 ? String(l.quantity) : '0',
            valueDeltaLc: ErpDecimal.from(String(l.stock_value_lc), dec).negate().toFixed(dec),
            objType: 20,
            docEntry,
            docNum: Number(grpo.doc_num),
            lineNum: Number(l.line_num),
            jeId: reversalJeId,
            postingDate: postDate,
            decimals: dec,
          });
        }
        if (l.base_obj_type === 22 && l.base_doc_entry !== null && l.base_line_num !== null) {
          await client.query(
            `UPDATE pur_order_lines
             SET open_qty = LEAST(quantity, open_qty + $4::NUMERIC), line_status = 'OPEN'
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, Number(l.base_doc_entry), Number(l.base_line_num), String(l.quantity)]
          );
          await client.query(
            `UPDATE pur_orders SET doc_status = 'OPEN', updated_at = NOW() WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(l.base_doc_entry)]
          );
        }
      }

      await client.query(
        `UPDATE pur_goods_receipts
         SET doc_status = 'CANCELLED', cancel_status = 'CANCELLED_ORIG', updated_at = NOW()
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      await client.query(
        `UPDATE pur_goods_receipt_lines
         SET open_qty = 0, line_status = 'CANCELLED'
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );

      return { cancelledDocEntry: docEntry, reversalJeId };
    });
  }

  // --------------------------------------------------------------------------
  // 6. Solicitud de Devolución (234000032) y Devolución de Mercancías (21)
  // --------------------------------------------------------------------------

  async listReturnRequests(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hRes = await client.query(
        `SELECT * FROM pur_return_requests WHERE company_id = $1 ORDER BY doc_entry DESC`,
        [ctx.companyId]
      );
      const lRes = await client.query(
        `SELECT * FROM pur_return_request_lines WHERE company_id = $1 ORDER BY doc_entry DESC, line_num ASC`,
        [ctx.companyId]
      );
      const map = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lRes.rows) {
        const arr = map.get(Number(l.doc_entry)) ?? [];
        arr.push(l);
        map.set(Number(l.doc_entry), arr);
      }
      return hRes.rows.map((h) => ({
        ...h,
        posting_date: isoDate(h.posting_date),
        req_date: isoDate(h.req_date),
        lines: map.get(Number(h.doc_entry)) ?? [],
      }));
    });
  }

  async createReturnRequest(
    ctx: Mod02Context,
    input: {
      bpId?: number | null;
      bpCode?: string | null;
      postingDate?: string;
      reqDate?: string;
      reasonCode?: string;
      baseObjType?: number | null;
      baseDocEntry?: number | null;
      remarks?: string | null;
      lines: Array<{
        itemId?: number | null;
        itemCode?: string | null;
        description?: string;
        quantity: string | number;
        unitPriceFc?: string | number;
        returnReason?: string;
        baseObjType?: number | null;
        baseDocEntry?: number | null;
        baseLineNum?: number | null;
      }>;
    }
  ): Promise<{ docEntry: number; docNum: number }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const vendor = await this.resolveVendorInTx(client, ctx.companyId, {
        bpId: input.bpId,
        bpCode: input.bpCode,
      });
      const postDate = input.postingDate ?? todayIso();
      const reqDate = input.reqDate ?? postDate;
      const docNum = await this.nextDocNumInTx(client, 'pur_return_requests', ctx.companyId);

      let totalLc = ErpDecimal.zero(dec);
      const prep = [];
      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const it = await this.resolveItemInTx(client, ctx.companyId, {
          itemId: l.itemId,
          itemCode: l.itemCode,
        });
        const q = ErpDecimal.from(l.quantity, 6);
        const p = ErpDecimal.from(l.unitPriceFc ?? it?.avgCostPyg ?? '0', 6);
        const lTot = q.mul(p, dec, 'HALF_UP');
        totalLc = totalLc.add(lTot);
        prep.push({
          lineNum: i,
          itemId: it?.itemId ?? null,
          itemCode: it?.itemCode ?? l.itemCode ?? null,
          desc: l.description ?? it?.name ?? `Devolución #${i + 1}`,
          q: q.toFixed(6),
          p: p.toFixed(6),
          lTot: lTot.toFixed(dec),
          reason: l.returnReason ?? input.reasonCode ?? 'DEFECTO_CALIDAD',
          baseObjType: l.baseObjType ?? input.baseObjType ?? null,
          baseDocEntry: l.baseDocEntry ?? input.baseDocEntry ?? null,
          baseLineNum: l.baseLineNum ?? null,
        });
      }

      const hRes = await client.query(
        `INSERT INTO pur_return_requests (
           company_id, doc_num, bp_id, bp_code, bp_name,
           posting_date, req_date, currency_code, exchange_rate,
           total_lc, reason_code, base_obj_type, base_doc_entry, remarks, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6::DATE, $7::DATE, $8::erp_currency, 1, $9, $10, $11, $12, $13, $14)
         RETURNING doc_entry`,
        [
          ctx.companyId,
          docNum,
          vendor.bpId,
          vendor.bpCode,
          vendor.bpName,
          postDate,
          reqDate,
          settings.localCurrency,
          totalLc.toFixed(dec),
          input.reasonCode ?? 'DEFECTO_CALIDAD',
          input.baseObjType ?? null,
          input.baseDocEntry ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(hRes.rows[0].doc_entry);
      for (const pl of prep) {
        await client.query(
          `INSERT INTO pur_return_request_lines (
             doc_entry, line_num, company_id, item_id, item_code, description,
             quantity, open_qty, unit_price_fc, unit_price_lc, line_total_lc,
             return_reason, base_obj_type, base_doc_entry, base_line_num
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, $8, $9, $10, $11, $12, $13)`,
          [
            docEntry,
            pl.lineNum,
            ctx.companyId,
            pl.itemId,
            pl.itemCode,
            pl.desc,
            pl.q,
            pl.p,
            pl.lTot,
            pl.reason,
            pl.baseObjType,
            pl.baseDocEntry,
            pl.baseLineNum,
          ]
        );
      }

      if (input.baseObjType && input.baseDocEntry) {
        await this.addDocRelationInTx(client, ctx.companyId, {
          baseObjType: input.baseObjType,
          baseDocEntry: input.baseDocEntry,
          baseDocNum: input.baseDocEntry,
          targetObjType: 234000032,
          targetDocEntry: docEntry,
          targetDocNum: docNum,
        });
      }

      return { docEntry, docNum };
    });
  }

  async listGoodsReturns(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hRes = await client.query(
        `SELECT * FROM pur_goods_returns WHERE company_id = $1 ORDER BY doc_entry DESC`,
        [ctx.companyId]
      );
      const lRes = await client.query(
        `SELECT * FROM pur_goods_return_lines WHERE company_id = $1 ORDER BY doc_entry DESC, line_num ASC`,
        [ctx.companyId]
      );
      const map = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lRes.rows) {
        const arr = map.get(Number(l.doc_entry)) ?? [];
        arr.push(l);
        map.set(Number(l.doc_entry), arr);
      }
      return hRes.rows.map((h) => ({
        ...h,
        posting_date: isoDate(h.posting_date),
        lines: map.get(Number(h.doc_entry)) ?? [],
      }));
    });
  }

  async createGoodsReturn(
    ctx: Mod02Context,
    input: {
      bpId?: number | null;
      bpCode?: string | null;
      postingDate?: string;
      reopenBasePo?: boolean;
      baseObjType?: number | null;
      baseDocEntry?: number | null;
      warehouseCode?: string | null;
      remarks?: string | null;
      lines: Array<{
        itemId?: number | null;
        itemCode?: string | null;
        description?: string;
        quantity: string | number;
        unitCostLc?: string | number;
        warehouseCode?: string | null;
        batchNumber?: string | null;
        baseObjType?: number | null;
        baseDocEntry?: number | null;
        baseLineNum?: number | null;
      }>;
    }
  ): Promise<{ docEntry: number; docNum: number; totalReturnedLc: string; journalEntryId: number | null }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const vendor = await this.resolveVendorInTx(client, ctx.companyId, {
        bpId: input.bpId,
        bpCode: input.bpCode,
      });
      const postDate = input.postingDate ?? todayIso();
      const docNum = await this.nextDocNumInTx(client, 'pur_goods_returns', ctx.companyId);

      let totalAllocCredit = ErpDecimal.zero(dec);
      let totalInvOut = ErpDecimal.zero(dec);
      const prep = [];

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const bObjType = l.baseObjType ?? input.baseObjType ?? null;
        const bDocEntry = l.baseDocEntry ?? input.baseDocEntry ?? null;
        const bLineNum = l.baseLineNum ?? null;
        const it = await this.resolveItemInTx(
          client,
          ctx.companyId,
          { itemId: l.itemId, itemCode: l.itemCode },
          true
        );
        const qty = ErpDecimal.from(l.quantity, 6);
        const curCost = ErpDecimal.from(l.unitCostLc ?? it?.avgCostPyg ?? '0', 6);
        const invOutVal = qty.mul(curCost, dec, 'HALF_UP');

        let grpoUnitVal = curCost;
        let poRefEntry: number | null = null;
        let poRefLine: number | null = null;
        if (bObjType === 20 && bDocEntry !== null && bLineNum !== null) {
          const gLineRes = await client.query(
            `SELECT * FROM pur_goods_receipt_lines
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3 FOR UPDATE`,
            [ctx.companyId, bDocEntry, bLineNum]
          );
          if (gLineRes.rows.length) {
            const gl = gLineRes.rows[0];
            grpoUnitVal = ErpDecimal.from(String(gl.unit_price_lc), 6);
            if (gl.base_obj_type === 22 && gl.base_doc_entry !== null) {
              poRefEntry = Number(gl.base_doc_entry);
              poRefLine = gl.base_line_num !== null ? Number(gl.base_line_num) : null;
            }
            await client.query(
              `UPDATE pur_goods_receipt_lines
               SET open_qty = GREATEST(0, open_qty - $4::NUMERIC),
                   returned_qty = returned_qty + $4::NUMERIC,
                   line_status = CASE WHEN GREATEST(0, open_qty - $4::NUMERIC) = 0 THEN 'CLOSED' ELSE line_status END
               WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
              [ctx.companyId, bDocEntry, bLineNum, qty.toFixed(6)]
            );
          }
        }

        const allocVal = qty.mul(grpoUnitVal, dec, 'HALF_UP');
        totalAllocCredit = totalAllocCredit.add(allocVal);
        totalInvOut = totalInvOut.add(invOutVal);

        prep.push({
          lineNum: i,
          itemId: it?.itemId ?? null,
          itemCode: it?.itemCode ?? l.itemCode ?? null,
          desc: l.description ?? it?.name ?? `Devolución #${i + 1}`,
          qty,
          curCost,
          invOutVal,
          bObjType,
          bDocEntry,
          bLineNum,
          poRefEntry,
          poRefLine,
          warehouseCode: l.warehouseCode?.trim() || input.warehouseCode?.trim() || null,
          batchNumber: l.batchNumber?.trim() || null,
        });
      }

      const hRes = await client.query(
        `INSERT INTO pur_goods_returns (
           company_id, doc_num, bp_id, bp_code, bp_name,
           posting_date, currency_code, reopen_base_po, total_returned_lc,
           base_obj_type, base_doc_entry, remarks, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6::DATE, $7::erp_currency, $8, $9, $10, $11, $12, $13)
         RETURNING doc_entry`,
        [
          ctx.companyId,
          docNum,
          vendor.bpId,
          vendor.bpCode,
          vendor.bpName,
          postDate,
          settings.localCurrency,
          Boolean(input.reopenBasePo),
          totalInvOut.toFixed(dec),
          input.baseObjType ?? null,
          input.baseDocEntry ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(hRes.rows[0].doc_entry);

      const priceVar = totalInvOut.sub(totalAllocCredit);
      const jeLines: Mod06JeLineDraft[] = [
        {
          accountCode: '2.1.09.001',
          debitLc: totalAllocCredit.toFixed(dec),
          creditLc: '0',
          lineMemo: `Reversa Dotación Devolución #${docNum}`,
        },
        {
          accountCode: '1.1.04.001',
          debitLc: '0',
          creditLc: totalInvOut.toFixed(dec),
          lineMemo: `Salida Inventario Devolución #${docNum}`,
        },
      ];
      if (!priceVar.isZero()) {
        jeLines.push({
          accountCode: '5.1.02.001',
          debitLc: priceVar.gt(0) ? priceVar.toFixed(dec) : '0',
          creditLc: priceVar.lt(0) ? priceVar.abs().toFixed(dec) : '0',
          lineMemo: `Varianza Costo Devolución #${docNum}`,
        });
      }

      const jeId = await this.postPurchaseJeInTx(client, ctx, {
        transType: 21,
        postingDate: postDate,
        memo: `Devolución Mercancías #${docNum} - ${vendor.bpName}`,
        sourceObjType: 21,
        sourceDocEntry: docEntry,
        lines: jeLines,
      });
      await client.query(
        `UPDATE pur_goods_returns SET journal_entry_id = $3 WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, jeId]
      );

      for (const pl of prep) {
        await client.query(
          `INSERT INTO pur_goods_return_lines (
             doc_entry, line_num, company_id, item_id, item_code, description,
             quantity, unit_cost_lc, line_total_lc, base_obj_type, base_doc_entry, base_line_num
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            docEntry,
            pl.lineNum,
            ctx.companyId,
            pl.itemId,
            pl.itemCode,
            pl.desc,
            pl.qty.toFixed(6),
            pl.curCost.toFixed(6),
            pl.invOutVal.toFixed(dec),
            pl.bObjType,
            pl.bDocEntry,
            pl.bLineNum,
          ]
        );

        let orderedDelta = '0';
        if (input.reopenBasePo && pl.poRefEntry !== null && pl.poRefLine !== null) {
          await client.query(
            `UPDATE pur_order_lines
             SET open_qty = LEAST(quantity, open_qty + $4::NUMERIC), line_status = 'OPEN'
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, pl.poRefEntry, pl.poRefLine, pl.qty.toFixed(6)]
          );
          await client.query(
            `UPDATE pur_orders SET doc_status = 'OPEN' WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, pl.poRefEntry]
          );
          orderedDelta = pl.qty.toFixed(6);
        }

        if (pl.itemId) {
          await this.applyInventoryDeltaInTx(client, {
            companyId: ctx.companyId,
            itemId: pl.itemId,
            warehouseCode: pl.warehouseCode,
            batchNumber: pl.batchNumber,
            userId: ctx.userId,
            remarks: input.remarks ?? `Devolución a proveedor #${docNum}`,
            outQty: pl.qty.toFixed(6),
            orderedDelta,
            valueDeltaLc: pl.invOutVal.negate().toFixed(dec),
            objType: 21,
            docEntry,
            docNum,
            lineNum: pl.lineNum,
            jeId,
            postingDate: postDate,
            decimals: dec,
          });
        }

        if (pl.bObjType === 234000032 && pl.bDocEntry !== null && pl.bLineNum !== null) {
          await client.query(
            `UPDATE pur_return_request_lines
             SET open_qty = GREATEST(0, open_qty - $4::NUMERIC),
                 line_status = CASE WHEN GREATEST(0, open_qty - $4::NUMERIC) = 0 THEN 'CLOSED' ELSE line_status END
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, pl.bDocEntry, pl.bLineNum, pl.qty.toFixed(6)]
          );
          await client.query(
            `UPDATE pur_return_requests SET doc_status = 'CLOSED' WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, pl.bDocEntry]
          );
        }
      }

      if (input.baseObjType && input.baseDocEntry) {
        await this.addDocRelationInTx(client, ctx.companyId, {
          baseObjType: input.baseObjType,
          baseDocEntry: input.baseDocEntry,
          baseDocNum: input.baseDocEntry,
          targetObjType: 21,
          targetDocEntry: docEntry,
          targetDocNum: docNum,
        });
      }

      return { docEntry, docNum, totalReturnedLc: totalInvOut.toFixed(dec), journalEntryId: jeId };
    });
  }

  // --------------------------------------------------------------------------
  // 7. Anticipos a Proveedores (ObjType 204 — Request & Invoice)
  // --------------------------------------------------------------------------

  async listDownPayments(
    ctx: Mod02Context,
    dpType?: 'REQUEST' | 'INVOICE' | null
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hRes = dpType
        ? await client.query(
            `SELECT * FROM pur_down_payments WHERE company_id = $1 AND dp_type = $2 ORDER BY doc_entry DESC`,
            [ctx.companyId, dpType]
          )
        : await client.query(
            `SELECT * FROM pur_down_payments WHERE company_id = $1 ORDER BY doc_entry DESC`,
            [ctx.companyId]
          );
      return hRes.rows.map((h) => ({
        ...h,
        posting_date: isoDate(h.posting_date),
        due_date: isoDate(h.due_date),
        available_to_draw_lc: ErpDecimal.from(String(h.paid_amount_lc ?? '0'), 4)
          .sub(String(h.drawn_amount_lc ?? '0'))
          .toFixed(2),
      }));
    });
  }

  async listAvailableDownPayments(
    ctx: Mod02Context,
    bpId: number
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT *, (paid_amount_lc - drawn_amount_lc) AS available_to_draw_lc
         FROM pur_down_payments
         WHERE company_id = $1
           AND bp_id = $2
           AND dp_type = 'INVOICE'
           AND doc_status <> 'CANCELLED'
           AND (paid_amount_lc - drawn_amount_lc) > 0
         ORDER BY doc_entry ASC`,
        [ctx.companyId, bpId]
      );
      return r.rows.map((h) => ({
        ...h,
        posting_date: isoDate(h.posting_date),
        due_date: isoDate(h.due_date),
      }));
    });
  }

  async createDownPayment(
    ctx: Mod02Context,
    input: {
      dpType: 'REQUEST' | 'INVOICE';
      bpId?: number | null;
      bpCode?: string | null;
      bpRefNum?: string | null;
      postingDate?: string;
      dueDate?: string;
      currencyCode?: string;
      exchangeRate?: string | number | null;
      netAmountFc: string | number;
      taxCode?: string;
      dpPct?: string | number;
      markAsPaid?: boolean;
      baseObjType?: number | null;
      baseDocEntry?: number | null;
      remarks?: string | null;
    }
  ): Promise<{
    docEntry: number;
    docNum: number;
    grossAmountLc: string;
    paidAmountLc: string;
    journalEntryId: number | null;
  }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const vendor = await this.resolveVendorInTx(client, ctx.companyId, {
        bpId: input.bpId,
        bpCode: input.bpCode,
      });

      const postDate = input.postingDate ?? todayIso();
      const dueDate = input.dueDate ?? postDate;
      const cur = (input.currencyCode ?? settings.localCurrency).trim().toUpperCase();
      const rateStr = await this.resolveRateInTx(
        client,
        ctx.companyId,
        cur,
        settings.localCurrency,
        postDate,
        input.exchangeRate
      );
      const rate = ErpDecimal.from(rateStr, 8);
      const tax = await this.resolveTaxInTx(client, ctx.companyId, input.taxCode ?? 'IVA10');

      const netFc = ErpDecimal.from(input.netAmountFc, dec);
      const netLc = netFc.mul(rate, dec, 'HALF_UP');
      const vatFc = netFc.mul(ErpDecimal.from(tax.ratePct, 6), 8, 'HALF_UP').div(100, dec, 'HALF_UP');
      const vatLc = netLc.mul(ErpDecimal.from(tax.ratePct, 6), 8, 'HALF_UP').div(100, dec, 'HALF_UP');
      const grossFc = netFc.add(vatFc);
      const grossLc = netLc.add(vatLc);

      const docNum = await this.nextDocNumInTx(client, 'pur_down_payments', ctx.companyId);
      const hRes = await client.query(
        `INSERT INTO pur_down_payments (
           company_id, doc_num, dp_type, bp_id, bp_code, bp_name, bp_ref_num,
           posting_date, due_date, currency_code, exchange_rate, dp_pct,
           net_amount_fc, net_amount_lc, vat_amount_fc, vat_amount_lc,
           gross_amount_fc, gross_amount_lc, paid_amount_lc, drawn_amount_lc,
           base_obj_type, base_doc_entry, remarks, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8::DATE, $9::DATE, $10::erp_currency, $11, $12,
           $13, $14, $15, $16, $17, $18, 0, 0,
           $19, $20, $21, $22
         ) RETURNING doc_entry`,
        [
          ctx.companyId,
          docNum,
          input.dpType,
          vendor.bpId,
          vendor.bpCode,
          vendor.bpName,
          input.bpRefNum ?? null,
          postDate,
          dueDate,
          cur,
          rateStr,
          ErpDecimal.from(input.dpPct ?? 100, 6).toFixed(6),
          netFc.toFixed(dec),
          netLc.toFixed(dec),
          vatFc.toFixed(dec),
          vatLc.toFixed(dec),
          grossFc.toFixed(dec),
          grossLc.toFixed(dec),
          input.baseObjType ?? null,
          input.baseDocEntry ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(hRes.rows[0].doc_entry);

      await client.query(
        `INSERT INTO pur_down_payment_lines (
           doc_entry, line_num, company_id, description, quantity, unit_price_fc,
           tax_code, tax_rate_pct, line_net_lc, line_vat_lc, line_gross_lc
         ) VALUES ($1, 0, $2, $3, 1, $4, $5, $6, $7, $8, $9)`,
        [
          docEntry,
          ctx.companyId,
          input.remarks ?? `Anticipo Proveedor ${vendor.bpName}`,
          netFc.toFixed(6),
          tax.taxCode,
          tax.ratePct,
          netLc.toFixed(dec),
          vatLc.toFixed(dec),
          grossLc.toFixed(dec),
        ]
      );

      let jeId: number | null = null;
      let paidLc = ErpDecimal.zero(dec);
      if (input.dpType === 'INVOICE') {
        const jeLines: Mod06JeLineDraft[] = [
          {
            accountCode: '1.1.06.001',
            debitLc: netLc.toFixed(dec),
            creditLc: '0',
            lineMemo: `Anticipo a Proveedor #${docNum}`,
          },
          {
            accountCode: '2.1.01.001',
            bpId: vendor.bpId,
            debitLc: '0',
            creditLc: grossLc.toFixed(dec),
            lineMemo: `CxP Anticipo #${docNum} - ${vendor.bpName}`,
          },
        ];
        if (vatLc.gt(0)) {
          jeLines.push({
            accountCode: '1.1.06.002',
            debitLc: vatLc.toFixed(dec),
            creditLc: '0',
            lineMemo: `IVA Crédito Anticipo #${docNum}`,
          });
        }
        jeId = await this.postPurchaseJeInTx(client, ctx, {
          transType: 204,
          postingDate: postDate,
          dueDate,
          memo: `Factura Anticipo Proveedor #${docNum} - ${vendor.bpName}`,
          ref1: input.bpRefNum ?? `DP-${docNum}`,
          sourceObjType: 204,
          sourceDocEntry: docEntry,
          bpIdForControl: vendor.bpId,
          lines: jeLines,
        });

        let payJeId: number | null = null;
        if (input.markAsPaid) {
          paidLc = grossLc;
          const bankAcct = cur === 'PYG' ? '1.1.01.001' : '1.1.01.002';
          payJeId = await this.postPurchaseJeInTx(client, ctx, {
            transType: 46,
            postingDate: postDate,
            dueDate,
            memo: `Pago Anticipo Proveedor #${docNum}`,
            ref1: `PAY-DP-${docNum}`,
            sourceObjType: 46,
            sourceDocEntry: docEntry,
            bpIdForControl: vendor.bpId,
            lines: [
              { accountCode: '2.1.01.001', bpId: vendor.bpId, debitLc: grossLc.toFixed(dec), creditLc: '0' },
              { accountCode: bankAcct, debitLc: '0', creditLc: grossLc.toFixed(dec) },
            ],
          });
        }

        await client.query(
          `UPDATE pur_down_payments
           SET journal_entry_id = $3, paid_amount_lc = $4, payment_journal_entry_id = $5
           WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, docEntry, jeId, paidLc.toFixed(dec), payJeId]
        );
      }

      if (input.baseObjType && input.baseDocEntry) {
        await this.addDocRelationInTx(client, ctx.companyId, {
          baseObjType: input.baseObjType,
          baseDocEntry: input.baseDocEntry,
          baseDocNum: input.baseDocEntry,
          targetObjType: 204,
          targetDocEntry: docEntry,
          targetDocNum: docNum,
        });
      }

      return {
        docEntry,
        docNum,
        grossAmountLc: grossLc.toFixed(dec),
        paidAmountLc: paidLc.toFixed(dec),
        journalEntryId: jeId,
      };
    });
  }

  async payDownPayment(
    ctx: Mod02Context,
    docEntry: number,
    postingDate?: string
  ): Promise<{ docEntry: number; paidAmountLc: string; paymentJournalEntryId: number | null }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const r = await client.query(
        `SELECT * FROM pur_down_payments WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!r.rows.length || String(r.rows[0].dp_type) !== 'INVOICE') {
        throw new Mod06ApiError(404, 'PUR_DP_NOT_FOUND', `Factura de anticipo #${docEntry} no encontrada.`);
      }
      const dp = r.rows[0];
      const grossLc = ErpDecimal.from(String(dp.gross_amount_lc), dec);
      const alreadyPaid = ErpDecimal.from(String(dp.paid_amount_lc ?? '0'), dec);
      const rem = grossLc.sub(alreadyPaid);
      if (rem.lte(0)) {
        return {
          docEntry,
          paidAmountLc: alreadyPaid.toFixed(dec),
          paymentJournalEntryId: dp.payment_journal_entry_id ? Number(dp.payment_journal_entry_id) : null,
        };
      }
      const payDate = postingDate ?? isoDate(dp.posting_date);
      const bankAcct = String(dp.currency_code).trim() === 'PYG' ? '1.1.01.001' : '1.1.01.002';
      const payJeId = await this.postPurchaseJeInTx(client, ctx, {
        transType: 46,
        postingDate: payDate,
        dueDate: payDate,
        memo: `Pago Anticipo Proveedor #${dp.doc_num} - ${dp.bp_name}`,
        ref1: `PAY-DP-${dp.doc_num}`,
        sourceObjType: 46,
        sourceDocEntry: docEntry,
        bpIdForControl: Number(dp.bp_id),
        lines: [
          { accountCode: '2.1.01.001', bpId: Number(dp.bp_id), debitLc: rem.toFixed(dec), creditLc: '0' },
          { accountCode: bankAcct, debitLc: '0', creditLc: rem.toFixed(dec) },
        ],
      });
      await client.query(
        `UPDATE pur_down_payments SET paid_amount_lc = gross_amount_lc, payment_journal_entry_id = $3
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, payJeId]
      );
      return {
        docEntry,
        paidAmountLc: grossLc.toFixed(dec),
        paymentJournalEntryId: payJeId,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 8. Factura de Proveedores (18) & Factura de Reserva (18R)
  // --------------------------------------------------------------------------

  async listInvoices(
    ctx: Mod02Context,
    isReserveFilter?: boolean | null
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hRes =
        isReserveFilter === true || isReserveFilter === false
          ? await client.query(
              `SELECT * FROM pur_invoices WHERE company_id = $1 AND is_reserve_invoice = $2 ORDER BY doc_entry DESC LIMIT 200`,
              [ctx.companyId, isReserveFilter]
            )
          : await client.query(
              `SELECT * FROM pur_invoices WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 200`,
              [ctx.companyId]
            );
      const lRes = await client.query(
        `SELECT * FROM pur_invoice_lines WHERE company_id = $1 ORDER BY doc_entry DESC, line_num ASC`,
        [ctx.companyId]
      );
      const wRes = await client.query(
        `SELECT * FROM pur_document_wht_lines WHERE company_id = $1 AND obj_type = 18 ORDER BY wht_line_id ASC`,
        [ctx.companyId]
      );
      const mapLines = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lRes.rows) {
        const arr = mapLines.get(Number(l.doc_entry)) ?? [];
        arr.push(l);
        mapLines.set(Number(l.doc_entry), arr);
      }
      const mapWht = new Map<number, Array<Record<string, unknown>>>();
      for (const w of wRes.rows) {
        const arr = mapWht.get(Number(w.doc_entry)) ?? [];
        arr.push(w);
        mapWht.set(Number(w.doc_entry), arr);
      }
      return hRes.rows.map((h) => ({
        ...h,
        posting_date: isoDate(h.posting_date),
        due_date: isoDate(h.due_date),
        tax_date: isoDate(h.tax_date),
        lines: mapLines.get(Number(h.doc_entry)) ?? [],
        whtLines: mapWht.get(Number(h.doc_entry)) ?? [],
      }));
    });
  }

  async createInvoice(
    ctx: Mod02Context,
    input: {
      bpId?: number | null;
      bpCode?: string | null;
      bpRefNum?: string | null;
      vendorTimbrado?: string | null;
      vendorTimbradoValidTo?: string | null;
      pyVoucherType?: 'FACTURA' | 'AUTOFACTURA' | 'DESPACHO_IMPORTACION' | 'BOLETA_RESIMPLE';
      autofacturaSellerCi?: string | null;
      autofacturaSellerName?: string | null;
      autofacturaSellerAddress?: string | null;
      autofacturaRegime?: string | null;
      ownTimbradoId?: number | null;
      docType?: 'ITEM' | 'SERVICE';
      isReserveInvoice?: boolean;
      postingDate?: string;
      dueDate?: string;
      taxDate?: string;
      currencyCode?: string;
      exchangeRate?: string | number | null;
      whtCodes?: string[];
      installments?: Array<{ dueDate: string; pctWeight: string | number }>;
      downPaymentsToDraw?: Array<{ dpDocEntry: number; drawnGrossLc: string | number }>;
      baseObjType?: number | null;
      baseDocEntry?: number | null;
      warehouseCode?: string | null;
      remarks?: string | null;
      lines: Array<{
        itemId?: number | null;
        itemCode?: string | null;
        description?: string;
        quantity: string | number;
        unitPriceFc: string | number;
        taxCode?: string;
        whtLiable?: boolean;
        warehouseCode?: string | null;
        batchNumber?: string | null;
        expirationDate?: string | null;
        expenseAccountCode?: string | null;
        baseObjType?: number | null;
        baseDocEntry?: number | null;
        baseLineNum?: number | null;
        dim1Code?: string | null;
      }>;
    }
  ): Promise<{
    docEntry: number;
    docNum: number;
    totalLc: string;
    whtTotalLc: string;
    dpDrawnGrossLc: string;
    netPayableLc: string;
    priceDiffLc: string;
    fxDiffLc: string;
    invDiffPortionLc: string;
    cogsDiffPortionLc: string;
    faCapitalizationEntry: number | null;
    createdAssetCodes: string[];
    journalEntryId: number | null;
  }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    if (!input.lines?.length) {
      throw new Mod06ApiError(400, 'PUR_INV_EMPTY', 'La factura de proveedor requiere al menos una línea.');
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const vendor = await this.resolveVendorInTx(client, ctx.companyId, {
        bpId: input.bpId,
        bpCode: input.bpCode,
      });

      const postDate = input.postingDate ?? todayIso();
      const dueDate = input.dueDate ?? postDate;
      const taxDate = input.taxDate ?? postDate;
      const cleanTimbrado = input.vendorTimbrado?.trim() || null;
      if (cleanTimbrado && !validateTimbradoNumber(cleanTimbrado)) {
        throw new Mod06ApiError(
          422,
          'PUR_INVALID_VENDOR_TIMBRADO',
          `El timbrado DNIT del comprobante ('${cleanTimbrado}') debe tener exactamente 8 dígitos numéricos.`
        );
      }
      const cleanTimbradoValidTo = input.vendorTimbradoValidTo?.trim().slice(0, 10) || null;
      if (cleanTimbradoValidTo && cleanTimbradoValidTo < taxDate.slice(0, 10)) {
        throw new Mod06ApiError(
          422,
          'PUR_VENDOR_TIMBRADO_EXPIRED',
          `El timbrado ${cleanTimbrado ?? ''} venció el ${cleanTimbradoValidTo}, antes de la fecha del comprobante (${taxDate.slice(0, 10)}).`
        );
      }

      // Guardia Anti-Duplicado de Nro Comprobante Proveedor (bp_ref_num)
      if (input.bpRefNum && input.bpRefNum.trim().length > 0) {
        const dup = await client.query(
          `SELECT doc_entry, doc_num FROM pur_invoices
           WHERE company_id = $1 AND bp_id = $2
             AND LOWER(TRIM(bp_ref_num)) = LOWER(TRIM($3))
             AND cancel_status = 'NONE'
           LIMIT 1`,
          [ctx.companyId, vendor.bpId, input.bpRefNum]
        );
        if (dup.rows.length) {
          throw new Mod06ApiError(
            409,
            'PUR_DUPLICATE_VENDOR_INVOICE_REF',
            `Ya existe una factura activa (#${dup.rows[0].doc_num}) para el proveedor ${vendor.bpCode} con el comprobante '${input.bpRefNum.trim()}'.`
          );
        }
      }
      const isReserve = Boolean(input.isReserveInvoice);
      const pyVoucherType = input.pyVoucherType ?? 'FACTURA';
      const docType = input.docType ?? 'ITEM';
      const cur = (input.currencyCode ?? settings.localCurrency).trim().toUpperCase();
      const rateStr = await this.resolveRateInTx(
        client,
        ctx.companyId,
        cur,
        settings.localCurrency,
        postDate,
        input.exchangeRate
      );
      const rate = ErpDecimal.from(rateStr, 8);
      const docNum = await this.nextDocNumInTx(client, 'pur_invoices', ctx.companyId);

      let subFc = ErpDecimal.zero(dec);
      let subLc = ErpDecimal.zero(dec);
      let dedVatLc = ErpDecimal.zero(dec);
      let nonDedVatTotal = ErpDecimal.zero(dec);
      let whtEligibleNet = ErpDecimal.zero(dec);
      let whtEligibleVat = ErpDecimal.zero(dec);

      let totalAllocClearLc = ErpDecimal.zero(dec);
      let totalPriceDiffLc = ErpDecimal.zero(dec);
      let totalFxDiffLc = ErpDecimal.zero(dec);
      let totalInvDiffLc = ErpDecimal.zero(dec);
      let totalCogsDiffLc = ErpDecimal.zero(dec);

      const jeLinesMap: Mod06JeLineDraft[] = [];
      const stockAuditPending: Array<{
        lineNum: number;
        itemId: number;
        inQty: string;
        orderedDelta: string;
        valueDeltaLc: string;
        lastPurchaseUnitCostLc: string | null;
        warehouseCode: string | null;
        batchNumber: string | null;
        expirationDate: string | null;
      }> = [];
      const fixedAssetLines: Array<{
        lineNum: number;
        assetCode: string;
        description: string;
        assetClassCode: string;
        isVirtual: boolean;
        qty: number;
        apcAmountLc: string;
      }> = [];

      const prepLines: Array<Record<string, unknown>> = [];

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const bObjType = l.baseObjType ?? input.baseObjType ?? null;
        const bDocEntry = l.baseDocEntry ?? input.baseDocEntry ?? null;
        const bLineNum = l.baseLineNum ?? null;
        const qty = ErpDecimal.from(l.quantity, 6);
        if (qty.lte(0)) {
          throw new Mod06ApiError(400, 'PUR_INVALID_QTY', `Cantidad inválida en línea ${i + 1}.`);
        }

        const it = await this.resolveItemInTx(
          client,
          ctx.companyId,
          { itemId: l.itemId, itemCode: l.itemCode },
          true
        );
        const tax = await this.resolveTaxInTx(client, ctx.companyId, l.taxCode ?? it?.taxCode ?? 'IVA10');
        const uFc = ErpDecimal.from(l.unitPriceFc, 6);
        const uLc = uFc.mul(rate, 6, 'HALF_UP');
        const lSubFc = qty.mul(uFc, dec, 'HALF_UP');
        const lSubLc = qty.mul(uFc, 8, 'HALF_UP').mul(rate, dec, 'HALF_UP');

        const lTotalTaxLc = lSubLc
          .mul(ErpDecimal.from(tax.ratePct, 6), 8, 'HALF_UP')
          .div(100, dec, 'HALF_UP');
        const nonDedPct = ErpDecimal.from(tax.nonDeductiblePct, 6);
        const lNonDedLc = nonDedPct.gt(0)
          ? lTotalTaxLc.mul(nonDedPct, 8, 'HALF_UP').div(100, dec, 'HALF_UP')
          : ErpDecimal.zero(dec);
        const lDedVatLc = lTotalTaxLc.sub(lNonDedLc);

        subFc = subFc.add(lSubFc);
        subLc = subLc.add(lSubLc);
        dedVatLc = dedVatLc.add(lDedVatLc);
        nonDedVatTotal = nonDedVatTotal.add(lNonDedLc);

        if (l.whtLiable !== false) {
          whtEligibleNet = whtEligibleNet.add(lSubLc);
          whtEligibleVat = whtEligibleVat.add(lDedVatLc);
        }

        let linePriceDiff = ErpDecimal.zero(dec);
        let lineFxDiff = ErpDecimal.zero(dec);
        let lineInvDiff = ErpDecimal.zero(dec);
        let lineCogsDiff = ErpDecimal.zero(dec);
        let isFa = Boolean(it?.isFixedAsset);

        // Decidir imputación contable según documento base y naturaleza
        if (bObjType === 20 && bDocEntry !== null && bLineNum !== null) {
          // Basada en GRPO (20): limpia dotación 2.1.09.001 y calcula Diferencia Precio / FX
          const gRes = await client.query(
            `SELECT g.exchange_rate AS hdr_rate, gl.*
             FROM pur_goods_receipts g
             JOIN pur_goods_receipt_lines gl ON gl.doc_entry = g.doc_entry AND gl.company_id = g.company_id
             WHERE gl.company_id = $1 AND gl.doc_entry = $2 AND gl.line_num = $3 FOR UPDATE`,
            [ctx.companyId, bDocEntry, bLineNum]
          );
          if (!gRes.rows.length) {
            throw new Mod06ApiError(404, 'PUR_GRPO_LINE_NOT_FOUND', `Línea GRPO (${bDocEntry}, ${bLineNum}) no existe.`);
          }
          const grpoLine = gRes.rows[0];
          const openQ = ErpDecimal.from(String(grpoLine.open_qty), 6);
          if (qty.gt(openQ)) {
            throw new Mod06ApiError(
              422,
              'PUR_INVOICE_EXCEEDS_GRPO',
              `Cantidad facturada (${qty.toFixed(2)}) excede saldo por facturar (${openQ.toFixed(2)}) en GRPO.`
            );
          }

          const gQty = ErpDecimal.from(String(grpoLine.quantity), 6);
          const propGrpoSubLc = ErpDecimal.from(String(grpoLine.line_subtotal_lc), dec)
            .mul(qty, 8, 'HALF_UP')
            .div(gQty, dec, 'HALF_UP');
          const propGrpoNonDed = ErpDecimal.from(String(grpoLine.non_deductible_cost_lc ?? '0'), dec)
            .mul(qty, 8, 'HALF_UP')
            .div(gQty, dec, 'HALF_UP');
          const allocClear = propGrpoSubLc.add(propGrpoNonDed);

          const curStockQty = it ? ErpDecimal.from(it.qtyOnHand, 6) : ErpDecimal.zero(6);
          const curStockVal = it
            ? curStockQty.mul(ErpDecimal.from(it.avgCostPyg, 4), dec, 'HALF_UP')
            : ErpDecimal.zero(dec);

          const variance = computeGrpoToInvoiceVariance({
            quantity: qty.toFixed(6),
            grpoUnitPriceFc: String(grpoLine.unit_price_fc),
            grpoRate: String(grpoLine.exchange_rate ?? grpoLine.hdr_rate),
            grpoLineTotalLc: propGrpoSubLc.toFixed(dec),
            invoiceUnitPriceFc: uFc.toFixed(6),
            invoiceRate: rateStr,
            invoiceLineTotalLc: lSubLc.toFixed(dec),
            qtyStillInStock: curStockQty.toFixed(6),
            currentStockValueLc: curStockVal.toFixed(dec),
            decimals: dec,
          });

          linePriceDiff = ErpDecimal.from(variance.priceDiffLc, dec);
          lineFxDiff = ErpDecimal.from(variance.fxDiffLc, dec);
          lineInvDiff = ErpDecimal.from(variance.invPortionLc, dec);
          lineCogsDiff = ErpDecimal.from(variance.cogsPortionLc, dec);

          totalAllocClearLc = totalAllocClearLc.add(allocClear);
          totalPriceDiffLc = totalPriceDiffLc.add(linePriceDiff);
          totalFxDiffLc = totalFxDiffLc.add(lineFxDiff);
          totalInvDiffLc = totalInvDiffLc.add(lineInvDiff);
          totalCogsDiffLc = totalCogsDiffLc.add(lineCogsDiff);

          jeLinesMap.push({
            accountCode: '2.1.09.001',
            debitLc: allocClear.toFixed(dec),
            creditLc: '0',
            lineMemo: `Cierre Dotación GRPO #${bDocEntry}`,
          });

          // Si el GRPO tuvo non-deductible diferente al de la factura, o ajustar contra varianza
          const nonDedDelta = lNonDedLc.sub(propGrpoNonDed);
          if (!nonDedDelta.isZero()) {
            jeLinesMap.push({
              accountCode: '5.1.02.001',
              debitLc: nonDedDelta.gt(0) ? nonDedDelta.toFixed(dec) : '0',
              creditLc: nonDedDelta.lt(0) ? nonDedDelta.abs().toFixed(dec) : '0',
              lineMemo: `Ajuste IVA No Ded. GRPO #${bDocEntry}`,
            });
          }

          if (!lineInvDiff.isZero()) {
            jeLinesMap.push({
              accountCode: '1.1.04.001',
              debitLc: lineInvDiff.gt(0) ? lineInvDiff.toFixed(dec) : '0',
              creditLc: lineInvDiff.lt(0) ? lineInvDiff.abs().toFixed(dec) : '0',
              lineMemo: `Reval. Inventario por Varianza Precio Factura`,
            });
            if (it) {
              stockAuditPending.push({
                lineNum: i,
                itemId: it.itemId,
                inQty: '0',
                orderedDelta: '0',
                valueDeltaLc: lineInvDiff.toFixed(dec),
                lastPurchaseUnitCostLc: null,
                warehouseCode: null,
                batchNumber: null,
                expirationDate: null,
              });
            }
          }
          if (!lineCogsDiff.isZero()) {
            jeLinesMap.push({
              accountCode: '5.1.02.001',
              debitLc: lineCogsDiff.gt(0) ? lineCogsDiff.toFixed(dec) : '0',
              creditLc: lineCogsDiff.lt(0) ? lineCogsDiff.abs().toFixed(dec) : '0',
              lineMemo: `Diferencia Precio Stock Ya Vendido`,
            });
          }
          if (!lineFxDiff.isZero()) {
            jeLinesMap.push({
              accountCode: lineFxDiff.gt(0) ? settings.exchangeLossAcctCode : settings.exchangeGainAcctCode,
              debitLc: lineFxDiff.gt(0) ? lineFxDiff.toFixed(dec) : '0',
              creditLc: lineFxDiff.lt(0) ? lineFxDiff.abs().toFixed(dec) : '0',
              lineMemo: `Diferencia de Cambio GRPO -> Factura`,
            });
          }

          await client.query(
            `UPDATE pur_goods_receipt_lines
             SET open_qty = GREATEST(0, open_qty - $4::NUMERIC),
                 line_status = CASE WHEN GREATEST(0, open_qty - $4::NUMERIC) = 0 THEN 'CLOSED' ELSE line_status END
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, bDocEntry, bLineNum, qty.toFixed(6)]
          );
          await client.query(
            `UPDATE pur_goods_receipts
             SET doc_status = CASE WHEN NOT EXISTS (
               SELECT 1 FROM pur_goods_receipt_lines WHERE company_id = $1 AND doc_entry = $2 AND open_qty > 0
             ) THEN 'CLOSED' ELSE doc_status END,
             updated_at = NOW()
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, bDocEntry]
          );
        } else if (isReserve) {
          // Factura de Reserva (18R): DR Dotación (2.1.09.001), 0 movimiento físico de stock
          const reserveCost = lSubLc.add(tax.nonDeductibleAccountCode ? ErpDecimal.zero(dec) : lNonDedLc);
          jeLinesMap.push({
            accountCode: '2.1.09.001',
            debitLc: reserveCost.toFixed(dec),
            creditLc: '0',
            lineMemo: `Factura Reserva Proveedor - Dotación Pendiente Recepción`,
          });
          if (tax.nonDeductibleAccountCode && lNonDedLc.gt(0)) {
            jeLinesMap.push({
              accountCode: tax.nonDeductibleAccountCode,
              debitLc: lNonDedLc.toFixed(dec),
              creditLc: '0',
            });
          }
        } else if (isFa && it) {
          // Activo Fijo: debita cuenta puente 1.2.09.001 y capitaliza atómicamente
          const capCost = lSubLc.add(lNonDedLc);
          const faClassCode = it.faClassCode ?? 'FA-EQUIP';
          jeLinesMap.push({
            accountCode: '1.2.09.001',
            debitLc: capCost.toFixed(dec),
            creditLc: '0',
            lineMemo: `Puente Capitalización AF ${it.itemCode}`,
          });
          fixedAssetLines.push({
            lineNum: i,
            assetCode: it.itemCode,
            description: l.description ?? it.name,
            assetClassCode: faClassCode,
            isVirtual: it.isVirtualAsset,
            qty: Math.max(1, Math.round(Number(qty.toFixed(0)))),
            apcAmountLc: capCost.toFixed(dec),
          });
        } else if (docType === 'SERVICE' || !it) {
          const expAcct = l.expenseAccountCode?.trim() || '6.1.03.001';
          jeLinesMap.push({
            accountCode: expAcct,
            debitLc: lSubLc.add(tax.nonDeductibleAccountCode ? ErpDecimal.zero(dec) : lNonDedLc).toFixed(dec),
            creditLc: '0',
            lineMemo: l.description ?? 'Servicio / Gasto Proveedor',
            dim1Code: l.dim1Code ?? null,
          });
        } else {
          // Factura Directa o basada en PO (sin GRPO previo): entra directo a Inventario
          const capStock = lSubLc.add(tax.nonDeductibleAccountCode ? ErpDecimal.zero(dec) : lNonDedLc);
          const uCost = qty.gt(0) ? capStock.div(qty, 4, 'HALF_UP') : ErpDecimal.zero(4);
          jeLinesMap.push({
            accountCode: '1.1.04.001',
            debitLc: capStock.toFixed(dec),
            creditLc: '0',
            lineMemo: `Compra Directa Inventario ${it.itemCode}`,
          });
          let orderedDelta = '0';
          if (bObjType === 22 && bDocEntry !== null && bLineNum !== null) {
            await client.query(
              `UPDATE pur_order_lines
               SET open_qty = GREATEST(0, open_qty - $4::NUMERIC),
                   line_status = CASE WHEN GREATEST(0, open_qty - $4::NUMERIC) = 0 THEN 'CLOSED' ELSE line_status END
               WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
              [ctx.companyId, bDocEntry, bLineNum, qty.toFixed(6)]
            );
            await client.query(
              `UPDATE pur_orders
               SET doc_status = CASE WHEN NOT EXISTS (
                 SELECT 1 FROM pur_order_lines WHERE company_id = $1 AND doc_entry = $2 AND open_qty > 0
               ) THEN 'CLOSED' ELSE doc_status END
               WHERE company_id = $1 AND doc_entry = $2`,
              [ctx.companyId, bDocEntry]
            );
            orderedDelta = qty.negate().toFixed(6);
          }
          stockAuditPending.push({
            lineNum: i,
            itemId: it.itemId,
            inQty: qty.toFixed(6),
            orderedDelta,
            valueDeltaLc: capStock.toFixed(dec),
            lastPurchaseUnitCostLc: uCost.toFixed(4),
            warehouseCode: l.warehouseCode?.trim() || input.warehouseCode?.trim() || null,
            batchNumber: l.batchNumber?.trim() || null,
            expirationDate: l.expirationDate?.trim() || null,
          });
        }

        if (lDedVatLc.gt(0)) {
          jeLinesMap.push({
            accountCode: tax.taxAccountCode,
            debitLc: lDedVatLc.toFixed(dec),
            creditLc: '0',
            taxCode: tax.taxCode,
            lineMemo: `IVA Crédito ${tax.taxCode}`,
          });
        }

        const lTotalLc = lSubLc.add(lDedVatLc).add(lNonDedLc);
        prepLines.push({
          lineNum: i,
          itemId: it?.itemId ?? null,
          itemCode: it?.itemCode ?? l.itemCode ?? null,
          description: l.description?.trim() || it?.name || `Factura línea ${i + 1}`,
          qty: qty.toFixed(6),
          openQty: isReserve ? qty.toFixed(6) : '0',
          uFc: uFc.toFixed(6),
          uLc: uLc.toFixed(6),
          taxCode: tax.taxCode,
          taxRatePct: tax.ratePct,
          nonDedPct: tax.nonDeductiblePct,
          lDedVatLc: lDedVatLc.toFixed(dec),
          lNonDedLc: lNonDedLc.toFixed(dec),
          lSubFc: lSubFc.toFixed(dec),
          lSubLc: lSubLc.toFixed(dec),
          lTotLc: lTotalLc.toFixed(dec),
          whtLiable: l.whtLiable !== false,
          expAcct: l.expenseAccountCode ?? null,
          linePriceDiff: linePriceDiff.toFixed(dec),
          lineFxDiff: lineFxDiff.toFixed(dec),
          lineInvDiff: lineInvDiff.toFixed(dec),
          lineCogsDiff: lineCogsDiff.toFixed(dec),
          isFa,
          lineStatus: isReserve ? 'OPEN' : 'CLOSED',
          bObjType,
          bDocEntry,
          bLineNum,
          dim1Code: l.dim1Code ?? it?.dim1Code ?? null,
        });
      }

      const totalGrossLc = subLc.add(dedVatLc).add(nonDedVatTotal);
      const totalGrossFc = subFc.add(
        dedVatLc
          .add(nonDedVatTotal)
          .div(rate.gt(0) ? rate : ErpDecimal.from(1, 8), dec, 'HALF_UP')
      );

      // Cálculo de Retenciones WHT
      let whtTotalLc = ErpDecimal.zero(dec);
      const whtApplied: Array<{
        code: string;
        category: string;
        baseType: string;
        taxableLc: string;
        ratePct: string;
        whtAmountLc: string;
        glAcct: string;
      }> = [];

      if (input.whtCodes?.length) {
        for (const wCode of input.whtCodes) {
          const wRes = await client.query(
            `SELECT * FROM pur_wht_codes WHERE company_id = $1 AND code = $2 AND is_active = TRUE LIMIT 1`,
            [ctx.companyId, wCode.trim()]
          );
          if (!wRes.rows.length) {
            throw new Mod06ApiError(404, 'PUR_WHT_NOT_FOUND', `Código de retención '${wCode}' no existe.`);
          }
          const w = wRes.rows[0];
          const taxable = String(w.base_type) === 'VAT' ? whtEligibleVat : whtEligibleNet;
          const threshold = ErpDecimal.from(String(w.threshold_amount_lc ?? '0'), dec);
          let wAmt = ErpDecimal.zero(dec);
          if (String(w.category) === 'INVOICE' && taxable.gte(threshold) && taxable.gt(0)) {
            wAmt = taxable
              .mul(ErpDecimal.from(String(w.rate_pct), 6), 8, 'HALF_UP')
              .div(100, dec, 'HALF_UP');
          }
          whtTotalLc = whtTotalLc.add(wAmt);
          whtApplied.push({
            code: String(w.code),
            category: String(w.category),
            baseType: String(w.base_type),
            taxableLc: taxable.toFixed(dec),
            ratePct: String(w.rate_pct),
            whtAmountLc: wAmt.toFixed(dec),
            glAcct: String(w.gl_account_code ?? '2.1.06.001'),
          });
          if (wAmt.gt(0)) {
            jeLinesMap.push({
              accountCode: String(w.gl_account_code ?? '2.1.06.001'),
              debitLc: '0',
              creditLc: wAmt.toFixed(dec),
              lineMemo: `Retención ${w.code} Factura #${docNum}`,
            });
          }
        }
      }

      // Aplicación de Anticipos Pagados (ObjType 204)
      let dpDrawnNetTotal = ErpDecimal.zero(dec);
      let dpDrawnVatTotal = ErpDecimal.zero(dec);
      let dpDrawnGrossTotal = ErpDecimal.zero(dec);
      const dpDraws: Array<{ dpDocEntry: number; net: string; vat: string; gross: string }> = [];

      if (input.downPaymentsToDraw?.length) {
        for (const draw of input.downPaymentsToDraw) {
          const dpRes = await client.query(
            `SELECT * FROM pur_down_payments WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
            [ctx.companyId, draw.dpDocEntry]
          );
          if (!dpRes.rows.length) {
            throw new Mod06ApiError(404, 'PUR_DP_NOT_FOUND', `Anticipo #${draw.dpDocEntry} no encontrado.`);
          }
          const dp = dpRes.rows[0];
          const avail = ErpDecimal.from(String(dp.paid_amount_lc), dec).sub(String(dp.drawn_amount_lc));
          const reqGross = ErpDecimal.from(draw.drawnGrossLc, dec);
          if (reqGross.lte(0) || reqGross.gt(avail)) {
            throw new Mod06ApiError(
              422,
              'PUR_DP_INSUFFICIENT_BALANCE',
              `Anticipo #${dp.doc_num} disponible ${avail.toFixed(dec)}, solicitado ${reqGross.toFixed(dec)}.`
            );
          }

          const dpGross = ErpDecimal.from(String(dp.gross_amount_lc), dec);
          const dpVat = ErpDecimal.from(String(dp.vat_amount_lc), dec);
          const dVat =
            dpGross.gt(0) && dpVat.gt(0)
              ? dpVat.mul(reqGross, 8, 'HALF_UP').div(dpGross, dec, 'HALF_UP')
              : ErpDecimal.zero(dec);
          const dNet = reqGross.sub(dVat);

          dpDrawnNetTotal = dpDrawnNetTotal.add(dNet);
          dpDrawnVatTotal = dpDrawnVatTotal.add(dVat);
          dpDrawnGrossTotal = dpDrawnGrossTotal.add(reqGross);
          dpDraws.push({
            dpDocEntry: draw.dpDocEntry,
            net: dNet.toFixed(dec),
            vat: dVat.toFixed(dec),
            gross: reqGross.toFixed(dec),
          });

          if (dNet.gt(0)) {
            jeLinesMap.push({
              accountCode: '1.1.06.001',
              debitLc: '0',
              creditLc: dNet.toFixed(dec),
              lineMemo: `Aplicación Anticipo #${dp.doc_num}`,
            });
          }
          if (dVat.gt(0)) {
            jeLinesMap.push({
              accountCode: '1.1.06.002',
              debitLc: '0',
              creditLc: dVat.toFixed(dec),
              lineMemo: `Cierre IVA Anticipo #${dp.doc_num}`,
            });
          }
        }
      }

      const netPayableLc = totalGrossLc.sub(whtTotalLc).sub(dpDrawnGrossTotal);
      if (netPayableLc.lt(0)) {
        throw new Mod06ApiError(
          422,
          'PUR_NET_PAYABLE_NEGATIVE',
          `La suma de retenciones + anticipos excede el total de la factura.`
        );
      }

      if (netPayableLc.gt(0)) {
        jeLinesMap.push({
          accountCode: '2.1.01.001',
          bpId: vendor.bpId,
          debitLc: '0',
          creditLc: netPayableLc.toFixed(dec),
          lineMemo: `Factura Proveedor ${input.bpRefNum ?? `#${docNum}`} - ${vendor.bpName}`,
        });
      }

      const hRes = await client.query(
        `INSERT INTO pur_invoices (
           company_id, doc_num, bp_id, bp_code, bp_name, bp_ref_num, vendor_timbrado, vendor_timbrado_valid_to,
           py_voucher_type, autofactura_seller_ci, autofactura_seller_name, autofactura_seller_address,
           autofactura_regime, own_timbrado_id,
           doc_type, is_reserve_invoice, doc_status, posting_date, due_date, tax_date,
           currency_code, exchange_rate, subtotal_fc, subtotal_lc, vat_fc, vat_lc,
           non_deductible_vat_lc, wht_total_lc, dp_drawn_net_lc, dp_drawn_vat_lc,
           dp_drawn_gross_lc, price_diff_lc, fx_diff_lc, inv_diff_portion_lc,
           cogs_diff_portion_lc, total_fc, total_lc, net_payable_lc,
           base_obj_type, base_doc_entry, branch_id, remarks, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8::DATE,
           $9, $10, $11, $12,
           $13, $14,
           $15, $16, $17, $18::DATE, $19::DATE, $20::DATE,
           $21::erp_currency, $22, $23, $24, $25, $26,
           $27, $28, $29, $30, $31, $32, $33, $34,
           $35, $36, $37, $38, $39, $40, $41, $42, $43
         ) RETURNING doc_entry`,
        [
          ctx.companyId,
          docNum,
          vendor.bpId,
          vendor.bpCode,
          vendor.bpName,
          input.bpRefNum ?? null,
          cleanTimbrado,
          cleanTimbradoValidTo,
          pyVoucherType,
          input.autofacturaSellerCi ?? null,
          input.autofacturaSellerName ?? null,
          input.autofacturaSellerAddress ?? null,
          input.autofacturaRegime ?? null,
          input.ownTimbradoId ?? null,
          docType,
          isReserve,
          netPayableLc.isZero() ? 'CLOSED' : 'OPEN',
          postDate,
          dueDate,
          taxDate,
          cur,
          rateStr,
          subFc.toFixed(dec),
          subLc.toFixed(dec),
          vatAmountFcFallback(dedVatLc, rate, dec),
          dedVatLc.toFixed(dec),
          nonDedVatTotal.toFixed(dec),
          whtTotalLc.toFixed(dec),
          dpDrawnNetTotal.toFixed(dec),
          dpDrawnVatTotal.toFixed(dec),
          dpDrawnGrossTotal.toFixed(dec),
          totalPriceDiffLc.toFixed(dec),
          totalFxDiffLc.toFixed(dec),
          totalInvDiffLc.toFixed(dec),
          totalCogsDiffLc.toFixed(dec),
          totalGrossFc.toFixed(dec),
          totalGrossLc.toFixed(dec),
          netPayableLc.toFixed(dec),
          input.baseObjType ?? null,
          input.baseDocEntry ?? null,
          ctx.branchId ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(hRes.rows[0].doc_entry);

      const jeId = await this.postPurchaseJeInTx(client, ctx, {
        transType: 18,
        postingDate: postDate,
        dueDate,
        memo: `${isReserve ? 'Factura Reserva 18R' : 'Factura Proveedor 18'} #${docNum} (${input.bpRefNum ?? 'S/N'})`,
        ref1: input.bpRefNum ?? `AP-${docNum}`,
        sourceObjType: 18,
        sourceDocEntry: docEntry,
        bpIdForControl: vendor.bpId,
        lines: jeLinesMap,
      });

      // Registrar cuotas
      const insts = input.installments?.length
        ? input.installments
        : [{ dueDate, pctWeight: 100 }];
      let remInstLc = netPayableLc;
      for (let idx = 0; idx < insts.length; idx++) {
        const inst = insts[idx];
        const w = ErpDecimal.from(inst.pctWeight, 6);
        const amtLc =
          idx === insts.length - 1
            ? remInstLc
            : netPayableLc.mul(w, 8, 'HALF_UP').div(100, dec, 'HALF_UP');
        remInstLc = remInstLc.sub(amtLc);
        await client.query(
          `INSERT INTO pur_document_installments (
             company_id, obj_type, doc_entry, inst_num, due_date, pct_weight, amount_fc, amount_lc, status
           ) VALUES ($1, 18, $2, $3, $4::DATE, $5, $6, $7, $8)`,
          [
            ctx.companyId,
            docEntry,
            idx + 1,
            inst.dueDate,
            w.toFixed(6),
            amtLc.div(rate.gt(0) ? rate : ErpDecimal.from(1, 8), dec, 'HALF_UP').toFixed(dec),
            amtLc.toFixed(dec),
            amtLc.isZero() ? 'CLOSED' : 'OPEN',
          ]
        );
      }

      // Registrar líneas WHT y cruce de anticipos
      for (const wl of whtApplied) {
        await client.query(
          `INSERT INTO pur_document_wht_lines (
             company_id, obj_type, doc_entry, wht_code, category, base_type,
             taxable_amount_lc, rate_pct, wht_amount_lc, gl_account_code
           ) VALUES ($1, 18, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            ctx.companyId,
            docEntry,
            wl.code,
            wl.category,
            wl.baseType,
            wl.taxableLc,
            wl.ratePct,
            wl.whtAmountLc,
            wl.glAcct,
          ]
        );
      }

      for (const dd of dpDraws) {
        await client.query(
          `INSERT INTO pur_invoice_down_payments (
             company_id, invoice_doc_entry, dp_doc_entry, drawn_net_lc, drawn_vat_lc, drawn_gross_lc
           ) VALUES ($1, $2, $3, $4, $5, $6)`,
          [ctx.companyId, docEntry, dd.dpDocEntry, dd.net, dd.vat, dd.gross]
        );
        await client.query(
          `UPDATE pur_down_payments
           SET drawn_amount_lc = drawn_amount_lc + $3::NUMERIC,
               doc_status = CASE WHEN drawn_amount_lc + $3::NUMERIC >= paid_amount_lc THEN 'CLOSED' ELSE 'OPEN' END
           WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, dd.dpDocEntry, dd.gross]
        );
      }

      // Capitalizar Activos Fijos dentro de la misma transacción ACID
      let faCapitalizationEntry: number | null = null;
      const createdAssetCodesAll: string[] = [];
      const createdAssetsByLine = new Map<number, string[]>();
      for (const fa of fixedAssetLines) {
        // Asegurar ficha raíz en fa_assets si no existe aún
        const existingAsset = await client.query(
          `SELECT asset_code, is_virtual_asset FROM fa_assets WHERE company_id = $1 AND asset_code = $2`,
          [ctx.companyId, fa.assetCode]
        );
        if (!existingAsset.rows.length) {
          const clsRes = await client.query(
            `SELECT asset_class_id FROM fa_asset_classes WHERE company_id = $1 AND code = $2 LIMIT 1`,
            [ctx.companyId, fa.assetClassCode]
          );
          if (!clsRes.rows.length) {
            throw new Mod06ApiError(
              400,
              'PUR_FA_CLASS_MISSING',
              `La clase de activo fijo '${fa.assetClassCode}' no existe en Finanzas -> Activos Fijos.`
            );
          }
          await client.query(
            `INSERT INTO fa_assets (
               company_id, asset_code, description, asset_class_id, is_virtual_asset, created_by, updated_by
             ) VALUES ($1, $2, $3, $4, $5, $6, $6)`,
            [
              ctx.companyId,
              fa.assetCode,
              fa.description,
              Number(clsRes.rows[0].asset_class_id),
              fa.isVirtual,
              ctx.userId,
            ]
          );
        }

        const capRes = await this.fixedAssets.capitalizeFixedAssetInTx(client, ctx, {
          assetCode: fa.assetCode,
          postingDate: postDate,
          assetValueDate: postDate,
          apcAmountLc: fa.apcAmountLc,
          quantity: fa.qty,
          remarks: `Capitalización automática desde Factura Proveedor #${docNum}`,
          sourceObjType: 18,
          sourceDocEntry: docEntry,
        });
        faCapitalizationEntry = capRes.faDocEntry;
        createdAssetsByLine.set(fa.lineNum, capRes.createdAssetCodes);
        createdAssetCodesAll.push(...capRes.createdAssetCodes);
      }

      // Insertar líneas de factura y aplicar movimientos de inventario pendientes
      for (const pl of prepLines) {
        const lineNum = Number(pl.lineNum);
        const lineAssets = createdAssetsByLine.get(lineNum) ?? [];
        await client.query(
          `INSERT INTO pur_invoice_lines (
             doc_entry, line_num, company_id, item_id, item_code, description,
             quantity, open_qty, unit_price_fc, unit_price_lc, tax_code, tax_rate_pct,
             deductible_vat_lc, non_deductible_vat_lc,
             line_subtotal_fc, line_subtotal_lc, line_vat_lc, line_total_lc,
             wht_liable, expense_account_code,
             price_diff_lc, fx_diff_lc, inv_diff_lc, cogs_diff_lc,
             is_fixed_asset, created_asset_codes, line_status,
             base_obj_type, base_doc_entry, base_line_num, dim1_code
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10, $11, $12,
             $13, $14, $15, $16, $17, $18,
             $19, $20, $21, $22, $23, $24,
             $25, $26::jsonb, $27, $28, $29, $30, $31
           )`,
          [
            docEntry,
            lineNum,
            ctx.companyId,
            pl.itemId,
            pl.itemCode,
            pl.description,
            pl.qty,
            pl.openQty,
            pl.uFc,
            pl.uLc,
            pl.taxCode,
            pl.taxRatePct,
            pl.lDedVatLc,
            pl.lNonDedLc,
            pl.lSubFc,
            pl.lSubLc,
            pl.lDedVatLc,
            pl.lTotLc,
            pl.whtLiable,
            pl.expAcct,
            pl.linePriceDiff,
            pl.lineFxDiff,
            pl.lineInvDiff,
            pl.lineCogsDiff,
            pl.isFa,
            JSON.stringify(lineAssets),
            pl.lineStatus,
            pl.bObjType,
            pl.bDocEntry,
            pl.bLineNum,
            pl.dim1Code,
          ]
        );

        if (pl.bObjType && pl.bDocEntry !== null) {
          await this.addDocRelationInTx(client, ctx.companyId, {
            baseObjType: Number(pl.bObjType),
            baseDocEntry: Number(pl.bDocEntry),
            baseDocNum: Number(pl.bDocEntry),
            targetObjType: 18,
            targetDocEntry: docEntry,
            targetDocNum: docNum,
          });
        }
      }

      for (const sa of stockAuditPending) {
        await this.applyInventoryDeltaInTx(client, {
          companyId: ctx.companyId,
          itemId: sa.itemId,
          warehouseCode: sa.warehouseCode,
          batchNumber: sa.batchNumber,
          expirationDate: sa.expirationDate,
          userId: ctx.userId,
          remarks: input.remarks ?? `Factura directa compra #${docNum}`,
          inQty: sa.inQty,
          orderedDelta: sa.orderedDelta,
          valueDeltaLc: sa.valueDeltaLc,
          lastPurchaseUnitCostLc: sa.lastPurchaseUnitCostLc,
          objType: 18,
          docEntry,
          docNum,
          lineNum: sa.lineNum,
          jeId,
          postingDate: postDate,
          decimals: dec,
        });
      }

      await client.query(
        `UPDATE pur_invoices SET journal_entry_id = $3, fa_capitalization_entry = $4
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, jeId, faCapitalizationEntry]
      );

      if (!isReserve) {
        let rgGrav10 = ErpDecimal.zero(dec);
        let rgIva10 = ErpDecimal.zero(dec);
        let rgGrav5 = ErpDecimal.zero(dec);
        let rgIva5 = ErpDecimal.zero(dec);
        let rgExento = ErpDecimal.zero(dec);
        for (const pl of prepLines) {
          const rPct = Number(pl.taxRatePct ?? 0);
          const lSub = ErpDecimal.from(String(pl.lSubLc), dec);
          const lDedVat = ErpDecimal.from(String(pl.lDedVatLc), dec);
          const lNonDed = ErpDecimal.from(String(pl.lNonDedLc), dec);
          const ndPct = Number(pl.nonDedPct ?? 0);
          const dedRatioPct = Math.max(0, 100 - ndPct);
          if (rPct === 10 && pyVoucherType !== 'AUTOFACTURA') {
            const dedNet = ndPct > 0 ? lSub.mul(dedRatioPct, 8, 'HALF_UP').div(100, dec, 'HALF_UP') : lSub;
            const nonDedNet = lSub.sub(dedNet);
            rgGrav10 = rgGrav10.add(dedNet);
            rgIva10 = rgIva10.add(lDedVat);
            rgExento = rgExento.add(nonDedNet).add(lNonDed);
          } else if (rPct === 5 && pyVoucherType !== 'AUTOFACTURA') {
            const dedNet = ndPct > 0 ? lSub.mul(dedRatioPct, 8, 'HALF_UP').div(100, dec, 'HALF_UP') : lSub;
            const nonDedNet = lSub.sub(dedNet);
            rgGrav5 = rgGrav5.add(dedNet);
            rgIva5 = rgIva5.add(lDedVat);
            rgExento = rgExento.add(nonDedNet).add(lNonDed);
          } else {
            rgExento = rgExento.add(lSub).add(lDedVat).add(lNonDed);
          }
        }
        await this.syncPurchaseDocToRg90AndWhtInTx(client, ctx, {
          docEntry,
          docNum,
          pyVoucherType,
          voucherTypeCode: pyVoucherType === 'AUTOFACTURA' ? '101' : '109',
          sourceType: pyVoucherType === 'AUTOFACTURA' ? 'PUR_AUTOFACTURA' : 'PUR_INVOICE',
          bpId: vendor.bpId,
          bpTaxId:
            pyVoucherType === 'AUTOFACTURA'
              ? input.autofacturaSellerCi ?? vendor.taxId
              : vendor.taxId,
          bpName:
            pyVoucherType === 'AUTOFACTURA'
              ? input.autofacturaSellerName ?? vendor.bpName
              : vendor.bpName,
          idTypeCode: pyVoucherType === 'AUTOFACTURA' ? '12' : undefined,
          timbradoNumber: cleanTimbrado,
          voucherNumber: input.bpRefNum ?? null,
          issueDate: taxDate,
          saleCondition: dueDate > postDate ? 'CREDITO' : 'CONTADO',
          gravado10Lc: rgGrav10.toFixed(0),
          iva10Lc: rgIva10.toFixed(0),
          gravado5Lc: rgGrav5.toFixed(0),
          iva5Lc: rgIva5.toFixed(0),
          exentoLc: rgExento.toFixed(0),
          totalLc: totalGrossLc.toFixed(0),
          imputaIva: pyVoucherType !== 'AUTOFACTURA' && rgIva10.add(rgIva5).gt(0),
          imputaIre: true,
          whtLines: whtApplied,
          journalEntryId: jeId,
        });
      }

      return {
        docEntry,
        docNum,
        totalLc: totalGrossLc.toFixed(dec),
        whtTotalLc: whtTotalLc.toFixed(dec),
        dpDrawnGrossLc: dpDrawnGrossTotal.toFixed(dec),
        netPayableLc: netPayableLc.toFixed(dec),
        priceDiffLc: totalPriceDiffLc.toFixed(dec),
        fxDiffLc: totalFxDiffLc.toFixed(dec),
        invDiffPortionLc: totalInvDiffLc.toFixed(dec),
        cogsDiffPortionLc: totalCogsDiffLc.toFixed(dec),
        faCapitalizationEntry,
        createdAssetCodes: createdAssetCodesAll,
        journalEntryId: jeId,
      };
    });
  }

  async cancelInvoice(
    ctx: Mod02Context,
    docEntry: number,
    reason?: string
  ): Promise<{ cancelledDocEntry: number; reversalJeId: number | null; restoredDownPaymentLc: string }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const iRes = await client.query(
        `SELECT * FROM pur_invoices WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!iRes.rows.length) {
        throw new Mod06ApiError(404, 'PUR_INV_NOT_FOUND', `Factura #${docEntry} no encontrada.`);
      }
      const inv = iRes.rows[0];
      if (String(inv.cancel_status) !== 'NONE') {
        throw new Mod06ApiError(409, 'PUR_ALREADY_CANCELLED', `Factura #${inv.doc_num} ya cancelada.`);
      }

      // Edge Case #4: Verificar que activos fijos capitalizados no tengan depreciación posterior
      if (inv.fa_capitalization_entry) {
        const depCheck = await client.query(
          `SELECT ft.fa_doc_entry
           FROM fa_transactions ft
           JOIN fa_transaction_lines ftl ON ftl.fa_doc_entry = ft.fa_doc_entry
           WHERE ft.company_id = $1
             AND ft.trans_type IN ('DEPRECIATION_RUN', 'RETIREMENT_SALES', 'RETIREMENT_SCRAPPING')
             AND ft.status = 'POSTED'
             AND ftl.asset_id IN (
               SELECT asset_id FROM fa_transaction_lines
               WHERE company_id = $1 AND fa_doc_entry = $2
             )
           LIMIT 1`,
          [ctx.companyId, Number(inv.fa_capitalization_entry)]
        );
        if (depCheck.rows.length) {
          throw new Mod06ApiError(
            409,
            'PUR_FA_ALREADY_DEPRECIATED',
            `La Factura #${inv.doc_num} capitalizó Activos Fijos que ya poseen amortización posterior. Debe emitir una Nota de Crédito (ObjType 19).`
          );
        }
      }

      const postDate = isoDate(inv.posting_date);
      let reversalJeId: number | null = null;
      if (inv.journal_entry_id) {
        reversalJeId = await this.reverseJournalEntryInTx(
          client,
          ctx,
          Number(inv.journal_entry_id),
          postDate,
          reason ?? `Cancelación Factura Proveedor #${inv.doc_num}`,
          18,
          docEntry
        );
      }

      // Restaurar anticipos aplicados
      let restoredDp = ErpDecimal.zero(dec);
      const drawRes = await client.query(
        `SELECT * FROM pur_invoice_down_payments
         WHERE company_id = $1 AND invoice_doc_entry = $2 AND is_reversed = FALSE FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      for (const dd of drawRes.rows) {
        const amt = ErpDecimal.from(String(dd.drawn_gross_lc), dec);
        restoredDp = restoredDp.add(amt);
        await client.query(
          `UPDATE pur_down_payments
           SET drawn_amount_lc = GREATEST(0, drawn_amount_lc - $3::NUMERIC), doc_status = 'OPEN'
           WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, Number(dd.dp_doc_entry), amt.toFixed(dec)]
        );
        await client.query(
          `UPDATE pur_invoice_down_payments SET is_reversed = TRUE WHERE draw_id = $1`,
          [Number(dd.draw_id)]
        );
      }

      // Reabrir GRPO o PO base / revertir stock directo si no venía de GRPO
      const lRes = await client.query(
        `SELECT * FROM pur_invoice_lines WHERE company_id = $1 AND doc_entry = $2 ORDER BY line_num ASC FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      for (const l of lRes.rows) {
        const qty = ErpDecimal.from(String(l.quantity), 6);
        if (l.base_obj_type === 20 && l.base_doc_entry !== null && l.base_line_num !== null) {
          await client.query(
            `UPDATE pur_goods_receipt_lines
             SET open_qty = LEAST(quantity, open_qty + $4::NUMERIC), line_status = 'OPEN'
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, Number(l.base_doc_entry), Number(l.base_line_num), qty.toFixed(6)]
          );
          await client.query(
            `UPDATE pur_goods_receipts SET doc_status = 'OPEN', updated_at = NOW() WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(l.base_doc_entry)]
          );
          const invDiff = ErpDecimal.from(String(l.inv_diff_lc ?? '0'), dec);
          if (!invDiff.isZero() && l.item_id) {
            await this.applyInventoryDeltaInTx(client, {
              companyId: ctx.companyId,
              itemId: Number(l.item_id),
              valueDeltaLc: invDiff.negate().toFixed(dec),
              objType: 18,
              docEntry,
              docNum: Number(inv.doc_num),
              lineNum: Number(l.line_num),
              jeId: reversalJeId,
              postingDate: postDate,
              decimals: dec,
            });
          }
        } else if (!Boolean(inv.is_reserve_invoice) && !Boolean(l.is_fixed_asset) && l.item_id) {
          const valRev = ErpDecimal.from(String(l.line_subtotal_lc), dec).add(
            String(l.non_deductible_vat_lc ?? '0')
          );
          await this.applyInventoryDeltaInTx(client, {
            companyId: ctx.companyId,
            itemId: Number(l.item_id),
            outQty: qty.toFixed(6),
            valueDeltaLc: valRev.negate().toFixed(dec),
            objType: 18,
            docEntry,
            docNum: Number(inv.doc_num),
            lineNum: Number(l.line_num),
            jeId: reversalJeId,
            postingDate: postDate,
            decimals: dec,
          });
        }
      }

      await client.query(
        `UPDATE pur_invoices
         SET doc_status = 'CANCELLED', cancel_status = 'CANCELLED_ORIG', updated_at = NOW()
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      await client.query(
        `UPDATE pur_invoice_lines SET line_status = 'CANCELLED', open_qty = 0 WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );

      if (await this.tableExistsInTx(client, 'fin_py_rg90_ledger')) {
        await client.query(
          `UPDATE fin_py_rg90_ledger
           SET status = 'ANULADO'
           WHERE company_id = $1 AND source_doc_entry = $2 AND source_type IN ('PUR_INVOICE', 'PURCH_INVOICE', 'PUR_AUTOFACTURA')`,
          [ctx.companyId, docEntry]
        );
      }
      if (await this.tableExistsInTx(client, 'fin_py_wht_certificates')) {
        await client.query(
          `UPDATE fin_py_wht_certificates
           SET status = 'CANCELLED'
           WHERE company_id = $1 AND source_obj_type = 18 AND source_doc_entry = $2`,
          [ctx.companyId, docEntry]
        );
      }

      return {
        cancelledDocEntry: docEntry,
        reversalJeId,
        restoredDownPaymentLc: restoredDp.toFixed(dec),
      };
    });
  }

  // --------------------------------------------------------------------------
  // 9. Nota de Crédito de Proveedores (ObjType 19 — A/P Credit Memo)
  // --------------------------------------------------------------------------

  async listCreditMemos(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hRes = await client.query(
        `SELECT * FROM pur_credit_memos WHERE company_id = $1 ORDER BY doc_entry DESC`,
        [ctx.companyId]
      );
      const lRes = await client.query(
        `SELECT * FROM pur_credit_memo_lines WHERE company_id = $1 ORDER BY doc_entry DESC, line_num ASC`,
        [ctx.companyId]
      );
      const map = new Map<number, Array<Record<string, unknown>>>();
      for (const l of lRes.rows) {
        const arr = map.get(Number(l.doc_entry)) ?? [];
        arr.push(l);
        map.set(Number(l.doc_entry), arr);
      }
      return hRes.rows.map((h) => ({
        ...h,
        posting_date: isoDate(h.posting_date),
        lines: map.get(Number(h.doc_entry)) ?? [],
      }));
    });
  }

  async createCreditMemo(
    ctx: Mod02Context,
    input: {
      bpId?: number | null;
      bpCode?: string | null;
      bpRefNum?: string | null;
      vendorTimbrado?: string | null;
      vendorTimbradoValidTo?: string | null;
      postingDate?: string;
      currencyCode?: string;
      exchangeRate?: string | number | null;
      withoutQtyPosting?: boolean;
      reverseWht?: boolean;
      baseObjType?: number | null;
      baseDocEntry?: number | null;
      warehouseCode?: string | null;
      remarks?: string | null;
      lines: Array<{
        itemId?: number | null;
        itemCode?: string | null;
        description?: string;
        quantity: string | number;
        unitPriceFc: string | number;
        taxCode?: string;
        withoutQtyPosting?: boolean;
        warehouseCode?: string | null;
        batchNumber?: string | null;
        baseObjType?: number | null;
        baseDocEntry?: number | null;
        baseLineNum?: number | null;
      }>;
    }
  ): Promise<{
    docEntry: number;
    docNum: number;
    totalLc: string;
    faCreditMemoEntry: number | null;
    journalEntryId: number | null;
  }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const vendor = await this.resolveVendorInTx(client, ctx.companyId, {
        bpId: input.bpId,
        bpCode: input.bpCode,
      });

      const postDate = input.postingDate ?? todayIso();
      const cmTimbrado = input.vendorTimbrado?.trim() || null;
      if (cmTimbrado && !validateTimbradoNumber(cmTimbrado)) {
        throw new Mod06ApiError(
          422,
          'PUR_INVALID_VENDOR_TIMBRADO',
          `El timbrado DNIT de la Nota de Crédito ('${cmTimbrado}') debe tener 8 dígitos numéricos.`
        );
      }
      const cmTimbradoValidTo = input.vendorTimbradoValidTo?.trim().slice(0, 10) || null;
      if (cmTimbradoValidTo && cmTimbradoValidTo < postDate.slice(0, 10)) {
        throw new Mod06ApiError(
          422,
          'PUR_VENDOR_TIMBRADO_EXPIRED',
          `El timbrado ${cmTimbrado ?? ''} de la Nota de Crédito venció el ${cmTimbradoValidTo}.`
        );
      }
      const cur = (input.currencyCode ?? settings.localCurrency).trim().toUpperCase();
      const rateStr = await this.resolveRateInTx(
        client,
        ctx.companyId,
        cur,
        settings.localCurrency,
        postDate,
        input.exchangeRate
      );
      const rate = ErpDecimal.from(rateStr, 8);
      const docNum = await this.nextDocNumInTx(client, 'pur_credit_memos', ctx.companyId);
      const hdrNoQty = Boolean(input.withoutQtyPosting);

      let subFc = ErpDecimal.zero(dec);
      let subLc = ErpDecimal.zero(dec);
      let vatLc = ErpDecimal.zero(dec);
      const jeLines: Mod06JeLineDraft[] = [];
      const prep: Array<Record<string, unknown>> = [];
      const auditOps: Array<{
        lineNum: number;
        itemId: number;
        outQty: string;
        valDelta: string;
        warehouseCode: string | null;
        batchNumber: string | null;
      }> = [];
      let faCreditMemoEntry: number | null = null;

      for (let i = 0; i < input.lines.length; i++) {
        const l = input.lines[i];
        const it = await this.resolveItemInTx(
          client,
          ctx.companyId,
          { itemId: l.itemId, itemCode: l.itemCode },
          true
        );
        const tax = await this.resolveTaxInTx(client, ctx.companyId, l.taxCode ?? it?.taxCode ?? 'IVA10');
        const qty = ErpDecimal.from(l.quantity, 6);
        const uFc = ErpDecimal.from(l.unitPriceFc, 6);
        const uLc = uFc.mul(rate, 6, 'HALF_UP');
        const lSubFc = qty.mul(uFc, dec, 'HALF_UP');
        const lSubLc = qty.mul(uFc, 8, 'HALF_UP').mul(rate, dec, 'HALF_UP');
        const lVatLc = lSubLc.mul(ErpDecimal.from(tax.ratePct, 6), 8, 'HALF_UP').div(100, dec, 'HALF_UP');
        const noQty = l.withoutQtyPosting ?? hdrNoQty;

        subFc = subFc.add(lSubFc);
        subLc = subLc.add(lSubLc);
        vatLc = vatLc.add(lVatLc);

        if (it?.isFixedAsset) {
          const capCm = await this.fixedAssets.postCapitalizationCreditMemoInTx(client, ctx, {
            assetCode: it.itemCode,
            postingDate: postDate,
            creditAmountLc: lSubLc.toFixed(dec),
            remarks: `NC Proveedor #${docNum}`,
          });
          faCreditMemoEntry = capCm.faDocEntry;
          jeLines.push({
            accountCode: '1.2.09.001',
            debitLc: '0',
            creditLc: lSubLc.toFixed(dec),
            lineMemo: `NC Capitalización AF ${it.itemCode}`,
          });
        } else if (it) {
          jeLines.push({
            accountCode: '1.1.04.001',
            debitLc: '0',
            creditLc: lSubLc.toFixed(dec),
            lineMemo: noQty
              ? `Rebate / Descuento Inventario ${it.itemCode}`
              : `Devolución NC Inventario ${it.itemCode}`,
          });
          auditOps.push({
            lineNum: i,
            itemId: it.itemId,
            outQty: noQty ? '0' : qty.toFixed(6),
            valDelta: lSubLc.negate().toFixed(dec),
            warehouseCode: l.warehouseCode?.trim() || input.warehouseCode?.trim() || null,
            batchNumber: l.batchNumber?.trim() || null,
          });
        } else {
          jeLines.push({
            accountCode: '6.1.03.001',
            debitLc: '0',
            creditLc: lSubLc.toFixed(dec),
            lineMemo: l.description ?? `NC Gastos #${docNum}`,
          });
        }

        if (lVatLc.gt(0)) {
          jeLines.push({
            accountCode: tax.taxAccountCode,
            debitLc: '0',
            creditLc: lVatLc.toFixed(dec),
            taxCode: tax.taxCode,
            lineMemo: `Reversión IVA Crédito NC #${docNum}`,
          });
        }

        prep.push({
          lineNum: i,
          itemId: it?.itemId ?? null,
          itemCode: it?.itemCode ?? l.itemCode ?? null,
          desc: l.description ?? it?.name ?? `NC línea ${i + 1}`,
          qty: qty.toFixed(6),
          uFc: uFc.toFixed(6),
          uLc: uLc.toFixed(6),
          taxCode: tax.taxCode,
          taxRatePct: tax.ratePct,
          noQty,
          lSubLc: lSubLc.toFixed(dec),
          lVatLc: lVatLc.toFixed(dec),
          lTotLc: lSubLc.add(lVatLc).toFixed(dec),
          baseObjType: l.baseObjType ?? input.baseObjType ?? null,
          baseDocEntry: l.baseDocEntry ?? input.baseDocEntry ?? null,
          baseLineNum: l.baseLineNum ?? null,
        });
      }

      const totLc = subLc.add(vatLc);
      jeLines.unshift({
        accountCode: '2.1.01.001',
        bpId: vendor.bpId,
        debitLc: totLc.toFixed(dec),
        creditLc: '0',
        lineMemo: `Nota de Crédito Proveedor #${docNum} - ${vendor.bpName}`,
      });

      const hRes = await client.query(
        `INSERT INTO pur_credit_memos (
           company_id, doc_num, bp_id, bp_code, bp_name, bp_ref_num, vendor_timbrado, vendor_timbrado_valid_to,
           posting_date, currency_code, exchange_rate, without_qty_posting, reverse_wht,
           subtotal_fc, subtotal_lc, vat_lc, total_lc,
           base_obj_type, base_doc_entry, fa_credit_memo_entry, remarks, created_by
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8::DATE,
           $9::DATE, $10::erp_currency, $11, $12, $13,
           $14, $15, $16, $17,
           $18, $19, $20, $21, $22
         ) RETURNING doc_entry`,
        [
          ctx.companyId,
          docNum,
          vendor.bpId,
          vendor.bpCode,
          vendor.bpName,
          input.bpRefNum ?? null,
          cmTimbrado,
          cmTimbradoValidTo,
          postDate,
          cur,
          rateStr,
          hdrNoQty,
          Boolean(input.reverseWht),
          subFc.toFixed(dec),
          subLc.toFixed(dec),
          vatLc.toFixed(dec),
          totLc.toFixed(dec),
          input.baseObjType ?? null,
          input.baseDocEntry ?? null,
          faCreditMemoEntry,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(hRes.rows[0].doc_entry);

      const jeId = await this.postPurchaseJeInTx(client, ctx, {
        transType: 19,
        postingDate: postDate,
        dueDate: postDate,
        memo: `Nota de Crédito Proveedor #${docNum} - ${vendor.bpName}`,
        ref1: input.bpRefNum ?? `CM-${docNum}`,
        sourceObjType: 19,
        sourceDocEntry: docEntry,
        bpIdForControl: vendor.bpId,
        lines: jeLines,
      });

      for (const pl of prep) {
        await client.query(
          `INSERT INTO pur_credit_memo_lines (
             doc_entry, line_num, company_id, item_id, item_code, description,
             quantity, unit_price_fc, unit_price_lc, tax_code, tax_rate_pct,
             without_qty_posting, line_subtotal_lc, line_vat_lc, line_total_lc,
             base_obj_type, base_doc_entry, base_line_num
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
          [
            docEntry,
            pl.lineNum,
            ctx.companyId,
            pl.itemId,
            pl.itemCode,
            pl.desc,
            pl.qty,
            pl.uFc,
            pl.uLc,
            pl.taxCode,
            pl.taxRatePct,
            pl.noQty,
            pl.lSubLc,
            pl.lVatLc,
            pl.lTotLc,
            pl.baseObjType,
            pl.baseDocEntry,
            pl.baseLineNum,
          ]
        );
      }

      for (const ao of auditOps) {
        await this.applyInventoryDeltaInTx(client, {
          companyId: ctx.companyId,
          itemId: ao.itemId,
          warehouseCode: ao.warehouseCode,
          batchNumber: ao.batchNumber,
          userId: ctx.userId,
          remarks: input.remarks ?? `Nota de Crédito proveedor #${docNum}`,
          outQty: ao.outQty,
          valueDeltaLc: ao.valDelta,
          objType: 19,
          docEntry,
          docNum,
          lineNum: ao.lineNum,
          jeId,
          postingDate: postDate,
          decimals: dec,
        });
      }

      await client.query(
        `UPDATE pur_credit_memos SET journal_entry_id = $3 WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, jeId]
      );

      if (input.baseObjType && input.baseDocEntry) {
        await this.addDocRelationInTx(client, ctx.companyId, {
          baseObjType: input.baseObjType,
          baseDocEntry: input.baseDocEntry,
          baseDocNum: input.baseDocEntry,
          targetObjType: 19,
          targetDocEntry: docEntry,
          targetDocNum: docNum,
        });
      }

      if (input.bpRefNum && input.bpRefNum.trim().length > 0) {
        let g10 = ErpDecimal.zero(dec);
        let i10 = ErpDecimal.zero(dec);
        let g5 = ErpDecimal.zero(dec);
        let i5 = ErpDecimal.zero(dec);
        let ex = ErpDecimal.zero(dec);
        for (const pl of prep) {
          const rPct = Number(pl.taxRatePct ?? 0);
          const lSub = ErpDecimal.from(String(pl.lSubLc), dec);
          const lVat = ErpDecimal.from(String(pl.lVatLc), dec);
          if (rPct === 10) {
            g10 = g10.add(lSub);
            i10 = i10.add(lVat);
          } else if (rPct === 5) {
            g5 = g5.add(lSub);
            i5 = i5.add(lVat);
          } else {
            ex = ex.add(lSub);
          }
        }
        await this.syncPurchaseDocToRg90AndWhtInTx(client, ctx, {
          docEntry,
          docNum,
          pyVoucherType: 'FACTURA',
          voucherTypeCode: '110',
          sourceType: 'PUR_CREDIT_MEMO',
          bpId: vendor.bpId,
          bpTaxId: vendor.taxId,
          bpName: vendor.bpName,
          timbradoNumber: cmTimbrado,
          voucherNumber: input.bpRefNum.trim(),
          issueDate: postDate,
          saleCondition: 'CREDITO',
          gravado10Lc: g10.toFixed(0),
          iva10Lc: i10.toFixed(0),
          gravado5Lc: g5.toFixed(0),
          iva5Lc: i5.toFixed(0),
          exentoLc: ex.toFixed(0),
          totalLc: totLc.toFixed(0),
          imputaIva: i10.add(i5).gt(0),
          imputaIre: true,
          journalEntryId: jeId,
        });
      }

      return {
        docEntry,
        docNum,
        totalLc: totLc.toFixed(dec),
        faCreditMemoEntry,
        journalEntryId: jeId,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 10. Precios de Entrega / Landed Costs (ObjType 69)
  // --------------------------------------------------------------------------

  async listLandedCostTypes(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM pur_landed_cost_types WHERE company_id = $1 ORDER BY lc_type_id ASC`,
        [ctx.companyId]
      );
      return r.rows;
    });
  }

  async createLandedCostType(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      defaultAllocMethod: LandedCostAllocMethod;
      clearingAccountCode?: string;
      includeForCustomsDef?: boolean;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `INSERT INTO pur_landed_cost_types (
           company_id, code, name, default_alloc_method, clearing_account_code, include_for_customs_def
         ) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (company_id, code) DO UPDATE SET
           name = EXCLUDED.name,
           default_alloc_method = EXCLUDED.default_alloc_method,
           clearing_account_code = EXCLUDED.clearing_account_code,
           include_for_customs_def = EXCLUDED.include_for_customs_def
         RETURNING *`,
        [
          ctx.companyId,
          input.code.trim().toUpperCase(),
          input.name.trim(),
          input.defaultAllocMethod,
          input.clearingAccountCode ?? '2.1.09.002',
          input.includeForCustomsDef ?? true,
        ]
      );
      return r.rows[0];
    });
  }

  async listLandedCosts(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hRes = await client.query(
        `SELECT * FROM pur_landed_costs WHERE company_id = $1 ORDER BY doc_entry DESC`,
        [ctx.companyId]
      );
      const iRes = await client.query(
        `SELECT * FROM pur_landed_cost_items WHERE company_id = $1 ORDER BY doc_entry DESC, line_num ASC`,
        [ctx.companyId]
      );
      const cRes = await client.query(
        `SELECT * FROM pur_landed_cost_charges WHERE company_id = $1 ORDER BY doc_entry DESC, line_num ASC`,
        [ctx.companyId]
      );

      const itemsMap = new Map<number, Array<Record<string, unknown>>>();
      for (const i of iRes.rows) {
        const arr = itemsMap.get(Number(i.doc_entry)) ?? [];
        arr.push(i);
        itemsMap.set(Number(i.doc_entry), arr);
      }
      const chMap = new Map<number, Array<Record<string, unknown>>>();
      for (const c of cRes.rows) {
        const arr = chMap.get(Number(c.doc_entry)) ?? [];
        arr.push(c);
        chMap.set(Number(c.doc_entry), arr);
      }

      return hRes.rows.map((h) => ({
        ...h,
        posting_date: isoDate(h.posting_date),
        due_date: isoDate(h.due_date),
        items: itemsMap.get(Number(h.doc_entry)) ?? [],
        charges: chMap.get(Number(h.doc_entry)) ?? [],
      }));
    });
  }

  async createLandedCost(
    ctx: Mod02Context,
    input: {
      bpId?: number | null;
      bpCode?: string | null;
      brokerBpCode?: string | null;
      referenceNum?: string | null;
      postingDate?: string;
      dueDate?: string;
      currencyCode?: string;
      exchangeRate?: string | number | null;
      actualCustomsLc?: string | number | null;
      customsAffectsInv?: boolean;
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
      charges: Array<{
        lcTypeCode: string;
        allocMethod?: LandedCostAllocMethod;
        includeForCustoms?: boolean;
        amountDoc: string | number;
      }>;
    }
  ): Promise<{
    simulated: boolean;
    docEntry: number | null;
    docNum: number | null;
    totalFobLc: string;
    totalBeforeCustomsLc: string;
    projectedCustomsLc: string;
    actualCustomsLc: string;
    totalAfterCustomsLc: string;
    totalAddedToInventoryLc: string;
    totalAddedToVarianceLc: string;
    journalEntryId: number | null;
    lines: Array<{
      itemCode: string;
      description: string;
      lineQty: string;
      qtyStillInStock: string;
      fobValueLc: string;
      allocBeforeCustomsLc: string;
      cifValueLc: string;
      customsDutyLc: string;
      allocAfterCustomsLc: string;
      totalLandedAddedLc: string;
      addedToInventoryLc: string;
      addedToVarianceLc: string;
    }>;
  }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    if (!input.baseLines?.length) {
      throw new Mod06ApiError(400, 'PUR_LC_NO_BASE_LINES', 'Seleccione al menos una línea de GRPO para Landed Costs.');
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const vendor = await this.resolveVendorInTx(client, ctx.companyId, {
        bpId: input.bpId,
        bpCode: input.bpCode,
      });

      const postDate = input.postingDate ?? todayIso();
      const dueDate = input.dueDate ?? postDate;
      const cur = (input.currencyCode ?? settings.localCurrency).trim().toUpperCase();
      const rateStr = await this.resolveRateInTx(
        client,
        ctx.companyId,
        cur,
        settings.localCurrency,
        postDate,
        input.exchangeRate
      );
      const rate = ErpDecimal.from(rateStr, 8);

      // Resolver líneas base (GRPO 20 o Landed Cost encadenado 69)
      const resolvedBaseLines: Array<{
        baseObjType: number;
        baseDocEntry: number;
        baseLineNum: number;
        itemId: number;
        itemCode: string;
        description: string;
        lineQty: string;
        qtyStillInStock: string;
        fobValueLc: string;
        customsRatePct: string;
        weightTotal: string;
        volumeTotal: string;
        currentStockValueLc: string;
      }> = [];

      for (let i = 0; i < input.baseLines.length; i++) {
        const bl = input.baseLines[i];
        const bObjType = bl.baseObjType ?? 20;
        if (bObjType !== 20 && bObjType !== 69) {
          throw new Mod06ApiError(422, 'PUR_LC_INVALID_BASE', `Base ObjType ${bObjType} inválido para Landed Cost.`);
        }
        const gRes = await client.query(
          `SELECT gl.*, di.qty_on_hand, di.avg_cost_pyg
           FROM pur_goods_receipt_lines gl
           JOIN demo_items di ON di.item_id = gl.item_id AND di.company_id = gl.company_id
           WHERE gl.company_id = $1 AND gl.doc_entry = $2 AND gl.line_num = $3`,
          [ctx.companyId, bl.baseDocEntry, bl.baseLineNum]
        );
        if (!gRes.rows.length) {
          throw new Mod06ApiError(
            404,
            'PUR_GRPO_LINE_NOT_FOUND',
            `Línea GRPO (${bl.baseDocEntry}, ${bl.baseLineNum}) no encontrada para Landed Cost.`
          );
        }
        const gr = gRes.rows[0];
        const curQtyOnHand = ErpDecimal.from(String(gr.qty_on_hand ?? '0'), 6);
        const curStockVal = curQtyOnHand.mul(ErpDecimal.from(String(gr.avg_cost_pyg ?? '0'), 4), dec, 'HALF_UP');

        resolvedBaseLines.push({
          baseObjType: bObjType,
          baseDocEntry: bl.baseDocEntry,
          baseLineNum: bl.baseLineNum,
          itemId: Number(gr.item_id),
          itemCode: String(gr.item_code),
          description: String(gr.description),
          lineQty: String(gr.quantity),
          qtyStillInStock: curQtyOnHand.toFixed(6),
          fobValueLc: String(gr.line_subtotal_lc),
          customsRatePct: String(bl.customsRatePct ?? '0'),
          weightTotal: String(bl.weightTotal ?? gr.weight_total ?? '1'),
          volumeTotal: String(bl.volumeTotal ?? gr.volume_total ?? '1'),
          currentStockValueLc: curStockVal.toFixed(dec),
        });
      }

      // Resolver gastos
      const resolvedCharges: Array<{
        lcTypeId: number | null;
        lcTypeCode: string;
        lcTypeName: string;
        allocMethod: LandedCostAllocMethod;
        includeForCustoms: boolean;
        clearingAccountCode: string;
        amountFc: string;
        amountLc: string;
      }> = [];

      for (const ch of input.charges ?? []) {
        const ctRes = await client.query(
          `SELECT * FROM pur_landed_cost_types WHERE company_id = $1 AND code = $2 LIMIT 1`,
          [ctx.companyId, ch.lcTypeCode.trim().toUpperCase()]
        );
        const ct = ctRes.rows[0];
        const amtFc = ErpDecimal.from(ch.amountDoc, dec);
        const amtLc = amtFc.mul(rate, dec, 'HALF_UP');
        resolvedCharges.push({
          lcTypeId: ct ? Number(ct.lc_type_id) : null,
          lcTypeCode: ct ? String(ct.code) : ch.lcTypeCode.trim().toUpperCase(),
          lcTypeName: ct ? String(ct.name) : ch.lcTypeCode,
          allocMethod: (ch.allocMethod ?? ct?.default_alloc_method ?? 'CASH_VALUE_BEFORE_CUSTOMS') as LandedCostAllocMethod,
          includeForCustoms: ch.includeForCustoms ?? Boolean(ct?.include_for_customs_def ?? true),
          clearingAccountCode: ct ? String(ct.clearing_account_code) : '2.1.09.002',
          amountFc: amtFc.toFixed(dec),
          amountLc: amtLc.toFixed(dec),
        });
      }

      const calc = computeLandedCostsAllocation({
        lines: resolvedBaseLines.map((b, idx) => ({
          lineKey: String(idx),
          lineQty: b.lineQty,
          qtyStillInStock: b.qtyStillInStock,
          fobValueLc: b.fobValueLc,
          customsRatePct: b.customsRatePct,
          weightTotal: b.weightTotal,
          volumeTotal: b.volumeTotal,
          currentStockValueLc: b.currentStockValueLc,
        })),
        charges: resolvedCharges.map((c) => ({
          lcTypeCode: c.lcTypeCode,
          allocMethod: c.allocMethod,
          includeForCustoms: c.includeForCustoms,
          amountLc: c.amountLc,
        })),
        actualCustomsLc:
          input.actualCustomsLc !== undefined && input.actualCustomsLc !== null
            ? String(input.actualCustomsLc)
            : null,
        decimals: dec,
      });

      const mergedLines = resolvedBaseLines.map((b, idx) => ({
        itemCode: b.itemCode,
        description: b.description,
        lineQty: b.lineQty,
        qtyStillInStock: b.qtyStillInStock,
        ...calc.lines[idx],
      }));

      if (input.simulate) {
        return {
          simulated: true,
          docEntry: null,
          docNum: null,
          totalFobLc: calc.totalFobLc,
          totalBeforeCustomsLc: calc.totalBeforeCustomsLc,
          projectedCustomsLc: calc.projectedCustomsLc,
          actualCustomsLc: calc.actualCustomsLc,
          totalAfterCustomsLc: calc.totalAfterCustomsLc,
          totalAddedToInventoryLc: calc.totalAddedToInventoryLc,
          totalAddedToVarianceLc: calc.totalAddedToVarianceLc,
          journalEntryId: null,
          lines: mergedLines,
        };
      }

      let brokerBpId: number | null = null;
      if (input.brokerBpCode) {
        const b = await this.resolveVendorInTx(client, ctx.companyId, { bpCode: input.brokerBpCode });
        brokerBpId = b.bpId;
      }

      const docNum = await this.nextDocNumInTx(client, 'pur_landed_costs', ctx.companyId);
      const hRes = await client.query(
        `INSERT INTO pur_landed_costs (
           company_id, doc_num, vendor_bp_id, vendor_bp_code, vendor_bp_name,
           broker_bp_id, broker_bp_code, reference_num,
           posting_date, due_date, currency_code, exchange_rate,
           is_closed_customs, customs_affects_inv, projected_customs_lc, actual_customs_lc,
           total_fob_lc, total_before_customs_lc, total_after_customs_lc,
           total_added_inv_lc, total_added_var_lc, remarks, created_by
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8,
           $9::DATE, $10::DATE, $11::erp_currency, $12,
           TRUE, $13, $14, $15,
           $16, $17, $18, $19, $20, $21, $22
         ) RETURNING doc_entry`,
        [
          ctx.companyId,
          docNum,
          vendor.bpId,
          vendor.bpCode,
          vendor.bpName,
          brokerBpId,
          input.brokerBpCode ?? null,
          input.referenceNum ?? null,
          postDate,
          dueDate,
          cur,
          rateStr,
          input.customsAffectsInv !== false,
          calc.projectedCustomsLc,
          calc.actualCustomsLc,
          calc.totalFobLc,
          calc.totalBeforeCustomsLc,
          calc.totalAfterCustomsLc,
          calc.totalAddedToInventoryLc,
          calc.totalAddedToVarianceLc,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(hRes.rows[0].doc_entry);

      const jeLines: Mod06JeLineDraft[] = [];
      const totInvAdd = ErpDecimal.from(calc.totalAddedToInventoryLc, dec);
      const totVarAdd = ErpDecimal.from(calc.totalAddedToVarianceLc, dec);
      const actCustoms = ErpDecimal.from(calc.actualCustomsLc, dec);

      if (totInvAdd.gt(0)) {
        jeLines.push({
          accountCode: '1.1.04.001',
          debitLc: totInvAdd.toFixed(dec),
          creditLc: '0',
          lineMemo: `Capitalización Importación Landed Cost #${docNum}`,
        });
      }
      if (totVarAdd.gt(0)) {
        jeLines.push({
          accountCode: '5.1.02.001',
          debitLc: totVarAdd.toFixed(dec),
          creditLc: '0',
          lineMemo: `Varianza Importación Stock Vendido #${docNum}`,
        });
      }
      if (actCustoms.gt(0)) {
        jeLines.push({
          accountCode: '2.1.09.003',
          debitLc: '0',
          creditLc: actCustoms.toFixed(dec),
          lineMemo: `Provisión Derechos Aduaneros #${docNum}`,
        });
      }
      for (let i = 0; i < resolvedCharges.length; i++) {
        const ch = resolvedCharges[i];
        if (ErpDecimal.from(ch.amountLc, dec).gt(0)) {
          jeLines.push({
            accountCode: ch.clearingAccountCode,
            debitLc: '0',
            creditLc: ch.amountLc,
            lineMemo: `${ch.lcTypeName} #${docNum}`,
          });
        }
        await client.query(
          `INSERT INTO pur_landed_cost_charges (
             doc_entry, line_num, company_id, lc_type_id, lc_type_code, lc_type_name,
             alloc_method, include_for_customs, amount_fc, amount_lc, clearing_account_code
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            docEntry,
            i,
            ctx.companyId,
            ch.lcTypeId,
            ch.lcTypeCode,
            ch.lcTypeName,
            ch.allocMethod,
            ch.includeForCustoms,
            ch.amountFc,
            ch.amountLc,
            ch.clearingAccountCode,
          ]
        );
      }

      const jeId = await this.postPurchaseJeInTx(client, ctx, {
        transType: 69,
        postingDate: postDate,
        dueDate,
        memo: `Precios de Entrega (Landed Cost) #${docNum} - ${vendor.bpName}`,
        ref1: input.referenceNum ?? `LC-${docNum}`,
        sourceObjType: 69,
        sourceDocEntry: docEntry,
        lines: jeLines,
      });

      for (let i = 0; i < resolvedBaseLines.length; i++) {
        const b = resolvedBaseLines[i];
        const c = calc.lines[i];
        let invNewAvg = '0';
        const invAdd = ErpDecimal.from(c.addedToInventoryLc, dec);
        if (!invAdd.isZero()) {
          const invRes = await this.applyInventoryDeltaInTx(client, {
            companyId: ctx.companyId,
            itemId: b.itemId,
            valueDeltaLc: c.addedToInventoryLc,
            lastPurchaseUnitCostLc: null,
            objType: 69,
            docEntry,
            docNum,
            lineNum: i,
            jeId,
            postingDate: postDate,
            decimals: dec,
          });
          invNewAvg = invRes.avgCostAfter;
        }

        await client.query(
          `UPDATE pur_goods_receipt_lines
           SET landed_cost_added_lc = landed_cost_added_lc + $4::NUMERIC
           WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
          [ctx.companyId, b.baseDocEntry, b.baseLineNum, c.totalLandedAddedLc]
        );

        await client.query(
          `INSERT INTO pur_landed_cost_items (
             doc_entry, line_num, company_id, base_obj_type, base_doc_entry, base_line_num,
             item_id, item_code, description, line_qty, qty_still_in_stock,
             fob_value_lc, alloc_before_customs_lc, cif_value_lc, customs_rate_pct, customs_duty_lc,
             alloc_after_customs_lc, total_landed_added_lc, added_to_inventory_lc, added_to_variance_lc,
             new_unit_cost_lc
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10, $11,
             $12, $13, $14, $15, $16,
             $17, $18, $19, $20, $21
           )`,
          [
            docEntry,
            i,
            ctx.companyId,
            b.baseObjType,
            b.baseDocEntry,
            b.baseLineNum,
            b.itemId,
            b.itemCode,
            b.description,
            b.lineQty,
            b.qtyStillInStock,
            c.fobValueLc,
            c.allocBeforeCustomsLc,
            c.cifValueLc,
            b.customsRatePct,
            c.customsDutyLc,
            c.allocAfterCustomsLc,
            c.totalLandedAddedLc,
            c.addedToInventoryLc,
            c.addedToVarianceLc,
            invNewAvg,
          ]
        );

        await this.addDocRelationInTx(client, ctx.companyId, {
          baseObjType: b.baseObjType,
          baseDocEntry: b.baseDocEntry,
          baseDocNum: b.baseDocEntry,
          targetObjType: 69,
          targetDocEntry: docEntry,
          targetDocNum: docNum,
        });
      }

      await client.query(
        `UPDATE pur_landed_costs SET journal_entry_id = $3 WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, jeId]
      );

      return {
        simulated: false,
        docEntry,
        docNum,
        totalFobLc: calc.totalFobLc,
        totalBeforeCustomsLc: calc.totalBeforeCustomsLc,
        projectedCustomsLc: calc.projectedCustomsLc,
        actualCustomsLc: calc.actualCustomsLc,
        totalAfterCustomsLc: calc.totalAfterCustomsLc,
        totalAddedToInventoryLc: calc.totalAddedToInventoryLc,
        totalAddedToVarianceLc: calc.totalAddedToVarianceLc,
        journalEntryId: jeId,
        lines: mergedLines,
      };
    });
  }

  async cancelLandedCost(
    ctx: Mod02Context,
    docEntry: number,
    reason?: string
  ): Promise<{ cancelledDocEntry: number; reversalJeId: number | null }> {
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const hRes = await client.query(
        `SELECT * FROM pur_landed_costs WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!hRes.rows.length) {
        throw new Mod06ApiError(404, 'PUR_LC_NOT_FOUND', `Landed Cost #${docEntry} no encontrado.`);
      }
      const lc = hRes.rows[0];
      if (String(lc.cancel_status) !== 'NONE') {
        throw new Mod06ApiError(409, 'PUR_ALREADY_CANCELLED', `Landed Cost #${lc.doc_num} ya cancelado.`);
      }

      const postDate = isoDate(lc.posting_date);
      let reversalJeId: number | null = null;
      if (lc.journal_entry_id) {
        reversalJeId = await this.reverseJournalEntryInTx(
          client,
          ctx,
          Number(lc.journal_entry_id),
          postDate,
          reason ?? `Cancelación Landed Cost #${lc.doc_num}`,
          69,
          docEntry
        );
      }

      const iRes = await client.query(
        `SELECT * FROM pur_landed_cost_items WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      for (const it of iRes.rows) {
        await client.query(
          `UPDATE pur_goods_receipt_lines
           SET landed_cost_added_lc = GREATEST(0, landed_cost_added_lc - $4::NUMERIC)
           WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
          [ctx.companyId, Number(it.base_doc_entry), Number(it.base_line_num), String(it.total_landed_added_lc)]
        );
        const addedInv = ErpDecimal.from(String(it.added_to_inventory_lc ?? '0'), dec);
        if (!addedInv.isZero()) {
          await this.applyInventoryDeltaInTx(client, {
            companyId: ctx.companyId,
            itemId: Number(it.item_id),
            valueDeltaLc: addedInv.negate().toFixed(dec),
            objType: 69,
            docEntry,
            docNum: Number(lc.doc_num),
            lineNum: Number(it.line_num),
            jeId: reversalJeId,
            postingDate: postDate,
            decimals: dec,
          });
        }
      }

      await client.query(
        `UPDATE pur_landed_costs SET cancel_status = 'CANCELLED_ORIG' WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );

      return { cancelledDocEntry: docEntry, reversalJeId };
    });
  }

  // --------------------------------------------------------------------------
  // 10.5 Autofacturas (AFE 101) y Despacho de Importación DNA / SOFIA (103)
  // --------------------------------------------------------------------------

  async listAutofacturas(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hRes = await client.query(
        `SELECT * FROM pur_invoices
         WHERE company_id = $1 AND py_voucher_type = 'AUTOFACTURA'
         ORDER BY doc_entry DESC`,
        [ctx.companyId]
      );
      const docEntries = hRes.rows.map((r) => Number(r.doc_entry));
      const linesRes = docEntries.length
        ? await client.query(
            `SELECT * FROM pur_invoice_lines WHERE company_id = $1 AND doc_entry = ANY($2::BIGINT[]) ORDER BY line_num ASC`,
            [ctx.companyId, docEntries]
          )
        : { rows: [] };
      const lMap = new Map<number, Array<Record<string, unknown>>>();
      for (const l of linesRes.rows) {
        const arr = lMap.get(Number(l.doc_entry)) ?? [];
        arr.push(l);
        lMap.set(Number(l.doc_entry), arr);
      }
      return hRes.rows.map((h) => ({
        ...h,
        posting_date: isoDate(h.posting_date),
        due_date: isoDate(h.due_date),
        tax_date: isoDate(h.tax_date),
        lines: lMap.get(Number(h.doc_entry)) ?? [],
      }));
    });
  }

  async createAutofactura(
    ctx: Mod02Context,
    input: PyAutofacturaCreateInput
  ): Promise<{
    docEntry: number;
    docNum: number;
    voucherNumber: string;
    timbradoNumber: string;
    regime: string;
    grossAmountLc: string;
    ireWithholdingLc: string;
    netPayableLc: string;
    journalEntryId: number | null;
  }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    if (input.sellerDocType === 'RUC' || input.sellerCi.trim().includes('-')) {
      throw new Mod06ApiError(
        422,
        'PUR_AUTOFACTURA_RUC_FORBIDDEN',
        'No se puede emitir Autofactura a contribuyentes inscritos con RUC; debe solicitar Factura timbrada al proveedor.'
      );
    }
    const ciCheck = validateParaguayPartnerIdentity('CI', input.sellerCi);
    if (!ciCheck.valid) {
      throw new Mod06ApiError(
        422,
        'PUR_AUTOFACTURA_INVALID_CI',
        ciCheck.error ?? 'La Cédula de Identidad (CI) del vendedor en Autofactura es inválida.'
      );
    }
    const sellerName = input.sellerName?.trim();
    if (!sellerName || sellerName.length < 3) {
      throw new Mod06ApiError(400, 'PUR_AUTOFACTURA_NAME_REQUIRED', 'Debe indicar el nombre completo del vendedor no contribuyente.');
    }
    if (!input.lines?.length) {
      throw new Mod06ApiError(400, 'PUR_AUTOFACTURA_EMPTY', 'La Autofactura requiere al menos una línea.');
    }

    const postDate = (input.postingDate ?? todayIso()).slice(0, 10);

    const prep = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const timbradoRes = await this.resolveMod01TimbradoForDocInTx(client, ctx, {
        docTypeCode: 'AFE',
        asOfDate: postDate,
        timbradoId: input.timbradoId ?? null,
        ownTimbradoNumber: input.ownTimbradoNumber ?? null,
        voucherNumber: input.voucherNumber ?? null,
        establishmentCode: input.establishmentCode,
        emissionPointCode: input.emissionPointCode,
      });

      const vendorCode = `AF-${ciCheck.formatted}`;
      const existBp = await client.query(
        `SELECT bp_id FROM bp_master WHERE company_id = $1 AND bp_code = $2 LIMIT 1`,
        [ctx.companyId, vendorCode]
      );
      let vendorBpId: number;
      if (existBp.rows.length > 0) {
        vendorBpId = Number(existBp.rows[0].bp_id);
        await client.query(
          `UPDATE bp_master SET bp_name = $3, tax_id = $4 WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, vendorBpId, sellerName.slice(0, 120), ciCheck.formatted]
        );
      } else {
        const apAcct = await client.query(
          `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '2.1.01.001' LIMIT 1`,
          [ctx.companyId]
        );
        const insBp = await client.query(
          `INSERT INTO bp_master (company_id, bp_code, bp_name, bp_type, currency_code, control_account_id, tax_id)
           VALUES ($1, $2, $3, 'VENDOR', 'LOCAL', $4, $5)
           RETURNING bp_id`,
          [ctx.companyId, vendorCode, sellerName.slice(0, 120), Number(apAcct.rows[0]?.account_id ?? null), ciCheck.formatted]
        );
        vendorBpId = Number(insBp.rows[0].bp_id);
      }

      return { timbradoRes, vendorBpId };
    });

    let totalGrossDec = ErpDecimal.zero(0);
    for (const l of input.lines) {
      const lineTotal = ErpDecimal.from(String(Number(l.quantity) || 0), 4)
        .mul(String(Number(l.unitPricePyg) || 0), 4)
        .round(0);
      totalGrossDec = totalGrossDec.add(lineTotal);
    }
    const calc = computeParaguayAutofactura2026({
      grossAmountPyg: Number(totalGrossDec.toFixed(0)),
      regime: input.regime,
    });

    const hasItems = input.lines.some((l) => Boolean(l.itemId || l.itemCode));
    const created = await this.createInvoice(ctx, {
      bpId: prep.vendorBpId,
      bpRefNum: prep.timbradoRes.voucherNumber,
      vendorTimbrado: prep.timbradoRes.timbradoNumber,
      pyVoucherType: 'AUTOFACTURA',
      autofacturaSellerCi: ciCheck.formatted,
      autofacturaSellerName: sellerName,
      autofacturaSellerAddress: input.sellerAddress?.trim() || 'Paraguay',
      autofacturaRegime: calc.regime,
      ownTimbradoId: prep.timbradoRes.timbradoId,
      docType: hasItems ? 'ITEM' : 'SERVICE',
      postingDate: postDate,
      dueDate: postDate,
      taxDate: postDate,
      currencyCode: 'PYG',
      whtCodes: [calc.whtCode],
      remarks:
        input.remarks ??
        `Autofactura DNIT (${calc.regime}) a ${sellerName} (CI ${ciCheck.formatted})`,
      lines: input.lines.map((l) => ({
        itemId: l.itemId,
        itemCode: l.itemCode,
        description: l.description,
        quantity: l.quantity,
        unitPriceFc: l.unitPricePyg,
        taxCode: 'EXENTO',
        whtLiable: true,
        expenseAccountCode: l.expenseAccountCode ?? '6.1.03.001',
      })),
    });

    try {
      const { getSifenService } = await import('@/modules/sifen/sifen-http');
      await getSifenService().autoEmitSifenIfElectronic(ctx, {
        sourceModule: 'MOD06',
        sourceObjType: 18,
        sourceDocEntry: created.docEntry,
        docTypeCode: 'AFE',
        timbradoId: prep.timbradoRes.timbradoId,
        timbradoNumber: prep.timbradoRes.timbradoNumber,
      });
    } catch {
      // No interrumpe la creación de Autofactura si faltan datos opcionales de bóveda
    }

    return {
      docEntry: created.docEntry,
      docNum: created.docNum,
      voucherNumber: prep.timbradoRes.voucherNumber,
      timbradoNumber: prep.timbradoRes.timbradoNumber,
      regime: calc.regime,
      grossAmountLc: created.totalLc,
      ireWithholdingLc: created.whtTotalLc,
      netPayableLc: created.netPayableLc,
      journalEntryId: created.journalEntryId,
    };
  }

  async listCustomsImportClearances(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM pur_landed_costs
         WHERE company_id = $1 AND sofia_dispatch_number IS NOT NULL
         ORDER BY doc_entry DESC`,
        [ctx.companyId]
      );
      return r.rows.map((row) => ({
        ...row,
        posting_date: isoDate(row.posting_date),
        due_date: isoDate(row.due_date),
      }));
    });
  }

  async createCustomsImportClearance(
    ctx: Mod02Context,
    input: PyCustomsImportClearanceInput
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    const sofiaCheck = validateSofiaDispatchNumber(input.sofiaDispatchNumber);
    if (!sofiaCheck.valid) {
      throw new Mod06ApiError(
        422,
        'PUR_INVALID_SOFIA_DISPATCH',
        sofiaCheck.error ?? 'Número de Despacho SOFIA inválido.'
      );
    }

    const postDate = (input.postingDate ?? todayIso()).slice(0, 10);
    const clearance = computeParaguayImportClearance2026({
      fobUsd: Number(input.fobUsd),
      freightUsd: Number(input.freightUsd),
      insuranceUsd: Number(input.insuranceUsd),
      customsExchangeRatePyg: Number(input.customsExchangeRatePyg),
      tariffRatePct: Number(input.tariffRatePct),
      valuationFeePct: input.valuationFeePct !== undefined ? Number(input.valuationFeePct) : 0.5,
      consularFeeUsd: input.consularFeeUsd !== undefined ? Number(input.consularFeeUsd) : 0,
      indiRateOnConsularPct:
        input.indiRateOnConsularPct !== undefined ? Number(input.indiRateOnConsularPct) : 7,
      localBrokerAndPortPyg:
        input.localBrokerAndPortPyg !== undefined ? Number(input.localBrokerAndPortPyg) : 0,
      vatRatePct: input.vatRatePct ?? 10,
      applyIreAdvance: input.applyIreAdvance !== false,
    });

    const charges: Array<{
      lcTypeCode: string;
      allocMethod: LandedCostAllocMethod;
      includeForCustoms: boolean;
      amountDoc: string;
    }> = [];
    if (clearance.freightPyg > 0) {
      charges.push({
        lcTypeCode: 'FLETE-INT',
        allocMethod: 'CASH_VALUE_BEFORE_CUSTOMS',
        includeForCustoms: true,
        amountDoc: String(clearance.freightPyg),
      });
    }
    if (clearance.insurancePyg > 0) {
      charges.push({
        lcTypeCode: 'SEGURO-INT',
        allocMethod: 'CASH_VALUE_BEFORE_CUSTOMS',
        includeForCustoms: true,
        amountDoc: String(clearance.insurancePyg),
      });
    }
    if (clearance.valuationFeePyg > 0) {
      charges.push({
        lcTypeCode: 'VALORACION-DNA',
        allocMethod: 'CASH_VALUE_BEFORE_CUSTOMS',
        includeForCustoms: false,
        amountDoc: String(clearance.valuationFeePyg),
      });
    }
    const consularTotal = clearance.consularFeePyg + clearance.indiFeePyg;
    if (consularTotal > 0) {
      charges.push({
        lcTypeCode: 'CONSULAR-INDI',
        allocMethod: 'CASH_VALUE_BEFORE_CUSTOMS',
        includeForCustoms: false,
        amountDoc: String(consularTotal),
      });
    }
    if (clearance.localBrokerAndPortPyg > 0) {
      charges.push({
        lcTypeCode: 'DESPACHO-LOC',
        allocMethod: 'EQUAL',
        includeForCustoms: false,
        amountDoc: String(clearance.localBrokerAndPortPyg),
      });
    }

    const lcRes = await this.createLandedCost(ctx, {
      bpId: input.bpId,
      bpCode: input.bpCode,
      brokerBpCode: input.brokerBpCode ?? undefined,
      referenceNum: sofiaCheck.formatted,
      postingDate: postDate,
      dueDate: postDate,
      currencyCode: 'PYG',
      exchangeRate: '1',
      actualCustomsLc: String(clearance.customsDutyPyg),
      simulate: Boolean(input.simulate),
      remarks:
        input.remarks ??
        `Despacho Importación SOFIA ${sofiaCheck.formatted} (${input.customsOffice?.trim() || 'Aduana Asunción'})`,
      baseLines: input.baseLines.map((bl) => ({
        baseObjType: bl.baseObjType ?? 20,
        baseDocEntry: bl.baseDocEntry,
        baseLineNum: bl.baseLineNum,
        customsRatePct: bl.customsRatePct ?? input.tariffRatePct,
        weightTotal: bl.weightTotal,
        volumeTotal: bl.volumeTotal,
      })),
      charges,
    });

    if (input.simulate || !lcRes.docEntry) {
      return {
        simulated: true,
        sofiaDispatchNumber: sofiaCheck.formatted,
        clearance,
        landedCost: lcRes,
      };
    }

    const docEntry = lcRes.docEntry;
    const taxResult = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const vendor = await this.resolveVendorInTx(client, ctx.companyId, {
        bpId: input.bpId,
        bpCode: input.bpCode,
      });
      const broker = input.brokerBpCode
        ? await this.resolveVendorInTx(client, ctx.companyId, { bpCode: input.brokerBpCode })
        : vendor;

      const jeLines: Mod06JeLineDraft[] = [];
      if (clearance.importVatPyg > 0) {
        jeLines.push({
          accountCode: clearance.vatRatePct === 5 ? '1.1.05.002' : '1.1.05.001',
          debitLc: String(clearance.importVatPyg),
          creditLc: '0',
          taxCode: clearance.vatRatePct === 5 ? 'IVA5' : 'IVA10',
          lineMemo: `IVA Crédito Fiscal Importación SOFIA ${sofiaCheck.formatted}`,
        });
      }
      if (clearance.ireAdvancePyg > 0) {
        jeLines.push({
          accountCode: '1.1.05.004',
          debitLc: String(clearance.ireAdvancePyg),
          creditLc: '0',
          lineMemo: `Anticipo IRE Importación 0,4% SOFIA ${sofiaCheck.formatted}`,
        });
      }

      const totalTaxPayable = clearance.importVatPyg + clearance.ireAdvancePyg;
      let customsTaxJeId: number | null = null;
      if (totalTaxPayable > 0) {
        jeLines.push({
          accountCode: '2.1.01.001',
          bpId: broker.bpId,
          debitLc: '0',
          creditLc: String(totalTaxPayable),
          lineMemo: `Liquidación Tributos Aduana DNA SOFIA ${sofiaCheck.formatted}`,
        });
        customsTaxJeId = await this.postPurchaseJeInTx(client, ctx, {
          transType: 69,
          postingDate: postDate,
          dueDate: postDate,
          memo: `Tributos Aduaneros DNA Despacho ${sofiaCheck.formatted}`,
          ref1: sofiaCheck.formatted,
          sourceObjType: 69,
          sourceDocEntry: docEntry,
          bpIdForControl: broker.bpId,
          lines: jeLines,
        });
      }

      const iva10Lc = clearance.vatRatePct === 10 ? clearance.importVatPyg : 0;
      const iva5Lc = clearance.vatRatePct === 5 ? clearance.importVatPyg : 0;

      await client.query(
        `UPDATE pur_landed_costs
         SET sofia_dispatch_number = $3,
             customs_office = $4,
             fob_usd = $5,
             freight_usd = $6,
             insurance_usd = $7,
             cif_usd = $8,
             cif_lc = $9,
             valuation_fee_lc = $10,
             consular_indi_fee_lc = $11,
             import_vat_10_lc = $12,
             import_vat_5_lc = $13,
             ire_advance_lc = $14,
             customs_tax_je_id = $15
         WHERE company_id = $1 AND doc_entry = $2`,
        [
          ctx.companyId,
          docEntry,
          sofiaCheck.formatted,
          input.customsOffice?.trim() || 'Aduana Asunción / SOFIA',
          clearance.fobUsd.toFixed(4),
          clearance.freightUsd.toFixed(4),
          clearance.insuranceUsd.toFixed(4),
          clearance.cifUsd.toFixed(4),
          String(clearance.cifPyg),
          String(clearance.valuationFeePyg),
          String(consularTotal),
          String(iva10Lc),
          String(iva5Lc),
          String(clearance.ireAdvancePyg),
          customsTaxJeId,
        ]
      );

      await this.syncPurchaseDocToRg90AndWhtInTx(client, ctx, {
        docEntry,
        docNum: lcRes.docNum ?? docEntry,
        pyVoucherType: 'DESPACHO_IMPORTACION',
        voucherTypeCode: '103',
        sourceType: 'SOFIA_IMPORT',
        bpId: broker.bpId,
        bpTaxId: broker.taxId,
        bpName: broker.bpName,
        timbradoNumber: '00000000',
        voucherNumber: sofiaCheck.formatted,
        issueDate: postDate,
        saleCondition: 'CONTADO',
        gravado10Lc: clearance.vatRatePct === 10 ? String(clearance.vatTaxableBasePyg) : '0',
        iva10Lc: String(iva10Lc),
        gravado5Lc: clearance.vatRatePct === 5 ? String(clearance.vatTaxableBasePyg) : '0',
        iva5Lc: String(iva5Lc),
        exentoLc: clearance.vatRatePct === 0 ? String(clearance.vatTaxableBasePyg) : '0',
        totalLc: String(clearance.vatTaxableBasePyg + clearance.importVatPyg),
        imputaIva: clearance.importVatPyg > 0,
        imputaIre: true,
        journalEntryId: customsTaxJeId,
      });

      return { customsTaxJeId, decimals: dec };
    });

    return {
      simulated: false,
      docEntry,
      docNum: lcRes.docNum,
      sofiaDispatchNumber: sofiaCheck.formatted,
      clearance,
      landedCost: lcRes,
      customsTaxJeId: taxResult.customsTaxJeId,
    };
  }

  // --------------------------------------------------------------------------
  // 11. Transacciones Periódicas, Mapa de Relaciones DAG, Reportes e Integridad
  // --------------------------------------------------------------------------

  async listRecurringTemplates(ctx: Mod02Context): Promise<Array<Record<string, unknown>>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM pur_recurring_templates WHERE company_id = $1 ORDER BY template_id DESC`,
        [ctx.companyId]
      );
      return r.rows.map((t) => ({
        ...t,
        next_execution_date: isoDate(t.next_execution_date),
      }));
    });
  }

  async createRecurringTemplate(
    ctx: Mod02Context,
    input: {
      code: string;
      name: string;
      targetObjType?: 18 | 22;
      bpCode: string;
      frequency?: 'WEEKLY' | 'MONTHLY' | 'QUARTERLY';
      nextExecutionDate?: string;
      autoPost?: boolean;
      templatePayload: Record<string, unknown>;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const v = await this.resolveVendorInTx(client, ctx.companyId, { bpCode: input.bpCode });
      const r = await client.query(
        `INSERT INTO pur_recurring_templates (
           company_id, code, name, target_obj_type, bp_id, bp_code, bp_name,
           frequency, next_execution_date, auto_post, template_payload
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::DATE, $10, $11::jsonb)
         ON CONFLICT (company_id, code) DO UPDATE SET
           name = EXCLUDED.name,
           template_payload = EXCLUDED.template_payload,
           next_execution_date = EXCLUDED.next_execution_date
         RETURNING *`,
        [
          ctx.companyId,
          input.code.trim().toUpperCase(),
          input.name.trim(),
          input.targetObjType ?? 18,
          v.bpId,
          v.bpCode,
          v.bpName,
          input.frequency ?? 'MONTHLY',
          input.nextExecutionDate ?? todayPlusDaysIso(30),
          Boolean(input.autoPost),
          JSON.stringify(input.templatePayload ?? {}),
        ]
      );
      return { ...r.rows[0], next_execution_date: isoDate(r.rows[0].next_execution_date) };
    });
  }

  async executeRecurringTemplate(
    ctx: Mod02Context,
    templateId: number
  ): Promise<{ templateId: number; targetObjType: number; createdDocEntry: number; createdDocNum: number }> {
    const tmpl = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT * FROM pur_recurring_templates WHERE company_id = $1 AND template_id = $2 LIMIT 1`,
        [ctx.companyId, templateId]
      );
      if (!r.rows.length) {
        throw new Mod06ApiError(404, 'PUR_RECURRING_NOT_FOUND', `Plantilla #${templateId} no encontrada.`);
      }
      return r.rows[0];
    });

    const payload = (tmpl.template_payload ?? {}) as Record<string, unknown>;
    const execDate = isoDate(tmpl.next_execution_date) || todayIso();
    const targetObj = Number(tmpl.target_obj_type);

    let createdDocEntry = 0;
    let createdDocNum = 0;
    if (targetObj === 22) {
      const po = await this.createOrder(ctx, {
        bpId: Number(tmpl.bp_id),
        docType: 'SERVICE',
        postingDate: execDate,
        deliveryDate: execDate,
        currencyCode: String(payload.currencyCode ?? 'PYG'),
        remarks: `Generado por plantilla periódica ${tmpl.code}`,
        lines: (payload.lines as Array<{ description: string; quantity: number; unitPriceFc: string; expenseAccountCode?: string }>) ?? [
          {
            description: String(tmpl.name),
            quantity: 1,
            unitPriceFc: String(payload.amountFc ?? '2500000'),
          },
        ],
      });
      createdDocEntry = po.docEntry;
      createdDocNum = po.docNum;
    } else {
      const inv = await this.createInvoice(ctx, {
        bpId: Number(tmpl.bp_id),
        bpRefNum: `REC-${tmpl.code}-${Number(tmpl.execution_count) + 1}`,
        docType: 'SERVICE',
        postingDate: execDate,
        dueDate: execDate,
        taxDate: execDate,
        currencyCode: String(payload.currencyCode ?? 'PYG'),
        remarks: `Factura periódica automática ${tmpl.code}`,
        lines: (payload.lines as Array<{ description: string; quantity: number; unitPriceFc: string; expenseAccountCode?: string }>) ?? [
          {
            description: String(tmpl.name),
            quantity: 1,
            unitPriceFc: String(payload.amountFc ?? '2500000'),
            expenseAccountCode: String(payload.expenseAccountCode ?? '6.1.01.001'),
          },
        ],
      });
      createdDocEntry = inv.docEntry;
      createdDocNum = inv.docNum;
    }

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `UPDATE pur_recurring_templates
         SET last_executed_doc_entry = $3,
             execution_count = execution_count + 1,
             next_execution_date = (next_execution_date + INTERVAL '1 month')::DATE
         WHERE company_id = $1 AND template_id = $2`,
        [ctx.companyId, templateId, createdDocEntry]
      );
    });

    return { templateId, targetObjType: targetObj, createdDocEntry, createdDocNum };
  }

  async getDocumentRelationshipMap(
    ctx: Mod02Context,
    objType: number,
    docEntry: number
  ): Promise<{
    root: { objType: number; docEntry: number };
    edges: Array<Record<string, unknown>>;
  }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const allEdges = await client.query(
        `SELECT * FROM pur_document_relations WHERE company_id = $1 ORDER BY relation_id ASC`,
        [ctx.companyId]
      );
      const key = (t: number, d: number) => `${t}:${d}`;
      const visited = new Set<string>([key(objType, docEntry)]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const e of allEdges.rows) {
          const bk = key(Number(e.base_obj_type), Number(e.base_doc_entry));
          const tk = key(Number(e.target_obj_type), Number(e.target_doc_entry));
          if (visited.has(bk) && !visited.has(tk)) {
            visited.add(tk);
            changed = true;
          }
          if (visited.has(tk) && !visited.has(bk)) {
            visited.add(bk);
            changed = true;
          }
        }
      }
      const edges = allEdges.rows.filter((e) =>
        visited.has(key(Number(e.base_obj_type), Number(e.base_doc_entry)))
      );
      return { root: { objType, docEntry }, edges };
    });
  }

  async getReport(
    ctx: Mod02Context,
    reportType: string
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      switch (reportType) {
        case 'purchase-analysis': {
          const byVendor = await client.query(
            `SELECT bp_code, bp_name,
                    COUNT(*)::INT AS docs_count,
                    SUM(subtotal_lc) AS subtotal_lc,
                    SUM(vat_lc) AS vat_lc,
                    SUM(wht_total_lc) AS wht_lc,
                    SUM(total_lc) AS total_lc
             FROM pur_invoices
             WHERE company_id = $1 AND cancel_status = 'NONE'
             GROUP BY bp_code, bp_name
             ORDER BY total_lc DESC`,
            [ctx.companyId]
          );
          const byItem = await client.query(
            `SELECT COALESCE(il.item_code, 'SERVICIO') AS item_code,
                    il.description,
                    SUM(il.quantity) AS total_qty,
                    SUM(il.line_subtotal_lc) AS total_lc
             FROM pur_invoice_lines il
             JOIN pur_invoices i ON i.doc_entry = il.doc_entry AND i.company_id = il.company_id
             WHERE il.company_id = $1 AND i.cancel_status = 'NONE'
             GROUP BY COALESCE(il.item_code, 'SERVICIO'), il.description
             ORDER BY total_lc DESC`,
            [ctx.companyId]
          );
          return { reportType, byVendor: byVendor.rows, byItem: byItem.rows };
        }
        case 'open-items': {
          const prs = await client.query(
            `SELECT 1470000113 AS obj_type, 'Solicitud Compra' AS doc_label, doc_entry, doc_num, requester_name AS counterparty, posting_date, total_estimated_lc AS amount_lc FROM pur_requests WHERE company_id = $1 AND doc_status = 'OPEN'`,
            [ctx.companyId]
          );
          const pos = await client.query(
            `SELECT 22 AS obj_type, 'Pedido Compra' AS doc_label, doc_entry, doc_num, bp_name AS counterparty, posting_date, total_lc AS amount_lc FROM pur_orders WHERE company_id = $1 AND doc_status = 'OPEN' AND cancel_status = 'NONE'`,
            [ctx.companyId]
          );
          const grpos = await client.query(
            `SELECT 20 AS obj_type, 'GRPO por Facturar' AS doc_label, doc_entry, doc_num, bp_name AS counterparty, posting_date, total_inventory_lc AS amount_lc FROM pur_goods_receipts WHERE company_id = $1 AND doc_status = 'OPEN' AND cancel_status = 'NONE'`,
            [ctx.companyId]
          );
          const invs = await client.query(
            `SELECT 18 AS obj_type, CASE WHEN is_reserve_invoice THEN 'Factura Reserva CxP' ELSE 'Factura Proveedor CxP' END AS doc_label, doc_entry, doc_num, bp_name AS counterparty, posting_date, (net_payable_lc - paid_to_date_lc) AS amount_lc FROM pur_invoices WHERE company_id = $1 AND doc_status = 'OPEN' AND cancel_status = 'NONE'`,
            [ctx.companyId]
          );
          const rows = [...prs.rows, ...pos.rows, ...grpos.rows, ...invs.rows].map((r) => ({
            ...r,
            posting_date: isoDate(r.posting_date),
          }));
          return { reportType, rows };
        }
        case 'rfq-comparison': {
          const groups = await client.query(
            `SELECT DISTINCT rfq_group_num FROM pur_quotations WHERE company_id = $1 AND rfq_group_num IS NOT NULL ORDER BY rfq_group_num DESC`,
            [ctx.companyId]
          );
          const rows = await client.query(
            `SELECT q.rfq_group_num, q.doc_num, q.bp_code, q.bp_name, q.award_status, q.doc_status,
                    ql.item_code, ql.description, ql.requested_qty, ql.quoted_qty,
                    ql.quoted_unit_price_fc, q.currency_code, ql.unit_price_lc, ql.lead_time_days
             FROM pur_quotations q
             JOIN pur_quotation_lines ql ON ql.doc_entry = q.doc_entry AND ql.company_id = q.company_id
             WHERE q.company_id = $1 ORDER BY q.rfq_group_num DESC, ql.unit_price_lc ASC`,
            [ctx.companyId]
          );
          return {
            reportType,
            groups: groups.rows.map((g) => String(g.rfq_group_num)),
            rows: rows.rows,
          };
        }
        case 'landed-costs': {
          const lcs = await client.query(
            `SELECT * FROM pur_landed_costs WHERE company_id = $1 ORDER BY doc_entry DESC`,
            [ctx.companyId]
          );
          const items = await client.query(
            `SELECT * FROM pur_landed_cost_items WHERE company_id = $1 ORDER BY doc_entry DESC, line_num ASC`,
            [ctx.companyId]
          );
          return {
            reportType,
            landedCosts: lcs.rows.map((r) => ({ ...r, posting_date: isoDate(r.posting_date) })),
            items: items.rows,
          };
        }
        case 'purchase-tax-book': {
          const book = await client.query(
            `SELECT doc_entry, doc_num, bp_code, bp_name, bp_ref_num, vendor_timbrado,
                    tax_date, posting_date, is_reserve_invoice,
                    subtotal_lc, vat_lc, non_deductible_vat_lc, wht_total_lc, total_lc, net_payable_lc
             FROM pur_invoices
             WHERE company_id = $1 AND cancel_status = 'NONE'
             ORDER BY tax_date DESC, doc_entry DESC`,
            [ctx.companyId]
          );
          const whts = await client.query(
            `SELECT w.*, i.doc_num, i.bp_code, i.bp_name, i.bp_ref_num, i.tax_date
             FROM pur_document_wht_lines w
             JOIN pur_invoices i ON i.doc_entry = w.doc_entry AND i.company_id = w.company_id
             WHERE w.company_id = $1 AND w.obj_type = 18 AND i.cancel_status = 'NONE'
             ORDER BY w.wht_line_id DESC`,
            [ctx.companyId]
          );
          return {
            reportType,
            taxBookRows: book.rows.map((r) => ({
              ...r,
              tax_date: isoDate(r.tax_date),
              posting_date: isoDate(r.posting_date),
            })),
            withholdingRows: whts.rows.map((w) => ({ ...w, tax_date: isoDate(w.tax_date) })),
          };
        }
        default:
          throw new Mod06ApiError(400, 'PUR_UNKNOWN_REPORT', `Reporte '${reportType}' no soportado.`);
      }
    });
  }

  /**
   * Auditoría Triple de Integridad Post-P2P (modules/05.md §6.3 + Gate 05 #9):
   * 1) Balance LC y SC en todos los asientos P2P.
   * 2) Cuadre GL cuenta 1.1.04.001 vs pur_inventory_audit_log.
   * 3) Cuadre Cuenta Dotación 2.1.09.001 vs GRPO abiertos y Facturas Reserva abiertas.
   */
  async runP2pIntegrityAudit(ctx: Mod02Context): Promise<{
    isClean: boolean;
    discrepancies: Array<{ check: string; expectedLc: string; actualLc: string; diffLc: string }>;
    checkedJournalEntriesCount: number;
    clearingGlBalanceLc: string;
    invGlNetP2pLc: string;
    invAuditNetLc: string;
  }> {
    await this.ensureCompanyPurchasingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const discrepancies: Array<{
        check: string;
        expectedLc: string;
        actualLc: string;
        diffLc: string;
      }> = [];

      // 1) Desbalance de asientos originados en P2P
      const jeCheck = await client.query(
        `SELECT COUNT(*)::INT AS total_je,
                COALESCE(SUM(CASE WHEN total_debit_lc <> total_credit_lc OR total_debit_sc <> total_credit_sc THEN 1 ELSE 0 END), 0)::INT AS unbalanced
         FROM fin_journal_entries
         WHERE company_id = $1 AND source_obj_type IN (15, 18, 19, 20, 21, 46, 69, 204)`,
        [ctx.companyId]
      );
      const unbalanced = Number(jeCheck.rows[0]?.unbalanced ?? 0);
      if (unbalanced > 0) {
        discrepancies.push({
          check: 'JE_DOUBLE_ENTRY_BALANCE',
          expectedLc: '0',
          actualLc: String(unbalanced),
          diffLc: String(unbalanced),
        });
      }

      // 2) Inventario P2P en Mayor (1.1.04.001) vs pur_inventory_audit_log
      const invGlRes = await client.query(
        `SELECT COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0) AS gl_net
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
         JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
         WHERE jel.company_id = $1
           AND coa.account_code = '1.1.04.001'
           AND je.source_obj_type IN (15, 18, 19, 20, 21, 69)`,
        [ctx.companyId]
      );
      const invAudRes = await client.query(
        `SELECT COALESCE(SUM(trans_value_lc), 0) AS aud_net
         FROM pur_inventory_audit_log
         WHERE company_id = $1 AND obj_type IN (15, 18, 19, 20, 21, 69)`,
        [ctx.companyId]
      );
      const invGl = ErpDecimal.from(String(invGlRes.rows[0]?.gl_net ?? '0'), 4);
      const invAud = ErpDecimal.from(String(invAudRes.rows[0]?.aud_net ?? '0'), 4);
      const invDiff = invGl.sub(invAud);
      if (invDiff.abs().gt('1')) {
        discrepancies.push({
          check: 'INVENTORY_GL_VS_AUDIT_LOG',
          expectedLc: invGl.toFixed(4),
          actualLc: invAud.toFixed(4),
          diffLc: invDiff.toFixed(4),
        });
      }

      // 3) Dotación Compras (2.1.09.001): Saldo GL (DR - CR) vs (Open 18R - Open GRPO)
      const clrRes = await client.query(
        `SELECT COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0) AS clr_net
         FROM fin_journal_entry_lines jel
         JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
         WHERE jel.company_id = $1 AND coa.account_code = '2.1.09.001'`,
        [ctx.companyId]
      );
      const openGrpoRes = await client.query(
        `SELECT COALESCE(SUM(
           CASE WHEN gl.quantity > 0
             THEN (gl.line_subtotal_lc + gl.non_deductible_cost_lc) * (gl.open_qty / gl.quantity)
             ELSE 0 END
         ), 0) AS open_grpo_lc
         FROM pur_goods_receipt_lines gl
         JOIN pur_goods_receipts g ON g.doc_entry = gl.doc_entry AND g.company_id = gl.company_id
         WHERE gl.company_id = $1 AND g.cancel_status = 'NONE' AND gl.open_qty > 0`,
        [ctx.companyId]
      );
      const openResInvRes = await client.query(
        `SELECT COALESCE(SUM(
           CASE WHEN il.quantity > 0
             THEN (il.line_subtotal_lc + il.non_deductible_vat_lc) * (il.open_qty / il.quantity)
             ELSE 0 END
         ), 0) AS open_res_lc
         FROM pur_invoice_lines il
         JOIN pur_invoices i ON i.doc_entry = il.doc_entry AND i.company_id = il.company_id
         WHERE il.company_id = $1 AND i.cancel_status = 'NONE' AND i.is_reserve_invoice = TRUE AND il.open_qty > 0`,
        [ctx.companyId]
      );
      const clrActual = ErpDecimal.from(String(clrRes.rows[0]?.clr_net ?? '0'), 4);
      const clrExpected = ErpDecimal.from(String(openResInvRes.rows[0]?.open_res_lc ?? '0'), 4).sub(
        String(openGrpoRes.rows[0]?.open_grpo_lc ?? '0')
      );
      const clrDiff = clrActual.sub(clrExpected);
      if (clrDiff.abs().gt('1')) {
        discrepancies.push({
          check: 'ALLOCATION_CLEARING_2_1_09_001',
          expectedLc: clrExpected.toFixed(4),
          actualLc: clrActual.toFixed(4),
          diffLc: clrDiff.toFixed(4),
        });
      }

      return {
        isClean: discrepancies.length === 0,
        discrepancies,
        checkedJournalEntriesCount: Number(jeCheck.rows[0]?.total_je ?? 0),
        clearingGlBalanceLc: clrActual.toFixed(4),
        invGlNetP2pLc: invGl.toFixed(4),
        invAuditNetLc: invAud.toFixed(4),
      };
    });
  }
}

function vatAmountFcFallback(vatLc: ErpDecimal, rate: ErpDecimal, dec: number): string {
  if (vatLc.isZero() || rate.lte(0)) return ErpDecimal.zero(dec).toFixed(dec);
  return vatLc.div(rate, dec, 'HALF_UP').toFixed(dec);
}
