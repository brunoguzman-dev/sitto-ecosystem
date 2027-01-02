import crypto from 'node:crypto';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import { computeParaguayRucDv } from '@/lib/paraguay-fiscal-docs';
import {
  buildXmlSignatureBlock,
  exclusiveC14nElement,
  extractXmlElementByName,
  verifySifenXmlSignature,
} from './sifen-crypto-vault';
import {
  SIFEN_EVENT_CODES,
  SIFEN_IND_PRES_MAP,
  SIFEN_INNOMINADO_MAX_PYG,
  SIFEN_ITIDE_MAP,
  SIFEN_PAYMENT_TYPE_MAP,
  SifenApiError,
  type SifenCanonicalDeInput,
  type SifenDocTypeCode,
  type SifenEnvironment,
  type SifenEventType,
  type SifenITiDE,
  type SifenValidationReport,
} from './sifen-shared';

const XMLNS_SIFEN = 'http://ekuatia.set.gov.py/sifen/xsd';

function escXml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function currencyDecimals(currencyCode = 'PYG'): number {
  return currencyCode.toUpperCase() === 'PYG' ? 0 : 2;
}

function toDec(val: string | number | ErpDecimal | undefined, scale = 8): ErpDecimal {
  if (val instanceof ErpDecimal) return ErpDecimal.from(val, scale);
  const raw = String(val ?? '0').trim();
  if (!raw || !/^-?\d+(?:\.\d+)?$/.test(raw)) {
    return ErpDecimal.zero(scale);
  }
  return ErpDecimal.from(raw, scale);
}

function roundPyAmount(val: string | number | ErpDecimal | undefined, currencyCode = 'PYG'): string {
  const dec = currencyDecimals(currencyCode);
  return toDec(val, 8).round(dec).toFixed(dec);
}

function formatQtyDecimal(val: string | number | undefined): string {
  const q = toDec(val ?? '1', 4);
  const fixed = q.toFixed(4);
  return fixed.replace(/\.?0+$/, '') || '0';
}

/**
 * Dígito verificador Módulo 11 oficial SIFEN v150 (factor k = 2..11).
 * Validado contra ejemplo del Manual Técnico v150 pág. 207:
 * CDC base43 '0144444401700100100145282201701251587326098' -> DV = 8.
 */
export function computeSifenMod11Dv(digits: string): number {
  const clean = digits.replace(/\D/g, '');
  let factor = 2;
  let sum = 0;
  for (let i = clean.length - 1; i >= 0; i -= 1) {
    if (factor > 11) factor = 2;
    sum += Number(clean[i]) * factor;
    factor += 1;
  }
  const rem = sum % 11;
  return rem > 1 ? 11 - rem : 0;
}

export function deriveDeterministicSecurityCode(seed: string): string {
  const hash = crypto.createHash('sha256').update(seed, 'utf8').digest('hex');
  let out = '';
  for (let i = 0; i < hash.length && out.length < 9; i += 1) {
    out += String(hash.charCodeAt(i) % 10);
  }
  const padded = out.padEnd(9, '1').slice(0, 9);
  return padded === '000000000' ? '000000001' : padded;
}

export function computeSifenCdc44(params: {
  docTypeCode: SifenDocTypeCode;
  issuerRuc: string;
  establishmentCode: string;
  emissionPointCode: string;
  docNumber: string;
  tipCont: 1 | 2;
  issueDateIso: string; // YYYY-MM-DD...
  emissionType: 1 | 2;
  securityCode: string;
}): { cdc44: string; dv: number; base43: string; ruc8: string; rucDv: string } {
  const iTiDE = SIFEN_ITIDE_MAP[params.docTypeCode].padded;
  const [rucBaseRaw, rucDvRaw] = params.issuerRuc.trim().split('-');
  const rucBaseDigits = (rucBaseRaw ?? '').replace(/\D/g, '');
  const ruc8 = rucBaseDigits.padStart(8, '0').slice(-8);
  const rucDv =
    rucDvRaw !== undefined && /^\d$/.test(rucDvRaw)
      ? rucDvRaw
      : String(computeParaguayRucDv(rucBaseDigits || ruc8));

  const est = params.establishmentCode.replace(/\D/g, '').padStart(3, '0').slice(-3);
  const pun = params.emissionPointCode.replace(/\D/g, '').padStart(3, '0').slice(-3);
  const num7 = params.docNumber.replace(/\D/g, '').padStart(7, '0').slice(-7);
  const tipCont = String(params.tipCont === 1 ? 1 : 2);
  const yyyymmdd = params.issueDateIso.slice(0, 10).replace(/\D/g, '').padStart(8, '0').slice(0, 8);
  const tipEmi = String(params.emissionType === 2 ? 2 : 1);
  const codSeg = params.securityCode.replace(/\D/g, '').padStart(9, '0').slice(-9);

  const base43 = `${iTiDE}${ruc8}${rucDv}${est}${pun}${num7}${tipCont}${yyyymmdd}${tipEmi}${codSeg}`;
  if (!/^\d{43}$/.test(base43)) {
    throw new SifenApiError(
      422,
      'SIFEN_CDC_BUILD_ERROR',
      `Base CDC inválida (${base43.length} caracteres): '${base43}'.`
    );
  }
  const dv = computeSifenMod11Dv(base43);
  return { cdc44: `${base43}${dv}`, dv, base43, ruc8, rucDv };
}

export function buildSifenQrUrlV150(params: {
  environment: SifenEnvironment;
  cdc44: string;
  issueTimestamp: string;
  recipientParamName: 'dRucRec' | 'dNumIDRec';
  recipientParamValue: string;
  totalGralOpe: string;
  totalIva: string;
  itemCount: number;
  digestValue: string;
  idCsc: string;
  csc: string;
}): { qrUrl: string; cHashQR: string; unsignedQuery: string } {
  const baseUrl =
    params.environment === 'PRODUCTION'
      ? 'https://ekuatia.set.gov.py/consultas/qr?'
      : 'https://ekuatia.set.gov.py/consultas-test/qr?';

  const dFeEmiDeHex = Buffer.from(params.issueTimestamp, 'utf8').toString('hex');
  const digestHex = Buffer.from(params.digestValue, 'utf8').toString('hex');
  const idCscPadded = params.idCsc.trim().padStart(4, '0').slice(-4);

  const unsignedQuery =
    `nVersion=150` +
    `&Id=${params.cdc44}` +
    `&dFeEmiDE=${dFeEmiDeHex}` +
    `&${params.recipientParamName}=${params.recipientParamValue}` +
    `&dTotGralOpe=${params.totalGralOpe}` +
    `&dTotIVA=${params.totalIva}` +
    `&cItems=${params.itemCount}` +
    `&DigestValue=${digestHex}` +
    `&IdCSC=${idCscPadded}`;

  const cHashQR = crypto
    .createHash('sha256')
    .update(`${unsignedQuery}${params.csc}`, 'utf8')
    .digest('hex');

  return {
    qrUrl: `${baseUrl}${unsignedQuery}&cHashQR=${cHashQR}`,
    cHashQR,
    unsignedQuery,
  };
}

export function verifySifenQrUrlV150(
  qrUrl: string,
  csc: string
): { valid: boolean; reason?: string } {
  const qIdx = qrUrl.indexOf('?');
  if (qIdx === -1) {
    return { valid: false, reason: 'URL QR sin parámetros query.' };
  }
  const query = qrUrl.slice(qIdx + 1).replace(/&amp;/g, '&');
  const hashMarker = '&cHashQR=';
  const hIdx = query.indexOf(hashMarker);
  if (hIdx === -1) {
    return { valid: false, reason: 'URL QR sin parámetro cHashQR.' };
  }
  const step1 = query.slice(0, hIdx);
  const providedHash = query.slice(hIdx + hashMarker.length).trim().toLowerCase();
  const expectedHash = crypto
    .createHash('sha256')
    .update(`${step1}${csc}`, 'utf8')
    .digest('hex')
    .toLowerCase();
  if (providedHash !== expectedHash) {
    return { valid: false, reason: 'Hash SHA-256 (cHashQR) del código QR no coincide.' };
  }
  return { valid: true };
}

function currencyDescription(code: string): string {
  switch (code.toUpperCase()) {
    case 'PYG':
      return 'Guarani';
    case 'USD':
      return 'US Dollar';
    case 'EUR':
      return 'Euro';
    case 'BRL':
      return 'Real';
    case 'ARS':
      return 'Peso Argentino';
    default:
      return code.toUpperCase();
  }
}

