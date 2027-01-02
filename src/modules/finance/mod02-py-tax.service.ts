import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import {
  calculateIreAdvances2026,
  computeIreResimpleTax2026,
  computeIreSimpleTax2026,
  computeParaguayInrWithholding,
  formatIsoToParaguayDate,
  getDnitDueDateForPeriod,
  getDnitPerpetualDueDay,
  getForm120DueDate,
  PARAGUAY_NORMATIVE_2026,
  PY_WHT_CODES,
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

export interface Rg90MarangatuRowInput {
  bookType: string;
  idTypeCode?: string | null;
  counterpartyTaxId: string;
  counterpartyName: string;
  voucherTypeCode?: string | null;
  issueDate: string;
  timbradoNumber?: string | null;
  voucherNumber: string;
  gravado10Lc: string | number;
  iva10Lc: string | number;
  gravado5Lc: string | number;
  iva5Lc: string | number;
  exentoLc: string | number;
  totalLc?: string | number;
  saleCondition?: string | null;
  currencyCode?: string | null;
  imputaIva?: boolean;
  imputaIre?: boolean;
  imputaIrp?: boolean;
  associatedVoucher?: string | null;
  associatedTimbrado?: string | null;
  cdc44?: string | null;
}

/**
 * Formatea una fila de Libro RG 90 en el layout oficial de 20 columnas tab-delimited para Marangatú.
 */
export function formatRg90MarangatuRow(r: Rg90MarangatuRowInput): string {
  const book = String(r.bookType ?? 'VENTAS').trim().toUpperCase();
  const tipoRegistro =
    book === 'VENTAS'
      ? '1'
      : book === 'COMPRAS'
        ? '2'
        : book === 'INGRESOS'
          ? '3'
          : book === 'EGRESOS'
            ? '4'
            : book;
  const idTypeCode = String(r.idTypeCode ?? '11').trim() || '11';
  const rawDoc = String(r.counterpartyTaxId ?? '').trim();
  const nroDoc =
    idTypeCode === '11' || idTypeCode === '15' ? (rawDoc.split('-')[0] ?? rawDoc) : rawDoc;
  const razonSocial = sanitizeSpreadsheetCell(String(r.counterpartyName ?? '')).replace(/\t/g, ' ');
  const tipoComprobante = String(r.voucherTypeCode ?? '109').trim() || '109';
  const fechaPy = formatIsoToParaguayDate(String(r.issueDate ?? '').slice(0, 10));
  const timbradoDigits = String(r.timbradoNumber ?? '')
    .replace(/\D+/g, '')
    .slice(0, 8);
  const nroComprobante = sanitizeSpreadsheetCell(String(r.voucherNumber ?? '')).replace(/\t/g, ' ');

  const grav10Incl = ErpDecimal.from(String(r.gravado10Lc ?? 0), 0)
    .add(ErpDecimal.from(String(r.iva10Lc ?? 0), 0))
    .round(0);
  const grav5Incl = ErpDecimal.from(String(r.gravado5Lc ?? 0), 0)
    .add(ErpDecimal.from(String(r.iva5Lc ?? 0), 0))
    .round(0);
  const exento = ErpDecimal.from(String(r.exentoLc ?? 0), 0).round(0);
  const totalCuadrado = grav10Incl.add(grav5Incl).add(exento).round(0);

  const cond = String(r.saleCondition ?? 'CONTADO').trim().toUpperCase() === 'CREDITO' ? '2' : '1';
  const cur = String(r.currencyCode ?? 'PYG').trim().toUpperCase();
  const monedaExtranjera = cur !== 'PYG' ? 'S' : 'N';
  const imputaIva = Boolean(r.imputaIva ?? true);
  const imputaIre = Boolean(r.imputaIre ?? true);
  const imputaIrp = Boolean(r.imputaIrp ?? false);
  const noImputa = !imputaIva && !imputaIre && !imputaIrp;

  const compAsociado = sanitizeSpreadsheetCell(String(r.associatedVoucher ?? '')).replace(/\t/g, ' ');
  const rawAssocTimbrado = String(r.associatedTimbrado ?? '').replace(/\D+/g, '').slice(0, 8);
  const timbAsociado =
    tipoComprobante === '110' || tipoComprobante === '111' ? rawAssocTimbrado : '';

  return [
    tipoRegistro,
    idTypeCode,
    sanitizeSpreadsheetCell(nroDoc).replace(/\t/g, ' '),
    razonSocial,
    tipoComprobante,
    fechaPy,
    timbradoDigits,
    nroComprobante,
    grav10Incl.toFixed(0),
    grav5Incl.toFixed(0),
    exento.toFixed(0),
    totalCuadrado.toFixed(0),
    cond,
    monedaExtranjera,
    imputaIva ? 'S' : 'N',
    imputaIre ? 'S' : 'N',
    imputaIrp ? 'S' : 'N',
    noImputa ? 'S' : 'N',
    compAsociado,
    timbAsociado,
  ].join('\t');
}

function readXmlTagText(xml: string, tagName: string): string | null {
  const m = new RegExp(`<${tagName}>([^<]*)</${tagName}>`, 'i').exec(xml);
  return m ? m[1].trim() : null;
}

function readXmlTagDec(xml: string, tagName: string): ErpDecimal | null {
  const cleaned = readXmlTagText(xml, tagName);
  if (!cleaned || !/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  return ErpDecimal.from(cleaned, 0).round(0);
}

/**
 * Desglosa importes reales (gravado 10%, IVA 10%, gravado 5%, IVA 5%, exento y total)
 * desde XML SIFEN v150 para evitar clasificar ventas 5% o exentas en gravado 10%.
 * Si la operación está en moneda extranjera (<cMoneOpe> != PYG) convierte con <dTiCam>.
 */
export function extractRg90AmountsFromSifenXml(
  xmlRaw: string,
  fallbackTotalLc: string | number = 0,
  fallbackIvaLc: string | number = 0
): {
  gravado10Lc: string;
  iva10Lc: string;
  gravado5Lc: string;
  iva5Lc: string;
  exentoLc: string;
  totalLc: string;
} {
  const zero = ErpDecimal.zero(0);
  const dIva10 = readXmlTagDec(xmlRaw, 'dIVA10');
  const dIva5 = readXmlTagDec(xmlRaw, 'dIVA5');
  const dBase10 = readXmlTagDec(xmlRaw, 'dBaseGrav10');
  const dBase5 = readXmlTagDec(xmlRaw, 'dBaseGrav5');
  const dSub10 = readXmlTagDec(xmlRaw, 'dSub10');
  const dSub5 = readXmlTagDec(xmlRaw, 'dSub5');
  const dSubExe = readXmlTagDec(xmlRaw, 'dSubExe');
  const dSubExo = readXmlTagDec(xmlRaw, 'dSubExo');
  const dTotGral = readXmlTagDec(xmlRaw, 'dTotGralOpe') ?? readXmlTagDec(xmlRaw, 'dTotOpe');
  const dTotalGs = readXmlTagDec(xmlRaw, 'dTotalGs');
  const currency = (readXmlTagText(xmlRaw, 'cMoneOpe') ?? 'PYG').toUpperCase();
  const rawRate = readXmlTagText(xmlRaw, 'dTiCam');
  const fxRate =
    currency !== 'PYG' && rawRate && /^\d+(?:\.\d+)?$/.test(rawRate) && Number(rawRate) > 0
      ? ErpDecimal.from(rawRate, 6)
      : null;
  const toLc = (val: ErpDecimal): ErpDecimal =>
    fxRate ? val.mul(fxRate, 4).round(0) : val.round(0);

  const hasTaxTags =
    dIva10 !== null ||
    dIva5 !== null ||
    dBase10 !== null ||
    dBase5 !== null ||
    dSubExe !== null ||
    dSubExo !== null ||
    dSub10 !== null ||
    dSub5 !== null;

  if (!hasTaxTags) {
    const fbTot = ErpDecimal.from(String(fallbackTotalLc || 0), 0).round(0);
    const fbIva = ErpDecimal.from(String(fallbackIvaLc || 0), 0).round(0);
    const grav10 = fbTot.gt(fbIva) ? fbTot.sub(fbIva).round(0) : zero;
    return {
      gravado10Lc: grav10.toFixed(0),
      iva10Lc: fbIva.toFixed(0),
      gravado5Lc: '0',
      iva5Lc: '0',
      exentoLc: '0',
      totalLc: fbTot.toFixed(0),
    };
  }

  const rawIva10 = dIva10 ?? zero;
  const rawIva5 = dIva5 ?? zero;
  const rawGrav10 =
    dBase10 ??
    (dSub10 && dSub10.gt(rawIva10) ? dSub10.sub(rawIva10) : zero);
  const rawGrav5 =
    dBase5 ??
    (dSub5 && dSub5.gt(rawIva5) ? dSub5.sub(rawIva5) : zero);
  const rawExento = (dSubExe ?? zero).add(dSubExo ?? zero);

  const iva10 = toLc(rawIva10);
  const iva5 = toLc(rawIva5);
  const grav10 = toLc(rawGrav10);
  const grav5 = toLc(rawGrav5);
  const exento = toLc(rawExento);
  const computedTotal = grav10.add(iva10).add(grav5).add(iva5).add(exento).round(0);
  const total =
    dTotalGs && dTotalGs.gt(zero)
      ? dTotalGs
      : !fxRate && dTotGral && dTotGral.gt(zero)
        ? dTotGral
        : computedTotal;

  return {
    gravado10Lc: grav10.toFixed(0),
    iva10Lc: iva10.toFixed(0),
    gravado5Lc: grav5.toFixed(0),
    iva5Lc: iva5.toFixed(0),
    exentoLc: exento.toFixed(0),
    totalLc: total.toFixed(0),
  };
}

export interface TesakaExportRecordInput {
  whtCertId?: number;
  certificateNumber: string;
  issueDate: string;
  issueDatePy?: string;
  taxType: string;
  whtCode: string;
  bpTaxId: string;
  bpName: string;
  invoiceRef?: string;
  timbradoNumber?: string | null;
  baseAmountLc: string | number;
  presumedBasePct?: string | number;
  ratePct: string | number;
  retainedAmountLc: string | number;
  currencyCode?: string;
  tesakaStatus?: string;
}

/**
 * Construye el payload oficial Tesakã (DNIT Paraguay) para importación de comprobantes de retención.
 */
export function buildTesakaOfficialPayload(
  records: readonly TesakaExportRecordInput[]
): Array<Record<string, unknown>> {
  return records.map((rec) => {
    const cleanTaxId = String(rec.bpTaxId ?? '').trim();
    const parts = cleanTaxId.split('-');
    const rucBody = parts[0] ?? cleanTaxId;
    const dv = parts.length > 1 ? (parts[1] ?? '').trim() : '';
    const isIva = String(rec.taxType ?? '').trim().toUpperCase() === 'IVA';
    const baseNum = Number(rec.baseAmountLc || 0);
    const rateNum = Number(rec.ratePct || 0);
    const retNum = Number(rec.retainedAmountLc || 0);
    const issueIso = String(rec.issueDate ?? '').slice(0, 10);

    return {
      atributos: {
        fechaCreacion: issueIso,
        fechaHoraCreacion: `${issueIso}T12:00:00`,
      },
      informado: {
        situacion: dv ? 'CONTRIBUYENTE' : 'NO_CONTRIBUYENTE',
        tipoIdentificacion: dv ? 'RUC' : 'CEDULA',
        ruc: rucBody,
        dv: dv || undefined,
        nombre: String(rec.bpName ?? '').trim(),
      },
      transaccion: {
        condicionCompra: 'CONTADO',
        numeroComprobanteVenta: String(rec.invoiceRef ?? rec.certificateNumber),
        fecha: issueIso,
        tipoComprobante: 1,
        numeroTimbrado: String(rec.timbradoNumber ?? ''),
      },
      retencion: {
        fecha: issueIso,
        moneda: String(rec.currencyCode ?? 'PYG').toUpperCase(),
        retencionRenta: !isIva,
        conceptoRenta: !isIva ? String(rec.whtCode ?? 'RET-IRE') : undefined,
        retencionIva: isIva,
        conceptoIva: isIva ? String(rec.whtCode ?? 'RET-IVA-30') : undefined,
        rentaPorcentaje: !isIva ? rateNum : 0,
        ivaPorcentaje: isIva ? rateNum : 0,
        montoRetenido: Math.round(retNum),
      },
      detalle: [
        {
          cantidad: 1,
          tasaAplica: '10',
          precioUnitario: Math.round(baseNum),
          descripcion: `Retención ${rec.taxType} (${rec.whtCode}) · Comp. ${rec.certificateNumber}`,
        },
      ],
    };
  });
}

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
  creditIvaAllocation?: 'DIRECT_TAXABLE' | 'DIRECT_EXEMPT' | 'PROPORTIONAL';
  sourceOrigin?: 'ERP' | 'SIFEN_INBOX' | 'MANUAL';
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
  ratePct?: string | number;
  presumedBasePct?: 30 | 50 | 70 | 100;
  retainedAmountLc?: string | number;
  currencyCode?: string;
  exchangeRate?: string | number;
  counterpartyAccountCode?: string;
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
  exportSalesLc: string;
  totalIvaDebitLc: string;
  ivaCredit10Lc: string;
  ivaCredit5Lc: string;
  ivaCreditDirectTaxableLc: string;
  ivaCreditDirectExemptLc: string;
  ivaCreditIndistinctRawLc: string;
  ivaProrationRatio: string;
  ivaCreditProratedDeductibleLc: string;
  ivaCreditNonDeductibleLc: string;
  creditNotesSalesIvaLc: string;
  creditNotesPurchasesIvaLc: string;
  priorCreditCarryforwardLc: string;
  whtSufferedIvaLc: string;
  taxPayableLc: string;
  creditCarryforwardLc: string;
  rg90Counts: { ventas: number; compras: number };
  reconciliationDeltaLc: string;
  journalEntryId: number | null;
  checksumSha256: string;
}

export interface TaxLossCarryforwardDto {
  carryforwardId: number;
  originFiscalYear: number;
  originalLossLc: string;
  usedAmountLc: string;
  remainingLossLc: string;
  expiresFiscalYear: number;
  status: 'ACTIVE' | 'EXHAUSTED' | 'EXPIRED';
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
  autoNonDeductibleGlLc: string;
  nonDeductibleExpensesLc: string;
  totalNonDeductibleExpensesLc: string;
  nonTaxableIncomeLc: string;
  availableLossCarryforwardLc: string;
  lossCarryforwardAppliedLc: string;
  taxableBaseLc: string;
  taxRatePct: number;
  determinedTaxLc: string;
  whtSufferedIreLc: string;
  advancesPaidLc: string;
  balancePayableLc: string;
  nextYearAdvances: PyIreAdvancesCalculation;
  methodUsed: string;
  warning: string | null;
  journalEntryId: number | null;
  lossCarryforwards: TaxLossCarryforwardDto[];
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
          `SELECT table_name
           FROM information_schema.tables
           WHERE table_schema = 'public'
             AND table_name IN ('fin_py_tax_declarations', 'fin_py_wht_certificates', 'fin_py_rg90_ledger')`
        );
        const present = new Set(chk.rows.map((r) => String(r.table_name)));
        if (
          !present.has('fin_py_tax_declarations') ||
          !present.has('fin_py_wht_certificates') ||
          !present.has('fin_py_rg90_ledger')
        ) {
          throw new Mod02ApiError(
            503,
            'MOD02_PY_TAX_SCHEMA_NOT_BOOTSTRAPPED',
            'Las tablas tributarias PY de Mod 02 no están inicializadas. Ejecutá "npm run db:bootstrap" (o "npm run db:bootstrap:test" en pruebas).'
          );
        }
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
           sale_condition, imputa_iva, imputa_ire, imputa_irp,
           credit_iva_allocation, source_origin, cdc_44, status
         ) VALUES (
           $1, $2, $3, $4, 'MANUAL',
           $5, $6, $7, $8,
           $9::DATE, $10, $11,
           $12, $13, $14, $15, $16, $17,
           $18, $19, $20, $21,
           $22, $23, $24, 'VALIDATED'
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
           credit_iva_allocation = EXCLUDED.credit_iva_allocation,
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
          input.creditIvaAllocation ?? 'DIRECT_TAXABLE',
          input.sourceOrigin ?? 'MANUAL',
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
          `SELECT i.doc_entry, i.doc_num, i.py_doc_type_code, i.timbrado_number, i.py_voucher_number,
                  i.bp_tax_id, i.bp_name, i.bp_ref_num, i.posting_date,
                  i.due_date, i.edocument_uuid, i.doc_total_lc,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 10 THEN l.line_total_lc ELSE 0 END), 0) AS grav10,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 10 THEN l.tax_amount_lc ELSE 0 END), 0) AS iva10,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 5 THEN l.line_total_lc ELSE 0 END), 0) AS grav5,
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
          const isNde = String(r.py_doc_type_code ?? 'FAC') === 'NDE';
          const timbrado = r.timbrado_number ? String(r.timbrado_number).trim() : '00000000';
          const voucher =
            String(r.py_voucher_number || r.bp_ref_num || '').trim() ||
            `001-${isNde ? '003' : '001'}-${String(r.doc_num).padStart(7, '0')}`;
          const ins = await client.query(
            `INSERT INTO fin_py_rg90_ledger (
               company_id, period_year, period_month, book_type, source_type, source_doc_entry,
               id_type_code, counterparty_tax_id, counterparty_name, voucher_type_code,
               issue_date, timbrado_number, voucher_number,
               gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc,
               sale_condition, imputa_iva, imputa_ire, imputa_irp, source_origin, cdc_44, status
             ) VALUES (
               $1, $2, $3, 'VENTAS', $4, $5,
               $6, $7, $8, $9,
               $10::DATE, $11, $12,
               $13, $14, $15, $16, $17, $18,
               $19, TRUE, TRUE, FALSE, 'ERP', $20, 'VALIDATED'
             )
             ON CONFLICT (company_id, book_type, timbrado_number, voucher_number, counterparty_tax_id)
             DO UPDATE SET
               gravado_10_lc = EXCLUDED.gravado_10_lc,
               iva_10_lc = EXCLUDED.iva_10_lc,
               gravado_5_lc = EXCLUDED.gravado_5_lc,
               iva_5_lc = EXCLUDED.iva_5_lc,
               exento_lc = EXCLUDED.exento_lc,
               total_lc = EXCLUDED.total_lc,
               cdc_44 = COALESCE(fin_py_rg90_ledger.cdc_44, EXCLUDED.cdc_44)
             WHERE fin_py_rg90_ledger.source_origin = 'ERP'`,
            [
              ctx.companyId,
              params.year,
              params.month,
              isNde ? 'SALES_DEBIT_MEMO' : 'SALES_INVOICE',
              Number(r.doc_entry),
              isRuc ? '11' : taxId === '0' ? '15' : '12',
              taxId,
              String(r.bp_name),
              isNde ? '111' : '109',
              isoDate(r.posting_date),
              timbrado,
              voucher,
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
        (await tableExistsInTx(client, 'sls_credit_memos')) &&
        (await tableExistsInTx(client, 'sls_credit_memo_lines'))
      ) {
        const cmSls = await client.query(
          `SELECT c.doc_entry, c.doc_num, c.timbrado_number, c.py_voucher_number,
                  c.bp_name, c.posting_date, c.edocument_uuid, c.doc_total_lc,
                  COALESCE(bp.tax_id, '44444401-7') AS bp_tax_id,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 10 THEN l.line_total_doc * COALESCE(c.exchange_rate, 1) ELSE 0 END), 0) AS grav10,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 10 THEN l.tax_amount_doc * COALESCE(c.exchange_rate, 1) ELSE 0 END), 0) AS iva10,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 5 THEN l.line_total_doc * COALESCE(c.exchange_rate, 1) ELSE 0 END), 0) AS grav5,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 5 THEN l.tax_amount_doc * COALESCE(c.exchange_rate, 1) ELSE 0 END), 0) AS iva5,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 0 THEN l.line_total_doc * COALESCE(c.exchange_rate, 1) ELSE 0 END), 0) AS exento
           FROM sls_credit_memos c
           LEFT JOIN bp_master bp ON bp.company_id = c.company_id AND bp.bp_id = c.bp_id
           LEFT JOIN sls_credit_memo_lines l ON l.doc_entry = c.doc_entry AND l.company_id = c.company_id
           WHERE c.company_id = $1
             AND c.doc_status <> 'CANCELLED'
             AND c.cancel_status = 'NONE'
             AND EXTRACT(YEAR FROM c.posting_date) = $2
             AND EXTRACT(MONTH FROM c.posting_date) = $3
           GROUP BY c.doc_entry, bp.tax_id`,
          [ctx.companyId, params.year, params.month]
        );
        for (const r of cmSls.rows) {
          const taxId = String(r.bp_tax_id || '44444401-7').trim();
          const timbrado = r.timbrado_number ? String(r.timbrado_number).trim() : '00000000';
          const voucher =
            String(r.py_voucher_number || '').trim() ||
            `001-002-${String(r.doc_num).padStart(7, '0')}`;
          const ins = await client.query(
            `INSERT INTO fin_py_rg90_ledger (
               company_id, period_year, period_month, book_type, source_type, source_doc_entry,
               id_type_code, counterparty_tax_id, counterparty_name, voucher_type_code,
               issue_date, timbrado_number, voucher_number,
               gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc,
               sale_condition, imputa_iva, imputa_ire, imputa_irp, source_origin, cdc_44, status
             ) VALUES (
               $1, $2, $3, 'VENTAS', 'SALES_CREDIT_MEMO', $4,
               $5, $6, $7, '110',
               $8::DATE, $9, $10,
               $11, $12, $13, $14, $15, $16,
               'CONTADO', TRUE, TRUE, FALSE, 'ERP', $17, 'VALIDATED'
             )
             ON CONFLICT (company_id, book_type, timbrado_number, voucher_number, counterparty_tax_id)
             DO UPDATE SET
               gravado_10_lc = EXCLUDED.gravado_10_lc,
               iva_10_lc = EXCLUDED.iva_10_lc,
               gravado_5_lc = EXCLUDED.gravado_5_lc,
               iva_5_lc = EXCLUDED.iva_5_lc,
               exento_lc = EXCLUDED.exento_lc,
               total_lc = EXCLUDED.total_lc,
               cdc_44 = COALESCE(fin_py_rg90_ledger.cdc_44, EXCLUDED.cdc_44)
             WHERE fin_py_rg90_ledger.source_origin = 'ERP'`,
            [
              ctx.companyId,
              params.year,
              params.month,
              Number(r.doc_entry),
              taxId.includes('-') ? '11' : '12',
              taxId,
              String(r.bp_name),
              isoDate(r.posting_date),
              timbrado,
              voucher,
              ErpDecimal.from(String(r.grav10), 0).toFixed(0),
              ErpDecimal.from(String(r.iva10), 0).toFixed(0),
              ErpDecimal.from(String(r.grav5), 0).toFixed(0),
              ErpDecimal.from(String(r.iva5), 0).toFixed(0),
              ErpDecimal.from(String(r.exento), 0).toFixed(0),
              ErpDecimal.from(String(r.doc_total_lc), 0).toFixed(0),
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
          `SELECT p.doc_entry, p.doc_num, p.py_voucher_type, p.bp_name, p.bp_ref_num, p.vendor_timbrado,
                  p.posting_date, p.due_date, p.total_lc, p.edocument_uuid,
                  COALESCE(bp.tax_id, '80000001-3') AS bp_tax_id,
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
          const vTypeRaw = String(r.py_voucher_type ?? 'FACTURA').toUpperCase();
          const voucherCode =
            vTypeRaw === 'AUTOFACTURA'
              ? '101'
              : vTypeRaw === 'BOLETA_RESIMPLE'
                ? '211'
                : vTypeRaw === 'DESPACHO_IMPORTACION'
                  ? '106'
                  : '109';
          const imputaIva = voucherCode !== '101' && voucherCode !== '211';
          const ins = await client.query(
            `INSERT INTO fin_py_rg90_ledger (
               company_id, period_year, period_month, book_type, source_type, source_doc_entry,
               id_type_code, counterparty_tax_id, counterparty_name, voucher_type_code,
               issue_date, timbrado_number, voucher_number,
               gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc,
               sale_condition, imputa_iva, imputa_ire, imputa_irp, source_origin, cdc_44, status
             ) VALUES (
               $1, $2, $3, 'COMPRAS', 'PURCH_INVOICE', $4,
               $5, $6, $7, $8,
               $9::DATE, $10, $11,
               $12, $13, $14, $15, $16, $17,
               $18, $19, TRUE, FALSE, 'ERP', $20, 'VALIDATED'
             )
             ON CONFLICT (company_id, book_type, timbrado_number, voucher_number, counterparty_tax_id)
             DO UPDATE SET imputa_iva = EXCLUDED.imputa_iva
             WHERE fin_py_rg90_ledger.source_origin = 'ERP'`,
            [
              ctx.companyId,
              params.year,
              params.month,
              Number(r.doc_entry),
              taxId.includes('-') ? '11' : '12',
              taxId,
              String(r.bp_name),
              voucherCode,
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
              imputaIva,
              r.edocument_uuid ? String(r.edocument_uuid) : null,
            ]
          );
          if ((ins.rowCount ?? 0) > 0) importedPurchases += 1;
        }
      }

      if (
        (await tableExistsInTx(client, 'pur_credit_memos')) &&
        (await tableExistsInTx(client, 'pur_credit_memo_lines'))
      ) {
        const purCm = await client.query(
          `SELECT c.doc_entry, c.doc_num, c.bp_name, c.bp_ref_num, c.posting_date, c.total_lc,
                  COALESCE(bp.tax_id, '80000001-3') AS bp_tax_id,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 10 THEN l.line_subtotal_lc ELSE 0 END), 0) AS grav10,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 10 THEN l.line_vat_lc ELSE 0 END), 0) AS iva10,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 5 THEN l.line_subtotal_lc ELSE 0 END), 0) AS grav5,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 5 THEN l.line_vat_lc ELSE 0 END), 0) AS iva5,
                  COALESCE(SUM(CASE WHEN l.tax_rate_pct = 0 THEN l.line_subtotal_lc ELSE 0 END), 0) AS exento
           FROM pur_credit_memos c
           LEFT JOIN bp_master bp ON bp.company_id = c.company_id AND bp.bp_id = c.bp_id
           LEFT JOIN pur_credit_memo_lines l ON l.doc_entry = c.doc_entry AND l.company_id = c.company_id
           WHERE c.company_id = $1
             AND c.doc_status <> 'CANCELLED'
             AND c.cancel_status = 'NONE'
             AND EXTRACT(YEAR FROM c.posting_date) = $2
             AND EXTRACT(MONTH FROM c.posting_date) = $3
           GROUP BY c.doc_entry, bp.tax_id`,
          [ctx.companyId, params.year, params.month]
        );
        for (const r of purCm.rows) {
          const taxId = String(r.bp_tax_id || '80000001-3').trim();
          const ins = await client.query(
            `INSERT INTO fin_py_rg90_ledger (
               company_id, period_year, period_month, book_type, source_type, source_doc_entry,
               id_type_code, counterparty_tax_id, counterparty_name, voucher_type_code,
               issue_date, timbrado_number, voucher_number,
               gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc,
               sale_condition, imputa_iva, imputa_ire, imputa_irp, source_origin, status
             ) VALUES (
               $1, $2, $3, 'COMPRAS', 'PURCH_CREDIT_MEMO', $4,
               '11', $5, $6, '110',
               $7::DATE, '00000000', $8,
               $9, $10, $11, $12, $13, $14,
               'CONTADO', TRUE, TRUE, FALSE, 'ERP', 'VALIDATED'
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
              String(r.bp_ref_num || `001-002-${String(r.doc_num).padStart(7, '0')}`),
              ErpDecimal.from(String(r.grav10), 0).toFixed(0),
              ErpDecimal.from(String(r.iva10), 0).toFixed(0),
              ErpDecimal.from(String(r.grav5), 0).toFixed(0),
              ErpDecimal.from(String(r.iva5), 0).toFixed(0),
              ErpDecimal.from(String(r.exento), 0).toFixed(0),
              ErpDecimal.from(String(r.total_lc), 0).toFixed(0),
            ]
          );
          if ((ins.rowCount ?? 0) > 0) importedPurchases += 1;
        }
      }

      if (await tableExistsInTx(client, 'sifen_inbox_documents')) {
        const inboxRes = await client.query(
          `SELECT * FROM sifen_inbox_documents
           WHERE company_id = $1
             AND doc_type_code IN ('FE', 'NCE', 'NDE')
             AND EXTRACT(YEAR FROM issue_timestamp) = $2
             AND EXTRACT(MONTH FROM issue_timestamp) = $3`,
          [ctx.companyId, params.year, params.month]
        );
        for (const r of inboxRes.rows) {
          const cdc = String(r.cdc_44).trim();
          const alreadyByCdc = await client.query(
            `SELECT 1 FROM fin_py_rg90_ledger
             WHERE company_id = $1 AND book_type = 'COMPRAS' AND cdc_44 = $2 LIMIT 1`,
            [ctx.companyId, cdc]
          );
          if (alreadyByCdc.rows.length > 0) continue;

          const docType = String(r.doc_type_code);
          const vCode = docType === 'NCE' ? '110' : docType === 'NDE' ? '111' : '109';
          const issueDt = isoDate(r.issue_timestamp);
          const amounts = extractRg90AmountsFromSifenXml(
            String(r.xml_raw ?? ''),
            String(r.total_gs ?? r.total_ope_lc ?? '0'),
            String(r.total_iva_lc ?? '0')
          );

          const ins = await client.query(
            `INSERT INTO fin_py_rg90_ledger (
               company_id, period_year, period_month, book_type, source_type,
               id_type_code, counterparty_tax_id, counterparty_name, voucher_type_code,
               issue_date, timbrado_number, voucher_number,
               gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc,
               sale_condition, imputa_iva, imputa_ire, imputa_irp, source_origin, cdc_44, status
             ) VALUES (
               $1, $2, $3, 'COMPRAS', 'SIFEN_INBOX',
               '11', $4, $5, $6,
               $7::DATE, $8, $9,
               $10, $11, $12, $13, $14, $15,
               'CONTADO', TRUE, TRUE, FALSE, 'SIFEN_INBOX', $16, 'VALIDATED'
             )
             ON CONFLICT (company_id, book_type, timbrado_number, voucher_number, counterparty_tax_id)
             DO NOTHING`,
            [
              ctx.companyId,
              params.year,
              params.month,
              String(r.issuer_ruc),
              String(r.issuer_name),
              vCode,
              issueDt,
              String(r.timbrado_number),
              String(r.voucher_number),
              amounts.gravado10Lc,
              amounts.iva10Lc,
              amounts.gravado5Lc,
              amounts.iva5Lc,
              amounts.exentoLc,
              amounts.totalLc,
              cdc,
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
      format?: 'JSON' | 'CSV' | 'TSV' | 'MARANGATU_TXT';
    }
  ): Promise<{
    periodYear: number;
    periodMonth: number;
    format: 'JSON' | 'CSV' | 'TSV' | 'MARANGATU_TXT';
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
        const isCreditNote = String(r.voucher_type_code) === '110';
        const acc = (cur: ErpDecimal, raw: unknown): ErpDecimal => {
          const val = ErpDecimal.from(String(raw), 0);
          return isCreditNote ? cur.sub(val) : cur.add(val);
        };
        g10 = acc(g10, r.gravado_10_lc);
        i10 = acc(i10, r.iva_10_lc);
        g5 = acc(g5, r.gravado_5_lc);
        i5 = acc(i5, r.iva_5_lc);
        ex = acc(ex, r.exento_lc);
        tot = acc(tot, r.total_lc);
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
          creditIvaAllocation: String(r.credit_iva_allocation ?? 'DIRECT_TAXABLE'),
          currencyCode: String(r.currency_code ?? 'PYG'),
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
      if (format === 'TSV' || format === 'MARANGATU_TXT') {
        const lines = rows.map((r) => formatRg90MarangatuRow(r));
        return {
          periodYear: params.year,
          periodMonth: params.month,
          format,
          filename: `RG90_${params.year}_${padM}_${book}.${format === 'MARANGATU_TXT' ? 'txt' : 'tsv'}`,
          contentType: format === 'MARANGATU_TXT' ? 'text/plain; charset=utf-8' : 'text/tab-separated-values; charset=utf-8',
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
            escapeCsvCell(formatIsoToParaguayDate(r.issueDate)),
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
    if (baseAmt.lt(0)) {
      throw new Mod02ApiError(422, 'TAX_WHT_INVALID_AMOUNT', 'La base de retención no puede ser negativa.');
    }

    const catalogEntry = PY_WHT_CODES.find((c) => c.code === input.whtCode.trim());
    const presumedBasePct: 30 | 50 | 70 | 100 =
      input.taxType === 'INR'
        ? input.presumedBasePct ?? catalogEntry?.presumedBasePct ?? 100
        : 100;

    let rate = ErpDecimal.from(input.ratePct ?? catalogEntry?.ratePct ?? 0, 2);
    let retained: ErpDecimal;
    if (input.taxType === 'INR') {
      const inrCalc = computeParaguayInrWithholding({
        grossAmountLc: baseAmt.toFixed(0),
        presumedBasePct,
      });
      if (input.ratePct === undefined) {
        rate = ErpDecimal.from(inrCalc.effectiveRatePct, 2);
      }
      retained =
        input.retainedAmountLc !== undefined && input.retainedAmountLc !== ''
          ? ErpDecimal.from(input.retainedAmountLc, 0)
          : ErpDecimal.from(inrCalc.withheldAmountLc, 0);
    } else {
      if (rate.lt(0)) {
        throw new Mod02ApiError(422, 'TAX_WHT_INVALID_AMOUNT', 'Base o tasa de retención inválida.');
      }
      retained =
        input.retainedAmountLc !== undefined && input.retainedAmountLc !== ''
          ? ErpDecimal.from(input.retainedAmountLc, 0)
          : baseAmt.mul(rate, 4, 'HALF_UP').div(100, 0, 'HALF_UP');
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      let resolvedBpId: number | null = input.bpId ?? null;
      if (!resolvedBpId && taxId) {
        const expectedBpTypes =
          input.direction === 'EMITIDA' ? ['VENDOR', 'BOTH'] : ['CUSTOMER', 'BOTH'];
        const bpRes = await client.query(
          `SELECT bp_id FROM bp_master
           WHERE company_id = $1 AND tax_id = $2 AND bp_type = ANY($3::text[])
           ORDER BY bp_id ASC LIMIT 1`,
          [ctx.companyId, taxId, expectedBpTypes]
        );
        if (bpRes.rows.length > 0) {
          resolvedBpId = Number(bpRes.rows[0].bp_id);
        }
      }

      let journalEntryId: number | null = null;
      if (input.postJournalEntry && retained.gt(0)) {
        const retStr = retained.toFixed(0);
        const explicitCounterparty = input.counterpartyAccountCode?.trim() || null;
        const liabilityAcct =
          input.taxType === 'IVA'
            ? '2.1.05.004'
            : input.taxType === 'IDU'
              ? '2.1.05.006'
              : input.taxType === 'INR'
                ? '2.1.05.007'
                : '2.1.05.008';
        const assetAcct =
          input.taxType === 'IVA'
            ? '1.1.05.003'
            : input.taxType === 'IRE'
              ? '1.1.05.005'
              : '1.1.05.008';

        const lines =
          input.direction === 'EMITIDA'
            ? [
                explicitCounterparty
                  ? {
                      accountCode: explicitCounterparty,
                      debitLC: retStr,
                      lineMemo: `Retención ${input.taxType} emitida ${input.certificateNumber}`,
                    }
                  : resolvedBpId
                    ? {
                        accountCode: '2.1.01.001',
                        bpId: resolvedBpId,
                        debitLC: retStr,
                        lineMemo: `Compensación CxP Retención ${input.taxType} ${input.certificateNumber}`,
                      }
                    : {
                        accountCode: '2.1.01.009',
                        debitLC: retStr,
                        lineMemo: `Retención ${input.taxType} emitida a aplicar ${input.certificateNumber}`,
                      },
                {
                  accountCode: liabilityAcct,
                  creditLC: retStr,
                  lineMemo: `Retención ${input.taxType} a depositar Tesakã ${input.certificateNumber}`,
                },
              ]
            : [
                {
                  accountCode: assetAcct,
                  debitLC: retStr,
                  lineMemo: `Retención ${input.taxType} sufrida ${input.certificateNumber}`,
                },
                explicitCounterparty
                  ? {
                      accountCode: explicitCounterparty,
                      creditLC: retStr,
                      lineMemo: `Compensación retención ${input.taxType} ${input.certificateNumber}`,
                    }
                  : resolvedBpId
                    ? {
                        accountCode: '1.1.02.001',
                        bpId: resolvedBpId,
                        creditLC: retStr,
                        lineMemo: `Compensación CxC Retención ${input.taxType} ${input.certificateNumber}`,
                      }
                    : {
                        accountCode: '1.1.02.009',
                        creditLC: retStr,
                        lineMemo: `Compensación retención ${input.taxType} ${input.certificateNumber}`,
                      },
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
           base_amount_lc, rate_pct, presumed_base_pct, effective_rate_pct, retained_amount_lc,
           currency_code, exchange_rate, counterparty_account_code,
           journal_entry_id, status, remarks, created_by
         ) VALUES (
           $1, $2, $3, $4, $5::DATE,
           $6, $7, $8, $9, $10, $11,
           $12, $13, $14, $15, $16,
           $17::erp_currency, $18, $19,
           $20, 'POSTED', $21, $22
         ) RETURNING wht_cert_id, certificate_number, retained_amount_lc`,
        [
          ctx.companyId,
          input.direction,
          input.certificateNumber.trim(),
          input.timbradoNumber ?? null,
          input.issueDate.slice(0, 10),
          resolvedBpId,
          taxId,
          input.bpName.trim(),
          input.taxType,
          input.whtCode.trim(),
          input.invoiceRef ?? null,
          baseAmt.toFixed(0),
          rate.toFixed(2),
          presumedBasePct,
          rate.toFixed(4),
          retained.toFixed(0),
          (input.currencyCode ?? 'PYG').toUpperCase(),
          String(input.exchangeRate ?? 1),
          input.counterpartyAccountCode?.trim() || null,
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

  async exportTesakaWithholdings(
    ctx: Mod02Context,
    params: { year: number; month: number; format?: 'JSON' | 'CSV'; markExported?: boolean }
  ): Promise<{
    periodYear: number;
    periodMonth: number;
    format: 'JSON' | 'CSV';
    filename: string;
    contentType: string;
    count: number;
    totalRetainedLc: string;
    content: string;
    records: Array<Record<string, unknown>>;
  }> {
    await this.ensureSchemaInitialized();
    const format = params.format ?? 'JSON';
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM fin_py_wht_certificates
         WHERE company_id = $1
           AND direction = 'EMITIDA'
           AND status = 'POSTED'
           AND EXTRACT(YEAR FROM issue_date) = $2
           AND EXTRACT(MONTH FROM issue_date) = $3
         ORDER BY issue_date ASC, wht_cert_id ASC`,
        [ctx.companyId, params.year, params.month]
      );

      let totalRet = ErpDecimal.zero(0);
      const records = res.rows.map((r) => {
        totalRet = totalRet.add(ErpDecimal.from(String(r.retained_amount_lc ?? '0'), 0));
        return {
          whtCertId: Number(r.wht_cert_id),
          certificateNumber: String(r.certificate_number),
          issueDate: isoDate(r.issue_date),
          issueDatePy: formatIsoToParaguayDate(isoDate(r.issue_date)),
          taxType: String(r.tax_type),
          whtCode: String(r.wht_code),
          bpTaxId: String(r.bp_tax_id),
          bpName: String(r.bp_name),
          invoiceRef: r.invoice_ref ? String(r.invoice_ref) : '',
          timbradoNumber: r.timbrado_number ? String(r.timbrado_number) : null,
          baseAmountLc: String(r.base_amount_lc),
          presumedBasePct: String(r.presumed_base_pct ?? '100'),
          ratePct: String(r.rate_pct),
          retainedAmountLc: String(r.retained_amount_lc),
          currencyCode: String(r.currency_code ?? 'PYG'),
          tesakaStatus: String(r.tesaka_status ?? 'PENDING_EXPORT'),
        };
      });

      if (params.markExported && records.length > 0) {
        const ids = records.map((x) => x.whtCertId);
        await client.query(
          `UPDATE fin_py_wht_certificates
           SET tesaka_status = 'EXPORTED', tesaka_exported_at = NOW()
           WHERE company_id = $1 AND wht_cert_id = ANY($2::bigint[])`,
          [ctx.companyId, ids]
        );
      }

      const padM = String(params.month).padStart(2, '0');
      if (format === 'CSV') {
        const header = [
          'NRO_COMPROBANTE',
          'FECHA',
          'IMPUESTO',
          'CODIGO',
          'RUC_CI',
          'RAZON_SOCIAL',
          'COMPROBANTE_BASE',
          'BASE_IMPONIBLE',
          'BASE_PRESUNTA_PCT',
          'TASA_EFECTIVA_PCT',
          'MONTO_RETENIDO',
        ].join(';');
        const body = records.map((rec) =>
          [
            escapeCsvCell(rec.certificateNumber),
            escapeCsvCell(rec.issueDatePy),
            escapeCsvCell(rec.taxType),
            escapeCsvCell(rec.whtCode),
            escapeCsvCell(rec.bpTaxId),
            escapeCsvCell(rec.bpName),
            escapeCsvCell(rec.invoiceRef),
            rec.baseAmountLc,
            rec.presumedBasePct,
            rec.ratePct,
            rec.retainedAmountLc,
          ].join(';')
        );
        return {
          periodYear: params.year,
          periodMonth: params.month,
          format: 'CSV',
          filename: `TESAKA_RETENCIONES_${params.year}_${padM}.csv`,
          contentType: 'text/csv; charset=utf-8',
          count: records.length,
          totalRetainedLc: totalRet.toFixed(0),
          content: [header, ...body].join('\n'),
          records,
        };
      }

      return {
        periodYear: params.year,
        periodMonth: params.month,
        format: 'JSON',
        filename: `TESAKA_RETENCIONES_${params.year}_${padM}.json`,
        contentType: 'application/json; charset=utf-8',
        count: records.length,
        totalRetainedLc: totalRet.toFixed(0),
        content: JSON.stringify(
          {
            schema: 'DNIT_TESAKA_RETENCIONES_PY',
            periodYear: params.year,
            periodMonth: params.month,
            count: records.length,
            totalRetainedLc: totalRet.toFixed(0),
            comprobantes: buildTesakaOfficialPayload(records),
            records,
          },
          null,
          2
        ),
        records,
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
        presumedBasePct: String(r.presumed_base_pct ?? '100'),
        ratePct: String(r.rate_pct),
        retainedAmountLc: String(r.retained_amount_lc),
        tesakaStatus: String(r.tesaka_status ?? 'PENDING_EXPORT'),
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

      // 1. Leer Libro RG 90 del período (Notas de Crédito '110' descuentan débito/crédito + prorrateo Art. 89 Ley 6380)
      const rg90Res = await client.query(
        `SELECT book_type,
                COALESCE(credit_iva_allocation, 'DIRECT_TAXABLE') AS credit_alloc,
                COUNT(*)::INT AS cnt,
                COALESCE(SUM(CASE WHEN voucher_type_code = '110' THEN -gravado_10_lc ELSE gravado_10_lc END), 0)::NUMERIC(19,0) AS grav10,
                COALESCE(SUM(CASE WHEN voucher_type_code = '110' THEN -iva_10_lc ELSE iva_10_lc END), 0)::NUMERIC(19,0) AS iva10,
                COALESCE(SUM(CASE WHEN voucher_type_code = '110' THEN -gravado_5_lc ELSE gravado_5_lc END), 0)::NUMERIC(19,0) AS grav5,
                COALESCE(SUM(CASE WHEN voucher_type_code = '110' THEN -iva_5_lc ELSE iva_5_lc END), 0)::NUMERIC(19,0) AS iva5,
                COALESCE(SUM(CASE WHEN voucher_type_code = '110' THEN -exento_lc ELSE exento_lc END), 0)::NUMERIC(19,0) AS exento,
                COALESCE(SUM(CASE WHEN voucher_type_code = '110' THEN (iva_10_lc + iva_5_lc) ELSE 0 END), 0)::NUMERIC(19,0) AS nc_iva
         FROM fin_py_rg90_ledger
         WHERE company_id = $1 AND period_year = $2 AND period_month = $3 AND status = 'VALIDATED'
         GROUP BY book_type, COALESCE(credit_iva_allocation, 'DIRECT_TAXABLE')`,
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
      let ivaCreditDirectTaxable = ErpDecimal.zero(0);
      let ivaCreditDirectExempt = ErpDecimal.zero(0);
      let ivaCreditIndistinctRaw = ErpDecimal.zero(0);
      let creditNotesSalesIva = ErpDecimal.zero(0);
      let creditNotesPurchasesIva = ErpDecimal.zero(0);

      for (const r of rg90Res.rows) {
        const bt = String(r.book_type);
        const alloc = String(r.credit_alloc ?? 'DIRECT_TAXABLE');
        if (bt === 'VENTAS') {
          rgSalesCount += Number(r.cnt);
          rgBase10 = rgBase10.add(ErpDecimal.from(String(r.grav10), 0));
          rgDeb10 = rgDeb10.add(ErpDecimal.from(String(r.iva10), 0));
          rgBase5 = rgBase5.add(ErpDecimal.from(String(r.grav5), 0));
          rgDeb5 = rgDeb5.add(ErpDecimal.from(String(r.iva5), 0));
          rgExemptSales = rgExemptSales.add(ErpDecimal.from(String(r.exento), 0));
          creditNotesSalesIva = creditNotesSalesIva.add(ErpDecimal.from(String(r.nc_iva), 0));
        } else if (bt === 'COMPRAS') {
          rgPurchCount += Number(r.cnt);
          const rowIva10 = ErpDecimal.from(String(r.iva10), 0);
          const rowIva5 = ErpDecimal.from(String(r.iva5), 0);
          const rowIvaSum = rowIva10.add(rowIva5);
          rgCred10 = rgCred10.add(rowIva10);
          rgCred5 = rgCred5.add(rowIva5);
          creditNotesPurchasesIva = creditNotesPurchasesIva.add(ErpDecimal.from(String(r.nc_iva), 0));
          if (alloc === 'DIRECT_EXEMPT') {
            ivaCreditDirectExempt = ivaCreditDirectExempt.add(rowIvaSum);
          } else if (alloc === 'PROPORTIONAL') {
            ivaCreditIndistinctRaw = ivaCreditIndistinctRaw.add(rowIvaSum);
          } else {
            ivaCreditDirectTaxable = ivaCreditDirectTaxable.add(rowIvaSum);
          }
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

      // Prorrateo Art. 89 Ley 6380 (si existen ventas exentas y crédito indistinto o exento directo)
      const taxableSalesTotal = taxBase10.add(taxBase5);
      const totalPeriodSales = taxableSalesTotal.add(rgExemptSales);
      const prorationRatioDec =
        rgExemptSales.gt(0) && totalPeriodSales.gt(0)
          ? taxableSalesTotal.div(totalPeriodSales, 6, 'HALF_UP')
          : ErpDecimal.from('1', 6);
      const ivaCreditProratedDeductible = ivaCreditIndistinctRaw
        .mul(prorationRatioDec, 4, 'HALF_UP')
        .round(0);
      const indistinctNonDeductible = ivaCreditIndistinctRaw.sub(ivaCreditProratedDeductible);
      const ivaCreditNonDeductible = ivaCreditDirectExempt.add(indistinctNonDeductible);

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
      const grossTotalIvaCredit = ivaCredit10.add(ivaCredit5);
      const deductiblePeriodCredit = grossTotalIvaCredit.gt(ivaCreditNonDeductible)
        ? grossTotalIvaCredit.sub(ivaCreditNonDeductible)
        : ErpDecimal.zero(0);
      const totalIvaCredit = deductiblePeriodCredit.add(priorCarry);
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
        if (ivaCreditNonDeductible.gt(0)) {
          liqLines.push({
            accountCode: '6.1.09.002',
            debitLC: ivaCreditNonDeductible.toFixed(0),
            lineMemo: 'IVA Crédito No Deducible por Prorrateo Art. 89 Ley 6380',
          });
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
             tax_payable_lc, credit_carryforward_lc,
             iva_credit_direct_taxable_lc, iva_credit_direct_exempt_lc, iva_credit_indistinct_raw_lc,
             iva_proration_ratio, iva_credit_prorated_deductible_lc, iva_credit_non_deductible_lc,
             export_sales_lc, credit_notes_sales_iva_lc, credit_notes_purchases_iva_lc,
             payload_json, checksum_sha256, journal_entry_id,
             created_by, updated_at
           ) VALUES (
             $1, 'FORM_120_IVA', $2, $3, $4, $5::DATE, $6,
             $7, $8, $9, $10, $11,
             $12, $13, $14, $15,
             $16, $17,
             $18, $19, $20,
             $21, $22, $23,
             0, $24, $25,
             $26::JSONB, $27, $28,
             $29, NOW()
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
             iva_credit_direct_taxable_lc = EXCLUDED.iva_credit_direct_taxable_lc,
             iva_credit_direct_exempt_lc = EXCLUDED.iva_credit_direct_exempt_lc,
             iva_credit_indistinct_raw_lc = EXCLUDED.iva_credit_indistinct_raw_lc,
             iva_proration_ratio = EXCLUDED.iva_proration_ratio,
             iva_credit_prorated_deductible_lc = EXCLUDED.iva_credit_prorated_deductible_lc,
             iva_credit_non_deductible_lc = EXCLUDED.iva_credit_non_deductible_lc,
             credit_notes_sales_iva_lc = EXCLUDED.credit_notes_sales_iva_lc,
             credit_notes_purchases_iva_lc = EXCLUDED.credit_notes_purchases_iva_lc,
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
            ivaCreditDirectTaxable.toFixed(0),
            ivaCreditDirectExempt.toFixed(0),
            ivaCreditIndistinctRaw.toFixed(0),
            prorationRatioDec.toFixed(6),
            ivaCreditProratedDeductible.toFixed(0),
            ivaCreditNonDeductible.toFixed(0),
            creditNotesSalesIva.toFixed(0),
            creditNotesPurchasesIva.toFixed(0),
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
        exportSalesLc: '0',
        totalIvaDebitLc: totalIvaDebit.toFixed(0),
        ivaCredit10Lc: ivaCredit10.toFixed(0),
        ivaCredit5Lc: ivaCredit5.toFixed(0),
        ivaCreditDirectTaxableLc: ivaCreditDirectTaxable.toFixed(0),
        ivaCreditDirectExemptLc: ivaCreditDirectExempt.toFixed(0),
        ivaCreditIndistinctRawLc: ivaCreditIndistinctRaw.toFixed(0),
        ivaProrationRatio: prorationRatioDec.toFixed(6),
        ivaCreditProratedDeductibleLc: ivaCreditProratedDeductible.toFixed(0),
        ivaCreditNonDeductibleLc: ivaCreditNonDeductible.toFixed(0),
        creditNotesSalesIvaLc: creditNotesSalesIva.toFixed(0),
        creditNotesPurchasesIvaLc: creditNotesPurchasesIva.toFixed(0),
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

  async listTaxLossCarryforwards(ctx: Mod02Context): Promise<TaxLossCarryforwardDto[]> {
    await this.ensureSchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (!(await tableExistsInTx(client, 'fin_py_tax_loss_carryforwards'))) {
        return [];
      }
      const res = await client.query(
        `SELECT carryforward_id, origin_fiscal_year, original_loss_lc, used_amount_lc,
                remaining_loss_lc, expires_fiscal_year, status
         FROM fin_py_tax_loss_carryforwards
         WHERE company_id = $1
         ORDER BY origin_fiscal_year ASC
         LIMIT 100`,
        [ctx.companyId]
      );
      return res.rows.map((r) => ({
        carryforwardId: Number(r.carryforward_id),
        originFiscalYear: Number(r.origin_fiscal_year),
        originalLossLc: String(r.original_loss_lc),
        usedAmountLc: String(r.used_amount_lc),
        remainingLossLc: String(r.remaining_loss_lc),
        expiresFiscalYear: Number(r.expires_fiscal_year),
        status: String(r.status) as TaxLossCarryforwardDto['status'],
      }));
    });
  }

  async registerTaxLossCarryforward(
    ctx: Mod02Context,
    input: {
      originFiscalYear: number;
      originalLossLc: string | number;
      sourceDeclarationId?: number | null;
    }
  ): Promise<TaxLossCarryforwardDto> {
    await this.ensureSchemaInitialized();
    const loss = ErpDecimal.from(input.originalLossLc, 0);
    if (loss.lte(0)) {
      throw new Mod02ApiError(
        422,
        'TAX_IRE_INVALID_LOSS',
        'El quebranto o pérdida fiscal debe ser mayor a cero.'
      );
    }
    if (!Number.isInteger(input.originFiscalYear) || input.originFiscalYear < 2015) {
      throw new Mod02ApiError(
        422,
        'TAX_IRE_INVALID_YEAR',
        'El ejercicio de origen de la pérdida fiscal es inválido.'
      );
    }
    const expiresFiscalYear = input.originFiscalYear + 5;
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (!(await tableExistsInTx(client, 'fin_py_tax_loss_carryforwards'))) {
        throw new Mod02ApiError(
          503,
          'MOD02_PY_TAX_PHASE2_NOT_BOOTSTRAPPED',
          'Falta aplicar la migración Fase 2 (erp_mod20_py_accounting_phase2.sql).'
        );
      }
      const existing = await client.query(
        `SELECT used_amount_lc FROM fin_py_tax_loss_carryforwards
         WHERE company_id = $1 AND origin_fiscal_year = $2`,
        [ctx.companyId, input.originFiscalYear]
      );
      const usedPrev = existing.rows.length
        ? ErpDecimal.from(String(existing.rows[0].used_amount_lc), 0)
        : ErpDecimal.zero(0);
      const remaining = loss.sub(usedPrev).gt(0) ? loss.sub(usedPrev) : ErpDecimal.zero(0);
      const status = remaining.isZero() ? 'EXHAUSTED' : 'ACTIVE';

      const up = await client.query(
        `INSERT INTO fin_py_tax_loss_carryforwards (
           company_id, origin_fiscal_year, original_loss_lc, used_amount_lc,
           remaining_loss_lc, expires_fiscal_year, status, source_declaration_id, updated_at
         ) VALUES (
           $1, $2, $3, $4,
           $5, $6, $7, $8, NOW()
         )
         ON CONFLICT (company_id, origin_fiscal_year) DO UPDATE SET
           original_loss_lc = EXCLUDED.original_loss_lc,
           remaining_loss_lc = GREATEST(0, EXCLUDED.original_loss_lc - fin_py_tax_loss_carryforwards.used_amount_lc),
           expires_fiscal_year = EXCLUDED.expires_fiscal_year,
           status = CASE
             WHEN GREATEST(0, EXCLUDED.original_loss_lc - fin_py_tax_loss_carryforwards.used_amount_lc) = 0 THEN 'EXHAUSTED'
             ELSE 'ACTIVE'
           END,
           source_declaration_id = COALESCE(EXCLUDED.source_declaration_id, fin_py_tax_loss_carryforwards.source_declaration_id),
           updated_at = NOW()
         RETURNING carryforward_id, origin_fiscal_year, original_loss_lc, used_amount_lc,
                   remaining_loss_lc, expires_fiscal_year, status`,
        [
          ctx.companyId,
          input.originFiscalYear,
          loss.toFixed(0),
          usedPrev.toFixed(0),
          remaining.toFixed(0),
          expiresFiscalYear,
          status,
          input.sourceDeclarationId ?? null,
        ]
      );
      const r = up.rows[0];
      return {
        carryforwardId: Number(r.carryforward_id),
        originFiscalYear: Number(r.origin_fiscal_year),
        originalLossLc: String(r.original_loss_lc),
        usedAmountLc: String(r.used_amount_lc),
        remainingLossLc: String(r.remaining_loss_lc),
        expiresFiscalYear: Number(r.expires_fiscal_year),
        status: String(r.status) as TaxLossCarryforwardDto['status'],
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
      applyLossCarryforward?: boolean;
      persist?: boolean;
      postProvisionJe?: boolean;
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
      const manualNonDeductible = ErpDecimal.from(input.nonDeductibleExpensesLc ?? 0, 0);
      const nonTaxable = ErpDecimal.from(input.nonTaxableIncomeLc ?? 0, 0);

      // Detectar gastos marcados is_ire_deductible = FALSE directamente del Libro Mayor
      const colChk = await client.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'fin_chart_of_accounts'
           AND column_name = 'is_ire_deductible'
         LIMIT 1`
      );
      let autoNonDeductibleGl = ErpDecimal.zero(0);
      if (colChk.rows.length > 0) {
        const ndRes = await client.query(
          `SELECT COALESCE(SUM(jel.debit_lc - jel.credit_lc), 0)::NUMERIC(19,0) AS tot
           FROM fin_journal_entry_lines jel
           JOIN fin_journal_entries je ON je.trans_id = jel.trans_id AND je.company_id = jel.company_id
           JOIN fin_chart_of_accounts coa ON coa.account_id = jel.account_id AND coa.company_id = jel.company_id
           WHERE jel.company_id = $1
             AND coa.account_type = 'EXPENSE'
             AND COALESCE(coa.is_ire_deductible, TRUE) = FALSE
             AND je.posting_date BETWEEN $2::DATE AND $3::DATE
             AND COALESCE(je.trans_type, 30) <> -3`,
          [ctx.companyId, fromDate, toDate]
        );
        const ndVal = ErpDecimal.from(String(ndRes.rows[0]?.tot ?? '0'), 0);
        autoNonDeductibleGl = ndVal.gt(0) ? ndVal : ErpDecimal.zero(0);
      }
      const totalNonDeductible = autoNonDeductibleGl.add(manualNonDeductible);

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

      const hasLossTables =
        (await tableExistsInTx(client, 'fin_py_tax_loss_carryforwards')) &&
        (await tableExistsInTx(client, 'fin_py_tax_loss_applications'));

      let formCode: IreAnnualComputationResult['formCode'] = 'FORM_500_IRE_GENERAL';
      let taxableBase = ErpDecimal.zero(0);
      let determinedTax = ErpDecimal.zero(0);
      let taxRatePct: number = PARAGUAY_NORMATIVE_2026.ireGeneralRatePct;
      let methodUsed = 'IRE_GENERAL_CONTABLE';
      let warning: string | null = null;
      let availableLossCarryforward = ErpDecimal.zero(0);
      let lossCarryforwardApplied = ErpDecimal.zero(0);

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
        const baseBeforeLoss = accountingNet.add(totalNonDeductible).sub(nonTaxable);

        if (hasLossTables) {
          // Expirar pérdidas cuyo ejercicio límite ya venció (< input.fiscalYear)
          await client.query(
            `UPDATE fin_py_tax_loss_carryforwards
             SET status = 'EXPIRED', updated_at = NOW()
             WHERE company_id = $1
               AND status = 'ACTIVE'
               AND expires_fiscal_year < $2`,
            [ctx.companyId, input.fiscalYear]
          );

          // Si se persiste el cálculo del ejercicio, revertir aplicaciones previas del mismo ejercicio para mantener idempotencia
          if (input.persist) {
            const prevApps = await client.query(
              `SELECT application_id, carryforward_id, applied_amount_lc
               FROM fin_py_tax_loss_applications
               WHERE company_id = $1 AND target_fiscal_year = $2`,
              [ctx.companyId, input.fiscalYear]
            );
            for (const app of prevApps.rows) {
              await client.query(
                `UPDATE fin_py_tax_loss_carryforwards
                 SET used_amount_lc = GREATEST(0, used_amount_lc - $3),
                     remaining_loss_lc = remaining_loss_lc + $3,
                     status = 'ACTIVE',
                     updated_at = NOW()
                 WHERE company_id = $1 AND carryforward_id = $2`,
                [ctx.companyId, Number(app.carryforward_id), String(app.applied_amount_lc)]
              );
            }
            await client.query(
              `DELETE FROM fin_py_tax_loss_applications
               WHERE company_id = $1 AND target_fiscal_year = $2`,
              [ctx.companyId, input.fiscalYear]
            );
          }

          // Consultar saldo disponible elegible para input.fiscalYear (sumando lo aplicado previamente en este mismo año cuando persist=false)
          const poolRes = await client.query(
            `SELECT c.carryforward_id, c.origin_fiscal_year, c.remaining_loss_lc,
                    COALESCE(a.applied_amount_lc, 0) AS already_this_year_lc
             FROM fin_py_tax_loss_carryforwards c
             LEFT JOIN fin_py_tax_loss_applications a
               ON a.company_id = c.company_id
              AND a.carryforward_id = c.carryforward_id
              AND a.target_fiscal_year = $2
             WHERE c.company_id = $1
               AND c.origin_fiscal_year < $2
               AND c.expires_fiscal_year >= $2
               AND c.status IN ('ACTIVE', 'EXHAUSTED')
             ORDER BY c.origin_fiscal_year ASC`,
            [ctx.companyId, input.fiscalYear]
          );

          const eligibleRows = poolRes.rows
            .map((r) => ({
              carryforwardId: Number(r.carryforward_id),
              originFiscalYear: Number(r.origin_fiscal_year),
              avail: ErpDecimal.from(String(r.remaining_loss_lc), 0).add(
                ErpDecimal.from(String(r.already_this_year_lc), 0)
              ),
            }))
            .filter((r) => r.avail.gt(0));

          for (const er of eligibleRows) {
            availableLossCarryforward = availableLossCarryforward.add(er.avail);
          }

          if (baseBeforeLoss.gt(0) && input.applyLossCarryforward !== false && availableLossCarryforward.gt(0)) {
            const cap20 = baseBeforeLoss
              .mul(20, 4, 'HALF_UP')
              .div(100, 0, 'HALF_UP');
            const targetApply = availableLossCarryforward.gt(cap20) ? cap20 : availableLossCarryforward;
            let remainingToApply = targetApply;

            for (const er of eligibleRows) {
              if (remainingToApply.lte(0)) break;
              const take = er.avail.gt(remainingToApply) ? remainingToApply : er.avail;
              if (take.gt(0)) {
                lossCarryforwardApplied = lossCarryforwardApplied.add(take);
                remainingToApply = remainingToApply.sub(take);

                if (input.persist) {
                  await client.query(
                    `INSERT INTO fin_py_tax_loss_applications (
                       company_id, carryforward_id, target_fiscal_year, applied_amount_lc
                     ) VALUES ($1, $2, $3, $4)`,
                    [ctx.companyId, er.carryforwardId, input.fiscalYear, take.toFixed(0)]
                  );
                  await client.query(
                    `UPDATE fin_py_tax_loss_carryforwards
                     SET used_amount_lc = used_amount_lc + $3,
                         remaining_loss_lc = GREATEST(0, remaining_loss_lc - $3),
                         status = CASE WHEN remaining_loss_lc - $3 <= 0 THEN 'EXHAUSTED' ELSE 'ACTIVE' END,
                         updated_at = NOW()
                     WHERE company_id = $1 AND carryforward_id = $2`,
                    [ctx.companyId, er.carryforwardId, take.toFixed(0)]
                  );
                }
              }
            }
          }
        }

        if (baseBeforeLoss.lt(0)) {
          taxableBase = ErpDecimal.zero(0);
          if (input.persist && hasLossTables) {
            const newLoss = baseBeforeLoss.abs();
            await client.query(
              `INSERT INTO fin_py_tax_loss_carryforwards (
                 company_id, origin_fiscal_year, original_loss_lc, used_amount_lc,
                 remaining_loss_lc, expires_fiscal_year, status, updated_at
               ) VALUES ($1, $2, $3, 0, $3, $4, 'ACTIVE', NOW())
               ON CONFLICT (company_id, origin_fiscal_year) DO UPDATE SET
                 original_loss_lc = EXCLUDED.original_loss_lc,
                 remaining_loss_lc = GREATEST(0, EXCLUDED.original_loss_lc - fin_py_tax_loss_carryforwards.used_amount_lc),
                 expires_fiscal_year = EXCLUDED.expires_fiscal_year,
                 status = CASE
                   WHEN GREATEST(0, EXCLUDED.original_loss_lc - fin_py_tax_loss_carryforwards.used_amount_lc) = 0 THEN 'EXHAUSTED'
                   ELSE 'ACTIVE'
                 END,
                 updated_at = NOW()`,
              [ctx.companyId, input.fiscalYear, newLoss.toFixed(0), input.fiscalYear + 5]
            );
          }
        } else {
          const netAfterLoss = baseBeforeLoss.sub(lossCarryforwardApplied);
          taxableBase = netAfterLoss.gt(0) ? netAfterLoss : ErpDecimal.zero(0);
        }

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
        autoNonDeductibleGlLc: autoNonDeductibleGl.toFixed(0),
        totalNonDeductibleExpensesLc: totalNonDeductible.toFixed(0),
        lossCarryforwardAppliedLc: lossCarryforwardApplied.toFixed(0),
        taxableBaseLc: taxableBase.toFixed(0),
        determinedTaxLc: determinedTax.toFixed(0),
        whtSufferedIreLc: whtSuffered.toFixed(0),
        advancesPaidLc: advancesPaid.toFixed(0),
        balancePayableLc: balancePayable.toFixed(0),
        nextYearAdvances,
      };
      const checksumSha256 = sha256Hex(payload);

      let declarationId: number | null = null;
      let journalEntryId: number | null = null;

      if (input.persist) {
        const declColsChk = await client.query(
          `SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'fin_py_tax_declarations'
             AND column_name = 'auto_non_deductible_gl_lc'
           LIMIT 1`
        );
        const hasDeclPhase2Cols = declColsChk.rows.length > 0;

        const existingDecl = await client.query(
          `SELECT declaration_id, journal_entry_id FROM fin_py_tax_declarations
           WHERE company_id = $1 AND form_code = $2 AND period_year = $3 AND period_month = 0
           LIMIT 1`,
          [ctx.companyId, formCode, input.fiscalYear]
        );
        if (existingDecl.rows.length && existingDecl.rows[0].journal_entry_id) {
          journalEntryId = Number(existingDecl.rows[0].journal_entry_id);
        }

        if (input.postProvisionJe && determinedTax.gt(0) && journalEntryId === null) {
          const je = await this.finance.postJournalEntryInTx(client, ctx, {
            postingDate: toDate,
            memo: `Provisión ${formCode} Ejercicio ${input.fiscalYear}`,
            ref1: `IRE-${input.fiscalYear}`,
            lines: [
              {
                accountCode: '6.2.01.001',
                debitLC: determinedTax.toFixed(0),
                lineMemo: `Impuesto a la Renta Empresarial ${input.fiscalYear}`,
              },
              {
                accountCode: '2.1.05.005',
                creditLC: determinedTax.toFixed(0),
                lineMemo: `IRE a Pagar DNIT Ejercicio ${input.fiscalYear}`,
              },
            ],
          });
          journalEntryId = je.transId;
        }

        const up = hasDeclPhase2Cols
          ? await client.query(
              `INSERT INTO fin_py_tax_declarations (
                 company_id, form_code, period_year, period_month, ruc_emisor, due_date, status,
                 tax_base_10_lc, wht_suffered_lc, prior_credit_carryforward_lc, tax_payable_lc,
                 auto_non_deductible_gl_lc, loss_carryforward_applied_lc, journal_entry_id,
                 payload_json, checksum_sha256, created_by, updated_at
               ) VALUES (
                 $1, $2, $3, 0, $4, $5::DATE, $6,
                 $7, $8, $9, $10,
                 $11, $12, $13,
                 $14::JSONB, $15, $16, NOW()
               )
               ON CONFLICT (company_id, form_code, period_year, period_month) DO UPDATE SET
                 status = EXCLUDED.status,
                 tax_base_10_lc = EXCLUDED.tax_base_10_lc,
                 wht_suffered_lc = EXCLUDED.wht_suffered_lc,
                 prior_credit_carryforward_lc = EXCLUDED.prior_credit_carryforward_lc,
                 tax_payable_lc = EXCLUDED.tax_payable_lc,
                 auto_non_deductible_gl_lc = EXCLUDED.auto_non_deductible_gl_lc,
                 loss_carryforward_applied_lc = EXCLUDED.loss_carryforward_applied_lc,
                 journal_entry_id = COALESCE(fin_py_tax_declarations.journal_entry_id, EXCLUDED.journal_entry_id),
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
                journalEntryId ? 'FILED_LOCAL' : 'VALIDATED',
                taxableBase.toFixed(0),
                whtSuffered.toFixed(0),
                advancesPaid.toFixed(0),
                balancePayable.toFixed(0),
                autoNonDeductibleGl.toFixed(0),
                lossCarryforwardApplied.toFixed(0),
                journalEntryId,
                JSON.stringify(payload),
                checksumSha256,
                ctx.userId,
              ]
            )
          : await client.query(
              `INSERT INTO fin_py_tax_declarations (
                 company_id, form_code, period_year, period_month, ruc_emisor, due_date, status,
                 tax_base_10_lc, wht_suffered_lc, prior_credit_carryforward_lc, tax_payable_lc,
                 journal_entry_id, payload_json, checksum_sha256, created_by, updated_at
               ) VALUES (
                 $1, $2, $3, 0, $4, $5::DATE, $6,
                 $7, $8, $9, $10,
                 $11, $12::JSONB, $13, $14, NOW()
               )
               ON CONFLICT (company_id, form_code, period_year, period_month) DO UPDATE SET
                 status = EXCLUDED.status,
                 tax_base_10_lc = EXCLUDED.tax_base_10_lc,
                 wht_suffered_lc = EXCLUDED.wht_suffered_lc,
                 prior_credit_carryforward_lc = EXCLUDED.prior_credit_carryforward_lc,
                 tax_payable_lc = EXCLUDED.tax_payable_lc,
                 journal_entry_id = COALESCE(fin_py_tax_declarations.journal_entry_id, EXCLUDED.journal_entry_id),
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
                journalEntryId ? 'FILED_LOCAL' : 'VALIDATED',
                taxableBase.toFixed(0),
                whtSuffered.toFixed(0),
                advancesPaid.toFixed(0),
                balancePayable.toFixed(0),
                journalEntryId,
                JSON.stringify(payload),
                checksumSha256,
                ctx.userId,
              ]
            );
        declarationId = Number(up.rows[0].declaration_id);
      }

      const lossRows = hasLossTables
        ? (
            await client.query(
              `SELECT carryforward_id, origin_fiscal_year, original_loss_lc, used_amount_lc,
                      remaining_loss_lc, expires_fiscal_year, status
               FROM fin_py_tax_loss_carryforwards
               WHERE company_id = $1
               ORDER BY origin_fiscal_year ASC
               LIMIT 100`,
              [ctx.companyId]
            )
          ).rows.map((r) => ({
            carryforwardId: Number(r.carryforward_id),
            originFiscalYear: Number(r.origin_fiscal_year),
            originalLossLc: String(r.original_loss_lc),
            usedAmountLc: String(r.used_amount_lc),
            remainingLossLc: String(r.remaining_loss_lc),
            expiresFiscalYear: Number(r.expires_fiscal_year),
            status: String(r.status) as TaxLossCarryforwardDto['status'],
          }))
        : [];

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
        autoNonDeductibleGlLc: autoNonDeductibleGl.toFixed(0),
        nonDeductibleExpensesLc: manualNonDeductible.toFixed(0),
        totalNonDeductibleExpensesLc: totalNonDeductible.toFixed(0),
        nonTaxableIncomeLc: nonTaxable.toFixed(0),
        availableLossCarryforwardLc: availableLossCarryforward.toFixed(0),
        lossCarryforwardAppliedLc: lossCarryforwardApplied.toFixed(0),
        taxableBaseLc: taxableBase.toFixed(0),
        taxRatePct,
        determinedTaxLc: determinedTax.toFixed(0),
        whtSufferedIreLc: whtSuffered.toFixed(0),
        advancesPaidLc: advancesPaid.toFixed(0),
        balancePayableLc: balancePayable.toFixed(0),
        nextYearAdvances,
        methodUsed,
        warning,
        journalEntryId,
        lossCarryforwards: lossRows,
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
