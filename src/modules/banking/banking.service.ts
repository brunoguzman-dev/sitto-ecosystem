// ============================================================================
// SITTO ERP — MÓDULO 07: SERVICIO DE BANCOS Y TESORERÍA (GATE 07)
// House Banks, Pagos/Cobranzas (ObjType 24/46), Retención proporcional WHT,
// Descuentos, FX realizado, Cheques (ObjType 57 + Endoso + Rechazo),
// Depósitos (ObjType 25), Asistente ISO 20022 XML, Extractos BSP SHA-256
// y Flujo de Caja NIC 7 por Niveles de Seguridad.
// ============================================================================

import {
  AuditLedgerService,
  ErpDecimal,
  OutboxService,
  SAP_OBJ_TYPE,
  TenantModuleService,
  assertSafeMinorAmount,
  evaluateErpAuthorization,
  generateSecureId,
  type CurrencyCode,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type MinorUnitAmount,
  type TenantId,
  type UniversalJournalLineInput,
} from '@/erp/kernel';
import { AccountingService, FinanceAdvancedService, type JournalEntryRecord } from '@/modules/accounting';
import type { BusinessPartnerRecord } from '@/modules/mdm';
import type { PurchaseOrderRecord } from '@/modules/purchasing';
import type { SalesOrderRecord } from '@/modules/sales';
import type {
  BankCheckRecord,
  BankDepositResult,
  BankPaymentRecord,
  BankStatementLine,
  BankStatementRecord,
  CashFlowForecastReport,
  CashFlowSecurityBucket,
  HouseBankAccountRecord,
  PaymentCardInput,
  PaymentCheckInput,
  PaymentInvoiceAllocation,
  PaymentMeans,
  PaymentWizardOpenItem,
  PaymentWizardPartnerPlan,
  PaymentWizardRecommendation,
} from './types';

// SHA-256 puro TypeScript (portable en Node/Vitest y Browser/Next.js sin node:crypto)
function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  const W = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) W[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H)
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

