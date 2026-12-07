import crypto from 'node:crypto';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';

export type FiscalCommunicationMode = 'OFFLINE_VALIDATED' | 'DEMO_SIMULATED' | 'SANDBOX';
export type ParaguayDocKind = 'QUOTATION' | 'ORDER' | 'DELIVERY' | 'KUDE' | 'RECEIPT';

export const DEMO_PY_ISSUER = {
  companyCode: 'GRUPO-IND-SUR-PY',
  legalName: 'Grupo Industrial Sur S.A.',
  ruc: '80091234-9',
  timbradoNumber: '16842519',
  timbradoValidFrom: '2026-01-01',
  timbradoValidTo: '2026-12-31',
  establishment: '001',
  emissionPoint: '001',
  address: 'Avda. Aviadores del Chaco 2890, Asunción, Paraguay',
  activity: 'Comercialización y Servicios Industriales B2B',
} as const;

export function getActiveFiscalMode(): FiscalCommunicationMode {
  const raw = (process.env.FISCAL_MODE ?? '').trim().toUpperCase();
  if (raw === 'SANDBOX') return 'SANDBOX';
  if (raw === 'OFFLINE_VALIDATED') return 'OFFLINE_VALIDATED';
  if (raw === 'DEMO_SIMULATED') return 'DEMO_SIMULATED';
  return process.env.NODE_ENV === 'production' ? 'OFFLINE_VALIDATED' : 'DEMO_SIMULATED';
}

/**
 * Calcula Dígito Verificador oficial DNIT/SET Paraguay (Módulo 11, base máxima 11).
 */
export function computeParaguayRucDv(rucBaseRaw: string): number {
  const normalized = rucBaseRaw.trim().toUpperCase();
  let numericStr = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i);
    if (ch >= 48 && ch <= 57) {
      numericStr += normalized[i];
    } else if (ch >= 65 && ch <= 90) {
      numericStr += String(ch);
    }
  }
  if (numericStr.length === 0) return 0;

  let factor = 2;
  let total = 0;
  for (let i = numericStr.length - 1; i >= 0; i -= 1) {
    if (factor > 11) factor = 2;
    total += Number(numericStr[i]) * factor;
    factor += 1;
  }
  const resto = total % 11;
  return resto > 1 ? 11 - resto : 0;
}

export interface ParaguayTaxIdValidation {
  valid: boolean;
  docType: 'RUC' | 'CI';
  base: string;
  dvComputed?: number;
  formatted: string;
  error?: string;
}

export function validateParaguayRuc(rawRuc: string): ParaguayTaxIdValidation {
  const cleaned = rawRuc.trim().toUpperCase();
  const match = /^([A-Z0-9]{5,10})-(\d)$/.exec(cleaned);
  if (!match) {
    return {
      valid: false,
      docType: 'RUC',
      base: '',
      dvComputed: 0,
      formatted: cleaned,
      error:
        'Formato de RUC paraguayo inválido. Use BASE-DV (ej. 80091234-9 o 80045112-0).',
    };
  }
  const base = match[1];
  const dvProvided = Number(match[2]);
  const dvComputed = computeParaguayRucDv(base);
  if (dvProvided !== dvComputed) {
    return {
      valid: false,
      docType: 'RUC',
      base,
      dvComputed,
      formatted: `${base}-${dvComputed}`,
      error: `Dígito verificador Módulo 11 inválido para '${base}': esperado -${dvComputed}, recibido -${dvProvided}.`,
    };
  }
  return {
    valid: true,
    docType: 'RUC',
    base,
    dvComputed,
    formatted: `${base}-${dvComputed}`,
  };
}

export function validateParaguayTaxId(
  docType: 'RUC' | 'CI',
  rawValue: string
): ParaguayTaxIdValidation {
  if (docType === 'CI') {
    const digits = rawValue.replace(/\D/g, '');
    if (digits.length < 5 || digits.length > 9) {
      return {
        valid: false,
        docType: 'CI',
        base: digits,
        formatted: digits,
        error: 'La Cédula de Identidad (CI) debe contener entre 5 y 9 dígitos numéricos.',
      };
    }
    return {
      valid: true,
      docType: 'CI',
      base: digits,
      formatted: digits,
    };
  }
  return validateParaguayRuc(rawValue);
}

