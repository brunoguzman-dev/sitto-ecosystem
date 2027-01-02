import QRCode from 'qrcode';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import {
  SIFEN_ITIDE_MAP,
  type SifenDocTypeCode,
  type SifenEnvironment,
} from './sifen-shared';

export interface SifenKudePdfInput {
  docTypeCode: SifenDocTypeCode;
  environment: SifenEnvironment;
  timbradoNumber: string;
  timbradoValidFrom: string;
  voucherNumber: string;
  issueTimestamp: string;
  cdc44: string;
  qrUrl: string;
  digestValue: string;
  status: string;
  issuerName: string;
  issuerRuc: string;
  issuerAddress: string;
  issuerPhone?: string | null;
  issuerEmail?: string | null;
  issuerActivity?: string | null;
  recipientTaxId?: string | null;
  recipientName: string;
  recipientAddress?: string | null;
  currencyCode: string;
  saleCondition?: string | null;
  gravado10Lc: string;
  iva10Lc: string;
  gravado5Lc: string;
  iva5Lc: string;
  exentoLc: string;
  dRedonLc?: string;
  totalOpeLc: string;
  totalIvaLc: string;
  totalGs?: string | null;
  lines: Array<{
    itemCode: string;
    description: string;
    uomLabel: string;
    quantity: string;
    unitPrice: string;
    taxRatePct: number;
    lineTotal: string;
  }>;
  nreTransport?: {
    reasonLabel?: string;
    originAddress?: string;
    destAddress?: string;
    driverName?: string;
    driverDocNumber?: string;
    vehiclePlate?: string;
  } | null;
}

function sanitizePdfText(raw: string): string {
  // Normalizar caracteres fuera de WinAnsi/Latin-1 (ej. guaraní g̃ o comillas tipográficas) sin perder legibilidad
  const normalized = raw
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/·/g, '|')
    .normalize('NFKC')
    .replace(/[\u0300-\u036f]/g, '');
  let out = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if (code >= 32 && code <= 255) {
      const ch = normalized[i];
      if (ch === '\\' || ch === '(' || ch === ')') {
        out += `\\${ch}`;
      } else {
        out += ch;
      }
    } else if (code > 255) {
      const ascii = normalized[i].normalize('NFKD').replace(/[^\x20-\x7E]/g, '');
      out += ascii || '?';
    }
  }
  return out;
}

function pdfStr(raw: string): string {
  return `(${sanitizePdfText(raw)})`;
}

function fmtMoney(val: string | number, cur = 'PYG'): string {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return '0';
  if (cur.toUpperCase() === 'PYG') {
    return Math.round(n)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  return n.toFixed(2);
}

function tagVal(xml: string, tag: string): string | null {
  const m = new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml);
  return m ? m[1].trim() : null;
}

