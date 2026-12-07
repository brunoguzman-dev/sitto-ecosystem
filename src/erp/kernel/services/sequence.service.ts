// ============================================================================
// SITTO ERP KERNEL — SERVICIO DE NUMERACIÓN DOCUMENTAL CORRELATIVA ATÓMICA
// Emite series sin huecos por (tenantId, docType, year) simulando SELECT ... FOR UPDATE
// mediante lock pesimista ordenado + rollback transaccional estricto.
// ============================================================================

import type { ErpPersistenceDriver, VersionedTenantEntity } from '../../persistence/driver';
import { globalCoreLockManager } from '../core-engines/lock-manager';
import { formatCorrelativeDocumentNumber } from '../document-lifecycle';
import type { ErpDocumentType, TenantId } from '../types';

export interface DocumentSequenceRecord extends VersionedTenantEntity {
  docType: ErpDocumentType;
  year: number;
  lastNumber: number;
}

export class DocumentSequenceService {
  constructor(private readonly driver: ErpPersistenceDriver) {}

  async nextDocumentNumber(
    tenantId: TenantId,
    docType: ErpDocumentType,
    year: number = new Date().getUTCFullYear(),
    onBeforeCommit?: (reserved: {
      documentNumber: string;
      sequenceNumber: number;
    }) => Promise<void> | void
  ): Promise<{ documentNumber: string; sequenceNumber: number }> {
    const seqId = `seq_${tenantId}_${docType}_${year}`;
    const lockKey = `seq::${seqId}`;

    return globalCoreLockManager.withLocks([lockKey], () =>
      this.driver.runInTransaction(async () => {
        const col = this.driver.collection<DocumentSequenceRecord>('document_sequences');
        const nowUtc = new Date().toISOString();
        const existing = await col.findById(tenantId, seqId);

        let allocated: { documentNumber: string; sequenceNumber: number };

        if (!existing) {
          const created: DocumentSequenceRecord = {
            id: seqId,
            tenantId,
            docType,
            year,
            lastNumber: 1,
            version: 1,
            createdAtUtc: nowUtc,
            updatedAtUtc: nowUtc,
            deletedAtUtc: null,
          };
          await col.insert(created);
          allocated = {
            sequenceNumber: 1,
            documentNumber: formatCorrelativeDocumentNumber(docType, year, 1),
          };
        } else {
          const nextNum = existing.lastNumber + 1;
          await col.updateWithVersion(
            {
              ...existing,
              lastNumber: nextNum,
              updatedAtUtc: nowUtc,
            },
            existing.version
          );
          allocated = {
            sequenceNumber: nextNum,
            documentNumber: formatCorrelativeDocumentNumber(docType, year, nextNum),
          };
        }

        if (onBeforeCommit) {
          await onBeforeCommit(allocated);
        }

        return allocated;
      })
    );
  }

  async inspectLastNumber(
    tenantId: TenantId,
    docType: ErpDocumentType,
    year: number = new Date().getUTCFullYear()
  ): Promise<number> {
    const col = this.driver.collection<DocumentSequenceRecord>('document_sequences');
    const existing = await col.findById(tenantId, `seq_${tenantId}_${docType}_${year}`);
    return existing?.lastNumber ?? 0;
  }
}