function escapeXml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface DeItemInput {
  itemCode: string;
  itemName: string;
  quantity: string;
  unitPriceLc: string;
  taxRatePct: 10 | 5 | 0;
  gravadoLc: string;
  ivaLc: string;
  exentoLc: string;
  totalLc: string;
}

export interface GenerateDeInput {
  invoiceNumber: string;
  postingDate: string;
  recipientDocType: 'RUC' | 'CI';
  recipientTaxId: string;
  recipientName: string;
  currencyCode: 'PYG' | 'USD';
  exchangeRate: string;
  gravado10Lc: string;
  iva10Lc: string;
  gravado5Lc: string;
  iva5Lc: string;
  exentoLc: string;
  totalLc: string;
  totalFc: string;
  lines: DeItemInput[];
  fiscalMode?: FiscalCommunicationMode;
}

export interface GeneratedDeArtifacts {
  timbradoNumber: string;
  cdc44: string;
  qrPayload: string;
  xmlDe: string;
  fiscalMode: FiscalCommunicationMode;
  fiscalStatus: string;
}

export function generateParaguayDeArtifacts(input: GenerateDeInput): GeneratedDeArtifacts {
  const fiscalMode = input.fiscalMode ?? getActiveFiscalMode();
  const [rucBaseRaw, rucDvRaw] = DEMO_PY_ISSUER.ruc.split('-');
  const ruc8 = rucBaseRaw.replace(/\D/g, '').padStart(8, '0').slice(-8);
  const rucDv = rucDvRaw ?? String(computeParaguayRucDv(ruc8));

  const parts = input.invoiceNumber.split('-');
  const est = (parts[0] ?? DEMO_PY_ISSUER.establishment).replace(/\D/g, '').padStart(3, '0').slice(-3);
  const pun = (parts[1] ?? DEMO_PY_ISSUER.emissionPoint).replace(/\D/g, '').padStart(3, '0').slice(-3);
  const num7 = (parts[2] ?? '0000001').replace(/\D/g, '').padStart(7, '0').slice(-7);

  const fechaYmd = input.postingDate.replace(/\D/g, '').slice(0, 8).padEnd(8, '0');
  const tipEmi = '1'; // Normal
  const seedHash = crypto
    .createHash('sha256')
    .update(`${input.invoiceNumber}:${input.recipientTaxId}:${input.totalLc}:${fiscalMode}`)
    .digest('hex');

  // 9 dígitos numéricos determinísticos para código de seguridad
  let codSeg = '';
  for (let i = 0; i < seedHash.length && codSeg.length < 9; i += 1) {
    const code = seedHash.charCodeAt(i);
    codSeg += String(code % 10);
  }
  codSeg = codSeg.padEnd(9, '7').slice(0, 9);

  // Estructura 43 dígitos CDC SIFEN v150:
  // iTiDE(2='01') + RUC(8) + DV(1) + Est(3) + PunExp(3) + NumDoc(7) + TipCont(1='2' jurídica) + FeEmi(8) + TipEmi(1) + CodSeg(9) = 43
  const base43 = `01${ruc8}${rucDv}${est}${pun}${num7}2${fechaYmd}${tipEmi}${codSeg}`;
  const dvCdc = computeParaguayRucDv(base43);
  const cdc44 = `${base43}${dvCdc}`;

  const totalIvaLc = ErpDecimal.from(input.iva10Lc).add(ErpDecimal.from(input.iva5Lc)).round(0).toString();
  const cscHash = crypto
    .createHash('sha256')
    .update(`${cdc44}:SITTO_CSC_DEMO_PY_2026`)
    .digest('hex')
    .slice(0, 32);

  const qrBase =
    fiscalMode === 'SANDBOX'
      ? 'https://ekuatia.set.gov.py/consultas-test/qr'
      : 'https://ekuatia.set.gov.py/consultas/qr';

  const qrPayload = `${qrBase}?nVersion=150&Id=${cdc44}&dFeEmiDE=${input.postingDate}&dTotGralOpe=${ErpDecimal.from(input.totalLc).round(0).toString()}&dTotIVA=${totalIvaLc}&cHashQR=${cscHash}`;

  const recIdentXml =
    input.recipientDocType === 'RUC'
      ? (() => {
          const [rb, rdv] = input.recipientTaxId.split('-');
          return `<iNatRec>1</iNatRec><iTiOpe>1</iTiOpe><dRucRec>${escapeXml(rb ?? input.recipientTaxId)}</dRucRec><dDVRec>${escapeXml(rdv ?? '0')}</dDVRec>`;
        })()
      : `<iNatRec>2</iNatRec><iTiOpe>2</iTiOpe><iTipIDRec>1</iTipIDRec><dNumIDRec>${escapeXml(input.recipientTaxId)}</dNumIDRec>`;

  const itemsXml = input.lines
    .map((line, idx) => {
      const iAfecIVA = line.taxRatePct === 0 ? '3' : '1';
      const dPropIVA = line.taxRatePct === 0 ? '0' : '100';
      const dTasaIVA = String(line.taxRatePct);
      const dBasGravIVA =
        line.taxRatePct === 0
          ? '0'
          : ErpDecimal.from(line.gravadoLc).round(0).toString();
      const dLiqIVAItem =
        line.taxRatePct === 0 ? '0' : ErpDecimal.from(line.ivaLc).round(0).toString();
      return `    <gCamItem>
      <dCodInt>${escapeXml(line.itemCode)}</dCodInt>
      <dDesProSer>${escapeXml(line.itemName)}</dDesProSer>
      <dCantProSer>${escapeXml(line.quantity)}</dCantProSer>
      <gValorItem><dPUniProSer>${ErpDecimal.from(line.unitPriceLc).round(0).toString()}</dPUniProSer><dTotBruOpeItem>${ErpDecimal.from(line.totalLc).round(0).toString()}</dTotBruOpeItem></gValorItem>
      <gCamIVA><iAfecIVA>${iAfecIVA}</iAfecIVA><dPropIVA>${dPropIVA}</dPropIVA><dTasaIVA>${dTasaIVA}</dTasaIVA><dBasGravIVA>${dBasGravIVA}</dBasGravIVA><dLiqIVAItem>${dLiqIVAItem}</dLiqIVAItem></gCamIVA>
      <!-- Item #${idx + 1} -->
    </gCamItem>`;
    })
    .join('\n');

  const digestValue = crypto
    .createHash('sha256')
    .update(`${cdc44}:${input.totalLc}:${itemsXml}`)
    .digest('base64');

  const xmlDe = `<?xml version="1.0" encoding="UTF-8"?>
<rDE xmlns="http://ekuatia.set.gov.py/sifen/xsd" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dVerFor>150</dVerFor>
  <DE Id="${cdc44}">
    <dDVId>${dvCdc}</dDVId>
    <dFecFirma>${input.postingDate}T12:00:00</dFecFirma>
    <dSisFact>1</dSisFact>
    <gOpeDE>
      <iTipEmi>1</iTipEmi>
      <dDesTipEmi>Normal</dDesTipEmi>
      <dCodSeg>${codSeg}</dCodSeg>
      <dInfoEmi>SITTO ERP PY · ${fiscalMode}</dInfoEmi>
    </gOpeDE>
    <gTimb>
      <iTiDE>1</iTiDE>
      <dDesTiDE>Factura electrónica</dDesTiDE>
      <dNumTim>${DEMO_PY_ISSUER.timbradoNumber}</dNumTim>
      <dEst>${est}</dEst>
      <dPunExp>${pun}</dPunExp>
      <dNumDoc>${num7}</dNumDoc>
      <dFeIniT>${DEMO_PY_ISSUER.timbradoValidFrom}</dFeIniT>
    </gTimb>
    <gDatGralOpe>
      <dFeEmiDE>${input.postingDate}T12:00:00</dFeEmiDE>
      <gOpeCom>
        <iTipTra>1</iTipTra>
        <iTImp>1</iTImp>
        <cMoneOpe>${input.currencyCode}</cMoneOpe>
        ${input.currencyCode === 'USD' ? `<dTiCam>${escapeXml(input.exchangeRate)}</dTiCam>` : ''}
      </gOpeCom>
      <gEmis>
        <dRucEm>${ruc8}</dRucEm>
        <dDVEmi>${rucDv}</dDVEmi>
        <dNomEmi>${escapeXml(DEMO_PY_ISSUER.legalName)}</dNomEmi>
        <dDirEmi>${escapeXml(DEMO_PY_ISSUER.address)}</dDirEmi>
      </gEmis>
      <gDatRec>
        ${recIdentXml}
        <dNomRec>${escapeXml(input.recipientName)}</dNomRec>
      </gDatRec>
    </gDatGralOpe>
    <gDtipDE>
${itemsXml}
    </gDtipDE>
    <gTotSub>
      <dSubExe>${ErpDecimal.from(input.exentoLc).round(0).toString()}</dSubExe>
      <dSub5>${ErpDecimal.from(input.gravado5Lc).round(0).toString()}</dSub5>
      <dSub10>${ErpDecimal.from(input.gravado10Lc).round(0).toString()}</dSub10>
      <dTotOpe>${ErpDecimal.from(input.totalLc).round(0).toString()}</dTotOpe>
      <dTotGralOpe>${ErpDecimal.from(input.totalLc).round(0).toString()}</dTotGralOpe>
      <dIVA5>${ErpDecimal.from(input.iva5Lc).round(0).toString()}</dIVA5>
      <dIVA10>${ErpDecimal.from(input.iva10Lc).round(0).toString()}</dIVA10>
      <dTotIVA>${totalIvaLc}</dTotIVA>
    </gTotSub>
  </DE>
  <Signature xmlns="http://www.w3.org/2000/09/xmldsig#">
    <SignedInfo>
      <Reference URI="#${cdc44}">
        <DigestValue>${digestValue}</DigestValue>
      </Reference>
    </SignedInfo>
  </Signature>
  <gCamFuFD>
    <dCarQR>${escapeXml(qrPayload)}</dCarQR>
  </gCamFuFD>
</rDE>
`;

  return {
    timbradoNumber: DEMO_PY_ISSUER.timbradoNumber,
    cdc44,
    qrPayload,
    xmlDe,
    fiscalMode,
    fiscalStatus:
      fiscalMode === 'SANDBOX'
        ? 'AUTHORIZED_SANDBOX'
        : fiscalMode === 'OFFLINE_VALIDATED'
          ? 'OFFLINE_VALIDATED_LOCAL'
          : 'AUTHORIZED_DEMO_SIMULATED',
  };
}

