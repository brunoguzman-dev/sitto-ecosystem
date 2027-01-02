// ============================================================================
// SITTO ERP — MÓDULO 17: CONTRATOS Y CATÁLOGOS SIFEN v150 (DNIT PARAGUAY)
// Estrictamente browser-safe (sin dependencias Node.js).
// ============================================================================

export type SifenDocTypeCode = 'FE' | 'AFE' | 'NCE' | 'NDE' | 'NRE';

export type SifenITiDE = 1 | 4 | 5 | 6 | 7;

export type SifenEnvironment = 'OFFLINE_VALIDATED' | 'TEST' | 'PRODUCTION';

export type SifenDocStatus =
  | 'DRAFT'
  | 'SIGNED_OFFLINE'
  | 'CONTINGENCY_PENDING'
  | 'QUEUED_BATCH'
  | 'SENT_TEST'
  | 'SENT_PROD'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'INUTILIZED';

export type SifenEventType =
  | 'CANCELACION'
  | 'INUTILIZACION'
  | 'CONFORMIDAD'
  | 'DISCONFORMIDAD'
  | 'DESCONOCIMIENTO'
  | 'NOTIFICACION_RECEPCION'
  | 'NOMINACION';

export type SifenSourceModule = 'MOD05' | 'MOD06' | 'MOD09' | 'MANUAL';

export class SifenApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'SifenApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const SIFEN_ITIDE_MAP: Record<
  SifenDocTypeCode,
  { iTiDE: SifenITiDE; padded: string; dDesTiDE: string }
> = {
  FE: { iTiDE: 1, padded: '01', dDesTiDE: 'Factura electrónica' },
  AFE: { iTiDE: 4, padded: '04', dDesTiDE: 'Autofactura electrónica' },
  NCE: { iTiDE: 5, padded: '05', dDesTiDE: 'Nota de crédito electrónica' },
  NDE: { iTiDE: 6, padded: '06', dDesTiDE: 'Nota de débito electrónica' },
  NRE: { iTiDE: 7, padded: '07', dDesTiDE: 'Nota de remisión electrónica' },
};

export const SIFEN_INNOMINADO_MAX_PYG = 7_000_000;

export type SifenFiscalMode = 'OFFLINE_VALIDATED' | 'SANDBOX' | 'PRODUCTION';

export function resolveConfiguredFiscalMode(
  rawMode: string | undefined = process.env.FISCAL_MODE
): SifenFiscalMode {
  const upper = String(rawMode ?? 'OFFLINE_VALIDATED').trim().toUpperCase();
  if (upper === 'PRODUCTION') return 'PRODUCTION';
  if (upper === 'SANDBOX') return 'SANDBOX';
  return 'OFFLINE_VALIDATED';
}

/**
 * Valida si un ambiente SIFEN destino (`OFFLINE_VALIDATED`, `TEST`, `PRODUCTION`)
 * está permitido según `FISCAL_MODE`:
 * - `OFFLINE_VALIDATED` (default o desconocido): solo `OFFLINE_VALIDATED` (bloquea `TEST` y `PRODUCTION`).
 * - `SANDBOX`: permite `OFFLINE_VALIDATED` y `TEST` (bloquea `PRODUCTION`).
 * - `PRODUCTION`: permite todos los ambientes.
 */
export function assertSifenEnvironmentAllowed(
  requestedEnv: SifenEnvironment,
  rawFiscalMode: string | undefined = process.env.FISCAL_MODE
): void {
  const mode = resolveConfiguredFiscalMode(rawFiscalMode);
  if (mode === 'OFFLINE_VALIDATED' && requestedEnv !== 'OFFLINE_VALIDATED') {
    throw new SifenApiError(
      403,
      'SIFEN_OFFLINE_ONLY',
      `El sistema opera en FISCAL_MODE=OFFLINE_VALIDATED; no se permite pasar al ambiente ${requestedEnv}.`
    );
  }
  if (mode === 'SANDBOX' && requestedEnv === 'PRODUCTION') {
    throw new SifenApiError(
      403,
      'SIFEN_PRODUCTION_LOCKED',
      'No está habilitado pasar a ambiente PRODUCTION mientras FISCAL_MODE=SANDBOX.'
    );
  }
}