function escapeXml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export class BankingService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;
  private readonly accounting: AccountingService;
  private readonly finance: FinanceAdvancedService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
    this.accounting = new AccountingService(driver);
    this.finance = new FinanceAdvancedService(driver);
  }

  private async assertAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'post' | 'void'
  ): Promise<void> {
    await this.modules.assertModuleEnabled(actor.tenantId, 'ACCOUNTING_INTERNAL');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'ACCOUNTING_INTERNAL',
      resource,
      action,
    });
    if (!auth.allowed) {
      throw new Error(
        auth.reason ?? `Sin autorización en Bancos/Tesorería (${resource}:${action}).`
      );
    }
  }

  private validateCardPciDss(card: PaymentCardInput): void {
    if (card.pan || card.cardNumber || card.cvv) {
      throw new Error(
        'BNK_PCI_CARD_DATA_FORBIDDEN: Por norma PCI-DSS está prohibido almacenar PAN completo o código CVV.'
      );
    }
    if (!/^\d{4}$/.test(card.last4.trim())) {
      throw new Error(
        'BNK_PCI_CARD_DATA_FORBIDDEN: Registre exactamente los 4 últimos dígitos (last4) de la tarjeta.'
      );
    }
    if (card.voucherCode.trim().length < 2) {
      throw new Error('Todo pago con tarjeta requiere número de voucher o comprobante POS.');
    }
  }

  // --------------------------------------------------------------------------
  // 1. CUENTAS DE BANCO PROPIO (HOUSE BANKS)
  // --------------------------------------------------------------------------

  async listHouseBankAccounts(tenantId: TenantId): Promise<HouseBankAccountRecord[]> {
    return this.driver
      .collection<HouseBankAccountRecord>('house_bank_accounts')
      .listByTenant(tenantId);
  }

  async createHouseBankAccount(params: {
    actor: ErpActorContext;
    bankCode: string;
    bankName: string;
    accountNumber: string;
    iban?: string;
    bic?: string;
    currency?: CurrencyCode;
    glAccountCode?: string;
    openingBookBalanceMinor?: MinorUnitAmount;
    nextCheckNumber?: number;
  }): Promise<HouseBankAccountRecord> {
    await this.assertAuthorized(params.actor, 'house_bank', 'create');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const nowUtc = new Date().toISOString();
    const record = await this.driver
      .collection<HouseBankAccountRecord>('house_bank_accounts')
      .insert({
        id: generateSecureId('hbk'),
        tenantId: params.actor.tenantId,
        bankCode: params.bankCode.trim().toUpperCase(),
        bankName: params.bankName.trim(),
        accountNumber: params.accountNumber.trim(),
        iban: params.iban?.trim() || undefined,
        bic: params.bic?.trim() || undefined,
        currency: params.currency ?? 'PYG',
        glAccountCode: params.glAccountCode?.trim() || '1.1.01',
        currentBookBalanceMinor: params.openingBookBalanceMinor ?? 0,
        nextCheckNumber: params.nextCheckNumber ?? 1001,
        active: true,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

    await this.audit.record({
      tenantId: params.actor.tenantId,
      actorUserId: params.actor.userId,
      module: 'ACCOUNTING_INTERNAL',
      entityType: 'HOUSE_BANK',
      entityId: record.id,
      action: 'CREATE_HOUSE_BANK',
      after: { bankCode: record.bankCode, accountNumber: record.accountNumber, currency: record.currency },
    });

    return record;
  }

  // --------------------------------------------------------------------------
  // 2. COBROS RECIBIDOS (OBJTYPE 24) Y PAGOS EFECTUADOS (OBJTYPE 46)
  // --------------------------------------------------------------------------

  async listPayments(tenantId: TenantId): Promise<BankPaymentRecord[]> {
    const all = await this.driver
      .collection<BankPaymentRecord>('bank_payments')
      .listByTenant(tenantId);
    return all.sort((a, b) => b.postingDateIso.localeCompare(a.postingDateIso));
  }

  async listChecks(tenantId: TenantId): Promise<BankCheckRecord[]> {
    return this.driver
      .collection<BankCheckRecord>('bank_checks')
      .listByTenant(tenantId);
  }

  private async adjustHouseBankBalance(
    tenantId: TenantId,
    houseBankAccountId: string,
    deltaMinor: number,
    advanceCheckCounter = false
  ): Promise<HouseBankAccountRecord> {
    const col = this.driver.collection<HouseBankAccountRecord>('house_bank_accounts');
    const hb = await col.findById(tenantId, houseBankAccountId);
    if (!hb || !hb.active) {
      throw new Error('Cuenta bancaria propia (House Bank) inexistente o inactiva.');
    }
    return col.updateWithVersion(
      {
        ...hb,
        currentBookBalanceMinor: hb.currentBookBalanceMinor + deltaMinor,
        nextCheckNumber: advanceCheckCounter ? hb.nextCheckNumber + 1 : hb.nextCheckNumber,
        updatedAtUtc: new Date().toISOString(),
      },
      hb.version
    );
  }

  async createIncomingPayment(params: {
    actor: ErpActorContext;
    partnerId: string;
    postingDateIso: string;
    currency?: CurrencyCode;
    docRate?: number;
    means: Exclude<PaymentMeans, 'ENDORSED_CHECK'>;
    houseBankAccountId?: string;
    transferReference?: string;
    onAccountMinor?: MinorUnitAmount;
    allocations?: PaymentInvoiceAllocation[];
    checks?: PaymentCheckInput[];
    card?: PaymentCardInput;
    whtDeductedMinor?: MinorUnitAmount;
    memo?: string;
  }): Promise<{ payment: BankPaymentRecord; checksCreated: BankCheckRecord[]; journalEntry: JournalEntryRecord }> {
    await this.assertAuthorized(params.actor, 'incoming_payment', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const bp = await this.driver
      .collection<BusinessPartnerRecord>('business_partners')
      .findById(params.actor.tenantId, params.partnerId);
    if (!bp || !bp.active) {
      throw new Error('Socio de Negocio cliente inexistente o inactivo.');
    }

    const currency = params.currency ?? 'PYG';
    const docRate = params.docRate ?? 1;
    const allocations = params.allocations ?? [];
    const checksInput = params.checks ?? [];
    const whtMinor = params.whtDeductedMinor ?? 0;

    let grossMinor = params.onAccountMinor ?? 0;
    let cashDiscountMinor = 0;
    for (const a of allocations) {
      grossMinor += a.appliedGrossMinor;
      cashDiscountMinor += a.cashDiscountMinor;
    }

    if (params.means === 'CARD') {
      if (!params.card) {
        throw new Error('Pago con tarjeta requiere datos PCI-safe (last4 + voucherCode).');
      }
      this.validateCardPciDss(params.card);
    }
    if (params.means === 'CHECK' && checksInput.length === 0) {
      throw new Error('Cobro con cheque requiere al menos un cheque recibido.');
    }

    const netPaidMinor =
      params.means === 'CHECK'
        ? checksInput.reduce((s, c) => s + c.amountMinor, 0)
        : Math.max(0, grossMinor - cashDiscountMinor - whtMinor);

    assertSafeMinorAmount(netPaidMinor, 'Monto neto cobrado');
    if (grossMinor <= 0 && netPaidMinor <= 0) {
      throw new Error('El cobro recibido debe tener un importe positivo.');
    }

    // Diferencia cambiaria realizada en PYG si hay tasa histórica distinta
    let realizedFxDiffMinor = 0;
    if (currency !== 'PYG') {
      for (const a of allocations) {
        if (a.historicalRate && a.historicalRate !== docRate) {
          const histLocal = ErpDecimal.fromMinorUnits(a.netAppliedMinor, currency, 8)
            .mul(a.historicalRate, 8)
            .toSafeMinorNumber('PYG', 'HALF_UP');
          const currLocal = ErpDecimal.fromMinorUnits(a.netAppliedMinor, currency, 8)
            .mul(docRate, 8)
            .toSafeMinorNumber('PYG', 'HALF_UP');
          realizedFxDiffMinor += currLocal - histLocal;
        }
      }
    }

    return this.driver.runInTransaction(async () => {
      const paymentCol = this.driver.collection<BankPaymentRecord>('bank_payments');
      const existingPayments = await paymentCol.listByTenant(params.actor.tenantId);
      const seq = existingPayments.filter((p) => p.paymentType === 'INCOMING').length + 1;
      const paymentNumber = `COB-${params.postingDateIso.slice(0, 4)}-${String(seq).padStart(6, '0')}`;

      let debitAccountCode = '1.1.01';
      if (params.means === 'CHECK' || params.means === 'CARD') {
        debitAccountCode = '1.1.04'; // Valores a Depositar / Vouchers en cartera
      } else if (params.houseBankAccountId) {
        const hb = await this.adjustHouseBankBalance(
          params.actor.tenantId,
          params.houseBankAccountId,
          netPaidMinor
        );
        debitAccountCode = hb.glAccountCode;
      }

      const totalCreditAr = netPaidMinor + cashDiscountMinor + whtMinor;
      const jeLines: UniversalJournalLineInput[] = [
        {
          accountCode: debitAccountCode,
          debitMinor: netPaidMinor,
          creditMinor: 0,
          currency,
          memo: `Cobro ${paymentNumber} (${params.means})`,
        },
      ];
      if (cashDiscountMinor > 0) {
        jeLines.push({
          accountCode: '5.2.05',
          debitMinor: cashDiscountMinor,
          creditMinor: 0,
          currency,
          memo: `Descuento pronto pago concedido ${paymentNumber}`,
        });
      }
      if (whtMinor > 0) {
        jeLines.push({
          accountCode: '1.1.05',
          debitMinor: whtMinor,
          creditMinor: 0,
          currency,
          memo: `Retención recibida en cobro ${paymentNumber}`,
        });
      }
      jeLines.push({
        accountCode: '1.1.02',
        partnerId: bp.id,
        debitMinor: 0,
        creditMinor: totalCreditAr,
        currency,
        memo:
          allocations.length === 0
            ? `Cobro a cuenta cliente ${bp.name}`
            : `Cancelación CxC ${bp.name}`,
      });

      const journalEntry = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'PMT_IN',
        sourceDocId: generateSecureId('pmtin'),
        memo: params.memo?.trim() || `Cobranza ${paymentNumber} — ${bp.name}`,
        lines: jeLines,
        isSalesDocument: true,
      });

      let fxJournalEntry: JournalEntryRecord | undefined;
      if (realizedFxDiffMinor !== 0) {
        const absFx = Math.abs(realizedFxDiffMinor);
        const isGain = realizedFxDiffMinor > 0;
        fxJournalEntry = await this.accounting.postJournalEntry({
          actor: params.actor,
          postingDateIso: params.postingDateIso,
          sourceDocType: 'FX_DIFF',
          sourceDocId: journalEntry.id,
          memo: `Diferencia cambiaria realizada en cobro ${paymentNumber}`,
          lines: isGain
            ? [
                { accountCode: '1.1.02', partnerId: bp.id, debitMinor: absFx, creditMinor: 0, currency: 'PYG' },
                { accountCode: '4.2.01', debitMinor: 0, creditMinor: absFx, currency: 'PYG' },
              ]
            : [
                { accountCode: '5.2.03', debitMinor: absFx, creditMinor: 0, currency: 'PYG' },
                { accountCode: '1.1.02', partnerId: bp.id, debitMinor: 0, creditMinor: absFx, currency: 'PYG' },
              ],
        });
      }

      const nowUtc = new Date().toISOString();
      const paymentId = generateSecureId('pay');
      const checkCol = this.driver.collection<BankCheckRecord>('bank_checks');
      const checksCreated: BankCheckRecord[] = [];
      for (const chk of checksInput) {
        const rec = await checkCol.insert({
          id: generateSecureId('chk'),
          tenantId: params.actor.tenantId,
          direction: 'RECEIVED',
          checkNumber: chk.checkNumber.trim(),
          bankCode: chk.bankCode?.trim() || 'EXTERNO',
          partnerId: bp.id,
          partnerName: bp.name,
          receiptPaymentId: paymentId,
          dueDateIso: chk.dueDateIso,
          currency,
          amountMinor: chk.amountMinor,
          status: 'IN_HAND',
          journalEntryId: journalEntry.id,
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });
        checksCreated.push(rec);
      }

      const payment = await paymentCol.insert({
        id: paymentId,
        tenantId: params.actor.tenantId,
        paymentNumber,
        sapObjType: SAP_OBJ_TYPE.INCOMING_PAYMENT,
        paymentType: 'INCOMING',
        partnerId: bp.id,
        partnerName: bp.name,
        postingDateIso: params.postingDateIso,
        currency,
        docRate,
        totalGrossMinor: grossMinor > 0 ? grossMinor : netPaidMinor,
        cashDiscountMinor,
        whtDeductedMinor: whtMinor,
        netPaidMinor,
        realizedFxDiffMinor,
        isOnAccount: allocations.length === 0,
        means: params.means,
        houseBankAccountId: params.houseBankAccountId,
        transferReference: params.transferReference?.trim() || undefined,
        cardLast4: params.card?.last4,
        cardVoucherCode: params.card?.voucherCode,
        allocations,
        checkIds: checksCreated.map((c) => c.id),
        journalEntryId: journalEntry.id,
        fxJournalEntryId: fxJournalEntry?.id,
        status: 'POSTED',
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'BANK_PAYMENT',
        aggregateId: payment.id,
        eventType: 'erp.banking.incoming_payment_posted',
        payload: { paymentNumber: payment.paymentNumber, netPaidMinor, currency },
      });

      return { payment, checksCreated, journalEntry };
    });
  }

  async createOutgoingPayment(params: {
    actor: ErpActorContext;
    partnerId: string;
    postingDateIso: string;
    currency?: CurrencyCode;
    docRate?: number;
    means: PaymentMeans;
    houseBankAccountId?: string;
    transferReference?: string;
    onAccountMinor?: MinorUnitAmount;
    allocations?: PaymentInvoiceAllocation[];
    checks?: PaymentCheckInput[];
    endorsedCheckId?: string;
    card?: PaymentCardInput;
    whtRatePercent?: number;
    whtDeductedMinor?: MinorUnitAmount;
    memo?: string;
  }): Promise<{ payment: BankPaymentRecord; checksIssued: BankCheckRecord[]; journalEntry: JournalEntryRecord }> {
    await this.assertAuthorized(params.actor, 'outgoing_payment', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const bp = await this.driver
      .collection<BusinessPartnerRecord>('business_partners')
      .findById(params.actor.tenantId, params.partnerId);
    if (!bp || !bp.active) {
      throw new Error('Socio de Negocio proveedor inexistente o inactivo.');
    }

    const currency = params.currency ?? 'PYG';
    const docRate = params.docRate ?? 1;
    const allocations = params.allocations ?? [];
    const checksInput = params.checks ?? [];

    if (params.means === 'CARD') {
      if (!params.card) {
        throw new Error('Pago con tarjeta requiere datos PCI-safe (last4 + voucherCode).');
      }
      this.validateCardPciDss(params.card);
    }

    let grossMinor = params.onAccountMinor ?? 0;
    let cashDiscountMinor = 0;
    for (const a of allocations) {
      grossMinor += a.appliedGrossMinor;
      cashDiscountMinor += a.cashDiscountMinor;
    }

    const checkCol = this.driver.collection<BankCheckRecord>('bank_checks');
    let endorsedCheck: BankCheckRecord | null = null;
    if (params.means === 'ENDORSED_CHECK') {
      if (!params.endorsedCheckId) {
        throw new Error('Indique el ID del cheque en cartera a endosar.');
      }
      endorsedCheck = await checkCol.findById(params.actor.tenantId, params.endorsedCheckId);
      if (!endorsedCheck || endorsedCheck.direction !== 'RECEIVED' || endorsedCheck.status !== 'IN_HAND') {
        throw new Error(
          `BNK_CHECK_NOT_IN_HAND: El cheque '${params.endorsedCheckId}' no está en cartera disponible para endoso (estado: ${endorsedCheck?.status ?? 'INEXISTENTE'}).`
        );
      }
      if (grossMinor === 0) {
        grossMinor = endorsedCheck.amountMinor;
      }
    }

    // Retención proporcional al momento del pago (WHT category = 'PAYMENT')
    const baseAfterDiscount = Math.max(0, grossMinor - cashDiscountMinor);
    const whtDeductedMinor =
      params.whtDeductedMinor ??
      (params.whtRatePercent && params.whtRatePercent > 0
        ? ErpDecimal.fromMinorUnits(baseAfterDiscount, currency, 8)
            .mul(params.whtRatePercent, 8)
            .div(100, 8)
            .toSafeMinorNumber(currency, 'HALF_UP')
        : 0);

    const netPaidMinor =
      params.means === 'ENDORSED_CHECK' && endorsedCheck
        ? endorsedCheck.amountMinor
        : params.means === 'CHECK' && checksInput.length > 0
          ? checksInput.reduce((s, c) => s + c.amountMinor, 0)
          : Math.max(0, baseAfterDiscount - whtDeductedMinor);

    assertSafeMinorAmount(netPaidMinor, 'Monto neto pagado');
    if (grossMinor <= 0 && netPaidMinor <= 0) {
      throw new Error('El pago efectuado debe tener un importe positivo.');
    }

    // Diferencia cambiaria realizada en PYG en cancelación CxP
    let realizedFxDiffMinor = 0;
    if (currency !== 'PYG') {
      for (const a of allocations) {
        if (a.historicalRate && a.historicalRate !== docRate) {
          const histLocal = ErpDecimal.fromMinorUnits(a.netAppliedMinor, currency, 8)
            .mul(a.historicalRate, 8)
            .toSafeMinorNumber('PYG', 'HALF_UP');
          const currLocal = ErpDecimal.fromMinorUnits(a.netAppliedMinor, currency, 8)
            .mul(docRate, 8)
            .toSafeMinorNumber('PYG', 'HALF_UP');
          // En pasivos, si docRate > historicalRate hay pérdida cambiaria (currLocal > histLocal)
          realizedFxDiffMinor += histLocal - currLocal;
        }
      }
    }

    return this.driver.runInTransaction(async () => {
      const paymentCol = this.driver.collection<BankPaymentRecord>('bank_payments');
      const existingPayments = await paymentCol.listByTenant(params.actor.tenantId);
      const seq = existingPayments.filter((p) => p.paymentType === 'OUTGOING').length + 1;
      const paymentNumber = `PAG-${params.postingDateIso.slice(0, 4)}-${String(seq).padStart(6, '0')}`;

      let creditAccountCode = '1.1.01';
      if (params.means === 'ENDORSED_CHECK') {
        creditAccountCode = '1.1.04'; // Sale cheque de Valores a Depositar
      } else if (params.houseBankAccountId) {
        const hb = await this.adjustHouseBankBalance(
          params.actor.tenantId,
          params.houseBankAccountId,
          -netPaidMinor,
          params.means === 'CHECK'
        );
        creditAccountCode = hb.glAccountCode;
      }

      const debitApMinor = netPaidMinor + cashDiscountMinor + whtDeductedMinor;
      const jeLines: UniversalJournalLineInput[] = [
        {
          accountCode: '2.1.01',
          partnerId: bp.id,
          debitMinor: debitApMinor,
          creditMinor: 0,
          currency,
          memo:
            allocations.length === 0
              ? `Anticipo / pago a cuenta proveedor ${bp.name}`
              : `Cancelación CxP ${bp.name}`,
        },
        {
          accountCode: creditAccountCode,
          debitMinor: 0,
          creditMinor: netPaidMinor,
          currency,
          memo: `Pago ${paymentNumber} (${params.means})`,
        },
      ];
      if (cashDiscountMinor > 0) {
        jeLines.push({
          accountCode: '4.2.02',
          debitMinor: 0,
          creditMinor: cashDiscountMinor,
          currency,
          memo: `Descuento pronto pago obtenido ${paymentNumber}`,
        });
      }
      if (whtDeductedMinor > 0) {
        jeLines.push({
          accountCode: '2.1.02',
          debitMinor: 0,
          creditMinor: whtDeductedMinor,
          currency,
          memo: `Retención aplicada en pago ${paymentNumber}`,
        });
      }

      const journalEntry = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'PMT_OUT',
        sourceDocId: generateSecureId('pmtout'),
        memo: params.memo?.trim() || `Pago efectuado ${paymentNumber} — ${bp.name}`,
        lines: jeLines,
      });

      let fxJournalEntry: JournalEntryRecord | undefined;
      if (realizedFxDiffMinor !== 0) {
        const absFx = Math.abs(realizedFxDiffMinor);
        const isGain = realizedFxDiffMinor > 0;
        fxJournalEntry = await this.accounting.postJournalEntry({
          actor: params.actor,
          postingDateIso: params.postingDateIso,
          sourceDocType: 'FX_DIFF',
          sourceDocId: journalEntry.id,
          memo: `Diferencia cambiaria realizada en pago ${paymentNumber}`,
          lines: isGain
            ? [
                { accountCode: '2.1.01', partnerId: bp.id, debitMinor: absFx, creditMinor: 0, currency: 'PYG' },
                { accountCode: '4.2.01', debitMinor: 0, creditMinor: absFx, currency: 'PYG' },
              ]
            : [
                { accountCode: '5.2.03', debitMinor: absFx, creditMinor: 0, currency: 'PYG' },
                { accountCode: '2.1.01', partnerId: bp.id, debitMinor: 0, creditMinor: absFx, currency: 'PYG' },
              ],
        });
      }

      const nowUtc = new Date().toISOString();
      const paymentId = generateSecureId('pay');
      const checksIssued: BankCheckRecord[] = [];
      const linkedCheckIds: string[] = [];

      if (endorsedCheck) {
        const updatedEndorsed = await checkCol.updateWithVersion(
          {
            ...endorsedCheck,
            status: 'ENDORSED',
            endorsedToPaymentId: paymentId,
            updatedAtUtc: nowUtc,
          },
          endorsedCheck.version
        );
        linkedCheckIds.push(updatedEndorsed.id);
      }

      if (params.means === 'CHECK') {
        for (const chk of checksInput) {
          const issued = await checkCol.insert({
            id: generateSecureId('chk'),
            tenantId: params.actor.tenantId,
            direction: 'ISSUED',
            checkNumber: chk.checkNumber.trim(),
            bankCode: chk.bankCode?.trim() || 'BANCO_PROPIO',
            houseBankAccountId: params.houseBankAccountId,
            partnerId: bp.id,
            partnerName: bp.name,
            issuePaymentId: paymentId,
            dueDateIso: chk.dueDateIso,
            currency,
            amountMinor: chk.amountMinor,
            status: 'IN_HAND',
            journalEntryId: journalEntry.id,
            version: 1,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
            deletedAtUtc: null,
          });
          checksIssued.push(issued);
          linkedCheckIds.push(issued.id);
        }
      }

      const payment = await paymentCol.insert({
        id: paymentId,
        tenantId: params.actor.tenantId,
        paymentNumber,
        sapObjType: SAP_OBJ_TYPE.OUTGOING_PAYMENT,
        paymentType: 'OUTGOING',
        partnerId: bp.id,
        partnerName: bp.name,
        postingDateIso: params.postingDateIso,
        currency,
        docRate,
        totalGrossMinor: grossMinor > 0 ? grossMinor : netPaidMinor,
        cashDiscountMinor,
        whtDeductedMinor,
        netPaidMinor,
        realizedFxDiffMinor,
        isOnAccount: allocations.length === 0,
        means: params.means,
        houseBankAccountId: params.houseBankAccountId,
        transferReference: params.transferReference?.trim() || undefined,
        cardLast4: params.card?.last4,
        cardVoucherCode: params.card?.voucherCode,
        allocations,
        checkIds: linkedCheckIds,
        journalEntryId: journalEntry.id,
        fxJournalEntryId: fxJournalEntry?.id,
        status: 'POSTED',
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'BANK_PAYMENT',
        aggregateId: payment.id,
        eventType: 'erp.banking.outgoing_payment_posted',
        payload: { paymentNumber: payment.paymentNumber, netPaidMinor, whtDeductedMinor, currency },
      });

      return { payment, checksIssued, journalEntry };
    });
  }

  // --------------------------------------------------------------------------
  // 3. ANULACIÓN INMUTABLE DE PAGOS, DEPÓSITOS (OBJ 25) Y CHEQUE RECHAZADO
  // --------------------------------------------------------------------------

  async cancelPayment(params: {
    actor: ErpActorContext;
    paymentId: string;
    cancellationDateIso: string;
    reason: string;
  }): Promise<{ payment: BankPaymentRecord; reversalEntry: JournalEntryRecord }> {
    await this.assertAuthorized(params.actor, 'bank_payment', 'void');
    const payCol = this.driver.collection<BankPaymentRecord>('bank_payments');
    const checkCol = this.driver.collection<BankCheckRecord>('bank_checks');

    return this.driver.runInTransaction(async () => {
      const existing = await payCol.findById(params.actor.tenantId, params.paymentId);
      if (!existing) {
        throw new Error('Pago/Cobranza no encontrado.');
      }
      if (existing.status === 'CANCELED') {
        throw new Error(`El pago ${existing.paymentNumber} ya fue cancelado.`);
      }

      for (const chkId of existing.checkIds) {
        const chk = await checkCol.findById(params.actor.tenantId, chkId);
        if (
          chk &&
          (chk.status === 'DEPOSITED' || chk.status === 'CLEARED' || chk.status === 'ENDORSED')
        ) {
          throw new Error(
            `BNK_CANNOT_CANCEL_DEPOSITED_CHECK: El cheque ${chk.checkNumber} ya fue ${chk.status}; ejecute Depósito/Rechazo en lugar de cancelar el cobro.`
          );
        }
      }

      const { reversalEntry } = await this.accounting.voidJournalEntry({
        actor: params.actor,
        entryId: existing.journalEntryId,
        reversalDateIso: params.cancellationDateIso,
        reason: params.reason,
      });

      if (existing.houseBankAccountId) {
        const reverseDelta =
          existing.paymentType === 'INCOMING' ? -existing.netPaidMinor : existing.netPaidMinor;
        await this.adjustHouseBankBalance(
          params.actor.tenantId,
          existing.houseBankAccountId,
          reverseDelta
        );
      }

      const nowUtc = new Date().toISOString();
      for (const chkId of existing.checkIds) {
        const chk = await checkCol.findById(params.actor.tenantId, chkId);
        if (chk && chk.status === 'IN_HAND') {
          await checkCol.updateWithVersion(
            { ...chk, status: 'CANCELED', updatedAtUtc: nowUtc },
            chk.version
          );
        }
      }

      const updated = await payCol.updateWithVersion(
        {
          ...existing,
          status: 'CANCELED',
          canceledByEntryId: reversalEntry.id,
          canceledAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
        },
        existing.version
      );

      return { payment: updated, reversalEntry };
    });
  }

  async createDeposit(params: {
    actor: ErpActorContext;
    houseBankAccountId: string;
    postingDateIso: string;
    checkIds?: string[];
    cashOrCardVoucherAmountMinor?: MinorUnitAmount;
    commissionMinor?: MinorUnitAmount;
    commissionVatMinor?: MinorUnitAmount;
    currency?: CurrencyCode;
    memo?: string;
  }): Promise<BankDepositResult> {
    await this.assertAuthorized(params.actor, 'bank_deposit', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const checkIds = params.checkIds ?? [];
    const cashVoucher = params.cashOrCardVoucherAmountMinor ?? 0;
    const commission = params.commissionMinor ?? 0;
    const commissionVat = params.commissionVatMinor ?? 0;

    return this.driver.runInTransaction(async () => {
      const checkCol = this.driver.collection<BankCheckRecord>('bank_checks');
      let checkSumMinor = 0;
      const checksToDeposit: BankCheckRecord[] = [];
      for (const id of checkIds) {
        const chk = await checkCol.findById(params.actor.tenantId, id);
        if (!chk || chk.direction !== 'RECEIVED' || chk.status !== 'IN_HAND') {
          throw new Error(
            `BNK_CHECK_NOT_IN_HAND: Cheque '${id}' no disponible en cartera para depositar.`
          );
        }
        checkSumMinor += chk.amountMinor;
        checksToDeposit.push(chk);
      }

      const grossDeposit = checkSumMinor + cashVoucher;
      if (grossDeposit <= 0) {
        throw new Error('El depósito bancario requiere cheques en cartera o monto efectivo/voucher > 0.');
      }
      const netBankCredit = grossDeposit - commission - commissionVat;
      if (netBankCredit <= 0) {
        throw new Error('Las comisiones bancarias superan el monto bruto depositado.');
      }

      const hb = await this.adjustHouseBankBalance(
        params.actor.tenantId,
        params.houseBankAccountId,
        netBankCredit
      );
      const currency = params.currency ?? hb.currency;

      const lines: UniversalJournalLineInput[] = [
        {
          accountCode: hb.glAccountCode,
          debitMinor: netBankCredit,
          creditMinor: 0,
          currency,
          memo: `Acreditación depósito en ${hb.bankCode}`,
        },
      ];
      if (commission > 0) {
        lines.push({
          accountCode: '5.2.04',
          debitMinor: commission,
          creditMinor: 0,
          currency,
          memo: 'Comisión bancaria / tarjeta por depósito',
        });
      }
      if (commissionVat > 0) {
        lines.push({
          accountCode: '1.1.05',
          debitMinor: commissionVat,
          creditMinor: 0,
          currency,
          memo: 'IVA crédito fiscal sobre comisión',
        });
      }
      lines.push({
        accountCode: '1.1.04',
        debitMinor: 0,
        creditMinor: grossDeposit,
        currency,
        memo: 'Baja de Valores a Depositar',
      });

      const depositId = generateSecureId('dep');
      const depositNumber = `DEP-${params.postingDateIso.slice(0, 4)}-${depositId.slice(-5).toUpperCase()}`;

      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.postingDateIso,
        sourceDocType: 'DEPOSIT',
        sourceDocId: depositId,
        memo: params.memo?.trim() || `Depósito Bancario ${depositNumber} (${checksToDeposit.length} cheques)`,
        lines,
      });

      const nowUtc = new Date().toISOString();
      for (const chk of checksToDeposit) {
        await checkCol.updateWithVersion(
          {
            ...chk,
            status: 'DEPOSITED',
            depositId,
            houseBankAccountId: hb.id,
            updatedAtUtc: nowUtc,
          },
          chk.version
        );
      }

      return {
        depositId,
        depositNumber,
        grossDepositMinor: grossDeposit,
        commissionMinor: commission,
        commissionVatMinor: commissionVat,
        netBankCreditMinor: netBankCredit,
        depositedCheckIds: checksToDeposit.map((c) => c.id),
        journalEntryId: je.id,
      };
    });
  }

  async bounceReceivedCheck(params: {
    actor: ErpActorContext;
    checkId: string;
    bounceDateIso: string;
    reason?: string;
  }): Promise<{ check: BankCheckRecord; journalEntry: JournalEntryRecord }> {
    await this.assertAuthorized(params.actor, 'bank_check', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const checkCol = this.driver.collection<BankCheckRecord>('bank_checks');
    return this.driver.runInTransaction(async () => {
      const chk = await checkCol.findById(params.actor.tenantId, params.checkId);
      if (!chk || chk.direction !== 'RECEIVED') {
        throw new Error('Cheque recibido no encontrado.');
      }
      if (chk.status === 'BOUNCED' || chk.status === 'CANCELED') {
        throw new Error(`El cheque ${chk.checkNumber} ya se encuentra en estado ${chk.status}.`);
      }

      let creditAccountCode = '1.1.04';
      if ((chk.status === 'DEPOSITED' || chk.status === 'CLEARED') && chk.houseBankAccountId) {
        const hb = await this.adjustHouseBankBalance(
          params.actor.tenantId,
          chk.houseBankAccountId,
          -chk.amountMinor
        );
        creditAccountCode = hb.glAccountCode;
      }

      const je = await this.accounting.postJournalEntry({
        actor: params.actor,
        postingDateIso: params.bounceDateIso,
        sourceDocType: 'CHECK_BOUNCE',
        sourceDocId: chk.id,
        memo: `Rechazo de cheque ${chk.checkNumber} (${chk.partnerName}) — ${params.reason ?? 'Sin fondos'}`,
        lines: [
          {
            accountCode: '1.1.02',
            partnerId: chk.partnerId,
            debitMinor: chk.amountMinor,
            creditMinor: 0,
            currency: chk.currency,
            memo: `Reapertura CxC por cheque rechazado ${chk.checkNumber}`,
          },
          {
            accountCode: creditAccountCode,
            debitMinor: 0,
            creditMinor: chk.amountMinor,
            currency: chk.currency,
            memo: `Débito/Baja cheque rechazado ${chk.checkNumber}`,
          },
        ],
      });

      const updated = await checkCol.updateWithVersion(
        {
          ...chk,
          status: 'BOUNCED',
          updatedAtUtc: new Date().toISOString(),
        },
        chk.version
      );

      return { check: updated, journalEntry: je };
    });
  }

  // --------------------------------------------------------------------------
  // 4. ASISTENTE DE PAGOS (WIZARD + NETEO + BLOQUEOS + XML ISO 20022 pain.001)
  // --------------------------------------------------------------------------

  async recommendPaymentWizard(params: {
    tenantId: TenantId;
    asOfDueDateIso: string;
    candidates?: PaymentWizardOpenItem[];
  }): Promise<PaymentWizardRecommendation> {
    let sourceItems: PaymentWizardOpenItem[] = params.candidates ?? [];

    if (!params.candidates) {
      const pos = await this.driver
        .collection<PurchaseOrderRecord>('purchase_orders')
        .listByTenant(params.tenantId);
      sourceItems = pos
        .filter(
          (po) =>
            po.status === 'MATCHED_AP_PROFORMA' &&
            Boolean(po.payableDueDateIso) &&
            po.payableDueDateIso! <= params.asOfDueDateIso
        )
        .map((po) => ({
          docId: po.id,
          docNumber: po.documentNumber,
          docType: 'PO' as const,
          partnerId: po.supplierPartnerId,
          partnerName: po.supplierName,
          currency: po.currency,
          openMinor: po.proformaAmountMinor ?? po.totalMinor,
          dueDateIso: po.payableDueDateIso!,
          paymentBlock: false,
        }));
    }

    const excludedBlockedItems: PaymentWizardOpenItem[] = [];
    const byPartner = new Map<string, PaymentWizardPartnerPlan>();

    for (const item of sourceItems) {
      if (item.dueDateIso > params.asOfDueDateIso) continue;
      if (item.paymentBlock) {
        excludedBlockedItems.push(item);
        continue;
      }
      const cur = byPartner.get(item.partnerId) ?? {
        partnerId: item.partnerId,
        partnerName: item.partnerName,
        currency: item.currency,
        grossInvoicesMinor: 0,
        creditMemosNettedMinor: 0,
        netToPayMinor: 0,
        ibanOrAccount: item.ibanOrAccount,
        items: [],
      };
      if (item.docType === 'CREDIT_MEMO') {
        cur.creditMemosNettedMinor += item.openMinor;
      } else {
        cur.grossInvoicesMinor += item.openMinor;
      }
      cur.netToPayMinor = Math.max(0, cur.grossInvoicesMinor - cur.creditMemosNettedMinor);
      cur.items.push(item);
      if (!cur.ibanOrAccount && item.ibanOrAccount) {
        cur.ibanOrAccount = item.ibanOrAccount;
      }
      byPartner.set(item.partnerId, cur);
    }

    const plans = Array.from(byPartner.values()).filter((p) => p.netToPayMinor > 0);
    const totalPlannedMinor = plans.reduce((s, p) => s + p.netToPayMinor, 0);

    return { plans, excludedBlockedItems, totalPlannedMinor };
  }

  async executePaymentWizard(params: {
    actor: ErpActorContext;
    executionDateIso: string;
    houseBankAccountId: string;
    plans: PaymentWizardPartnerPlan[];
    initiatingPartyName?: string;
  }): Promise<{
    runId: string;
    paymentsCreated: BankPaymentRecord[];
    iso20022Xml: string;
  }> {
    await this.assertAuthorized(params.actor, 'payment_wizard', 'post');
    const hb = await this.driver
      .collection<HouseBankAccountRecord>('house_bank_accounts')
      .findById(params.actor.tenantId, params.houseBankAccountId);
    if (!hb) {
      throw new Error('House Bank seleccionado para Payment Wizard no encontrado.');
    }

    return this.driver.runInTransaction(async () => {
      const paymentsCreated: BankPaymentRecord[] = [];
      for (const plan of params.plans) {
        if (plan.netToPayMinor <= 0) continue;
        const allocations: PaymentInvoiceAllocation[] = plan.items
          .filter((i) => i.docType !== 'CREDIT_MEMO')
          .map((i) => ({
            docType: i.docType === 'PO' ? 'PO' : 'AP_INV',
            docId: i.docId,
            docNumber: i.docNumber,
            appliedGrossMinor: i.openMinor,
            cashDiscountMinor: 0,
            netAppliedMinor: i.openMinor,
          }));

        // Si hubo neteo con Nota de Crédito, reflejamos el neto exacto en onAccount / descuento neto
        const { payment } = await this.createOutgoingPayment({
          actor: params.actor,
          partnerId: plan.partnerId,
          postingDateIso: params.executionDateIso,
          currency: plan.currency,
          means: 'BANK_TRANSFER',
          houseBankAccountId: hb.id,
          transferReference: `WIZ-${params.executionDateIso}`,
          onAccountMinor: allocations.length === 0 ? plan.netToPayMinor : undefined,
          allocations:
            allocations.length > 0 && plan.creditMemosNettedMinor > 0
              ? [
                  {
                    docType: 'AP_INV',
                    docId: plan.items[0].docId,
                    docNumber: `NETEO-${plan.items.length}DOC`,
                    appliedGrossMinor: plan.netToPayMinor,
                    cashDiscountMinor: 0,
                    netAppliedMinor: plan.netToPayMinor,
                  },
                ]
              : allocations,
          memo: `Ejecución Payment Wizard (${plan.items.length} docs, neteo NC=${plan.creditMemosNettedMinor})`,
        });
        paymentsCreated.push(payment);
      }

      const runId = generateSecureId('wiz');
      const totalSum = paymentsCreated.reduce((s, p) => s + p.netPaidMinor, 0);
      const txNodes = paymentsCreated
        .map((p, idx) => {
          const plan = params.plans[idx];
          const amountMajor = ErpDecimal.fromMinorUnits(p.netPaidMinor, p.currency, 2).toString();
          const acctId = escapeXml(plan?.ibanOrAccount ?? 'SIN-CUENTA');
          return `      <CdtTrfTxInf>
        <PmtId><EndToEndId>${escapeXml(p.paymentNumber)}</EndToEndId></PmtId>
        <Amt><InstdAmt Ccy="${p.currency}">${amountMajor}</InstdAmt></Amt>
        <Cdtr><Nm>${escapeXml(p.partnerName)}</Nm></Cdtr>
        <CdtrAcct><Id><Othr><Id>${acctId}</Id></Othr></Id></CdtrAcct>
      </CdtTrfTxInf>`;
        })
        .join('\n');

      const ctrlSum = ErpDecimal.fromMinorUnits(totalSum, hb.currency, 2).toString();
      const iso20022Xml = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>${escapeXml(runId)}</MsgId>
      <CreDtTm>${new Date().toISOString()}</CreDtTm>
      <NbOfTxs>${paymentsCreated.length}</NbOfTxs>
      <CtrlSum>${ctrlSum}</CtrlSum>
      <InitgPty><Nm>${escapeXml(params.initiatingPartyName ?? 'Sitto ERP Treasury')}</Nm></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${escapeXml(runId)}-PMT</PmtInfId>
      <PmtMtd>TRF</PmtMtd>
      <ReqdExctnDt><Dt>${params.executionDateIso}</Dt></ReqdExctnDt>
      <Dbtr><Nm>${escapeXml(hb.bankName)}</Nm></Dbtr>
      <DbtrAcct><Id><Othr><Id>${escapeXml(hb.iban ?? hb.accountNumber)}</Id></Othr></Id></DbtrAcct>
${txNodes}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>`;

      return { runId, paymentsCreated, iso20022Xml };
    });
  }

  // --------------------------------------------------------------------------
  // 5. EXTRACTOS BANCARIOS (BSP), SHA-256 DEDUP, CONTINUIDAD Y AUTO-MATCH
  // --------------------------------------------------------------------------

  async listBankStatements(tenantId: TenantId): Promise<BankStatementRecord[]> {
    return this.driver
      .collection<BankStatementRecord>('bank_statements')
      .listByTenant(tenantId);
  }

  async importBankStatement(params: {
    actor: ErpActorContext;
    houseBankAccountId: string;
    statementNumber: string;
    statementDateIso: string;
    rawFileContent: string;
    openingBalanceMinor: MinorUnitAmount;
    closingBalanceMinor: MinorUnitAmount;
    lines: { valueDateIso: string; amountMinor: number; reference: string; memo: string }[];
  }): Promise<BankStatementRecord> {
    await this.assertAuthorized(params.actor, 'bank_statement', 'create');
    const col = this.driver.collection<BankStatementRecord>('bank_statements');
    const existingStatements = await col.listByTenant(params.actor.tenantId);
    const fileHashSha256 = sha256Hex(`${params.houseBankAccountId}::${params.rawFileContent}`);

    if (
      existingStatements.some(
        (s) =>
          s.houseBankAccountId === params.houseBankAccountId &&
          s.fileHashSha256 === fileHashSha256
      )
    ) {
      throw new Error(
        `BNK_DUPLICATE_STATEMENT_FILE: El extracto bancario ya fue importado previamente (SHA-256 ${fileHashSha256.slice(0, 12)}).`
      );
    }

    const finalizedForBank = existingStatements
      .filter((s) => s.houseBankAccountId === params.houseBankAccountId && s.status === 'FINALIZED')
      .sort((a, b) => b.statementDateIso.localeCompare(a.statementDateIso));

    if (
      finalizedForBank.length > 0 &&
      finalizedForBank[0].closingBalanceMinor !== params.openingBalanceMinor
    ) {
      throw new Error(
        `BNK_STATEMENT_CONTINUITY_GAP: El saldo inicial (${params.openingBalanceMinor}) no coincide con el saldo final del extracto anterior (${finalizedForBank[0].closingBalanceMinor}).`
      );
    }

    const payments = await this.listPayments(params.actor.tenantId);
    const usedPaymentIds = new Set<string>();

    const matchedLines: BankStatementLine[] = params.lines.map((l, idx) => {
      const signedExpected = (p: BankPaymentRecord) =>
        p.paymentType === 'INCOMING' ? p.netPaidMinor : -p.netPaidMinor;

      const match = payments.find(
        (p) =>
          p.status === 'POSTED' &&
          !usedPaymentIds.has(p.id) &&
          p.houseBankAccountId === params.houseBankAccountId &&
          signedExpected(p) === l.amountMinor &&
          (!l.reference ||
            !p.transferReference ||
            p.transferReference === l.reference ||
            l.reference === p.paymentNumber)
      );

      if (match) {
        usedPaymentIds.add(match.id);
        return {
          lineNo: idx + 1,
          valueDateIso: l.valueDateIso,
          amountMinor: l.amountMinor,
          reference: l.reference,
          memo: l.memo,
          status: 'MATCHED_AUTO',
          matchedPaymentId: match.id,
        };
      }

      return {
        lineNo: idx + 1,
        valueDateIso: l.valueDateIso,
        amountMinor: l.amountMinor,
        reference: l.reference,
        memo: l.memo,
        status: 'UNMATCHED',
      };
    });

    const nowUtc = new Date().toISOString();
    return col.insert({
      id: generateSecureId('bst'),
      tenantId: params.actor.tenantId,
      statementNumber: params.statementNumber.trim(),
      houseBankAccountId: params.houseBankAccountId,
      statementDateIso: params.statementDateIso,
      fileHashSha256,
      openingBalanceMinor: params.openingBalanceMinor,
      closingBalanceMinor: params.closingBalanceMinor,
      status: 'DRAFT',
      lines: matchedLines,
      reconciliationEntryIds: [],
      version: 1,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      deletedAtUtc: null,
    });
  }

  async finalizeBankStatement(params: {
    actor: ErpActorContext;
    statementId: string;
    defaultBankFeeAccountCode?: string;
  }): Promise<BankStatementRecord> {
    await this.assertAuthorized(params.actor, 'bank_statement', 'post');
    await this.finance.ensureExtendedChartAccounts(params.actor);

    const col = this.driver.collection<BankStatementRecord>('bank_statements');
    return this.driver.runInTransaction(async () => {
      const stmt = await col.findById(params.actor.tenantId, params.statementId);
      if (!stmt) {
        throw new Error('Extracto bancario no encontrado.');
      }
      if (stmt.status === 'FINALIZED') {
        return stmt;
      }

      const hbCol = this.driver.collection<HouseBankAccountRecord>('house_bank_accounts');
      const hb = await hbCol.findById(params.actor.tenantId, stmt.houseBankAccountId);
      if (!hb) {
        throw new Error('House Bank asociado al extracto no encontrado.');
      }

      const entryIds: string[] = [];
      const feeAcc = params.defaultBankFeeAccountCode ?? '5.2.04';
      const updatedLines: BankStatementLine[] = [];

      for (const l of stmt.lines) {
        if (l.status === 'UNMATCHED' && l.amountMinor < 0) {
          const absFee = Math.abs(l.amountMinor);
          const je = await this.accounting.postJournalEntry({
            actor: params.actor,
            postingDateIso: l.valueDateIso,
            sourceDocType: 'BANK_RECON',
            sourceDocId: stmt.id,
            memo: `Cargo bancario conciliación ${stmt.statementNumber}: ${l.memo}`,
            lines: [
              { accountCode: l.feeAccountCode ?? feeAcc, debitMinor: absFee, creditMinor: 0, currency: hb.currency },
              { accountCode: hb.glAccountCode, debitMinor: 0, creditMinor: absFee, currency: hb.currency },
            ],
          });
          entryIds.push(je.id);
          updatedLines.push({ ...l, status: 'POSTED_BANK_FEE', feeAccountCode: l.feeAccountCode ?? feeAcc });
        } else {
          updatedLines.push(l);
        }
      }

      await hbCol.updateWithVersion(
        {
          ...hb,
          currentBookBalanceMinor: stmt.closingBalanceMinor,
          updatedAtUtc: new Date().toISOString(),
        },
        hb.version
      );

      return col.updateWithVersion(
        {
          ...stmt,
          status: 'FINALIZED',
          lines: updatedLines,
          reconciliationEntryIds: entryIds,
          updatedAtUtc: new Date().toISOString(),
        },
        stmt.version
      );
    });
  }

  // --------------------------------------------------------------------------
  // 6. FLUJO DE CAJA PROYECTADO NIC 7 (NIVELES DE SEGURIDAD 1 A 5)
  // --------------------------------------------------------------------------

  async getCashFlowForecast(params: {
    tenantId: TenantId;
    asOfDateIso: string;
    currency?: CurrencyCode;
  }): Promise<CashFlowForecastReport> {
    const currency = params.currency ?? 'PYG';
    const [houseBanks, checks, salesOrders, purchaseOrders] = await Promise.all([
      this.listHouseBankAccounts(params.tenantId),
      this.listChecks(params.tenantId),
      this.driver.collection<SalesOrderRecord>('sales_orders').listByTenant(params.tenantId),
      this.driver.collection<PurchaseOrderRecord>('purchase_orders').listByTenant(params.tenantId),
    ]);

    const level1Cash = houseBanks
      .filter((h) => h.active && h.currency === currency)
      .reduce((s, h) => s + h.currentBookBalanceMinor, 0);

    const level2ReceivedChecks = checks
      .filter(
        (c) =>
          c.direction === 'RECEIVED' &&
          c.currency === currency &&
          (c.status === 'IN_HAND' || c.status === 'DEPOSITED')
      )
      .reduce((s, c) => s + c.amountMinor, 0);

    const level3IssuedChecks = checks
      .filter(
        (c) => c.direction === 'ISSUED' && c.currency === currency && c.status === 'IN_HAND'
      )
      .reduce((s, c) => s + c.amountMinor, 0);

    const level4Receivables = salesOrders
      .filter(
        (so) =>
          so.currency === currency && so.status !== 'VOIDED' && Boolean(so.receivableDueDateIso)
      )
      .reduce((s, so) => s + so.totalMinor, 0);

    const level5Payables = purchaseOrders
      .filter(
        (po) =>
          po.currency === currency &&
          po.status === 'MATCHED_AP_PROFORMA' &&
          Boolean(po.payableDueDateIso)
      )
      .reduce((s, po) => s + (po.proformaAmountMinor ?? po.totalMinor), 0);

    const buckets: CashFlowSecurityBucket[] = [
      {
        level: 1,
        label: 'Nivel 1 · Bancos y Caja Disponible',
        inflowMinor: Math.max(0, level1Cash),
        outflowMinor: Math.max(0, -level1Cash),
        netMinor: level1Cash,
      },
      {
        level: 2,
        label: 'Nivel 2 · Cheques Recibidos en Cartera / Depósito',
        inflowMinor: level2ReceivedChecks,
        outflowMinor: 0,
        netMinor: level2ReceivedChecks,
      },
      {
        level: 3,
        label: 'Nivel 3 · Cheques Emitidos Pendientes de Compensación',
        inflowMinor: 0,
        outflowMinor: level3IssuedChecks,
        netMinor: -level3IssuedChecks,
      },
      {
        level: 4,
        label: 'Nivel 4 · Cuentas por Cobrar Operativas (O2C)',
        inflowMinor: level4Receivables,
        outflowMinor: 0,
        netMinor: level4Receivables,
      },
      {
        level: 5,
        label: 'Nivel 5 · Obligaciones 3-Way Match (P2P)',
        inflowMinor: 0,
        outflowMinor: level5Payables,
        netMinor: -level5Payables,
      },
    ];

    const projectedClosingCashMinor = buckets.reduce((s, b) => s + b.netMinor, 0);
    return {
      asOfDateIso: params.asOfDateIso,
      currency,
      buckets,
      openingCashMinor: level1Cash,
      projectedClosingCashMinor,
    };
  }
}
