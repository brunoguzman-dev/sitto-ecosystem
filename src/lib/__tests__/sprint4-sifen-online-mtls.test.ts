import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { generateOfflineSelfSignedCert, encryptVaultSecret } from '@/modules/sifen/sifen-crypto-vault';
import { resolveDefaultSifenPermissions } from '@/modules/sifen/sifen-http';
import { SifenPgService } from '@/modules/sifen/sifen-postgres.service';
import { generateSifenEventXmlV150 } from '@/modules/sifen/sifen-xmlgen-v150';
import {
  evaluateSifenHomologationReadiness,
  type SifenConfigDto,
} from '@/modules/sifen/sifen-shared';
import {
  buildSifenConsultaDeSoapXml,
  buildSifenConsultaLoteSoapXml,
  buildSifenConsultaRucSoapXml,
  buildSifenEventoSoapXml,
  buildSifenSyncDeSoapXml,
  extractSoapFault,
  parseSifenBatchQueryResponseXml,
  parseSifenBatchSendResponseXml,
  parseSifenConsultaDeResponseXml,
  parseSifenConsultaRucResponseXml,
  parseSifenEventResponseXml,
  parseSifenSyncDeResponseXml,
  resolveSifenWsEndpoints,
  sendSifenSoapMtlsRequest,
  type SifenSoapTransportRequest,
} from '@/modules/sifen/sifen-soap-client';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Sprint 4 — DNIT SIFEN Online SOAP 1.2 / mTLS y Homologación Segura', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('Builders SOAP 1.2, endpoints oficiales y parsers XML DNIT v150', () => {
    it('resuelve endpoints oficiales TEST y PRODUCTION y construye sobres SOAP 1.2 válidos', () => {
      const testEp = resolveSifenWsEndpoints('TEST');
      const prodEp = resolveSifenWsEndpoints('PRODUCTION');
      expect(testEp.base).toBe('https://sifen-test.set.gov.py');
      expect(testEp.recibeLote).toContain('/de/ws/async/recibe-lote.wsdl');
      expect(prodEp.base).toBe('https://sifen.set.gov.py');
      expect(prodEp.consultaRuc).toContain('/de/ws/consultas/consulta-ruc.wsdl');

      const loteXml = buildSifenConsultaLoteSoapXml(12, '9988776655');
      expect(loteXml).toContain('http://www.w3.org/2003/05/soap-envelope');
      expect(loteXml).toContain('<rEnviConsLoteDe xmlns="http://ekuatia.set.gov.py/sifen/xsd">');
      expect(loteXml).toContain('<dId>12</dId>');
      expect(loteXml).toContain('<dProtConsLote>9988776655</dProtConsLote>');

      const cdc = '01800123450001001000000122026122111234567890';
      const deXml = buildSifenConsultaDeSoapXml(3, cdc);
      expect(deXml).toContain(`<dCDC>${cdc}</dCDC>`);

      const rucXml = buildSifenConsultaRucSoapXml(4, '80012345');
      expect(rucXml).toContain('<dRUCCons>80012345</dRUCCons>');

      const evtXml = buildSifenEventoSoapXml(5, '<?xml version="1.0" encoding="UTF-8"?><gGroupGesEve/>');
      expect(evtXml).toContain('<rEnviEventoDe xmlns="http://ekuatia.set.gov.py/sifen/xsd">');
      expect(evtXml).toContain('<dEvReg><gGroupGesEve/></dEvReg>');
      expect(evtXml.match(/<\?xml/g)?.length).toBe(1);

      const certForEvt = generateOfflineSelfSignedCert({ commonName: 'EVT TEST', ruc: '80012345-0' });
      const fullEvt = generateSifenEventXmlV150(
        {
          eventIdNum: 9,
          eventType: 'CANCELACION',
          cdc44: cdc,
          reason: 'Prueba sin doble wrapper',
          issueTimestamp: '2026-12-21T10:30:00',
        },
        certForEvt.certPem,
        certForEvt.keyPem
      );
      const wrappedFullEvt = buildSifenEventoSoapXml(9, fullEvt.xmlSigned);
      expect(wrappedFullEvt.match(/<rEnviEventoDe\b/g)?.length).toBe(1);
      expect(wrappedFullEvt.match(/<dEvReg>/g)?.length).toBe(1);

      const syncXml = buildSifenSyncDeSoapXml(6, '<?xml version="1.0"?><rDE/>');
      expect(syncXml).toContain('<rEnviDe xmlns="http://ekuatia.set.gov.py/sifen/xsd">');
      expect(syncXml).toContain('<xDE><rDE/></xDE>');
    });

    it('parsea respuestas oficiales DNIT (0300, 0361, 0362 mixto, 0422, 0502, 0600, sincrónico y SOAP Fault)', () => {
      const sendRes = parseSifenBatchSendResponseXml(`
        <env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope">
          <env:Body>
            <ns2:rResEnviLoteDe xmlns:ns2="http://ekuatia.set.gov.py/sifen/xsd">
              <ns2:dFecProc>2026-12-29T14:20:00-03:00</ns2:dFecProc>
              <ns2:dCodRes>0300</ns2:dCodRes>
              <ns2:dMsgRes>Lote recibido con éxito</ns2:dMsgRes>
              <ns2:dProtConsLote>123456789012345</ns2:dProtConsLote>
              <ns2:dTpoProces>18</ns2:dTpoProces>
            </ns2:rResEnviLoteDe>
          </env:Body>
        </env:Envelope>
      `);
      expect(sendRes.accepted).toBe(true);
      expect(sendRes.dCodRes).toBe('0300');
      expect(sendRes.dProtConsLote).toBe('123456789012345');

      const processingRes = parseSifenBatchQueryResponseXml(`
        <rResEnviConsLoteDe>
          <dCodResLot>0361</dCodResLot>
          <dMsgResLot>Lote en procesamiento</dMsgResLot>
        </rResEnviConsLoteDe>
      `);
      expect(processingRes.isProcessing).toBe(true);
      expect(processingRes.isFinished).toBe(false);

      const cdcOk = '01800123450001001000000122026122111234567890';
      const cdcRej = '01800123450001001000000222026122111234567891';
      const finishedRes = parseSifenBatchQueryResponseXml(`
        <rResEnviConsLoteDe>
          <dCodResLot>0362</dCodResLot>
          <dMsgResLot>Procesamiento de lote concluido</dMsgResLot>
          <gResProcLote>
            <id>${cdcOk}</id>
            <dEstRes>Aprobado</dEstRes>
            <dProtAut>9000112233</dProtAut>
            <gResProc><dCodRes>0260</dCodRes><dMsgRes>Autorización satisfactoria</dMsgRes></gResProc>
          </gResProcLote>
          <gResProcLote>
            <id>${cdcRej}</id>
            <dEstRes>Rechazado</dEstRes>
            <gResProc><dCodRes>1250</dCodRes><dMsgRes>RUC receptor inexistente</dMsgRes></gResProc>
          </gResProcLote>
        </rResEnviConsLoteDe>
      `);
      expect(finishedRes.isFinished).toBe(true);
      expect(finishedRes.items).toHaveLength(2);
      expect(finishedRes.items[0]).toMatchObject({
        cdc44: cdcOk,
        approved: true,
        protocolNum: '9000112233',
        dnitCode: '0260',
      });
      expect(finishedRes.items[1]).toMatchObject({
        cdc44: cdcRej,
        approved: false,
        protocolNum: null,
        dnitCode: '1250',
      });

      const deRes = parseSifenConsultaDeResponseXml(`
        <rResEnviConsDe>
          <dCodRes>0422</dCodRes>
          <dMsgRes>CDC encontrado</dMsgRes>
          <xContenDE><rContenDe><dProtAut>888777666</dProtAut></rContenDe></xContenDE>
        </rResEnviConsDe>
      `);
      expect(deRes.found).toBe(true);
      expect(deRes.protocolNum).toBe('888777666');

      const rucRes = parseSifenConsultaRucResponseXml(`
        <rResEnviConsRUC>
          <dCodRes>0502</dCodRes>
          <dMsgRes>RUC encontrado</dMsgRes>
          <xContRUC>
            <dRUCCons>80012345</dRUCCons>
            <dRazCons>DISTRIBUIDORA CENTRAL S.A.</dRazCons>
            <dCodEstCons>ACT</dCodEstCons>
            <dDesEstCons>ACTIVO</dDesEstCons>
            <dRUCFactElec>S</dRUCFactElec>
          </xContRUC>
        </rResEnviConsRUC>
      `);
      expect(rucRes.found).toBe(true);
      expect(rucRes.legalName).toBe('DISTRIBUIDORA CENTRAL S.A.');
      expect(rucRes.isElectronicInvoicer).toBe(true);

      const evtRes = parseSifenEventResponseXml(`
        <rRetEnviEventoDe>
          <gResProcEVe>
            <dEstRes>Aprobado</dEstRes>
            <dProtAut>555444333</dProtAut>
            <gResProc><dCodRes>0600</dCodRes><dMsgRes>Evento registrado correctamente</dMsgRes></gResProc>
          </gResProcEVe>
        </rRetEnviEventoDe>
      `);
      expect(evtRes.approved).toBe(true);
      expect(evtRes.protocolNum).toBe('555444333');

      const syncRes = parseSifenSyncDeResponseXml(`
        <rRetEnviDe><rProtDe><dId>${cdcOk}</dId><dEstRes>Aprobado</dEstRes><dProtAut>777</dProtAut><gResProc><dCodRes>0260</dCodRes><dMsgRes>OK</dMsgRes></gResProc></rProtDe></rRetEnviDe>
      `);
      expect(syncRes.approved).toBe(true);

      const fault = extractSoapFault(
        `<env:Fault><env:Code><env:Value>env:Sender</env:Value></env:Code><env:Reason><env:Text>Certificado expirado</env:Text></env:Reason></env:Fault>`
      );
      expect(fault.isFault).toBe(true);
      expect(fault.faultReason).toBe('Certificado expirado');
    });
  });

  describe('Checklist de Homologación (evaluateSifenHomologationReadiness)', () => {
    const baseCfg: SifenConfigDto = {
      companyId: 1,
      environment: 'TEST',
      idCsc: '0001',
      hasCsc: true,
      hasCertificate: true,
      certSubject: 'CN=Test',
      certIssuer: 'CN=Test',
      certSerial: '1',
      certValidFrom: '2026-01-01T00:00:00.000Z',
      certValidTo: '2028-01-01T00:00:00.000Z',
      certFingerprintSha256: 'ABC',
      certIsSelfSigned: true,
      contingencyActive: false,
      contingencyStartedAt: null,
      contingencyReason: null,
      outboundEnabled: true,
      updatedAt: null,
    };

    it('evalúa OFFLINE_VALIDATED, SANDBOX y PRODUCTION exigiendo certificado CA y clave maestra en producción', () => {
      const now = new Date('2027-01-01T12:00:00.000Z');

      const offline = evaluateSifenHomologationReadiness({
        config: { ...baseCfg, environment: 'OFFLINE_VALIDATED', outboundEnabled: false },
        fiscalMode: 'OFFLINE_VALIDATED',
        outboundAllowed: false,
        vaultKeyConfigured: false,
        now,
      });
      expect(offline.offlineReady).toBe(true);
      expect(offline.sandboxReady).toBe(false);
      expect(offline.productionReady).toBe(false);

      const sandbox = evaluateSifenHomologationReadiness({
        config: baseCfg,
        fiscalMode: 'SANDBOX',
        outboundAllowed: true,
        vaultKeyConfigured: false,
        now,
      });
      expect(sandbox.sandboxReady).toBe(true);
      expect(sandbox.productionReady).toBe(false);

      const prodSelfSigned = evaluateSifenHomologationReadiness({
        config: { ...baseCfg, environment: 'PRODUCTION', certIsSelfSigned: true },
        fiscalMode: 'PRODUCTION',
        outboundAllowed: true,
        vaultKeyConfigured: true,
        now,
      });
      expect(prodSelfSigned.productionReady).toBe(false);

      const prodReady = evaluateSifenHomologationReadiness({
        config: {
          ...baseCfg,
          environment: 'PRODUCTION',
          certIsSelfSigned: false,
          certIssuer: 'CN=E-FIRMA PARAGUAY CA',
        },
        fiscalMode: 'PRODUCTION',
        outboundAllowed: true,
        vaultKeyConfigured: true,
        now,
      });
      expect(prodReady.productionReady).toBe(true);
    });
  });

  describe('SifenPgService integración mTLS con Pool y Transporte simulados (sin red real)', () => {
    it('bloquea con 403 SIFEN_OUTBOUND_DISABLED cuando FISCAL_MODE=OFFLINE_VALIDATED y 422 en PRODUCTION con cert autofirmado', async () => {
      vi.stubEnv('FISCAL_MODE', 'OFFLINE_VALIDATED');
      vi.stubEnv('SIFEN_ALLOW_EXTERNAL_TRANSMISSION', 'false');

      const cert = generateOfflineSelfSignedCert({ commonName: 'TEST', ruc: '80012345-0' });
      const certEnc = encryptVaultSecret(cert.certPem);
      const keyEnc = encryptVaultSecret(cert.keyPem);

      const clientMock = {
        query: vi.fn(async (sql: string) => {
          if (sql.includes('FROM sifen_company_configs')) {
            return {
              rows: [
                {
                  environment: 'PRODUCTION',
                  cert_pem_encrypted: certEnc,
                  key_pem_encrypted: keyEnc,
                  cert_valid_to: '2029-01-01T00:00:00.000Z',
                  cert_is_self_signed: true,
                },
              ],
            };
          }
          return { rows: [] };
        }),
        release: vi.fn(),
      } as unknown as PoolClient;

      const poolMock = {
        connect: vi.fn(async () => clientMock),
        query: vi.fn(async () => ({
          rows: [{ table_name: 'sifen_documents' }, { table_name: 'sifen_inbox_documents' }],
        })),
      } as unknown as Pool;

      const svc = new SifenPgService(poolMock);
      vi.spyOn(svc, 'ensureSifenSchemaInitialized').mockResolvedValue();

      await expect(svc.transmitBatchToDnit({ companyId: 1, userId: 1 }, 10)).rejects.toMatchObject({
        code: 'SIFEN_OUTBOUND_DISABLED',
        statusCode: 403,
      });

      vi.stubEnv('FISCAL_MODE', 'PRODUCTION');
      vi.stubEnv('SIFEN_ALLOW_EXTERNAL_TRANSMISSION', 'true');
      await expect(svc.queryRucFromDnit({ companyId: 1, userId: 1 }, '80012345-0')).rejects.toMatchObject({
        code: 'SIFEN_PROD_REQUIRES_CA_CERT',
        statusCode: 422,
      });
    });

    it('ejecuta flujo completo SANDBOX: transmitBatch (0300) -> pollBatch (0362) -> queryRuc (0502) -> queryDe (0422) -> transmitEvent CANCELACION (0600)', async () => {
      vi.stubEnv('FISCAL_MODE', 'SANDBOX');
      vi.stubEnv('SIFEN_ALLOW_EXTERNAL_TRANSMISSION', 'true');

      const cert = generateOfflineSelfSignedCert({ commonName: '80012345-0 TEST', ruc: '80012345-0' });
      const certEnc = encryptVaultSecret(cert.certPem);
      const keyEnc = encryptVaultSecret(cert.keyPem);
      const cdcOk = '01800123450001001000000122026122111234567890';
      const executedSql: Array<{ sql: string; params: unknown[] }> = [];

      const transportMock = vi.fn(async (req: SifenSoapTransportRequest) => {
        if (req.url.includes('recibe-lote')) {
          return {
            httpStatus: 200,
            durationMs: 120,
            responseXml: `<rResEnviLoteDe><dCodRes>0300</dCodRes><dMsgRes>Recibido</dMsgRes><dProtConsLote>PROT-LOTE-99</dProtConsLote></rResEnviLoteDe>`,
          };
        }
        if (req.url.includes('consulta-lote')) {
          return {
            httpStatus: 200,
            durationMs: 95,
            responseXml: `<rResEnviConsLoteDe><dCodResLot>0362</dCodResLot><dMsgResLot>Concluido</dMsgResLot><gResProcLote><id>${cdcOk}</id><dEstRes>Aprobado</dEstRes><dProtAut>AUT-777</dProtAut><gResProc><dCodRes>0260</dCodRes><dMsgRes>OK</dMsgRes></gResProc></gResProcLote></rResEnviConsLoteDe>`,
          };
        }
        if (req.url.includes('consulta-ruc')) {
          return {
            httpStatus: 200,
            durationMs: 65,
            responseXml: `<rResEnviConsRUC><dCodRes>0502</dCodRes><dMsgRes>RUC hallado</dMsgRes><xContRUC><dRUCCons>80012345</dRUCCons><dRazCons>Sitto Test S.A.</dRazCons><dCodEstCons>ACT</dCodEstCons><dDesEstCons>ACTIVO</dDesEstCons><dRUCFactElec>S</dRUCFactElec></xContRUC></rResEnviConsRUC>`,
          };
        }
        if (req.url.includes('consulta.wsdl')) {
          return {
            httpStatus: 200,
            durationMs: 70,
            responseXml: `<rResEnviConsDe><dCodRes>0422</dCodRes><dMsgRes>CDC hallado</dMsgRes><xContenDE><dProtAut>AUT-777</dProtAut></xContenDE></rResEnviConsDe>`,
          };
        }
        return {
          httpStatus: 200,
          durationMs: 110,
          responseXml: `<rRetEnviEventoDe><gResProcEVe><dEstRes>Aprobado</dEstRes><dProtAut>EVT-AUT-1</dProtAut><gResProc><dCodRes>0600</dCodRes><dMsgRes>Cancelación aprobada</dMsgRes></gResProc></gResProcEVe></rRetEnviEventoDe>`,
        };
      });

      const batchRow = {
        batch_id: 5,
        company_id: 1,
        batch_code: 'LOTE-005',
        environment: 'TEST',
        doc_count: 1,
        zip_sha256: 'abc123',
        soap_envelope_xml: '<env:Envelope/>',
        status: 'PACKAGED_OFFLINE',
        dnit_lote_id: null as string | null,
        created_at: '2027-01-01T10:00:00.000Z',
      };

      const clientMock = {
        query: vi.fn(async (sql: string, params: unknown[] = []) => {
          executedSql.push({ sql, params });
          if (
            sql.includes("to_regclass('public.sifen_transmission_logs')") ||
            sql.includes("to_regclass('public.fin_py_rg90_ledger')")
          ) {
            return { rows: [{ tbl: 'ok' }] };
          }
          if (sql.includes('FROM sifen_company_configs')) {
            return {
              rows: [
                {
                  environment: 'TEST',
                  cert_pem_encrypted: certEnc,
                  key_pem_encrypted: keyEnc,
                  cert_valid_to: '2029-01-01T00:00:00.000Z',
                  cert_is_self_signed: true,
                },
              ],
            };
          }
          if (sql.includes('SELECT * FROM sifen_batches')) {
            return { rows: [batchRow] };
          }
          if (sql.includes('UPDATE sifen_batches')) {
            batchRow.status = String(params[2]);
            batchRow.dnit_lote_id = 'PROT-LOTE-99';
            return {
              rows: [
                {
                  ...batchRow,
                  last_dnit_code: params[4] ?? params[5] ?? null,
                },
              ],
            };
          }
          if (sql.includes('UPDATE sifen_documents')) {
            return {
              rows: [
                {
                  source_module: 'MOD05',
                  source_obj_type: 13,
                  source_doc_entry: 88,
                  cdc_44: cdcOk,
                },
              ],
            };
          }
          if (sql.includes('SELECT * FROM sifen_events')) {
            return {
              rows: [
                {
                  event_id: 9,
                  company_id: 1,
                  sifen_doc_id: 101,
                  cdc_44: cdcOk,
                  event_type: 'CANCELACION',
                  reason: 'Anulación',
                  status: 'SIGNED_OFFLINE',
                  event_xml_signed: '<gGroupGesEve/>',
                  created_at: '2027-01-01T10:00:00.000Z',
                },
              ],
            };
          }
          if (sql.includes('UPDATE sifen_events')) {
            return {
              rows: [
                {
                  event_id: 9,
                  company_id: 1,
                  sifen_doc_id: 101,
                  cdc_44: cdcOk,
                  event_type: 'CANCELACION',
                  reason: 'Anulación',
                  status: 'APPROVED',
                  dnit_protocol_num: 'EVT-AUT-1',
                  dnit_response_code: '0600',
                  dnit_response_msg: 'Cancelación aprobada',
                  created_at: '2027-01-01T10:00:00.000Z',
                },
              ],
            };
          }
          return { rows: [] };
        }),
        release: vi.fn(),
      } as unknown as PoolClient;

      const poolMock = {
        connect: vi.fn(async () => clientMock),
      } as unknown as Pool;

      const ctx = { companyId: 1, userId: 7 };
      const svc = new SifenPgService(poolMock, transportMock);
      vi.spyOn(svc, 'ensureSifenSchemaInitialized').mockResolvedValue();

      const txRes = await svc.transmitBatchToDnit(ctx, 5);
      expect(txRes.accepted).toBe(true);
      expect(txRes.dnitLoteId).toBe('PROT-LOTE-99');
      expect(txRes.batch.status).toBe('SENT_TEST');

      await expect(svc.transmitBatchToDnit(ctx, 5)).rejects.toMatchObject({
        code: 'SIFEN_BATCH_ALREADY_SENT',
        statusCode: 409,
      });

      const pollRes = await svc.pollBatchStatusFromDnit(ctx, 5);
      expect(pollRes.finished).toBe(true);
      expect(pollRes.updatedDocs[0]).toMatchObject({
        cdc44: cdcOk,
        status: 'APPROVED',
        protocolNum: 'AUT-777',
      });
      expect(
        executedSql.some((q) => q.sql.includes('UPDATE sls_invoices SET edocument_status'))
      ).toBe(true);

      const rucRes = await svc.queryRucFromDnit(ctx, '80012345-0');
      expect(rucRes.found).toBe(true);
      expect(rucRes.legalName).toBe('Sitto Test S.A.');

      const deRes = await svc.queryDnitStatus(ctx, cdcOk);
      expect(deRes.found).toBe(true);
      expect(deRes.localDocUpdated).toBe(true);

      const evtRes = await svc.transmitEventToDnit(ctx, 9);
      expect(evtRes.approved).toBe(true);
      expect(evtRes.event.status).toBe('APPROVED');
      expect(
        executedSql.some((q) => q.sql.includes('UPDATE fin_py_rg90_ledger SET status'))
      ).toBe(true);
      expect(transportMock).toHaveBeenCalledTimes(5);
    });

    it('rechaza hostnames no oficiales en mTLS (anti-SSRF) y preserva estado del lote ante HTTP 503', async () => {
      vi.stubEnv('FISCAL_MODE', 'SANDBOX');
      vi.stubEnv('SIFEN_ALLOW_EXTERNAL_TRANSMISSION', 'true');

      const cert = generateOfflineSelfSignedCert({ commonName: 'SSRF TEST', ruc: '80012345-0' });
      await expect(
        sendSifenSoapMtlsRequest({
          url: 'https://evil.example.com/de/ws/consultas/consulta-ruc.wsdl',
          soapXml: '<env:Envelope/>',
          certPem: cert.certPem,
          keyPem: cert.keyPem,
        })
      ).rejects.toThrowError(/Hostname DNIT no autorizado/);

      const certEnc = encryptVaultSecret(cert.certPem);
      const keyEnc = encryptVaultSecret(cert.keyPem);
      const batchStatusUpdates: string[] = [];

      const clientMock = {
        query: vi.fn(async (sql: string, params: unknown[] = []) => {
          if (sql.includes("to_regclass('public.sifen_transmission_logs')")) {
            return { rows: [{ tbl: 'sifen_transmission_logs' }] };
          }
          if (sql.includes('FROM sifen_company_configs')) {
            return {
              rows: [
                {
                  environment: 'TEST',
                  cert_pem_encrypted: certEnc,
                  key_pem_encrypted: keyEnc,
                  cert_valid_to: '2029-01-01T00:00:00.000Z',
                  cert_is_self_signed: true,
                },
              ],
            };
          }
          if (sql.includes('SELECT * FROM sifen_batches')) {
            return {
              rows: [
                {
                  batch_id: 8,
                  company_id: 1,
                  batch_code: 'LOTE-008',
                  environment: 'TEST',
                  doc_count: 1,
                  zip_sha256: 'abc',
                  soap_envelope_xml: '<env:Envelope/>',
                  status: 'SENT_TEST',
                  dnit_lote_id: 'PROT-8',
                  created_at: '2027-01-01T10:00:00.000Z',
                },
              ],
            };
          }
          if (sql.includes('UPDATE sifen_batches') && sql.includes('SET status =')) {
            batchStatusUpdates.push(String(params[2]));
          }
          return { rows: [] };
        }),
        release: vi.fn(),
      } as unknown as PoolClient;

      const svc = new SifenPgService(
        { connect: vi.fn(async () => clientMock) } as unknown as Pool,
        async () => ({
          httpStatus: 503,
          durationMs: 40,
          responseXml: '<html>503 Service Unavailable</html>',
        })
      );
      vi.spyOn(svc, 'ensureSifenSchemaInitialized').mockResolvedValue();

      await expect(svc.pollBatchStatusFromDnit({ companyId: 1, userId: 7 }, 8)).rejects.toMatchObject({
        code: 'SIFEN_DNIT_UPSTREAM_ERROR',
        statusCode: 502,
      });
      expect(batchStatusUpdates).toHaveLength(0);
    });
  });

  describe('Contratos SQL, RBAC, scripts de bootstrap y Route Handlers', () => {
    it('registra migración SQL idempotente con FORCE RLS, RBAC estricto y rutas API', () => {
      const sql = readProjectFile('prisma/erp_sprint4_sifen_online_2026.sql');
      const initScript = readProjectFile('scripts/supabase-workspaces-init.mjs');
      const cliUtils = readProjectFile('scripts/_db-cli-utils.mjs');
      const sqlManifest = readProjectFile('scripts/sql-manifest.mjs');
      const sifenHttp = readProjectFile('src/modules/sifen/sifen-http.ts');

      expect(sql).toContain('sifen_transmission_logs');
      expect(sql).toContain('FORCE ROW LEVEL SECURITY');
      expect(initScript).toContain('./sql-manifest.mjs');
      expect(cliUtils).toContain('./sql-manifest.mjs');
      expect(sqlManifest).toContain('prisma/erp_sprint4_sifen_online_2026.sql');
      expect(sifenHttp).toContain("['ADM.TIMBRADOS.MANAGE', 'ADM.COMPANY.MANAGE']");
      expect(resolveDefaultSifenPermissions('POST', '/api/v1/sifen/batches/abc/transmit')).toEqual([
        'ADM.TIMBRADOS.MANAGE',
        'ADM.COMPANY.MANAGE',
      ]);
      expect(resolveDefaultSifenPermissions('POST', '/api/v1/sifen/batches/5/poll')).toEqual([
        'ADM.TIMBRADOS.MANAGE',
        'ADM.COMPANY.MANAGE',
        'FIN.TAX_CLOSE.READ',
      ]);

      expect(fs.existsSync(path.join(ROOT, 'src/app/api/v1/sifen/readiness/route.ts'))).toBe(true);
      expect(
        fs.existsSync(path.join(ROOT, 'src/app/api/v1/sifen/batches/[batchId]/transmit/route.ts'))
      ).toBe(true);
      expect(
        fs.existsSync(path.join(ROOT, 'src/app/api/v1/sifen/batches/[batchId]/poll/route.ts'))
      ).toBe(true);
      expect(
        fs.existsSync(path.join(ROOT, 'src/app/api/v1/sifen/events/[eventId]/transmit/route.ts'))
      ).toBe(true);
      expect(fs.existsSync(path.join(ROOT, 'src/app/api/v1/sifen/query-de/route.ts'))).toBe(true);
      expect(fs.existsSync(path.join(ROOT, 'src/app/api/v1/sifen/query-ruc/route.ts'))).toBe(true);
    });
  });
});