export const SIFEN_EVENT_CODES: Record<
  SifenEventType,
  { code: number; label: string; groupTag: string; issuerRole: 'EMISOR' | 'RECEPTOR' }
> = {
  CANCELACION: {
    code: 1,
    label: 'Cancelación de DE',
    groupTag: 'gGroupTiEvt/rGeVeCan',
    issuerRole: 'EMISOR',
  },
  INUTILIZACION: {
    code: 2,
    label: 'Inutilización de rango numérico',
    groupTag: 'gGroupTiEvt/rGeVeInu',
    issuerRole: 'EMISOR',
  },
  NOTIFICACION_RECEPCION: {
    code: 10,
    label: 'Notificación de recepción',
    groupTag: 'gGroupTiEvt/rGeVeNotRec',
    issuerRole: 'RECEPTOR',
  },
  CONFORMIDAD: {
    code: 11,
    label: 'Conformidad del receptor',
    groupTag: 'gGroupTiEvt/rGeVeConf',
    issuerRole: 'RECEPTOR',
  },
  DISCONFORMIDAD: {
    code: 12,
    label: 'Disconformidad del receptor',
    groupTag: 'gGroupTiEvt/rGeVeDisconf',
    issuerRole: 'RECEPTOR',
  },
  DESCONOCIMIENTO: {
    code: 13,
    label: 'Desconocimiento de operación',
    groupTag: 'gGroupTiEvt/rGeVeDescon',
    issuerRole: 'RECEPTOR',
  },
  NOMINACION: {
    code: 14,
    label: 'Nominación de receptor innominado',
    groupTag: 'gGroupTiEvt/rGeVeNom',
    issuerRole: 'EMISOR',
  },
};

export const SIFEN_NCDE_REASONS: ReadonlyArray<{ code: number; label: string }> = [
  { code: 1, label: 'Devolución y Ajuste de precios' },
  { code: 2, label: 'Devolución' },
  { code: 3, label: 'Descuento' },
  { code: 4, label: 'Bonificación' },
  { code: 5, label: 'Crédito incobrable' },
  { code: 6, label: 'Recupero de costo' },
  { code: 7, label: 'Recupero de gasto' },
  { code: 8, label: 'Ajuste de precio' },
];

export const SIFEN_NRE_REASONS: ReadonlyArray<{ code: number; label: string }> = [
  { code: 1, label: 'Traslado por ventas' },
  { code: 2, label: 'Traslado por consignación' },
  { code: 3, label: 'Exportación' },
  { code: 4, label: 'Traslado por compra' },
  { code: 5, label: 'Importación' },
  { code: 6, label: 'Traslado por devolución' },
  { code: 7, label: 'Traslado entre locales de la empresa' },
  { code: 8, label: 'Traslado de bienes por transformación' },
  { code: 9, label: 'Traslado de bienes por reparación' },
  { code: 10, label: 'Traslado por emisor móvil' },
  { code: 11, label: 'Exhibición o demostración' },
  { code: 12, label: 'Participación en ferias' },
  { code: 13, label: 'Traslado de encomienda' },
  { code: 14, label: 'Decomiso' },
];

export const SIFEN_IND_PRES_MAP: Record<number, string> = {
  1: 'Operación presencial',
  2: 'Operación electrónica',
  3: 'Operación telemarketing',
  4: 'Venta a domicilio',
  5: 'Operación bancaria',
  6: 'Operación cíclica',
  9: 'Otro',
};

export const SIFEN_PAYMENT_TYPE_MAP: Record<number, string> = {
  1: 'Efectivo',
  2: 'Cheque',
  3: 'Tarjeta de crédito',
  4: 'Tarjeta de débito',
  5: 'Transferencia',
  6: 'Giro',
  7: 'Billetera electrónica',
  8: 'Tarjeta empresarial',
  9: 'Vale',
  10: 'Retención',
  11: 'Pago por anticipo',
  12: 'Valor fiscal',
  13: 'Valor comercial',
  14: 'Compensación',
  15: 'Permuta',
  16: 'Pago bancario',
  17: 'Pago Móvil',
  18: 'Donación',
  19: 'Promoción',
  20: 'Consumo Interno',
  21: 'Pago Electrónico',
  99: 'Otro',
};