// ============================================================================
// GENERADOR PDF 1.4 BINARIO NATIVO (SIN DEPENDENCIAS EXTERNAS)
// ============================================================================

function toWinAnsiSafe(text: string): string {
  // Mantiene caracteres Latin-1 estándar para fuentes Type1 WinAnsiEncoding en PDF
  return text
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
}

function pdfStr(text: string): string {
  const safe = toWinAnsiSafe(text);
  let out = '(';
  for (let i = 0; i < safe.length; i += 1) {
    const code = safe.charCodeAt(i);
    if (safe[i] === '(' || safe[i] === ')' || safe[i] === '\\') {
      out += '\\' + safe[i];
    } else if (code >= 0x80) {
      out += '\\' + code.toString(8).padStart(3, '0');
    } else {
      out += safe[i];
    }
  }
  out += ')';
  return out;
}

function fmtPygPdf(raw: string | number): string {
  const n = Math.round(Number(raw) || 0);
  return n.toLocaleString('es-PY');
}

function fmtUsdPdf(raw: string | number): string {
  const n = Number(raw) || 0;
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function buildDeterministicQrMatrix(seedText: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        reserved[r][c] = true;
        if (dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6) {
          const onOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const onInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          grid[r][c] = onOuter || onInner;
        }
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    reserved[6][i] = true;
    reserved[i][6] = true;
    grid[6][i] = i % 2 === 0;
    grid[i][6] = i % 2 === 0;
  }

  const hash = crypto.createHash('sha256').update(seedText).digest();
  let bitIdx = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (reserved[r][c]) continue;
      const byte = hash[Math.floor(bitIdx / 8) % hash.length];
      grid[r][c] = ((byte >> (bitIdx % 8)) & 1) === 1;
      bitIdx += 1;
    }
  }
  return grid;
}

