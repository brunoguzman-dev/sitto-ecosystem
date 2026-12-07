// ============================================================================
// SITTO ERP KERNEL — TRANSACTIONAL OUTBOX SERVICE (INTEGRACIONES ASÍNCRONAS)
// Garantiza emisión confiable de eventos ERP sin perder notificaciones ni webhooks.
// ============================================================================

import type { ErpPersistenceDriver, VersionedTenantEntity } from '../../persistence/driver';
import { generateSecureId } from '../crypto';
import type { ErpOutboxEvent, TenantId } from '../types';

export interface PersistedOutboxEventRecord
  extends ErpOutboxEvent,
    VersionedTenantEntity {}

export class OutboxService {
  constructor(private readonly driver: ErpPersistenceDriver) {}

  async enqueue(params: {
    tenantId: TenantId;
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    payload: unknown;
  }): Promise<PersistedOutboxEventRecord> {
    const col = this.driver.collection<PersistedOutboxEventRecord>('outbox_events');
    const nowUtc = new Date().toISOString();
    const event: PersistedOutboxEventRecord = {
      id: generateSecureId('evt'),
      tenantId: params.tenantId,
      aggregateType: params.aggregateType,
      aggregateId: params.aggregateId,
      eventType: params.eventType,
      payloadJson: JSON.stringify(params.payload),
      status: 'PENDING',
      attempts: 0,
      createdAtUtc: nowUtc,
      updatedAtUtc: nowUtc,
      version: 1,
      deletedAtUtc: null,
    };
    return col.insert(event);
  }

  async listPending(tenantId: TenantId): Promise<PersistedOutboxEventRecord[]> {
    const col = this.driver.collection<PersistedOutboxEventRecord>('outbox_events');
    const all = await col.listByTenant(tenantId);
    return all
      .filter((e) => e.status === 'PENDING')
      .sort((a, b) => a.createdAtUtc.localeCompare(b.createdAtUtc));
  }

  async markDispatched(
    tenantId: TenantId,
    eventId: string
  ): Promise<PersistedOutboxEventRecord> {
    const col = this.driver.collection<PersistedOutboxEventRecord>('outbox_events');
    const existing = await col.findById(tenantId, eventId);
    if (!existing) {
      throw new Error(`Evento Outbox ${eventId} no encontrado.`);
    }
    const nowUtc = new Date().toISOString();
    return col.updateWithVersion(
      {
        ...existing,
        status: 'DISPATCHED',
        attempts: existing.attempts + 1,
        dispatchedAtUtc: nowUtc,
        updatedAtUtc: nowUtc,
      },
      existing.version
    );
  }

  async markFailed(
    tenantId: TenantId,
    eventId: string
  ): Promise<PersistedOutboxEventRecord> {
    const col = this.driver.collection<PersistedOutboxEventRecord>('outbox_events');
    const existing = await col.findById(tenantId, eventId);
    if (!existing) {
      throw new Error(`Evento Outbox ${eventId} no encontrado.`);
    }
    const nowUtc = new Date().toISOString();
    return col.updateWithVersion(
      {
        ...existing,
        status: 'FAILED',
        attempts: existing.attempts + 1,
        updatedAtUtc: nowUtc,
      },
      existing.version
    );
  }
}
