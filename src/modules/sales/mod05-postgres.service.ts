import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import {
  assertBranchAndPosAllowed,
  extractRbacErrorPayload,
} from '@/modules/administration/erp-rbac-domain';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { isDemoSeedingAllowed } from '@/lib/demo-mode';
import {
  validateParaguayVoucherNumber,
  validateTimbradoNumber,
} from '@/lib/paraguay-catalog-2026';
import { getMod01Pool } from '@/modules/administration/mod01-postgres.service';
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
import { Mod09InventoryPgService } from '@/modules/inventory/mod09-postgres.service';
import {
  mirrorStockDeltaToMod09InTx,
  recordMod09AuditAndFifoInTx,
  syncMod09CatalogToOperationalInTx,
} from '@/modules/inventory/mod09-operational-sync';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import {
  computePosCashReport,
  computePosMultiChannelReconciliation,
  computePygDenominationsTotal,
  computeSalesLineAmounts,
  normalizePosInvoiceBuyer,
  type PosCashMovementDto,
  type PosCashMovementType,
  type PosCashReportSummary,
  type PosChannelReconciliationDto,
  type PosDenominationCounts,
  type PosPaymentMethodCode,
  type PosPaymentSplitInput,
  type PosShiftLabel,
} from './pos-agile-domain';
import {
  signPosOperatorToken,
  verifyPosOperatorToken,
  type PosOperatorTokenPayload,
} from './pos-operator-token';
import {
  buildInstallmentSchedule,
  Mod05ApiError,
  type DocGenerationRunDto,
  type PosBootstrapCatalogItemDto,
  type PosBootstrapPayload,
  type PosLastClosedRegisterDto,
  type PosOperatorDto,
  type PosPaymentSplitDto,
  type PosPaymentSplitMethod,
  type PosReprintInvoiceSummaryDto,
  type SalesDocHeaderSummaryDto,
  type SalesDocStatus,
  type SalesLineInput,
  type SalesRelationshipMapDto,
  type SlsOfficialReceiptDto,
  type SlsPosSessionDto,
} from './mod05-shared';

let mod05SchemaInitPromise: Promise<void> | null = null;

interface ResolvedLineWork {
  lineNum: number;
  treeType: 'NONE' | 'SALES_BOM_PARENT' | 'SALES_BOM_CHILD' | 'ASSEMBLY_BOM_PARENT';
  itemId: number | null;
  itemCode: string | null;
  bpCatalogNo: string | null;
  description: string;
  warehouseId?: number | null;
  warehouseCode: string;
  uomCode?: string;
  uomFactor?: ErpDecimal;
  batchId?: number | null;
  batchNumber?: string | null;
  isDropShip: boolean;
  accountCode: string;
  quantity: ErpDecimal;
  unitPrice: ErpDecimal;
  discountPct: ErpDecimal;
  taxCode: string;
  taxRatePct: ErpDecimal;
  lineTotalDoc: ErpDecimal;
  taxAmountDoc: ErpDecimal;
  unitCostLc: ErpDecimal;
  cogsTotalLc: ErpDecimal;
  grossProfitLc: ErpDecimal;
  withoutQtyPosting: boolean;
  returnReasonText: string | null;
  returnAction: 'RETURN' | 'CREDIT_MEMO' | 'REPLACEMENT';
  baseObjType: number | null;
  baseDocEntry: number | null;
  baseLineNum: number | null;
  procurePoVendorId: number | null;
  movesInventory: boolean;
}

export class Mod05SalesPgService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;
  private readonly bpService: Mod07BpPgService;

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
    this.finance = new Mod02FinancePgService(this.pool);
    this.bpService = new Mod07BpPgService(this.pool);
  }

  getPool(): Pool {
    return this.pool;
  }

  async ensureMod05SchemaInitialized(): Promise<void> {
    await this.bpService.ensureMod07SchemaInitialized();
    if (!mod05SchemaInitPromise) {
      mod05SchemaInitPromise = (async () => {
        const chk = await this.pool.query(
          `SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'sls_official_receipts'
           LIMIT 1`
        );
        if (chk.rows.length === 0) {
          const ddl = readBootstrapSqlOrThrow(
            'prisma/erp_mod05_sales.sql',
            'tablas Ventas (Mod 05)'
          );
          await this.pool.query(ddl);
        }
        const colChk = await this.pool.query(
          `SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'sls_pos_cash_movements'
             AND column_name = 'journal_entry_id'
           LIMIT 1`
        );
        if (colChk.rows.length === 0) {
          const hardeningDdl = readBootstrapSqlOrThrow(
            'prisma/erp_security_hardening_2026.sql',
            'sls_pos_cash_movements.journal_entry_id'
          );
          const salesDdl = readBootstrapSqlOrThrow(
            'prisma/erp_mod05_sales.sql',
            'sls_pos_cash_movements'
          );
          await this.pool.query(salesDdl);
          await this.pool.query(hardeningDdl);
        }
        const mod21Chk = await this.pool.query(
          `SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'sls_pos_sessions' AND column_name = 'closing_retained_float_lc'
           LIMIT 1`
        );
        if (mod21Chk.rows.length === 0) {
          const mod21Ddl = readBootstrapSqlOrThrow(
            'prisma/erp_mod21_pos_commercial_v2.sql',
            'columnas PDV v2 (Mod 21)'
          );
          await this.pool.query(mod21Ddl);
        }
      })().catch((err) => {
        mod05SchemaInitPromise = null;
        throw err;
      });
    }
    await mod05SchemaInitPromise;
  }

  async ensureCompanySalesBootstrapped(ctx: Mod02Context): Promise<void> {
    await this.ensureMod05SchemaInitialized();
    await this.bpService.ensureCompanyBpBootstrapped(ctx);
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const parentRes = await client.query(
        `SELECT account_code, account_id
         FROM fin_chart_of_accounts
         WHERE company_id = $1 AND account_code IN ('1.0.00.000', '2.0.00.000', '4.0.00.000', '6.0.00.000')`,
        [ctx.companyId]
      );
      if (parentRes.rows.length === 0) return;
      const pMap = new Map<string, number>();
      for (const r of parentRes.rows) {
        pMap.set(String(r.account_code), Number(r.account_id));
      }
      const requiredAccounts: Array<{
        code: string;
        name: string;
        parentCode: string;
        drawer: string;
        type: 'REVENUE' | 'EXPENSE' | 'OTHER';
      }> = [
        { code: '1.1.01.002', name: 'Bancos / Cuentas Corrientes SIPAP', parentCode: '1.0.00.000', drawer: 'ASSETS', type: 'OTHER' },
        { code: '1.1.05.003', name: 'Retenciones IVA Sufridas a Favor', parentCode: '1.0.00.000', drawer: 'ASSETS', type: 'OTHER' },
        { code: '1.1.05.004', name: 'Anticipo / Retención IRE a Favor', parentCode: '1.0.00.000', drawer: 'ASSETS', type: 'OTHER' },
        { code: '2.1.05.002', name: 'IVA Débito Fiscal 5%', parentCode: '2.0.00.000', drawer: 'LIABILITIES', type: 'OTHER' },
        { code: '4.2.01.001', name: 'Intereses Ganados, NDE y Sobrantes Caja', parentCode: '4.0.00.000', drawer: 'REVENUES', type: 'REVENUE' },
        { code: '6.2.01.001', name: 'Faltantes y Ajustes de Caja POS', parentCode: '6.0.00.000', drawer: 'EXPENSES', type: 'EXPENSE' },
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
            [ctx.companyId, acc.code, acc.name, acc.drawer, acc.type, pMap.get(acc.parentCode) ?? null, ctx.userId]
          );
        } else {
          await client.query(
            `INSERT INTO fin_chart_of_accounts (
               company_id, account_code, format_code, name, drawer_code, account_type,
               parent_account_id, level_num, is_postable, currency_code,
               created_by, updated_by
             ) VALUES ($1, $2::erp_code, $2::VARCHAR, $3, $4, $5, $6, 2, TRUE, 'ALL', $7, $7)
             ON CONFLICT (company_id, account_code) DO NOTHING`,
            [ctx.companyId, acc.code, acc.name, acc.drawer, acc.type, pMap.get(acc.parentCode) ?? null, ctx.userId]
          );
        }
      }
    });
  }

  async ensureSeedData(ctx: Mod02Context): Promise<void> {
    await this.ensureCompanySalesBootstrapped(ctx);
    if (!isDemoSeedingAllowed()) return;
    await this.bpService.ensureSeedData(ctx);

    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await client.query(
        `INSERT INTO sls_warehouses (company_id, warehouse_code, name, is_drop_ship)
         VALUES
           ($1, 'WH-01', 'Almacén Central Asunción', FALSE),
           ($1, 'WH-DROPSHIP', 'Almacén Entrega Directa Drop-Ship', TRUE)
         ON CONFLICT (company_id, warehouse_code) DO NOTHING`,
        [ctx.companyId]
      );

      // Seed items adicionales si no hay combo
      const comboChk = await client.query(
        `SELECT 1 FROM sls_bom_definitions WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      if (comboChk.rows.length === 0) {
        const itA = await client.query(
          `INSERT INTO demo_items (
             company_id, item_code, name, unit_measure, unit_price_pyg, revenue_account_code,
             tax_code, qty_on_hand, avg_cost_pyg, tax_rate_pct
           ) VALUES ($1, 'KIT-PANEL-SOLAR', 'Panel Solar 550W', 'UN', 950000, '4.1.01.001', 'IVA10', 80, 550000, 10)
           ON CONFLICT (company_id, item_code) DO UPDATE SET qty_on_hand = demo_items.qty_on_hand
           RETURNING item_id`,
          [ctx.companyId]
        );
        const itB = await client.query(
          `INSERT INTO demo_items (
             company_id, item_code, name, unit_measure, unit_price_pyg, revenue_account_code,
             tax_code, qty_on_hand, avg_cost_pyg, tax_rate_pct
           ) VALUES ($1, 'KIT-SOPORTE-AL', 'Estructura Aluminio Montaje', 'UN', 320000, '4.1.01.001', 'IVA10', 60, 180000, 10)
           ON CONFLICT (company_id, item_code) DO UPDATE SET qty_on_hand = demo_items.qty_on_hand
           RETURNING item_id`,
          [ctx.companyId]
        );
        const parentIt = await client.query(
          `INSERT INTO demo_items (
             company_id, item_code, name, unit_measure, unit_price_pyg, revenue_account_code,
             tax_code, qty_on_hand, avg_cost_pyg, tax_rate_pct
           ) VALUES ($1, 'COMBO-SOLAR-PRO', 'Kit Energía Solar Completo', 'KIT', 2400000, '4.1.01.001', 'IVA10', 0, 1280000, 10)
           ON CONFLICT (company_id, item_code) DO UPDATE SET unit_price_pyg = demo_items.unit_price_pyg
           RETURNING item_id`,
          [ctx.companyId]
        );
        const bomIns = await client.query(
          `INSERT INTO sls_bom_definitions (
             company_id, parent_item_id, parent_item_code, bom_type, hide_components
           ) VALUES ($1, $2, 'COMBO-SOLAR-PRO', 'SALES_BOM', FALSE)
           ON CONFLICT (company_id, parent_item_code) DO UPDATE SET bom_type = 'SALES_BOM'
           RETURNING bom_id`,
          [ctx.companyId, Number(parentIt.rows[0].item_id)]
        );
        const bomId = Number(bomIns.rows[0].bom_id);
        await client.query(
          `INSERT INTO sls_bom_components (
             bom_id, line_num, company_id, component_item_id, component_item_code, component_description, quantity
           ) VALUES
             ($1, 1, $2, $3, 'KIT-PANEL-SOLAR', 'Panel Solar 550W', 2),
             ($1, 2, $2, $4, 'KIT-SOPORTE-AL', 'Estructura Aluminio Montaje', 1)
           ON CONFLICT (bom_id, line_num) DO NOTHING`,
          [bomId, ctx.companyId, Number(itA.rows[0].item_id), Number(itB.rows[0].item_id)]
        );
      }
    });

    // Seed sample O2C documents if empty
    const hasQ = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const r = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM sls_quotations WHERE company_id = $1`,
        [ctx.companyId]
      );
      return Number(r.rows[0]?.cnt ?? 0) > 0;
    });

    if (!hasQ) {
      const cust = await withMod02CompanyTx(this.pool, ctx, async (client) => {
        const r = await client.query(
          `SELECT bp_code FROM bp_master WHERE company_id = $1 AND bp_type = 'CUSTOMER' ORDER BY bp_id ASC LIMIT 1`,
          [ctx.companyId]
        );
        return r.rows.length ? String(r.rows[0].bp_code) : null;
      });
      if (cust) {
        const today = new Date().toISOString().slice(0, 10);
        const quot = await this.createQuotation(ctx, {
          bpCode: cust,
          postingDate: today,
          validUntilDate: today,
          currencyCode: 'PYG',
          remarks: 'Oferta inicial demostrativa O2C',
          lines: [{ itemCode: 'ART-1001', quantity: '2', unitPrice: '3500000' }],
        });
        const ord = await this.createOrder(ctx, {
          bpCode: cust,
          postingDate: today,
          dueDate: today,
          currencyCode: 'PYG',
          remarks: 'Pedido inicial desde oferta',
          lines: [
            {
              baseObjType: 23,
              baseDocEntry: quot.docEntry,
              baseLineNum: 1,
              quantity: '2',
            },
          ],
        });
        await this.createDownPayment(ctx, {
          dpType: 'REQUEST',
          bpCode: cust,
          postingDate: today,
          currencyCode: 'PYG',
          dpPercentage: '30',
          lines: [{ itemCode: 'ART-1001', description: 'Anticipo 30% suministro', quantity: '1', unitPrice: '2100000' }],
        });
        await this.createDraft(ctx, {
          targetObjType: 13,
          bpCode: cust,
          postingDate: today,
          currencyCode: 'PYG',
          lines: [{ itemCode: 'ART-1001', quantity: '1', unitPrice: '3500000' }],
        });
        await this.createRecurringTemplate(ctx, {
          code: 'REC-MANT-01',
          description: 'Facturación mensual soporte industrial',
          targetObjType: 13,
          bpCode: cust,
          frequency: 'MONTHLY',
          nextExecutionDate: today,
          lines: [{ description: 'Servicio mensual de monitoreo SCADA', quantity: '1', unitPrice: '1500000', accountCode: '4.1.01.001' }],
        });
        // Devolver pedido ref para lint limpio
        void ord;
      }
    }
  }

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

  private async nextReceiptNumberInTx(
    client: PoolClient,
    companyId: number
  ): Promise<string> {
    const res = await client.query(
      `SELECT COALESCE(MAX(NULLIF(REGEXP_REPLACE(receipt_number, '^REC-001-', ''), '')), '0')::BIGINT + 1 AS seq
       FROM sls_official_receipts
       WHERE company_id = $1 AND receipt_number LIKE 'REC-001-%'`,
      [companyId]
    );
    const seq = Number(res.rows[0]?.seq ?? 1);
    return `REC-001-${String(seq).padStart(7, '0')}`;
  }

  private async resolveMod01SalesTimbradoInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      docTypeCode: 'FAC' | 'NCE' | 'NDE';
      asOfDate: string;
      docNum: number;
      timbradoId?: number | null;
      timbradoNumber?: string | null;
      pyVoucherNumber?: string | null;
      establishmentCode?: string;
      emissionPointCode?: string;
      requirePyTimbrado?: boolean;
    }
  ): Promise<{ timbradoId: number | null; timbradoNumber: string | null; pyVoucherNumber: string | null }> {
    const manualTim = input.timbradoNumber?.trim() || null;
    const manualVouch = input.pyVoucherNumber?.trim() || null;
    if (manualTim && !input.timbradoId) {
      if (!validateTimbradoNumber(manualTim)) {
        throw new Mod05ApiError(
          422,
          'SLS_INVALID_TIMBRADO',
          `El Timbrado DNIT ('${manualTim}') debe tener exactamente 8 dígitos numéricos.`
        );
      }
      if (manualVouch) {
        const vChk = validateParaguayVoucherNumber(manualVouch);
        if (!vChk.valid) {
          throw new Mod05ApiError(422, 'SLS_INVALID_VOUCHER_NUMBER', vChk.error ?? 'Número de comprobante DNIT inválido.');
        }
        return { timbradoId: null, timbradoNumber: manualTim, pyVoucherNumber: vChk.formatted };
      }
      const est = (input.establishmentCode ?? '001').trim().padStart(3, '0');
      const pun = (input.emissionPointCode ?? '001').trim().padStart(3, '0');
      return {
        timbradoId: null,
        timbradoNumber: manualTim,
        pyVoucherNumber: `${est}-${pun}-${String(input.docNum).padStart(7, '0')}`,
      };
    }

    const est = (input.establishmentCode ?? '001').trim().padStart(3, '0');
    const pun = (input.emissionPointCode ?? '001').trim().padStart(3, '0');

    try {
      const alloc = await allocatePyTimbradoInTx(client, ctx, {
        docTypeCode: input.docTypeCode,
        asOfDate: input.asOfDate,
        timbradoId: input.timbradoId ?? null,
        establishmentCode: est,
        emissionPointCode: pun,
        manualVoucherNumber: manualVouch,
      });
      if (alloc) {
        return {
          timbradoId: alloc.timbradoId,
          timbradoNumber: alloc.timbradoNumber,
          pyVoucherNumber: alloc.voucherNumber,
        };
      }
    } catch (err) {
      if (err instanceof PyTimbradoDomainError) {
        const mappedCode =
          err.code === 'TIMBRADO_INACTIVE'
            ? 'SLS_TIMBRADO_INACTIVE'
            : err.code === 'TIMBRADO_EXPIRED'
              ? 'SLS_TIMBRADO_EXPIRED'
              : 'SLS_TIMBRADO_EXHAUSTED';
        throw new Mod05ApiError(422, mappedCode, err.message);
      }
      throw err;
    }

    if (input.requirePyTimbrado) {
      throw new Mod05ApiError(
        422,
        'SLS_TIMBRADO_REQUIRED',
        `Debe configurar un Timbrado DNIT vigente para '${input.docTypeCode}' en Administración o ingresarlo manualmente.`
      );
    }

    return {
      timbradoId: null,
      timbradoNumber: null,
      pyVoucherNumber: manualVouch,
    };
  }

  private computePyVatBreakdown(
    lines: ResolvedLineWork[],
    exch: ErpDecimal,
    decimals: number,
    targetTotalTaxLc: ErpDecimal
  ): {
    gravado10Lc: ErpDecimal;
    iva10Lc: ErpDecimal;
    gravado5Lc: ErpDecimal;
    iva5Lc: ErpDecimal;
    exentoLc: ErpDecimal;
  } {
    let gravado10Lc = ErpDecimal.zero(decimals);
    let iva10Lc = ErpDecimal.zero(decimals);
    let gravado5Lc = ErpDecimal.zero(decimals);
    let iva5Lc = ErpDecimal.zero(decimals);
    let exentoLc = ErpDecimal.zero(decimals);

    for (const l of lines) {
      const netLc = l.lineTotalDoc.mul(exch, 4).round(decimals);
      const taxLc = l.taxAmountDoc.mul(exch, 4).round(decimals);
      const code = l.taxCode.trim().toUpperCase();
      if (code === 'IVA10') {
        gravado10Lc = gravado10Lc.add(netLc);
        iva10Lc = iva10Lc.add(taxLc);
      } else if (code === 'IVA5') {
        gravado5Lc = gravado5Lc.add(netLc);
        iva5Lc = iva5Lc.add(taxLc);
      } else {
        exentoLc = exentoLc.add(netLc);
      }
    }

    const diff = targetTotalTaxLc.sub(iva10Lc.add(iva5Lc));
    if (!diff.isZero()) {
      if (iva10Lc.gte(iva5Lc) && (iva10Lc.gt(0) || diff.gt(0))) {
        iva10Lc = iva10Lc.add(diff);
      } else if (iva5Lc.gt(0)) {
        iva5Lc = iva5Lc.add(diff);
      }
    }

    return { gravado10Lc, iva10Lc, gravado5Lc, iva5Lc, exentoLc };
  }

  private async syncSalesDocToRg90InTx(
    client: PoolClient,
    ctx: Mod02Context,
    params: {
      docEntry: number;
      docNum: number;
      sourceType: 'SALES_INVOICE' | 'SALES_DEBIT_MEMO' | 'SALES_CREDIT_MEMO';
      voucherTypeCode: '109' | '110' | '111';
      bpTaxId: string | null;
      bpName: string;
      timbradoNumber: string | null;
      voucherNumber: string | null;
      issueDate: string;
      saleCondition: 'CONTADO' | 'CREDITO';
      gravado10Lc: ErpDecimal;
      iva10Lc: ErpDecimal;
      gravado5Lc: ErpDecimal;
      iva5Lc: ErpDecimal;
      exentoLc: ErpDecimal;
      totalLc: ErpDecimal;
    }
  ): Promise<void> {
    const tblChk = await client.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'fin_py_rg90_ledger' LIMIT 1`
    );
    if (!tblChk.rows.length) return;

    const cleanDate = params.issueDate.slice(0, 10);
    const periodYear = Number(cleanDate.slice(0, 4));
    const periodMonth = Number(cleanDate.slice(5, 7));
    const timbradoNum = params.timbradoNumber?.trim() || '00000000';
    const punFallback = params.voucherTypeCode === '110' ? '002' : params.voucherTypeCode === '111' ? '003' : '001';
    const voucherNum =
      params.voucherNumber?.trim() || `001-${punFallback}-${String(params.docNum).padStart(7, '0')}`;
    const taxId = params.bpTaxId?.trim() || '44444401-7';
    const idTypeCode = taxId.includes('-') ? '11' : '12';
    const imputaIva = params.iva10Lc.gt(0) || params.iva5Lc.gt(0) || params.gravado10Lc.gt(0) || params.gravado5Lc.gt(0);

    await client.query(
      `INSERT INTO fin_py_rg90_ledger (
         company_id, period_year, period_month, book_type, source_type, source_doc_entry,
         id_type_code, counterparty_tax_id, counterparty_name, voucher_type_code,
         issue_date, timbrado_number, voucher_number,
         gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc,
         sale_condition, imputa_iva, imputa_ire, imputa_irp, status
       ) VALUES (
         $1, $2, $3, 'VENTAS', $4, $5,
         $6, $7, $8, $9,
         $10::DATE, $11, $12,
         $13, $14, $15, $16, $17, $18,
         $19, $20, TRUE, FALSE, 'VALIDATED'
       )
       ON CONFLICT (company_id, book_type, timbrado_number, voucher_number, counterparty_tax_id)
       DO UPDATE SET
         source_doc_entry = EXCLUDED.source_doc_entry,
         gravado_10_lc = EXCLUDED.gravado_10_lc,
         iva_10_lc = EXCLUDED.iva_10_lc,
         gravado_5_lc = EXCLUDED.gravado_5_lc,
         iva_5_lc = EXCLUDED.iva_5_lc,
         exento_lc = EXCLUDED.exento_lc,
         total_lc = EXCLUDED.total_lc,
         status = 'VALIDATED'`,
      [
        ctx.companyId,
        periodYear,
        periodMonth,
        params.sourceType,
        params.docEntry,
        idTypeCode,
        taxId,
        params.bpName.slice(0, 200),
        params.voucherTypeCode,
        cleanDate,
        timbradoNum,
        voucherNum,
        params.gravado10Lc.toFixed(0),
        params.iva10Lc.toFixed(0),
        params.gravado5Lc.toFixed(0),
        params.iva5Lc.toFixed(0),
        params.exentoLc.toFixed(0),
        params.totalLc.toFixed(0),
        params.saleCondition,
        imputaIva,
      ]
    );
  }

  private async resolveBpInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      bpId?: number;
      bpCode?: string;
      postingDate: string;
      allowLead?: boolean;
      convertLeadTaxId?: string;
    }
  ): Promise<{
    bpId: number;
    bpCode: string;
    bpName: string;
    bpType: string;
    taxId: string | null;
    controlAccountCode: string;
    currencyCode: string;
    creditLimitLc: string;
  }> {
    const res = input.bpId
      ? await client.query(
          `SELECT * FROM bp_master WHERE company_id = $1 AND bp_id = $2 FOR UPDATE`,
          [ctx.companyId, input.bpId]
        )
      : await client.query(
          `SELECT * FROM bp_master WHERE company_id = $1 AND bp_code = $2 FOR UPDATE`,
          [ctx.companyId, input.bpCode?.trim() ?? '']
        );
    if (!res.rows.length) {
      throw new Mod05ApiError(404, 'SLS_BP_NOT_FOUND', 'Cliente/Lead no encontrado.');
    }
    let bp = res.rows[0];
    const bpId = Number(bp.bp_id);

    await this.bpService.assertBpActiveForPostingInTx(
      client,
      ctx.companyId,
      bpId,
      input.postingDate
    );

    if (String(bp.bp_type) === 'LEAD' && !input.allowLead) {
      if (input.convertLeadTaxId?.trim()) {
        const arRes = await client.query(
          `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.02.001' LIMIT 1`,
          [ctx.companyId]
        );
        const arAcctId = arRes.rows.length ? Number(arRes.rows[0].account_id) : null;
        const upd = await client.query(
          `UPDATE bp_master SET
             bp_type = 'CUSTOMER',
             tax_id = $3,
             control_account_id = COALESCE(control_account_id, $4),
             control_account_code = COALESCE(control_account_code, '1.1.02.001'),
             updated_at = NOW()
           WHERE company_id = $1 AND bp_id = $2
           RETURNING *`,
          [ctx.companyId, bpId, input.convertLeadTaxId.trim(), arAcctId]
        );
        bp = upd.rows[0];
      } else {
        throw new Mod05ApiError(
          422,
          'SLS_LEAD_REQUIRES_CONVERSION',
          `El socio '${bp.bp_code}' es LEAD y debe convertirse a CUSTOMER antes de emitir Pedidos/Entregas/Facturas.`
        );
      }
    }

    return {
      bpId,
      bpCode: String(bp.bp_code),
      bpName: String(bp.bp_name),
      bpType: String(bp.bp_type),
      taxId: bp.tax_id ? String(bp.tax_id) : null,
      controlAccountCode: bp.control_account_code
        ? String(bp.control_account_code)
        : '1.1.02.001',
      currencyCode: String(bp.currency_code ?? 'ALL').trim(),
      creditLimitLc: String(bp.credit_limit_lc ?? '0'),
    };
  }

  private async hasLineExtraColumnsInTx(
    client: PoolClient,
    tableName:
      | 'sls_delivery_lines'
      | 'sls_return_lines'
      | 'sls_invoice_lines'
      | 'sls_credit_memo_lines'
  ): Promise<boolean> {
    const res = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'uom_factor'
       ) AS exists`,
      [tableName]
    );
    return Boolean(res.rows[0]?.exists);
  }

  private async resolveLinesInTx(
    client: PoolClient,
    ctx: Mod02Context,
    params: {
      bpId: number;
      docObjType: number;
      docType: 'ITEM' | 'SERVICE';
      postingDate: string;
      exchangeRate: ErpDecimal;
      decimals: number;
      blanketAgreementId?: number | null;
      expandBom: boolean;
      priceIncludesTax?: boolean;
      rawLines: SalesLineInput[];
    }
  ): Promise<{
    lines: ResolvedLineWork[];
    subtotalDoc: ErpDecimal;
    taxTotalDoc: ErpDecimal;
    docTotalDoc: ErpDecimal;
    docTotalLc: ErpDecimal;
    grossProfitTotalLc: ErpDecimal;
    appliedAgreementId: number | null;
  }> {
    const out: ResolvedLineWork[] = [];
    let nextLineNum = 0;
    let appliedAgreementId: number | null = params.blanketAgreementId ?? null;

    for (const raw of params.rawLines) {
      let baseItemId: number | null = raw.itemId ?? null;
      let baseItemCode: string | null = raw.itemCode?.trim() ?? null;
      let resolvedBpCatNo: string | null = raw.bpCatalogNo?.trim() ?? null;
      let baseDesc = raw.description?.trim() ?? '';
      let basePrice =
        raw.unitPrice !== undefined ? ErpDecimal.from(String(raw.unitPrice), 6) : null;
      let baseDiscount = ErpDecimal.from(String(raw.discountPct ?? '0'), 4);
      if (baseDiscount.lt(0) || baseDiscount.gt(100)) {
        throw new Mod05ApiError(
          422,
          'SLS_INVALID_DISCOUNT_PCT',
          'El descuento por línea debe estar entre 0% y 100%.'
        );
      }
      let baseTaxCode = raw.taxCode?.trim() || 'IVA10';
      let baseWhse = raw.warehouseCode?.trim() || 'WH-01';
      let resolvedWarehouseId: number | null = raw.warehouseId ?? null;
      let resolvedUomCode = raw.uomCode?.trim() || 'UN';
      let resolvedUomFactor = ErpDecimal.from('1', 6);
      if (raw.uomFactor !== undefined && raw.uomFactor !== null && String(raw.uomFactor).trim() !== '') {
        resolvedUomFactor = ErpDecimal.from(String(raw.uomFactor), 6);
        if (resolvedUomFactor.lte(0)) {
          throw new Mod05ApiError(422, 'SLS_INVALID_UOM_FACTOR', 'El factor de conversión UOM debe ser mayor a 0.');
        }
      }
      const resolvedBatchId: number | null = raw.batchId ?? null;
      const resolvedBatchNumber: string | null = raw.batchNumber?.trim() || null;
      let baseQty =
        raw.quantity !== undefined ? ErpDecimal.from(String(raw.quantity), 6) : null;
      let baseAcctCode = raw.accountCode?.trim() || '4.1.01.001';
      const baseObjType = raw.baseObjType ?? null;
      const baseDocEntry = raw.baseDocEntry ?? null;
      const baseLineNum = raw.baseLineNum ?? null;
      let inheritedTreeType: ResolvedLineWork['treeType'] = 'NONE';

      // 1. Herencia si copia desde documento base (Copy From)
      if (baseObjType && baseDocEntry && baseLineNum !== null) {
        const lineTableMap: Record<number, string> = {
          23: 'sls_quotation_lines',
          17: 'sls_order_lines',
          15: 'sls_delivery_lines',
          234000031: 'sls_return_request_lines',
          16: 'sls_return_lines',
          13: 'sls_invoice_lines',
        };
        const tbl = lineTableMap[baseObjType];
        if (!tbl) {
          throw new Mod05ApiError(422, 'SLS_INVALID_BASE_DOC', `baseObjType ${baseObjType} no soportado.`);
        }
        const blRes = await client.query(
          `SELECT * FROM ${tbl} WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
          [ctx.companyId, baseDocEntry, baseLineNum]
        );
        if (!blRes.rows.length) {
          throw new Mod05ApiError(404, 'SLS_BASE_LINE_NOT_FOUND', `Línea base ${baseObjType}:${baseDocEntry}:${baseLineNum} no encontrada.`);
        }
        const bl = blRes.rows[0];
        if (bl.tree_type) {
          inheritedTreeType = String(bl.tree_type) as ResolvedLineWork['treeType'];
        }
        baseItemId = bl.item_id !== null ? Number(bl.item_id) : null;
        baseItemCode = bl.item_code ? String(bl.item_code) : null;
        resolvedBpCatNo = bl.bp_catalog_no ? String(bl.bp_catalog_no) : resolvedBpCatNo;
        baseDesc = baseDesc || String(bl.description);
        baseWhse = raw.warehouseCode?.trim() || String(bl.warehouse_code ?? 'WH-01');
        basePrice = basePrice ?? ErpDecimal.from(String(bl.unit_price), 6);
        if (raw.discountPct === undefined && bl.discount_pct !== undefined) {
          baseDiscount = ErpDecimal.from(String(bl.discount_pct), 4);
        }
        baseTaxCode = raw.taxCode?.trim() || String(bl.tax_code ?? 'IVA10');
        baseQty =
          baseQty ??
          ErpDecimal.from(
            String(bl.open_reserve_deliv_qty ?? bl.open_quantity ?? bl.quantity),
            6
          );
        if (bl.account_code) baseAcctCode = String(bl.account_code);
      }

      // 2. Resolución por Catálogo de SN (bpCatalogNo -> item)
      if (!baseItemId && !baseItemCode && resolvedBpCatNo) {
        const cat = await this.bpService.resolveCatalogNumberInTx(
          client,
          ctx.companyId,
          params.bpId,
          resolvedBpCatNo
        );
        if (!cat) {
          throw new Mod05ApiError(
            404,
            'SLS_BP_CATALOG_NOT_FOUND',
            `Código catálogo '${resolvedBpCatNo}' no encontrado para el socio.`
          );
        }
        baseItemId = cat.itemId;
        baseItemCode = cat.itemCode;
        baseDesc = baseDesc || cat.description;
      }

      // 3. Cargar ficha del artículo si aplica (sincronizando desde inv_items de Mod 09 si existe)
      let itemUnitCostLc = ErpDecimal.zero(6);
      if (params.docType === 'ITEM' && (baseItemId || baseItemCode)) {
        let itRes = baseItemId
          ? await client.query(
              `SELECT * FROM demo_items WHERE company_id = $1 AND item_id = $2`,
              [ctx.companyId, baseItemId]
            )
          : await client.query(
              `SELECT * FROM demo_items WHERE company_id = $1 AND item_code = $2`,
              [ctx.companyId, baseItemCode]
            );
        const lookupItemCode =
          baseItemCode ??
          (itRes.rows[0]?.item_code ? String(itRes.rows[0].item_code) : null);
        if (lookupItemCode) {
          const tblChk = await client.query(
            `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'inv_items' LIMIT 1`
          );
          if (tblChk.rows.length) {
            const invRes = await client.query(
              `SELECT i.item_id, i.item_code, i.item_name, i.default_tax_code, i.uom_group_id,
                      i.standard_cost_lc, COALESCE(u.uom_code, 'UN') AS uom_code
               FROM inv_items i
               LEFT JOIN inv_uoms u ON u.uom_id = i.inv_uom_id
               WHERE i.company_id = $1 AND i.item_code = $2 LIMIT 1`,
              [ctx.companyId, lookupItemCode]
            );
            if (invRes.rows.length) {
              const invRow = invRes.rows[0];
              const invItemId = Number(invRow.item_id);
              if (resolvedWarehouseId && !raw.warehouseCode) {
                const wById = await client.query(
                  `SELECT warehouse_code FROM inv_warehouses WHERE company_id = $1 AND warehouse_id = $2 LIMIT 1`,
                  [ctx.companyId, resolvedWarehouseId]
                );
                if (wById.rows.length) {
                  baseWhse = String(wById.rows[0].warehouse_code);
                }
              } else if (!resolvedWarehouseId && raw.warehouseCode) {
                const wByCode = await client.query(
                  `SELECT warehouse_id FROM inv_warehouses WHERE company_id = $1 AND warehouse_code = $2 LIMIT 1`,
                  [ctx.companyId, raw.warehouseCode.trim()]
                );
                if (wByCode.rows.length) {
                  resolvedWarehouseId = Number(wByCode.rows[0].warehouse_id);
                }
              }
              const wsAgg = await client.query(
                `SELECT COALESCE(SUM(in_stock_qty), 0) AS total_stock,
                        COALESCE(MAX(NULLIF(avg_unit_cost_lc, 0)), 0) AS avg_cost,
                        COUNT(*)::INT AS row_count
                 FROM inv_item_warehouse_stock
                 WHERE company_id = $1 AND item_id = $2`,
                [ctx.companyId, invItemId]
              );
              const invTotalStock = ErpDecimal.from(String(wsAgg.rows[0]?.total_stock ?? '0'), 6);
              const invHasWsRows = Number(wsAgg.rows[0]?.row_count ?? 0) > 0;
              const invAvgCost = ErpDecimal.from(String(wsAgg.rows[0]?.avg_cost ?? '0'), 6);
              const invStdCost = ErpDecimal.from(String(invRow.standard_cost_lc ?? '0'), 6);
              const realCost = invAvgCost.gt(0) ? invAvgCost : invStdCost;

              const dTax = String(invRow.default_tax_code ?? 'IVA10').trim().toUpperCase();
              const taxRate = dTax === 'IVA5' ? 5 : dTax === 'EXENTA' ? 0 : 10;
              itRes = await client.query(
                `INSERT INTO demo_items (
                   company_id, item_code, name, unit_measure, tax_rate_pct, tax_code, qty_on_hand, avg_cost_pyg
                 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 ON CONFLICT (company_id, item_code) DO UPDATE SET
                   name = EXCLUDED.name,
                   qty_on_hand = CASE WHEN $9::BOOLEAN THEN EXCLUDED.qty_on_hand ELSE demo_items.qty_on_hand END,
                   avg_cost_pyg = CASE WHEN EXCLUDED.avg_cost_pyg > 0 THEN EXCLUDED.avg_cost_pyg ELSE demo_items.avg_cost_pyg END
                 RETURNING *`,
                [
                  ctx.companyId,
                  String(invRow.item_code),
                  String(invRow.item_name),
                  String(invRow.uom_code).slice(0, 20),
                  taxRate,
                  dTax || 'IVA10',
                  invTotalStock.toFixed(6),
                  realCost.toFixed(4),
                  invHasWsRows,
                ]
              );

              if (!raw.uomCode) {
                resolvedUomCode = String(invRow.uom_code || 'UN');
              }
              if (
                (raw.uomFactor === undefined || raw.uomFactor === null || String(raw.uomFactor).trim() === '') &&
                (raw.uomId || raw.uomCode) &&
                invRow.uom_group_id
              ) {
                const uomLookup = await client.query(
                  `SELECT ugl.alt_uom_id, u_alt.uom_code AS alt_uom_code,
                          ugl.alt_qty, ugl.base_qty
                   FROM inv_uom_group_lines ugl
                   JOIN inv_uoms u_alt ON u_alt.uom_id = ugl.alt_uom_id
                   WHERE ugl.company_id = $1 AND ugl.uom_group_id = $2`,
                  [ctx.companyId, Number(invRow.uom_group_id)]
                );
                for (const ur of uomLookup.rows) {
                  const matchesAlt =
                    (raw.uomId && ur.alt_uom_id && Number(ur.alt_uom_id) === Number(raw.uomId)) ||
                    (raw.uomCode && ur.alt_uom_code && String(ur.alt_uom_code).toUpperCase() === raw.uomCode.trim().toUpperCase());
                  if (matchesAlt && ur.alt_qty && ur.base_qty) {
                    const altQ = ErpDecimal.from(String(ur.alt_qty), 6);
                    const baseQ = ErpDecimal.from(String(ur.base_qty), 6);
                    if (altQ.gt(0) && baseQ.gt(0)) {
                      resolvedUomFactor = baseQ.div(altQ, 6);
                      break;
                    }
                  }
                }
              }
            }
          }
        }
        if (!itRes.rows.length) {
          throw new Mod05ApiError(
            404,
            'SLS_ITEM_NOT_FOUND',
            `Artículo '${baseItemCode ?? baseItemId}' no encontrado.`
          );
        }
        const it = itRes.rows[0];
        baseItemId = Number(it.item_id);
        baseItemCode = String(it.item_code);
        baseDesc = baseDesc || String(it.name);
        baseAcctCode = raw.accountCode?.trim() || String(it.revenue_account_code ?? '4.1.01.001');
        baseTaxCode = raw.taxCode?.trim() || String(it.tax_code ?? 'IVA10');
        if (!basePrice) {
          basePrice = ErpDecimal.from(String(it.unit_price_pyg ?? '0'), 6);
        }
        itemUnitCostLc = ErpDecimal.from(String(it.avg_cost_pyg ?? '0'), 6);
      }

      const qty = baseQty ?? ErpDecimal.from('1', 6);
      let unitPrice = basePrice ?? ErpDecimal.zero(6);
      baseDesc = baseDesc || 'Servicio / Concepto Comercial';

      const whRes = await client.query(
        `SELECT is_drop_ship FROM sls_warehouses WHERE company_id = $1 AND warehouse_code = $2 LIMIT 1`,
        [ctx.companyId, baseWhse]
      );
      const isDropShip = whRes.rows.length ? Boolean(whRes.rows[0].is_drop_ship) : false;

      // 4. Explosión de Sales BOM si expandBom = TRUE y no viene copiada ya explotada
      const bomRes =
        params.expandBom && baseItemCode && inheritedTreeType === 'NONE'
          ? await client.query(
              `SELECT * FROM sls_bom_definitions
               WHERE company_id = $1 AND parent_item_code = $2 AND is_active = TRUE LIMIT 1`,
              [ctx.companyId, baseItemCode]
            )
          : { rows: [] as Record<string, unknown>[] };

      const taxPct =
        baseTaxCode === 'IVA10'
          ? ErpDecimal.from('10', 4)
          : baseTaxCode === 'IVA5'
            ? ErpDecimal.from('5', 4)
            : ErpDecimal.zero(4);

      if (bomRes.rows.length > 0 && String(bomRes.rows[0].bom_type) === 'SALES_BOM') {
        const bomId = Number(bomRes.rows[0].bom_id);
        const compRes = await client.query(
          `SELECT c.*, it.avg_cost_pyg
           FROM sls_bom_components c
           LEFT JOIN demo_items it ON it.item_id = c.component_item_id
           WHERE c.company_id = $1 AND c.bom_id = $2 ORDER BY c.line_num ASC`,
          [ctx.companyId, bomId]
        );
        nextLineNum += 1;
        const { netDoc, taxDoc } = computeSalesLineAmounts({
          quantity: qty,
          unitPrice,
          discountPct: baseDiscount,
          taxRatePct: taxPct,
          decimals: params.decimals,
          priceIncludesTax: Boolean(params.priceIncludesTax),
        });

        let sumChildCostLc = ErpDecimal.zero(4);
        const childRows: ResolvedLineWork[] = [];
        for (const comp of compRes.rows) {
          nextLineNum += 1;
          const compQty = qty.mul(ErpDecimal.from(String(comp.quantity), 6), 6);
          const compUnitCost = ErpDecimal.from(String(comp.avg_cost_pyg ?? '0'), 6);
          const compCostTotal = compQty.mul(compUnitCost, 4).round(params.decimals);
          sumChildCostLc = sumChildCostLc.add(compCostTotal);
          childRows.push({
            lineNum: nextLineNum,
            treeType: 'SALES_BOM_CHILD',
            itemId: Number(comp.component_item_id),
            itemCode: String(comp.component_item_code),
            bpCatalogNo: null,
            description: String(comp.component_description),
            warehouseCode: String(comp.warehouse_code ?? baseWhse),
            isDropShip: false,
            accountCode: baseAcctCode,
            quantity: compQty,
            unitPrice: ErpDecimal.zero(6),
            discountPct: ErpDecimal.zero(4),
            taxCode: 'EXENTO',
            taxRatePct: ErpDecimal.zero(4),
            lineTotalDoc: ErpDecimal.zero(4),
            taxAmountDoc: ErpDecimal.zero(4),
            unitCostLc: compUnitCost,
            cogsTotalLc: compCostTotal,
            grossProfitLc: ErpDecimal.zero(4),
            withoutQtyPosting: Boolean(raw.withoutQtyPosting),
            returnReasonText: raw.returnReasonText ?? null,
            returnAction: raw.returnAction ?? 'RETURN',
            baseObjType,
            baseDocEntry,
            baseLineNum,
            procurePoVendorId: null,
            movesInventory: true,
          });
        }

        const parentNetLc = netDoc.mul(params.exchangeRate, 4).round(params.decimals);
        const parentGpLc = parentNetLc.sub(sumChildCostLc);
        // Re-asignar lineNum consecutivo asegurando padre inmediatamente antes que hijos
        const parentLineNum = nextLineNum - childRows.length;
        out.push({
          lineNum: parentLineNum,
          treeType: 'SALES_BOM_PARENT',
          itemId: baseItemId,
          itemCode: baseItemCode,
          bpCatalogNo: resolvedBpCatNo,
          description: baseDesc,
          warehouseCode: baseWhse,
          isDropShip,
          accountCode: baseAcctCode,
          quantity: qty,
          unitPrice,
          discountPct: baseDiscount,
          taxCode: baseTaxCode,
          taxRatePct: taxPct,
          lineTotalDoc: netDoc,
          taxAmountDoc: taxDoc,
          unitCostLc: ErpDecimal.zero(6),
          cogsTotalLc: ErpDecimal.zero(4),
          grossProfitLc: parentGpLc,
          withoutQtyPosting: Boolean(raw.withoutQtyPosting),
          returnReasonText: raw.returnReasonText ?? null,
          returnAction: raw.returnAction ?? 'RETURN',
          baseObjType,
          baseDocEntry,
          baseLineNum,
          procurePoVendorId: raw.procurePoVendorId ?? null,
          movesInventory: false, // Solo los componentes mueven inventario
        });
        // Ordenar lineNum de hijos consecutivamente tras el padre
        for (let ci = 0; ci < childRows.length; ci++) {
          childRows[ci].lineNum = parentLineNum + 1 + ci;
          out.push(childRows[ci]);
        }
        continue;
      }

      nextLineNum += 1;

      // 5. Nivel 1 Motor de Precios: Acuerdo Global (para documentos con documento destino >= Pedido)
      if ([17, 15, 13, 14, 16].includes(params.docObjType) && baseItemId) {
        const provisionalDoc = qty.mul(unitPrice, 4).round(params.decimals);
        const agr = await this.bpService.applyBlanketAgreementLineInTx(
          client,
          ctx.companyId,
          {
            agreementId: params.blanketAgreementId ?? null,
            bpId: params.bpId,
            scope: 'SALES',
            itemId: baseItemId,
            postingDate: params.postingDate,
            docObjType: params.docObjType,
            docEntry: 0, // Actualizado tras insertar cabecera
            docLineNum: nextLineNum,
            baseObjType,
            baseDocEntry,
            quantity: qty.toFixed(6),
            lineTotalDoc: provisionalDoc.toFixed(params.decimals),
          }
        );
        if (agr) {
          appliedAgreementId = agr.agreementId;
          if (agr.unitPriceOverride !== null && raw.unitPrice === undefined) {
            unitPrice = ErpDecimal.from(agr.unitPriceOverride, 6);
          }
          if (agr.discountPctOverride !== null && raw.discountPct === undefined) {
            baseDiscount = ErpDecimal.from(agr.discountPctOverride, 4);
          }
        }
      }

      const { netDoc, taxDoc } = computeSalesLineAmounts({
        quantity: qty,
        unitPrice,
        discountPct: baseDiscount,
        taxRatePct: taxPct,
        decimals: params.decimals,
        priceIncludesTax: Boolean(params.priceIncludesTax),
      });
      const netLc = netDoc.mul(params.exchangeRate, 4).round(params.decimals);
      const baseStockQty = qty.mul(resolvedUomFactor, 6);
      const costTotalLc =
        params.docType === 'ITEM' && !isDropShip
          ? baseStockQty.mul(itemUnitCostLc, 4).round(params.decimals)
          : ErpDecimal.zero(4);

      const isBomParent = inheritedTreeType === 'SALES_BOM_PARENT';
      out.push({
        lineNum: nextLineNum,
        treeType: inheritedTreeType,
        itemId: baseItemId,
        itemCode: baseItemCode,
        bpCatalogNo: resolvedBpCatNo,
        description: baseDesc,
        warehouseId: resolvedWarehouseId,
        warehouseCode: baseWhse,
        uomCode: resolvedUomCode,
        uomFactor: resolvedUomFactor,
        batchId: resolvedBatchId,
        batchNumber: resolvedBatchNumber,
        isDropShip,
        accountCode: baseAcctCode,
        quantity: qty,
        unitPrice,
        discountPct: baseDiscount,
        taxCode: baseTaxCode,
        taxRatePct: taxPct,
        lineTotalDoc: netDoc,
        taxAmountDoc: taxDoc,
        unitCostLc: isBomParent ? ErpDecimal.zero(6) : itemUnitCostLc,
        cogsTotalLc: isBomParent ? ErpDecimal.zero(4) : costTotalLc,
        grossProfitLc: isBomParent ? netLc : netLc.sub(costTotalLc),
        withoutQtyPosting: Boolean(raw.withoutQtyPosting),
        returnReasonText: raw.returnReasonText ?? null,
        returnAction: raw.returnAction ?? 'RETURN',
        baseObjType,
        baseDocEntry,
        baseLineNum,
        procurePoVendorId: raw.procurePoVendorId ?? null,
        movesInventory:
          !isBomParent &&
          params.docType === 'ITEM' &&
          !isDropShip &&
          Boolean(baseItemId),
      });
    }

    let subtotalDoc = ErpDecimal.zero(4);
    let taxTotalDoc = ErpDecimal.zero(4);
    let grossProfitTotalLc = ErpDecimal.zero(4);
    for (const l of out) {
      subtotalDoc = subtotalDoc.add(l.lineTotalDoc);
      taxTotalDoc = taxTotalDoc.add(l.taxAmountDoc);
      grossProfitTotalLc = grossProfitTotalLc.add(l.grossProfitLc);
    }
    const docTotalDoc = subtotalDoc.add(taxTotalDoc);
    const docTotalLc = docTotalDoc.mul(params.exchangeRate, 4).round(params.decimals);

    return {
      lines: out,
      subtotalDoc,
      taxTotalDoc,
      docTotalDoc,
      docTotalLc,
      grossProfitTotalLc,
      appliedAgreementId,
    };
  }

  private async closeOrReduceBaseLinesInTx(
    client: PoolClient,
    companyId: number,
    lines: ResolvedLineWork[],
    targetObjType: number,
    targetDocEntry: number,
    targetDocNum: number
  ): Promise<void> {
    const lineTblMap: Record<number, { hdr: string; line: string }> = {
      23: { hdr: 'sls_quotations', line: 'sls_quotation_lines' },
      17: { hdr: 'sls_orders', line: 'sls_order_lines' },
      15: { hdr: 'sls_deliveries', line: 'sls_delivery_lines' },
      234000031: { hdr: 'sls_return_requests', line: 'sls_return_request_lines' },
      16: { hdr: 'sls_returns', line: 'sls_return_lines' },
      13: { hdr: 'sls_invoices', line: 'sls_invoice_lines' },
    };

    const touchedBases = new Set<string>();

    for (const l of lines) {
      if (!l.baseObjType || !l.baseDocEntry || l.baseLineNum === null) continue;
      const info = lineTblMap[l.baseObjType];
      if (!info) continue;

      if (l.baseObjType === 13 && targetObjType === 15) {
        // Entrega desde Factura de Reserva (13R): decrementa open_reserve_deliv_qty
        const chk = await client.query(
          `SELECT open_reserve_deliv_qty FROM sls_invoice_lines
           WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3 FOR UPDATE`,
          [companyId, l.baseDocEntry, l.baseLineNum]
        );
        const avail = chk.rows.length
          ? ErpDecimal.from(String(chk.rows[0].open_reserve_deliv_qty), 6)
          : ErpDecimal.zero(6);
        if (l.quantity.gt(avail)) {
          throw new Mod05ApiError(
            422,
            'SLS_RESERVE_DELIVERY_EXCEEDS_OPEN',
            `Cantidad a entregar (${l.quantity.toFixed(2)}) excede saldo pendiente de reserva (${avail.toFixed(2)}).`
          );
        }
        await client.query(
          `UPDATE sls_invoice_lines SET
             delivered_reserve_qty = delivered_reserve_qty + $4::NUMERIC,
             open_reserve_deliv_qty = GREATEST(0::NUMERIC, open_reserve_deliv_qty - $4::NUMERIC)
           WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
          [companyId, l.baseDocEntry, l.baseLineNum, l.quantity.toFixed(6)]
        );
      } else if (l.baseObjType !== 13 || targetObjType !== 14) {
        await client.query(
          `UPDATE ${info.line} SET
             open_quantity = GREATEST(0::NUMERIC, open_quantity - $4::NUMERIC),
             line_status = CASE WHEN GREATEST(0::NUMERIC, open_quantity - $4::NUMERIC) = 0 THEN 'CLOSED' ELSE 'OPEN' END
           WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
          [companyId, l.baseDocEntry, l.baseLineNum, l.quantity.toFixed(6)]
        );
      }
      touchedBases.add(`${l.baseObjType}:${l.baseDocEntry}`);
    }

    for (const pair of Array.from(touchedBases)) {
      const [bObjStr, bEntryStr] = pair.split(':');
      const bObj = Number(bObjStr);
      const bEntry = Number(bEntryStr);
      const info = lineTblMap[bObj];
      if (!info) continue;

      const baseNumRes = await client.query(
        `SELECT doc_num FROM ${info.hdr} WHERE company_id = $1 AND doc_entry = $2`,
        [companyId, bEntry]
      );
      const baseDocNum = baseNumRes.rows.length ? Number(baseNumRes.rows[0].doc_num) : 0;

      if (!(bObj === 13 && targetObjType === 15) && !(bObj === 13 && targetObjType === 14)) {
        const openChk = await client.query(
          `SELECT COUNT(*)::INT AS cnt FROM ${info.line}
           WHERE company_id = $1 AND doc_entry = $2 AND open_quantity > 0`,
          [companyId, bEntry]
        );
        if (Number(openChk.rows[0]?.cnt ?? 0) === 0) {
          await client.query(
            `UPDATE ${info.hdr} SET doc_status = 'CLOSED' WHERE company_id = $1 AND doc_entry = $2`,
            [companyId, bEntry]
          );
        }
      }

      await client.query(
        `INSERT INTO sls_document_relations (
           company_id, base_obj_type, base_doc_entry, base_doc_num,
           target_obj_type, target_doc_entry, target_doc_num, relation_type
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'COPIED_TO')
         ON CONFLICT DO NOTHING`,
        [companyId, bObj, bEntry, baseDocNum, targetObjType, targetDocEntry, targetDocNum]
      );
    }
  }

  private async adjustItemStockInTx(
    client: PoolClient,
    params: {
      companyId: number;
      objType: number;
      docEntry: number;
      docNum: number;
      lineNum: number;
      itemId: number;
      itemCode: string;
      warehouseId?: number | null;
      warehouseCode: string;
      batchId?: number | null;
      batchNumber?: string | null;
      uomCode?: string | null;
      userId?: number;
      isPosSale?: boolean;
      deltaOnHand: string; // negativo para salida, positivo para entrada
      deltaCommitted: string;
      postingDate: string;
      jeId: number | null;
      overrideUnitCostLc?: string;
    }
  ): Promise<{ unitCostLc: ErpDecimal; totalCostLc: ErpDecimal }> {
    const itRes = await client.query(
      `SELECT item_id, qty_on_hand, avg_cost_pyg
       FROM demo_items WHERE company_id = $1 AND item_id = $2 FOR UPDATE`,
      [params.companyId, params.itemId]
    );
    if (!itRes.rows.length) {
      throw new Mod05ApiError(404, 'SLS_ITEM_NOT_FOUND', `Artículo ${params.itemCode} no encontrado.`);
    }
    const curQty = ErpDecimal.from(String(itRes.rows[0].qty_on_hand), 6);
    const unitCost = ErpDecimal.from(
      params.overrideUnitCostLc ?? String(itRes.rows[0].avg_cost_pyg ?? '0'),
      6
    );
    const dOnHand = ErpDecimal.from(params.deltaOnHand, 6);
    const dComm = ErpDecimal.from(params.deltaCommitted, 6);
    const nextQty = curQty.add(dOnHand);
    if (nextQty.lt(0)) {
      throw new Mod05ApiError(
        422,
        'SLS_NEGATIVE_INVENTORY_BLOCKED',
        `Stock insuficiente para '${params.itemCode}': disponible ${curQty.toFixed(2)}, requerido ${dOnHand.abs().toFixed(2)}.`
      );
    }

    await client.query(
      `UPDATE demo_items SET
         qty_on_hand = GREATEST(0::NUMERIC, qty_on_hand + $3::NUMERIC),
         qty_committed = GREATEST(0::NUMERIC, qty_committed + $4::NUMERIC)
       WHERE company_id = $1 AND item_id = $2`,
      [params.companyId, params.itemId, dOnHand.toFixed(6), dComm.toFixed(6)]
    );

    const qtyMag = dOnHand.abs();
    const transVal = qtyMag.mul(unitCost, 4);
    const valAfter = nextQty.mul(unitCost, 4);

    // Sincronizar salida real en Mod09 (inv_item_warehouse_stock, inv_batch_stock e inv_stock_moves)
    if (dOnHand.lt(0)) {
      const tblChk = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'inv_items' LIMIT 1`
      );
      if (tblChk.rows.length) {
        const invItRes = await client.query(
          `SELECT item_id, tracking_method, inv_uom_id FROM inv_items
           WHERE company_id = $1 AND item_code = $2 FOR UPDATE`,
          [params.companyId, params.itemCode]
        );
        if (invItRes.rows.length) {
          const invItemId = Number(invItRes.rows[0].item_id);
          const trackingMethod = String(invItRes.rows[0].tracking_method ?? 'NONE');
          let invWhId: number | null = params.warehouseId ?? null;
          if (!invWhId && params.warehouseCode) {
            const wRes = await client.query(
              `SELECT warehouse_id FROM inv_warehouses WHERE company_id = $1 AND warehouse_code = $2 LIMIT 1`,
              [params.companyId, params.warehouseCode]
            );
            if (wRes.rows.length) invWhId = Number(wRes.rows[0].warehouse_id);
          }
          if (!invWhId) {
            const wStockRes = await client.query(
              `SELECT warehouse_id FROM inv_item_warehouse_stock
               WHERE company_id = $1 AND item_id = $2 AND in_stock_qty > 0
               ORDER BY in_stock_qty DESC, warehouse_id ASC LIMIT 1`,
              [params.companyId, invItemId]
            );
            if (wStockRes.rows.length) {
              invWhId = Number(wStockRes.rows[0].warehouse_id);
            } else {
              const wFirst = await client.query(
                `SELECT warehouse_id FROM inv_warehouses WHERE company_id = $1 AND is_active = TRUE ORDER BY warehouse_id ASC LIMIT 1`,
                [params.companyId]
              );
              if (wFirst.rows.length) invWhId = Number(wFirst.rows[0].warehouse_id);
            }
          }

          const consumedBatches: Array<{ batchNumber: string; qty: ErpDecimal }> = [];
          if (invWhId) {
            const wsRowRes = await client.query(
              `SELECT in_stock_qty, avg_unit_cost_lc FROM inv_item_warehouse_stock
               WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3 FOR UPDATE`,
              [params.companyId, invItemId, invWhId]
            );
            if (wsRowRes.rows.length) {
              const whStockAvail = ErpDecimal.from(String(wsRowRes.rows[0].in_stock_qty ?? '0'), 6);
              if (whStockAvail.lt(qtyMag)) {
                throw new Mod05ApiError(
                  422,
                  'SLS_NEGATIVE_INVENTORY_BLOCKED',
                  `Stock insuficiente en el almacén '${params.warehouseCode}' para '${params.itemCode}': disponible ${whStockAvail.toFixed(2)}, requerido ${qtyMag.toFixed(2)}.`
                );
              }
            }

            if (trackingMethod === 'BATCH') {
              let remainingToDeduct = qtyMag;
              if (params.batchId || params.batchNumber) {
                const bRes = await client.query(
                  `SELECT batch_id, batch_number, unit_cost_lc FROM inv_batches
                   WHERE company_id = $1 AND item_id = $2
                     AND (($3::BIGINT IS NOT NULL AND batch_id = $3::BIGINT) OR ($4::TEXT IS NOT NULL AND batch_number = $4::TEXT))
                   ORDER BY batch_id ASC LIMIT 1`,
                  [params.companyId, invItemId, params.batchId ?? null, params.batchNumber ?? null]
                );
                if (!bRes.rows.length) {
                  throw new Mod05ApiError(
                    422,
                    'SLS_BATCH_NOT_FOUND',
                    `El lote '${params.batchNumber ?? params.batchId}' no existe para '${params.itemCode}'.`
                  );
                }
                const targetBatchId = Number(bRes.rows[0].batch_id);
                const targetBatchNum = String(bRes.rows[0].batch_number);
                const targetBatchCost = ErpDecimal.from(String(bRes.rows[0].unit_cost_lc ?? '0'), 6);
                const bsRes = await client.query(
                  `SELECT bin_id, on_hand_qty FROM inv_batch_stock
                   WHERE company_id = $1 AND batch_id = $2 AND item_id = $3 AND warehouse_id = $4 AND on_hand_qty > 0
                   ORDER BY bin_id ASC FOR UPDATE`,
                  [params.companyId, targetBatchId, invItemId, invWhId]
                );
                let availBatch = ErpDecimal.zero(6);
                for (const r of bsRes.rows) {
                  availBatch = availBatch.add(ErpDecimal.from(String(r.on_hand_qty), 6));
                }
                if (availBatch.lt(qtyMag)) {
                  throw new Mod05ApiError(
                    422,
                    'SLS_BATCH_INSUFFICIENT_STOCK',
                    `Stock insuficiente en el lote '${targetBatchNum}' para '${params.itemCode}': disponible ${availBatch.toFixed(2)}, requerido ${qtyMag.toFixed(2)}.`
                  );
                }
                for (const r of bsRes.rows) {
                  if (remainingToDeduct.lte(0)) break;
                  const rowAvail = ErpDecimal.from(String(r.on_hand_qty), 6);
                  const take = remainingToDeduct.gt(rowAvail) ? rowAvail : remainingToDeduct;
                  await client.query(
                    `UPDATE inv_batch_stock SET on_hand_qty = on_hand_qty - $5::NUMERIC
                     WHERE company_id = $1 AND batch_id = $2 AND item_id = $3 AND warehouse_id = $4 AND bin_id = $6`,
                    [params.companyId, targetBatchId, invItemId, invWhId, take.toFixed(6), Number(r.bin_id)]
                  );
                  remainingToDeduct = remainingToDeduct.sub(take);
                }
                await client.query(
                  `UPDATE inv_batches SET open_value_lc = GREATEST(0::NUMERIC, open_value_lc - $3::NUMERIC)
                   WHERE company_id = $1 AND batch_id = $2`,
                  [params.companyId, targetBatchId, qtyMag.mul(targetBatchCost, 4).toFixed(4)]
                );
                consumedBatches.push({ batchNumber: targetBatchNum, qty: qtyMag });
              } else {
                const fefoRes = await client.query(
                  `SELECT bs.batch_id, bs.bin_id, bs.on_hand_qty, b.batch_number, b.unit_cost_lc
                   FROM inv_batch_stock bs
                   JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
                   WHERE bs.company_id = $1 AND bs.item_id = $2 AND bs.warehouse_id = $3
                     AND bs.on_hand_qty > 0 AND b.status = 'RELEASED'
                   ORDER BY b.expiration_date ASC NULLS LAST, b.admission_date ASC, b.batch_id ASC, bs.bin_id ASC
                   FOR UPDATE OF bs`,
                  [params.companyId, invItemId, invWhId]
                );
                for (const r of fefoRes.rows) {
                  if (remainingToDeduct.lte(0)) break;
                  const rowAvail = ErpDecimal.from(String(r.on_hand_qty), 6);
                  const take = remainingToDeduct.gt(rowAvail) ? rowAvail : remainingToDeduct;
                  const bId = Number(r.batch_id);
                  const bNum = String(r.batch_number);
                  const bCost = ErpDecimal.from(String(r.unit_cost_lc ?? '0'), 6);
                  await client.query(
                    `UPDATE inv_batch_stock SET on_hand_qty = on_hand_qty - $5::NUMERIC
                     WHERE company_id = $1 AND batch_id = $2 AND item_id = $3 AND warehouse_id = $4 AND bin_id = $6`,
                    [params.companyId, bId, invItemId, invWhId, take.toFixed(6), Number(r.bin_id)]
                  );
                  await client.query(
                    `UPDATE inv_batches SET open_value_lc = GREATEST(0::NUMERIC, open_value_lc - $3::NUMERIC)
                     WHERE company_id = $1 AND batch_id = $2`,
                    [params.companyId, bId, take.mul(bCost, 4).toFixed(4)]
                  );
                  consumedBatches.push({ batchNumber: bNum, qty: take });
                  remainingToDeduct = remainingToDeduct.sub(take);
                }
                if (remainingToDeduct.gt(0)) {
                  throw new Mod05ApiError(
                    422,
                    'SLS_BATCH_INSUFFICIENT_STOCK',
                    `Stock insuficiente en lotes liberados para '${params.itemCode}' en almacén '${params.warehouseCode}'. Faltan ${remainingToDeduct.toFixed(2)}.`
                  );
                }
              }
            }

            if (wsRowRes.rows.length) {
              await client.query(
                `UPDATE inv_item_warehouse_stock SET
                   in_stock_qty = GREATEST(0::NUMERIC, in_stock_qty - $4::NUMERIC),
                   stock_value_lc = GREATEST(0::NUMERIC, (in_stock_qty - $4::NUMERIC) * avg_unit_cost_lc)
                 WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
                [params.companyId, invItemId, invWhId, qtyMag.toFixed(6)]
              );
            }

            await recordMod09AuditAndFifoInTx(client, {
              companyId: params.companyId,
              itemId: invItemId,
              itemCode: params.itemCode,
              warehouseId: invWhId,
              warehouseCode: params.warehouseCode,
              deltaQty: dOnHand.toFixed(6),
              unitCostLc: unitCost.toFixed(6),
              postingDate: params.postingDate,
              objType: params.objType,
              docEntry: params.docEntry,
              docNum: params.docNum,
              lineNum: params.lineNum,
              jeId: params.jeId,
            });

            const locTblChk = await client.query(
              `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'inv_stock_moves' LIMIT 1`
            );
            if (locTblChk.rows.length) {
              const srcLocRes = await client.query(
                `SELECT location_id FROM inv_locations
                 WHERE company_id = $1 AND usage_type = 'INTERNAL'
                 ORDER BY CASE WHEN warehouse_id = $2 THEN 0 ELSE 1 END, location_id ASC LIMIT 1`,
                [params.companyId, invWhId]
              );
              const dstLocRes = await client.query(
                `SELECT location_id FROM inv_locations
                 WHERE company_id = $1 AND usage_type = 'CUSTOMER'
                 ORDER BY location_id ASC LIMIT 1`,
                [params.companyId]
              );
              if (srcLocRes.rows.length && dstLocRes.rows.length) {
                const srcLocId = Number(srcLocRes.rows[0].location_id);
                const dstLocId = Number(dstLocRes.rows[0].location_id);
                const moveUomId = invItRes.rows[0].inv_uom_id ? Number(invItRes.rows[0].inv_uom_id) : null;
                const moveEntries = consumedBatches.length
                  ? consumedBatches
                  : [{ batchNumber: params.batchNumber ?? null, qty: qtyMag }];
                const moveMeta =
                  params.objType === 15
                    ? { reasonCode: 'SLS_DELIVERY', docRef: `ENT-${params.docNum}`, remarks: 'Entrega de venta' }
                    : params.objType === 16
                      ? { reasonCode: 'SLS_RETURN_CANCEL', docRef: `DEV-${params.docNum}`, remarks: 'Anulación devolución' }
                      : params.objType === 14
                        ? { reasonCode: 'SLS_CM_CANCEL', docRef: `NC-${params.docNum}`, remarks: 'Anulación nota de crédito' }
                        : {
                            reasonCode: params.isPosSale ? 'POS_SALE' : 'SLS_INVOICE',
                            docRef: `FAC-${params.docNum}`,
                            remarks: params.isPosSale
                              ? params.uomCode
                                ? `Venta PDV (${params.uomCode})`
                                : 'Venta PDV'
                              : `Factura venta #${params.docNum}`,
                          };
                for (const mv of moveEntries) {
                  const mvVal = mv.qty.mul(unitCost, 4);
                  await client.query(
                    `INSERT INTO inv_stock_moves (
                       company_id, posting_date, move_type, reason_code, obj_type, doc_entry, doc_num,
                       doc_ref, line_num, item_id, item_code, source_location_id, dest_location_id,
                       quantity, uom_id, unit_cost_lc, total_value_lc, batch_number, journal_entry_id,
                       remarks, created_by
                     ) VALUES (
                       $1, $2::DATE, 'DELIVERY', $3, $4, $5, $6,
                       $7, $8, $9, $10, $11, $12,
                       $13, $14, $15, $16, $17, $18,
                       $19, $20
                     )`,
                    [
                      params.companyId,
                      params.postingDate,
                      moveMeta.reasonCode,
                      params.objType,
                      params.docEntry,
                      params.docNum,
                      moveMeta.docRef,
                      params.lineNum,
                      invItemId,
                      params.itemCode,
                      srcLocId,
                      dstLocId,
                      mv.qty.toFixed(6),
                      moveUomId,
                      unitCost.toFixed(6),
                      mvVal.toFixed(4),
                      mv.batchNumber,
                      params.jeId,
                      moveMeta.remarks,
                      params.userId ?? 0,
                    ]
                  );
                }
              }
            }
          }
        }
      }
    } else if (dOnHand.gt(0)) {
      await mirrorStockDeltaToMod09InTx(client, {
        companyId: params.companyId,
        itemCode: params.itemCode,
        warehouseCode: params.warehouseCode ?? null,
        deltaQty: dOnHand.toFixed(6),
        unitCostLc: unitCost.toFixed(6),
        postingDate: params.postingDate,
        moveType: 'RECEIPT',
        reasonCode:
          params.objType === 14
            ? 'SLS_CREDIT_MEMO_RETURN'
            : params.objType === 16
              ? 'SLS_GOODS_RETURN'
              : 'SLS_CANCELLATION_RETURN',
        objType: params.objType,
        docEntry: params.docEntry,
        docNum: params.docNum,
        lineNum: params.lineNum,
        batchNumber: params.batchNumber ?? null,
        userId: params.userId ?? 0,
        jeId: params.jeId ?? null,
        remarks:
          params.objType === 14
            ? `Reingreso Nota de Crédito #${params.docNum}`
            : `Devolución / Reversión Venta #${params.docNum}`,
      });
    }

    if (!dOnHand.isZero()) {
      await client.query(
        `INSERT INTO sls_inventory_audit_log (
           company_id, obj_type, doc_entry, doc_num, line_num,
           item_id, item_code, warehouse_code, in_qty, out_qty,
           unit_cost_lc, trans_value_lc, qty_after, value_after_lc,
           avg_cost_after_lc, je_id, posting_date
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10,
           $11, $12, $13, $14,
           $11, $15, $16::DATE
         )`,
        [
          params.companyId,
          params.objType,
          params.docEntry,
          params.docNum,
          params.lineNum,
          params.itemId,
          params.itemCode,
          params.warehouseCode,
          dOnHand.gt(0) ? qtyMag.toFixed(6) : '0',
          dOnHand.lt(0) ? qtyMag.toFixed(6) : '0',
          unitCost.toFixed(6),
          dOnHand.gt(0) ? transVal.toFixed(4) : `-${transVal.toFixed(4)}`,
          nextQty.toFixed(6),
          valAfter.toFixed(4),
          params.jeId,
          params.postingDate,
        ]
      );
    }

    return { unitCostLc: unitCost, totalCostLc: transVal };
  }

  private async mapHeaderDocInTx(
    client: PoolClient,
    objType: number,
    hdr: Record<string, unknown>,
    lineTable: string
  ): Promise<SalesDocHeaderSummaryDto> {
    const linesRes = await client.query(
      `SELECT * FROM ${lineTable} WHERE company_id = $1 AND doc_entry = $2 ORDER BY line_num ASC`,
      [Number(hdr.company_id), Number(hdr.doc_entry)]
    );
    return this.mapHeaderWithLines(objType, hdr, linesRes.rows);
  }

  private async mapHeaderDocsBatchInTx(
    client: PoolClient,
    objType: number,
    hdrs: Record<string, unknown>[],
    lineTable: string
  ): Promise<SalesDocHeaderSummaryDto[]> {
    if (!hdrs.length) return [];
    if (!/^[a-z0-9_]+$/.test(lineTable)) {
      throw new Mod05ApiError(500, 'SLS_INVALID_LINE_TABLE', 'Tabla de líneas inválida.');
    }
    const companyId = Number(hdrs[0].company_id);
    const docEntries = hdrs
      .map((h) => Number(h.doc_entry))
      .filter((id) => Number.isFinite(id));
    const linesRes = docEntries.length
      ? await client.query(
          `SELECT * FROM ${lineTable}
           WHERE company_id = $1 AND doc_entry = ANY($2::BIGINT[])
           ORDER BY doc_entry DESC, line_num ASC`,
          [companyId, docEntries]
        )
      : { rows: [] as Record<string, unknown>[] };
    const linesByDocEntry = new Map<number, Record<string, unknown>[]>();
    for (const row of linesRes.rows) {
      const entry = Number(row.doc_entry);
      const bucket = linesByDocEntry.get(entry);
      if (bucket) {
        bucket.push(row);
      } else {
        linesByDocEntry.set(entry, [row]);
      }
    }
    return hdrs.map((hdr) =>
      this.mapHeaderWithLines(
        objType,
        hdr,
        linesByDocEntry.get(Number(hdr.doc_entry)) ?? []
      )
    );
  }

  private mapHeaderWithLines(
    objType: number,
    hdr: Record<string, unknown>,
    lineRows: Record<string, unknown>[]
  ): SalesDocHeaderSummaryDto {
    return {
      objType,
      docEntry: Number(hdr.doc_entry),
      docNum: Number(hdr.doc_num),
      docType: (hdr.doc_type ? String(hdr.doc_type) : 'ITEM') as 'ITEM' | 'SERVICE',
      docStatus: String(hdr.doc_status) as SalesDocStatus,
      cancelStatus: String(hdr.cancel_status ?? 'NONE'),
      bpId: Number(hdr.bp_id),
      bpCode: String(hdr.bp_code),
      bpName: String(hdr.bp_name),
      bpTaxId: hdr.bp_tax_id ? String(hdr.bp_tax_id) : null,
      postingDate: isoDate(hdr.posting_date),
      dueDate: isoDate(hdr.due_date ?? hdr.valid_until_date ?? hdr.posting_date),
      currencyCode: String(hdr.currency_code ?? 'PYG').trim(),
      exchangeRate: String(hdr.exchange_rate ?? '1'),
      subtotalDoc: String(hdr.subtotal_doc ?? hdr.net_total_doc ?? '0'),
      taxTotalDoc: String(hdr.tax_total_doc ?? '0'),
      docTotalDoc: String(hdr.doc_total_doc ?? '0'),
      docTotalLc: String(hdr.doc_total_lc ?? '0'),
      grossProfitTotalLc:
        hdr.gross_profit_total_lc !== undefined
          ? String(hdr.gross_profit_total_lc)
          : undefined,
      openAmountLc:
        hdr.open_amount_lc !== undefined ? String(hdr.open_amount_lc) : undefined,
      isReserveInvoice:
        hdr.is_reserve_invoice !== undefined
          ? Boolean(hdr.is_reserve_invoice)
          : undefined,
      isPosInvoicePayment:
        hdr.is_pos_invoice_payment !== undefined
          ? Boolean(hdr.is_pos_invoice_payment)
          : undefined,
      usesGsniAccount:
        hdr.uses_gsni_account !== undefined
          ? Boolean(hdr.uses_gsni_account)
          : undefined,
      dpType: hdr.dp_type ? (String(hdr.dp_type) as 'REQUEST' | 'INVOICE') : undefined,
      openDrawAmountDoc:
        hdr.open_draw_amount_doc !== undefined
          ? String(hdr.open_draw_amount_doc)
          : undefined,
      reopenedBaseOrder:
        hdr.reopened_base_order !== undefined
          ? Boolean(hdr.reopened_base_order)
          : undefined,
      journalEntryId:
        hdr.journal_entry_id !== null && hdr.journal_entry_id !== undefined
          ? Number(hdr.journal_entry_id)
          : null,
      blanketAgreementId:
        hdr.blanket_agreement_id !== null && hdr.blanket_agreement_id !== undefined
          ? Number(hdr.blanket_agreement_id)
          : null,
      sourceOpportunityId:
        hdr.source_opportunity_id !== null && hdr.source_opportunity_id !== undefined
          ? Number(hdr.source_opportunity_id)
          : null,
      baseObjType:
        hdr.base_obj_type !== null && hdr.base_obj_type !== undefined
          ? Number(hdr.base_obj_type)
          : null,
      baseDocEntry:
        hdr.base_doc_entry !== null && hdr.base_doc_entry !== undefined
          ? Number(hdr.base_doc_entry)
          : null,
      pyDocTypeCode: hdr.py_doc_type_code
        ? (String(hdr.py_doc_type_code) as 'FAC' | 'NCE' | 'NDE')
        : objType === 14
          ? 'NCE'
          : undefined,
      timbradoId:
        hdr.timbrado_id !== null && hdr.timbrado_id !== undefined
          ? Number(hdr.timbrado_id)
          : null,
      timbradoNumber: hdr.timbrado_number ? String(hdr.timbrado_number) : null,
      pyVoucherNumber: hdr.py_voucher_number ? String(hdr.py_voucher_number) : null,
      pySaleCondition: hdr.py_sale_condition
        ? (String(hdr.py_sale_condition) as 'CONTADO' | 'CREDITO')
        : undefined,
      posSessionId:
        hdr.pos_session_id !== null && hdr.pos_session_id !== undefined
          ? Number(hdr.pos_session_id)
          : null,
      linkedRemisionId:
        hdr.linked_remision_id !== null && hdr.linked_remision_id !== undefined
          ? Number(hdr.linked_remision_id)
          : null,
      linkedRemisionNumber: hdr.linked_remision_number
        ? String(hdr.linked_remision_number)
        : null,
      receiptNumber: hdr.receipt_number ? String(hdr.receipt_number) : null,
      debitMemoReason: hdr.debit_memo_reason ? String(hdr.debit_memo_reason) : null,
      cashierUserId:
        hdr.cashier_user_id !== null && hdr.cashier_user_id !== undefined
          ? Number(hdr.cashier_user_id)
          : undefined,
      cashierName: hdr.cashier_name ? String(hdr.cashier_name) : null,
      sellerUserId:
        hdr.seller_user_id !== null && hdr.seller_user_id !== undefined
          ? Number(hdr.seller_user_id)
          : undefined,
      sellerName: hdr.seller_name ? String(hdr.seller_name) : null,
      reprintCount:
        hdr.reprint_count !== null && hdr.reprint_count !== undefined
          ? Number(hdr.reprint_count)
          : 0,
      remarks: hdr.remarks ? String(hdr.remarks) : null,
      lines: lineRows.map((l) => ({
        lineNum: Number(l.line_num),
        lineStatus: l.line_status ? String(l.line_status) : undefined,
        treeType: l.tree_type ? String(l.tree_type) : undefined,
        itemId: l.item_id !== null && l.item_id !== undefined ? Number(l.item_id) : null,
        itemCode: l.item_code ? String(l.item_code) : null,
        bpCatalogNo: l.bp_catalog_no ? String(l.bp_catalog_no) : null,
        description: String(l.description),
        warehouseCode: String(l.warehouse_code ?? 'WH-01'),
        quantity: String(l.quantity),
        openQuantity:
          l.open_quantity !== undefined ? String(l.open_quantity) : undefined,
        unitPrice: String(l.unit_price ?? '0'),
        discountPct:
          l.discount_pct !== undefined && l.discount_pct !== null
            ? String(l.discount_pct)
            : '0',
        uomCode: l.uom_code ? String(l.uom_code) : undefined,
        batchNumber: l.batch_number ? String(l.batch_number) : null,
        taxCode: String(l.tax_code ?? 'IVA10'),
        lineTotalDoc: String(l.line_total_doc ?? l.line_net_doc ?? '0'),
        taxAmountDoc: String(l.tax_amount_doc ?? l.line_tax_doc ?? '0'),
        grossProfitLc:
          l.gross_profit_lc !== undefined ? String(l.gross_profit_lc) : undefined,
        openReserveDelivQty:
          l.open_reserve_deliv_qty !== undefined
            ? String(l.open_reserve_deliv_qty)
            : undefined,
        withoutQtyPosting:
          l.without_qty_posting !== undefined
            ? Boolean(l.without_qty_posting)
            : undefined,
        baseObjType:
          l.base_obj_type !== null && l.base_obj_type !== undefined
            ? Number(l.base_obj_type)
            : null,
        baseDocEntry:
          l.base_doc_entry !== null && l.base_doc_entry !== undefined
            ? Number(l.base_doc_entry)
            : null,
        baseLineNum:
          l.base_line_num !== null && l.base_line_num !== undefined
            ? Number(l.base_line_num)
            : null,
      })),
    };
  }

  async syncMod09Catalog(ctx: Mod02Context): Promise<void> {
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await syncMod09CatalogToOperationalInTx(client, ctx.companyId);
    });
  }

  // --------------------------------------------------------------------------
  // 1. Ofertas de Venta (ObjType 23)
  // --------------------------------------------------------------------------
  async listQuotations(ctx: Mod02Context): Promise<SalesDocHeaderSummaryDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_quotations WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 100`,
        [ctx.companyId]
      );
      return this.mapHeaderDocsBatchInTx(client, 23, res.rows, 'sls_quotation_lines');
    });
  }

  async createQuotation(
    ctx: Mod02Context,
    input: {
      bpId?: number;
      bpCode?: string;
      docType?: 'ITEM' | 'SERVICE';
      postingDate: string;
      validUntilDate?: string;
      currencyCode?: string;
      exchangeRate?: string;
      blanketAgreementId?: number | null;
      sourceOpportunityId?: number | null;
      priceIncludesTax?: boolean;
      remarks?: string;
      lines: SalesLineInput[];
    }
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const bp = await this.resolveBpInTx(client, ctx, {
        bpId: input.bpId,
        bpCode: input.bpCode,
        postingDate: input.postingDate,
        allowLead: true, // Ofertas se pueden emitir a LEADs
      });
      const exch = ErpDecimal.from(input.exchangeRate ?? '1', 8);
      const resolved = await this.resolveLinesInTx(client, ctx, {
        bpId: bp.bpId,
        docObjType: 23,
        docType: input.docType ?? 'ITEM',
        postingDate: input.postingDate,
        exchangeRate: exch,
        decimals: settings.decimalsAmounts,
        blanketAgreementId: input.blanketAgreementId,
        expandBom: true,
        priceIncludesTax: input.priceIncludesTax,
        rawLines: input.lines,
      });

      const docNum = await this.nextDocNumInTx(client, 'sls_quotations', ctx.companyId);
      const ins = await client.query(
        `INSERT INTO sls_quotations (
           company_id, series_id, doc_num, doc_type, doc_status,
           bp_id, bp_code, bp_name, bp_tax_id, posting_date, valid_until_date,
           currency_code, exchange_rate, subtotal_doc, tax_total_doc, doc_total_doc,
           doc_total_lc, gross_profit_total_lc, blanket_agreement_id,
           source_opportunity_id, remarks, created_by
         ) VALUES (
           $1, 23, $2, $3, 'OPEN',
           $4, $5, $6, $7, $8::DATE, $9::DATE,
           $10, $11, $12, $13, $14,
           $15, $16, $17,
           $18, $19, $20
         ) RETURNING *`,
        [
          ctx.companyId,
          docNum,
          input.docType ?? 'ITEM',
          bp.bpId,
          bp.bpCode,
          bp.bpName,
          bp.taxId,
          input.postingDate,
          input.validUntilDate ?? input.postingDate,
          input.currencyCode ?? settings.localCurrency,
          exch.toFixed(6),
          resolved.subtotalDoc.toFixed(2),
          resolved.taxTotalDoc.toFixed(2),
          resolved.docTotalDoc.toFixed(2),
          resolved.docTotalLc.toFixed(2),
          resolved.grossProfitTotalLc.toFixed(2),
          resolved.appliedAgreementId,
          input.sourceOpportunityId ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(ins.rows[0].doc_entry);
      for (const l of resolved.lines) {
        await client.query(
          `INSERT INTO sls_quotation_lines (
             doc_entry, line_num, company_id, tree_type, item_id, item_code,
             bp_catalog_no, description, warehouse_code, quantity, open_quantity,
             unit_price, discount_pct, tax_code, tax_rate_pct,
             line_total_doc, tax_amount_doc, gross_profit_lc
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11, $12, $13, $14, $15, $16, $17)`,
          [
            docEntry,
            l.lineNum,
            ctx.companyId,
            l.treeType,
            l.itemId,
            l.itemCode,
            l.bpCatalogNo,
            l.description,
            l.warehouseCode,
            l.quantity.toFixed(6),
            l.unitPrice.toFixed(6),
            l.discountPct.toFixed(4),
            l.taxCode,
            l.taxRatePct.toFixed(2),
            l.lineTotalDoc.toFixed(2),
            l.taxAmountDoc.toFixed(2),
            l.grossProfitLc.toFixed(2),
          ]
        );
      }
      return this.mapHeaderDocInTx(client, 23, ins.rows[0], 'sls_quotation_lines');
    });
  }

  async closeOrCancelQuotation(
    ctx: Mod02Context,
    docEntry: number,
    action: 'close' | 'cancel'
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const nextStatus = action === 'close' ? 'CLOSED' : 'CANCELLED';
      const upd = await client.query(
        `UPDATE sls_quotations SET doc_status = $3, updated_at = NOW()
         WHERE company_id = $1 AND doc_entry = $2 RETURNING *`,
        [ctx.companyId, docEntry, nextStatus]
      );
      if (!upd.rows.length) {
        throw new Mod05ApiError(404, 'SLS_NOT_FOUND', `Oferta #${docEntry} no encontrada.`);
      }
      await client.query(
        `UPDATE sls_quotation_lines SET line_status = 'CLOSED', open_quantity = 0
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      return this.mapHeaderDocInTx(client, 23, upd.rows[0], 'sls_quotation_lines');
    });
  }

  // --------------------------------------------------------------------------
  // 2. Pedidos de Venta (ObjType 17) + ATP + Procurement Wizard + Drop-Ship
  // --------------------------------------------------------------------------
  async listOrders(ctx: Mod02Context): Promise<SalesDocHeaderSummaryDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_orders WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 100`,
        [ctx.companyId]
      );
      return this.mapHeaderDocsBatchInTx(client, 17, res.rows, 'sls_order_lines');
    });
  }

  async createOrder(
    ctx: Mod02Context,
    input: {
      bpId?: number;
      bpCode?: string;
      buyerName?: string | null;
      buyerTaxId?: string | null;
      customerName?: string | null;
      customerDoc?: string | null;
      convertLeadTaxId?: string;
      docType?: 'ITEM' | 'SERVICE';
      postingDate: string;
      dueDate?: string;
      currencyCode?: string;
      exchangeRate?: string;
      blanketAgreementId?: number | null;
      sourceOpportunityId?: number | null;
      enforceCreditLimit?: boolean;
      priceIncludesTax?: boolean;
      remarks?: string;
      lines: SalesLineInput[];
    }
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const bp = await this.resolveBpInTx(client, ctx, {
        bpId: input.bpId,
        bpCode: input.bpCode,
        postingDate: input.postingDate,
        allowLead: false,
        convertLeadTaxId: input.convertLeadTaxId,
      });

      const exch = ErpDecimal.from(input.exchangeRate ?? '1', 8);
      const resolved = await this.resolveLinesInTx(client, ctx, {
        bpId: bp.bpId,
        docObjType: 17,
        docType: input.docType ?? 'ITEM',
        postingDate: input.postingDate,
        exchangeRate: exch,
        decimals: settings.decimalsAmounts,
        blanketAgreementId: input.blanketAgreementId,
        expandBom: true,
        priceIncludesTax: input.priceIncludesTax,
        rawLines: input.lines,
      });

      if (input.enforceCreditLimit !== false) {
        const creditSummary = await this.bpService.getConsolidatedBalanceSummaryInTx(
          client,
          ctx.companyId,
          bp.bpId,
          resolved.docTotalLc.toFixed(4)
        );
        if (creditSummary.isCreditLimitExceeded) {
          throw new Mod05ApiError(
            422,
            'BP_CREDIT_LIMIT_EXCEEDED',
            `Exposición consolidada (${creditSummary.consolidatedExposureLc}) supera límite de crédito (${creditSummary.creditLimitLc}).`
          );
        }
      }

      const docNum = await this.nextDocNumInTx(client, 'sls_orders', ctx.companyId);
      const orderBaseObj = resolved.lines[0]?.baseObjType ?? null;
      const orderBaseEntry = resolved.lines[0]?.baseDocEntry ?? null;
      let orderSourceOppId: number | null = input.sourceOpportunityId ?? null;
      if (!orderSourceOppId && orderBaseObj === 23 && orderBaseEntry) {
        const qOpp = await client.query(
          `SELECT source_opportunity_id FROM sls_quotations WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
          [ctx.companyId, orderBaseEntry]
        );
        if (qOpp.rows[0]?.source_opportunity_id) {
          orderSourceOppId = Number(qOpp.rows[0].source_opportunity_id);
        }
      }
      const ins = await client.query(
        `INSERT INTO sls_orders (
           company_id, series_id, doc_num, doc_type, doc_status,
           bp_id, bp_code, bp_name, bp_tax_id, posting_date, due_date, tax_date,
           currency_code, exchange_rate, subtotal_doc, tax_total_doc, doc_total_doc,
           doc_total_lc, gross_profit_total_lc, blanket_agreement_id,
           base_obj_type, base_doc_entry, source_opportunity_id, remarks, created_by
         ) VALUES (
           $1, 17, $2, $3, 'OPEN',
           $4, $5, $6, $7, $8::DATE, $9::DATE, $8::DATE,
           $10, $11, $12, $13, $14,
           $15, $16, $17,
           $18, $19, $20, $21, $22
         ) RETURNING *`,
        [
          ctx.companyId,
          docNum,
          input.docType ?? 'ITEM',
          bp.bpId,
          bp.bpCode,
          bp.bpName,
          bp.taxId,
          input.postingDate,
          input.dueDate ?? input.postingDate,
          input.currencyCode ?? settings.localCurrency,
          exch.toFixed(6),
          resolved.subtotalDoc.toFixed(2),
          resolved.taxTotalDoc.toFixed(2),
          resolved.docTotalDoc.toFixed(2),
          resolved.docTotalLc.toFixed(2),
          resolved.grossProfitTotalLc.toFixed(2),
          resolved.appliedAgreementId,
          orderBaseObj,
          orderBaseEntry,
          orderSourceOppId,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(ins.rows[0].doc_entry);

      for (const l of resolved.lines) {
        await client.query(
          `INSERT INTO sls_order_lines (
             doc_entry, line_num, company_id, tree_type, item_id, item_code,
             bp_catalog_no, description, warehouse_code, quantity, open_quantity,
             unit_price, discount_pct, tax_code, tax_rate_pct,
             line_total_doc, tax_amount_doc, gross_profit_lc, is_drop_ship,
             procure_po_vendor_id, base_obj_type, base_doc_entry, base_line_num
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)`,
          [
            docEntry,
            l.lineNum,
            ctx.companyId,
            l.treeType,
            l.itemId,
            l.itemCode,
            l.bpCatalogNo,
            l.description,
            l.warehouseCode,
            l.quantity.toFixed(6),
            l.unitPrice.toFixed(6),
            l.discountPct.toFixed(4),
            l.taxCode,
            l.taxRatePct.toFixed(2),
            l.lineTotalDoc.toFixed(2),
            l.taxAmountDoc.toFixed(2),
            l.grossProfitLc.toFixed(2),
            l.isDropShip,
            l.procurePoVendorId,
            l.baseObjType,
            l.baseDocEntry,
            l.baseLineNum,
          ]
        );

        if (l.movesInventory && l.itemId && l.itemCode) {
          await this.adjustItemStockInTx(client, {
            companyId: ctx.companyId,
            objType: 17,
            docEntry,
            docNum,
            lineNum: l.lineNum,
            itemId: l.itemId,
            itemCode: l.itemCode,
            warehouseCode: l.warehouseCode,
            deltaOnHand: '0',
            deltaCommitted: l.quantity.toFixed(6),
            postingDate: input.postingDate,
            jeId: null,
          });
        }
      }

      if (resolved.appliedAgreementId) {
        await client.query(
          `UPDATE bp_blanket_agreement_fulfillments
           SET doc_entry = $3
           WHERE company_id = $1 AND agreement_id = $2 AND doc_obj_type = 17 AND doc_entry = 0`,
          [ctx.companyId, resolved.appliedAgreementId, docEntry]
        );
      }

      await client.query(
        `UPDATE bp_master SET orders_balance_lc = orders_balance_lc + $3::NUMERIC
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, bp.bpId, resolved.docTotalLc.toFixed(2)]
      );

      await this.closeOrReduceBaseLinesInTx(
        client,
        ctx.companyId,
        resolved.lines,
        17,
        docEntry,
        docNum
      );

      return this.mapHeaderDocInTx(client, 17, ins.rows[0], 'sls_order_lines');
    });
  }

  async checkOrderAtp(
    ctx: Mod02Context,
    docEntry: number
  ): Promise<{
    docEntry: number;
    allAvailable: boolean;
    lines: Array<{
      lineNum: number;
      itemCode: string;
      requestedQty: string;
      inStockQty: string;
      committedQty: string;
      orderedQty: string;
      atpAvailableQty: string;
      shortageQty: string;
    }>;
  }> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const lRes = await client.query(
        `SELECT ol.*, it.qty_on_hand, it.qty_committed, it.qty_ordered
         FROM sls_order_lines ol
         LEFT JOIN demo_items it ON it.item_id = ol.item_id
         WHERE ol.company_id = $1 AND ol.doc_entry = $2 AND ol.item_id IS NOT NULL
         ORDER BY ol.line_num ASC`,
        [ctx.companyId, docEntry]
      );
      if (!lRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_ORDER_NOT_FOUND', `Pedido #${docEntry} sin líneas de artículo.`);
      }
      let allAvailable = true;
      const lines = lRes.rows.map((r) => {
        const req = ErpDecimal.from(String(r.open_quantity), 6);
        const onHand = ErpDecimal.from(String(r.qty_on_hand ?? '0'), 6);
        const comm = ErpDecimal.from(String(r.qty_committed ?? '0'), 6);
        const ord = ErpDecimal.from(String(r.qty_ordered ?? '0'), 6);
        const atp = onHand.sub(comm).add(ord);
        const shortage = req.gt(atp) ? req.sub(atp) : ErpDecimal.zero(6);
        if (shortage.gt(0)) allAvailable = false;
        return {
          lineNum: Number(r.line_num),
          itemCode: String(r.item_code),
          requestedQty: req.toFixed(2),
          inStockQty: onHand.toFixed(2),
          committedQty: comm.toFixed(2),
          orderedQty: ord.toFixed(2),
          atpAvailableQty: atp.toFixed(2),
          shortageQty: shortage.toFixed(2),
        };
      });
      return { docEntry, allAvailable, lines };
    });
  }

  async runProcurementWizard(
    ctx: Mod02Context,
    docEntry: number,
    vendorCode?: string
  ): Promise<{ orderDocEntry: number; poDocEntry: number | null; linesLinked: number }> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ordRes = await client.query(
        `SELECT * FROM sls_orders WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!ordRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_ORDER_NOT_FOUND', `Pedido #${docEntry} no encontrado.`);
      }
      const linesRes = await client.query(
        `SELECT * FROM sls_order_lines
         WHERE company_id = $1 AND doc_entry = $2 AND item_id IS NOT NULL AND open_quantity > 0`,
        [ctx.companyId, docEntry]
      );

      const vendRes = vendorCode
        ? await client.query(
            `SELECT bp_id, bp_code, bp_name FROM bp_master WHERE company_id = $1 AND bp_code = $2 LIMIT 1`,
            [ctx.companyId, vendorCode]
          )
        : await client.query(
            `SELECT bp_id, bp_code, bp_name FROM bp_master WHERE company_id = $1 AND bp_type = 'VENDOR' ORDER BY bp_id ASC LIMIT 1`,
            [ctx.companyId]
          );
      if (!vendRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_VENDOR_NOT_FOUND', 'Proveedor no encontrado para aprovisionamiento.');
      }
      const vendor = vendRes.rows[0];
      const hasPurOrders = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'pur_orders' LIMIT 1`
      );
      let poDocEntry: number | null = null;
      if (hasPurOrders.rows.length > 0 && linesRes.rows.length > 0) {
        const nextPoNum = await nextAtomicDocNumInTx(client, {
          companyId: ctx.companyId,
          scopeKey: 'pur_orders',
          fallbackTable: 'pur_orders',
        });
        const poIns = await client.query(
          `INSERT INTO pur_orders (
             company_id, doc_num, bp_id, bp_code, bp_name, doc_status,
             posting_date, delivery_date, remarks, created_by
           ) VALUES ($1, $2, $3, $4, $5, 'OPEN', CURRENT_DATE, CURRENT_DATE, $6, $7)
           RETURNING doc_entry`,
          [
            ctx.companyId,
            nextPoNum,
            Number(vendor.bp_id),
            String(vendor.bp_code),
            String(vendor.bp_name),
            `Aprovisionamiento vinculado al Pedido Venta #${ordRes.rows[0].doc_num}`,
            ctx.userId,
          ]
        );
        poDocEntry = Number(poIns.rows[0].doc_entry);
      }

      for (let i = 0; i < linesRes.rows.length; i++) {
        const l = linesRes.rows[i];
        await client.query(
          `UPDATE sls_order_lines SET
             procure_po_vendor_id = $3,
             linked_po_doc_entry = $4,
             linked_po_line_num = $5
           WHERE line_id = $1 AND company_id = $2`,
          [Number(l.line_id), ctx.companyId, Number(vendor.bp_id), poDocEntry, i + 1]
        );
        if (l.item_id) {
          await client.query(
            `UPDATE demo_items SET qty_ordered = qty_ordered + $3::NUMERIC
             WHERE company_id = $1 AND item_id = $2`,
            [ctx.companyId, Number(l.item_id), String(l.open_quantity)]
          );
        }
      }

      await client.query(
        `UPDATE sls_orders SET procurement_doc_created = TRUE WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      return { orderDocEntry: docEntry, poDocEntry, linesLinked: linesRes.rows.length };
    });
  }

  async closeOrCancelOrder(
    ctx: Mod02Context,
    docEntry: number,
    action: 'close' | 'cancel'
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ordRes = await client.query(
        `SELECT * FROM sls_orders WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!ordRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_ORDER_NOT_FOUND', `Pedido #${docEntry} no encontrado.`);
      }
      const ord = ordRes.rows[0];
      if (['CLOSED', 'CANCELLED'].includes(String(ord.doc_status))) {
        throw new Mod05ApiError(
          409,
          'SLS_ORDER_ALREADY_CLOSED',
          `El pedido #${ord.doc_num} ya está en estado '${ord.doc_status}'.`
        );
      }
      const lRes = await client.query(
        `SELECT * FROM sls_order_lines WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      let openBalanceToRelease = ErpDecimal.zero(4);
      for (const l of lRes.rows) {
        const qtyTot = ErpDecimal.from(String(l.quantity ?? '0'), 6);
        const relQty = ErpDecimal.from(String(l.open_quantity ?? '0'), 6);
        if (qtyTot.gt(0) && relQty.gt(0) && String(l.tree_type) !== 'SALES_BOM_CHILD') {
          const grossLc = ErpDecimal.from(String(l.line_total_lc ?? '0'), 4).add(
            String(l.tax_amount_lc ?? '0')
          );
          openBalanceToRelease = openBalanceToRelease.add(
            grossLc.mul(relQty, 6).div(qtyTot, 4, 'HALF_UP')
          );
        }
        if (l.item_id && !Boolean(l.is_drop_ship) && String(l.tree_type) !== 'SALES_BOM_PARENT') {
          if (relQty.gt(0)) {
            await client.query(
              `UPDATE demo_items SET qty_committed = GREATEST(0::NUMERIC, qty_committed - $3::NUMERIC)
               WHERE company_id = $1 AND item_id = $2`,
              [ctx.companyId, Number(l.item_id), relQty.toFixed(6)]
            );
          }
        }
      }
      const nextStatus = action === 'close' ? 'CLOSED' : 'CANCELLED';
      const upd = await client.query(
        `UPDATE sls_orders SET doc_status = $3, updated_at = NOW()
         WHERE company_id = $1 AND doc_entry = $2 RETURNING *`,
        [ctx.companyId, docEntry, nextStatus]
      );
      await client.query(
        `UPDATE sls_order_lines SET line_status = 'CLOSED', open_quantity = 0
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      await client.query(
        `UPDATE bp_master SET orders_balance_lc = GREATEST(0::NUMERIC, orders_balance_lc - $3::NUMERIC)
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, Number(ord.bp_id), openBalanceToRelease.toFixed(4)]
      );
      return this.mapHeaderDocInTx(client, 17, upd.rows[0], 'sls_order_lines');
    });
  }

  // --------------------------------------------------------------------------
  // 3. Entregas de Venta (ObjType 15 — con GSNI, Reserve Delivery & Packing)
  // --------------------------------------------------------------------------
  async listDeliveries(ctx: Mod02Context): Promise<SalesDocHeaderSummaryDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_deliveries WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 100`,
        [ctx.companyId]
      );
      return this.mapHeaderDocsBatchInTx(client, 15, res.rows, 'sls_delivery_lines');
    });
  }

  async createDelivery(
    ctx: Mod02Context,
    input: {
      bpId?: number;
      bpCode?: string;
      buyerName?: string | null;
      buyerTaxId?: string | null;
      customerName?: string | null;
      customerDoc?: string | null;
      convertLeadTaxId?: string;
      docType?: 'ITEM' | 'SERVICE';
      postingDate: string;
      dueDate?: string;
      currencyCode?: string;
      exchangeRate?: string;
      useGsniAccount?: boolean;
      carrierName?: string;
      trackingNumber?: string;
      blanketAgreementId?: number | null;
      priceIncludesTax?: boolean;
      remarks?: string;
      packages?: Array<{
        packageTypeCode?: string;
        weight?: string;
        trackingCode?: string;
        items?: Array<{ itemCode: string; quantity: string }>;
      }>;
      lines: SalesLineInput[];
    }
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const bp = await this.resolveBpInTx(client, ctx, {
        bpId: input.bpId,
        bpCode: input.bpCode,
        postingDate: input.postingDate,
        allowLead: false,
        convertLeadTaxId: input.convertLeadTaxId,
      });

      const sysSetRes = await client.query(
        `SELECT use_perpetual_inventory, use_gsni_account, gsni_account_code
         FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const usePerpetual =
        sysSetRes.rows.length > 0
          ? Boolean(sysSetRes.rows[0].use_perpetual_inventory)
          : true;
      const isFromReserve = input.lines.some((l) => l.baseObjType === 13);
      const useGsni =
        !isFromReserve &&
        Boolean(input.useGsniAccount ?? sysSetRes.rows[0]?.use_gsni_account);
      const gsniAcct = String(
        sysSetRes.rows[0]?.gsni_account_code ?? '1.1.04.099'
      );

      const exch = ErpDecimal.from(input.exchangeRate ?? '1', 8);
      const resolved = await this.resolveLinesInTx(client, ctx, {
        bpId: bp.bpId,
        docObjType: 15,
        docType: input.docType ?? 'ITEM',
        postingDate: input.postingDate,
        exchangeRate: exch,
        decimals: settings.decimalsAmounts,
        blanketAgreementId: input.blanketAgreementId,
        expandBom: true,
        priceIncludesTax: input.priceIncludesTax,
        rawLines: input.lines,
      });

      const docNum = await this.nextDocNumInTx(client, 'sls_deliveries', ctx.companyId);
      let cogsTotalLc = ErpDecimal.zero(4);
      for (const l of resolved.lines) {
        if (l.movesInventory) cogsTotalLc = cogsTotalLc.add(l.cogsTotalLc);
      }

      const hdrIns = await client.query(
        `INSERT INTO sls_deliveries (
           company_id, series_id, doc_num, doc_type, doc_status,
           bp_id, bp_code, bp_name, bp_tax_id, posting_date, due_date, tax_date,
           currency_code, exchange_rate, subtotal_doc, tax_total_doc, doc_total_doc,
           doc_total_lc, cogs_total_lc, tracking_number, carrier_name,
           uses_gsni_account, is_from_reserve_invoice, blanket_agreement_id,
           base_obj_type, base_doc_entry, remarks, created_by
         ) VALUES (
           $1, 15, $2, $3, $4,
           $5, $6, $7, $8, $9::DATE, $10::DATE, $9::DATE,
           $11, $12, $13, $14, $15,
           $16, $17, $18, $19,
           $20, $21, $22, $23, $24, $25, $26
         ) RETURNING *`,
        [
          ctx.companyId,
          docNum,
          input.docType ?? 'ITEM',
          isFromReserve ? 'CLOSED' : 'OPEN', // Si viene de Factura de Reserva 13R nace CLOSED
          bp.bpId,
          bp.bpCode,
          bp.bpName,
          bp.taxId,
          input.postingDate,
          input.dueDate ?? input.postingDate,
          input.currencyCode ?? settings.localCurrency,
          exch.toFixed(6),
          resolved.subtotalDoc.toFixed(2),
          resolved.taxTotalDoc.toFixed(2),
          resolved.docTotalDoc.toFixed(2),
          resolved.docTotalLc.toFixed(2),
          cogsTotalLc.toFixed(2),
          input.trackingNumber ?? null,
          input.carrierName ?? null,
          useGsni,
          isFromReserve,
          resolved.appliedAgreementId,
          resolved.lines[0]?.baseObjType ?? null,
          resolved.lines[0]?.baseDocEntry ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(hdrIns.rows[0].doc_entry);

      let jeTransId: number | null = null;
      if (usePerpetual && cogsTotalLc.gt(0)) {
        const debitAcct = useGsni ? gsniAcct : '5.1.01.001';
        const posted = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: 15,
            postingDate: input.postingDate,
            dueDate: input.postingDate,
            taxDate: input.postingDate,
            memo: `Entrega #${docNum} - ${bp.bpName}${useGsni ? ' (GSNI)' : ''}`,
            lines: [
              {
                accountCode: debitAcct,
                debitLC: cogsTotalLc.toFixed(settings.decimalsAmounts),
                lineMemo: useGsni
                  ? 'Mercancías enviadas no facturadas'
                  : 'Costo de ventas en entrega',
              },
              {
                accountCode: '1.1.04.001',
                creditLC: cogsTotalLc.toFixed(settings.decimalsAmounts),
                lineMemo: 'Salida física de inventario',
              },
            ],
          },
          {
            bypassBudgetCheck: true,
            sourceObjType: 15,
            sourceDocEntry: docEntry,
          }
        );
        jeTransId = posted.transId;
        await client.query(
          `UPDATE sls_deliveries SET journal_entry_id = $3 WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, docEntry, jeTransId]
        );
      }

      const hasDelivExtra = await this.hasLineExtraColumnsInTx(client, 'sls_delivery_lines');
      for (const l of resolved.lines) {
        if (l.movesInventory && l.itemId && l.itemCode) {
          const baseStockQty = l.quantity.mul(l.uomFactor ?? ErpDecimal.from('1', 6), 6);
          // Si copia de Pedido (17) o Factura Reserva (13R) que reservó stock, liberar committed_qty
          const releaseCommitted =
            l.baseObjType === 17 || l.baseObjType === 13
              ? `-${baseStockQty.toFixed(6)}`
              : '0';
          await this.adjustItemStockInTx(client, {
            companyId: ctx.companyId,
            objType: 15,
            docEntry,
            docNum,
            lineNum: l.lineNum,
            itemId: l.itemId,
            itemCode: l.itemCode,
            warehouseId: l.warehouseId ?? null,
            warehouseCode: l.warehouseCode,
            batchId: l.batchId ?? null,
            batchNumber: l.batchNumber ?? null,
            uomCode: l.uomCode ?? null,
            userId: ctx.userId,
            deltaOnHand: `-${baseStockQty.toFixed(6)}`,
            deltaCommitted: releaseCommitted,
            postingDate: input.postingDate,
            jeId: jeTransId,
          });
        }

        if (hasDelivExtra) {
          await client.query(
            `INSERT INTO sls_delivery_lines (
               doc_entry, line_num, company_id, line_status, tree_type, item_id, item_code,
               bp_catalog_no, description, warehouse_code, quantity, open_quantity,
               unit_price, discount_pct, tax_code, tax_rate_pct, line_total_doc,
               tax_amount_doc, unit_cost_lc, cogs_amount_lc, gsni_account_code,
               base_obj_type, base_doc_entry, base_line_num,
               uom_factor, warehouse_id, batch_number
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27)`,
            [
              docEntry,
              l.lineNum,
              ctx.companyId,
              isFromReserve ? 'CLOSED' : 'OPEN',
              l.treeType,
              l.itemId,
              l.itemCode,
              l.bpCatalogNo,
              l.description,
              l.warehouseCode,
              l.quantity.toFixed(6),
              isFromReserve ? '0' : l.quantity.toFixed(6),
              l.unitPrice.toFixed(6),
              l.discountPct.toFixed(4),
              l.taxCode,
              l.taxRatePct.toFixed(2),
              l.lineTotalDoc.toFixed(2),
              l.taxAmountDoc.toFixed(2),
              l.unitCostLc.toFixed(6),
              l.cogsTotalLc.toFixed(2),
              useGsni ? gsniAcct : null,
              l.baseObjType,
              l.baseDocEntry,
              l.baseLineNum,
              (l.uomFactor ?? ErpDecimal.from('1', 6)).toFixed(6),
              l.warehouseId ?? null,
              l.batchNumber ?? null,
            ]
          );
        } else {
          await client.query(
            `INSERT INTO sls_delivery_lines (
               doc_entry, line_num, company_id, line_status, tree_type, item_id, item_code,
               bp_catalog_no, description, warehouse_code, quantity, open_quantity,
               unit_price, discount_pct, tax_code, tax_rate_pct, line_total_doc,
               tax_amount_doc, unit_cost_lc, cogs_amount_lc, gsni_account_code,
               base_obj_type, base_doc_entry, base_line_num
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)`,
            [
              docEntry,
              l.lineNum,
              ctx.companyId,
              isFromReserve ? 'CLOSED' : 'OPEN',
              l.treeType,
              l.itemId,
              l.itemCode,
              l.bpCatalogNo,
              l.description,
              l.warehouseCode,
              l.quantity.toFixed(6),
              isFromReserve ? '0' : l.quantity.toFixed(6),
              l.unitPrice.toFixed(6),
              l.discountPct.toFixed(4),
              l.taxCode,
              l.taxRatePct.toFixed(2),
              l.lineTotalDoc.toFixed(2),
              l.taxAmountDoc.toFixed(2),
              l.unitCostLc.toFixed(6),
              l.cogsTotalLc.toFixed(2),
              useGsni ? gsniAcct : null,
              l.baseObjType,
              l.baseDocEntry,
              l.baseLineNum,
            ]
          );
        }
      }

      for (let pi = 0; pi < (input.packages ?? []).length; pi++) {
        const pkg = input.packages![pi];
        await client.query(
          `INSERT INTO sls_delivery_packages (
             doc_entry, package_num, company_id, package_type_code, weight, tracking_code, items_json
           ) VALUES ($1, $2, $3, $4, $5, $6, $7::JSONB)`,
          [
            docEntry,
            pi + 1,
            ctx.companyId,
            pkg.packageTypeCode ?? 'CAJA',
            pkg.weight ?? '0',
            pkg.trackingCode ?? null,
            JSON.stringify(pkg.items ?? []),
          ]
        );
      }

      await this.closeOrReduceBaseLinesInTx(
        client,
        ctx.companyId,
        resolved.lines,
        15,
        docEntry,
        docNum
      );

      if (resolved.appliedAgreementId) {
        await client.query(
          `UPDATE bp_blanket_agreement_fulfillments
           SET doc_entry = $3
           WHERE company_id = $1 AND agreement_id = $2 AND doc_obj_type = 15 AND doc_entry = 0`,
          [ctx.companyId, resolved.appliedAgreementId, docEntry]
        );
      }

      if (!isFromReserve) {
        await client.query(
          `UPDATE bp_master SET deliveries_balance_lc = deliveries_balance_lc + $3::NUMERIC
           WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, bp.bpId, resolved.docTotalLc.toFixed(2)]
        );
      }

      const finalRow = await client.query(
        `SELECT * FROM sls_deliveries WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      return this.mapHeaderDocInTx(client, 15, finalRow.rows[0], 'sls_delivery_lines');
    });
  }

  async cancelDelivery(
    ctx: Mod02Context,
    docEntry: number
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const delRes = await client.query(
        `SELECT * FROM sls_deliveries WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!delRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_DELIVERY_NOT_FOUND', `Entrega #${docEntry} no encontrada.`);
      }
      const deliv = delRes.rows[0];
      if (String(deliv.doc_status) === 'CANCELLED') {
        throw new Mod05ApiError(409, 'SLS_ALREADY_CANCELLED', 'La entrega ya fue cancelada.');
      }

      const invoicedChk = await client.query(
        `SELECT 1 FROM sls_invoice_lines il
         JOIN sls_invoices inv ON inv.doc_entry = il.doc_entry
         WHERE il.company_id = $1 AND il.base_obj_type = 15 AND il.base_doc_entry = $2
           AND inv.doc_status <> 'CANCELLED'
         LIMIT 1`,
        [ctx.companyId, docEntry]
      );
      if (invoicedChk.rows.length > 0) {
        throw new Mod05ApiError(
          409,
          'SLS_CANNOT_CANCEL_INVOICED_DELIVERY',
          'No se puede cancelar una Entrega ya facturada; cancele primero la Factura destino.'
        );
      }

      const lRes = await client.query(
        `SELECT * FROM sls_delivery_lines WHERE company_id = $1 AND doc_entry = $2 ORDER BY line_num ASC`,
        [ctx.companyId, docEntry]
      );
      for (const l of lRes.rows) {
        if (l.item_id && String(l.tree_type) !== 'SALES_BOM_PARENT') {
          await this.adjustItemStockInTx(client, {
            companyId: ctx.companyId,
            objType: 15,
            docEntry,
            docNum: Number(deliv.doc_num),
            lineNum: Number(l.line_num),
            itemId: Number(l.item_id),
            itemCode: String(l.item_code),
            warehouseCode: String(l.warehouse_code),
            deltaOnHand: String(l.quantity),
            deltaCommitted: Number(l.base_obj_type) === 17 ? String(l.quantity) : '0',
            postingDate: isoDate(deliv.posting_date),
            jeId: null,
            overrideUnitCostLc: String(l.unit_cost_lc),
          });
        }
        if (Number(l.base_obj_type) === 17 && l.base_doc_entry && l.base_line_num !== null) {
          await client.query(
            `UPDATE sls_order_lines SET
               open_quantity = open_quantity + $4::NUMERIC, line_status = 'OPEN'
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, Number(l.base_doc_entry), Number(l.base_line_num), String(l.quantity)]
          );
          await client.query(
            `UPDATE sls_orders SET doc_status = 'OPEN' WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(l.base_doc_entry)]
          );
        }
      }

      if (deliv.journal_entry_id) {
        const origLines = await client.query(
          `SELECT jel.*, coa.account_code FROM fin_journal_entry_lines jel
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
           WHERE jel.company_id = $1 AND jel.trans_id = $2`,
          [ctx.companyId, Number(deliv.journal_entry_id)]
        );
        if (origLines.rows.length) {
          await this.finance.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: 15,
              postingDate: isoDate(deliv.posting_date),
              memo: `Cancelación Entrega #${deliv.doc_num}`,
              lines: origLines.rows.map((r) => ({
                accountCode: String(r.account_code),
                bpId: r.bp_id !== null ? Number(r.bp_id) : null,
                debitLC: String(r.credit_lc),
                creditLC: String(r.debit_lc),
              })),
            },
            { bypassBudgetCheck: true, sourceObjType: 15, sourceDocEntry: docEntry }
          );
        }
      }

      const upd = await client.query(
        `UPDATE sls_deliveries SET
           doc_status = 'CANCELLED', cancel_status = 'CANCELLED_ORIG', updated_at = NOW()
         WHERE company_id = $1 AND doc_entry = $2 RETURNING *`,
        [ctx.companyId, docEntry]
      );
      return this.mapHeaderDocInTx(client, 15, upd.rows[0], 'sls_delivery_lines');
    });
  }

  // --------------------------------------------------------------------------
  // 4. Solicitudes de Devolución (234000031) & Devoluciones (16)
  // --------------------------------------------------------------------------
  async listReturnRequests(ctx: Mod02Context): Promise<SalesDocHeaderSummaryDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_return_requests WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 100`,
        [ctx.companyId]
      );
      return this.mapHeaderDocsBatchInTx(client, 234000031, res.rows, 'sls_return_request_lines');
    });
  }

  async createReturnRequest(
    ctx: Mod02Context,
    input: {
      bpId?: number;
      bpCode?: string;
      postingDate: string;
      rmaNumber?: string;
      currencyCode?: string;
      remarks?: string;
      lines: SalesLineInput[];
    }
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const bp = await this.resolveBpInTx(client, ctx, {
        bpId: input.bpId,
        bpCode: input.bpCode,
        postingDate: input.postingDate,
        allowLead: false,
      });
      const resolved = await this.resolveLinesInTx(client, ctx, {
        bpId: bp.bpId,
        docObjType: 234000031,
        docType: 'ITEM',
        postingDate: input.postingDate,
        exchangeRate: ErpDecimal.from('1', 8),
        decimals: settings.decimalsAmounts,
        expandBom: false,
        rawLines: input.lines,
      });

      const docNum = await this.nextDocNumInTx(client, 'sls_return_requests', ctx.companyId);
      const ins = await client.query(
        `INSERT INTO sls_return_requests (
           company_id, series_id, doc_num, doc_status, bp_id, bp_code, bp_name,
           rma_number, posting_date, due_date, currency_code, doc_total_doc, doc_total_lc,
           base_obj_type, base_doc_entry, remarks, created_by
         ) VALUES ($1, 234, $2, 'OPEN', $3, $4, $5, $6, $7::DATE, $7::DATE, $8, $9, $10, $11, $12, $13, $14)
         RETURNING *`,
        [
          ctx.companyId,
          docNum,
          bp.bpId,
          bp.bpCode,
          bp.bpName,
          input.rmaNumber ?? `RMA-${docNum}`,
          input.postingDate,
          input.currencyCode ?? settings.localCurrency,
          resolved.docTotalDoc.toFixed(2),
          resolved.docTotalLc.toFixed(2),
          resolved.lines[0]?.baseObjType ?? null,
          resolved.lines[0]?.baseDocEntry ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(ins.rows[0].doc_entry);
      for (const l of resolved.lines) {
        await client.query(
          `INSERT INTO sls_return_request_lines (
             doc_entry, line_num, company_id, item_id, item_code, description, warehouse_code,
             quantity, open_quantity, unit_price, tax_code, tax_rate_pct, line_total_doc,
             return_reason_text, return_action, base_obj_type, base_doc_entry, base_line_num
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
          [
            docEntry,
            l.lineNum,
            ctx.companyId,
            l.itemId,
            l.itemCode,
            l.description,
            l.warehouseCode,
            l.quantity.toFixed(6),
            l.unitPrice.toFixed(6),
            l.taxCode,
            l.taxRatePct.toFixed(2),
            l.lineTotalDoc.toFixed(2),
            l.returnReasonText ?? 'Autorización RMA estándar',
            l.returnAction,
            l.baseObjType,
            l.baseDocEntry,
            l.baseLineNum,
          ]
        );
      }
      return this.mapHeaderDocInTx(client, 234000031, ins.rows[0], 'sls_return_request_lines');
    });
  }

  async listReturns(ctx: Mod02Context): Promise<SalesDocHeaderSummaryDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_returns WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 100`,
        [ctx.companyId]
      );
      return this.mapHeaderDocsBatchInTx(client, 16, res.rows, 'sls_return_lines');
    });
  }

  async createReturn(
    ctx: Mod02Context,
    input: {
      bpId?: number;
      bpCode?: string;
      postingDate: string;
      currencyCode?: string;
      exchangeRate?: string;
      reopenBaseOrder?: boolean;
      blanketAgreementId?: number | null;
      priceIncludesTax?: boolean;
      remarks?: string;
      lines: SalesLineInput[];
    }
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const bp = await this.resolveBpInTx(client, ctx, {
        bpId: input.bpId,
        bpCode: input.bpCode,
        postingDate: input.postingDate,
        allowLead: false,
      });

      const sysSetRes = await client.query(
        `SELECT use_perpetual_inventory, gsni_account_code FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const usePerpetual =
        sysSetRes.rows.length > 0
          ? Boolean(sysSetRes.rows[0].use_perpetual_inventory)
          : true;

      const exch = ErpDecimal.from(input.exchangeRate ?? '1', 8);
      const resolved = await this.resolveLinesInTx(client, ctx, {
        bpId: bp.bpId,
        docObjType: 16,
        docType: 'ITEM',
        postingDate: input.postingDate,
        exchangeRate: exch,
        decimals: settings.decimalsAmounts,
        blanketAgreementId: input.blanketAgreementId,
        expandBom: true,
        priceIncludesTax: input.priceIncludesTax,
        rawLines: input.lines,
      });

      let costTotalLc = ErpDecimal.zero(4);
      let baseUsesGsni = false;
      for (const l of resolved.lines) {
        if (l.baseObjType === 15 && l.baseDocEntry) {
          const dRes = await client.query(
            `SELECT uses_gsni_account FROM sls_deliveries WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, l.baseDocEntry]
          );
          if (dRes.rows.length && Boolean(dRes.rows[0].uses_gsni_account)) {
            baseUsesGsni = true;
          }
        }
        if (l.movesInventory) costTotalLc = costTotalLc.add(l.cogsTotalLc);
      }

      const docNum = await this.nextDocNumInTx(client, 'sls_returns', ctx.companyId);
      const ins = await client.query(
        `INSERT INTO sls_returns (
           company_id, series_id, doc_num, doc_status, bp_id, bp_code, bp_name,
           posting_date, currency_code, exchange_rate, subtotal_doc, tax_total_doc,
           doc_total_doc, doc_total_lc, cost_total_lc, reopened_base_order,
           blanket_agreement_id, base_obj_type, base_doc_entry, remarks, created_by
         ) VALUES (
           $1, 16, $2, 'OPEN', $3, $4, $5,
           $6::DATE, $7, $8, $9, $10,
           $11, $12, $13, $14, $15, $16, $17, $18, $19
         ) RETURNING *`,
        [
          ctx.companyId,
          docNum,
          bp.bpId,
          bp.bpCode,
          bp.bpName,
          input.postingDate,
          input.currencyCode ?? settings.localCurrency,
          exch.toFixed(6),
          resolved.subtotalDoc.toFixed(2),
          resolved.taxTotalDoc.toFixed(2),
          resolved.docTotalDoc.toFixed(2),
          resolved.docTotalLc.toFixed(2),
          costTotalLc.toFixed(2),
          Boolean(input.reopenBaseOrder),
          resolved.appliedAgreementId,
          resolved.lines[0]?.baseObjType ?? null,
          resolved.lines[0]?.baseDocEntry ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(ins.rows[0].doc_entry);

      let jeTransId: number | null = null;
      if (usePerpetual && costTotalLc.gt(0)) {
        const creditAcct = baseUsesGsni
          ? String(sysSetRes.rows[0]?.gsni_account_code ?? '1.1.04.099')
          : '5.1.01.001';
        const posted = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: 16,
            postingDate: input.postingDate,
            dueDate: input.postingDate,
            taxDate: input.postingDate,
            memo: `Devolución Venta #${docNum} - ${bp.bpName}`,
            lines: [
              {
                accountCode: '1.1.04.001',
                debitLC: costTotalLc.toFixed(settings.decimalsAmounts),
                lineMemo: 'Reingreso de inventario por devolución',
              },
              {
                accountCode: creditAcct,
                creditLC: costTotalLc.toFixed(settings.decimalsAmounts),
                lineMemo: baseUsesGsni ? 'Reversión GSNI' : 'Reversión Costo de Ventas',
              },
            ],
          },
          { bypassBudgetCheck: true, sourceObjType: 16, sourceDocEntry: docEntry }
        );
        jeTransId = posted.transId;
        await client.query(
          `UPDATE sls_returns SET journal_entry_id = $3 WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, docEntry, jeTransId]
        );
      }

      const hasRetExtra = await this.hasLineExtraColumnsInTx(client, 'sls_return_lines');
      for (const l of resolved.lines) {
        const baseStockQty = l.quantity.mul(l.uomFactor ?? ErpDecimal.from('1', 6), 6);
        if (l.movesInventory && l.itemId && l.itemCode) {
          await this.adjustItemStockInTx(client, {
            companyId: ctx.companyId,
            objType: 16,
            docEntry,
            docNum,
            lineNum: l.lineNum,
            itemId: l.itemId,
            itemCode: l.itemCode,
            warehouseId: l.warehouseId ?? null,
            warehouseCode: l.warehouseCode,
            batchId: l.batchId ?? null,
            batchNumber: l.batchNumber ?? null,
            uomCode: l.uomCode ?? null,
            userId: ctx.userId,
            deltaOnHand: baseStockQty.toFixed(6),
            deltaCommitted: '0',
            postingDate: input.postingDate,
            jeId: jeTransId,
          });
        }

        if (hasRetExtra) {
          await client.query(
            `INSERT INTO sls_return_lines (
               doc_entry, line_num, company_id, item_id, item_code, description, warehouse_code,
               quantity, open_quantity, unit_price, tax_code, tax_rate_pct, line_total_doc,
               unit_cost_lc, line_cost_lc, base_obj_type, base_doc_entry, base_line_num,
               uom_factor, warehouse_id, batch_number
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
            [
              docEntry,
              l.lineNum,
              ctx.companyId,
              l.itemId,
              l.itemCode,
              l.description,
              l.warehouseCode,
              l.quantity.toFixed(6),
              l.unitPrice.toFixed(6),
              l.taxCode,
              l.taxRatePct.toFixed(2),
              l.lineTotalDoc.toFixed(2),
              l.unitCostLc.toFixed(6),
              l.cogsTotalLc.toFixed(2),
              l.baseObjType,
              l.baseDocEntry,
              l.baseLineNum,
              (l.uomFactor ?? ErpDecimal.from('1', 6)).toFixed(6),
              l.warehouseId ?? null,
              l.batchNumber ?? null,
            ]
          );
        } else {
          await client.query(
            `INSERT INTO sls_return_lines (
               doc_entry, line_num, company_id, item_id, item_code, description, warehouse_code,
               quantity, open_quantity, unit_price, tax_code, tax_rate_pct, line_total_doc,
               unit_cost_lc, line_cost_lc, base_obj_type, base_doc_entry, base_line_num
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
            [
              docEntry,
              l.lineNum,
              ctx.companyId,
              l.itemId,
              l.itemCode,
              l.description,
              l.warehouseCode,
              l.quantity.toFixed(6),
              l.unitPrice.toFixed(6),
              l.taxCode,
              l.taxRatePct.toFixed(2),
              l.lineTotalDoc.toFixed(2),
              l.unitCostLc.toFixed(6),
              l.cogsTotalLc.toFixed(2),
              l.baseObjType,
              l.baseDocEntry,
              l.baseLineNum,
            ]
          );
        }

        // Reapertura de Pedido original si viene de Entrega vinculada a Pedido
        if (input.reopenBaseOrder && l.baseObjType === 15 && l.baseDocEntry && l.baseLineNum !== null) {
          const dlRes = await client.query(
            `SELECT base_obj_type, base_doc_entry, base_line_num
             FROM sls_delivery_lines WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, l.baseDocEntry, l.baseLineNum]
          );
          if (dlRes.rows.length && Number(dlRes.rows[0].base_obj_type) === 17 && dlRes.rows[0].base_doc_entry) {
            const ordEntry = Number(dlRes.rows[0].base_doc_entry);
            const ordLine = Number(dlRes.rows[0].base_line_num);
            await client.query(
              `UPDATE sls_order_lines SET
                 open_quantity = open_quantity + $4::NUMERIC, line_status = 'OPEN'
               WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
              [ctx.companyId, ordEntry, ordLine, l.quantity.toFixed(6)]
            );
            await client.query(
              `UPDATE sls_orders SET doc_status = 'OPEN' WHERE company_id = $1 AND doc_entry = $2`,
              [ctx.companyId, ordEntry]
            );
            if (l.itemId) {
              await client.query(
                `UPDATE demo_items SET qty_committed = qty_committed + $3::NUMERIC
                 WHERE company_id = $1 AND item_id = $2`,
                [ctx.companyId, l.itemId, l.quantity.toFixed(6)]
              );
            }
          }
        }
      }

      if (resolved.appliedAgreementId) {
        await client.query(
          `UPDATE bp_blanket_agreement_fulfillments
           SET doc_entry = $3
           WHERE company_id = $1 AND agreement_id = $2 AND doc_obj_type = 16 AND doc_entry = 0`,
          [ctx.companyId, resolved.appliedAgreementId, docEntry]
        );
      }

      await this.closeOrReduceBaseLinesInTx(
        client,
        ctx.companyId,
        resolved.lines,
        16,
        docEntry,
        docNum
      );

      const finalRow = await client.query(
        `SELECT * FROM sls_returns WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      return this.mapHeaderDocInTx(client, 16, finalRow.rows[0], 'sls_return_lines');
    });
  }

  async cancelReturn(ctx: Mod02Context, docEntry: number): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const retRes = await client.query(
        `SELECT * FROM sls_returns WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!retRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_RETURN_NOT_FOUND', `Devolución #${docEntry} no encontrada.`);
      }
      const ret = retRes.rows[0];
      if (String(ret.doc_status) === 'CANCELLED') {
        throw new Mod05ApiError(409, 'SLS_ALREADY_CANCELLED', 'La devolución ya fue cancelada.');
      }

      const cmChk = await client.query(
        `SELECT 1 FROM sls_credit_memo_lines cml
         JOIN sls_credit_memos cm ON cm.company_id = cml.company_id AND cm.doc_entry = cml.doc_entry
         WHERE cml.company_id = $1 AND cml.base_obj_type = 16 AND cml.base_doc_entry = $2
           AND cm.doc_status <> 'CANCELLED'
         LIMIT 1`,
        [ctx.companyId, docEntry]
      );
      if (cmChk.rows.length > 0) {
        throw new Mod05ApiError(
          409,
          'SLS_RETURN_HAS_CREDIT_MEMO',
          'No se puede anular la devolución porque tiene una Nota de Crédito activa asociada.'
        );
      }

      const retLinesRes = await client.query(
        `SELECT * FROM sls_return_lines WHERE company_id = $1 AND doc_entry = $2 ORDER BY line_num ASC`,
        [ctx.companyId, docEntry]
      );

      let revJeId: number | null = null;
      if (ret.journal_entry_id) {
        const origJe = await client.query(
          `SELECT jel.*, coa.account_code
           FROM fin_journal_entry_lines jel
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
           WHERE jel.company_id = $1 AND jel.trans_id = $2`,
          [ctx.companyId, Number(ret.journal_entry_id)]
        );
        if (origJe.rows.length) {
          const revJe = await this.finance.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: 16,
              postingDate: isoDate(ret.posting_date),
              dueDate: isoDate(ret.posting_date),
              taxDate: isoDate(ret.posting_date),
              memo: `Anulación Devolución #${ret.doc_num}`,
              lines: origJe.rows.map((r) => ({
                accountCode: String(r.account_code),
                bpId: r.bp_id !== null ? Number(r.bp_id) : null,
                debitLC: String(r.credit_lc),
                creditLC: String(r.debit_lc),
              })),
            },
            { bypassBudgetCheck: true, sourceObjType: 16, sourceDocEntry: docEntry }
          );
          revJeId = revJe.transId;
        }
      }

      for (const l of retLinesRes.rows) {
        const lineQty = ErpDecimal.from(String(l.quantity ?? '0'), 6);
        const lineFactor = ErpDecimal.from(String(l.uom_factor ?? '1'), 6);
        const baseStockQty = lineQty.mul(lineFactor.gt(0) ? lineFactor : ErpDecimal.from('1', 6), 6);
        if (l.item_id && String(l.tree_type ?? 'NONE') !== 'SALES_BOM_PARENT' && baseStockQty.gt(0)) {
          await this.adjustItemStockInTx(client, {
            companyId: ctx.companyId,
            objType: 16,
            docEntry,
            docNum: Number(ret.doc_num),
            lineNum: Number(l.line_num),
            itemId: Number(l.item_id),
            itemCode: String(l.item_code),
            warehouseId: l.warehouse_id !== null && l.warehouse_id !== undefined ? Number(l.warehouse_id) : null,
            warehouseCode: String(l.warehouse_code ?? 'WH-01'),
            batchNumber: l.batch_number ? String(l.batch_number) : null,
            userId: ctx.userId,
            deltaOnHand: `-${baseStockQty.toFixed(6)}`,
            deltaCommitted: '0',
            postingDate: isoDate(ret.posting_date),
            jeId: revJeId,
            overrideUnitCostLc: l.unit_cost_lc !== undefined && l.unit_cost_lc !== null ? String(l.unit_cost_lc) : undefined,
          });
        }
        if (Number(l.base_obj_type) === 15 && l.base_doc_entry && l.base_line_num !== null) {
          await client.query(
            `UPDATE sls_delivery_lines
             SET open_quantity = open_quantity + $4::NUMERIC,
                 line_status = 'OPEN'
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, Number(l.base_doc_entry), Number(l.base_line_num), lineQty.toFixed(6)]
          );
          await client.query(
            `UPDATE sls_deliveries SET doc_status = 'OPEN' WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(l.base_doc_entry)]
          );
        }
      }

      const upd = await client.query(
        `UPDATE sls_returns SET doc_status = 'CANCELLED', cancel_status = 'CANCELLED_ORIG'
         WHERE company_id = $1 AND doc_entry = $2 RETURNING *`,
        [ctx.companyId, docEntry]
      );
      return this.mapHeaderDocInTx(client, 16, upd.rows[0], 'sls_return_lines');
    });
  }

  // --------------------------------------------------------------------------
  // 5. Anticipos de Clientes (ObjType 203 — REQUEST & INVOICE + Draw Down)
  // --------------------------------------------------------------------------
  async listDownPayments(ctx: Mod02Context): Promise<SalesDocHeaderSummaryDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_down_payments WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 100`,
        [ctx.companyId]
      );
      return this.mapHeaderDocsBatchInTx(client, 203, res.rows, 'sls_down_payment_lines');
    });
  }

  async listAvailableDownPayments(
    ctx: Mod02Context,
    bpId: number
  ): Promise<SalesDocHeaderSummaryDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_down_payments
         WHERE company_id = $1 AND bp_id = $2 AND open_draw_amount_doc > 0 AND doc_status <> 'CANCELLED'
         ORDER BY doc_entry ASC`,
        [ctx.companyId, bpId]
      );
      return this.mapHeaderDocsBatchInTx(client, 203, res.rows, 'sls_down_payment_lines');
    });
  }

  async createDownPayment(
    ctx: Mod02Context,
    input: {
      dpType: 'REQUEST' | 'INVOICE';
      bpId?: number;
      bpCode?: string;
      postingDate: string;
      dueDate?: string;
      currencyCode?: string;
      exchangeRate?: string;
      dpPercentage?: string;
      autoPay?: boolean;
      cashAccountCode?: string;
      remarks?: string;
      lines: SalesLineInput[];
    }
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    const created = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const bp = await this.resolveBpInTx(client, ctx, {
        bpId: input.bpId,
        bpCode: input.bpCode,
        postingDate: input.postingDate,
        allowLead: false,
      });

      const sysAccts = await client.query(
        `SELECT ar_dp_clearing_acct_code, ar_dp_tax_clearing_acct_code
         FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const clearingAcct = String(
        sysAccts.rows[0]?.ar_dp_clearing_acct_code ?? '2.1.04.001'
      );
      const taxClearingAcct = String(
        sysAccts.rows[0]?.ar_dp_tax_clearing_acct_code ?? '2.1.04.002'
      );

      const exch = ErpDecimal.from(input.exchangeRate ?? '1', 8);
      const resolved = await this.resolveLinesInTx(client, ctx, {
        bpId: bp.bpId,
        docObjType: 203,
        docType: 'ITEM',
        postingDate: input.postingDate,
        exchangeRate: exch,
        decimals: settings.decimalsAmounts,
        expandBom: false,
        rawLines: input.lines,
      });

      const docNum = await this.nextDocNumInTx(client, 'sls_down_payments', ctx.companyId);
      const ins = await client.query(
        `INSERT INTO sls_down_payments (
           company_id, series_id, doc_num, dp_type, dp_percentage, doc_status,
           bp_id, bp_code, bp_name, posting_date, due_date, currency_code, exchange_rate,
           net_total_doc, tax_total_doc, doc_total_doc, doc_total_lc,
           clearing_account_code, tax_clearing_acct_code, remarks, created_by
         ) VALUES (
           $1, 203, $2, $3, $4, 'OPEN',
           $5, $6, $7, $8::DATE, $9::DATE, $10, $11,
           $12, $13, $14, $15,
           $16, $17, $18, $19
         ) RETURNING *`,
        [
          ctx.companyId,
          docNum,
          input.dpType,
          input.dpPercentage ?? '100',
          bp.bpId,
          bp.bpCode,
          bp.bpName,
          input.postingDate,
          input.dueDate ?? input.postingDate,
          input.currencyCode ?? settings.localCurrency,
          exch.toFixed(6),
          resolved.subtotalDoc.toFixed(2),
          resolved.taxTotalDoc.toFixed(2),
          resolved.docTotalDoc.toFixed(2),
          resolved.docTotalLc.toFixed(2),
          clearingAcct,
          taxClearingAcct,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(ins.rows[0].doc_entry);

      for (const l of resolved.lines) {
        await client.query(
          `INSERT INTO sls_down_payment_lines (
             doc_entry, line_num, company_id, item_id, item_code, description,
             quantity, unit_price, tax_code, tax_rate_pct, line_net_doc,
             line_tax_doc, line_total_doc
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            docEntry,
            l.lineNum,
            ctx.companyId,
            l.itemId,
            l.itemCode,
            l.description,
            l.quantity.toFixed(6),
            l.unitPrice.toFixed(6),
            l.taxCode,
            l.taxRatePct.toFixed(2),
            l.lineTotalDoc.toFixed(2),
            l.taxAmountDoc.toFixed(2),
            l.lineTotalDoc.add(l.taxAmountDoc).toFixed(2),
          ]
        );
      }

      if (input.dpType === 'INVOICE') {
        const netLc = resolved.subtotalDoc.mul(exch, 4).round(settings.decimalsAmounts);
        const taxLc = resolved.taxTotalDoc.mul(exch, 4).round(settings.decimalsAmounts);
        const totLc = netLc.add(taxLc);

        const jeLines: Array<{
          accountCode: string;
          bpId?: number | null;
          debitLC?: string;
          creditLC?: string;
          lineMemo: string;
        }> = [
          {
            accountCode: bp.controlAccountCode,
            bpId: bp.bpId,
            debitLC: totLc.toFixed(settings.decimalsAmounts),
            lineMemo: `Factura de Anticipo #${docNum}`,
          },
          {
            accountCode: clearingAcct,
            creditLC: netLc.toFixed(settings.decimalsAmounts),
            lineMemo: 'Anticipo de clientes por compensar',
          },
        ];
        if (taxLc.gt(0)) {
          jeLines.push({
            accountCode: taxClearingAcct,
            creditLC: taxLc.toFixed(settings.decimalsAmounts),
            lineMemo: 'IVA Débito sobre Anticipos',
          });
        }
        const posted = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: 203,
            postingDate: input.postingDate,
            dueDate: input.dueDate ?? input.postingDate,
            taxDate: input.postingDate,
            memo: `Factura Anticipo Cliente #${docNum} - ${bp.bpName}`,
            lines: jeLines,
          },
          { bypassBudgetCheck: true, sourceObjType: 203, sourceDocEntry: docEntry }
        );
        await client.query(
          `UPDATE sls_down_payments SET journal_entry_id = $3 WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, docEntry, posted.transId]
        );
        await client.query(
          `UPDATE bp_master SET account_balance_lc = balance_lc, account_balance_sc = balance_sc
           WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, bp.bpId]
        );
      }

      return this.mapHeaderDocInTx(client, 203, ins.rows[0], 'sls_down_payment_lines');
    });

    if (input.autoPay) {
      return this.payDownPayment(ctx, created.docEntry, {
        paymentDate: input.postingDate,
        cashAccountCode: input.cashAccountCode ?? '1.1.01.001',
      });
    }
    return created;
  }

  async payDownPayment(
    ctx: Mod02Context,
    docEntry: number,
    input: { paymentDate: string; cashAccountCode?: string; amountDoc?: string }
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dpRes = await client.query(
        `SELECT * FROM sls_down_payments WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!dpRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_DP_NOT_FOUND', `Anticipo #${docEntry} no encontrado.`);
      }
      const dp = dpRes.rows[0];
      const totalDoc = ErpDecimal.from(String(dp.doc_total_doc), 4);
      const alreadyPaidDoc = ErpDecimal.from(String(dp.paid_to_date_doc), 4);
      const payDoc = input.amountDoc
        ? ErpDecimal.from(input.amountDoc, 4)
        : totalDoc.sub(alreadyPaidDoc);
      if (payDoc.lte(0) || alreadyPaidDoc.add(payDoc).gt(totalDoc)) {
        throw new Mod05ApiError(422, 'SLS_DP_PAYMENT_EXCEEDS_TOTAL', 'Monto de pago del anticipo inválido.');
      }
      const exch = ErpDecimal.from(String(dp.exchange_rate ?? '1'), 8);
      const payLc = payDoc.mul(exch, 4).round(settings.decimalsAmounts);

      const bpRes = await client.query(
        `SELECT control_account_code FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, Number(dp.bp_id)]
      );
      const arAcct = bpRes.rows[0]?.control_account_code
        ? String(bpRes.rows[0].control_account_code)
        : '1.1.02.001';
      const cashAcct = input.cashAccountCode?.trim() || '1.1.01.001';

      const jeLines =
        String(dp.dp_type) === 'REQUEST'
          ? [
              {
                accountCode: cashAcct,
                debitLC: payLc.toFixed(settings.decimalsAmounts),
                lineMemo: `Cobro Solicitud Anticipo #${dp.doc_num}`,
              },
              {
                accountCode: String(dp.clearing_account_code),
                creditLC: payLc.toFixed(settings.decimalsAmounts),
                lineMemo: 'Anticipo de clientes recibido',
              },
            ]
          : [
              {
                accountCode: cashAcct,
                debitLC: payLc.toFixed(settings.decimalsAmounts),
                lineMemo: `Cobro Factura Anticipo #${dp.doc_num}`,
              },
              {
                accountCode: arAcct,
                bpId: Number(dp.bp_id),
                creditLC: payLc.toFixed(settings.decimalsAmounts),
                lineMemo: `Cancelación CxC Anticipo #${dp.doc_num}`,
              },
            ];

      const pmtJe = await this.finance.postJournalEntryInTx(
        client,
        ctx,
        {
          transType: 24,
          postingDate: input.paymentDate,
          dueDate: input.paymentDate,
          taxDate: input.paymentDate,
          memo: `Cobro Anticipo #${dp.doc_num} - ${dp.bp_name}`,
          lines: jeLines,
        },
        { bypassBudgetCheck: true, sourceObjType: 24, sourceDocEntry: docEntry }
      );

      // Si es INVOICE, cerrar bal_due de CxC de la factura anticipo y del pago
      if (String(dp.dp_type) === 'INVOICE' && dp.journal_entry_id) {
        const debitLine = await client.query(
          `SELECT line_id, short_name FROM fin_journal_entry_lines
           WHERE company_id = $1 AND trans_id = $2 AND bp_id = $3 AND bal_due_debit_lc > 0 LIMIT 1`,
          [ctx.companyId, Number(dp.journal_entry_id), Number(dp.bp_id)]
        );
        const creditLine = await client.query(
          `SELECT line_id, short_name FROM fin_journal_entry_lines
           WHERE company_id = $1 AND trans_id = $2 AND bp_id = $3 AND bal_due_credit_lc > 0 LIMIT 1`,
          [ctx.companyId, pmtJe.transId, Number(dp.bp_id)]
        );
        if (debitLine.rows.length && creditLine.rows.length) {
          const reconHdr = await client.query(
            `INSERT INTO fin_internal_reconciliations (
               company_id, recon_type, entity_type, bp_id, recon_date, currency_code, total_reconciled_lc, created_by
             ) VALUES ($1, 'PAYMENT', 'BP', $2, $3::DATE, $4, $5, $6) RETURNING recon_num`,
            [
              ctx.companyId,
              Number(dp.bp_id),
              input.paymentDate,
              settings.localCurrency,
              payLc.toFixed(4),
              ctx.userId,
            ]
          );
          const reconNum = Number(reconHdr.rows[0].recon_num);
          await client.query(
            `INSERT INTO fin_internal_reconciliation_lines (
               recon_num, line_seq, company_id, trans_id, trans_line_id, short_name, is_credit, recon_sum_lc
             ) VALUES
               ($1, 1, $2, $3, $4, $5, FALSE, $8),
               ($1, 2, $2, $6, $7, $5, TRUE, $8)`,
            [
              reconNum,
              ctx.companyId,
              Number(dp.journal_entry_id),
              Number(debitLine.rows[0].line_id),
              String(debitLine.rows[0].short_name),
              pmtJe.transId,
              Number(creditLine.rows[0].line_id),
              payLc.toFixed(4),
            ]
          );
          await client.query(
            `UPDATE fin_journal_entry_lines SET bal_due_debit_lc = GREATEST(0::NUMERIC, bal_due_debit_lc - $4::NUMERIC)
             WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
            [ctx.companyId, Number(dp.journal_entry_id), Number(debitLine.rows[0].line_id), payLc.toFixed(4)]
          );
          await client.query(
            `UPDATE fin_journal_entry_lines SET bal_due_credit_lc = GREATEST(0::NUMERIC, bal_due_credit_lc - $4::NUMERIC)
             WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
            [ctx.companyId, pmtJe.transId, Number(creditLine.rows[0].line_id), payLc.toFixed(4)]
          );
        }
      }

      const nextPaidDoc = alreadyPaidDoc.add(payDoc);
      const drawnDoc = ErpDecimal.from(String(dp.drawn_total_doc), 4);
      const nextOpenDrawDoc = nextPaidDoc.sub(drawnDoc);
      const upd = await client.query(
        `UPDATE sls_down_payments SET
           paid_to_date_doc = $3::erp_amount,
           paid_to_date_lc = paid_to_date_lc + $4::NUMERIC,
           open_draw_amount_doc = $5::erp_amount,
           payment_journal_entry_id = $6,
           doc_status = CASE WHEN $7 THEN 'CLOSED' ELSE doc_status END
         WHERE company_id = $1 AND doc_entry = $2
         RETURNING *`,
        [
          ctx.companyId,
          docEntry,
          nextPaidDoc.toFixed(2),
          payLc.toFixed(2),
          nextOpenDrawDoc.toFixed(2),
          pmtJe.transId,
          nextPaidDoc.gte(totalDoc),
        ]
      );
      await client.query(
        `UPDATE bp_master SET account_balance_lc = balance_lc, account_balance_sc = balance_sc
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, Number(dp.bp_id)]
      );
      return this.mapHeaderDocInTx(client, 203, upd.rows[0], 'sls_down_payment_lines');
    });
  }

  // --------------------------------------------------------------------------
  // 6. Facturas de Clientes (ObjType 13 / 13R / Factura+Pago POS)
  // --------------------------------------------------------------------------
  async listInvoices(ctx: Mod02Context): Promise<SalesDocHeaderSummaryDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_invoices WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 100`,
        [ctx.companyId]
      );
      return this.mapHeaderDocsBatchInTx(client, 13, res.rows, 'sls_invoice_lines');
    });
  }

  private async createInvoiceInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      bpId?: number;
      bpCode?: string;
      buyerName?: string | null;
      buyerTaxId?: string | null;
      customerName?: string | null;
      customerDoc?: string | null;
      convertLeadTaxId?: string;
      docType?: 'ITEM' | 'SERVICE';
      isReserveInvoice?: boolean;
      isPosInvoicePayment?: boolean;
      pyDocTypeCode?: 'FAC' | 'NDE';
      timbradoId?: number | null;
      timbradoNumber?: string | null;
      pyVoucherNumber?: string | null;
      pySaleCondition?: 'CONTADO' | 'CREDITO';
      establishmentCode?: string;
      emissionPointCode?: string;
      requirePyTimbrado?: boolean;
      debitMemoReason?: string | null;
      posSessionId?: number | null;
      linkedRemisionId?: number | null;
      receiptNumber?: string | null;
      cashierUserId?: number | null;
      cashierName?: string | null;
      sellerUserId?: number | null;
      sellerName?: string | null;
      postingDate: string;
      dueDate?: string;
      taxDate?: string;
      currencyCode?: string;
      exchangeRate?: string;
      numInstallments?: number;
      installmentDueDates?: string[];
      blanketAgreementId?: number | null;
      sourceOpportunityId?: number | null;
      enforceCreditLimit?: boolean;
      priceIncludesTax?: boolean;
      remarks?: string;
      downPaymentsToDraw?: Array<{ dpDocEntry: number; drawnGrossDoc: string }>;
      lines: SalesLineInput[];
    }
  ): Promise<{
    dto: SalesDocHeaderSummaryDto;
    jeTransId: number;
    controlAccountCode: string;
    totalLc: string;
  }> {
    const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
    const rawBuyerName = input.buyerName ?? input.customerName ?? null;
    const rawBuyerDoc = input.buyerTaxId ?? input.customerDoc ?? null;
    const hasExplicitBuyerInput =
      rawBuyerDoc !== undefined && rawBuyerDoc !== null && String(rawBuyerDoc).trim().length > 0;

    let normalizedBuyer: ReturnType<typeof normalizePosInvoiceBuyer> | null = null;
    let resolvedBpId = input.bpId;
    if (hasExplicitBuyerInput) {
      normalizedBuyer = normalizePosInvoiceBuyer({
        buyerName: rawBuyerName,
        buyerTaxId: rawBuyerDoc,
      });
      if (!normalizedBuyer.valid) {
        throw new Mod05ApiError(
          422,
          normalizedBuyer.code ?? 'SLS_INVALID_BUYER_TAX_ID',
          normalizedBuyer.error ?? 'Datos fiscales del comprador inválidos.'
        );
      }
      if (normalizedBuyer.isNamedBuyer && !resolvedBpId) {
        const existingBp = await client.query<{ bp_id: number | string }>(
          `SELECT bp_id FROM bp_master
           WHERE company_id = $1 AND tax_id = $2 AND bp_type IN ('CUSTOMER', 'BOTH')
           ORDER BY bp_id ASC LIMIT 1`,
          [ctx.companyId, normalizedBuyer.buyerTaxId]
        );
        if (existingBp.rows.length > 0) {
          resolvedBpId = Number(existingBp.rows[0].bp_id);
        }
      }
    }

    const bp = await this.resolveBpInTx(client, ctx, {
      bpId: resolvedBpId,
      bpCode: resolvedBpId ? undefined : input.bpCode,
      postingDate: input.postingDate,
      allowLead: false,
      convertLeadTaxId: input.convertLeadTaxId,
    });

    const effectiveBuyerName =
      normalizedBuyer?.isNamedBuyer
        ? normalizedBuyer.buyerName
        : normalizedBuyer && rawBuyerName?.trim()
          ? normalizedBuyer.buyerName
          : bp.bpName;
    const effectiveBuyerTaxId =
      normalizedBuyer?.isNamedBuyer
        ? normalizedBuyer.buyerTaxId
        : bp.taxId;

    const sysSetRes = await client.query(
      `SELECT use_perpetual_inventory, gsni_account_code, ar_dp_clearing_acct_code, ar_dp_tax_clearing_acct_code
       FROM adm_company_settings WHERE company_id = $1`,
      [ctx.companyId]
    );
    const usePerpetual =
      sysSetRes.rows.length > 0
        ? Boolean(sysSetRes.rows[0].use_perpetual_inventory)
        : true;
    const gsniAcct = String(sysSetRes.rows[0]?.gsni_account_code ?? '1.1.04.099');
    const defaultDpClearAcct = String(
      sysSetRes.rows[0]?.ar_dp_clearing_acct_code ?? '2.1.04.001'
    );
    const defaultDpTaxAcct = String(
      sysSetRes.rows[0]?.ar_dp_tax_clearing_acct_code ?? '2.1.04.002'
    );

    const invCurrency = (input.currencyCode ?? settings.localCurrency).trim().toUpperCase();
    const exch = ErpDecimal.from(input.exchangeRate ?? '1', 8);
    const isReserve = Boolean(input.isReserveInvoice);
    const docType = input.docType ?? 'ITEM';

    const resolved = await this.resolveLinesInTx(client, ctx, {
      bpId: bp.bpId,
      docObjType: 13,
      docType,
      postingDate: input.postingDate,
      exchangeRate: exch,
      decimals: settings.decimalsAmounts,
      blanketAgreementId: input.blanketAgreementId,
      expandBom: true,
      priceIncludesTax: input.priceIncludesTax ?? Boolean(input.isPosInvoicePayment),
      rawLines: input.lines,
    });

    // Procesar Anticipos Aplicados (Draw Down Payment)
    let dpDrawnNetDoc = ErpDecimal.zero(4);
    let dpDrawnTaxDoc = ErpDecimal.zero(4);
    let dpDrawnGrossDoc = ErpDecimal.zero(4);
    const dpDrawsToInsert: Array<{
      dpDocEntry: number;
      drawnNetDoc: ErpDecimal;
      drawnTaxDoc: ErpDecimal;
      drawnGrossDoc: ErpDecimal;
      clearingAcct: string;
      taxClearingAcct: string;
    }> = [];

    for (const d of input.downPaymentsToDraw ?? []) {
      const dpRes = await client.query(
        `SELECT * FROM sls_down_payments WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, d.dpDocEntry]
      );
      if (!dpRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_DP_NOT_FOUND', `Anticipo #${d.dpDocEntry} no encontrado.`);
      }
      const dpRow = dpRes.rows[0];
      const dpCurrency = String(dpRow.currency_code).trim().toUpperCase();
      if (dpCurrency !== invCurrency) {
        throw new Mod05ApiError(
          422,
          'SLS_DP_CURRENCY_MISMATCH',
          `Moneda del anticipo (${dpCurrency}) no coincide con moneda de la factura (${invCurrency}).`
        );
      }
      const openAvail = ErpDecimal.from(String(dpRow.open_draw_amount_doc), 4);
      const drawGross = ErpDecimal.from(d.drawnGrossDoc, 4);
      if (drawGross.lte(0) || drawGross.gt(openAvail)) {
        throw new Mod05ApiError(
          422,
          'SLS_DP_INSUFFICIENT_OPEN_AMOUNT',
          `Monto de anticipo a descontar (${drawGross.toFixed(2)}) excede disponible (${openAvail.toFixed(2)}).`
        );
      }
      // Desglose proporcional neto/IVA del anticipo
      const dpTot = ErpDecimal.from(String(dpRow.doc_total_doc), 4);
      const dpTax = ErpDecimal.from(String(dpRow.tax_total_doc), 4);
      const taxRatio = dpTot.gt(0) ? dpTax.div(dpTot, 8) : ErpDecimal.zero(8);
      const drawTax = drawGross.mul(taxRatio, 4).round(settings.decimalsAmounts);
      const drawNet = drawGross.sub(drawTax);

      dpDrawnNetDoc = dpDrawnNetDoc.add(drawNet);
      dpDrawnTaxDoc = dpDrawnTaxDoc.add(drawTax);
      dpDrawnGrossDoc = dpDrawnGrossDoc.add(drawGross);

      dpDrawsToInsert.push({
        dpDocEntry: d.dpDocEntry,
        drawnNetDoc: drawNet,
        drawnTaxDoc: drawTax,
        drawnGrossDoc: drawGross,
        clearingAcct: String(dpRow.clearing_account_code ?? defaultDpClearAcct),
        taxClearingAcct: String(dpRow.tax_clearing_acct_code ?? defaultDpTaxAcct),
      });

      await client.query(
        `UPDATE sls_down_payments SET
           drawn_total_doc = drawn_total_doc + $3::NUMERIC,
           drawn_total_lc = drawn_total_lc + $4::NUMERIC,
           drawn_tax_doc = drawn_tax_doc + $5::NUMERIC,
           open_draw_amount_doc = GREATEST(0::NUMERIC, open_draw_amount_doc - $3::NUMERIC)
         WHERE company_id = $1 AND doc_entry = $2`,
        [
          ctx.companyId,
          d.dpDocEntry,
          drawGross.toFixed(2),
          drawGross.mul(exch, 4).round(settings.decimalsAmounts).toFixed(2),
          drawTax.toFixed(2),
        ]
      );
    }

    if (dpDrawnGrossDoc.gt(resolved.docTotalDoc)) {
      throw new Mod05ApiError(
        422,
        'SLS_DP_EXCEEDS_INVOICE_TOTAL',
        'El total de anticipos aplicados supera el total de la factura.'
      );
    }

    const netPayableDoc = resolved.docTotalDoc.sub(dpDrawnGrossDoc);
    const netPayableLc = netPayableDoc.mul(exch, 4).round(settings.decimalsAmounts);
    const subtotalLc = resolved.subtotalDoc.mul(exch, 4).round(settings.decimalsAmounts);
    const taxLc = resolved.taxTotalDoc.mul(exch, 4).round(settings.decimalsAmounts);
    const dpNetLc = dpDrawnNetDoc.mul(exch, 4).round(settings.decimalsAmounts);
    const dpTaxLc = dpDrawnTaxDoc.mul(exch, 4).round(settings.decimalsAmounts);

    // Evaluar crédito consolidado sobre exposición incremental (solo si no venía de pedido ya contabilizado)
    const fromOrder = resolved.lines.some((l) => l.baseObjType === 17);
    const fromDelivery = resolved.lines.some((l) => l.baseObjType === 15);
    if (input.enforceCreditLimit !== false) {
      const extraLc =
        fromOrder || fromDelivery ? '0' : netPayableLc.toFixed(4);
      const creditSummary = await this.bpService.getConsolidatedBalanceSummaryInTx(
        client,
        ctx.companyId,
        bp.bpId,
        extraLc
      );
      if (creditSummary.isCreditLimitExceeded) {
        throw new Mod05ApiError(
          422,
          'BP_CREDIT_LIMIT_EXCEEDED',
          `Límite de crédito excedido para '${bp.bpCode}' (Exposición ${creditSummary.consolidatedExposureLc} > Límite ${creditSummary.creditLimitLc}).`
        );
      }
    }

    const docNum = await this.nextDocNumInTx(client, 'sls_invoices', ctx.companyId);
    const pyDocType: 'FAC' | 'NDE' = input.pyDocTypeCode ?? 'FAC';
    const numInst = Math.max(1, input.numInstallments ?? input.installmentDueDates?.length ?? 1);
    const saleCond: 'CONTADO' | 'CREDITO' =
      input.pySaleCondition ??
      (input.isPosInvoicePayment
        ? 'CONTADO'
        : numInst > 1 || (input.dueDate && input.dueDate > input.postingDate)
          ? 'CREDITO'
          : 'CONTADO');
    const timbradoRes = await this.resolveMod01SalesTimbradoInTx(client, ctx, {
      docTypeCode: pyDocType,
      asOfDate: (input.taxDate ?? input.postingDate).slice(0, 10),
      docNum,
      timbradoId: input.timbradoId ?? null,
      timbradoNumber: input.timbradoNumber ?? null,
      pyVoucherNumber: input.pyVoucherNumber ?? null,
      establishmentCode: input.establishmentCode,
      emissionPointCode: input.emissionPointCode,
      requirePyTimbrado: input.requirePyTimbrado,
    });

    const invBaseObj = resolved.lines[0]?.baseObjType ?? null;
    const invBaseEntry = resolved.lines[0]?.baseDocEntry ?? null;
    let invSourceOppId: number | null = input.sourceOpportunityId ?? null;
    if (!invSourceOppId && invBaseEntry) {
      if (invBaseObj === 23) {
        const qOpp = await client.query(
          `SELECT source_opportunity_id FROM sls_quotations WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
          [ctx.companyId, invBaseEntry]
        );
        if (qOpp.rows[0]?.source_opportunity_id) {
          invSourceOppId = Number(qOpp.rows[0].source_opportunity_id);
        }
      } else if (invBaseObj === 17) {
        const oOpp = await client.query(
          `SELECT source_opportunity_id FROM sls_orders WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
          [ctx.companyId, invBaseEntry]
        );
        if (oOpp.rows[0]?.source_opportunity_id) {
          invSourceOppId = Number(oOpp.rows[0].source_opportunity_id);
        }
      } else if (invBaseObj === 15) {
        const dOpp = await client.query(
          `SELECT o.source_opportunity_id
           FROM sls_deliveries d
           JOIN sls_orders o ON o.company_id = d.company_id AND o.doc_entry = d.base_doc_entry AND d.base_obj_type = 17
           WHERE d.company_id = $1 AND d.doc_entry = $2 LIMIT 1`,
          [ctx.companyId, invBaseEntry]
        );
        if (dOpp.rows[0]?.source_opportunity_id) {
          invSourceOppId = Number(dOpp.rows[0].source_opportunity_id);
        }
      }
    }

    const hdrIns = await client.query(
      `INSERT INTO sls_invoices (
         company_id, series_id, doc_num, doc_type, is_reserve_invoice, is_pos_invoice_payment,
         py_doc_type_code, timbrado_id, timbrado_number, py_voucher_number, py_sale_condition,
         pos_session_id, linked_remision_id, debit_memo_reason, receipt_number,
         cashier_user_id, cashier_name, seller_user_id, seller_name,
         doc_status, bp_id, bp_code, bp_name, bp_tax_id, posting_date, due_date, tax_date,
         currency_code, exchange_rate, subtotal_doc, tax_total_doc, doc_total_before_dp,
         dp_drawn_net_doc, dp_drawn_tax_doc, dp_drawn_gross_doc,
         doc_total_doc, doc_total_lc, doc_total_sc, open_amount_lc,
         gross_profit_total_lc, num_installments, blanket_agreement_id,
         base_obj_type, base_doc_entry, source_opportunity_id, remarks, created_by
       ) VALUES (
         $1, 13, $2, $3, $4, $5,
         $6, $7, $8, $9, $10,
         $11, $12, $13, $14,
         $15, $16, $17, $18,
         'OPEN', $19, $20, $21, $22, $23::DATE, $24::DATE, $25::DATE,
         $26, $27, $28, $29, $30,
         $31, $32, $33,
         $34, $35, 0, $35,
         $36, $37, $38, $39, $40, $41, $42, $43
       ) RETURNING *`,
      [
        ctx.companyId,
        docNum,
        docType,
        isReserve,
        Boolean(input.isPosInvoicePayment),
        pyDocType,
        timbradoRes.timbradoId,
        timbradoRes.timbradoNumber,
        timbradoRes.pyVoucherNumber,
        saleCond,
        input.posSessionId ?? null,
        input.linkedRemisionId ?? null,
        input.debitMemoReason?.trim() || null,
        input.receiptNumber?.trim() || null,
        input.cashierUserId ?? ctx.userId,
        input.cashierName?.trim() || null,
        input.sellerUserId ?? input.cashierUserId ?? ctx.userId,
        input.sellerName?.trim() || input.cashierName?.trim() || null,
        bp.bpId,
        bp.bpCode,
        effectiveBuyerName,
        effectiveBuyerTaxId,
        input.postingDate,
        input.dueDate ?? input.postingDate,
        input.taxDate ?? input.postingDate,
        invCurrency,
        exch.toFixed(6),
        resolved.subtotalDoc.toFixed(2),
        resolved.taxTotalDoc.toFixed(2),
        resolved.docTotalDoc.toFixed(2),
        dpDrawnNetDoc.toFixed(2),
        dpDrawnTaxDoc.toFixed(2),
        dpDrawnGrossDoc.toFixed(2),
        netPayableDoc.toFixed(2),
        netPayableLc.toFixed(2),
        resolved.grossProfitTotalLc.toFixed(2),
        numInst,
        resolved.appliedAgreementId,
        invBaseObj,
        invBaseEntry,
        invSourceOppId,
        input.remarks ?? null,
        ctx.userId,
      ]
    );
    const docEntry = Number(hdrIns.rows[0].doc_entry);

    // Registrar tabla puente sls_invoice_down_payments
    for (let di = 0; di < dpDrawsToInsert.length; di++) {
      const dd = dpDrawsToInsert[di];
      await client.query(
        `INSERT INTO sls_invoice_down_payments (
           company_id, invoice_doc_entry, dp_doc_entry, line_seq,
           drawn_net_doc, drawn_tax_doc, drawn_gross_doc,
           drawn_net_lc, drawn_tax_lc, drawn_gross_lc
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          ctx.companyId,
          docEntry,
          dd.dpDocEntry,
          di + 1,
          dd.drawnNetDoc.toFixed(2),
          dd.drawnTaxDoc.toFixed(2),
          dd.drawnGrossDoc.toFixed(2),
          dd.drawnNetDoc.mul(exch, 4).round(settings.decimalsAmounts).toFixed(2),
          dd.drawnTaxDoc.mul(exch, 4).round(settings.decimalsAmounts).toFixed(2),
          dd.drawnGrossDoc.mul(exch, 4).round(settings.decimalsAmounts).toFixed(2),
        ]
      );
    }

    // Construir Asiento Contable de Factura + Descuento Stock si es directa/desde Pedido (no Reserva y no basada en Entrega)
    const jeLines: Array<{
      accountCode: string;
      bpId?: number | null;
      debitLC?: string;
      creditLC?: string;
      lineMemo: string;
    }> = [
      {
        accountCode: bp.controlAccountCode,
        bpId: bp.bpId,
        debitLC: netPayableLc.toFixed(settings.decimalsAmounts),
        lineMemo: `Factura Clientes #${docNum}`,
      },
    ];

    if (dpNetLc.gt(0)) {
      jeLines.push({
        accountCode: dpDrawsToInsert[0]?.clearingAcct ?? defaultDpClearAcct,
        debitLC: dpNetLc.toFixed(settings.decimalsAmounts),
        lineMemo: 'Compensación Anticipos Netos',
      });
    }
    if (dpTaxLc.gt(0)) {
      jeLines.push({
        accountCode: dpDrawsToInsert[0]?.taxClearingAcct ?? defaultDpTaxAcct,
        debitLC: dpTaxLc.toFixed(settings.decimalsAmounts),
        lineMemo: 'Compensación IVA Anticipos',
      });
    }

    // Agrupar ingresos por cuenta contable
    const revByAcct = new Map<string, ErpDecimal>();
    for (const l of resolved.lines) {
      if (l.lineTotalDoc.gt(0)) {
        const lLc = l.lineTotalDoc.mul(exch, 4).round(settings.decimalsAmounts);
        revByAcct.set(
          l.accountCode,
          (revByAcct.get(l.accountCode) ?? ErpDecimal.zero(4)).add(lLc)
        );
      }
    }
    for (const [acctCode, amt] of Array.from(revByAcct.entries())) {
      jeLines.push({
        accountCode: acctCode,
        creditLC: amt.toFixed(settings.decimalsAmounts),
        lineMemo: `Ingresos Factura #${docNum}`,
      });
    }
    const vatBd = this.computePyVatBreakdown(
      resolved.lines,
      exch,
      settings.decimalsAmounts,
      taxLc
    );
    if (vatBd.iva10Lc.gt(0)) {
      jeLines.push({
        accountCode: '2.1.05.001',
        creditLC: vatBd.iva10Lc.toFixed(settings.decimalsAmounts),
        lineMemo: 'IVA Débito Fiscal 10%',
      });
    }
    if (vatBd.iva5Lc.gt(0)) {
      jeLines.push({
        accountCode: '2.1.05.002',
        creditLC: vatBd.iva5Lc.toFixed(settings.decimalsAmounts),
        lineMemo: 'IVA Débito Fiscal 5%',
      });
    }

    // Ajuste menor de redondeo en LC (entre suma neta+iva y netPayable+dp)
    let drSum = ErpDecimal.zero(4);
    let crSum = ErpDecimal.zero(4);
    for (const j of jeLines) {
      if (j.debitLC) drSum = drSum.add(ErpDecimal.from(j.debitLC, 4));
      if (j.creditLC) crSum = crSum.add(ErpDecimal.from(j.creditLC, 4));
    }
    const rndDiff = drSum.sub(crSum);
    if (!rndDiff.isZero()) {
      // Ajustar en la línea de ingresos para cuadre exacto 0.00
      const revLine = jeLines.find((j) => j.creditLC && j.accountCode.startsWith('4.'));
      if (revLine && revLine.creditLC) {
        revLine.creditLC = ErpDecimal.from(revLine.creditLC, 4)
          .add(rndDiff)
          .toFixed(settings.decimalsAmounts);
      } else {
        void subtotalLc;
      }
    }

    // Manejo de GSNI si copia de Entrega GSNI, O movimiento físico si Directa / desde Pedido no-Reserva
    let directCogsLc = ErpDecimal.zero(4);
    let gsniCloseLc = ErpDecimal.zero(4);
    let gsniCloseAcct = gsniAcct;

    for (const l of resolved.lines) {
      if (l.baseObjType === 15 && l.baseDocEntry) {
        // Entrega ya bajó stock; verificar si usó GSNI
        const dlRes = await client.query(
          `SELECT dl.cogs_amount_lc, dl.gsni_account_code, d.uses_gsni_account
           FROM sls_delivery_lines dl
           JOIN sls_deliveries d ON d.doc_entry = dl.doc_entry
           WHERE dl.company_id = $1 AND dl.doc_entry = $2 AND dl.line_num = $3`,
          [ctx.companyId, l.baseDocEntry, l.baseLineNum]
        );
        if (dlRes.rows.length && Boolean(dlRes.rows[0].uses_gsni_account)) {
          gsniCloseLc = gsniCloseLc.add(
            ErpDecimal.from(String(dlRes.rows[0].cogs_amount_lc), 4)
          );
          if (dlRes.rows[0].gsni_account_code) {
            gsniCloseAcct = String(dlRes.rows[0].gsni_account_code);
          }
        }
      } else if (!isReserve && l.movesInventory && l.cogsTotalLc.gt(0)) {
        directCogsLc = directCogsLc.add(l.cogsTotalLc);
      }
    }

    if (usePerpetual && gsniCloseLc.gt(0)) {
      jeLines.push({
        accountCode: '5.1.01.001',
        debitLC: gsniCloseLc.toFixed(settings.decimalsAmounts),
        lineMemo: 'Reconocimiento COGS al facturar Entrega GSNI',
      });
      jeLines.push({
        accountCode: gsniCloseAcct,
        creditLC: gsniCloseLc.toFixed(settings.decimalsAmounts),
        lineMemo: 'Cierre de Mercancías Enviadas No Facturadas (GSNI)',
      });
    }

    if (usePerpetual && !isReserve && directCogsLc.gt(0)) {
      jeLines.push({
        accountCode: '5.1.01.001',
        debitLC: directCogsLc.toFixed(settings.decimalsAmounts),
        lineMemo: 'Costo de Mercaderías Vendidas',
      });
      jeLines.push({
        accountCode: '1.1.04.001',
        creditLC: directCogsLc.toFixed(settings.decimalsAmounts),
        lineMemo: 'Salida física de inventario por Factura directa',
      });
    }

    const postedJe = await this.finance.postJournalEntryInTx(
      client,
      ctx,
      {
        transType: 13,
        postingDate: input.postingDate,
        dueDate: input.dueDate ?? input.postingDate,
        taxDate: input.taxDate ?? input.postingDate,
        memo: `Factura Clientes #${docNum} - ${effectiveBuyerName}${isReserve ? ' (Reserva)' : ''}`,
        lines: jeLines,
      },
      { bypassBudgetCheck: true, sourceObjType: 13, sourceDocEntry: docEntry }
    );

    await client.query(
      `UPDATE sls_invoices SET journal_entry_id = $3 WHERE company_id = $1 AND doc_entry = $2`,
      [ctx.companyId, docEntry, postedJe.transId]
    );

    // Insertar líneas de factura y descontar stock si NO es Reserva y NO viene de Entrega
    const hasInvExtra = await this.hasLineExtraColumnsInTx(client, 'sls_invoice_lines');
    for (const l of resolved.lines) {
      const shouldMoveStockNow =
        !isReserve && l.baseObjType !== 15 && l.movesInventory && l.itemId && l.itemCode;
      if (shouldMoveStockNow && l.itemId && l.itemCode) {
        const baseStockQty = l.quantity.mul(l.uomFactor ?? ErpDecimal.from('1', 6), 6);
        await this.adjustItemStockInTx(client, {
          companyId: ctx.companyId,
          objType: 13,
          docEntry,
          docNum,
          lineNum: l.lineNum,
          itemId: l.itemId,
          itemCode: l.itemCode,
          warehouseId: l.warehouseId ?? null,
          warehouseCode: l.warehouseCode,
          batchId: l.batchId ?? null,
          batchNumber: l.batchNumber ?? null,
          uomCode: l.uomCode ?? null,
          userId: ctx.userId,
          isPosSale: Boolean(input.isPosInvoicePayment),
          deltaOnHand: `-${baseStockQty.toFixed(6)}`,
          deltaCommitted: l.baseObjType === 17 ? `-${baseStockQty.toFixed(6)}` : '0',
          postingDate: input.postingDate,
          jeId: postedJe.transId,
        });
      }

      const lNetLc = l.lineTotalDoc.mul(exch, 4).round(settings.decimalsAmounts);
      const lTaxLc = l.taxAmountDoc.mul(exch, 4).round(settings.decimalsAmounts);
      if (hasInvExtra) {
        await client.query(
          `INSERT INTO sls_invoice_lines (
             doc_entry, line_num, company_id, line_status, tree_type, item_id, item_code,
             bp_catalog_no, description, warehouse_code, account_code,
             quantity, open_quantity, open_reserve_deliv_qty, uom_code, unit_price, discount_pct,
             tax_code, tax_rate_pct, line_total_doc, line_total_lc, tax_amount_doc,
             tax_amount_lc, base_cost_unit_lc, gross_profit_lc,
             base_obj_type, base_doc_entry, base_line_num,
             uom_factor, warehouse_id, batch_number
           ) VALUES (
             $1, $2, $3, 'OPEN', $4, $5, $6,
             $7, $8, $9, $10,
             $11, $11, $12, $13, $14, $15,
             $16, $17, $18, $19, $20,
             $21, $22, $23, $24, $25, $26,
             $27, $28, $29
           )`,
          [
            docEntry,
            l.lineNum,
            ctx.companyId,
            l.treeType,
            l.itemId,
            l.itemCode,
            l.bpCatalogNo,
            l.description,
            l.warehouseCode,
            l.accountCode,
            l.quantity.toFixed(6),
            isReserve && l.itemId ? l.quantity.toFixed(6) : '0',
            l.uomCode ?? 'UN',
            l.unitPrice.toFixed(6),
            l.discountPct.toFixed(4),
            l.taxCode,
            l.taxRatePct.toFixed(2),
            l.lineTotalDoc.toFixed(2),
            lNetLc.toFixed(2),
            l.taxAmountDoc.toFixed(2),
            lTaxLc.toFixed(2),
            l.unitCostLc.toFixed(6),
            l.grossProfitLc.toFixed(2),
            l.baseObjType,
            l.baseDocEntry,
            l.baseLineNum,
            (l.uomFactor ?? ErpDecimal.from('1', 6)).toFixed(6),
            l.warehouseId ?? null,
            l.batchNumber ?? null,
          ]
        );
      } else {
        await client.query(
          `INSERT INTO sls_invoice_lines (
             doc_entry, line_num, company_id, line_status, tree_type, item_id, item_code,
             bp_catalog_no, description, warehouse_code, account_code,
             quantity, open_quantity, open_reserve_deliv_qty, uom_code, unit_price, discount_pct,
             tax_code, tax_rate_pct, line_total_doc, line_total_lc, tax_amount_doc,
             tax_amount_lc, base_cost_unit_lc, gross_profit_lc,
             base_obj_type, base_doc_entry, base_line_num
           ) VALUES (
             $1, $2, $3, 'OPEN', $4, $5, $6,
             $7, $8, $9, $10,
             $11, $11, $12, $13, $14, $15,
             $16, $17, $18, $19, $20,
             $21, $22, $23, $24, $25, $26
           )`,
          [
            docEntry,
            l.lineNum,
            ctx.companyId,
            l.treeType,
            l.itemId,
            l.itemCode,
            l.bpCatalogNo,
            l.description,
            l.warehouseCode,
            l.accountCode,
            l.quantity.toFixed(6),
            isReserve && l.itemId ? l.quantity.toFixed(6) : '0',
            l.uomCode ?? 'UN',
            l.unitPrice.toFixed(6),
            l.discountPct.toFixed(4),
            l.taxCode,
            l.taxRatePct.toFixed(2),
            l.lineTotalDoc.toFixed(2),
            lNetLc.toFixed(2),
            l.taxAmountDoc.toFixed(2),
            lTaxLc.toFixed(2),
            l.unitCostLc.toFixed(6),
            l.grossProfitLc.toFixed(2),
            l.baseObjType,
            l.baseDocEntry,
            l.baseLineNum,
          ]
        );
      }
    }

    // Generar Plan de Cuotas en sls_document_installments
    const schedule = buildInstallmentSchedule({
      totalDoc: netPayableDoc.toFixed(2),
      totalLc: netPayableLc.toFixed(2),
      postingDate: input.postingDate,
      dueDate: input.dueDate ?? input.postingDate,
      numInstallments: numInst,
      dueDates: input.installmentDueDates,
      decimals: settings.decimalsAmounts,
    });
    for (const inst of schedule) {
      await client.query(
        `INSERT INTO sls_document_installments (
           company_id, obj_type, doc_entry, installment_id, due_date,
           percentage, total_doc, total_lc, total_sc
         ) VALUES ($1, 13, $2, $3, $4::DATE, $5, $6, $7, 0)`,
        [
          ctx.companyId,
          docEntry,
          inst.installmentId,
          inst.dueDate,
          inst.percentage,
          inst.totalDoc,
          inst.totalLc,
        ]
      );
    }

    await this.closeOrReduceBaseLinesInTx(
      client,
      ctx.companyId,
      resolved.lines,
      13,
      docEntry,
      docNum
    );

    if (fromDelivery) {
      await client.query(
        `UPDATE bp_master SET deliveries_balance_lc = GREATEST(0::NUMERIC, deliveries_balance_lc - $3::NUMERIC)
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, bp.bpId, resolved.docTotalLc.toFixed(2)]
      );
    }
    if (fromOrder) {
      await client.query(
        `UPDATE bp_master SET orders_balance_lc = GREATEST(0::NUMERIC, orders_balance_lc - $3::NUMERIC)
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, bp.bpId, resolved.docTotalLc.toFixed(2)]
      );
    }
    await client.query(
      `UPDATE bp_master SET account_balance_lc = balance_lc, account_balance_sc = balance_sc
       WHERE company_id = $1 AND bp_id = $2`,
      [ctx.companyId, bp.bpId]
    );

    await this.syncSalesDocToRg90InTx(client, ctx, {
      docEntry,
      docNum,
      sourceType: pyDocType === 'NDE' ? 'SALES_DEBIT_MEMO' : 'SALES_INVOICE',
      voucherTypeCode: pyDocType === 'NDE' ? '111' : '109',
      bpTaxId: effectiveBuyerTaxId,
      bpName: effectiveBuyerName,
      timbradoNumber: timbradoRes.timbradoNumber,
      voucherNumber: timbradoRes.pyVoucherNumber,
      issueDate: (input.taxDate ?? input.postingDate).slice(0, 10),
      saleCondition: saleCond,
      gravado10Lc: vatBd.gravado10Lc,
      iva10Lc: vatBd.iva10Lc,
      gravado5Lc: vatBd.gravado5Lc,
      iva5Lc: vatBd.iva5Lc,
      exentoLc: vatBd.exentoLc,
      totalLc: subtotalLc.add(taxLc),
    });

    const finalHdr = await client.query(
      `SELECT * FROM sls_invoices WHERE company_id = $1 AND doc_entry = $2`,
      [ctx.companyId, docEntry]
    );
    const dto = await this.mapHeaderDocInTx(client, 13, finalHdr.rows[0], 'sls_invoice_lines');
    return {
      dto,
      jeTransId: postedJe.transId,
      controlAccountCode: bp.controlAccountCode,
      totalLc: netPayableLc.toFixed(2),
    };
  }

  private async tryAutoEmitSifenPostCommit(
    ctx: Mod02Context,
    input: {
      sourceObjType: 13 | 14;
      sourceDocEntry: number;
      docTypeCode?: 'FE' | 'NCE' | 'NDE';
      timbradoId?: number | null;
      timbradoNumber?: string | null;
    }
  ): Promise<{
    sifenDocId: number;
    cdc44: string;
    status: string;
    qrUrl: string;
  } | null> {
    if (!input.timbradoId && !input.timbradoNumber) return null;
    try {
      const { getSifenService } = await import('@/modules/sifen/sifen-http');
      const res = await getSifenService().autoEmitSifenIfElectronic(ctx, {
        sourceModule: 'MOD05',
        sourceObjType: input.sourceObjType,
        sourceDocEntry: input.sourceDocEntry,
        docTypeCode: input.docTypeCode,
        timbradoId: input.timbradoId,
        timbradoNumber: input.timbradoNumber,
      });
      if (!res.emitted || !res.sifenDoc) return null;
      return {
        sifenDocId: res.sifenDoc.sifenDocId,
        cdc44: res.sifenDoc.cdc44,
        status: res.sifenDoc.status,
        qrUrl: res.sifenDoc.qrUrl,
      };
    } catch {
      return null;
    }
  }

  async createInvoice(
    ctx: Mod02Context,
    input: Parameters<Mod05SalesPgService['createInvoiceInTx']>[2]
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    const created = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await this.createInvoiceInTx(client, ctx, input);
      return res.dto;
    });
    const sifenDocument = await this.tryAutoEmitSifenPostCommit(ctx, {
      sourceObjType: 13,
      sourceDocEntry: created.docEntry,
      docTypeCode: created.pyDocTypeCode === 'NDE' ? 'NDE' : 'FE',
      timbradoId: created.timbradoId,
      timbradoNumber: created.timbradoNumber,
    });
    return sifenDocument ? { ...created, sifenDocument } : created;
  }

  async createInvoiceWithPayment(
    ctx: Mod02Context,
    input: {
      requireOpenPosSession?: boolean;
      operatorToken?: string | null;
      invoice: Parameters<Mod05SalesPgService['createInvoiceInTx']>[2];
      payment: {
        cashAccountCode?: string;
        cashSumDoc?: string;
        tenderedCashDoc?: string;
        transferAccountCode?: string;
        transferSumDoc?: string;
        checkSumDoc?: string;
        posSessionId?: number | null;
        operatorToken?: string | null;
        whtSuffered?: {
          certificateNumber: string;
          taxType?: 'IVA' | 'IRE';
          whtCode?: string;
          ratePct?: number | string;
          retainedAmountDoc: string | number;
        } | null;
        creditCards?: Array<{ voucherNum?: string; creditSumDoc: string; accountCode?: string }>;
        paymentSplits?: PosPaymentSplitInput[];
      };
    }
  ): Promise<{
    invoice: SalesDocHeaderSummaryDto;
    paymentTransId: number;
    reconNum: number;
    receiptNumber: string;
    changeGivenLc: string;
  }> {
    await this.ensureCompanySalesBootstrapped(ctx);
    const result = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const posSessionId = input.payment.posSessionId ?? input.invoice.posSessionId ?? null;
      const isPosSale =
        Boolean(input.invoice.isPosInvoicePayment) || Boolean(input.requireOpenPosSession);
      if (isPosSale && !posSessionId) {
        throw new Mod05ApiError(
          409,
          'SLS_POS_SESSION_REQUIRED',
          'Debés abrir un turno de caja activo con un cajero antes de cobrar en el PDV.'
        );
      }

      const rawOpToken = input.operatorToken ?? input.payment.operatorToken ?? null;
      const verifiedOp = rawOpToken
        ? await this.resolveVerifiedOperatorFromTokenInTx(client, ctx, rawOpToken)
        : null;

      let sessionCashierUserId: number | null = null;
      let sessionCashierName: string | null = null;
      if (posSessionId) {
        const sRes = await client.query(
          `SELECT session_id, status, branch_id, register_code, cashier_user_id, cashier_name FROM sls_pos_sessions WHERE company_id = $1 AND session_id = $2 FOR UPDATE`,
          [ctx.companyId, posSessionId]
        );
        if (!sRes.rows.length || String(sRes.rows[0].status) !== 'OPEN') {
          throw new Mod05ApiError(
            409,
            'SLS_POS_SESSION_NOT_OPEN',
            `La sesión de caja POS #${posSessionId} no existe o ya se encuentra cerrada.`
          );
        }
        sessionCashierUserId = sRes.rows[0].cashier_user_id ? Number(sRes.rows[0].cashier_user_id) : null;
        sessionCashierName = sRes.rows[0].cashier_name ? String(sRes.rows[0].cashier_name).trim() : null;
        if (isPosSale && !sessionCashierName) {
          throw new Mod05ApiError(
            409,
            'SLS_POS_SESSION_CASHIER_REQUIRED',
            'El turno de caja no tiene un cajero activo asignado.'
          );
        }
        try {
          assertBranchAndPosAllowed({
            allowedBranchIds: ctx.allowedBranchIds,
            allowedPosRegisters: ctx.allowedPosRegisters,
            branchId:
              sRes.rows[0].branch_id !== null && sRes.rows[0].branch_id !== undefined
                ? Number(sRes.rows[0].branch_id)
                : ctx.branchId ?? null,
            registerCode: String(sRes.rows[0].register_code ?? ''),
          });
        } catch (rbacErr) {
          const mapped = extractRbacErrorPayload(rbacErr);
          if (mapped) {
            throw new Mod05ApiError(mapped.statusCode, mapped.code, mapped.message);
          }
          throw rbacErr;
        }
      }

      const resolvedCashierUserId =
        verifiedOp?.userId || input.invoice.cashierUserId || sessionCashierUserId || ctx.userId;
      const resolvedCashierName =
        verifiedOp?.displayName ||
        input.invoice.cashierName?.trim() ||
        sessionCashierName ||
        'Cajero PDV';
      const resolvedSellerUserId = input.invoice.sellerUserId ?? resolvedCashierUserId;
      const resolvedSellerName = input.invoice.sellerName?.trim() || resolvedCashierName;

      const invCreated = await this.createInvoiceInTx(client, ctx, {
        ...input.invoice,
        priceIncludesTax:
          input.invoice.priceIncludesTax ?? Boolean(input.invoice.isPosInvoicePayment),
        cashierUserId: resolvedCashierUserId,
        cashierName: resolvedCashierName,
        sellerUserId: resolvedSellerUserId,
        sellerName: resolvedSellerName,
        isPosInvoicePayment: true,
        posSessionId,
      });

      const rawSplits = (input.payment.paymentSplits ?? []).filter(
        (sp) => Number(sp.amountPyg || 0) > 0
      );
      let derivedTenderedCash = input.payment.tenderedCashDoc;
      let derivedTransfer = input.payment.transferSumDoc;
      let derivedCheck = input.payment.checkSumDoc;
      let derivedCards = input.payment.creditCards;
      if (rawSplits.length > 0) {
        let splitCash = ErpDecimal.zero(4);
        let splitTransfer = ErpDecimal.zero(4);
        let splitCheck = ErpDecimal.zero(4);
        const splitCards: Array<{ voucherNum?: string; creditSumDoc: string; accountCode?: string }> = [];
        for (const sp of rawSplits) {
          const amt = ErpDecimal.from(String(sp.amountPyg), 4);
          if (sp.method === 'CASH') {
            splitCash = splitCash.add(amt);
          } else if (
            sp.method === 'TRANSFER_SIPAP' ||
            sp.method === 'QR_DEBIT' ||
            sp.method === 'QR_CREDIT'
          ) {
            splitTransfer = splitTransfer.add(amt);
          } else if (sp.method === 'DEBIT_CARD' || sp.method === 'CREDIT_CARD') {
            splitCards.push({
              accountCode: '1.1.01.002',
              voucherNum: sp.reference?.trim() || undefined,
              creditSumDoc: amt.toFixed(2),
            });
          } else if (sp.method === 'CHECK') {
            splitCheck = splitCheck.add(amt);
          }
        }
        derivedTenderedCash = splitCash.gt(0) ? splitCash.toFixed(2) : undefined;
        derivedTransfer = splitTransfer.toFixed(2);
        derivedCheck = splitCheck.toFixed(2);
        derivedCards = splitCards;
      }

      const transferAmt = ErpDecimal.from(derivedTransfer ?? '0', 4);
      const checkAmt = ErpDecimal.from(derivedCheck ?? '0', 4);
      const whtDoc = ErpDecimal.from(String(input.payment.whtSuffered?.retainedAmountDoc ?? '0'), 4);
      let cardAmt = ErpDecimal.zero(4);
      for (const cc of derivedCards ?? []) {
        const cAmt = ErpDecimal.from(cc.creditSumDoc, 4);
        if (cAmt.lt(0) || cc.voucherNum === 'INVALID_REJECTED') {
          throw new Mod05ApiError(
            422,
            'BNK_INVALID_PAYMENT_MEANS',
            'Medio de pago con tarjeta rechazado o inválido; rollback completo de Factura + Pago.'
          );
        }
        cardAmt = cardAmt.add(cAmt);
      }

      const exch = ErpDecimal.from(input.invoice.exchangeRate ?? '1', 8);
      const invTotLc = ErpDecimal.from(invCreated.totalLc, 4);
      const invTotDoc = ErpDecimal.from(invCreated.dto.docTotalDoc, 4);
      const nonCashDoc = cardAmt.add(transferAmt).add(checkAmt).add(whtDoc);

      let cashAmt: ErpDecimal;
      let changeGivenDoc = ErpDecimal.zero(4);
      if (derivedTenderedCash !== undefined) {
        const tenderedDoc = ErpDecimal.from(derivedTenderedCash, 4);
        if (tenderedDoc.lt(0)) {
          throw new Mod05ApiError(422, 'BNK_INVALID_PAYMENT_MEANS', 'El efectivo recibido no puede ser negativo.');
        }
        if (nonCashDoc.gt(invTotDoc)) {
          throw new Mod05ApiError(
            422,
            'BNK_OVERPAYMENT_NOT_ALLOWED',
            `Los pagos no efectivo (${nonCashDoc.toFixed(2)}) exceden el total de la factura (${invTotDoc.toFixed(2)}).`
          );
        }
        const remainingForCashDoc = invTotDoc.sub(nonCashDoc);
        cashAmt = tenderedDoc.gt(remainingForCashDoc) ? remainingForCashDoc : tenderedDoc;
        changeGivenDoc = tenderedDoc.sub(cashAmt);
      } else {
        cashAmt = ErpDecimal.from(input.payment.cashSumDoc ?? '0', 4);
      }

      const paidDoc = cashAmt.add(nonCashDoc);
      if (paidDoc.lte(0)) {
        throw new Mod05ApiError(
          422,
          'BNK_ZERO_PAYMENT',
          'Debe informar al menos un medio de pago con monto > 0.'
        );
      }
      let paidLc = paidDoc.mul(exch, 4).round(settings.decimalsAmounts);

      if (derivedTenderedCash === undefined && paidLc.gt(invTotLc)) {
        throw new Mod05ApiError(
          422,
          'BNK_OVERPAYMENT_NOT_ALLOWED',
          `El pago (${paidLc.toFixed(2)}) excede el total de la factura (${invTotLc.toFixed(2)}).`
        );
      }
      if (paidLc.gt(invTotLc)) {
        paidLc = invTotLc;
      }

      const transferLc = transferAmt.mul(exch, 4).round(settings.decimalsAmounts);
      const cardLc = cardAmt.mul(exch, 4).round(settings.decimalsAmounts);
      const checkLc = checkAmt.mul(exch, 4).round(settings.decimalsAmounts);
      const whtLc = whtDoc.mul(exch, 4).round(settings.decimalsAmounts);
      const cashLc = cashAmt.gt(0)
        ? paidLc.sub(transferLc).sub(cardLc).sub(checkLc).sub(whtLc)
        : ErpDecimal.zero(settings.decimalsAmounts);
      const changeGivenLc = changeGivenDoc.mul(exch, 4).round(settings.decimalsAmounts);

      const pmtJeLines: Array<{
        accountCode: string;
        bpId?: number | null;
        debitLC?: string;
        creditLC?: string;
        lineMemo: string;
      }> = [];
      if (cashLc.gt(0)) {
        pmtJeLines.push({
          accountCode: input.payment.cashAccountCode?.trim() || '1.1.01.001',
          debitLC: cashLc.toFixed(settings.decimalsAmounts),
          lineMemo: 'Cobro efectivo POS',
        });
      }
      if (transferLc.gt(0)) {
        pmtJeLines.push({
          accountCode: input.payment.transferAccountCode?.trim() || '1.1.01.002',
          debitLC: transferLc.toFixed(settings.decimalsAmounts),
          lineMemo: 'Cobro transferencia SIPAP POS',
        });
      }
      if (cardLc.gt(0)) {
        pmtJeLines.push({
          accountCode:
            input.payment.creditCards?.[0]?.accountCode?.trim() || '1.1.01.002',
          debitLC: cardLc.toFixed(settings.decimalsAmounts),
          lineMemo: 'Cobro tarjeta POS',
        });
      }
      if (checkLc.gt(0)) {
        pmtJeLines.push({
          accountCode: '1.1.01.003',
          debitLC: checkLc.toFixed(settings.decimalsAmounts),
          lineMemo: 'Cobro cheque recibido POS',
        });
      }
      if (whtLc.gt(0)) {
        const whtTaxType = input.payment.whtSuffered?.taxType ?? 'IVA';
        pmtJeLines.push({
          accountCode: whtTaxType === 'IRE' ? '1.1.05.004' : '1.1.05.003',
          debitLC: whtLc.toFixed(settings.decimalsAmounts),
          lineMemo: `Retención ${whtTaxType} Sufrida POS`,
        });
      }
      pmtJeLines.push({
        accountCode: invCreated.controlAccountCode,
        bpId: invCreated.dto.bpId,
        creditLC: paidLc.toFixed(settings.decimalsAmounts),
        lineMemo: `Cobro inmediato Factura #${invCreated.dto.docNum}`,
      });

      const pmtJe = await this.finance.postJournalEntryInTx(
        client,
        ctx,
        {
          transType: 24,
          postingDate: input.invoice.postingDate,
          dueDate: input.invoice.postingDate,
          taxDate: input.invoice.postingDate,
          memo: `Pago Recibido POS Factura #${invCreated.dto.docNum}`,
          lines: pmtJeLines,
        },
        { bypassBudgetCheck: true, sourceObjType: 24, sourceDocEntry: invCreated.dto.docEntry }
      );

      if (whtLc.gt(0) && input.payment.whtSuffered) {
        const tblChk = await client.query(
          `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'fin_py_wht_certificates' LIMIT 1`
        );
        if (tblChk.rows.length) {
          const certNo =
            input.payment.whtSuffered.certificateNumber?.trim() ||
            `RET-POS-${invCreated.dto.docNum}`;
          const taxType = input.payment.whtSuffered.taxType ?? 'IVA';
          const ratePct = Number(input.payment.whtSuffered.ratePct ?? 30);
          await client.query(
            `INSERT INTO fin_py_wht_certificates (
               company_id, direction, certificate_number, timbrado_number, issue_date,
               bp_id, bp_tax_id, bp_name, tax_type, wht_code, invoice_ref,
               base_amount_lc, rate_pct, retained_amount_lc, currency_code, exchange_rate,
               source_obj_type, source_doc_entry, journal_entry_id, status, created_by
             ) VALUES (
               $1, 'SUFRIDA', $2, $3, $4::DATE,
               $5, $6, $7, $8, $9, $10,
               $11, $12, $13, $14, $15,
               13, $16, $17, 'POSTED', $18
             )
             ON CONFLICT (company_id, direction, certificate_number) DO NOTHING`,
            [
              ctx.companyId,
              certNo,
              invCreated.dto.timbradoNumber ?? null,
              input.invoice.postingDate,
              invCreated.dto.bpId,
              invCreated.dto.bpTaxId || '44444401-7',
              invCreated.dto.bpName,
              taxType,
              input.payment.whtSuffered.whtCode ?? (taxType === 'IVA' ? `RET-IVA-${Math.round(ratePct)}` : 'RET-IRE-POS'),
              invCreated.dto.pyVoucherNumber ?? String(invCreated.dto.docNum),
              invCreated.dto.taxTotalDoc,
              ratePct,
              whtLc.toFixed(settings.decimalsAmounts),
              invCreated.dto.currencyCode,
              invCreated.dto.exchangeRate,
              invCreated.dto.docEntry,
              pmtJe.transId,
              ctx.userId,
            ]
          );
        }
      }

      // Reconciliación interna automática dentro de la misma transacción
      const invLine = await client.query(
        `SELECT line_id, short_name FROM fin_journal_entry_lines
         WHERE company_id = $1 AND trans_id = $2 AND bp_id = $3 AND bal_due_debit_lc > 0 LIMIT 1`,
        [ctx.companyId, invCreated.jeTransId, invCreated.dto.bpId]
      );
      const pmtLine = await client.query(
        `SELECT line_id, short_name FROM fin_journal_entry_lines
         WHERE company_id = $1 AND trans_id = $2 AND bp_id = $3 AND bal_due_credit_lc > 0 LIMIT 1`,
        [ctx.companyId, pmtJe.transId, invCreated.dto.bpId]
      );
      const reconHdr = await client.query(
        `INSERT INTO fin_internal_reconciliations (
           company_id, recon_type, entity_type, bp_id, recon_date, currency_code, total_reconciled_lc, created_by
         ) VALUES ($1, 'PAYMENT', 'BP', $2, $3::DATE, $4, $5, $6) RETURNING recon_num`,
        [
          ctx.companyId,
          invCreated.dto.bpId,
          input.invoice.postingDate,
          settings.localCurrency,
          paidLc.toFixed(4),
          ctx.userId,
        ]
      );
      const reconNum = Number(reconHdr.rows[0].recon_num);

      if (invLine.rows.length && pmtLine.rows.length) {
        await client.query(
          `INSERT INTO fin_internal_reconciliation_lines (
             recon_num, line_seq, company_id, trans_id, trans_line_id, short_name, is_credit, recon_sum_lc
           ) VALUES
             ($1, 1, $2, $3, $4, $5, FALSE, $8),
             ($1, 2, $2, $6, $7, $5, TRUE, $8)`,
          [
            reconNum,
            ctx.companyId,
            invCreated.jeTransId,
            Number(invLine.rows[0].line_id),
            String(invLine.rows[0].short_name),
            pmtJe.transId,
            Number(pmtLine.rows[0].line_id),
            paidLc.toFixed(4),
          ]
        );
        await client.query(
          `UPDATE fin_journal_entry_lines SET bal_due_debit_lc = GREATEST(0::NUMERIC, bal_due_debit_lc - $4::NUMERIC)
           WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
          [ctx.companyId, invCreated.jeTransId, Number(invLine.rows[0].line_id), paidLc.toFixed(4)]
        );
        await client.query(
          `UPDATE fin_journal_entry_lines SET bal_due_credit_lc = GREATEST(0::NUMERIC, bal_due_credit_lc - $4::NUMERIC)
           WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
          [ctx.companyId, pmtJe.transId, Number(pmtLine.rows[0].line_id), paidLc.toFixed(4)]
        );
      }

      const receiptNumber = await this.nextReceiptNumberInTx(client, ctx.companyId);
      await client.query(
        `INSERT INTO sls_official_receipts (
           company_id, receipt_number, receipt_date, bp_id, bp_code, bp_name, bp_tax_id,
           invoice_doc_entry, invoice_voucher_number, currency_code, exchange_rate,
           cash_amount_lc, transfer_amount_lc, card_amount_lc, check_amount_lc,
           wht_iva_amount_lc, wht_cert_number, total_collected_lc, change_given_lc,
           pos_session_id, journal_entry_id, recon_num, status, created_by
         ) VALUES (
           $1, $2, $3::DATE, $4, $5, $6, $7,
           $8, $9, $10, $11,
           $12, $13, $14, $15,
           $16, $17, $18, $19,
           $20, $21, $22, 'POSTED', $23
         )`,
        [
          ctx.companyId,
          receiptNumber,
          input.invoice.postingDate,
          invCreated.dto.bpId,
          invCreated.dto.bpCode,
          invCreated.dto.bpName,
          invCreated.dto.bpTaxId,
          invCreated.dto.docEntry,
          invCreated.dto.pyVoucherNumber ?? String(invCreated.dto.docNum),
          invCreated.dto.currencyCode,
          invCreated.dto.exchangeRate,
          cashLc.toFixed(2),
          transferLc.toFixed(2),
          cardLc.toFixed(2),
          checkLc.toFixed(2),
          whtLc.toFixed(2),
          input.payment.whtSuffered?.certificateNumber?.trim() || null,
          paidLc.toFixed(2),
          changeGivenLc.toFixed(2),
          posSessionId,
          pmtJe.transId,
          reconNum,
          ctx.userId,
        ]
      );

      if (posSessionId) {
        await client.query(
          `UPDATE sls_pos_sessions SET
             expected_cash_lc = expected_cash_lc + $3::NUMERIC,
             expected_card_lc = expected_card_lc + $4::NUMERIC,
             expected_transfer_lc = expected_transfer_lc + $5::NUMERIC,
             expected_check_lc = expected_check_lc + $6::NUMERIC,
             expected_wht_lc = expected_wht_lc + $7::NUMERIC,
             sales_count = sales_count + 1,
             total_sales_lc = total_sales_lc + $8::NUMERIC
           WHERE company_id = $1 AND session_id = $2`,
          [
            ctx.companyId,
            posSessionId,
            cashLc.toFixed(2),
            cardLc.toFixed(2),
            transferLc.toFixed(2),
            checkLc.toFixed(2),
            whtLc.toFixed(2),
            invTotLc.toFixed(2),
          ]
        );
      }

      const remaining = invTotLc.sub(paidLc);
      const isClosed = remaining.lte(0);
      await client.query(
        `UPDATE sls_invoices SET
           paid_to_date_doc = $3,
           paid_to_date_lc = $4,
           open_amount_lc = $5,
           doc_status = CASE WHEN $6 THEN 'CLOSED' ELSE 'OPEN' END,
           payment_je_id = $7,
           receipt_number = $8
         WHERE company_id = $1 AND doc_entry = $2`,
        [
          ctx.companyId,
          invCreated.dto.docEntry,
          paidDoc.toFixed(2),
          paidLc.toFixed(2),
          remaining.gt(0) ? remaining.toFixed(2) : '0.00',
          isClosed,
          pmtJe.transId,
          receiptNumber,
        ]
      );
      if (isClosed) {
        await client.query(
          `UPDATE sls_document_installments SET paid_lc = total_lc, paid_doc = total_doc, status = 'CLOSED'
           WHERE company_id = $1 AND obj_type = 13 AND doc_entry = $2`,
          [ctx.companyId, invCreated.dto.docEntry]
        );
      }
      await client.query(
        `UPDATE bp_master SET account_balance_lc = balance_lc, account_balance_sc = balance_sc
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, invCreated.dto.bpId]
      );

      const finalRow = await client.query(
        `SELECT * FROM sls_invoices WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, invCreated.dto.docEntry]
      );

      // Persistir desglose de medios de pago (7 medios) y auditoría de venta PDV
      const persistedSplits: PosPaymentSplitDto[] = [];
      if (rawSplits.length > 0) {
        let cashSaved = false;
        for (const sp of rawSplits) {
          let docAmt = ErpDecimal.from(String(sp.amountPyg), 4);
          if (sp.method === 'CASH') {
            if (cashSaved) continue;
            cashSaved = true;
            docAmt = cashAmt;
          }
          if (docAmt.lte(0)) continue;
          const lcAmt = docAmt.mul(exch, 4).round(settings.decimalsAmounts);
          const spIns = await client.query(
            `INSERT INTO sls_pos_payment_splits (
               company_id, invoice_doc_entry, session_id, payment_method,
               amount_doc, amount_lc, reference_text, brand_or_bank
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING split_id`,
            [
              ctx.companyId,
              invCreated.dto.docEntry,
              posSessionId,
              sp.method,
              docAmt.toFixed(2),
              lcAmt.toFixed(2),
              sp.reference?.trim() || null,
              sp.brandOrBank?.trim() || null,
            ]
          );
          persistedSplits.push({
            splitId: Number(spIns.rows[0].split_id),
            method: sp.method as PosPaymentSplitMethod,
            amountDoc: docAmt.toFixed(2),
            amountLc: lcAmt.toFixed(2),
            referenceText: sp.reference?.trim() || null,
            brandOrBank: sp.brandOrBank?.trim() || null,
          });
        }
      } else {
        const fallbackRows: Array<{ method: PosPaymentMethodCode; amtDoc: ErpDecimal; amtLc: ErpDecimal }> = [];
        if (cashAmt.gt(0)) fallbackRows.push({ method: 'CASH', amtDoc: cashAmt, amtLc: cashLc });
        if (cardAmt.gt(0)) fallbackRows.push({ method: 'CREDIT_CARD', amtDoc: cardAmt, amtLc: cardLc });
        if (transferAmt.gt(0)) fallbackRows.push({ method: 'TRANSFER_SIPAP', amtDoc: transferAmt, amtLc: transferLc });
        if (checkAmt.gt(0)) fallbackRows.push({ method: 'CHECK', amtDoc: checkAmt, amtLc: checkLc });
        for (const fb of fallbackRows) {
          const spIns = await client.query(
            `INSERT INTO sls_pos_payment_splits (
               company_id, invoice_doc_entry, session_id, payment_method,
               amount_doc, amount_lc
             ) VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING split_id`,
            [
              ctx.companyId,
              invCreated.dto.docEntry,
              posSessionId,
              fb.method,
              fb.amtDoc.toFixed(2),
              fb.amtLc.toFixed(2),
            ]
          );
          persistedSplits.push({
            splitId: Number(spIns.rows[0].split_id),
            method: fb.method,
            amountDoc: fb.amtDoc.toFixed(2),
            amountLc: fb.amtLc.toFixed(2),
          });
        }
      }

      await client.query(
        `INSERT INTO sls_pos_audit_events (
           company_id, session_id, event_type, actor_user_id, actor_name,
           seller_name, invoice_doc_entry, metadata_json
         ) VALUES ($1, $2, 'SALE_ISSUED', $3, $4, $5, $6, $7::JSONB)`,
        [
          ctx.companyId,
          posSessionId,
          resolvedCashierUserId,
          resolvedCashierName,
          resolvedSellerName,
          invCreated.dto.docEntry,
          JSON.stringify({
            voucherNumber: invCreated.dto.pyVoucherNumber ?? String(invCreated.dto.docNum),
            receiptNumber,
            totalLc: invTotLc.toFixed(2),
            splits: persistedSplits.map((s) => ({ method: s.method, amountLc: s.amountLc })),
          }),
        ]
      );

      const dto = await this.mapHeaderDocInTx(client, 13, finalRow.rows[0], 'sls_invoice_lines');
      dto.paymentSplits = persistedSplits;

      return {
        invoice: dto,
        paymentTransId: pmtJe.transId,
        reconNum,
        receiptNumber,
        changeGivenLc: changeGivenLc.toFixed(2),
      };
    });

    const sifenDocument = await this.tryAutoEmitSifenPostCommit(ctx, {
      sourceObjType: 13,
      sourceDocEntry: result.invoice.docEntry,
      docTypeCode: result.invoice.pyDocTypeCode === 'NDE' ? 'NDE' : 'FE',
      timbradoId: result.invoice.timbradoId,
      timbradoNumber: result.invoice.timbradoNumber,
    });
    return sifenDocument
      ? { ...result, invoice: { ...result.invoice, sifenDocument } }
      : result;
  }

  async cancelInvoice(
    ctx: Mod02Context,
    docEntry: number
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const invRes = await client.query(
        `SELECT * FROM sls_invoices WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!invRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_INVOICE_NOT_FOUND', `Factura #${docEntry} no encontrada.`);
      }
      const inv = invRes.rows[0];
      if (String(inv.doc_status) === 'CANCELLED') {
        throw new Mod05ApiError(409, 'SLS_ALREADY_CANCELLED', 'La factura ya fue cancelada.');
      }

      if (Boolean(inv.is_reserve_invoice)) {
        const delivChk = await client.query(
          `SELECT 1 FROM sls_invoice_lines WHERE company_id = $1 AND doc_entry = $2 AND delivered_reserve_qty > 0 LIMIT 1`,
          [ctx.companyId, docEntry]
        );
        if (delivChk.rows.length > 0) {
          throw new Mod05ApiError(
            409,
            'SLS_CANNOT_CANCEL_PARTIAL_RESERVE_INVOICE',
            'No se puede cancelar una Factura de Reserva con entregas ya registradas.'
          );
        }
      }

      // 0. Validar o revertir cobros asociados (si pertenece a turno PDV aún OPEN, revertir recibo + sesión)
      const receiptTblChk = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'sls_official_receipts' LIMIT 1`
      );
      const receiptRes = receiptTblChk.rows.length
        ? await client.query(
            `SELECT * FROM sls_official_receipts
             WHERE company_id = $1 AND invoice_doc_entry = $2 AND status = 'POSTED'
             FOR UPDATE`,
            [ctx.companyId, docEntry]
          )
        : { rows: [] as Array<Record<string, unknown>> };

      const openAmt = ErpDecimal.from(String(inv.open_amount_lc ?? inv.doc_total_lc ?? '0'), 2);
      const docTot = ErpDecimal.from(String(inv.doc_total_lc ?? '0'), 2);
      const paidAmt = ErpDecimal.from(String(inv.paid_to_date_lc ?? '0'), 2);
      const hasUncoveredPayments = paidAmt.gt(0) || openAmt.lt(docTot);

      if (receiptRes.rows.length === 0 && hasUncoveredPayments) {
        throw new Mod05ApiError(
          409,
          'SLS_INVOICE_HAS_PAYMENTS',
          'La factura tiene cobros aplicados. Emití una Nota de Crédito o anulá primero el cobro.'
        );
      }

      for (const rcp of receiptRes.rows) {
        const sessId = rcp.pos_session_id ? Number(rcp.pos_session_id) : null;
        if (!sessId) {
          throw new Mod05ApiError(
            409,
            'SLS_INVOICE_HAS_PAYMENTS',
            'La factura tiene cobros bancarios aplicados. Emití una Nota de Crédito o anulá primero el cobro.'
          );
        }
        const sessRes = await client.query(
          `SELECT session_id, status FROM sls_pos_sessions WHERE company_id = $1 AND session_id = $2 FOR UPDATE`,
          [ctx.companyId, sessId]
        );
        if (!sessRes.rows.length || String(sessRes.rows[0].status) !== 'OPEN') {
          throw new Mod05ApiError(
            409,
            'SLS_INVOICE_HAS_PAYMENTS',
            'La factura pertenece a un turno de caja cerrado. Emití una Nota de Crédito para reversar.'
          );
        }

        await client.query(
          `UPDATE sls_official_receipts SET status = 'CANCELLED' WHERE company_id = $1 AND receipt_id = $2`,
          [ctx.companyId, Number(rcp.receipt_id)]
        );

        if (rcp.recon_num) {
          await client.query(
            `UPDATE fin_internal_reconciliations SET is_cancelled = TRUE WHERE company_id = $1 AND recon_num = $2`,
            [ctx.companyId, Number(rcp.recon_num)]
          );
        }

        if (rcp.journal_entry_id) {
          const pmtJeLines = await client.query(
            `SELECT jel.*, coa.account_code
             FROM fin_journal_entry_lines jel
             JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
             WHERE jel.company_id = $1 AND jel.trans_id = $2`,
            [ctx.companyId, Number(rcp.journal_entry_id)]
          );
          if (pmtJeLines.rows.length) {
            const revPmtJe = await this.finance.postJournalEntryInTx(
              client,
              ctx,
              {
                transType: 24,
                postingDate: isoDate(inv.posting_date),
                dueDate: isoDate(inv.posting_date),
                taxDate: isoDate(inv.posting_date),
                memo: `Anulación Cobro PDV Factura #${inv.doc_num}`,
                lines: pmtJeLines.rows.map((r) => ({
                  accountCode: String(r.account_code),
                  bpId: r.bp_id !== null ? Number(r.bp_id) : null,
                  debitLC: String(r.credit_lc),
                  creditLC: String(r.debit_lc),
                })),
              },
              { bypassBudgetCheck: true, sourceObjType: 24, sourceDocEntry: Number(rcp.receipt_id) }
            );
            await client.query(
              `UPDATE fin_journal_entry_lines SET bal_due_debit_lc = 0, bal_due_credit_lc = 0
               WHERE company_id = $1 AND trans_id IN ($2, $3)`,
              [ctx.companyId, Number(rcp.journal_entry_id), revPmtJe.transId]
            );
          }
        }

        await client.query(
          `UPDATE sls_pos_sessions SET
             expected_cash_lc = GREATEST(0::NUMERIC, expected_cash_lc - $3::NUMERIC),
             expected_card_lc = GREATEST(0::NUMERIC, expected_card_lc - $4::NUMERIC),
             expected_transfer_lc = GREATEST(0::NUMERIC, expected_transfer_lc - $5::NUMERIC),
             expected_check_lc = GREATEST(0::NUMERIC, expected_check_lc - $6::NUMERIC),
             expected_wht_lc = GREATEST(0::NUMERIC, expected_wht_lc - $7::NUMERIC),
             sales_count = GREATEST(0, sales_count - 1),
             total_sales_lc = GREATEST(0::NUMERIC, total_sales_lc - $8::NUMERIC)
           WHERE company_id = $1 AND session_id = $2`,
          [
            ctx.companyId,
            sessId,
            String(rcp.cash_amount_lc ?? '0'),
            String(rcp.card_amount_lc ?? '0'),
            String(rcp.transfer_amount_lc ?? '0'),
            String(rcp.check_amount_lc ?? '0'),
            String(rcp.wht_iva_amount_lc ?? '0'),
            String(rcp.total_collected_lc ?? '0'),
          ]
        );
      }

      const splitTblChk = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'sls_pos_payment_splits' LIMIT 1`
      );
      if (splitTblChk.rows.length) {
        await client.query(
          `DELETE FROM sls_pos_payment_splits WHERE company_id = $1 AND invoice_doc_entry = $2`,
          [ctx.companyId, docEntry]
        );
      }

      // 1. Restaurar anticipos aplicados (open_draw_amount_doc)
      const dpUsedRes = await client.query(
        `SELECT * FROM sls_invoice_down_payments WHERE company_id = $1 AND invoice_doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      for (const dpUse of dpUsedRes.rows) {
        await client.query(
          `UPDATE sls_down_payments SET
             drawn_total_doc = GREATEST(0::NUMERIC, drawn_total_doc - $3::NUMERIC),
             drawn_total_lc = GREATEST(0::NUMERIC, drawn_total_lc - $4::NUMERIC),
             drawn_tax_doc = GREATEST(0::NUMERIC, drawn_tax_doc - $5::NUMERIC),
             open_draw_amount_doc = open_draw_amount_doc + $3::NUMERIC
           WHERE company_id = $1 AND doc_entry = $2`,
          [
            ctx.companyId,
            Number(dpUse.dp_doc_entry),
            String(dpUse.drawn_gross_doc),
            String(dpUse.drawn_gross_lc),
            String(dpUse.drawn_tax_doc),
          ]
        );
      }

      // 2. Revertir asiento contable de la factura primero para enlazar je_id real al reingreso de stock
      let revInvJeId: number | null = null;
      if (inv.journal_entry_id) {
        const origLines = await client.query(
          `SELECT jel.*, coa.account_code FROM fin_journal_entry_lines jel
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
           WHERE jel.company_id = $1 AND jel.trans_id = $2`,
          [ctx.companyId, Number(inv.journal_entry_id)]
        );
        if (origLines.rows.length) {
          const revJe = await this.finance.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: 13,
              postingDate: isoDate(inv.posting_date),
              dueDate: isoDate(inv.posting_date),
              taxDate: isoDate(inv.posting_date),
              memo: `Anulación Factura #${inv.doc_num}`,
              lines: origLines.rows.map((r) => ({
                accountCode: String(r.account_code),
                bpId: r.bp_id !== null ? Number(r.bp_id) : null,
                debitLC: String(r.credit_lc),
                creditLC: String(r.debit_lc),
              })),
            },
            { bypassBudgetCheck: true, sourceObjType: 13, sourceDocEntry: docEntry }
          );
          revInvJeId = revJe.transId;
          await client.query(
            `UPDATE fin_journal_entry_lines SET bal_due_debit_lc = 0, bal_due_credit_lc = 0
             WHERE company_id = $1 AND trans_id IN ($2, $3)`,
            [ctx.companyId, Number(inv.journal_entry_id), revJe.transId]
          );
        }
      }

      // 3. Reabrir Entregas / Pedidos base y reingresar inventario si factura movió stock
      const lRes = await client.query(
        `SELECT * FROM sls_invoice_lines WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      for (const l of lRes.rows) {
        const bObj = l.base_obj_type !== null ? Number(l.base_obj_type) : null;
        if (bObj === 15 && l.base_doc_entry && l.base_line_num !== null) {
          await client.query(
            `UPDATE sls_delivery_lines SET open_quantity = open_quantity + $4::NUMERIC, line_status = 'OPEN'
             WHERE company_id = $1 AND doc_entry = $2 AND line_num = $3`,
            [ctx.companyId, Number(l.base_doc_entry), Number(l.base_line_num), String(l.quantity)]
          );
          await client.query(
            `UPDATE sls_deliveries SET doc_status = 'OPEN' WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(l.base_doc_entry)]
          );
        } else if (!Boolean(inv.is_reserve_invoice) && bObj !== 15 && l.item_id && String(l.tree_type) !== 'SALES_BOM_PARENT') {
          const lineQty = ErpDecimal.from(String(l.quantity ?? '0'), 6);
          const lineFactor = ErpDecimal.from(String(l.uom_factor ?? '1'), 6);
          const baseStockQty = lineQty.mul(lineFactor.gt(0) ? lineFactor : ErpDecimal.from('1', 6), 6);
          await this.adjustItemStockInTx(client, {
            companyId: ctx.companyId,
            objType: 13,
            docEntry,
            docNum: Number(inv.doc_num),
            lineNum: Number(l.line_num),
            itemId: Number(l.item_id),
            itemCode: String(l.item_code),
            warehouseId: l.warehouse_id !== null && l.warehouse_id !== undefined ? Number(l.warehouse_id) : null,
            warehouseCode: String(l.warehouse_code),
            batchNumber: l.batch_number ? String(l.batch_number) : null,
            userId: ctx.userId,
            deltaOnHand: baseStockQty.toFixed(6),
            deltaCommitted: bObj === 17 ? baseStockQty.toFixed(6) : '0',
            postingDate: isoDate(inv.posting_date),
            jeId: revInvJeId,
            overrideUnitCostLc: String(l.base_cost_unit_lc),
          });
        }
      }

      const upd = await client.query(
        `UPDATE sls_invoices SET
           doc_status = 'CANCELLED', cancel_status = 'CANCELLED_ORIG',
           paid_to_date_lc = CASE WHEN $3::BOOLEAN THEN 0 ELSE paid_to_date_lc END,
           open_amount_lc = 0, updated_at = NOW()
         WHERE company_id = $1 AND doc_entry = $2 RETURNING *`,
        [ctx.companyId, docEntry, receiptRes.rows.length > 0]
      );
      const rgTblChk = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'fin_py_rg90_ledger' LIMIT 1`
      );
      if (rgTblChk.rows.length) {
        await client.query(
          `UPDATE fin_py_rg90_ledger SET status = 'ANULADO'
           WHERE company_id = $1 AND book_type = 'VENTAS'
             AND source_type IN ('SALES_INVOICE', 'SALES_DEBIT_MEMO') AND source_doc_entry = $2`,
          [ctx.companyId, docEntry]
        );
      }
      await client.query(
        `UPDATE bp_master SET account_balance_lc = balance_lc, account_balance_sc = balance_sc
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, Number(inv.bp_id)]
      );
      return this.mapHeaderDocInTx(client, 13, upd.rows[0], 'sls_invoice_lines');
    });
  }

  // --------------------------------------------------------------------------
  // 7. Notas de Crédito de Clientes (ObjType 14)
  // --------------------------------------------------------------------------
  async listCreditMemos(ctx: Mod02Context): Promise<SalesDocHeaderSummaryDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_credit_memos WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 100`,
        [ctx.companyId]
      );
      return this.mapHeaderDocsBatchInTx(client, 14, res.rows, 'sls_credit_memo_lines');
    });
  }

  async createCreditMemo(
    ctx: Mod02Context,
    input: {
      bpId?: number;
      bpCode?: string;
      docType?: 'ITEM' | 'SERVICE';
      postingDate: string;
      currencyCode?: string;
      exchangeRate?: string;
      blanketAgreementId?: number | null;
      timbradoId?: number | null;
      timbradoNumber?: string | null;
      pyVoucherNumber?: string | null;
      establishmentCode?: string;
      emissionPointCode?: string;
      requirePyTimbrado?: boolean;
      creditReason?: string | null;
      priceIncludesTax?: boolean;
      remarks?: string;
      lines: SalesLineInput[];
    }
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    const created = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const bp = await this.resolveBpInTx(client, ctx, {
        bpId: input.bpId,
        bpCode: input.bpCode,
        postingDate: input.postingDate,
        allowLead: false,
      });

      const sysSetRes = await client.query(
        `SELECT use_perpetual_inventory FROM adm_company_settings WHERE company_id = $1`,
        [ctx.companyId]
      );
      const usePerpetual =
        sysSetRes.rows.length > 0
          ? Boolean(sysSetRes.rows[0].use_perpetual_inventory)
          : true;

      const exch = ErpDecimal.from(input.exchangeRate ?? '1', 8);
      const resolved = await this.resolveLinesInTx(client, ctx, {
        bpId: bp.bpId,
        docObjType: 14,
        docType: input.docType ?? 'ITEM',
        postingDate: input.postingDate,
        exchangeRate: exch,
        decimals: settings.decimalsAmounts,
        blanketAgreementId: input.blanketAgreementId,
        expandBom: false,
        priceIncludesTax: input.priceIncludesTax,
        rawLines: input.lines,
      });

      const docNum = await this.nextDocNumInTx(client, 'sls_credit_memos', ctx.companyId);
      const timbradoRes = await this.resolveMod01SalesTimbradoInTx(client, ctx, {
        docTypeCode: 'NCE',
        asOfDate: input.postingDate.slice(0, 10),
        docNum,
        timbradoId: input.timbradoId ?? null,
        timbradoNumber: input.timbradoNumber ?? null,
        pyVoucherNumber: input.pyVoucherNumber ?? null,
        establishmentCode: input.establishmentCode,
        emissionPointCode: input.emissionPointCode,
        requirePyTimbrado: input.requirePyTimbrado,
      });

      const baseInvEntry =
        resolved.lines.find((l) => l.baseObjType === 13 && l.baseDocEntry)?.baseDocEntry ??
        null;

      const hdrIns = await client.query(
        `INSERT INTO sls_credit_memos (
           company_id, series_id, doc_num, doc_type, doc_status,
           timbrado_id, timbrado_number, py_voucher_number, credit_reason,
           bp_id, bp_code, bp_name, posting_date, due_date, tax_date,
           currency_code, exchange_rate, subtotal_doc, tax_total_doc,
           doc_total_doc, doc_total_lc, open_credit_lc, blanket_agreement_id,
           base_obj_type, base_doc_entry, remarks, created_by
         ) VALUES (
           $1, 14, $2, $3, 'OPEN',
           $4, $5, $6, $7,
           $8, $9, $10, $11::DATE, $11::DATE, $11::DATE,
           $12, $13, $14, $15,
           $16, $17, $17, $18, $19, $20, $21, $22
         ) RETURNING *`,
        [
          ctx.companyId,
          docNum,
          input.docType ?? 'ITEM',
          timbradoRes.timbradoId,
          timbradoRes.timbradoNumber,
          timbradoRes.pyVoucherNumber,
          input.creditReason?.trim() || null,
          bp.bpId,
          bp.bpCode,
          bp.bpName,
          input.postingDate,
          input.currencyCode ?? settings.localCurrency,
          exch.toFixed(6),
          resolved.subtotalDoc.toFixed(2),
          resolved.taxTotalDoc.toFixed(2),
          resolved.docTotalDoc.toFixed(2),
          resolved.docTotalLc.toFixed(2),
          resolved.appliedAgreementId,
          baseInvEntry ? 13 : resolved.lines[0]?.baseObjType ?? null,
          baseInvEntry ?? resolved.lines[0]?.baseDocEntry ?? null,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const docEntry = Number(hdrIns.rows[0].doc_entry);

      const netLc = resolved.subtotalDoc.mul(exch, 4).round(settings.decimalsAmounts);
      const taxLc = resolved.taxTotalDoc.mul(exch, 4).round(settings.decimalsAmounts);
      const totLc = netLc.add(taxLc);
      const vatBd = this.computePyVatBreakdown(
        resolved.lines,
        exch,
        settings.decimalsAmounts,
        taxLc
      );

      let restockCogsLc = ErpDecimal.zero(4);
      for (const l of resolved.lines) {
        if (!l.withoutQtyPosting && l.baseObjType !== 16 && l.movesInventory && l.cogsTotalLc.gt(0)) {
          restockCogsLc = restockCogsLc.add(l.cogsTotalLc);
        }
      }

      const jeLines: Array<{
        accountCode: string;
        bpId?: number | null;
        debitLC?: string;
        creditLC?: string;
        lineMemo: string;
      }> = [
        {
          accountCode: '4.1.02.001',
          debitLC: netLc.toFixed(settings.decimalsAmounts),
          lineMemo: `Nota de Crédito #${docNum}`,
        },
        {
          accountCode: bp.controlAccountCode,
          bpId: bp.bpId,
          creditLC: totLc.toFixed(settings.decimalsAmounts),
          lineMemo: `Acreditación Cliente Nota Crédito #${docNum}`,
        },
      ];
      if (vatBd.iva10Lc.gt(0)) {
        jeLines.push({
          accountCode: '2.1.05.001',
          debitLC: vatBd.iva10Lc.toFixed(settings.decimalsAmounts),
          lineMemo: 'Reversión IVA Débito 10%',
        });
      }
      if (vatBd.iva5Lc.gt(0)) {
        jeLines.push({
          accountCode: '2.1.05.002',
          debitLC: vatBd.iva5Lc.toFixed(settings.decimalsAmounts),
          lineMemo: 'Reversión IVA Débito 5%',
        });
      }
      if (usePerpetual && restockCogsLc.gt(0)) {
        jeLines.push({
          accountCode: '1.1.04.001',
          debitLC: restockCogsLc.toFixed(settings.decimalsAmounts),
          lineMemo: 'Reingreso inventario por Nota de Crédito',
        });
        jeLines.push({
          accountCode: '5.1.01.001',
          creditLC: restockCogsLc.toFixed(settings.decimalsAmounts),
          lineMemo: 'Reversión COGS por Nota de Crédito',
        });
      }

      const cmJe = await this.finance.postJournalEntryInTx(
        client,
        ctx,
        {
          transType: 14,
          postingDate: input.postingDate,
          dueDate: input.postingDate,
          taxDate: input.postingDate,
          memo: `Nota de Crédito Clientes #${docNum} - ${bp.bpName}`,
          lines: jeLines,
        },
        { bypassBudgetCheck: true, sourceObjType: 14, sourceDocEntry: docEntry }
      );

      const hasCmExtra = await this.hasLineExtraColumnsInTx(client, 'sls_credit_memo_lines');
      for (const l of resolved.lines) {
        if (!l.withoutQtyPosting && l.baseObjType !== 16 && l.movesInventory && l.itemId && l.itemCode) {
          const baseStockQty = l.quantity.mul(l.uomFactor ?? ErpDecimal.from('1', 6), 6);
          await this.adjustItemStockInTx(client, {
            companyId: ctx.companyId,
            objType: 14,
            docEntry,
            docNum,
            lineNum: l.lineNum,
            itemId: l.itemId,
            itemCode: l.itemCode,
            warehouseId: l.warehouseId ?? null,
            warehouseCode: l.warehouseCode,
            batchId: l.batchId ?? null,
            batchNumber: l.batchNumber ?? null,
            uomCode: l.uomCode ?? null,
            userId: ctx.userId,
            deltaOnHand: baseStockQty.toFixed(6),
            deltaCommitted: '0',
            postingDate: input.postingDate,
            jeId: cmJe.transId,
          });
        }
        if (hasCmExtra) {
          await client.query(
            `INSERT INTO sls_credit_memo_lines (
               doc_entry, line_num, company_id, item_id, item_code, description, warehouse_code,
               quantity, unit_price, tax_code, tax_rate_pct, line_total_doc, tax_amount_doc,
               without_qty_posting, unit_cost_lc, base_obj_type, base_doc_entry, base_line_num,
               uom_factor, warehouse_id, batch_number
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
            [
              docEntry,
              l.lineNum,
              ctx.companyId,
              l.itemId,
              l.itemCode,
              l.description,
              l.warehouseCode,
              l.quantity.toFixed(6),
              l.unitPrice.toFixed(6),
              l.taxCode,
              l.taxRatePct.toFixed(2),
              l.lineTotalDoc.toFixed(2),
              l.taxAmountDoc.toFixed(2),
              l.withoutQtyPosting,
              l.unitCostLc.toFixed(6),
              l.baseObjType,
              l.baseDocEntry,
              l.baseLineNum,
              (l.uomFactor ?? ErpDecimal.from('1', 6)).toFixed(6),
              l.warehouseId ?? null,
              l.batchNumber ?? null,
            ]
          );
        } else {
          await client.query(
            `INSERT INTO sls_credit_memo_lines (
               doc_entry, line_num, company_id, item_id, item_code, description, warehouse_code,
               quantity, unit_price, tax_code, tax_rate_pct, line_total_doc, tax_amount_doc,
               without_qty_posting, unit_cost_lc, base_obj_type, base_doc_entry, base_line_num
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
            [
              docEntry,
              l.lineNum,
              ctx.companyId,
              l.itemId,
              l.itemCode,
              l.description,
              l.warehouseCode,
              l.quantity.toFixed(6),
              l.unitPrice.toFixed(6),
              l.taxCode,
              l.taxRatePct.toFixed(2),
              l.lineTotalDoc.toFixed(2),
              l.taxAmountDoc.toFixed(2),
              l.withoutQtyPosting,
              l.unitCostLc.toFixed(6),
              l.baseObjType,
              l.baseDocEntry,
              l.baseLineNum,
            ]
          );
        }
      }

      // Reconciliación interna automática contra Factura base si existe saldo abierto
      let autoReconId: number | null = null;
      if (baseInvEntry) {
        const invRes = await client.query(
          `SELECT doc_entry, journal_entry_id, open_amount_lc FROM sls_invoices
           WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
          [ctx.companyId, baseInvEntry]
        );
        if (invRes.rows.length && invRes.rows[0].journal_entry_id) {
          const invOpenLc = ErpDecimal.from(String(invRes.rows[0].open_amount_lc), 4);
          const toApplyLc = totLc.lte(invOpenLc) ? totLc : invOpenLc;
          if (toApplyLc.gt(0)) {
            const invJeLine = await client.query(
              `SELECT line_id, short_name FROM fin_journal_entry_lines
               WHERE company_id = $1 AND trans_id = $2 AND bp_id = $3 AND bal_due_debit_lc > 0 LIMIT 1`,
              [ctx.companyId, Number(invRes.rows[0].journal_entry_id), bp.bpId]
            );
            const cmJeLine = await client.query(
              `SELECT line_id, short_name FROM fin_journal_entry_lines
               WHERE company_id = $1 AND trans_id = $2 AND bp_id = $3 AND bal_due_credit_lc > 0 LIMIT 1`,
              [ctx.companyId, cmJe.transId, bp.bpId]
            );
            if (invJeLine.rows.length && cmJeLine.rows.length) {
              const reconHdr = await client.query(
                `INSERT INTO fin_internal_reconciliations (
                   company_id, recon_type, entity_type, bp_id, recon_date, currency_code, total_reconciled_lc, created_by
                 ) VALUES ($1, 'CREDIT_MEMO', 'BP', $2, $3::DATE, $4, $5, $6) RETURNING recon_num`,
                [
                  ctx.companyId,
                  bp.bpId,
                  input.postingDate,
                  settings.localCurrency,
                  toApplyLc.toFixed(4),
                  ctx.userId,
                ]
              );
              autoReconId = Number(reconHdr.rows[0].recon_num);
              await client.query(
                `INSERT INTO fin_internal_reconciliation_lines (
                   recon_num, line_seq, company_id, trans_id, trans_line_id, short_name, is_credit, recon_sum_lc
                 ) VALUES
                   ($1, 1, $2, $3, $4, $5, FALSE, $8),
                   ($1, 2, $2, $6, $7, $5, TRUE, $8)`,
                [
                  autoReconId,
                  ctx.companyId,
                  Number(invRes.rows[0].journal_entry_id),
                  Number(invJeLine.rows[0].line_id),
                  String(invJeLine.rows[0].short_name),
                  cmJe.transId,
                  Number(cmJeLine.rows[0].line_id),
                  toApplyLc.toFixed(4),
                ]
              );
              await client.query(
                `UPDATE fin_journal_entry_lines SET bal_due_debit_lc = GREATEST(0::NUMERIC, bal_due_debit_lc - $4::NUMERIC)
                 WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
                [ctx.companyId, Number(invRes.rows[0].journal_entry_id), Number(invJeLine.rows[0].line_id), toApplyLc.toFixed(4)]
              );
              await client.query(
                `UPDATE fin_journal_entry_lines SET bal_due_credit_lc = GREATEST(0::NUMERIC, bal_due_credit_lc - $4::NUMERIC)
                 WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
                [ctx.companyId, cmJe.transId, Number(cmJeLine.rows[0].line_id), toApplyLc.toFixed(4)]
              );
              const invRemain = invOpenLc.sub(toApplyLc);
              await client.query(
                `UPDATE sls_invoices SET
                   paid_to_date_lc = paid_to_date_lc + $3::NUMERIC,
                   open_amount_lc = $4::erp_amount,
                   doc_status = CASE WHEN $5 THEN 'CLOSED' ELSE doc_status END
                 WHERE company_id = $1 AND doc_entry = $2`,
                [ctx.companyId, baseInvEntry, toApplyLc.toFixed(2), invRemain.toFixed(2), invRemain.lte(0)]
              );
              const cmRemain = totLc.sub(toApplyLc);
              await client.query(
                `UPDATE sls_credit_memos SET
                   applied_to_inv_lc = $3::erp_amount,
                   open_credit_lc = $4::erp_amount,
                   doc_status = CASE WHEN $5 THEN 'CLOSED' ELSE 'OPEN' END
                 WHERE company_id = $1 AND doc_entry = $2`,
                [ctx.companyId, docEntry, toApplyLc.toFixed(2), cmRemain.toFixed(2), cmRemain.lte(0)]
              );
            }
          }
        }
      }

      await client.query(
        `UPDATE sls_credit_memos SET journal_entry_id = $3, auto_reconciled_recon_id = $4
         WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry, cmJe.transId, autoReconId]
      );
      await client.query(
        `UPDATE bp_master SET account_balance_lc = balance_lc, account_balance_sc = balance_sc
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, bp.bpId]
      );

      if (resolved.appliedAgreementId) {
        await client.query(
          `UPDATE bp_blanket_agreement_fulfillments
           SET doc_entry = $3
           WHERE company_id = $1 AND agreement_id = $2 AND doc_obj_type = 14 AND doc_entry = 0`,
          [ctx.companyId, resolved.appliedAgreementId, docEntry]
        );
      }

      await this.syncSalesDocToRg90InTx(client, ctx, {
        docEntry,
        docNum,
        sourceType: 'SALES_CREDIT_MEMO',
        voucherTypeCode: '110',
        bpTaxId: bp.taxId,
        bpName: bp.bpName,
        timbradoNumber: timbradoRes.timbradoNumber,
        voucherNumber: timbradoRes.pyVoucherNumber,
        issueDate: input.postingDate.slice(0, 10),
        saleCondition: 'CONTADO',
        gravado10Lc: vatBd.gravado10Lc,
        iva10Lc: vatBd.iva10Lc,
        gravado5Lc: vatBd.gravado5Lc,
        iva5Lc: vatBd.iva5Lc,
        exentoLc: vatBd.exentoLc,
        totalLc: totLc,
      });

      const finalRow = await client.query(
        `SELECT * FROM sls_credit_memos WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      return this.mapHeaderDocInTx(client, 14, finalRow.rows[0], 'sls_credit_memo_lines');
    });

    const sifenDocument = await this.tryAutoEmitSifenPostCommit(ctx, {
      sourceObjType: 14,
      sourceDocEntry: created.docEntry,
      docTypeCode: 'NCE',
      timbradoId: created.timbradoId,
      timbradoNumber: created.timbradoNumber,
    });
    return sifenDocument ? { ...created, sifenDocument } : created;
  }

  async cancelCreditMemo(ctx: Mod02Context, docEntry: number): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cmRes = await client.query(
        `SELECT * FROM sls_credit_memos WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!cmRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_CREDIT_MEMO_NOT_FOUND', `Nota de Crédito #${docEntry} no encontrada.`);
      }
      const cm = cmRes.rows[0];
      if (String(cm.doc_status) === 'CANCELLED') {
        throw new Mod05ApiError(409, 'SLS_ALREADY_CANCELLED', 'La Nota de Crédito ya fue cancelada.');
      }

      let revCmJeId: number | null = null;
      if (cm.journal_entry_id) {
        const cmTransId = Number(cm.journal_entry_id);
        const reconLinksRes = await client.query(
          `SELECT rl.recon_num
           FROM fin_internal_reconciliation_lines rl
           JOIN fin_internal_reconciliations r ON r.company_id = rl.company_id AND r.recon_num = rl.recon_num
           WHERE rl.company_id = $1 AND rl.trans_id = $2 AND r.is_cancelled = FALSE`,
          [ctx.companyId, cmTransId]
        );
        const reconNums = Array.from(
          new Set(reconLinksRes.rows.map((r) => Number(r.recon_num)))
        );
        for (const rNum of reconNums) {
          const peersRes = await client.query(
            `SELECT trans_id, trans_line_id, is_credit, recon_sum_lc
             FROM fin_internal_reconciliation_lines
             WHERE company_id = $1 AND recon_num = $2 AND trans_id <> $3`,
            [ctx.companyId, rNum, cmTransId]
          );
          for (const pr of peersRes.rows) {
            const pTransId = Number(pr.trans_id);
            const pLineId = Number(pr.trans_line_id);
            const rSum = ErpDecimal.from(String(pr.recon_sum_lc ?? '0'), 2);
            if (!Boolean(pr.is_credit) && rSum.gt(0)) {
              await client.query(
                `UPDATE fin_journal_entry_lines
                 SET bal_due_debit_lc = bal_due_debit_lc + $4::NUMERIC
                 WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
                [ctx.companyId, pTransId, pLineId, rSum.toFixed(2)]
              );
              await client.query(
                `UPDATE sls_invoices
                 SET paid_to_date_lc = GREATEST(0::NUMERIC, paid_to_date_lc - $3::NUMERIC),
                     open_amount_lc = LEAST(doc_total_lc, open_amount_lc + $3::NUMERIC),
                     doc_status = 'OPEN',
                     updated_at = NOW()
                 WHERE company_id = $1 AND journal_entry_id = $2`,
                [ctx.companyId, pTransId, rSum.toFixed(2)]
              );
            }
          }
          await client.query(
            `UPDATE fin_internal_reconciliations SET is_cancelled = TRUE WHERE company_id = $1 AND recon_num = $2`,
            [ctx.companyId, rNum]
          );
        }

        const origLines = await client.query(
          `SELECT jel.*, coa.account_code
           FROM fin_journal_entry_lines jel
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
           WHERE jel.company_id = $1 AND jel.trans_id = $2`,
          [ctx.companyId, cmTransId]
        );
        if (origLines.rows.length) {
          const revJe = await this.finance.postJournalEntryInTx(
            client,
            ctx,
            {
              transType: 14,
              postingDate: isoDate(cm.posting_date),
              dueDate: isoDate(cm.posting_date),
              taxDate: isoDate(cm.posting_date),
              memo: `Anulación Nota de Crédito #${cm.doc_num}`,
              lines: origLines.rows.map((r) => ({
                accountCode: String(r.account_code),
                bpId: r.bp_id !== null ? Number(r.bp_id) : null,
                debitLC: String(r.credit_lc),
                creditLC: String(r.debit_lc),
              })),
            },
            { bypassBudgetCheck: true, sourceObjType: 14, sourceDocEntry: docEntry }
          );
          revCmJeId = revJe.transId;
          await client.query(
            `UPDATE fin_journal_entry_lines SET bal_due_debit_lc = 0, bal_due_credit_lc = 0
             WHERE company_id = $1 AND trans_id IN ($2, $3)`,
            [ctx.companyId, cmTransId, revJe.transId]
          );
        }
      }

      const cmLinesRes = await client.query(
        `SELECT * FROM sls_credit_memo_lines WHERE company_id = $1 AND doc_entry = $2 ORDER BY line_num ASC`,
        [ctx.companyId, docEntry]
      );
      for (const l of cmLinesRes.rows) {
        if (
          !Boolean(l.without_qty_posting) &&
          Number(l.base_obj_type) !== 16 &&
          l.item_id &&
          String(l.tree_type ?? 'NONE') !== 'SALES_BOM_PARENT'
        ) {
          const lineQty = ErpDecimal.from(String(l.quantity ?? '0'), 6);
          const lineFactor = ErpDecimal.from(String(l.uom_factor ?? '1'), 6);
          const baseStockQty = lineQty.mul(lineFactor.gt(0) ? lineFactor : ErpDecimal.from('1', 6), 6);
          if (baseStockQty.gt(0)) {
            await this.adjustItemStockInTx(client, {
              companyId: ctx.companyId,
              objType: 14,
              docEntry,
              docNum: Number(cm.doc_num),
              lineNum: Number(l.line_num),
              itemId: Number(l.item_id),
              itemCode: String(l.item_code),
              warehouseId: l.warehouse_id !== null && l.warehouse_id !== undefined ? Number(l.warehouse_id) : null,
              warehouseCode: String(l.warehouse_code ?? 'WH-01'),
              batchNumber: l.batch_number ? String(l.batch_number) : null,
              userId: ctx.userId,
              deltaOnHand: `-${baseStockQty.toFixed(6)}`,
              deltaCommitted: '0',
              postingDate: isoDate(cm.posting_date),
              jeId: revCmJeId,
              overrideUnitCostLc: l.unit_cost_lc !== undefined && l.unit_cost_lc !== null ? String(l.unit_cost_lc) : undefined,
            });
          }
        }
      }

      const upd = await client.query(
        `UPDATE sls_credit_memos
         SET doc_status = 'CANCELLED', cancel_status = 'CANCELLED_ORIG',
             open_credit_lc = 0, applied_to_inv_lc = 0
         WHERE company_id = $1 AND doc_entry = $2 RETURNING *`,
        [ctx.companyId, docEntry]
      );
      const rgTblChk = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'fin_py_rg90_ledger' LIMIT 1`
      );
      if (rgTblChk.rows.length) {
        await client.query(
          `UPDATE fin_py_rg90_ledger SET status = 'ANULADO'
           WHERE company_id = $1 AND book_type = 'VENTAS'
             AND source_type = 'SALES_CREDIT_MEMO' AND source_doc_entry = $2`,
          [ctx.companyId, docEntry]
        );
      }
      await client.query(
        `UPDATE bp_master SET account_balance_lc = balance_lc, account_balance_sc = balance_sc
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, Number(cm.bp_id)]
      );
      return this.mapHeaderDocInTx(client, 14, upd.rows[0], 'sls_credit_memo_lines');
    });
  }

  // --------------------------------------------------------------------------
  // 8. Grafo DAG de Relaciones Documentales (Relationship Map)
  // --------------------------------------------------------------------------
  async getRelationshipMap(
    ctx: Mod02Context,
    objType: number,
    docEntry: number
  ): Promise<SalesRelationshipMapDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const relsRes = await client.query(
        `SELECT * FROM sls_document_relations WHERE company_id = $1 ORDER BY relation_id ASC`,
        [ctx.companyId]
      );
      const rootKey = `${objType}:${docEntry}`;
      const visited = new Set<string>([rootKey]);
      const adjEdges: Array<{ fromKey: string; toKey: string; relationType: string }> = [];
      let expanded = true;
      while (expanded) {
        expanded = false;
        for (const r of relsRes.rows) {
          const fromKey = `${Number(r.base_obj_type)}:${Number(r.base_doc_entry)}`;
          const toKey = `${Number(r.target_obj_type)}:${Number(r.target_doc_entry)}`;
          if (visited.has(fromKey) && !visited.has(toKey)) {
            visited.add(toKey);
            expanded = true;
          } else if (visited.has(toKey) && !visited.has(fromKey)) {
            visited.add(fromKey);
            expanded = true;
          }
        }
      }
      for (const r of relsRes.rows) {
        const fromKey = `${Number(r.base_obj_type)}:${Number(r.base_doc_entry)}`;
        const toKey = `${Number(r.target_obj_type)}:${Number(r.target_doc_entry)}`;
        if (visited.has(fromKey) || visited.has(toKey)) {
          adjEdges.push({
            fromKey,
            toKey,
            relationType: String(r.relation_type),
          });
        }
      }

      const tblInfo: Record<number, { table: string; label: string }> = {
        23: { table: 'sls_quotations', label: 'Oferta de Venta' },
        17: { table: 'sls_orders', label: 'Pedido de Venta' },
        15: { table: 'sls_deliveries', label: 'Entrega' },
        234000031: { table: 'sls_return_requests', label: 'Solicitud Devolución' },
        16: { table: 'sls_returns', label: 'Devolución' },
        13: { table: 'sls_invoices', label: 'Factura de Clientes' },
        14: { table: 'sls_credit_memos', label: 'Nota de Crédito' },
      };

      const nodes: SalesRelationshipMapDto['nodes'] = [];
      for (const key of Array.from(visited)) {
        const [otStr, deStr] = key.split(':');
        const ot = Number(otStr);
        const de = Number(deStr);
        const info = tblInfo[ot];
        if (!info) continue;
        const r = await client.query(
          `SELECT doc_num, doc_status, doc_total_lc FROM ${info.table} WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, de]
        );
        if (r.rows.length) {
          nodes.push({
            key,
            objType: ot,
            docEntry: de,
            docNum: Number(r.rows[0].doc_num),
            label: `${info.label} #${r.rows[0].doc_num}`,
            status: String(r.rows[0].doc_status),
            docTotalLc: String(r.rows[0].doc_total_lc),
          });
        }
      }
      return { rootObjType: objType, rootDocEntry: docEntry, nodes, edges: adjEdges };
    });
  }

  // --------------------------------------------------------------------------
  // 9. Asistente de Generación Masiva de Documentos (con SAVEPOINT por grupo)
  // --------------------------------------------------------------------------
  async runDocumentGenerationWizard(
    ctx: Mod02Context,
    input: {
      runName?: string;
      sourceObjType: 23 | 17 | 15;
      targetObjType: 17 | 15 | 13;
      consolidationMode?:
        | 'NO_CONSOLIDATION'
        | 'BY_BP'
        | 'BY_BP_PAYMENT_TERMS'
        | 'BY_BP_SHIP_TO';
      sourceDocEntries: number[];
      postingDate: string;
      dryRun?: boolean;
    }
  ): Promise<DocGenerationRunDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    const mode = input.consolidationMode ?? 'BY_BP';
    const srcTblMap: Record<number, { hdr: string; line: string }> = {
      23: { hdr: 'sls_quotations', line: 'sls_quotation_lines' },
      17: { hdr: 'sls_orders', line: 'sls_order_lines' },
      15: { hdr: 'sls_deliveries', line: 'sls_delivery_lines' },
    };
    const srcInfo = srcTblMap[input.sourceObjType];

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hdrsRes = await client.query(
        `SELECT * FROM ${srcInfo.hdr}
         WHERE company_id = $1 AND doc_entry = ANY($2::BIGINT[]) AND doc_status = 'OPEN'
         ORDER BY doc_entry ASC`,
        [ctx.companyId, input.sourceDocEntries]
      );

      // Agrupar por clave obligatoria de ruptura + modo consolidación
      const groups = new Map<
        string,
        {
          bpId: number;
          bpCode: string;
          currencyCode: string;
          docEntries: number[];
          lines: SalesLineInput[];
        }
      >();

      for (const h of hdrsRes.rows) {
        const bpId = Number(h.bp_id);
        const bpCode = String(h.bp_code);
        const curr = String(h.currency_code).trim();
        const key =
          mode === 'NO_CONSOLIDATION'
            ? `${h.doc_entry}`
            : mode === 'BY_BP_PAYMENT_TERMS'
              ? `${bpId}:${curr}:${h.payment_terms_id ?? 0}`
              : `${bpId}:${curr}`;
        const grp = groups.get(key) ?? {
          bpId,
          bpCode,
          currencyCode: curr,
          docEntries: [],
          lines: [],
        };
        grp.docEntries.push(Number(h.doc_entry));
        const lRes = await client.query(
          `SELECT * FROM ${srcInfo.line}
           WHERE company_id = $1 AND doc_entry = $2 AND open_quantity > 0
           ORDER BY line_num ASC`,
          [ctx.companyId, Number(h.doc_entry)]
        );
        for (const l of lRes.rows) {
          grp.lines.push({
            baseObjType: input.sourceObjType,
            baseDocEntry: Number(h.doc_entry),
            baseLineNum: Number(l.line_num),
            quantity: String(l.open_quantity),
          });
        }
        groups.set(key, grp);
      }

      const results: DocGenerationRunDto['results'] = [];
      let createdCount = 0;
      let errorCount = 0;
      const groupList = Array.from(groups.values());

      for (let idx = 0; idx < groupList.length; idx++) {
        const grp = groupList[idx];
        if (!grp.lines.length) continue;

        if (input.dryRun) {
          results.push({
            bpId: grp.bpId,
            bpCode: grp.bpCode,
            sourceDocEntries: grp.docEntries,
            targetDocEntry: null,
            targetDocNum: null,
            status: 'SIMULATED',
          });
          continue;
        }

        const spName = `wizard_grp_${idx}`;
        await client.query(`SAVEPOINT ${spName}`);
        try {
          let createdDoc: SalesDocHeaderSummaryDto;
          if (input.targetObjType === 13) {
            const invRes = await this.createInvoiceInTx(client, ctx, {
              bpId: grp.bpId,
              postingDate: input.postingDate,
              currencyCode: grp.currencyCode,
              enforceCreditLimit: true,
              remarks: `Generado por Asistente Lote (${grp.docEntries.join(',')})`,
              lines: grp.lines,
            });
            createdDoc = invRes.dto;
          } else {
            throw new Mod05ApiError(422, 'SLS_WIZARD_UNSUPPORTED', 'Use targetObjType 13 en lote consolidado o endpoints dedicados.');
          }
          await client.query(`RELEASE SAVEPOINT ${spName}`);
          createdCount += 1;
          results.push({
            bpId: grp.bpId,
            bpCode: grp.bpCode,
            sourceDocEntries: grp.docEntries,
            targetDocEntry: createdDoc.docEntry,
            targetDocNum: createdDoc.docNum,
            status: 'CREATED',
          });
        } catch (err) {
          await client.query(`ROLLBACK TO SAVEPOINT ${spName}`);
          await client.query(`RELEASE SAVEPOINT ${spName}`);
          errorCount += 1;
          results.push({
            bpId: grp.bpId,
            bpCode: grp.bpCode,
            sourceDocEntries: grp.docEntries,
            targetDocEntry: null,
            targetDocNum: null,
            status: 'ERROR',
            errorCode: err instanceof Mod05ApiError ? err.code : 'WIZARD_GROUP_ERROR',
            errorMessage: err instanceof Error ? err.message : 'Error generando documento consolidado.',
          });
        }
      }

      const finalStatus: DocGenerationRunDto['status'] = input.dryRun
        ? 'SIMULATED'
        : errorCount === 0
          ? 'EXECUTED'
          : createdCount > 0
            ? 'PARTIAL_FAILURE'
            : 'FAILED';

      const runIns = await client.query(
        `INSERT INTO sls_doc_generation_runs (
           company_id, run_name, source_obj_type, target_obj_type, consolidation_mode,
           posting_date, tax_date, status, source_docs_count, target_docs_created,
           results_json, executed_by
         ) VALUES ($1, $2, $3, $4, $5, $6::DATE, $6::DATE, $7, $8, $9, $10::JSONB, $11)
         RETURNING run_id`,
        [
          ctx.companyId,
          input.runName ?? `Lote ${input.sourceObjType}->${input.targetObjType}`,
          input.sourceObjType,
          input.targetObjType,
          mode,
          input.postingDate,
          finalStatus,
          hdrsRes.rows.length,
          createdCount,
          JSON.stringify(results),
          ctx.userId,
        ]
      );

      return {
        runId: Number(runIns.rows[0].run_id),
        runName: input.runName ?? `Lote ${input.sourceObjType}->${input.targetObjType}`,
        sourceObjType: input.sourceObjType,
        targetObjType: input.targetObjType,
        consolidationMode: mode,
        postingDate: input.postingDate,
        status: finalStatus,
        sourceDocsCount: hdrsRes.rows.length,
        targetDocsCreated: createdCount,
        results,
      };
    });
  }

  // --------------------------------------------------------------------------
  // 10. Transacciones Periódicas, Borradores (ObjType 112) e Informes Ventas
  // --------------------------------------------------------------------------
  async listRecurringTemplates(ctx: Mod02Context): Promise<
    Array<{
      templateId: number;
      code: string;
      description: string;
      targetObjType: number;
      bpCode: string;
      bpName: string;
      frequency: string;
      nextExecutionDate: string;
      executionCount: number;
      isActive: boolean;
    }>
  > {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_recurring_templates WHERE company_id = $1 ORDER BY template_id DESC`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        templateId: Number(r.template_id),
        code: String(r.code),
        description: String(r.description),
        targetObjType: Number(r.target_obj_type),
        bpCode: String(r.bp_code),
        bpName: String(r.bp_name),
        frequency: String(r.frequency),
        nextExecutionDate: isoDate(r.next_execution_date),
        executionCount: Number(r.execution_count),
        isActive: Boolean(r.is_active),
      }));
    });
  }

  async createRecurringTemplate(
    ctx: Mod02Context,
    input: {
      code: string;
      description: string;
      targetObjType?: 23 | 17 | 15 | 13;
      bpCode: string;
      frequency?: string;
      nextExecutionDate: string;
      lines: SalesLineInput[];
    }
  ) {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bpRes = await client.query(
        `SELECT bp_id, bp_code, bp_name FROM bp_master WHERE company_id = $1 AND bp_code = $2`,
        [ctx.companyId, input.bpCode.trim()]
      );
      if (!bpRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_BP_NOT_FOUND', `Cliente '${input.bpCode}' no encontrado.`);
      }
      const bp = bpRes.rows[0];
      const res = await client.query(
        `INSERT INTO sls_recurring_templates (
           company_id, code, description, target_obj_type, bp_id, bp_code, bp_name,
           frequency, next_execution_date, template_payload, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::DATE, $10::JSONB, $11)
         ON CONFLICT (company_id, code) DO UPDATE SET
           description = EXCLUDED.description,
           next_execution_date = EXCLUDED.next_execution_date,
           template_payload = EXCLUDED.template_payload
         RETURNING *`,
        [
          ctx.companyId,
          input.code.trim().toUpperCase(),
          input.description.trim(),
          input.targetObjType ?? 13,
          Number(bp.bp_id),
          String(bp.bp_code),
          String(bp.bp_name),
          input.frequency ?? 'MONTHLY',
          input.nextExecutionDate,
          JSON.stringify({ lines: input.lines }),
          ctx.userId,
        ]
      );
      const r = res.rows[0];
      return {
        templateId: Number(r.template_id),
        code: String(r.code),
        description: String(r.description),
        targetObjType: Number(r.target_obj_type),
        bpCode: String(r.bp_code),
        bpName: String(r.bp_name),
        frequency: String(r.frequency),
        nextExecutionDate: isoDate(r.next_execution_date),
        executionCount: Number(r.execution_count),
        isActive: Boolean(r.is_active),
      };
    });
  }

  async executeRecurringTemplates(ctx: Mod02Context, executionDate: string) {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const dueRes = await client.query(
        `SELECT * FROM sls_recurring_templates
         WHERE company_id = $1 AND is_active = TRUE AND next_execution_date <= $2::DATE
         FOR UPDATE`,
        [ctx.companyId, executionDate]
      );
      const createdDocs: number[] = [];
      for (const tpl of dueRes.rows) {
        const payload = (tpl.template_payload ?? {}) as { lines?: SalesLineInput[] };
        const inv = await this.createInvoiceInTx(client, ctx, {
          bpId: Number(tpl.bp_id),
          docType: payload.lines?.[0]?.itemCode ? 'ITEM' : 'SERVICE',
          postingDate: executionDate,
          remarks: `Transacción Periódica ${tpl.code}`,
          lines: payload.lines ?? [{ description: String(tpl.description), quantity: '1', unitPrice: '100000' }],
        });
        createdDocs.push(inv.dto.docEntry);
        await client.query(
          `UPDATE sls_recurring_templates SET
             execution_count = execution_count + 1,
             last_executed_doc_entry = $3,
             next_execution_date = (next_execution_date + INTERVAL '1 month')::DATE
           WHERE company_id = $1 AND template_id = $2`,
          [ctx.companyId, Number(tpl.template_id), inv.dto.docEntry]
        );
      }
      return { executedCount: createdDocs.length, createdDocEntries: createdDocs };
    });
  }

  async listDrafts(ctx: Mod02Context) {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_drafts WHERE company_id = $1 ORDER BY draft_entry DESC LIMIT 100`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        draftEntry: Number(r.draft_entry),
        docNum: Number(r.doc_num),
        targetObjType: Number(r.target_obj_type),
        bpId: Number(r.bp_id),
        bpCode: String(r.bp_code),
        bpName: String(r.bp_name),
        postingDate: isoDate(r.posting_date),
        currencyCode: String(r.currency_code).trim(),
        docTotalDoc: String(r.doc_total_doc),
        status: String(r.status),
        generatedDocEntry:
          r.generated_doc_entry !== null ? Number(r.generated_doc_entry) : null,
      }));
    });
  }

  async createDraft(
    ctx: Mod02Context,
    input: {
      targetObjType: 23 | 17 | 15 | 13 | 14;
      bpCode: string;
      postingDate: string;
      currencyCode?: string;
      lines: SalesLineInput[];
    }
  ) {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const bp = await this.resolveBpInTx(client, ctx, {
        bpCode: input.bpCode,
        postingDate: input.postingDate,
        allowLead: true,
      });
      const resolved = await this.resolveLinesInTx(client, ctx, {
        bpId: bp.bpId,
        docObjType: 112,
        docType: 'ITEM',
        postingDate: input.postingDate,
        exchangeRate: ErpDecimal.from('1', 8),
        decimals: settings.decimalsAmounts,
        expandBom: false,
        rawLines: input.lines,
      });
      const docNum = await this.nextDocNumInTx(client, 'sls_drafts', ctx.companyId);
      const res = await client.query(
        `INSERT INTO sls_drafts (
           company_id, doc_num, target_obj_type, bp_id, bp_code, bp_name,
           posting_date, currency_code, doc_total_doc, status, payload_json, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::DATE, $8, $9, 'DRAFT', $10::JSONB, $11)
         RETURNING *`,
        [
          ctx.companyId,
          docNum,
          input.targetObjType,
          bp.bpId,
          bp.bpCode,
          bp.bpName,
          input.postingDate,
          input.currencyCode ?? settings.localCurrency,
          resolved.docTotalDoc.toFixed(2),
          JSON.stringify(input),
          ctx.userId,
        ]
      );
      const r = res.rows[0];
      return {
        draftEntry: Number(r.draft_entry),
        docNum: Number(r.doc_num),
        targetObjType: Number(r.target_obj_type),
        bpCode: String(r.bp_code),
        bpName: String(r.bp_name),
        docTotalDoc: String(r.doc_total_doc),
        status: String(r.status),
      };
    });
  }

  async runSalesReport(
    ctx: Mod02Context,
    reportType:
      | 'sales-analysis'
      | 'open-items'
      | 'backorder'
      | 'gross-profit'
      | 'sales-tax-book'
  ): Promise<unknown> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (reportType === 'sales-analysis') {
        const res = await client.query(
          `SELECT bp_code, bp_name, COUNT(*)::INT AS invoice_count,
                  COALESCE(SUM(doc_total_lc), 0)::erp_amount AS total_sales_lc,
                  COALESCE(SUM(gross_profit_total_lc), 0)::erp_amount AS total_gp_lc
           FROM sls_invoices
           WHERE company_id = $1 AND doc_status <> 'CANCELLED'
           GROUP BY bp_code, bp_name
           ORDER BY total_sales_lc DESC`,
          [ctx.companyId]
        );
        return { reportType, items: res.rows };
      }

      if (reportType === 'open-items') {
        const [orders, deliveries, invoices] = await Promise.all([
          client.query(
            `SELECT 17 AS obj_type, doc_entry, doc_num, bp_code, bp_name, posting_date, due_date, doc_total_lc
             FROM sls_orders WHERE company_id = $1 AND doc_status = 'OPEN'`,
            [ctx.companyId]
          ),
          client.query(
            `SELECT 15 AS obj_type, doc_entry, doc_num, bp_code, bp_name, posting_date, due_date, doc_total_lc
             FROM sls_deliveries WHERE company_id = $1 AND doc_status = 'OPEN'`,
            [ctx.companyId]
          ),
          client.query(
            `SELECT 13 AS obj_type, doc_entry, doc_num, bp_code, bp_name, posting_date, due_date, open_amount_lc AS doc_total_lc
             FROM sls_invoices WHERE company_id = $1 AND doc_status = 'OPEN'`,
            [ctx.companyId]
          ),
        ]);
        return {
          reportType,
          items: [...orders.rows, ...deliveries.rows, ...invoices.rows],
        };
      }

      if (reportType === 'backorder') {
        const res = await client.query(
          `SELECT o.doc_num, o.bp_code, o.bp_name, o.posting_date, o.due_date,
                  ol.item_code, ol.description, ol.quantity, ol.open_quantity,
                  COALESCE(it.qty_on_hand, 0) AS on_hand
           FROM sls_order_lines ol
           JOIN sls_orders o ON o.doc_entry = ol.doc_entry
           LEFT JOIN demo_items it ON it.item_id = ol.item_id
           WHERE o.company_id = $1 AND o.doc_status = 'OPEN' AND ol.open_quantity > 0
           ORDER BY o.due_date ASC, o.doc_num ASC`,
          [ctx.companyId]
        );
        return { reportType, items: res.rows };
      }

      if (reportType === 'gross-profit') {
        const res = await client.query(
          `SELECT inv.doc_num, inv.bp_code, inv.bp_name, inv.posting_date,
                  inv.doc_total_lc, inv.gross_profit_total_lc
           FROM sls_invoices inv
           WHERE inv.company_id = $1 AND inv.doc_status <> 'CANCELLED'
           ORDER BY inv.doc_entry DESC`,
          [ctx.companyId]
        );
        return { reportType, items: res.rows };
      }

      // sales-tax-book (Libro IVA Ventas)
      const taxRes = await client.query(
        `SELECT doc_num, bp_code, bp_name, bp_tax_id, posting_date, tax_date,
                py_doc_type_code, timbrado_number, py_voucher_number, py_sale_condition,
                currency_code, subtotal_doc, tax_total_doc, doc_total_lc, edocument_uuid
         FROM sls_invoices
         WHERE company_id = $1 AND doc_status <> 'CANCELLED'
         ORDER BY posting_date DESC, doc_num DESC`,
        [ctx.companyId]
      );
      return { reportType: 'sales-tax-book', items: taxRes.rows };
    });
  }

  // --------------------------------------------------------------------------
  // 11. Paraguay 2026: Notas de Débito (NDE), POS Cierre Z, Cobranzas y Remisión
  // --------------------------------------------------------------------------
  async listDebitMemos(ctx: Mod02Context): Promise<SalesDocHeaderSummaryDto[]> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_invoices
         WHERE company_id = $1 AND py_doc_type_code = 'NDE'
         ORDER BY doc_entry DESC LIMIT 100`,
        [ctx.companyId]
      );
      return this.mapHeaderDocsBatchInTx(client, 13, res.rows, 'sls_invoice_lines');
    });
  }

  async createDebitMemo(
    ctx: Mod02Context,
    input: {
      bpId?: number;
      bpCode?: string;
      baseInvoiceDocEntry?: number | null;
      postingDate: string;
      dueDate?: string;
      currencyCode?: string;
      exchangeRate?: string;
      reason: string;
      timbradoId?: number | null;
      timbradoNumber?: string | null;
      pyVoucherNumber?: string | null;
      establishmentCode?: string;
      emissionPointCode?: string;
      requirePyTimbrado?: boolean;
      remarks?: string;
      lines: Array<{
        description: string;
        quantity?: string | number;
        unitPrice: string | number;
        taxCode?: 'IVA10' | 'IVA5' | 'EXENTA' | string;
        accountCode?: string;
      }>;
    }
  ): Promise<SalesDocHeaderSummaryDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    const reason = input.reason?.trim() ?? '';
    if (reason.length < 3) {
      throw new Mod05ApiError(
        422,
        'SLS_DEBIT_MEMO_REASON_REQUIRED',
        'Debe informar el motivo o concepto de la Nota de Débito (ej. intereses moratorios, ajuste de precio).'
      );
    }
    if (!input.lines?.length) {
      throw new Mod05ApiError(400, 'SLS_EMPTY_LINES', 'La Nota de Débito requiere al menos una línea.');
    }

    const created = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      let resolvedBpId = input.bpId;
      let resolvedBpCode = input.bpCode;
      if (input.baseInvoiceDocEntry && !resolvedBpId && !resolvedBpCode) {
        const invRes = await client.query(
          `SELECT bp_id FROM sls_invoices WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
          [ctx.companyId, input.baseInvoiceDocEntry]
        );
        if (!invRes.rows.length) {
          throw new Mod05ApiError(
            404,
            'SLS_INVOICE_NOT_FOUND',
            `Factura base #${input.baseInvoiceDocEntry} no encontrada.`
          );
        }
        resolvedBpId = Number(invRes.rows[0].bp_id);
      }

      const res = await this.createInvoiceInTx(client, ctx, {
        bpId: resolvedBpId,
        bpCode: resolvedBpCode,
        docType: 'SERVICE',
        pyDocTypeCode: 'NDE',
        pySaleCondition: input.dueDate && input.dueDate > input.postingDate ? 'CREDITO' : 'CONTADO',
        debitMemoReason: reason,
        timbradoId: input.timbradoId ?? null,
        timbradoNumber: input.timbradoNumber ?? null,
        pyVoucherNumber: input.pyVoucherNumber ?? null,
        establishmentCode: input.establishmentCode,
        emissionPointCode: input.emissionPointCode,
        requirePyTimbrado: input.requirePyTimbrado,
        postingDate: input.postingDate,
        dueDate: input.dueDate ?? input.postingDate,
        currencyCode: input.currencyCode,
        exchangeRate: input.exchangeRate,
        remarks: input.remarks ?? `Nota de Débito: ${reason}`,
        lines: input.lines.map((l) => ({
          description: l.description,
          quantity: l.quantity ?? '1',
          unitPrice: l.unitPrice,
          taxCode: l.taxCode ?? 'IVA10',
          accountCode: l.accountCode?.trim() || '4.2.01.001',
          baseObjType: input.baseInvoiceDocEntry ? 13 : undefined,
          baseDocEntry: input.baseInvoiceDocEntry ?? undefined,
        })),
      });
      return res.dto;
    });

    const sifenDocument = await this.tryAutoEmitSifenPostCommit(ctx, {
      sourceObjType: 13,
      sourceDocEntry: created.docEntry,
      docTypeCode: 'NDE',
      timbradoId: created.timbradoId,
      timbradoNumber: created.timbradoNumber,
    });
    return sifenDocument ? { ...created, sifenDocument } : created;
  }

  private mapPosSessionRow(r: Record<string, unknown>): SlsPosSessionDto {
    const parseDenoms = (raw: unknown): Record<string, number> => {
      if (!raw || typeof raw !== 'object') return {};
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        const n = Math.floor(Number(v ?? 0));
        if (Number.isFinite(n) && n >= 0) out[k] = n;
      }
      return out;
    };
    const shiftRaw = String(r.shift_label ?? 'COMPLETO').toUpperCase();
    const shiftLabel: PosShiftLabel =
      shiftRaw === 'MANANA' || shiftRaw === 'TARDE' || shiftRaw === 'NOCHE'
        ? shiftRaw
        : 'COMPLETO';

    return {
      sessionId: Number(r.session_id),
      registerCode: String(r.register_code),
      shiftLabel,
      cashierUserId: Number(r.cashier_user_id ?? 0),
      cashierOperatorId:
        r.cashier_operator_id !== null && r.cashier_operator_id !== undefined
          ? Number(r.cashier_operator_id)
          : null,
      cashierName: String(r.cashier_name ?? 'Cajero'),
      previousSessionId:
        r.previous_session_id !== null && r.previous_session_id !== undefined
          ? Number(r.previous_session_id)
          : null,
      handoverVarianceLc: String(r.handover_variance_lc ?? '0.00'),
      openedAt: r.opened_at instanceof Date ? r.opened_at.toISOString() : String(r.opened_at),
      closedAt: r.closed_at
        ? r.closed_at instanceof Date
          ? r.closed_at.toISOString()
          : String(r.closed_at)
        : null,
      openingFloatLc: String(r.opening_float_lc ?? '0.00'),
      openingDenominations: parseDenoms(r.opening_denominations_json),
      openingPosBatchLc: String(r.opening_pos_batch_lc ?? '0.00'),
      openingTransferLc: String(r.opening_transfer_lc ?? '0.00'),
      expectedCashLc: String(r.expected_cash_lc ?? '0.00'),
      expectedCardLc: String(r.expected_card_lc ?? '0.00'),
      expectedTransferLc: String(r.expected_transfer_lc ?? '0.00'),
      expectedCheckLc: String(r.expected_check_lc ?? '0.00'),
      expectedWhtLc: String(r.expected_wht_lc ?? '0.00'),
      countedCashLc:
        r.counted_cash_lc !== null && r.counted_cash_lc !== undefined
          ? String(r.counted_cash_lc)
          : null,
      closingDenominations:
        r.closing_denominations_json !== null && r.closing_denominations_json !== undefined
          ? parseDenoms(r.closing_denominations_json)
          : null,
      countedPosTotalLc:
        r.counted_pos_total_lc !== null && r.counted_pos_total_lc !== undefined
          ? String(r.counted_pos_total_lc)
          : null,
      countedTransferTotalLc:
        r.counted_transfer_total_lc !== null && r.counted_transfer_total_lc !== undefined
          ? String(r.counted_transfer_total_lc)
          : null,
      countedCheckTotalLc:
        r.counted_check_total_lc !== null && r.counted_check_total_lc !== undefined
          ? String(r.counted_check_total_lc)
          : null,
      cashVarianceLc:
        r.cash_variance_lc !== null && r.cash_variance_lc !== undefined
          ? String(r.cash_variance_lc)
          : null,
      posVarianceLc:
        r.pos_variance_lc !== null && r.pos_variance_lc !== undefined
          ? String(r.pos_variance_lc)
          : null,
      transferVarianceLc:
        r.transfer_variance_lc !== null && r.transfer_variance_lc !== undefined
          ? String(r.transfer_variance_lc)
          : null,
      checkVarianceLc:
        r.check_variance_lc !== null && r.check_variance_lc !== undefined
          ? String(r.check_variance_lc)
          : null,
      closingRetainedFloatLc:
        r.closing_retained_float_lc !== null && r.closing_retained_float_lc !== undefined
          ? String(r.closing_retained_float_lc)
          : null,
      cashToRemitLc:
        r.cash_to_remit_lc !== null && r.cash_to_remit_lc !== undefined
          ? String(r.cash_to_remit_lc)
          : null,
      closedByOperatorId:
        r.closed_by_operator_id !== null && r.closed_by_operator_id !== undefined
          ? Number(r.closed_by_operator_id)
          : null,
      closedByName: r.closed_by_name ? String(r.closed_by_name) : null,
      blindCloseApplied: Boolean(r.blind_close_applied),
      salesCount: Number(r.sales_count ?? 0),
      totalSalesLc: String(r.total_sales_lc ?? '0.00'),
      zClosureJeId:
        r.z_closure_je_id !== null && r.z_closure_je_id !== undefined
          ? Number(r.z_closure_je_id)
          : null,
      status: String(r.status) as 'OPEN' | 'CLOSED',
      remarks: r.remarks ? String(r.remarks) : null,
    };
  }

  private maskPosSessionExpected(session: SlsPosSessionDto): SlsPosSessionDto {
    return {
      ...session,
      expectedCashLc: '0.00',
      expectedCardLc: '0.00',
      expectedTransferLc: '0.00',
      expectedCheckLc: '0.00',
      expectedWhtLc: '0.00',
      totalSalesLc: '0.00',
    };
  }

  private async recordPosAuditOutOfBand(
    ctx: Mod02Context,
    params: {
      sessionId: number | null;
      eventType: string;
      actorUserId?: number;
      actorName: string;
      metadata?: Record<string, unknown>;
    }
  ): Promise<void> {
    try {
      await withMod02CompanyTx(this.pool, ctx, async (c) => {
        await c.query(
          `INSERT INTO sls_pos_audit_events (
             company_id, session_id, event_type, actor_user_id, actor_name, metadata_json
           ) VALUES ($1, $2, $3, $4, $5, $6::JSONB)`,
          [
            ctx.companyId,
            params.sessionId,
            params.eventType,
            params.actorUserId ?? ctx.userId,
            params.actorName.slice(0, 120),
            JSON.stringify(params.metadata ?? {}),
          ]
        );
      });
    } catch {
      // No ocultar el error principal si falla auditoría auxiliar
    }
  }

  private async recordFailedPinAttemptOutOfBand(
    ctx: Mod02Context,
    operatorId: number,
    sessionId: number | null,
    actorName: string
  ): Promise<{ failedAttempts: number; lockedUntil: Date | null }> {
    let failedAttempts = 1;
    let lockedUntil: Date | null = null;
    try {
      await withMod02CompanyTx(this.pool, ctx, async (c) => {
        const res = await c.query(
          `UPDATE sls_pos_operators
             SET failed_pin_attempts = COALESCE(failed_pin_attempts, 0) + 1,
                 pin_locked_until = CASE
                   WHEN COALESCE(failed_pin_attempts, 0) + 1 >= 5
                   THEN NOW() + INTERVAL '5 minutes'
                   ELSE pin_locked_until
                 END,
                 updated_at = NOW()
           WHERE company_id = $1 AND operator_id = $2
           RETURNING failed_pin_attempts, pin_locked_until`,
          [ctx.companyId, operatorId]
        );
        if (res.rows.length) {
          failedAttempts = Number(res.rows[0].failed_pin_attempts ?? 1);
          lockedUntil = res.rows[0].pin_locked_until
            ? new Date(res.rows[0].pin_locked_until)
            : null;
        }
        await c.query(
          `INSERT INTO sls_pos_audit_events (
             company_id, session_id, event_type, actor_user_id, actor_name, metadata_json
           ) VALUES ($1, $2, $3, $4, $5, $6::JSONB)`,
          [
            ctx.companyId,
            sessionId,
            failedAttempts >= 5 ? 'PIN_LOCKED' : 'PIN_FAILED',
            ctx.userId,
            actorName.slice(0, 120),
            JSON.stringify({ operatorId, failedAttempts }),
          ]
        );
      });
    } catch {
      // noop
    }
    return { failedAttempts, lockedUntil };
  }

  private async resolveVerifiedOperatorFromTokenInTx(
    client: PoolClient,
    ctx: Mod02Context,
    token: string | null | undefined
  ): Promise<PosOperatorTokenPayload | null> {
    const parsed = verifyPosOperatorToken(token, ctx.companyId);
    if (!parsed) return null;
    const chk = await client.query(
      `SELECT operator_id, user_id, operator_code, display_name, operator_role
       FROM sls_pos_operators
       WHERE company_id = $1 AND operator_id = $2 AND is_active = TRUE
       LIMIT 1`,
      [ctx.companyId, parsed.operatorId]
    );
    if (!chk.rows.length) return null;
    const row = chk.rows[0];
    return {
      ...parsed,
      userId: Number(row.user_id ?? parsed.userId),
      operatorCode: String(row.operator_code),
      displayName: String(row.display_name),
      operatorRole: String(row.operator_role) as PosOperatorTokenPayload['operatorRole'],
    };
  }

  private async assertOperatorPinInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: {
      operatorId?: number;
      operatorCode?: string;
      pin: string;
      requiredRole?: 'SUPERVISOR';
      sessionId?: number | null;
    }
  ): Promise<PosOperatorDto> {
    const pin = String(input.pin ?? '').trim();
    const res = input.operatorId
      ? await client.query(
          `SELECT * FROM sls_pos_operators WHERE company_id = $1 AND operator_id = $2 AND is_active = TRUE LIMIT 1`,
          [ctx.companyId, input.operatorId]
        )
      : await client.query(
          `SELECT * FROM sls_pos_operators WHERE company_id = $1 AND operator_code = $2 AND is_active = TRUE LIMIT 1`,
          [ctx.companyId, (input.operatorCode ?? '').trim().toUpperCase()]
        );

    if (!res.rows.length) {
      throw new Mod05ApiError(404, 'POS_OPERATOR_NOT_FOUND', 'Operador no encontrado o inactivo.');
    }
    const row = res.rows[0];
    const operatorId = Number(row.operator_id);
    const displayName = String(row.display_name);

    if (row.pin_locked_until) {
      const lockUntil = new Date(row.pin_locked_until);
      if (lockUntil.getTime() > Date.now()) {
        const minsLeft = Math.max(1, Math.ceil((lockUntil.getTime() - Date.now()) / 60000));
        throw new Mod05ApiError(
          429,
          'POS_PIN_LOCKED',
          `PIN bloqueado temporalmente por intentos fallidos. Reintentá en ${minsLeft} minuto(s).`
        );
      }
    }

    if (!/^\d{4,6}$/.test(pin) || !this.verifyOperatorPinHash(pin, String(row.pin_hash ?? ''))) {
      const failState = await this.recordFailedPinAttemptOutOfBand(
        ctx,
        operatorId,
        input.sessionId ?? null,
        displayName
      );
      if (failState.failedAttempts >= 5) {
        throw new Mod05ApiError(
          429,
          'POS_PIN_LOCKED',
          'Superaste 5 intentos fallidos. Operador bloqueado temporalmente por 5 minutos.'
        );
      }
      const remaining = Math.max(1, 5 - failState.failedAttempts);
      throw new Mod05ApiError(
        401,
        'POS_PIN_MISMATCH',
        `PIN incorrecto. Te quedan ${remaining} intento(s) antes del bloqueo temporal.`
      );
    }

    const role = String(row.operator_role) as PosOperatorDto['operatorRole'];
    if (input.requiredRole === 'SUPERVISOR' && role !== 'SUPERVISOR') {
      throw new Mod05ApiError(
        403,
        'POS_SUPERVISOR_PIN_REQUIRED',
        'El operador seleccionado no tiene rol SUPERVISOR para autorizar esta operación.'
      );
    }

    await client.query(
      `UPDATE sls_pos_operators
         SET failed_pin_attempts = 0, pin_locked_until = NULL, updated_at = NOW()
       WHERE company_id = $1 AND operator_id = $2`,
      [ctx.companyId, operatorId]
    );

    return {
      operatorId,
      userId: Number(row.user_id ?? 0),
      operatorCode: String(row.operator_code),
      displayName,
      operatorRole: role,
      isActive: Boolean(row.is_active),
    };
  }

  private async canActorSeeExpectedTotalsInTx(
    client: PoolClient,
    ctx: Mod02Context,
    verifiedOp: PosOperatorTokenPayload | null
  ): Promise<{
    canSeeExpectedTotals: boolean;
    hasActiveOperators: boolean;
    hasActiveSupervisors: boolean;
  }> {
    const cntRes = await client.query(
      `SELECT
         COUNT(*)::INT AS total_ops,
         COUNT(*) FILTER (WHERE operator_role = 'SUPERVISOR')::INT AS total_sups
       FROM sls_pos_operators
       WHERE company_id = $1 AND is_active = TRUE`,
      [ctx.companyId]
    );
    const hasActiveOperators = Number(cntRes.rows[0]?.total_ops ?? 0) > 0;
    const hasActiveSupervisors = Number(cntRes.rows[0]?.total_sups ?? 0) > 0;

    let canSeeExpectedTotals = true;
    if (verifiedOp) {
      canSeeExpectedTotals = verifiedOp.operatorRole === 'SUPERVISOR';
    } else if (hasActiveOperators && ctx.roleCode) {
      canSeeExpectedTotals =
        ctx.roleCode === 'OWNER_ADMIN' || ctx.roleCode === 'GENERAL_MANAGER';
    }
    return { canSeeExpectedTotals, hasActiveOperators, hasActiveSupervisors };
  }

  async listPosSessions(ctx: Mod02Context): Promise<SlsPosSessionDto[]> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_pos_sessions WHERE company_id = $1 ORDER BY session_id DESC LIMIT 50`,
        [ctx.companyId]
      );
      return res.rows.map((r) => this.mapPosSessionRow(r));
    });
  }

  async openPosSession(
    ctx: Mod02Context,
    input: {
      registerCode?: string;
      shiftLabel?: PosShiftLabel;
      cashierName?: string;
      operatorId?: number;
      operatorCode?: string;
      operatorPin?: string;
      operatorToken?: string | null;
      openingFloatLc?: string | number;
      openingDenominations?: PosDenominationCounts;
      openingPosBatchLc?: string | number;
      openingTransferLc?: string | number;
      remarks?: string | null;
    }
  ): Promise<SlsPosSessionDto & { operatorToken?: string }> {
    await this.ensureCompanySalesBootstrapped(ctx);
    const registerCode = (input.registerCode ?? 'CAJA-01').trim().toUpperCase();
    const rawShift = String(input.shiftLabel ?? 'COMPLETO').toUpperCase();
    const shiftLabel: PosShiftLabel =
      rawShift === 'MANANA' || rawShift === 'TARDE' || rawShift === 'NOCHE'
        ? rawShift
        : 'COMPLETO';

    try {
      assertBranchAndPosAllowed({
        allowedBranchIds: ctx.allowedBranchIds,
        allowedPosRegisters: ctx.allowedPosRegisters,
        branchId: ctx.branchId ?? null,
        registerCode,
      });
    } catch (rbacErr) {
      const mapped = extractRbacErrorPayload(rbacErr);
      if (mapped) {
        throw new Mod05ApiError(mapped.statusCode, mapped.code, mapped.message);
      }
      throw rbacErr;
    }

    let openingFloat: ErpDecimal;
    let normalizedOpeningDenoms: Record<string, number> = {};
    if (input.openingDenominations && Object.keys(input.openingDenominations).length > 0) {
      const denomCalc = computePygDenominationsTotal(input.openingDenominations);
      normalizedOpeningDenoms = denomCalc.normalizedCounts;
      openingFloat = ErpDecimal.from(String(denomCalc.totalPyg), 2);
      if (
        input.openingFloatLc !== undefined &&
        input.openingFloatLc !== null &&
        String(input.openingFloatLc).trim() !== ''
      ) {
        const providedFloat = ErpDecimal.from(String(input.openingFloatLc), 2);
        if (!providedFloat.eq(openingFloat)) {
          throw new Mod05ApiError(
            422,
            'SLS_POS_DENOM_MISMATCH',
            'El monto total inicial no coincide con la suma del conteo por denominaciones.'
          );
        }
      }
    } else {
      openingFloat = ErpDecimal.from(String(input.openingFloatLc ?? '0'), 2);
    }

    if (openingFloat.lt(0)) {
      throw new Mod05ApiError(422, 'SLS_POS_INVALID_FLOAT', 'El fondo inicial de caja no puede ser negativo.');
    }
    const openingPosBatch = ErpDecimal.from(String(input.openingPosBatchLc ?? '0'), 2);
    const openingTransfer = ErpDecimal.from(String(input.openingTransferLc ?? '0'), 2);
    if (openingPosBatch.lt(0) || openingTransfer.lt(0)) {
      throw new Mod05ApiError(
        422,
        'SLS_POS_INVALID_OPENING_CHANNEL',
        'Los saldos iniciales de POS y Transferencia no pueden ser negativos.'
      );
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const openChk = await client.query(
        `SELECT session_id FROM sls_pos_sessions
         WHERE company_id = $1 AND register_code = $2 AND status = 'OPEN' LIMIT 1 FOR UPDATE`,
        [ctx.companyId, registerCode]
      );
      if (openChk.rows.length > 0) {
        throw new Mod05ApiError(
          409,
          'SLS_POS_SESSION_ALREADY_OPEN',
          `Ya existe un turno OPEN en la caja '${registerCode}' (#${openChk.rows[0].session_id}). Realice el Cierre Z antes de abrir otro.`
        );
      }

      const opsCountRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM sls_pos_operators WHERE company_id = $1 AND is_active = TRUE`,
        [ctx.companyId]
      );
      const hasActiveOps = Number(opsCountRes.rows[0]?.cnt ?? 0) > 0;

      let verifiedOp: PosOperatorDto | null = null;
      if (hasActiveOps) {
        if (input.operatorPin && String(input.operatorPin).trim().length > 0) {
          verifiedOp = await this.assertOperatorPinInTx(client, ctx, {
            operatorId: input.operatorId,
            operatorCode: input.operatorCode,
            pin: input.operatorPin,
          });
        } else if (input.operatorToken) {
          const tok = await this.resolveVerifiedOperatorFromTokenInTx(client, ctx, input.operatorToken);
          if (tok) {
            verifiedOp = {
              operatorId: tok.operatorId,
              userId: tok.userId,
              operatorCode: tok.operatorCode,
              displayName: tok.displayName,
              operatorRole: tok.operatorRole,
              isActive: true,
            };
          }
        }
        if (!verifiedOp) {
          throw new Mod05ApiError(
            401,
            'POS_OPERATOR_PIN_REQUIRED',
            'Ingresá el PIN del cajero u operador para autorizar la apertura del turno.'
          );
        }
      }

      // Verificación automática de traspaso contra el último turno cerrado de la misma caja
      const prevRes = await client.query(
        `SELECT session_id, closing_retained_float_lc, counted_cash_lc
         FROM sls_pos_sessions
         WHERE company_id = $1 AND register_code = $2 AND status = 'CLOSED'
         ORDER BY session_id DESC LIMIT 1`,
        [ctx.companyId, registerCode]
      );
      let previousSessionId: number | null = null;
      let handoverVariance = ErpDecimal.zero(2);
      if (prevRes.rows.length) {
        previousSessionId = Number(prevRes.rows[0].session_id);
        const rawExpectedHandover =
          prevRes.rows[0].closing_retained_float_lc ?? prevRes.rows[0].counted_cash_lc;
        if (rawExpectedHandover !== null && rawExpectedHandover !== undefined) {
          const prevRetained = ErpDecimal.from(String(rawExpectedHandover), 2);
          handoverVariance = openingFloat.sub(prevRetained);
          if (!handoverVariance.isZero() && (input.remarks ?? '').trim().length < 5) {
            throw new Mod05ApiError(
              422,
              'SLS_POS_HANDOVER_REMARKS_REQUIRED',
              `El turno anterior (#${previousSessionId}) dejó Gs. ${Math.round(Number(prevRetained.toFixed(0))).toLocaleString('es-PY')} en caja. Como el conteo inicial difiere, indicá el motivo en observaciones (mín. 5 caracteres).`
            );
          }
        }
      }

      const finalCashierUserId = verifiedOp?.userId || ctx.userId;
      const finalCashierName = (
        verifiedOp?.displayName ??
        input.cashierName ??
        'Cajero Principal'
      )
        .trim()
        .slice(0, 120);

      const ins = await client.query(
        `INSERT INTO sls_pos_sessions (
           company_id, branch_id, register_code, shift_label,
           cashier_user_id, cashier_operator_id, cashier_name,
           previous_session_id, handover_variance_lc,
           opening_float_lc, opening_denominations_json,
           opening_pos_batch_lc, opening_transfer_lc,
           status, remarks
         ) VALUES (
           $1, $2, $3, $4,
           $5, $6, $7,
           $8, $9,
           $10, $11::JSONB,
           $12, $13,
           'OPEN', $14
         )
         RETURNING *`,
        [
          ctx.companyId,
          ctx.branchId ?? null,
          registerCode,
          shiftLabel,
          finalCashierUserId,
          verifiedOp?.operatorId ?? null,
          finalCashierName,
          previousSessionId,
          handoverVariance.toFixed(2),
          openingFloat.toFixed(2),
          JSON.stringify(normalizedOpeningDenoms),
          openingPosBatch.toFixed(2),
          openingTransfer.toFixed(2),
          input.remarks?.trim() || null,
        ]
      );
      const session = this.mapPosSessionRow(ins.rows[0]);

      await client.query(
        `INSERT INTO sls_pos_audit_events (
           company_id, session_id, event_type, actor_user_id, actor_name, metadata_json
         ) VALUES ($1, $2, 'SHIFT_OPEN', $3, $4, $5::JSONB)`,
        [
          ctx.companyId,
          session.sessionId,
          finalCashierUserId,
          finalCashierName,
          JSON.stringify({
            registerCode,
            shiftLabel,
            openingFloatLc: session.openingFloatLc,
            openingPosBatchLc: session.openingPosBatchLc,
            openingTransferLc: session.openingTransferLc,
            previousSessionId,
            handoverVarianceLc: session.handoverVarianceLc,
          }),
        ]
      );

      if (!handoverVariance.isZero()) {
        await client.query(
          `INSERT INTO sls_pos_audit_events (
             company_id, session_id, event_type, actor_user_id, actor_name, metadata_json
           ) VALUES ($1, $2, 'HANDOVER_VARIANCE', $3, $4, $5::JSONB)`,
          [
            ctx.companyId,
            session.sessionId,
            finalCashierUserId,
            finalCashierName,
            JSON.stringify({
              previousSessionId,
              handoverVarianceLc: handoverVariance.toFixed(2),
              remarks: input.remarks?.trim() || null,
            }),
          ]
        );
      }

      const operatorToken = verifiedOp
        ? signPosOperatorToken({
            companyId: ctx.companyId,
            operatorId: verifiedOp.operatorId,
            operatorCode: verifiedOp.operatorCode,
            displayName: verifiedOp.displayName,
            operatorRole: verifiedOp.operatorRole,
            userId: verifiedOp.userId,
            sessionId: session.sessionId,
          })
        : undefined;

      return operatorToken ? { ...session, operatorToken } : session;
    });
  }

  async closePosSession(
    ctx: Mod02Context,
    sessionId: number,
    input: {
      countedCashLc?: string | number;
      closingDenominations?: PosDenominationCounts;
      retainedFloatLc?: string | number | null;
      countedPosTotalLc?: string | number | null;
      countedTransferTotalLc?: string | number | null;
      countedCheckTotalLc?: string | number | null;
      closingDate?: string;
      remarks?: string | null;
      operatorToken?: string | null;
      enforceVarianceReason?: boolean;
    }
  ): Promise<SlsPosSessionDto & { reconciliation?: PosChannelReconciliationDto }> {
    await this.ensureCompanySalesBootstrapped(ctx);

    let counted: ErpDecimal;
    let normalizedClosingDenoms: Record<string, number> | null = null;
    if (input.closingDenominations && Object.keys(input.closingDenominations).length > 0) {
      const denomCalc = computePygDenominationsTotal(input.closingDenominations);
      normalizedClosingDenoms = denomCalc.normalizedCounts;
      counted = ErpDecimal.from(String(denomCalc.totalPyg), 2);
      if (
        input.countedCashLc !== undefined &&
        input.countedCashLc !== null &&
        String(input.countedCashLc).trim() !== ''
      ) {
        const providedCounted = ErpDecimal.from(String(input.countedCashLc), 2);
        if (!providedCounted.eq(counted)) {
          throw new Mod05ApiError(
            422,
            'SLS_POS_DENOM_MISMATCH',
            'El efectivo contado no coincide con la suma de las denominaciones declaradas.'
          );
        }
      }
    } else {
      counted = ErpDecimal.from(String(input.countedCashLc ?? '0'), 2);
    }

    if (counted.lt(0)) {
      throw new Mod05ApiError(422, 'SLS_POS_INVALID_COUNT', 'El arqueo de efectivo contado no puede ser negativo.');
    }

    let retainedFloat = counted;
    if (
      input.retainedFloatLc !== undefined &&
      input.retainedFloatLc !== null &&
      String(input.retainedFloatLc).trim() !== ''
    ) {
      retainedFloat = ErpDecimal.from(String(input.retainedFloatLc), 2);
      if (retainedFloat.lt(0) || retainedFloat.gt(counted)) {
        throw new Mod05ApiError(
          422,
          'SLS_POS_INVALID_RETAINED_FLOAT',
          'El fondo dejado para el siguiente turno debe estar entre Gs. 0 y el efectivo contado.'
        );
      }
    }
    const cashToRemit = counted.sub(retainedFloat);
    const closingDate = (input.closingDate ?? new Date().toISOString().slice(0, 10)).slice(0, 10);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const sRes = await client.query(
        `SELECT * FROM sls_pos_sessions WHERE company_id = $1 AND session_id = $2 FOR UPDATE`,
        [ctx.companyId, sessionId]
      );
      if (!sRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_POS_SESSION_NOT_FOUND', `Turno POS #${sessionId} no encontrado.`);
      }
      const s = sRes.rows[0];
      if (String(s.status) === 'CLOSED') {
        throw new Mod05ApiError(409, 'SLS_POS_SESSION_CLOSED', `El turno POS #${sessionId} ya fue cerrado.`);
      }

      const verifiedOp = input.operatorToken
        ? await this.resolveVerifiedOperatorFromTokenInTx(client, ctx, input.operatorToken)
        : null;
      const sec = await this.canActorSeeExpectedTotalsInTx(client, ctx, verifiedOp);

      const movRes = await client.query(
        `SELECT movement_type, amount_lc FROM sls_pos_cash_movements WHERE company_id = $1 AND session_id = $2`,
        [ctx.companyId, sessionId]
      );
      let cashInSum = ErpDecimal.zero(2);
      let cashOutSum = ErpDecimal.zero(2);
      for (const mr of movRes.rows) {
        const amt = ErpDecimal.from(String(mr.amount_lc ?? '0'), 2);
        if (String(mr.movement_type) === 'CASH_IN') cashInSum = cashInSum.add(amt);
        else cashOutSum = cashOutSum.add(amt);
      }
      const netMovs = cashInSum.sub(cashOutSum);
      const expectedCashSession = ErpDecimal.from(String(s.expected_cash_lc ?? '0'), 2);
      const cashSalesPure = expectedCashSession.sub(netMovs);

      const splitRes = await client.query(
        `SELECT payment_method, COALESCE(SUM(amount_lc), 0) AS total_lc
         FROM sls_pos_payment_splits
         WHERE company_id = $1 AND session_id = $2
         GROUP BY payment_method`,
        [ctx.companyId, sessionId]
      );
      const byMethod: Record<string, ErpDecimal> = {};
      for (const sr of splitRes.rows) {
        byMethod[String(sr.payment_method)] = ErpDecimal.from(String(sr.total_lc ?? '0'), 2);
      }

      const hasSplits = splitRes.rows.length > 0;
      const expectedPosSales = hasSplits
        ? (byMethod.DEBIT_CARD ?? ErpDecimal.zero(2)).add(byMethod.CREDIT_CARD ?? ErpDecimal.zero(2))
        : ErpDecimal.from(String(s.expected_card_lc ?? '0'), 2);
      const expectedTransferSales = hasSplits
        ? (byMethod.TRANSFER_SIPAP ?? ErpDecimal.zero(2))
            .add(byMethod.QR_DEBIT ?? ErpDecimal.zero(2))
            .add(byMethod.QR_CREDIT ?? ErpDecimal.zero(2))
        : ErpDecimal.from(String(s.expected_transfer_lc ?? '0'), 2);
      const expectedCheckSales = hasSplits
        ? (byMethod.CHECK ?? ErpDecimal.zero(2))
        : ErpDecimal.from(String(s.expected_check_lc ?? '0'), 2);

      const reconciliation = computePosMultiChannelReconciliation({
        openingFloatPyg: String(s.opening_float_lc ?? '0'),
        cashSalesPyg: cashSalesPure.toFixed(0),
        totalCashInPyg: cashInSum.toFixed(0),
        totalCashOutPyg: cashOutSum.toFixed(0),
        countedCashPyg: counted.toFixed(0),
        retainedFloatPyg: retainedFloat.toFixed(0),
        openingPosBatchPyg: String(s.opening_pos_batch_lc ?? '0'),
        expectedPosSalesPyg: expectedPosSales.toFixed(0),
        countedPosReadingPyg:
          input.countedPosTotalLc !== undefined && input.countedPosTotalLc !== null && String(input.countedPosTotalLc).trim() !== ''
            ? String(input.countedPosTotalLc)
            : null,
        openingTransferPyg: String(s.opening_transfer_lc ?? '0'),
        expectedTransferSalesPyg: expectedTransferSales.toFixed(0),
        countedTransferReadingPyg:
          input.countedTransferTotalLc !== undefined && input.countedTransferTotalLc !== null && String(input.countedTransferTotalLc).trim() !== ''
            ? String(input.countedTransferTotalLc)
            : null,
        expectedCheckPyg: expectedCheckSales.toFixed(0),
        countedCheckPyg:
          input.countedCheckTotalLc !== undefined && input.countedCheckTotalLc !== null && String(input.countedCheckTotalLc).trim() !== ''
            ? String(input.countedCheckTotalLc)
            : null,
      });

      const closedByName =
        verifiedOp?.displayName ?? String(s.cashier_name ?? 'Cajero PDV');

      if (
        input.enforceVarianceReason &&
        reconciliation.hasAnyVariance &&
        (input.remarks ?? '').trim().length < 5
      ) {
        await this.recordPosAuditOutOfBand(ctx, {
          sessionId,
          eventType: 'BLIND_CLOSE_ATTEMPT',
          actorUserId: verifiedOp?.userId ?? ctx.userId,
          actorName: closedByName,
          metadata: { reconciliation },
        });
        throw new Mod05ApiError(
          422,
          'SLS_POS_VARIANCE_REMARKS_REQUIRED',
          'El arqueo presenta diferencias respecto al sistema. Revisá el cuadro de encuadre e ingresá una observación obligatoria (mín. 5 caracteres) para confirmar el Cierre Z.',
          { reconciliation }
        );
      }

      const expectedTotalCash = ErpDecimal.from(String(s.opening_float_lc), 2).add(
        ErpDecimal.from(String(s.expected_cash_lc), 2)
      );
      const variance = counted.sub(expectedTotalCash).round(settings.decimalsAmounts);

      const jeLines: Array<{ accountCode: string; debitLC?: string; creditLC?: string; lineMemo: string }> = [];
      if (!variance.isZero()) {
        const absVar = variance.abs().toFixed(settings.decimalsAmounts);
        if (variance.gt(0)) {
          jeLines.push(
            { accountCode: '1.1.01.001', debitLC: absVar, lineMemo: `Sobrante Cierre Z Caja ${s.register_code}` },
            { accountCode: '4.2.01.001', creditLC: absVar, lineMemo: `Ingreso por Sobrante Cierre Z #${sessionId}` }
          );
        } else {
          jeLines.push(
            { accountCode: '6.2.01.001', debitLC: absVar, lineMemo: `Faltante Cierre Z Caja ${s.register_code}` },
            { accountCode: '1.1.01.001', creditLC: absVar, lineMemo: `Ajuste Caja por Faltante Cierre Z #${sessionId}` }
          );
        }
      }

      if (cashToRemit.gt(0)) {
        const transitChk = await client.query(
          `SELECT 1 FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.01.004' LIMIT 1`,
          [ctx.companyId]
        );
        if (!transitChk.rows.length) {
          await this.finance.seedStandard8DrawerAccountsInTx(client, ctx);
        }
        const remitFmt = cashToRemit.toFixed(settings.decimalsAmounts);
        jeLines.push(
          { accountCode: '1.1.01.004', debitLC: remitFmt, lineMemo: `Rendición efectivo Cierre Z #${sessionId} (${s.register_code})` },
          { accountCode: '1.1.01.001', creditLC: remitFmt, lineMemo: `Entrega efectivo a tesorería Cierre Z #${sessionId}` }
        );
      }

      let jeId: number | null = null;
      if (jeLines.length > 0) {
        const je = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            transType: 30,
            postingDate: closingDate,
            dueDate: closingDate,
            taxDate: closingDate,
            memo: `Arqueo Cierre Z Turno #${sessionId} (${s.register_code})`,
            lines: jeLines,
          },
          { bypassBudgetCheck: true, sourceObjType: 24, sourceDocEntry: sessionId }
        );
        jeId = je.transId;
      }

      const upd = await client.query(
        `UPDATE sls_pos_sessions SET
           closed_at = NOW(),
           counted_cash_lc = $3,
           closing_denominations_json = $4::JSONB,
           counted_pos_total_lc = $5,
           counted_transfer_total_lc = $6,
           counted_check_total_lc = $7,
           cash_variance_lc = $8,
           pos_variance_lc = $9,
           transfer_variance_lc = $10,
           check_variance_lc = $11,
           closing_retained_float_lc = $12,
           cash_to_remit_lc = $13,
           closed_by_operator_id = $14,
           closed_by_name = $15,
           blind_close_applied = $16,
           z_closure_je_id = $17,
           status = 'CLOSED',
           remarks = COALESCE(NULLIF($18, ''), remarks)
         WHERE company_id = $1 AND session_id = $2
         RETURNING *`,
        [
          ctx.companyId,
          sessionId,
          counted.toFixed(2),
          normalizedClosingDenoms ? JSON.stringify(normalizedClosingDenoms) : null,
          reconciliation.countedPosReadingPyg.toFixed(2),
          reconciliation.countedTransferReadingPyg.toFixed(2),
          reconciliation.countedCheckPyg.toFixed(2),
          variance.toFixed(2),
          reconciliation.posVariancePyg.toFixed(2),
          reconciliation.transferVariancePyg.toFixed(2),
          reconciliation.checkVariancePyg.toFixed(2),
          retainedFloat.toFixed(2),
          cashToRemit.toFixed(2),
          verifiedOp?.operatorId ?? null,
          closedByName,
          !sec.canSeeExpectedTotals,
          jeId,
          input.remarks?.trim() ?? null,
        ]
      );

      await client.query(
        `INSERT INTO sls_pos_audit_events (
           company_id, session_id, event_type, actor_user_id, actor_name, metadata_json
         ) VALUES ($1, $2, 'SHIFT_CLOSE', $3, $4, $5::JSONB)`,
        [
          ctx.companyId,
          sessionId,
          verifiedOp?.userId ?? ctx.userId,
          closedByName,
          JSON.stringify({
            reconciliation,
            blindCloseApplied: !sec.canSeeExpectedTotals,
            zClosureJeId: jeId,
          }),
        ]
      );

      return {
        ...this.mapPosSessionRow(upd.rows[0]),
        reconciliation,
      };
    });
  }

  private mapOfficialReceiptRow(r: Record<string, unknown>): SlsOfficialReceiptDto {
    return {
      receiptId: Number(r.receipt_id),
      receiptNumber: String(r.receipt_number),
      receiptDate: isoDate(r.receipt_date),
      bpId: Number(r.bp_id),
      bpCode: String(r.bp_code),
      bpName: String(r.bp_name),
      bpTaxId: r.bp_tax_id ? String(r.bp_tax_id) : null,
      invoiceDocEntry:
        r.invoice_doc_entry !== null && r.invoice_doc_entry !== undefined
          ? Number(r.invoice_doc_entry)
          : null,
      invoiceVoucherNumber: r.invoice_voucher_number ? String(r.invoice_voucher_number) : null,
      currencyCode: String(r.currency_code).trim(),
      exchangeRate: String(r.exchange_rate ?? '1'),
      cashAmountLc: String(r.cash_amount_lc ?? '0.00'),
      transferAmountLc: String(r.transfer_amount_lc ?? '0.00'),
      cardAmountLc: String(r.card_amount_lc ?? '0.00'),
      checkAmountLc: String(r.check_amount_lc ?? '0.00'),
      whtIvaAmountLc: String(r.wht_iva_amount_lc ?? '0.00'),
      whtCertNumber: r.wht_cert_number ? String(r.wht_cert_number) : null,
      totalCollectedLc: String(r.total_collected_lc ?? '0.00'),
      changeGivenLc: String(r.change_given_lc ?? '0.00'),
      posSessionId:
        r.pos_session_id !== null && r.pos_session_id !== undefined
          ? Number(r.pos_session_id)
          : null,
      journalEntryId:
        r.journal_entry_id !== null && r.journal_entry_id !== undefined
          ? Number(r.journal_entry_id)
          : null,
      reconNum:
        r.recon_num !== null && r.recon_num !== undefined ? Number(r.recon_num) : null,
      status: String(r.status) as 'POSTED' | 'CANCELLED',
      remarks: r.remarks ? String(r.remarks) : null,
    };
  }

  async listOfficialReceipts(ctx: Mod02Context): Promise<SlsOfficialReceiptDto[]> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sls_official_receipts WHERE company_id = $1 ORDER BY receipt_id DESC LIMIT 100`,
        [ctx.companyId]
      );
      return res.rows.map((r) => this.mapOfficialReceiptRow(r));
    });
  }

  async collectInvoicePayment(
    ctx: Mod02Context,
    input: {
      invoiceDocEntry: number;
      receiptDate?: string;
      cashAmountLc?: string | number;
      tenderedCashLc?: string | number;
      transferAmountLc?: string | number;
      transferAccountCode?: string;
      cardAmountLc?: string | number;
      checkAmountLc?: string | number;
      posSessionId?: number | null;
      whtSuffered?: {
        certificateNumber: string;
        taxType?: 'IVA' | 'IRE';
        whtCode?: string;
        ratePct?: number | string;
        retainedAmountLc: string | number;
      } | null;
      remarks?: string | null;
    }
  ): Promise<{ receipt: SlsOfficialReceiptDto; invoice: SalesDocHeaderSummaryDto }> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const dec = settings.decimalsAmounts;
      const invRes = await client.query(
        `SELECT * FROM sls_invoices WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, input.invoiceDocEntry]
      );
      if (!invRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_INVOICE_NOT_FOUND', `Factura #${input.invoiceDocEntry} no encontrada.`);
      }
      const inv = invRes.rows[0];
      if (String(inv.doc_status) !== 'OPEN') {
        throw new Mod05ApiError(409, 'SLS_INVOICE_NOT_OPEN', `La factura #${inv.doc_num} no está abierta para cobranza.`);
      }
      const openLc = ErpDecimal.from(String(inv.open_amount_lc), 2);
      if (openLc.lte(0)) {
        throw new Mod05ApiError(409, 'SLS_INVOICE_ALREADY_PAID', `La factura #${inv.doc_num} ya no tiene saldo pendiente.`);
      }

      const transferLc = ErpDecimal.from(String(input.transferAmountLc ?? '0'), 2).round(dec);
      const cardLc = ErpDecimal.from(String(input.cardAmountLc ?? '0'), 2).round(dec);
      const checkLc = ErpDecimal.from(String(input.checkAmountLc ?? '0'), 2).round(dec);
      const whtLc = ErpDecimal.from(String(input.whtSuffered?.retainedAmountLc ?? '0'), 2).round(dec);
      const nonCashLc = transferLc.add(cardLc).add(checkLc).add(whtLc);

      if (nonCashLc.gt(openLc)) {
        throw new Mod05ApiError(
          422,
          'BNK_OVERPAYMENT_NOT_ALLOWED',
          `Los importes no efectivo + retenciones (${nonCashLc.toFixed(0)}) superan el saldo abierto (${openLc.toFixed(0)}).`
        );
      }

      let cashLc: ErpDecimal;
      let changeGivenLc = ErpDecimal.zero(2);
      if (input.tenderedCashLc !== undefined) {
        const tendered = ErpDecimal.from(String(input.tenderedCashLc), 2).round(dec);
        const remForCash = openLc.sub(nonCashLc);
        cashLc = tendered.gt(remForCash) ? remForCash : tendered;
        changeGivenLc = tendered.sub(cashLc);
      } else {
        cashLc = ErpDecimal.from(String(input.cashAmountLc ?? '0'), 2).round(dec);
      }

      const totalCollectedLc = cashLc.add(nonCashLc);
      if (totalCollectedLc.lte(0)) {
        throw new Mod05ApiError(422, 'BNK_ZERO_PAYMENT', 'Debe informar un monto cobrado o retenido mayor a cero.');
      }
      if (totalCollectedLc.gt(openLc)) {
        throw new Mod05ApiError(
          422,
          'BNK_OVERPAYMENT_NOT_ALLOWED',
          `El cobro (${totalCollectedLc.toFixed(0)}) excede el saldo pendiente de la factura (${openLc.toFixed(0)}).`
        );
      }

      const bpRes = await client.query(
        `SELECT control_account_code FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, Number(inv.bp_id)]
      );
      const ctrlAcct = bpRes.rows[0]?.control_account_code
        ? String(bpRes.rows[0].control_account_code)
        : '1.1.02.001';

      const receiptDate = (input.receiptDate ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
      const pmtJeLines: Array<{
        accountCode: string;
        bpId?: number | null;
        debitLC?: string;
        creditLC?: string;
        lineMemo: string;
      }> = [];
      if (cashLc.gt(0)) {
        pmtJeLines.push({ accountCode: '1.1.01.001', debitLC: cashLc.toFixed(dec), lineMemo: 'Cobro Efectivo Recibo Oficial' });
      }
      if (transferLc.gt(0)) {
        pmtJeLines.push({
          accountCode: input.transferAccountCode?.trim() || '1.1.01.002',
          debitLC: transferLc.toFixed(dec),
          lineMemo: 'Cobro Transferencia SIPAP',
        });
      }
      if (cardLc.gt(0)) {
        pmtJeLines.push({ accountCode: '1.1.01.001', debitLC: cardLc.toFixed(dec), lineMemo: 'Cobro Tarjeta POS' });
      }
      if (checkLc.gt(0)) {
        pmtJeLines.push({ accountCode: '1.1.01.001', debitLC: checkLc.toFixed(dec), lineMemo: 'Cobro Cheque Recibido' });
      }
      if (whtLc.gt(0)) {
        const wType = input.whtSuffered?.taxType ?? 'IVA';
        pmtJeLines.push({
          accountCode: wType === 'IRE' ? '1.1.05.004' : '1.1.05.003',
          debitLC: whtLc.toFixed(dec),
          lineMemo: `Retención ${wType} Sufrida Recibo`,
        });
      }
      pmtJeLines.push({
        accountCode: ctrlAcct,
        bpId: Number(inv.bp_id),
        creditLC: totalCollectedLc.toFixed(dec),
        lineMemo: `Cobranza Factura #${inv.doc_num}`,
      });

      const receiptNumber = await this.nextReceiptNumberInTx(client, ctx.companyId);
      const pmtJe = await this.finance.postJournalEntryInTx(
        client,
        ctx,
        {
          transType: 24,
          postingDate: receiptDate,
          dueDate: receiptDate,
          taxDate: receiptDate,
          memo: `Recibo Oficial ${receiptNumber} - Factura ${String(inv.py_voucher_number ?? `#${inv.doc_num}`)}`,
          lines: pmtJeLines,
        },
        { bypassBudgetCheck: true, sourceObjType: 24, sourceDocEntry: Number(inv.doc_entry) }
      );

      if (whtLc.gt(0) && input.whtSuffered) {
        const tblChk = await client.query(
          `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'fin_py_wht_certificates' LIMIT 1`
        );
        if (tblChk.rows.length) {
          const wType = input.whtSuffered.taxType ?? 'IVA';
          const ratePct = Number(input.whtSuffered.ratePct ?? 30);
          await client.query(
            `INSERT INTO fin_py_wht_certificates (
               company_id, direction, certificate_number, timbrado_number, issue_date,
               bp_id, bp_tax_id, bp_name, tax_type, wht_code, invoice_ref,
               base_amount_lc, rate_pct, retained_amount_lc, currency_code, exchange_rate,
               source_obj_type, source_doc_entry, journal_entry_id, status, created_by
             ) VALUES (
               $1, 'SUFRIDA', $2, $3, $4::DATE,
               $5, $6, $7, $8, $9, $10,
               $11, $12, $13, $14, $15,
               24, $16, $17, 'POSTED', $18
             )
             ON CONFLICT (company_id, direction, certificate_number) DO NOTHING`,
            [
              ctx.companyId,
              input.whtSuffered.certificateNumber.trim(),
              inv.timbrado_number ? String(inv.timbrado_number) : null,
              receiptDate,
              Number(inv.bp_id),
              inv.bp_tax_id ? String(inv.bp_tax_id) : '44444401-7',
              String(inv.bp_name),
              wType,
              input.whtSuffered.whtCode ?? (wType === 'IVA' ? `RET-IVA-${Math.round(ratePct)}` : 'RET-IRE-COBRO'),
              inv.py_voucher_number ? String(inv.py_voucher_number) : String(inv.doc_num),
              String(inv.tax_total_doc ?? totalCollectedLc.toFixed(0)),
              ratePct,
              whtLc.toFixed(dec),
              String(inv.currency_code ?? settings.localCurrency).trim(),
              String(inv.exchange_rate ?? '1'),
              Number(inv.doc_entry),
              pmtJe.transId,
              ctx.userId,
            ]
          );
        }
      }

      let reconNum: number | null = null;
      if (inv.journal_entry_id) {
        const invLine = await client.query(
          `SELECT line_id, short_name FROM fin_journal_entry_lines
           WHERE company_id = $1 AND trans_id = $2 AND bp_id = $3 AND bal_due_debit_lc > 0 LIMIT 1`,
          [ctx.companyId, Number(inv.journal_entry_id), Number(inv.bp_id)]
        );
        const pmtLine = await client.query(
          `SELECT line_id, short_name FROM fin_journal_entry_lines
           WHERE company_id = $1 AND trans_id = $2 AND bp_id = $3 AND bal_due_credit_lc > 0 LIMIT 1`,
          [ctx.companyId, pmtJe.transId, Number(inv.bp_id)]
        );
        if (invLine.rows.length && pmtLine.rows.length) {
          const reconHdr = await client.query(
            `INSERT INTO fin_internal_reconciliations (
               company_id, recon_type, entity_type, bp_id, recon_date, currency_code, total_reconciled_lc, created_by
             ) VALUES ($1, 'PAYMENT', 'BP', $2, $3::DATE, $4, $5, $6) RETURNING recon_num`,
            [
              ctx.companyId,
              Number(inv.bp_id),
              receiptDate,
              settings.localCurrency,
              totalCollectedLc.toFixed(4),
              ctx.userId,
            ]
          );
          reconNum = Number(reconHdr.rows[0].recon_num);
          await client.query(
            `INSERT INTO fin_internal_reconciliation_lines (
               recon_num, line_seq, company_id, trans_id, trans_line_id, short_name, is_credit, recon_sum_lc
             ) VALUES
               ($1, 1, $2, $3, $4, $5, FALSE, $8),
               ($1, 2, $2, $6, $7, $5, TRUE, $8)`,
            [
              reconNum,
              ctx.companyId,
              Number(inv.journal_entry_id),
              Number(invLine.rows[0].line_id),
              String(invLine.rows[0].short_name),
              pmtJe.transId,
              Number(pmtLine.rows[0].line_id),
              totalCollectedLc.toFixed(4),
            ]
          );
          await client.query(
            `UPDATE fin_journal_entry_lines SET bal_due_debit_lc = GREATEST(0::NUMERIC, bal_due_debit_lc - $4::NUMERIC)
             WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
            [ctx.companyId, Number(inv.journal_entry_id), Number(invLine.rows[0].line_id), totalCollectedLc.toFixed(4)]
          );
          await client.query(
            `UPDATE fin_journal_entry_lines SET bal_due_credit_lc = GREATEST(0::NUMERIC, bal_due_credit_lc - $4::NUMERIC)
             WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
            [ctx.companyId, pmtJe.transId, Number(pmtLine.rows[0].line_id), totalCollectedLc.toFixed(4)]
          );
        }
      }

      const exch = ErpDecimal.from(String(inv.exchange_rate ?? '1'), 8);
      const colDoc = exch.gt(0) ? totalCollectedLc.div(exch, 2) : totalCollectedLc;
      const remainingLc = openLc.sub(totalCollectedLc);
      const isClosed = remainingLc.lte(0);

      await client.query(
        `UPDATE sls_invoices SET
           paid_to_date_doc = paid_to_date_doc + $3::NUMERIC,
           paid_to_date_lc = paid_to_date_lc + $4::NUMERIC,
           open_amount_lc = $5::NUMERIC,
           doc_status = CASE WHEN $6 THEN 'CLOSED' ELSE 'OPEN' END,
           payment_je_id = $7,
           receipt_number = $8,
           updated_at = NOW()
         WHERE company_id = $1 AND doc_entry = $2`,
        [
          ctx.companyId,
          Number(inv.doc_entry),
          colDoc.toFixed(2),
          totalCollectedLc.toFixed(2),
          remainingLc.gt(0) ? remainingLc.toFixed(2) : '0.00',
          isClosed,
          pmtJe.transId,
          receiptNumber,
        ]
      );

      // Aplicar cobro en orden de vencimiento sobre cuotas
      let remToInst = totalCollectedLc;
      const instRes = await client.query(
        `SELECT * FROM sls_document_installments
         WHERE company_id = $1 AND obj_type = 13 AND doc_entry = $2 AND status = 'OPEN'
         ORDER BY installment_id ASC FOR UPDATE`,
        [ctx.companyId, Number(inv.doc_entry)]
      );
      for (const inst of instRes.rows) {
        if (remToInst.lte(0)) break;
        const instOpen = ErpDecimal.from(String(inst.total_lc), 2).sub(ErpDecimal.from(String(inst.paid_lc), 2));
        if (instOpen.lte(0)) continue;
        const applyInst = remToInst.gt(instOpen) ? instOpen : remToInst;
        const applyDoc = exch.gt(0) ? applyInst.div(exch, 2) : applyInst;
        const closedInst = applyInst.gte(instOpen);
        await client.query(
          `UPDATE sls_document_installments SET
             paid_lc = paid_lc + $4::NUMERIC,
             paid_doc = paid_doc + $5::NUMERIC,
             status = CASE WHEN $6 THEN 'CLOSED' ELSE 'OPEN' END
           WHERE company_id = $1 AND obj_type = 13 AND doc_entry = $2 AND installment_id = $3`,
          [
            ctx.companyId,
            Number(inv.doc_entry),
            Number(inst.installment_id),
            applyInst.toFixed(2),
            applyDoc.toFixed(2),
            closedInst,
          ]
        );
        remToInst = remToInst.sub(applyInst);
      }

      if (input.posSessionId) {
        await client.query(
          `UPDATE sls_pos_sessions SET
             expected_cash_lc = expected_cash_lc + $3::NUMERIC,
             expected_card_lc = expected_card_lc + $4::NUMERIC,
             expected_transfer_lc = expected_transfer_lc + $5::NUMERIC,
             expected_check_lc = expected_check_lc + $6::NUMERIC,
             expected_wht_lc = expected_wht_lc + $7::NUMERIC
           WHERE company_id = $1 AND session_id = $2 AND status = 'OPEN'`,
          [
            ctx.companyId,
            input.posSessionId,
            cashLc.toFixed(2),
            cardLc.toFixed(2),
            transferLc.toFixed(2),
            checkLc.toFixed(2),
            whtLc.toFixed(2),
          ]
        );
      }

      const recIns = await client.query(
        `INSERT INTO sls_official_receipts (
           company_id, receipt_number, receipt_date, bp_id, bp_code, bp_name, bp_tax_id,
           invoice_doc_entry, invoice_voucher_number, currency_code, exchange_rate,
           cash_amount_lc, transfer_amount_lc, card_amount_lc, check_amount_lc,
           wht_iva_amount_lc, wht_cert_number, total_collected_lc, change_given_lc,
           pos_session_id, journal_entry_id, recon_num, status, remarks, created_by
         ) VALUES (
           $1, $2, $3::DATE, $4, $5, $6, $7,
           $8, $9, $10, $11,
           $12, $13, $14, $15,
           $16, $17, $18, $19,
           $20, $21, $22, 'POSTED', $23, $24
         ) RETURNING *`,
        [
          ctx.companyId,
          receiptNumber,
          receiptDate,
          Number(inv.bp_id),
          String(inv.bp_code),
          String(inv.bp_name),
          inv.bp_tax_id ? String(inv.bp_tax_id) : null,
          Number(inv.doc_entry),
          inv.py_voucher_number ? String(inv.py_voucher_number) : `#${inv.doc_num}`,
          String(inv.currency_code ?? settings.localCurrency).trim(),
          String(inv.exchange_rate ?? '1'),
          cashLc.toFixed(2),
          transferLc.toFixed(2),
          cardLc.toFixed(2),
          checkLc.toFixed(2),
          whtLc.toFixed(2),
          input.whtSuffered?.certificateNumber?.trim() || null,
          totalCollectedLc.toFixed(2),
          changeGivenLc.toFixed(2),
          input.posSessionId ?? null,
          pmtJe.transId,
          reconNum,
          input.remarks?.trim() || null,
          ctx.userId,
        ]
      );

      await client.query(
        `UPDATE bp_master SET account_balance_lc = balance_lc, account_balance_sc = balance_sc
         WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, Number(inv.bp_id)]
      );

      const finalInvRes = await client.query(
        `SELECT * FROM sls_invoices WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, Number(inv.doc_entry)]
      );
      return {
        receipt: this.mapOfficialReceiptRow(recIns.rows[0]),
        invoice: await this.mapHeaderDocInTx(client, 13, finalInvRes.rows[0], 'sls_invoice_lines'),
      };
    });
  }

  async emitDeliveryRemision(
    ctx: Mod02Context,
    deliveryDocEntry: number,
    input: {
      driverDocNumber: string;
      driverName: string;
      vehiclePlate: string;
      trailerPlate?: string | null;
      issueDate?: string;
      transferStartDate?: string;
      transferEndDate?: string;
      originDepartmentCode?: number;
      originAddress?: string;
      destDepartmentCode?: number;
      destAddress?: string;
      timbradoId?: number | null;
      timbradoNumber?: string | null;
      remisionNumber?: string | null;
      remarks?: string | null;
    }
  ): Promise<{ remision: Awaited<ReturnType<Mod09InventoryPgService['createRemisionNote']>>; delivery: SalesDocHeaderSummaryDto }> {
    await this.ensureCompanySalesBootstrapped(ctx);

    const driverDocNumber = typeof input?.driverDocNumber === 'string' ? input.driverDocNumber.trim() : '';
    const driverName = typeof input?.driverName === 'string' ? input.driverName.trim() : '';
    const vehiclePlate = typeof input?.vehiclePlate === 'string' ? input.vehiclePlate.trim().toUpperCase() : '';
    if (!driverDocNumber || !driverName || !vehiclePlate) {
      throw new Mod05ApiError(
        422,
        'SLS_REMISION_TRANSPORT_REQUIRED',
        'Debe informar CI del chofer, nombre del chofer y chapa del vehículo para emitir la remisión.'
      );
    }

    const prep = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const delRes = await client.query(
        `SELECT * FROM sls_deliveries WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, deliveryDocEntry]
      );
      if (!delRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_DELIVERY_NOT_FOUND', `Entrega #${deliveryDocEntry} no encontrada.`);
      }
      const del = delRes.rows[0];
      if (String(del.doc_status) === 'CANCELLED') {
        throw new Mod05ApiError(409, 'SLS_DELIVERY_CANCELLED', 'No se puede emitir remisión para una entrega anulada.');
      }
      if (del.linked_remision_id !== null && del.linked_remision_id !== undefined) {
        throw new Mod05ApiError(
          409,
          'SLS_DELIVERY_REMISION_EXISTS',
          `La entrega #${del.doc_num} ya tiene la remisión ${del.linked_remision_number ?? `#${del.linked_remision_id}`} vinculada.`
        );
      }
      const dlRes = await client.query(
        `SELECT * FROM sls_delivery_lines WHERE company_id = $1 AND doc_entry = $2 ORDER BY line_num`,
        [ctx.companyId, deliveryDocEntry]
      );
      const bpRes = await client.query(
        `SELECT bp_name, tax_id, billing_address FROM bp_master WHERE company_id = $1 AND bp_id = $2 LIMIT 1`,
        [ctx.companyId, Number(del.bp_id)]
      );
      const bpRow = bpRes.rows[0];
      const shipAddrRes = await client.query(
        `SELECT street, street_no, city FROM bp_addresses
         WHERE company_id = $1 AND bp_id = $2 AND address_type = 'SHIP_TO'
         ORDER BY is_default DESC, address_id ASC LIMIT 1`,
        [ctx.companyId, Number(del.bp_id)]
      );
      const shipRow = shipAddrRes.rows[0];
      const shipAddrStr = shipRow
        ? [shipRow.street, shipRow.street_no, shipRow.city].filter(Boolean).join(', ')
        : '';
      const whCode = dlRes.rows[0]?.warehouse_code ? String(dlRes.rows[0].warehouse_code) : 'WH-01';
      let whOriginDept = 1;
      let whOriginAddr = 'Av. Aviadores del Chaco, Asunción';
      const whTblChk = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'inv_warehouses' LIMIT 1`
      );
      if (whTblChk.rows.length) {
        const whRes = await client.query(
          `SELECT department_code, street_address, city_name, name FROM inv_warehouses WHERE company_id = $1 AND warehouse_code = $2 LIMIT 1`,
          [ctx.companyId, whCode]
        );
        if (whRes.rows.length) {
          whOriginDept = Number(whRes.rows[0].department_code ?? 1);
          whOriginAddr = String(
            whRes.rows[0].street_address || whRes.rows[0].city_name || whRes.rows[0].name
          ).trim();
        }
      }

      const issueDate = (input.issueDate ?? isoDate(del.posting_date)).slice(0, 10);
      return {
        issueDate,
        bpId: Number(del.bp_id),
        bpTaxId: bpRow?.tax_id ? String(bpRow.tax_id) : del.bp_tax_id ? String(del.bp_tax_id) : null,
        bpName: bpRow?.bp_name ? String(bpRow.bp_name) : String(del.bp_name),
        originDepartmentCode: input.originDepartmentCode ?? whOriginDept,
        originAddress: input.originAddress?.trim() || whOriginAddr,
        destDepartmentCode: input.destDepartmentCode ?? 1,
        destAddress:
          input.destAddress?.trim() ||
          String(shipAddrStr || bpRow?.billing_address || 'Asunción, Paraguay').trim(),
        lines: dlRes.rows
          .filter((l) => String(l.tree_type ?? 'NONE') !== 'SALES_BOM_PARENT')
          .map((l) => ({
            itemCode: l.item_code ? String(l.item_code) : `SRV-${l.line_num}`,
            description: String(l.description),
            uomCode: 'UN',
            quantity: Number(l.quantity),
          })),
      };
    });

    const invSvc = new Mod09InventoryPgService(this.pool);
    const remision = await invSvc.createRemisionNote(ctx, {
      issueDate: prep.issueDate,
      transferStartDate: (input.transferStartDate ?? prep.issueDate).slice(0, 10),
      transferEndDate: (input.transferEndDate ?? prep.issueDate).slice(0, 10),
      reasonCode: 'VENTA',
      originDepartmentCode: prep.originDepartmentCode,
      originAddress: prep.originAddress,
      destDepartmentCode: prep.destDepartmentCode,
      destAddress: prep.destAddress,
      recipientBpId: prep.bpId,
      recipientTaxId: prep.bpTaxId,
      recipientName: prep.bpName,
      driverDocNumber,
      driverName,
      vehiclePlate,
      trailerPlate: input.trailerPlate ?? null,
      timbradoId: input.timbradoId ?? null,
      timbradoNumber: input.timbradoNumber ?? null,
      remisionNumber: input.remisionNumber ?? null,
      remarks: input.remarks ?? `Remisión Entrega de Venta #${deliveryDocEntry}`,
      lines: prep.lines,
    });

    const delivery = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const upd = await client.query(
        `UPDATE sls_deliveries SET linked_remision_id = $3, linked_remision_number = $4
         WHERE company_id = $1 AND doc_entry = $2 RETURNING *`,
        [ctx.companyId, deliveryDocEntry, remision.remisionId, remision.remisionNumber]
      );
      return this.mapHeaderDocInTx(client, 15, upd.rows[0], 'sls_delivery_lines');
    });

    return { remision, delivery };
  }

  async listPosCashMovements(
    ctx: Mod02Context,
    sessionId: number
  ): Promise<PosCashMovementDto[]> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT movement_id, session_id, movement_type, amount_lc, reason, journal_entry_id, created_by, created_at
           FROM sls_pos_cash_movements
          WHERE company_id = $1 AND session_id = $2
          ORDER BY movement_id DESC`,
        [ctx.companyId, sessionId]
      );
      return res.rows.map((r) => ({
        movementId: Number(r.movement_id),
        sessionId: Number(r.session_id),
        movementType: String(r.movement_type) as PosCashMovementType,
        amountLc: String(r.amount_lc),
        reason: String(r.reason),
        journalEntryId: r.journal_entry_id != null ? Number(r.journal_entry_id) : null,
        cashierOperatorId: r.cashier_operator_id != null ? Number(r.cashier_operator_id) : null,
        cashierName: r.cashier_name ? String(r.cashier_name) : null,
        authorizedByOperatorId:
          r.authorized_by_operator_id != null ? Number(r.authorized_by_operator_id) : null,
        authorizedByName: r.authorized_by_name ? String(r.authorized_by_name) : null,
        createdBy: Number(r.created_by),
        createdAt:
          r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      }));
    });
  }

  async recordPosCashMovement(
    ctx: Mod02Context,
    sessionId: number,
    input: {
      movementType: PosCashMovementType;
      amountLc: number | string;
      reason: string;
      operatorToken?: string | null;
      supervisorOperatorId?: number;
      supervisorOperatorCode?: string;
      supervisorPin?: string;
    }
  ): Promise<{ movement: PosCashMovementDto; session: SlsPosSessionDto }> {
    await this.ensureCompanySalesBootstrapped(ctx);
    const amount = ErpDecimal.from(String(input.amountLc ?? '0'), 2);
    if (amount.lte(0)) {
      throw new Mod05ApiError(
        422,
        'SLS_POS_INVALID_MOVEMENT_AMOUNT',
        'El monto de sangría o ingreso debe ser mayor a cero.'
      );
    }
    const reason = (input.reason ?? '').trim();
    if (reason.length < 3) {
      throw new Mod05ApiError(
        422,
        'SLS_POS_MOVEMENT_REASON_REQUIRED',
        'Indicá el motivo del movimiento de caja (mínimo 3 caracteres).'
      );
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const sRes = await client.query(
        `SELECT * FROM sls_pos_sessions WHERE company_id = $1 AND session_id = $2 FOR UPDATE`,
        [ctx.companyId, sessionId]
      );
      if (!sRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_POS_SESSION_NOT_FOUND', `Turno POS #${sessionId} no encontrado.`);
      }
      if (String(sRes.rows[0].status) !== 'OPEN') {
        throw new Mod05ApiError(
          409,
          'SLS_POS_SESSION_CLOSED',
          'No se pueden registrar movimientos sobre un turno cerrado.'
        );
      }

      const sessionCashierName = String(sRes.rows[0].cashier_name ?? '').trim();
      if (!sessionCashierName) {
        throw new Mod05ApiError(
          409,
          'SLS_POS_SESSION_CASHIER_REQUIRED',
          'El turno no tiene un cajero activo asignado.'
        );
      }

      const verifiedOp = input.operatorToken
        ? await this.resolveVerifiedOperatorFromTokenInTx(client, ctx, input.operatorToken)
        : null;
      const actorOperatorId =
        verifiedOp?.operatorId ??
        (sRes.rows[0].cashier_operator_id != null
          ? Number(sRes.rows[0].cashier_operator_id)
          : null);
      const actorName = verifiedOp?.displayName ?? sessionCashierName;

      let authorizedByOperatorId: number | null = null;
      let authorizedByName: string | null = null;

      // D4: Exigir PIN de Supervisor únicamente para sangrías / retiros de efectivo (CASH_OUT)
      if (input.movementType === 'CASH_OUT') {
        if (input.supervisorPin && String(input.supervisorPin).trim().length > 0) {
          const sup = await this.assertOperatorPinInTx(client, ctx, {
            operatorId: input.supervisorOperatorId,
            operatorCode: input.supervisorOperatorCode,
            pin: input.supervisorPin,
            requiredRole: 'SUPERVISOR',
            sessionId,
          });
          authorizedByOperatorId = sup.operatorId;
          authorizedByName = sup.displayName;
          await client.query(
            `INSERT INTO sls_pos_audit_events (
               company_id, session_id, event_type, actor_user_id, actor_name, metadata_json
             ) VALUES ($1, $2, 'SUPERVISOR_OVERRIDE', $3, $4, $5::JSONB)`,
            [
              ctx.companyId,
              sessionId,
              sup.userId || ctx.userId,
              sup.displayName,
              JSON.stringify({ action: 'CASH_OUT', amountLc: amount.toFixed(2), reason }),
            ]
          );
        } else if (verifiedOp?.operatorRole === 'SUPERVISOR') {
          authorizedByOperatorId = verifiedOp.operatorId;
          authorizedByName = verifiedOp.displayName;
        } else {
          const supCntRes = await client.query(
            `SELECT COUNT(*)::INT AS cnt
             FROM sls_pos_operators
             WHERE company_id = $1 AND operator_role = 'SUPERVISOR' AND is_active = TRUE`,
            [ctx.companyId]
          );
          const hasSupervisors = Number(supCntRes.rows[0]?.cnt ?? 0) > 0;
          const isAdminCtx =
            ctx.roleCode === 'OWNER_ADMIN' || ctx.roleCode === 'GENERAL_MANAGER';
          if (hasSupervisors || !isAdminCtx) {
            throw new Mod05ApiError(
              403,
              'POS_SUPERVISOR_PIN_REQUIRED',
              'Las sangrías o retiros de efectivo requieren autorización con PIN de Supervisor.'
            );
          }
          authorizedByName = actorName;
        }
      }

      const transitAcct = await client.query(
        `SELECT 1 FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.01.004' LIMIT 1`,
        [ctx.companyId]
      );
      if (!transitAcct.rows.length) {
        await this.finance.seedStandard8DrawerAccountsInTx(client, ctx);
      }

      const today = new Date().toISOString().slice(0, 10);
      const registerCode = String(sRes.rows[0].register_code ?? `CAJA-${sessionId}`);
      const isCashOut = input.movementType === 'CASH_OUT';
      const movementLabel = isCashOut ? 'Sangría' : 'Ingreso cambio';
      const je = await this.finance.postJournalEntryInTx(
        client,
        ctx,
        {
          transType: 30,
          postingDate: today,
          dueDate: today,
          taxDate: today,
          memo: `PDV ${registerCode} · ${movementLabel}: ${reason}`,
          lines: [
            {
              accountCode: isCashOut ? '1.1.01.004' : '1.1.01.001',
              debitLC: amount.toFixed(2),
              lineMemo: `${movementLabel} caja PDV (${reason})`,
            },
            {
              accountCode: isCashOut ? '1.1.01.001' : '1.1.01.004',
              creditLC: amount.toFixed(2),
              lineMemo: `${movementLabel} caja PDV (${reason})`,
            },
          ],
        },
        { bypassBudgetCheck: true, sourceObjType: 30, sourceDocEntry: sessionId }
      );

      const ins = await client.query(
        `INSERT INTO sls_pos_cash_movements (
           company_id, session_id, movement_type, amount_lc, reason, journal_entry_id,
           cashier_operator_id, cashier_name, authorized_by_operator_id, authorized_by_name,
           created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING movement_id, session_id, movement_type, amount_lc, reason, journal_entry_id,
                   cashier_operator_id, cashier_name, authorized_by_operator_id, authorized_by_name,
                   created_by, created_at`,
        [
          ctx.companyId,
          sessionId,
          input.movementType,
          amount.toFixed(2),
          reason,
          je.transId,
          actorOperatorId,
          actorName,
          authorizedByOperatorId,
          authorizedByName,
          verifiedOp?.userId || ctx.userId,
        ]
      );

      const delta =
        input.movementType === 'CASH_IN' ? amount : ErpDecimal.zero(2).sub(amount);
      const upd = await client.query(
        `UPDATE sls_pos_sessions
            SET expected_cash_lc = expected_cash_lc + $3::NUMERIC
          WHERE company_id = $1 AND session_id = $2
          RETURNING *`,
        [ctx.companyId, sessionId, delta.toFixed(2)]
      );

      await client.query(
        `INSERT INTO sls_pos_audit_events (
           company_id, session_id, event_type, actor_user_id, actor_name, metadata_json
         ) VALUES ($1, $2, 'CASH_MOVEMENT', $3, $4, $5::JSONB)`,
        [
          ctx.companyId,
          sessionId,
          verifiedOp?.userId || ctx.userId,
          actorName,
          JSON.stringify({
            movementType: input.movementType,
            amountLc: amount.toFixed(2),
            reason,
            authorizedByName,
          }),
        ]
      );

      const r = ins.rows[0];
      return {
        movement: {
          movementId: Number(r.movement_id),
          sessionId: Number(r.session_id),
          movementType: String(r.movement_type) as PosCashMovementType,
          amountLc: String(r.amount_lc),
          reason: String(r.reason),
          journalEntryId: r.journal_entry_id != null ? Number(r.journal_entry_id) : null,
          cashierOperatorId: r.cashier_operator_id != null ? Number(r.cashier_operator_id) : null,
          cashierName: r.cashier_name ? String(r.cashier_name) : null,
          authorizedByOperatorId:
            r.authorized_by_operator_id != null ? Number(r.authorized_by_operator_id) : null,
          authorizedByName: r.authorized_by_name ? String(r.authorized_by_name) : null,
          createdBy: Number(r.created_by),
          createdAt:
            r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
        },
        session: this.mapPosSessionRow(upd.rows[0]),
      };
    });
  }

  async getPosSessionXReport(
    ctx: Mod02Context,
    sessionId: number,
    operatorToken?: string | null
  ): Promise<{
    blindMode: boolean;
    session: SlsPosSessionDto;
    movements: PosCashMovementDto[];
    summary: PosCashReportSummary | null;
  }> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const sRes = await client.query(
        `SELECT * FROM sls_pos_sessions WHERE company_id = $1 AND session_id = $2 LIMIT 1`,
        [ctx.companyId, sessionId]
      );
      if (!sRes.rows.length) {
        throw new Mod05ApiError(404, 'SLS_POS_SESSION_NOT_FOUND', `Turno POS #${sessionId} no encontrado.`);
      }
      const rawSession = this.mapPosSessionRow(sRes.rows[0]);
      const verifiedOp = operatorToken
        ? await this.resolveVerifiedOperatorFromTokenInTx(client, ctx, operatorToken)
        : null;
      const sec = await this.canActorSeeExpectedTotalsInTx(client, ctx, verifiedOp);

      const mRes = await client.query(
        `SELECT movement_id, session_id, movement_type, amount_lc, reason, journal_entry_id,
                cashier_operator_id, cashier_name, authorized_by_operator_id, authorized_by_name,
                created_by, created_at
           FROM sls_pos_cash_movements
          WHERE company_id = $1 AND session_id = $2
          ORDER BY movement_id DESC`,
        [ctx.companyId, sessionId]
      );
      const movements: PosCashMovementDto[] = mRes.rows.map((r) => ({
        movementId: Number(r.movement_id),
        sessionId: Number(r.session_id),
        movementType: String(r.movement_type) as PosCashMovementType,
        amountLc: String(r.amount_lc),
        reason: String(r.reason),
        journalEntryId: r.journal_entry_id != null ? Number(r.journal_entry_id) : null,
        cashierOperatorId: r.cashier_operator_id != null ? Number(r.cashier_operator_id) : null,
        cashierName: r.cashier_name ? String(r.cashier_name) : null,
        authorizedByOperatorId:
          r.authorized_by_operator_id != null ? Number(r.authorized_by_operator_id) : null,
        authorizedByName: r.authorized_by_name ? String(r.authorized_by_name) : null,
        createdBy: Number(r.created_by),
        createdAt:
          r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      }));

      if (!sec.canSeeExpectedTotals && rawSession.status === 'OPEN') {
        return {
          blindMode: true,
          session: this.maskPosSessionExpected(rawSession),
          movements,
          summary: null,
        };
      }

      const netMovementsDec = movements.reduce((sum, m) => {
        const amt = ErpDecimal.from(String(m.amountLc || '0'), 2);
        return m.movementType === 'CASH_IN' ? sum.add(amt) : sum.sub(amt);
      }, ErpDecimal.zero(2));
      const cashSalesDec = ErpDecimal.from(String(rawSession.expectedCashLc || '0'), 2).sub(
        netMovementsDec
      );
      const cashSalesPyg = cashSalesDec.gt(0) ? cashSalesDec.toFixed(0) : '0';

      const summary = computePosCashReport({
        openingFloatPyg: rawSession.openingFloatLc,
        cashSalesPyg,
        sipapQrSalesPyg: rawSession.expectedTransferLc,
        cardSalesPyg: rawSession.expectedCardLc,
        checkSalesPyg: rawSession.expectedCheckLc,
        movements,
        countedCashPyg: rawSession.countedCashLc,
      });

      return { blindMode: false, session: rawSession, movements, summary };
    });
  }

  private hashOperatorPin(pin: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
    return `${salt}:${derived}`;
  }

  private verifyOperatorPinHash(pin: string, stored: string): boolean {
    const parts = stored.split(':');
    if (parts.length !== 2) return false;
    const [salt, hashHex] = parts;
    if (!salt || !hashHex) return false;
    const derived = crypto.scryptSync(pin, salt, 64);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  async listPosOperators(ctx: Mod02Context): Promise<PosOperatorDto[]> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT operator_id, user_id, operator_code, display_name, operator_role, is_active
         FROM sls_pos_operators
         WHERE company_id = $1 AND is_active = TRUE
         ORDER BY operator_role ASC, display_name ASC
         LIMIT 50`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        operatorId: Number(r.operator_id),
        userId: Number(r.user_id ?? 0),
        operatorCode: String(r.operator_code),
        displayName: String(r.display_name),
        operatorRole: String(r.operator_role) as PosOperatorDto['operatorRole'],
        isActive: Boolean(r.is_active),
      }));
    });
  }

  async upsertPosOperator(
    ctx: Mod02Context,
    input: {
      operatorCode: string;
      displayName: string;
      operatorRole?: 'CASHIER' | 'ATC_SELLER' | 'SUPERVISOR';
      pin: string;
      userId?: number;
      isActive?: boolean;
    }
  ): Promise<PosOperatorDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    const code = input.operatorCode.trim().toUpperCase().slice(0, 30);
    const name = input.displayName.trim().slice(0, 120);
    const pin = input.pin.trim();
    if (!code || code.length < 2) {
      throw new Mod05ApiError(422, 'POS_INVALID_OPERATOR_CODE', 'El código de operador debe tener al menos 2 caracteres.');
    }
    if (!name || name.length < 2) {
      throw new Mod05ApiError(422, 'POS_INVALID_OPERATOR_NAME', 'Ingresá el nombre visible del operador.');
    }
    if (!/^\d{4,6}$/.test(pin)) {
      throw new Mod05ApiError(422, 'POS_INVALID_PIN', 'El PIN rápido debe tener entre 4 y 6 dígitos numéricos.');
    }
    const role = input.operatorRole ?? 'CASHIER';
    const pinHash = this.hashOperatorPin(pin);

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO sls_pos_operators (
           company_id, user_id, operator_code, display_name, operator_role, pin_hash, is_active
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (company_id, operator_code) DO UPDATE SET
           user_id = EXCLUDED.user_id,
           display_name = EXCLUDED.display_name,
           operator_role = EXCLUDED.operator_role,
           pin_hash = EXCLUDED.pin_hash,
           is_active = EXCLUDED.is_active,
           updated_at = NOW()
         RETURNING operator_id, user_id, operator_code, display_name, operator_role, is_active`,
        [ctx.companyId, input.userId ?? ctx.userId, code, name, role, pinHash, input.isActive ?? true]
      );
      const r = res.rows[0];
      return {
        operatorId: Number(r.operator_id),
        userId: Number(r.user_id ?? 0),
        operatorCode: String(r.operator_code),
        displayName: String(r.display_name),
        operatorRole: String(r.operator_role) as PosOperatorDto['operatorRole'],
        isActive: Boolean(r.is_active),
      };
    });
  }

  async verifyPosOperatorPin(
    ctx: Mod02Context,
    input: {
      operatorId?: number;
      operatorCode?: string;
      pin: string;
      sessionId?: number | null;
    }
  ): Promise<PosOperatorDto> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const dto = await this.assertOperatorPinInTx(client, ctx, input);

      await client.query(
        `INSERT INTO sls_pos_audit_events (
           company_id, session_id, event_type, actor_user_id, actor_name, metadata_json
         ) VALUES ($1, $2, 'OPERATOR_SWITCH', $3, $4, $5::JSONB)`,
        [
          ctx.companyId,
          input.sessionId ?? null,
          dto.userId || ctx.userId,
          dto.displayName,
          JSON.stringify({ operatorId: dto.operatorId, operatorCode: dto.operatorCode, role: dto.operatorRole }),
        ]
      );

      const operatorToken = signPosOperatorToken({
        companyId: ctx.companyId,
        operatorId: dto.operatorId,
        operatorCode: dto.operatorCode,
        displayName: dto.displayName,
        operatorRole: dto.operatorRole,
        userId: dto.userId,
        sessionId: input.sessionId ?? null,
      });

      return { ...dto, operatorToken };
    });
  }

  async getPosBootstrap(
    ctx: Mod02Context,
    operatorToken?: string | null
  ): Promise<PosBootstrapPayload> {
    await this.ensureCompanySalesBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const compRes = await client.query(
        `SELECT company_code, legal_name, tax_id FROM adm_companies WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      const companySummary = {
        legalName: String(compRes.rows[0]?.legal_name ?? 'Sitto ERP'),
        taxId: String(compRes.rows[0]?.tax_id ?? ''),
      };
      const companyCode = compRes.rows[0]?.company_code ? String(compRes.rows[0].company_code) : null;

      let activeTimbrado: PosBootstrapPayload['activeTimbrado'] = null;
      if (companyCode) {
        try {
          const mod01Pool = getMod01Pool();
          const m1 = await mod01Pool.connect();
          try {
            const c1 = await m1.query(
              `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
              [companyCode]
            );
            if (c1.rows.length) {
              const mod01Cid = Number(c1.rows[0].company_id);
              await m1.query('BEGIN');
              await m1.query('SET LOCAL ROLE erp_app_user');
              await m1.query(`SELECT set_config('app.current_company_id', $1, true)`, [String(mod01Cid)]);
              const tRes = await m1.query(
                `SELECT timbrado_id, timbrado_number, valid_from, valid_to
                 FROM adm_py_timbrados
                 WHERE company_id = $1 AND doc_type_code IN ('FE', 'FAC') AND is_active = TRUE
                 ORDER BY valid_to DESC, timbrado_id DESC LIMIT 1`,
                [mod01Cid]
              );
              await m1.query('COMMIT');
              if (tRes.rows.length) {
                activeTimbrado = {
                  timbradoId: Number(tRes.rows[0].timbrado_id),
                  timbradoNumber: String(tRes.rows[0].timbrado_number).trim(),
                  validFrom: isoDate(tRes.rows[0].valid_from),
                  validTo: isoDate(tRes.rows[0].valid_to),
                };
              }
            }
          } catch {
            try {
              await m1.query('ROLLBACK');
            } catch {
              // noop
            }
          } finally {
            m1.release();
          }
        } catch {
          // Mod01 opcional en entornos de prueba aislados
        }
      }

      const verifiedTok = operatorToken
        ? await this.resolveVerifiedOperatorFromTokenInTx(client, ctx, operatorToken)
        : null;
      const sec = await this.canActorSeeExpectedTotalsInTx(client, ctx, verifiedTok);

      const sessRes = await client.query(
        `SELECT * FROM sls_pos_sessions WHERE company_id = $1 AND status = 'OPEN' ORDER BY session_id DESC LIMIT 1`,
        [ctx.companyId]
      );
      let openSession = sessRes.rows.length ? this.mapPosSessionRow(sessRes.rows[0]) : null;

      let movements: PosBootstrapPayload['movements'] = [];
      const paymentTotalsByMethod: Record<PosPaymentSplitMethod, string> = {
        CASH: '0.00',
        DEBIT_CARD: '0.00',
        CREDIT_CARD: '0.00',
        QR_DEBIT: '0.00',
        QR_CREDIT: '0.00',
        TRANSFER_SIPAP: '0.00',
        CHECK: '0.00',
      };

      if (openSession) {
        const movRes = await client.query(
          `SELECT * FROM sls_pos_cash_movements WHERE company_id = $1 AND session_id = $2 ORDER BY movement_id DESC LIMIT 100`,
          [ctx.companyId, openSession.sessionId]
        );
        movements = movRes.rows.map((r) => ({
          movementId: Number(r.movement_id),
          sessionId: Number(r.session_id),
          movementType: String(r.movement_type) as 'CASH_IN' | 'CASH_OUT',
          amountLc: String(r.amount_lc),
          reason: String(r.reason),
          journalEntryId: r.journal_entry_id != null ? Number(r.journal_entry_id) : null,
          cashierOperatorId: r.cashier_operator_id != null ? Number(r.cashier_operator_id) : null,
          cashierName: r.cashier_name ? String(r.cashier_name) : null,
          authorizedByOperatorId:
            r.authorized_by_operator_id != null ? Number(r.authorized_by_operator_id) : null,
          authorizedByName: r.authorized_by_name ? String(r.authorized_by_name) : null,
          createdBy: Number(r.created_by),
          createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
        }));

        if (sec.canSeeExpectedTotals) {
          const splitAgg = await client.query(
            `SELECT payment_method, COALESCE(SUM(amount_lc), 0) AS total_lc
             FROM sls_pos_payment_splits
             WHERE company_id = $1 AND session_id = $2
             GROUP BY payment_method`,
            [ctx.companyId, openSession.sessionId]
          );
          for (const r of splitAgg.rows) {
            const m = String(r.payment_method) as PosPaymentSplitMethod;
            if (m in paymentTotalsByMethod) {
              paymentTotalsByMethod[m] = String(r.total_lc ?? '0');
            }
          }
        } else {
          openSession = this.maskPosSessionExpected(openSession);
        }
      }

      const lastClosedRes = await client.query(
        `SELECT DISTINCT ON (register_code)
                session_id, register_code, closed_at,
                COALESCE(closing_retained_float_lc, counted_cash_lc, 0) AS retained_float_lc,
                counted_pos_total_lc, counted_transfer_total_lc, closed_by_name
         FROM sls_pos_sessions
         WHERE company_id = $1 AND status = 'CLOSED'
         ORDER BY register_code ASC, session_id DESC`,
        [ctx.companyId]
      );
      const lastClosedByRegister: Record<string, PosLastClosedRegisterDto> = {};
      for (const lr of lastClosedRes.rows) {
        const reg = String(lr.register_code);
        lastClosedByRegister[reg] = {
          sessionId: Number(lr.session_id),
          registerCode: reg,
          closedAt: lr.closed_at
            ? lr.closed_at instanceof Date
              ? lr.closed_at.toISOString()
              : String(lr.closed_at)
            : null,
          retainedFloatLc: String(lr.retained_float_lc ?? '0.00'),
          countedPosTotalLc:
            lr.counted_pos_total_lc !== null && lr.counted_pos_total_lc !== undefined
              ? String(lr.counted_pos_total_lc)
              : null,
          countedTransferTotalLc:
            lr.counted_transfer_total_lc !== null && lr.counted_transfer_total_lc !== undefined
              ? String(lr.counted_transfer_total_lc)
              : null,
          closedByName: lr.closed_by_name ? String(lr.closed_by_name) : null,
        };
      }

      const opRes = await client.query(
        `SELECT operator_id, user_id, operator_code, display_name, operator_role, is_active
         FROM sls_pos_operators
         WHERE company_id = $1 AND is_active = TRUE
         ORDER BY operator_role ASC, display_name ASC LIMIT 50`,
        [ctx.companyId]
      );
      const operators: PosOperatorDto[] = opRes.rows.map((r) => ({
        operatorId: Number(r.operator_id),
        userId: Number(r.user_id ?? 0),
        operatorCode: String(r.operator_code),
        displayName: String(r.display_name),
        operatorRole: String(r.operator_role) as PosOperatorDto['operatorRole'],
        isActive: Boolean(r.is_active),
      }));

      const verifiedOperator: PosOperatorDto | null = verifiedTok
        ? operators.find((o) => o.operatorId === verifiedTok.operatorId) ?? null
        : null;
      const securityPayload: PosBootstrapPayload['security'] = {
        canSeeExpectedTotals: sec.canSeeExpectedTotals,
        blindCloseForCashier: !sec.canSeeExpectedTotals,
        hasActiveOperators: sec.hasActiveOperators,
        hasActiveSupervisors: sec.hasActiveSupervisors,
        verifiedOperator,
      };

      const invTblChk = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'inv_items' LIMIT 1`
      );
      if (!invTblChk.rows.length) {
        return {
          companySummary,
          activeTimbrado,
          openSession,
          movements,
          paymentTotalsByMethod,
          operators,
          lastClosedByRegister,
          security: securityPayload,
          warehouses: [],
          uoms: [],
          uomGroups: [],
          itemPrices: [],
          warehouseStock: [],
          batchStock: [],
          items: [],
        };
      }

      const [whRes, uomsRes, uomGrpRes, uomLineRes, itemsRes] = await Promise.all([
        client.query(
          `SELECT warehouse_id, warehouse_code, name, is_active FROM inv_warehouses WHERE company_id = $1 AND is_active = TRUE ORDER BY warehouse_id ASC LIMIT 50`,
          [ctx.companyId]
        ),
        client.query(
          `SELECT uom_id, uom_code, uom_name, is_active FROM inv_uoms WHERE company_id = $1 AND is_active = TRUE ORDER BY uom_id ASC LIMIT 50`,
          [ctx.companyId]
        ),
        client.query(
          `SELECT uom_group_id, code, name, base_uom_id FROM inv_uom_groups WHERE company_id = $1 ORDER BY uom_group_id ASC LIMIT 50`,
          [ctx.companyId]
        ),
        client.query(
          `SELECT uom_group_id, alt_uom_id, alt_qty, base_qty FROM inv_uom_group_lines WHERE company_id = $1 LIMIT 200`,
          [ctx.companyId]
        ),
        client.query(
          `WITH pop30 AS (
             SELECT il.item_code,
                    COUNT(DISTINCT il.doc_entry)::INT AS sale_hits,
                    COALESCE(SUM(il.quantity), 0) AS qty_sold
             FROM sls_invoice_lines il
             JOIN sls_invoices i ON i.company_id = il.company_id AND i.doc_entry = il.doc_entry
             WHERE il.company_id = $1
               AND i.cancel_status = 'NONE'
               AND i.posting_date >= (CURRENT_DATE - INTERVAL '30 days')
             GROUP BY il.item_code
           )
           SELECT i.item_id, i.item_code, i.item_name, i.default_barcode, i.brand, i.image_url,
                  g.name AS group_name, i.uom_group_id, i.inv_uom_id, i.sales_uom_id,
                  i.default_tax_code, i.tracking_method, i.is_inventory_item, i.item_type,
                  COALESCE(
                    (SELECT ip.price
                     FROM prc_item_prices ip
                     JOIN prc_price_lists pl ON pl.company_id = ip.company_id AND pl.price_list_id = ip.price_list_id
                     WHERE ip.company_id = i.company_id AND ip.item_id = i.item_id
                     ORDER BY pl.list_num ASC, ip.price_list_id ASC LIMIT 1),
                    0
                  ) AS sales_price_lc,
                  COALESCE(
                    (SELECT SUM(s.in_stock_qty) FROM inv_item_warehouse_stock s WHERE s.company_id = i.company_id AND s.item_id = i.item_id),
                    0
                  ) AS total_in_stock,
                  COALESCE(p.sale_hits, 0) AS popularity_score_30d
           FROM inv_items i
           LEFT JOIN inv_item_groups g ON g.company_id = i.company_id AND g.item_group_id = i.item_group_id
           LEFT JOIN pop30 p ON p.item_code = i.item_code
           WHERE i.company_id = $1
             AND i.is_active = TRUE
             AND i.is_frozen = FALSE
             AND i.is_sales_item = TRUE
           ORDER BY
             CASE WHEN COALESCE((SELECT SUM(s.in_stock_qty) FROM inv_item_warehouse_stock s WHERE s.company_id = i.company_id AND s.item_id = i.item_id), 0) > 0 THEN 0 ELSE 1 END ASC,
             COALESCE(p.sale_hits, 0) DESC,
             COALESCE(p.qty_sold, 0) DESC,
             i.item_name ASC
           LIMIT 100`,
          [ctx.companyId]
        ),
      ]);

      const itemIds = itemsRes.rows
        .map((r) => Number(r.item_id))
        .filter((id) => Number.isFinite(id) && id > 0);
      const [ipRes, wsRes, bsRes] = itemIds.length
        ? await Promise.all([
            client.query(
              `SELECT ip.price_list_id, ip.item_id, ip.uom_id, ip.price
               FROM prc_item_prices ip
               JOIN prc_price_lists pl ON pl.company_id = ip.company_id AND pl.price_list_id = ip.price_list_id
               WHERE ip.company_id = $1 AND ip.item_id = ANY($2::BIGINT[])
               ORDER BY pl.list_num ASC, ip.price_list_id ASC`,
              [ctx.companyId, itemIds]
            ),
            client.query(
              `SELECT item_id, warehouse_id, in_stock_qty
               FROM inv_item_warehouse_stock
               WHERE company_id = $1 AND item_id = ANY($2::BIGINT[])`,
              [ctx.companyId, itemIds]
            ),
            client.query(
              `SELECT bs.batch_id, bs.item_id, bs.warehouse_id, w.warehouse_code,
                      b.batch_number, b.expiration_date, b.status,
                      SUM(bs.on_hand_qty) AS on_hand_qty
               FROM inv_batch_stock bs
               JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
               JOIN inv_warehouses w ON w.company_id = bs.company_id AND w.warehouse_id = bs.warehouse_id
               WHERE bs.company_id = $1
                 AND bs.item_id = ANY($2::BIGINT[])
                 AND bs.on_hand_qty > 0
                 AND b.status = 'RELEASED'
               GROUP BY bs.batch_id, bs.item_id, bs.warehouse_id, w.warehouse_code, b.batch_number, b.expiration_date, b.status
               ORDER BY b.expiration_date ASC NULLS LAST, bs.batch_id ASC`,
              [ctx.companyId, itemIds]
            ),
          ])
        : [
            { rows: [] as Array<Record<string, unknown>> },
            { rows: [] as Array<Record<string, unknown>> },
            { rows: [] as Array<Record<string, unknown>> },
          ];

      const items: PosBootstrapCatalogItemDto[] = itemsRes.rows.map((r) => {
        const dTax = String(r.default_tax_code ?? 'IVA10').trim().toUpperCase();
        const taxRatePct = dTax === 'IVA5' ? 5 : dTax === 'EXENTA' || dTax === 'EXENTO' ? 0 : 10;
        return {
          itemId: Number(r.item_id),
          itemCode: String(r.item_code),
          itemName: String(r.item_name),
          defaultBarcode: r.default_barcode ? String(r.default_barcode) : null,
          brand: r.brand ? String(r.brand) : null,
          imageUrl: r.image_url ? String(r.image_url) : null,
          groupName: r.group_name ? String(r.group_name) : null,
          uomGroupId: Number(r.uom_group_id),
          invUomId: Number(r.inv_uom_id),
          salesUomId: Number(r.sales_uom_id),
          defaultTaxCode: dTax || 'IVA10',
          taxRatePct,
          trackingMethod: (String(r.tracking_method ?? 'NONE') as 'NONE' | 'BATCH' | 'SERIAL'),
          isInventoryItem:
            r.is_inventory_item !== false &&
            !['LABOR', 'TRAVEL'].includes(String(r.item_type ?? 'ITEMS').toUpperCase()),
          salesPriceLc: String(r.sales_price_lc ?? '0'),
          totalInStockQty: String(r.total_in_stock ?? '0'),
          popularityScore30d: Number(r.popularity_score_30d ?? 0),
        };
      });

      return {
        companySummary,
        activeTimbrado,
        openSession,
        movements,
        paymentTotalsByMethod,
        operators,
        lastClosedByRegister,
        security: securityPayload,
        warehouses: whRes.rows.map((r) => ({
          warehouseId: Number(r.warehouse_id),
          warehouseCode: String(r.warehouse_code),
          name: String(r.name),
          isActive: Boolean(r.is_active),
        })),
        uoms: uomsRes.rows.map((r) => ({
          uomId: Number(r.uom_id),
          uomCode: String(r.uom_code),
          uomName: String(r.uom_name),
          isActive: Boolean(r.is_active),
        })),
        uomGroups: uomGrpRes.rows.map((r) => ({
          uomGroupId: Number(r.uom_group_id),
          code: String(r.code),
          name: String(r.name),
          baseUomId: Number(r.base_uom_id),
          lines: uomLineRes.rows
            .filter((l) => Number(l.uom_group_id) === Number(r.uom_group_id))
            .map((l) => ({
              altUomId: Number(l.alt_uom_id),
              altQty: String(l.alt_qty),
              baseQty: String(l.base_qty),
            })),
        })),
        itemPrices: ipRes.rows.map((r) => ({
          priceListId: Number(r.price_list_id),
          itemId: Number(r.item_id),
          uomId: Number(r.uom_id),
          price: String(r.price),
        })),
        warehouseStock: wsRes.rows.map((r) => ({
          itemId: Number(r.item_id),
          warehouseId: Number(r.warehouse_id),
          inStockQty: String(r.in_stock_qty),
        })),
        batchStock: bsRes.rows.map((r) => ({
          batchId: Number(r.batch_id),
          itemId: Number(r.item_id),
          warehouseId: Number(r.warehouse_id),
          warehouseCode: String(r.warehouse_code),
          batchNumber: String(r.batch_number),
          expirationDate: r.expiration_date ? isoDate(r.expiration_date) : null,
          status: String(r.status),
          onHandQty: String(r.on_hand_qty),
        })),
        items,
      };
    });
  }

  async searchPosCatalog(
    ctx: Mod02Context,
    opts?: { q?: string | null; limit?: number; warehouseId?: number | null }
  ): Promise<{
    items: PosBootstrapCatalogItemDto[];
    itemPrices: PosBootstrapPayload['itemPrices'];
    warehouseStock: PosBootstrapPayload['warehouseStock'];
    batchStock: PosBootstrapPayload['batchStock'];
  }> {
    await this.ensureCompanySalesBootstrapped(ctx);
    const q = String(opts?.q ?? '').trim();
    const limit = Math.min(50, Math.max(1, Math.floor(opts?.limit ?? 30)));
    const whIdFilter = opts?.warehouseId ?? null;

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const invTblChk = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'inv_items' LIMIT 1`
      );
      if (!invTblChk.rows.length) {
        return { items: [], itemPrices: [], warehouseStock: [], batchStock: [] };
      }

      const likeQ = `%${q}%`;
      const itemsRes = await client.query(
        `WITH pop30 AS (
           SELECT il.item_code,
                  COUNT(DISTINCT il.doc_entry)::INT AS sale_hits
           FROM sls_invoice_lines il
           JOIN sls_invoices i ON i.company_id = il.company_id AND i.doc_entry = il.doc_entry
           WHERE il.company_id = $1
             AND i.cancel_status = 'NONE'
             AND i.posting_date >= (CURRENT_DATE - INTERVAL '30 days')
           GROUP BY il.item_code
         )
         SELECT i.item_id, i.item_code, i.item_name, i.default_barcode, i.brand, i.image_url,
                g.name AS group_name, i.uom_group_id, i.inv_uom_id, i.sales_uom_id,
                i.default_tax_code, i.tracking_method, i.is_inventory_item, i.item_type,
                COALESCE(
                  (SELECT ip.price
                   FROM prc_item_prices ip
                   JOIN prc_price_lists pl ON pl.company_id = ip.company_id AND pl.price_list_id = ip.price_list_id
                   WHERE ip.company_id = i.company_id AND ip.item_id = i.item_id
                   ORDER BY pl.list_num ASC, ip.price_list_id ASC LIMIT 1),
                  0
                ) AS sales_price_lc,
                COALESCE(
                  (SELECT SUM(s.in_stock_qty) FROM inv_item_warehouse_stock s
                   WHERE s.company_id = i.company_id AND s.item_id = i.item_id
                     AND ($4::BIGINT IS NULL OR s.warehouse_id = $4::BIGINT)),
                  0
                ) AS total_in_stock,
                COALESCE(p.sale_hits, 0) AS popularity_score_30d
         FROM inv_items i
         LEFT JOIN inv_item_groups g ON g.company_id = i.company_id AND g.item_group_id = i.item_group_id
         LEFT JOIN pop30 p ON p.item_code = i.item_code
         WHERE i.company_id = $1
           AND i.is_active = TRUE
           AND i.is_frozen = FALSE
           AND i.is_sales_item = TRUE
           AND (
             $2::TEXT = ''
             OR LOWER(COALESCE(i.default_barcode, '')) = LOWER($2::TEXT)
             OR LOWER(i.item_code) = LOWER($2::TEXT)
             OR i.item_name ILIKE $3::TEXT
             OR i.item_code ILIKE $3::TEXT
             OR COALESCE(i.default_barcode, '') ILIKE $3::TEXT
             OR COALESCE(i.brand, '') ILIKE $3::TEXT
           )
         ORDER BY
           CASE
             WHEN $2::TEXT <> '' AND (LOWER(COALESCE(i.default_barcode, '')) = LOWER($2::TEXT) OR LOWER(i.item_code) = LOWER($2::TEXT)) THEN 0
             ELSE 1
           END ASC,
           COALESCE(p.sale_hits, 0) DESC,
           i.item_name ASC
         LIMIT $5`,
        [ctx.companyId, q, likeQ, whIdFilter, limit]
      );

      if (!itemsRes.rows.length) {
        return { items: [], itemPrices: [], warehouseStock: [], batchStock: [] };
      }

      const itemIds = itemsRes.rows.map((r) => Number(r.item_id));
      const [ipRes, wsRes, bsRes] = await Promise.all([
        client.query(
          `SELECT ip.price_list_id, ip.item_id, ip.uom_id, ip.price
           FROM prc_item_prices ip
           JOIN prc_price_lists pl ON pl.company_id = ip.company_id AND pl.price_list_id = ip.price_list_id
           WHERE ip.company_id = $1 AND ip.item_id = ANY($2::BIGINT[])
           ORDER BY pl.list_num ASC, ip.price_list_id ASC LIMIT 200`,
          [ctx.companyId, itemIds]
        ),
        client.query(
          `SELECT item_id, warehouse_id, in_stock_qty
           FROM inv_item_warehouse_stock
           WHERE company_id = $1 AND item_id = ANY($2::BIGINT[])
           LIMIT 200`,
          [ctx.companyId, itemIds]
        ),
        client.query(
          `SELECT bs.batch_id, bs.item_id, bs.warehouse_id, w.warehouse_code,
                  b.batch_number, b.expiration_date, b.status,
                  SUM(bs.on_hand_qty) AS on_hand_qty
           FROM inv_batch_stock bs
           JOIN inv_batches b ON b.company_id = bs.company_id AND b.batch_id = bs.batch_id
           JOIN inv_warehouses w ON w.company_id = bs.company_id AND w.warehouse_id = bs.warehouse_id
           WHERE bs.company_id = $1 AND bs.item_id = ANY($2::BIGINT[])
             AND bs.on_hand_qty > 0 AND b.status = 'RELEASED'
           GROUP BY bs.batch_id, bs.item_id, bs.warehouse_id, w.warehouse_code, b.batch_number, b.expiration_date, b.status
           ORDER BY b.expiration_date ASC NULLS LAST, bs.batch_id ASC LIMIT 100`,
          [ctx.companyId, itemIds]
        ),
      ]);

      const items: PosBootstrapCatalogItemDto[] = itemsRes.rows.map((r) => {
        const dTax = String(r.default_tax_code ?? 'IVA10').trim().toUpperCase();
        const taxRatePct = dTax === 'IVA5' ? 5 : dTax === 'EXENTA' || dTax === 'EXENTO' ? 0 : 10;
        return {
          itemId: Number(r.item_id),
          itemCode: String(r.item_code),
          itemName: String(r.item_name),
          defaultBarcode: r.default_barcode ? String(r.default_barcode) : null,
          brand: r.brand ? String(r.brand) : null,
          imageUrl: r.image_url ? String(r.image_url) : null,
          groupName: r.group_name ? String(r.group_name) : null,
          uomGroupId: Number(r.uom_group_id),
          invUomId: Number(r.inv_uom_id),
          salesUomId: Number(r.sales_uom_id),
          defaultTaxCode: dTax || 'IVA10',
          taxRatePct,
          trackingMethod: (String(r.tracking_method ?? 'NONE') as 'NONE' | 'BATCH' | 'SERIAL'),
          isInventoryItem:
            r.is_inventory_item !== false &&
            !['LABOR', 'TRAVEL'].includes(String(r.item_type ?? 'ITEMS').toUpperCase()),
          salesPriceLc: String(r.sales_price_lc ?? '0'),
          totalInStockQty: String(r.total_in_stock ?? '0'),
          popularityScore30d: Number(r.popularity_score_30d ?? 0),
        };
      });

      return {
        items,
        itemPrices: ipRes.rows.map((r) => ({
          priceListId: Number(r.price_list_id),
          itemId: Number(r.item_id),
          uomId: Number(r.uom_id),
          price: String(r.price),
        })),
        warehouseStock: wsRes.rows.map((r) => ({
          itemId: Number(r.item_id),
          warehouseId: Number(r.warehouse_id),
          inStockQty: String(r.in_stock_qty),
        })),
        batchStock: bsRes.rows.map((r) => ({
          batchId: Number(r.batch_id),
          itemId: Number(r.item_id),
          warehouseId: Number(r.warehouse_id),
          warehouseCode: String(r.warehouse_code),
          batchNumber: String(r.batch_number),
          expirationDate: r.expiration_date ? isoDate(r.expiration_date) : null,
          status: String(r.status),
          onHandQty: String(r.on_hand_qty),
        })),
      };
    });
  }

  async listPosInvoicesForReprint(
    ctx: Mod02Context,
    opts?: { page?: number; pageSize?: number; invoiceQuery?: string | null }
  ): Promise<{
    invoices: PosReprintInvoiceSummaryDto[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    await this.ensureCompanySalesBootstrapped(ctx);
    const page = Math.max(1, Math.floor(opts?.page ?? 1));
    const pageSize = Math.min(25, Math.max(1, Math.floor(opts?.pageSize ?? 10)));
    const offset = (page - 1) * pageSize;
    const rawQ = opts?.invoiceQuery?.trim() ?? '';

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const sifenTblChk = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'sifen_documents' LIMIT 1`
      );
      const hasSifenTbl = sifenTblChk.rows.length > 0;

      const params: unknown[] = [ctx.companyId];
      let whereClause = `i.company_id = $1 AND i.cancel_status = 'NONE'`;
      if (rawQ) {
        params.push(`%${rawQ}%`);
        whereClause += ` AND (COALESCE(i.py_voucher_number, '') ILIKE $2 OR i.doc_num::TEXT ILIKE $2 OR COALESCE(i.receipt_number, '') ILIKE $2 OR i.bp_name ILIKE $2 OR COALESCE(i.bp_tax_id, '') ILIKE $2)`;
      }

      const cntRes = await client.query(
        `SELECT COUNT(*)::INT AS total FROM sls_invoices i WHERE ${whereClause}`,
        params
      );
      const totalCount = Number(cntRes.rows[0]?.total ?? 0);
      const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

      const dataParams = [...params, pageSize, offset];
      const limIdx = params.length + 1;
      const offIdx = params.length + 2;

      const invRes = await client.query(
        `SELECT i.*
                ${hasSifenTbl ? `, sd.cdc_44 AS sifen_cdc_44, sd.qr_url AS sifen_qr_url` : `, NULL::TEXT AS sifen_cdc_44, NULL::TEXT AS sifen_qr_url`}
         FROM sls_invoices i
         ${
           hasSifenTbl
             ? `LEFT JOIN sifen_documents sd ON sd.company_id = i.company_id AND sd.source_obj_type = 13 AND sd.source_doc_entry = i.doc_entry`
             : ''
         }
         WHERE ${whereClause}
         ORDER BY i.doc_entry DESC
         LIMIT $${limIdx} OFFSET $${offIdx}`,
        dataParams
      );

      if (!invRes.rows.length) {
        return { invoices: [], totalCount, page, pageSize, totalPages };
      }

      const docEntries = invRes.rows.map((r) => Number(r.doc_entry));
      const [linesRes, splitsRes] = await Promise.all([
        client.query(
          `SELECT * FROM sls_invoice_lines WHERE company_id = $1 AND doc_entry = ANY($2::BIGINT[]) ORDER BY doc_entry DESC, line_num ASC`,
          [ctx.companyId, docEntries]
        ),
        client.query(
          `SELECT * FROM sls_pos_payment_splits WHERE company_id = $1 AND invoice_doc_entry = ANY($2::BIGINT[]) ORDER BY split_id ASC`,
          [ctx.companyId, docEntries]
        ),
      ]);

      const invoices: PosReprintInvoiceSummaryDto[] = invRes.rows.map((r) => {
        const entry = Number(r.doc_entry);
        const invLines = linesRes.rows
          .filter((l) => Number(l.doc_entry) === entry)
          .map((l) => ({
            lineNum: Number(l.line_num),
            lineStatus: l.line_status ? String(l.line_status) : undefined,
            treeType: l.tree_type ? String(l.tree_type) : undefined,
            itemId: l.item_id !== null && l.item_id !== undefined ? Number(l.item_id) : null,
            itemCode: l.item_code ? String(l.item_code) : null,
            bpCatalogNo: l.bp_catalog_no ? String(l.bp_catalog_no) : null,
            description: String(l.description),
            warehouseCode: String(l.warehouse_code ?? 'WH-01'),
            quantity: String(l.quantity),
            openQuantity: l.open_quantity !== undefined ? String(l.open_quantity) : undefined,
            unitPrice: String(l.unit_price ?? '0'),
            discountPct:
              l.discount_pct !== undefined && l.discount_pct !== null
                ? String(l.discount_pct)
                : '0',
            uomCode: l.uom_code ? String(l.uom_code) : undefined,
            batchNumber: l.batch_number ? String(l.batch_number) : null,
            taxCode: String(l.tax_code ?? 'IVA10'),
            lineTotalDoc: String(l.line_total_doc ?? '0'),
            taxAmountDoc: String(l.tax_amount_doc ?? '0'),
            baseObjType: l.base_obj_type !== null && l.base_obj_type !== undefined ? Number(l.base_obj_type) : null,
            baseDocEntry: l.base_doc_entry !== null && l.base_doc_entry !== undefined ? Number(l.base_doc_entry) : null,
            baseLineNum: l.base_line_num !== null && l.base_line_num !== undefined ? Number(l.base_line_num) : null,
          }));
        const invSplits: PosPaymentSplitDto[] = splitsRes.rows
          .filter((s) => Number(s.invoice_doc_entry) === entry)
          .map((s) => ({
            splitId: Number(s.split_id),
            method: String(s.payment_method) as PosPaymentSplitMethod,
            amountDoc: String(s.amount_doc),
            amountLc: String(s.amount_lc),
            referenceText: s.reference_text ? String(s.reference_text) : null,
            brandOrBank: s.brand_or_bank ? String(s.brand_or_bank) : null,
          }));

        return {
          docEntry: entry,
          docNum: Number(r.doc_num),
          pyVoucherNumber: r.py_voucher_number ? String(r.py_voucher_number) : null,
          receiptNumber: r.receipt_number ? String(r.receipt_number) : null,
          timbradoNumber: r.timbrado_number ? String(r.timbrado_number) : null,
          timbradoValidFrom: null,
          postingDate: isoDate(r.posting_date),
          createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : null,
          bpName: String(r.bp_name),
          bpTaxId: r.bp_tax_id ? String(r.bp_tax_id) : null,
          currencyCode: String(r.currency_code ?? 'PYG').trim(),
          pySaleCondition: String(r.py_sale_condition ?? 'CONTADO') as 'CONTADO' | 'CREDITO',
          docTotalDoc: String(r.doc_total_doc ?? '0'),
          subtotalDoc: String(r.subtotal_doc ?? '0'),
          taxTotalDoc: String(r.tax_total_doc ?? '0'),
          cashierName: r.cashier_name ? String(r.cashier_name) : null,
          sellerName: r.seller_name ? String(r.seller_name) : null,
          reprintCount: Number(r.reprint_count ?? 0),
          sifenCdc44: r.sifen_cdc_44 ? String(r.sifen_cdc_44).trim() : null,
          sifenQrUrl: r.sifen_qr_url ? String(r.sifen_qr_url).trim() : null,
          paymentSplits: invSplits,
          lines: invLines,
        };
      });

      return { invoices, totalCount, page, pageSize, totalPages };
    });
  }

  async recordPosInvoiceReprint(
    ctx: Mod02Context,
    input: {
      docEntry: number;
      paperFormat: '80MM' | 'A4' | 'OFICIO';
      printedByUserId?: number;
      printedByName?: string | null;
    }
  ): Promise<{ reprintNumber: number; invoice: PosReprintInvoiceSummaryDto }> {
    await this.ensureCompanySalesBootstrapped(ctx);
    const fmt = input.paperFormat;
    if (fmt !== '80MM' && fmt !== 'A4' && fmt !== 'OFICIO') {
      throw new Mod05ApiError(422, 'POS_INVALID_PRINT_FORMAT', 'Formato de reimpresión inválido.');
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const upd = await client.query(
        `UPDATE sls_invoices
         SET reprint_count = COALESCE(reprint_count, 0) + 1
         WHERE company_id = $1 AND doc_entry = $2
         RETURNING *`,
        [ctx.companyId, input.docEntry]
      );
      if (!upd.rows.length) {
        throw new Mod05ApiError(404, 'SLS_INVOICE_NOT_FOUND', `Factura #${input.docEntry} no encontrada.`);
      }
      const inv = upd.rows[0];
      const reprintNumber = Number(inv.reprint_count ?? 1);
      const actorId = input.printedByUserId ?? ctx.userId;
      const actorName = input.printedByName?.trim() || 'Cajero PDV';

      await client.query(
        `INSERT INTO sls_pos_reprint_logs (
           company_id, invoice_doc_entry, reprint_number, paper_format, printed_by_user_id, printed_by_name
         ) VALUES ($1, $2, $3, $4, $5, $6)`,
        [ctx.companyId, input.docEntry, reprintNumber, fmt, actorId, actorName]
      );

      await client.query(
        `INSERT INTO sls_pos_audit_events (
           company_id, session_id, event_type, actor_user_id, actor_name, invoice_doc_entry, metadata_json
         ) VALUES ($1, $2, 'REPRINT', $3, $4, $5, $6::JSONB)`,
        [
          ctx.companyId,
          inv.pos_session_id ? Number(inv.pos_session_id) : null,
          actorId,
          actorName,
          input.docEntry,
          JSON.stringify({ reprintNumber, paperFormat: fmt, voucherNumber: inv.py_voucher_number ?? String(inv.doc_num) }),
        ]
      );

      const sifenTblChk = await client.query(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'sifen_documents' LIMIT 1`
      );
      let cdc44: string | null = null;
      let qrUrl: string | null = null;
      if (sifenTblChk.rows.length) {
        const sRes = await client.query(
          `SELECT cdc_44, qr_url FROM sifen_documents WHERE company_id = $1 AND source_obj_type = 13 AND source_doc_entry = $2 LIMIT 1`,
          [ctx.companyId, input.docEntry]
        );
        if (sRes.rows.length) {
          cdc44 = sRes.rows[0].cdc_44 ? String(sRes.rows[0].cdc_44).trim() : null;
          qrUrl = sRes.rows[0].qr_url ? String(sRes.rows[0].qr_url).trim() : null;
        }
      }

      const [linesRes, splitsRes] = await Promise.all([
        client.query(
          `SELECT * FROM sls_invoice_lines WHERE company_id = $1 AND doc_entry = $2 ORDER BY line_num ASC`,
          [ctx.companyId, input.docEntry]
        ),
        client.query(
          `SELECT * FROM sls_pos_payment_splits WHERE company_id = $1 AND invoice_doc_entry = $2 ORDER BY split_id ASC`,
          [ctx.companyId, input.docEntry]
        ),
      ]);

      return {
        reprintNumber,
        invoice: {
          docEntry: Number(inv.doc_entry),
          docNum: Number(inv.doc_num),
          pyVoucherNumber: inv.py_voucher_number ? String(inv.py_voucher_number) : null,
          receiptNumber: inv.receipt_number ? String(inv.receipt_number) : null,
          timbradoNumber: inv.timbrado_number ? String(inv.timbrado_number) : null,
          timbradoValidFrom: null,
          postingDate: isoDate(inv.posting_date),
          createdAt: inv.created_at ? new Date(String(inv.created_at)).toISOString() : null,
          bpName: String(inv.bp_name),
          bpTaxId: inv.bp_tax_id ? String(inv.bp_tax_id) : null,
          currencyCode: String(inv.currency_code ?? 'PYG').trim(),
          pySaleCondition: String(inv.py_sale_condition ?? 'CONTADO') as 'CONTADO' | 'CREDITO',
          docTotalDoc: String(inv.doc_total_doc ?? '0'),
          subtotalDoc: String(inv.subtotal_doc ?? '0'),
          taxTotalDoc: String(inv.tax_total_doc ?? '0'),
          cashierName: inv.cashier_name ? String(inv.cashier_name) : null,
          sellerName: inv.seller_name ? String(inv.seller_name) : null,
          reprintCount: reprintNumber,
          sifenCdc44: cdc44,
          sifenQrUrl: qrUrl,
          paymentSplits: splitsRes.rows.map((s) => ({
            splitId: Number(s.split_id),
            method: String(s.payment_method) as PosPaymentSplitMethod,
            amountDoc: String(s.amount_doc),
            amountLc: String(s.amount_lc),
            referenceText: s.reference_text ? String(s.reference_text) : null,
            brandOrBank: s.brand_or_bank ? String(s.brand_or_bank) : null,
          })),
          lines: linesRes.rows.map((l) => ({
            lineNum: Number(l.line_num),
            itemId: l.item_id !== null && l.item_id !== undefined ? Number(l.item_id) : null,
            itemCode: l.item_code ? String(l.item_code) : null,
            description: String(l.description),
            warehouseCode: String(l.warehouse_code ?? 'WH-01'),
            quantity: String(l.quantity),
            unitPrice: String(l.unit_price ?? '0'),
            discountPct:
              l.discount_pct !== undefined && l.discount_pct !== null
                ? String(l.discount_pct)
                : '0',
            uomCode: l.uom_code ? String(l.uom_code) : undefined,
            batchNumber: l.batch_number ? String(l.batch_number) : null,
            taxCode: String(l.tax_code ?? 'IVA10'),
            lineTotalDoc: String(l.line_total_doc ?? '0'),
            taxAmountDoc: String(l.tax_amount_doc ?? '0'),
          })),
        },
      };
    });
  }
}
