// ============================================================================
// SITTO ERP — MÓDULO 16B: LOCALIZACIÓN FISCAL PARAGUAY (PY_SIFEN DNIT/SET)
// Timbrados, RUC Módulo 11, Emisión DE v150, CDC 44 dígitos, KuDE HTML,
// Eventos 48h / Inutilización, Contingencia Automática, Libros RG 90 y Tesaka.
// ============================================================================

import type { MinorUnitAmount, VersionedTenantEntity } from '@/erp/kernel';

export type SifenEnvironment = 'SANDBOX' | 'PRODUCTION';
export type SifenEdocTypeCode = '01' | '04' | '05' | '07'; // 01=FE, 04=AFE, 05=NCE, 07=NRE
export type SifenEdocStatus =
  | 'PENDING_SIGN'
  | 'SIGNED_QUEUED'
  | 'SENT_BATCH'
  | 'AUTHORIZED'
  | 'AUTHORIZED_WITH_OBS'
  | 'REJECTED'
  | 'CONTINGENCY_PENDING'
  | 'CANCELLED_FISCAL'
  | 'UNUSED_VOIDED';

export interface RucValidationResult {
  valid: boolean;
  rucBase: string;
  dvComputed: number;
  formatted: string;
  error?: string;
}

export interface FiscalAuthorizationRecord extends VersionedTenantEntity {
  localizationCode: 'PY_SIFEN';
  timbradoNumber: string; // 8 dígitos DNIT
  issuerRuc: string; // Formato 80012345-X validado Mod-11
  issuerLegalName: string;
  establishmentCode: string; // ej. '001'
  emissionPointCode: string; // ej. '001'
  validFromIso: string;
  validToIso: string;
  initialNumber: number;
  nextNumber: number;
  lastNumber: number;
  cscId: string;
  cscSecretHash: string;
  environment: SifenEnvironment;
  isContingencySeries: boolean;
  active: boolean;
}

export interface ElectronicDocumentRecord extends VersionedTenantEntity {
  localizationCode: 'PY_SIFEN';
  sourceObjType: 13 | 14 | 15 | 18;
  sourceDocId: string;
  sourceDocNumber: string;
  fiscalNumberFormatted: string; // 001-001-0000001
  edocTypeCode: SifenEdocTypeCode;
  authorizationId: string;
  timbradoNumber: string;
  issuerRuc: string;
  issuerLegalName: string;
  recipientTaxIdOpt?: string;
  recipientName: string;
  postingDateIso: string;
  cdc44: string;
  qrUrl: string;
  xmlSigned: string;
  kudeHtml: string;
  totalGrossMinor: MinorUnitAmount;
  iva10Minor: MinorUnitAmount;
  iva5Minor: MinorUnitAmount;
  exemptMinor: MinorUnitAmount;
  environment: SifenEnvironment;
  isContingency: boolean;
  status: SifenEdocStatus;
  authorityCode: string;
  protocolNumber?: string;
  authorizedAtUtc?: string;
  cancelledAtUtc?: string;
}

export type FiscalEventType =
  | 'CANCELLATION'
  | 'VOID_RANGE'
  | 'CONFORMITY'
  | 'DISCONFORMITY';

export interface ElectronicDocumentEventRecord extends VersionedTenantEntity {
  edocId?: string;
  authorizationId?: string;
  eventType: FiscalEventType;
  reasonText: string;
  rangeFromNum?: number;
  rangeToNum?: number;
  status: 'ACCEPTED' | 'REJECTED';
  protocolNumber: string;
  eventTimestampIso: string;
}

export interface Rg90TaxBookReport {
  bookType: 'VENTAS' | 'COMPRAS';
  fromDateIso: string;
  toDateIso: string;
  rowsCount: number;
  totalGrossMinor: MinorUnitAmount;
  totalIva10Minor: MinorUnitAmount;
  totalIva5Minor: MinorUnitAmount;
  totalExemptMinor: MinorUnitAmount;
  csv: string;
}

export interface TesakaWithholdingReport {
  fromDateIso: string;
  toDateIso: string;
  count: number;
  totalWithheldMinor: MinorUnitAmount;
  csv: string;
  vouchers: {
    paymentNumber: string;
    dateIso: string;
    partnerName: string;
    partnerTaxId?: string;
    netPaidMinor: MinorUnitAmount;
    withheldMinor: MinorUnitAmount;
  }[];
}