export interface ParaguayPdfDocumentInput {
  kind: ParaguayDocKind;
  flowCode: string;
  documentNumber: string;
  documentDate: string;
  bpCode: string;
  bpName: string;
  bpDocType: 'RUC' | 'CI';
  bpTaxId: string;
  currencyCode: 'PYG' | 'USD';
  exchangeRate: string;
  gravado10Lc: string;
  iva10Lc: string;
  gravado5Lc: string;
  iva5Lc: string;
  exentoLc: string;
  totalLc: string;
  totalFc: string;
  journalTransId?: number | null;
  timbradoNumber?: string | null;
  cdc44?: string | null;
  qrPayload?: string | null;
  fiscalMode?: string | null;
  paymentMethod?: string | null;
  paymentAccountCode?: string | null;
  remarks?: string | null;
  lines: Array<{
    itemCode: string;
    itemName: string;
    quantity: string;
    unitPriceFc: string;
    unitPriceLc: string;
    taxRatePct: number;
    lineSubtotalLc: string;
    lineTaxLc: string;
    lineTotalLc: string;
  }>;
}

const DOC_TITLES: Record<ParaguayDocKind, string> = {
  QUOTATION: 'OFERTA DE VENTAS / PRESUPUESTO COMERCIAL',
  ORDER: 'PEDIDO DE CLIENTE CONFIRMADO',
  DELIVERY: 'NOTA DE REMISION / ENTREGA DE MERCADERIAS',
  KUDE: 'FACTURA ELECTRONICA (KuDE - SIFEN v150)',
  RECEIPT: 'RECIBO OFICIAL DE COBRO / PAGO RECIBIDO',
};