export function extractKudeInputFromXml(
  xmlSigned: string,
  meta: {
    docTypeCode: SifenDocTypeCode;
    environment: SifenEnvironment;
    timbradoNumber: string;
    voucherNumber: string;
    cdc44: string;
    qrUrl: string;
    digestValue: string;
    status: string;
    recipientTaxId: string | null;
    recipientName: string;
    currencyCode: string;
  }
): SifenKudePdfInput {
  const rucBase = tagVal(xmlSigned, 'dRucEm') ?? '80000001';
  const rucDv = tagVal(xmlSigned, 'dDVEmi') ?? '9';
  const issuerName = tagVal(xmlSigned, 'dNomEmi') ?? 'Sitto Emisor S.A.';
  const issuerAddress = tagVal(xmlSigned, 'dDirEmi') ?? 'Asunción, Paraguay';
  const issuerPhone = tagVal(xmlSigned, 'dTelEmi');
  const issuerEmail = tagVal(xmlSigned, 'dEmailE');
  const issuerActivity = tagVal(xmlSigned, 'dDesActEco');
  const timbradoValidFrom = tagVal(xmlSigned, 'dFeIniT') ?? '2026-01-01';
  const issueTimestamp = tagVal(xmlSigned, 'dFeEmiDE') ?? new Date().toISOString().slice(0, 19);
  const recipientAddress = tagVal(xmlSigned, 'dDirRec');
  const saleCondition = tagVal(xmlSigned, 'dDCondOpe') ?? (meta.docTypeCode === 'NRE' ? 'TRASLADO' : 'Contado');

  const gravado10Lc = tagVal(xmlSigned, 'dBaseGrav10') ?? '0';
  const iva10Lc = tagVal(xmlSigned, 'dIVA10') ?? '0';
  const gravado5Lc = tagVal(xmlSigned, 'dBaseGrav5') ?? '0';
  const iva5Lc = tagVal(xmlSigned, 'dIVA5') ?? '0';
  const exentoVal = ErpDecimal.from(tagVal(xmlSigned, 'dSubExe') ?? '0', 2)
    .add(ErpDecimal.from(tagVal(xmlSigned, 'dSubExo') ?? '0', 2));
  const exentoLc = exentoVal.toFixed(2).replace(/\.00$/, '');
  const totalOpeLc = tagVal(xmlSigned, 'dTotGralOpe') ?? '0';
  const totalIvaLc = tagVal(xmlSigned, 'dTotIVA') ?? '0';
  const dRedonLc = tagVal(xmlSigned, 'dRedon') ?? '0';
  const totalGs = tagVal(xmlSigned, 'dTotalGs');

  const itemBlocks = Array.from(xmlSigned.matchAll(/<gCamItem>([\s\S]*?)<\/gCamItem>/g));
  const lines = itemBlocks.map((m) => {
    const blk = m[1];
    return {
      itemCode: tagVal(blk, 'dCodInt') ?? 'ITEM',
      description: tagVal(blk, 'dDesProSer') ?? 'Producto / Servicio',
      uomLabel: tagVal(blk, 'dDesUniMed') ?? 'UNI',
      quantity: tagVal(blk, 'dCantProSer') ?? '1',
      unitPrice: tagVal(blk, 'dPUniProSer') ?? '0',
      taxRatePct: Number(tagVal(blk, 'dTasaIVA') ?? 0),
      lineTotal: tagVal(blk, 'dTotOpeItem') ?? '0',
    };
  });

  const nreTransport =
    meta.docTypeCode === 'NRE'
      ? {
          reasonLabel: tagVal(xmlSigned, 'dDesMotEmiNR') ?? 'Traslado de mercaderías',
          originAddress: tagVal(xmlSigned, 'dDirLocSal') ?? '',
          destAddress: tagVal(xmlSigned, 'dDirLocEnt') ?? '',
          driverName: tagVal(xmlSigned, 'dNomChof') ?? '',
          driverDocNumber: tagVal(xmlSigned, 'dNumIDChof') ?? '',
          vehiclePlate: tagVal(xmlSigned, 'dNroMatVeh') ?? '',
        }
      : null;

  return {
    ...meta,
    timbradoValidFrom,
    issueTimestamp,
    issuerName,
    issuerRuc: `${rucBase}-${rucDv}`,
    issuerAddress,
    issuerPhone,
    issuerEmail,
    issuerActivity,
    recipientAddress,
    saleCondition,
    gravado10Lc,
    iva10Lc,
    gravado5Lc,
    iva5Lc,
    exentoLc,
    dRedonLc,
    totalOpeLc,
    totalIvaLc,
    totalGs,
    lines,
    nreTransport,
  };
}