export interface SifenValidationReport {
  ok: boolean;
  errors: string[];
  warnings: string[];
  checks: {
    xmlWellFormed: boolean;
    xmllintPassed: boolean | null;
    version150: boolean;
    cdcValid: boolean;
    xmlDsigValid: boolean;
    qrHashValid: boolean | null;
    totalsBalanced: boolean;
    typeGroupsValid: boolean;
  };
}

export interface SifenConfigDto {
  companyId: number;
  environment: SifenEnvironment;
  idCsc: string;
  hasCsc: boolean;
  hasCertificate: boolean;
  certSubject: string | null;
  certIssuer: string | null;
  certSerial: string | null;
  certValidFrom: string | null;
  certValidTo: string | null;
  certFingerprintSha256: string | null;
  certIsSelfSigned: boolean;
  contingencyActive: boolean;
  contingencyStartedAt: string | null;
  contingencyReason: string | null;
  outboundEnabled: boolean;
  updatedAt: string | null;
}

export interface SifenDocumentDto {
  sifenDocId: number;
  companyId: number;
  sourceModule: SifenSourceModule;
  sourceObjType: number;
  sourceDocEntry: number;
  docTypeCode: SifenDocTypeCode;
  iTiDE: SifenITiDE;
  timbradoNumber: string;
  voucherNumber: string;
  seriesCode?: string | null;
  cdc44: string;
  securityCode: string;
  emissionType: 1 | 2;
  issueTimestamp: string;
  contingencyDeadlineAt: string | null;
  recipientTaxId: string | null;
  recipientName: string;
  currencyCode: string;
  exchangeRate?: string;
  totalOpeLc: string;
  totalIvaLc: string;
  dRedonLc?: string;
  totalGs?: string | null;
  autoEmitted?: boolean;
  itemCount: number;
  status: SifenDocStatus;
  digestValue: string;
  qrUrl: string;
  validationOk: boolean;
  validationReport: SifenValidationReport;
  batchId: number | null;
  dnitProtocolNum: string | null;
  dnitResponseCode: string | null;
  dnitResponseMsg: string | null;
  rg90Synced: boolean;
  createdAt: string;
  xmlUnsigned?: string;
  xmlSigned?: string;
}

export interface SifenBatchDto {
  batchId: number;
  companyId: number;
  batchCode: string;
  environment: SifenEnvironment;
  docCount: number;
  zipSha256: string;
  status: 'PACKAGED_OFFLINE' | 'SENT_TEST' | 'SENT_PROD' | 'PROCESSING' | 'PROCESSED' | 'REJECTED';
  dnitLoteId: string | null;
  createdAt: string;
  sentAt?: string | null;
  processedAt?: string | null;
  lastPolledAt?: string | null;
  pollAttempts?: number;
  lastDnitCode?: string | null;
  lastDnitMsg?: string | null;
  soapEnvelopeXml?: string;
}

export interface SifenEventDto {
  eventId: number;
  companyId: number;
  sifenDocId: number | null;
  cdc44: string | null;
  eventType: SifenEventType;
  reason: string;
  status: 'SIGNED_OFFLINE' | 'SENT_TEST' | 'SENT_PROD' | 'APPROVED' | 'REJECTED';
  dnitProtocolNum: string | null;
  dnitResponseCode?: string | null;
  dnitResponseMsg?: string | null;
  sentAt?: string | null;
  createdAt: string;
  eventXmlSigned?: string;
}

export type SifenSoapOperation =
  | 'RECIBE_LOTE'
  | 'CONSULTA_LOTE'
  | 'CONSULTA_DE'
  | 'CONSULTA_RUC'
  | 'EVENTO'
  | 'RECIBE_DE';