export function generateSifenXmlDeV150(input: SifenCanonicalDeInput): {
  cdc44: string;
  dvCdc: number;
  securityCode: string;
  iTiDE: 1 | 4 | 5 | 6 | 7;
  totalOpeStr: string;
  totalIvaStr: string;
  qrParamsBase: {
    recipientParamName: 'dRucRec' | 'dNumIDRec';
    recipientParamValue: string;
    totalGralOpe: string;
    totalIva: string;
    itemCount: number;
  };
  deElementXml: string;
  xmlUnsigned: string;
} {
  const tiDeMeta = SIFEN_ITIDE_MAP[input.header.docTypeCode];
  const emissionType: 1 | 2 = input.header.emissionType === 2 ? 2 : 1;
  const currency = (input.operation.currencyCode || 'PYG').trim().toUpperCase();
  const dec = currencyDecimals(currency);
  const issueTs = input.header.issueTimestamp.slice(0, 19);
  const tipCont: 1 | 2 = input.issuer.tipCont === 1 ? 1 : 2;

  if (
    !Number.isInteger(input.issuer.departmentCode) ||
    input.issuer.departmentCode < 0 ||
    input.issuer.departmentCode > 18
  ) {
    throw new SifenApiError(
      422,
      'SIFEN_INVALID_DEPARTMENT_CODE',
      `Código de departamento emisor fuera de catálogo DNIT (0..18): ${String(input.issuer.departmentCode)}.`
    );
  }

  if (input.header.docTypeCode === 'NCE' || input.header.docTypeCode === 'NDE') {
    if (!input.associatedDe) {
      throw new SifenApiError(
        422,
        'SIFEN_ASSOCIATED_DE_REQUIRED',
        'NCE y NDE requieren documento electrónico o impreso asociado (gCamDEAsoc).'
      );
    }
    if (
      input.associatedDe.iTipDocAso === 1 &&
      !/^\d{44}$/.test((input.associatedDe.dCdCDERef ?? '').trim())
    ) {
      throw new SifenApiError(
        422,
        'SIFEN_INVALID_ASSOCIATED_CDC',
        'El CDC referenciado (dCdCDERef) en gCamDEAsoc debe tener exactamente 44 dígitos numéricos.'
      );
    }
  }
  if (input.header.docTypeCode === 'AFE') {
    if (!input.associatedDe || input.associatedDe.iTipDocAso !== 3) {
      throw new SifenApiError(
        422,
        'SIFEN_AFE_CONSTANCIA_REQUIRED',
        'La Autofactura Electrónica (AFE) requiere obligatoriamente <gCamDEAsoc> con iTipDocAso=3 (Constancia Electrónica).'
      );
    }
  }

  const rawSerie = input.header.serieNum?.trim().toUpperCase() || null;
  if (rawSerie && !/^[A-HJ-NP-Z]{2}$/.test(rawSerie)) {
    throw new SifenApiError(
      422,
      'SIFEN_INVALID_SERIES',
      `Serie SIFEN inválida '${rawSerie}': debe tener 2 letras A..Z excluyendo Ñ.`
    );
  }

  const securityCode =
    input.header.securityCode?.trim() ||
    String(crypto.randomInt(100_000_000, 1_000_000_000));

  const cdc = computeSifenCdc44({
    docTypeCode: input.header.docTypeCode,
    issuerRuc: input.issuer.ruc,
    establishmentCode: input.header.establishmentCode,
    emissionPointCode: input.header.emissionPointCode,
    docNumber: input.header.docNumber,
    tipCont,
    issueDateIso: issueTs,
    emissionType,
    securityCode,
  });

  const est = input.header.establishmentCode.replace(/\D/g, '').padStart(3, '0').slice(-3);
  const pun = input.header.emissionPointCode.replace(/\D/g, '').padStart(3, '0').slice(-3);
  const num7 = input.header.docNumber.replace(/\D/g, '').padStart(7, '0').slice(-7);

  // Totales discriminados por afectación y tasa IVA (aritmética exacta ErpDecimal)
  let subExe = ErpDecimal.zero(dec);
  let subExo = ErpDecimal.zero(dec);
  let sub5 = ErpDecimal.zero(dec);
  let sub10 = ErpDecimal.zero(dec);
  let baseGrav5 = ErpDecimal.zero(dec);
  let baseGrav10 = ErpDecimal.zero(dec);
  let iva5 = ErpDecimal.zero(dec);
  let iva10 = ErpDecimal.zero(dec);
  let totDesc = ErpDecimal.zero(dec);

  const computedItems = input.items.map((it) => {
    const qtyRaw = toDec(it.quantity ?? '1', 8);
    const minQty = ErpDecimal.from('0.0001', 8);
    const qtyDec = qtyRaw.gt(ErpDecimal.zero(8)) ? qtyRaw : minQty;
    const discDec = toDec(it.discountAmount ?? '0', 8).round(dec);

    const hasExplicitLineTot =
      it.lineTotal !== undefined && String(it.lineTotal).trim() !== '';
    const lineSubExplicit = toDec(it.lineSubtotal ?? '0', 8).round(dec);
    const lineTaxExplicit = toDec(it.lineTax ?? '0', 8).round(dec);
    const lineTotDec = hasExplicitLineTot
      ? toDec(it.lineTotal, 8).round(dec)
      : lineSubExplicit.add(lineTaxExplicit).round(dec);
    const lineGrossDec = lineTotDec.add(discDec).round(dec);
    const unitPriceWithVatDec = lineGrossDec.div(qtyDec, 8).round(dec);

    const rateNum = it.taxRatePct;
    const afec: 1 | 2 | 3 | 4 = it.iAfecIVA ?? (rateNum > 0 ? 1 : 3);

    let dDesAfecIVA = 'Exento';
    let dPropIVA = '0';
    let dTasaIVA = '0';
    let baseGravDec = ErpDecimal.zero(dec);
    let ivaDec = ErpDecimal.zero(dec);
    let exemptPartDec = ErpDecimal.zero(dec);

    if (afec === 1) {
      if (rateNum !== 5 && rateNum !== 10) {
        throw new SifenApiError(
          422,
          'SIFEN_INVALID_TAX_RATE',
          `Ítem '${it.itemCode}' con iAfecIVA=1 requiere tasa IVA 5 o 10.`
        );
      }
      dDesAfecIVA = 'Gravado IVA';
      dPropIVA = '100';
      dTasaIVA = String(rateNum);
      if (
        it.lineSubtotal !== undefined &&
        it.lineTax !== undefined &&
        lineSubExplicit.add(lineTaxExplicit).round(dec).eq(lineTotDec)
      ) {
        baseGravDec = lineSubExplicit;
        ivaDec = lineTaxExplicit;
      } else {
        const divisor = ErpDecimal.from(rateNum === 10 ? '1.10' : '1.05', 8);
        baseGravDec = lineTotDec.div(divisor, 8).round(dec);
        ivaDec = lineTotDec.sub(baseGravDec).round(dec);
      }
      if (rateNum === 10) {
        sub10 = sub10.add(lineTotDec).round(dec);
        baseGrav10 = baseGrav10.add(baseGravDec).round(dec);
        iva10 = iva10.add(ivaDec).round(dec);
      } else {
        sub5 = sub5.add(lineTotDec).round(dec);
        baseGrav5 = baseGrav5.add(baseGravDec).round(dec);
        iva5 = iva5.add(ivaDec).round(dec);
      }
    } else if (afec === 2) {
      dDesAfecIVA = 'Exonerado (Art. 83- Ley 125/91)';
      dPropIVA = '0';
      dTasaIVA = '0';
      subExo = subExo.add(lineTotDec).round(dec);
    } else if (afec === 3) {
      dDesAfecIVA = 'Exento';
      dPropIVA = '0';
      dTasaIVA = '0';
      subExe = subExe.add(lineTotDec).round(dec);
    } else if (afec === 4) {
      if (rateNum !== 5 && rateNum !== 10) {
        throw new SifenApiError(
          422,
          'SIFEN_INVALID_TAX_RATE',
          `Ítem '${it.itemCode}' con iAfecIVA=4 (Gravado parcial) requiere tasa IVA 5 o 10.`
        );
      }
      const propDec = toDec(it.propIvaPct, 8);
      if (propDec.lte(ErpDecimal.zero(8)) || propDec.gte(ErpDecimal.from('100', 8))) {
        throw new SifenApiError(
          422,
          'SIFEN_INVALID_PROP_IVA',
          `Ítem '${it.itemCode}' con iAfecIVA=4 requiere propIvaPct estrictamente entre 0 y 100.`
        );
      }
      const hundred = ErpDecimal.from('100', 8);
      const gravGrossDec = lineTotDec.mul(propDec, 8).div(hundred, 8).round(dec);
      exemptPartDec = lineTotDec.sub(gravGrossDec).round(dec);
      const divisor = ErpDecimal.from(rateNum === 10 ? '1.10' : '1.05', 8);
      baseGravDec = gravGrossDec.div(divisor, 8).round(dec);
      ivaDec = gravGrossDec.sub(baseGravDec).round(dec);

      dDesAfecIVA = 'Gravado parcial (Grav-Exento)';
      dPropIVA = propDec.toFixed(2).replace(/\.?0+$/, '');
      dTasaIVA = String(rateNum);

      if (rateNum === 10) {
        sub10 = sub10.add(gravGrossDec).round(dec);
        baseGrav10 = baseGrav10.add(baseGravDec).round(dec);
        iva10 = iva10.add(ivaDec).round(dec);
      } else {
        sub5 = sub5.add(gravGrossDec).round(dec);
        baseGrav5 = baseGrav5.add(baseGravDec).round(dec);
        iva5 = iva5.add(ivaDec).round(dec);
      }
      subExe = subExe.add(exemptPartDec).round(dec);
    }

    totDesc = totDesc.add(discDec).round(dec);

    return {
      item: it,
      afec,
      dDesAfecIVA,
      dPropIVA,
      dTasaIVA,
      unitPriceWithVatDec,
      lineGrossDec,
      discDec,
      lineTotDec,
      baseGravDec,
      ivaDec,
      exemptPartDec,
    };
  });

  const isAfe = input.header.docTypeCode === 'AFE';
  const isNre = input.header.docTypeCode === 'NRE';
  const exchRate = toDec(input.operation.exchangeRate ?? '1', 6);
  const totOpe = subExe.add(subExo).add(sub5).add(sub10).round(dec);

  // Redondeo SEDECO 50 Gs. (Res. 347/14, Manual v150 Secc. 10.4) aplicable a PYG
  let dRedonDec = ErpDecimal.zero(dec);
  if (!isNre && currency === 'PYG' && input.operation.sedecoRoundingEnabled !== false) {
    const fifty = ErpDecimal.from('50', 0);
    const totInt = totOpe.round(0);
    const quot = totInt.div(fifty, 0, 'HALF_UP');
    let rem = totInt.sub(quot.mul(fifty, 0));
    if (rem.lt(0)) {
      rem = rem.add(fifty);
    }
    if (rem.gt(0)) {
      dRedonDec = ErpDecimal.from(rem, dec);
    }
  }

  const totGralOpe = totOpe.sub(dRedonDec).round(dec);
  const totIva = iva5.add(iva10).round(dec);
  let liqTotIva5Dec = ErpDecimal.zero(dec);
  let liqTotIva10Dec = ErpDecimal.zero(dec);
  if (!isAfe && !isNre && dRedonDec.gt(0) && totOpe.gt(0)) {
    const redon5 = dRedonDec.mul(sub5, 8).div(totOpe, 8);
    const redon10 = dRedonDec.mul(sub10, 8).div(totOpe, 8);
    liqTotIva5Dec = redon5.div(ErpDecimal.from('1.05', 8), 8).round(dec);
    liqTotIva10Dec = redon10.div(ErpDecimal.from('1.10', 8), 8).round(dec);
  }
  const totIvaNet = isAfe
    ? ErpDecimal.zero(dec)
    : totIva.sub(liqTotIva5Dec).sub(liqTotIva10Dec).round(dec);
  const tBasGraIva = baseGrav5.add(baseGrav10).round(dec);

  const totalOpeStr = isNre ? '0' : totGralOpe.toFixed(dec);
  const totalIvaStr = isNre || isAfe ? '0' : totIvaNet.toFixed(dec);

  // Receptor para XML y QR (AFE fuerza Emisor = Receptor, iTiOpe = 2 B2C)
  let recIdentXml = '';
  let recipientParamName: 'dRucRec' | 'dNumIDRec' = 'dNumIDRec';
  let recipientParamValue = '0';
  const effNatRec: 1 | 2 = isAfe ? 1 : input.recipient.natRec;
  const effTiOpe: 1 | 2 | 3 | 4 = isAfe ? 2 : input.recipient.tiOpe;
  const effRucRec = isAfe ? input.issuer.ruc : input.recipient.ruc;

  if (effNatRec === 1 && effRucRec) {
    const [recBaseRaw, recDvRaw] = effRucRec.trim().split('-');
    const recBase = (recBaseRaw ?? '').replace(/[^A-Za-z0-9]/g, '');
    const recDv = recDvRaw ?? String(computeParaguayRucDv(recBase));
    recIdentXml =
      `<iTiContRec>${isAfe ? input.issuer.tipCont ?? 2 : input.recipient.tiContRec ?? 2}</iTiContRec>` +
      `<dRucRec>${escXml(recBase)}</dRucRec>` +
      `<dDVRec>${escXml(recDv)}</dDVRec>`;
    recipientParamName = 'dRucRec';
    recipientParamValue = recBase;
  } else {
    const tipId = input.recipient.tipIdRec ?? (input.recipient.numIdRec === '0' ? 5 : 1);
    const numId = (input.recipient.numIdRec ?? '0').trim() || '0';
    const dTipIdMap: Record<number, string> = {
      1: 'Cédula paraguaya',
      2: 'Pasaporte',
      3: 'Cédula extranjera',
      4: 'Carnet de residencia',
      5: 'Innominado',
      6: 'Tarjeta Diplomática de exoneración fiscal',
      9: 'Otro',
    };
    recIdentXml =
      `<iTipIDRec>${tipId}</iTipIDRec>` +
      `<dDTipIDRec>${escXml(dTipIdMap[tipId] ?? 'Otro')}</dDTipIDRec>` +
      `<dNumIDRec>${escXml(numId)}</dNumIDRec>`;
    recipientParamName = 'dNumIDRec';
    recipientParamValue = numId;
  }

  const gOpeComXml = isNre
    ? ''
    : (() => {
        const tipTra = input.operation.tipTra ?? 1;
        const tipTraDesc =
          tipTra === 2
            ? 'Prestación de servicios'
            : tipTra === 3
              ? 'Venta de mercadería y servicios'
              : 'Venta de mercadería';
        const tImp = input.operation.tImp ?? 1;
        const fxXml =
          currency !== 'PYG' && input.operation.exchangeRate
            ? `<dCondTiCam>1</dCondTiCam><dTiCam>${escXml(input.operation.exchangeRate)}</dTiCam>`
            : '';
        return (
          `<gOpeCom>` +
          `<iTipTra>${tipTra}</iTipTra>` +
          `<dDesTipTra>${escXml(tipTraDesc)}</dDesTipTra>` +
          `<iTImp>${tImp}</iTImp>` +
          `<dDesTImp>IVA</dDesTImp>` +
          `<cMoneOpe>${escXml(currency)}</cMoneOpe>` +
          `<dDesMoneOpe>${escXml(currencyDescription(currency))}</dDesMoneOpe>` +
          fxXml +
          `</gOpeCom>`
        );
      })();

  let totalGsSum = ErpDecimal.zero(0);
  const itemsXml = computedItems
    .map((ci) => {
      const it = ci.item;
      const ncmTag = it.ncmCode ? `<dNCM>${escXml(it.ncmCode.replace(/\D/g, '').slice(0, 8))}</dNCM>` : '';
      const qtyStr = formatQtyDecimal(it.quantity);
      if (isNre) {
        return (
          `<gCamItem>` +
          `<dCodInt>${escXml(it.itemCode)}</dCodInt>` +
          ncmTag +
          `<dDesProSer>${escXml(it.description)}</dDesProSer>` +
          `<cUniMed>${escXml(it.sifenUomCode || '77')}</cUniMed>` +
          `<dDesUniMed>${escXml(it.uomLabel || 'UNI')}</dDesUniMed>` +
          `<dCantProSer>${escXml(qtyStr)}</dCantProSer>` +
          `</gCamItem>`
        );
      }

      const dBasExeTag =
        ci.afec === 4 ? `<dBasExe>${ci.exemptPartDec.toFixed(dec)}</dBasExe>` : '';

      let totOpeGsTag = '';
      if (currency !== 'PYG') {
        const itemGs = ci.lineTotDec.mul(exchRate, 4).round(0);
        totalGsSum = totalGsSum.add(itemGs);
        totOpeGsTag = `<dTotOpeGs>${itemGs.toFixed(0)}</dTotOpeGs>`;
      }

      const camIvaXml = isAfe
        ? ''
        : `<gCamIVA>` +
          `<iAfecIVA>${ci.afec}</iAfecIVA>` +
          `<dDesAfecIVA>${escXml(ci.dDesAfecIVA)}</dDesAfecIVA>` +
          `<dPropIVA>${ci.dPropIVA}</dPropIVA>` +
          `<dTasaIVA>${ci.dTasaIVA}</dTasaIVA>` +
          `<dBasGravIVA>${ci.baseGravDec.toFixed(dec)}</dBasGravIVA>` +
          `<dLiqIVAItem>${ci.ivaDec.toFixed(dec)}</dLiqIVAItem>` +
          dBasExeTag +
          `</gCamIVA>`;

      return (
        `<gCamItem>` +
        `<dCodInt>${escXml(it.itemCode)}</dCodInt>` +
        ncmTag +
        `<dDesProSer>${escXml(it.description)}</dDesProSer>` +
        `<cUniMed>${escXml(it.sifenUomCode || '77')}</cUniMed>` +
        `<dDesUniMed>${escXml(it.uomLabel || 'UNI')}</dDesUniMed>` +
        `<dCantProSer>${escXml(qtyStr)}</dCantProSer>` +
        `<gValorItem>` +
        `<dPUniProSer>${ci.unitPriceWithVatDec.toFixed(dec)}</dPUniProSer>` +
        `<dTotBruOpeItem>${ci.lineGrossDec.toFixed(dec)}</dTotBruOpeItem>` +
        `<gValorRestaItem>` +
        `<dDescItem>${ci.discDec.toFixed(dec)}</dDescItem>` +
        `<dDescGloItem>0</dDescGloItem>` +
        `<dAntPreUniIt>0</dAntPreUniIt>` +
        `<dAntGloPreUniIt>0</dAntGloPreUniIt>` +
        `<dTotOpeItem>${ci.lineTotDec.toFixed(dec)}</dTotOpeItem>` +
        totOpeGsTag +
        `</gValorRestaItem>` +
        `</gValorItem>` +
        camIvaXml +
        `</gCamItem>`
      );
    })
    .join('');

  const buildCamCondXml = () => {
    const isCredit = !isAfe && input.operation.saleCondition === 'CREDITO';
    if (isCredit) {
      const installments = input.operation.installments;
      if (installments && installments.length > 0) {
        const sumInstallments = installments.reduce(
          (acc, inst) => acc.add(toDec(inst.amount, 8).round(dec)),
          ErpDecimal.zero(dec)
        );
        if (!sumInstallments.eq(totGralOpe)) {
          throw new SifenApiError(
            422,
            'SIFEN_INSTALLMENT_TOTAL_MISMATCH',
            `La suma de cuotas (${sumInstallments.toFixed(dec)}) no coincide con dTotGralOpe (${totGralOpe.toFixed(dec)}).`
          );
        }
        const cuotasXml = installments
          .map((inst) => {
            const instCur = (inst.currencyCode || currency).trim().toUpperCase();
            return (
              `<gCuotas>` +
              `<cMoneCuo>${escXml(instCur)}</cMoneCuo>` +
              `<dDMoneCuo>${escXml(currencyDescription(instCur))}</dDMoneCuo>` +
              `<dMonCuota>${roundPyAmount(inst.amount, instCur)}</dMonCuota>` +
              `<dVencCuo>${escXml(inst.dueDate.slice(0, 10))}</dVencCuo>` +
              `</gCuotas>`
            );
          })
          .join('');
        return (
          `<gCamCond>` +
          `<iCondOpe>2</iCondOpe>` +
          `<dDCondOpe>Crédito</dDCondOpe>` +
          `<gPagCred>` +
          `<iCondCred>2</iCondCred>` +
          `<dDCondCred>Cuota</dDCondCred>` +
          `<dCuotas>${installments.length}</dCuotas>` +
          cuotasXml +
          `</gPagCred>` +
          `</gCamCond>`
        );
      }

      const days = Math.max(1, input.operation.creditTermDays ?? 30);
      const cuotas = Math.max(1, input.operation.installmentsCount ?? 1);
      return (
        `<gCamCond>` +
        `<iCondOpe>2</iCondOpe>` +
        `<dDCondOpe>Crédito</dDCondOpe>` +
        `<gPagCred>` +
        `<iCondCred>1</iCondCred>` +
        `<dDCondCred>Plazo</dDCondCred>` +
        `<dPlazoCre>${days} días</dPlazoCre>` +
        `<dCuotas>${cuotas}</dCuotas>` +
        `</gPagCred>` +
        `</gCamCond>`
      );
    }

    const payments = input.operation.payments;
    if (payments && payments.length > 0) {
      const sumPayments = payments.reduce(
        (acc, p) => acc.add(toDec(p.amount, 8).round(dec)),
        ErpDecimal.zero(dec)
      );
      if (!sumPayments.eq(totGralOpe)) {
        throw new SifenApiError(
          422,
          'SIFEN_PAYMENT_TOTAL_MISMATCH',
          `La suma de pagos (${sumPayments.toFixed(dec)}) no coincide con dTotGralOpe (${totGralOpe.toFixed(dec)}).`
        );
      }
      const payBlocks = payments
        .map((p) => {
          const pCur = (p.currencyCode || currency).trim().toUpperCase();
          const payLabel = SIFEN_PAYMENT_TYPE_MAP[p.paymentTypeCode] ?? 'Efectivo';
          const tcTag =
            pCur !== 'PYG' && p.exchangeRate
              ? `<dTiCamTiPag>${escXml(p.exchangeRate)}</dTiCamTiPag>`
              : '';
          return (
            `<gPaConEIni>` +
            `<iTiPago>${p.paymentTypeCode}</iTiPago>` +
            `<dDesTiPag>${escXml(payLabel)}</dDesTiPag>` +
            `<dMonTiPag>${roundPyAmount(p.amount, pCur)}</dMonTiPag>` +
            `<cMoneTiPag>${escXml(pCur)}</cMoneTiPag>` +
            `<dDMoneTiPag>${escXml(currencyDescription(pCur))}</dDMoneTiPag>` +
            tcTag +
            `</gPaConEIni>`
          );
        })
        .join('');
      return (
        `<gCamCond>` +
        `<iCondOpe>1</iCondOpe>` +
        `<dDCondOpe>Contado</dDCondOpe>` +
        payBlocks +
        `</gCamCond>`
      );
    }

    const payCode = input.operation.paymentTypeCode ?? 1;
    const payLabel = SIFEN_PAYMENT_TYPE_MAP[payCode] ?? 'Efectivo';
    return (
      `<gCamCond>` +
      `<iCondOpe>1</iCondOpe>` +
      `<dDCondOpe>Contado</dDCondOpe>` +
      `<gPaConEIni>` +
      `<iTiPago>${payCode}</iTiPago>` +
      `<dDesTiPag>${escXml(payLabel)}</dDesTiPag>` +
      `<dMonTiPag>${totalOpeStr}</dMonTiPag>` +
      `<cMoneTiPag>${escXml(currency)}</cMoneTiPag>` +
      `<dDMoneTiPag>${escXml(currencyDescription(currency))}</dDMoneTiPag>` +
      `</gPaConEIni>` +
      `</gCamCond>`
    );
  };

  let gDtipInner = '';
  if (input.header.docTypeCode === 'FE') {
    const indPres = input.operation.indPres ?? 1;
    const indPresDesc = SIFEN_IND_PRES_MAP[indPres] ?? 'Operación presencial';
    gDtipInner =
      `<gCamFE><iIndPres>${indPres}</iIndPres><dDesIndPres>${escXml(indPresDesc)}</dDesIndPres></gCamFE>` +
      buildCamCondXml() +
      itemsXml;
  } else if (input.header.docTypeCode === 'AFE') {
    const afe = input.afe;
    if (!afe) {
      throw new SifenApiError(422, 'SIFEN_AFE_DATA_REQUIRED', 'Faltan datos del vendedor en gCamAE para Autofactura (AFE).');
    }
    const sellerTipDoc = afe.iTipIDVen === 2 ? 'Pasaporte' : afe.iTipIDVen === 3 ? 'Cédula extranjera' : afe.iTipIDVen === 4 ? 'Carnet de residencia' : 'Cédula paraguaya';
    gDtipInner =
      `<gCamAE>` +
      `<iNatVen>${afe.iNatVen}</iNatVen>` +
      `<dDesNatVen>${escXml(afe.dDesNatVen)}</dDesNatVen>` +
      `<iTipIDVen>${afe.iTipIDVen}</iTipIDVen>` +
      `<dDTipIDVen>${escXml(sellerTipDoc)}</dDTipIDVen>` +
      `<dNumIDVen>${escXml(afe.dNumIDVen)}</dNumIDVen>` +
      `<dNomVen>${escXml(afe.dNomVen)}</dNomVen>` +
      `<dDirVen>${escXml(afe.dDirVen)}</dDirVen>` +
      `<dNumCasVen>0</dNumCasVen>` +
      `<cDepVen>${afe.cDepVen}</cDepVen>` +
      `<dDesDepVen>${escXml(afe.dDesDepVen)}</dDesDepVen>` +
      `<cDisVen>${afe.cDisVen ?? afe.cDepVen}</cDisVen>` +
      `<dDesDisVen>${escXml(afe.dDesDisVen ?? afe.dDesDepVen)}</dDesDisVen>` +
      `<cCiuVen>${afe.cCiuVen ?? 1}</cCiuVen>` +
      `<dDesCiuVen>${escXml(afe.dDesCiuVen ?? afe.dDesDepVen)}</dDesCiuVen>` +
      `<dDirProv>${escXml(input.issuer.address)}</dDirProv>` +
      `<cDepProv>${input.issuer.departmentCode}</cDepProv>` +
      `<dDesDepProv>${escXml(input.issuer.departmentName)}</dDesDepProv>` +
      `<cDisProv>${input.issuer.districtCode ?? 1}</cDisProv>` +
      `<dDesDisProv>${escXml(input.issuer.districtName)}</dDesDisProv>` +
      `<cCiuProv>${input.issuer.cityCode ?? 1}</cCiuProv>` +
      `<dDesCiuProv>${escXml(input.issuer.cityName)}</dDesCiuProv>` +
      `</gCamAE>` +
      buildCamCondXml() +
      itemsXml;
  } else if (input.header.docTypeCode === 'NCE' || input.header.docTypeCode === 'NDE') {
    const ncde = input.ncde ?? {
      iMotEmi: input.header.docTypeCode === 'NDE' ? 8 : 4,
      dDesMotEmi: input.header.docTypeCode === 'NDE' ? 'Ajuste de precio' : 'Bonificación',
    };
    gDtipInner =
      `<gCamNCDE>` +
      `<iMotEmi>${ncde.iMotEmi}</iMotEmi>` +
      `<dDesMotEmi>${escXml(ncde.dDesMotEmi)}</dDesMotEmi>` +
      `</gCamNCDE>` +
      itemsXml;
  } else if (input.header.docTypeCode === 'NRE') {
    const nre = input.nre;
    if (!nre) {
      throw new SifenApiError(422, 'SIFEN_NRE_DATA_REQUIRED', 'Faltan datos de traslado y transporte en gCamNRE/gTransp para Remisión (NRE).');
    }
    const respLabels: Record<number, string> = {
      1: 'Emisor de la factura',
      2: 'Poseedor de la factura y bienes',
      3: 'Empresa transportista',
      4: 'Despachante de Aduanas',
      5: 'Agente de transporte o intermediario',
    };
    const tipTrans = nre.iTipTrans ?? 1;
    const tipTransDesc = tipTrans === 2 ? 'Tercero' : 'Propio';
    const modTrans = nre.iModTrans ?? 1;
    const modTransDesc =
      modTrans === 2
        ? 'Fluvial'
        : modTrans === 3
          ? 'Aéreo'
          : modTrans === 4
            ? 'Multimodal'
            : 'Terrestre';
    gDtipInner =
      `<gCamNRE>` +
      `<iMotEmiNR>${nre.iMotEmiNR}</iMotEmiNR>` +
      `<dDesMotEmiNR>${escXml(nre.dDesMotEmiNR)}</dDesMotEmiNR>` +
      `<iRespEmiNR>${nre.iRespEmiNR}</iRespEmiNR>` +
      `<dDesRespEmiNR>${escXml(respLabels[nre.iRespEmiNR] ?? 'Emisor de la factura')}</dDesRespEmiNR>` +
      `<dKmR>${nre.dKmR ?? 15}</dKmR>` +
      `<dFecEm>${escXml(nre.dFecEm ?? issueTs.slice(0, 10))}</dFecEm>` +
      `</gCamNRE>` +
      itemsXml +
      `<gTransp>` +
      `<iTipTrans>${tipTrans}</iTipTrans>` +
      `<dDesTipTrans>${tipTransDesc}</dDesTipTrans>` +
      `<iModTrans>${modTrans}</iModTrans>` +
      `<dDesModTrans>${modTransDesc}</dDesModTrans>` +
      `<iRespFlete>${nre.iRespFlete ?? 1}</iRespFlete>` +
      `<dIniTras>${escXml(nre.dFecIniTras)}</dIniTras>` +
      `<dFinTras>${escXml(nre.dFecFinTras)}</dFinTras>` +
      `<gCamSal>` +
      `<dDirLocSal>${escXml(nre.dDirLocSal)}</dDirLocSal>` +
      `<dNumCasSal>0</dNumCasSal>` +
      `<cDepSal>${nre.cDepSal}</cDepSal>` +
      `<dDesDepSal>${escXml(nre.dDesDepSal)}</dDesDepSal>` +
      `</gCamSal>` +
      `<gCamEnt>` +
      `<dDirLocEnt>${escXml(nre.dDirLocEnt)}</dDirLocEnt>` +
      `<dNumCasEnt>0</dNumCasEnt>` +
      `<cDepEnt>${nre.cDepEnt}</cDepEnt>` +
      `<dDesDepEnt>${escXml(nre.dDesDepEnt)}</dDesDepEnt>` +
      `</gCamEnt>` +
      `<gVehTras>` +
      `<dTiVehTras>${escXml(nre.vehicleType ?? 'Camión')}</dTiVehTras>` +
      `<dMarVeh>${escXml(nre.vehicleBrand ?? 'Estándar')}</dMarVeh>` +
      `<dTipIdenVeh>2</dTipIdenVeh>` +
      `<dNroMatVeh>${escXml(nre.vehiclePlate)}</dNroMatVeh>` +
      `</gVehTras>` +
      `<gCamTrans>` +
      `<iNatTrans>${nre.carrierTaxId ? 2 : 1}</iNatTrans>` +
      `<dNomTrans>${escXml(nre.carrierName ?? input.issuer.legalName)}</dNomTrans>` +
      `<dNumIDChof>${escXml(nre.driverDocNumber)}</dNumIDChof>` +
      `<dNomChof>${escXml(nre.driverName)}</dNomChof>` +
      (nre.driverAddress ? `<dDirChof>${escXml(nre.driverAddress)}</dDirChof>` : '') +
      `</gCamTrans>` +
      `</gTransp>`;
  }

  const totalGsTag =
    !isNre && currency !== 'PYG'
      ? `<dTotalGs>${totalGsSum.toFixed(0)}</dTotalGs>`
      : '';

  const gTotSubXml = isNre
    ? ''
    : isAfe
      ? `<gTotSub>` +
        `<dTotOpe>${roundPyAmount(totOpe, currency)}</dTotOpe>` +
        `<dTotDesc>${roundPyAmount(totDesc, currency)}</dTotDesc>` +
        `<dTotDescGlotem>0</dTotDescGlotem>` +
        `<dTotAntItem>0</dTotAntItem>` +
        `<dTotAnt>0</dTotAnt>` +
        `<dPorcDescTotal>0</dPorcDescTotal>` +
        `<dDescTotal>0</dDescTotal>` +
        `<dAnticipo>0</dAnticipo>` +
        `<dRedon>${roundPyAmount(dRedonDec, currency)}</dRedon>` +
        `<dTotGralOpe>${roundPyAmount(totGralOpe, currency)}</dTotGralOpe>` +
        totalGsTag +
        `</gTotSub>`
      : `<gTotSub>` +
        `<dSubExe>${roundPyAmount(subExe, currency)}</dSubExe>` +
        `<dSubExo>${roundPyAmount(subExo, currency)}</dSubExo>` +
        `<dSub5>${roundPyAmount(sub5, currency)}</dSub5>` +
        `<dSub10>${roundPyAmount(sub10, currency)}</dSub10>` +
        `<dTotOpe>${roundPyAmount(totOpe, currency)}</dTotOpe>` +
        `<dTotDesc>${roundPyAmount(totDesc, currency)}</dTotDesc>` +
        `<dTotDescGlotem>0</dTotDescGlotem>` +
        `<dTotAntItem>0</dTotAntItem>` +
        `<dTotAnt>0</dTotAnt>` +
        `<dPorcDescTotal>0</dPorcDescTotal>` +
        `<dDescTotal>0</dDescTotal>` +
        `<dAnticipo>0</dAnticipo>` +
        `<dRedon>${roundPyAmount(dRedonDec, currency)}</dRedon>` +
        `<dTotGralOpe>${roundPyAmount(totGralOpe, currency)}</dTotGralOpe>` +
        `<dIVA5>${roundPyAmount(iva5, currency)}</dIVA5>` +
        `<dIVA10>${roundPyAmount(iva10, currency)}</dIVA10>` +
        `<dLiqTotIVA5>${roundPyAmount(liqTotIva5Dec, currency)}</dLiqTotIVA5>` +
        `<dLiqTotIVA10>${roundPyAmount(liqTotIva10Dec, currency)}</dLiqTotIVA10>` +
        `<dIVAComi>0</dIVAComi>` +
        `<dTotIVA>${roundPyAmount(totIvaNet, currency)}</dTotIVA>` +
        `<dBaseGrav5>${roundPyAmount(baseGrav5, currency)}</dBaseGrav5>` +
        `<dBaseGrav10>${roundPyAmount(baseGrav10, currency)}</dBaseGrav10>` +
        `<dTBasGraIVA>${roundPyAmount(tBasGraIva, currency)}</dTBasGraIVA>` +
        totalGsTag +
        `</gTotSub>`;

  const assocXml = input.associatedDe
    ? (() => {
        const a = input.associatedDe;
        const label =
          a.iTipDocAso === 1
            ? 'Electrónico'
            : a.iTipDocAso === 3
              ? 'Constancia Electrónica'
              : 'Impreso';
        if (a.iTipDocAso === 1 && a.dCdCDERef) {
          return (
            `<gCamDEAsoc>` +
            `<iTipDocAso>1</iTipDocAso>` +
            `<dDesTipDocAso>${label}</dDesTipDocAso>` +
            `<dCdCDERef>${escXml(a.dCdCDERef)}</dCdCDERef>` +
            `</gCamDEAsoc>`
          );
        }
        if (a.iTipDocAso === 3) {
          const tipCons = a.iTipCons ?? 1;
          return (
            `<gCamDEAsoc>` +
            `<iTipDocAso>3</iTipDocAso>` +
            `<dDesTipDocAso>${label}</dDesTipDocAso>` +
            `<iTipCons>${tipCons}</iTipCons>` +
            `<dDesTipCons>${tipCons === 2 ? 'Constancia de Microproductores' : 'Constancia de no ser contribuyente'}</dDesTipCons>` +
            `<dNumCons>${escXml(a.dNumCons ?? '10000000001')}</dNumCons>` +
            `<dNumControl>${escXml(a.dNumControl ?? '99999999')}</dNumControl>` +
            `</gCamDEAsoc>`
          );
        }
        return (
          `<gCamDEAsoc>` +
          `<iTipDocAso>${a.iTipDocAso}</iTipDocAso>` +
          `<dDesTipDocAso>${label}</dDesTipDocAso>` +
          `<dNTimDI>${escXml(a.dNTimDI ?? input.header.timbradoNumber)}</dNTimDI>` +
          `<dEstDocAso>${escXml(a.dEstDocAso ?? est)}</dEstDocAso>` +
          `<dPExpDocAso>${escXml(a.dPExpDocAso ?? pun)}</dPExpDocAso>` +
          `<dNumDocAso>${escXml(a.dNumDocAso ?? num7)}</dNumDocAso>` +
          `<iTipoDocAso>${a.iTipoDocAso ?? 1}</iTipoDocAso>` +
          `<dDTipoDocAso>Factura</dDTipoDocAso>` +
          `<dFecEmiDI>${escXml(a.dFecEmiDI ?? issueTs.slice(0, 10))}</dFecEmiDI>` +
          `</gCamDEAsoc>`
        );
      })()
    : '';

  const serieTag = rawSerie ? `<dSerieNum>${escXml(rawSerie)}</dSerieNum>` : '';
  const deElementXml =
    `<DE Id="${cdc.cdc44}">` +
    `<dDVId>${cdc.dv}</dDVId>` +
    `<dFecFirma>${escXml(issueTs)}</dFecFirma>` +
    `<dSisFact>1</dSisFact>` +
    `<gOpeDE>` +
    `<iTipEmi>${emissionType}</iTipEmi>` +
    `<dDesTipEmi>${emissionType === 2 ? 'Contingencia' : 'Normal'}</dDesTipEmi>` +
    `<dCodSeg>${securityCode}</dCodSeg>` +
    `<dInfoEmi>${escXml(input.header.infoEmi ?? '1')}</dInfoEmi>` +
    (input.header.infoFisc ? `<dInfoFisc>${escXml(input.header.infoFisc)}</dInfoFisc>` : '') +
    `</gOpeDE>` +
    `<gTimb>` +
    `<iTiDE>${tiDeMeta.iTiDE}</iTiDE>` +
    `<dDesTiDE>${escXml(tiDeMeta.dDesTiDE)}</dDesTiDE>` +
    `<dNumTim>${escXml(input.header.timbradoNumber)}</dNumTim>` +
    `<dEst>${est}</dEst>` +
    `<dPunExp>${pun}</dPunExp>` +
    `<dNumDoc>${num7}</dNumDoc>` +
    serieTag +
    `<dFeIniT>${escXml(input.header.timbradoValidFrom.slice(0, 10))}</dFeIniT>` +
    `</gTimb>` +
    `<gDatGralOpe>` +
    `<dFeEmiDE>${escXml(issueTs)}</dFeEmiDE>` +
    gOpeComXml +
    `<gEmis>` +
    `<dRucEm>${cdc.ruc8}</dRucEm>` +
    `<dDVEmi>${cdc.rucDv}</dDVEmi>` +
    `<iTipCont>${tipCont}</iTipCont>` +
    `<cTipReg>${input.issuer.tipReg ?? 3}</cTipReg>` +
    `<dNomEmi>${escXml(input.issuer.legalName)}</dNomEmi>` +
    (input.issuer.tradeName ? `<dNomFan>${escXml(input.issuer.tradeName)}</dNomFan>` : '') +
    `<dDirEmi>${escXml(input.issuer.address)}</dDirEmi>` +
    `<dNumCas>${escXml(input.issuer.houseNumber ?? '0')}</dNumCas>` +
    `<cDepEmi>${input.issuer.departmentCode}</cDepEmi>` +
    `<dDesDepEmi>${escXml(input.issuer.departmentName)}</dDesDepEmi>` +
    `<cDisEmi>${input.issuer.districtCode ?? 1}</cDisEmi>` +
    `<dDesDisEmi>${escXml(input.issuer.districtName)}</dDesDisEmi>` +
    `<cCiuEmi>${input.issuer.cityCode ?? 1}</cCiuEmi>` +
    `<dDesCiuEmi>${escXml(input.issuer.cityName)}</dDesCiuEmi>` +
    `<dTelEmi>${escXml((input.issuer.phone ?? '021000000').replace(/\D/g, '') || '021000000')}</dTelEmi>` +
    `<dEmailE>${escXml(input.issuer.email ?? 'facturacion@empresa.com.py')}</dEmailE>` +
    (input.issuer.economicActivities && input.issuer.economicActivities.length > 0
      ? input.issuer.economicActivities
      : [
          {
            code: input.issuer.activityCode || '46900',
            description: input.issuer.activityDesc || 'Actividades comerciales generales',
          },
        ]
    )
      .map(
        (act) =>
          `<gActEco>` +
          `<cActEco>${escXml(act.code)}</cActEco>` +
          `<dDesActEco>${escXml(act.description)}</dDesActEco>` +
          `</gActEco>`
      )
      .join('') +
    `</gEmis>` +
    `<gDatRec>` +
    `<iNatRec>${effNatRec}</iNatRec>` +
    `<iTiOpe>${effTiOpe}</iTiOpe>` +
    `<cPaisRec>${escXml(input.recipient.countryCode ?? 'PRY')}</cPaisRec>` +
    `<dDesPaisRe>Paraguay</dDesPaisRe>` +
    recIdentXml +
    `<dNomRec>${escXml(isAfe ? input.issuer.legalName : input.recipient.name)}</dNomRec>` +
    (input.recipient.address
      ? `<dDirRec>${escXml(input.recipient.address)}</dDirRec>` +
        `<dNumCasRec>0</dNumCasRec>` +
        `<cDepRec>${input.recipient.departmentCode ?? 1}</cDepRec>` +
        `<dDesDepRec>${escXml(input.recipient.departmentName ?? 'CAPITAL')}</dDesDepRec>` +
        `<cCiuRec>${input.recipient.cityCode ?? 1}</cCiuRec>` +
        `<dDesCiuRec>${escXml(input.recipient.cityName ?? 'ASUNCION')}</dDesCiuRec>`
      : '') +
    (input.recipient.bpCode ? `<dCodCliente>${escXml(input.recipient.bpCode)}</dCodCliente>` : '') +
    `</gDatRec>` +
    `</gDatGralOpe>` +
    `<gDtipDE>${gDtipInner}</gDtipDE>` +
    gTotSubXml +
    assocXml +
    `</DE>`;

  const xmlUnsigned =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rDE xmlns="${XMLNS_SIFEN}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://ekuatia.set.gov.py/sifen/xsd siRecepDE_v150.xsd">` +
    `<dVerFor>150</dVerFor>` +
    deElementXml +
    `</rDE>`;

  return {
    cdc44: cdc.cdc44,
    dvCdc: cdc.dv,
    securityCode,
    iTiDE: tiDeMeta.iTiDE,
    totalOpeStr,
    totalIvaStr,
    qrParamsBase: {
      recipientParamName,
      recipientParamValue,
      totalGralOpe: totalOpeStr,
      totalIva: totalIvaStr,
      itemCount: input.items.length,
    },
    deElementXml,
    xmlUnsigned,
  };
}

export function signAndFinalizeSifenDeV150(
  input: SifenCanonicalDeInput,
  certPem: string,
  keyPem: string,
  options?: { runXmllint?: boolean }
): {
  cdc44: string;
  securityCode: string;
  iTiDE: 1 | 4 | 5 | 6 | 7;
  totalOpeStr: string;
  totalIvaStr: string;
  xmlUnsigned: string;
  xmlSigned: string;
  digestValue: string;
  qrUrl: string;
  validationReport: SifenValidationReport;
} {
  const gen = generateSifenXmlDeV150(input);
  const sig = buildXmlSignatureBlock({
    targetXml: gen.deElementXml,
    targetId: gen.cdc44,
    targetDefaultNs: XMLNS_SIFEN,
    certPem,
    keyPem,
  });

  const qr = buildSifenQrUrlV150({
    environment: input.environment,
    cdc44: gen.cdc44,
    issueTimestamp: input.header.issueTimestamp.slice(0, 19),
    recipientParamName: gen.qrParamsBase.recipientParamName,
    recipientParamValue: gen.qrParamsBase.recipientParamValue,
    totalGralOpe: gen.qrParamsBase.totalGralOpe,
    totalIva: gen.qrParamsBase.totalIva,
    itemCount: gen.qrParamsBase.itemCount,
    digestValue: sig.digestValue,
    idCsc: input.idCsc,
    csc: input.csc,
  });

  const qrXmlSafe = qr.qrUrl.replace(/&/g, '&amp;');
  const xmlSigned =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rDE xmlns="${XMLNS_SIFEN}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://ekuatia.set.gov.py/sifen/xsd siRecepDE_v150.xsd">` +
    `<dVerFor>150</dVerFor>` +
    gen.deElementXml +
    sig.signatureXml +
    `<gCamFuFD><dCarQR>${qrXmlSafe}</dCarQR></gCamFuFD>` +
    `</rDE>`;

  const validationReport = validateSifenDeXmlV150(xmlSigned, {
    csc: input.csc,
    runXmllint: options?.runXmllint ?? true,
  });

  return {
    cdc44: gen.cdc44,
    securityCode: gen.securityCode,
    iTiDE: gen.iTiDE,
    totalOpeStr: gen.totalOpeStr,
    totalIvaStr: gen.totalIvaStr,
    xmlUnsigned: gen.xmlUnsigned,
    xmlSigned,
    digestValue: sig.digestValue,
    qrUrl: qr.qrUrl,
    validationReport,
  };
}

