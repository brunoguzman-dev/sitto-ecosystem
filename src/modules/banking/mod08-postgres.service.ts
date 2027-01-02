import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { readBootstrapSqlOrThrow } from '@/modules/shared/runtime-schema-guard';
import { isDemoSeedingAllowed } from '@/lib/demo-mode';
import {
  PY_BANKS_CATALOG_2026,
  validateParaguayCheckDates,
} from '@/lib/paraguay-catalog-2026';
import { parseParaguayBankStatementCsv } from './py-bank-csv-domain';
import {
  assertPeriodOpenInTx,
  convertWithCompanyMode,
  getCompanyFinanceSettingsInTx,
  getMod02Pool,
  isoDate,
  lookupExchangeRateInTx,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { nextAtomicDocNumInTx } from '@/modules/shared/erp-doc-sequence';
import {
  buildIso20022Pain001Xml,
  buildParaguaySipapCsv,
  Mod08ApiError,
  type BnkBankDto,
  type BnkBankStatementDto,
  type BnkCreditCardDto,
  type BnkDepositDto,
  type BnkHouseBankAccountDto,
  type BnkIssuedCheckDto,
  type BnkPaymentDto,
  type BnkPaymentWizardRunDto,
  type BnkReceivedCheckDto,
} from './mod08-shared';

let mod08SchemaInitPromise: Promise<void> | null = null;

async function tableExistsInTx(client: PoolClient, tableName: string): Promise<boolean> {
  const res = await client.query(
    `SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = $1 LIMIT 1`,
    [tableName]
  );
  return res.rows.length > 0;
}

export class Mod08BankingPgService {
  private readonly pool: Pool;
  private readonly finance: Mod02FinancePgService;

  constructor(pool?: Pool) {
    this.pool = pool ?? getMod02Pool();
    this.finance = new Mod02FinancePgService(this.pool);
  }

  getPool(): Pool {
    return this.pool;
  }

  async ensureMod08SchemaInitialized(): Promise<void> {
    if (!mod08SchemaInitPromise) {
      mod08SchemaInitPromise = (async () => {
        const chk = await this.pool.query(
          `SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'bnk_banks' AND column_name = 'sipap_code'
           LIMIT 1`
        );
        const tblChk = await this.pool.query(
          `SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'bnk_bank_statement_lines'
           LIMIT 1`
        );
        if (chk.rows.length > 0 && tblChk.rows.length > 0) return;
        const ddl = readBootstrapSqlOrThrow(
          'prisma/erp_mod08_banking.sql',
          'tablas Bancos y Tesorería (Mod 08)'
        );
        await this.pool.query(ddl);
      })().catch((err) => {
        mod08SchemaInitPromise = null;
        throw err;
      });
    }
    await mod08SchemaInitPromise;
  }

  async ensureCompanyBankingBootstrapped(ctx: Mod02Context): Promise<void> {
    await this.ensureMod08SchemaInitialized();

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
      const pExp = await findParent('6.0.00.000');
      const pRev = await findParent('4.0.00.000');
      const pFin = await findParent('7.0.00.000');

      const requiredAccounts: Array<{
        code: string;
        name: string;
        parentId: number | null;
        drawer: string;
        type: 'OTHER' | 'EXPENSE' | 'REVENUE';
        currency: string;
        isControl?: boolean;
        controlBpType?: 'CUSTOMER' | 'VENDOR' | null;
        isCash?: boolean;
        isTax?: boolean;
      }> = [
        { code: '1.1.01.001', name: 'Caja y Bancos PYG', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER', currency: 'LOCAL', isCash: true },
        { code: '1.1.01.002', name: 'Banco USD Cuenta Corriente', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER', currency: 'ALL', isCash: true },
        { code: '1.1.01.006', name: 'Cheques Diferidos en Custodia Bancaria', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER', currency: 'ALL' },
        { code: '1.1.01.050', name: 'Cheques en Cartera (Por Depositar)', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER', currency: 'ALL', isCash: true },
        { code: '1.1.01.060', name: 'Vouchers de Tarjeta a Cobrar', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER', currency: 'ALL' },
        { code: '1.1.01.070', name: 'Pagos / Cobros Bancarios en Tránsito', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER', currency: 'ALL' },
        { code: '1.1.02.001', name: 'Clientes Nacionales Control', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER', currency: 'ALL', isControl: true, controlBpType: 'CUSTOMER' },
        { code: '1.1.03.001', name: 'Letras y Efectos por Cobrar', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER', currency: 'ALL', isControl: true, controlBpType: 'CUSTOMER' },
        { code: '1.1.05.001', name: 'IVA Crédito Fiscal 10%', parentId: pAssets, drawer: 'ASSETS', type: 'OTHER', currency: 'ALL', isTax: true },
        { code: '2.1.01.001', name: 'Proveedores Control', parentId: pLiab, drawer: 'LIABILITIES', type: 'OTHER', currency: 'ALL', isControl: true, controlBpType: 'VENDOR' },
        { code: '2.1.01.050', name: 'Cheques Emitidos Pendientes de Débito', parentId: pLiab, drawer: 'LIABILITIES', type: 'OTHER', currency: 'ALL' },
        { code: '2.1.03.001', name: 'Letras y Efectos por Pagar', parentId: pLiab, drawer: 'LIABILITIES', type: 'OTHER', currency: 'ALL', isControl: true, controlBpType: 'VENDOR' },
        { code: '2.1.06.001', name: 'Retenciones Fiscales a Pagar', parentId: pLiab, drawer: 'LIABILITIES', type: 'OTHER', currency: 'ALL' },
        { code: '4.2.01.001', name: 'Diferencia de Cambio Ganancia', parentId: pRev, drawer: 'REVENUES', type: 'REVENUE', currency: 'ALL' },
        { code: '6.1.05.001', name: 'Comisiones Bancarias y de Tarjeta', parentId: pExp, drawer: 'EXPENSES', type: 'EXPENSE', currency: 'ALL' },
        { code: '6.1.05.002', name: 'Descuentos por Pronto Pago y Redondeo', parentId: pExp, drawer: 'EXPENSES', type: 'EXPENSE', currency: 'ALL' },
        { code: '7.1.01.001', name: 'Diferencia de Cambio Pérdida', parentId: pFin, drawer: 'FINANCING', type: 'EXPENSE', currency: 'ALL' },
      ];

      for (const acc of requiredAccounts) {
        await client.query(
          `INSERT INTO fin_chart_of_accounts (
             company_id, account_code, format_code, name, drawer_code, account_type,
             parent_account_id, level_num, is_postable, currency_code,
             is_control_account, control_bp_type, is_cash_account, is_cash_flow_relevant, is_tax_account,
             created_by, updated_by
           ) VALUES (
             $1, $2::erp_code, $2::VARCHAR, $3, $4, $5,
             $6, 2, TRUE, $7,
             $8, $9, $10, $11, $12,
             $13, $13
           )
           ON CONFLICT (company_id, account_code) DO NOTHING`,
          [
            ctx.companyId,
            acc.code,
            acc.name,
            acc.drawer,
            acc.type,
            acc.parentId,
            acc.currency,
            Boolean(acc.isControl),
            acc.controlBpType ?? null,
            Boolean(acc.isCash),
            Boolean(acc.isCash),
            Boolean(acc.isTax),
            ctx.userId,
          ]
        );
      }
    });
  }

  async ensureSeedData(ctx: Mod02Context): Promise<void> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    if (!isDemoSeedingAllowed()) return;
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bankCountRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM bnk_banks WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (Number(bankCountRes.rows[0]?.cnt ?? 0) === 0) {
        const itau = await client.query(
          `INSERT INTO bnk_banks (company_id, country_code, bank_code, name, bic_swift)
           VALUES ($1, 'PY', 'ITAU-PY', 'Banco Itaú Paraguay S.A.', 'UBBRPYPX')
           ON CONFLICT (company_id, country_code, bank_code) DO UPDATE SET name = EXCLUDED.name
           RETURNING bank_id`,
          [ctx.companyId]
        );
        const cont = await client.query(
          `INSERT INTO bnk_banks (company_id, country_code, bank_code, name, bic_swift)
           VALUES ($1, 'PY', 'CONT-PY', 'Banco Continental S.A.E.C.A.', 'BCNAPYPX')
           ON CONFLICT (company_id, country_code, bank_code) DO UPDATE SET name = EXCLUDED.name
           RETURNING bank_id`,
          [ctx.companyId]
        );
        const itauId = Number(itau.rows[0].bank_id);
        const contId = Number(cont.rows[0].bank_id);

        const acctPygRes = await client.query(
          `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.01.001' LIMIT 1`,
          [ctx.companyId]
        );
        const acctUsdRes = await client.query(
          `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.01.002' LIMIT 1`,
          [ctx.companyId]
        );
        const acctPygId = Number(acctPygRes.rows[0].account_id);
        const acctUsdId = Number(acctUsdRes.rows[0]?.account_id ?? acctPygId);

        const hb1 = await client.query(
          `INSERT INTO bnk_house_bank_accounts (
             company_id, bank_id, account_number, account_name, iban, currency_code,
             gl_account_id, gl_account_code, gl_interim_account_code, next_check_num, created_by, updated_by
           ) VALUES ($1, $2, '700145820', 'Cuenta Corriente Principal PYG', 'PY8000010700145820', 'PYG',
             $3, '1.1.01.001', '2.1.01.050', 1001, $4, $4)
           ON CONFLICT (company_id, bank_id, account_number) DO UPDATE SET account_name = EXCLUDED.account_name
           RETURNING house_bank_id`,
          [ctx.companyId, itauId, acctPygId, ctx.userId]
        );
        await client.query(
          `INSERT INTO bnk_house_bank_accounts (
             company_id, bank_id, account_number, account_name, iban, currency_code,
             gl_account_id, gl_account_code, gl_interim_account_code, next_check_num, created_by, updated_by
           ) VALUES ($1, $2, '800229011', 'Cuenta Corriente USD Comercio Exterior', 'PY4400020800229011', 'USD',
             $3, '1.1.01.002', '2.1.01.050', 501, $4, $4)
           ON CONFLICT (company_id, bank_id, account_number) DO NOTHING`,
          [ctx.companyId, contId, acctUsdId, ctx.userId]
        );

        const hb1Id = Number(hb1.rows[0].house_bank_id);
        await client.query(
          `INSERT INTO bnk_payment_methods (
             company_id, payment_method_code, description, direction, means_type,
             house_bank_id, file_format_code, require_bp_bank_account
           ) VALUES
             ($1, 'TRF-OUT', 'Transferencia Bancaria ISO 20022', 'OUTGOING', 'BANK_TRANSFER', $2, 'ISO20022_PAIN001', FALSE),
             ($1, 'CHK-OUT', 'Cheque Propio Bancario', 'OUTGOING', 'CHECK', $2, 'CHECK_PRINT', FALSE),
             ($1, 'TRF-IN', 'Cobranza Transferencia Bancaria', 'INCOMING', 'BANK_TRANSFER', $2, 'ISO20022_PAIN008', FALSE)
           ON CONFLICT (company_id, payment_method_code) DO NOTHING`,
          [ctx.companyId, hb1Id]
        );
      }

      const ccCountRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM bnk_credit_cards WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (Number(ccCountRes.rows[0]?.cnt ?? 0) === 0) {
        const clearingRes = await client.query(
          `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.01.060' LIMIT 1`,
          [ctx.companyId]
        );
        const commRes = await client.query(
          `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '6.1.05.001' LIMIT 1`,
          [ctx.companyId]
        );
        const clrId = Number(clearingRes.rows[0].account_id);
        const commId = commRes.rows.length ? Number(commRes.rows[0].account_id) : null;

        const ccRes = await client.query(
          `INSERT INTO bnk_credit_cards (
             company_id, name, gl_clearing_account_id, gl_clearing_acct_code,
             commission_account_id, commission_acct_code, default_commission_pct
           ) VALUES ($1, 'Visa Bancard Crédito', $2, '1.1.01.060', $3, '6.1.05.001', 3.5)
           ON CONFLICT (company_id, name) DO UPDATE SET default_commission_pct = EXCLUDED.default_commission_pct
           RETURNING credit_card_id`,
          [ctx.companyId, clrId, commId]
        );
        const ccId = Number(ccRes.rows[0].credit_card_id);
        await client.query(
          `INSERT INTO bnk_credit_card_payment_methods (
             company_id, name, credit_card_id, settlement_days_offset, num_installments, commission_pct_override
           ) VALUES ($1, 'Visa 1 Pago 48hs', $2, 2, 1, 3.5)`,
          [ctx.companyId, ccId]
        );
      }

      const cfwRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM bnk_cash_flow_line_items WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (Number(cfwRes.rows[0]?.cnt ?? 0) === 0) {
        await client.query(
          `INSERT INTO bnk_cash_flow_line_items (company_id, code, name, category, direction, is_postable)
           VALUES
             ($1, 'CF-OP-IN-CUST', 'Cobros a Clientes por Ventas', 'OPERATING', 'INFLOW', TRUE),
             ($1, 'CF-OP-OUT-VEND', 'Pagos a Proveedores de Bienes y Servicios', 'OPERATING', 'OUTFLOW', TRUE),
             ($1, 'CF-INV-OUT-CAP', 'Adquisición de Propiedad, Planta y Equipo', 'INVESTING', 'OUTFLOW', TRUE),
             ($1, 'CF-FIN-IN-LOAN', 'Desembolsos de Préstamos Financieros', 'FINANCING', 'INFLOW', TRUE),
             ($1, 'CF-OP-OUT-FEE', 'Comisiones y Gastos Bancarios', 'OPERATING', 'OUTFLOW', TRUE)
           ON CONFLICT (company_id, code) DO NOTHING`,
          [ctx.companyId]
        );
      }

      const ruleRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM bnk_statement_matching_rules WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (Number(ruleRes.rows[0]?.cnt ?? 0) === 0) {
        const feeAcctRes = await client.query(
          `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '6.1.05.001' LIMIT 1`,
          [ctx.companyId]
        );
        const feeAcctId = feeAcctRes.rows.length ? Number(feeAcctRes.rows[0].account_id) : null;
        await client.query(
          `INSERT INTO bnk_statement_matching_rules (
             company_id, external_op_code, description_regex, posting_method, target_gl_account_id, target_gl_acct_code, priority
           ) VALUES
             ($1, 'BANK_FEE', 'COMIS|MANTENIM|IVA COM', 'CREATE_GL_JE', $2, '6.1.05.001', 10),
             ($1, 'TRF_IN', 'TRANSF REC|COBRO', 'MATCH_OPEN_JE', NULL, NULL, 20)`,
          [ctx.companyId, feeAcctId]
        );
      }
    });
  }

  private async resolveAccountIdInTx(
    client: PoolClient,
    companyId: number,
    accountCode: string
  ): Promise<number> {
    const res = await client.query(
      `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2 LIMIT 1`,
      [companyId, accountCode]
    );
    if (!res.rows.length) {
      throw new Mod08ApiError(
        422,
        'BNK_ACCOUNT_NOT_FOUND',
        `Cuenta contable '${accountCode}' no existe para la empresa #${companyId}.`
      );
    }
    return Number(res.rows[0].account_id);
  }

  private async nextDocNumInTx(
    client: PoolClient,
    companyId: number,
    table: string,
    filterCol?: string,
    filterVal?: number
  ): Promise<number> {
    const scopeKey =
      filterCol && filterVal !== undefined
        ? `${table}:${filterCol}:${filterVal}`
        : table;
    return nextAtomicDocNumInTx(client, {
      companyId,
      scopeKey,
      fallbackTable: table,
      ...(filterCol && filterVal !== undefined
        ? { fallbackFilter: { col: filterCol, value: filterVal } }
        : {}),
    });
  }

  private async postBalancedJeInTx(
    client: PoolClient,
    ctx: Mod02Context,
    input: Parameters<Mod02FinancePgService['postJournalEntryInTx']>[2],
    options?: Parameters<Mod02FinancePgService['postJournalEntryInTx']>[3]
  ) {
    const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
    if (settings.systemCurrency !== settings.localCurrency && input.lines.length > 0) {
      const scRateRes = await client.query(
        `SELECT rate FROM adm_exchange_rates
         WHERE company_id = $1 AND currency_code = $2::erp_currency AND rate_date <= $3::DATE
         ORDER BY rate_date DESC LIMIT 1`,
        [ctx.companyId, settings.systemCurrency, input.postingDate]
      );
      if (scRateRes.rows.length) {
        const scRate = ErpDecimal.from(String(scRateRes.rows[0].rate), 8);
        const lcToSc = (amt: ErpDecimal) =>
          settings.exchangeRateDisplayMode === 'DIRECT'
            ? amt.div(scRate, 2, 'HALF_UP')
            : amt.mul(scRate, 2, 'HALF_UP');
        let sumD = ErpDecimal.zero(2);
        let sumC = ErpDecimal.zero(2);
        const mapped = input.lines.map((l) => {
          const dSc =
            l.debitSC !== undefined
              ? ErpDecimal.from(l.debitSC, 2)
              : lcToSc(ErpDecimal.from(l.debitLC ?? 0, 4));
          const cSc =
            l.creditSC !== undefined
              ? ErpDecimal.from(l.creditSC, 2)
              : lcToSc(ErpDecimal.from(l.creditLC ?? 0, 4));
          sumD = sumD.add(dSc);
          sumC = sumC.add(cSc);
          return { ...l, debitSC: dSc.toFixed(2), creditSC: cSc.toFixed(2) };
        });
        const diff = sumD.sub(sumC);
        if (!diff.isZero()) {
          if (diff.gt(ErpDecimal.zero(2))) {
            const idx = mapped.findIndex((m) => Number(m.creditSC) > 0);
            if (idx >= 0) {
              mapped[idx].creditSC = ErpDecimal.from(mapped[idx].creditSC, 2).add(diff).toFixed(2);
            }
          } else {
            const idx = mapped.findIndex((m) => Number(m.debitSC) > 0);
            if (idx >= 0) {
              mapped[idx].debitSC = ErpDecimal.from(mapped[idx].debitSC, 2).add(diff.abs()).toFixed(2);
            }
          }
        }
        return this.finance.postJournalEntryInTx(client, ctx, { ...input, lines: mapped }, options);
      }
    }
    return this.finance.postJournalEntryInTx(client, ctx, input, options);
  }

  private mapPayment(row: Record<string, unknown>): BnkPaymentDto {
    return {
      docEntry: Number(row.doc_entry),
      objType: Number(row.obj_type) as 24 | 46,
      direction: String(row.direction) as 'INCOMING' | 'OUTGOING',
      docNum: Number(row.doc_num),
      docNumFormatted: String(row.doc_num_formatted),
      docStatus: String(row.doc_status) as BnkPaymentDto['docStatus'],
      paymentTargetType: String(row.payment_target_type) as BnkPaymentDto['paymentTargetType'],
      bpId: row.bp_id !== null && row.bp_id !== undefined ? Number(row.bp_id) : null,
      bpCode: row.bp_code ? String(row.bp_code) : null,
      bpName: row.bp_name ? String(row.bp_name) : null,
      postingDate: isoDate(row.posting_date),
      dueDate: isoDate(row.due_date),
      currencyCode: String(row.currency_code).trim(),
      exchangeRate: String(row.exchange_rate),
      cashSumDoc: String(row.cash_sum_doc),
      transferSumDoc: String(row.transfer_sum_doc),
      checksSumDoc: String(row.checks_sum_doc),
      creditCardsSumDoc: String(row.credit_cards_sum_doc),
      boeSumDoc: String(row.boe_sum_doc),
      cashDiscountTotalLc: String(row.cash_discount_total_lc),
      whtTotalLc: String(row.wht_total_lc),
      onAccountSumDoc: String(row.on_account_sum_doc),
      docTotalDoc: String(row.doc_total_doc),
      docTotalLc: String(row.doc_total_lc),
      journalEntryId:
        row.journal_entry_id !== null && row.journal_entry_id !== undefined
          ? Number(row.journal_entry_id)
          : null,
      internalReconNum:
        row.internal_recon_num !== null && row.internal_recon_num !== undefined
          ? Number(row.internal_recon_num)
          : null,
      remarks: row.remarks ? String(row.remarks) : null,
    };
  }

  private mapHouseBank(row: Record<string, unknown>): BnkHouseBankAccountDto {
    return {
      houseBankId: Number(row.house_bank_id),
      bankId: Number(row.bank_id),
      bankCode: String(row.bank_code ?? ''),
      bankName: String(row.bank_name ?? ''),
      accountNumber: String(row.account_number),
      accountName: String(row.account_name),
      accountType: row.account_type ? String(row.account_type) : 'CORRIENTE',
      aliasSpi: row.alias_spi ? String(row.alias_spi) : null,
      iban: row.iban ? String(row.iban) : null,
      currencyCode: String(row.currency_code).trim(),
      glAccountCode: String(row.gl_account_code),
      glInterimAccountCode: row.gl_interim_account_code ? String(row.gl_interim_account_code) : null,
      nextCheckNum: Number(row.next_check_num),
      lastStatementNum: Number(row.last_statement_num),
      lastStatementDate: row.last_statement_date ? isoDate(row.last_statement_date) : null,
      lastStatementBalLc: String(row.last_statement_bal_lc),
      isActive: Boolean(row.is_active),
    };
  }

  private mapReceivedCheck(row: Record<string, unknown>): BnkReceivedCheckDto {
    const dueDate = isoDate(row.due_date);
    const issueDate = row.issue_date ? isoDate(row.issue_date) : dueDate;
    const legal = validateParaguayCheckDates(issueDate, dueDate);
    return {
      checkKey: Number(row.check_key),
      paymentDocEntry: Number(row.payment_doc_entry),
      bpId: row.bp_id !== null && row.bp_id !== undefined ? Number(row.bp_id) : null,
      checkNumber: String(row.check_number),
      bankCountryCode: String(row.bank_country_code),
      bankCode: String(row.bank_code),
      issueDate: row.issue_date ? isoDate(row.issue_date) : null,
      dueDate,
      presentationDeadline: row.presentation_deadline
        ? isoDate(row.presentation_deadline)
        : legal.presentationDeadline,
      isPostdated:
        row.is_postdated !== undefined && row.is_postdated !== null
          ? Boolean(row.is_postdated)
          : legal.isPostdated,
      legalStatus: legal.legalStatus,
      warning: legal.warning,
      currencyCode: String(row.currency_code).trim(),
      checkSumDoc: String(row.check_sum_doc),
      checkSumLc: String(row.check_sum_lc),
      status: String(row.status) as BnkReceivedCheckDto['status'],
      depositDocEntry:
        row.deposit_doc_entry !== null && row.deposit_doc_entry !== undefined
          ? Number(row.deposit_doc_entry)
          : null,
      endorsedToPmtEntry:
        row.endorsed_to_pmt_entry !== null && row.endorsed_to_pmt_entry !== undefined
          ? Number(row.endorsed_to_pmt_entry)
          : null,
    };
  }

  private mapIssuedCheck(row: Record<string, unknown>): BnkIssuedCheckDto {
    const checkDate = isoDate(row.check_date);
    const dueDate = isoDate(row.due_date);
    const legal = validateParaguayCheckDates(checkDate, dueDate);
    return {
      checkKey: Number(row.check_key),
      paymentDocEntry:
        row.payment_doc_entry !== null && row.payment_doc_entry !== undefined
          ? Number(row.payment_doc_entry)
          : null,
      houseBankId: Number(row.house_bank_id),
      checkNumber: Number(row.check_number),
      payeeName: String(row.payee_name),
      checkDate,
      dueDate,
      presentationDeadline: row.presentation_deadline
        ? isoDate(row.presentation_deadline)
        : legal.presentationDeadline,
      isPostdated:
        row.is_postdated !== undefined && row.is_postdated !== null
          ? Boolean(row.is_postdated)
          : legal.isPostdated,
      legalStatus: legal.legalStatus,
      warning: legal.warning,
      currencyCode: String(row.currency_code).trim(),
      checkSumDoc: String(row.check_sum_doc),
      checkSumLc: String(row.check_sum_lc),
      status: String(row.status) as BnkIssuedCheckDto['status'],
    };
  }

  // --------------------------------------------------------------------------
  // Setup & Catalogs
  // --------------------------------------------------------------------------
  async listSetup(ctx: Mod02Context): Promise<{
    banks: BnkBankDto[];
    houseBankAccounts: BnkHouseBankAccountDto[];
    creditCards: BnkCreditCardDto[];
    ccMethods: Array<Record<string, unknown>>;
    paymentMethods: Array<Record<string, unknown>>;
    cashFlowItems: Array<Record<string, unknown>>;
    bspRules: Array<Record<string, unknown>>;
  }> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const banksRes = await client.query(
        `SELECT * FROM bnk_banks WHERE company_id = $1 ORDER BY bank_code`,
        [ctx.companyId]
      );
      const hbRes = await client.query(
        `SELECT h.*, b.bank_code, b.name AS bank_name
         FROM bnk_house_bank_accounts h
         JOIN bnk_banks b ON b.bank_id = h.bank_id
         WHERE h.company_id = $1
         ORDER BY h.house_bank_id`,
        [ctx.companyId]
      );
      const ccRes = await client.query(
        `SELECT * FROM bnk_credit_cards WHERE company_id = $1 ORDER BY credit_card_id`,
        [ctx.companyId]
      );
      const ccmRes = await client.query(
        `SELECT * FROM bnk_credit_card_payment_methods WHERE company_id = $1 ORDER BY cc_pmt_method_id`,
        [ctx.companyId]
      );
      const pmRes = await client.query(
        `SELECT * FROM bnk_payment_methods WHERE company_id = $1 ORDER BY payment_method_code`,
        [ctx.companyId]
      );
      const cfwRes = await client.query(
        `SELECT * FROM bnk_cash_flow_line_items WHERE company_id = $1 ORDER BY code`,
        [ctx.companyId]
      );
      const ruleRes = await client.query(
        `SELECT * FROM bnk_statement_matching_rules WHERE company_id = $1 ORDER BY priority, rule_id`,
        [ctx.companyId]
      );
      return {
        banks: banksRes.rows.map((r) => ({
          bankId: Number(r.bank_id),
          countryCode: String(r.country_code),
          bankCode: String(r.bank_code),
          sipapCode: r.sipap_code ? String(r.sipap_code) : null,
          supportsSpi: r.supports_spi !== undefined ? Boolean(r.supports_spi) : true,
          name: String(r.name),
          bicSwift: r.bic_swift ? String(r.bic_swift) : null,
          isActive: Boolean(r.is_active),
        })),
        houseBankAccounts: hbRes.rows.map((r) => this.mapHouseBank(r)),
        creditCards: ccRes.rows.map((r) => ({
          creditCardId: Number(r.credit_card_id),
          name: String(r.name),
          glClearingAcctCode: String(r.gl_clearing_acct_code),
          commissionAcctCode: String(r.commission_acct_code),
          defaultCommissionPct: String(r.default_commission_pct),
          isActive: Boolean(r.is_active),
        })),
        ccMethods: ccmRes.rows.map((r) => ({
          ccPmtMethodId: Number(r.cc_pmt_method_id),
          name: String(r.name),
          creditCardId: Number(r.credit_card_id),
          settlementDaysOffset: Number(r.settlement_days_offset),
          numInstallments: Number(r.num_installments),
          commissionPctOverride: r.commission_pct_override ? String(r.commission_pct_override) : null,
        })),
        paymentMethods: pmRes.rows.map((r) => ({
          paymentMethodCode: String(r.payment_method_code),
          description: String(r.description),
          direction: String(r.direction),
          meansType: String(r.means_type),
          houseBankId: r.house_bank_id !== null ? Number(r.house_bank_id) : null,
          fileFormatCode: String(r.file_format_code),
          isActive: Boolean(r.is_active),
        })),
        cashFlowItems: cfwRes.rows.map((r) => ({
          cfwId: Number(r.cfw_id),
          code: String(r.code),
          name: String(r.name),
          category: String(r.category),
          direction: String(r.direction),
          isPostable: Boolean(r.is_postable),
        })),
        bspRules: ruleRes.rows.map((r) => ({
          ruleId: Number(r.rule_id),
          externalOpCode: r.external_op_code ? String(r.external_op_code) : null,
          descriptionRegex: r.description_regex ? String(r.description_regex) : null,
          postingMethod: String(r.posting_method),
          targetGlAcctCode: r.target_gl_acct_code ? String(r.target_gl_acct_code) : null,
          priority: Number(r.priority),
          isActive: Boolean(r.is_active),
        })),
      };
    });
  }

  async createBank(
    ctx: Mod02Context,
    input: {
      countryCode?: string;
      bankCode: string;
      name: string;
      bicSwift?: string | null;
      sipapCode?: string | null;
      supportsSpi?: boolean;
    }
  ): Promise<BnkBankDto> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO bnk_banks (company_id, country_code, bank_code, sipap_code, supports_spi, name, bic_swift)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (company_id, country_code, bank_code) DO UPDATE
           SET name = EXCLUDED.name,
               bic_swift = EXCLUDED.bic_swift,
               sipap_code = COALESCE(EXCLUDED.sipap_code, bnk_banks.sipap_code),
               supports_spi = EXCLUDED.supports_spi
         RETURNING *`,
        [
          ctx.companyId,
          (input.countryCode ?? 'PY').toUpperCase(),
          input.bankCode.trim(),
          input.sipapCode ?? null,
          input.supportsSpi ?? true,
          input.name.trim(),
          input.bicSwift ?? null,
        ]
      );
      const r = res.rows[0];
      return {
        bankId: Number(r.bank_id),
        countryCode: String(r.country_code),
        bankCode: String(r.bank_code),
        sipapCode: r.sipap_code ? String(r.sipap_code) : null,
        supportsSpi: Boolean(r.supports_spi),
        name: String(r.name),
        bicSwift: r.bic_swift ? String(r.bic_swift) : null,
        isActive: Boolean(r.is_active),
      };
    });
  }

  async seedParaguayBanksCatalog(ctx: Mod02Context): Promise<{
    insertedOrUpdatedCount: number;
    banks: BnkBankDto[];
  }> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      for (const b of PY_BANKS_CATALOG_2026) {
        await client.query(
          `INSERT INTO bnk_banks (company_id, country_code, bank_code, sipap_code, supports_spi, name, bic_swift)
           VALUES ($1, 'PY', $2, $3, $4, $5, $6)
           ON CONFLICT (company_id, country_code, bank_code) DO UPDATE
             SET sipap_code = EXCLUDED.sipap_code,
                 supports_spi = EXCLUDED.supports_spi,
                 name = EXCLUDED.name,
                 bic_swift = EXCLUDED.bic_swift`,
          [ctx.companyId, b.bankCode, b.sipapCode, b.supportsSpi, b.name, b.bicSwift]
        );
      }
      const res = await client.query(
        `SELECT * FROM bnk_banks WHERE company_id = $1 ORDER BY bank_code`,
        [ctx.companyId]
      );
      return {
        insertedOrUpdatedCount: PY_BANKS_CATALOG_2026.length,
        banks: res.rows.map((r) => ({
          bankId: Number(r.bank_id),
          countryCode: String(r.country_code),
          bankCode: String(r.bank_code),
          sipapCode: r.sipap_code ? String(r.sipap_code) : null,
          supportsSpi: Boolean(r.supports_spi),
          name: String(r.name),
          bicSwift: r.bic_swift ? String(r.bic_swift) : null,
          isActive: Boolean(r.is_active),
        })),
      };
    });
  }

  async createHouseBankAccount(
    ctx: Mod02Context,
    input: {
      bankId: number;
      accountNumber: string;
      accountName: string;
      accountType?: 'CORRIENTE' | 'AHORRO';
      aliasSpi?: string | null;
      iban?: string | null;
      currencyCode?: string;
      glAccountCode: string;
      glInterimAccountCode?: string | null;
      nextCheckNum?: number;
      maxCheckNum?: number | null;
      branchId?: number | null;
    }
  ): Promise<BnkHouseBankAccountDto> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const glAccountId = await this.resolveAccountIdInTx(client, ctx.companyId, input.glAccountCode);
      const glInterimId = input.glInterimAccountCode
        ? await this.resolveAccountIdInTx(client, ctx.companyId, input.glInterimAccountCode)
        : null;
      const ins = await client.query(
        `INSERT INTO bnk_house_bank_accounts (
           company_id, bank_id, account_number, account_name, account_type, alias_spi,
           iban, currency_code,
           gl_account_id, gl_account_code, gl_interim_account_id, gl_interim_account_code,
           branch_id, next_check_num, max_check_num, created_by, updated_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $16)
         RETURNING house_bank_id`,
        [
          ctx.companyId,
          input.bankId,
          input.accountNumber.trim(),
          input.accountName.trim(),
          input.accountType ?? 'CORRIENTE',
          input.aliasSpi ?? null,
          input.iban ?? null,
          (input.currencyCode ?? 'PYG').toUpperCase(),
          glAccountId,
          input.glAccountCode,
          glInterimId,
          input.glInterimAccountCode ?? null,
          input.branchId ?? null,
          input.nextCheckNum ?? 1,
          input.maxCheckNum ?? null,
          ctx.userId,
        ]
      );
      const r = await client.query(
        `SELECT h.*, b.bank_code, b.name AS bank_name
         FROM bnk_house_bank_accounts h JOIN bnk_banks b ON b.bank_id = h.bank_id
         WHERE h.house_bank_id = $1`,
        [Number(ins.rows[0].house_bank_id)]
      );
      return this.mapHouseBank(r.rows[0]);
    });
  }

  async createCreditCard(
    ctx: Mod02Context,
    input: {
      name: string;
      glClearingAcctCode?: string;
      commissionAcctCode?: string;
      defaultCommissionPct?: number | string;
    }
  ): Promise<BnkCreditCardDto> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const clrCode = input.glClearingAcctCode ?? '1.1.01.060';
      const commCode = input.commissionAcctCode ?? '6.1.05.001';
      const clrId = await this.resolveAccountIdInTx(client, ctx.companyId, clrCode);
      const commId = await this.resolveAccountIdInTx(client, ctx.companyId, commCode);
      const res = await client.query(
        `INSERT INTO bnk_credit_cards (
           company_id, name, gl_clearing_account_id, gl_clearing_acct_code,
           commission_account_id, commission_acct_code, default_commission_pct
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (company_id, name) DO UPDATE
           SET default_commission_pct = EXCLUDED.default_commission_pct
         RETURNING *`,
        [ctx.companyId, input.name.trim(), clrId, clrCode, commId, commCode, input.defaultCommissionPct ?? 3.5]
      );
      const r = res.rows[0];
      return {
        creditCardId: Number(r.credit_card_id),
        name: String(r.name),
        glClearingAcctCode: String(r.gl_clearing_acct_code),
        commissionAcctCode: String(r.commission_acct_code),
        defaultCommissionPct: String(r.default_commission_pct),
        isActive: Boolean(r.is_active),
      };
    });
  }

  async createCreditCardMethod(
    ctx: Mod02Context,
    input: {
      name: string;
      creditCardId: number;
      settlementDaysOffset?: number;
      numInstallments?: number;
      commissionPctOverride?: number | string | null;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO bnk_credit_card_payment_methods (
           company_id, name, credit_card_id, settlement_days_offset, num_installments, commission_pct_override
         ) VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          ctx.companyId,
          input.name.trim(),
          input.creditCardId,
          input.settlementDaysOffset ?? 2,
          input.numInstallments ?? 1,
          input.commissionPctOverride ?? null,
        ]
      );
      const r = res.rows[0];
      return {
        ccPmtMethodId: Number(r.cc_pmt_method_id),
        name: String(r.name),
        creditCardId: Number(r.credit_card_id),
        settlementDaysOffset: Number(r.settlement_days_offset),
        numInstallments: Number(r.num_installments),
        commissionPctOverride: r.commission_pct_override ? String(r.commission_pct_override) : null,
      };
    });
  }

  async createPaymentMethod(
    ctx: Mod02Context,
    input: {
      paymentMethodCode: string;
      description: string;
      direction: 'INCOMING' | 'OUTGOING';
      meansType: 'BANK_TRANSFER' | 'CHECK' | 'BILL_OF_EXCHANGE' | 'DIRECT_DEBIT' | 'CASH';
      houseBankId?: number | null;
      fileFormatCode?: string;
      requireBpBankAccount?: boolean;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO bnk_payment_methods (
           company_id, payment_method_code, description, direction, means_type,
           house_bank_id, file_format_code, require_bp_bank_account
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (company_id, payment_method_code) DO UPDATE
           SET description = EXCLUDED.description, means_type = EXCLUDED.means_type, house_bank_id = EXCLUDED.house_bank_id
         RETURNING *`,
        [
          ctx.companyId,
          input.paymentMethodCode.trim(),
          input.description.trim(),
          input.direction,
          input.meansType,
          input.houseBankId ?? null,
          input.fileFormatCode ?? 'ISO20022_PAIN001',
          Boolean(input.requireBpBankAccount),
        ]
      );
      const r = res.rows[0];
      return {
        paymentMethodCode: String(r.payment_method_code),
        description: String(r.description),
        direction: String(r.direction),
        meansType: String(r.means_type),
        houseBankId: r.house_bank_id !== null ? Number(r.house_bank_id) : null,
      };
    });
  }

  async createCashFlowItem(
    ctx: Mod02Context,
    input: { code: string; name: string; category: 'OPERATING' | 'INVESTING' | 'FINANCING'; direction: 'INFLOW' | 'OUTFLOW' | 'BOTH' }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `INSERT INTO bnk_cash_flow_line_items (company_id, code, name, category, direction)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (company_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING *`,
        [ctx.companyId, input.code.trim(), input.name.trim(), input.category, input.direction]
      );
      const r = res.rows[0];
      return {
        cfwId: Number(r.cfw_id),
        code: String(r.code),
        name: String(r.name),
        category: String(r.category),
        direction: String(r.direction),
      };
    });
  }

  async createBspRule(
    ctx: Mod02Context,
    input: {
      externalOpCode?: string | null;
      descriptionRegex?: string | null;
      postingMethod: 'MATCH_OPEN_JE' | 'CREATE_INCOMING_PMT' | 'CREATE_OUTGOING_PMT' | 'CREATE_GL_JE' | 'INTERIM_TO_BANK' | 'IGNORE';
      targetGlAcctCode?: string | null;
      priority?: number;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const acctId = input.targetGlAcctCode
        ? await this.resolveAccountIdInTx(client, ctx.companyId, input.targetGlAcctCode)
        : null;
      const res = await client.query(
        `INSERT INTO bnk_statement_matching_rules (
           company_id, external_op_code, description_regex, posting_method,
           target_gl_account_id, target_gl_acct_code, priority
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          ctx.companyId,
          input.externalOpCode ?? null,
          input.descriptionRegex ?? null,
          input.postingMethod,
          acctId,
          input.targetGlAcctCode ?? null,
          input.priority ?? 50,
        ]
      );
      const r = res.rows[0];
      return {
        ruleId: Number(r.rule_id),
        externalOpCode: r.external_op_code ? String(r.external_op_code) : null,
        descriptionRegex: r.description_regex ? String(r.description_regex) : null,
        postingMethod: String(r.posting_method),
        targetGlAcctCode: r.target_gl_acct_code ? String(r.target_gl_acct_code) : null,
        priority: Number(r.priority),
      };
    });
  }

  // --------------------------------------------------------------------------
  // Overview (for UI cockpit)
  // --------------------------------------------------------------------------
  async getOverview(ctx: Mod02Context): Promise<{
    setup: Awaited<ReturnType<Mod08BankingPgService['listSetup']>>;
    payments: BnkPaymentDto[];
    receivedChecks: BnkReceivedCheckDto[];
    issuedChecks: BnkIssuedCheckDto[];
    vouchers: Array<Record<string, unknown>>;
    deposits: BnkDepositDto[];
    wizardRuns: BnkPaymentWizardRunDto[];
    statements: BnkBankStatementDto[];
    externalRecons: Array<Record<string, unknown>>;
    billsOfExchange: Array<Record<string, unknown>>;
    openReceivables: Array<Record<string, unknown>>;
    openPayables: Array<Record<string, unknown>>;
    kpis: Record<string, string | number>;
  }> {
    const setup = await this.listSetup(ctx);
    const data = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const pmtRes = await client.query(
        `SELECT * FROM bnk_payments WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 50`,
        [ctx.companyId]
      );
      const rcRes = await client.query(
        `SELECT * FROM bnk_received_checks WHERE company_id = $1 ORDER BY check_key DESC LIMIT 60`,
        [ctx.companyId]
      );
      const icRes = await client.query(
        `SELECT * FROM bnk_issued_checks WHERE company_id = $1 ORDER BY check_key DESC LIMIT 60`,
        [ctx.companyId]
      );
      const vcRes = await client.query(
        `SELECT v.*, c.name AS credit_card_name
         FROM bnk_credit_card_vouchers v
         JOIN bnk_credit_cards c ON c.credit_card_id = v.credit_card_id
         WHERE v.company_id = $1 ORDER BY v.voucher_id DESC LIMIT 60`,
        [ctx.companyId]
      );
      const depRes = await client.query(
        `SELECT * FROM bnk_deposits WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 50`,
        [ctx.companyId]
      );
      const wizRes = await client.query(
        `SELECT * FROM bnk_payment_wizard_runs WHERE company_id = $1 ORDER BY run_id DESC LIMIT 20`,
        [ctx.companyId]
      );
      const runIds = wizRes.rows.map((r) => Number(r.run_id)).filter((id) => Number.isFinite(id));
      const wizLinesRes = runIds.length
        ? await client.query(
            `SELECT * FROM bnk_payment_wizard_lines WHERE company_id = $1 AND run_id = ANY($2::BIGINT[]) ORDER BY run_id DESC, line_num`,
            [ctx.companyId, runIds]
          )
        : { rows: [] as Array<Record<string, unknown>> };
      const stRes = await client.query(
        `SELECT * FROM bnk_bank_statements WHERE company_id = $1 ORDER BY statement_id DESC LIMIT 20`,
        [ctx.companyId]
      );
      const statementIds = stRes.rows.map((r) => Number(r.statement_id)).filter((id) => Number.isFinite(id));
      const stlRes = statementIds.length
        ? await client.query(
            `SELECT * FROM bnk_bank_statement_lines WHERE company_id = $1 AND statement_id = ANY($2::BIGINT[]) ORDER BY statement_id DESC, line_num`,
            [ctx.companyId, statementIds]
          )
        : { rows: [] as Array<Record<string, unknown>> };
      const recRes = await client.query(
        `SELECT * FROM bnk_external_reconciliations WHERE company_id = $1 ORDER BY ext_recon_num DESC LIMIT 30`,
        [ctx.companyId]
      );
      const boeRes = await client.query(
        `SELECT b.*, bp.bp_name
         FROM bnk_bills_of_exchange b
         LEFT JOIN bp_master bp ON bp.bp_id = b.bp_id
         WHERE b.company_id = $1 ORDER BY b.boe_key DESC LIMIT 40`,
        [ctx.companyId]
      );

      let openAr: Array<Record<string, unknown>> = [];
      if (await tableExistsInTx(client, 'sls_invoices')) {
        const arRes = await client.query(
          `SELECT doc_entry, doc_num, bp_id, bp_code, bp_name, due_date, currency_code,
                  doc_total_doc, doc_total_lc, paid_to_date_doc, paid_to_date_lc, open_amount_lc
           FROM sls_invoices
           WHERE company_id = $1 AND doc_status = 'OPEN' AND cancel_status = 'NONE'
           ORDER BY due_date ASC LIMIT 50`,
          [ctx.companyId]
        );
        openAr = arRes.rows.map((r) => ({
          objType: 13,
          docEntry: Number(r.doc_entry),
          docNum: Number(r.doc_num),
          bpId: Number(r.bp_id),
          bpCode: String(r.bp_code),
          bpName: String(r.bp_name),
          dueDate: isoDate(r.due_date),
          currencyCode: String(r.currency_code).trim(),
          docTotalDoc: String(r.doc_total_doc),
          paidToDateDoc: String(r.paid_to_date_doc),
          openAmountLc: String(r.open_amount_lc),
        }));
      }

      let openAp: Array<Record<string, unknown>> = [];
      if (await tableExistsInTx(client, 'pur_invoices')) {
        const apRes = await client.query(
          `SELECT doc_entry, doc_num, bp_id, bp_code, bp_name, due_date, currency_code,
                  total_fc, total_lc, paid_to_date_lc, wht_total_lc
           FROM pur_invoices
           WHERE company_id = $1 AND doc_status = 'OPEN'
           ORDER BY due_date ASC LIMIT 50`,
          [ctx.companyId]
        );
        openAp = apRes.rows.map((r) => ({
          objType: 18,
          docEntry: Number(r.doc_entry),
          docNum: Number(r.doc_num),
          bpId: Number(r.bp_id),
          bpCode: String(r.bp_code),
          bpName: String(r.bp_name),
          dueDate: isoDate(r.due_date),
          currencyCode: String(r.currency_code).trim(),
          totalLc: String(r.total_lc),
          paidToDateLc: String(r.paid_to_date_lc),
          openAmountLc: ErpDecimal.from(String(r.total_lc), 2)
            .sub(ErpDecimal.from(String(r.paid_to_date_lc ?? 0), 2))
            .toFixed(2),
        }));
      }

      const bankBalRes = await client.query(
        `SELECT COALESCE(SUM(balance_lc), 0)::NUMERIC(19,2) AS bank_bal
         FROM fin_chart_of_accounts
         WHERE company_id = $1 AND is_cash_account = TRUE AND account_code <> '1.1.01.050'`,
        [ctx.companyId]
      );
      const checksInHandRes = await client.query(
        `SELECT COALESCE(SUM(check_sum_lc), 0)::NUMERIC(19,2) AS tot, COUNT(*)::INT AS cnt
         FROM bnk_received_checks WHERE company_id = $1 AND status = 'IN_HAND'`,
        [ctx.companyId]
      );
      const vouchersOpenRes = await client.query(
        `SELECT COALESCE(SUM(voucher_sum_lc), 0)::NUMERIC(19,2) AS tot, COUNT(*)::INT AS cnt
         FROM bnk_credit_card_vouchers WHERE company_id = $1 AND status = 'OPEN'`,
        [ctx.companyId]
      );

      const wizByRun = new Map<number, Array<Record<string, unknown>>>();
      for (const l of wizLinesRes.rows) {
        const rid = Number(l.run_id);
        const arr = wizByRun.get(rid) ?? [];
        arr.push({
          lineNum: Number(l.line_num),
          bpId: Number(l.bp_id),
          bpCode: String(l.bp_code),
          bpName: String(l.bp_name),
          paymentMethodCode: String(l.payment_method_code),
          invObjType: Number(l.inv_obj_type),
          invDocEntry: Number(l.inv_doc_entry),
          openAmountDoc: String(l.open_amount_doc),
          whtAmountDoc: String(l.wht_amount_doc),
          amountToPayDoc: String(l.amount_to_pay_doc),
          isIncluded: Boolean(l.is_included),
          exclusionReason: l.exclusion_reason ? String(l.exclusion_reason) : null,
          generatedPmtEntry: l.generated_pmt_entry !== null ? Number(l.generated_pmt_entry) : null,
        });
        wizByRun.set(rid, arr);
      }

      const stlByStmt = new Map<number, BnkBankStatementDto['lines']>();
      for (const l of stlRes.rows) {
        const sid = Number(l.statement_id);
        const arr = stlByStmt.get(sid) ?? [];
        arr.push({
          statementLineId: Number(l.statement_line_id),
          lineNum: Number(l.line_num),
          transactionDate: isoDate(l.transaction_date),
          externalOpCode: l.external_op_code ? String(l.external_op_code) : null,
          reference: l.reference ? String(l.reference) : null,
          memo: l.memo ? String(l.memo) : null,
          debitAmtDoc: String(l.debit_amt_doc),
          creditAmtDoc: String(l.credit_amt_doc),
          matchingStatus: String(l.matching_status),
          matchedRuleId: l.matched_rule_id !== null ? Number(l.matched_rule_id) : null,
          matchedJeTransId: l.matched_je_trans_id !== null ? Number(l.matched_je_trans_id) : null,
          generatedObjType: l.generated_obj_type !== null ? Number(l.generated_obj_type) : null,
          generatedDocEntry: l.generated_doc_entry !== null ? Number(l.generated_doc_entry) : null,
          extReconNum: l.ext_recon_num !== null ? Number(l.ext_recon_num) : null,
        });
        stlByStmt.set(sid, arr);
      }

      return {
        payments: pmtRes.rows.map((r) => this.mapPayment(r)),
        receivedChecks: rcRes.rows.map((r) => this.mapReceivedCheck(r)),
        issuedChecks: icRes.rows.map((r) => this.mapIssuedCheck(r)),
        vouchers: vcRes.rows.map((r) => ({
          voucherId: Number(r.voucher_id),
          paymentDocEntry: Number(r.payment_doc_entry),
          creditCardId: Number(r.credit_card_id),
          creditCardName: String(r.credit_card_name ?? ''),
          cardLast4: r.card_last4 ? String(r.card_last4) : null,
          voucherNumber: String(r.voucher_number),
          authCode: r.auth_code ? String(r.auth_code) : null,
          firstPaymentDate: isoDate(r.first_payment_date),
          voucherSumDoc: String(r.voucher_sum_doc),
          voucherSumLc: String(r.voucher_sum_lc),
          status: String(r.status),
          depositDocEntry: r.deposit_doc_entry !== null ? Number(r.deposit_doc_entry) : null,
        })),
        deposits: depRes.rows.map((r) => ({
          docEntry: Number(r.doc_entry),
          docNum: Number(r.doc_num),
          depositType: String(r.deposit_type) as BnkDepositDto['depositType'],
          postingDate: isoDate(r.posting_date),
          currencyCode: String(r.currency_code).trim(),
          houseBankId: Number(r.house_bank_id),
          grossTotalDoc: String(r.gross_total_doc),
          commissionAmountDoc: String(r.commission_amount_doc),
          commissionTaxDoc: String(r.commission_tax_doc),
          netDepositedDoc: String(r.net_deposited_doc),
          netDepositedLc: String(r.net_deposited_lc),
          journalEntryId: Number(r.journal_entry_id),
          status: String(r.status) as BnkDepositDto['status'],
        })),
        wizardRuns: wizRes.rows.map((r) => ({
          runId: Number(r.run_id),
          runName: String(r.run_name),
          direction: String(r.direction) as 'OUTGOING' | 'INCOMING',
          paymentDate: isoDate(r.payment_date),
          status: String(r.status) as BnkPaymentWizardRunDto['status'],
          totalPaymentOrders: Number(r.total_payment_orders),
          totalAmountLc: String(r.total_amount_lc),
          bankFileFormat: r.bank_file_format ? String(r.bank_file_format) : null,
          bankFileStorageKey: r.bank_file_storage_key ? String(r.bank_file_storage_key) : null,
          lines: (wizByRun.get(Number(r.run_id)) ?? []) as BnkPaymentWizardRunDto['lines'],
        })),
        statements: stRes.rows.map((r) => ({
          statementId: Number(r.statement_id),
          houseBankId: Number(r.house_bank_id),
          statementNum: Number(r.statement_num),
          statementDate: isoDate(r.statement_date),
          fileFormat: String(r.file_format) as BnkBankStatementDto['fileFormat'],
          fileHashSha256: r.file_hash_sha256 ? String(r.file_hash_sha256) : null,
          startingBalanceDoc: String(r.starting_balance_doc),
          endingBalanceDoc: String(r.ending_balance_doc),
          status: String(r.status) as BnkBankStatementDto['status'],
          lines: stlByStmt.get(Number(r.statement_id)) ?? [],
        })),
        externalRecons: recRes.rows.map((r) => ({
          extReconNum: Number(r.ext_recon_num),
          houseBankId: Number(r.house_bank_id),
          reconDate: isoDate(r.recon_date),
          reconType: String(r.recon_type),
          totalReconciledDoc: String(r.total_reconciled_doc),
          isCancelled: Boolean(r.is_cancelled),
        })),
        billsOfExchange: boeRes.rows.map((r) => ({
          boeKey: Number(r.boe_key),
          boeNum: Number(r.boe_num),
          direction: String(r.direction),
          paymentDocEntry: Number(r.payment_doc_entry),
          bpId: Number(r.bp_id),
          bpName: r.bp_name ? String(r.bp_name) : null,
          dueDate: isoDate(r.due_date),
          currencyCode: String(r.currency_code).trim(),
          amountDoc: String(r.amount_doc),
          amountLc: String(r.amount_lc),
          status: String(r.status),
          depositType: r.deposit_type ? String(r.deposit_type) : null,
        })),
        openReceivables: openAr,
        openPayables: openAp,
        kpis: {
          bankCashBalanceLc: String(bankBalRes.rows[0]?.bank_bal ?? '0.00'),
          checksInHandLc: String(checksInHandRes.rows[0]?.tot ?? '0.00'),
          checksInHandCount: Number(checksInHandRes.rows[0]?.cnt ?? 0),
          vouchersOpenLc: String(vouchersOpenRes.rows[0]?.tot ?? '0.00'),
          vouchersOpenCount: Number(vouchersOpenRes.rows[0]?.cnt ?? 0),
        },
      };
    });

    return { setup, ...data };
  }

  // --------------------------------------------------------------------------
  // Payments (24 Incoming & 46 Outgoing)
  // --------------------------------------------------------------------------
  async listPayments(ctx: Mod02Context, direction?: 'INCOMING' | 'OUTGOING'): Promise<BnkPaymentDto[]> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = direction
        ? await client.query(
            `SELECT * FROM bnk_payments WHERE company_id = $1 AND direction = $2 ORDER BY doc_entry DESC LIMIT 100`,
            [ctx.companyId, direction]
          )
        : await client.query(
            `SELECT * FROM bnk_payments WHERE company_id = $1 ORDER BY doc_entry DESC LIMIT 100`,
            [ctx.companyId]
          );
      return res.rows.map((r) => this.mapPayment(r));
    });
  }

  async getPayment(ctx: Mod02Context, docEntry: number): Promise<Record<string, unknown>> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hdrRes = await client.query(
        `SELECT * FROM bnk_payments WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      if (!hdrRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_NOT_FOUND', `Pago #${docEntry} no encontrado.`);
      }
      const invRes = await client.query(
        `SELECT * FROM bnk_payment_invoices WHERE company_id = $1 AND payment_doc_entry = $2 ORDER BY line_num`,
        [ctx.companyId, docEntry]
      );
      const acctRes = await client.query(
        `SELECT * FROM bnk_payment_accounts WHERE company_id = $1 AND payment_doc_entry = $2 ORDER BY line_num`,
        [ctx.companyId, docEntry]
      );
      const rcRes = await client.query(
        `SELECT * FROM bnk_received_checks WHERE company_id = $1 AND payment_doc_entry = $2 ORDER BY check_key`,
        [ctx.companyId, docEntry]
      );
      const icRes = await client.query(
        `SELECT * FROM bnk_issued_checks WHERE company_id = $1 AND payment_doc_entry = $2 ORDER BY check_key`,
        [ctx.companyId, docEntry]
      );
      const vcRes = await client.query(
        `SELECT * FROM bnk_credit_card_vouchers WHERE company_id = $1 AND payment_doc_entry = $2 ORDER BY voucher_id`,
        [ctx.companyId, docEntry]
      );
      return {
        ...this.mapPayment(hdrRes.rows[0]),
        invoices: invRes.rows.map((r) => ({
          lineNum: Number(r.line_num),
          invObjType: Number(r.inv_obj_type),
          invDocEntry: Number(r.inv_doc_entry),
          cashDiscountAmtLc: String(r.cash_discount_amt_lc),
          whtAppliedLc: String(r.wht_applied_lc),
          sumAppliedDoc: String(r.sum_applied_doc),
          sumAppliedLc: String(r.sum_applied_lc),
          fxDiffRealizedLc: String(r.fx_diff_realized_lc),
        })),
        accounts: acctRes.rows,
        receivedChecks: rcRes.rows.map((r) => this.mapReceivedCheck(r)),
        issuedChecks: icRes.rows.map((r) => this.mapIssuedCheck(r)),
        creditVouchers: vcRes.rows,
      };
    });
  }

  async createIncomingPayment(
    ctx: Mod02Context,
    input: {
      paymentTargetType?: 'CUSTOMER' | 'VENDOR' | 'ACCOUNT';
      bpId?: number | null;
      postingDate: string;
      dueDate?: string;
      currencyCode?: string;
      exchangeRate?: number | string;
      cashAccountCode?: string | null;
      cashSumDoc?: number | string;
      transferAccountCode?: string | null;
      transferSumDoc?: number | string;
      transferRef?: string | null;
      cfwId?: number | null;
      remarks?: string | null;
      branchId?: number | null;
      checks?: Array<{
        checkNumber: string;
        bankCode: string;
        bankCountryCode?: string;
        issueDate?: string;
        dueDate: string;
        checkSumDoc: number | string;
        glHoldingAcctCode?: string;
        isEndorsable?: boolean;
      }>;
      creditCards?: Array<{
        creditCardId: number;
        ccPmtMethodId?: number | null;
        cardNumber?: string;
        cvv?: string;
        cardLast4?: string;
        cardTokenRef?: string;
        voucherNumber: string;
        authCode?: string | null;
        firstPaymentDate?: string;
        numPayments?: number;
        voucherSumDoc: number | string;
      }>;
      boeLines?: Array<{ dueDate: string; amountDoc: number | string; houseBankId?: number | null }>;
      invoices?: Array<{
        invObjType: number;
        invDocEntry: number;
        installmentId?: number;
        sumAppliedDoc: number | string;
        cashDiscountPct?: number | string;
        cashDiscountAmtDoc?: number | string;
      }>;
      accountLines?: Array<{
        accountCode: string;
        description?: string;
        grossSumDoc: number | string;
        dim1Code?: string | null;
        projectCode?: string | null;
      }>;
    }
  ): Promise<BnkPaymentDto & { receivedChecks: BnkReceivedCheckDto[]; vouchers: Array<Record<string, unknown>> }> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      return this.createPaymentInTx(client, ctx, 'INCOMING', input);
    });
  }

  async createOutgoingPayment(
    ctx: Mod02Context,
    input: {
      paymentTargetType?: 'CUSTOMER' | 'VENDOR' | 'ACCOUNT';
      bpId?: number | null;
      postingDate: string;
      dueDate?: string;
      currencyCode?: string;
      exchangeRate?: number | string;
      cashAccountCode?: string | null;
      cashSumDoc?: number | string;
      transferAccountCode?: string | null;
      transferSumDoc?: number | string;
      transferRef?: string | null;
      whtTotalDoc?: number | string;
      applyPaymentWht?: boolean;
      cfwId?: number | null;
      remarks?: string | null;
      branchId?: number | null;
      issuedChecks?: Array<{
        houseBankId: number;
        checkNumber?: number | null;
        payeeName?: string;
        checkDate?: string;
        dueDate: string;
        checkSumDoc: number | string;
        glOffsetAcctCode?: string;
        postToInterim?: boolean;
      }>;
      endorsedCheckKeys?: number[];
      boeLines?: Array<{ dueDate: string; amountDoc: number | string; houseBankId?: number | null }>;
      invoices?: Array<{
        invObjType: number;
        invDocEntry: number;
        installmentId?: number;
        sumAppliedDoc: number | string;
        cashDiscountPct?: number | string;
        cashDiscountAmtDoc?: number | string;
        whtAppliedDoc?: number | string;
      }>;
      accountLines?: Array<{
        accountCode: string;
        description?: string;
        grossSumDoc: number | string;
        dim1Code?: string | null;
        projectCode?: string | null;
      }>;
      wizardRunId?: number | null;
    }
  ): Promise<BnkPaymentDto & { issuedChecks: BnkIssuedCheckDto[] }> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      return this.createPaymentInTx(client, ctx, 'OUTGOING', input);
    });
  }

  async createPaymentInTx(
    client: PoolClient,
    ctx: Mod02Context,
    direction: 'INCOMING' | 'OUTGOING',
    input: {
      paymentTargetType?: 'CUSTOMER' | 'VENDOR' | 'ACCOUNT';
      bpId?: number | null;
      postingDate: string;
      dueDate?: string;
      currencyCode?: string;
      exchangeRate?: number | string;
      cashAccountCode?: string | null;
      cashSumDoc?: number | string;
      transferAccountCode?: string | null;
      transferSumDoc?: number | string;
      transferRef?: string | null;
      whtTotalDoc?: number | string;
      applyPaymentWht?: boolean;
      cfwId?: number | null;
      remarks?: string | null;
      branchId?: number | null;
      checks?: Array<{
        checkNumber: string;
        bankCode: string;
        bankCountryCode?: string;
        issueDate?: string;
        dueDate: string;
        checkSumDoc: number | string;
        glHoldingAcctCode?: string;
        isEndorsable?: boolean;
      }>;
      creditCards?: Array<{
        creditCardId: number;
        ccPmtMethodId?: number | null;
        cardNumber?: string;
        cvv?: string;
        cardLast4?: string;
        cardTokenRef?: string;
        voucherNumber: string;
        authCode?: string | null;
        firstPaymentDate?: string;
        numPayments?: number;
        voucherSumDoc: number | string;
      }>;
      issuedChecks?: Array<{
        houseBankId: number;
        checkNumber?: number | null;
        payeeName?: string;
        checkDate?: string;
        dueDate: string;
        checkSumDoc: number | string;
        glOffsetAcctCode?: string;
        postToInterim?: boolean;
      }>;
      endorsedCheckKeys?: number[];
      boeLines?: Array<{ dueDate: string; amountDoc: number | string; houseBankId?: number | null }>;
      invoices?: Array<{
        invObjType: number;
        invDocEntry: number;
        installmentId?: number;
        sumAppliedDoc: number | string;
        cashDiscountPct?: number | string;
        cashDiscountAmtDoc?: number | string;
        whtAppliedDoc?: number | string;
      }>;
      accountLines?: Array<{
        accountCode: string;
        description?: string;
        grossSumDoc: number | string;
        dim1Code?: string | null;
        projectCode?: string | null;
      }>;
      wizardRunId?: number | null;
    }
  ): Promise<
    BnkPaymentDto & {
      receivedChecks: BnkReceivedCheckDto[];
      issuedChecks: BnkIssuedCheckDto[];
      vouchers: Array<Record<string, unknown>>;
    }
  > {
    const objType: 24 | 46 = direction === 'INCOMING' ? 24 : 46;
    const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
    await assertPeriodOpenInTx(client, ctx.companyId, input.postingDate, ctx.userId);

    const cur = (input.currencyCode ?? settings.localCurrency).trim().toUpperCase();
    const payRate =
      input.exchangeRate !== undefined
        ? ErpDecimal.from(input.exchangeRate, 8)
        : await lookupExchangeRateInTx(client, ctx.companyId, cur, input.postingDate, settings.localCurrency);

    const targetType: 'CUSTOMER' | 'VENDOR' | 'ACCOUNT' =
      input.paymentTargetType ??
      (input.accountLines && input.accountLines.length > 0 && !input.bpId
        ? 'ACCOUNT'
        : direction === 'INCOMING'
          ? 'CUSTOMER'
          : 'VENDOR');

    let bpCode: string | null = null;
    let bpName: string | null = null;
    let controlAccountCode = targetType === 'VENDOR' ? '2.1.01.001' : '1.1.02.001';
    let controlAccountId: number | null = null;

    if (targetType !== 'ACCOUNT') {
      if (!input.bpId) {
        throw new Mod08ApiError(422, 'BNK_BP_REQUIRED', 'bpId es obligatorio para pagos a socios de negocio.');
      }
      const bpRes = await client.query(
        `SELECT bp_id, bp_code, bp_name, control_account_code, is_active, is_frozen
         FROM bp_master WHERE company_id = $1 AND bp_id = $2 FOR UPDATE`,
        [ctx.companyId, input.bpId]
      );
      if (!bpRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_BP_NOT_FOUND', `Socio #${input.bpId} no encontrado.`);
      }
      const bp = bpRes.rows[0];
      bpCode = String(bp.bp_code);
      bpName = String(bp.bp_name);
      if (bp.control_account_code) {
        controlAccountCode = String(bp.control_account_code);
      }
      controlAccountId = await this.resolveAccountIdInTx(client, ctx.companyId, controlAccountCode);
    }

    // PCI-DSS strict guard on creditCards
    for (const cc of input.creditCards ?? []) {
      if (cc.cardNumber && cc.cardNumber.replace(/\D/g, '').length > 4) {
        throw new Mod08ApiError(
          422,
          'BNK_PCI_DSS_PROHIBITED_FIELD',
          'PCI-DSS: Prohibido almacenar o transmitir PAN completo de tarjeta; envíe únicamente cardLast4 y cardTokenRef.'
        );
      }
      if (cc.cvv) {
        throw new Mod08ApiError(
          422,
          'BNK_PCI_DSS_PROHIBITED_FIELD',
          'PCI-DSS: Prohibido almacenar o transmitir CVV/CVC.'
        );
      }
    }

    const dec = settings.decimalsAmounts;
    const cashSumDoc = ErpDecimal.from(input.cashSumDoc ?? 0, dec);
    const transferSumDoc = ErpDecimal.from(input.transferSumDoc ?? 0, dec);
    let checksSumDoc = ErpDecimal.zero(dec);
    for (const ch of input.checks ?? []) {
      checksSumDoc = checksSumDoc.add(ErpDecimal.from(ch.checkSumDoc, dec));
    }
    for (const ic of input.issuedChecks ?? []) {
      checksSumDoc = checksSumDoc.add(ErpDecimal.from(ic.checkSumDoc, dec));
    }
    // Endorsed checks
    const endorsedChecks: Array<{ checkKey: number; bpId: number | null; checkSumDoc: ErpDecimal; checkSumLc: ErpDecimal; glHoldingAcctCode: string }> = [];
    for (const ek of input.endorsedCheckKeys ?? []) {
      if (direction !== 'OUTGOING') {
        throw new Mod08ApiError(422, 'BNK_INVALID_ENDORSEMENT', 'Solo un pago efectuado puede endosar cheques en cartera.');
      }
      const ckRes = await client.query(
        `SELECT * FROM bnk_received_checks WHERE company_id = $1 AND check_key = $2 FOR UPDATE`,
        [ctx.companyId, ek]
      );
      if (!ckRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_CHECK_NOT_FOUND', `Cheque recibido #${ek} no encontrado.`);
      }
      const ck = ckRes.rows[0];
      if (String(ck.status) !== 'IN_HAND' || !Boolean(ck.is_endorsable)) {
        throw new Mod08ApiError(
          409,
          'BNK_CHECK_NOT_IN_HAND',
          `El cheque #${ck.check_number} tiene estado '${ck.status}' y no puede endosarse.`
        );
      }
      const sumDoc = ErpDecimal.from(String(ck.check_sum_doc), dec);
      const sumLc = ErpDecimal.from(String(ck.check_sum_lc), dec);
      checksSumDoc = checksSumDoc.add(sumDoc);
      endorsedChecks.push({
        checkKey: Number(ck.check_key),
        bpId: ck.bp_id !== null ? Number(ck.bp_id) : null,
        checkSumDoc: sumDoc,
        checkSumLc: sumLc,
        glHoldingAcctCode: String(ck.gl_holding_acct_code ?? '1.1.01.050'),
      });
    }

    let ccSumDoc = ErpDecimal.zero(dec);
    for (const cc of input.creditCards ?? []) {
      ccSumDoc = ccSumDoc.add(ErpDecimal.from(cc.voucherSumDoc, dec));
    }

    let boeSumDoc = ErpDecimal.zero(dec);
    for (const b of input.boeLines ?? []) {
      boeSumDoc = boeSumDoc.add(ErpDecimal.from(b.amountDoc, dec));
    }

    const totalMeansDoc = cashSumDoc
      .add(transferSumDoc)
      .add(checksSumDoc)
      .add(ccSumDoc)
      .add(boeSumDoc);
    const totalMeansLc =
      cur === settings.localCurrency
        ? totalMeansDoc
        : convertWithCompanyMode(totalMeansDoc, payRate, settings.exchangeRateDisplayMode, dec);

    // Pre-process invoice settlement & WHT & cash discounts & FX realized diff
    let cashDiscountTotalDoc = ErpDecimal.zero(dec);
    let cashDiscountTotalLc = ErpDecimal.zero(dec);
    let whtTotalDoc = ErpDecimal.from(input.whtTotalDoc ?? 0, dec);
    let whtTotalLc =
      cur === settings.localCurrency
        ? whtTotalDoc
        : convertWithCompanyMode(whtTotalDoc, payRate, settings.exchangeRateDisplayMode, dec);
    let fxDiffNetLc = ErpDecimal.zero(dec); // positive = gain, negative = loss
    let appliedGrossDoc = ErpDecimal.zero(dec);

    const invSettlements: Array<{
      invObjType: number;
      invDocEntry: number;
      installmentId: number;
      sumAppliedDoc: ErpDecimal;
      sumAppliedLc: ErpDecimal;
      invReconciledLc: ErpDecimal;
      discountDoc: ErpDecimal;
      discountLc: ErpDecimal;
      whtDoc: ErpDecimal;
      whtLc: ErpDecimal;
      fxDiffLc: ErpDecimal;
      invJeTransId: number | null;
      whtGlAcctCode: string;
      whtCodeApplied: string;
      whtTaxType: 'IVA' | 'IRE' | 'INR';
      whtBaseAmountLc: ErpDecimal;
      whtRatePct: string;
      invoiceRef: string | null;
    }> = [];

    for (const invLine of input.invoices ?? []) {
      const appDoc = ErpDecimal.from(invLine.sumAppliedDoc, dec);
      appliedGrossDoc = appliedGrossDoc.add(appDoc);

      let discDoc = ErpDecimal.from(invLine.cashDiscountAmtDoc ?? 0, dec);
      if (discDoc.isZero() && invLine.cashDiscountPct !== undefined && Number(invLine.cashDiscountPct) > 0) {
        discDoc = appDoc
          .mul(ErpDecimal.from(invLine.cashDiscountPct, 4), dec, 'HALF_UP')
          .div(ErpDecimal.from(100, 4), dec, 'HALF_UP');
      }
      const discLc =
        cur === settings.localCurrency
          ? discDoc
          : convertWithCompanyMode(discDoc, payRate, settings.exchangeRateDisplayMode, dec);
      cashDiscountTotalDoc = cashDiscountTotalDoc.add(discDoc);
      cashDiscountTotalLc = cashDiscountTotalLc.add(discLc);

      // Lookup source document for exchange rate, JE, WHT
      let invRate = payRate;
      let invJeTransId: number | null = null;
      let whtDoc = ErpDecimal.from(invLine.whtAppliedDoc ?? 0, dec);
      let whtGlAcct = '2.1.06.001';
      let whtCodeApplied = 'RET-IVA-30';
      let whtTaxType: 'IVA' | 'IRE' | 'INR' = 'IVA';
      let whtBaseAmountLc = appDoc;
      let whtRatePct = '30.00';
      let invRefStr: string | null = null;

      if (invLine.invObjType === 13 && (await tableExistsInTx(client, 'sls_invoices'))) {
        const invRes = await client.query(
          `SELECT * FROM sls_invoices WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
          [ctx.companyId, invLine.invDocEntry]
        );
        if (invRes.rows.length) {
          const r = invRes.rows[0];
          invRate = ErpDecimal.from(String(r.exchange_rate ?? 1), 8);
          invJeTransId = r.journal_entry_id !== null ? Number(r.journal_entry_id) : null;
        }
      } else if (invLine.invObjType === 203 && (await tableExistsInTx(client, 'sls_down_payments'))) {
        const dpRes = await client.query(
          `SELECT * FROM sls_down_payments WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
          [ctx.companyId, invLine.invDocEntry]
        );
        if (dpRes.rows.length) {
          const r = dpRes.rows[0];
          invRate = ErpDecimal.from(String(r.exchange_rate ?? 1), 8);
          invJeTransId = r.journal_entry_id !== null ? Number(r.journal_entry_id) : null;
        }
      } else if (invLine.invObjType === 18 && (await tableExistsInTx(client, 'pur_invoices'))) {
        const purRes = await client.query(
          `SELECT * FROM pur_invoices WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
          [ctx.companyId, invLine.invDocEntry]
        );
        if (purRes.rows.length) {
          const r = purRes.rows[0];
          invRate = ErpDecimal.from(String(r.exchange_rate ?? 1), 8);
          invJeTransId = r.journal_entry_id !== null ? Number(r.journal_entry_id) : null;
          invRefStr = r.bp_ref_num ? String(r.bp_ref_num) : String(r.doc_num ?? '');

          if (input.applyPaymentWht && whtDoc.isZero() && input.bpId) {
            const whtCfgRes = await client.query(
              `SELECT w.wht_code_id, w.code, w.base_type, w.rate_pct, w.threshold_amount_lc, w.gl_account_code,
                      COALESCE(bw.exemption_pct, 0) AS exemption_pct
               FROM bp_withholding_taxes bw
               JOIN pur_wht_codes w ON w.company_id = bw.company_id AND w.wht_code_id = bw.wht_code_id
               WHERE bw.company_id = $1 AND bw.bp_id = $2 AND w.category = 'PAYMENT' AND w.is_active = TRUE
               LIMIT 1`,
              [ctx.companyId, input.bpId]
            );
            if (whtCfgRes.rows.length) {
              const w = whtCfgRes.rows[0];
              whtGlAcct = String(w.gl_account_code ?? '2.1.06.001');
              whtCodeApplied = String(w.code ?? 'RET-IVA-30');
              whtTaxType = whtCodeApplied.includes('INR')
                ? 'INR'
                : whtCodeApplied.includes('IRE')
                  ? 'IRE'
                  : 'IVA';
              whtRatePct = String(w.rate_pct ?? '30');
              const totalDoc = ErpDecimal.from(String(r.total_lc), dec);
              const vatDoc = ErpDecimal.from(String(r.vat_lc ?? 0), dec);
              const subDoc = ErpDecimal.from(String(r.subtotal_lc ?? r.total_lc), dec);
              const prop = totalDoc.gt(ErpDecimal.zero(dec))
                ? appDoc.div(totalDoc, 6, 'HALF_UP')
                : ErpDecimal.from(1, 6);
              const baseAmt =
                String(w.base_type) === 'VAT'
                  ? vatDoc.mul(prop, dec, 'HALF_UP')
                  : subDoc.mul(prop, dec, 'HALF_UP');
              whtBaseAmountLc = baseAmt;
              const effRate = ErpDecimal.from(String(w.rate_pct), 4)
                .mul(ErpDecimal.from(100, 4).sub(ErpDecimal.from(String(w.exemption_pct), 4)), 4, 'HALF_UP')
                .div(ErpDecimal.from(100, 4), 4, 'HALF_UP');
              const thresh = ErpDecimal.from(String(w.threshold_amount_lc ?? 0), dec);
              if (appDoc.gte(thresh)) {
                whtDoc = baseAmt
                  .mul(effRate, dec, 'HALF_UP')
                  .div(ErpDecimal.from(100, 4), dec, 'HALF_UP');
              }
            }
          }
        }
      }

      const whtLc =
        cur === settings.localCurrency
          ? whtDoc
          : convertWithCompanyMode(whtDoc, payRate, settings.exchangeRateDisplayMode, dec);
      if (whtDoc.gt(ErpDecimal.zero(dec))) {
        whtTotalDoc = whtTotalDoc.add(whtDoc);
        whtTotalLc = whtTotalLc.add(whtLc);
      }

      const sumAppliedAtPayRateLc =
        cur === settings.localCurrency
          ? appDoc
          : convertWithCompanyMode(appDoc, payRate, settings.exchangeRateDisplayMode, dec);
      const sumAppliedAtInvRateLc =
        cur === settings.localCurrency
          ? appDoc
          : convertWithCompanyMode(appDoc, invRate, settings.exchangeRateDisplayMode, dec);

      // For customer receipt: higher payRate vs invRate => Gain (>0); for vendor payment: higher payRate vs invRate => Loss (<0)
      const signedFxDiffLc =
        direction === 'INCOMING'
          ? sumAppliedAtPayRateLc.sub(sumAppliedAtInvRateLc)
          : sumAppliedAtInvRateLc.sub(sumAppliedAtPayRateLc);
      fxDiffNetLc = fxDiffNetLc.add(signedFxDiffLc);

      invSettlements.push({
        invObjType: invLine.invObjType,
        invDocEntry: invLine.invDocEntry,
        installmentId: invLine.installmentId ?? 1,
        sumAppliedDoc: appDoc,
        sumAppliedLc: sumAppliedAtPayRateLc,
        invReconciledLc: sumAppliedAtInvRateLc,
        discountDoc: discDoc,
        discountLc: discLc,
        whtDoc,
        whtLc,
        fxDiffLc: signedFxDiffLc,
        invJeTransId,
        whtGlAcctCode: whtGlAcct,
        whtCodeApplied,
        whtTaxType,
        whtBaseAmountLc,
        whtRatePct,
        invoiceRef: invRefStr,
      });
    }

    const totalDoc = totalMeansDoc;
    const totalLc = totalMeansLc;

    // On account sum
    let acctLinesDoc = ErpDecimal.zero(dec);
    for (const al of input.accountLines ?? []) {
      acctLinesDoc = acctLinesDoc.add(ErpDecimal.from(al.grossSumDoc, dec));
    }
    const netExpectedDoc =
      targetType === 'ACCOUNT'
        ? acctLinesDoc
        : appliedGrossDoc.sub(cashDiscountTotalDoc).sub(whtTotalDoc);
    const onAccountDoc =
      targetType === 'ACCOUNT'
        ? ErpDecimal.zero(dec)
        : totalDoc.gt(netExpectedDoc)
          ? totalDoc.sub(netExpectedDoc)
          : ErpDecimal.zero(dec);

    const docNum = await this.nextDocNumInTx(client, ctx.companyId, 'bnk_payments', 'obj_type', objType);
    const docNumFormatted = `${direction === 'INCOMING' ? 'RC' : 'PE'}-${String(docNum).padStart(6, '0')}`;

    const hdrRes = await client.query(
      `INSERT INTO bnk_payments (
         company_id, obj_type, direction, series_id, doc_num, doc_num_formatted, doc_status,
         payment_target_type, bp_id, bp_code, bp_name, control_account_id, control_account_code,
         posting_date, due_date, tax_date, currency_code, exchange_rate,
         cash_account_code, cash_sum_doc, transfer_account_code, transfer_date, transfer_ref, transfer_sum_doc,
         checks_sum_doc, credit_cards_sum_doc, boe_sum_doc,
         cash_discount_total_doc, cash_discount_total_lc, wht_total_doc, wht_total_lc,
         on_account_sum_doc, doc_total_doc, doc_total_lc, branch_id, cfw_id, payment_wizard_run_id,
         remarks, created_by, updated_by
       ) VALUES (
         $1, $2, $3, $4, $5, $6, 'POSTED',
         $7, $8, $9, $10, $11, $12,
         $13::DATE, $14::DATE, $13::DATE, $15::erp_currency, $16,
         $17, $18, $19, $13::DATE, $20, $21,
         $22, $23, $24,
         $25, $26, $27, $28,
         $29, $30, $31, $32, $33, $34,
         $35, $36, $36
       ) RETURNING *`,
      [
        ctx.companyId,
        objType,
        direction,
        objType,
        docNum,
        docNumFormatted,
        targetType,
        input.bpId ?? null,
        bpCode,
        bpName,
        controlAccountId,
        targetType === 'ACCOUNT' ? null : controlAccountCode,
        input.postingDate,
        input.dueDate ?? input.postingDate,
        cur,
        payRate.toFixed(8),
        input.cashAccountCode ?? (cashSumDoc.gt(ErpDecimal.zero(dec)) ? '1.1.01.001' : null),
        cashSumDoc.toFixed(4),
        input.transferAccountCode ?? (transferSumDoc.gt(ErpDecimal.zero(dec)) ? '1.1.01.001' : null),
        input.transferRef ?? null,
        transferSumDoc.toFixed(4),
        checksSumDoc.toFixed(4),
        ccSumDoc.toFixed(4),
        boeSumDoc.toFixed(4),
        cashDiscountTotalDoc.toFixed(4),
        cashDiscountTotalLc.toFixed(4),
        whtTotalDoc.toFixed(4),
        whtTotalLc.toFixed(4),
        onAccountDoc.toFixed(4),
        totalDoc.toFixed(4),
        totalLc.toFixed(4),
        input.branchId ?? ctx.branchId ?? null,
        input.cfwId ?? null,
        input.wizardRunId ?? null,
        input.remarks ?? null,
        ctx.userId,
      ]
    );
    const pmtDocEntry = Number(hdrRes.rows[0].doc_entry);

    // Insert invoice & account sub-lines
    for (let i = 0; i < invSettlements.length; i++) {
      const s = invSettlements[i];
      await client.query(
        `INSERT INTO bnk_payment_invoices (
           payment_doc_entry, line_num, company_id, inv_obj_type, inv_doc_entry, inv_installment_id,
           inv_je_trans_id, cash_discount_amt_doc, cash_discount_amt_lc,
           wht_applied_doc, wht_applied_lc, sum_applied_doc, sum_applied_lc, fx_diff_realized_lc
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          pmtDocEntry,
          i + 1,
          ctx.companyId,
          s.invObjType,
          s.invDocEntry,
          s.installmentId,
          s.invJeTransId,
          s.discountDoc.toFixed(4),
          s.discountLc.toFixed(4),
          s.whtDoc.toFixed(4),
          s.whtLc.toFixed(4),
          s.sumAppliedDoc.toFixed(4),
          s.sumAppliedLc.toFixed(4),
          s.fxDiffLc.toFixed(4),
        ]
      );
    }

    for (let i = 0; i < (input.accountLines ?? []).length; i++) {
      const al = input.accountLines![i];
      const acctId = await this.resolveAccountIdInTx(client, ctx.companyId, al.accountCode);
      await client.query(
        `INSERT INTO bnk_payment_accounts (
           payment_doc_entry, line_num, company_id, account_id, account_code, description,
           net_sum_doc, gross_sum_doc, dim1_code, project_code
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, $9)`,
        [
          pmtDocEntry,
          i + 1,
          ctx.companyId,
          acctId,
          al.accountCode,
          al.description ?? null,
          ErpDecimal.from(al.grossSumDoc, dec).toFixed(4),
          al.dim1Code ?? null,
          al.projectCode ?? null,
        ]
      );
    }

    // Build Journal Entry lines dynamically from exact LC amounts
    const jeLines: Array<{
      accountCode: string;
      bpId?: number | null;
      debitLC?: string;
      creditLC?: string;
      lineMemo?: string;
    }> = [];
    const toLc = (d: ErpDecimal) =>
      cur === settings.localCurrency ? d : convertWithCompanyMode(d, payRate, settings.exchangeRateDisplayMode, dec);

    const receivedChecksOut: BnkReceivedCheckDto[] = [];
    const issuedChecksOut: BnkIssuedCheckDto[] = [];
    const vouchersOut: Array<Record<string, unknown>> = [];

    if (direction === 'INCOMING') {
      if (cashSumDoc.gt(ErpDecimal.zero(dec))) {
        const cashAcct = input.cashAccountCode ?? '1.1.01.001';
        jeLines.push({
          accountCode: cashAcct,
          debitLC: toLc(cashSumDoc).toFixed(dec),
          lineMemo: `Efectivo Pago #${docNum}`,
        });
      }
      if (transferSumDoc.gt(ErpDecimal.zero(dec))) {
        const trfAcct = input.transferAccountCode ?? '1.1.01.001';
        jeLines.push({
          accountCode: trfAcct,
          debitLC: toLc(transferSumDoc).toFixed(dec),
          lineMemo: `Transferencia Pago #${docNum}`,
        });
      }
      let uncollectedAddedLc = ErpDecimal.zero(dec);
      for (let i = 0; i < (input.checks ?? []).length; i++) {
        const ch = input.checks![i];
        const checkIssueDate = (ch.issueDate ?? input.postingDate).slice(0, 10);
        const checkLegal = validateParaguayCheckDates(
          checkIssueDate,
          ch.dueDate,
          input.postingDate
        );
        if (!checkLegal.valid) {
          throw new Mod08ApiError(
            422,
            'BNK_CHECK_LEGAL_DATE_INVALID',
            checkLegal.error ?? 'Plazos legales de cheque inválidos (Ley N.° 805/96).'
          );
        }
        const cDoc = ErpDecimal.from(ch.checkSumDoc, dec);
        const cLc = toLc(cDoc);
        const holdCode = ch.glHoldingAcctCode ?? '1.1.01.050';
        const holdId = await this.resolveAccountIdInTx(client, ctx.companyId, holdCode);
        const rcRes = await client.query(
          `INSERT INTO bnk_received_checks (
             company_id, payment_doc_entry, payment_line_num, bp_id, check_number,
             bank_country_code, bank_code, issue_date, due_date, presentation_deadline, is_postdated,
             currency_code, check_sum_doc, check_sum_lc, gl_holding_account_id, gl_holding_acct_code, is_endorsable
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::DATE, $9::DATE, $10::DATE, $11, $12, $13, $14, $15, $16, $17)
           RETURNING *`,
          [
            ctx.companyId,
            pmtDocEntry,
            i + 1,
            input.bpId ?? null,
            ch.checkNumber.trim(),
            (ch.bankCountryCode ?? 'PY').toUpperCase(),
            ch.bankCode.trim(),
            checkIssueDate,
            ch.dueDate.slice(0, 10),
            checkLegal.presentationDeadline,
            checkLegal.isPostdated,
            cur,
            cDoc.toFixed(4),
            cLc.toFixed(4),
            holdId,
            holdCode,
            ch.isEndorsable ?? true,
          ]
        );
        receivedChecksOut.push(this.mapReceivedCheck(rcRes.rows[0]));
        uncollectedAddedLc = uncollectedAddedLc.add(cLc);
        jeLines.push({
          accountCode: holdCode,
          debitLC: cLc.toFixed(dec),
          lineMemo: `Cheque Recibido #${ch.checkNumber}`,
        });
      }
      if (input.bpId && uncollectedAddedLc.gt(ErpDecimal.zero(dec))) {
        await client.query(
          `UPDATE bp_master
           SET uncollected_checks_lc = uncollected_checks_lc + $3::NUMERIC
           WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, input.bpId, uncollectedAddedLc.toFixed(4)]
        );
      }
      for (let i = 0; i < (input.creditCards ?? []).length; i++) {
        const cc = input.creditCards![i];
        const cardRes = await client.query(
          `SELECT * FROM bnk_credit_cards WHERE company_id = $1 AND credit_card_id = $2`,
          [ctx.companyId, cc.creditCardId]
        );
        if (!cardRes.rows.length) {
          throw new Mod08ApiError(404, 'BNK_CREDIT_CARD_NOT_FOUND', `Tarjeta #${cc.creditCardId} no encontrada.`);
        }
        const card = cardRes.rows[0];
        const vDoc = ErpDecimal.from(cc.voucherSumDoc, dec);
        const vLc = toLc(vDoc);
        const last4 = cc.cardLast4 ?? (cc.cardNumber ? cc.cardNumber.slice(-4) : '0000');
        const tokenRef = cc.cardTokenRef ?? `tok_${crypto.randomBytes(6).toString('hex')}`;
        const vcRes = await client.query(
          `INSERT INTO bnk_credit_card_vouchers (
             company_id, payment_doc_entry, payment_line_num, credit_card_id, cc_pmt_method_id,
             card_last4, card_token_ref, voucher_number, auth_code, first_payment_date,
             num_payments, currency_code, voucher_sum_doc, voucher_sum_lc,
             gl_clearing_account_id, gl_clearing_acct_code
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::DATE, $11, $12, $13, $14, $15, $16)
           RETURNING *`,
          [
            ctx.companyId,
            pmtDocEntry,
            i + 1,
            cc.creditCardId,
            cc.ccPmtMethodId ?? null,
            last4.slice(-4),
            tokenRef,
            cc.voucherNumber.trim(),
            cc.authCode ?? null,
            cc.firstPaymentDate ?? input.postingDate,
            cc.numPayments ?? 1,
            cur,
            vDoc.toFixed(4),
            vLc.toFixed(4),
            Number(card.gl_clearing_account_id),
            String(card.gl_clearing_acct_code),
          ]
        );
        vouchersOut.push(vcRes.rows[0]);
        jeLines.push({
          accountCode: String(card.gl_clearing_acct_code),
          debitLC: vLc.toFixed(dec),
          lineMemo: `Voucher ${cc.voucherNumber} (*${last4})`,
        });
      }
      if (cashDiscountTotalLc.gt(ErpDecimal.zero(dec))) {
        jeLines.push({
          accountCode: '6.1.05.002',
          debitLC: cashDiscountTotalLc.toFixed(dec),
          lineMemo: `Descuento Pronto Pago Recibido #${docNum}`,
        });
      }
      if (boeSumDoc.gt(ErpDecimal.zero(dec)) && input.bpId) {
        for (const bl of input.boeLines ?? []) {
          const bDoc = ErpDecimal.from(bl.amountDoc, dec);
          const bLc = toLc(bDoc);
          const nextBoeRes = await client.query(
            `SELECT COALESCE(MAX(boe_num), 0)::BIGINT + 1 AS next_num FROM bnk_bills_of_exchange WHERE company_id = $1`,
            [ctx.companyId]
          );
          await client.query(
            `INSERT INTO bnk_bills_of_exchange (
               company_id, boe_num, direction, payment_doc_entry, bp_id, house_bank_id,
               due_date, currency_code, amount_doc, amount_lc, status
             ) VALUES ($1, $2, 'INCOMING', $3, $4, $5, $6::DATE, $7, $8, $9, 'GENERATED')`,
            [
              ctx.companyId,
              Number(nextBoeRes.rows[0].next_num),
              pmtDocEntry,
              input.bpId,
              bl.houseBankId ?? null,
              bl.dueDate,
              cur,
              bDoc.toFixed(4),
              bLc.toFixed(4),
            ]
          );
        }
        jeLines.push({
          accountCode: '1.1.03.001',
          bpId: input.bpId,
          debitLC: toLc(boeSumDoc).toFixed(dec),
          lineMemo: `Efectos por Cobrar Pago #${docNum}`,
        });
      }

      // Credit side for incoming payment
      if (targetType === 'ACCOUNT') {
        for (const al of input.accountLines ?? []) {
          jeLines.push({
            accountCode: al.accountCode,
            creditLC: toLc(ErpDecimal.from(al.grossSumDoc, dec)).toFixed(dec),
            lineMemo: al.description ?? `Ingreso Directo #${docNum}`,
          });
        }
      } else {
        let totalCreditInvHistLc = ErpDecimal.zero(dec);
        for (const s of invSettlements) {
          totalCreditInvHistLc = totalCreditInvHistLc.add(s.invReconciledLc);
        }
        const totalCreditBpLc =
          invSettlements.length > 0
            ? totalCreditInvHistLc.add(toLc(onAccountDoc))
            : totalLc.add(cashDiscountTotalLc);
        jeLines.push({
          accountCode: controlAccountCode,
          bpId: input.bpId,
          creditLC: totalCreditBpLc.toFixed(dec),
          lineMemo: `Cobro Cliente ${bpCode ?? ''}`,
        });
      }

      // Realized FX difference balancing line
      if (fxDiffNetLc.gt(ErpDecimal.zero(dec))) {
        jeLines.push({
          accountCode: settings.exchangeGainAcctCode,
          creditLC: fxDiffNetLc.toFixed(dec),
          lineMemo: `Dif. Cambio Ganancia Realizada Pago #${docNum}`,
        });
      } else if (fxDiffNetLc.lt(ErpDecimal.zero(dec))) {
        jeLines.push({
          accountCode: settings.exchangeLossAcctCode,
          debitLC: fxDiffNetLc.abs().toFixed(dec),
          lineMemo: `Dif. Cambio Pérdida Realizada Pago #${docNum}`,
        });
      }
    } else {
      // OUTGOING (ObjType 46)
      if (targetType === 'ACCOUNT') {
        for (const al of input.accountLines ?? []) {
          jeLines.push({
            accountCode: al.accountCode,
            debitLC: toLc(ErpDecimal.from(al.grossSumDoc, dec)).toFixed(dec),
            lineMemo: al.description ?? `Egreso Directo #${docNum}`,
          });
        }
      } else {
        let totalDebitInvHistLc = ErpDecimal.zero(dec);
        for (const s of invSettlements) {
          totalDebitInvHistLc = totalDebitInvHistLc.add(s.invReconciledLc);
        }
        const totalDebitBpLc =
          invSettlements.length > 0
            ? totalDebitInvHistLc.add(toLc(onAccountDoc))
            : totalLc.add(whtTotalLc).add(cashDiscountTotalLc);
        jeLines.push({
          accountCode: controlAccountCode,
          bpId: input.bpId,
          debitLC: totalDebitBpLc.toFixed(dec),
          lineMemo: `Pago Proveedor ${bpCode ?? ''}`,
        });
      }

      if (cashSumDoc.gt(ErpDecimal.zero(dec))) {
        jeLines.push({
          accountCode: input.cashAccountCode ?? '1.1.01.001',
          creditLC: toLc(cashSumDoc).toFixed(dec),
          lineMemo: `Efectivo Egreso #${docNum}`,
        });
      }
      if (transferSumDoc.gt(ErpDecimal.zero(dec))) {
        jeLines.push({
          accountCode: input.transferAccountCode ?? '1.1.01.001',
          creditLC: toLc(transferSumDoc).toFixed(dec),
          lineMemo: `Transferencia Egreso #${docNum}`,
        });
      }

      // Issued Checks with FOR UPDATE house bank check numbering
      for (const ic of input.issuedChecks ?? []) {
        const hbRes = await client.query(
          `SELECT * FROM bnk_house_bank_accounts WHERE company_id = $1 AND house_bank_id = $2 FOR UPDATE`,
          [ctx.companyId, ic.houseBankId]
        );
        if (!hbRes.rows.length) {
          throw new Mod08ApiError(404, 'BNK_HOUSE_BANK_NOT_FOUND', `Cuenta propia #${ic.houseBankId} no encontrada.`);
        }
        const hb = hbRes.rows[0];
        if (Boolean(hb.is_check_num_locked)) {
          throw new Mod08ApiError(409, 'BNK_CHECK_NUMBER_EXHAUSTED', 'La chequera de la cuenta bancaria está bloqueada.');
        }
        const assignedNum = ic.checkNumber ? Number(ic.checkNumber) : Number(hb.next_check_num);
        if (hb.max_check_num !== null && assignedNum > Number(hb.max_check_num)) {
          throw new Mod08ApiError(409, 'BNK_CHECK_NUMBER_EXHAUSTED', 'Talonario de cheques agotado.');
        }
        const dupRes = await client.query(
          `SELECT 1 FROM bnk_issued_checks WHERE company_id = $1 AND house_bank_id = $2 AND check_number = $3`,
          [ctx.companyId, ic.houseBankId, assignedNum]
        );
        if (dupRes.rows.length) {
          throw new Mod08ApiError(409, 'BNK_DUPLICATE_CHECK_NUMBER', `El cheque #${assignedNum} ya fue emitido en esta cuenta.`);
        }
        if (!ic.checkNumber) {
          await client.query(
            `UPDATE bnk_house_bank_accounts SET next_check_num = next_check_num + 1, updated_at = NOW()
             WHERE company_id = $1 AND house_bank_id = $2`,
            [ctx.companyId, ic.houseBankId]
          );
        }

        const chkIssueDate = (ic.checkDate ?? input.postingDate).slice(0, 10);
        const issuedLegal = validateParaguayCheckDates(
          chkIssueDate,
          ic.dueDate,
          input.postingDate
        );
        if (!issuedLegal.valid) {
          throw new Mod08ApiError(
            422,
            'BNK_CHECK_LEGAL_DATE_INVALID',
            issuedLegal.error ?? 'Plazos legales de cheque propio inválidos (Ley N.° 805/96).'
          );
        }
        const chkDoc = ErpDecimal.from(ic.checkSumDoc, dec);
        const chkLc = toLc(chkDoc);
        const offsetAcct =
          ic.glOffsetAcctCode ??
          (ic.postToInterim === false
            ? String(hb.gl_account_code)
            : String(hb.gl_interim_account_code ?? '2.1.01.050'));
        const chkIns = await client.query(
          `INSERT INTO bnk_issued_checks (
             company_id, payment_doc_entry, house_bank_id, check_number, is_manual_check_num,
             bp_id, payee_name, check_date, due_date, presentation_deadline, is_postdated,
             currency_code, check_sum_doc, check_sum_lc, gl_offset_acct_code, status, created_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::DATE, $9::DATE, $10::DATE, $11, $12, $13, $14, $15, 'ISSUED', $16)
           RETURNING *`,
          [
            ctx.companyId,
            pmtDocEntry,
            ic.houseBankId,
            assignedNum,
            Boolean(ic.checkNumber),
            input.bpId ?? null,
            ic.payeeName ?? bpName ?? 'Beneficiario Varios',
            chkIssueDate,
            ic.dueDate.slice(0, 10),
            issuedLegal.presentationDeadline,
            issuedLegal.isPostdated,
            cur,
            chkDoc.toFixed(4),
            chkLc.toFixed(4),
            offsetAcct,
            ctx.userId,
          ]
        );
        issuedChecksOut.push(this.mapIssuedCheck(chkIns.rows[0]));
        jeLines.push({
          accountCode: offsetAcct,
          creditLC: chkLc.toFixed(dec),
          lineMemo: `Cheque Emitido #${assignedNum}`,
        });
      }

      // Endorsed Received Checks
      for (const ek of endorsedChecks) {
        await client.query(
          `UPDATE bnk_received_checks
           SET status = 'ENDORSED', endorsed_to_pmt_entry = $3, version = version + 1
           WHERE company_id = $1 AND check_key = $2`,
          [ctx.companyId, ek.checkKey, pmtDocEntry]
        );
        if (ek.bpId !== null) {
          await client.query(
            `UPDATE bp_master
             SET uncollected_checks_lc = GREATEST(0, uncollected_checks_lc - $3::NUMERIC)
             WHERE company_id = $1 AND bp_id = $2`,
            [ctx.companyId, ek.bpId, ek.checkSumLc.toFixed(4)]
          );
        }
        jeLines.push({
          accountCode: ek.glHoldingAcctCode,
          creditLC: ek.checkSumLc.toFixed(dec),
          lineMemo: `Endoso Cheque #${ek.checkKey} en Pago #${docNum}`,
        });
      }

      if (boeSumDoc.gt(ErpDecimal.zero(dec)) && input.bpId) {
        for (const bl of input.boeLines ?? []) {
          const bDoc = ErpDecimal.from(bl.amountDoc, dec);
          const bLc = toLc(bDoc);
          const nextBoeRes = await client.query(
            `SELECT COALESCE(MAX(boe_num), 0)::BIGINT + 1 AS next_num FROM bnk_bills_of_exchange WHERE company_id = $1`,
            [ctx.companyId]
          );
          await client.query(
            `INSERT INTO bnk_bills_of_exchange (
               company_id, boe_num, direction, payment_doc_entry, bp_id, house_bank_id,
               due_date, currency_code, amount_doc, amount_lc, status
             ) VALUES ($1, $2, 'OUTGOING', $3, $4, $5, $6::DATE, $7, $8, $9, 'GENERATED')`,
            [
              ctx.companyId,
              Number(nextBoeRes.rows[0].next_num),
              pmtDocEntry,
              input.bpId,
              bl.houseBankId ?? null,
              bl.dueDate,
              cur,
              bDoc.toFixed(4),
              bLc.toFixed(4),
            ]
          );
        }
        jeLines.push({
          accountCode: '2.1.03.001',
          bpId: input.bpId,
          creditLC: toLc(boeSumDoc).toFixed(dec),
          lineMemo: `Efectos por Pagar #${docNum}`,
        });
      }

      if (whtTotalLc.gt(ErpDecimal.zero(dec))) {
        jeLines.push({
          accountCode: invSettlements[0]?.whtGlAcctCode ?? '2.1.06.001',
          creditLC: whtTotalLc.toFixed(dec),
          lineMemo: `Retención en Pago #${docNum}`,
        });
      }
      if (cashDiscountTotalLc.gt(ErpDecimal.zero(dec))) {
        jeLines.push({
          accountCode: '4.2.01.001',
          creditLC: cashDiscountTotalLc.toFixed(dec),
          lineMemo: `Descuento Obtenido #${docNum}`,
        });
      }
      if (fxDiffNetLc.gt(ErpDecimal.zero(dec))) {
        jeLines.push({
          accountCode: settings.exchangeGainAcctCode,
          creditLC: fxDiffNetLc.toFixed(dec),
          lineMemo: `Dif. Cambio Ganancia Realizada Pago #${docNum}`,
        });
      } else if (fxDiffNetLc.lt(ErpDecimal.zero(dec))) {
        jeLines.push({
          accountCode: settings.exchangeLossAcctCode,
          debitLC: fxDiffNetLc.abs().toFixed(dec),
          lineMemo: `Dif. Cambio Pérdida Realizada Pago #${docNum}`,
        });
      }
    }

    const postedJe = await this.postBalancedJeInTx(
      client,
      ctx,
      {
        transType: objType,
        postingDate: input.postingDate,
        dueDate: input.dueDate ?? input.postingDate,
        taxDate: input.postingDate,
        branchId: input.branchId ?? ctx.branchId ?? null,
        memo: `${direction === 'INCOMING' ? 'Cobro Recibido' : 'Pago Efectuado'} ${docNumFormatted}`,
        lines: jeLines,
      },
      { bypassBudgetCheck: true, sourceObjType: objType, sourceDocEntry: pmtDocEntry }
    );

    if (input.bpId) {
      await client.query(
        `UPDATE bp_master SET account_balance_lc = balance_lc WHERE company_id = $1 AND bp_id = $2`,
        [ctx.companyId, input.bpId]
      );
    }

    // Settle linked invoices & record WHT lines + create internal reconciliation if AR/AP invoices present
    let internalReconNum: number | null = null;
    if (invSettlements.length > 0 && input.bpId) {
      let totalSettledInvLc = ErpDecimal.zero(dec);
      for (const s of invSettlements) {
        totalSettledInvLc = totalSettledInvLc.add(s.invReconciledLc);
        if (s.invObjType === 13 && (await tableExistsInTx(client, 'sls_invoices'))) {
          await client.query(
            `UPDATE sls_invoices
             SET paid_to_date_doc = LEAST(doc_total_doc, paid_to_date_doc + $3::NUMERIC),
                 paid_to_date_lc = LEAST(doc_total_lc, paid_to_date_lc + $4::NUMERIC),
                 open_amount_lc = GREATEST(0, open_amount_lc - $4::NUMERIC),
                 doc_status = CASE WHEN open_amount_lc - $4::NUMERIC <= 0.005 THEN 'CLOSED' ELSE 'OPEN' END,
                 updated_at = NOW()
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, s.invDocEntry, s.sumAppliedDoc.toFixed(4), s.invReconciledLc.toFixed(4)]
          );
          if (await tableExistsInTx(client, 'sls_document_installments')) {
            await client.query(
              `UPDATE sls_document_installments
               SET paid_doc = LEAST(total_doc, paid_doc + $4::NUMERIC),
                   paid_lc = LEAST(total_lc, paid_lc + $5::NUMERIC),
                   status = CASE WHEN total_lc - (paid_lc + $5::NUMERIC) <= 0.005 THEN 'CLOSED' ELSE 'OPEN' END
               WHERE company_id = $1 AND obj_type = 13 AND doc_entry = $2 AND installment_id = $3`,
              [ctx.companyId, s.invDocEntry, s.installmentId, s.sumAppliedDoc.toFixed(4), s.invReconciledLc.toFixed(4)]
            );
          }
        } else if (s.invObjType === 203 && (await tableExistsInTx(client, 'sls_down_payments'))) {
          await client.query(
            `UPDATE sls_down_payments
             SET paid_to_date_doc = LEAST(doc_total_doc, paid_to_date_doc + $3::NUMERIC),
                 paid_to_date_lc = LEAST(doc_total_lc, paid_to_date_lc + $4::NUMERIC),
                 open_draw_amount_doc = LEAST(doc_total_doc, open_draw_amount_doc + $3::NUMERIC)
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, s.invDocEntry, s.sumAppliedDoc.toFixed(4), s.invReconciledLc.toFixed(4)]
          );
        } else if (s.invObjType === 18 && (await tableExistsInTx(client, 'pur_invoices'))) {
          await client.query(
            `UPDATE pur_invoices
             SET paid_to_date_lc = LEAST(total_lc, paid_to_date_lc + $3::NUMERIC),
                 doc_status = CASE WHEN total_lc - (paid_to_date_lc + $3::NUMERIC) <= 0.005 THEN 'CLOSED' ELSE 'OPEN' END,
                 updated_at = NOW()
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, s.invDocEntry, s.invReconciledLc.toFixed(4)]
          );
          if (s.whtLc.gt(ErpDecimal.zero(dec)) && (await tableExistsInTx(client, 'pur_document_wht_lines'))) {
            await client.query(
              `INSERT INTO pur_document_wht_lines (
                 company_id, obj_type, doc_entry, wht_code, category, base_type,
                 taxable_amount_lc, rate_pct, wht_amount_lc, gl_account_code
               ) VALUES ($1, 46, $2, $3, 'PAYMENT', 'VAT', $4, $5, $6, $7)`,
              [
                ctx.companyId,
                pmtDocEntry,
                s.whtCodeApplied,
                s.whtBaseAmountLc.toFixed(4),
                s.whtRatePct,
                s.whtLc.toFixed(4),
                s.whtGlAcctCode,
              ]
            );
          }
          if (
            s.whtLc.gt(ErpDecimal.zero(dec)) &&
            input.bpId &&
            (await tableExistsInTx(client, 'fin_py_wht_certificates'))
          ) {
            const bpMetaRes = await client.query(
              `SELECT bp_name, tax_id FROM bp_master WHERE company_id = $1 AND bp_id = $2 LIMIT 1`,
              [ctx.companyId, input.bpId]
            );
            const bpName = String(bpMetaRes.rows[0]?.bp_name ?? 'Proveedor');
            const bpTaxId = String(bpMetaRes.rows[0]?.tax_id ?? '80000001-3');
            const certNo = `RET-PAG-${pmtDocEntry}-${s.invDocEntry}`;
            await client.query(
              `INSERT INTO fin_py_wht_certificates (
                 company_id, direction, certificate_number, issue_date,
                 bp_id, bp_tax_id, bp_name, tax_type, wht_code, invoice_ref,
                 base_amount_lc, rate_pct, retained_amount_lc, currency_code, exchange_rate,
                 source_obj_type, source_doc_entry, payment_obj_type, payment_doc_entry,
                 journal_entry_id, status, remarks, created_by
               ) VALUES (
                 $1, 'EMITIDA', $2, $3::DATE,
                 $4, $5, $6, $7, $8, $9,
                 $10, $11, $12, $13::erp_currency, $14,
                 18, $15, 46, $16,
                 $17, 'POSTED', 'Retención automática desde Pago Efectuado Mod 08', $18
               ) ON CONFLICT (company_id, direction, certificate_number) DO NOTHING`,
              [
                ctx.companyId,
                certNo,
                input.postingDate,
                input.bpId,
                bpTaxId,
                bpName,
                s.whtTaxType,
                s.whtCodeApplied,
                s.invoiceRef,
                s.whtBaseAmountLc.toFixed(0),
                s.whtRatePct,
                s.whtLc.toFixed(0),
                settings.localCurrency,
                String(payRate.toFixed(6)),
                s.invDocEntry,
                pmtDocEntry,
                postedJe.transId,
                ctx.userId,
              ]
            );
          }
        }
      }

      // Create internal reconciliation record between Payment JE and Invoice JEs
      const reconRes = await client.query(
        `INSERT INTO fin_internal_reconciliations (
           company_id, recon_type, entity_type, bp_id, recon_date, currency_code, total_reconciled_lc, created_by
         ) VALUES ($1, 'PAYMENT', 'BP', $2, $3::DATE, $4::erp_currency, $5, $6)
         RETURNING recon_num`,
        [ctx.companyId, input.bpId, input.postingDate, settings.localCurrency, totalSettledInvLc.toFixed(4), ctx.userId]
      );
      internalReconNum = Number(reconRes.rows[0].recon_num);

      let lineSeq = 1;
      const pmtJeLineRes = await client.query(
        `SELECT line_id, short_name, debit_lc, credit_lc FROM fin_journal_entry_lines
         WHERE company_id = $1 AND trans_id = $2 AND bp_id = $3 LIMIT 1`,
        [ctx.companyId, postedJe.transId, input.bpId]
      );
      if (pmtJeLineRes.rows.length) {
        const pl = pmtJeLineRes.rows[0];
        const pmtIsCredit = Number(pl.credit_lc) > 0;
        await client.query(
          `INSERT INTO fin_internal_reconciliation_lines (
             recon_num, line_seq, company_id, trans_id, trans_line_id, short_name, is_credit, recon_sum_lc
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [internalReconNum, lineSeq++, ctx.companyId, postedJe.transId, Number(pl.line_id), String(pl.short_name), pmtIsCredit, totalSettledInvLc.toFixed(4)]
        );
        await client.query(
          `UPDATE fin_journal_entry_lines
           SET bal_due_debit_lc = CASE WHEN $4 = FALSE THEN GREATEST(0, bal_due_debit_lc - $5::NUMERIC) ELSE bal_due_debit_lc END,
               bal_due_credit_lc = CASE WHEN $4 = TRUE THEN GREATEST(0, bal_due_credit_lc - $5::NUMERIC) ELSE bal_due_credit_lc END
           WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
          [ctx.companyId, postedJe.transId, Number(pl.line_id), pmtIsCredit, totalSettledInvLc.toFixed(4)]
        );
      }

      for (const s of invSettlements) {
        if (!s.invJeTransId) continue;
        const invJeLineRes = await client.query(
          `SELECT line_id, short_name, debit_lc, credit_lc FROM fin_journal_entry_lines
           WHERE company_id = $1 AND trans_id = $2 AND bp_id = $3 LIMIT 1`,
          [ctx.companyId, s.invJeTransId, input.bpId]
        );
        if (invJeLineRes.rows.length) {
          const il = invJeLineRes.rows[0];
          const invIsCredit = Number(il.credit_lc) > 0;
          await client.query(
            `INSERT INTO fin_internal_reconciliation_lines (
               recon_num, line_seq, company_id, trans_id, trans_line_id, short_name, is_credit, recon_sum_lc
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [internalReconNum, lineSeq++, ctx.companyId, s.invJeTransId, Number(il.line_id), String(il.short_name), invIsCredit, s.invReconciledLc.toFixed(4)]
          );
          await client.query(
            `UPDATE fin_journal_entry_lines
             SET bal_due_debit_lc = CASE WHEN $4 = FALSE THEN GREATEST(0, bal_due_debit_lc - $5::NUMERIC) ELSE bal_due_debit_lc END,
                 bal_due_credit_lc = CASE WHEN $4 = TRUE THEN GREATEST(0, bal_due_credit_lc - $5::NUMERIC) ELSE bal_due_credit_lc END
             WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
            [ctx.companyId, s.invJeTransId, Number(il.line_id), invIsCredit, s.invReconciledLc.toFixed(4)]
          );
        }
      }
    }

    const updatedHdr = await client.query(
      `UPDATE bnk_payments
       SET journal_entry_id = $3, internal_recon_num = $4
       WHERE company_id = $1 AND doc_entry = $2
       RETURNING *`,
      [ctx.companyId, pmtDocEntry, postedJe.transId, internalReconNum]
    );

    return {
      ...this.mapPayment(updatedHdr.rows[0]),
      receivedChecks: receivedChecksOut,
      issuedChecks: issuedChecksOut,
      vouchers: vouchersOut,
    };
  }

  async cancelPayment(
    ctx: Mod02Context,
    docEntry: number,
    cancelDate?: string
  ): Promise<{ payment: BnkPaymentDto; reversalJournalEntryId: number }> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const pmtRes = await client.query(
        `SELECT * FROM bnk_payments WHERE company_id = $1 AND doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      if (!pmtRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_NOT_FOUND', `Pago #${docEntry} no encontrado.`);
      }
      const pmt = pmtRes.rows[0];
      if (String(pmt.doc_status) === 'CANCELLED') {
        throw new Mod08ApiError(409, 'BNK_ALREADY_CANCELLED', `El pago #${pmt.doc_num} ya está cancelado.`);
      }

      // Check received checks status -> block if DEPOSITED / CASHED / ENDORSED
      const rcRes = await client.query(
        `SELECT * FROM bnk_received_checks WHERE company_id = $1 AND payment_doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      for (const ck of rcRes.rows) {
        if (['DEPOSITED', 'DEPOSITED_POSTDATED', 'CASHED', 'ENDORSED'].includes(String(ck.status))) {
          throw new Mod08ApiError(
            409,
            'BNK_CANNOT_CANCEL_DEPOSITED_CHECK',
            `No se puede cancelar el pago #${pmt.doc_num}: el cheque #${ck.check_number} tiene estado '${ck.status}'.`
          );
        }
      }

      // Check vouchers -> block if DEPOSITED
      const vcRes = await client.query(
        `SELECT * FROM bnk_credit_card_vouchers WHERE company_id = $1 AND payment_doc_entry = $2 FOR UPDATE`,
        [ctx.companyId, docEntry]
      );
      for (const vc of vcRes.rows) {
        if (String(vc.status) === 'DEPOSITED') {
          throw new Mod08ApiError(
            409,
            'BNK_CANNOT_CANCEL_DEPOSITED_CHECK',
            `No se puede cancelar el pago #${pmt.doc_num}: el voucher ${vc.voucher_number} ya fue depositado.`
          );
        }
      }

      // Check down payments drawn guard
      const invRes = await client.query(
        `SELECT * FROM bnk_payment_invoices WHERE company_id = $1 AND payment_doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      for (const iv of invRes.rows) {
        if (Number(iv.inv_obj_type) === 203 && (await tableExistsInTx(client, 'sls_down_payments'))) {
          const dpRes = await client.query(
            `SELECT drawn_total_lc FROM sls_down_payments WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(iv.inv_doc_entry)]
          );
          if (dpRes.rows.length && Number(dpRes.rows[0].drawn_total_lc) > 0) {
            throw new Mod08ApiError(
              409,
              'BNK_DOWN_PAYMENT_ALREADY_DRAWN',
              'No se puede cancelar el cobro de un anticipo ya aplicado a una factura final.'
            );
          }
        }
      }

      const revDate = cancelDate ?? isoDate(pmt.posting_date);
      await assertPeriodOpenInTx(client, ctx.companyId, revDate, ctx.userId);

      // Reverse Journal Entry cleanly
      let revJeId = 0;
      if (pmt.journal_entry_id) {
        const origJeLines = await client.query(
          `SELECT * FROM fin_journal_entry_lines WHERE company_id = $1 AND trans_id = $2 ORDER BY line_id`,
          [ctx.companyId, Number(pmt.journal_entry_id)]
        );
        const revLines: Array<{
          accountCode: string;
          bpId?: number | null;
          debitLC?: string;
          creditLC?: string;
          lineMemo?: string;
        }> = [];
        for (const l of origJeLines.rows) {
          const acctRes = await client.query(
            `SELECT account_code FROM fin_chart_of_accounts WHERE company_id = $1 AND account_id = $2`,
            [ctx.companyId, Number(l.account_id)]
          );
          const acctCode = String(acctRes.rows[0].account_code);
          const origDeb = Number(l.debit_lc);
          const origCred = Number(l.credit_lc);
          revLines.push({
            accountCode: acctCode,
            bpId: l.bp_id !== null ? Number(l.bp_id) : null,
            ...(origCred > 0 ? { debitLC: String(l.credit_lc) } : { creditLC: String(l.debit_lc) }),
            lineMemo: `Anulación Pago #${pmt.doc_num}`,
          });
        }
        const revJe = await this.postBalancedJeInTx(
          client,
          ctx,
          {
            transType: Number(pmt.obj_type),
            postingDate: revDate,
            dueDate: revDate,
            taxDate: revDate,
            memo: `Reversión Pago ${pmt.doc_num_formatted}`,
            lines: revLines,
          },
          {
            bypassBudgetCheck: true,
            stornoToTransId: Number(pmt.journal_entry_id),
            sourceObjType: Number(pmt.obj_type),
            sourceDocEntry: docEntry,
          }
        );
        revJeId = revJe.transId;
      }

      // Break internal recon & restore bal_due
      if (pmt.internal_recon_num) {
        const reconNum = Number(pmt.internal_recon_num);
        const rlRes = await client.query(
          `SELECT * FROM fin_internal_reconciliation_lines WHERE company_id = $1 AND recon_num = $2`,
          [ctx.companyId, reconNum]
        );
        for (const rl of rlRes.rows) {
          await client.query(
            `UPDATE fin_journal_entry_lines
             SET bal_due_debit_lc = CASE WHEN $4 = FALSE THEN bal_due_debit_lc + $5::NUMERIC ELSE bal_due_debit_lc END,
                 bal_due_credit_lc = CASE WHEN $4 = TRUE THEN bal_due_credit_lc + $5::NUMERIC ELSE bal_due_credit_lc END
             WHERE company_id = $1 AND trans_id = $2 AND line_id = $3`,
            [ctx.companyId, Number(rl.trans_id), Number(rl.trans_line_id), Boolean(rl.is_credit), String(rl.recon_sum_lc)]
          );
        }
        await client.query(
          `UPDATE fin_internal_reconciliations SET is_cancelled = TRUE WHERE company_id = $1 AND recon_num = $2`,
          [ctx.companyId, reconNum]
        );
      }

      // Restore invoice open amounts
      for (const iv of invRes.rows) {
        const netRevLc = ErpDecimal.from(String(iv.sum_applied_lc), 4).sub(
          ErpDecimal.from(String(iv.fx_diff_realized_lc ?? 0), 4)
        );
        if (Number(iv.inv_obj_type) === 13 && (await tableExistsInTx(client, 'sls_invoices'))) {
          await client.query(
            `UPDATE sls_invoices
             SET paid_to_date_doc = GREATEST(0, paid_to_date_doc - $3::NUMERIC),
                 paid_to_date_lc = GREATEST(0, paid_to_date_lc - $4::NUMERIC),
                 open_amount_lc = LEAST(doc_total_lc, open_amount_lc + $4::NUMERIC),
                 doc_status = 'OPEN',
                 updated_at = NOW()
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(iv.inv_doc_entry), String(iv.sum_applied_doc), netRevLc.toFixed(4)]
          );
        } else if (Number(iv.inv_obj_type) === 18 && (await tableExistsInTx(client, 'pur_invoices'))) {
          await client.query(
            `UPDATE pur_invoices
             SET paid_to_date_lc = GREATEST(0, paid_to_date_lc - $3::NUMERIC),
                 doc_status = 'OPEN',
                 updated_at = NOW()
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(iv.inv_doc_entry), String(iv.sum_applied_lc)]
          );
        }
      }

      // Cancel checks & decrement uncollected_checks_lc
      let revUncollected = ErpDecimal.zero(4);
      for (const ck of rcRes.rows) {
        revUncollected = revUncollected.add(ErpDecimal.from(String(ck.check_sum_lc), 4));
      }
      await client.query(
        `UPDATE bnk_received_checks SET status = 'CANCELLED' WHERE company_id = $1 AND payment_doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      await client.query(
        `UPDATE bnk_issued_checks SET status = 'CANCELLED' WHERE company_id = $1 AND payment_doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      await client.query(
        `UPDATE bnk_credit_card_vouchers SET status = 'CANCELLED' WHERE company_id = $1 AND payment_doc_entry = $2`,
        [ctx.companyId, docEntry]
      );
      if (pmt.bp_id && revUncollected.gt(ErpDecimal.zero(4))) {
        await client.query(
          `UPDATE bp_master
           SET uncollected_checks_lc = GREATEST(0, uncollected_checks_lc - $3::NUMERIC),
               account_balance_lc = balance_lc
           WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, Number(pmt.bp_id), revUncollected.toFixed(4)]
        );
      } else if (pmt.bp_id) {
        await client.query(
          `UPDATE bp_master SET account_balance_lc = balance_lc WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, Number(pmt.bp_id)]
        );
      }

      const upd = await client.query(
        `UPDATE bnk_payments
         SET doc_status = 'CANCELLED', cancel_status = 'CANCELLED_BY_DOC', updated_at = NOW()
         WHERE company_id = $1 AND doc_entry = $2
         RETURNING *`,
        [ctx.companyId, docEntry]
      );

      return { payment: this.mapPayment(upd.rows[0]), reversalJournalEntryId: revJeId };
    });
  }

  // --------------------------------------------------------------------------
  // Deposits (ObjType 25): Checks, Credit Card Vouchers, Cash
  // --------------------------------------------------------------------------
  async createDeposit(
    ctx: Mod02Context,
    input: {
      depositType: 'CASH' | 'CHECKS' | 'POSTDATED_CHECKS' | 'CREDIT_VOUCHERS' | 'BOE';
      postingDate: string;
      houseBankId: number;
      checkKeys?: number[];
      voucherIds?: number[];
      sourceCashAcctCode?: string | null;
      cashAmountDoc?: number | string;
      commissionPct?: number | string;
      commissionTaxRatePct?: number | string;
      bankRefNum?: string | null;
      remarks?: string | null;
    }
  ): Promise<BnkDepositDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      await assertPeriodOpenInTx(client, ctx.companyId, input.postingDate, ctx.userId);
      const dec = settings.decimalsAmounts;

      const hbRes = await client.query(
        `SELECT * FROM bnk_house_bank_accounts WHERE company_id = $1 AND house_bank_id = $2`,
        [ctx.companyId, input.houseBankId]
      );
      if (!hbRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_HOUSE_BANK_NOT_FOUND', `Cuenta propia #${input.houseBankId} no encontrada.`);
      }
      const hb = hbRes.rows[0];
      const cur = String(hb.currency_code).trim().toUpperCase();
      const rate = await lookupExchangeRateInTx(client, ctx.companyId, cur, input.postingDate, settings.localCurrency);
      const toLc = (d: ErpDecimal) =>
        cur === settings.localCurrency ? d : convertWithCompanyMode(d, rate, settings.exchangeRateDisplayMode, dec);

      let grossDoc = ErpDecimal.zero(dec);
      let commDoc = ErpDecimal.zero(dec);
      let commTaxDoc = ErpDecimal.zero(dec);
      let commAcctCode: string | null = null;
      const jeLines: Array<{ accountCode: string; debitLC?: string; creditLC?: string; lineMemo?: string }> = [];

      const lockedCheckIds: number[] = [];
      const lockedVoucherIds: number[] = [];
      const bpCheckAdjust = new Map<number, ErpDecimal>();

      if (input.depositType === 'CHECKS' || input.depositType === 'POSTDATED_CHECKS') {
        if (!input.checkKeys?.length) {
          throw new Mod08ApiError(422, 'BNK_NO_CHECKS_SELECTED', 'Debe seleccionar al menos un cheque en cartera.');
        }
        const byHoldingAcct = new Map<string, ErpDecimal>();
        for (const ckId of input.checkKeys) {
          const r = await client.query(
            `SELECT * FROM bnk_received_checks WHERE company_id = $1 AND check_key = $2 FOR UPDATE`,
            [ctx.companyId, ckId]
          );
          if (!r.rows.length) {
            throw new Mod08ApiError(404, 'BNK_CHECK_NOT_FOUND', `Cheque #${ckId} no encontrado.`);
          }
          const ck = r.rows[0];
          if (String(ck.status) !== 'IN_HAND') {
            throw new Mod08ApiError(409, 'BNK_CHECK_NOT_IN_HAND', `Cheque #${ck.check_number} ya fue '${ck.status}'.`);
          }
          const dueIso = isoDate(ck.due_date);
          if (input.depositType === 'CHECKS' && dueIso > input.postingDate) {
            throw new Mod08ApiError(
              422,
              'BNK_CHECK_NOT_MATURED',
              `El cheque #${ck.check_number} vence el ${dueIso} (diferido). Seleccioná Depósito de Cheques Diferidos.`
            );
          }
          const cDoc = ErpDecimal.from(String(ck.check_sum_doc), dec);
          const cLc = ErpDecimal.from(String(ck.check_sum_lc), dec);
          grossDoc = grossDoc.add(cDoc);
          const hold = String(ck.gl_holding_acct_code ?? '1.1.01.050');
          byHoldingAcct.set(hold, (byHoldingAcct.get(hold) ?? ErpDecimal.zero(dec)).add(cLc));
          if (ck.bp_id !== null) {
            const bid = Number(ck.bp_id);
            bpCheckAdjust.set(bid, (bpCheckAdjust.get(bid) ?? ErpDecimal.zero(dec)).add(cLc));
          }
          lockedCheckIds.push(ckId);
        }
        const netLc = toLc(grossDoc);
        let targetDebitAcct = String(hb.gl_account_code);
        if (input.depositType === 'POSTDATED_CHECKS') {
          await this.ensureDeferredCheckCustodyAcctInTx(client, ctx.companyId, ctx.userId);
          targetDebitAcct = '1.1.01.006';
        }
        jeLines.push({
          accountCode: targetDebitAcct,
          debitLC: netLc.toFixed(dec),
          lineMemo:
            input.depositType === 'POSTDATED_CHECKS'
              ? `Custodia Cheques Diferidos hacia ${hb.account_name}`
              : `Depósito Cheques en ${hb.account_name}`,
        });
        for (const [acct, amtLc] of Array.from(byHoldingAcct.entries())) {
          jeLines.push({
            accountCode: acct,
            creditLC: amtLc.toFixed(dec),
            lineMemo: 'Descargo Cheques en Cartera',
          });
        }
      } else if (input.depositType === 'CREDIT_VOUCHERS') {
        if (!input.voucherIds?.length) {
          throw new Mod08ApiError(422, 'BNK_NO_VOUCHERS_SELECTED', 'Debe seleccionar al menos un voucher de tarjeta.');
        }
        const byClearing = new Map<string, ErpDecimal>();
        let effCommPct = input.commissionPct !== undefined ? ErpDecimal.from(input.commissionPct, 4) : null;
        for (const vid of input.voucherIds) {
          const r = await client.query(
            `SELECT v.*, c.commission_acct_code, c.default_commission_pct
             FROM bnk_credit_card_vouchers v
             JOIN bnk_credit_cards c ON c.credit_card_id = v.credit_card_id
             WHERE v.company_id = $1 AND v.voucher_id = $2 FOR UPDATE`,
            [ctx.companyId, vid]
          );
          if (!r.rows.length) {
            throw new Mod08ApiError(404, 'BNK_VOUCHER_NOT_FOUND', `Voucher #${vid} no encontrado.`);
          }
          const vc = r.rows[0];
          if (String(vc.status) !== 'OPEN') {
            throw new Mod08ApiError(409, 'BNK_VOUCHER_NOT_OPEN', `Voucher ${vc.voucher_number} ya está '${vc.status}'.`);
          }
          const vDoc = ErpDecimal.from(String(vc.voucher_sum_doc), dec);
          const vLc = ErpDecimal.from(String(vc.voucher_sum_lc), dec);
          grossDoc = grossDoc.add(vDoc);
          const clr = String(vc.gl_clearing_acct_code ?? '1.1.01.060');
          byClearing.set(clr, (byClearing.get(clr) ?? ErpDecimal.zero(dec)).add(vLc));
          commAcctCode = String(vc.commission_acct_code ?? '6.1.05.001');
          if (!effCommPct) {
            effCommPct = ErpDecimal.from(String(vc.default_commission_pct ?? 3.5), 4);
          }
          lockedVoucherIds.push(vid);
        }
        const commPct = effCommPct ?? ErpDecimal.from(3.5, 4);
        const taxRatePct = ErpDecimal.from(input.commissionTaxRatePct ?? 10, 4);
        commDoc = grossDoc.mul(commPct, dec, 'HALF_UP').div(ErpDecimal.from(100, 4), dec, 'HALF_UP');
        commTaxDoc = commDoc.mul(taxRatePct, dec, 'HALF_UP').div(ErpDecimal.from(100, 4), dec, 'HALF_UP');
        const netDoc = grossDoc.sub(commDoc).sub(commTaxDoc);

        jeLines.push({
          accountCode: String(hb.gl_account_code),
          debitLC: toLc(netDoc).toFixed(dec),
          lineMemo: `Liquidación Vouchers Tarjeta ${hb.account_name}`,
        });
        if (commDoc.gt(ErpDecimal.zero(dec))) {
          jeLines.push({
            accountCode: commAcctCode ?? '6.1.05.001',
            debitLC: toLc(commDoc).toFixed(dec),
            lineMemo: 'Comisión Procesadora Tarjeta',
          });
        }
        if (commTaxDoc.gt(ErpDecimal.zero(dec))) {
          jeLines.push({
            accountCode: '1.1.05.001',
            debitLC: toLc(commTaxDoc).toFixed(dec),
            lineMemo: 'IVA Crédito Comisión Tarjeta',
          });
        }
        for (const [acct, amtLc] of Array.from(byClearing.entries())) {
          jeLines.push({
            accountCode: acct,
            creditLC: amtLc.toFixed(dec),
            lineMemo: 'Cierre Cuenta Puente Tarjetas',
          });
        }
      } else {
        // CASH
        const cashAmt = ErpDecimal.from(input.cashAmountDoc ?? 0, dec);
        if (!cashAmt.gt(ErpDecimal.zero(dec))) {
          throw new Mod08ApiError(422, 'BNK_INVALID_AMOUNT', 'El monto de depósito en efectivo debe ser positivo.');
        }
        grossDoc = cashAmt;
        const srcAcct = input.sourceCashAcctCode ?? '1.1.01.001';
        jeLines.push({
          accountCode: String(hb.gl_account_code),
          debitLC: toLc(cashAmt).toFixed(dec),
          lineMemo: 'Depósito Efectivo en Banco',
        });
        jeLines.push({
          accountCode: srcAcct,
          creditLC: toLc(cashAmt).toFixed(dec),
          lineMemo: 'Salida Caja por Depósito',
        });
      }

      const netDepDoc = grossDoc.sub(commDoc).sub(commTaxDoc);
      const netDepLc = toLc(netDepDoc);
      const docNum = await this.nextDocNumInTx(client, ctx.companyId, 'bnk_deposits');

      const je = await this.postBalancedJeInTx(
        client,
        ctx,
        {
          transType: 25,
          postingDate: input.postingDate,
          dueDate: input.postingDate,
          taxDate: input.postingDate,
          memo: `Depósito #${docNum} (${input.depositType})`,
          lines: jeLines,
        },
        { bypassBudgetCheck: true, sourceObjType: 25 }
      );

      const depRes = await client.query(
        `INSERT INTO bnk_deposits (
           company_id, series_id, doc_num, deposit_type, posting_date, currency_code, exchange_rate,
           house_bank_id, bank_gl_account_id, bank_gl_acct_code, source_cash_acct_code,
           commission_acct_code, commission_amount_doc, commission_tax_doc,
           gross_total_doc, net_deposited_doc, net_deposited_lc, bank_ref_num,
           journal_entry_id, remarks, created_by
         ) VALUES (
           $1, 25, $2, $3, $4::DATE, $5, $6,
           $7, $8, $9, $10,
           $11, $12, $13,
           $14, $15, $16, $17,
           $18, $19, $20
         ) RETURNING *`,
        [
          ctx.companyId,
          docNum,
          input.depositType,
          input.postingDate,
          cur,
          rate.toFixed(8),
          input.houseBankId,
          Number(hb.gl_account_id),
          String(hb.gl_account_code),
          input.sourceCashAcctCode ?? null,
          commAcctCode,
          commDoc.toFixed(4),
          commTaxDoc.toFixed(4),
          grossDoc.toFixed(4),
          netDepDoc.toFixed(4),
          netDepLc.toFixed(4),
          input.bankRefNum ?? null,
          je.transId,
          input.remarks ?? null,
          ctx.userId,
        ]
      );
      const depEntry = Number(depRes.rows[0].doc_entry);

      if (lockedCheckIds.length) {
        const nextCheckStatus = input.depositType === 'POSTDATED_CHECKS' ? 'DEPOSITED_POSTDATED' : 'DEPOSITED';
        await client.query(
          `UPDATE bnk_received_checks
           SET status = $3, deposit_doc_entry = $4, version = version + 1
           WHERE company_id = $1 AND check_key = ANY($2::BIGINT[])`,
          [ctx.companyId, lockedCheckIds, nextCheckStatus, depEntry]
        );
        if (input.depositType === 'CHECKS') {
          for (const [bid, amtLc] of Array.from(bpCheckAdjust.entries())) {
            await client.query(
              `UPDATE bp_master
               SET uncollected_checks_lc = GREATEST(0, uncollected_checks_lc - $3::NUMERIC)
               WHERE company_id = $1 AND bp_id = $2`,
              [ctx.companyId, bid, amtLc.toFixed(4)]
            );
          }
        }
      }

      if (lockedVoucherIds.length) {
        await client.query(
          `UPDATE bnk_credit_card_vouchers
           SET status = 'DEPOSITED', deposit_doc_entry = $3
           WHERE company_id = $1 AND voucher_id = ANY($2::BIGINT[])`,
          [ctx.companyId, lockedVoucherIds, depEntry]
        );
      }

      const d = depRes.rows[0];
      return {
        docEntry: depEntry,
        docNum: Number(d.doc_num),
        depositType: String(d.deposit_type) as BnkDepositDto['depositType'],
        postingDate: isoDate(d.posting_date),
        currencyCode: String(d.currency_code).trim(),
        houseBankId: Number(d.house_bank_id),
        grossTotalDoc: String(d.gross_total_doc),
        commissionAmountDoc: String(d.commission_amount_doc),
        commissionTaxDoc: String(d.commission_tax_doc),
        netDepositedDoc: String(d.net_deposited_doc),
        netDepositedLc: String(d.net_deposited_lc),
        journalEntryId: Number(d.journal_entry_id),
        status: String(d.status) as BnkDepositDto['status'],
      };
    });
  }

  private async ensureDeferredCheckCustodyAcctInTx(
    client: PoolClient,
    companyId: number,
    userId: number
  ): Promise<string> {
    const existing = await client.query(
      `SELECT 1 FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.01.006' LIMIT 1`,
      [companyId]
    );
    if (existing.rows.length > 0) return '1.1.01.006';

    const pAssetsRes = await client.query(
      `SELECT account_id FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.0.00.000' LIMIT 1`,
      [companyId]
    );
    const parentId = pAssetsRes.rows[0]?.account_id ? Number(pAssetsRes.rows[0].account_id) : null;
    await client.query(
      `INSERT INTO fin_chart_of_accounts (
         company_id, account_code, format_code, name, drawer_code, account_type,
         parent_account_id, level_num, is_postable, currency_code,
         is_control_account, is_cash_account, is_cash_flow_relevant, is_tax_account,
         created_by, updated_by
       ) VALUES (
         $1, '1.1.01.006', '1.1.01.006', 'Cheques Diferidos en Custodia Bancaria', 'ASSETS', 'OTHER',
         $2, 2, TRUE, 'ALL',
         FALSE, FALSE, TRUE, FALSE,
         $3, $3
       )
       ON CONFLICT (company_id, account_code) DO NOTHING`,
      [companyId, parentId, userId]
    );
    return '1.1.01.006';
  }

  async clearPostdatedCheck(
    ctx: Mod02Context,
    checkKey: number,
    input: { postingDate: string }
  ): Promise<{ check: BnkReceivedCheckDto; clearJournalEntryId: number }> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ckRes = await client.query(
        `SELECT * FROM bnk_received_checks WHERE company_id = $1 AND check_key = $2 FOR UPDATE`,
        [ctx.companyId, checkKey]
      );
      if (!ckRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_CHECK_NOT_FOUND', `Cheque recibido #${checkKey} no encontrado.`);
      }
      const ck = ckRes.rows[0];
      if (String(ck.status) !== 'DEPOSITED_POSTDATED') {
        throw new Mod08ApiError(
          409,
          'BNK_INVALID_CHECK_STATE',
          `Solo cheques en estado 'DEPOSITED_POSTDATED' pueden acreditarse (estado actual '${ck.status}').`
        );
      }
      const dueIso = isoDate(ck.due_date);
      if (dueIso > input.postingDate) {
        throw new Mod08ApiError(
          422,
          'BNK_CHECK_NOT_MATURED',
          `El cheque diferido #${ck.check_number} recién vence el ${dueIso}.`
        );
      }
      await assertPeriodOpenInTx(client, ctx.companyId, input.postingDate, ctx.userId);

      let bankAcct = '1.1.01.001';
      if (ck.deposit_doc_entry) {
        const depRes = await client.query(
          `SELECT bank_gl_acct_code FROM bnk_deposits WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
          [ctx.companyId, Number(ck.deposit_doc_entry)]
        );
        if (depRes.rows[0]?.bank_gl_acct_code) {
          bankAcct = String(depRes.rows[0].bank_gl_acct_code);
        }
      }

      const custodyRes = await client.query(
        `SELECT 1 FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.01.006' LIMIT 1`,
        [ctx.companyId]
      );
      const creditAcct = custodyRes.rows.length > 0 ? '1.1.01.006' : String(ck.gl_holding_acct_code ?? '1.1.01.050');
      const amtLc = ErpDecimal.from(String(ck.check_sum_lc), 2);
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const ckCur = String(ck.currency_code ?? settings.localCurrency);
      const isFcCheck = ckCur !== settings.localCurrency;
      const amtFcStr = ErpDecimal.from(String(ck.check_sum_doc ?? ck.check_sum_lc), 2).toFixed(2);

      const je = await this.postBalancedJeInTx(
        client,
        ctx,
        {
          transType: 25,
          postingDate: input.postingDate,
          dueDate: input.postingDate,
          taxDate: input.postingDate,
          memo: `Acreditación Cheque Diferido #${ck.check_number}`,
          lines: [
            {
              accountCode: bankAcct,
              debitLC: amtLc.toFixed(2),
              ...(isFcCheck ? { fcCurrency: ckCur, debitFC: amtFcStr, creditFC: '0' } : {}),
              lineMemo: `Acreditación bancaria cheque diferido #${ck.check_number}`,
            },
            {
              accountCode: creditAcct,
              creditLC: amtLc.toFixed(2),
              ...(isFcCheck ? { fcCurrency: ckCur, debitFC: '0', creditFC: amtFcStr } : {}),
              lineMemo: `Descargo custodia diferida #${ck.check_number}`,
            },
          ],
        },
        { bypassBudgetCheck: true, sourceObjType: 25 }
      );

      if (ck.bp_id !== null) {
        await client.query(
          `UPDATE bp_master
           SET uncollected_checks_lc = GREATEST(0, uncollected_checks_lc - $3::NUMERIC)
           WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, Number(ck.bp_id), amtLc.toFixed(4)]
        );
      }

      const upd = await client.query(
        `UPDATE bnk_received_checks
         SET status = 'CASHED', version = version + 1
         WHERE company_id = $1 AND check_key = $2
         RETURNING *`,
        [ctx.companyId, checkKey]
      );

      return { check: this.mapReceivedCheck(upd.rows[0]), clearJournalEntryId: je.transId };
    });
  }

  // --------------------------------------------------------------------------
  // Checks Register & Lifecycle (Bounce Received Check, Void/Reissue Issued Check)
  // --------------------------------------------------------------------------
  async bounceReceivedCheck(
    ctx: Mod02Context,
    checkKey: number,
    input: { postingDate: string; reason?: string }
  ): Promise<{ check: BnkReceivedCheckDto; bounceJournalEntryId: number }> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ckRes = await client.query(
        `SELECT * FROM bnk_received_checks WHERE company_id = $1 AND check_key = $2 FOR UPDATE`,
        [ctx.companyId, checkKey]
      );
      if (!ckRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_CHECK_NOT_FOUND', `Cheque recibido #${checkKey} no encontrado.`);
      }
      const ck = ckRes.rows[0];
      if (!['IN_HAND', 'DEPOSITED', 'DEPOSITED_POSTDATED', 'ENDORSED'].includes(String(ck.status))) {
        throw new Mod08ApiError(409, 'BNK_INVALID_CHECK_STATE', `No se puede rechazar cheque en estado '${ck.status}'.`);
      }
      await assertPeriodOpenInTx(client, ctx.companyId, input.postingDate, ctx.userId);

      // Determine credit account: custody (1.1.01.006) if postdated deposit, bank if DEPOSITED, vendor recourse if ENDORSED, else holding
      let creditAcct = String(ck.gl_holding_acct_code ?? '1.1.01.050');
      let creditBpId: number | null = null;
      if ((String(ck.status) === 'DEPOSITED' || String(ck.status) === 'DEPOSITED_POSTDATED') && ck.deposit_doc_entry) {
        const depRes = await client.query(
          `SELECT deposit_type, bank_gl_acct_code FROM bnk_deposits WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, Number(ck.deposit_doc_entry)]
        );
        if (depRes.rows.length) {
          if (String(depRes.rows[0].deposit_type) === 'POSTDATED_CHECKS') {
            const custodyChk = await client.query(
              `SELECT 1 FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = '1.1.01.006' LIMIT 1`,
              [ctx.companyId]
            );
            creditAcct = custodyChk.rows.length > 0 ? '1.1.01.006' : String(depRes.rows[0].bank_gl_acct_code);
          } else {
            creditAcct = String(depRes.rows[0].bank_gl_acct_code);
          }
        }
      } else if (String(ck.status) === 'ENDORSED' && ck.endorsed_to_pmt_entry) {
        const pmtRes = await client.query(
          `SELECT bp_id FROM bnk_payments WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
          [ctx.companyId, Number(ck.endorsed_to_pmt_entry)]
        );
        if (pmtRes.rows[0]?.bp_id) {
          creditBpId = Number(pmtRes.rows[0].bp_id);
          const vBp = await client.query(
            `SELECT control_account_code FROM bp_master WHERE company_id = $1 AND bp_id = $2 LIMIT 1`,
            [ctx.companyId, creditBpId]
          );
          creditAcct = vBp.rows[0]?.control_account_code
            ? String(vBp.rows[0].control_account_code)
            : '2.1.01.001';
        }
      }

      let bpControlAcct = '1.1.02.001';
      if (ck.bp_id) {
        const bpRes = await client.query(
          `SELECT control_account_code FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, Number(ck.bp_id)]
        );
        if (bpRes.rows.length && bpRes.rows[0].control_account_code) {
          bpControlAcct = String(bpRes.rows[0].control_account_code);
        }
      }

      const amtLc = ErpDecimal.from(String(ck.check_sum_lc), 2);
      const je = await this.postBalancedJeInTx(
        client,
        ctx,
        {
          transType: 24,
          postingDate: input.postingDate,
          dueDate: input.postingDate,
          taxDate: input.postingDate,
          memo: `Rechazo Cheque Recibido #${ck.check_number}${input.reason ? `: ${input.reason}` : ''}`,
          lines: [
            {
              accountCode: bpControlAcct,
              bpId: ck.bp_id !== null ? Number(ck.bp_id) : null,
              debitLC: amtLc.toFixed(2),
              lineMemo: `Cheque Rechazado #${ck.check_number}`,
            },
            {
              accountCode: creditAcct,
              bpId: creditBpId,
              creditLC: amtLc.toFixed(2),
              lineMemo: `Baja / Recurso Cheque Rechazado #${ck.check_number}`,
            },
          ],
        },
        { bypassBudgetCheck: true, sourceObjType: 24 }
      );

      if (ck.bp_id !== null) {
        if (String(ck.status) === 'IN_HAND' || String(ck.status) === 'DEPOSITED_POSTDATED') {
          await client.query(
            `UPDATE bp_master
             SET uncollected_checks_lc = GREATEST(0, uncollected_checks_lc - $3::NUMERIC),
                 account_balance_lc = balance_lc
             WHERE company_id = $1 AND bp_id = $2`,
            [ctx.companyId, Number(ck.bp_id), amtLc.toFixed(4)]
          );
        } else {
          await client.query(
            `UPDATE bp_master SET account_balance_lc = balance_lc WHERE company_id = $1 AND bp_id = $2`,
            [ctx.companyId, Number(ck.bp_id)]
          );
        }
      }

      if (creditBpId !== null) {
        await client.query(
          `UPDATE bp_master SET account_balance_lc = balance_lc WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, creditBpId]
        );
      }

      const upd = await client.query(
        `UPDATE bnk_received_checks
         SET status = 'BOUNCED', bounced_journal_entry = $3, version = version + 1
         WHERE company_id = $1 AND check_key = $2
         RETURNING *`,
        [ctx.companyId, checkKey, je.transId]
      );

      return { check: this.mapReceivedCheck(upd.rows[0]), bounceJournalEntryId: je.transId };
    });
  }

  async voidOrReissueIssuedCheck(
    ctx: Mod02Context,
    checkKey: number,
    input: { action: 'VOID' | 'REISSUE' | 'PRINT'; postingDate?: string; voidReason?: string }
  ): Promise<{ oldCheck: BnkIssuedCheckDto; newCheck?: BnkIssuedCheckDto }> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const ckRes = await client.query(
        `SELECT * FROM bnk_issued_checks WHERE company_id = $1 AND check_key = $2 FOR UPDATE`,
        [ctx.companyId, checkKey]
      );
      if (!ckRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_CHECK_NOT_FOUND', `Cheque emitido #${checkKey} no encontrado.`);
      }
      const ck = ckRes.rows[0];

      if (input.action === 'PRINT') {
        const prRes = await client.query(
          `UPDATE bnk_issued_checks
           SET status = 'PRINTED', is_printed = TRUE, printed_at = NOW(), version = version + 1
           WHERE company_id = $1 AND check_key = $2
           RETURNING *`,
          [ctx.companyId, checkKey]
        );
        return { oldCheck: this.mapIssuedCheck(prRes.rows[0]) };
      }

      if (!['ISSUED', 'PRINTED'].includes(String(ck.status))) {
        throw new Mod08ApiError(409, 'BNK_INVALID_CHECK_STATE', `No se puede anular cheque en estado '${ck.status}'.`);
      }

      const postDate = input.postingDate ?? isoDate(ck.check_date);
      await assertPeriodOpenInTx(client, ctx.companyId, postDate, ctx.userId);

      const amtLc = ErpDecimal.from(String(ck.check_sum_lc), 2);
      const offsetAcct = String(ck.gl_offset_acct_code ?? '2.1.01.050');

      if (input.action === 'VOID') {
        let bpCtrl = '2.1.01.001';
        if (ck.bp_id) {
          const bpRes = await client.query(
            `SELECT control_account_code FROM bp_master WHERE company_id = $1 AND bp_id = $2`,
            [ctx.companyId, Number(ck.bp_id)]
          );
          if (bpRes.rows.length && bpRes.rows[0].control_account_code) {
            bpCtrl = String(bpRes.rows[0].control_account_code);
          }
        }
        const je = await this.postBalancedJeInTx(
          client,
          ctx,
          {
            transType: 57,
            postingDate: postDate,
            dueDate: postDate,
            taxDate: postDate,
            memo: `Anulación Cheque Emitido #${ck.check_number}`,
            lines: [
              { accountCode: offsetAcct, debitLC: amtLc.toFixed(2), lineMemo: `Anulación Cheque #${ck.check_number}` },
              {
                accountCode: ck.bp_id ? bpCtrl : '6.1.05.002',
                bpId: ck.bp_id !== null ? Number(ck.bp_id) : null,
                creditLC: amtLc.toFixed(2),
                lineMemo: `Restauración Pasivo Cheque #${ck.check_number}`,
              },
            ],
          },
          { bypassBudgetCheck: true, sourceObjType: 57 }
        );
        if (ck.bp_id !== null) {
          await client.query(
            `UPDATE bp_master SET account_balance_lc = balance_lc WHERE company_id = $1 AND bp_id = $2`,
            [ctx.companyId, Number(ck.bp_id)]
          );
        }

        const upd = await client.query(
          `UPDATE bnk_issued_checks
           SET status = 'VOIDED', void_reason = $3, void_journal_entry_id = $4, version = version + 1
           WHERE company_id = $1 AND check_key = $2
           RETURNING *`,
          [ctx.companyId, checkKey, input.voidReason ?? 'Anulado', je.transId]
        );
        return { oldCheck: this.mapIssuedCheck(upd.rows[0]) };
      }

      // REISSUE: void old check number & allocate next check number on same house bank without reposting AP balance
      const hbRes = await client.query(
        `SELECT * FROM bnk_house_bank_accounts WHERE company_id = $1 AND house_bank_id = $2 FOR UPDATE`,
        [ctx.companyId, Number(ck.house_bank_id)]
      );
      const hb = hbRes.rows[0];
      const newNum = Number(hb.next_check_num);
      if (hb.max_check_num !== null && newNum > Number(hb.max_check_num)) {
        throw new Mod08ApiError(409, 'BNK_CHECK_NUMBER_EXHAUSTED', 'Talonario agotado para reemisión.');
      }
      await client.query(
        `UPDATE bnk_house_bank_accounts SET next_check_num = next_check_num + 1, updated_at = NOW()
         WHERE company_id = $1 AND house_bank_id = $2`,
        [ctx.companyId, Number(ck.house_bank_id)]
      );
      const updOld = await client.query(
        `UPDATE bnk_issued_checks
         SET status = 'VOIDED', void_reason = $3, version = version + 1
         WHERE company_id = $1 AND check_key = $2
         RETURNING *`,
        [ctx.companyId, checkKey, input.voidReason ?? `Reemitido a cheque #${newNum}`]
      );
      const insNew = await client.query(
        `INSERT INTO bnk_issued_checks (
           company_id, payment_doc_entry, house_bank_id, check_number, is_manual_check_num,
           bp_id, payee_name, check_date, due_date, currency_code,
           check_sum_doc, check_sum_lc, gl_offset_acct_code, status, created_by
         ) VALUES ($1, $2, $3, $4, FALSE, $5, $6, $7::DATE, $8::DATE, $9, $10, $11, $12, 'ISSUED', $13)
         RETURNING *`,
        [
          ctx.companyId,
          ck.payment_doc_entry !== null ? Number(ck.payment_doc_entry) : null,
          Number(ck.house_bank_id),
          newNum,
          ck.bp_id !== null ? Number(ck.bp_id) : null,
          String(ck.payee_name),
          postDate,
          isoDate(ck.due_date),
          String(ck.currency_code),
          String(ck.check_sum_doc),
          String(ck.check_sum_lc),
          offsetAcct,
          ctx.userId,
        ]
      );
      return { oldCheck: this.mapIssuedCheck(updOld.rows[0]), newCheck: this.mapIssuedCheck(insNew.rows[0]) };
    });
  }

  // --------------------------------------------------------------------------
  // Payment Wizard & ISO 20022 XML
  // --------------------------------------------------------------------------
  async recommendPaymentWizard(
    ctx: Mod02Context,
    input: {
      runName: string;
      direction?: 'OUTGOING' | 'INCOMING';
      paymentDate: string;
      paymentMethodCode?: string;
      dueDateTo?: string;
      bpIds?: number[];
    }
  ): Promise<BnkPaymentWizardRunDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const direction = input.direction ?? 'OUTGOING';
      const dueDateTo = input.dueDateTo ?? input.paymentDate;
      const defaultPm = input.paymentMethodCode ?? (direction === 'OUTGOING' ? 'TRF-OUT' : 'TRF-IN');

      const pmRes = await client.query(
        `SELECT * FROM bnk_payment_methods WHERE company_id = $1 AND payment_method_code = $2`,
        [ctx.companyId, defaultPm]
      );
      let houseBankId: number;
      if (pmRes.rows.length && pmRes.rows[0].house_bank_id !== null) {
        houseBankId = Number(pmRes.rows[0].house_bank_id);
      } else {
        const hbRes = await client.query(
          `SELECT house_bank_id FROM bnk_house_bank_accounts WHERE company_id = $1 ORDER BY house_bank_id LIMIT 1`,
          [ctx.companyId]
        );
        houseBankId = Number(hbRes.rows[0].house_bank_id);
      }

      const runRes = await client.query(
        `INSERT INTO bnk_payment_wizard_runs (
           company_id, run_name, direction, payment_date, status, selection_criteria_json, created_by
         ) VALUES ($1, $2, $3, $4::DATE, 'RECOMMENDED', $5::JSONB, $6)
         RETURNING *`,
        [ctx.companyId, input.runName.trim(), direction, input.paymentDate, JSON.stringify(input), ctx.userId]
      );
      const runId = Number(runRes.rows[0].run_id);

      const linesOut: BnkPaymentWizardRunDto['lines'] = [];
      let lineNum = 1;
      let totalOrdersSet = new Set<string>();
      let totalAmtLc = ErpDecimal.zero(2);

      if (direction === 'OUTGOING' && (await tableExistsInTx(client, 'pur_invoices'))) {
        const invRes = await client.query(
          `SELECT p.doc_entry, p.doc_num, p.bp_id, p.bp_code, p.bp_name, p.currency_code,
                  p.total_lc, p.paid_to_date_lc, p.due_date,
                  bp.payment_block_code, bp.default_payment_method, bp.is_single_payment
           FROM pur_invoices p
           JOIN bp_master bp ON bp.company_id = p.company_id AND bp.bp_id = p.bp_id
           WHERE p.company_id = $1 AND p.doc_status = 'OPEN' AND p.due_date <= $2::DATE
           ORDER BY p.bp_id, p.due_date`,
          [ctx.companyId, dueDateTo]
        );

        // Preload open AP Credit Memos by BP
        const cmCreditByBp = new Map<number, Array<{ docEntry: number; remaining: ErpDecimal }>>();
        if (await tableExistsInTx(client, 'pur_credit_memos')) {
          const cmRes = await client.query(
            `SELECT doc_entry, bp_id, total_lc FROM pur_credit_memos
             WHERE company_id = $1 AND doc_status <> 'CANCELLED' AND cancel_status = 'NONE'`,
            [ctx.companyId]
          );
          for (const cm of cmRes.rows) {
            const bid = Number(cm.bp_id);
            const arr = cmCreditByBp.get(bid) ?? [];
            arr.push({ docEntry: Number(cm.doc_entry), remaining: ErpDecimal.from(String(cm.total_lc), 2) });
            cmCreditByBp.set(bid, arr);
          }
        }

        for (const r of invRes.rows) {
          const bpId = Number(r.bp_id);
          if (input.bpIds?.length && !input.bpIds.includes(bpId)) continue;
          const openAmt = ErpDecimal.from(String(r.total_lc), 2).sub(
            ErpDecimal.from(String(r.paid_to_date_lc ?? 0), 2)
          );
          if (!openAmt.gt(ErpDecimal.zero(2))) continue;

          const blocked = Boolean(r.payment_block_code);
          let amountToPay = openAmt;
          let exclReason: string | null = blocked ? `BLOQUEADO:${String(r.payment_block_code)}` : null;

          if (!blocked) {
            // Apply any available AP Credit Memo for this BP
            const cms = cmCreditByBp.get(bpId) ?? [];
            for (const cm of cms) {
              if (cm.remaining.gt(ErpDecimal.zero(2)) && amountToPay.gt(ErpDecimal.zero(2))) {
                const offset = amountToPay.gte(cm.remaining) ? cm.remaining : amountToPay;
                amountToPay = amountToPay.sub(offset);
                cm.remaining = cm.remaining.sub(offset);
              }
            }
          }

          const isIncluded = !blocked && amountToPay.gt(ErpDecimal.zero(2));
          if (!blocked && amountToPay.isZero()) {
            exclReason = 'COMPENSADO_POR_NC';
          }
          const pmCode = r.default_payment_method ? String(r.default_payment_method) : defaultPm;

          await client.query(
            `INSERT INTO bnk_payment_wizard_lines (
               run_id, line_num, company_id, bp_id, bp_code, bp_name,
               payment_method_code, house_bank_id, inv_obj_type, inv_doc_entry,
               currency_code, open_amount_doc, amount_to_pay_doc, is_included, exclusion_reason
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 18, $9, $10, $11, $12, $13, $14)`,
            [
              runId,
              lineNum,
              ctx.companyId,
              bpId,
              String(r.bp_code),
              String(r.bp_name),
              pmCode,
              houseBankId,
              Number(r.doc_entry),
              String(r.currency_code).trim(),
              openAmt.toFixed(4),
              amountToPay.toFixed(4),
              isIncluded,
              exclReason,
            ]
          );

          if (isIncluded) {
            const orderKey = Boolean(r.is_single_payment) ? `${bpId}-${Number(r.doc_entry)}` : `${bpId}-${pmCode}`;
            totalOrdersSet.add(orderKey);
            totalAmtLc = totalAmtLc.add(amountToPay);
          }

          linesOut.push({
            lineNum,
            bpId,
            bpCode: String(r.bp_code),
            bpName: String(r.bp_name),
            paymentMethodCode: pmCode,
            invObjType: 18,
            invDocEntry: Number(r.doc_entry),
            openAmountDoc: openAmt.toFixed(2),
            whtAmountDoc: '0.00',
            amountToPayDoc: amountToPay.toFixed(2),
            isIncluded,
            exclusionReason: exclReason,
            generatedPmtEntry: null,
          });
          lineNum++;
        }
      } else if (direction === 'INCOMING' && (await tableExistsInTx(client, 'sls_invoices'))) {
        const arRes = await client.query(
          `SELECT s.doc_entry, s.bp_id, s.bp_code, s.bp_name, s.currency_code, s.open_amount_lc, bp.payment_block_code
           FROM sls_invoices s
           JOIN bp_master bp ON bp.company_id = s.company_id AND bp.bp_id = s.bp_id
           WHERE s.company_id = $1 AND s.doc_status = 'OPEN' AND s.cancel_status = 'NONE' AND s.due_date <= $2::DATE
           ORDER BY s.bp_id, s.due_date`,
          [ctx.companyId, dueDateTo]
        );
        for (const r of arRes.rows) {
          const bpId = Number(r.bp_id);
          const openAmt = ErpDecimal.from(String(r.open_amount_lc), 2);
          if (!openAmt.gt(ErpDecimal.zero(2))) continue;
          const blocked = Boolean(r.payment_block_code);
          const isIncluded = !blocked;
          await client.query(
            `INSERT INTO bnk_payment_wizard_lines (
               run_id, line_num, company_id, bp_id, bp_code, bp_name,
               payment_method_code, house_bank_id, inv_obj_type, inv_doc_entry,
               currency_code, open_amount_doc, amount_to_pay_doc, is_included, exclusion_reason
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 13, $9, $10, $11, $12, $13, $14)`,
            [
              runId,
              lineNum,
              ctx.companyId,
              bpId,
              String(r.bp_code),
              String(r.bp_name),
              defaultPm,
              houseBankId,
              Number(r.doc_entry),
              String(r.currency_code).trim(),
              openAmt.toFixed(4),
              openAmt.toFixed(4),
              isIncluded,
              blocked ? `BLOQUEADO:${String(r.payment_block_code)}` : null,
            ]
          );
          if (isIncluded) {
            totalOrdersSet.add(`${bpId}-${defaultPm}`);
            totalAmtLc = totalAmtLc.add(openAmt);
          }
          linesOut.push({
            lineNum,
            bpId,
            bpCode: String(r.bp_code),
            bpName: String(r.bp_name),
            paymentMethodCode: defaultPm,
            invObjType: 13,
            invDocEntry: Number(r.doc_entry),
            openAmountDoc: openAmt.toFixed(2),
            whtAmountDoc: '0.00',
            amountToPayDoc: openAmt.toFixed(2),
            isIncluded,
            exclusionReason: blocked ? `BLOQUEADO:${String(r.payment_block_code)}` : null,
            generatedPmtEntry: null,
          });
          lineNum++;
        }
      }

      await client.query(
        `UPDATE bnk_payment_wizard_runs
         SET total_payment_orders = $3, total_amount_lc = $4
         WHERE company_id = $1 AND run_id = $2`,
        [ctx.companyId, runId, totalOrdersSet.size, totalAmtLc.toFixed(4)]
      );

      return {
        runId,
        runName: input.runName.trim(),
        direction,
        paymentDate: input.paymentDate,
        status: 'RECOMMENDED',
        totalPaymentOrders: totalOrdersSet.size,
        totalAmountLc: totalAmtLc.toFixed(2),
        bankFileFormat: 'ISO20022_PAIN001',
        bankFileStorageKey: null,
        lines: linesOut,
      };
    });
  }

  async executePaymentWizard(
    ctx: Mod02Context,
    runId: number
  ): Promise<{ run: BnkPaymentWizardRunDto; payments: BnkPaymentDto[]; xmlContent: string }> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const runRes = await client.query(
        `SELECT * FROM bnk_payment_wizard_runs WHERE company_id = $1 AND run_id = $2 FOR UPDATE`,
        [ctx.companyId, runId]
      );
      if (!runRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_NOT_FOUND', `Corrida de pagos #${runId} no encontrada.`);
      }
      const run = runRes.rows[0];
      if (String(run.status) === 'EXECUTED') {
        throw new Mod08ApiError(409, 'BNK_WIZARD_ALREADY_EXECUTED', `La corrida #${runId} ya fue ejecutada.`);
      }

      const linesRes = await client.query(
        `SELECT l.*, bp.is_single_payment
         FROM bnk_payment_wizard_lines l
         JOIN bp_master bp ON bp.company_id = l.company_id AND bp.bp_id = l.bp_id
         WHERE l.company_id = $1 AND l.run_id = $2 AND l.is_included = TRUE
         ORDER BY l.bp_id, l.line_num`,
        [ctx.companyId, runId]
      );
      if (!linesRes.rows.length) {
        throw new Mod08ApiError(422, 'BNK_WIZARD_EMPTY', 'No hay líneas incluidas para ejecutar.');
      }

      const direction = String(run.direction) as 'OUTGOING' | 'INCOMING';
      const groups = new Map<string, Array<Record<string, unknown>>>();
      for (const l of linesRes.rows) {
        const key = Boolean(l.is_single_payment)
          ? `${l.bp_id}:${l.line_num}`
          : `${l.bp_id}:${l.payment_method_code}:${l.house_bank_id}`;
        const arr = groups.get(key) ?? [];
        arr.push(l);
        groups.set(key, arr);
      }

      const createdPmts: BnkPaymentDto[] = [];
      const xmlPayments: Array<{
        endToEndId: string;
        creditorName: string;
        creditorIban: string;
        amount: string;
        remittanceInfo: string;
      }> = [];
      let debtorHouseBankId = Number(linesRes.rows[0].house_bank_id);

      for (const group of Array.from(groups.values())) {
        const first = group[0];
        const bpId = Number(first.bp_id);
        const hbId = Number(first.house_bank_id);
        debtorHouseBankId = hbId;
        const pmCode = String(first.payment_method_code);

        const pmRes = await client.query(
          `SELECT * FROM bnk_payment_methods WHERE company_id = $1 AND payment_method_code = $2`,
          [ctx.companyId, pmCode]
        );
        const meansType = pmRes.rows.length ? String(pmRes.rows[0].means_type) : 'BANK_TRANSFER';
        const hbRes = await client.query(
          `SELECT * FROM bnk_house_bank_accounts WHERE company_id = $1 AND house_bank_id = $2`,
          [ctx.companyId, hbId]
        );
        const hb = hbRes.rows[0];

        let groupTotal = ErpDecimal.zero(2);
        const invLines: Array<{ invObjType: number; invDocEntry: number; sumAppliedDoc: string }> = [];
        for (const row of group) {
          const amt = ErpDecimal.from(String(row.amount_to_pay_doc), 2);
          groupTotal = groupTotal.add(amt);
          invLines.push({
            invObjType: Number(row.inv_obj_type),
            invDocEntry: Number(row.inv_doc_entry),
            sumAppliedDoc: amt.toFixed(2),
          });
        }

        const pmt = await this.createPaymentInTx(client, ctx, direction, {
          paymentTargetType: direction === 'OUTGOING' ? 'VENDOR' : 'CUSTOMER',
          bpId,
          postingDate: isoDate(run.payment_date),
          currencyCode: String(first.currency_code).trim(),
          ...(meansType === 'CHECK' && direction === 'OUTGOING'
            ? {
                issuedChecks: [
                  {
                    houseBankId: hbId,
                    payeeName: String(first.bp_name),
                    dueDate: isoDate(run.payment_date),
                    checkSumDoc: groupTotal.toFixed(2),
                  },
                ],
              }
            : {
                transferAccountCode: String(hb.gl_account_code),
                transferSumDoc: groupTotal.toFixed(2),
                transferRef: `WIZ-${runId}`,
              }),
          invoices: invLines,
          wizardRunId: runId,
          remarks: `Asistente de Pagos #${runId}`,
        });
        createdPmts.push(pmt);

        const bpBankRes = await client.query(
          `SELECT iban, account_number FROM bp_bank_accounts WHERE company_id = $1 AND bp_id = $2 ORDER BY is_default DESC LIMIT 1`,
          [ctx.companyId, bpId]
        );
        const credIban =
          bpBankRes.rows.length && bpBankRes.rows[0].iban
            ? String(bpBankRes.rows[0].iban)
            : bpBankRes.rows.length
              ? String(bpBankRes.rows[0].account_number)
              : `PY00BP${String(bpId).padStart(10, '0')}`;

        xmlPayments.push({
          endToEndId: pmt.docNumFormatted,
          creditorName: String(first.bp_name),
          creditorIban: credIban,
          amount: groupTotal.toFixed(2),
          remittanceInfo: invLines.map((i) => `DOC-${i.invObjType}-${i.invDocEntry}`).join(','),
        });

        const lnums = group.map((g) => Number(g.line_num));
        await client.query(
          `UPDATE bnk_payment_wizard_lines SET generated_pmt_entry = $4
           WHERE company_id = $1 AND run_id = $2 AND line_num = ANY($3::INT[])`,
          [ctx.companyId, runId, lnums, pmt.docEntry]
        );
      }

      const compRes = await client.query(`SELECT legal_name AS comp_name FROM adm_companies WHERE company_id = $1`, [ctx.companyId]);
      const debtorHbRes = await client.query(
        `SELECT * FROM bnk_house_bank_accounts WHERE company_id = $1 AND house_bank_id = $2`,
        [ctx.companyId, debtorHouseBankId]
      );
      const dHb = debtorHbRes.rows[0];
      const xmlContent = buildIso20022Pain001Xml({
        msgId: `SITTO-WIZ-${runId}`,
        creationDateTimeIso: new Date().toISOString().slice(0, 19),
        initiatingPartyName: String(compRes.rows[0]?.comp_name ?? 'SITTO ERP'),
        debtorName: String(compRes.rows[0]?.comp_name ?? 'SITTO ERP'),
        debtorIban: dHb.iban ? String(dHb.iban) : String(dHb.account_number),
        currency: String(dHb.currency_code).trim(),
        executionDate: isoDate(run.payment_date),
        payments: xmlPayments,
      });

      const storageKey = `pain001/company-${ctx.companyId}/run-${runId}.xml`;
      await client.query(
        `UPDATE bnk_payment_wizard_runs
         SET status = 'EXECUTED', bank_file_format = 'ISO20022_PAIN001',
             bank_file_storage_key = $3, bank_file_content = $4,
             total_payment_orders = $5, executed_at = NOW(), executed_by = $6
         WHERE company_id = $1 AND run_id = $2`,
        [ctx.companyId, runId, storageKey, xmlContent, createdPmts.length, ctx.userId]
      );

      return {
        run: {
          runId,
          runName: String(run.run_name),
          direction,
          paymentDate: isoDate(run.payment_date),
          status: 'EXECUTED',
          totalPaymentOrders: createdPmts.length,
          totalAmountLc: String(run.total_amount_lc),
          bankFileFormat: 'ISO20022_PAIN001',
          bankFileStorageKey: storageKey,
          lines: [],
        },
        payments: createdPmts,
        xmlContent,
      };
    });
  }

  async getPaymentWizardBankFile(
    ctx: Mod02Context,
    runId: number,
    format: 'ISO20022' | 'SIPAP_CSV' = 'ISO20022'
  ): Promise<{ filename: string; content: string; contentType: string }> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT r.*, hb.account_number AS debtor_acct, hb.iban AS debtor_iban
         FROM bnk_payment_wizard_runs r
         LEFT JOIN bnk_house_bank_accounts hb ON hb.company_id = r.company_id AND hb.is_active = TRUE
         WHERE r.company_id = $1 AND r.run_id = $2
         ORDER BY hb.house_bank_id ASC
         LIMIT 1`,
        [ctx.companyId, runId]
      );
      if (!res.rows.length) {
        throw new Mod08ApiError(404, 'BNK_FILE_NOT_FOUND', `Archivo bancario para corrida #${runId} no encontrado.`);
      }
      const run = res.rows[0];
      if (format === 'SIPAP_CSV') {
        const linesRes = await client.query(
          `SELECT wl.line_num, wl.bp_name, wl.currency_code, wl.amount_to_pay_doc,
                  wl.inv_obj_type, wl.inv_doc_entry,
                  COALESCE(bp.tax_id, wl.bp_code) AS tax_id
           FROM bnk_payment_wizard_lines wl
           LEFT JOIN bp_master bp ON bp.company_id = wl.company_id AND bp.bp_id = wl.bp_id
           WHERE wl.company_id = $1 AND wl.run_id = $2 AND wl.is_included = TRUE
           ORDER BY wl.line_num ASC`,
          [ctx.companyId, runId]
        );
        const cur = String(linesRes.rows[0]?.currency_code ?? 'PYG').trim();
        const csvContent = buildParaguaySipapCsv({
          runId,
          executionDate: isoDate(run.payment_date),
          debtorAccount: String(run.debtor_iban || run.debtor_acct || '700145820'),
          currency: cur,
          payments: linesRes.rows.map((r) => ({
            lineNum: Number(r.line_num),
            beneficiaryName: String(r.bp_name),
            beneficiaryTaxId: String(r.tax_id ?? ''),
            beneficiaryIban: `PY-${String(r.tax_id ?? r.line_num).replace(/[^A-Za-z0-9]/g, '')}`,
            amount: String(r.amount_to_pay_doc),
            concept: `Pago Fact. ${r.inv_obj_type}-${r.inv_doc_entry} Lote #${runId}`,
          })),
        });
        return {
          filename: `sipap-spi-run-${runId}.csv`,
          content: csvContent,
          contentType: 'text/csv; charset=utf-8',
        };
      }
      if (!run.bank_file_content) {
        throw new Mod08ApiError(404, 'BNK_FILE_NOT_FOUND', `Archivo ISO 20022 para corrida #${runId} no encontrado.`);
      }
      return {
        filename: `pain001-run-${runId}.xml`,
        content: String(run.bank_file_content),
        contentType: 'application/xml; charset=utf-8',
      };
    });
  }

  // --------------------------------------------------------------------------
  // Bank Statement Processing (BSP — Import MT940/CSV, Auto-Match, Finalize)
  // --------------------------------------------------------------------------
  private parseStatementContent(
    format: 'MANUAL' | 'MT940' | 'CSV' | 'CAMT053' | 'OFX',
    rawContent: string,
    defaultDate: string
  ): {
    startingBalance?: string;
    endingBalance?: string;
    lines: Array<{
      transactionDate: string;
      externalOpCode?: string | null;
      reference?: string | null;
      memo?: string | null;
      debitAmtDoc: string;
      creditAmtDoc: string;
    }>;
  } {
    if (format === 'MT940') {
      const lines: Array<{
        transactionDate: string;
        externalOpCode?: string | null;
        reference?: string | null;
        memo?: string | null;
        debitAmtDoc: string;
        creditAmtDoc: string;
      }> = [];
      let startBal: string | undefined;
      let endBal: string | undefined;
      const rows = rawContent.split(/\r?\n/).map((l) => l.trim());
      for (let i = 0; i < rows.length; i++) {
        const line = rows[i];
        if (line.startsWith(':60F:') || line.startsWith(':60M:')) {
          const m = /([CD])(\d{6})([A-Z]{3})([\d,\.]+)/.exec(line);
          if (m) {
            const val = m[4].replace(',', '.');
            startBal = m[1] === 'D' ? `-${val}` : val;
          }
        } else if (line.startsWith(':62F:') || line.startsWith(':62M:')) {
          const m = /([CD])(\d{6})([A-Z]{3})([\d,\.]+)/.exec(line);
          if (m) {
            const val = m[4].replace(',', '.');
            endBal = m[1] === 'D' ? `-${val}` : val;
          }
        } else if (line.startsWith(':61:')) {
          // Format :61:YYMMDD[MMDD](C|D)<amount>N<opCode><ref>
          const m = /^:61:(\d{2})(\d{2})(\d{2})(?:\d{4})?(C|D|RC|RD)([\d,\.]+)([A-Z0-9]+)?(.*)$/.exec(line);
          if (m) {
            const txDate = `20${m[1]}-${m[2]}-${m[3]}`;
            const isCredit = m[4] === 'C' || m[4] === 'RD';
            const amt = ErpDecimal.from(m[5].replace(',', '.'), 2).toFixed(2);
            const nextLine = rows[i + 1]?.startsWith(':86:') ? rows[i + 1].slice(4).trim() : '';
            const opMatch = m[6] ? m[6].slice(0, 12) : 'TRF';
            const ref = (m[7] ?? '').replace(/^\/\//, '').trim() || opMatch;
            lines.push({
              transactionDate: txDate,
              externalOpCode: opMatch,
              reference: ref,
              memo: nextLine || ref,
              debitAmtDoc: isCredit ? '0.00' : amt,
              creditAmtDoc: isCredit ? amt : '0.00',
            });
          }
        }
      }
      return { startingBalance: startBal, endingBalance: endBal, lines };
    }

    // CSV / TSV / Pipe: delegar al parser unificado de bancos paraguayos
    const pyLines = parseParaguayBankStatementCsv(rawContent, defaultDate);
    if (pyLines.length > 0) {
      return {
        lines: pyLines.map((l) => ({
          transactionDate: l.date,
          externalOpCode: l.opCode || null,
          reference: l.reference || null,
          memo: l.memo || null,
          debitAmtDoc: l.debit.toFixed(2),
          creditAmtDoc: l.credit.toFixed(2),
        })),
      };
    }

    const parsedLines: Array<{
      transactionDate: string;
      externalOpCode?: string | null;
      reference?: string | null;
      memo?: string | null;
      debitAmtDoc: string;
      creditAmtDoc: string;
    }> = [];
    const csvRows = rawContent
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const row of csvRows) {
      if (row.toLowerCase().startsWith('date,') || row.toLowerCase().startsWith('fecha,')) continue;
      const parts = row.split(',').map((p) => p.trim());
      if (parts.length < 4) continue;
      parsedLines.push({
        transactionDate: parts[0] || defaultDate,
        reference: parts[1] || null,
        memo: parts[2] || null,
        debitAmtDoc: ErpDecimal.from(parts[3] || '0', 2).toFixed(2),
        creditAmtDoc: ErpDecimal.from(parts[4] || '0', 2).toFixed(2),
        externalOpCode: parts[5] || null,
      });
    }
    return { lines: parsedLines };
  }

  async importBankStatement(
    ctx: Mod02Context,
    input: {
      houseBankId: number;
      statementDate: string;
      fileFormat: 'MANUAL' | 'MT940' | 'CSV' | 'CAMT053' | 'OFX';
      rawContent?: string;
      startingBalanceDoc?: number | string;
      endingBalanceDoc?: number | string;
      lines?: Array<{
        transactionDate: string;
        externalOpCode?: string | null;
        reference?: string | null;
        memo?: string | null;
        debitAmtDoc?: number | string;
        creditAmtDoc?: number | string;
      }>;
    }
  ): Promise<BnkBankStatementDto> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hbRes = await client.query(
        `SELECT * FROM bnk_house_bank_accounts WHERE company_id = $1 AND house_bank_id = $2 FOR UPDATE`,
        [ctx.companyId, input.houseBankId]
      );
      if (!hbRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_HOUSE_BANK_NOT_FOUND', `Cuenta bancaria #${input.houseBankId} no encontrada.`);
      }
      const hb = hbRes.rows[0];

      const hashPayload = input.rawContent ?? JSON.stringify(input.lines ?? []);
      const fileHash = crypto.createHash('sha256').update(hashPayload).digest('hex');

      const dupHash = await client.query(
        `SELECT statement_id FROM bnk_bank_statements
         WHERE company_id = $1 AND house_bank_id = $2 AND file_hash_sha256 = $3 AND status <> 'CANCELLED'`,
        [ctx.companyId, input.houseBankId, fileHash]
      );
      if (dupHash.rows.length) {
        throw new Mod08ApiError(
          409,
          'BNK_DUPLICATE_STATEMENT_FILE',
          'Este archivo de extracto bancario ya fue importado anteriormente (SHA-256 duplicado).'
        );
      }

      const parsed = input.rawContent
        ? this.parseStatementContent(input.fileFormat, input.rawContent, input.statementDate)
        : {
            startingBalance: undefined,
            endingBalance: undefined,
            lines: (input.lines ?? []).map((l) => ({
              transactionDate: l.transactionDate,
              externalOpCode: l.externalOpCode ?? null,
              reference: l.reference ?? null,
              memo: l.memo ?? null,
              debitAmtDoc: ErpDecimal.from(l.debitAmtDoc ?? 0, 2).toFixed(2),
              creditAmtDoc: ErpDecimal.from(l.creditAmtDoc ?? 0, 2).toFixed(2),
            })),
          };

      const startBal = ErpDecimal.from(
        input.startingBalanceDoc ?? parsed.startingBalance ?? String(hb.last_statement_bal_lc),
        2
      );
      let calcEnd = startBal;
      for (const l of parsed.lines) {
        // Bank statement credit = money in (+), debit = money out (-)
        calcEnd = calcEnd.add(ErpDecimal.from(l.creditAmtDoc, 2)).sub(ErpDecimal.from(l.debitAmtDoc, 2));
      }
      const endBal =
        input.endingBalanceDoc !== undefined
          ? ErpDecimal.from(input.endingBalanceDoc, 2)
          : parsed.endingBalance !== undefined
            ? ErpDecimal.from(parsed.endingBalance, 2)
            : calcEnd;

      const stmtNumRes = await client.query(
        `SELECT COALESCE(MAX(statement_num), 0)::INT + 1 AS next_num
         FROM bnk_bank_statements WHERE company_id = $1 AND house_bank_id = $2`,
        [ctx.companyId, input.houseBankId]
      );
      const stmtNum = Number(stmtNumRes.rows[0].next_num);

      const stRes = await client.query(
        `INSERT INTO bnk_bank_statements (
           company_id, house_bank_id, statement_num, statement_date, file_format,
           file_hash_sha256, starting_balance_doc, ending_balance_doc, calculated_ending_doc,
           status, created_by
         ) VALUES ($1, $2, $3, $4::DATE, $5, $6, $7, $8, $9, 'DRAFT', $10)
         RETURNING *`,
        [
          ctx.companyId,
          input.houseBankId,
          stmtNum,
          input.statementDate,
          input.fileFormat,
          fileHash,
          startBal.toFixed(4),
          endBal.toFixed(4),
          calcEnd.toFixed(4),
          ctx.userId,
        ]
      );
      const statementId = Number(stRes.rows[0].statement_id);

      const rulesRes = await client.query(
        `SELECT * FROM bnk_statement_matching_rules WHERE company_id = $1 AND is_active = TRUE ORDER BY priority, rule_id`,
        [ctx.companyId]
      );

      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const isForeignCurrency =
        String(hb.currency_code ?? settings.localCurrency).trim().toUpperCase() !==
        settings.localCurrency;
      const usedJeLines = new Set<string>();

      const linesDto: BnkBankStatementDto['lines'] = [];
      for (let i = 0; i < parsed.lines.length; i++) {
        const l = parsed.lines[i];
        let matchedRuleId: number | null = null;
        let matchedJeTransId: number | null = null;
        let matchedJeLineId: number | null = null;
        let matchingStatus = 'UNMATCHED';

        for (const r of rulesRes.rows) {
          const codeMatch =
            r.external_op_code &&
            l.externalOpCode &&
            l.externalOpCode.toUpperCase() === String(r.external_op_code).toUpperCase();
          const regexMatch =
            r.description_regex &&
            new RegExp(String(r.description_regex), 'i').test(`${l.reference ?? ''} ${l.memo ?? ''}`);
          if (codeMatch || regexMatch) {
            matchedRuleId = Number(r.rule_id);
            matchingStatus = 'PROPOSED';
            break;
          }
        }

        // Try matching open JE line on bank GL account by exact amount & avoid duplicate matching in same batch
        const isInflow = Number(l.creditAmtDoc) > 0;
        const amt = isInflow ? l.creditAmtDoc : l.debitAmtDoc;
        const openJeRes = await client.query(
          `SELECT jl.trans_id, jl.line_id
           FROM fin_journal_entry_lines jl
           JOIN fin_journal_entries je ON je.trans_id = jl.trans_id AND je.company_id = jl.company_id
           WHERE jl.company_id = $1 AND jl.account_id = $2
             AND (
               ($5 = FALSE AND (($3 = TRUE AND jl.debit_lc = $4::NUMERIC AND jl.bal_due_debit_lc > 0) OR ($3 = FALSE AND jl.credit_lc = $4::NUMERIC AND jl.bal_due_credit_lc > 0)))
               OR
               ($5 = TRUE AND (($3 = TRUE AND jl.debit_fc = $4::NUMERIC AND jl.bal_due_debit_fc > 0) OR ($3 = FALSE AND jl.credit_fc = $4::NUMERIC AND jl.bal_due_credit_fc > 0)))
             )
             AND NOT EXISTS (
               SELECT 1 FROM bnk_external_reconciliation_lines erl
               JOIN bnk_external_reconciliations er ON er.ext_recon_num = erl.ext_recon_num
               WHERE erl.company_id = $1 AND erl.je_trans_id = jl.trans_id AND erl.je_line_id = jl.line_id AND er.is_cancelled = FALSE
             )
           ORDER BY je.posting_date DESC LIMIT 20`,
          [ctx.companyId, Number(hb.gl_account_id), isInflow, amt, isForeignCurrency]
        );
        const pickJe = openJeRes.rows.find(
          (cand) => !usedJeLines.has(`${Number(cand.trans_id)}:${Number(cand.line_id)}`)
        );
        if (pickJe) {
          matchedJeTransId = Number(pickJe.trans_id);
          matchedJeLineId = Number(pickJe.line_id);
          usedJeLines.add(`${matchedJeTransId}:${matchedJeLineId}`);
          matchingStatus = 'PROPOSED';
        }

        const insLine = await client.query(
          `INSERT INTO bnk_bank_statement_lines (
             statement_id, line_num, company_id, house_bank_id, transaction_date, value_date,
             external_op_code, reference, memo, debit_amt_doc, credit_amt_doc,
             matching_status, matched_rule_id, matched_je_trans_id, matched_je_line_id
           ) VALUES ($1, $2, $3, $4, $5::DATE, $5::DATE, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           RETURNING *`,
          [
            statementId,
            i + 1,
            ctx.companyId,
            input.houseBankId,
            l.transactionDate,
            l.externalOpCode ?? null,
            l.reference ?? null,
            l.memo ?? null,
            l.debitAmtDoc,
            l.creditAmtDoc,
            matchingStatus,
            matchedRuleId,
            matchedJeTransId,
            matchedJeLineId,
          ]
        );
        const row = insLine.rows[0];
        linesDto.push({
          statementLineId: Number(row.statement_line_id),
          lineNum: Number(row.line_num),
          transactionDate: isoDate(row.transaction_date),
          externalOpCode: row.external_op_code ? String(row.external_op_code) : null,
          reference: row.reference ? String(row.reference) : null,
          memo: row.memo ? String(row.memo) : null,
          debitAmtDoc: String(row.debit_amt_doc),
          creditAmtDoc: String(row.credit_amt_doc),
          matchingStatus: String(row.matching_status),
          matchedRuleId: row.matched_rule_id !== null ? Number(row.matched_rule_id) : null,
          matchedJeTransId: row.matched_je_trans_id !== null ? Number(row.matched_je_trans_id) : null,
          generatedObjType: null,
          generatedDocEntry: null,
          extReconNum: null,
        });
      }

      return {
        statementId,
        houseBankId: input.houseBankId,
        statementNum: stmtNum,
        statementDate: input.statementDate,
        fileFormat: input.fileFormat,
        fileHashSha256: fileHash,
        startingBalanceDoc: startBal.toFixed(2),
        endingBalanceDoc: endBal.toFixed(2),
        status: 'DRAFT',
        lines: linesDto,
      };
    });
  }

  async patchBankStatementLine(
    ctx: Mod02Context,
    statementId: number,
    lineId: number,
    input: {
      matchingStatus?: 'UNMATCHED' | 'PROPOSED' | 'MATCHED' | 'POSTED_AND_MATCHED';
      matchedRuleId?: number | null;
      matchedBpId?: number | null;
      matchedInvEntry?: number | null;
      matchedJeTransId?: number | null;
      matchedJeLineId?: number | null;
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const upd = await client.query(
        `UPDATE bnk_bank_statement_lines
         SET matching_status = COALESCE($4, matching_status),
             matched_rule_id = COALESCE($5, matched_rule_id),
             matched_bp_id = COALESCE($6, matched_bp_id),
             matched_inv_entry = COALESCE($7, matched_inv_entry),
             matched_je_trans_id = COALESCE($8, matched_je_trans_id),
             matched_je_line_id = COALESCE($9, matched_je_line_id)
         WHERE company_id = $1 AND statement_id = $2 AND statement_line_id = $3
         RETURNING *`,
        [
          ctx.companyId,
          statementId,
          lineId,
          input.matchingStatus ?? null,
          input.matchedRuleId ?? null,
          input.matchedBpId ?? null,
          input.matchedInvEntry ?? null,
          input.matchedJeTransId ?? null,
          input.matchedJeLineId ?? null,
        ]
      );
      if (!upd.rows.length) {
        throw new Mod08ApiError(404, 'BNK_NOT_FOUND', `Línea de extracto #${lineId} no encontrada.`);
      }
      return upd.rows[0];
    });
  }

  async finalizeBankStatement(ctx: Mod02Context, statementId: number): Promise<BnkBankStatementDto> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const stRes = await client.query(
        `SELECT * FROM bnk_bank_statements WHERE company_id = $1 AND statement_id = $2 FOR UPDATE`,
        [ctx.companyId, statementId]
      );
      if (!stRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_NOT_FOUND', `Extracto #${statementId} no encontrado.`);
      }
      const st = stRes.rows[0];
      if (String(st.status) === 'FINALIZED') {
        throw new Mod08ApiError(409, 'BNK_STATEMENT_ALREADY_FINALIZED', `Extracto #${st.statement_num} ya está finalizado.`);
      }

      const hbRes = await client.query(
        `SELECT * FROM bnk_house_bank_accounts WHERE company_id = $1 AND house_bank_id = $2 FOR UPDATE`,
        [ctx.companyId, Number(st.house_bank_id)]
      );
      const hb = hbRes.rows[0];
      const settings = await getCompanyFinanceSettingsInTx(client, ctx.companyId);
      const hbCur = String(hb.currency_code ?? settings.localCurrency);
      const isFcStmt = hbCur !== settings.localCurrency;
      await assertPeriodOpenInTx(client, ctx.companyId, isoDate(st.statement_date), ctx.userId);

      const linesRes = await client.query(
        `SELECT * FROM bnk_bank_statement_lines WHERE company_id = $1 AND statement_id = $2 ORDER BY line_num FOR UPDATE`,
        [ctx.companyId, statementId]
      );

      let extReconTotal = ErpDecimal.zero(2);
      const reconEntries: Array<{ side: 'GL_BOOK' | 'BANK_STATEMENT'; transId: number | null; lineId: number | null; stmtLineId: number | null; amount: string }> = [];

      for (const l of linesRes.rows) {
        const isInflow = Number(l.credit_amt_doc) > 0;
        const amtStr = isInflow ? String(l.credit_amt_doc) : String(l.debit_amt_doc);
        const amtDec = ErpDecimal.from(amtStr, 2);

        let transId = l.matched_je_trans_id !== null ? Number(l.matched_je_trans_id) : null;
        let jeLineId = l.matched_je_line_id !== null ? Number(l.matched_je_line_id) : null;
        let genObjType: number | null = l.generated_obj_type !== null ? Number(l.generated_obj_type) : null;
        let genDocEntry: number | null = l.generated_doc_entry !== null ? Number(l.generated_doc_entry) : null;

        if (!transId && l.matched_rule_id) {
          const ruleRes = await client.query(
            `SELECT * FROM bnk_statement_matching_rules WHERE company_id = $1 AND rule_id = $2`,
            [ctx.companyId, Number(l.matched_rule_id)]
          );
          if (ruleRes.rows.length) {
            const rule = ruleRes.rows[0];
            if (String(rule.posting_method) === 'CREATE_GL_JE' && rule.target_gl_acct_code) {
              const postDateIso = isoDate(l.transaction_date);
              let amtLcDec = amtDec;
              if (isFcStmt) {
                const rateDec = await lookupExchangeRateInTx(client, ctx.companyId, hbCur, postDateIso, settings.localCurrency);
                amtLcDec = convertWithCompanyMode(amtDec, rateDec, settings.exchangeRateDisplayMode, 2);
              }
              const amtLcStr = amtLcDec.toFixed(2);
              const amtFcStr = amtDec.toFixed(2);
              const je = await this.postBalancedJeInTx(
                client,
                ctx,
                {
                  transType: 207,
                  postingDate: postDateIso,
                  dueDate: postDateIso,
                  taxDate: postDateIso,
                  memo: `BSP Extracto #${st.statement_num}: ${String(l.memo ?? l.reference ?? 'Movimiento Bancario')}`,
                  lines: isInflow
                    ? [
                        {
                          accountCode: String(hb.gl_account_code),
                          debitLC: amtLcStr,
                          ...(isFcStmt ? { fcCurrency: hbCur, debitFC: amtFcStr, creditFC: '0' } : {}),
                        },
                        {
                          accountCode: String(rule.target_gl_acct_code),
                          creditLC: amtLcStr,
                          ...(isFcStmt ? { fcCurrency: hbCur, debitFC: '0', creditFC: amtFcStr } : {}),
                        },
                      ]
                    : [
                        {
                          accountCode: String(rule.target_gl_acct_code),
                          debitLC: amtLcStr,
                          ...(isFcStmt ? { fcCurrency: hbCur, debitFC: amtFcStr, creditFC: '0' } : {}),
                        },
                        {
                          accountCode: String(hb.gl_account_code),
                          creditLC: amtLcStr,
                          ...(isFcStmt ? { fcCurrency: hbCur, debitFC: '0', creditFC: amtFcStr } : {}),
                        },
                      ],
                },
                { bypassBudgetCheck: true, sourceObjType: 207, sourceDocEntry: statementId }
              );
              transId = je.transId;
              const jLine = await client.query(
                `SELECT line_id FROM fin_journal_entry_lines WHERE company_id = $1 AND trans_id = $2 AND account_id = $3 LIMIT 1`,
                [ctx.companyId, transId, Number(hb.gl_account_id)]
              );
              jeLineId = jLine.rows.length ? Number(jLine.rows[0].line_id) : 1;
              genObjType = 30;
              genDocEntry = transId;
            }
          }
        }

        if (transId && jeLineId) {
          reconEntries.push({
            side: 'BANK_STATEMENT',
            transId: null,
            lineId: null,
            stmtLineId: Number(l.statement_line_id),
            amount: amtDec.toFixed(4),
          });
          reconEntries.push({
            side: 'GL_BOOK',
            transId,
            lineId: jeLineId,
            stmtLineId: null,
            amount: amtDec.toFixed(4),
          });
          extReconTotal = extReconTotal.add(amtDec);

          await client.query(
            `UPDATE bnk_bank_statement_lines
             SET matching_status = 'POSTED_AND_MATCHED',
                 matched_je_trans_id = $3, matched_je_line_id = $4,
                 generated_obj_type = $5, generated_doc_entry = $6
             WHERE company_id = $1 AND statement_line_id = $2`,
            [ctx.companyId, Number(l.statement_line_id), transId, jeLineId, genObjType, genDocEntry]
          );
        }
      }

      if (reconEntries.length > 0) {
        const recHdr = await client.query(
          `INSERT INTO bnk_external_reconciliations (
             company_id, house_bank_id, gl_account_id, recon_date, recon_type, total_reconciled_doc, created_by
           ) VALUES ($1, $2, $3, $4::DATE, 'BSP', $5, $6)
           RETURNING ext_recon_num`,
          [ctx.companyId, Number(st.house_bank_id), Number(hb.gl_account_id), isoDate(st.statement_date), extReconTotal.toFixed(4), ctx.userId]
        );
        const extReconNum = Number(recHdr.rows[0].ext_recon_num);
        for (let idx = 0; idx < reconEntries.length; idx++) {
          const e = reconEntries[idx];
          await client.query(
            `INSERT INTO bnk_external_reconciliation_lines (
               ext_recon_num, line_seq, company_id, source_side, je_trans_id, je_line_id, statement_line_id, amount_doc
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [extReconNum, idx + 1, ctx.companyId, e.side, e.transId, e.lineId, e.stmtLineId, e.amount]
          );
          if (e.stmtLineId) {
            await client.query(
              `UPDATE bnk_bank_statement_lines SET ext_recon_num = $3 WHERE company_id = $1 AND statement_line_id = $2`,
              [ctx.companyId, e.stmtLineId, extReconNum]
            );
          }
        }
      }

      await client.query(
        `UPDATE bnk_bank_statements SET status = 'FINALIZED', finalized_at = NOW(), finalized_by = $3
         WHERE company_id = $1 AND statement_id = $2`,
        [ctx.companyId, statementId, ctx.userId]
      );
      await client.query(
        `UPDATE bnk_house_bank_accounts
         SET last_statement_num = GREATEST(last_statement_num, $3),
             last_statement_date = $4::DATE,
             last_statement_bal_lc = $5,
             updated_at = NOW()
         WHERE company_id = $1 AND house_bank_id = $2`,
        [ctx.companyId, Number(st.house_bank_id), Number(st.statement_num), isoDate(st.statement_date), String(st.ending_balance_doc)]
      );

      const finalLinesRes = await client.query(
        `SELECT * FROM bnk_bank_statement_lines WHERE company_id = $1 AND statement_id = $2 ORDER BY line_num`,
        [ctx.companyId, statementId]
      );
      return {
        statementId,
        houseBankId: Number(st.house_bank_id),
        statementNum: Number(st.statement_num),
        statementDate: isoDate(st.statement_date),
        fileFormat: String(st.file_format) as BnkBankStatementDto['fileFormat'],
        fileHashSha256: st.file_hash_sha256 ? String(st.file_hash_sha256) : null,
        startingBalanceDoc: String(st.starting_balance_doc),
        endingBalanceDoc: String(st.ending_balance_doc),
        status: 'FINALIZED',
        lines: finalLinesRes.rows.map((r) => ({
          statementLineId: Number(r.statement_line_id),
          lineNum: Number(r.line_num),
          transactionDate: isoDate(r.transaction_date),
          externalOpCode: r.external_op_code ? String(r.external_op_code) : null,
          reference: r.reference ? String(r.reference) : null,
          memo: r.memo ? String(r.memo) : null,
          debitAmtDoc: String(r.debit_amt_doc),
          creditAmtDoc: String(r.credit_amt_doc),
          matchingStatus: String(r.matching_status),
          matchedRuleId: r.matched_rule_id !== null ? Number(r.matched_rule_id) : null,
          matchedJeTransId: r.matched_je_trans_id !== null ? Number(r.matched_je_trans_id) : null,
          generatedObjType: r.generated_obj_type !== null ? Number(r.generated_obj_type) : null,
          generatedDocEntry: r.generated_doc_entry !== null ? Number(r.generated_doc_entry) : null,
          extReconNum: r.ext_recon_num !== null ? Number(r.ext_recon_num) : null,
        })),
      };
    });
  }

  // --------------------------------------------------------------------------
  // External Bank Reconciliation (Manual / Automatic)
  // --------------------------------------------------------------------------
  async getExternalReconCandidates(ctx: Mod02Context, houseBankId: number): Promise<Record<string, unknown>> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hbRes = await client.query(
        `SELECT * FROM bnk_house_bank_accounts WHERE company_id = $1 AND house_bank_id = $2`,
        [ctx.companyId, houseBankId]
      );
      if (!hbRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_HOUSE_BANK_NOT_FOUND', `Cuenta propia #${houseBankId} no encontrada.`);
      }
      const hb = hbRes.rows[0];
      const bookLines = await client.query(
        `SELECT jl.trans_id, jl.line_id, je.posting_date, je.memo, jl.debit_lc, jl.credit_lc
         FROM fin_journal_entry_lines jl
         JOIN fin_journal_entries je ON je.trans_id = jl.trans_id AND je.company_id = jl.company_id
         WHERE jl.company_id = $1 AND jl.account_id = $2
           AND NOT EXISTS (
             SELECT 1 FROM bnk_external_reconciliation_lines erl
             JOIN bnk_external_reconciliations er ON er.ext_recon_num = erl.ext_recon_num
             WHERE erl.company_id = $1 AND erl.je_trans_id = jl.trans_id AND erl.je_line_id = jl.line_id AND er.is_cancelled = FALSE
           )
         ORDER BY je.posting_date DESC LIMIT 100`,
        [ctx.companyId, Number(hb.gl_account_id)]
      );
      const bankLines = await client.query(
        `SELECT * FROM bnk_bank_statement_lines
         WHERE company_id = $1 AND house_bank_id = $2 AND ext_recon_num IS NULL
         ORDER BY transaction_date DESC LIMIT 100`,
        [ctx.companyId, houseBankId]
      );
      return {
        houseBank: this.mapHouseBank(hb),
        glBookLines: bookLines.rows.map((r) => ({
          transId: Number(r.trans_id),
          lineId: Number(r.line_id),
          postingDate: isoDate(r.posting_date),
          memo: String(r.memo ?? ''),
          debitLc: String(r.debit_lc),
          creditLc: String(r.credit_lc),
        })),
        statementLines: bankLines.rows.map((r) => ({
          statementLineId: Number(r.statement_line_id),
          transactionDate: isoDate(r.transaction_date),
          reference: r.reference ? String(r.reference) : null,
          memo: r.memo ? String(r.memo) : null,
          debitAmtDoc: String(r.debit_amt_doc),
          creditAmtDoc: String(r.credit_amt_doc),
        })),
      };
    });
  }

  async executeExternalReconciliation(
    ctx: Mod02Context,
    input: {
      houseBankId: number;
      reconDate: string;
      reconType?: 'MANUAL' | 'AUTOMATIC';
      glLines: Array<{ transId: number; lineId: number; signedAmount: number | string }>;
      statementLineIds?: number[];
    }
  ): Promise<{ extReconNum: number; totalReconciledDoc: string }> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const hbRes = await client.query(
        `SELECT * FROM bnk_house_bank_accounts WHERE company_id = $1 AND house_bank_id = $2`,
        [ctx.companyId, input.houseBankId]
      );
      if (!hbRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_HOUSE_BANK_NOT_FOUND', `Cuenta propia #${input.houseBankId} no encontrada.`);
      }
      const hb = hbRes.rows[0];
      let bookSum = ErpDecimal.zero(2);
      for (const gl of input.glLines) {
        bookSum = bookSum.add(ErpDecimal.from(gl.signedAmount, 2));
      }
      let stmtSum = ErpDecimal.zero(2);
      const stmtRows: Array<Record<string, unknown>> = [];
      for (const slId of input.statementLineIds ?? []) {
        const sRes = await client.query(
          `SELECT * FROM bnk_bank_statement_lines WHERE company_id = $1 AND statement_line_id = $2 FOR UPDATE`,
          [ctx.companyId, slId]
        );
        if (!sRes.rows.length) {
          throw new Mod08ApiError(404, 'BNK_NOT_FOUND', `Línea extracto #${slId} no encontrada.`);
        }
        const sl = sRes.rows[0];
        if (sl.ext_recon_num !== null) {
          throw new Mod08ApiError(409, 'BNK_LINE_ALREADY_RECONCILED', `Línea #${slId} ya conciliada.`);
        }
        const net = ErpDecimal.from(String(sl.credit_amt_doc), 2).sub(ErpDecimal.from(String(sl.debit_amt_doc), 2));
        stmtSum = stmtSum.add(net);
        stmtRows.push(sl);
      }

      if (input.statementLineIds?.length && !bookSum.sub(stmtSum).abs().lte(ErpDecimal.from('0.01', 2))) {
        throw new Mod08ApiError(
          422,
          'BNK_RECON_DIFFERENCE',
          `Diferencia entre Libro Mayor (${bookSum.toFixed(2)}) y Extracto (${stmtSum.toFixed(2)}).`
        );
      }

      const recHdr = await client.query(
        `INSERT INTO bnk_external_reconciliations (
           company_id, house_bank_id, gl_account_id, recon_date, recon_type, total_reconciled_doc, created_by
         ) VALUES ($1, $2, $3, $4::DATE, $5, $6, $7)
         RETURNING ext_recon_num`,
        [
          ctx.companyId,
          input.houseBankId,
          Number(hb.gl_account_id),
          input.reconDate,
          input.reconType ?? 'MANUAL',
          bookSum.abs().toFixed(4),
          ctx.userId,
        ]
      );
      const extReconNum = Number(recHdr.rows[0].ext_recon_num);
      let seq = 1;
      for (const gl of input.glLines) {
        await client.query(
          `INSERT INTO bnk_external_reconciliation_lines (
             ext_recon_num, line_seq, company_id, source_side, je_trans_id, je_line_id, amount_doc
           ) VALUES ($1, $2, $3, 'GL_BOOK', $4, $5, $6)`,
          [extReconNum, seq++, ctx.companyId, gl.transId, gl.lineId, ErpDecimal.from(gl.signedAmount, 2).toFixed(4)]
        );
      }
      for (const sl of stmtRows) {
        const net = ErpDecimal.from(String(sl.credit_amt_doc), 2).sub(ErpDecimal.from(String(sl.debit_amt_doc), 2));
        await client.query(
          `INSERT INTO bnk_external_reconciliation_lines (
             ext_recon_num, line_seq, company_id, source_side, statement_line_id, amount_doc
           ) VALUES ($1, $2, $3, 'BANK_STATEMENT', $4, $5)`,
          [extReconNum, seq++, ctx.companyId, Number(sl.statement_line_id), net.toFixed(4)]
        );
        await client.query(
          `UPDATE bnk_bank_statement_lines SET ext_recon_num = $3, matching_status = 'MATCHED'
           WHERE company_id = $1 AND statement_line_id = $2`,
          [ctx.companyId, Number(sl.statement_line_id), extReconNum]
        );
      }
      return { extReconNum, totalReconciledDoc: bookSum.abs().toFixed(2) };
    });
  }

  async cancelExternalReconciliation(ctx: Mod02Context, extReconNum: number): Promise<{ extReconNum: number; cancelled: boolean }> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const upd = await client.query(
        `UPDATE bnk_external_reconciliations SET is_cancelled = TRUE
         WHERE company_id = $1 AND ext_recon_num = $2 AND is_cancelled = FALSE
         RETURNING ext_recon_num`,
        [ctx.companyId, extReconNum]
      );
      if (!upd.rows.length) {
        throw new Mod08ApiError(404, 'BNK_NOT_FOUND', `Conciliación externa #${extReconNum} no encontrada o ya cancelada.`);
      }
      await client.query(
        `UPDATE bnk_bank_statement_lines
         SET ext_recon_num = NULL,
             matching_status = 'UNMATCHED'
         WHERE company_id = $1 AND ext_recon_num = $2`,
        [ctx.companyId, extReconNum]
      );
      return { extReconNum, cancelled: true };
    });
  }

  // --------------------------------------------------------------------------
  // Bills of Exchange (ObjType 182)
  // --------------------------------------------------------------------------
  async manageBillOfExchange(
    ctx: Mod02Context,
    boeKey: number,
    input: {
      action: 'SEND' | 'DEPOSIT' | 'PAY' | 'FAIL' | 'CANCEL';
      postingDate: string;
      houseBankId?: number | null;
      depositType?: 'COLLECTION' | 'DISCOUNTED';
    }
  ): Promise<Record<string, unknown>> {
    await this.ensureCompanyBankingBootstrapped(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const bRes = await client.query(
        `SELECT * FROM bnk_bills_of_exchange WHERE company_id = $1 AND boe_key = $2 FOR UPDATE`,
        [ctx.companyId, boeKey]
      );
      if (!bRes.rows.length) {
        throw new Mod08ApiError(404, 'BNK_NOT_FOUND', `Letra de cambio #${boeKey} no encontrada.`);
      }
      const boe = bRes.rows[0];
      await assertPeriodOpenInTx(client, ctx.companyId, input.postingDate, ctx.userId);
      const amtLc = ErpDecimal.from(String(boe.amount_lc), 2);
      const isIn = String(boe.direction) === 'INCOMING';
      const boeAcct = isIn ? '1.1.03.001' : '2.1.03.001';

      let hbAcct = '1.1.01.001';
      const targetHbId = input.houseBankId ?? (boe.house_bank_id !== null ? Number(boe.house_bank_id) : null);
      if (targetHbId) {
        const hbRes = await client.query(
          `SELECT gl_account_code FROM bnk_house_bank_accounts WHERE company_id = $1 AND house_bank_id = $2`,
          [ctx.companyId, targetHbId]
        );
        if (hbRes.rows.length) hbAcct = String(hbRes.rows[0].gl_account_code);
      }

      const nextStatusMap: Record<string, string> = {
        SEND: 'SENT',
        DEPOSIT: 'DEPOSITED',
        PAY: 'PAID',
        FAIL: 'FAILED',
        CANCEL: 'CANCELLED',
      };
      const nextStatus = nextStatusMap[input.action];
      let jeId: number | null = boe.last_journal_entry_id !== null ? Number(boe.last_journal_entry_id) : null;

      if (input.action === 'PAY') {
        const je = await this.postBalancedJeInTx(
          client,
          ctx,
          {
            transType: 182,
            postingDate: input.postingDate,
            dueDate: input.postingDate,
            taxDate: input.postingDate,
            memo: `Liquidación Letra #${boe.boe_num}`,
            lines: isIn
              ? [
                  { accountCode: hbAcct, debitLC: amtLc.toFixed(2) },
                  { accountCode: boeAcct, bpId: Number(boe.bp_id), creditLC: amtLc.toFixed(2) },
                ]
              : [
                  { accountCode: boeAcct, bpId: Number(boe.bp_id), debitLC: amtLc.toFixed(2) },
                  { accountCode: hbAcct, creditLC: amtLc.toFixed(2) },
                ],
          },
          { bypassBudgetCheck: true, sourceObjType: 182, sourceDocEntry: boeKey }
        );
        jeId = je.transId;
        await client.query(
          `UPDATE bp_master SET account_balance_lc = balance_lc WHERE company_id = $1 AND bp_id = $2`,
          [ctx.companyId, Number(boe.bp_id)]
        );
      }

      const upd = await client.query(
        `UPDATE bnk_bills_of_exchange
         SET status = $3,
             house_bank_id = COALESCE($4, house_bank_id),
             deposit_type = COALESCE($5, deposit_type),
             last_journal_entry_id = COALESCE($6, last_journal_entry_id),
             updated_at = NOW(), version = version + 1
         WHERE company_id = $1 AND boe_key = $2
         RETURNING *`,
        [ctx.companyId, boeKey, nextStatus, targetHbId, input.depositType ?? null, jeId]
      );
      return upd.rows[0];
    });
  }

  // --------------------------------------------------------------------------
  // Banking Reports: Cash Flow Forecast (Levels 1..7), NIC 7, Bank Recon, Checks
  // --------------------------------------------------------------------------
  async runBankingReport(
    ctx: Mod02Context,
    type: 'cash-flow-forecast' | 'cash-flow-statement' | 'bank-reconciliation' | 'check-register',
    params?: { securityLevel?: number; houseBankId?: number | null }
  ): Promise<Record<string, unknown>> {
    await this.ensureSeedData(ctx);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (type === 'cash-flow-forecast') {
        const level = Math.min(Math.max(Number(params?.securityLevel ?? 5), 1), 7);
        const rows: Array<{ level: number; source: string; inflowLc: string; outflowLc: string }> = [];

        const cashRes = await client.query(
          `SELECT COALESCE(SUM(balance_lc), 0)::NUMERIC(19,2) AS bal
           FROM fin_chart_of_accounts WHERE company_id = $1 AND is_cash_account = TRUE AND account_code <> '1.1.01.050'`,
          [ctx.companyId]
        );
        rows.push({ level: 1, source: 'Nivel 1 — Caja y Cuentas Bancarias', inflowLc: String(cashRes.rows[0].bal), outflowLc: '0.00' });

        if (level >= 2) {
          const chkInRes = await client.query(
            `SELECT COALESCE(SUM(check_sum_lc), 0)::NUMERIC(19,2) AS tot FROM bnk_received_checks WHERE company_id = $1 AND status IN ('IN_HAND', 'DEPOSITED_POSTDATED')`,
            [ctx.companyId]
          );
          const chkOutRes = await client.query(
            `SELECT COALESCE(SUM(check_sum_lc), 0)::NUMERIC(19,2) AS tot FROM bnk_issued_checks WHERE company_id = $1 AND status IN ('ISSUED', 'PRINTED')`,
            [ctx.companyId]
          );
          rows.push({
            level: 2,
            source: 'Nivel 2 — Cheques Diferidos y Vouchers',
            inflowLc: String(chkInRes.rows[0].tot),
            outflowLc: String(chkOutRes.rows[0].tot),
          });
        }

        if (level >= 3) {
          const arOpen = (await tableExistsInTx(client, 'sls_invoices'))
            ? await client.query(`SELECT COALESCE(SUM(open_amount_lc), 0)::NUMERIC(19,2) AS tot FROM sls_invoices WHERE company_id = $1 AND doc_status = 'OPEN'`, [ctx.companyId])
            : { rows: [{ tot: '0.00' }] };
          const apOpen = (await tableExistsInTx(client, 'pur_invoices'))
            ? await client.query(`SELECT COALESCE(SUM(total_lc - paid_to_date_lc), 0)::NUMERIC(19,2) AS tot FROM pur_invoices WHERE company_id = $1 AND doc_status = 'OPEN'`, [ctx.companyId])
            : { rows: [{ tot: '0.00' }] };
          rows.push({
            level: 3,
            source: 'Nivel 3 — Facturas CxC y CxP Abiertas',
            inflowLc: String(arOpen.rows[0].tot),
            outflowLc: String(apOpen.rows[0].tot),
          });
        }

        if (level >= 4) {
          const soOpen = (await tableExistsInTx(client, 'sls_orders'))
            ? await client.query(`SELECT COALESCE(SUM(doc_total_lc), 0)::NUMERIC(19,2) AS tot FROM sls_orders WHERE company_id = $1 AND doc_status = 'OPEN'`, [ctx.companyId])
            : { rows: [{ tot: '0.00' }] };
          const poOpen = (await tableExistsInTx(client, 'pur_orders'))
            ? await client.query(`SELECT COALESCE(SUM(total_lc), 0)::NUMERIC(19,2) AS tot FROM pur_orders WHERE company_id = $1 AND doc_status = 'OPEN'`, [ctx.companyId])
            : { rows: [{ tot: '0.00' }] };
          rows.push({
            level: 4,
            source: 'Nivel 4 — Órdenes de Venta y Compra Abiertas',
            inflowLc: String(soOpen.rows[0].tot),
            outflowLc: String(poOpen.rows[0].tot),
          });
        }

        let netProjected = ErpDecimal.zero(2);
        for (const r of rows) {
          netProjected = netProjected.add(ErpDecimal.from(r.inflowLc, 2)).sub(ErpDecimal.from(r.outflowLc, 2));
        }

        return {
          reportType: type,
          securityLevel: level,
          rows,
          netProjectedLiquidityLc: netProjected.toFixed(2),
        };
      }

      if (type === 'cash-flow-statement') {
        const res = await client.query(
          `SELECT COALESCE(c.category, 'OPERATING') AS category,
                  COALESCE(c.name, 'Flujo General de Efectivo') AS line_name,
                  SUM(CASE WHEN p.direction = 'INCOMING' THEN p.doc_total_lc ELSE 0 END)::NUMERIC(19,2) AS inflows_lc,
                  SUM(CASE WHEN p.direction = 'OUTGOING' THEN p.doc_total_lc ELSE 0 END)::NUMERIC(19,2) AS outflows_lc
           FROM bnk_payments p
           LEFT JOIN bnk_cash_flow_line_items c ON c.cfw_id = p.cfw_id
           WHERE p.company_id = $1 AND p.doc_status = 'POSTED'
           GROUP BY 1, 2
           ORDER BY 1, 2`,
          [ctx.companyId]
        );
        return { reportType: type, lines: res.rows };
      }

      if (type === 'bank-reconciliation') {
        const hbRes = await client.query(
          `SELECT h.*, a.balance_lc AS gl_book_balance_lc
           FROM bnk_house_bank_accounts h
           JOIN fin_chart_of_accounts a ON a.company_id = h.company_id AND a.account_id = h.gl_account_id
           WHERE h.company_id = $1`,
          [ctx.companyId]
        );
        return {
          reportType: type,
          accounts: hbRes.rows.map((r) => ({
            houseBankId: Number(r.house_bank_id),
            accountName: String(r.account_name),
            glAccountCode: String(r.gl_account_code),
            glBookBalanceLc: String(r.gl_book_balance_lc),
            lastStatementBalLc: String(r.last_statement_bal_lc),
            differenceLc: ErpDecimal.from(String(r.gl_book_balance_lc), 2)
              .sub(ErpDecimal.from(String(r.last_statement_bal_lc), 2))
              .toFixed(2),
          })),
        };
      }

      // check-register
      const recRes = await client.query(
        `SELECT * FROM bnk_received_checks WHERE company_id = $1 ORDER BY due_date ASC`,
        [ctx.companyId]
      );
      const issRes = await client.query(
        `SELECT * FROM bnk_issued_checks WHERE company_id = $1 ORDER BY due_date ASC`,
        [ctx.companyId]
      );
      return {
        reportType: type,
        receivedChecks: recRes.rows.map((r) => this.mapReceivedCheck(r)),
        issuedChecks: issRes.rows.map((r) => this.mapIssuedCheck(r)),
      };
    });
  }
}
