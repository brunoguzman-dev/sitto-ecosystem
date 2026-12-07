import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export class Mod08ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = 'Mod08ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface BnkBankDto {
  bankId: number;
  countryCode: string;
  bankCode: string;
  sipapCode?: string | null;
  supportsSpi?: boolean;
  name: string;
  bicSwift: string | null;
  isActive: boolean;
}

export interface BnkHouseBankAccountDto {
  houseBankId: number;
  bankId: number;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  accountType?: string;
  aliasSpi?: string | null;
  iban: string | null;
  currencyCode: string;
  glAccountCode: string;
  glInterimAccountCode: string | null;
  nextCheckNum: number;
  lastStatementNum: number;
  lastStatementDate: string | null;
  lastStatementBalLc: string;
  isActive: boolean;
}

export interface BnkCreditCardDto {
  creditCardId: number;
  name: string;
  glClearingAcctCode: string;
  commissionAcctCode: string;
  defaultCommissionPct: string;
  isActive: boolean;
}

export interface BnkPaymentDto {
  docEntry: number;
  objType: 24 | 46;
  direction: 'INCOMING' | 'OUTGOING';
  docNum: number;
  docNumFormatted: string;
  docStatus: 'DRAFT' | 'PENDING_APPROVAL' | 'POSTED' | 'CANCELLED';
  paymentTargetType: 'CUSTOMER' | 'VENDOR' | 'ACCOUNT';
  bpId: number | null;
  bpCode: string | null;
  bpName: string | null;
  postingDate: string;
  dueDate: string;
  currencyCode: string;
  exchangeRate: string;
  cashSumDoc: string;
  transferSumDoc: string;
  checksSumDoc: string;
  creditCardsSumDoc: string;
  boeSumDoc: string;
  cashDiscountTotalLc: string;
  whtTotalLc: string;
  onAccountSumDoc: string;
  docTotalDoc: string;
  docTotalLc: string;
  journalEntryId: number | null;
  internalReconNum: number | null;
  remarks: string | null;
}

export interface BnkReceivedCheckDto {
  checkKey: number;
  paymentDocEntry: number;
  bpId: number | null;
  checkNumber: string;
  bankCountryCode: string;
  bankCode: string;
  issueDate?: string | null;
  dueDate: string;
  presentationDeadline?: string | null;
  isPostdated?: boolean;
  legalStatus?: 'DIFERIDO_PENDIENTE' | 'VIGENTE' | 'POR_VENCER' | 'VENCIDO_30D';
  warning?: string | null;
  currencyCode: string;
  checkSumDoc: string;
  checkSumLc: string;
  status:
    | 'IN_HAND'
    | 'DEPOSITED'
    | 'DEPOSITED_POSTDATED'
    | 'CASHED'
    | 'ENDORSED'
    | 'BOUNCED'
    | 'CANCELLED';
  depositDocEntry: number | null;
  endorsedToPmtEntry: number | null;
}

export interface BnkIssuedCheckDto {
  checkKey: number;
  paymentDocEntry: number | null;
  houseBankId: number;
  checkNumber: number;
  payeeName: string;
  checkDate: string;
  dueDate: string;
  presentationDeadline?: string | null;
  isPostdated?: boolean;
  legalStatus?: 'DIFERIDO_PENDIENTE' | 'VIGENTE' | 'POR_VENCER' | 'VENCIDO_30D';
  warning?: string | null;
  currencyCode: string;
  checkSumDoc: string;
  checkSumLc: string;
  status: 'ISSUED' | 'PRINTED' | 'CLEARED' | 'VOIDED' | 'CANCELLED';
}

export interface BnkDepositDto {
  docEntry: number;
  docNum: number;
  depositType: 'CASH' | 'CHECKS' | 'POSTDATED_CHECKS' | 'CREDIT_VOUCHERS' | 'BOE';
  postingDate: string;
  currencyCode: string;
  houseBankId: number;
  grossTotalDoc: string;
  commissionAmountDoc: string;
  commissionTaxDoc: string;
  netDepositedDoc: string;
  netDepositedLc: string;
  journalEntryId: number;
  status: 'POSTED' | 'CANCELLED';
}

export interface BnkPaymentWizardRunDto {
  runId: number;
  runName: string;
  direction: 'OUTGOING' | 'INCOMING';
  paymentDate: string;
  status: 'SAVED' | 'RECOMMENDED' | 'EXECUTED' | 'CANCELLED';
  totalPaymentOrders: number;
  totalAmountLc: string;
  bankFileFormat: string | null;
  bankFileStorageKey: string | null;
  lines: Array<{
    lineNum: number;
    bpId: number;
    bpCode: string;
    bpName: string;
    paymentMethodCode: string;
    invObjType: number;
    invDocEntry: number;
    openAmountDoc: string;
    whtAmountDoc: string;
    amountToPayDoc: string;
    isIncluded: boolean;
    exclusionReason: string | null;
    generatedPmtEntry: number | null;
  }>;
}