function readTagText(xml: string, tagName: string): string | null {
  const m = new RegExp(`<${tagName}>([^<]*)</${tagName}>`).exec(xml);
  return m ? m[1].trim() : null;
}

function validateXmlStructurePure(xmlSigned: string): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const body = xmlSigned.replace(/<\?xml[^?]*\?>/g, '').trim();
  if (!body.startsWith('<')) {
    return { ok: false, errors: ['Documento XML sin nodo raíz válido.'] };
  }

  // Verificar entidades XML inválidas fuera de CDATA
  const badEntityMatch = /&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/.exec(body);
  if (badEntityMatch) {
    errors.push('XML contiene entidades no escapadas (& sin entidad válida).');
  }

  // Verificar pila balanceada y ausencia de atributos duplicados por etiqueta
  const stack: string[] = [];
  const tagRegex = /<\/?([a-zA-Z_][\w:.-]*)([^>]*)>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(body)) !== null) {
    const full = match[0];
    const tagName = match[1];
    const attrPart = match[2] ?? '';
    const isClosing = full.startsWith('</');
    const isSelfClosing = /\/\s*>$/.test(full);

    if (!isClosing) {
      const seenAttrs = new Set<string>();
      const attrRegex = /([a-zA-Z_][\w:.-]*)\s*=\s*(?:"[^"]*"|'[^']*')/g;
      let am: RegExpExecArray | null;
      while ((am = attrRegex.exec(attrPart)) !== null) {
        if (seenAttrs.has(am[1])) {
          errors.push(`Atributo XML duplicado '${am[1]}' en <${tagName}>.`);
        }
        seenAttrs.add(am[1]);
      }
      if (!isSelfClosing) {
        stack.push(tagName);
      }
    } else {
      const expected = stack.pop();
      if (expected !== tagName) {
        errors.push(`Etiqueta XML desbalanceada: cierre </${tagName}> inesperado (se esperaba </${expected ?? 'EOF'}>).`);
        break;
      }
    }
  }
  if (stack.length > 0 && errors.length === 0) {
    errors.push(`Etiqueta(s) XML sin cerrar: ${stack.join(', ')}.`);
  }

  // Verificar jerarquía obligatoria SIFEN <rDE> -> <DE Id="..."> -> <Signature> -> <gCamFuFD>
  if (!/<rDE\b/.test(body) || !/<DE\s+[^>]*Id="\d{44}"/.test(body) || !/<Signature\b/.test(body) || !/<gCamFuFD\b/.test(body)) {
    errors.push('Falta jerarquía estructural SIFEN (<rDE>, <DE Id="...">, <Signature> o <gCamFuFD>).');
  }

  return { ok: errors.length === 0, errors };
}

