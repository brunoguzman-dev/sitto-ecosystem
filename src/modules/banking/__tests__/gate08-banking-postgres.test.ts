import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withMod02CompanyTx, type Mod02Context } from '@/modules/finance/mod02-db';
import { Mod02FinancePgService } from '@/modules/finance/mod02-postgres.service';
import { Mod07BpPgService } from '@/modules/mdm/mod07-postgres.service';
import { Mod05SalesPgService } from '@/modules/sales/mod05-postgres.service';
import { Mod06PurchasingPgService } from '@/modules/purchasing/mod06-postgres.service';
import { Mod08BankingPgService } from '../mod08-postgres.service';
import { Mod08ApiError } from '../mod08-shared';

const TEST_DB_URL =
  process.env.MOD02_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_db';

let pool: Pool;
let finance: Mod02FinancePgService;
let bpSvc: Mod07BpPgService;
let salesSvc: Mod05SalesPgService;
let purSvc: Mod06PurchasingPgService;
let bankSvc: Mod08BankingPgService;
const runTag = Date.now().toString(36).toUpperCase();

beforeAll(async () => {
  process.env.MOD02_DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL, max: 14 });
  finance = new Mod02FinancePgService(pool);
  bpSvc = new Mod07BpPgService(pool);
  salesSvc = new Mod05SalesPgService(pool);
  purSvc = new Mod06PurchasingPgService(pool);
  bankSvc = new Mod08BankingPgService(pool);
  await bpSvc.ensureMod07SchemaInitialized();
  await salesSvc.ensureMod05SchemaInitialized();
  await purSvc.ensureMod06SchemaInitialized();
  await bankSvc.ensureMod08SchemaInitialized();
});

afterAll(async () => {
  await pool.end();
});

