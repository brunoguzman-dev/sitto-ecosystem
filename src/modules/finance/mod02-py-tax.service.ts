import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import {
  calculateIreAdvances2026,
  computeIreResimpleTax2026,
  computeIreSimpleTax2026,
  getDnitDueDateForPeriod,
  getDnitPerpetualDueDay,
  getForm120DueDate,
  PARAGUAY_NORMATIVE_2026,
  validateParaguayPartnerIdentity,
  validateParaguayRuc,
  validateTimbradoNumber,
  type PyIreAdvancesCalculation,
  type PyLegalEntityType,
  type PyTaxDocType,
  type PyTaxRegime,
} from '@/lib/paraguay-catalog-2026';
import {
  getMod02Pool,
  isoDate,
  withMod02CompanyTx,
  type Mod02Context,
} from './mod02-db';
import { Mod02FinancePgService } from './mod02-postgres.service';
import { Mod02ApiError } from './mod02-shared';

let pyTaxSchemaPromise: Promise<void> | null = null;

function sanitizeSpreadsheetCell(raw: string): string {
  const s = raw.replace(/\r?\n/g, ' ').trim();
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}

function escapeCsvCell(raw: string): string {
  const safe = sanitizeSpreadsheetCell(raw).replace(/"/g, '""');
  return `"${safe}"`;
}

function sha256Hex(payload: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

async function tableExistsInTx(client: PoolClient, tableName: string): Promise<boolean> {
  const res = await client.query(
    `SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = $1 LIMIT 1`,
    [tableName]
  );
  return res.rows.length > 0;
}

export interface PyCompanyTaxProfile {
  companyId: number;
  legalName: string;
  ruc: string;
  entityType: PyLegalEntityType;
  taxRegime: PyTaxRegime;
  perpetualDueDay: number;
}

export interface PyRg90EntryInput {
  bookType: 'VENTAS' | 'COMPRAS' | 'INGRESOS' | 'EGRESOS';
  idTypeCode?: '11' | '12' | '13' | '14' | '15';
  counterpartyTaxId: string;
  counterpartyName: string;
  voucherTypeCode?: string;
  issueDate: string;
  timbradoNumber: string;
  voucherNumber: string;
  gravado10Lc?: string | number;
  iva10Lc?: string | number;
  gravado5Lc?: string | number;
  iva5Lc?: string | number;
  exentoLc?: string | number;
  totalLc?: string | number;
  saleCondition?: 'CONTADO' | 'CREDITO';
  imputaIva?: boolean;
  imputaIre?: boolean;
  imputaIrp?: boolean;
  cdc44?: string | null;
}

export interface PyWhtCertificateInput {
  direction: 'EMITIDA' | 'SUFRIDA';
  certificateNumber: string;
  timbradoNumber?: string | null;
  issueDate: string;
  bpId?: number | null;
  bpTaxId: string;
  bpName: string;
  taxType: 'IVA' | 'IRE' | 'IDU' | 'INR';
  whtCode: string;
  invoiceRef?: string | null;
  baseAmountLc: string | number;
  ratePct: string | number;
  retainedAmountLc?: string | number;
  currencyCode?: string;
  exchangeRate?: string | number;
  remarks?: string | null;
  postJournalEntry?: boolean;
}

export interface Form120ComputationResult {
  declarationId: number | null;
  formCode: 'FORM_120_IVA';
  periodYear: number;
  periodMonth: number;
  rucEmisor: string;
  dueDate: string;
  status: string;
  taxBase10Lc: string;
  ivaDebit10Lc: string;
  taxBase5Lc: string;
  ivaDebit5Lc: string;
  exemptSalesLc: string;
  totalIvaDebitLc: string;
  ivaCredit10Lc: string;
  ivaCredit5Lc: string;
  priorCreditCarryforwardLc: string;
  whtSufferedIvaLc: string;
  taxPayableLc: string;
  creditCarryforwardLc: string;
  rg90Counts: { ventas: number; compras: number };
  reconciliationDeltaLc: string;
  journalEntryId: number | null;
  checksumSha256: string;
}

export interface IreAnnualComputationResult {
  declarationId: number | null;
  formCode: 'FORM_500_IRE_GENERAL' | 'FORM_501_IRE_SIMPLE' | 'FORM_502_IRE_RESIMPLE';
  fiscalYear: number;
  regime: PyTaxRegime;
  rucEmisor: string;
  dueDate: string;
  grossRevenueLc: string;
  costOfSalesLc: string;
  operatingExpensesLc: string;
  accountingNetIncomeLc: string;
  nonDeductibleExpensesLc: string;
  nonTaxableIncomeLc: string;
  taxableBaseLc: string;
  taxRatePct: number;
  determinedTaxLc: string;
  whtSufferedIreLc: string;
  advancesPaidLc: string;
  balancePayableLc: string;
  nextYearAdvances: PyIreAdvancesCalculation;
  methodUsed: string;
  warning: string | null;
  checksumSha256: string;
}

export class Mod02PyTaxPgService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
    this.finance = new Mod02FinancePgService(this.pool);
  }

  async ensureSchemaInitialized(): Promise<void> {
    if (!pyTaxSchemaPromise) {
      pyTaxSchemaPromise = (async () => {
        const chk = await this.pool.query(
          `SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'fin_py_tax_declarations'
           LIMIT 1`
        );
        if (chk.rows.length > 0) return;
        const sqlPath = path.resolve(process.cwd(), 'prisma/erp_mod02_finance.sql');
        const ddl = fs.readFileSync(sqlPath, 'utf8');
        await this.pool.query(ddl);
      })().catch((err) => {
        pyTaxSchemaPromise = null;
        throw err;
      });
    }
    await pyTaxSchemaPromise;
  }

  async getCompanyTaxProfileInTx(
    client: PoolClient,
    companyId: number
  ): Promise<PyCompanyTaxProfile> {
    const res = await client.query(
      `SELECT company_id, legal_name, tax_id,
              COALESCE(py_legal_entity_type, 'SA') AS py_legal_entity_type,
              COALESCE(py_tax_regime, 'IRE_GENERAL') AS py_tax_regime
       FROM adm_companies
       WHERE company_id = $1`,
      [companyId]
    );
    if (!res.rows.length) {
      throw new Mod02ApiError(404, 'TAX_COMPANY_NOT_FOUND', `Sociedad #${companyId} no encontrada.`);
    }
    const r = res.rows[0];
    const ruc = String(r.tax_id || '80000001-3').trim();
    return {
      companyId: Number(r.company_id),
      legalName: String(r.legal_name),
      ruc,
      entityType: String(r.py_legal_entity_type) as PyLegalEntityType,
      taxRegime: String(r.py_tax_regime) as PyTaxRegime,
      perpetualDueDay: getDnitPerpetualDueDay(ruc),
    };
  }

  private mapIdCodeToDocType(idTypeCode: string): PyTaxDocType {
    if (idTypeCode === '12') return 'CI';
    if (idTypeCode === '13') return 'PASSPORT';
    if (idTypeCode === '14') return 'CARNET_RESIDENCIA';
    if (idTypeCode === '15') return 'INNOMINADO';
    return 'RUC';
  }

  async registerRg90Entry(
    ctx: Mod02Context,
    input: PyRg90EntryInput
  ): Promise<{ rg90Id: number }> {
    await this.ensureSchemaInitialized();

    const idTypeCode = input.idTypeCode ?? '11';
    const docType = this.mapIdCodeToDocType(idTypeCode);
    const idCheck = validateParaguayPartnerIdentity(docType, input.counterpartyTaxId);
    if (!idCheck.valid) {
      throw new Mod02ApiError(
        422,
        'TAX_RG90_INVALID_COUNTERPARTY_ID',
        idCheck.error ?? 'Documento de contraparte inválido para RG 90.'
      );
    }

    if (!validateTimbradoNumber(input.timbradoNumber)) {
      throw new Mod02ApiError(
        422,
        'TAX_RG90_INVALID_TIMBRADO',
        'El timbrado DNIT debe contener exactamente 8 dígitos numéricos.'
      );
    }

    const g10 = ErpDecimal.from(input.gravado10Lc ?? 0, 0);
    const i10 = ErpDecimal.from(input.iva10Lc ?? 0, 0);
    const g5 = ErpDecimal.from(input.gravado5Lc ?? 0, 0);
    const i5 = ErpDecimal.from(input.iva5Lc ?? 0, 0);
    const ex = ErpDecimal.from(input.exentoLc ?? 0, 0);
    const computedSum = g10.add(i10).add(g5).add(i5).add(ex);
    const total =
      input.totalLc !== undefined && input.totalLc !== ''
        ? ErpDecimal.from(input.totalLc, 0)
        : computedSum;

    if (total.sub(computedSum).abs().gt(1)) {
      throw new Mod02ApiError(
        422,
        'TAX_RG90_UNBALANCED_VOUCHER',
        `El total del comprobante (${total.toFixed(0)}) no coincide con gravados + IVA + exentas (${computedSum.toFixed(0)}).`
      );
    }

    const issueDate = input.issueDate.slice(0, 10);
    const periodYear = Number(issueDate.slice(0, 4));
    const periodMonth = Number(issueDate.slice(5, 7));

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO fin_py_rg90_ledger (
           company_id, period_year, period_month, book_type, source_type,
           id_type_code, counterparty_tax_id, counterparty_name, voucher_type_code,
           issue_date, timbrado_number, voucher_number,
           gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc,
           sale_condition, imputa_iva, imputa_ire, imputa_irp, cdc_44, status
         ) VALUES (
           $1, $2, $3, $4, 'MANUAL',
           $5, $6, $7, $8,
           $9::DATE, $10, $11,
           $12, $13, $14, $15, $16, $17,
           $18, $19, $20, $21, $22, 'VALIDATED'
         )
         ON CONFLICT (company_id, book_type, timbrado_number, voucher_number, counterparty_tax_id)
         DO UPDATE SET
           counterparty_name = EXCLUDED.counterparty_name,
           gravado_10_lc = EXCLUDED.gravado_10_lc,
           iva_10_lc = EXCLUDED.iva_10_lc,
           gravado_5_lc = EXCLUDED.gravado_5_lc,
           iva_5_lc = EXCLUDED.iva_5_lc,
           exento_lc = EXCLUDED.exento_lc,
           total_lc = EXCLUDED.total_lc,
           status = 'VALIDATED'
         RETURNING rg90_id`,
        [
          ctx.companyId,
          periodYear,
          periodMonth,
          input.bookType,
          idTypeCode,
          idCheck.formatted,
          input.counterpartyName.trim(),
          (input.voucherTypeCode ?? '109').trim(),
          issueDate,
          input.timbradoNumber.trim(),
          input.voucherNumber.trim(),
          g10.toFixed(0),
          i10.toFixed(0),
          g5.toFixed(0),
          i5.toFixed(0),
          ex.toFixed(0),
          total.toFixed(0),
          input.saleCondition ?? 'CONTADO',
          input.imputaIva ?? true,
          input.imputaIre ?? true,
          input.imputaIrp ?? false,
          input.cdc44 ?? null,
        ]
      );
      return { rg90Id: Number(res.rows[0].rg90_id) };
    });
  }

  async syncRg90FromOperations(
    ctx: Mod02Context,
    params: { year: number; month: number }
  ): Promise<{ importedSales: number; importedPurchases: number }> {
    await this.ensureSchemaInitialized();

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      let importedSales = 0;
      let importedPurchases = 0;

      if (
        (await tableExistsInTx(client, 'sls_invoices')) &&
        (await tableExistsInTx(client, 'sls_invoice_lines'))
      ) {
        const sls = await client.query(
          `SELECT i.doc_entry, i.doc_num, i.bp_tax_id, i.bp_name, i.bp_ref_num, i.posting_date,
                  i.due_date, i.edocument_uuid, i.doc_total_lc,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 10 THEN l.line_total_lc - l.tax_amount_lc ELSE 0 END), 0) AS grav10,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 10 THEN l.tax_amount_lc ELSE 0 END), 0) AS iva10,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 5 THEN l.line_total_lc - l.tax_amount_lc ELSE 0 END), 0) AS grav5,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 5 THEN l.tax_amount_lc ELSE 0 END), 0) AS iva5,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 0 THEN l.line_total_lc ELSE 0 END), 0) AS exento
           FROM sls_invoices i
           LEFT JOIN sls_invoice_lines l ON l.doc_entry = i.doc_entry AND l.company_id = i.company_id
           WHERE i.company_id = $1
             AND i.doc_status <> 'CANCELLED'
             AND i.cancel_status = 'NONE'
             AND EXTRACT(YEAR FROM i.posting_date) = $2
             AND EXTRACT(MONTH FROM i.posting_date) = $3
           GROUP BY i.doc_entry`,
          [ctx.companyId, params.year, params.month]
        );
        for (const r of sls.rows) {
          const taxId = String(r.bp_tax_id || '0').trim();
          const isRuc = taxId.includes('-');
          const ins = await client.query(
            `INSERT INTO fin_py_rg90_ledger (
               company_id, period_year, period_month, book_type, source_type, source_doc_entry,
               id_type_code, counterparty_tax_id, counterparty_name, voucher_type_code,
               issue_date, timbrado_number, voucher_number,
               gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc,
               sale_condition, imputa_iva, imputa_ire, imputa_irp, cdc_44, status
             ) VALUES (
               $1, $2, $3, 'VENTAS', 'SALES_INVOICE', $4,
               $5, $6, $7, '109',
               $8::DATE, $9, $10,
               $11, $12, $13, $14, $15, $16,
               $17, TRUE, TRUE, FALSE, $18, 'VALIDATED'
             )
             ON CONFLICT (company_id, book_type, timbrado_number, voucher_number, counterparty_tax_id)
             DO NOTHING`,
            [
              ctx.companyId,
              params.year,
              params.month,
              Number(r.doc_entry),
              isRuc ? '11' : taxId === '0' ? '15' : '12',
              taxId,
              String(r.bp_name),
              isoDate(r.posting_date),
              '00000000',
              String(r.bp_ref_num || `001-001-${String(r.doc_num).padStart(7, '0')}`),
              ErpDecimal.from(String(r.grav10), 0).toFixed(0),
              ErpDecimal.from(String(r.iva10), 0).toFixed(0),
              ErpDecimal.from(String(r.grav5), 0).toFixed(0),
              ErpDecimal.from(String(r.iva5), 0).toFixed(0),
              ErpDecimal.from(String(r.exento), 0).toFixed(0),
              ErpDecimal.from(String(r.doc_total_lc), 0).toFixed(0),
              isoDate(r.due_date) > isoDate(r.posting_date) ? 'CREDITO' : 'CONTADO',
              r.edocument_uuid ? String(r.edocument_uuid) : null,
            ]
          );
          if ((ins.rowCount ?? 0) > 0) importedSales += 1;
        }
      }

      if (
        (await tableExistsInTx(client, 'pur_invoices')) &&
        (await tableExistsInTx(client, 'pur_invoice_lines'))
      ) {
        const pur = await client.query(
          `SELECT p.doc_entry, p.doc_num, p.bp_name, p.bp_ref_num, p.vendor_timbrado,
                  p.posting_date, p.due_date, p.total_lc, COALESCE(bp.tax_id, '80000001-3') AS bp_tax_id,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 10 THEN l.line_subtotal_lc ELSE 0 END), 0) AS grav10,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 10 THEN l.deductible_vat_lc ELSE 0 END), 0) AS iva10,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 5 THEN l.line_subtotal_lc ELSE 0 END), 0) AS grav5,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 5 THEN l.deductible_vat_lc ELSE 0 END), 0) AS iva5,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 0 THEN l.line_subtotal_lc ELSE 0 END), 0) AS exento
           FROM pur_invoices p
           LEFT JOIN bp_master bp ON bp.company_id = p.company_id AND bp.bp_id = p.bp_id
           LEFT JOIN pur_invoice_lines l ON l.doc_entry = p.doc_entry AND l.company_id = p.company_id
           WHERE p.company_id = $1
             AND p.doc_status <> 'CANCELLED'
             AND p.cancel_status = 'NONE'
             AND EXTRACT(YEAR FROM p.posting_date) = $2
             AND EXTRACT(MONTH FROM p.posting_date) = $3
           GROUP BY p.doc_entry, bp.tax_id`,
          [ctx.companyId, params.year, params.month]
        );
        for (const r of pur.rows) {
          const taxId = String(r.bp_tax_id || '80000001-3').trim();
          const ins = await client.query(
            `INSERT INTO fin_py_rg90_ledger (
               company_id, period_year, period_month, book_type, source_type, source_doc_entry,
               id_type_code, counterparty_tax_id, counterparty_name, voucher_type_code,
               issue_date, timbrado_number, voucher_number,
               gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc,
               sale_condition, imputa_iva, imputa_ire, imputa_irp, status
             ) VALUES (
               $1, $2, $3, 'COMPRAS', 'PURCH_INVOICE', $4,
               '11', $5, $6, '109',
               $7::DATE, $8, $9,
               $10, $11, $12, $13, $14, $15,
               $16, TRUE, TRUE, FALSE, 'VALIDATED'
             )
             ON CONFLICT (company_id, book_type, timbrado_number, voucher_number, counterparty_tax_id)
             DO NOTHING`,
            [
              ctx.companyId,
              params.year,
              params.month,
              Number(r.doc_entry),
              taxId,
              String(r.bp_name),
              isoDate(r.posting_date),
              String(r.vendor_timbrado || '00000000'),
              String(r.bp_ref_num || `001-001-${String(r.doc_num).padStart(7, '0')}`),
              ErpDecimal.from(String(r.grav10), 0).toFixed(0),
              ErpDecimal.from(String(r.iva10), 0).toFixed(0),
              ErpDecimal.from(String(r.grav5), 0).toFixed(0),
              ErpDecimal.from(String(r.iva5), 0).toFixed(0),
              ErpDecimal.from(String(r.exento), 0).toFixed(0),
              ErpDecimal.from(String(r.total_lc), 0).toFixed(0),
              isoDate(r.due_date) > isoDate(r.posting_date) ? 'CREDITO' : 'CONTADO',
            ]
          );
          if ((ins.rowCount ?? 0) > 0) importedPurchases += 1;
        }
      }

      return { importedSales, importedPurchases };
    });
  }

  async exportRg90(
    ctx: Mod02Context,
    params: {
      year: number;
      month: number;
      bookType?: 'ALL' | 'VENTAS' | 'COMPRAS' | 'INGRESOS' | 'EGRESOS';
      format?: 'JSON' | 'CSV' | 'TSV';
    }
  ): Promise<{
    periodYear: number;
    periodMonth: number;
    format: 'JSON' | 'CSV' | 'TSV';
    filename: string;
    contentType: string;
    rows: Array<Record<string, unknown>>;
    totals: Record<string, string>;
    content: string;
  }> {
    await this.ensureSchemaInitialized();
    const format = params.format ?? 'JSON';
    const book = params.bookType ?? 'ALL';

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res =
        book === 'ALL'
          ? await client.query(
              `SELECT * FROM fin_py_rg90_ledger
               WHERE company_id = $1 AND period_year = $2 AND period_month = $3 AND status = 'VALIDATED'
               ORDER BY issue_date ASC, rg90_id ASC`,
              [ctx.companyId, params.year, params.month]
            )
          : await client.query(
              `SELECT * FROM fin_py_rg90_ledger
               WHERE company_id = $1 AND period_year = $2 AND period_month = $3 AND book_type = $4 AND status = 'VALIDATED'
               ORDER BY issue_date ASC, rg90_id ASC`,
              [ctx.companyId, params.year, params.month, book]
            );

      let g10 = ErpDecimal.zero(0);
      let i10 = ErpDecimal.zero(0);
      let g5 = ErpDecimal.zero(0);
      let i5 = ErpDecimal.zero(0);
      let ex = ErpDecimal.zero(0);
      let tot = ErpDecimal.zero(0);

      const rows = res.rows.map((r) => {
        g10 = g10.add(ErpDecimal.from(String(r.gravado_10_lc), 0));
        i10 = i10.add(ErpDecimal.from(String(r.iva_10_lc), 0));
        g5 = g5.add(ErpDecimal.from(String(r.gravado_5_lc), 0));
        i5 = i5.add(ErpDecimal.from(String(r.iva_5_lc), 0));
        ex = ex.add(ErpDecimal.from(String(r.exento_lc), 0));
        tot = tot.add(ErpDecimal.from(String(r.total_lc), 0));
        return {
          rg90Id: Number(r.rg90_id),
          bookType: String(r.book_type),
          idTypeCode: String(r.id_type_code),
          counterpartyTaxId: String(r.counterparty_tax_id),
          counterpartyName: String(r.counterparty_name),
          voucherTypeCode: String(r.voucher_type_code),
          issueDate: isoDate(r.issue_date),
          timbradoNumber: String(r.timbrado_number),
          voucherNumber: String(r.voucher_number),
          gravado10Lc: String(r.gravado_10_lc),
          iva10Lc: String(r.iva_10_lc),
          gravado5Lc: String(r.gravado_5_lc),
          iva5Lc: String(r.iva_5_lc),
          exentoLc: String(r.exento_lc),
          totalLc: String(r.total_lc),
          saleCondition: String(r.sale_condition),
          imputaIva: Boolean(r.imputa_iva),
          imputaIre: Boolean(r.imputa_ire),
          imputaIrp: Boolean(r.imputa_irp),
          cdc44: r.cdc_44 ? String(r.cdc_44) : null,
        };
      });

      const totals = {
        count: String(rows.length),
        gravado10Lc: g10.toFixed(0),
        iva10Lc: i10.toFixed(0),
        gravado5Lc: g5.toFixed(0),
        iva5Lc: i5.toFixed(0),
        exentoLc: ex.toFixed(0),
        totalLc: tot.toFixed(0),
      };

      const padM = String(params.month).padStart(2, '0');
      if (format === 'TSV') {
        const lines = rows.map((r) =>
          [
            r.bookType === 'VENTAS' ? '1' : r.bookType === 'COMPRAS' ? '2' : r.bookType,
            r.idTypeCode,
            sanitizeSpreadsheetCell(r.counterpartyTaxId.split('-')[0] ?? r.counterpartyTaxId),
            sanitizeSpreadsheetCell(r.counterpartyName),
            r.voucherTypeCode,
            r.issueDate,
            r.timbradoNumber,
            sanitizeSpreadsheetCell(r.voucherNumber),
            ErpDecimal.from(r.gravado10Lc, 0).add(ErpDecimal.from(r.iva10Lc, 0)).toFixed(0),
            ErpDecimal.from(r.gravado5Lc, 0).add(ErpDecimal.from(r.iva5Lc, 0)).toFixed(0),
            ErpDecimal.from(r.exentoLc, 0).toFixed(0),
            ErpDecimal.from(r.totalLc, 0).toFixed(0),
            r.saleCondition === 'CREDITO' ? '2' : '1',
            r.imputaIva ? 'S' : 'N',
            r.imputaIre ? 'S' : 'N',
            r.imputaIrp ? 'S' : 'N',
          ].join('\t')
        );
        return {
          periodYear: params.year,
          periodMonth: params.month,
          format,
          filename: `RG90_${params.year}_${padM}_${book}.tsv`,
          contentType: 'text/tab-separated-values; charset=utf-8',
          rows,
          totals,
          content: lines.join('\n'),
        };
      }

      if (format === 'CSV') {
        const header = [
          'LIBRO',
          'TIPO_DOC_ID',
          'DOCUMENTO',
          'RAZON_SOCIAL',
          'TIPO_COMPROBANTE',
          'FECHA',
          'TIMBRADO',
          'NRO_COMPROBANTE',
          'GRAVADO_10',
          'IVA_10',
          'GRAVADO_5',
          'IVA_5',
          'EXENTO',
          'TOTAL',
          'CONDICION',
          'IMPUTA_IVA',
          'IMPUTA_IRE',
        ].join(';');
        const body = rows.map((r) =>
          [
            escapeCsvCell(r.bookType),
            escapeCsvCell(r.idTypeCode),
            escapeCsvCell(r.counterpartyTaxId),
            escapeCsvCell(r.counterpartyName),
            escapeCsvCell(r.voucherTypeCode),
            escapeCsvCell(r.issueDate),
            escapeCsvCell(r.timbradoNumber),
            escapeCsvCell(r.voucherNumber),
            r.gravado10Lc,
            r.iva10Lc,
            r.gravado5Lc,
            r.iva5Lc,
            r.exentoLc,
            r.totalLc,
            r.saleCondition,
            r.imputaIva ? 'S' : 'N',
            r.imputaIre ? 'S' : 'N',
          ].join(';')
        );
        return {
          periodYear: params.year,
          periodMonth: params.month,
          format,
          filename: `RG90_${params.year}_${padM}_${book}.csv`,
          contentType: 'text/csv; charset=utf-8',
          rows,
          totals,
          content: [header, ...body].join('\n'),
        };
      }

      return {
        periodYear: params.year,
        periodMonth: params.month,
        format: 'JSON',
        filename: `RG90_${params.year}_${padM}_${book}.json`,
        contentType: 'application/json; charset=utf-8',
        rows,
        totals,
        content: JSON.stringify({ periodYear: params.year, periodMonth: params.month, rows, totals }, null, 2),
      };
    });
  }

  async createWhtCertificate(
    ctx: Mod02Context,
    input: PyWhtCertificateInput
  ): Promise<{
    whtCertId: number;
    certificateNumber: string;
    retainedAmountLc: string;
    journalEntryId: number | null;
  }> {
    await this.ensureSchemaInitialized();

    const taxId = input.bpTaxId.trim();
    if (taxId.includes('-')) {
      const check = validateParaguayRuc(taxId);
      if (!check.valid) {
        throw new Mod02ApiError(
          422,
          'TAX_WHT_INVALID_RUC',
          check.error ?? 'RUC inválido para comprobante de retención.'
        );
      }
    }

    const baseAmt = ErpDecimal.from(input.baseAmountLc, 0);
    const rate = ErpDecimal.from(input.ratePct, 2);
    if (baseAmt.lt(0) || rate.lt(0)) {
      throw new Mod02ApiError(422, 'TAX_WHT_INVALID_AMOUNT', 'Base o tasa de retención inválida.');
    }

    const retained =
      input.retainedAmountLc !== undefined && input.retainedAmountLc !== ''
        ? ErpDecimal.from(input.retainedAmountLc, 0)
        : baseAmt.mul(rate, 4, 'HALF_UP').div(100, 0, 'HALF_UP');

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      let journalEntryId: number | null = null;
      if (input.postJournalEntry && retained.gt(0)) {
        const retStr = retained.toFixed(0);
        const lines =
          input.direction === 'EMITIDA'
            ? input.taxType === 'IVA'
              ? [
                  { accountCode: '6.1.01.001', debitLC: retStr, lineMemo: `Retención IVA emitida ${input.certificateNumber}` },
                  { accountCode: '2.1.05.004', creditLC: retStr, lineMemo: `Retención IVA a depositar Tesakã ${input.certificateNumber}` },
                ]
              : input.taxType === 'IDU'
                ? [
                    { accountCode: '3.2.01.001', debitLC: retStr, lineMemo: `Retención IDU ${input.certificateNumber}` },
                    { accountCode: '2.1.05.006', creditLC: retStr, lineMemo: `IDU a pagar Form. 525 ${input.certificateNumber}` },
                  ]
                : [
                    { accountCode: '6.1.01.001', debitLC: retStr, lineMemo: `Retención ${input.taxType} ${input.certificateNumber}` },
                    { accountCode: '2.1.05.005', creditLC: retStr, lineMemo: `Retención ${input.taxType} a pagar ${input.certificateNumber}` },
                  ]
            : input.taxType === 'IVA'
              ? [
                  { accountCode: '1.1.05.003', debitLC: retStr, lineMemo: `Retención IVA sufrida ${input.certificateNumber}` },
                  { accountCode: '1.1.01.001', creditLC: retStr, lineMemo: `Compensación retención IVA ${input.certificateNumber}` },
                ]
              : [
                  { accountCode: '1.1.05.005', debitLC: retStr, lineMemo: `Retención IRE sufrida ${input.certificateNumber}` },
                  { accountCode: '1.1.01.001', creditLC: retStr, lineMemo: `Compensación retención IRE ${input.certificateNumber}` },
                ];

        const je = await this.finance.postJournalEntryInTx(
          client,
          ctx,
          {
            postingDate: input.issueDate.slice(0, 10),
            memo: `Comprobante Retención ${input.direction} #${input.certificateNumber}`,
            ref1: input.certificateNumber.trim(),
            lines,
          },
          { bypassBudgetCheck: true }
        );
        journalEntryId = je.transId;
      }

      const ins = await client.query(
        `INSERT INTO fin_py_wht_certificates (
           company_id, direction, certificate_number, timbrado_number, issue_date,
           bp_id, bp_tax_id, bp_name, tax_type, wht_code, invoice_ref,
           base_amount_lc, rate_pct, retained_amount_lc, currency_code, exchange_rate,
           journal_entry_id, status, remarks, created_by
         ) VALUES (
           $1, $2, $3, $4, $5::DATE,
           $6, $7, $8, $9, $10, $11,
           $12, $13, $14, $15::erp_currency, $16,
           $17, 'POSTED', $18, $19
         ) RETURNING wht_cert_id, certificate_number, retained_amount_lc`,
        [
          ctx.companyId,
          input.direction,
          input.certificateNumber.trim(),
          input.timbradoNumber ?? null,
          input.issueDate.slice(0, 10),
          input.bpId ?? null,
          taxId,
          input.bpName.trim(),
          input.taxType,
          input.whtCode.trim(),
          input.invoiceRef ?? null,
          baseAmt.toFixed(0),
          rate.toFixed(2),
          retained.toFixed(0),
          (input.currencyCode ?? 'PYG').toUpperCase(),
          String(input.exchangeRate ?? 1),
          journalEntryId,
          input.remarks ?? null,
          ctx.userId,
        ]
      );

      return {
        whtCertId: Number(ins.rows[0].wht_cert_id),
        certificateNumber: String(ins.rows[0].certificate_number),
        retainedAmountLc: String(ins.rows[0].retained_amount_lc),
        journalEntryId,
      };
    });
  }

  async listWhtCertificates(
    ctx: Mod02Context,
    filters?: { year?: number; month?: number; taxType?: string }
  ): Promise<Array<Record<string, unknown>>> {
    await this.ensureSchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const clauses = ['company_id = $1'];
      const vals: unknown[] = [ctx.companyId];
      if (filters?.year) {
        vals.push(filters.year);
        clauses.push(`EXTRACT(YEAR FROM issue_date) = $${vals.length}`);
      }
      if (filters?.month) {
        vals.push(filters.month);
        clauses.push(`EXTRACT(MONTH FROM issue_date) = $${vals.length}`);
      }
      if (filters?.taxType) {
        vals.push(filters.taxType.toUpperCase());
        clauses.push(`tax_type = $${vals.length}`);
      }
      const res = await client.query(
        `SELECT * FROM fin_py_wht_certificates
         WHERE ${clauses.join(' AND ')}
         ORDER BY issue_date DESC, wht_cert_id DESC`,
        vals
      );
      return res.rows.map((r) => ({
        whtCertId: Number(r.wht_cert_id),
        direction: String(r.direction),
        certificateNumber: String(r.certificate_number),
        timbradoNumber: r.timbrado_number ? String(r.timbrado_number) : null,
        issueDate: isoDate(r.issue_date),
        bpId: r.bp_id !== null ? Number(r.bp_id) : null,
        bpTaxId: String(r.bp_tax_id),
        bpName: String(r.bp_name),
        taxType: String(r.tax_type),
        whtCode: String(r.wht_code),
        invoiceRef: r.invoice_ref ? String(r.invoice_ref) : null,
        baseAmountLc: String(r.base_amount_lc),
        ratePct: String(r.rate_pct),
        retainedAmountLc: String(r.retained_amount_lc),
        status: String(r.status),
        journalEntryId: r.journal_entry_id !== null ? Number(r.journal_entry_id) : null,
        remarks: r.remarks ? String(r.remarks) : null,
      }));
    });
  }

  async cancelWhtCertificate(
    ctx: Mod02Context,
    whtCertId: number
  ): Promise<{ whtCertId: number; status: 'CANCELLED' }> {
    await this.ensureSchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `UPDATE fin_py_wht_certificates
         SET status = 'CANCELLED'
         WHERE company_id = $1 AND wht_cert_id = $2 AND status = 'POSTED'
         RETURNING wht_cert_id`,
        [ctx.companyId, whtCertId]
      );
      if (!res.rows.length) {
        throw new Mod02ApiError(
          404,
          'TAX_WHT_NOT_FOUND',
          `Comprobante de retención #${whtCertId} no encontrado o ya anulado.`
        );
      }
      return { whtCertId, status: 'CANCELLED' };
    });
  }

  async computeForm120Iva(
    ctx: Mod02Context,
    input: {
      year: number;
      month: number;
      priorCreditCarryforwardLc?: string | number;
      persist?: boolean;
      postLiquidationJe?: boolean;
      liquidationPostingDate?: string;
    }
  ): Promise<Form120ComputationResult> {
    await this.ensureSchemaInitialized();

    const startDate = `${input.year}-${String(input.month).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(input.year, input.month, 0)).getUTCDate();
    const endDate = `${input.year}-${String(input.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const profile = await this.getCompanyTaxProfileInTx(client, ctx.companyId);

      // 1. Leer Libro RG 90 del período (Notas de Crédito '110' descuentan débito/crédito)
      const rg90Res = await client.query(
        `SELECT book_type,
                COUNT(*)::INT AS cnt,
                COALESCE(SUM(CASE WHEN voucher_type_code = '110' THEN -gravado_10_lc ELSE gravado_10_lc END), 0)::NUMERIC(19,0) AS grav10,
                COALESCE(SUM(CASE WHEN voucher_type_code = '110' THEN -iva_10_lc ELSE iva_10_lc END), 0)::NUMERIC(19,0) AS iva10,
                COALESCE(SUM(CASE WHEN voucher_type_code = '110' THEN -gravado_5_lc ELSE gravado_5_lc END), 0)::NUMERIC(19,0) AS grav5,
                COALESCE(SUM(CASE WHEN voucher_type_code = '110' THEN -iva_5_lc ELSE iva_5_lc END), 0)::NUMERIC(19,0) AS iva5,
                COALESCE(SUM(CASE WHEN voucher_type_code = '110' THEN -exento_lc ELSE exento_lc END), 0)::NUMERIC(19,0) AS exento
         FROM fin_py_rg90_ledger
         WHERE company_id = $1 AND period_year = $2 AND period_month = $3 AND status = 'VALIDATED'
         GROUP BY book_type`,
        [ctx.companyId, input.year, input.month]
      );

      let rgSalesCount = 0;
      let rgPurchCount = 0;
      let rgBase10 = ErpDecimal.zero(0);
      let rgDeb10 = ErpDecimal.zero(0);
      let rgBase5 = ErpDecimal.zero(0);
      let rgDeb5 = ErpDecimal.zero(0);
      let rgExemptSales = ErpDecimal.zero(0);
      let rgCred10 = ErpDecimal.zero(0);
      let rgCred5 = ErpDecimal.zero(0);

      for (const r of rg90Res.rows) {
        const bt = String(r.book_type);
        if (bt === 'VENTAS') {
          rgSalesCount = Number(r.cnt);
          rgBase10 = rgBase10.add(ErpDecimal.from(String(r.grav10), 0));
          rgDeb10 = rgDeb10.add(ErpDecimal.from(String(r.iva10), 0));
          rgBase5 = rgBase5.add(ErpDecimal.from(String(r.grav5), 0));
          rgDeb5 = rgDeb5.add(ErpDecimal.from(String(r.iva5), 0));
          rgExemptSales = rgExemptSales.add(ErpDecimal.from(String(r.exento), 0));
        } else if (bt === 'COMPRAS') {
          rgPurchCount = Number(r.cnt);
          rgCred10 = rgCred10.add(ErpDecimal.from(String(r.iva10), 0));
          rgCred5 = rgCred5.add(ErpDecimal.from(String(r.iva5), 0));
        }
      }

      // 2. Leer cuentas de IVA en Libro Mayor del período (excluyendo asientos de cierre/liquidación)
      const glRes = await client.query(
        `SELECT coa.account_code,
                COALESCE(SUM(jel.debit_lc), 0)::NUMERIC(19,0) AS tot_debit,
                COALESCE(SUM(jel.credit_lc), 0)::NUMERIC(19,0) AS tot_credit
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
         JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
         WHERE jel.company_id = $1
           AND je.posting_date BETWEEN $2::DATE AND $3::DATE
           AND coa.account_code IN ('1.1.05.001', '1.1.05.002', '2.1.05.001', '2.1.05.002')
           AND COALESCE(je.ref1, '') <> $4
           AND COALESCE(je.trans_type, 30) <> -3
         GROUP BY coa.account_code`,
        [ctx.companyId, startDate, endDate, `FORM120-${input.year}-${String(input.month).padStart(2, '0')}`]
      );

      const glMap = new Map<string, { debit: ErpDecimal; credit: ErpDecimal }>();
      for (const r of glRes.rows) {
        glMap.set(String(r.account_code), {
          debit: ErpDecimal.from(String(r.tot_debit), 0),
          credit: ErpDecimal.from(String(r.tot_credit), 0),
        });
      }

      const glCred10 = (glMap.get('1.1.05.001')?.debit ?? ErpDecimal.zero(0)).sub(
        glMap.get('1.1.05.001')?.credit ?? ErpDecimal.zero(0)
      );
      const glCred5 = (glMap.get('1.1.05.002')?.debit ?? ErpDecimal.zero(0)).sub(
        glMap.get('1.1.05.002')?.credit ?? ErpDecimal.zero(0)
      );
      const glDeb10 = (glMap.get('2.1.05.001')?.credit ?? ErpDecimal.zero(0)).sub(
        glMap.get('2.1.05.001')?.debit ?? ErpDecimal.zero(0)
      );
      const glDeb5 = (glMap.get('2.1.05.002')?.credit ?? ErpDecimal.zero(0)).sub(
        glMap.get('2.1.05.002')?.debit ?? ErpDecimal.zero(0)
      );

      const hasGlVat =
        glCred10.gt(0) || glCred5.gt(0) || glDeb10.gt(0) || glDeb5.gt(0);

      const ivaDebit10 = hasGlVat ? glDeb10 : rgDeb10;
      const ivaDebit5 = hasGlVat ? glDeb5 : rgDeb5;
      const ivaCredit10 = hasGlVat ? glCred10 : rgCred10;
      const ivaCredit5 = hasGlVat ? glCred5 : rgCred5;

      const taxBase10 = rgBase10.gt(0) ? rgBase10 : ivaDebit10.mul(10, 0, 'HALF_UP');
      const taxBase5 = rgBase5.gt(0) ? rgBase5 : ivaDebit5.mul(20, 0, 'HALF_UP');

      const glNet = glDeb10.add(glDeb5).sub(glCred10).sub(glCred5);
      const rgNet = rgDeb10.add(rgDeb5).sub(rgCred10).sub(rgCred5);
      const reconciliationDelta = glNet.sub(rgNet);

      // 3. Leer retenciones IVA sufridas del período
      const whtRes = await client.query(
        `SELECT COALESCE(SUM(retained_amount_lc), 0)::NUMERIC(19,0) AS tot
         FROM fin_py_wht_certificates
         WHERE company_id = $1
           AND direction = 'SUFRIDA'
           AND tax_type = 'IVA'
           AND status = 'POSTED'
           AND issue_date BETWEEN $2::DATE AND $3::DATE`,
        [ctx.companyId, startDate, endDate]
      );
      const whtSuffered = ErpDecimal.from(String(whtRes.rows[0]?.tot ?? '0'), 0);

      // 4. Saldo técnico anterior (si no se informa explícitamente, tomar mes previo persistido si existe)
      let priorCarry = ErpDecimal.from(input.priorCreditCarryforwardLc ?? 0, 0);
      if (input.priorCreditCarryforwardLc === undefined) {
        const prevM = input.month === 1 ? 12 : input.month - 1;
        const prevY = input.month === 1 ? input.year - 1 : input.year;
        const prevDecl = await client.query(
          `SELECT credit_carryforward_lc FROM fin_py_tax_declarations
           WHERE company_id = $1 AND form_code = 'FORM_120_IVA' AND period_year = $2 AND period_month = $3`,
          [ctx.companyId, prevY, prevM]
        );
        if (prevDecl.rows.length) {
          priorCarry = ErpDecimal.from(String(prevDecl.rows[0].credit_carryforward_lc), 0);
        }
      }

      const totalIvaDebit = ivaDebit10.add(ivaDebit5);
      const totalIvaCredit = ivaCredit10.add(ivaCredit5).add(priorCarry);
      const netAfterCredit = totalIvaDebit.sub(totalIvaCredit);

      let taxPayable = ErpDecimal.zero(0);
      let creditCarryforward = ErpDecimal.zero(0);
      let whtAppliedToPayable = ErpDecimal.zero(0);

      if (netAfterCredit.gt(0)) {
        const netAfterWht = netAfterCredit.sub(whtSuffered);
        if (netAfterWht.gt(0)) {
          taxPayable = netAfterWht;
          whtAppliedToPayable = whtSuffered;
        } else {
          taxPayable = ErpDecimal.zero(0);
          whtAppliedToPayable = netAfterCredit;
          creditCarryforward = netAfterWht.abs();
        }
      } else {
        taxPayable = ErpDecimal.zero(0);
        creditCarryforward = netAfterCredit.abs().add(whtSuffered);
      }

      const dueDate = getForm120DueDate(profile.ruc, input.year, input.month);

      let journalEntryId: number | null = null;
      if (input.postLiquidationJe) {
        const liqLines: Array<{
          accountCode: string;
          debitLC?: string;
          creditLC?: string;
          lineMemo?: string;
        }> = [];
        if (ivaDebit10.gt(0)) {
          liqLines.push({ accountCode: '2.1.05.001', debitLC: ivaDebit10.toFixed(0), lineMemo: 'Cierre IVA Débito 10%' });
        }
        if (ivaDebit5.gt(0)) {
          liqLines.push({ accountCode: '2.1.05.002', debitLC: ivaDebit5.toFixed(0), lineMemo: 'Cierre IVA Débito 5%' });
        }
        if (ivaCredit10.gt(0)) {
          liqLines.push({ accountCode: '1.1.05.001', creditLC: ivaCredit10.toFixed(0), lineMemo: 'Compensación IVA Crédito 10%' });
        }
        if (ivaCredit5.gt(0)) {
          liqLines.push({ accountCode: '1.1.05.002', creditLC: ivaCredit5.toFixed(0), lineMemo: 'Compensación IVA Crédito 5%' });
        }
        if (priorCarry.gt(0)) {
          liqLines.push({ accountCode: '1.1.05.006', creditLC: priorCarry.toFixed(0), lineMemo: 'Uso Saldo Técnico IVA anterior' });
        }
        if (whtAppliedToPayable.gt(0)) {
          liqLines.push({ accountCode: '1.1.05.003', creditLC: whtAppliedToPayable.toFixed(0), lineMemo: 'Imputación Retención IVA sufrida' });
        }
        if (taxPayable.gt(0)) {
          liqLines.push({ accountCode: '2.1.05.003', creditLC: taxPayable.toFixed(0), lineMemo: 'IVA a Pagar DNIT Form. 120' });
        } else if (netAfterCredit.lt(0)) {
          liqLines.push({ accountCode: '1.1.05.006', debitLC: netAfterCredit.abs().toFixed(0), lineMemo: 'Saldo Técnico IVA a favor contribuyente' });
        }

        if (liqLines.length >= 2) {
          const formRef = `FORM120-${input.year}-${String(input.month).padStart(2, '0')}`;
          const je = await this.finance.postJournalEntryInTx(
            client,
            ctx,
            {
              postingDate: (input.liquidationPostingDate ?? endDate).slice(0, 10),
              memo: `Liquidación Mensual IVA Form. 120 (${input.year}-${String(input.month).padStart(2, '0')})`,
              ref1: formRef,
              lines: liqLines,
            },
            { bypassBudgetCheck: true }
          );
          journalEntryId = je.transId;
        }
      }

      const payload = {
        formCode: 'FORM_120_IVA',
        periodYear: input.year,
        periodMonth: input.month,
        rucEmisor: profile.ruc,
        dueDate,
        rg90Summary: {
          ventasCount: rgSalesCount,
          comprasCount: rgPurchCount,
          rgDeb10: rgDeb10.toFixed(0),
          rgCred10: rgCred10.toFixed(0),
        },
        glSummary: {
          glDeb10: glDeb10.toFixed(0),
          glDeb5: glDeb5.toFixed(0),
          glCred10: glCred10.toFixed(0),
          glCred5: glCred5.toFixed(0),
        },
        reconciliationDeltaLc: reconciliationDelta.toFixed(0),
        taxPayableLc: taxPayable.toFixed(0),
        creditCarryforwardLc: creditCarryforward.toFixed(0),
      };
      const checksumSha256 = sha256Hex(payload);
      const status = input.postLiquidationJe ? 'FILED_LOCAL' : input.persist ? 'VALIDATED' : 'DRAFT';

      let declarationId: number | null = null;
      if (input.persist || input.postLiquidationJe) {
        const up = await client.query(
          `INSERT INTO fin_py_tax_declarations (
             company_id, form_code, period_year, period_month, ruc_emisor, due_date, status,
             tax_base_10_lc, iva_debit_10_lc, tax_base_5_lc, iva_debit_5_lc, exempt_sales_lc,
             iva_credit_10_lc, iva_credit_5_lc, wht_suffered_lc, prior_credit_carryforward_lc,
             tax_payable_lc, credit_carryforward_lc, payload_json, checksum_sha256, journal_entry_id,
             created_by, updated_at
           ) VALUES (
             $1, 'FORM_120_IVA', $2, $3, $4, $5::DATE, $6,
             $7, $8, $9, $10, $11,
             $12, $13, $14, $15,
             $16, $17, $18::JSONB, $19, $20,
             $21, NOW()
           )
           ON CONFLICT (company_id, form_code, period_year, period_month) DO UPDATE SET
             status = EXCLUDED.status,
             tax_base_10_lc = EXCLUDED.tax_base_10_lc,
             iva_debit_10_lc = EXCLUDED.iva_debit_10_lc,
             tax_base_5_lc = EXCLUDED.tax_base_5_lc,
             iva_debit_5_lc = EXCLUDED.iva_debit_5_lc,
             exempt_sales_lc = EXCLUDED.exempt_sales_lc,
             iva_credit_10_lc = EXCLUDED.iva_credit_10_lc,
             iva_credit_5_lc = EXCLUDED.iva_credit_5_lc,
             wht_suffered_lc = EXCLUDED.wht_suffered_lc,
             prior_credit_carryforward_lc = EXCLUDED.prior_credit_carryforward_lc,
             tax_payable_lc = EXCLUDED.tax_payable_lc,
             credit_carryforward_lc = EXCLUDED.credit_carryforward_lc,
             payload_json = EXCLUDED.payload_json,
             checksum_sha256 = EXCLUDED.checksum_sha256,
             journal_entry_id = COALESCE(EXCLUDED.journal_entry_id, fin_py_tax_declarations.journal_entry_id),
             updated_at = NOW()
           RETURNING declaration_id`,
          [
            ctx.companyId,
            input.year,
            input.month,
            profile.ruc,
            dueDate,
            status,
            taxBase10.toFixed(0),
            ivaDebit10.toFixed(0),
            taxBase5.toFixed(0),
            ivaDebit5.toFixed(0),
            rgExemptSales.toFixed(0),
            ivaCredit10.toFixed(0),
            ivaCredit5.toFixed(0),
            whtSuffered.toFixed(0),
            priorCarry.toFixed(0),
            taxPayable.toFixed(0),
            creditCarryforward.toFixed(0),
            JSON.stringify(payload),
            checksumSha256,
            journalEntryId,
            ctx.userId,
          ]
        );
        declarationId = Number(up.rows[0].declaration_id);
      }

      return {
        declarationId,
        formCode: 'FORM_120_IVA',
        periodYear: input.year,
        periodMonth: input.month,
        rucEmisor: profile.ruc,
        dueDate,
        status,
        taxBase10Lc: taxBase10.toFixed(0),
        ivaDebit10Lc: ivaDebit10.toFixed(0),
        taxBase5Lc: taxBase5.toFixed(0),
        ivaDebit5Lc: ivaDebit5.toFixed(0),
        exemptSalesLc: rgExemptSales.toFixed(0),
        totalIvaDebitLc: totalIvaDebit.toFixed(0),
        ivaCredit10Lc: ivaCredit10.toFixed(0),
        ivaCredit5Lc: ivaCredit5.toFixed(0),
        priorCreditCarryforwardLc: priorCarry.toFixed(0),
        whtSufferedIvaLc: whtSuffered.toFixed(0),
        taxPayableLc: taxPayable.toFixed(0),
        creditCarryforwardLc: creditCarryforward.toFixed(0),
        rg90Counts: { ventas: rgSalesCount, compras: rgPurchCount },
        reconciliationDeltaLc: reconciliationDelta.toFixed(0),
        journalEntryId,
        checksumSha256,
      };
    });
  }

  async computeIreAnnual(
    ctx: Mod02Context,
    input: {
      fiscalYear: number;
      regime?: PyTaxRegime;
      nonDeductibleExpensesLc?: string | number;
      nonTaxableIncomeLc?: string | number;
      priorYearTaxLc?: string | number;
      persist?: boolean;
    }
  ): Promise<IreAnnualComputationResult> {
    await this.ensureSchemaInitialized();

    const fromDate = `${input.fiscalYear}-01-01`;
    const toDate = `${input.fiscalYear}-12-31`;

    const pnl = await this.finance.generateFinancialReport(ctx, {
      reportType: 'PROFIT_AND_LOSS',
      fromDate,
      toDate,
    });

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const profile = await this.getCompanyTaxProfileInTx(client, ctx.companyId);
      const regime: PyTaxRegime = input.regime ?? profile.taxRegime ?? 'IRE_GENERAL';

      const grossRevenue = ErpDecimal.from(pnl.summary.grossRevenueLc ?? '0', 0);
      const costOfSales = ErpDecimal.from(pnl.summary.costOfSalesLc ?? '0', 0);
      const operatingExpenses = ErpDecimal.from(pnl.summary.operatingExpensesLc ?? '0', 0);
      const accountingNet = ErpDecimal.from(pnl.summary.netIncomeBeforeTaxLc ?? '0', 0);
      const nonDeductible = ErpDecimal.from(input.nonDeductibleExpensesLc ?? 0, 0);
      const nonTaxable = ErpDecimal.from(input.nonTaxableIncomeLc ?? 0, 0);

      // Anticipos IRE pagados en cuenta 1.1.05.004 durante el ejercicio
      const advRes = await client.query(
        `SELECT COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0)::NUMERIC(19,0) AS tot
         FROM fin_journal_entry_lines jel
         JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
         JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id
         WHERE jel.company_id = $1 AND coa.account_code = '1.1.05.004'
           AND je.posting_date BETWEEN $2::DATE AND $3::DATE`,
        [ctx.companyId, fromDate, toDate]
      );
      const advancesPaid = ErpDecimal.from(String(advRes.rows[0]?.tot ?? '0'), 0);

      // Retenciones IRE sufridas
      const whtRes = await client.query(
        `SELECT COALESCE(SUM(retained_amount_lc), 0)::NUMERIC(19,0) AS tot
         FROM fin_py_wht_certificates
         WHERE company_id = $1 AND direction = 'SUFRIDA' AND tax_type = 'IRE' AND status = 'POSTED'
           AND issue_date BETWEEN $2::DATE AND $3::DATE`,
        [ctx.companyId, fromDate, toDate]
      );
      const whtSuffered = ErpDecimal.from(String(whtRes.rows[0]?.tot ?? '0'), 0);

      let formCode: IreAnnualComputationResult['formCode'] = 'FORM_500_IRE_GENERAL';
      let taxableBase = ErpDecimal.zero(0);
      let determinedTax = ErpDecimal.zero(0);
      let taxRatePct: number = PARAGUAY_NORMATIVE_2026.ireGeneralRatePct;
      let methodUsed = 'IRE_GENERAL_CONTABLE';
      let warning: string | null = null;

      if (regime === 'IRE_SIMPLE') {
        formCode = 'FORM_501_IRE_SIMPLE';
        const documentedExpenses = costOfSales.add(operatingExpenses);
        const simple = computeIreSimpleTax2026(
          Number(grossRevenue.toFixed(0)),
          Number(documentedExpenses.toFixed(0))
        );
        taxableBase = ErpDecimal.from(simple.taxableBasePyg, 0);
        determinedTax = ErpDecimal.from(simple.ireTaxPyg, 0);
        methodUsed = simple.methodUsed === 'PRESUNTA_30' ? 'PRESUNTA_30_PCT' : 'RENTA_NETA_REAL';
        warning = simple.warning;
      } else if (regime === 'IRE_RESIMPLE') {
        formCode = 'FORM_502_IRE_RESIMPLE';
        taxRatePct = 0;
        const resimple = computeIreResimpleTax2026(Number(grossRevenue.toFixed(0)));
        taxableBase = grossRevenue;
        determinedTax = ErpDecimal.from(resimple.annualFeePyg, 0);
        methodUsed = `RESIMPLE_TRAMO_${resimple.bracket}`;
        warning = resimple.warning;
      } else if (regime === 'EXONERADO') {
        formCode = 'FORM_500_IRE_GENERAL';
        taxRatePct = 0;
        taxableBase = ErpDecimal.zero(0);
        determinedTax = ErpDecimal.zero(0);
        methodUsed = 'REGIMEN_EXONERADO';
      } else {
        formCode = 'FORM_500_IRE_GENERAL';
        const baseCandidate = accountingNet.add(nonDeductible).sub(nonTaxable);
        taxableBase = baseCandidate.gt(0) ? baseCandidate : ErpDecimal.zero(0);
        determinedTax = taxableBase
          .mul(PARAGUAY_NORMATIVE_2026.ireGeneralRatePct, 4, 'HALF_UP')
          .div(100, 0, 'HALF_UP');
      }

      const rawBalance = determinedTax.sub(whtSuffered).sub(advancesPaid);
      const balancePayable = rawBalance.gt(0) ? rawBalance : ErpDecimal.zero(0);
      const priorTaxNum =
        input.priorYearTaxLc !== undefined
          ? Number(input.priorYearTaxLc)
          : Number(determinedTax.toFixed(0));
      const nextYearAdvances =
        regime === 'IRE_GENERAL'
          ? calculateIreAdvances2026(priorTaxNum, profile.ruc, input.fiscalYear + 1)
          : {
              exempt: true,
              reason: `Régimen ${regime} no abona anticipos trimestrales del Form. 500.`,
              totalAdvancesPyg: 0,
              installments: [],
            };

      const dueDate = getDnitDueDateForPeriod(profile.ruc, input.fiscalYear + 1, 4);
      const payload = {
        formCode,
        fiscalYear: input.fiscalYear,
        regime,
        grossRevenueLc: grossRevenue.toFixed(0),
        taxableBaseLc: taxableBase.toFixed(0),
        determinedTaxLc: determinedTax.toFixed(0),
        whtSufferedIreLc: whtSuffered.toFixed(0),
        advancesPaidLc: advancesPaid.toFixed(0),
        balancePayableLc: balancePayable.toFixed(0),
        nextYearAdvances,
      };
      const checksumSha256 = sha256Hex(payload);

      let declarationId: number | null = null;
      if (input.persist) {
        const up = await client.query(
          `INSERT INTO fin_py_tax_declarations (
             company_id, form_code, period_year, period_month, ruc_emisor, due_date, status,
             tax_base_10_lc, wht_suffered_lc, prior_credit_carryforward_lc, tax_payable_lc,
             payload_json, checksum_sha256, created_by, updated_at
           ) VALUES (
             $1, $2, $3, 0, $4, $5::DATE, 'VALIDATED',
             $6, $7, $8, $9,
             $10::JSONB, $11, $12, NOW()
           )
           ON CONFLICT (company_id, form_code, period_year, period_month) DO UPDATE SET
             status = 'VALIDATED',
             tax_base_10_lc = EXCLUDED.tax_base_10_lc,
             wht_suffered_lc = EXCLUDED.wht_suffered_lc,
             prior_credit_carryforward_lc = EXCLUDED.prior_credit_carryforward_lc,
             tax_payable_lc = EXCLUDED.tax_payable_lc,
             payload_json = EXCLUDED.payload_json,
             checksum_sha256 = EXCLUDED.checksum_sha256,
             updated_at = NOW()
           RETURNING declaration_id`,
          [
            ctx.companyId,
            formCode,
            input.fiscalYear,
            profile.ruc,
            dueDate,
            taxableBase.toFixed(0),
            whtSuffered.toFixed(0),
            advancesPaid.toFixed(0),
            balancePayable.toFixed(0),
            JSON.stringify(payload),
            checksumSha256,
            ctx.userId,
          ]
        );
        declarationId = Number(up.rows[0].declaration_id);
      }

      return {
        declarationId,
        formCode,
        fiscalYear: input.fiscalYear,
        regime,
        rucEmisor: profile.ruc,
        dueDate,
        grossRevenueLc: grossRevenue.toFixed(0),
        costOfSalesLc: costOfSales.toFixed(0),
        operatingExpensesLc: operatingExpenses.toFixed(0),
        accountingNetIncomeLc: accountingNet.toFixed(0),
        nonDeductibleExpensesLc: nonDeductible.toFixed(0),
        nonTaxableIncomeLc: nonTaxable.toFixed(0),
        taxableBaseLc: taxableBase.toFixed(0),
        taxRatePct,
        determinedTaxLc: determinedTax.toFixed(0),
        whtSufferedIreLc: whtSuffered.toFixed(0),
        advancesPaidLc: advancesPaid.toFixed(0),
        balancePayableLc: balancePayable.toFixed(0),
        nextYearAdvances,
        methodUsed,
        warning,
        checksumSha256,
      };
    });
  }

  async computeIduDistribution(
    ctx: Mod02Context,
    input: {
      distributionDate: string;
      grossDividendLc: string | number;
      beneficiaryType: 'RESIDENT' | 'FOREIGN';
      beneficiaryName: string;
      beneficiaryTaxId: string;
      certificateNumber: string;
      postJournalEntry?: boolean;
    }
  ): Promise<{
    ratePct: number;
    grossDividendLc: string;
    iduTaxWithheldLc: string;
    netDividendPaidLc: string;
    whtCertId: number;
    journalEntryId: number | null;
  }> {
    await this.ensureSchemaInitialized();
    const ratePct =
      input.beneficiaryType === 'FOREIGN'
        ? PARAGUAY_NORMATIVE_2026.iduForeignRatePct
        : PARAGUAY_NORMATIVE_2026.iduResidentRatePct;
    const gross = ErpDecimal.from(input.grossDividendLc, 0);
    if (gross.lte(0)) {
      throw new Mod02ApiError(422, 'TAX_IDU_INVALID_AMOUNT', 'El dividendo bruto debe ser positivo.');
    }
    const withheld = gross.mul(ratePct, 4, 'HALF_UP').div(100, 0, 'HALF_UP');
    const netPaid = gross.sub(withheld);

    const wht = await this.createWhtCertificate(ctx, {
      direction: 'EMITIDA',
      certificateNumber: input.certificateNumber,
      issueDate: input.distributionDate,
      bpTaxId: input.beneficiaryTaxId,
      bpName: input.beneficiaryName,
      taxType: 'IDU',
      whtCode: input.beneficiaryType === 'FOREIGN' ? 'RET-IDU-15' : 'RET-IDU-8',
      baseAmountLc: gross.toFixed(0),
      ratePct,
      retainedAmountLc: withheld.toFixed(0),
      remarks: `Distribución de utilidades IDU ${ratePct}%`,
      postJournalEntry: false,
    });

    let journalEntryId: number | null = null;
    if (input.postJournalEntry) {
      const je = await this.finance.postJournalEntry(ctx, {
        postingDate: input.distributionDate.slice(0, 10),
        memo: `Distribución Dividendos IDU ${ratePct}% — ${input.beneficiaryName}`,
        ref1: input.certificateNumber,
        lines: [
          { accountCode: '3.2.01.001', debitLC: gross.toFixed(0), lineMemo: 'Distribución Resultados Acumulados' },
          { accountCode: '2.1.05.006', creditLC: withheld.toFixed(0), lineMemo: `Retención IDU ${ratePct}% Form. 525` },
          { accountCode: '1.1.01.001', creditLC: netPaid.toFixed(0), lineMemo: 'Pago neto dividendo al socio' },
        ],
      });
      journalEntryId = je.transId;
    }

    return {
      ratePct,
      grossDividendLc: gross.toFixed(0),
      iduTaxWithheldLc: withheld.toFixed(0),
      netDividendPaidLc: netPaid.toFixed(0),
      whtCertId: wht.whtCertId,
      journalEntryId,
    };
  }

  async getTaxOverviewAndCalendar(
    ctx: Mod02Context,
    year = new Date().getUTCFullYear(),
    month = new Date().getUTCMonth() + 1
  ): Promise<{
    profile: PyCompanyTaxProfile;
    normative: typeof PARAGUAY_NORMATIVE_2026;
    fiscalMode: string;
    calendar: Array<{
      month: number;
      monthLabel: string;
      form120AndRg90DueDate: string;
      ireAdvanceDueDate: string | null;
    }>;
    form120Preview: Form120ComputationResult;
    irePreview: IreAnnualComputationResult;
    declarations: Array<Record<string, unknown>>;
    whtCertificates: Array<Record<string, unknown>>;
    rg90Export: Awaited<ReturnType<Mod02PyTaxPgService['exportRg90']>>;
  }> {
    await this.ensureSchemaInitialized();
    const profile = await withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.getCompanyTaxProfileInTx(client, ctx.companyId)
    );

    const monthLabels = [
      'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
      'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
    ];
    const ireAdvanceMonths = new Set([5, 7, 9, 11]);
    const calendar = monthLabels.map((label, idx) => {
      const m = idx + 1;
      return {
        month: m,
        monthLabel: label,
        form120AndRg90DueDate: getForm120DueDate(profile.ruc, year, m),
        ireAdvanceDueDate: ireAdvanceMonths.has(m)
          ? getDnitDueDateForPeriod(profile.ruc, year, m)
          : null,
      };
    });

    const [form120Preview, irePreview, whtCertificates, rg90Export, declarations] =
      await Promise.all([
        this.computeForm120Iva(ctx, { year, month, persist: false }),
        this.computeIreAnnual(ctx, { fiscalYear: year, persist: false }),
        this.listWhtCertificates(ctx, { year }),
        this.exportRg90(ctx, { year, month, bookType: 'ALL', format: 'JSON' }),
        withMod02CompanyTx(this.pool, ctx, async (client) => {
          const r = await client.query(
            `SELECT declaration_id, form_code, period_year, period_month, due_date, status,
                    tax_payable_lc, credit_carryforward_lc, checksum_sha256, journal_entry_id, updated_at
             FROM fin_py_tax_declarations
             WHERE company_id = $1
             ORDER BY period_year DESC, period_month DESC, declaration_id DESC
             LIMIT 24`,
            [ctx.companyId]
          );
          return r.rows.map((row) => ({
            declarationId: Number(row.declaration_id),
            formCode: String(row.form_code),
            periodYear: Number(row.period_year),
            periodMonth: Number(row.period_month),
            dueDate: isoDate(row.due_date),
            status: String(row.status),
            taxPayableLc: String(row.tax_payable_lc),
            creditCarryforwardLc: String(row.credit_carryforward_lc),
            checksumSha256: String(row.checksum_sha256),
            journalEntryId: row.journal_entry_id !== null ? Number(row.journal_entry_id) : null,
          }));
        }),
      ]);

    return {
      profile,
      normative: PARAGUAY_NORMATIVE_2026,
      fiscalMode: (process.env.FISCAL_MODE ?? 'OFFLINE_VALIDATED').toUpperCase(),
      calendar,
      form120Preview,
      irePreview,
      declarations,
      whtCertificates,
      rg90Export,
    };
  }
}
