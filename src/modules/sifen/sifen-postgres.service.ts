import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { ErpDecimal } from '@/erp/kernel/core-engines/decimal';
import {
  PY_DEPARTMENTS_SIFEN,
  PY_REMISION_REASONS_2026,
} from '@/lib/paraguay-catalog-2026';
import { getMod01Pool } from '@/modules/administration/mod01-postgres.service';
import {
  getMod02Pool,
  isoDate,
  withMod02CompanyTx,
  type Mod02Context,
} from '@/modules/finance/mod02-db';
import {
  buildPkzipSingleFileBuffer,
  decryptVaultSecret,
  encryptVaultSecret,
  extractPkcs12ToPem,
  generateOfflineSelfSignedCert,
  validateCertAndKeyPair,
} from './sifen-crypto-vault';
import {
  buildSifenKudePdf,
  extractKudeInputFromXml,
} from './sifen-kude-pdf';
import {
  buildSifenBatchSoapEnvelope,
  finalizeSifenBatchSoapXml,
  generateSifenEventXmlV150,
  parseSifenDeXmlForInbox,
  signAndFinalizeSifenDeV150,
  validateSifenDeXmlV150,
} from './sifen-xmlgen-v150';
import {
  buildSifenConsultaDeSoapXml,
  buildSifenConsultaLoteSoapXml,
  buildSifenConsultaRucSoapXml,
  buildSifenEventoSoapXml,
  hashSoapRequestSha256,
  parseSifenBatchQueryResponseXml,
  parseSifenBatchSendResponseXml,
  parseSifenConsultaDeResponseXml,
  parseSifenConsultaRucResponseXml,
  parseSifenEventResponseXml,
  resolveSifenWsEndpoints,
  sendSifenSoapMtlsRequest,
  type SifenSoapTransport,
  type SifenWsEndpoints,
} from './sifen-soap-client';
import {
  assertSifenEnvironmentAllowed,
  evaluateSifenHomologationReadiness,
  resolveConfiguredFiscalMode,
  SIFEN_ITIDE_MAP,
  SifenApiError,
  type SifenBatchDto,
  type SifenCanonicalDeInput,
  type SifenCanonicalItemInput,
  type SifenConfigDto,
  type SifenDeQueryResultDto,
  type SifenDocStatus,
  type SifenDocTypeCode,
  type SifenDocumentDto,
  type SifenEnvironment,
  type SifenEventDto,
  type SifenEventType,
  type SifenHomologationReadinessDto,
  type SifenInboxDocumentDto,
  type SifenMonitorSummaryDto,
  type SifenRucQueryResultDto,
  type SifenSoapOperation,
  type SifenSourceModule,
  type SifenTransmissionLogDto,
  type SifenValidationReport,
} from './sifen-shared';

let sifenSchemaInitPromise: Promise<void> | null = null;

function isOutboundTransmissionAllowed(): boolean {
  const mode = resolveConfiguredFiscalMode();
  return (
    (mode === 'SANDBOX' || mode === 'PRODUCTION') &&
    process.env.SIFEN_ALLOW_EXTERNAL_TRANSMISSION === 'true'
  );
}

export { assertSifenEnvironmentAllowed };

function getDeptName(code: number | null | undefined): string {
  const num = Number(code ?? 1);
  return (
    PY_DEPARTMENTS_SIFEN.find((d) => d.code === num)?.name ??
    (num === 1 ? 'CAPITAL' : 'CENTRAL')
  );
}

function mapRemisionReasonCodeToSifen(rawReason: string | null | undefined): {
  code: number;
  label: string;
} {
  const clean = (rawReason ?? 'VENTA').trim().toUpperCase();
  const map: Record<string, number> = {
    VENTA: 1,
    CONSIGNACION: 2,
    EXPORTACION: 3,
    COMPRA: 4,
    IMPORTACION: 5,
    DEVOLUCION: 6,
    TRASLADO_ENTRE_LOCALES: 7,
    TRANSFORMACION: 8,
    REPARACION: 9,
    EMISOR_MOVIL: 10,
    EXHIBICION: 11,
    FERIA: 12,
    ENCOMIENDA: 13,
    DECOMISO: 14,
  };
  const num = map[clean] ?? 1;
  const catalogLabel =
    PY_REMISION_REASONS_2026.find((r) => r.code === clean)?.label ??
    'Traslado por ventas';
  return { code: num, label: catalogLabel };
}

function splitVoucherParts(
  voucher: string | null | undefined,
  fallbackDocNum: number
): { est: string; pun: string; num7: string; formatted: string } {
  const clean = (voucher ?? '').trim();
  const m = /^(\d{3})-(\d{3})-(\d{1,7})$/.exec(clean);
  if (m) {
    const est = m[1];
    const pun = m[2];
    const num7 = m[3].padStart(7, '0');
    return { est, pun, num7, formatted: `${est}-${pun}-${num7}` };
  }
  const num7 = String(Math.max(1, fallbackDocNum)).padStart(7, '0').slice(-7);
  return { est: '001', pun: '001', num7, formatted: `001-001-${num7}` };
}

function normalizeTaxRate(rawRate: unknown): 10 | 5 | 0 {
  const n = Math.round(Number(rawRate ?? 0));
  if (n >= 9) return 10;
  if (n >= 4) return 5;
  return 0;
}

function readXmlTagValue(xml: string, tag: string): string | null {
  const m = new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml);
  return m ? m[1].trim() : null;
}

export class SifenPgService {
  private readonly pool: Pool;
  private readonly soapTransport: SifenSoapTransport;

  constructor(pool?: Pool, soapTransport?: SifenSoapTransport) {
    this.pool = pool ?? getMod02Pool();
    this.soapTransport = soapTransport ?? sendSifenSoapMtlsRequest;
  }

  async ensureSifenSchemaInitialized(): Promise<void> {
    if (!sifenSchemaInitPromise) {
      sifenSchemaInitPromise = (async () => {
        const chk = await this.pool.query(
          `SELECT table_name
           FROM information_schema.tables
           WHERE table_schema = 'public'
             AND table_name IN ('sifen_documents', 'sifen_inbox_documents')`
        );
        const present = new Set(chk.rows.map((r) => String(r.table_name)));
        if (!present.has('sifen_documents') || !present.has('sifen_inbox_documents')) {
          throw new SifenApiError(
            503,
            'SIFEN_SCHEMA_NOT_BOOTSTRAPPED',
            'El esquema SIFEN no está inicializado en la base de datos. Ejecutá "npm run db:bootstrap" (o "npm run db:bootstrap:test" en pruebas).'
          );
        }
      })().catch((err) => {
        sifenSchemaInitPromise = null;
        throw err;
      });
    }
    await sifenSchemaInitPromise;
  }

  private mapConfigRow(companyId: number, r?: Record<string, unknown>): SifenConfigDto {
    if (!r) {
      return {
        companyId,
        environment: 'OFFLINE_VALIDATED',
        idCsc: '0001',
        hasCsc: false,
        hasCertificate: false,
        certSubject: null,
        certIssuer: null,
        certSerial: null,
        certValidFrom: null,
        certValidTo: null,
        certFingerprintSha256: null,
        certIsSelfSigned: true,
        contingencyActive: false,
        contingencyStartedAt: null,
        contingencyReason: null,
        outboundEnabled: isOutboundTransmissionAllowed(),
        updatedAt: null,
      };
    }
    return {
      companyId: Number(r.company_id),
      environment: String(r.environment) as SifenEnvironment,
      idCsc: String(r.id_csc ?? '0001'),
      hasCsc: Boolean(r.csc_encrypted),
      hasCertificate: Boolean(r.cert_pem_encrypted && r.key_pem_encrypted),
      certSubject: r.cert_subject ? String(r.cert_subject) : null,
      certIssuer: r.cert_issuer ? String(r.cert_issuer) : null,
      certSerial: r.cert_serial ? String(r.cert_serial) : null,
      certValidFrom: r.cert_valid_from ? new Date(String(r.cert_valid_from)).toISOString() : null,
      certValidTo: r.cert_valid_to ? new Date(String(r.cert_valid_to)).toISOString() : null,
      certFingerprintSha256: r.cert_fingerprint_sha256 ? String(r.cert_fingerprint_sha256) : null,
      certIsSelfSigned: Boolean(r.cert_is_self_signed),
      contingencyActive: Boolean(r.contingency_active),
      contingencyStartedAt: r.contingency_started_at
        ? new Date(String(r.contingency_started_at)).toISOString()
        : null,
      contingencyReason: r.contingency_reason ? String(r.contingency_reason) : null,
      outboundEnabled: isOutboundTransmissionAllowed(),
      updatedAt: r.updated_at ? new Date(String(r.updated_at)).toISOString() : null,
    };
  }

  private mapDocumentRow(
    r: Record<string, unknown>,
    includeXml = false
  ): SifenDocumentDto {
    const rawReport = (r.validation_report ?? {}) as Partial<SifenValidationReport>;
    return {
      sifenDocId: Number(r.sifen_doc_id),
      companyId: Number(r.company_id),
      sourceModule: String(r.source_module) as SifenSourceModule,
      sourceObjType: Number(r.source_obj_type),
      sourceDocEntry: Number(r.source_doc_entry),
      docTypeCode: String(r.doc_type_code) as SifenDocTypeCode,
      iTiDE: Number(r.i_ti_de) as 1 | 4 | 5 | 6 | 7,
      timbradoNumber: String(r.timbrado_number).trim(),
      voucherNumber: String(r.voucher_number).trim(),
      seriesCode: r.series_code ? String(r.series_code).trim() : null,
      cdc44: String(r.cdc_44).trim(),
      securityCode: String(r.security_code).trim(),
      emissionType: Number(r.emission_type ?? 1) as 1 | 2,
      issueTimestamp: new Date(String(r.issue_timestamp)).toISOString(),
      contingencyDeadlineAt: r.contingency_deadline_at
        ? new Date(String(r.contingency_deadline_at)).toISOString()
        : null,
      recipientTaxId: r.recipient_tax_id ? String(r.recipient_tax_id) : null,
      recipientName: String(r.recipient_name),
      currencyCode: String(r.currency_code ?? 'PYG').trim(),
      exchangeRate: String(r.exchange_rate ?? '1'),
      totalOpeLc: String(r.total_ope_lc ?? '0.00'),
      totalIvaLc: String(r.total_iva_lc ?? '0.00'),
      dRedonLc: String(r.d_redon ?? '0'),
      totalGs: r.total_gs !== null && r.total_gs !== undefined ? String(r.total_gs) : null,
      autoEmitted: Boolean(r.auto_emitted),
      itemCount: Number(r.item_count ?? 1),
      status: String(r.status) as SifenDocStatus,
      digestValue: String(r.digest_value),
      qrUrl: String(r.qr_url),
      validationOk: Boolean(r.validation_ok),
      validationReport: {
        ok: Boolean(rawReport.ok),
        errors: Array.isArray(rawReport.errors) ? rawReport.errors : [],
        warnings: Array.isArray(rawReport.warnings) ? rawReport.warnings : [],
        checks: rawReport.checks ?? {
          xmlWellFormed: false,
          xmllintPassed: null,
          version150: false,
          cdcValid: false,
          xmlDsigValid: false,
          qrHashValid: null,
          totalsBalanced: false,
          typeGroupsValid: false,
        },
      },
      batchId: r.batch_id !== null && r.batch_id !== undefined ? Number(r.batch_id) : null,
      dnitProtocolNum: r.dnit_protocol_num ? String(r.dnit_protocol_num) : null,
      dnitResponseCode: r.dnit_response_code ? String(r.dnit_response_code) : null,
      dnitResponseMsg: r.dnit_response_msg ? String(r.dnit_response_msg) : null,
      rg90Synced: Boolean(r.rg90_synced),
      createdAt: new Date(String(r.created_at)).toISOString(),
      ...(includeXml
        ? {
            xmlUnsigned: String(r.xml_unsigned ?? ''),
            xmlSigned: String(r.xml_signed ?? ''),
          }
        : {}),
    };
  }

  private mapBatchRow(r: Record<string, unknown>, includeSoap = false): SifenBatchDto {
    return {
      batchId: Number(r.batch_id),
      companyId: Number(r.company_id),
      batchCode: String(r.batch_code),
      environment: String(r.environment) as SifenEnvironment,
      docCount: Number(r.doc_count),
      zipSha256: String(r.zip_sha256),
      status: String(r.status) as SifenBatchDto['status'],
      dnitLoteId: r.dnit_lote_id ? String(r.dnit_lote_id) : null,
      createdAt: new Date(String(r.created_at)).toISOString(),
      sentAt: r.sent_at ? new Date(String(r.sent_at)).toISOString() : null,
      processedAt: r.processed_at ? new Date(String(r.processed_at)).toISOString() : null,
      lastPolledAt: r.last_polled_at
        ? new Date(String(r.last_polled_at)).toISOString()
        : null,
      pollAttempts: r.poll_attempts !== undefined && r.poll_attempts !== null
        ? Number(r.poll_attempts)
        : 0,
      lastDnitCode: r.last_dnit_code ? String(r.last_dnit_code) : null,
      lastDnitMsg: r.last_dnit_msg ? String(r.last_dnit_msg) : null,
      ...(includeSoap ? { soapEnvelopeXml: String(r.soap_envelope_xml ?? '') } : {}),
    };
  }

  private mapEventRow(r: Record<string, unknown>, includeXml = false): SifenEventDto {
    return {
      eventId: Number(r.event_id),
      companyId: Number(r.company_id),
      sifenDocId:
        r.sifen_doc_id !== null && r.sifen_doc_id !== undefined ? Number(r.sifen_doc_id) : null,
      cdc44: r.cdc_44 ? String(r.cdc_44) : null,
      eventType: String(r.event_type) as SifenEventType,
      reason: String(r.reason),
      status: String(r.status) as SifenEventDto['status'],
      dnitProtocolNum: r.dnit_protocol_num ? String(r.dnit_protocol_num) : null,
      dnitResponseCode: r.dnit_response_code ? String(r.dnit_response_code) : null,
      dnitResponseMsg: r.dnit_response_msg ? String(r.dnit_response_msg) : null,
      sentAt: r.sent_at ? new Date(String(r.sent_at)).toISOString() : null,
      createdAt: new Date(String(r.created_at)).toISOString(),
      ...(includeXml ? { eventXmlSigned: String(r.event_xml_signed ?? '') } : {}),
    };
  }

  private mapTransmissionLogRow(r: Record<string, unknown>): SifenTransmissionLogDto {
    return {
      logId: Number(r.log_id),
      companyId: Number(r.company_id),
      operation: String(r.operation) as SifenSoapOperation,
      environment: String(r.environment) as SifenEnvironment,
      endpointUrl: String(r.endpoint_url),
      targetRef: r.target_ref ? String(r.target_ref) : null,
      httpStatus:
        r.http_status !== null && r.http_status !== undefined ? Number(r.http_status) : null,
      dnitCode: r.dnit_code ? String(r.dnit_code) : null,
      dnitMessage: r.dnit_message ? String(r.dnit_message) : null,
      durationMs: Number(r.duration_ms ?? 0),
      success: Boolean(r.success),
      createdAt: new Date(String(r.created_at)).toISOString(),
    };
  }

  private async resolveOnlineMtlsContextInTx(
    client: PoolClient,
    ctx: Mod02Context
  ): Promise<{
    env: Extract<SifenEnvironment, 'TEST' | 'PRODUCTION'>;
    certPem: string;
    keyPem: string;
    endpoints: SifenWsEndpoints;
  }> {
    if (!isOutboundTransmissionAllowed()) {
      throw new SifenApiError(
        403,
        'SIFEN_OUTBOUND_DISABLED',
        'Transmisión externa hacia DNIT e-Kuatia bloqueada por seguridad (modo OFFLINE_VALIDATED). Se requiere autorización explícita para habilitar SANDBOX.'
      );
    }

    const res = await client.query(
      `SELECT environment, cert_pem_encrypted, key_pem_encrypted,
              cert_valid_to, cert_is_self_signed
         FROM sifen_company_configs
        WHERE company_id = $1
        LIMIT 1`,
      [ctx.companyId]
    );
    const cfg = res.rows[0];
    const env: SifenEnvironment = cfg?.environment
      ? (String(cfg.environment) as SifenEnvironment)
      : 'OFFLINE_VALIDATED';

    if (env === 'OFFLINE_VALIDATED') {
      throw new SifenApiError(
        403,
        'SIFEN_OFFLINE_ONLY',
        'La empresa está configurada en ambiente OFFLINE_VALIDATED. Cambiá el ambiente a TEST o PRODUCTION para transmitir a la DNIT.'
      );
    }

    assertSifenEnvironmentAllowed(env);

    if (!cfg?.cert_pem_encrypted || !cfg?.key_pem_encrypted) {
      throw new SifenApiError(
        422,
        'SIFEN_CERT_NOT_CONFIGURED',
        'Cargá el certificado digital (.p12 o PEM) antes de transmitir por mTLS a la DNIT.'
      );
    }

    if (cfg.cert_valid_to) {
      const validToMs = new Date(String(cfg.cert_valid_to)).getTime();
      if (Number.isFinite(validToMs) && validToMs <= Date.now()) {
        throw new SifenApiError(
          422,
          'SIFEN_CERT_EXPIRED',
          'El certificado digital cargado en la bóveda SIFEN está vencido.'
        );
      }
    }

    if (env === 'PRODUCTION' && Boolean(cfg.cert_is_self_signed)) {
      throw new SifenApiError(
        422,
        'SIFEN_PROD_REQUIRES_CA_CERT',
        'El ambiente PRODUCTION de DNIT requiere un certificado emitido por un Prestador Autorizado (no autofirmado).'
      );
    }

    const certPem = decryptVaultSecret(String(cfg.cert_pem_encrypted));
    const keyPem = decryptVaultSecret(String(cfg.key_pem_encrypted));
    return {
      env,
      certPem,
      keyPem,
      endpoints: resolveSifenWsEndpoints(env),
    };
  }