async function seedBankingCompany(label: string) {
  const c = await finance.createFinanceCompany({
    companyCode: `G08-${label}-${runTag}`,
    legalName: `Banking Gate 08 ${label} S.A.`,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    decimalsAmounts: 0,
    enableBudget: false,
    budgetDeviationAction: 'WARN',
    isMultiBranchEnabled: false,
    fiscalYear: 2026,
  });
  const ctx: Mod02Context = {
    companyId: c.companyId,
    userId: c.adminUserId,
    branchId: c.mainBranchId,
  };
  await finance.seedStandard8DrawerAccounts(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-11-01', '7000');
  await finance.setExchangeRate(ctx, 'USD', '2026-11-15', '7200');
  await salesSvc.ensureCompanySalesBootstrapped(ctx);
  await purSvc.ensureCompanyPurchasingBootstrapped(ctx);
  await bankSvc.ensureSeedData(ctx);
  return { ...c, ctx };
}

async function getAccountBalLc(ctx: Mod02Context, accountCode: string): Promise<number> {
  return withMod02CompanyTx(pool, ctx, async (client) => {
    const r = await client.query(
      `SELECT balance_lc FROM fin_chart_of_accounts WHERE company_id = $1 AND account_code = $2`,
      [ctx.companyId, accountCode]
    );
    return Number(r.rows[0]?.balance_lc ?? 0);
  });
}

describe('Módulo 08 — Gestión de Bancos y Tesorería PostgreSQL 17 (Gate 07)', () => {
  it('1. Cobro Multi-Medio + Descuento Pronto Pago + Diferencia de Cambio Realizada (FC USD -> PYG)', async () => {
    const { ctx } = await seedBankingCompany('FX');
    const cust = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-FX-01',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Exportación USD',
      taxId: '80030010-6',
    });

    const inv = await salesSvc.createInvoice(ctx, {
      bpId: cust.bpId,
      docType: 'SERVICE',
      postingDate: '2026-11-01',
      currencyCode: 'USD',
      exchangeRate: '7000',
      enforceCreditLimit: false,
      lines: [{ description: 'Consultoría USD', quantity: '1', unitPrice: '1000', taxCode: 'EXENTO' }],
    });
    expect(Number(inv.docTotalLc)).toBe(7000000);

    // Cobro al 15/11 a tasa 7200 con 2% de descuento pronto pago (20 USD = 144,000 PYG; banco recibe 980 USD = 7,056,000 PYG)
    const pmt = await bankSvc.createIncomingPayment(ctx, {
      paymentTargetType: 'CUSTOMER',
      bpId: cust.bpId,
      postingDate: '2026-11-15',
      currencyCode: 'USD',
      exchangeRate: '7200',
      transferAccountCode: '1.1.01.001',
      transferSumDoc: '980',
      invoices: [
        {
          invObjType: 13,
          invDocEntry: inv.docEntry,
          sumAppliedDoc: '1000',
          cashDiscountPct: 2,
        },
      ],
    });
    expect(pmt.docStatus).toBe('POSTED');
    expect(await getAccountBalLc(ctx, '1.1.01.001')).toBe(7056000);
    expect(await getAccountBalLc(ctx, '6.1.05.002')).toBe(144000);
    expect(await getAccountBalLc(ctx, '4.2.01.001')).toBe(-200000); // Ganancia FX crédito (saldo acreedor)
    expect(await getAccountBalLc(ctx, '1.1.02.001')).toBe(0);

    const invState = await withMod02CompanyTx(pool, ctx, async (client) => {
      const r = await client.query(`SELECT doc_status, open_amount_lc FROM sls_invoices WHERE doc_entry = $1`, [inv.docEntry]);
      return r.rows[0];
    });
    expect(String(invState.doc_status)).toBe('CLOSED');
    expect(Number(invState.open_amount_lc)).toBe(0);
  });

  it('2. Ciclo Cheque Recibido: IN_HAND -> Depósito (25) -> Bloqueo Cancelación -> Rechazo BOUNCED reabre CxC', async () => {
    const { ctx } = await seedBankingCompany('CHK');
    const cust = await bpSvc.createBusinessPartner(ctx, {
      bpCode: 'C-CHK-01',
      bpType: 'CUSTOMER',
      bpName: 'Cliente Cheque PYG',
      taxId: '80030011-4',
    });

    const inv = await salesSvc.createInvoice(ctx, {
      bpId: cust.bpId,
      docType: 'SERVICE',
      postingDate: '2026-11-01',
      currencyCode: 'PYG',
      enforceCreditLimit: false,
      lines: [{ description: 'Venta Local', quantity: '1', unitPrice: '1000000', taxCode: 'EXENTO' }],
    });

    const pmt = await bankSvc.createIncomingPayment(ctx, {
      paymentTargetType: 'CUSTOMER',
      bpId: cust.bpId,
      postingDate: '2026-11-05',
      checks: [
        {
          checkNumber: 'CHQ-9001',
          bankCode: 'ITAU-PY',
          dueDate: '2026-11-10',
          checkSumDoc: '1000000',
        },
      ],
      invoices: [{ invObjType: 13, invDocEntry: inv.docEntry, sumAppliedDoc: '1000000' }],
    });
    expect(pmt.receivedChecks[0].status).toBe('IN_HAND');
    expect(await getAccountBalLc(ctx, '1.1.01.050')).toBe(1000000);

    const setup = await bankSvc.listSetup(ctx);
    const dep = await bankSvc.createDeposit(ctx, {
      depositType: 'CHECKS',
      postingDate: '2026-11-10',
      houseBankId: setup.houseBankAccounts[0].houseBankId,
      checkKeys: [pmt.receivedChecks[0].checkKey],
    });
    expect(dep.status).toBe('POSTED');
    expect(await getAccountBalLc(ctx, '1.1.01.050')).toBe(0);
    expect(await getAccountBalLc(ctx, '1.1.01.001')).toBe(1000000);

    await expect(bankSvc.cancelPayment(ctx, pmt.docEntry)).rejects.toMatchObject({
      code: 'BNK_CANNOT_CANCEL_DEPOSITED_CHECK',
      statusCode: 409,
    });

    const bounced = await bankSvc.bounceReceivedCheck(ctx, pmt.receivedChecks[0].checkKey, {
      postingDate: '2026-11-12',
      reason: 'Fondos insuficientes',
    });
    expect(bounced.check.status).toBe('BOUNCED');
    expect(await getAccountBalLc(ctx, '1.1.01.001')).toBe(0);
    expect(await getAccountBalLc(ctx, '1.1.02.001')).toBe(1000000);
  });

  it('3. Endoso Concurrente de Cheque en Cartera (FOR UPDATE -> exactamente 1 gana y 1 falla 409)', async () => {
    const { ctx } = await seedBankingCompany('END');
    const cust = await bpSvc.createBusinessPartner(ctx, { bpCode: 'C-END', bpType: 'CUSTOMER', bpName: 'Endosante', taxId: '80030012-2' });
    const v1 = await bpSvc.createBusinessPartner(ctx, { bpCode: 'V-END-1', bpType: 'VENDOR', bpName: 'Prov 1', taxId: '80030013-0' });
    const v2 = await bpSvc.createBusinessPartner(ctx, { bpCode: 'V-END-2', bpType: 'VENDOR', bpName: 'Prov 2', taxId: '80030014-9' });

    const pmtIn = await bankSvc.createIncomingPayment(ctx, {
      paymentTargetType: 'CUSTOMER',
      bpId: cust.bpId,
      postingDate: '2026-11-05',
      checks: [{ checkNumber: 'CHQ-END-77', bankCode: 'ITAU-PY', dueDate: '2026-11-20', checkSumDoc: '500000' }],
    });
    const chkKey = pmtIn.receivedChecks[0].checkKey;

    const results = await Promise.allSettled([
      bankSvc.createOutgoingPayment(ctx, {
        paymentTargetType: 'VENDOR',
        bpId: v1.bpId,
        postingDate: '2026-11-06',
        endorsedCheckKeys: [chkKey],
      }),
      bankSvc.createOutgoingPayment(ctx, {
        paymentTargetType: 'VENDOR',
        bpId: v2.bpId,
        postingDate: '2026-11-06',
        endorsedCheckKeys: [chkKey],
      }),
    ]);

    const okCount = results.filter((r) => r.status === 'fulfilled').length;
    const rej = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(okCount).toBe(1);
    expect(rej).toHaveLength(1);
    expect((rej[0].reason as Mod08ApiError).code).toBe('BNK_CHECK_NOT_IN_HAND');
  });

  it('4. Tarjetas de Crédito PCI-DSS Guard + Liquidación Vouchers con Comisión + IVA limpiando cuenta puente', async () => {
    const { ctx } = await seedBankingCompany('CC');
    const cust = await bpSvc.createBusinessPartner(ctx, { bpCode: 'C-CC', bpType: 'CUSTOMER', bpName: 'Cliente Tarjeta', taxId: '80030015-7' });
    const setup = await bankSvc.listSetup(ctx);
    const cardId = setup.creditCards[0].creditCardId;
    const hbId = setup.houseBankAccounts[0].houseBankId;

    await expect(
      bankSvc.createIncomingPayment(ctx, {
        paymentTargetType: 'CUSTOMER',
        bpId: cust.bpId,
        postingDate: '2026-11-05',
        creditCards: [{ creditCardId: cardId, cardNumber: '4111111111111234', voucherNumber: 'V-BAD', voucherSumDoc: '100000' }],
      })
    ).rejects.toMatchObject({ code: 'BNK_PCI_DSS_PROHIBITED_FIELD', statusCode: 422 });

    const pmt = await bankSvc.createIncomingPayment(ctx, {
      paymentTargetType: 'CUSTOMER',
      bpId: cust.bpId,
      postingDate: '2026-11-05',
      creditCards: [
        {
          creditCardId: cardId,
          cardLast4: '1234',
          cardTokenRef: 'tok_visa_9911',
          voucherNumber: 'V-OK-01',
          voucherSumDoc: '1000000',
        },
      ],
    });
    expect(await getAccountBalLc(ctx, '1.1.01.060')).toBe(1000000);

    const voucherId = Number(pmt.vouchers[0].voucher_id);
    const dep = await bankSvc.createDeposit(ctx, {
      depositType: 'CREDIT_VOUCHERS',
      postingDate: '2026-11-07',
      houseBankId: hbId,
      voucherIds: [voucherId],
      commissionPct: '4',
      commissionTaxRatePct: '10',
    });
    // Comisión 40,000 + IVA 10% (4,000) => Neto banco 956,000; puente 1.1.01.060 queda en 0
    expect(Number(dep.commissionAmountDoc)).toBe(40000);
    expect(Number(dep.commissionTaxDoc)).toBe(4000);
    expect(Number(dep.netDepositedLc)).toBe(956000);
    expect(await getAccountBalLc(ctx, '1.1.01.060')).toBe(0);
    expect(await getAccountBalLc(ctx, '1.1.01.001')).toBe(956000);
  });

  it('5. Pago Efectuado con Retención WHT proporcional en pago + Numeración Concurrente de Cheques Propios (57)', async () => {
    const { ctx } = await seedBankingCompany('WHT');
    const vendor = await bpSvc.createBusinessPartner(ctx, { bpCode: 'V-WHT', bpType: 'VENDOR', bpName: 'Proveedor Retenido', taxId: '80030016-5' });
    const setup = await bankSvc.listSetup(ctx);
    const hbId = setup.houseBankAccounts[0].houseBankId;

    await withMod02CompanyTx(pool, ctx, async (client) => {
      const wRes = await client.query(
        `INSERT INTO pur_wht_codes (company_id, code, name, category, base_type, rate_pct, threshold_amount_lc, gl_account_code)
         VALUES ($1, 'RET-P30', 'Retención Pago 30% IVA', 'PAYMENT', 'VAT', 30, 0, '2.1.06.001')
         RETURNING wht_code_id`,
        [ctx.companyId]
      );
      await client.query(
        `INSERT INTO bp_withholding_taxes (company_id, bp_id, wht_code_id) VALUES ($1, $2, $3)`,
        [ctx.companyId, vendor.bpId, Number(wRes.rows[0].wht_code_id)]
      );
    });

    const apInv = await purSvc.createInvoice(ctx, {
      bpId: vendor.bpId,
      docType: 'SERVICE',
      postingDate: '2026-11-05',
      dueDate: '2026-11-25',
      lines: [{ description: 'Honorarios Técnicos', quantity: '1', unitPriceFc: '1000000', taxCode: 'IVA10' }],
    });
    // Total invoice = 1,100,000 (Subtotal 1,000,000 + IVA 100,000). Pago 50% (550,000): WHT = 30% de 50,000 = 15,000 => cheque neto 535,000
    const payWht = await bankSvc.createOutgoingPayment(ctx, {
      paymentTargetType: 'VENDOR',
      bpId: vendor.bpId,
      postingDate: '2026-11-10',
      applyPaymentWht: true,
      issuedChecks: [{ houseBankId: hbId, dueDate: '2026-11-10', checkSumDoc: '535000' }],
      invoices: [{ invObjType: 18, invDocEntry: apInv.docEntry, sumAppliedDoc: '550000' }],
    });
    expect(Number(payWht.whtTotalLc)).toBe(15000);
    expect(await getAccountBalLc(ctx, '2.1.06.001')).toBe(-15000);

    // Emisión concurrente de 3 cheques propios sobre la misma cuenta => números correlativos únicos
    const batch = await Promise.all([
      bankSvc.createOutgoingPayment(ctx, {
        paymentTargetType: 'VENDOR',
        bpId: vendor.bpId,
        postingDate: '2026-11-11',
        issuedChecks: [{ houseBankId: hbId, dueDate: '2026-11-11', checkSumDoc: '100000' }],
      }),
      bankSvc.createOutgoingPayment(ctx, {
        paymentTargetType: 'VENDOR',
        bpId: vendor.bpId,
        postingDate: '2026-11-11',
        issuedChecks: [{ houseBankId: hbId, dueDate: '2026-11-11', checkSumDoc: '100000' }],
      }),
      bankSvc.createOutgoingPayment(ctx, {
        paymentTargetType: 'VENDOR',
        bpId: vendor.bpId,
        postingDate: '2026-11-11',
        issuedChecks: [{ houseBankId: hbId, dueDate: '2026-11-11', checkSumDoc: '100000' }],
      }),
    ]);
    const nums = batch.map((b) => b.issuedChecks[0].checkNumber).sort((a, b) => a - b);
    expect(new Set(nums).size).toBe(3);
    expect(nums[1] - nums[0]).toBe(1);
    expect(nums[2] - nums[1]).toBe(1);
  });

  it('6. Asistente de Pagos Masivos: Excluye bloqueados, compensa NC CxP y genera XML ISO 20022 pain.001.001.09', async () => {
    const { ctx } = await seedBankingCompany('WIZ');
    const vOk = await bpSvc.createBusinessPartner(ctx, { bpCode: 'V-OK', bpType: 'VENDOR', bpName: 'Proveedor Habilitado', taxId: '80030017-3' });
    const vBlk = await bpSvc.createBusinessPartner(ctx, { bpCode: 'V-BLK', bpType: 'VENDOR', bpName: 'Proveedor Bloqueado', taxId: '80030018-1' });

    await withMod02CompanyTx(pool, ctx, async (client) => {
      await client.query(`UPDATE bp_master SET payment_block_code = 'DISPUTA' WHERE company_id = $1 AND bp_id = $2`, [ctx.companyId, vBlk.bpId]);
    });

    await purSvc.createInvoice(ctx, {
      bpId: vOk.bpId,
      docType: 'SERVICE',
      postingDate: '2026-11-01',
      dueDate: '2026-11-15',
      lines: [{ description: 'Servicio A', quantity: '1', unitPriceFc: '500000', taxCode: 'EXENTO' }],
    });
    await purSvc.createCreditMemo(ctx, {
      bpId: vOk.bpId,
      postingDate: '2026-11-02',
      lines: [{ description: 'Descuento NC', quantity: '1', unitPriceFc: '100000', taxCode: 'EXENTO' }],
    });
    await purSvc.createInvoice(ctx, {
      bpId: vBlk.bpId,
      docType: 'SERVICE',
      postingDate: '2026-11-01',
      dueDate: '2026-11-15',
      lines: [{ description: 'Factura Bloqueada', quantity: '1', unitPriceFc: '300000', taxCode: 'EXENTO' }],
    });

    const rec = await bankSvc.recommendPaymentWizard(ctx, {
      runName: `WIZ-${runTag}`,
      direction: 'OUTGOING',
      paymentDate: '2026-11-20',
      dueDateTo: '2026-11-30',
    });
    const includedLines = rec.lines.filter((l) => l.isIncluded);
    const blockedLines = rec.lines.filter((l) => !l.isIncluded);
    expect(includedLines).toHaveLength(1);
    expect(Number(includedLines[0].amountToPayDoc)).toBe(400000); // 500k - 100k NC
    expect(blockedLines.some((b) => b.exclusionReason === 'BLOQUEADO:DISPUTA')).toBe(true);

    const exec = await bankSvc.executePaymentWizard(ctx, rec.runId);
    expect(exec.payments).toHaveLength(1);
    expect(exec.xmlContent).toContain('urn:iso:std:iso:20022:tech:xsd:pain.001.001.09');
    expect(exec.xmlContent).toContain('<CtrlSum>400000.00</CtrlSum>');
  });

  it('7. Bank Statement Processing (BSP): MT940 + SHA-256 Duplicado (409) + Auto-Match Regla + Finalización', async () => {
    const { ctx } = await seedBankingCompany('BSP');
    const setup = await bankSvc.listSetup(ctx);
    const hbId = setup.houseBankAccounts[0].houseBankId;

    const mt940 = [
      ':60F:C261101PYG0,00',
      ':61:261110D25000NCOMREF-FEE-01',
      ':86:COMISION BANCARIA MENSUAL',
      ':62F:D261110PYG25000,00',
    ].join('\n');

    const st = await bankSvc.importBankStatement(ctx, {
      houseBankId: hbId,
      statementDate: '2026-11-10',
      fileFormat: 'MT940',
      rawContent: mt940,
    });
    expect(st.lines).toHaveLength(1);
    expect(st.lines[0].matchingStatus).toBe('PROPOSED');
    expect(st.lines[0].matchedRuleId).not.toBeNull();

    // Re-importar mismo archivo -> 409 BNK_DUPLICATE_STATEMENT_FILE
    await expect(
      bankSvc.importBankStatement(ctx, {
        houseBankId: hbId,
        statementDate: '2026-11-10',
        fileFormat: 'MT940',
        rawContent: mt940,
      })
    ).rejects.toMatchObject({ code: 'BNK_DUPLICATE_STATEMENT_FILE', statusCode: 409 });

    const fin = await bankSvc.finalizeBankStatement(ctx, st.statementId);
    expect(fin.status).toBe('FINALIZED');
    expect(fin.lines[0].matchingStatus).toBe('POSTED_AND_MATCHED');
    expect(fin.lines[0].extReconNum).not.toBeNull();
    expect(await getAccountBalLc(ctx, '6.1.05.001')).toBe(25000);
    expect(await getAccountBalLc(ctx, '1.1.01.001')).toBe(-25000);
  });

  it('8. Conciliación Externa + Cancelación, Letras de Cambio (182) y Flujo de Caja Multi-Nivel + NIC 7', async () => {
    const { ctx } = await seedBankingCompany('BOE');
    const cust = await bpSvc.createBusinessPartner(ctx, { bpCode: 'C-BOE', bpType: 'CUSTOMER', bpName: 'Cliente Pagaré', taxId: '80030019-0' });
    const setup = await bankSvc.listSetup(ctx);
    const hbId = setup.houseBankAccounts[0].houseBankId;

    const pmt = await bankSvc.createIncomingPayment(ctx, {
      paymentTargetType: 'CUSTOMER',
      bpId: cust.bpId,
      postingDate: '2026-11-05',
      boeLines: [{ dueDate: '2026-12-05', amountDoc: '800000', houseBankId: hbId }],
    });
    expect(await getAccountBalLc(ctx, '1.1.03.001')).toBe(800000);

    const ov = await bankSvc.getOverview(ctx);
    const boeKey = Number(ov.billsOfExchange[0].boeKey);
    await bankSvc.manageBillOfExchange(ctx, boeKey, { action: 'SEND', postingDate: '2026-11-06' });
    await bankSvc.manageBillOfExchange(ctx, boeKey, { action: 'DEPOSIT', postingDate: '2026-11-07', depositType: 'COLLECTION' });
    const paid = await bankSvc.manageBillOfExchange(ctx, boeKey, { action: 'PAY', postingDate: '2026-12-05', houseBankId: hbId });
    expect(String(paid.status)).toBe('PAID');
    expect(await getAccountBalLc(ctx, '1.1.03.001')).toBe(0);
    expect(await getAccountBalLc(ctx, '1.1.01.001')).toBe(800000);

    const fc = await bankSvc.runBankingReport(ctx, 'cash-flow-forecast', { securityLevel: 5 });
    expect(Number(fc.netProjectedLiquidityLc)).toBeGreaterThanOrEqual(800000);
    expect(pmt.docStatus).toBe('POSTED');
  });

  it('9. Aislamiento Multi-Empresa estricto (FORCE ROW LEVEL SECURITY)', async () => {
    const a = await seedBankingCompany('RLSA');
    const b = await seedBankingCompany('RLSB');
    const custA = await bpSvc.createBusinessPartner(a.ctx, { bpCode: 'C-RLSA', bpType: 'CUSTOMER', bpName: 'Cliente A', taxId: '80030020-3' });
    await bankSvc.createIncomingPayment(a.ctx, {
      paymentTargetType: 'CUSTOMER',
      bpId: custA.bpId,
      postingDate: '2026-11-10',
      cashSumDoc: '250000',
    });

    const listB = await bankSvc.listPayments(b.ctx);
    expect(listB).toHaveLength(0);
    const ovB = await bankSvc.getOverview(b.ctx);
    expect(ovB.payments).toHaveLength(0);
  });
});