export interface SifenTransmissionLogDto {
  logId: number;
  companyId: number;
  operation: SifenSoapOperation;
  environment: SifenEnvironment;
  endpointUrl: string;
  targetRef: string | null;
  httpStatus: number | null;
  dnitCode: string | null;
  dnitMessage: string | null;
  durationMs: number;
  success: boolean;
  createdAt: string;
}

export interface SifenReadinessCheckItem {
  id: string;
  label: string;
  ok: boolean;
  severity: 'REQUIRED_SANDBOX' | 'REQUIRED_PROD' | 'INFO';
  detail: string;
}

export interface SifenHomologationReadinessDto {
  fiscalMode: SifenFiscalMode;
  outboundAllowed: boolean;
  activeEnvironment: SifenEnvironment;
  offlineReady: boolean;
  sandboxReady: boolean;
  productionReady: boolean;
  checks: SifenReadinessCheckItem[];
  endpoints: {
    testBase: string;
    prodBase: string;
  };
  recentLogs: SifenTransmissionLogDto[];
}

export interface SifenRucQueryResultDto {
  found: boolean;
  ruc: string;
  legalName: string | null;
  statusCode: string | null;
  statusDesc: string | null;
  isElectronicInvoicer: boolean;
  dnitCode: string;
  dnitMsg: string;
  environment: SifenEnvironment;
}

export interface SifenDeQueryResultDto {
  found: boolean;
  cdc44: string;
  dnitCode: string;
  dnitMsg: string;
  protocolNum: string | null;
  docStatus: string | null;
  localDocUpdated: boolean;
  environment: SifenEnvironment;
}

export function evaluateSifenHomologationReadiness(params: {
  config: SifenConfigDto;
  fiscalMode: SifenFiscalMode;
  outboundAllowed: boolean;
  vaultKeyConfigured: boolean;
  now?: Date;
}): Omit<SifenHomologationReadinessDto, 'recentLogs'> {
  const now = params.now ?? new Date();
  const { config, fiscalMode, outboundAllowed, vaultKeyConfigured } = params;

  const certValidToMs = config.certValidTo ? Date.parse(config.certValidTo) : NaN;
  const certNotExpired =
    config.hasCertificate && (!Number.isFinite(certValidToMs) || certValidToMs > now.getTime());

  const checks: SifenReadinessCheckItem[] = [
    {
      id: 'certificate_loaded',
      label: 'Certificado digital X.509 cargado',
      ok: config.hasCertificate,
      severity: 'REQUIRED_SANDBOX',
      detail: config.hasCertificate
        ? config.certSubject || 'Certificado cifrado en bóveda AES-256-GCM.'
        : 'Subí tu certificado .p12/.pem o generá uno de prueba offline.',
    },
    {
      id: 'certificate_valid_date',
      label: 'Vigencia del certificado activa',
      ok: certNotExpired,
      severity: 'REQUIRED_SANDBOX',
      detail: config.hasCertificate
        ? certNotExpired
          ? `Vigente hasta ${config.certValidTo?.slice(0, 10) ?? '—'}`
          : `Certificado vencido (${config.certValidTo?.slice(0, 10) ?? 'fecha inválida'}).`
        : 'Pendiente de carga de certificado.',
    },
    {
      id: 'csc_loaded',
      label: 'Código de Seguridad del Contribuyente (CSC)',
      ok: config.hasCsc,
      severity: 'REQUIRED_SANDBOX',
      detail: config.hasCsc
        ? `IdCSC ${config.idCsc} cifrado en bóveda.`
        : 'Configurá IdCSC y CSC asignados en Marangatú.',
    },
    {
      id: 'vault_key',
      label: 'Llave maestra de bóveda (SIFEN_CERT_ENCRYPTION_KEY)',
      ok: vaultKeyConfigured,
      severity: 'REQUIRED_PROD',
      detail: vaultKeyConfigured
        ? 'Llave maestra AES-256 configurada.'
        : 'Falta SIFEN_CERT_ENCRYPTION_KEY (>=32 chars) obligatoria para producción.',
    },
    {
      id: 'ca_certificate',
      label: 'Certificado emitido por Prestador Autorizado (sin autofirma)',
      ok: config.hasCertificate && !config.certIsSelfSigned,
      severity: 'REQUIRED_PROD',
      detail: !config.hasCertificate
        ? 'Sin certificado cargado.'
        : config.certIsSelfSigned
          ? 'El certificado actual es autofirmado (solo válido en OFFLINE/Homologación local).'
          : `Emitido por ${config.certIssuer || 'AC autorizada'}.`,
    },
    {
      id: 'fiscal_mode_gate',
      label: 'FISCAL_MODE y compuerta de transmisión externa',
      ok: outboundAllowed && (fiscalMode === 'SANDBOX' || fiscalMode === 'PRODUCTION'),
      severity: 'REQUIRED_SANDBOX',
      detail: outboundAllowed
        ? `FISCAL_MODE=${fiscalMode} con SIFEN_ALLOW_EXTERNAL_TRANSMISSION=true.`
        : `Bloqueado por seguridad (FISCAL_MODE=${fiscalMode}). Requiere autorización explícita para activar SANDBOX/PRODUCTION.`,
    },
  ];

  const offlineReady = config.hasCertificate && config.hasCsc;
  const sandboxReady =
    offlineReady &&
    certNotExpired &&
    outboundAllowed &&
    (fiscalMode === 'SANDBOX' || fiscalMode === 'PRODUCTION');
  const productionReady =
    sandboxReady &&
    fiscalMode === 'PRODUCTION' &&
    !config.certIsSelfSigned &&
    vaultKeyConfigured;

  return {
    fiscalMode,
    outboundAllowed,
    activeEnvironment: config.environment,
    offlineReady,
    sandboxReady,
    productionReady,
    checks,
    endpoints: {
      testBase: 'https://sifen-test.set.gov.py',
      prodBase: 'https://sifen.set.gov.py',
    },
  };
}

