// ============================================================================
// SITTO ERP CORE — LOCK MANAGER PESIMISTA & VALIDADOR DE SUBPERÍODOS
// Simula SELECT ... FOR UPDATE con ordenamiento determinístico para evitar
// deadlocks y valida fechas puras YYYY-MM-DD contra subperíodos contables.
// ============================================================================

import { SAP_OBJ_TYPE } from './obj-types';

const PURE_ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Valida que una fecha contable/documental sea YYYY-MM-DD calendario pura
 * (sin componente horario ni desplazamiento por zona horaria).
 */
export function validatePureCalendarDate(isoDate: string, fieldName: string): void {
  if (!PURE_ISO_DATE_RE.test(isoDate)) {
    throw new Error(
      `Fecha inválida en '${fieldName}': '${isoDate}'. Se requiere formato puro YYYY-MM-DD.`
    );
  }
  const [yStr, mStr, dStr] = isoDate.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const utc = new Date(Date.UTC(y, m - 1, d));
  if (
    utc.getUTCFullYear() !== y ||
    utc.getUTCMonth() !== m - 1 ||
    utc.getUTCDate() !== d
  ) {
    throw new Error(`Fecha calendario inexistente en '${fieldName}': '${isoDate}'.`);
  }
}

/**
 * Cola mutex FIFO asíncrona por clave de recurso.
 * Garantiza ordenamiento ascendente de claves antes de adquirir locks para
 * eliminar interbloqueos (deadlocks) bajo concurrencia (equivale a FOR UPDATE).
 */
export class CoreLockManager {
  private readonly queues = new Map<string, Promise<void>>();

  private acquireSingle(key: string): Promise<() => void> {
    const previous = this.queues.get(key) ?? Promise.resolve();
    let releaseCurrent!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });

    const tail = previous.then(
      () => current,
      () => current
    );
    this.queues.set(key, tail);

    return previous.then(
      () => () => {
        releaseCurrent();
        if (this.queues.get(key) === tail) {
          this.queues.delete(key);
        }
      },
      () => () => {
        releaseCurrent();
        if (this.queues.get(key) === tail) {
          this.queues.delete(key);
        }
      }
    );
  }

  /**
   * Adquiere múltiples locks deduplicados y ordenados lexicográficamente ASC.
   */
  async withLocks<T>(keys: readonly string[], work: () => Promise<T>): Promise<T> {
    const sortedUnique = Array.from(new Set(keys)).sort((a, b) => a.localeCompare(b));
    const releases: Array<() => void> = [];
    try {
      for (const key of sortedUnique) {
        releases.push(await this.acquireSingle(key));
      }
      return await work();
    } finally {
      for (let i = releases.length - 1; i >= 0; i -= 1) {
        releases[i]();
      }
    }
  }

  /**
   * Bloqueo estándar de inventario ordenado estrictamente por (itemCode ASC, warehouseCode ASC).
   */
  async withInventoryLocks<T>(
    pairs: ReadonlyArray<{ companyId: string; itemCode: string; warehouseCode: string }>,
    work: () => Promise<T>
  ): Promise<T> {
    const keys = pairs.map(
      (p) => `inv::${p.companyId}::${p.itemCode}::${p.warehouseCode}`
    );
    return this.withLocks(keys, work);
  }
}

export const globalCoreLockManager = new CoreLockManager();

// ============================================================================
// VALIDADOR DE SUBPERÍODOS CONTABLES (UNLOCKED / EXCEPT SALES / CLOSING / LOCKED)
// ============================================================================

export type PostingSubperiodStatus =
  | 'UNLOCKED'
  | 'UNLOCKED_EXCEPT_SALES'
  | 'CLOSING_PERIOD'
  | 'LOCKED'
  | 'ARCHIVED';

export interface PostingSubperiodDef {
  periodCode: string;
  companyId: string;
  dateFromIso: string;
  dateToIso: string;
  status: PostingSubperiodStatus;
}

const SALES_DOCUMENT_OBJ_TYPES = new Set<number>([
  SAP_OBJ_TYPE.SALES_QUOTATION,
  SAP_OBJ_TYPE.SALES_ORDER,
  SAP_OBJ_TYPE.DELIVERY_NOTE,
  SAP_OBJ_TYPE.RETURN_REQUEST,
  SAP_OBJ_TYPE.SALES_RETURN,
  SAP_OBJ_TYPE.AR_DOWN_PAYMENT,
  SAP_OBJ_TYPE.AR_INVOICE,
  SAP_OBJ_TYPE.AR_CREDIT_MEMO,
]);

export class PostingSubperiodValidator {
  private readonly periods: PostingSubperiodDef[] = [];

  registerSubperiod(def: PostingSubperiodDef): void {
    validatePureCalendarDate(def.dateFromIso, 'dateFromIso');
    validatePureCalendarDate(def.dateToIso, 'dateToIso');
    if (def.dateFromIso > def.dateToIso) {
      throw new Error(
        `Rango inválido en subperíodo '${def.periodCode}': ${def.dateFromIso} > ${def.dateToIso}.`
      );
    }
    const idx = this.periods.findIndex(
      (p) => p.companyId === def.companyId && p.periodCode === def.periodCode
    );
    if (idx >= 0) {
      this.periods[idx] = { ...def };
    } else {
      this.periods.push({ ...def });
    }
  }

  resolveSubperiod(companyId: string, postingDateIso: string): PostingSubperiodDef | null {
    validatePureCalendarDate(postingDateIso, 'postingDateIso');
    return (
      this.periods.find(
        (p) =>
          p.companyId === companyId &&
          postingDateIso >= p.dateFromIso &&
          postingDateIso <= p.dateToIso
      ) ?? null
    );
  }

  assertPostingAllowed(params: {
    companyId: string;
    postingDateIso: string;
    objType: number;
    isClosingAdjustment?: boolean;
  }): PostingSubperiodDef | null {
    const period = this.resolveSubperiod(params.companyId, params.postingDateIso);
    if (!period) {
      // Si el tenant aún no definió subperíodos explícitos para esa fecha, permitir cuando no hay reglas configuradas
      const hasAnyForCompany = this.periods.some((p) => p.companyId === params.companyId);
      if (hasAnyForCompany) {
        throw new Error(
          `No existe subperíodo contable activo para '${params.postingDateIso}' en empresa ${params.companyId}.`
        );
      }
      return null;
    }

    if (period.status === 'LOCKED' || period.status === 'ARCHIVED') {
      throw new Error(
        `Período contable '${period.periodCode}' en estado ${period.status}: contabilización rechazada para ${params.postingDateIso}.`
      );
    }

    if (period.status === 'CLOSING_PERIOD') {
      const allowed =
        params.objType === SAP_OBJ_TYPE.JOURNAL_ENTRY && Boolean(params.isClosingAdjustment);
      if (!allowed) {
        throw new Error(
          `Período '${period.periodCode}' en CLOSING_PERIOD: solo se permiten asientos de ajuste/cierre.`
        );
      }
    }

    if (period.status === 'UNLOCKED_EXCEPT_SALES') {
      if (SALES_DOCUMENT_OBJ_TYPES.has(params.objType)) {
        throw new Error(
          `Período '${period.periodCode}' en UNLOCKED_EXCEPT_SALES: bloqueados documentos de ventas para ${params.postingDateIso}.`
        );
      }
    }

    return period;
  }
}
