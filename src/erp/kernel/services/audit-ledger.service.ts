// ============================================================================
// SITTO ERP KERNEL — SERVICIO DE AUDIT LEDGER INMUTABLE (SHA-256 ENCADENADO)
// Cumple ISO 27001 / SOX: registra before/after JSON y detecta cualquier alteración.
// ============================================================================

import type { ErpPersistenceDriver, VersionedTenantEntity } from '../../persistence/driver';
import { generateSecureId, sha256Hex } from '../crypto';
import type { ErpAuditTrailEntry, ErpModuleKey, TenantId, UserId } from '../types';

export const AUDIT_GENESIS_HASH_SHA256 =
  '0000000000000000000000000000000000000000000000000000000000000000';

export interface PersistedAuditLedgerRecord
  extends ErpAuditTrailEntry,
    VersionedTenantEntity {}

export interface RecordAuditInput {
  tenantId: TenantId;
  actorUserId: UserId;
  module: ErpModuleKey;
  entityType: string;
  entityId: string;
  action: string;
  idempotencyKey?: string;
  before?: unknown;
  after?: unknown;
  occurredAtUtc?: string;
}

export interface AuditChainVerificationResult {
  valid: boolean;
  verifiedCount: number;
  corruptedSequence?: number;
  error?: string;
}

function canonicalAuditPayload(entry: {
  sequence: number;
  tenantId: string;
  actorUserId: string;
  module: string;
  entityType: string;
  entityId: string;
  action: string;
  occurredAtUtc: string;
  beforeSnapshotJson: string | null;
  afterSnapshotJson: string | null;
  prevHashSha256: string;
}): string {
  return [
    entry.prevHashSha256,
    String(entry.sequence),
    entry.tenantId,
    entry.actorUserId,
    entry.module,
    entry.entityType,
    entry.entityId,
    entry.action,
    entry.occurredAtUtc,
    entry.beforeSnapshotJson ?? 'NULL',
    entry.afterSnapshotJson ?? 'NULL',
  ].join('|');
}

export class AuditLedgerService {
  constructor(private readonly driver: ErpPersistenceDriver) {}

  async record(input: RecordAuditInput): Promise<PersistedAuditLedgerRecord> {
    const col = this.driver.collection<PersistedAuditLedgerRecord>('audit_ledger');
    const existing = await col.listByTenant(input.tenantId, { includeDeleted: true });

    if (input.idempotencyKey) {
      const dup = existing.find((e) => e.idempotencyKey === input.idempotencyKey);
      if (dup) return dup;
    }

    existing.sort((a, b) => a.sequence - b.sequence);
    const last = existing[existing.length - 1];
    const sequence = last ? last.sequence + 1 : 1;
    const prevHashSha256 = last ? last.hashSha256 : AUDIT_GENESIS_HASH_SHA256;
    const occurredAtUtc = input.occurredAtUtc ?? new Date().toISOString();
    const beforeSnapshotJson =
      input.before !== undefined ? JSON.stringify(input.before) : null;
    const afterSnapshotJson =
      input.after !== undefined ? JSON.stringify(input.after) : null;

    const hashSha256 = await sha256Hex(
      canonicalAuditPayload({
        sequence,
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        module: input.module,
        entityType: input.entityType,
        entityId: input.entityId,
        action: input.action,
        occurredAtUtc,
        beforeSnapshotJson,
        afterSnapshotJson,
        prevHashSha256,
      })
    );

    const record: PersistedAuditLedgerRecord = {
      id: generateSecureId('aud'),
      tenantId: input.tenantId,
      sequence,
      actorUserId: input.actorUserId,
      module: input.module,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      idempotencyKey: input.idempotencyKey,
      occurredAtUtc,
      beforeSnapshotJson,
      afterSnapshotJson,
      prevHashSha256,
      hashSha256,
      version: 1,
      createdAtUtc: occurredAtUtc,
      updatedAtUtc: occurredAtUtc,
      deletedAtUtc: null,
    };

    return col.insert(record);
  }

  async listByTenant(tenantId: TenantId): Promise<PersistedAuditLedgerRecord[]> {
    const col = this.driver.collection<PersistedAuditLedgerRecord>('audit_ledger');
    const rows = await col.listByTenant(tenantId, { includeDeleted: true });
    return rows.sort((a, b) => a.sequence - b.sequence);
  }

  async verifyChain(tenantId: TenantId): Promise<AuditChainVerificationResult> {
    const entries = await this.listByTenant(tenantId);
    let expectedPrevHash = AUDIT_GENESIS_HASH_SHA256;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.sequence !== i + 1) {
        return {
          valid: false,
          verifiedCount: i,
          corruptedSequence: entry.sequence,
          error: `Salto de secuencia detectado en índice ${i + 1} (encontrado #${entry.sequence}).`,
        };
      }
      if (entry.prevHashSha256 !== expectedPrevHash) {
        return {
          valid: false,
          verifiedCount: i,
          corruptedSequence: entry.sequence,
          error: `Cadena rota en registro #${entry.sequence}: prevHashSha256 no coincide.`,
        };
      }

      const recomputed = await sha256Hex(
        canonicalAuditPayload({
          sequence: entry.sequence,
          tenantId: entry.tenantId,
          actorUserId: entry.actorUserId,
          module: entry.module,
          entityType: entry.entityType,
          entityId: entry.entityId,
          action: entry.action,
          occurredAtUtc: entry.occurredAtUtc,
          beforeSnapshotJson: entry.beforeSnapshotJson,
          afterSnapshotJson: entry.afterSnapshotJson,
          prevHashSha256: entry.prevHashSha256,
        })
      );

      if (recomputed !== entry.hashSha256) {
        return {
          valid: false,
          verifiedCount: i,
          corruptedSequence: entry.sequence,
          error: `Alteración detectada en registro #${entry.sequence}: el digest SHA-256 no coincide.`,
        };
      }

      expectedPrevHash = entry.hashSha256;
    }

    return {
      valid: true,
      verifiedCount: entries.length,
    };
  }
}