export interface SifenMonitorSummaryDto {
  totalCount: number;
  signedOfflineCount: number;
  contingencyPendingCount: number;
  queuedBatchCount: number;
  approvedCount: number;
  cancelledCount: number;
  byDocType: Record<SifenDocTypeCode, number>;
  batchesCount: number;
  eventsCount: number;
  inboxCount?: number;
}

export interface SifenInboxDocumentDto {
  inboxDocId: number;
  companyId: number;
  cdc44: string;
  docTypeCode: SifenDocTypeCode;
  iTiDE: SifenITiDE;
  issuerRuc: string;
  issuerName: string;
  timbradoNumber: string;
  voucherNumber: string;
  issueTimestamp: string;
  currencyCode: string;
  totalOpeLc: string;
  totalIvaLc: string;
  totalGs: string;
  validationOk: boolean;
  validationReport: SifenValidationReport;
  rg90EntryId: number | null;
  linkedPurDocEntry: number | null;
  lastEventType: SifenEventType | null;
  status: 'RECEIVED_OFFLINE' | 'VALIDATED' | 'NOTIFIED' | 'CONFIRMED' | 'DISPUTED' | 'REJECTED_UNKNOWN';
  createdAt: string;
}

export interface SifenCanonicalItemInput {
  lineNum: number;
  itemCode: string;
  description: string;
  sifenUomCode: string;
  uomLabel: string;
  ncmCode?: string | null;
  quantity: string;
  unitPrice: string;
  discountAmount?: string;
  taxRatePct: 10 | 5 | 0;
  iAfecIVA?: 1 | 2 | 3 | 4;
  propIvaPct?: number | string;
  lineSubtotal: string;
  lineTax: string;
  lineTotal: string;
}

