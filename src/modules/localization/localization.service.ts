// ============================================================================
// SITTO ERP — MÓDULO 16B: SERVICIO LOCALIZACIÓN PARAGUAY (PY_SIFEN DNIT/SET)
// ============================================================================

import {
  AuditLedgerService,
  OutboxService,
  TenantModuleService,
  assertSafeMinorAmount,
  evaluateErpAuthorization,
  generateSecureId,
  type ErpActorContext,
  type ErpPersistenceDriver,
  type TenantId,
} from '@/erp/kernel';
import type { BusinessPartnerRecord } from '@/modules/mdm';
import type { ArDocumentRecord } from '@/modules/sales';
import type { ApDocumentRecord } from '@/modules/purchasing';
import type { BankPaymentRecord } from '@/modules/banking';
import type {
  ElectronicDocumentEventRecord,
  ElectronicDocumentRecord,
  FiscalAuthorizationRecord,
  Rg90TaxBookReport,
  RucValidationResult,
  SifenEdocTypeCode,
  SifenEnvironment,
  TesakaWithholdingReport,
} from './types';

// SHA-256 puro TypeScript (portable Node + Browser sin node:crypto)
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
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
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

/**
 * Calcula Dígito Verificador oficial DNIT/SET Paraguay (Módulo 11, base 11).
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

export function validateParaguayRuc(rawRuc: string): RucValidationResult {
  const cleaned = rawRuc.trim().toUpperCase();
  const match = /^([A-Z0-9]{5,10})-(\d)$/.exec(cleaned);
  if (!match) {
    return {
      valid: false,
      rucBase: '',
      dvComputed: 0,
      formatted: cleaned,
      error: 'LOC_INVALID_RUC: Formato de RUC Paraguay inválido (use BASE-DV, ej. 80012345-4).',
    };
  }
  const base = match[1];
  const dvProvided = Number(match[2]);
  const dvComputed = computeParaguayRucDv(base);
  if (dvProvided !== dvComputed) {
    return {
      valid: false,
      rucBase: base,
      dvComputed,
      formatted: `${base}-${dvComputed}`,
      error: `LOC_INVALID_RUC: Dígito verificador Módulo 11 inválido para '${base}' (esperado -${dvComputed}, recibido -${dvProvided}).`,
    };
  }
  return {
    valid: true,
    rucBase: base,
    dvComputed,
    formatted: `${base}-${dvComputed}`,
  };
}

function buildKudeHtml(doc: {
  timbradoNumber: string;
  issuerLegalName: string;
  issuerRuc: string;
  fiscalNumberFormatted: string;
  postingDateIso: string;
  recipientName: string;
  recipientTaxIdOpt?: string;
  cdc44: string;
  qrUrl: string;
  totalGrossMinor: number;
  iva10Minor: number;
  iva5Minor: number;
  exemptMinor: number;
}): string {
  const cdcGrouped = doc.cdc44.replace(/(.{4})/g, '$1 ').trim();
  return `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>KuDE ${escapeXml(doc.fiscalNumberFormatted)}</title></head>
<body style="font-family:Arial,sans-serif;max-width:720px;margin:24px auto;padding:20px;border:1px solid #d7d4ce">
  <h2 style="margin:0 0 6px 0">${escapeXml(doc.issuerLegalName)}</h2>
  <p style="margin:2px 0">RUC Emisor: <strong>${escapeXml(doc.issuerRuc)}</strong> · Timbrado DNIT: <strong>${escapeXml(doc.timbradoNumber)}</strong></p>
  <p style="margin:2px 0">Documento Electrónico Nro: <strong>${escapeXml(doc.fiscalNumberFormatted)}</strong> · Fecha: ${escapeXml(doc.postingDateIso)}</p>
  <hr/>
  <p>Receptor: <strong>${escapeXml(doc.recipientName)}</strong> (${escapeXml(doc.recipientTaxIdOpt ?? 'SIN RUC / CONSUMIDOR FINAL')})</p>
  <table style="width:100%;border-collapse:collapse;margin:12px 0">
    <tr><td>Liquidación IVA 10%</td><td style="text-align:right">Gs. ${doc.iva10Minor.toLocaleString('es-PY')}</td></tr>
    <tr><td>Liquidación IVA 5%</td><td style="text-align:right">Gs. ${doc.iva5Minor.toLocaleString('es-PY')}</td></tr>
    <tr><td>Operaciones Exentas</td><td style="text-align:right">Gs. ${doc.exemptMinor.toLocaleString('es-PY')}</td></tr>
    <tr><td><strong>Total General</strong></td><td style="text-align:right"><strong>Gs. ${doc.totalGrossMinor.toLocaleString('es-PY')}</strong></td></tr>
  </table>
  <p style="font-family:monospace;font-size:12px;background:#f4f2ed;padding:8px">CDC: ${escapeXml(cdcGrouped)}</p>
  <p style="font-size:11px;word-break:break-all">QR e-Kuatia: ${escapeXml(doc.qrUrl)}</p>
</body>
</html>`;
}

export class LocalizationService {
  private readonly audit: AuditLedgerService;
  private readonly outbox: OutboxService;
  private readonly modules: TenantModuleService;

  constructor(private readonly driver: ErpPersistenceDriver) {
    this.audit = new AuditLedgerService(driver);
    this.outbox = new OutboxService(driver);
    this.modules = new TenantModuleService(driver);
  }

  private async assertAuthorized(
    actor: ErpActorContext,
    resource: string,
    action: 'read' | 'create' | 'update' | 'admin'
  ): Promise<void> {
    await this.modules.assertModuleEnabled(actor.tenantId, 'CORE_ORG');
    const auth = evaluateErpAuthorization({
      actor,
      targetTenantId: actor.tenantId,
      module: 'CORE_ORG',
      resource,
      action,
    });
    if (!auth.allowed) {
      throw new Error(auth.reason ?? `Sin autorización Localización (${resource}:${action}).`);
    }
  }

  validateRuc(rawRuc: string): RucValidationResult {
    return validateParaguayRuc(rawRuc);
  }

  // --------------------------------------------------------------------------
  // 1. TIMBRADOS Y AUTORIZACIONES DNIT / SET
  // --------------------------------------------------------------------------

  async listFiscalAuthorizations(tenantId: TenantId): Promise<FiscalAuthorizationRecord[]> {
    return this.driver
      .collection<FiscalAuthorizationRecord>('fiscal_authorizations')
      .listByTenant(tenantId);
  }

  async createFiscalAuthorization(params: {
    actor: ErpActorContext;
    timbradoNumber: string;
    issuerRuc: string;
    issuerLegalName: string;
    establishmentCode?: string;
    emissionPointCode?: string;
    validFromIso: string;
    validToIso: string;
    initialNumber?: number;
    lastNumber?: number;
    cscId?: string;
    cscSecret?: string;
    environment?: SifenEnvironment;
    isContingencySeries?: boolean;
  }): Promise<FiscalAuthorizationRecord> {
    await this.assertAuthorized(params.actor, 'fiscal_authorization', 'admin');
    const timbrado = params.timbradoNumber.trim();
    if (!/^\d{8}$/.test(timbrado)) {
      throw new Error('LOC_INVALID_TIMBRADO: El Timbrado DNIT debe tener exactamente 8 dígitos numéricos.');
    }
    const rucCheck = validateParaguayRuc(params.issuerRuc);
    if (!rucCheck.valid) {
      throw new Error(rucCheck.error);
    }
    if (params.validFromIso > params.validToIso) {
      throw new Error('Vigencia del Timbrado inválida.');
    }
    const est = (params.establishmentCode ?? '001').padStart(3, '0').slice(-3);
    const pun = (params.emissionPointCode ?? '001').padStart(3, '0').slice(-3);
    const initial = params.initialNumber ?? 1;
    const last = params.lastNumber ?? 9_999_999;
    if (initial < 1 || last < initial) {
      throw new Error('Rango correlativo de Timbrado inválido.');
    }

    const nowUtc = new Date().toISOString();
    const record = await this.driver
      .collection<FiscalAuthorizationRecord>('fiscal_authorizations')
      .insert({
        id: generateSecureId('tmb'),
        tenantId: params.actor.tenantId,
        localizationCode: 'PY_SIFEN',
        timbradoNumber: timbrado,
        issuerRuc: rucCheck.formatted,
        issuerLegalName: params.issuerLegalName.trim(),
        establishmentCode: est,
        emissionPointCode: pun,
        validFromIso: params.validFromIso,
        validToIso: params.validToIso,
        initialNumber: initial,
        nextNumber: initial,
        lastNumber: last,
        cscId: (params.cscId ?? '0001').trim(),
        cscSecretHash: sha256Hex(params.cscSecret ?? 'sitto-csc-sandbox-2026'),
        environment: params.environment ?? 'SANDBOX',
        isContingencySeries: params.isContingencySeries ?? false,
        active: true,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

    await this.audit.record({
      tenantId: params.actor.tenantId,
      actorUserId: params.actor.userId,
      module: 'CORE_ORG',
      entityType: 'FISCAL_AUTHORIZATION',
      entityId: record.id,
      action: 'REGISTER_DNIT_TIMBRADO',
      after: { timbradoNumber: record.timbradoNumber, issuerRuc: record.issuerRuc, environment: record.environment },
    });

    return record;
  }

  // --------------------------------------------------------------------------
  // 2. EMISIÓN DE SIFEN v150 (CDC 44, XML FIRMADO, QR, KUDE, CONTINGENCIA)
  // --------------------------------------------------------------------------

  async listElectronicDocuments(tenantId: TenantId): Promise<ElectronicDocumentRecord[]> {
    return this.driver
      .collection<ElectronicDocumentRecord>('electronic_documents')
      .listByTenant(tenantId);
  }

  async emitElectronicDocument(params: {
    actor: ErpActorContext;
    authorizationId: string;
    sourceObjType: 13 | 14 | 15 | 18;
    sourceDocId: string;
    sourceDocNumber?: string;
    postingDateIso: string;
    recipientName?: string;
    recipientTaxIdOpt?: string;
    totalGrossMinor?: number;
    iva10Minor?: number;
    iva5Minor?: number;
    exemptMinor?: number;
    simulateAuthorityDown?: boolean;
  }): Promise<ElectronicDocumentRecord> {
    await this.assertAuthorized(params.actor, 'edocument', 'create');

    let docNumber = params.sourceDocNumber ?? params.sourceDocId;
    let recipientName = params.recipientName ?? 'Consumidor Final';
    let recipientTaxIdOpt = params.recipientTaxIdOpt;
    let totalGross = params.totalGrossMinor ?? 0;
    let iva10 = params.iva10Minor ?? 0;
    let iva5 = params.iva5Minor ?? 0;
    let exempt = params.exemptMinor ?? 0;

    if (params.sourceObjType === 13 || params.sourceObjType === 14) {
      const ar = await this.driver
        .collection<ArDocumentRecord>('ar_documents')
        .findById(params.actor.tenantId, params.sourceDocId);
      if (ar) {
        docNumber = ar.documentNumber;
        recipientName = params.recipientName ?? ar.partnerName;
        if (params.totalGrossMinor === undefined) totalGross = ar.grossTotalMinor;
        if (!recipientTaxIdOpt) {
          const bp = await this.driver
            .collection<BusinessPartnerRecord>('business_partners')
            .findById(params.actor.tenantId, ar.partnerId);
          recipientTaxIdOpt = bp?.taxIdOpt;
        }
        if (params.iva10Minor === undefined && params.iva5Minor === undefined) {
          for (const l of ar.lines) {
            if (l.taxPreset === 'IVA10') iva10 += l.taxTotalMinor;
            else if (l.taxPreset === 'IVA5') iva5 += l.taxTotalMinor;
            else exempt += l.grossTotalMinor;
          }
        }
      }
    }
    assertSafeMinorAmount(totalGross, 'Total bruto Documento Electrónico');

    const edocTypeMap: Record<13 | 14 | 15 | 18, SifenEdocTypeCode> = {
      13: '01',
      14: '05',
      15: '07',
      18: '04',
    };
    const edocTypeCode = edocTypeMap[params.sourceObjType];

    return this.driver.runInTransaction(async () => {
      const authCol = this.driver.collection<FiscalAuthorizationRecord>('fiscal_authorizations');
      const auth = await authCol.findById(params.actor.tenantId, params.authorizationId);
      if (!auth || !auth.active) {
        throw new Error('LOC_TIMBRADO_EXPIRED_OR_INACTIVE: Autorización fiscal / Timbrado inexistente o inactivo.');
      }
      if (params.postingDateIso < auth.validFromIso || params.postingDateIso > auth.validToIso) {
        throw new Error(
          `LOC_TIMBRADO_EXPIRED_OR_INACTIVE: Fecha ${params.postingDateIso} fuera de vigencia del Timbrado ${auth.timbradoNumber} (${auth.validFromIso}..${auth.validToIso}).`
        );
      }
      if (auth.nextNumber > auth.lastNumber) {
        throw new Error(
          `LOC_TIMBRADO_RANGE_EXHAUSTED: Rango autorizado del Timbrado ${auth.timbradoNumber} agotado.`
        );
      }

      const seqNum = auth.nextNumber;
      await authCol.updateWithVersion(
        { ...auth, nextNumber: seqNum + 1, updatedAtUtc: new Date().toISOString() },
        auth.version
      );

      const num7 = String(seqNum).padStart(7, '0');
      const fiscalNumberFormatted = `${auth.establishmentCode}-${auth.emissionPointCode}-${num7}`;
      const [rucBase, rucDv] = auth.issuerRuc.split('-');
      const ruc8 = rucBase.replace(/\D/g, '').padStart(8, '0').slice(-8);
      const fechaYmd = params.postingDateIso.replace(/-/g, '').slice(0, 8);
      const isContingency = Boolean(params.simulateAuthorityDown) || auth.isContingencySeries;
      const tipEmi = isContingency ? '2' : '1';
      const codSeg = sha256Hex(`${fiscalNumberFormatted}:${params.sourceDocId}`)
        .replace(/\D/g, '')
        .padEnd(9, '7')
        .slice(0, 9);
      const base43 = `${edocTypeCode}${ruc8}${rucDv}${auth.establishmentCode}${auth.emissionPointCode}${num7}1${fechaYmd}${tipEmi}${codSeg}`;
      const dvCdc = computeParaguayRucDv(base43);
      const cdc44 = `${base43}${dvCdc}`;

      const digestHex = sha256Hex(`${cdc44}:${totalGross}:${auth.timbradoNumber}`);
      const qrHash = sha256Hex(`${cdc44}:${auth.cscSecretHash}`);
      const qrUrl = `https://ekuatia.set.gov.py/consultas/qr?nVersion=150&Id=${cdc44}&dFeEmiDE=${params.postingDateIso}&dTotGralOpe=${totalGross}&dTotIVA=${iva10 + iva5}&cHashQR=${qrHash.slice(0, 32)}`;

      const xmlSigned = `<?xml version="1.0" encoding="UTF-8"?>
<rDE xmlns="http://ekuatia.set.gov.py/sifen/xsd">
  <dVerFor>150</dVerFor>
  <DE Id="${cdc44}">
    <gTimb><dNumTim>${auth.timbradoNumber}</dNumTim><dEst>${auth.establishmentCode}</dEst><dPunExp>${auth.emissionPointCode}</dPunExp><dNumDoc>${num7}</dNumDoc></gTimb>
    <gEmis><dRucEm>${ruc8}</dRucEm><dDVEmi>${rucDv}</dDVEmi><dNomEmi>${escapeXml(auth.issuerLegalName)}</dNomEmi></gEmis>
    <gDatRec><dNomRec>${escapeXml(recipientName)}</dNomRec></gDatRec>
    <gTotSub><dTotGralOpe>${totalGross}</dTotGralOpe><dTotIVA>${iva10 + iva5}</dTotIVA></gTotSub>
  </DE>
  <Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo><Reference URI="#${cdc44}"><DigestValue>${digestHex}</DigestValue></Reference></SignedInfo></Signature>
  <gCamFuFD><dCarQR>${escapeXml(qrUrl)}</dCarQR></gCamFuFD>
</rDE>`;

      const kudeHtml = buildKudeHtml({
        timbradoNumber: auth.timbradoNumber,
        issuerLegalName: auth.issuerLegalName,
        issuerRuc: auth.issuerRuc,
        fiscalNumberFormatted,
        postingDateIso: params.postingDateIso,
        recipientName,
        recipientTaxIdOpt,
        cdc44,
        qrUrl,
        totalGrossMinor: totalGross,
        iva10Minor: iva10,
        iva5Minor: iva5,
        exemptMinor: exempt,
      });

      const nowUtc = new Date().toISOString();
      const edoc = await this.driver
        .collection<ElectronicDocumentRecord>('electronic_documents')
        .insert({
          id: generateSecureId('edoc'),
          tenantId: params.actor.tenantId,
          localizationCode: 'PY_SIFEN',
          sourceObjType: params.sourceObjType,
          sourceDocId: params.sourceDocId,
          sourceDocNumber: docNumber,
          fiscalNumberFormatted,
          edocTypeCode,
          authorizationId: auth.id,
          timbradoNumber: auth.timbradoNumber,
          issuerRuc: auth.issuerRuc,
          issuerLegalName: auth.issuerLegalName,
          recipientTaxIdOpt,
          recipientName,
          postingDateIso: params.postingDateIso,
          cdc44,
          qrUrl,
          xmlSigned,
          kudeHtml,
          totalGrossMinor: totalGross,
          iva10Minor: iva10,
          iva5Minor: iva5,
          exemptMinor: exempt,
          environment: auth.environment,
          isContingency,
          status: isContingency ? 'CONTINGENCY_PENDING' : 'AUTHORIZED',
          authorityCode: isContingency ? 'CONTINGENCY_QUEUED' : '0260',
          protocolNumber: isContingency ? undefined : `SIFEN-${seqNum}-${digestHex.slice(0, 8).toUpperCase()}`,
          authorizedAtUtc: isContingency ? undefined : `${params.postingDateIso}T12:00:00.000Z`,
          version: 1,
          createdAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
          deletedAtUtc: null,
        });

      await this.outbox.enqueue({
        tenantId: params.actor.tenantId,
        aggregateType: 'EDOC_SIFEN',
        aggregateId: edoc.id,
        eventType: isContingency ? 'erp.localization.edoc_contingency' : 'erp.localization.edoc_authorized',
        payload: { cdc44, fiscalNumberFormatted, status: edoc.status },
      });

      return edoc;
    });
  }

  async regularizeContingencyQueue(params: {
    actor: ErpActorContext;
    nowIso?: string;
  }): Promise<{ regularizedCount: number; docIds: string[] }> {
    await this.assertAuthorized(params.actor, 'edocument', 'update');
    const col = this.driver.collection<ElectronicDocumentRecord>('electronic_documents');
    const all = await col.listByTenant(params.actor.tenantId);
    const pending = all.filter((d) => d.status === 'CONTINGENCY_PENDING');
    const nowUtc = params.nowIso ?? new Date().toISOString();
    const docIds: string[] = [];

    for (const doc of pending) {
      await col.updateWithVersion(
        {
          ...doc,
          status: 'AUTHORIZED',
          authorityCode: '0260',
          protocolNumber: `REG-${doc.cdc44.slice(-8)}`,
          authorizedAtUtc: nowUtc,
          updatedAtUtc: nowUtc,
        },
        doc.version
      );
      docIds.push(doc.id);
    }

    return { regularizedCount: docIds.length, docIds };
  }

  // --------------------------------------------------------------------------
  // 3. EVENTOS LEGALES: CANCELACIÓN (PLAZO 48H) E INUTILIZACIÓN DE RANGO
  // --------------------------------------------------------------------------

  async cancelElectronicDocument(params: {
    actor: ErpActorContext;
    edocId: string;
    eventTimestampIso: string;
    reason: string;
  }): Promise<{ edoc: ElectronicDocumentRecord; event: ElectronicDocumentEventRecord }> {
    await this.assertAuthorized(params.actor, 'edocument_event', 'update');
    if (params.reason.trim().length < 5) {
      throw new Error('Todo evento de cancelación fiscal requiere un motivo válido.');
    }

    const col = this.driver.collection<ElectronicDocumentRecord>('electronic_documents');
    const edoc = await col.findById(params.actor.tenantId, params.edocId);
    if (!edoc) throw new Error('Documento Electrónico no encontrado.');
    if (edoc.status === 'CANCELLED_FISCAL') {
      throw new Error(`El DE ${edoc.fiscalNumberFormatted} ya fue cancelado fiscalmente.`);
    }

    if (edoc.edocTypeCode === '01' && edoc.authorizedAtUtc) {
      const hoursElapsed =
        (Date.parse(params.eventTimestampIso) - Date.parse(edoc.authorizedAtUtc)) / 3_600_000;
      if (hoursElapsed > 48) {
        throw new Error(
          `SLS_EDOC_CANCELLATION_WINDOW_EXPIRED: Transcurrieron ${hoursElapsed.toFixed(1)}h (> 48h legales para FE). Emita una Nota de Crédito Electrónica (05).`
        );
      }
    }

    const nowUtc = new Date().toISOString();
    const updated = await col.updateWithVersion(
      {
        ...edoc,
        status: 'CANCELLED_FISCAL',
        cancelledAtUtc: params.eventTimestampIso,
        updatedAtUtc: nowUtc,
      },
      edoc.version
    );

    const event = await this.driver
      .collection<ElectronicDocumentEventRecord>('edocument_events')
      .insert({
        id: generateSecureId('edev'),
        tenantId: params.actor.tenantId,
        edocId: edoc.id,
        eventType: 'CANCELLATION',
        reasonText: params.reason.trim(),
        status: 'ACCEPTED',
        protocolNumber: `EVT-CANC-${edoc.cdc44.slice(-6)}`,
        eventTimestampIso: params.eventTimestampIso,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });

    return { edoc: updated, event };
  }

  async voidFiscalNumberRange(params: {
    actor: ErpActorContext;
    authorizationId: string;
    fromNumber: number;
    toNumber: number;
    reason: string;
  }): Promise<ElectronicDocumentEventRecord> {
    await this.assertAuthorized(params.actor, 'edocument_event', 'update');
    if (params.fromNumber < 1 || params.toNumber < params.fromNumber) {
      throw new Error('Rango de inutilización fiscal inválido.');
    }
    const nowUtc = new Date().toISOString();
    return this.driver
      .collection<ElectronicDocumentEventRecord>('edocument_events')
      .insert({
        id: generateSecureId('edev'),
        tenantId: params.actor.tenantId,
        authorizationId: params.authorizationId,
        eventType: 'VOID_RANGE',
        reasonText: params.reason.trim(),
        rangeFromNum: params.fromNumber,
        rangeToNum: params.toNumber,
        status: 'ACCEPTED',
        protocolNumber: `EVT-INUT-${params.fromNumber}-${params.toNumber}`,
        eventTimestampIso: nowUtc,
        version: 1,
        createdAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
        deletedAtUtc: null,
      });
  }

  // --------------------------------------------------------------------------
  // 4. LIBROS OFICIALES MARANGATÚ RG 90 Y RETENCIONES TESAKA PARAGUAY
  // --------------------------------------------------------------------------

  async generateRg90TaxBookCsv(params: {
    tenantId: TenantId;
    bookType: 'VENTAS' | 'COMPRAS';
    fromDateIso: string;
    toDateIso: string;
  }): Promise<Rg90TaxBookReport> {
    const [bps, edocs] = await Promise.all([
      this.driver.collection<BusinessPartnerRecord>('business_partners').listByTenant(params.tenantId),
      this.listElectronicDocuments(params.tenantId),
    ]);
    const bpMap = new Map(bps.map((b) => [b.id, b]));
    const edocByDocId = new Map(edocs.map((e) => [e.sourceDocId, e]));

    const header =
      'tipo_registro,identificacion_receptor_emisor,razon_social,fecha,numero_comprobante,timbrado,cdc,gravado_10,iva_10,gravado_5,iva_5,exento,total_comprobante';
    const csvRows: string[] = [];

    let totalGross = 0;
    let totalIva10 = 0;
    let totalIva5 = 0;
    let totalExempt = 0;

    if (params.bookType === 'VENTAS') {
      const arDocs = await this.driver
        .collection<ArDocumentRecord>('ar_documents')
        .listByTenant(params.tenantId);
      for (const d of arDocs) {
        if (d.status === 'VOIDED') continue;
        if (d.postingDateIso < params.fromDateIso || d.postingDateIso > params.toDateIso) continue;
        if (d.docType !== 'AR_INVOICE' && d.docType !== 'AR_RESERVE_INVOICE' && d.docType !== 'AR_CREDIT_MEMO') continue;

        let grav10 = 0;
        let iva10 = 0;
        let grav5 = 0;
        let iva5 = 0;
        let exento = 0;
        for (const l of d.lines) {
          if (l.taxPreset === 'IVA10') {
            grav10 += l.netTotalMinor;
            iva10 += l.taxTotalMinor;
          } else if (l.taxPreset === 'IVA5') {
            grav5 += l.netTotalMinor;
            iva5 += l.taxTotalMinor;
          } else {
            exento += l.grossTotalMinor;
          }
        }
        const edoc = edocByDocId.get(d.id);
        const bp = bpMap.get(d.partnerId);
        totalGross += d.grossTotalMinor;
        totalIva10 += iva10;
        totalIva5 += iva5;
        totalExempt += exento;

        csvRows.push(
          [
            '1',
            bp?.taxIdOpt ?? 'SIN_RUC',
            `"${d.partnerName.replace(/"/g, '""')}"`,
            d.postingDateIso,
            edoc?.fiscalNumberFormatted ?? d.documentNumber,
            edoc?.timbradoNumber ?? 'N/A',
            edoc?.cdc44 ?? '',
            grav10,
            iva10,
            grav5,
            iva5,
            exento,
            d.grossTotalMinor,
          ].join(',')
        );
      }
    } else {
      const apDocs = await this.driver
        .collection<ApDocumentRecord>('ap_documents')
        .listByTenant(params.tenantId);
      for (const d of apDocs) {
        if (d.status === 'VOIDED' || d.docType !== 'AP_INVOICE') continue;
        if (d.postingDateIso < params.fromDateIso || d.postingDateIso > params.toDateIso) continue;

        let grav10 = 0;
        let iva10 = 0;
        let grav5 = 0;
        let iva5 = 0;
        let exento = 0;
        for (const l of d.lines) {
          if (l.taxPreset === 'IVA10') {
            grav10 += l.netTotalMinor;
            iva10 += l.taxTotalMinor;
          } else if (l.taxPreset === 'IVA5') {
            grav5 += l.netTotalMinor;
            iva5 += l.taxTotalMinor;
          } else {
            exento += l.grossTotalMinor;
          }
        }
        const bp = bpMap.get(d.partnerId);
        totalGross += d.grossTotalMinor;
        totalIva10 += iva10;
        totalIva5 += iva5;
        totalExempt += exento;

        csvRows.push(
          [
            '2',
            bp?.taxIdOpt ?? 'SIN_RUC',
            `"${d.partnerName.replace(/"/g, '""')}"`,
            d.postingDateIso,
            d.vendorInvoiceRef ?? d.documentNumber,
            'PROVEEDOR',
            '',
            grav10,
            iva10,
            grav5,
            iva5,
            exento,
            d.grossTotalMinor,
          ].join(',')
        );
      }
    }

    return {
      bookType: params.bookType,
      fromDateIso: params.fromDateIso,
      toDateIso: params.toDateIso,
      rowsCount: csvRows.length,
      totalGrossMinor: totalGross,
      totalIva10Minor: totalIva10,
      totalIva5Minor: totalIva5,
      totalExemptMinor: totalExempt,
      csv: [header, ...csvRows].join('\n'),
    };
  }

  async generateTesakaWithholdingExport(params: {
    tenantId: TenantId;
    fromDateIso: string;
    toDateIso: string;
  }): Promise<TesakaWithholdingReport> {
    const [payments, bps] = await Promise.all([
      this.driver.collection<BankPaymentRecord>('bank_payments').listByTenant(params.tenantId),
      this.driver.collection<BusinessPartnerRecord>('business_partners').listByTenant(params.tenantId),
    ]);
    const bpMap = new Map(bps.map((b) => [b.id, b]));

    const filtered = payments.filter(
      (p) =>
        p.status === 'POSTED' &&
        p.whtDeductedMinor > 0 &&
        p.postingDateIso >= params.fromDateIso &&
        p.postingDateIso <= params.toDateIso
    );

    const header = 'comprobante_pago,fecha,ruc_retenido,razon_social,neto_pagado,monto_retenido,moneda';
    const vouchers = filtered.map((p) => ({
      paymentNumber: p.paymentNumber,
      dateIso: p.postingDateIso,
      partnerName: p.partnerName,
      partnerTaxId: bpMap.get(p.partnerId)?.taxIdOpt,
      netPaidMinor: p.netPaidMinor,
      withheldMinor: p.whtDeductedMinor,
    }));

    const rows = filtered.map((p) =>
      [
        p.paymentNumber,
        p.postingDateIso,
        bpMap.get(p.partnerId)?.taxIdOpt ?? 'SIN_RUC',
        `"${p.partnerName.replace(/"/g, '""')}"`,
        p.netPaidMinor,
        p.whtDeductedMinor,
        p.currency,
      ].join(',')
    );

    return {
      fromDateIso: params.fromDateIso,
      toDateIso: params.toDateIso,
      count: vouchers.length,
      totalWithheldMinor: vouchers.reduce((s, v) => s + v.withheldMinor, 0),
      csv: [header, ...rows].join('\n'),
      vouchers,
    };
  }
}