export function buildSifenKudePdf(input: SifenKudePdfInput): Buffer {
  const docMeta = SIFEN_ITIDE_MAP[input.docTypeCode];
  const allLines = input.lines;

  // Paginar líneas: si caben en 1 hoja con totales + KuDE (<= 14 líneas) es 1 sola página;
  // si hay más, pág. 1..N-1 llevan hasta 28/34 líneas y la última hasta 14 líneas para dejar sitio al pie KuDE.
  const pageSlices: Array<SifenKudePdfInput['lines']> = [];
  if (allLines.length <= 14) {
    pageSlices.push(allLines);
  } else {
    let cursor = 0;
    const firstCap = Math.min(28, Math.max(1, allLines.length - 1));
    pageSlices.push(allLines.slice(0, firstCap));
    cursor = firstCap;
    while (allLines.length - cursor > 14) {
      const nextCap = Math.min(34, Math.max(1, allLines.length - cursor - 1));
      pageSlices.push(allLines.slice(cursor, cursor + nextCap));
      cursor += nextCap;
    }
    pageSlices.push(allLines.slice(cursor));
  }

  const totalPages = pageSlices.length;
  const pageStreams: string[] = [];

  for (let pIdx = 0; pIdx < totalPages; pIdx += 1) {
    const ops: string[] = [];
    const isFirst = pIdx === 0;
    const isLast = pIdx === totalPages - 1;
    const pageNum = pIdx + 1;

    const text = (x: number, y: number, val: string, font: 'F1' | 'F2' = 'F1', size = 8.5) => {
      ops.push(`BT /${font} ${size} Tf ${x} ${y} Td ${pdfStr(val)} Tj ET`);
    };
    const rect = (x: number, y: number, w: number, h: number, stroke = true, fill = false) => {
      ops.push(`${x} ${y} ${w} ${h} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
    };
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      ops.push(`${x1} ${y1} m ${x2} ${y2} l S`);
    };

    // 1. Encabezado Emisor & Cuadro Timbrado (Estándar KuDE DNIT)
    ops.push('0.96 0.97 0.95 rg');
    rect(36, 704, 523, 102, false, true);
    ops.push('0 0 0 rg 0.35 0.45 0.08 RG 1 w');
    rect(36, 704, 523, 102, true, false);

    text(48, 788, `KuDE DE DOCUMENTO ELECTRONICO (SIFEN v150)  -  Pagina ${pageNum}/${totalPages}`, 'F2', 8);
    text(48, 772, input.issuerName.toUpperCase().slice(0, 44), 'F2', 12);
    text(48, 756, `RUC Emisor: ${input.issuerRuc}`, 'F2', 9);
    text(48, 742, input.issuerAddress.slice(0, 62), 'F1', 8);
    if (input.issuerActivity) {
      text(48, 729, `Actividad: ${input.issuerActivity.slice(0, 56)}`, 'F1', 7.8);
    }
    text(
      48,
      714,
      `Tel: ${input.issuerPhone ?? 'N/D'}  |  Email: ${input.issuerEmail ?? 'N/D'}`,
      'F1',
      7.8
    );

    ops.push('0.55 0.58 0.55 RG 0.8 w');
    rect(376, 712, 173, 86, true, false);
    text(385, 782, `TIMBRADO Nro: ${input.timbradoNumber}`, 'F2', 8.5);
    text(385, 769, `Inicio Vigencia: ${input.timbradoValidFrom}`, 'F1', 8);
    text(385, 751, docMeta.dDesTiDE.toUpperCase(), 'F2', 9.2);
    text(385, 734, `Nro: ${input.voucherNumber}`, 'F2', 11);
    text(
      385,
      719,
      `Ambiente: ${input.environment === 'PRODUCTION' ? 'PRODUCCION' : input.environment === 'TEST' ? 'TEST DNIT' : 'OFFLINE VALIDADO'}`,
      'F1',
      7.5
    );

    let tblTop = 694;
    if (isFirst) {
      // 2. Franja Receptor & Condición (página 1)
      ops.push('0.98 0.98 0.98 rg');
      rect(36, 628, 523, 66, false, true);
      ops.push('0 0 0 rg 0.78 0.78 0.78 RG 0.75 w');
      rect(36, 628, 523, 66, true, false);

      text(48, 678, `Fecha y Hora Emision: ${input.issueTimestamp}`, 'F2', 8.5);
      text(
        320,
        678,
        `Condicion: ${(input.saleCondition ?? 'Contado').toUpperCase()}  |  Moneda: ${input.currencyCode}`,
        'F2',
        8.5
      );
      text(48, 662, `RUC / Doc. Receptor: ${input.recipientTaxId ?? 'Innominado'}`, 'F2', 8.5);
      text(320, 662, `Estado SIFEN: ${input.status}`, 'F2', 8.5);
      text(48, 646, `Nombre o Razon Social: ${input.recipientName.slice(0, 68)}`, 'F1', 8.5);
      text(
        48,
        634,
        `Direccion Receptor: ${(input.recipientAddress ?? 'Paraguay').slice(0, 70)}`,
        'F1',
        8
      );
      tblTop = 614;
    }

    // 3. Tabla de Ítems de esta página
    ops.push('0.14 0.19 0.09 rg');
    rect(36, tblTop - 18, 523, 18, false, true);
    ops.push('1 1 1 rg');
    text(42, tblTop - 12, 'COD.', 'F2', 7.8);
    text(96, tblTop - 12, 'DESCRIPCION', 'F2', 7.8);
    text(308, tblTop - 12, 'UNID', 'F2', 7.8);
    text(346, tblTop - 12, 'CANT.', 'F2', 7.8);
    text(394, tblTop - 12, 'P. UNIT', 'F2', 7.8);
    text(456, tblTop - 12, 'IVA', 'F2', 7.8);
    text(496, tblTop - 12, 'TOTAL', 'F2', 7.8);
    ops.push('0 0 0 rg');

    let y = tblTop - 32;
    for (const item of pageSlices[pIdx]) {
      text(42, y, item.itemCode.slice(0, 10), 'F1', 7.8);
      text(96, y, item.description.slice(0, 38), 'F1', 7.8);
      text(308, y, item.uomLabel.slice(0, 6), 'F1', 7.8);
      text(346, y, Number(item.quantity).toFixed(2).replace(/\.00$/, ''), 'F1', 7.8);
      text(394, y, fmtMoney(item.unitPrice, input.currencyCode), 'F1', 7.8);
      text(456, y, `${item.taxRatePct}%`, 'F1', 7.8);
      text(496, y, fmtMoney(item.lineTotal, input.currencyCode), 'F2', 7.8);
      ops.push('0.88 0.88 0.88 RG 0.4 w');
      line(36, y - 5, 559, y - 5);
      ops.push('0 0 0 rg');
      y -= 17;
    }

    if (!isLast) {
      text(42, y - 6, `Continua en pagina ${pageNum + 1} de ${totalPages}...`, 'F1', 7.8);
      text(
        36,
        34,
        `Sitto ERP Paraguay | KuDE SIFEN v150 | Pagina ${pageNum}/${totalPages}`,
        'F1',
        7.5
      );
      pageStreams.push(ops.join('\n'));
      continue;
    }

    // 4. Totales IVA / Traslado NRE (última página)
    const totY = Math.min(y - 10, 338);
    ops.push('0.72 0.72 0.72 RG 0.8 w');
    rect(36, totY - 76, 523, 84, true, false);

    if (input.docTypeCode === 'NRE' && input.nreTransport) {
      text(48, totY - 8, 'DATOS DE TRASLADO Y TRANSPORTE (NOTA DE REMISION ELECTRONICA):', 'F2', 8.5);
      text(48, totY - 24, `Motivo: ${input.nreTransport.reasonLabel ?? 'Traslado'}`, 'F1', 8);
      text(48, totY - 38, `Origen: ${(input.nreTransport.originAddress ?? '').slice(0, 74)}`, 'F1', 8);
      text(48, totY - 52, `Destino: ${(input.nreTransport.destAddress ?? '').slice(0, 74)}`, 'F1', 8);
      text(
        48,
        totY - 66,
        `Chofer: ${input.nreTransport.driverName ?? '-'} (CI ${input.nreTransport.driverDocNumber ?? '-'})  |  Chapa: ${input.nreTransport.vehiclePlate ?? '-'}`,
        'F2',
        8
      );
    } else {
      text(48, totY - 8, 'LIQUIDACION DEL IVA Y SUBTOTALES (NORMATIVA DNIT):', 'F2', 8.5);
      text(
        48,
        totY - 24,
        `Gravada 10%: ${input.currencyCode} ${fmtMoney(input.gravado10Lc, input.currencyCode)}   |   IVA 10%: ${input.currencyCode} ${fmtMoney(input.iva10Lc, input.currencyCode)}`,
        'F1',
        8
      );
      text(
        48,
        totY - 39,
        `Gravada 5%:  ${input.currencyCode} ${fmtMoney(input.gravado5Lc, input.currencyCode)}   |   IVA 5%:  ${input.currencyCode} ${fmtMoney(input.iva5Lc, input.currencyCode)}`,
        'F1',
        8
      );
      text(
        48,
        totY - 54,
        `Exentas: ${input.currencyCode} ${fmtMoney(input.exentoLc, input.currencyCode)}${Number(input.dRedonLc ?? 0) > 0 ? `   |   Redondeo SEDECO: -${fmtMoney(input.dRedonLc ?? 0, input.currencyCode)}` : ''}`,
        'F1',
        8
      );
      text(
        48,
        totY - 68,
        `TOTAL LIQUIDACION IVA: ${input.currencyCode} ${fmtMoney(input.totalIvaLc, input.currencyCode)}`,
        'F2',
        8.5
      );

      text(392, totY - 22, `TOTAL OPERACION (${input.currencyCode}):`, 'F2', 8.5);
      text(
        392,
        totY - 42,
        `${input.currencyCode === 'PYG' ? 'Gs.' : input.currencyCode} ${fmtMoney(input.totalOpeLc, input.currencyCode)}`,
        'F2',
        13
      );
      if (input.currencyCode !== 'PYG' && input.totalGs && Number(input.totalGs) > 0) {
        text(392, totY - 58, `Equivalente PYG: Gs. ${fmtMoney(input.totalGs, 'PYG')}`, 'F1', 8);
      }
    }

    // 5. Bloque Oficial KuDE QR Escaneable + CDC de 44 dígitos
    const kudeTop = 205;
    ops.push('0.96 0.97 0.95 rg');
    rect(36, 56, 523, kudeTop - 56, false, true);
    ops.push('0 0 0 rg 0.35 0.45 0.08 RG 1 w');
    rect(36, 56, 523, kudeTop - 56, true, false);

    const qrBoxPt = 112;
    const qrX = 48;
    const qrTopY = kudeTop - 14;
    const hasQrUrl = Boolean(input.qrUrl && input.qrUrl.trim());

    ops.push('1 1 1 rg');
    rect(qrX - 4, qrTopY - qrBoxPt - 4, qrBoxPt + 8, qrBoxPt + 8, false, true);
    if (hasQrUrl) {
      try {
        const qrSymbol = QRCode.create(input.qrUrl, { errorCorrectionLevel: 'M' });
        const qrSize = qrSymbol.modules.size;
        const cell = qrBoxPt / qrSize;
        ops.push('0 0 0 rg');
        for (let r = 0; r < qrSize; r += 1) {
          for (let c = 0; c < qrSize; c += 1) {
            if (qrSymbol.modules.data[r * qrSize + c]) {
              rect(
                Number((qrX + c * cell).toFixed(2)),
                Number((qrTopY - (r + 1) * cell).toFixed(2)),
                Number(cell.toFixed(2)),
                Number(cell.toFixed(2)),
                false,
                true
              );
            }
          }
        }
      } catch {
        text(qrX + 8, qrTopY - 56, '[QR no disponible]', 'F1', 7);
      }
    } else {
      text(qrX + 8, qrTopY - 56, '[QR no disponible]', 'F1', 7);
    }

    const cdcGrouped = input.cdc44.replace(/(.{4})/g, '$1 ').trim();
    text(176, kudeTop - 20, 'Consulte la validez de este Documento Electronico en:', 'F2', 8.8);
    text(176, kudeTop - 32, 'https://ekuatia.set.gov.py/consultas', 'F1', 8.4);
    text(176, kudeTop - 48, 'CDC (44 digitos):', 'F2', 8.4);
    text(176, kudeTop - 60, cdcGrouped, 'F2', 9.0);
    text(176, kudeTop - 75, `DigestValue XMLDSig (SHA-256): ${input.digestValue.slice(0, 44)}`, 'F1', 7.1);
    const qrRaw = input.qrUrl || '';
    const qrChunkLen = 82;
    const qrMaxLines = 6;
    for (let li = 0; li < qrMaxLines; li += 1) {
      const slice = qrRaw.slice(li * qrChunkLen, (li + 1) * qrChunkLen);
      if (slice) {
        text(176, kudeTop - 89 - li * 8, slice, 'F1', 6.1);
      }
    }
    text(
      176,
      kudeTop - 140,
      input.environment === 'OFFLINE_VALIDATED'
        ? 'MODO OFFLINE_VALIDATED: XMLDSig + QR AA002 verificados localmente (sin transmision externa a DNIT).'
        : `AMBIENTE ${input.environment}: Documento emitido conforme a Manual Tecnico SIFEN v150.`,
      'F2',
      7.0
    );

    text(
      36,
      34,
      `Sitto ERP Paraguay | Representacion Grafica KuDE SIFEN v150 (FE/AFE/NCE/NDE/NRE) | Pagina ${pageNum}/${totalPages}`,
      'F1',
      7.5
    );

    pageStreams.push(ops.join('\n'));
  }

  // Objetos base: 1=Catalog, 2=Pages, 3=F1, 4=F2, luego pares (PageObj, ContentStreamObj)
  const pageObjNums: number[] = [];
  const pageAndStreamObjs: string[] = [];
  for (let i = 0; i < pageStreams.length; i += 1) {
    const pageObjId = 5 + i * 2;
    const streamObjId = 6 + i * 2;
    const streamContent = pageStreams[i];
    const streamLen = Buffer.byteLength(streamContent, 'latin1');
    pageObjNums.push(pageObjId);
    pageAndStreamObjs.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${streamObjId} 0 R >>\nendobj\n`
    );
    pageAndStreamObjs.push(
      `${streamObjId} 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamContent}\nendstream\nendobj\n`
    );
  }

  const kidsRef = pageObjNums.map((n) => `${n} 0 R`).join(' ');
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    `2 0 obj\n<< /Type /Pages /Kids [${kidsRef}] /Count ${pageObjNums.length} >>\nendobj\n`,
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    ...pageAndStreamObjs,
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

function padRight42(str: string, width = 42): string {
  return str.length >= width ? str.slice(0, width) : str + ' '.repeat(width - str.length);
}

function row42(left: string, right: string, width = 42): string {
  const space = Math.max(1, width - left.length - right.length);
  if (left.length + right.length + 1 > width) {
    return `${left.slice(0, Math.max(1, width - right.length - 1))} ${right}`;
  }
  return `${left}${' '.repeat(space)}${right}`;
}

function center42(text: string, width = 42): string {
  if (text.length >= width) return text.slice(0, width);
  const left = Math.floor((width - text.length) / 2);
  return ' '.repeat(left) + text;
}

function wrap42(text: string, width = 42): string[] {
  const lines: string[] = [];
  for (let i = 0; i < text.length; i += width) {
    lines.push(text.slice(i, i + width));
  }
  return lines.length > 0 ? lines : [''];
}

/**
 * Renderiza KuDE térmico de 80mm (42 columnas) para impresoras ESC/POS locales.
 * Incluye CDC agrupado en bloques de 4 dígitos, desglose de IVA y advertencia OFFLINE_VALIDATED.
 */
export function renderSifenKudeThermal80mmText(input: SifenKudePdfInput): string {
  const W = 42;
  const sep = '-'.repeat(W);
  const dsep = '='.repeat(W);
  const cur = (input.currencyCode || 'PYG').toUpperCase();
  const meta = SIFEN_ITIDE_MAP[input.docTypeCode];
  const cdcGrouped = input.cdc44.replace(/(.{4})/g, '$1 ').trim();

  const out: string[] = [];
  out.push(dsep);
  if (input.environment === 'OFFLINE_VALIDATED') {
    out.push(center42('MODO OFFLINE VALIDADO', W));
    out.push(center42('SIN TRANSMISION DNIT', W));
    out.push(sep);
  }
  out.push(center42(input.issuerName.slice(0, W), W));
  out.push(center42(`RUC: ${input.issuerRuc}`, W));
  out.push(center42(input.issuerAddress.slice(0, W), W));
  out.push(sep);
  out.push(center42(`KuDE - ${meta.dDesTiDE}`, W));
  out.push(row42('Timbrado:', input.timbradoNumber, W));
  out.push(row42('Vigencia desde:', input.timbradoValidFrom.slice(0, 10), W));
  out.push(row42('Comprobante:', input.voucherNumber, W));
  out.push(row42('Fecha:', input.issueTimestamp.slice(0, 19).replace('T', ' '), W));
  out.push(row42('Condicion:', input.saleCondition ?? 'CONTADO', W));
  out.push(sep);
  out.push(padRight42(`Cliente: ${input.recipientName}`, W));
  out.push(padRight42(`Doc/RUC: ${input.recipientTaxId ?? '0 (Innominado)'}`, W));
  out.push(sep);
  out.push(row42('CANT x DESCRIPCION', `TOTAL (${cur})`, W));
  out.push(sep);
  for (const line of input.lines) {
    const desc = `${line.quantity} x ${line.description}`;
    const total = fmtMoney(line.lineTotal, cur);
    out.push(row42(desc, total, W));
    out.push(padRight42(`  [${line.itemCode}] IVA ${line.taxRatePct}%`, W));
  }
  out.push(sep);
  out.push(row42('Subtotal Exento:', `${cur} ${fmtMoney(input.exentoLc, cur)}`, W));
  out.push(row42('Subtotal Grav. 5%:', `${cur} ${fmtMoney(input.gravado5Lc, cur)}`, W));
  out.push(row42('Subtotal Grav. 10%:', `${cur} ${fmtMoney(input.gravado10Lc, cur)}`, W));
  out.push(sep);
  out.push(row42('TOTAL OPERACION:', `${cur} ${fmtMoney(input.totalOpeLc, cur)}`, W));
  out.push(row42('Liq. IVA 5%:', `${cur} ${fmtMoney(input.iva5Lc, cur)}`, W));
  out.push(row42('Liq. IVA 10%:', `${cur} ${fmtMoney(input.iva10Lc, cur)}`, W));
  out.push(row42('TOTAL IVA:', `${cur} ${fmtMoney(input.totalIvaLc, cur)}`, W));
  out.push(dsep);
  out.push(center42('Consulte la validez de este DE en:', W));
  out.push(center42('https://ekuatia.set.gov.py/consultas', W));
  out.push('CDC:');
  for (const chunk of wrap42(cdcGrouped, W)) {
    out.push(chunk);
  }
  out.push(sep);
  if (input.qrUrl && input.qrUrl.trim()) {
    try {
      const qr = QRCode.create(input.qrUrl, { errorCorrectionLevel: 'L' });
      const n = qr.modules.size;
      if (n <= W - 2) {
        const pad = ' '.repeat(Math.floor((W - n) / 2));
        out.push(center42('[QR KuDE SIFEN]', W));
        for (let r = 0; r < n; r += 2) {
          let rowStr = '';
          for (let c = 0; c < n; c += 1) {
            const top = Boolean(qr.modules.data[r * n + c]);
            const bot = r + 1 < n ? Boolean(qr.modules.data[(r + 1) * n + c]) : false;
            rowStr += top ? (bot ? '\u2588' : '\u2580') : bot ? '\u2584' : ' ';
          }
          out.push(`${pad}${rowStr}`);
        }
        out.push(sep);
      } else {
        out.push(center42('[QR KuDE disponible en URL/PDF]', W));
        out.push(sep);
      }
    } catch {
      // Fallback silencioso a QR URL en texto plano
    }
  }
  out.push('QR URL:');
  for (const chunk of wrap42(input.qrUrl, W)) {
    out.push(chunk);
  }
  out.push(dsep);
  return out.join('\n');
}