export interface BnkBankStatementDto {
  statementId: number;
  houseBankId: number;
  statementNum: number;
  statementDate: string;
  fileFormat: 'MANUAL' | 'MT940' | 'CAMT053' | 'OFX' | 'CSV';
  fileHashSha256: string | null;
  startingBalanceDoc: string;
  endingBalanceDoc: string;
  status: 'DRAFT' | 'FINALIZED' | 'CANCELLED';
  lines: Array<{
    statementLineId: number;
    lineNum: number;
    transactionDate: string;
    externalOpCode: string | null;
    reference: string | null;
    memo: string | null;
    debitAmtDoc: string;
    creditAmtDoc: string;
    matchingStatus: string;
    matchedRuleId: number | null;
    matchedJeTransId: number | null;
    generatedObjType: number | null;
    generatedDocEntry: number | null;
    extReconNum: number | null;
  }>;
}

export function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildIso20022Pain001Xml(params: {
  msgId: string;
  creationDateTimeIso: string;
  initiatingPartyName: string;
  debtorName: string;
  debtorIban: string;
  currency: string;
  executionDate: string;
  payments: Array<{
    endToEndId: string;
    creditorName: string;
    creditorIban: string;
    amount: string;
    remittanceInfo: string;
  }>;
}): string {
  let ctrlSum = ErpDecimal.zero(2);
  for (const p of params.payments) {
    ctrlSum = ctrlSum.add(ErpDecimal.from(p.amount, 2));
  }
  const txBlocks = params.payments
    .map(
      (p) => `      <CdtTrfTxInf>
        <PmtId>
          <EndToEndId>${escapeXml(p.endToEndId)}</EndToEndId>
        </PmtId>
        <Amt>
          <InstdAmt Ccy="${escapeXml(params.currency)}">${escapeXml(
            ErpDecimal.from(p.amount, 2).toFixed(2)
          )}</InstdAmt>
        </Amt>
        <Cdtr>
          <Nm>${escapeXml(p.creditorName)}</Nm>
        </Cdtr>
        <CdtrAcct>
          <Id>
            <IBAN>${escapeXml(p.creditorIban)}</IBAN>
          </Id>
        </CdtrAcct>
        <RmtInf>
          <Ustrd>${escapeXml(p.remittanceInfo)}</Ustrd>
        </RmtInf>
      </CdtTrfTxInf>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>${escapeXml(params.msgId)}</MsgId>
      <CreDtTm>${escapeXml(params.creationDateTimeIso)}</CreDtTm>
      <NbOfTxs>${params.payments.length}</NbOfTxs>
      <CtrlSum>${ctrlSum.toFixed(2)}</CtrlSum>
      <InitgPty>
        <Nm>${escapeXml(params.initiatingPartyName)}</Nm>
      </InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${escapeXml(params.msgId)}-PMT-1</PmtInfId>
      <PmtMtd>TRF</PmtMtd>
      <NbOfTxs>${params.payments.length}</NbOfTxs>
      <CtrlSum>${ctrlSum.toFixed(2)}</CtrlSum>
      <ReqdExctnDt>
        <Dt>${escapeXml(params.executionDate)}</Dt>
      </ReqdExctnDt>
      <Dbtr>
        <Nm>${escapeXml(params.debtorName)}</Nm>
      </Dbtr>
      <DbtrAcct>
        <Id>
          <IBAN>${escapeXml(params.debtorIban)}</IBAN>
        </Id>
      </DbtrAcct>
${txBlocks}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>`;
}

function sanitizeSipapCsvCell(raw: string): string {
  const s = raw.replace(/\r?\n/g, ' ').trim();
  const guarded = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${guarded.replace(/"/g, '""')}"`;
}

/**
 * Genera archivo de lote de transferencias SIPAP / SPI Paraguay (BCP) en CSV UTF-8.
 */
export function buildParaguaySipapCsv(params: {
  runId: number;
  executionDate: string;
  debtorAccount: string;
  currency: string;
  payments: Array<{
    lineNum: number;
    beneficiaryName: string;
    beneficiaryTaxId: string;
    beneficiaryIban: string;
    amount: string;
    concept: string;
  }>;
}): string {
  const header = [
    'LOTE_ID',
    'FECHA_EJECUCION',
    'CUENTA_ORIGEN',
    'MONEDA',
    'SECUENCIA',
    'BENEFICIARIO_RUC_CI',
    'BENEFICIARIO_NOMBRE',
    'CTA_DESTINO_IBAN_ALIAS',
    'IMPORTE',
    'CONCEPTO_SPI',
  ].join(';');

  const dec = params.currency === 'PYG' ? 0 : 2;
  const rows = params.payments.map((p) =>
    [
      String(params.runId),
      sanitizeSipapCsvCell(params.executionDate),
      sanitizeSipapCsvCell(params.debtorAccount),
      sanitizeSipapCsvCell(params.currency),
      String(p.lineNum),
      sanitizeSipapCsvCell(p.beneficiaryTaxId),
      sanitizeSipapCsvCell(p.beneficiaryName),
      sanitizeSipapCsvCell(p.beneficiaryIban),
      ErpDecimal.from(p.amount, dec).toFixed(dec),
      sanitizeSipapCsvCell(p.concept),
    ].join(';')
  );

  return [header, ...rows].join('\n');
}
