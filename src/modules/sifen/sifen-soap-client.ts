import crypto from 'node:crypto';
import https from 'node:https';
import type { SifenEnvironment } from './sifen-shared';

const XMLNS_SIFEN = 'http://ekuatia.set.gov.py/sifen/xsd';
const XMLNS_SOAP12 = 'http://www.w3.org/2003/05/soap-envelope';

export interface SifenWsEndpoints {
  base: string;
  recibeLote: string;
  consultaLote: string;
  consultaDe: string;
  consultaRuc: string;
  evento: string;
  recibeDe: string;
}

export function resolveSifenWsEndpoints(
  env: Extract<SifenEnvironment, 'TEST' | 'PRODUCTION'>
): SifenWsEndpoints {
  const base =
    env === 'PRODUCTION'
      ? 'https://sifen.set.gov.py'
      : 'https://sifen-test.set.gov.py';
  return {
    base,
    recibeLote: `${base}/de/ws/async/recibe-lote.wsdl`,
    consultaLote: `${base}/de/ws/consultas/consulta-lote.wsdl`,
    consultaDe: `${base}/de/ws/consultas/consulta.wsdl`,
    consultaRuc: `${base}/de/ws/consultas/consulta-ruc.wsdl`,
    evento: `${base}/de/ws/eventos/evento.wsdl`,
    recibeDe: `${base}/de/ws/sync/recibe.wsdl`,
  };
}

function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function stripXmlProlog(xml: string): string {
  return xml.replace(/^\s*<\?xml[^?]*\?>\s*/i, '').trim();
}

function wrapSoap12Envelope(bodyXml: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<env:Envelope xmlns:env="${XMLNS_SOAP12}">\n` +
    `  <env:Header/>\n` +
    `  <env:Body>\n` +
    `    ${bodyXml}\n` +
    `  </env:Body>\n` +
    `</env:Envelope>`
  );
}

/* -------------------------------------------------------------------------- */
/*  Constructores SOAP 1.2 DNIT SIFEN v150                                    */
/* -------------------------------------------------------------------------- */

export function buildSifenConsultaLoteSoapXml(
  dId: number,
  dProtConsLote: string
): string {
  return wrapSoap12Envelope(
    `<rEnviConsLoteDe xmlns="${XMLNS_SIFEN}">` +
      `<dId>${Math.max(1, Math.trunc(dId))}</dId>` +
      `<dProtConsLote>${escapeXmlText(dProtConsLote.trim())}</dProtConsLote>` +
      `</rEnviConsLoteDe>`
  );
}

export function buildSifenConsultaDeSoapXml(dId: number, cdc44: string): string {
  return wrapSoap12Envelope(
    `<rEnviConsDe xmlns="${XMLNS_SIFEN}">` +
      `<dId>${Math.max(1, Math.trunc(dId))}</dId>` +
      `<dCDC>${escapeXmlText(cdc44.trim())}</dCDC>` +
      `</rEnviConsDe>`
  );
}

export function buildSifenConsultaRucSoapXml(
  dId: number,
  rucSinDv: string
): string {
  return wrapSoap12Envelope(
    `<rEnviConsRUC xmlns="${XMLNS_SIFEN}">` +
      `<dId>${Math.max(1, Math.trunc(dId))}</dId>` +
      `<dRUCCons>${escapeXmlText(rucSinDv.trim())}</dRUCCons>` +
      `</rEnviConsRUC>`
  );
}

export function buildSifenEventoSoapXml(
  dId: number,
  signedEventXml: string
): string {
  const inner = stripXmlProlog(signedEventXml);
  if (/^<(?:[a-zA-Z0-9_-]+:)?rEnviEventoDe\b/i.test(inner)) {
    return wrapSoap12Envelope(inner);
  }
  return wrapSoap12Envelope(
    `<rEnviEventoDe xmlns="${XMLNS_SIFEN}">` +
      `<dId>${Math.max(1, Math.trunc(dId))}</dId>` +
      `<dEvReg>${inner}</dEvReg>` +
      `</rEnviEventoDe>`
  );
}

export function buildSifenSyncDeSoapXml(
  dId: number,
  signedRDeXml: string
): string {
  const inner = stripXmlProlog(signedRDeXml);
  return wrapSoap12Envelope(
    `<rEnviDe xmlns="${XMLNS_SIFEN}">` +
      `<dId>${Math.max(1, Math.trunc(dId))}</dId>` +
      `<xDE>${inner}</xDE>` +
      `</rEnviDe>`
  );
}

/* -------------------------------------------------------------------------- */
/*  Parsers de Respuestas SOAP DNIT v150 (tolerantes a namespaces XML)        */
/* -------------------------------------------------------------------------- */

function readXmlTag(xml: string, localTagName: string): string | null {
  const re = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${localTagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${localTagName}>`,
    'i'
  );
  const m = re.exec(xml);
  return m ? decodeXmlEntities(m[1].trim()) : null;
}