export interface SifenCanonicalDeInput {
  environment: SifenEnvironment;
  idCsc: string;
  csc: string;
  header: {
    docTypeCode: SifenDocTypeCode;
    timbradoNumber: string;
    timbradoValidFrom: string;
    establishmentCode: string;
    emissionPointCode: string;
    docNumber: string;
    serieNum?: string | null;
    issueTimestamp: string; // YYYY-MM-DDTHH:MM:SS
    emissionType?: 1 | 2; // 1 = Normal, 2 = Contingencia
    infoEmi?: string | null;
    infoFisc?: string | null;
    securityCode?: string | null;
  };
  operation: {
    tipTra?: number; // 1 = Venta mercadería, 2 = Prestación servicios, 3 = Mixto
    tImp?: 1 | 2 | 3 | 4 | 5;
    currencyCode: string;
    exchangeRate?: string;
    sedecoRoundingEnabled?: boolean;
    saleCondition?: 'CONTADO' | 'CREDITO';
    creditTermDays?: number;
    installmentsCount?: number;
    indPres?: number;
    paymentTypeCode?: number;
    payments?: Array<{
      paymentTypeCode: number;
      amount: string | number;
      currencyCode?: string;
      exchangeRate?: string;
    }>;
    installments?: Array<{
      currencyCode?: string;
      amount: string | number;
      dueDate: string;
    }>;
  };
  issuer: {
    ruc: string;
    legalName: string;
    tradeName?: string | null;
    tipCont?: 1 | 2; // 1 = Persona física, 2 = Persona jurídica
    tipReg?: number; // 3 = Régimen General, 8 = Otros
    address: string;
    houseNumber?: string;
    departmentCode: number;
    departmentName: string;
    districtCode?: number;
    districtName: string;
    cityCode?: number;
    cityName: string;
    phone?: string;
    email?: string;
    activityCode: string;
    activityDesc: string;
    economicActivities?: Array<{ code: string; description: string }>;
  };
  recipient: {
    natRec: 1 | 2; // 1 = Contribuyente, 2 = No contribuyente
    tiOpe: 1 | 2 | 3 | 4; // 1 = B2B, 2 = B2C, 3 = B2G, 4 = B2F
    countryCode?: string;
    tiContRec?: 1 | 2;
    ruc?: string | null;
    tipIdRec?: 1 | 2 | 3 | 4 | 5 | 6 | 9;
    numIdRec?: string | null;
    name: string;
    address?: string | null;
    departmentCode?: number;
    departmentName?: string;
    districtCode?: number;
    districtName?: string;
    cityCode?: number;
    cityName?: string;
    phone?: string | null;
    email?: string | null;
    bpCode?: string | null;
  };
  items: SifenCanonicalItemInput[];
  afe?: {
    iNatVen: 1 | 2;
    dDesNatVen: string;
    iTipIDVen: 1 | 2 | 3 | 4;
    dNumIDVen: string;
    dNomVen: string;
    dDirVen: string;
    cDepVen: number;
    dDesDepVen: string;
    cDisVen?: number;
    dDesDisVen?: string;
    cCiuVen?: number;
    dDesCiuVen?: string;
  };
  ncde?: {
    iMotEmi: number;
    dDesMotEmi: string;
  };
  associatedDe?: {
    iTipDocAso: 1 | 2 | 3; // 1 = Electrónico (CDC), 2 = Impreso, 3 = Constancia
    dCdCDERef?: string | null;
    dNTimDI?: string | null;
    dEstDocAso?: string | null;
    dPExpDocAso?: string | null;
    dNumDocAso?: string | null;
    iTipoDocAso?: number;
    dFecEmiDI?: string | null;
    iTipCons?: 1 | 2;
    dNumCons?: string | null;
    dNumControl?: string | null;
  };
  nre?: {
    iMotEmiNR: number;
    dDesMotEmiNR: string;
    iRespEmiNR: 1 | 2 | 3 | 4 | 5;
    dKmR?: number;
    dFecEm?: string;
    dFecIniTras: string;
    dFecFinTras: string;
    dDirLocSal: string;
    cDepSal: number;
    dDesDepSal: string;
    dDirLocEnt: string;
    cDepEnt: number;
    dDesDepEnt: string;
    driverDocNumber: string;
    driverName: string;
    driverAddress?: string | null;
    vehiclePlate: string;
    vehicleType?: string | null;
    vehicleBrand?: string | null;
    trailerPlate?: string | null;
    carrierTaxId?: string | null;
    carrierName?: string | null;
    iTipTrans?: 1 | 2;
    iModTrans?: 1 | 2 | 3 | 4;
    iRespFlete?: 1 | 2 | 3 | 4;
    mermaTolerancePct?: number | null;
  };
}