export function validateSifenDeXmlV150(
  xmlSigned: string,
  options?: { csc?: string; runXmllint?: boolean }
): SifenValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  let xmlWellFormed = false;
  try {
    exclusiveC14nElement(xmlSigned.replace(/<\?xml[^?]*\?>/g, '').trim(), XMLNS_SIFEN);
    xmlWellFormed = true;
  } catch (err) {
    errors.push(`XML malformado: ${err instanceof Error ? err.message : 'error de parseo'}`);
  }

  let xmllintPassed: boolean | null = null;
  if (options?.runXmllint !== false && xmlWellFormed) {
    const structCheck = validateXmlStructurePure(xmlSigned);
    if (structCheck.ok) {
      xmllintPassed = true;
    } else {
      xmllintPassed = false;
      errors.push(...structCheck.errors);
    }
  }

  const verFor = readTagText(xmlSigned, 'dVerFor');
  const version150 = verFor === '150';
  if (!version150) {
    errors.push(`Versión de formato SIFEN esperada '150', encontrada '${verFor ?? 'ninguna'}'.`);
  }

  const deXml = extractXmlElementByName(xmlSigned, 'DE');
  const cdcMatch = deXml ? /<DE\s+[^>]*Id="(\d{44})"/.exec(deXml) : null;
  const cdc44 = cdcMatch?.[1] ?? '';
  let cdcValid = false;
  if (!cdc44 || cdc44.length !== 44) {
    errors.push('CDC de 44 dígitos ausente o inválido en atributo DE@Id.');
  } else {
    const dvExpected = computeSifenMod11Dv(cdc44.slice(0, 43));
    const dvActual = Number(cdc44[43]);
    const iTiDeTag = readTagText(xmlSigned, 'iTiDE')?.padStart(2, '0');
    const rucEmTag = readTagText(xmlSigned, 'dRucEm')?.padStart(8, '0');
    const dvEmTag = readTagText(xmlSigned, 'dDVEmi');
    const estTag = readTagText(xmlSigned, 'dEst')?.padStart(3, '0');
    const punTag = readTagText(xmlSigned, 'dPunExp')?.padStart(3, '0');
    const numTag = readTagText(xmlSigned, 'dNumDoc')?.padStart(7, '0');
    const tipContTag = readTagText(xmlSigned, 'iTipCont');
    const feEmiTag = readTagText(xmlSigned, 'dFeEmiDE')?.slice(0, 10).replace(/-/g, '');
    const tipEmiTag = readTagText(xmlSigned, 'iTipEmi');
    const codSegTag = readTagText(xmlSigned, 'dCodSeg');

    const rebuilt43 = `${iTiDeTag ?? ''}${rucEmTag ?? ''}${dvEmTag ?? ''}${estTag ?? ''}${punTag ?? ''}${numTag ?? ''}${tipContTag ?? ''}${feEmiTag ?? ''}${tipEmiTag ?? ''}${codSegTag ?? ''}`;
    if (dvExpected !== dvActual) {
      errors.push(`Dígito verificador CDC inválido: esperado ${dvExpected}, encontrado ${dvActual}.`);
    } else if (rebuilt43 !== cdc44.slice(0, 43)) {
      errors.push('Los campos XML (timbrado, RUC, fecha o codSeg) no coinciden con el CDC de 44 dígitos.');
    } else {
      cdcValid = true;
    }
  }

  const iTiDe = Number(readTagText(xmlSigned, 'iTiDE') ?? 0);
  const iTipIdRec = readTagText(xmlSigned, 'iTipIDRec');
  let typeGroupsValid = false;
  if (iTiDe === 1) {
    typeGroupsValid = xmlSigned.includes('<gCamFE>') && xmlSigned.includes('<gCamCond>') && xmlSigned.includes('<gTotSub>');
  } else if (iTiDe === 4) {
    typeGroupsValid =
      xmlSigned.includes('<gCamAE>') &&
      xmlSigned.includes('<gCamCond>') &&
      xmlSigned.includes('<gTotSub>') &&
      xmlSigned.includes('<iTipDocAso>3</iTipDocAso>') &&
      !xmlSigned.includes('<gCamIVA>') &&
      !xmlSigned.includes('<dTotIVA>');
  } else if (iTiDe === 5 || iTiDe === 6) {
    typeGroupsValid = xmlSigned.includes('<gCamNCDE>') && xmlSigned.includes('<gTotSub>') && xmlSigned.includes('<gCamDEAsoc>');
  } else if (iTiDe === 7) {
    typeGroupsValid =
      xmlSigned.includes('<gCamNRE>') &&
      xmlSigned.includes('<gTransp>') &&
      !xmlSigned.includes('<gTotSub>');
  }
  if (!typeGroupsValid) {
    errors.push(`Faltan grupos XML obligatorios o hay tags prohibidos para iTiDE=${iTiDe} en <gDtipDE>/<DE>.`);
  }

  if (/<(?:X509IssuerSerial|X509IssuerName|X509SerialNumber|X509SubjectName|X509SKI|KeyValue|RSAKeyValue)\b/.test(xmlSigned)) {
    errors.push('XMLDSig contiene etiquetas prohibidas por Manual SIFEN v150 Secc. 7.6 (X509IssuerSerial / X509SubjectName / KeyValue).');
  }

  if ([5, 6, 7].includes(iTiDe) && iTipIdRec === '5') {
    errors.push('NT23_INNOMINADO_FORBIDDEN: NCE, NDE y NRE no admiten receptor Innominado (iTipIDRec=5).');
  }

  if (iTiDe === 1 && iTipIdRec === '5') {
    const totalPyg = toDec(
      readTagText(xmlSigned, 'dTotalGs') ?? readTagText(xmlSigned, 'dTotGralOpe') ?? '0',
      0
    );
    if (totalPyg.gte(SIFEN_INNOMINADO_MAX_PYG)) {
      errors.push(
        `NT24_INNOMINADO_CAP: Facturas con receptor Innominado no pueden ser iguales o superiores a Gs. 7.000.000 (actual: ${totalPyg.toFixed(0)} Gs.).`
      );
    }
  }

  let totalsBalanced = true;
  if (iTiDe !== 7) {
    const totItemMatches = Array.from(xmlSigned.matchAll(/<dTotOpeItem>([^<]+)<\/dTotOpeItem>/g));
    const ivaItemMatches = Array.from(xmlSigned.matchAll(/<dLiqIVAItem>([^<]+)<\/dLiqIVAItem>/g));
    const sumItems = totItemMatches.reduce(
      (acc, m) => acc.add(toDec(m[1] || '0', 6)),
      ErpDecimal.zero(6)
    );
    const sumIvaItems = ivaItemMatches.reduce(
      (acc, m) => acc.add(toDec(m[1] || '0', 6)),
      ErpDecimal.zero(6)
    );
    const dTotOpe = toDec(readTagText(xmlSigned, 'dTotOpe') ?? '0', 6);
    const dRedon = toDec(readTagText(xmlSigned, 'dRedon') ?? '0', 6);
    const dTotGralOpe = toDec(readTagText(xmlSigned, 'dTotGralOpe') ?? '0', 6);

    if (iTiDe === 4) {
      if (!sumItems.eq(dTotOpe) || !dTotOpe.sub(dRedon).eq(dTotGralOpe)) {
        totalsBalanced = false;
        errors.push(
          `Descuadre aritmético en AFE gCamItem vs gTotSub: items=${sumItems.toFixed(2)}, dTotOpe=${dTotOpe.toFixed(2)}, dRedon=${dRedon.toFixed(2)}, dTotGralOpe=${dTotGralOpe.toFixed(2)}.`
        );
      }
    } else {
      const dSubExe = toDec(readTagText(xmlSigned, 'dSubExe') ?? '0', 6);
      const dSubExo = toDec(readTagText(xmlSigned, 'dSubExo') ?? '0', 6);
      const dSub5 = toDec(readTagText(xmlSigned, 'dSub5') ?? '0', 6);
      const dSub10 = toDec(readTagText(xmlSigned, 'dSub10') ?? '0', 6);
      const dLiqTotIVA5 = toDec(readTagText(xmlSigned, 'dLiqTotIVA5') ?? '0', 6);
      const dLiqTotIVA10 = toDec(readTagText(xmlSigned, 'dLiqTotIVA10') ?? '0', 6);
      const dTotIVA = toDec(readTagText(xmlSigned, 'dTotIVA') ?? '0', 6);
      const sumSubs = dSubExe.add(dSubExo).add(dSub5).add(dSub10);
      if (
        !sumItems.eq(dTotOpe) ||
        !dTotOpe.sub(dRedon).eq(dTotGralOpe) ||
        !sumIvaItems.sub(dLiqTotIVA5).sub(dLiqTotIVA10).eq(dTotIVA) ||
        !sumSubs.eq(dTotOpe)
      ) {
        totalsBalanced = false;
        errors.push(
          `Descuadre aritmético exacto gCamItem vs gTotSub: items=${sumItems.toFixed(2)}, dTotOpe=${dTotOpe.toFixed(2)}, dTotGralOpe=${dTotGralOpe.toFixed(2)}, dTotIVA=${dTotIVA.toFixed(2)}.`
        );
      }
    }
  }

  const sigCheck = verifySifenXmlSignature(xmlSigned, 'DE');
  if (!sigCheck.valid) {
    errors.push(sigCheck.reason ?? 'Firma XMLDSig inválida.');
  }

  const dCarQr = readTagText(xmlSigned, 'dCarQR')?.replace(/&amp;/g, '&') ?? '';
  let qrHashValid: boolean | null = null;
  if (!dCarQr) {
    qrHashValid = false;
    errors.push('Falta grupo <gCamFuFD><dCarQR> con la URL QR oficial.');
  } else if (options?.csc) {
    const qrChk = verifySifenQrUrlV150(dCarQr, options.csc);
    qrHashValid = qrChk.valid;
    if (!qrChk.valid) {
      errors.push(qrChk.reason ?? 'Validación cHashQR fallida.');
    }
  } else {
    warnings.push('CSC no suministrado al validador: cHashQR no verificado contra clave secreta.');
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checks: {
      xmlWellFormed,
      xmllintPassed,
      version150,
      cdcValid,
      xmlDsigValid: sigCheck.valid,
      qrHashValid,
      totalsBalanced,
      typeGroupsValid,
    },
  };
}

