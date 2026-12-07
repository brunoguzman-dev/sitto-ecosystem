// ============================================================================
// SITTO ERP — SELECTOR DE RUNTIME DE PERSISTENCIA HEXAGONAL
// En navegador usa IndexedDB real (producción web sin DB externa); en SSR o
// pruebas usa InMemoryErpDriver limpio. Listo para intercambiar por Prisma/PG.
// ============================================================================

import type { ErpPersistenceDriver } from './driver';
import { IndexedDbErpDriver } from './indexeddb-driver';
import { InMemoryErpDriver } from './memory-driver';

let activeDriver: ErpPersistenceDriver | null = null;

export function getErpPersistenceDriver(): ErpPersistenceDriver {
  if (!activeDriver) {
    if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
      activeDriver = new IndexedDbErpDriver();
    } else {
      activeDriver = new InMemoryErpDriver();
    }
  }
  return activeDriver;
}

export function setErpPersistenceDriver(driver: ErpPersistenceDriver): void {
  activeDriver = driver;
}

export function resetErpPersistenceDriver(): void {
  activeDriver = null;
}