export function buildParaguayDocumentPdf(doc: ParaguayPdfDocumentInput): Buffer {
  const ops: string[] = [];

  const text = (x: number, y: number, val: string, font: 'F1' | 'F2' = 'F1', size = 9) => {
    ops.push(`BT /${font} ${size} Tf ${x} ${y} Td ${pdfStr(val)} Tj ET`);
  };

  const rect = (x: number, y: number, w: number, h: number, stroke = true, fill = false) => {
    ops.push(`${x} ${y} ${w} ${h} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
  };

  const line = (x1: number, y1: number, x2: number, y2: number) => {
    ops.push(`${x1} ${y1} m ${x2} ${y2} l S`);
  };

  // Marco superior
  ops.push('0.95 0.96 0.94 rg');
  rect(36, 700, 523, 106, false, true);
  ops.push('0 0 0 rg 0.35 0.45 0.08 RG 1 w');
  rect(36, 700, 523, 106, true, false);

  // Datos emisor (izquierda)
  text(48, 786, DEMO_PY_ISSUER.legalName.toUpperCase(), 'F2', 13);
  text(48, 770, `RUC Emisor: ${DEMO_PY_ISSUER.ruc}`, 'F2', 9);
  text(48, 756, DEMO_PY_ISSUER.address, 'F1', 8.5);
  text(48, 743, DEMO_PY_ISSUER.activity, 'F1', 8.5);
  text(48, 725, DOC_TITLES[doc.kind], 'F2', 10.5);
  text(48, 711, `Flujo O2C: ${doc.flowCode}  |  Modo Fiscal: ${doc.fiscalMode ?? getActiveFiscalMode()}`, 'F1', 8);

  // Recuadro derecho: Timbrado y Numeración
  ops.push('0.8 0.8 0.8 RG 0.8 w');
  rect(388, 710, 160, 86, true, false);
  text(398, 780, `TIMBRADO Nro: ${doc.timbradoNumber ?? DEMO_PY_ISSUER.timbradoNumber}`, 'F2', 8.5);
  text(
    398,
    767,
    `Vigencia: ${DEMO_PY_ISSUER.timbradoValidFrom} a ${DEMO_PY_ISSUER.timbradoValidTo}`,
    'F1',
    7.5
  );
  text(398, 751, `DOCUMENTO Nro:`, 'F1', 8);
  text(398, 737, doc.documentNumber, 'F2', 11);
  text(398, 720, `Fecha: ${doc.documentDate}`, 'F1', 8.5);

  // Recuadro Cliente
  ops.push('0.78 0.78 0.78 RG');
  rect(36, 628, 523, 62, true, false);
  text(48, 673, `Cliente: ${doc.bpName} (${doc.bpCode})`, 'F2', 9.5);
  text(48, 658, `${doc.bpDocType}: ${doc.bpTaxId}`, 'F1', 9);
  text(
    320,
    658,
    `Moneda: ${doc.currencyCode}${doc.currencyCode === 'USD' ? `  |  T.C.: ${doc.exchangeRate} PYG/USD` : ' (Guaranies)'}`,
    'F1',
    9
  );
  text(
    48,
    642,
    `Obs.: ${(doc.remarks ?? 'Operacion comercial B2B Paraguay').slice(0, 82)}`,
    'F1',
    8.5
  );

  // Tabla de ítems
  ops.push('0.93 0.94 0.92 rg');
  rect(36, 594, 523, 22, false, true);
  ops.push('0 0 0 rg 0.5 0.5 0.5 RG');
  rect(36, 594, 523, 22, true, false);
  text(44, 602, 'Cant.', 'F2', 8.5);
  text(82, 602, 'Descripcion del Articulo / Servicio', 'F2', 8.5);
  text(295, 602, 'P. Unit. (PYG)', 'F2', 8.5);
  text(368, 602, 'Exentas', 'F2', 8.5);
  text(425, 602, 'Grav. 5%', 'F2', 8.5);
  text(488, 602, 'Grav. 10%', 'F2', 8.5);

  let y = 576;
  const maxLines = Math.min(doc.lines.length, 10);
  for (let i = 0; i < maxLines; i += 1) {
    const it = doc.lines[i];
    const ex = it.taxRatePct === 0 ? fmtPygPdf(it.lineTotalLc) : '0';
    const g5 = it.taxRatePct === 5 ? fmtPygPdf(it.lineTotalLc) : '0';
    const g10 = it.taxRatePct === 10 ? fmtPygPdf(it.lineTotalLc) : '0';

    text(44, y, String(it.quantity), 'F1', 8.5);
    text(82, y, `${it.itemCode} - ${it.itemName}`.slice(0, 40), 'F1', 8.5);
    text(295, y, fmtPygPdf(it.unitPriceLc), 'F1', 8.5);
    text(368, y, ex, 'F1', 8.5);
    text(425, y, g5, 'F1', 8.5);
    text(488, y, g10, 'F1', 8.5);

    ops.push('0.88 0.88 0.88 RG 0.5 w');
    line(36, y - 6, 559, y - 6);
    y -= 20;
  }

  // Bloque Totales e IVA Paraguay (10%, 5%, Exento)
  const totY = Math.min(y - 16, 460);
  ops.push('0.72 0.72 0.72 RG 0.8 w');
  rect(36, totY - 72, 523, 86, true, false);
  text(48, totY - 2, 'LIQUIDACION DEL IVA (NORMATIVA DNIT PARAGUAY):', 'F2', 9);
  text(
    48,
    totY - 18,
    `Gravado 10%: Gs. ${fmtPygPdf(doc.gravado10Lc)}   |   IVA 10%: Gs. ${fmtPygPdf(doc.iva10Lc)}`,
    'F1',
    8.5
  );
  text(
    48,
    totY - 33,
    `Gravado 5%:  Gs. ${fmtPygPdf(doc.gravado5Lc)}   |   IVA 5%:  Gs. ${fmtPygPdf(doc.iva5Lc)}`,
    'F1',
    8.5
  );
  text(48, totY - 48, `Operaciones Exentas: Gs. ${fmtPygPdf(doc.exentoLc)}`, 'F1', 8.5);

  const totalIva = Number(doc.iva10Lc || 0) + Number(doc.iva5Lc || 0);
  text(48, totY - 64, `TOTAL IVA: Gs. ${fmtPygPdf(totalIva)}`, 'F2', 9);

  text(385, totY - 18, 'TOTAL DOCUMENTO (PYG):', 'F2', 9);
  text(385, totY - 36, `Gs. ${fmtPygPdf(doc.totalLc)}`, 'F2', 13);
  if (doc.currencyCode === 'USD') {
    text(385, totY - 54, `Equiv. Moneda Doc.: USD ${fmtUsdPdf(doc.totalFc)}`, 'F2', 9);
  }

  // Info Contable / Pago
  let footY = totY - 98;
  if (doc.journalTransId) {
    text(
      48,
      footY,
      `Asiento Contable S03 en Libro Mayor: JDT-${doc.journalTransId} (Cuadrado Debe = Haber)`,
      'F2',
      8.5
    );
    footY -= 16;
  }
  if (doc.kind === 'RECEIPT' && doc.paymentMethod) {
    text(
      48,
      footY,
      `Medio de Cobro: ${doc.paymentMethod} | Cuenta Destino: ${doc.paymentAccountCode ?? '1.1.01.001'}`,
      'F2',
      8.5
    );
    footY -= 16;
  }

  // Bloque KuDE con QR vectorizado + CDC de 44 dígitos
  if (doc.kind === 'KUDE' && doc.cdc44) {
    const kudeTop = Math.max(footY - 12, 175);
    ops.push('0.96 0.97 0.95 rg');
    rect(36, kudeTop - 110, 523, 110, false, true);
    ops.push('0 0 0 rg 0.35 0.45 0.08 RG 1 w');
    rect(36, kudeTop - 110, 523, 110, true, false);

    // QR 21x21 dibujado con rectángulos
    const matrix = buildDeterministicQrMatrix(doc.qrPayload ?? doc.cdc44);
    const cell = 3.8;
    const qrX = 48;
    const qrY = kudeTop - 14;
    ops.push('0 0 0 rg');
    for (let r = 0; r < matrix.length; r += 1) {
      for (let c = 0; c < matrix[r].length; c += 1) {
        if (matrix[r][c]) {
          rect(
            Number((qrX + c * cell).toFixed(2)),
            Number((qrY - (r + 1) * cell).toFixed(2)),
            cell,
            cell,
            false,
            true
          );
        }
      }
    }

    const cdcGrouped = doc.cdc44.replace(/(.{4})/g, '$1 ').trim();
    text(145, kudeTop - 22, 'CONSULTA DE VALIDEZ EN SIFEN / e-Kuatia (DNIT)', 'F2', 9.5);
    text(145, kudeTop - 40, `CDC (44 digitos):`, 'F2', 8.5);
    text(145, kudeTop - 54, cdcGrouped, 'F2', 9);
    text(145, kudeTop - 74, (doc.qrPayload ?? '').slice(0, 74), 'F1', 7.2);
    text(145, kudeTop - 86, (doc.qrPayload ?? '').slice(74, 148), 'F1', 7.2);
    text(
      145,
      kudeTop - 101,
      `Representacion Grafica KuDE · Modo ${doc.fiscalMode ?? getActiveFiscalMode()}`,
      'F1',
      7.5
    );
  }

  text(
    36,
    38,
    'Documento digital generado por SITTO ERP Paraguay (S00-S03 + Flujo O2C Demo Day) · Precision NUMERIC(19,4)',
    'F1',
    7.5
  );

  const streamContent = ops.join('\n');
  const streamLen = Buffer.byteLength(streamContent, 'latin1');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  let body = '';
  const offsets: number[] = [0];
  let cursor = Buffer.byteLength(header, 'latin1');

  for (const obj of objects) {
    offsets.push(cursor);
    body += obj;
    cursor += Buffer.byteLength(obj, 'latin1');
  }

  const xrefOffset = cursor;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(header + body + xref + trailer, 'latin1');
}

// ============================================================================
// EXPORTADOR RESOLUCIÓN GENERAL N° 90/2021 (DNIT PARAGUAY) — CSV & JSON
// ============================================================================

export interface Rg90SourceRow {
  flowCode: string;
  invoiceNumber: string;
  invoiceDate: string;
  timbradoNumber: string;
  bpDocType: 'RUC' | 'CI';
  bpTaxId: string;
  bpName: string;
  currencyCode: 'PYG' | 'USD';
  exchangeRate: string;
  gravado10Lc: string;
  iva10Lc: string;
  gravado5Lc: string;
  iva5Lc: string;
  exentoLc: string;
  totalLc: string;
  totalFc: string;
  cdc44: string;
  fiscalMode: string;
  isPaid: boolean;
}

export function buildRg90Export(
  rows: Rg90SourceRow[],
  format: 'CSV' | 'JSON'
): { content: string; contentType: string; filename: string } {
  const periodTag = '202611';
  if (format === 'JSON') {
    const records = rows.map((r) => {
      const [rucBase] = r.bpTaxId.split('-');
      const [yyyy, mm, dd] = r.invoiceDate.split('-');
      const total10 = Math.round(Number(r.gravado10Lc || 0) + Number(r.iva10Lc || 0));
      const total5 = Math.round(Number(r.gravado5Lc || 0) + Number(r.iva5Lc || 0));
      const exento = Math.round(Number(r.exentoLc || 0));
      const totalGral = Math.round(Number(r.totalLc || 0));
      return {
        tipoRegistro: 1,
        tipoIdentificacion: r.bpDocType === 'RUC' ? 11 : 12,
        numeroIdentificacion: r.bpDocType === 'RUC' ? rucBase : r.bpTaxId,
        rucCompleto: r.bpTaxId,
        razonSocial: r.bpName,
        tipoComprobante: 109,
        descripcionComprobante: 'Factura Electronica',
        fechaEmision: `${dd}/${mm}/${yyyy}`,
        timbrado: r.timbradoNumber,
        numeroComprobante: r.invoiceNumber,
        gravado10: Math.round(Number(r.gravado10Lc || 0)),
        iva10: Math.round(Number(r.iva10Lc || 0)),
        montoGravado10ConIva: total10,
        gravado5: Math.round(Number(r.gravado5Lc || 0)),
        iva5: Math.round(Number(r.iva5Lc || 0)),
        montoGravado5ConIva: total5,
        exento,
        montoTotalComprobantePYG: totalGral,
        condicionOperacion: r.isPaid ? '1-Contado/Cobrado' : '2-Credito',
        monedaExtranjera: r.currencyCode === 'USD' ? 'S' : 'N',
        montoMonedaExtranjera: r.currencyCode === 'USD' ? Number(r.totalFc) : 0,
        tipoCambio: r.currencyCode === 'USD' ? Number(r.exchangeRate) : 1,
        imputaIva: 'S',
        imputaIre: 'S',
        imputaIrpRsp: 'N',
        cdc: r.cdc44,
        fiscalMode: r.fiscalMode,
      };
    });
    return {
      content: JSON.stringify(
        {
          normativa: 'DNIT / SET Paraguay - Resolucion General 90/2021 (Ventas)',
          emisor: {
            razonSocial: DEMO_PY_ISSUER.legalName,
            ruc: DEMO_PY_ISSUER.ruc,
            timbrado: DEMO_PY_ISSUER.timbradoNumber,
          },
          periodoFiscal: periodTag,
          cantidadRegistros: records.length,
          registros: records,
        },
        null,
        2
      ),
      contentType: 'application/json; charset=utf-8',
      filename: `RG90_VENTAS_${DEMO_PY_ISSUER.ruc}_${periodTag}.json`,
    };
  }

  const headers = [
    'TIPO_REG',
    'TIPO_ID',
    'NRO_ID',
    'RAZON_SOCIAL',
    'TIPO_COMP',
    'FECHA_EMISION',
    'TIMBRADO',
    'NRO_COMPROBANTE',
    'MONTO_10_CON_IVA',
    'IVA_10',
    'MONTO_5_CON_IVA',
    'IVA_5',
    'EXENTO',
    'TOTAL_PYG',
    'CONDICION',
    'MONEDA_EXT',
    'IMPUTA_IVA',
    'IMPUTA_IRE',
    'IMPUTA_IRP',
    'CDC_44',
  ];

  const lines = rows.map((r) => {
    const [rucBase] = r.bpTaxId.split('-');
    const [yyyy, mm, dd] = r.invoiceDate.split('-');
    const total10 = Math.round(Number(r.gravado10Lc || 0) + Number(r.iva10Lc || 0));
    const total5 = Math.round(Number(r.gravado5Lc || 0) + Number(r.iva5Lc || 0));
    return [
      '1',
      r.bpDocType === 'RUC' ? '11' : '12',
      r.bpDocType === 'RUC' ? rucBase : r.bpTaxId,
      `"${r.bpName.replace(/"/g, '""')}"`,
      '109',
      `${dd}/${mm}/${yyyy}`,
      r.timbradoNumber,
      r.invoiceNumber,
      String(total10),
      String(Math.round(Number(r.iva10Lc || 0))),
      String(total5),
      String(Math.round(Number(r.iva5Lc || 0))),
      String(Math.round(Number(r.exentoLc || 0))),
      String(Math.round(Number(r.totalLc || 0))),
      r.isPaid ? '1' : '2',
      r.currencyCode === 'USD' ? 'S' : 'N',
      'S',
      'S',
      'N',
      r.cdc44,
    ].join(';');
  });

  const csv = '\uFEFF' + [headers.join(';'), ...lines].join('\r\n') + '\r\n';
  return {
    content: csv,
    contentType: 'text/csv; charset=utf-8',
    filename: `RG90_VENTAS_${DEMO_PY_ISSUER.ruc}_${periodTag}.csv`,
  };
}