function readAllXmlBlocks(xml: string, localTagName: string): string[] {
  const re = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${localTagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${localTagName}>`,
    'gi'
  );
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    out.push(m[1]);
  }
  return out;
}

export function extractSoapFault(xml: string): {
  isFault: boolean;
  faultCode: string | null;
  faultReason: string | null;
} {
  const faultBlock = readXmlTag(xml, 'Fault');
  if (!faultBlock) {
    return { isFault: false, faultCode: null, faultReason: null };
  }
  const faultCode =
    readXmlTag(faultBlock, 'Value') ??
    readXmlTag(faultBlock, 'faultcode') ??
    null;
  const faultReason =
    readXmlTag(faultBlock, 'Text') ??
    readXmlTag(faultBlock, 'faultstring') ??
    null;
  return {
    isFault: true,
    faultCode,
    faultReason,
  };
}

export interface SifenBatchSendParsed {
  dFecProc: string | null;
  dCodRes: string;
  dMsgRes: string;
  dProtConsLote: string | null;
  dTpoProces: number | null;
  accepted: boolean;
  isSoapFault?: boolean;
}

export function parseSifenBatchSendResponseXml(xml: string): SifenBatchSendParsed {
  const fault = extractSoapFault(xml);
  if (fault.isFault) {
    return {
      dFecProc: null,
      dCodRes: fault.faultCode || 'SOAP_FAULT',
      dMsgRes: fault.faultReason || 'SOAP Fault recibido desde DNIT.',
      dProtConsLote: null,
      dTpoProces: null,
      accepted: false,
      isSoapFault: true,
    };
  }
  const dFecProc = readXmlTag(xml, 'dFecProc');
  const dCodRes = readXmlTag(xml, 'dCodRes') ?? '';
  const dMsgRes = readXmlTag(xml, 'dMsgRes') ?? '';
  const dProtConsLote = readXmlTag(xml, 'dProtConsLote') || null;
  const tpoRaw = readXmlTag(xml, 'dTpoProces');
  const dTpoProces = tpoRaw && /^\d+$/.test(tpoRaw) ? Number(tpoRaw) : null;
  const accepted = dCodRes === '0300' && Boolean(dProtConsLote);
  return { dFecProc, dCodRes, dMsgRes, dProtConsLote, dTpoProces, accepted, isSoapFault: false };
}

export interface SifenBatchQueryItemParsed {
  cdc44: string;
  statusText: string;
  approved: boolean;
  protocolNum: string | null;
  dnitCode: string;
  dnitMsg: string;
}

export interface SifenBatchQueryParsed {
  dFecProc: string | null;
  dCodResLot: string;
  dMsgResLot: string;
  isProcessing: boolean;
  isFinished: boolean;
  isSoapFault?: boolean;
  items: SifenBatchQueryItemParsed[];
}

export function parseSifenBatchQueryResponseXml(xml: string): SifenBatchQueryParsed {
  const fault = extractSoapFault(xml);
  if (fault.isFault) {
    return {
      dFecProc: null,
      dCodResLot: fault.faultCode || 'SOAP_FAULT',
      dMsgResLot: fault.faultReason || 'SOAP Fault consultando lote en DNIT.',
      isProcessing: false,
      isFinished: false,
      isSoapFault: true,
      items: [],
    };
  }
  const dFecProc = readXmlTag(xml, 'dFecProc');
  const dCodResLot = readXmlTag(xml, 'dCodResLot') ?? '';
  const dMsgResLot = readXmlTag(xml, 'dMsgResLot') ?? '';
  const isProcessing = dCodResLot === '0361';
  const isFinished = dCodResLot === '0362';

  const blocks = readAllXmlBlocks(xml, 'gResProcLote');
  const items: SifenBatchQueryItemParsed[] = [];
  for (const blk of blocks) {
    const cdc44 = (readXmlTag(blk, 'id') ?? readXmlTag(blk, 'dId') ?? '').trim();
    if (!cdc44) continue;
    const statusText = (readXmlTag(blk, 'dEstRes') ?? '').trim();
    const protocolNum = readXmlTag(blk, 'dProtAut') || null;
    const dnitCode = (readXmlTag(blk, 'dCodRes') ?? '').trim();
    const dnitMsg = (readXmlTag(blk, 'dMsgRes') ?? '').trim();
    const approved = /^aprobado/i.test(statusText);
    items.push({
      cdc44,
      statusText,
      approved,
      protocolNum,
      dnitCode,
      dnitMsg,
    });
  }

  return {
    dFecProc,
    dCodResLot,
    dMsgResLot,
    isProcessing,
    isFinished,
    items,
  };
}

export interface SifenConsultaDeParsed {
  dFecProc: string | null;
  dCodRes: string;
  dMsgRes: string;
  found: boolean;
  protocolNum: string | null;
  rawContentDe: string | null;
}

export function parseSifenConsultaDeResponseXml(xml: string): SifenConsultaDeParsed {
  const fault = extractSoapFault(xml);
  if (fault.isFault) {
    return {
      dFecProc: null,
      dCodRes: fault.faultCode || 'SOAP_FAULT',
      dMsgRes: fault.faultReason || 'SOAP Fault consultando DE en DNIT.',
      found: false,
      protocolNum: null,
      rawContentDe: null,
    };
  }
  const dFecProc = readXmlTag(xml, 'dFecProc');
  const dCodRes = readXmlTag(xml, 'dCodRes') ?? '';
  const dMsgRes = readXmlTag(xml, 'dMsgRes') ?? '';
  const rawContentDe = readXmlTag(xml, 'xContenDE');
  const protocolNum =
    readXmlTag(xml, 'dProtAut') ??
    (rawContentDe ? readXmlTag(rawContentDe, 'dProtAut') : null);
  const found = dCodRes === '0422';
  return {
    dFecProc,
    dCodRes,
    dMsgRes,
    found,
    protocolNum: protocolNum || null,
    rawContentDe: rawContentDe || null,
  };
}

export interface SifenConsultaRucParsed {
  dCodRes: string;
  dMsgRes: string;
  found: boolean;
  ruc: string | null;
  legalName: string | null;
  statusCode: string | null;
  statusDesc: string | null;
  isElectronicInvoicer: boolean;
}

export function parseSifenConsultaRucResponseXml(xml: string): SifenConsultaRucParsed {
  const fault = extractSoapFault(xml);
  if (fault.isFault) {
    return {
      dCodRes: fault.faultCode || 'SOAP_FAULT',
      dMsgRes: fault.faultReason || 'SOAP Fault consultando RUC en DNIT.',
      found: false,
      ruc: null,
      legalName: null,
      statusCode: null,
      statusDesc: null,
      isElectronicInvoicer: false,
    };
  }
  const dCodRes = readXmlTag(xml, 'dCodRes') ?? '';
  const dMsgRes = readXmlTag(xml, 'dMsgRes') ?? '';
  const found = dCodRes === '0502';
  const ruc = readXmlTag(xml, 'dRUCCons') || null;
  const legalName = readXmlTag(xml, 'dRazCons') || null;
  const statusCode = readXmlTag(xml, 'dCodEstCons') || null;
  const statusDesc = readXmlTag(xml, 'dDesEstCons') || null;
  const isElectronicInvoicer =
    (readXmlTag(xml, 'dRUCFactElec') ?? '').trim().toUpperCase() === 'S';
  return {
    dCodRes,
    dMsgRes,
    found,
    ruc,
    legalName,
    statusCode,
    statusDesc,
    isElectronicInvoicer,
  };
}

export interface SifenEventResponseParsed {
  dFecProc: string | null;
  statusText: string;
  protocolNum: string | null;
  dnitCode: string;
  dnitMsg: string;
  approved: boolean;
  isSoapFault?: boolean;
}

export function parseSifenEventResponseXml(xml: string): SifenEventResponseParsed {
  const fault = extractSoapFault(xml);
  if (fault.isFault) {
    return {
      dFecProc: null,
      statusText: 'Rechazado',
      protocolNum: null,
      dnitCode: fault.faultCode || 'SOAP_FAULT',
      dnitMsg: fault.faultReason || 'SOAP Fault enviando evento a DNIT.',
      approved: false,
      isSoapFault: true,
    };
  }
  const dFecProc = readXmlTag(xml, 'dFecProc');
  const statusText = (readXmlTag(xml, 'dEstRes') ?? '').trim();
  const protocolNum = readXmlTag(xml, 'dProtAut') || null;
  const dnitCode = (readXmlTag(xml, 'dCodRes') ?? '').trim();
  const dnitMsg = (readXmlTag(xml, 'dMsgRes') ?? '').trim();
  const approved = dnitCode === '0600' || /^aprobado/i.test(statusText);
  return {
    dFecProc,
    statusText,
    protocolNum,
    dnitCode,
    dnitMsg,
    approved,
    isSoapFault: false,
  };
}

export interface SifenSyncDeResponseParsed {
  dFecProc: string | null;
  cdc44: string | null;
  statusText: string;
  protocolNum: string | null;
  dnitCode: string;
  dnitMsg: string;
  approved: boolean;
}

export function parseSifenSyncDeResponseXml(xml: string): SifenSyncDeResponseParsed {
  const fault = extractSoapFault(xml);
  if (fault.isFault) {
    return {
      dFecProc: null,
      cdc44: null,
      statusText: 'Rechazado',
      protocolNum: null,
      dnitCode: fault.faultCode || 'SOAP_FAULT',
      dnitMsg: fault.faultReason || 'SOAP Fault en envío sincrónico de DE.',
      approved: false,
    };
  }
  const dFecProc = readXmlTag(xml, 'dFecProc');
  const cdc44 = (readXmlTag(xml, 'dId') ?? readXmlTag(xml, 'id'))?.trim() || null;
  const statusText = (readXmlTag(xml, 'dEstRes') ?? '').trim();
  const protocolNum = readXmlTag(xml, 'dProtAut') || null;
  const dnitCode = (readXmlTag(xml, 'dCodRes') ?? '').trim();
  const dnitMsg = (readXmlTag(xml, 'dMsgRes') ?? '').trim();
  const approved = /^aprobado/i.test(statusText);
  return {
    dFecProc,
    cdc44,
    statusText,
    protocolNum,
    dnitCode,
    dnitMsg,
    approved,
  };
}

/* -------------------------------------------------------------------------- */
/*  Transporte mTLS Node.js (https.request con certificado X.509 de emisor)  */
/* -------------------------------------------------------------------------- */

export interface SifenSoapTransportRequest {
  url: string;
  soapXml: string;
  certPem: string;
  keyPem: string;
  caPem?: string;
  timeoutMs?: number;
}

export interface SifenSoapTransportResponse {
  httpStatus: number;
  responseXml: string;
  durationMs: number;
}

export type SifenSoapTransport = (
  req: SifenSoapTransportRequest
) => Promise<SifenSoapTransportResponse>;

export function hashSoapRequestSha256(soapXml: string): string {
  return crypto.createHash('sha256').update(soapXml, 'utf8').digest('hex');
}

const ALLOWED_DNIT_HOSTS = new Set([
  'sifen-test.set.gov.py',
  'sifen.set.gov.py',
]);

const MAX_SOAP_RESPONSE_BYTES = 5 * 1024 * 1024;

export async function sendSifenSoapMtlsRequest(
  req: SifenSoapTransportRequest
): Promise<SifenSoapTransportResponse> {
  const target = new URL(req.url);
  if (target.protocol !== 'https:') {
    throw new Error('Las conexiones SOAP DNIT requieren HTTPS con mTLS.');
  }
  if (!ALLOWED_DNIT_HOSTS.has(target.hostname.toLowerCase())) {
    throw new Error(`Hostname DNIT no autorizado para mTLS: ${target.hostname}`);
  }
  const timeoutMs = Math.min(Math.max(3000, req.timeoutMs ?? 25000), 60000);
  const bodyBuf = Buffer.from(req.soapXml, 'utf8');
  const rawCa = req.caPem?.trim() || process.env.SIFEN_CA_BUNDLE_PEM?.trim();
  const caBundle = rawCa ? rawCa.replace(/\\n/g, '\n') : undefined;
  const startedAt = Date.now();

  return new Promise<SifenSoapTransportResponse>((resolve, reject) => {
    const options: https.RequestOptions = {
      protocol: 'https:',
      hostname: target.hostname,
      port: target.port ? Number(target.port) : 443,
      path: `${target.pathname}${target.search}`,
      method: 'POST',
      cert: req.certPem,
      key: req.keyPem,
      ...(caBundle ? { ca: caBundle } : {}),
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      timeout: timeoutMs,
      headers: {
        'Content-Type': 'application/soap+xml; charset=utf-8',
        'Content-Length': String(bodyBuf.length),
        Accept: 'application/soap+xml, application/xml, text/xml',
      },
    };

    const httpReq = https.request(options, (res) => {
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      res.on('data', (chunk: Buffer | string) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.length;
        if (totalBytes > MAX_SOAP_RESPONSE_BYTES) {
          httpReq.destroy(
            new Error(`Respuesta SOAP DNIT excede límite máximo de ${MAX_SOAP_RESPONSE_BYTES} bytes.`)
          );
          return;
        }
        chunks.push(buf);
      });
      res.on('end', () => {
        resolve({
          httpStatus: res.statusCode ?? 0,
          responseXml: Buffer.concat(chunks).toString('utf8'),
          durationMs: Date.now() - startedAt,
        });
      });
    });

    httpReq.on('timeout', () => {
      httpReq.destroy(new Error(`Timeout mTLS tras ${timeoutMs}ms conectando a ${target.hostname}`));
    });
    httpReq.on('error', (err) => {
      reject(err);
    });
    httpReq.write(bodyBuf);
    httpReq.end();
  });
}
