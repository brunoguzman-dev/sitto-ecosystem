export interface PosOfflineQueuedSale {
  queueId: string;
  idempotencyKey: string;
  queuedAtIso: string;
  payloadJson: string;
  buyerName: string;
  totalGrossPyg: number;
  voucherPreview: string;
  attempts: number;
  lastError: string | null;
}

export type PosOfflineStorageAdapter = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem'
>;

export const POS_OFFLINE_QUEUE_STORAGE_KEY = 'sitto_pos_offline_queue_v1';

function resolveStorage(
  storage?: PosOfflineStorageAdapter
): PosOfflineStorageAdapter | null {
  if (storage) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readQueue(storage?: PosOfflineStorageAdapter): PosOfflineQueuedSale[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(POS_OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PosOfflineQueuedSale[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(
  items: PosOfflineQueuedSale[],
  storage?: PosOfflineStorageAdapter
): PosOfflineQueuedSale[] {
  const store = resolveStorage(storage);
  if (!store) return items;
  try {
    if (items.length === 0) {
      store.removeItem(POS_OFFLINE_QUEUE_STORAGE_KEY);
    } else {
      store.setItem(POS_OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
    }
  } catch {
    // ignore quota errors
  }
  return items;
}

export function listOfflineSales(
  storage?: PosOfflineStorageAdapter
): PosOfflineQueuedSale[] {
  return readQueue(storage);
}

export function enqueueOfflineSale(
  sale: Omit<PosOfflineQueuedSale, 'attempts' | 'lastError'>,
  storage?: PosOfflineStorageAdapter
): PosOfflineQueuedSale[] {
  const current = readQueue(storage);
  const existingIdx = current.findIndex(
    (x) =>
      x.queueId === sale.queueId || x.idempotencyKey === sale.idempotencyKey
  );
  const record: PosOfflineQueuedSale = {
    ...sale,
    attempts: 0,
    lastError: null,
  };
  if (existingIdx >= 0) {
    const next = [...current];
    next[existingIdx] = {
      ...record,
      queueId: current[existingIdx].queueId,
      attempts: current[existingIdx].attempts,
    };
    return writeQueue(next, storage);
  }
  return writeQueue([...current, record], storage);
}

export function markOfflineSaleAttempt(
  queueId: string,
  errorText: string,
  storage?: PosOfflineStorageAdapter
): PosOfflineQueuedSale[] {
  const next = readQueue(storage).map((item) =>
    item.queueId === queueId
      ? {
          ...item,
          attempts: item.attempts + 1,
          lastError: errorText.slice(0, 240),
        }
      : item
  );
  return writeQueue(next, storage);
}

export function removeOfflineSale(
  queueId: string,
  storage?: PosOfflineStorageAdapter
): PosOfflineQueuedSale[] {
  const next = readQueue(storage).filter((item) => item.queueId !== queueId);
  return writeQueue(next, storage);
}

export function clearOfflineSales(storage?: PosOfflineStorageAdapter): void {
  writeQueue([], storage);
}

export async function flushOfflineSalesQueue(
  sendFn: (item: PosOfflineQueuedSale) => Promise<void>,
  storage?: PosOfflineStorageAdapter
): Promise<{ synced: number; failed: number; remaining: number }> {
  const items = readQueue(storage);
  if (items.length === 0) {
    return { synced: 0, failed: 0, remaining: 0 };
  }
  let synced = 0;
  let failed = 0;
  for (const item of items) {
    try {
      await sendFn(item);
      removeOfflineSale(item.queueId, storage);
      synced += 1;
    } catch (err) {
      failed += 1;
      markOfflineSaleAttempt(
        item.queueId,
        err instanceof Error ? err.message : 'Error de sincronización',
        storage
      );
    }
  }
  const remaining = readQueue(storage).length;
  return { synced, failed, remaining };
}