  private async recordTransmissionLogInTx(
    client: PoolClient,
    ctx: Mod02Context,
    entry: {
      operation: SifenSoapOperation;
      environment: SifenEnvironment;
      endpointUrl: string;
      targetRef?: string | null;
      httpStatus?: number | null;
      dnitCode?: string | null;
      dnitMessage?: string | null;
      durationMs: number;
      success: boolean;
      soapXml: string;
      responseXml?: string | null;
    }
  ): Promise<void> {
    const tblRes = await client.query<{ tbl: string | null }>(
      `SELECT to_regclass('public.sifen_transmission_logs')::TEXT AS tbl`
    );
    if (!tblRes.rows[0]?.tbl) return;

    const reqSha = hashSoapRequestSha256(entry.soapXml);
    const excerpt = (entry.responseXml ?? '').slice(0, 2000) || null;
    await client.query(
      `INSERT INTO sifen_transmission_logs (
         company_id, operation, environment, endpoint_url, target_ref,
         http_status, dnit_code, dnit_message, duration_ms, success,
         request_sha256, response_excerpt, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        ctx.companyId,
        entry.operation,
        entry.environment,
        entry.endpointUrl,
        entry.targetRef ?? null,
        entry.httpStatus ?? null,
        entry.dnitCode ?? null,
        entry.dnitMessage ?? null,
        Math.max(0, Math.trunc(entry.durationMs)),
        entry.success,
        reqSha,
        excerpt,
        ctx.userId,
      ]
    );
  }

  private async mirrorDocumentStatusToSourceInTx(
    client: PoolClient,
    ctx: Mod02Context,
    docRow: {
      source_module: unknown;
      source_obj_type: unknown;
      source_doc_entry: unknown;
      cdc_44: unknown;
    },
    nextStatus: 'APPROVED' | 'REJECTED' | 'CANCELLED'
  ): Promise<void> {
    const srcMod = String(docRow.source_module);
    const srcObj = Number(docRow.source_obj_type);
    const srcEntry = Number(docRow.source_doc_entry);
    const cdc44 = String(docRow.cdc_44);

    if (srcMod === 'MOD05' && srcObj === 13) {
      await client.query(
        `UPDATE sls_invoices SET edocument_status = $3
          WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, srcEntry, nextStatus]
      );
    } else if (srcMod === 'MOD05' && srcObj === 14) {
      await client.query(
        `UPDATE sls_credit_memos SET edocument_status = $3
          WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, srcEntry, nextStatus]
      );
    } else if (srcMod === 'MOD06' && srcObj === 18) {
      await client.query(
        `UPDATE pur_invoices SET edocument_status = $3
          WHERE company_id = $1 AND doc_entry = $2`,
        [ctx.companyId, srcEntry, nextStatus]
      );
    } else if (srcMod === 'MOD09' && srcObj === 67) {
      await client.query(
        `UPDATE inv_py_remision_notes SET edocument_status = $3
          WHERE company_id = $1 AND remision_id = $2`,
        [ctx.companyId, srcEntry, nextStatus]
      );
    }

    if (nextStatus === 'CANCELLED') {
      const rgTbl = await client.query<{ tbl: string | null }>(
        `SELECT to_regclass('public.fin_py_rg90_ledger')::TEXT AS tbl`
      );
      if (rgTbl.rows[0]?.tbl) {
        await client.query(
          `UPDATE fin_py_rg90_ledger SET status = 'ANULADO'
            WHERE company_id = $1 AND cdc_44 = $2`,
          [ctx.companyId, cdc44]
        );
      }
    }
  }

  async getConfig(ctx: Mod02Context): Promise<SifenConfigDto> {
    await this.ensureSifenSchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sifen_company_configs WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      return this.mapConfigRow(ctx.companyId, res.rows[0]);
    });
  }

  async upsertConfig(
    ctx: Mod02Context,
    input: {
      environment?: SifenEnvironment;
      idCsc?: string;
      csc?: string;
      certPem?: string;
      keyPem?: string;
      p12Base64?: string;
      p12Passphrase?: string;
      contingencyActive?: boolean;
      contingencyReason?: string | null;
    }
  ): Promise<SifenConfigDto> {
    await this.ensureSifenSchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const curRes = await client.query(
        `SELECT * FROM sifen_company_configs WHERE company_id = $1 FOR UPDATE`,
        [ctx.companyId]
      );
      const cur = curRes.rows[0];

      const nextEnv: SifenEnvironment =
        input.environment ??
        (cur?.environment as SifenEnvironment | undefined) ??
        'OFFLINE_VALIDATED';
      assertSifenEnvironmentAllowed(nextEnv);
      if (nextEnv !== 'OFFLINE_VALIDATED' && !isOutboundTransmissionAllowed()) {
        assertSifenEnvironmentAllowed(nextEnv, 'OFFLINE_VALIDATED');
      }

      const idCsc = (input.idCsc?.trim() || String(cur?.id_csc ?? '0001')).padStart(4, '0').slice(-4);
      const cscEnc =
        input.csc && input.csc.trim().length > 0
          ? encryptVaultSecret(input.csc.trim())
          : cur?.csc_encrypted
            ? String(cur.csc_encrypted)
            : null;

      let certPemEnc = cur?.cert_pem_encrypted ? String(cur.cert_pem_encrypted) : null;
      let keyPemEnc = cur?.key_pem_encrypted ? String(cur.key_pem_encrypted) : null;
      let certSubject = cur?.cert_subject ? String(cur.cert_subject) : null;
      let certIssuer = cur?.cert_issuer ? String(cur.cert_issuer) : null;
      let certSerial = cur?.cert_serial ? String(cur.cert_serial) : null;
      let certValidFrom = cur?.cert_valid_from ?? null;
      let certValidTo = cur?.cert_valid_to ?? null;
      let certFingerprint = cur?.cert_fingerprint_sha256
        ? String(cur.cert_fingerprint_sha256)
        : null;
      let certIsSelfSigned = cur ? Boolean(cur.cert_is_self_signed) : true;

      if (input.p12Base64) {
        const p12Buf = Buffer.from(input.p12Base64.trim(), 'base64');
        const extracted = extractPkcs12ToPem(p12Buf, input.p12Passphrase ?? '');
        certPemEnc = encryptVaultSecret(extracted.certPem);
        keyPemEnc = encryptVaultSecret(extracted.keyPem);
        certSubject = extracted.meta.subject;
        certIssuer = extracted.meta.issuer;
        certSerial = extracted.meta.serialNumberHex;
        certValidFrom = extracted.meta.validFromIso;
        certValidTo = extracted.meta.validToIso;
        certFingerprint = extracted.meta.fingerprintSha256;
        certIsSelfSigned = extracted.meta.isSelfSigned;
      } else if (input.certPem && input.keyPem) {
        const meta = validateCertAndKeyPair(input.certPem, input.keyPem);
        certPemEnc = encryptVaultSecret(input.certPem);
        keyPemEnc = encryptVaultSecret(input.keyPem);
        certSubject = meta.subject;
        certIssuer = meta.issuer;
        certSerial = meta.serialNumberHex;
        certValidFrom = meta.validFromIso;
        certValidTo = meta.validToIso;
        certFingerprint = meta.fingerprintSha256;
        certIsSelfSigned = meta.isSelfSigned;
      }

      const nextContingency =
        input.contingencyActive !== undefined
          ? input.contingencyActive
          : cur
            ? Boolean(cur.contingency_active)
            : false;
      const nextContingencyReason =
        input.contingencyReason !== undefined
          ? input.contingencyReason?.trim() || null
          : cur?.contingency_reason
            ? String(cur.contingency_reason)
            : null;
      const nextContingencyStarted = nextContingency
        ? cur?.contingency_started_at ?? new Date().toISOString()
        : null;

      const up = await client.query(
        `INSERT INTO sifen_company_configs (
           company_id, environment, id_csc, csc_encrypted,
           cert_pem_encrypted, key_pem_encrypted,
           cert_subject, cert_issuer, cert_serial, cert_valid_from, cert_valid_to,
           cert_fingerprint_sha256, cert_is_self_signed,
           contingency_active, contingency_started_at, contingency_reason,
           updated_at, updated_by
         ) VALUES (
           $1, $2, $3, $4,
           $5, $6,
           $7, $8, $9, $10, $11,
           $12, $13,
           $14, $15, $16,
           NOW(), $17
         )
         ON CONFLICT (company_id) DO UPDATE SET
           environment = EXCLUDED.environment,
           id_csc = EXCLUDED.id_csc,
           csc_encrypted = EXCLUDED.csc_encrypted,
           cert_pem_encrypted = EXCLUDED.cert_pem_encrypted,
           key_pem_encrypted = EXCLUDED.key_pem_encrypted,
           cert_subject = EXCLUDED.cert_subject,
           cert_issuer = EXCLUDED.cert_issuer,
           cert_serial = EXCLUDED.cert_serial,
           cert_valid_from = EXCLUDED.cert_valid_from,
           cert_valid_to = EXCLUDED.cert_valid_to,
           cert_fingerprint_sha256 = EXCLUDED.cert_fingerprint_sha256,
           cert_is_self_signed = EXCLUDED.cert_is_self_signed,
           contingency_active = EXCLUDED.contingency_active,
           contingency_started_at = EXCLUDED.contingency_started_at,
           contingency_reason = EXCLUDED.contingency_reason,
           updated_at = NOW(),
           updated_by = EXCLUDED.updated_by
         RETURNING *`,
        [
          ctx.companyId,
          nextEnv,
          idCsc,
          cscEnc,
          certPemEnc,
          keyPemEnc,
          certSubject,
          certIssuer,
          certSerial,
          certValidFrom,
          certValidTo,
          certFingerprint,
          certIsSelfSigned,
          nextContingency,
          nextContingencyStarted,
          nextContingencyReason,
          ctx.userId,
        ]
      );
      return this.mapConfigRow(ctx.companyId, up.rows[0]);
    });
  }

  async provisionOfflineTestCertificate(
    ctx: Mod02Context,
    input?: { idCsc?: string; csc?: string }
  ): Promise<SifenConfigDto> {
    await this.ensureSifenSchemaInitialized();
    const companyMeta = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cfgRes = await client.query(
        `SELECT environment FROM sifen_company_configs WHERE company_id = $1`,
        [ctx.companyId]
      );
      if (cfgRes.rows[0]?.environment === 'PRODUCTION') {
        throw new SifenApiError(
          422,
          'SIFEN_SELF_SIGNED_DISALLOWED_IN_PROD',
          'En ambiente PRODUCTION no se permite generar certificados autofirmados; suba el .p12 oficial de su prestador homologado.'
        );
      }
      const cRes = await client.query(
        `SELECT legal_name, tax_id FROM adm_companies WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      return {
        legalName: String(cRes.rows[0]?.legal_name ?? 'Sitto Emisor Offline'),
        taxId: String(cRes.rows[0]?.tax_id || '80000001-9'),
      };
    });

    const generated = generateOfflineSelfSignedCert({
      commonName: companyMeta.legalName,
      ruc: companyMeta.taxId,
    });

    return this.upsertConfig(ctx, {
      environment: 'OFFLINE_VALIDATED',
      idCsc: input?.idCsc ?? '0001',
      csc: input?.csc ?? 'ABCD0000000000000000000000000000',
      certPem: generated.certPem,
      keyPem: generated.keyPem,
    });
  }

  private async resolveIssuerAndTimbrado(
    mod02Client: PoolClient,
    ctx: Mod02Context,
    docTypeCode: SifenDocTypeCode,
    timbradoHint?: string | null
  ): Promise<{
    issuer: SifenCanonicalDeInput['issuer'];
    timbradoNumber: string;
    timbradoValidFrom: string;
  }> {
    const c2Res = await mod02Client.query(
      `SELECT company_code, legal_name, tax_id, py_legal_entity_type, py_tax_regime
       FROM adm_companies WHERE company_id = $1 LIMIT 1`,
      [ctx.companyId]
    );
    if (!c2Res.rows.length) {
      throw new SifenApiError(404, 'SIFEN_COMPANY_NOT_FOUND', `Sociedad #${ctx.companyId} no encontrada.`);
    }
    const c2 = c2Res.rows[0];
    const companyCode = String(c2.company_code);
    let legalName = String(c2.legal_name);
    let tradeName: string | null = null;
    let ruc = String(c2.tax_id || '').trim() || '80000001-9';
    let address = 'Avda. Aviadores del Chaco 2890, Asunción';
    let deptCode = 1;
    let deptName = 'CAPITAL';
    let districtName = 'ASUNCION';
    let cityName = 'ASUNCION';
    let phone = '021000000';
    let email = 'facturacion@sitto.local';
    let activityCode = '46900';
    let activityDesc = 'Actividades comerciales y servicios generales';
    let entityType = String(c2.py_legal_entity_type ?? 'SA');

    let resolvedTimbrado = timbradoHint?.trim() || '';
    let timbradoValidFrom = '2026-01-01';

    try {
      const m1Pool = getMod01Pool();
      const m1Client = await m1Pool.connect();
      try {
        const m1Res = await m1Client.query(
          `SELECT company_id, legal_name, trade_name, tax_id, address_street, address_city,
                  phone, email, economic_activity_code, economic_activity_desc,
                  py_department_code, py_district_name, py_city_name, legal_entity_type
           FROM adm_companies WHERE company_code = $1 LIMIT 1`,
          [companyCode]
        );
        if (m1Res.rows.length) {
          const m1 = m1Res.rows[0];
          const mod01Cid = Number(m1.company_id);
          legalName = String(m1.legal_name || legalName);
          tradeName = m1.trade_name ? String(m1.trade_name) : null;
          if (m1.tax_id) ruc = String(m1.tax_id).trim();
          if (m1.address_street) address = String(m1.address_street);
          if (m1.phone) phone = String(m1.phone);
          if (m1.email) email = String(m1.email);
          if (m1.economic_activity_code) activityCode = String(m1.economic_activity_code);
          if (m1.economic_activity_desc) activityDesc = String(m1.economic_activity_desc);
          if (m1.py_department_code) deptCode = Number(m1.py_department_code);
          deptName = getDeptName(deptCode);
          if (m1.py_district_name) districtName = String(m1.py_district_name);
          if (m1.py_city_name || m1.address_city) {
            cityName = String(m1.py_city_name || m1.address_city);
          }
          if (m1.legal_entity_type) entityType = String(m1.legal_entity_type);

          await m1Client.query('BEGIN');
          await m1Client.query('SET LOCAL ROLE erp_app_user');
          await m1Client.query(
            `SELECT set_config('app.current_company_id', $1, true)`,
            [String(mod01Cid)]
          );
          const timRes = resolvedTimbrado
            ? await m1Client.query(
                `SELECT timbrado_number, valid_from FROM adm_py_timbrados
                 WHERE company_id = $1 AND timbrado_number = $2
                 ORDER BY timbrado_id DESC LIMIT 1`,
                [mod01Cid, resolvedTimbrado]
              )
            : await m1Client.query(
                `SELECT timbrado_number, valid_from FROM adm_py_timbrados
                 WHERE company_id = $1 AND doc_type_code = $2 AND is_active = TRUE
                 ORDER BY valid_to DESC, timbrado_id DESC LIMIT 1`,
                [mod01Cid, docTypeCode]
              );
          await m1Client.query('COMMIT');
          if (timRes.rows.length) {
            resolvedTimbrado = String(timRes.rows[0].timbrado_number).trim();
            timbradoValidFrom = isoDate(timRes.rows[0].valid_from);
          }
        }
      } catch {
        await m1Client.query('ROLLBACK').catch(() => {});
      } finally {
        m1Client.release();
      }
    } catch {
      // fallback a datos Mod 02 si pool Mod 01 no tiene la sociedad sincronizada
    }

    if (!/^\d{8}$/.test(resolvedTimbrado)) {
      throw new SifenApiError(
        422,
        'SIFEN_TIMBRADO_MISSING',
        `El documento ${docTypeCode} requiere un Timbrado DNIT vigente de 8 dígitos en Módulo 01 antes de generar el XML SIFEN.`
      );
    }

    return {
      issuer: {
        ruc,
        legalName,
        tradeName,
        tipCont: entityType === 'UNIPERSONAL' ? 1 : 2,
        tipReg: 3,
        address,
        houseNumber: '0',
        departmentCode: deptCode,
        departmentName: deptName,
        districtCode: 1,
        districtName,
        cityCode: 1,
        cityName,
        phone,
        email,
        activityCode,
        activityDesc,
      },
      timbradoNumber: resolvedTimbrado,
      timbradoValidFrom,
    };
  }

  private async resolveRecipientInTx(
    client: PoolClient,
    companyId: number,
    bpId: number,
    fallbackName: string,
    fallbackTaxId?: string | null
  ): Promise<SifenCanonicalDeInput['recipient']> {
    const bpRes = await client.query(
      `SELECT bp_code, bp_name, tax_id, entity_class, phone1, email
       FROM bp_master WHERE company_id = $1 AND bp_id = $2 LIMIT 1`,
      [companyId, bpId]
    );
    const bp = bpRes.rows[0];
    const taxId = (bp?.tax_id ? String(bp.tax_id) : fallbackTaxId ?? '').trim();
    const name = String(bp?.bp_name || fallbackName || 'Cliente');

    const addrRes = await client.query(
      `SELECT street, city FROM bp_addresses
       WHERE company_id = $1 AND bp_id = $2 AND address_type = 'BILL_TO'
       ORDER BY is_default DESC, address_id ASC LIMIT 1`,
      [companyId, bpId]
    );
    const addr = addrRes.rows[0]
      ? [addrRes.rows[0].street, addrRes.rows[0].city].filter(Boolean).join(', ')
      : 'Paraguay';
    const recCityName = addrRes.rows[0]?.city ? String(addrRes.rows[0].city) : 'ASUNCION';

    const hasRuc = /^[A-Za-z0-9]{5,10}-\d$/.test(taxId);
    if (hasRuc) {
      return {
        natRec: 1,
        tiOpe: 1,
        countryCode: 'PRY',
        tiContRec: bp?.entity_class === 'INDIVIDUAL' ? 1 : 2,
        ruc: taxId,
        name,
        address: addr,
        departmentCode: 1,
        departmentName: 'CAPITAL',
        cityCode: 1,
        cityName: recCityName,
        phone: bp?.phone1 ? String(bp.phone1) : null,
        email: bp?.email ? String(bp.email) : null,
        bpCode: bp?.bp_code ? String(bp.bp_code) : null,
      };
    }

    const digits = taxId.replace(/\D/g, '');
    return {
      natRec: 2,
      tiOpe: 2,
      countryCode: 'PRY',
      tipIdRec: digits && digits !== '0' ? 1 : 5,
      numIdRec: digits && digits !== '0' ? digits : '0',
      name,
      address: addr,
      departmentCode: 1,
      departmentName: 'CAPITAL',
      cityCode: 1,
      cityName: recCityName,
      phone: bp?.phone1 ? String(bp.phone1) : null,
      email: bp?.email ? String(bp.email) : null,
      bpCode: bp?.bp_code ? String(bp.bp_code) : null,
    };
  }

  async emitDeFromErpDocument(
    ctx: Mod02Context,
    input: {
      sourceModule: 'MOD05' | 'MOD06' | 'MOD09';
      sourceObjType: number;
      sourceDocEntry: number;
      docTypeCode?: SifenDocTypeCode;
      forceRegenerate?: boolean;
      ncdeReasonCode?: number;
      ncdeReasonLabel?: string;
      seriesCode?: string | null;
      autoEmitted?: boolean;
      associatedDe?: SifenCanonicalDeInput['associatedDe'];
    }
  ): Promise<SifenDocumentDto> {
    await this.ensureSifenSchemaInitialized();

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      if (!input.forceRegenerate) {
        const existing = await client.query(
          `SELECT * FROM sifen_documents
           WHERE company_id = $1 AND source_module = $2 AND source_obj_type = $3 AND source_doc_entry = $4
           LIMIT 1`,
          [ctx.companyId, input.sourceModule, input.sourceObjType, input.sourceDocEntry]
        );
        if (
          existing.rows.length > 0 &&
          !['CANCELLED', 'REJECTED'].includes(String(existing.rows[0].status))
        ) {
          return this.mapDocumentRow(existing.rows[0], true);
        }
      }

      const cfgRes = await client.query(
        `SELECT * FROM sifen_company_configs WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      const cfg = cfgRes.rows[0];
      if (!cfg?.cert_pem_encrypted || !cfg?.key_pem_encrypted) {
        throw new SifenApiError(
          422,
          'SIFEN_CERT_NOT_CONFIGURED',
          'Debe cargar un certificado digital (.p12/PEM) o provisionar uno de pruebas offline en Bóveda SIFEN antes de emitir DE.'
        );
      }

      const env: SifenEnvironment = (cfg.environment as SifenEnvironment) ?? 'OFFLINE_VALIDATED';
      assertSifenEnvironmentAllowed(env);
      const idCsc = String(cfg.id_csc ?? '0001');
      const csc = cfg.csc_encrypted
        ? decryptVaultSecret(String(cfg.csc_encrypted))
        : env === 'OFFLINE_VALIDATED'
          ? 'ABCD0000000000000000000000000000'
          : (() => {
              throw new SifenApiError(422, 'SIFEN_CSC_REQUIRED', 'Falta CSC cifrado en Bóveda SIFEN.');
            })();

      const certPem = decryptVaultSecret(String(cfg.cert_pem_encrypted));
      const keyPem = decryptVaultSecret(String(cfg.key_pem_encrypted));
      const isContingency = Boolean(cfg.contingency_active);
      const emissionType: 1 | 2 = isContingency ? 2 : 1;

      let canonical: SifenCanonicalDeInput;
      let resolvedDocType: SifenDocTypeCode;

      if (input.sourceModule === 'MOD05' && input.sourceObjType === 13) {
        const invRes = await client.query(
          `SELECT * FROM sls_invoices WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
          [ctx.companyId, input.sourceDocEntry]
        );
        if (!invRes.rows.length) {
          throw new SifenApiError(404, 'SIFEN_SOURCE_NOT_FOUND', `Factura Ventas #${input.sourceDocEntry} no encontrada.`);
        }
        const inv = invRes.rows[0];
        if (String(inv.doc_status) === 'CANCELLED') {
          throw new SifenApiError(409, 'SIFEN_SOURCE_CANCELLED', 'No se puede emitir DE para un documento anulado.');
        }

        resolvedDocType =
          input.docTypeCode ?? (String(inv.py_doc_type_code ?? 'FAC') === 'NDE' ? 'NDE' : 'FE');
        const issuerData = await this.resolveIssuerAndTimbrado(
          client,
          ctx,
          resolvedDocType,
          inv.timbrado_number ? String(inv.timbrado_number) : null
        );
        const voucher = splitVoucherParts(
          inv.py_voucher_number ? String(inv.py_voucher_number) : null,
          Number(inv.doc_num)
        );
        const recipient = await this.resolveRecipientInTx(
          client,
          ctx.companyId,
          Number(inv.bp_id),
          String(inv.bp_name),
          inv.bp_tax_id ? String(inv.bp_tax_id) : null
        );

        const lineRes = await client.query(
          `SELECT l.*, COALESCE(i.sifen_uom_code, '77') AS sifen_uom, i.ncm_code
           FROM sls_invoice_lines l
           LEFT JOIN inv_items i ON i.company_id = l.company_id AND i.item_code = l.item_code
           WHERE l.company_id = $1 AND l.doc_entry = $2 AND COALESCE(l.tree_type, 'NONE') <> 'SALES_BOM_CHILD'
           ORDER BY l.line_num ASC`,
          [ctx.companyId, input.sourceDocEntry]
        );
        const items: SifenCanonicalItemInput[] = lineRes.rows.map((l) => {
          const lineSub = ErpDecimal.from(String(l.line_total_doc ?? '0'), 2).round(2);
          const lineTax = ErpDecimal.from(String(l.tax_amount_doc ?? '0'), 2).round(2);
          const lineTot = lineSub.add(lineTax).round(2);
          return {
            lineNum: Number(l.line_num),
            itemCode: String(l.item_code || `SRV-${l.line_num}`),
            description: String(l.description),
            sifenUomCode: String(l.sifen_uom ?? '77'),
            uomLabel: String(l.uom_code ?? 'UNI'),
            ncmCode: l.ncm_code ? String(l.ncm_code) : null,
            quantity: String(l.quantity),
            unitPrice: String(l.unit_price),
            taxRatePct: normalizeTaxRate(l.tax_rate_pct),
            lineSubtotal: lineSub.toFixed(2),
            lineTax: lineTax.toFixed(2),
            lineTotal: lineTot.toFixed(2),
          };
        });

        let associatedDe: SifenCanonicalDeInput['associatedDe'];
        if (resolvedDocType === 'NDE') {
          let parentCdc: string | null = null;
          let parentTim = issuerData.timbradoNumber;
          let parentEst = voucher.est;
          let parentPun = voucher.pun;
          let parentNum = voucher.num7;
          let parentDate = isoDate(inv.posting_date);
          if (inv.base_doc_entry) {
            const pSif = await client.query(
              `SELECT cdc_44 FROM sifen_documents
               WHERE company_id = $1 AND source_module = 'MOD05' AND source_obj_type = 13 AND source_doc_entry = $2 LIMIT 1`,
              [ctx.companyId, Number(inv.base_doc_entry)]
            );
            parentCdc = pSif.rows[0]?.cdc_44 ? String(pSif.rows[0].cdc_44) : null;
            const pInv = await client.query(
              `SELECT doc_num, timbrado_number, py_voucher_number, posting_date
               FROM sls_invoices WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
              [ctx.companyId, Number(inv.base_doc_entry)]
            );
            if (pInv.rows.length) {
              const pVouch = splitVoucherParts(
                pInv.rows[0].py_voucher_number ? String(pInv.rows[0].py_voucher_number) : null,
                Number(pInv.rows[0].doc_num)
              );
              parentTim = pInv.rows[0].timbrado_number
                ? String(pInv.rows[0].timbrado_number)
                : parentTim;
              parentEst = pVouch.est;
              parentPun = pVouch.pun;
              parentNum = pVouch.num7;
              parentDate = isoDate(pInv.rows[0].posting_date);
            }
          }
          associatedDe = parentCdc
            ? { iTipDocAso: 1, dCdCDERef: parentCdc }
            : {
                iTipDocAso: 2,
                dNTimDI: parentTim,
                dEstDocAso: parentEst,
                dPExpDocAso: parentPun,
                dNumDocAso: parentNum,
                dFecEmiDI: parentDate,
              };
        }

        const issueDate = isoDate(inv.tax_date ?? inv.posting_date);
        canonical = {
          environment: env,
          idCsc,
          csc,
          header: {
            docTypeCode: resolvedDocType,
            timbradoNumber: issuerData.timbradoNumber,
            timbradoValidFrom: issuerData.timbradoValidFrom,
            establishmentCode: voucher.est,
            emissionPointCode: voucher.pun,
            docNumber: voucher.num7,
            serieNum: input.seriesCode ?? null,
            issueTimestamp: `${issueDate}T12:00:00`,
            emissionType,
            infoFisc: inv.remarks ? String(inv.remarks) : null,
          },
          operation: {
            tipTra: String(inv.doc_type) === 'SERVICE' ? 2 : 1,
            tImp: 1,
            currencyCode: String(inv.currency_code ?? 'PYG').trim(),
            exchangeRate: String(inv.exchange_rate ?? '1'),
            saleCondition: String(inv.py_sale_condition ?? 'CONTADO') === 'CREDITO' ? 'CREDITO' : 'CONTADO',
            installmentsCount: Number(inv.num_installments ?? 1),
          },
          issuer: issuerData.issuer,
          recipient,
          items,
          ...(resolvedDocType === 'NDE'
            ? {
                ncde: {
                  iMotEmi: input.ncdeReasonCode ?? 8,
                  dDesMotEmi:
                    input.ncdeReasonLabel ??
                    String(inv.debit_memo_reason ?? 'Ajuste de precio / intereses'),
                },
                associatedDe,
              }
            : {}),
        };
      } else if (input.sourceModule === 'MOD05' && input.sourceObjType === 14) {
        const cmRes = await client.query(
          `SELECT * FROM sls_credit_memos WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
          [ctx.companyId, input.sourceDocEntry]
        );
        if (!cmRes.rows.length) {
          throw new SifenApiError(404, 'SIFEN_SOURCE_NOT_FOUND', `Nota de Crédito #${input.sourceDocEntry} no encontrada.`);
        }
        const cm = cmRes.rows[0];
        if (String(cm.doc_status) === 'CANCELLED') {
          throw new SifenApiError(409, 'SIFEN_SOURCE_CANCELLED', 'No se puede emitir DE para una Nota de Crédito anulada.');
        }
        resolvedDocType = 'NCE';
        const issuerData = await this.resolveIssuerAndTimbrado(
          client,
          ctx,
          'NCE',
          cm.timbrado_number ? String(cm.timbrado_number) : null
        );
        const voucher = splitVoucherParts(
          cm.py_voucher_number ? String(cm.py_voucher_number) : null,
          Number(cm.doc_num)
        );
        const recipient = await this.resolveRecipientInTx(
          client,
          ctx.companyId,
          Number(cm.bp_id),
          String(cm.bp_name),
          null
        );

        const lineRes = await client.query(
          `SELECT l.*, COALESCE(i.sifen_uom_code, '77') AS sifen_uom, i.ncm_code
           FROM sls_credit_memo_lines l
           LEFT JOIN inv_items i ON i.company_id = l.company_id AND i.item_code = l.item_code
           WHERE l.company_id = $1 AND l.doc_entry = $2 ORDER BY l.line_num ASC`,
          [ctx.companyId, input.sourceDocEntry]
        );
        const items: SifenCanonicalItemInput[] = lineRes.rows.map((l) => {
          const lineSub = ErpDecimal.from(String(l.line_total_doc ?? '0'), 2).round(2);
          const lineTax = ErpDecimal.from(String(l.tax_amount_doc ?? '0'), 2).round(2);
          const lineTot = lineSub.add(lineTax).round(2);
          return {
            lineNum: Number(l.line_num),
            itemCode: String(l.item_code || `NCE-${l.line_num}`),
            description: String(l.description),
            sifenUomCode: String(l.sifen_uom ?? '77'),
            uomLabel: 'UNI',
            ncmCode: l.ncm_code ? String(l.ncm_code) : null,
            quantity: String(l.quantity),
            unitPrice: String(l.unit_price),
            taxRatePct: normalizeTaxRate(l.tax_rate_pct),
            lineSubtotal: lineSub.toFixed(2),
            lineTax: lineTax.toFixed(2),
            lineTotal: lineTot.toFixed(2),
          };
        });

        let parentCdc: string | null = null;
        let parentTim = issuerData.timbradoNumber;
        let parentEst = voucher.est;
        let parentPun = voucher.pun;
        let parentNum = voucher.num7;
        let parentDate = isoDate(cm.posting_date);
        if (cm.base_doc_entry) {
          const pSif = await client.query(
            `SELECT cdc_44 FROM sifen_documents
             WHERE company_id = $1 AND source_module = 'MOD05' AND source_obj_type = 13 AND source_doc_entry = $2 LIMIT 1`,
            [ctx.companyId, Number(cm.base_doc_entry)]
          );
          parentCdc = pSif.rows[0]?.cdc_44 ? String(pSif.rows[0].cdc_44) : null;
          const pInv = await client.query(
            `SELECT doc_num, timbrado_number, py_voucher_number, posting_date
             FROM sls_invoices WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
            [ctx.companyId, Number(cm.base_doc_entry)]
          );
          if (pInv.rows.length) {
            const pVouch = splitVoucherParts(
              pInv.rows[0].py_voucher_number ? String(pInv.rows[0].py_voucher_number) : null,
              Number(pInv.rows[0].doc_num)
            );
            parentTim = pInv.rows[0].timbrado_number
              ? String(pInv.rows[0].timbrado_number)
              : parentTim;
            parentEst = pVouch.est;
            parentPun = pVouch.pun;
            parentNum = pVouch.num7;
            parentDate = isoDate(pInv.rows[0].posting_date);
          }
        }

        const issueDate = isoDate(cm.tax_date ?? cm.posting_date);
        canonical = {
          environment: env,
          idCsc,
          csc,
          header: {
            docTypeCode: 'NCE',
            timbradoNumber: issuerData.timbradoNumber,
            timbradoValidFrom: issuerData.timbradoValidFrom,
            establishmentCode: voucher.est,
            emissionPointCode: voucher.pun,
            docNumber: voucher.num7,
            serieNum: input.seriesCode ?? null,
            issueTimestamp: `${issueDate}T12:00:00`,
            emissionType,
          },
          operation: {
            tipTra: String(cm.doc_type) === 'SERVICE' ? 2 : 1,
            tImp: 1,
            currencyCode: String(cm.currency_code ?? 'PYG').trim(),
            exchangeRate: String(cm.exchange_rate ?? '1'),
            saleCondition: 'CONTADO',
          },
          issuer: issuerData.issuer,
          recipient,
          items,
          ncde: {
            iMotEmi: input.ncdeReasonCode ?? 2,
            dDesMotEmi:
              input.ncdeReasonLabel ??
              String(cm.credit_reason ?? cm.remarks ?? 'Devolución / Bonificación'),
          },
          associatedDe: parentCdc
            ? { iTipDocAso: 1, dCdCDERef: parentCdc }
            : {
                iTipDocAso: 2,
                dNTimDI: parentTim,
                dEstDocAso: parentEst,
                dPExpDocAso: parentPun,
                dNumDocAso: parentNum,
                dFecEmiDI: parentDate,
              },
        };
      } else if (input.sourceModule === 'MOD06' && input.sourceObjType === 18) {
        const purRes = await client.query(
          `SELECT * FROM pur_invoices WHERE company_id = $1 AND doc_entry = $2 LIMIT 1`,
          [ctx.companyId, input.sourceDocEntry]
        );
        if (!purRes.rows.length) {
          throw new SifenApiError(404, 'SIFEN_SOURCE_NOT_FOUND', `Factura/Autofactura Compra #${input.sourceDocEntry} no encontrada.`);
        }
        const pur = purRes.rows[0];
        if (String(pur.py_voucher_type ?? 'FACTURA') !== 'AUTOFACTURA') {
          throw new SifenApiError(
            422,
            'SIFEN_AFE_REQUIRES_AUTOFACTURA',
            'Solo documentos de compra tipo AUTOFACTURA generan DE AFE (4).'
          );
        }
        if (String(pur.doc_status) === 'CANCELLED') {
          throw new SifenApiError(409, 'SIFEN_SOURCE_CANCELLED', 'No se puede emitir AFE para un documento anulado.');
        }
        resolvedDocType = 'AFE';
        const issuerData = await this.resolveIssuerAndTimbrado(
          client,
          ctx,
          'AFE',
          pur.vendor_timbrado ? String(pur.vendor_timbrado) : null
        );
        const voucher = splitVoucherParts(
          pur.bp_ref_num ? String(pur.bp_ref_num) : null,
          Number(pur.doc_num)
        );
        const sellerCi = String(pur.autofactura_seller_ci || '0').replace(/\D/g, '') || '0';
        const sellerName = String(pur.autofactura_seller_name || pur.bp_name);
        const sellerAddress = String(pur.autofactura_seller_address || 'Paraguay');

        const lineRes = await client.query(
          `SELECT l.*, COALESCE(i.sifen_uom_code, '77') AS sifen_uom, i.ncm_code
           FROM pur_invoice_lines l
           LEFT JOIN inv_items i ON i.company_id = l.company_id AND i.item_code = l.item_code
           WHERE l.company_id = $1 AND l.doc_entry = $2 ORDER BY l.line_num ASC`,
          [ctx.companyId, input.sourceDocEntry]
        );
        const items: SifenCanonicalItemInput[] = lineRes.rows.map((l) => {
          const lineSub = ErpDecimal.from(String(l.line_subtotal_lc ?? '0'), 2).round(2);
          const lineTax = ErpDecimal.from(String(l.line_vat_lc ?? '0'), 2).round(2);
          const lineTot = lineSub.add(lineTax).round(2);
          return {
            lineNum: Number(l.line_num),
            itemCode: String(l.item_code || `AFE-${l.line_num}`),
            description: String(l.description),
            sifenUomCode: String(l.sifen_uom ?? '77'),
            uomLabel: 'UNI',
            ncmCode: l.ncm_code ? String(l.ncm_code) : null,
            quantity: String(l.quantity),
            unitPrice: String(l.unit_price_lc),
            taxRatePct: normalizeTaxRate(l.tax_rate_pct),
            lineSubtotal: lineSub.toFixed(2),
            lineTax: lineTax.toFixed(2),
            lineTotal: lineTot.toFixed(2),
          };
        });

        const afeAssociatedDe: SifenCanonicalDeInput['associatedDe'] =
          input.associatedDe ??
          (env === 'OFFLINE_VALIDATED'
            ? {
                iTipDocAso: 3,
                iTipCons: 1,
                dNumCons: `1000${String(pur.doc_num ?? 1).padStart(7, '0')}`.slice(0, 11),
                dNumControl: `99${String(ctx.companyId).padStart(6, '0')}`.slice(0, 8),
              }
            : undefined);

        const issueDate = isoDate(pur.tax_date ?? pur.posting_date);
        canonical = {
          environment: env,
          idCsc,
          csc,
          header: {
            docTypeCode: 'AFE',
            timbradoNumber: issuerData.timbradoNumber,
            timbradoValidFrom: issuerData.timbradoValidFrom,
            establishmentCode: voucher.est,
            emissionPointCode: voucher.pun,
            docNumber: voucher.num7,
            serieNum: input.seriesCode ?? null,
            issueTimestamp: `${issueDate}T12:00:00`,
            emissionType,
          },
          operation: {
            tipTra: 1,
            tImp: 1,
            currencyCode: String(pur.currency_code ?? 'PYG').trim(),
            exchangeRate: String(pur.exchange_rate ?? '1'),
            saleCondition: 'CONTADO',
          },
          issuer: issuerData.issuer,
          recipient: {
            natRec: 1,
            tiOpe: 2,
            countryCode: 'PRY',
            tiContRec: issuerData.issuer.tipCont ?? 2,
            ruc: issuerData.issuer.ruc,
            name: issuerData.issuer.legalName,
            address: issuerData.issuer.address,
            departmentCode: issuerData.issuer.departmentCode,
            departmentName: issuerData.issuer.departmentName,
            cityCode: issuerData.issuer.cityCode,
            cityName: issuerData.issuer.cityName,
          },
          items,
          afe: {
            iNatVen: 1,
            dDesNatVen: 'No contribuyente',
            iTipIDVen: 1,
            dNumIDVen: sellerCi,
            dNomVen: sellerName,
            dDirVen: sellerAddress,
            cDepVen: issuerData.issuer.departmentCode,
            dDesDepVen: issuerData.issuer.departmentName,
          },
          associatedDe: afeAssociatedDe,
        };
      } else if (input.sourceModule === 'MOD09' && input.sourceObjType === 67) {
        const remRes = await client.query(
          `SELECT * FROM inv_py_remision_notes WHERE company_id = $1 AND remision_id = $2 LIMIT 1`,
          [ctx.companyId, input.sourceDocEntry]
        );
        if (!remRes.rows.length) {
          throw new SifenApiError(404, 'SIFEN_SOURCE_NOT_FOUND', `Nota de Remisión #${input.sourceDocEntry} no encontrada.`);
        }
        const rem = remRes.rows[0];
        if (String(rem.status) === 'ANULADA') {
          throw new SifenApiError(409, 'SIFEN_SOURCE_CANCELLED', 'No se puede emitir DE NRE para una remisión anulada.');
        }
        resolvedDocType = 'NRE';
        const issuerData = await this.resolveIssuerAndTimbrado(
          client,
          ctx,
          'NRE',
          rem.timbrado_number ? String(rem.timbrado_number) : null
        );
        const voucher = splitVoucherParts(
          rem.remision_number ? String(rem.remision_number) : null,
          Number(rem.remision_id)
        );
        const recipient = rem.recipient_bp_id
          ? await this.resolveRecipientInTx(
              client,
              ctx.companyId,
              Number(rem.recipient_bp_id),
              String(rem.recipient_name || issuerData.issuer.legalName),
              rem.recipient_tax_id ? String(rem.recipient_tax_id) : null
            )
          : {
              natRec: 1 as const,
              tiOpe: 1 as const,
              countryCode: 'PRY',
              tiContRec: 2 as const,
              ruc: issuerData.issuer.ruc,
              name: String(rem.recipient_name || issuerData.issuer.legalName),
              address: String(rem.dest_address || issuerData.issuer.address),
            };

        const lineRes = await client.query(
          `SELECT * FROM inv_py_remision_lines
           WHERE company_id = $1 AND remision_id = $2 ORDER BY line_num ASC`,
          [ctx.companyId, input.sourceDocEntry]
        );
        const items: SifenCanonicalItemInput[] = lineRes.rows.map((l) => ({
          lineNum: Number(l.line_num),
          itemCode: String(l.item_code),
          description: String(l.description),
          sifenUomCode: String(l.sifen_uom_code ?? '77'),
          uomLabel: String(l.uom_code ?? 'UNI'),
          ncmCode: l.ncm_code ? String(l.ncm_code) : null,
          quantity: String(l.quantity),
          unitPrice: '0',
          taxRatePct: 0,
          lineSubtotal: '0',
          lineTax: '0',
          lineTotal: '0',
        }));

        const mappedReason = mapRemisionReasonCodeToSifen(
          rem.reason_code ? String(rem.reason_code) : null
        );
        const issueDate = isoDate(rem.issue_date);
        const cDepSal = Number(rem.origin_department_code ?? 1);
        const cDepEnt = Number(rem.dest_department_code ?? 1);

        canonical = {
          environment: env,
          idCsc,
          csc,
          header: {
            docTypeCode: 'NRE',
            timbradoNumber: issuerData.timbradoNumber,
            timbradoValidFrom: issuerData.timbradoValidFrom,
            establishmentCode: voucher.est,
            emissionPointCode: voucher.pun,
            docNumber: voucher.num7,
            serieNum: input.seriesCode ?? null,
            issueTimestamp: `${issueDate}T12:00:00`,
            emissionType,
          },
          operation: {
            currencyCode: 'PYG',
          },
          issuer: issuerData.issuer,
          recipient,
          items,
          nre: {
            iMotEmiNR: mappedReason.code,
            dDesMotEmiNR: mappedReason.label,
            iRespEmiNR: 1,
            dFecEm: issueDate,
            dFecIniTras: isoDate(rem.transfer_start_date),
            dFecFinTras: isoDate(rem.transfer_end_date),
            dDirLocSal: String(rem.origin_address),
            cDepSal,
            dDesDepSal: getDeptName(cDepSal),
            dDirLocEnt: String(rem.dest_address),
            cDepEnt,
            dDesDepEnt: getDeptName(cDepEnt),
            driverDocNumber: String(rem.driver_doc_number),
            driverName: String(rem.driver_name),
            vehiclePlate: String(rem.vehicle_plate),
            trailerPlate: rem.trailer_plate ? String(rem.trailer_plate) : null,
            carrierTaxId: rem.carrier_tax_id ? String(rem.carrier_tax_id) : null,
            carrierName: rem.carrier_name ? String(rem.carrier_name) : null,
          },
        };
      } else {
        throw new SifenApiError(
          422,
          'SIFEN_UNSUPPORTED_SOURCE',
          `Origen (${input.sourceModule}, ObjType ${input.sourceObjType}) no soportado para emisión SIFEN.`
        );
      }

      if (!canonical.items.length) {
        throw new SifenApiError(
          422,
          'SIFEN_EMPTY_ITEMS',
          'El documento origen no contiene líneas para construir <gCamItem>.'
        );
      }

      const signed = signAndFinalizeSifenDeV150(canonical, certPem, keyPem, {
        runXmllint: true,
      });
      if (!signed.validationReport.ok) {
        throw new SifenApiError(
          422,
          'SIFEN_VALIDATION_FAILED',
          `Validación v150 fallida: ${signed.validationReport.errors.join(' | ')}`,
          { validationReport: signed.validationReport }
        );
      }

      const docStatus: SifenDocStatus =
        emissionType === 2 ? 'CONTINGENCY_PENDING' : 'SIGNED_OFFLINE';
      const issueTs = canonical.header.issueTimestamp;
      const contingencyDeadline =
        emissionType === 2
          ? new Date(Date.now() + 72 * 3600 * 1000).toISOString()
          : null;
      const recipientTaxId =
        canonical.recipient.natRec === 1
          ? canonical.recipient.ruc ?? null
          : canonical.recipient.numIdRec ?? null;
      const voucherFull = `${canonical.header.establishmentCode}-${canonical.header.emissionPointCode}-${canonical.header.docNumber}`;

      // Enlazar CDC en tabla fuente + Libro RG 90 cuando aplica
      let rg90Synced = false;
      if (input.sourceModule === 'MOD05' && input.sourceObjType === 13) {
        await client.query(
          `UPDATE sls_invoices SET edocument_uuid = $3, edocument_status = 'PENDING'
           WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, input.sourceDocEntry, signed.cdc44]
        );
        const rgUpd = await client.query(
          `UPDATE fin_py_rg90_ledger SET cdc_44 = $3
           WHERE company_id = $1 AND book_type = 'VENTAS'
             AND (source_doc_entry = $2 OR voucher_number = $4)`,
          [ctx.companyId, input.sourceDocEntry, signed.cdc44, voucherFull]
        );
        rg90Synced = Boolean(rgUpd.rowCount && rgUpd.rowCount > 0);
      } else if (input.sourceModule === 'MOD05' && input.sourceObjType === 14) {
        await client.query(
          `UPDATE sls_credit_memos SET edocument_uuid = $3, edocument_status = 'PENDING'
           WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, input.sourceDocEntry, signed.cdc44]
        );
        const rgUpd = await client.query(
          `UPDATE fin_py_rg90_ledger SET cdc_44 = $3
           WHERE company_id = $1 AND book_type = 'VENTAS' AND voucher_number = $2`,
          [ctx.companyId, voucherFull, signed.cdc44]
        );
        rg90Synced = Boolean(rgUpd.rowCount && rgUpd.rowCount > 0);
      } else if (input.sourceModule === 'MOD06' && input.sourceObjType === 18) {
        await client.query(
          `UPDATE pur_invoices SET edocument_uuid = $3, edocument_status = 'PENDING'
           WHERE company_id = $1 AND doc_entry = $2`,
          [ctx.companyId, input.sourceDocEntry, signed.cdc44]
        );
        const rgUpd = await client.query(
          `UPDATE fin_py_rg90_ledger SET cdc_44 = $3
           WHERE company_id = $1 AND book_type = 'COMPRAS' AND source_doc_entry = $2`,
          [ctx.companyId, input.sourceDocEntry, signed.cdc44]
        );
        rg90Synced = Boolean(rgUpd.rowCount && rgUpd.rowCount > 0);
      } else if (input.sourceModule === 'MOD09' && input.sourceObjType === 67) {
        await client.query(
          `UPDATE inv_py_remision_notes SET edocument_uuid = $3, edocument_status = 'PENDING'
           WHERE company_id = $1 AND remision_id = $2`,
          [ctx.companyId, input.sourceDocEntry, signed.cdc44]
        );
      }

      const dRedonVal = readXmlTagValue(signed.xmlSigned, 'dRedon') ?? '0';
      const dTotalGsVal = readXmlTagValue(signed.xmlSigned, 'dTotalGs');
      const totalGsNumeric =
        dTotalGsVal ??
        (canonical.operation.currencyCode === 'PYG' ? signed.totalOpeStr : null);
      const seriesCodeClean = canonical.header.serieNum?.trim().toUpperCase() || null;

      const ins = await client.query(
        `INSERT INTO sifen_documents (
           company_id, source_module, source_obj_type, source_doc_entry,
           doc_type_code, i_ti_de, timbrado_number, voucher_number, series_code,
           cdc_44, security_code, emission_type, issue_timestamp, contingency_deadline_at,
           recipient_tax_id, recipient_name, currency_code, exchange_rate,
           total_ope_lc, total_iva_lc, d_redon, total_gs, auto_emitted,
           item_count, status,
           xml_unsigned, xml_signed, digest_value, qr_url,
           validation_ok, validation_report, rg90_synced, created_by, updated_at
         ) VALUES (
           $1, $2, $3, $4,
           $5, $6, $7, $8, $9,
           $10, $11, $12, $13::TIMESTAMPTZ, $14::TIMESTAMPTZ,
           $15, $16, $17, $18,
           $19, $20, $21, $22, $23,
           $24, $25,
           $26, $27, $28, $29,
           $30, $31::JSONB, $32, $33, NOW()
         )
         ON CONFLICT (company_id, source_module, source_obj_type, source_doc_entry) DO UPDATE SET
           doc_type_code = EXCLUDED.doc_type_code,
           i_ti_de = EXCLUDED.i_ti_de,
           timbrado_number = EXCLUDED.timbrado_number,
           voucher_number = EXCLUDED.voucher_number,
           series_code = EXCLUDED.series_code,
           cdc_44 = EXCLUDED.cdc_44,
           security_code = EXCLUDED.security_code,
           emission_type = EXCLUDED.emission_type,
           issue_timestamp = EXCLUDED.issue_timestamp,
           contingency_deadline_at = EXCLUDED.contingency_deadline_at,
           recipient_tax_id = EXCLUDED.recipient_tax_id,
           recipient_name = EXCLUDED.recipient_name,
           currency_code = EXCLUDED.currency_code,
           exchange_rate = EXCLUDED.exchange_rate,
           total_ope_lc = EXCLUDED.total_ope_lc,
           total_iva_lc = EXCLUDED.total_iva_lc,
           d_redon = EXCLUDED.d_redon,
           total_gs = EXCLUDED.total_gs,
           auto_emitted = EXCLUDED.auto_emitted,
           item_count = EXCLUDED.item_count,
           status = EXCLUDED.status,
           xml_unsigned = EXCLUDED.xml_unsigned,
           xml_signed = EXCLUDED.xml_signed,
           digest_value = EXCLUDED.digest_value,
           qr_url = EXCLUDED.qr_url,
           validation_ok = EXCLUDED.validation_ok,
           validation_report = EXCLUDED.validation_report,
           rg90_synced = EXCLUDED.rg90_synced,
           updated_at = NOW()
         RETURNING *`,
        [
          ctx.companyId,
          input.sourceModule,
          input.sourceObjType,
          input.sourceDocEntry,
          resolvedDocType,
          signed.iTiDE,
          canonical.header.timbradoNumber,
          voucherFull,
          seriesCodeClean,
          signed.cdc44,
          signed.securityCode,
          emissionType,
          `${issueTs}-03:00`,
          contingencyDeadline,
          recipientTaxId,
          canonical.recipient.name,
          canonical.operation.currencyCode,
          canonical.operation.exchangeRate ?? '1',
          signed.totalOpeStr,
          signed.totalIvaStr,
          dRedonVal,
          totalGsNumeric,
          Boolean(input.autoEmitted),
          canonical.items.length,
          docStatus,
          signed.xmlUnsigned,
          signed.xmlSigned,
          signed.digestValue,
          signed.qrUrl,
          signed.validationReport.ok,
          JSON.stringify(signed.validationReport),
          rg90Synced,
          ctx.userId,
        ]
      );

      return this.mapDocumentRow(ins.rows[0], true);
    });
  }

  async listDocuments(
    ctx: Mod02Context,
    filters?: { docTypeCode?: SifenDocTypeCode; status?: SifenDocStatus }
  ): Promise<SifenDocumentDto[]> {
    await this.ensureSifenSchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const conds = ['company_id = $1'];
      const vals: unknown[] = [ctx.companyId];
      if (filters?.docTypeCode) {
        vals.push(filters.docTypeCode);
        conds.push(`doc_type_code = $${vals.length}`);
      }
      if (filters?.status) {
        vals.push(filters.status);
        conds.push(`status = $${vals.length}`);
      }
      const res = await client.query(
        `SELECT * FROM sifen_documents WHERE ${conds.join(' AND ')} ORDER BY sifen_doc_id DESC LIMIT 100`,
        vals
      );
      return res.rows.map((r) => this.mapDocumentRow(r, false));
    });
  }

  async getDocument(ctx: Mod02Context, sifenDocId: number): Promise<SifenDocumentDto> {
    await this.ensureSifenSchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sifen_documents WHERE company_id = $1 AND sifen_doc_id = $2 LIMIT 1`,
        [ctx.companyId, sifenDocId]
      );
      if (!res.rows.length) {
        throw new SifenApiError(404, 'SIFEN_DOC_NOT_FOUND', `Documento Electrónico #${sifenDocId} no encontrado.`);
      }
      return this.mapDocumentRow(res.rows[0], true);
    });
  }

  async renderKudePdf(ctx: Mod02Context, sifenDocId: number): Promise<{ pdf: Buffer; doc: SifenDocumentDto }> {
    const doc = await this.getDocument(ctx, sifenDocId);
    const cfg = await this.getConfig(ctx);
    const kudeInput = extractKudeInputFromXml(doc.xmlSigned ?? '', {
      docTypeCode: doc.docTypeCode,
      environment: cfg.environment,
      timbradoNumber: doc.timbradoNumber,
      voucherNumber: doc.voucherNumber,
      cdc44: doc.cdc44,
      qrUrl: doc.qrUrl,
      digestValue: doc.digestValue,
      status: doc.status,
      recipientTaxId: doc.recipientTaxId,
      recipientName: doc.recipientName,
      currencyCode: doc.currencyCode,
    });
    return { pdf: buildSifenKudePdf(kudeInput), doc };
  }

  async packageBatch(
    ctx: Mod02Context,
    input?: { sifenDocIds?: number[] }
  ): Promise<SifenBatchDto> {
    await this.ensureSifenSchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cfgRes = await client.query(
        `SELECT environment FROM sifen_company_configs WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      const env: SifenEnvironment =
        (cfgRes.rows[0]?.environment as SifenEnvironment) ?? 'OFFLINE_VALIDATED';

      const requestedIds = input?.sifenDocIds?.filter((n) => Number.isFinite(n) && n > 0) ?? [];
      if (requestedIds.length > 50) {
        throw new SifenApiError(
          422,
          'SIFEN_BATCH_MAX_50',
          'Por norma DNIT SIFEN, cada lote puede contener como máximo 50 Documentos Electrónicos.'
        );
      }

      const docsRes = requestedIds.length
        ? await client.query(
            `SELECT * FROM sifen_documents
             WHERE company_id = $1 AND sifen_doc_id = ANY($2::bigint[])
               AND status IN ('SIGNED_OFFLINE', 'CONTINGENCY_PENDING')
             ORDER BY sifen_doc_id ASC FOR UPDATE`,
            [ctx.companyId, requestedIds]
          )
        : await client.query(
            `SELECT * FROM sifen_documents
             WHERE company_id = $1 AND status IN ('SIGNED_OFFLINE', 'CONTINGENCY_PENDING')
             ORDER BY sifen_doc_id ASC LIMIT 50 FOR UPDATE`,
            [ctx.companyId]
          );

      if (!docsRes.rows.length) {
        throw new SifenApiError(
          422,
          'SIFEN_NO_PENDING_DOCS_FOR_BATCH',
          'No existen Documentos Electrónicos pendientes de empaquetado para formar un lote.'
        );
      }

      const batchCode = `LOTE-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      const signedXmls = docsRes.rows.map((d) => String(d.xml_signed));
      const { rLoteDeXml } = buildSifenBatchSoapEnvelope({
        batchIdNum: 1,
        signedRDeXmls: signedXmls,
      });

      const zipBuf = buildPkzipSingleFileBuffer(
        `${batchCode}.xml`,
        Buffer.from(rLoteDeXml, 'utf8')
      );
      const zipBase64 = zipBuf.toString('base64');
      const zipSha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');

      const ins = await client.query(
        `INSERT INTO sifen_batches (
           company_id, batch_code, environment, doc_count,
           zip_base64_payload, zip_sha256, soap_envelope_xml, status, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, '', 'PACKAGED_OFFLINE', $7)
         RETURNING *`,
        [
          ctx.companyId,
          batchCode,
          env,
          docsRes.rows.length,
          zipBase64,
          zipSha256,
          ctx.userId,
        ]
      );
      const batchId = Number(ins.rows[0].batch_id);
      const soapEnvelopeXml = finalizeSifenBatchSoapXml(batchId, zipBase64);

      const updBatch = await client.query(
        `UPDATE sifen_batches SET soap_envelope_xml = $3 WHERE company_id = $1 AND batch_id = $2 RETURNING *`,
        [ctx.companyId, batchId, soapEnvelopeXml]
      );

      const docIds = docsRes.rows.map((d) => Number(d.sifen_doc_id));
      await client.query(
        `UPDATE sifen_documents
         SET status = 'QUEUED_BATCH', batch_id = $3, updated_at = NOW()
         WHERE company_id = $1 AND sifen_doc_id = ANY($2::bigint[])`,
        [ctx.companyId, docIds, batchId]
      );

      return this.mapBatchRow(updBatch.rows[0], true);
    });
  }

  async registerEvent(
    ctx: Mod02Context,
    input: {
      eventType: SifenEventType;
      sifenDocId?: number | null;
      cdc44?: string | null;
      reason: string;
      timbradoNumber?: string | null;
      establishmentCode?: string | null;
      emissionPointCode?: string | null;
      docNumberFrom?: string | null;
      docNumberTo?: string | null;
      docTypeCode?: SifenDocTypeCode | null;
      receptorName?: string | null;
      receptorRuc?: string | null;
    }
  ): Promise<SifenEventDto> {
    await this.ensureSifenSchemaInitialized();
    const reason = input.reason?.trim() ?? '';
    if (reason.length < 3) {
      throw new SifenApiError(
        422,
        'SIFEN_EVENT_REASON_REQUIRED',
        'Debe especificar un motivo descriptivo (mín. 3 caracteres) para firmar el evento SIFEN.'
      );
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const cfgRes = await client.query(
        `SELECT cert_pem_encrypted, key_pem_encrypted FROM sifen_company_configs WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      const cfg = cfgRes.rows[0];
      if (!cfg?.cert_pem_encrypted || !cfg?.key_pem_encrypted) {
        throw new SifenApiError(
          422,
          'SIFEN_CERT_NOT_CONFIGURED',
          'Configure un certificado digital antes de firmar eventos SIFEN.'
        );
      }
      const certPem = decryptVaultSecret(String(cfg.cert_pem_encrypted));
      const keyPem = decryptVaultSecret(String(cfg.key_pem_encrypted));

      let targetDoc: Record<string, unknown> | null = null;
      if (input.sifenDocId || input.cdc44) {
        const dRes = input.sifenDocId
          ? await client.query(
              `SELECT * FROM sifen_documents WHERE company_id = $1 AND sifen_doc_id = $2 FOR UPDATE`,
              [ctx.companyId, input.sifenDocId]
            )
          : await client.query(
              `SELECT * FROM sifen_documents WHERE company_id = $1 AND cdc_44 = $2 FOR UPDATE`,
              [ctx.companyId, input.cdc44]
            );
        targetDoc = dRes.rows[0] ?? null;
      }

      if (input.eventType === 'CANCELACION') {
        if (!targetDoc) {
          throw new SifenApiError(
            404,
            'SIFEN_DOC_NOT_FOUND',
            'Debe indicar un Documento Electrónico existente para registrar el evento de Cancelación.'
          );
        }
        const iTiDe = Number(targetDoc.i_ti_de);
        const maxHours = iTiDe === 1 ? 48 : 168;
        const issuedMs = new Date(String(targetDoc.issue_timestamp)).getTime();
        const elapsedHours = (Date.now() - issuedMs) / 3_600_000;
        if (elapsedHours > maxHours) {
          throw new SifenApiError(
            422,
            'SIFEN_CANCEL_WINDOW_EXPIRED',
            `Plazo legal de cancelación SIFEN expirado (${maxHours} hs desde la emisión del DE ${SIFEN_ITIDE_MAP[String(targetDoc.doc_type_code) as SifenDocTypeCode]?.dDesTiDE ?? ''}). Emita una Nota de Crédito (NCE).`
          );
        }
      }

      const nextEvtSeq = await client.query(
        `SELECT COALESCE(MAX(event_id), 0)::BIGINT + 1 AS next_id FROM sifen_events`
      );
      const evtNum = Number(nextEvtSeq.rows[0].next_id);
      const cdc44 = targetDoc ? String(targetDoc.cdc_44) : input.cdc44 ?? null;

      const signedEvt = generateSifenEventXmlV150(
        {
          eventIdNum: evtNum,
          eventType: input.eventType,
          cdc44,
          reason,
          issueTimestamp: new Date().toISOString().slice(0, 19),
          timbradoNumber:
            input.timbradoNumber ??
            (targetDoc ? String(targetDoc.timbrado_number) : null),
          establishmentCode: input.establishmentCode,
          emissionPointCode: input.emissionPointCode,
          docNumberFrom: input.docNumberFrom,
          docNumberTo: input.docNumberTo,
          docTypeCode:
            input.docTypeCode ??
            (targetDoc ? (String(targetDoc.doc_type_code) as SifenDocTypeCode) : null),
          receptorName:
            input.receptorName ??
            (targetDoc ? String(targetDoc.recipient_name) : null),
          receptorRuc:
            input.receptorRuc ??
            (targetDoc?.recipient_tax_id ? String(targetDoc.recipient_tax_id) : null),
          totalGs:
            targetDoc?.total_gs !== null && targetDoc?.total_gs !== undefined
              ? String(targetDoc.total_gs)
              : targetDoc?.total_ope_lc
                ? String(targetDoc.total_ope_lc)
                : null,
        },
        certPem,
        keyPem
      );

      const ins = await client.query(
        `INSERT INTO sifen_events (
           company_id, sifen_doc_id, cdc_44, event_type, reason,
           event_xml_signed, payload_json, status, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::JSONB, 'SIGNED_OFFLINE', $8)
         RETURNING *`,
        [
          ctx.companyId,
          targetDoc ? Number(targetDoc.sifen_doc_id) : null,
          cdc44,
          input.eventType,
          reason,
          signedEvt.xmlSigned,
          JSON.stringify({ digestValue: signedEvt.digestValue }),
          ctx.userId,
        ]
      );

      if (targetDoc && input.eventType === 'CANCELACION') {
        const sDocId = Number(targetDoc.sifen_doc_id);
        await client.query(
          `UPDATE sifen_documents SET status = 'CANCELLED', updated_at = NOW()
           WHERE company_id = $1 AND sifen_doc_id = $2`,
          [ctx.companyId, sDocId]
        );
        if (String(targetDoc.source_module) === 'MOD05' && Number(targetDoc.source_obj_type) === 13) {
          await client.query(
            `UPDATE sls_invoices SET edocument_status = 'CANCELLED'
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(targetDoc.source_doc_entry)]
          );
          await client.query(
            `UPDATE fin_py_rg90_ledger SET status = 'ANULADO'
             WHERE company_id = $1 AND cdc_44 = $2`,
            [ctx.companyId, cdc44]
          );
        } else if (String(targetDoc.source_module) === 'MOD05' && Number(targetDoc.source_obj_type) === 14) {
          await client.query(
            `UPDATE sls_credit_memos SET edocument_status = 'CANCELLED'
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(targetDoc.source_doc_entry)]
          );
          await client.query(
            `UPDATE fin_py_rg90_ledger SET status = 'ANULADO'
             WHERE company_id = $1 AND cdc_44 = $2`,
            [ctx.companyId, cdc44]
          );
        } else if (String(targetDoc.source_module) === 'MOD06' && Number(targetDoc.source_obj_type) === 18) {
          await client.query(
            `UPDATE pur_invoices SET edocument_status = 'CANCELLED'
             WHERE company_id = $1 AND doc_entry = $2`,
            [ctx.companyId, Number(targetDoc.source_doc_entry)]
          );
          await client.query(
            `UPDATE fin_py_rg90_ledger SET status = 'ANULADO'
             WHERE company_id = $1 AND cdc_44 = $2`,
            [ctx.companyId, cdc44]
          );
        } else if (String(targetDoc.source_module) === 'MOD09' && Number(targetDoc.source_obj_type) === 67) {
          await client.query(
            `UPDATE inv_py_remision_notes SET edocument_status = 'CANCELLED'
             WHERE company_id = $1 AND remision_id = $2`,
            [ctx.companyId, Number(targetDoc.source_doc_entry)]
          );
        }
      } else if (targetDoc && input.eventType === 'INUTILIZACION') {
        await client.query(
          `UPDATE sifen_documents SET status = 'INUTILIZED', updated_at = NOW()
           WHERE company_id = $1 AND sifen_doc_id = $2`,
          [ctx.companyId, Number(targetDoc.sifen_doc_id)]
        );
      }

      return this.mapEventRow(ins.rows[0], true);
    });
  }

  async listBatches(ctx: Mod02Context): Promise<SifenBatchDto[]> {
    await this.ensureSifenSchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sifen_batches WHERE company_id = $1 ORDER BY batch_id DESC LIMIT 50`,
        [ctx.companyId]
      );
      return res.rows.map((r) => this.mapBatchRow(r, false));
    });
  }

  async listEvents(ctx: Mod02Context, sifenDocId?: number): Promise<SifenEventDto[]> {
    await this.ensureSifenSchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = sifenDocId
        ? await client.query(
            `SELECT * FROM sifen_events WHERE company_id = $1 AND sifen_doc_id = $2 ORDER BY event_id DESC LIMIT 100`,
            [ctx.companyId, sifenDocId]
          )
        : await client.query(
            `SELECT * FROM sifen_events WHERE company_id = $1 ORDER BY event_id DESC LIMIT 100`,
            [ctx.companyId]
          );
      return res.rows.map((r) => this.mapEventRow(r, false));
    });
  }

  async getMonitorSummary(ctx: Mod02Context): Promise<SifenMonitorSummaryDto> {
    await this.ensureSifenSchemaInitialized();
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const docs = await client.query(
        `SELECT doc_type_code, status, COUNT(*)::INT AS cnt
         FROM sifen_documents
         WHERE company_id = $1
         GROUP BY doc_type_code, status`,
        [ctx.companyId]
      );
      const batchRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM sifen_batches WHERE company_id = $1`,
        [ctx.companyId]
      );
      const evtRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM sifen_events WHERE company_id = $1`,
        [ctx.companyId]
      );
      const inboxRes = await client.query(
        `SELECT COUNT(*)::INT AS cnt FROM sifen_inbox_documents WHERE company_id = $1`,
        [ctx.companyId]
      );

      const byDocType: Record<SifenDocTypeCode, number> = {
        FE: 0,
        AFE: 0,
        NCE: 0,
        NDE: 0,
        NRE: 0,
      };
      let totalCount = 0;
      let signedOfflineCount = 0;
      let contingencyPendingCount = 0;
      let queuedBatchCount = 0;
      let approvedCount = 0;
      let cancelledCount = 0;

      for (const row of docs.rows) {
        const cnt = Number(row.cnt);
        const dt = String(row.doc_type_code) as SifenDocTypeCode;
        const st = String(row.status) as SifenDocStatus;
        totalCount += cnt;
        if (dt in byDocType) byDocType[dt] += cnt;
        if (st === 'SIGNED_OFFLINE') signedOfflineCount += cnt;
        if (st === 'CONTINGENCY_PENDING') contingencyPendingCount += cnt;
        if (st === 'QUEUED_BATCH') queuedBatchCount += cnt;
        if (st === 'APPROVED') approvedCount += cnt;
        if (st === 'CANCELLED') cancelledCount += cnt;
      }

      return {
        totalCount,
        signedOfflineCount,
        contingencyPendingCount,
        queuedBatchCount,
        approvedCount,
        cancelledCount,
        byDocType,
        batchesCount: Number(batchRes.rows[0]?.cnt ?? 0),
        eventsCount: Number(evtRes.rows[0]?.cnt ?? 0),
        inboxCount: Number(inboxRes.rows[0]?.cnt ?? 0),
      };
    });
  }

  private mapInboxRow(r: Record<string, unknown>): SifenInboxDocumentDto {
    const rawReport = (r.validation_report ?? {}) as Partial<SifenValidationReport>;
    return {
      inboxDocId: Number(r.inbox_doc_id),
      companyId: Number(r.company_id),
      cdc44: String(r.cdc_44).trim(),
      docTypeCode: String(r.doc_type_code) as SifenDocTypeCode,
      iTiDE: Number(r.i_ti_de) as 1 | 4 | 5 | 6 | 7,
      issuerRuc: String(r.issuer_ruc),
      issuerName: String(r.issuer_name),
      timbradoNumber: String(r.timbrado_number).trim(),
      voucherNumber: String(r.voucher_number).trim(),
      issueTimestamp: new Date(String(r.issue_timestamp)).toISOString(),
      currencyCode: String(r.currency_code ?? 'PYG'),
      totalOpeLc: String(r.total_ope_lc ?? '0'),
      totalIvaLc: String(r.total_iva_lc ?? '0'),
      totalGs: String(r.total_gs ?? '0'),
      validationOk: Boolean(r.validation_ok),
      validationReport: {
        ok: Boolean(rawReport.ok),
        errors: Array.isArray(rawReport.errors) ? rawReport.errors : [],
        warnings: Array.isArray(rawReport.warnings) ? rawReport.warnings : [],
        checks: rawReport.checks ?? {
          xmlWellFormed: false,
          xmllintPassed: null,
          version150: false,
          cdcValid: false,
          xmlDsigValid: false,
          qrHashValid: null,
          totalsBalanced: false,
          typeGroupsValid: false,
        },
      },
      rg90EntryId: r.rg90_entry_id !== null && r.rg90_entry_id !== undefined ? Number(r.rg90_entry_id) : null,
      linkedPurDocEntry:
        r.linked_pur_doc_entry !== null && r.linked_pur_doc_entry !== undefined
          ? Number(r.linked_pur_doc_entry)
          : null,
      lastEventType: r.last_event_type ? (String(r.last_event_type) as SifenEventType) : null,
      status: String(r.status) as SifenInboxDocumentDto['status'],
      createdAt: new Date(String(r.created_at)).toISOString(),
    };
  }

  /**
   * Auto-emite DE v150 en modo OFFLINE_VALIDATED cuando el comprobante usa un timbrado
   * de tipo ELECTRONICO_SIFEN en Módulo 01 (sin transmisión externa hacia DNIT).
   */
  async autoEmitSifenIfElectronic(
    ctx: Mod02Context,
    input: {
      sourceModule: 'MOD05' | 'MOD06' | 'MOD09';
      sourceObjType: number;
      sourceDocEntry: number;
      docTypeCode?: SifenDocTypeCode;
      timbradoId?: number | null;
      timbradoNumber?: string | null;
    }
  ): Promise<{
    emitted: boolean;
    skipped: boolean;
    reason?: string;
    sifenDoc?: SifenDocumentDto;
  }> {
    try {
      await this.ensureSifenSchemaInitialized();
      if (!input.timbradoId && !input.timbradoNumber) {
        return { emitted: false, skipped: true, reason: 'TIMBRADO_NOT_SPECIFIED' };
      }

      const companyCodeRes = await withMod02CompanyTx(this.pool, ctx, async (client) => {
        const r = await client.query(
          `SELECT company_code FROM adm_companies WHERE company_id = $1 LIMIT 1`,
          [ctx.companyId]
        );
        return r.rows[0]?.company_code ? String(r.rows[0].company_code) : null;
      });
      if (!companyCodeRes) {
        return { emitted: false, skipped: true, reason: 'COMPANY_NOT_FOUND' };
      }

      let isElectronic = false;
      try {
        const m1Client = await getMod01Pool().connect();
        try {
          const m1Comp = await m1Client.query(
            `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
            [companyCodeRes]
          );
          if (m1Comp.rows.length > 0) {
            const m1Cid = Number(m1Comp.rows[0].company_id);
            await m1Client.query('BEGIN');
            await m1Client.query('SET LOCAL ROLE erp_app_user');
            await m1Client.query(`SELECT set_config('app.current_company_id', $1, true)`, [String(m1Cid)]);
            const tRes = input.timbradoId
              ? await m1Client.query(
                  `SELECT timbrado_type FROM adm_py_timbrados
                   WHERE company_id = $1 AND timbrado_id = $2 LIMIT 1`,
                  [m1Cid, input.timbradoId]
                )
              : await m1Client.query(
                  `SELECT timbrado_type FROM adm_py_timbrados
                   WHERE company_id = $1 AND timbrado_number = $2
                   ORDER BY timbrado_id DESC LIMIT 1`,
                  [m1Cid, String(input.timbradoNumber ?? '')]
                );
            await m1Client.query('COMMIT');
            isElectronic = String(tRes.rows[0]?.timbrado_type ?? '') === 'ELECTRONICO_SIFEN';
          }
        } catch {
          await m1Client.query('ROLLBACK').catch(() => {});
        } finally {
          m1Client.release();
        }
      } catch {
        return { emitted: false, skipped: true, reason: 'MOD01_TIMBRADO_UNREACHABLE' };
      }

      if (!isElectronic) {
        return { emitted: false, skipped: true, reason: 'TIMBRADO_NOT_ELECTRONIC' };
      }

      const cfg = await this.getConfig(ctx);
      if (!cfg.hasCertificate) {
        if (cfg.environment === 'OFFLINE_VALIDATED') {
          await this.provisionOfflineTestCertificate(ctx);
        } else {
          return { emitted: false, skipped: true, reason: 'SIFEN_CERT_NOT_CONFIGURED' };
        }
      }

      const sifenDoc = await this.emitDeFromErpDocument(ctx, {
        sourceModule: input.sourceModule,
        sourceObjType: input.sourceObjType,
        sourceDocEntry: input.sourceDocEntry,
        docTypeCode: input.docTypeCode,
        autoEmitted: true,
      });
      return { emitted: true, skipped: false, sifenDoc };
    } catch (err) {
      return {
        emitted: false,
        skipped: true,
        reason: err instanceof Error ? err.message : 'SIFEN_AUTO_EMIT_SKIPPED',
      };
    }
  }

  async listInboxDocuments(
    ctx: Mod02Context,
    limit = 50
  ): Promise<SifenInboxDocumentDto[]> {
    await this.ensureSifenSchemaInitialized();
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const res = await client.query(
        `SELECT * FROM sifen_inbox_documents
         WHERE company_id = $1
         ORDER BY issue_timestamp DESC, inbox_doc_id DESC
         LIMIT $2`,
        [ctx.companyId, safeLimit]
      );
      return res.rows.map((r) => this.mapInboxRow(r));
    });
  }

  async importSupplierDeXml(
    ctx: Mod02Context,
    input: {
      xmlRaw: string;
      syncToRg90?: boolean;
      creditIvaAllocation?: 'DIRECT_TAXABLE' | 'DIRECT_EXEMPT' | 'PROPORTIONAL';
      linkedPurDocEntry?: number | null;
    }
  ): Promise<SifenInboxDocumentDto> {
    await this.ensureSifenSchemaInitialized();
    const xmlRaw = input.xmlRaw?.trim() ?? '';
    if (!xmlRaw) {
      throw new SifenApiError(400, 'SIFEN_INBOX_XML_REQUIRED', 'Debe proporcionar el XML del DE recibido.');
    }

    const parsed = parseSifenDeXmlForInbox(xmlRaw);
    const creditAlloc = input.creditIvaAllocation ?? 'DIRECT_TAXABLE';

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      let rg90EntryId: number | null = null;
      if (input.syncToRg90 !== false && (parsed.docTypeCode === 'FE' || parsed.docTypeCode === 'NCE' || parsed.docTypeCode === 'NDE')) {
        const issueDate = parsed.issueTimestamp.slice(0, 10);
        const [yStr, mStr] = issueDate.split('-');
        const voucherCode =
          parsed.docTypeCode === 'NCE' ? '110' : parsed.docTypeCode === 'NDE' ? '111' : '109';
        const rgRes = await client.query(
          `INSERT INTO fin_py_rg90_ledger (
             company_id, period_year, period_month, book_type, source_type,
             id_type_code, counterparty_tax_id, counterparty_name, voucher_type_code,
             issue_date, timbrado_number, voucher_number,
             gravado_10_lc, iva_10_lc, gravado_5_lc, iva_5_lc, exento_lc, total_lc,
             sale_condition, imputa_iva, imputa_ire, imputa_irp,
             credit_iva_allocation, source_origin, cdc_44, status
           ) VALUES (
             $1, $2, $3, 'COMPRAS', 'SIFEN_INBOX',
             '11', $4, $5, $6,
             $7::DATE, $8, $9,
             $10, $11, $12, $13, $14, $15,
             $16, TRUE, TRUE, FALSE,
             $17, 'SIFEN_INBOX', $18, 'VALIDATED'
           )
           ON CONFLICT (company_id, book_type, timbrado_number, voucher_number, counterparty_tax_id)
           DO UPDATE SET cdc_44 = COALESCE(fin_py_rg90_ledger.cdc_44, EXCLUDED.cdc_44),
                         credit_iva_allocation = EXCLUDED.credit_iva_allocation
           RETURNING rg90_id`,
          [
            ctx.companyId,
            Number(yStr),
            Number(mStr),
            parsed.issuerRuc,
            parsed.issuerName,
            voucherCode,
            issueDate,
            parsed.timbradoNumber,
            parsed.voucherNumber,
            parsed.gravado10Lc,
            parsed.iva10Lc,
            parsed.gravado5Lc,
            parsed.iva5Lc,
            parsed.exentoLc,
            parsed.totalGs !== '0' ? parsed.totalGs : parsed.totalOpeLc,
            parsed.saleCondition,
            creditAlloc,
            parsed.cdc44,
          ]
        );
        rg90EntryId = Number(rgRes.rows[0].rg90_id);
      }

      const ins = await client.query(
        `INSERT INTO sifen_inbox_documents (
           company_id, cdc_44, doc_type_code, i_ti_de, issuer_ruc, issuer_name,
           timbrado_number, voucher_number, issue_timestamp, currency_code,
           total_ope_lc, total_iva_lc, total_gs, xml_raw, validation_ok, validation_report,
           rg90_entry_id, linked_pur_doc_entry, status, created_by, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9::TIMESTAMPTZ, $10,
           $11, $12, $13, $14, $15, $16::JSONB,
           $17, $18, $19, $20, NOW()
         )
         ON CONFLICT (company_id, cdc_44) DO UPDATE SET
           xml_raw = EXCLUDED.xml_raw,
           validation_ok = EXCLUDED.validation_ok,
           validation_report = EXCLUDED.validation_report,
           rg90_entry_id = COALESCE(EXCLUDED.rg90_entry_id, sifen_inbox_documents.rg90_entry_id),
           linked_pur_doc_entry = COALESCE(EXCLUDED.linked_pur_doc_entry, sifen_inbox_documents.linked_pur_doc_entry),
           updated_at = NOW()
         RETURNING *`,
        [
          ctx.companyId,
          parsed.cdc44,
          parsed.docTypeCode,
          parsed.iTiDE,
          parsed.issuerRuc,
          parsed.issuerName,
          parsed.timbradoNumber,
          parsed.voucherNumber,
          `${parsed.issueTimestamp}-03:00`,
          parsed.currencyCode,
          parsed.totalOpeLc,
          parsed.totalIvaLc,
          parsed.totalGs,
          xmlRaw,
          parsed.validationReport.ok,
          JSON.stringify(parsed.validationReport),
          rg90EntryId,
          input.linkedPurDocEntry ?? null,
          parsed.validationReport.ok ? 'VALIDATED' : 'RECEIVED_OFFLINE',
          ctx.userId,
        ]
      );
      return this.mapInboxRow(ins.rows[0]);
    });
  }

  async registerReceptorEventOnInbox(
    ctx: Mod02Context,
    input: {
      inboxDocId: number;
      eventType: 'NOTIFICACION_RECEPCION' | 'CONFORMIDAD' | 'DISCONFORMIDAD' | 'DESCONOCIMIENTO';
      reason: string;
    }
  ): Promise<{ inboxDoc: SifenInboxDocumentDto; event: SifenEventDto }> {
    await this.ensureSifenSchemaInitialized();
    const reason = input.reason?.trim() ?? '';
    if (reason.length < 3) {
      throw new SifenApiError(422, 'SIFEN_EVENT_REASON_REQUIRED', 'El motivo del evento requiere al menos 3 caracteres.');
    }

    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const boxRes = await client.query(
        `SELECT * FROM sifen_inbox_documents WHERE company_id = $1 AND inbox_doc_id = $2 FOR UPDATE`,
        [ctx.companyId, input.inboxDocId]
      );
      if (!boxRes.rows.length) {
        throw new SifenApiError(404, 'SIFEN_INBOX_DOC_NOT_FOUND', `DE recibido #${input.inboxDocId} no encontrado.`);
      }
      const box = boxRes.rows[0];

      const cfgRes = await client.query(
        `SELECT cert_pem_encrypted, key_pem_encrypted FROM sifen_company_configs WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      const cfg = cfgRes.rows[0];
      if (!cfg?.cert_pem_encrypted || !cfg?.key_pem_encrypted) {
        throw new SifenApiError(422, 'SIFEN_CERT_NOT_CONFIGURED', 'Configure o aprovisione un certificado en Bóveda SIFEN antes de firmar eventos.');
      }
      const certPem = decryptVaultSecret(String(cfg.cert_pem_encrypted));
      const keyPem = decryptVaultSecret(String(cfg.key_pem_encrypted));

      const compRes = await client.query(
        `SELECT legal_name, tax_id FROM adm_companies WHERE company_id = $1 LIMIT 1`,
        [ctx.companyId]
      );
      const recName = String(compRes.rows[0]?.legal_name ?? 'Empresa Receptora');
      const recRuc = compRes.rows[0]?.tax_id ? String(compRes.rows[0].tax_id) : null;

      const nextEvtSeq = await client.query(
        `SELECT COALESCE(MAX(event_id), 0)::BIGINT + 1 AS next_id FROM sifen_events`
      );
      const evtNum = Number(nextEvtSeq.rows[0].next_id);

      const signedEvt = generateSifenEventXmlV150(
        {
          eventIdNum: evtNum,
          eventType: input.eventType,
          cdc44: String(box.cdc_44),
          reason,
          issueTimestamp: new Date().toISOString().slice(0, 19),
          receptorName: recName,
          receptorRuc: recRuc,
          totalGs: String(box.total_gs ?? box.total_ope_lc ?? '0'),
        },
        certPem,
        keyPem
      );

      const evtIns = await client.query(
        `INSERT INTO sifen_events (
           company_id, sifen_doc_id, cdc_44, event_type, reason,
           event_xml_signed, payload_json, status, created_by
         ) VALUES ($1, NULL, $2, $3, $4, $5, $6::JSONB, 'SIGNED_OFFLINE', $7)
         RETURNING *`,
        [
          ctx.companyId,
          String(box.cdc_44),
          input.eventType,
          reason,
          signedEvt.xmlSigned,
          JSON.stringify({ digestValue: signedEvt.digestValue, inboxDocId: input.inboxDocId }),
          ctx.userId,
        ]
      );

      const nextBoxStatus =
        input.eventType === 'CONFORMIDAD'
          ? 'CONFIRMED'
          : input.eventType === 'DISCONFORMIDAD'
            ? 'DISPUTED'
            : input.eventType === 'DESCONOCIMIENTO'
              ? 'REJECTED_UNKNOWN'
              : 'NOTIFIED';

      const boxUpd = await client.query(
        `UPDATE sifen_inbox_documents
         SET last_event_type = $3, status = $4, updated_at = NOW()
         WHERE company_id = $1 AND inbox_doc_id = $2
         RETURNING *`,
        [ctx.companyId, input.inboxDocId, input.eventType, nextBoxStatus]
      );

      return {
        inboxDoc: this.mapInboxRow(boxUpd.rows[0]),
        event: this.mapEventRow(evtIns.rows[0], true),
      };
    });
  }

  async validateXmlOffline(
    ctx: Mod02Context,
    input: { xmlSigned: string; csc?: string }
  ): Promise<SifenValidationReport> {
    await this.ensureSifenSchemaInitialized();
    let effectiveCsc = input.csc;
    if (!effectiveCsc) {
      const cfg = await withMod02CompanyTx(this.pool, ctx, async (client) => {
        const res = await client.query(
          `SELECT csc_encrypted, environment FROM sifen_company_configs WHERE company_id = $1 LIMIT 1`,
          [ctx.companyId]
        );
        return res.rows[0];
      });
      if (cfg?.csc_encrypted) {
        effectiveCsc = decryptVaultSecret(String(cfg.csc_encrypted));
      } else if (!cfg || cfg.environment === 'OFFLINE_VALIDATED') {
        effectiveCsc = 'ABCD0000000000000000000000000000';
      }
    }
    return validateSifenDeXmlV150(input.xmlSigned, {
      csc: effectiveCsc,
      runXmllint: true,
    });
  }

  async listTransmissionLogs(
    ctx: Mod02Context,
    limit = 50
  ): Promise<SifenTransmissionLogDto[]> {
    await this.ensureSifenSchemaInitialized();
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 100);
    return withMod02CompanyTx(this.pool, ctx, async (client) => {
      const tblRes = await client.query<{ tbl: string | null }>(
        `SELECT to_regclass('public.sifen_transmission_logs')::TEXT AS tbl`
      );
      if (!tblRes.rows[0]?.tbl) return [];
      const res = await client.query(
        `SELECT * FROM sifen_transmission_logs
          WHERE company_id = $1
          ORDER BY log_id DESC
          LIMIT $2`,
        [ctx.companyId, safeLimit]
      );
      return res.rows.map((r) => this.mapTransmissionLogRow(r));
    });
  }

  async getHomologationReadiness(
    ctx: Mod02Context
  ): Promise<SifenHomologationReadinessDto> {
    await this.ensureSifenSchemaInitialized();
    const [config, recentLogs] = await Promise.all([
      this.getConfig(ctx),
      this.listTransmissionLogs(ctx, 25),
    ]);
    const vaultKeyRaw =
      process.env.SIFEN_CERT_ENCRYPTION_KEY?.trim() ||
      process.env.SIFEN_VAULT_MASTER_KEY?.trim() ||
      '';
    const base = evaluateSifenHomologationReadiness({
      config,
      fiscalMode: resolveConfiguredFiscalMode(),
      outboundAllowed: isOutboundTransmissionAllowed(),
      vaultKeyConfigured: vaultKeyRaw.length >= 32 || /^[0-9a-fA-F]{64}$/.test(vaultKeyRaw),
    });
    return {
      ...base,
      recentLogs,
    };
  }

  async transmitBatchToDnit(
    ctx: Mod02Context,
    batchId: number
  ): Promise<{
    batch: SifenBatchDto;
    dnitCode: string;
    dnitMsg: string;
    dnitLoteId: string | null;
    accepted: boolean;
  }> {
    if (!Number.isInteger(batchId) || batchId <= 0) {
      throw new SifenApiError(400, 'SIFEN_INVALID_BATCH_ID', 'Identificador de lote inválido.');
    }
    await this.ensureSifenSchemaInitialized();

    const prep = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const mtls = await this.resolveOnlineMtlsContextInTx(client, ctx);
      const bRes = await client.query(
        `SELECT * FROM sifen_batches WHERE company_id = $1 AND batch_id = $2`,
        [ctx.companyId, batchId]
      );
      if (!bRes.rows.length) {
        throw new SifenApiError(404, 'SIFEN_BATCH_NOT_FOUND', `Lote #${batchId} no encontrado.`);
      }
      const batchRow = bRes.rows[0];
      const curBatchStatus = String(batchRow.status);
      if (curBatchStatus === 'PROCESSED') {
        throw new SifenApiError(
          409,
          'SIFEN_BATCH_ALREADY_PROCESSED',
          `El lote ${String(batchRow.batch_code)} ya fue procesado por la DNIT.`
        );
      }
      if (
        ['SENT_TEST', 'SENT_PROD', 'PROCESSING'].includes(curBatchStatus) ||
        Boolean(batchRow.dnit_lote_id && String(batchRow.dnit_lote_id).trim())
      ) {
        throw new SifenApiError(
          409,
          'SIFEN_BATCH_ALREADY_SENT',
          `El lote ${String(batchRow.batch_code)} ya fue enviado a la DNIT. Usá Consultar para verificar su estado.`
        );
      }
      const soapXml = String(batchRow.soap_envelope_xml ?? '');
      if (!soapXml) {
        throw new SifenApiError(
          422,
          'SIFEN_BATCH_EMPTY_SOAP',
          'El lote no contiene sobre SOAP generado.'
        );
      }
      return {
        mtls,
        batchCode: String(batchRow.batch_code),
        soapXml,
      };
    });

    const endpointUrl = prep.mtls.endpoints.recibeLote;
    let transportRes: { httpStatus: number; responseXml: string; durationMs: number };
    try {
      transportRes = await this.soapTransport({
        url: endpointUrl,
        soapXml: prep.soapXml,
        certPem: prep.mtls.certPem,
        keyPem: prep.mtls.keyPem,
      });
    } catch (err) {
      await withMod02CompanyTx(this.pool, ctx, async (client) => {
        await this.recordTransmissionLogInTx(client, ctx, {
          operation: 'RECIBE_LOTE',
          environment: prep.mtls.env,
          endpointUrl,
          targetRef: prep.batchCode,
          httpStatus: 0,
          dnitCode: 'NETWORK_ERROR',
          dnitMessage: err instanceof Error ? err.message : 'Error de red mTLS.',
          durationMs: 0,
          success: false,
          soapXml: prep.soapXml,
        });
      });
      throw new SifenApiError(
        502,
        'SIFEN_DNIT_TRANSPORT_ERROR',
        `Error conectando por mTLS a DNIT (${endpointUrl}): ${err instanceof Error ? err.message : 'fallo de transporte'}`
      );
    }

    const parsed = parseSifenBatchSendResponseXml(transportRes.responseXml);
    const isTransientSendFailure =
      transportRes.httpStatus === 0 ||
      transportRes.httpStatus >= 500 ||
      Boolean(parsed.isSoapFault) ||
      !parsed.dCodRes;

    if (isTransientSendFailure) {
      await withMod02CompanyTx(this.pool, ctx, async (client) => {
        await this.recordTransmissionLogInTx(client, ctx, {
          operation: 'RECIBE_LOTE',
          environment: prep.mtls.env,
          endpointUrl,
          targetRef: prep.batchCode,
          httpStatus: transportRes.httpStatus,
          dnitCode: parsed.dCodRes || `HTTP_${transportRes.httpStatus}`,
          dnitMessage: parsed.dMsgRes || 'Error temporal o SOAP Fault desde DNIT.',
          durationMs: transportRes.durationMs,
          success: false,
          soapXml: prep.soapXml,
          responseXml: transportRes.responseXml,
        });
      });
      throw new SifenApiError(
        502,
        'SIFEN_DNIT_UPSTREAM_ERROR',
        `Error temporal de DNIT (${parsed.dCodRes || `HTTP ${transportRes.httpStatus}`}): ${parsed.dMsgRes || 'reintentá el envío'}`
      );
    }

    const nextBatchStatus: SifenBatchDto['status'] = parsed.accepted
      ? prep.mtls.env === 'PRODUCTION'
        ? 'SENT_PROD'
        : 'SENT_TEST'
      : 'REJECTED';
    const nextDocStatus: SifenDocStatus =
      prep.mtls.env === 'PRODUCTION' ? 'SENT_PROD' : 'SENT_TEST';

    const updatedBatch = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await this.recordTransmissionLogInTx(client, ctx, {
        operation: 'RECIBE_LOTE',
        environment: prep.mtls.env,
        endpointUrl,
        targetRef: prep.batchCode,
        httpStatus: transportRes.httpStatus,
        dnitCode: parsed.dCodRes || null,
        dnitMessage: parsed.dMsgRes || null,
        durationMs: transportRes.durationMs,
        success: parsed.accepted,
        soapXml: prep.soapXml,
        responseXml: transportRes.responseXml,
      });

      const upd = await client.query(
        `UPDATE sifen_batches
            SET status = $3,
                environment = $4,
                dnit_lote_id = COALESCE($5, dnit_lote_id),
                sent_at = NOW(),
                last_dnit_code = $6,
                last_dnit_msg = $7,
                response_json = $8::JSONB
          WHERE company_id = $1 AND batch_id = $2
          RETURNING *`,
        [
          ctx.companyId,
          batchId,
          nextBatchStatus,
          prep.mtls.env,
          parsed.dProtConsLote,
          parsed.dCodRes || null,
          parsed.dMsgRes || null,
          JSON.stringify(parsed),
        ]
      );

      if (parsed.accepted) {
        await client.query(
          `UPDATE sifen_documents
              SET status = $3, updated_at = NOW()
            WHERE company_id = $1 AND batch_id = $2 AND status IN ('QUEUED_BATCH', 'SIGNED_OFFLINE', 'CONTINGENCY_PENDING')`,
          [ctx.companyId, batchId, nextDocStatus]
        );
      }

      return this.mapBatchRow(upd.rows[0], false);
    });

    return {
      batch: updatedBatch,
      dnitCode: parsed.dCodRes,
      dnitMsg: parsed.dMsgRes,
      dnitLoteId: parsed.dProtConsLote,
      accepted: parsed.accepted,
    };
  }

  async pollBatchStatusFromDnit(
    ctx: Mod02Context,
    batchId: number
  ): Promise<{
    batch: SifenBatchDto;
    dnitCode: string;
    dnitMsg: string;
    finished: boolean;
    processing: boolean;
    updatedDocs: Array<{
      cdc44: string;
      status: SifenDocStatus;
      protocolNum: string | null;
      dnitCode: string;
      dnitMsg: string;
    }>;
  }> {
    if (!Number.isInteger(batchId) || batchId <= 0) {
      throw new SifenApiError(400, 'SIFEN_INVALID_BATCH_ID', 'Identificador de lote inválido.');
    }
    await this.ensureSifenSchemaInitialized();

    const prep = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const mtls = await this.resolveOnlineMtlsContextInTx(client, ctx);
      const bRes = await client.query(
        `SELECT * FROM sifen_batches WHERE company_id = $1 AND batch_id = $2`,
        [ctx.companyId, batchId]
      );
      if (!bRes.rows.length) {
        throw new SifenApiError(404, 'SIFEN_BATCH_NOT_FOUND', `Lote #${batchId} no encontrado.`);
      }
      const batchRow = bRes.rows[0];
      const dnitLoteId = batchRow.dnit_lote_id ? String(batchRow.dnit_lote_id).trim() : '';
      if (!dnitLoteId) {
        throw new SifenApiError(
          422,
          'SIFEN_BATCH_NOT_SENT',
          'Este lote aún no tiene protocolo de recepción DNIT (dnit_lote_id). Envialo primero.'
        );
      }
      const soapXml = buildSifenConsultaLoteSoapXml(batchId, dnitLoteId);
      return {
        mtls,
        batchCode: String(batchRow.batch_code),
        dnitLoteId,
        soapXml,
      };
    });

    const endpointUrl = prep.mtls.endpoints.consultaLote;
    let transportRes: { httpStatus: number; responseXml: string; durationMs: number };
    try {
      transportRes = await this.soapTransport({
        url: endpointUrl,
        soapXml: prep.soapXml,
        certPem: prep.mtls.certPem,
        keyPem: prep.mtls.keyPem,
      });
    } catch (err) {
      await withMod02CompanyTx(this.pool, ctx, async (client) => {
        await this.recordTransmissionLogInTx(client, ctx, {
          operation: 'CONSULTA_LOTE',
          environment: prep.mtls.env,
          endpointUrl,
          targetRef: prep.dnitLoteId,
          httpStatus: 0,
          dnitCode: 'NETWORK_ERROR',
          dnitMessage: err instanceof Error ? err.message : 'Error de red mTLS.',
          durationMs: 0,
          success: false,
          soapXml: prep.soapXml,
        });
      });
      throw new SifenApiError(
        502,
        'SIFEN_DNIT_TRANSPORT_ERROR',
        `Error consultando lote en DNIT: ${err instanceof Error ? err.message : 'fallo mTLS'}`
      );
    }

    const parsed = parseSifenBatchQueryResponseXml(transportRes.responseXml);
    const isTransientPollFailure =
      transportRes.httpStatus === 0 ||
      transportRes.httpStatus >= 500 ||
      Boolean(parsed.isSoapFault) ||
      !parsed.dCodResLot;

    if (isTransientPollFailure) {
      await withMod02CompanyTx(this.pool, ctx, async (client) => {
        await this.recordTransmissionLogInTx(client, ctx, {
          operation: 'CONSULTA_LOTE',
          environment: prep.mtls.env,
          endpointUrl,
          targetRef: prep.dnitLoteId,
          httpStatus: transportRes.httpStatus,
          dnitCode: parsed.dCodResLot || `HTTP_${transportRes.httpStatus}`,
          dnitMessage: parsed.dMsgResLot || 'Error temporal consultando lote en DNIT.',
          durationMs: transportRes.durationMs,
          success: false,
          soapXml: prep.soapXml,
          responseXml: transportRes.responseXml,
        });
        await client.query(
          `UPDATE sifen_batches
              SET last_polled_at = NOW(),
                  poll_attempts = poll_attempts + 1,
                  last_dnit_code = COALESCE($3, last_dnit_code),
                  last_dnit_msg = COALESCE($4, last_dnit_msg)
            WHERE company_id = $1 AND batch_id = $2`,
          [
            ctx.companyId,
            batchId,
            parsed.dCodResLot || `HTTP_${transportRes.httpStatus}`,
            parsed.dMsgResLot || 'Error temporal desde DNIT.',
          ]
        );
      });
      throw new SifenApiError(
        502,
        'SIFEN_DNIT_UPSTREAM_ERROR',
        `Error temporal consultando lote en DNIT (${parsed.dCodResLot || `HTTP ${transportRes.httpStatus}`}): ${parsed.dMsgResLot || 'reintentá'}`
      );
    }

    const updatedDocs: Array<{
      cdc44: string;
      status: SifenDocStatus;
      protocolNum: string | null;
      dnitCode: string;
      dnitMsg: string;
    }> = [];

    const batch = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await this.recordTransmissionLogInTx(client, ctx, {
        operation: 'CONSULTA_LOTE',
        environment: prep.mtls.env,
        endpointUrl,
        targetRef: prep.dnitLoteId,
        httpStatus: transportRes.httpStatus,
        dnitCode: parsed.dCodResLot || null,
        dnitMessage: parsed.dMsgResLot || null,
        durationMs: transportRes.durationMs,
        success: parsed.isFinished || parsed.isProcessing,
        soapXml: prep.soapXml,
        responseXml: transportRes.responseXml,
      });

      if (parsed.isFinished) {
        for (const item of parsed.items) {
          const docStatus: SifenDocStatus = item.approved ? 'APPROVED' : 'REJECTED';
          const docUpd = await client.query(
            `UPDATE sifen_documents
                SET status = $3,
                    dnit_protocol_num = COALESCE($4, dnit_protocol_num),
                    dnit_response_code = $5,
                    dnit_response_msg = $6,
                    updated_at = NOW()
              WHERE company_id = $1 AND cdc_44 = $2
              RETURNING source_module, source_obj_type, source_doc_entry, cdc_44`,
            [
              ctx.companyId,
              item.cdc44,
              docStatus,
              item.protocolNum,
              item.dnitCode || null,
              item.dnitMsg || null,
            ]
          );
          if (docUpd.rows.length > 0) {
            await this.mirrorDocumentStatusToSourceInTx(
              client,
              ctx,
              docUpd.rows[0],
              item.approved ? 'APPROVED' : 'REJECTED'
            );
          }
          updatedDocs.push({
            cdc44: item.cdc44,
            status: docStatus,
            protocolNum: item.protocolNum,
            dnitCode: item.dnitCode,
            dnitMsg: item.dnitMsg,
          });
        }
      }

      const nextBatchStatus: SifenBatchDto['status'] = parsed.isFinished
        ? 'PROCESSED'
        : parsed.isProcessing
          ? 'PROCESSING'
          : 'REJECTED';

      const upd = await client.query(
        `UPDATE sifen_batches
            SET status = $3,
                last_polled_at = NOW(),
                poll_attempts = poll_attempts + 1,
                processed_at = CASE WHEN $4 THEN NOW() ELSE processed_at END,
                last_dnit_code = $5,
                last_dnit_msg = $6,
                response_json = $7::JSONB
          WHERE company_id = $1 AND batch_id = $2
          RETURNING *`,
        [
          ctx.companyId,
          batchId,
          nextBatchStatus,
          parsed.isFinished,
          parsed.dCodResLot || null,
          parsed.dMsgResLot || null,
          JSON.stringify(parsed),
        ]
      );
      return this.mapBatchRow(upd.rows[0], false);
    });

    return {
      batch,
      dnitCode: parsed.dCodResLot,
      dnitMsg: parsed.dMsgResLot,
      finished: parsed.isFinished,
      processing: parsed.isProcessing,
      updatedDocs,
    };
  }

  async queryDnitStatus(
    ctx: Mod02Context,
    cdc44: string
  ): Promise<SifenDeQueryResultDto> {
    const cleanCdc = (cdc44 ?? '').trim().replace(/\D/g, '');
    if (cleanCdc.length !== 44) {
      throw new SifenApiError(
        422,
        'SIFEN_INVALID_CDC',
        'El CDC debe contener exactamente 44 dígitos numéricos.'
      );
    }
    await this.ensureSifenSchemaInitialized();

    const mtls = await withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.resolveOnlineMtlsContextInTx(client, ctx)
    );

    const soapXml = buildSifenConsultaDeSoapXml(Date.now() % 1_000_000, cleanCdc);
    const endpointUrl = mtls.endpoints.consultaDe;
    let transportRes: { httpStatus: number; responseXml: string; durationMs: number };
    try {
      transportRes = await this.soapTransport({
        url: endpointUrl,
        soapXml,
        certPem: mtls.certPem,
        keyPem: mtls.keyPem,
      });
    } catch (err) {
      await withMod02CompanyTx(this.pool, ctx, async (client) => {
        await this.recordTransmissionLogInTx(client, ctx, {
          operation: 'CONSULTA_DE',
          environment: mtls.env,
          endpointUrl,
          targetRef: cleanCdc,
          httpStatus: 0,
          dnitCode: 'NETWORK_ERROR',
          dnitMessage: err instanceof Error ? err.message : 'Error de red mTLS.',
          durationMs: 0,
          success: false,
          soapXml,
        });
      });
      throw new SifenApiError(
        502,
        'SIFEN_DNIT_TRANSPORT_ERROR',
        `Error consultando CDC en DNIT: ${err instanceof Error ? err.message : 'fallo mTLS'}`
      );
    }

    const parsed = parseSifenConsultaDeResponseXml(transportRes.responseXml);
    const localDocUpdated = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await this.recordTransmissionLogInTx(client, ctx, {
        operation: 'CONSULTA_DE',
        environment: mtls.env,
        endpointUrl,
        targetRef: cleanCdc,
        httpStatus: transportRes.httpStatus,
        dnitCode: parsed.dCodRes || null,
        dnitMessage: parsed.dMsgRes || null,
        durationMs: transportRes.durationMs,
        success: parsed.found,
        soapXml,
        responseXml: transportRes.responseXml,
      });

      if (!parsed.found) return false;
      const upd = await client.query(
        `UPDATE sifen_documents
            SET status = CASE WHEN $3::VARCHAR IS NOT NULL THEN 'APPROVED' ELSE status END,
                dnit_protocol_num = COALESCE($3, dnit_protocol_num),
                dnit_response_code = $4,
                dnit_response_msg = $5,
                updated_at = NOW()
          WHERE company_id = $1 AND cdc_44 = $2
          RETURNING source_module, source_obj_type, source_doc_entry, cdc_44`,
        [
          ctx.companyId,
          cleanCdc,
          parsed.protocolNum,
          parsed.dCodRes || null,
          parsed.dMsgRes || null,
        ]
      );
      if (upd.rows.length > 0 && parsed.protocolNum) {
        await this.mirrorDocumentStatusToSourceInTx(client, ctx, upd.rows[0], 'APPROVED');
      }
      return upd.rows.length > 0;
    });

    return {
      found: parsed.found,
      cdc44: cleanCdc,
      dnitCode: parsed.dCodRes,
      dnitMsg: parsed.dMsgRes,
      protocolNum: parsed.protocolNum,
      docStatus: parsed.found && parsed.protocolNum ? 'APPROVED' : null,
      localDocUpdated,
      environment: mtls.env,
    };
  }

  async queryRucFromDnit(
    ctx: Mod02Context,
    rawRuc: string
  ): Promise<SifenRucQueryResultDto> {
    const cleanBody = (rawRuc ?? '').trim().split('-')[0].replace(/\D/g, '');
    if (cleanBody.length < 5 || cleanBody.length > 9) {
      throw new SifenApiError(
        422,
        'SIFEN_INVALID_RUC',
        'Ingresá un RUC válido (5 a 9 dígitos sin guión ni DV, o formato 80012345-0).'
      );
    }
    await this.ensureSifenSchemaInitialized();

    const mtls = await withMod02CompanyTx(this.pool, ctx, async (client) =>
      this.resolveOnlineMtlsContextInTx(client, ctx)
    );

    const soapXml = buildSifenConsultaRucSoapXml(Date.now() % 1_000_000, cleanBody);
    const endpointUrl = mtls.endpoints.consultaRuc;
    let transportRes: { httpStatus: number; responseXml: string; durationMs: number };
    try {
      transportRes = await this.soapTransport({
        url: endpointUrl,
        soapXml,
        certPem: mtls.certPem,
        keyPem: mtls.keyPem,
      });
    } catch (err) {
      await withMod02CompanyTx(this.pool, ctx, async (client) => {
        await this.recordTransmissionLogInTx(client, ctx, {
          operation: 'CONSULTA_RUC',
          environment: mtls.env,
          endpointUrl,
          targetRef: cleanBody,
          httpStatus: 0,
          dnitCode: 'NETWORK_ERROR',
          dnitMessage: err instanceof Error ? err.message : 'Error de red mTLS.',
          durationMs: 0,
          success: false,
          soapXml,
        });
      });
      throw new SifenApiError(
        502,
        'SIFEN_DNIT_TRANSPORT_ERROR',
        `Error consultando RUC en DNIT: ${err instanceof Error ? err.message : 'fallo mTLS'}`
      );
    }

    const parsed = parseSifenConsultaRucResponseXml(transportRes.responseXml);
    await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await this.recordTransmissionLogInTx(client, ctx, {
        operation: 'CONSULTA_RUC',
        environment: mtls.env,
        endpointUrl,
        targetRef: cleanBody,
        httpStatus: transportRes.httpStatus,
        dnitCode: parsed.dCodRes || null,
        dnitMessage: parsed.dMsgRes || null,
        durationMs: transportRes.durationMs,
        success: parsed.found,
        soapXml,
        responseXml: transportRes.responseXml,
      });
    });

    return {
      found: parsed.found,
      ruc: parsed.ruc ?? cleanBody,
      legalName: parsed.legalName,
      statusCode: parsed.statusCode,
      statusDesc: parsed.statusDesc,
      isElectronicInvoicer: parsed.isElectronicInvoicer,
      dnitCode: parsed.dCodRes,
      dnitMsg: parsed.dMsgRes,
      environment: mtls.env,
    };
  }

  async transmitEventToDnit(
    ctx: Mod02Context,
    eventId: number
  ): Promise<{
    event: SifenEventDto;
    dnitCode: string;
    dnitMsg: string;
    approved: boolean;
  }> {
    if (!Number.isInteger(eventId) || eventId <= 0) {
      throw new SifenApiError(400, 'SIFEN_INVALID_EVENT_ID', 'Identificador de evento inválido.');
    }
    await this.ensureSifenSchemaInitialized();

    const prep = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      const mtls = await this.resolveOnlineMtlsContextInTx(client, ctx);
      const evtRes = await client.query(
        `SELECT * FROM sifen_events WHERE company_id = $1 AND event_id = $2`,
        [ctx.companyId, eventId]
      );
      if (!evtRes.rows.length) {
        throw new SifenApiError(404, 'SIFEN_EVENT_NOT_FOUND', `Evento #${eventId} no encontrado.`);
      }
      const evtRow = evtRes.rows[0];
      if (String(evtRow.status) === 'APPROVED') {
        throw new SifenApiError(
          409,
          'SIFEN_EVENT_ALREADY_APPROVED',
          `El evento #${eventId} ya fue aprobado por la DNIT.`
        );
      }
      const soapXml = buildSifenEventoSoapXml(
        eventId,
        String(evtRow.event_xml_signed ?? '')
      );
      return {
        mtls,
        eventType: String(evtRow.event_type) as SifenEventType,
        sifenDocId:
          evtRow.sifen_doc_id !== null && evtRow.sifen_doc_id !== undefined
            ? Number(evtRow.sifen_doc_id)
            : null,
        cdc44: evtRow.cdc_44 ? String(evtRow.cdc_44).trim() : null,
        soapXml,
      };
    });

    const endpointUrl = prep.mtls.endpoints.evento;
    let transportRes: { httpStatus: number; responseXml: string; durationMs: number };
    try {
      transportRes = await this.soapTransport({
        url: endpointUrl,
        soapXml: prep.soapXml,
        certPem: prep.mtls.certPem,
        keyPem: prep.mtls.keyPem,
      });
    } catch (err) {
      await withMod02CompanyTx(this.pool, ctx, async (client) => {
        await this.recordTransmissionLogInTx(client, ctx, {
          operation: 'EVENTO',
          environment: prep.mtls.env,
          endpointUrl,
          targetRef: prep.cdc44 ?? `EVT-${eventId}`,
          httpStatus: 0,
          dnitCode: 'NETWORK_ERROR',
          dnitMessage: err instanceof Error ? err.message : 'Error de red mTLS.',
          durationMs: 0,
          success: false,
          soapXml: prep.soapXml,
        });
      });
      throw new SifenApiError(
        502,
        'SIFEN_DNIT_TRANSPORT_ERROR',
        `Error transmitiendo evento a DNIT: ${err instanceof Error ? err.message : 'fallo mTLS'}`
      );
    }

    const parsed = parseSifenEventResponseXml(transportRes.responseXml);
    const isTransientEventFailure =
      transportRes.httpStatus === 0 ||
      transportRes.httpStatus >= 500 ||
      Boolean(parsed.isSoapFault) ||
      !parsed.dnitCode;

    if (isTransientEventFailure) {
      await withMod02CompanyTx(this.pool, ctx, async (client) => {
        await this.recordTransmissionLogInTx(client, ctx, {
          operation: 'EVENTO',
          environment: prep.mtls.env,
          endpointUrl,
          targetRef: prep.cdc44 ?? `EVT-${eventId}`,
          httpStatus: transportRes.httpStatus,
          dnitCode: parsed.dnitCode || `HTTP_${transportRes.httpStatus}`,
          dnitMessage: parsed.dnitMsg || 'Error temporal transmitiendo evento a DNIT.',
          durationMs: transportRes.durationMs,
          success: false,
          soapXml: prep.soapXml,
          responseXml: transportRes.responseXml,
        });
      });
      throw new SifenApiError(
        502,
        'SIFEN_DNIT_UPSTREAM_ERROR',
        `Error temporal transmitiendo evento a DNIT (${parsed.dnitCode || `HTTP ${transportRes.httpStatus}`}): ${parsed.dnitMsg || 'reintentá'}`
      );
    }

    const nextStatus: SifenEventDto['status'] = parsed.approved ? 'APPROVED' : 'REJECTED';

    const event = await withMod02CompanyTx(this.pool, ctx, async (client) => {
      await this.recordTransmissionLogInTx(client, ctx, {
        operation: 'EVENTO',
        environment: prep.mtls.env,
        endpointUrl,
        targetRef: prep.cdc44 ?? `EVT-${eventId}`,
        httpStatus: transportRes.httpStatus,
        dnitCode: parsed.dnitCode || null,
        dnitMessage: parsed.dnitMsg || null,
        durationMs: transportRes.durationMs,
        success: parsed.approved,
        soapXml: prep.soapXml,
        responseXml: transportRes.responseXml,
      });

      const upd = await client.query(
        `UPDATE sifen_events
            SET status = $3,
                dnit_protocol_num = COALESCE($4, dnit_protocol_num),
                dnit_response_code = $5,
                dnit_response_msg = $6,
                sent_at = NOW(),
                response_json = $7::JSONB
          WHERE company_id = $1 AND event_id = $2
          RETURNING *`,
        [
          ctx.companyId,
          eventId,
          nextStatus,
          parsed.protocolNum,
          parsed.dnitCode || null,
          parsed.dnitMsg || null,
          JSON.stringify(parsed),
        ]
      );

      if (parsed.approved && prep.eventType === 'CANCELACION' && prep.sifenDocId) {
        const docUpd = await client.query(
          `UPDATE sifen_documents
              SET status = 'CANCELLED', updated_at = NOW()
            WHERE company_id = $1 AND sifen_doc_id = $2
            RETURNING source_module, source_obj_type, source_doc_entry, cdc_44`,
          [ctx.companyId, prep.sifenDocId]
        );
        if (docUpd.rows.length > 0) {
          await this.mirrorDocumentStatusToSourceInTx(
            client,
            ctx,
            docUpd.rows[0],
            'CANCELLED'
          );
        }
      } else if (parsed.approved && prep.eventType === 'INUTILIZACION' && prep.sifenDocId) {
        await client.query(
          `UPDATE sifen_documents
              SET status = 'INUTILIZED', updated_at = NOW()
            WHERE company_id = $1 AND sifen_doc_id = $2`,
          [ctx.companyId, prep.sifenDocId]
        );
      }

      return this.mapEventRow(upd.rows[0], false);
    });

    return {
      event,
      dnitCode: parsed.dnitCode,
      dnitMsg: parsed.dnitMsg,
      approved: parsed.approved,
    };
  }
}
