// ============================================================================
// SITTO ERP — MÓDULO 16: INTEGRACIONES, WEBHOOKS HMAC, DTW, ODATA Y SIFEN PY
// ============================================================================

import type { ErpTableName, VersionedTenantEntity } from '@/erp/kernel';

export type WebhookCircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN' | 'DEAD_LETTER';

export interface IntegrationWebhookRecord extends VersionedTenantEntity {
  name: string;
  targetUrl: string;
  eventTypes: string[];
  secretHash: string;
  circuitState: WebhookCircuitState;
  consecutiveFailures: number;
  nextRetryBackoffSeconds?: number;
  lastError?: string;
  active: boolean;
}

export interface IdempotencyKeyRecord extends VersionedTenantEntity {
  idempotencyKey: string;
  payloadHash: string;
  responseJson: string;
}

export type DtwImportEntityType = 'BUSINESS_PARTNER' | 'ITEM' | 'COA' | 'OPENING_BALANCES';
export type DtwCommitMode = 'DRY_RUN' | 'COMMIT_ALL_OR_NONE' | 'COMMIT_PARTIAL';

export interface DtwImportRowResult {
  rowIndex: number;
  businessKey?: string;
  ok: boolean;
  entityId?: string;
  error?: string;
}

export interface DtwImportResult {
  entityType: DtwImportEntityType;
  commitMode: DtwCommitMode;
  totalRows: number;
  succeededCount: number;
  failedCount: number;
  committed: boolean;
  rows: DtwImportRowResult[];
  errorReportCsv: string;
}

export interface ODataBatchSubRequest {
  method: 'GET' | 'POST';
  collection: ErpTableName;
  payload?: Record<string, unknown>;
}

export interface ODataBatchSubResponse {
  status: number;
  body: unknown;
}

export interface ParaguaySifenDocumentResult {
  countryCode: 'PY_SIFEN';
  cdc44: string;
  verificadorMod11: number;
  xmlDeV150: string;
  qrUrl: string;
  signedQueued: boolean;
}