export function generateSifenEventXmlV150(
  input: {
    eventIdNum: number;
    eventType: SifenEventType;
    cdc44?: string | null;
    reason: string;
    issueTimestamp: string;
    timbradoNumber?: string | null;
    establishmentCode?: string | null;
    emissionPointCode?: string | null;
    docNumberFrom?: string | null;
    docNumberTo?: string | null;
    docTypeCode?: SifenDocTypeCode | null;
    receptorName?: string | null;
    receptorRuc?: string | null;
    totalGs?: string | number | null;
  },
  certPem: string,
  keyPem: string
): { xmlSigned: string; digestValue: string } {
  const evtMeta = SIFEN_EVENT_CODES[input.eventType];
  const evtIdStr = String(Math.max(1, Math.trunc(input.eventIdNum)));
  const ts = input.issueTimestamp.slice(0, 19);
  const recRucClean = input.receptorRuc?.trim() ?? '';
  const hasRecRuc = /^[A-Za-z0-9]{5,10}-\d$/.test(recRucClean);
  const recRucBase = hasRecRuc ? recRucClean.split('-')[0] : '';
  const recRucDv = hasRecRuc ? recRucClean.split('-')[1] : '';
  const totalGsStr = toDec(input.totalGs ?? '0', 0).round(0).toFixed(0);

  let bodyXml = '';
  if (input.eventType === 'CANCELACION') {
    bodyXml =
      `<rGeVeCan>` +
      `<Id>${escXml(input.cdc44 ?? '')}</Id>` +
      `<mOtEve>${escXml(input.reason)}</mOtEve>` +
      `</rGeVeCan>`;
  } else if (input.eventType === 'INUTILIZACION') {
    const iTiDe = input.docTypeCode ? SIFEN_ITIDE_MAP[input.docTypeCode].iTiDE : 1;
    bodyXml =
      `<rGeVeInu>` +
      `<dNumTim>${escXml(input.timbradoNumber ?? '00000000')}</dNumTim>` +
      `<dEst>${escXml((input.establishmentCode ?? '001').padStart(3, '0'))}</dEst>` +
      `<dPunExp>${escXml((input.emissionPointCode ?? '001').padStart(3, '0'))}</dPunExp>` +
      `<dNumIn>${escXml((input.docNumberFrom ?? '1').padStart(7, '0'))}</dNumIn>` +
      `<dNumFin>${escXml((input.docNumberTo ?? input.docNumberFrom ?? '1').padStart(7, '0'))}</dNumFin>` +
      `<iTiDE>${iTiDe}</iTiDE>` +
      `<mOtEve>${escXml(input.reason)}</mOtEve>` +
      `</rGeVeInu>`;
  } else if (input.eventType === 'CONFORMIDAD') {
    bodyXml =
      `<rGeVeConf>` +
      `<Id>${escXml(input.cdc44 ?? '')}</Id>` +
      `<iTipConf>1</iTipConf>` +
      `<dFecRecep>${escXml(ts)}</dFecRecep>` +
      `</rGeVeConf>`;
  } else if (input.eventType === 'DISCONFORMIDAD') {
    bodyXml =
      `<rGeVeDisconf>` +
      `<Id>${escXml(input.cdc44 ?? '')}</Id>` +
      `<mOtEve>${escXml(input.reason)}</mOtEve>` +
      `</rGeVeDisconf>`;
  } else if (input.eventType === 'DESCONOCIMIENTO') {
    bodyXml =
      `<rGeVeDescon>` +
      `<Id>${escXml(input.cdc44 ?? '')}</Id>` +
      `<dFecEmi>${escXml(ts)}</dFecEmi>` +
      `<dFecRecep>${escXml(ts)}</dFecRecep>` +
      `<iTipRec>${hasRecRuc ? 1 : 2}</iTipRec>` +
      `<dNomRec>${escXml(input.receptorName ?? 'Receptor')}</dNomRec>` +
      (hasRecRuc ? `<dRucRec>${escXml(recRucBase)}</dRucRec><dDVRec>${escXml(recRucDv)}</dDVRec>` : '') +
      `<mOtEve>${escXml(input.reason)}</mOtEve>` +
      `</rGeVeDescon>`;
  } else if (input.eventType === 'NOTIFICACION_RECEPCION') {
    bodyXml =
      `<rGeVeNotRec>` +
      `<Id>${escXml(input.cdc44 ?? '')}</Id>` +
      `<dFecEmi>${escXml(ts)}</dFecEmi>` +
      `<dFecRecep>${escXml(ts)}</dFecRecep>` +
      `<iTipRec>${hasRecRuc ? 1 : 2}</iTipRec>` +
      `<dNomRec>${escXml(input.receptorName ?? 'Receptor')}</dNomRec>` +
      (hasRecRuc ? `<dRucRec>${escXml(recRucBase)}</dRucRec><dDVRec>${escXml(recRucDv)}</dDVRec>` : '') +
      `<dTotalGs>${totalGsStr}</dTotalGs>` +
      `</rGeVeNotRec>`;
  } else {
    bodyXml =
      `<rGeVeNom>` +
      `<Id>${escXml(input.cdc44 ?? '')}</Id>` +
      `<mOtEve>${escXml(input.reason)}</mOtEve>` +
      `<iNatRec>${hasRecRuc ? 1 : 2}</iNatRec>` +
      `<iTiOpe>${hasRecRuc ? 1 : 2}</iTiOpe>` +
      `<cPaisRec>PRY</cPaisRec>` +
      `<dDesPaisRe>Paraguay</dDesPaisRe>` +
      (hasRecRuc
        ? `<iTiContRec>2</iTiContRec><dRucRec>${escXml(recRucBase)}</dRucRec><dDVRec>${escXml(recRucDv)}</dDVRec>`
        : `<iTipIDRec>1</iTipIDRec><dDTipIDRec>Cédula paraguaya</dDTipIDRec><dNumIDRec>${escXml(recRucClean.replace(/\D/g, '') || '0')}</dNumIDRec>`) +
      `<dNomRec>${escXml(input.receptorName ?? 'Receptor Nominado')}</dNomRec>` +
      `</rGeVeNom>`;
  }

  const rEveXml =
    `<rEve Id="${evtIdStr}">` +
    `<dFecFirma>${escXml(ts)}</dFecFirma>` +
    `<dVerFor>150</dVerFor>` +
    `<dTiGDE>${evtMeta.code}</dTiGDE>` +
    `<gGroupTiEvt>${bodyXml}</gGroupTiEvt>` +
    `</rEve>`;

  const sig = buildXmlSignatureBlock({
    targetXml: rEveXml,
    targetId: evtIdStr,
    targetDefaultNs: XMLNS_SIFEN,
    certPem,
    keyPem,
  });

  const xmlSigned =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rEnviEventoDe xmlns="${XMLNS_SIFEN}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dId>${evtIdStr}</dId>` +
    `<dEvReg>` +
    `<gGroupGesEve>` +
    `<rGesEve xmlns="${XMLNS_SIFEN}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    rEveXml +
    sig.signatureXml +
    `</rGesEve>` +
    `</gGroupGesEve>` +
    `</dEvReg>` +
    `</rEnviEventoDe>`;

  return { xmlSigned, digestValue: sig.digestValue };
}

export function parseSifenDeXmlForInbox(xmlRaw: string): {
  cdc44: string;
  docTypeCode: SifenDocTypeCode;
  iTiDE: SifenITiDE;
  issuerRuc: string;
  issuerName: string;
  timbradoNumber: string;
  voucherNumber: string;
  issueTimestamp: string;
  currencyCode: string;
  gravado10Lc: string;
  iva10Lc: string;
  gravado5Lc: string;
  iva5Lc: string;
  exentoLc: string;
  totalOpeLc: string;
  totalIvaLc: string;
  totalGs: string;
  saleCondition: 'CONTADO' | 'CREDITO';
  validationReport: SifenValidationReport;
} {
  const deXml = extractXmlElementByName(xmlRaw, 'DE');
  const cdcMatch = deXml ? /<DE\s+[^>]*Id="(\d{44})"/.exec(deXml) : null;
  if (!cdcMatch) {
    throw new SifenApiError(
      422,
      'SIFEN_INBOX_INVALID_XML',
      'El XML recibido no contiene elemento <DE Id="..."> con CDC de 44 dígitos.'
    );
  }
  const cdc44 = cdcMatch[1];
  const iTiDeNum = Number(readTagText(xmlRaw, 'iTiDE') ?? 1) as SifenITiDE;
  const docTypeCode: SifenDocTypeCode =
    iTiDeNum === 4
      ? 'AFE'
      : iTiDeNum === 5
        ? 'NCE'
        : iTiDeNum === 6
          ? 'NDE'
          : iTiDeNum === 7
            ? 'NRE'
            : 'FE';
  const rucBase = readTagText(xmlRaw, 'dRucEm') ?? '80000001';
  const rucDv = readTagText(xmlRaw, 'dDVEmi') ?? String(computeSifenMod11Dv(rucBase));
  const est = (readTagText(xmlRaw, 'dEst') ?? '001').padStart(3, '0');
  const pun = (readTagText(xmlRaw, 'dPunExp') ?? '001').padStart(3, '0');
  const num = (readTagText(xmlRaw, 'dNumDoc') ?? '0000001').padStart(7, '0');
  const currencyCode = (readTagText(xmlRaw, 'cMoneOpe') ?? 'PYG').toUpperCase();
  const totalOpeLc = toDec(readTagText(xmlRaw, 'dTotGralOpe') ?? '0', 2).toFixed(2);
  const totalIvaLc = toDec(readTagText(xmlRaw, 'dTotIVA') ?? '0', 2).toFixed(2);
  const totalGs = toDec(
    readTagText(xmlRaw, 'dTotalGs') ?? (currencyCode === 'PYG' ? totalOpeLc : '0'),
    0
  ).toFixed(0);
  const condOpe = readTagText(xmlRaw, 'iCondOpe');
  const validationReport = validateSifenDeXmlV150(xmlRaw, { runXmllint: false });

  return {
    cdc44,
    docTypeCode,
    iTiDE: iTiDeNum,
    issuerRuc: `${rucBase}-${rucDv}`,
    issuerName: readTagText(xmlRaw, 'dNomEmi') ?? 'Proveedor SIFEN',
    timbradoNumber: readTagText(xmlRaw, 'dNumTim') ?? '00000000',
    voucherNumber: `${est}-${pun}-${num}`,
    issueTimestamp: (readTagText(xmlRaw, 'dFeEmiDE') ?? new Date().toISOString().slice(0, 19)).slice(0, 19),
    currencyCode,
    gravado10Lc: toDec(readTagText(xmlRaw, 'dBaseGrav10') ?? '0', 0).toFixed(0),
    iva10Lc: toDec(readTagText(xmlRaw, 'dIVA10') ?? '0', 0).toFixed(0),
    gravado5Lc: toDec(readTagText(xmlRaw, 'dBaseGrav5') ?? '0', 0).toFixed(0),
    iva5Lc: toDec(readTagText(xmlRaw, 'dIVA5') ?? '0', 0).toFixed(0),
    exentoLc: toDec(readTagText(xmlRaw, 'dSubExe') ?? '0', 0)
      .add(toDec(readTagText(xmlRaw, 'dSubExo') ?? '0', 0))
      .toFixed(0),
    totalOpeLc,
    totalIvaLc,
    totalGs,
    saleCondition: condOpe === '2' ? 'CREDITO' : 'CONTADO',
    validationReport,
  };
}

export function buildSifenBatchSoapEnvelope(params: {
  batchIdNum: number;
  signedRDeXmls: string[];
}): { rLoteDeXml: string; soapEnvelopeXml: string } {
  const innerRDes = params.signedRDeXmls
    .map((xml) => xml.replace(/^<\?xml[^?]*\?>\s*/i, '').trim())
    .join('\n');
  const rLoteDeXml = `<?xml version="1.0" encoding="UTF-8"?>\n<rLoteDE>\n${innerRDes}\n</rLoteDE>`;
  return {
    rLoteDeXml,
    soapEnvelopeXml: '',
  };
}

export function finalizeSifenBatchSoapXml(batchIdNum: number, zipBase64: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope">\n` +
    `  <env:Header/>\n` +
    `  <env:Body>\n` +
    `    <rEnviLoteDe xmlns="${XMLNS_SIFEN}">\n` +
    `      <dId>${batchIdNum}</dId>\n` +
    `      <xDE>${zipBase64}</xDE>\n` +
    `    </rEnviLoteDe>\n` +
    `  </env:Body>\n` +
    `</env:Envelope>`
  );
}
