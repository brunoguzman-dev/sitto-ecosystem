// ============================================================================
// SITTO ERP GATE 00 — 7 MOTORES TRANSVERSALES DEL NÚCLEO (MODULES/00.md)
// 1. MarketingDocumentEngine (CopyTo/CopyFrom, Snapshot, Cancelación Inmutable)
// 2. TrimonedaAccountingEngine + GlDeterminationEngine (LC/SC/FC, Control Accts)
// 3. InventoryValuationEngine (CPP/Moving Avg, FIFO Capas, Estándar, Cuadre)
// 4. TaxAndWhtEngine (IVA Paraguay, Impuestos en Cascada, Retenciones WHT)
// 5. PricingHierarchyEngine (Jerarquía 6 Niveles + Lowest Price Mode)
// 6. DataOwnershipAndApprovalEngine (Propiedad de Datos + Quórum Multi-Etapa)
// 7. ExtensibilityHookEngine (UDF U_* + TransactionNotification Rollback)
// ============================================================================

import {
  ErpDecimal,
  ISO_CURRENCY_DECIMALS,
  type ExtendedCurrencyCode,
  type RoundingMethod,
} from './decimal';
import {
  globalCoreLockManager,
  PostingSubperiodValidator,
  validatePureCalendarDate,
} from './lock-manager';
import { SAP_OBJ_TYPE, type GlAccountRole } from './obj-types';

function assertPureIsoDate(dateIso: string, fieldName: string): string {
  validatePureCalendarDate(dateIso, fieldName);
  return dateIso;
}

function daysDiffPureIso(fromIso: string, toIso: string): number {
  const fromMs = Date.parse(`${fromIso}T00:00:00Z`);
  const toMs = Date.parse(`${toIso}T00:00:00Z`);
  return Math.floor((toMs - fromMs) / 86_400_000);
}

// ============================================================================
// MOTOR 7: EXTENSIBILIDAD NATIVA (UDF + TRANSACTION NOTIFICATION HOOKS)
// ============================================================================

export type UdfDataType =
  | 'ALPHANUMERIC'
  | 'TEXT'
  | 'NUMERIC'
  | 'DECIMAL'
  | 'DATE'
  | 'TIME'
  | 'LINK'
  | 'IMAGE';

export interface UdfDefinition {
  targetTable: string;
  fieldName: string; // Prefijo obligatorio U_
  description: string;
  dataType: UdfDataType;
  isMandatory?: boolean;
  maxLength?: number;
  defaultValue?: string;
  validValues?: readonly { value: string; description: string }[];
}

export interface TransactionNotificationContext {
  companyId: string;
  objType: number;
  transactionType: 'A' | 'U' | 'D' | 'C' | 'L';
  entityKey: string;
  entityPayload: Record<string, unknown>;
  userId: string;
}

export interface TransactionNotificationResult {
  errorCode: number;
  errorMessage: string;
}

export type TransactionNotificationHook = (
  ctx: TransactionNotificationContext
) => TransactionNotificationResult;

export type UdtTableType = 'NO_OBJECT' | 'MASTER_DATA' | 'MASTER_DATA_LINES' | 'DOCUMENT' | 'DOCUMENT_LINES';

export interface UdtDefinition {
  tableName: string;
  description: string;
  tableType: UdtTableType;
  fields: ReadonlyArray<Omit<UdfDefinition, 'targetTable'>>;
}

export type UdoType = 'MASTER_DATA' | 'DOCUMENT';

export interface UdoDefinition {
  udoCode: string;
  name: string;
  udoType: UdoType;
  headerTable: string;
  childTables: readonly string[];
  enableCancel?: boolean;
  enableClose?: boolean;
  enableYearTransfer?: boolean;
}

export interface FormattedSearchDefinition {
  targetObjType: number;
  targetField: string;
  triggerMode: 'ON_CHANGE' | 'MANUAL_SHIFT_F2';
  evaluator: (ctx: {
    companyId: string;
    currentValues: Readonly<Record<string, unknown>>;
    lookup: (source: string, key: string) => unknown;
  }) => unknown;
}

export class ExtensibilityHookEngine {
  private readonly udfRegistry = new Map<string, UdfDefinition[]>();
  private readonly udtRegistry = new Map<string, UdtDefinition>();
  private readonly udoRegistry = new Map<string, UdoDefinition>();
  private readonly fmsRegistry = new Map<string, FormattedSearchDefinition>();
  private readonly hooks: TransactionNotificationHook[] = [];

  registerUdf(def: UdfDefinition): void {
    if (!def.fieldName.startsWith('U_')) {
      throw new Error(`Todo UDF debe iniciar con prefijo 'U_' (recibido: ${def.fieldName}).`);
    }
    const list = this.udfRegistry.get(def.targetTable) ?? [];
    if (list.some((d) => d.fieldName === def.fieldName)) {
      throw new Error(`UDF duplicado '${def.fieldName}' en tabla '${def.targetTable}'.`);
    }
    this.udfRegistry.set(def.targetTable, [...list, def]);
  }

  registerUdt(def: UdtDefinition): void {
    if (!/^(@|U_|S_)[A-Za-z0-9_]+$/.test(def.tableName)) {
      throw new Error(
        `Nombre de UDT inválido '${def.tableName}': debe iniciar con '@', 'U_' o 'S_'.`
      );
    }
    if (this.udtRegistry.has(def.tableName)) {
      throw new Error(`UDT duplicada '${def.tableName}'.`);
    }
    this.udtRegistry.set(def.tableName, def);
    for (const f of def.fields) {
      this.registerUdf({ ...f, targetTable: def.tableName });
    }
  }

  getUdt(tableName: string): UdtDefinition | undefined {
    return this.udtRegistry.get(tableName);
  }

  listUdts(): UdtDefinition[] {
    return Array.from(this.udtRegistry.values());
  }

  registerUdo(def: UdoDefinition): void {
    const header = this.udtRegistry.get(def.headerTable);
    if (!header) {
      throw new Error(`UDO '${def.udoCode}' referencia tabla cabecera inexistente '${def.headerTable}'.`);
    }
    const expectedHeaderType = def.udoType === 'MASTER_DATA' ? 'MASTER_DATA' : 'DOCUMENT';
    if (header.tableType !== expectedHeaderType) {
      throw new Error(
        `UDO '${def.udoCode}' (${def.udoType}) exige UDT cabecera de tipo '${expectedHeaderType}' (recibido: '${header.tableType}').`
      );
    }
    for (const childTable of def.childTables) {
      const child = this.udtRegistry.get(childTable);
      if (!child) {
        throw new Error(`UDO '${def.udoCode}' referencia tabla hija inexistente '${childTable}'.`);
      }
      const expectedChildType =
        def.udoType === 'MASTER_DATA' ? 'MASTER_DATA_LINES' : 'DOCUMENT_LINES';
      if (child.tableType !== expectedChildType) {
        throw new Error(
          `Tabla hija '${childTable}' debe ser '${expectedChildType}' para UDO '${def.udoCode}'.`
        );
      }
    }
    this.udoRegistry.set(def.udoCode, def);
  }

  getUdo(udoCode: string): UdoDefinition | undefined {
    return this.udoRegistry.get(udoCode);
  }

  listUdos(): UdoDefinition[] {
    return Array.from(this.udoRegistry.values());
  }

  registerFormattedSearch(def: FormattedSearchDefinition): void {
    const key = `${def.targetObjType}::${def.targetField}`;
    this.fmsRegistry.set(key, def);
  }

  evaluateFormattedSearch(params: {
    companyId: string;
    targetObjType: number;
    targetField: string;
    currentValues: Readonly<Record<string, unknown>>;
    lookup?: (source: string, key: string) => unknown;
  }): unknown {
    const def = this.fmsRegistry.get(`${params.targetObjType}::${params.targetField}`);
    if (!def) {
      throw new Error(
        `No existe Formatted Search registrada para ObjType=${params.targetObjType}, campo='${params.targetField}'.`
      );
    }
    return def.evaluator({
      companyId: params.companyId,
      currentValues: params.currentValues,
      lookup: params.lookup ?? (() => undefined),
    });
  }

  validateUdfValues(
    targetTable: string,
    udfValues: Record<string, unknown> = {}
  ): Record<string, unknown> {
    const defs = this.udfRegistry.get(targetTable) ?? [];
    const validated: Record<string, unknown> = { ...udfValues };

    for (const def of defs) {
      let val = validated[def.fieldName];
      if ((val === undefined || val === null || val === '') && def.defaultValue !== undefined) {
        val = def.defaultValue;
        validated[def.fieldName] = val;
      }
      if (def.isMandatory && (val === undefined || val === null || val === '')) {
        throw new Error(`Campo UDF obligatorio faltante: ${def.fieldName} (${def.description}).`);
      }
      if (val === undefined || val === null) continue;

      if (def.dataType === 'ALPHANUMERIC' || def.dataType === 'TEXT') {
        const s = String(val);
        if (def.maxLength && s.length > def.maxLength) {
          throw new Error(`UDF ${def.fieldName} excede longitud máxima de ${def.maxLength}.`);
        }
      } else if (def.dataType === 'NUMERIC') {
        if (!/^-?\d+$/.test(String(val).trim())) {
          throw new Error(`UDF ${def.fieldName} debe ser numérico entero.`);
        }
      } else if (def.dataType === 'DECIMAL') {
        ErpDecimal.from(String(val));
      } else if (def.dataType === 'DATE') {
        assertPureIsoDate(String(val), `UDF ${def.fieldName}`);
      }

      if (def.validValues && def.validValues.length > 0) {
        const allowed = def.validValues.map((v) => v.value);
        if (!allowed.includes(String(val))) {
          throw new Error(
            `UDF ${def.fieldName} contiene valor '${String(val)}' no permitido (${allowed.join(', ')}).`
          );
        }
      }
    }

    return validated;
  }

  registerTransactionNotification(hook: TransactionNotificationHook): void {
    this.hooks.push(hook);
  }

  runTransactionNotification(ctx: TransactionNotificationContext): void {
    for (const hook of this.hooks) {
      const res = hook(ctx);
      if (res.errorCode !== 0) {
        throw new Error(
          `TransactionNotification abortado [errorCode=${res.errorCode}]: ${res.errorMessage}`
        );
      }
    }
  }
}

// ============================================================================
// MOTOR 1: DOCUMENTOS DE MARKETING (SNAPSHOT, COPYTO/COPYFROM, CANCELACIÓN)
// ============================================================================

export interface MarketingDocLineInput {
  itemCode?: string;
  description: string;
  quantity: string | number | ErpDecimal;
  unitPrice: string | number | ErpDecimal;
  discountPct?: string | number | ErpDecimal;
  taxRatePct?: string | number | ErpDecimal;
  glAccountCode?: string;
  warehouseCode?: string;
  baseObjType?: number;
  baseDocEntry?: number;
  baseLineNum?: number;
}

export interface MarketingDocLineRecord {
  lineNum: number;
  lineStatus: 'OPEN' | 'CLOSED';
  itemCode?: string;
  description: string;
  quantity: string;
  openQuantity: string;
  unitPrice: string;
  discountPct: string;
  netUnitPrice: string;
  lineTotalDoc: string;
  taxAmountDoc: string;
  glAccountCode?: string;
  warehouseCode?: string;
  baseObjType?: number;
  baseDocEntry?: number;
  baseLineNum?: number;
}

export interface MarketingDocInput {
  companyId: string;
  userId: string;
  objType: number;
  docNum: number;
  docStatus?: 'OPEN' | 'CLOSED' | 'CANCELLED';
  bpSnapshot: {
    bpCode: string;
    bpName: string;
    bpTaxIdOpt?: string;
    billToAddress: string;
    shipToAddress: string;
  };
  postingDateIso: string;
  dueDateIso: string;
  taxDateIso: string;
  currency: ExtendedCurrencyCode;
  exchangeRateLc: string | number | ErpDecimal;
  sysExchangeRateSc: string | number | ErpDecimal;
  lines: MarketingDocLineInput[];
  udfValues?: Record<string, unknown>;
}

export interface MarketingDocRecord {
  docEntry: number;
  companyId: string;
  objType: number;
  docNum: number;
  docStatus: 'OPEN' | 'CLOSED' | 'CANCELLED';
  cancelStatus: 'NONE' | 'CANCELLATION_DOC' | 'CANCELLED_BY_DOC';
  cancelledByEntry?: number;
  cancelsDocEntry?: number;
  bpSnapshot: MarketingDocInput['bpSnapshot'];
  postingDateIso: string;
  dueDateIso: string;
  taxDateIso: string;
  currency: ExtendedCurrencyCode;
  exchangeRateLc: string;
  sysExchangeRateSc: string;
  subtotalDoc: string;
  taxTotalDoc: string;
  docTotalDoc: string;
  docTotalLc: string;
  docTotalSc: string;
  lines: MarketingDocLineRecord[];
  udfValues: Record<string, unknown>;
}

export interface DocumentRelationEdge {
  baseObjType: number;
  baseDocEntry: number;
  baseLineNum: number;
  targetObjType: number;
  targetDocEntry: number;
  targetLineNum: number;
  copiedQty: string;
  relationType: 'COPY' | 'CANCELLATION';
}

export class MarketingDocumentEngine {
  private nextEntry = 1;
  private readonly docs = new Map<number, MarketingDocRecord>();
  private readonly relations: DocumentRelationEdge[] = [];

  constructor(
    private readonly extensibility = new ExtensibilityHookEngine(),
    private readonly subperiods = new PostingSubperiodValidator()
  ) {}

  getSubperiodValidator(): PostingSubperiodValidator {
    return this.subperiods;
  }

  private cloneDoc(doc: MarketingDocRecord): MarketingDocRecord {
    return {
      ...doc,
      bpSnapshot: { ...doc.bpSnapshot },
      lines: doc.lines.map((l) => ({ ...l })),
      udfValues: { ...doc.udfValues },
    };
  }

  createDocument(input: MarketingDocInput): MarketingDocRecord {
    assertPureIsoDate(input.postingDateIso, 'postingDate');
    assertPureIsoDate(input.dueDateIso, 'dueDate');
    assertPureIsoDate(input.taxDateIso, 'taxDate');
    this.subperiods.assertPostingAllowed({
      companyId: input.companyId,
      postingDateIso: input.postingDateIso,
      objType: input.objType,
    });
    if (input.lines.length === 0) {
      throw new Error('Un documento de marketing requiere al menos 1 línea.');
    }

    const validatedUdfs = this.extensibility.validateUdfValues(
      `mkt_obj_${input.objType}`,
      input.udfValues
    );

    const decimals = ISO_CURRENCY_DECIMALS[input.currency];
    const exLc = ErpDecimal.from(input.exchangeRateLc, 6);
    const exSc = ErpDecimal.from(input.sysExchangeRateSc, 6);
    if (exLc.lte(0) || exSc.lte(0)) {
      throw new Error('Los tipos de cambio deben ser mayores a 0.');
    }

    // Validar y consumir líneas base en memoria atómicamente (snapshot para rollback si Hook aborta)
    const backupDocs = new Map<number, MarketingDocRecord>();
    const pendingRelations: DocumentRelationEdge[] = [];

    const docEntry = this.nextEntry;
    let subtotalAcc = ErpDecimal.zero(6);
    let taxAcc = ErpDecimal.zero(6);

    const builtLines: MarketingDocLineRecord[] = input.lines.map((lineInput, idx) => {
      const qty = ErpDecimal.from(lineInput.quantity, 6);
      if (qty.lte(0)) {
        throw new Error(`La cantidad en línea ${idx} debe ser mayor a 0.`);
      }

      if (lineInput.baseDocEntry !== undefined && lineInput.baseLineNum !== undefined) {
        const baseDoc = this.docs.get(lineInput.baseDocEntry);
        if (!baseDoc) {
          throw new Error(`Documento base docEntry=${lineInput.baseDocEntry} no encontrado.`);
        }
        if (!backupDocs.has(baseDoc.docEntry)) {
          backupDocs.set(baseDoc.docEntry, this.cloneDoc(baseDoc));
        }
        const baseLine = baseDoc.lines.find((l) => l.lineNum === lineInput.baseLineNum);
        if (!baseLine) {
          throw new Error(
            `Línea base (${lineInput.baseDocEntry}, ${lineInput.baseLineNum}) no encontrada.`
          );
        }
        if (baseLine.lineStatus !== 'OPEN') {
          throw new Error(
            `La línea base (${lineInput.baseDocEntry}, ${lineInput.baseLineNum}) ya está cerrada.`
          );
        }
        const openBefore = ErpDecimal.from(baseLine.openQuantity, 6);
        if (qty.gt(openBefore)) {
          throw new Error(
            `Cantidad solicitada (${qty.toFixed(2)}) excede openQuantity (${openBefore.toFixed(2)}).`
          );
        }
        const openAfter = openBefore.sub(qty);
        baseLine.openQuantity = openAfter.toFixed(6);
        if (openAfter.isZero()) {
          baseLine.lineStatus = 'CLOSED';
        }
        if (baseDoc.lines.every((l) => l.lineStatus === 'CLOSED')) {
          baseDoc.docStatus = 'CLOSED';
        }
        pendingRelations.push({
          baseObjType: lineInput.baseObjType ?? baseDoc.objType,
          baseDocEntry: baseDoc.docEntry,
          baseLineNum: baseLine.lineNum,
          targetObjType: input.objType,
          targetDocEntry: docEntry,
          targetLineNum: idx,
          copiedQty: qty.toFixed(6),
          relationType: 'COPY',
        });
      }

      const unitPrice = ErpDecimal.from(lineInput.unitPrice, 6);
      const discPct = ErpDecimal.from(lineInput.discountPct ?? 0, 6);
      const hundred = ErpDecimal.from(100, 6);
      const discFactor = hundred.sub(discPct).div(hundred, 6);
      const netUnit = unitPrice.mul(discFactor, 6);
      const lineTotal = qty.mul(netUnit, decimals);
      const taxRatePct = ErpDecimal.from(lineInput.taxRatePct ?? 0, 6);
      const taxAmount = lineTotal.mul(taxRatePct, 6).div(hundred, decimals);

      subtotalAcc = subtotalAcc.add(lineTotal);
      taxAcc = taxAcc.add(taxAmount);

      return {
        lineNum: idx,
        lineStatus: 'OPEN',
        itemCode: lineInput.itemCode,
        description: lineInput.description,
        quantity: qty.toFixed(6),
        openQuantity: qty.toFixed(6),
        unitPrice: unitPrice.toFixed(6),
        discountPct: discPct.toFixed(4),
        netUnitPrice: netUnit.toFixed(6),
        lineTotalDoc: lineTotal.toFixed(decimals),
        taxAmountDoc: taxAmount.toFixed(decimals),
        glAccountCode: lineInput.glAccountCode,
        warehouseCode: lineInput.warehouseCode,
        baseObjType: lineInput.baseObjType,
        baseDocEntry: lineInput.baseDocEntry,
        baseLineNum: lineInput.baseLineNum,
      };
    });

    const subtotalRounded = subtotalAcc.round(decimals);
    const taxRounded = taxAcc.round(decimals);
    const totalDoc = subtotalRounded.add(taxRounded).round(decimals);
    const totalLc = totalDoc.mul(exLc, 0);
    const totalSc = totalDoc.mul(exSc, 2);

    const record: MarketingDocRecord = {
      docEntry,
      companyId: input.companyId,
      objType: input.objType,
      docNum: input.docNum,
      docStatus: input.docStatus ?? 'OPEN',
      cancelStatus: 'NONE',
      bpSnapshot: { ...input.bpSnapshot },
      postingDateIso: input.postingDateIso,
      dueDateIso: input.dueDateIso,
      taxDateIso: input.taxDateIso,
      currency: input.currency,
      exchangeRateLc: exLc.toFixed(6),
      sysExchangeRateSc: exSc.toFixed(6),
      subtotalDoc: subtotalRounded.toFixed(decimals),
      taxTotalDoc: taxRounded.toFixed(decimals),
      docTotalDoc: totalDoc.toFixed(decimals),
      docTotalLc: totalLc.toFixed(0),
      docTotalSc: totalSc.toFixed(2),
      lines: builtLines,
      udfValues: validatedUdfs,
    };

    try {
      this.extensibility.runTransactionNotification({
        companyId: input.companyId,
        objType: input.objType,
        transactionType: 'A',
        entityKey: String(docEntry),
        entityPayload: record as unknown as Record<string, unknown>,
        userId: input.userId,
      });
    } catch (err) {
      // Rollback atómico en caso de error en TransactionNotification
      backupDocs.forEach((snap, key) => {
        this.docs.set(key, snap);
      });
      throw err;
    }

    this.nextEntry += 1;
    this.docs.set(docEntry, record);
    this.relations.push(...pendingRelations);
    return this.cloneDoc(record);
  }

  cancelDocument(params: {
    docEntry: number;
    cancelDateIso: string;
    newDocNum: number;
    userId: string;
    maxDaysForCancelling?: number;
  }): { original: MarketingDocRecord; cancellationDoc: MarketingDocRecord } {
    assertPureIsoDate(params.cancelDateIso, 'cancelDate');
    const orig = this.docs.get(params.docEntry);
    if (!orig) {
      throw new Error(`Documento docEntry=${params.docEntry} no existe.`);
    }
    if (orig.cancelStatus !== 'NONE') {
      throw new Error(`Documento docEntry=${params.docEntry} ya posee cancelStatus=${orig.cancelStatus}.`);
    }
    this.subperiods.assertPostingAllowed({
      companyId: orig.companyId,
      postingDateIso: params.cancelDateIso,
      objType: orig.objType,
    });
    if (params.maxDaysForCancelling !== undefined) {
      const diff = daysDiffPureIso(orig.postingDateIso, params.cancelDateIso);
      if (diff > params.maxDaysForCancelling || diff < 0) {
        throw new Error(
          `Ventana máxima de cancelación excedida (${diff} días vs límite ${params.maxDaysForCancelling}).`
        );
      }
    }

    const hasDownstreamActive = this.relations.some(
      (r) =>
        r.relationType === 'COPY' &&
        r.baseDocEntry === orig.docEntry &&
        this.docs.get(r.targetDocEntry)?.docStatus !== 'CANCELLED'
    );
    if (hasDownstreamActive) {
      throw new Error('No se puede cancelar el documento porque tiene documentos destino activos.');
    }

    const cancelEntry = this.nextEntry++;
    const decimals = ISO_CURRENCY_DECIMALS[orig.currency];
    const cancelDoc: MarketingDocRecord = {
      ...this.cloneDoc(orig),
      docEntry: cancelEntry,
      docNum: params.newDocNum,
      docStatus: 'CANCELLED',
      cancelStatus: 'CANCELLATION_DOC',
      cancelsDocEntry: orig.docEntry,
      postingDateIso: params.cancelDateIso,
      subtotalDoc: ErpDecimal.from(orig.subtotalDoc, decimals).negate().toFixed(decimals),
      taxTotalDoc: ErpDecimal.from(orig.taxTotalDoc, decimals).negate().toFixed(decimals),
      docTotalDoc: ErpDecimal.from(orig.docTotalDoc, decimals).negate().toFixed(decimals),
      docTotalLc: ErpDecimal.from(orig.docTotalLc, 0).negate().toFixed(0),
      docTotalSc: ErpDecimal.from(orig.docTotalSc, 2).negate().toFixed(2),
      lines: orig.lines.map((l) => ({
        ...l,
        lineStatus: 'CLOSED',
        openQuantity: '0.000000',
        lineTotalDoc: ErpDecimal.from(l.lineTotalDoc, decimals).negate().toFixed(decimals),
        taxAmountDoc: ErpDecimal.from(l.taxAmountDoc, decimals).negate().toFixed(decimals),
      })),
    };

    // Reabrir openQuantity en documentos base si orig provenía de CopyFrom
    for (const line of orig.lines) {
      if (line.baseDocEntry !== undefined && line.baseLineNum !== undefined) {
        const baseDoc = this.docs.get(line.baseDocEntry);
        const baseLine = baseDoc?.lines.find((bl) => bl.lineNum === line.baseLineNum);
        if (baseDoc && baseLine) {
          const reopened = ErpDecimal.from(baseLine.openQuantity, 6).add(
            ErpDecimal.from(line.quantity, 6)
          );
          baseLine.openQuantity = reopened.toFixed(6);
          baseLine.lineStatus = 'OPEN';
          baseDoc.docStatus = 'OPEN';
        }
      }
    }

    orig.docStatus = 'CANCELLED';
    orig.cancelStatus = 'CANCELLED_BY_DOC';
    orig.cancelledByEntry = cancelEntry;

    this.docs.set(cancelEntry, cancelDoc);
    this.relations.push({
      baseObjType: orig.objType,
      baseDocEntry: orig.docEntry,
      baseLineNum: 0,
      targetObjType: cancelDoc.objType,
      targetDocEntry: cancelEntry,
      targetLineNum: 0,
      copiedQty: '0.000000',
      relationType: 'CANCELLATION',
    });

    return {
      original: this.cloneDoc(orig),
      cancellationDoc: this.cloneDoc(cancelDoc),
    };
  }

  getDocument(docEntry: number): MarketingDocRecord | undefined {
    const found = this.docs.get(docEntry);
    return found ? this.cloneDoc(found) : undefined;
  }

  listDocuments(companyId?: string): MarketingDocRecord[] {
    const out: MarketingDocRecord[] = [];
    for (const d of Array.from(this.docs.values())) {
      if (companyId && d.companyId !== companyId) continue;
      out.push(this.cloneDoc(d));
    }
    return out;
  }

  getRelations(): readonly DocumentRelationEdge[] {
    return this.relations;
  }

  snapshotState(): {
    nextEntry: number;
    docs: Array<[number, MarketingDocRecord]>;
    relations: DocumentRelationEdge[];
  } {
    return {
      nextEntry: this.nextEntry,
      docs: Array.from(this.docs.entries()).map(([k, v]) => [k, this.cloneDoc(v)]),
      relations: this.relations.map((r) => ({ ...r })),
    };
  }

  restoreState(snap: ReturnType<MarketingDocumentEngine['snapshotState']>): void {
    this.nextEntry = snap.nextEntry;
    this.docs.clear();
    for (const [k, v] of snap.docs) {
      this.docs.set(k, this.cloneDoc(v));
    }
    this.relations.length = 0;
    this.relations.push(...snap.relations.map((r) => ({ ...r })));
  }

  /**
   * Orquestación transaccional coordinada entre Numeración, Documento, Stock y Contabilidad:
   * si TransactionNotification o cualquier paso posterior falla, hace rollback completo de los 4 subsistemas.
   */
  async executeAtomicPipeline<TResult>(params: {
    accountingEngine?: TrimonedaAccountingEngine;
    inventoryEngine?: InventoryValuationEngine;
    work: () => Promise<TResult>;
  }): Promise<TResult> {
    const mktSnap = this.snapshotState();
    const accSnap = params.accountingEngine?.snapshotState();
    const invSnap = params.inventoryEngine?.snapshotState();
    try {
      return await params.work();
    } catch (err) {
      this.restoreState(mktSnap);
      if (params.accountingEngine && accSnap) {
        params.accountingEngine.restoreState(accSnap);
      }
      if (params.inventoryEngine && invSnap) {
        params.inventoryEngine.restoreState(invSnap);
      }
      throw err;
    }
  }
}

// ============================================================================
// MOTOR 2: CONTABILIDAD TRIMONEDA Y DETERMINACIÓN DE CUENTAS DE MAYOR (G/L)
// ============================================================================

export interface GlDeterminationRule {
  ruleId: string;
  priority: number;
  isActive: boolean;
  accountRole: GlAccountRole;
  glAccountCode: string;
  itemGroupId?: string;
  itemCode?: string;
  warehouseCode?: string;
  bpGroupId?: string;
  bpType?: 'CUSTOMER' | 'VENDOR';
  shipToCountry?: string;
  taxCode?: string;
  branchId?: string;
}

export interface GlDeterminationContext {
  accountRole: GlAccountRole;
  itemGroupId?: string;
  itemCode?: string;
  warehouseCode?: string;
  bpGroupId?: string;
  bpType?: 'CUSTOMER' | 'VENDOR';
  shipToCountry?: string;
  taxCode?: string;
  branchId?: string;
}

export class GlDeterminationEngine {
  resolve(
    context: GlDeterminationContext,
    rules: readonly GlDeterminationRule[],
    defaults: Partial<Record<GlAccountRole, string>>
  ): string {
    const sorted = rules
      .filter((r) => r.isActive && r.accountRole === context.accountRole)
      .sort((a, b) => a.priority - b.priority);

    for (const rule of sorted) {
      if (rule.itemGroupId && rule.itemGroupId !== context.itemGroupId) continue;
      if (rule.itemCode && rule.itemCode !== context.itemCode) continue;
      if (rule.warehouseCode && rule.warehouseCode !== context.warehouseCode) continue;
      if (rule.bpGroupId && rule.bpGroupId !== context.bpGroupId) continue;
      if (rule.bpType && rule.bpType !== context.bpType) continue;
      if (rule.shipToCountry && rule.shipToCountry !== context.shipToCountry) continue;
      if (rule.taxCode && rule.taxCode !== context.taxCode) continue;
      if (rule.branchId && rule.branchId !== context.branchId) continue;
      return rule.glAccountCode;
    }

    const fallback = defaults[context.accountRole];
    if (!fallback) {
      throw new Error(`No se pudo determinar cuenta contable para rol '${context.accountRole}'.`);
    }
    return fallback;
  }
}

export interface TrimonedaLineInput {
  accountCode: string;
  isControlAccount?: boolean;
  bpCode?: string;
  debitLc: string | number | ErpDecimal;
  creditLc: string | number | ErpDecimal;
  /** Tasa SC = unidades de Moneda Sistema por 1 LC, o enviar debitSc/creditSc explícitos. */
  debitSc?: string | number | ErpDecimal;
  creditSc?: string | number | ErpDecimal;
  fcCurrency?: ExtendedCurrencyCode;
  debitFc?: string | number | ErpDecimal;
  creditFc?: string | number | ErpDecimal;
  memo?: string;
}

export interface TrimonedaPostingPayload {
  companyId: string;
  postingDateIso: string;
  dueDateIso: string;
  taxDateIso: string;
  sysRateLcPerSc?: string | number | ErpDecimal; // ej. 1 USD = 6240 PYG
  localCurrencyDecimals?: number;
  roundingAccountCode?: string;
  memo: string;
  isClosingAdjustment?: boolean;
  lines: TrimonedaLineInput[];
}

export interface TrimonedaJournalEntryRecord {
  transId: number;
  companyId: string;
  postingDateIso: string;
  dueDateIso: string;
  taxDateIso: string;
  memo: string;
  totalDebitLc: string;
  totalCreditLc: string;
  totalDebitSc: string;
  totalCreditSc: string;
  isReversed: boolean;
  stornoToTransId?: number;
  lines: {
    lineId: number;
    accountCode: string;
    bpCode?: string;
    debitLc: string;
    creditLc: string;
    debitSc: string;
    creditSc: string;
    fcCurrency?: ExtendedCurrencyCode;
    debitFc?: string;
    creditFc?: string;
  }[];
}

export class TrimonedaAccountingEngine {
  private nextTransId = 1;
  private readonly entries = new Map<number, TrimonedaJournalEntryRecord>();

  constructor(private readonly subperiods?: PostingSubperiodValidator) {}

  private buildDraft(
    payload: TrimonedaPostingPayload,
    transId: number
  ): TrimonedaJournalEntryRecord {
    assertPureIsoDate(payload.postingDateIso, 'postingDate');
    assertPureIsoDate(payload.dueDateIso, 'dueDate');
    assertPureIsoDate(payload.taxDateIso, 'taxDate');
    if (this.subperiods && transId > 0) {
      this.subperiods.assertPostingAllowed({
        companyId: payload.companyId,
        postingDateIso: payload.postingDateIso,
        objType: SAP_OBJ_TYPE.JOURNAL_ENTRY,
        isClosingAdjustment: payload.isClosingAdjustment,
      });
    }

    if (payload.lines.length < 2) {
      throw new Error('Todo asiento contable exige al menos 2 líneas.');
    }

    const rateLcPerSc = payload.sysRateLcPerSc
      ? ErpDecimal.from(payload.sysRateLcPerSc, 6)
      : ErpDecimal.from(6240, 6);
    const lcDec = payload.localCurrencyDecimals ?? 0;

    const builtLines: TrimonedaJournalEntryRecord['lines'] = [];
    let sumDebitLc = ErpDecimal.zero(4);
    let sumCreditLc = ErpDecimal.zero(4);
    let sumDebitSc = ErpDecimal.zero(4);
    let sumCreditSc = ErpDecimal.zero(4);

    payload.lines.forEach((line, idx) => {
      if (line.isControlAccount && !line.bpCode?.trim()) {
        throw new Error(
          `Ley #5 violada: cuenta asociada '${line.accountCode}' requiere especificar bpCode.`
        );
      }
      const dLc = ErpDecimal.from(line.debitLc, lcDec);
      const cLc = ErpDecimal.from(line.creditLc, lcDec);
      if (dLc.lt(0) || cLc.lt(0) || (!dLc.isZero() && !cLc.isZero())) {
        throw new Error(`Línea ${idx}: debitLc y creditLc deben ser >=0 y mutuamente excluyentes.`);
      }
      if (dLc.isZero() && cLc.isZero()) {
        throw new Error(`Línea ${idx}: exactamente Debe o Haber debe ser > 0.`);
      }

      const dSc =
        line.debitSc !== undefined
          ? ErpDecimal.from(line.debitSc, 4)
          : dLc.div(rateLcPerSc, 2, 'HALF_UP');
      const cSc =
        line.creditSc !== undefined
          ? ErpDecimal.from(line.creditSc, 4)
          : cLc.div(rateLcPerSc, 2, 'HALF_UP');

      sumDebitLc = sumDebitLc.add(dLc);
      sumCreditLc = sumCreditLc.add(cLc);
      sumDebitSc = sumDebitSc.add(dSc);
      sumCreditSc = sumCreditSc.add(cSc);

      builtLines.push({
        lineId: idx,
        accountCode: line.accountCode,
        bpCode: line.bpCode,
        debitLc: dLc.toFixed(lcDec),
        creditLc: cLc.toFixed(lcDec),
        debitSc: dSc.toFixed(2),
        creditSc: cSc.toFixed(2),
        fcCurrency: line.fcCurrency,
        debitFc: line.debitFc !== undefined ? ErpDecimal.from(line.debitFc, 4).toFixed(4) : undefined,
        creditFc:
          line.creditFc !== undefined ? ErpDecimal.from(line.creditFc, 4).toFixed(4) : undefined,
      });
    });

    if (!sumDebitLc.eq(sumCreditLc)) {
      throw new Error(
        `Asiento descuadrado en LC: Debe=${sumDebitLc.toFixed(lcDec)} vs Haber=${sumCreditLc.toFixed(lcDec)}.`
      );
    }

    // Diferencia por redondeo multimoneda en SC -> auto-balancear con cuenta de redondeo si está configurada
    const scDiff = sumDebitSc.sub(sumCreditSc);
    if (!scDiff.isZero()) {
      if (!payload.roundingAccountCode) {
        throw new Error(
          `Asiento descuadrado en SC: Debe=${sumDebitSc.toFixed(2)} vs Haber=${sumCreditSc.toFixed(2)}.`
        );
      }
      const absDiff = scDiff.abs();
      if (scDiff.gt(0)) {
        builtLines.push({
          lineId: builtLines.length,
          accountCode: payload.roundingAccountCode,
          debitLc: (0).toFixed(lcDec),
          creditLc: (0).toFixed(lcDec),
          debitSc: '0.00',
          creditSc: absDiff.toFixed(2),
        });
        sumCreditSc = sumCreditSc.add(absDiff);
      } else {
        builtLines.push({
          lineId: builtLines.length,
          accountCode: payload.roundingAccountCode,
          debitLc: (0).toFixed(lcDec),
          creditLc: (0).toFixed(lcDec),
          debitSc: absDiff.toFixed(2),
          creditSc: '0.00',
        });
        sumDebitSc = sumDebitSc.add(absDiff);
      }
    }

    return {
      transId,
      companyId: payload.companyId,
      postingDateIso: payload.postingDateIso,
      dueDateIso: payload.dueDateIso,
      taxDateIso: payload.taxDateIso,
      memo: payload.memo,
      totalDebitLc: sumDebitLc.toFixed(lcDec),
      totalCreditLc: sumCreditLc.toFixed(lcDec),
      totalDebitSc: sumDebitSc.toFixed(2),
      totalCreditSc: sumCreditSc.toFixed(2),
      isReversed: false,
      lines: builtLines,
    };
  }

  simulate(payload: TrimonedaPostingPayload): TrimonedaJournalEntryRecord {
    return this.buildDraft(payload, 0);
  }

  post(payload: TrimonedaPostingPayload): TrimonedaJournalEntryRecord {
    const transId = this.nextTransId++;
    const entry = this.buildDraft(payload, transId);
    this.entries.set(transId, entry);
    return { ...entry, lines: entry.lines.map((l) => ({ ...l })) };
  }

  /** Ley #1: prohibido UPDATE/DELETE sobre montos o cuentas; solo contra-asiento (Reversal). */
  attemptUnsafeMutation(): never {
    throw new Error(
      'Inmutabilidad contable: prohibido ejecutar UPDATE o DELETE sobre asientos contabilizados; use reverse().'
    );
  }

  reverse(transId: number, reversalDateIso: string, memo?: string): TrimonedaJournalEntryRecord {
    assertPureIsoDate(reversalDateIso, 'reversalDate');
    const original = this.entries.get(transId);
    if (!original) {
      throw new Error(`Asiento transId=${transId} no encontrado.`);
    }
    if (original.isReversed) {
      throw new Error(`Asiento transId=${transId} ya fue revertido.`);
    }

    const revTransId = this.nextTransId++;
    const reversal: TrimonedaJournalEntryRecord = {
      ...original,
      transId: revTransId,
      postingDateIso: reversalDateIso,
      dueDateIso: reversalDateIso,
      taxDateIso: reversalDateIso,
      memo: memo ?? `Contra-asiento de #${transId}`,
      stornoToTransId: transId,
      isReversed: false,
      lines: original.lines.map((l, idx) => ({
        ...l,
        lineId: idx,
        debitLc: l.creditLc,
        creditLc: l.debitLc,
        debitSc: l.creditSc,
        creditSc: l.debitSc,
        debitFc: l.creditFc,
        creditFc: l.debitFc,
      })),
    };
    original.isReversed = true;
    this.entries.set(revTransId, reversal);
    return { ...reversal, lines: reversal.lines.map((l) => ({ ...l })) };
  }

  getEntry(transId: number): TrimonedaJournalEntryRecord | undefined {
    const e = this.entries.get(transId);
    return e ? { ...e, lines: e.lines.map((l) => ({ ...l })) } : undefined;
  }

  listEntries(companyId?: string): TrimonedaJournalEntryRecord[] {
    const out: TrimonedaJournalEntryRecord[] = [];
    for (const e of Array.from(this.entries.values())) {
      if (companyId && e.companyId !== companyId) continue;
      out.push({
        ...e,
        lines: e.lines.map((l: TrimonedaJournalEntryRecord['lines'][number]) => ({ ...l })),
      });
    }
    return out;
  }

  snapshotState(): {
    nextTransId: number;
    entries: Array<[number, TrimonedaJournalEntryRecord]>;
  } {
    return {
      nextTransId: this.nextTransId,
      entries: Array.from(this.entries.entries()).map(([k, v]) => [
        k,
        { ...v, lines: v.lines.map((l) => ({ ...l })) },
      ]),
    };
  }

  restoreState(snap: {
    nextTransId: number;
    entries: Array<[number, TrimonedaJournalEntryRecord]>;
  }): void {
    this.nextTransId = snap.nextTransId;
    this.entries.clear();
    for (const [k, v] of snap.entries) {
      this.entries.set(k, { ...v, lines: v.lines.map((l) => ({ ...l })) });
    }
  }
}

// ============================================================================
// MOTOR 3: VALORACIÓN DE INVENTARIO (MOVING AVERAGE, FIFO, STANDARD) & CUADRE
// ============================================================================

export type ValuationMethod = 'MOVING_AVERAGE' | 'FIFO' | 'STANDARD';

export interface FifoLayerRecord {
  layerId: number;
  itemCode: string;
  warehouseCode: string;
  postingDateIso: string;
  initialQty: string;
  openQty: string;
  unitCostLc: string;
  openValueLc: string;
  isClosed: boolean;
}

export interface FifoConsumptionRecord {
  consumptionId: number;
  transSeq: number;
  layerId: number;
  itemCode: string;
  warehouseCode: string;
  qtyConsumed: string;
  costAbsorbedLc: string;
  isReversed: boolean;
}

export interface InvAuditLogEntry {
  transSeq: number;
  postingDateIso: string;
  itemCode: string;
  warehouseCode: string;
  valuationMethod: ValuationMethod;
  inQty: string;
  outQty: string;
  transValueLc: string;
  varianceLc: string;
  cumulativeQty: string;
  cumulativeValueLc: string;
}

export class InventoryValuationEngine {
  private nextLayerId = 1;
  private nextConsumptionId = 1;
  private nextSeq = 1;
  private readonly stocks = new Map<
    string,
    {
      inStockQty: ErpDecimal;
      avgUnitCostLc: ErpDecimal;
      standardCostLc: ErpDecimal;
      stockValueLc: ErpDecimal;
    }
  >();
  private readonly fifoLayers: FifoLayerRecord[] = [];
  private readonly fifoConsumptions: FifoConsumptionRecord[] = [];
  private readonly auditLog: InvAuditLogEntry[] = [];

  private key(itemCode: string, warehouseCode: string) {
    return `${itemCode}::${warehouseCode}`;
  }

  configureStandardCost(itemCode: string, warehouseCode: string, stdCostLc: string | number) {
    const k = this.key(itemCode, warehouseCode);
    const cur = this.stocks.get(k) ?? {
      inStockQty: ErpDecimal.zero(6),
      avgUnitCostLc: ErpDecimal.zero(6),
      standardCostLc: ErpDecimal.zero(6),
      stockValueLc: ErpDecimal.zero(4),
    };
    cur.standardCostLc = ErpDecimal.from(stdCostLc, 6);
    this.stocks.set(k, cur);
  }

  postMovement(params: {
    postingDateIso: string;
    itemCode: string;
    warehouseCode: string;
    valuationMethod: ValuationMethod;
    direction: 'IN' | 'OUT';
    qty: string | number | ErpDecimal;
    unitCostLc?: string | number | ErpDecimal;
    allowNegativeStock?: 'BLOCK' | 'WARN' | 'ALLOW';
  }): InvAuditLogEntry {
    assertPureIsoDate(params.postingDateIso, 'postingDate');
    const qty = ErpDecimal.from(params.qty, 6);
    if (qty.lte(0)) {
      throw new Error('La cantidad del movimiento debe ser mayor a 0.');
    }

    const k = this.key(params.itemCode, params.warehouseCode);
    const stock = this.stocks.get(k) ?? {
      inStockQty: ErpDecimal.zero(6),
      avgUnitCostLc: ErpDecimal.zero(6),
      standardCostLc: ErpDecimal.zero(6),
      stockValueLc: ErpDecimal.zero(4),
    };

    let transValue = ErpDecimal.zero(4);
    let variance = ErpDecimal.zero(4);
    const pendingConsumptions: Array<{
      layerId: number;
      qtyConsumed: string;
      costAbsorbedLc: string;
    }> = [];

    if (params.direction === 'IN') {
      const inUnitCost = ErpDecimal.from(params.unitCostLc ?? 0, 6);
      const inTotalCost = qty.mul(inUnitCost, 2);

      if (params.valuationMethod === 'MOVING_AVERAGE') {
        if (stock.inStockQty.lt(0)) {
          // Reposición desde stock negativo: diferencia vs costo estimado previo va a Price Difference
          const negAbs = stock.inStockQty.abs();
          const covering = negAbs.lt(qty) ? negAbs : qty;
          const expectedNegVal = covering.mul(stock.avgUnitCostLc, 2);
          const actualNegVal = covering.mul(inUnitCost, 2);
          variance = actualNegVal.sub(expectedNegVal);
        }
        const newQty = stock.inStockQty.add(qty);
        const newVal = stock.stockValueLc.add(inTotalCost).sub(variance);
        stock.inStockQty = newQty;
        stock.stockValueLc = newVal;
        stock.avgUnitCostLc = newQty.gt(0)
          ? newVal.div(newQty, 6)
          : inUnitCost;
        transValue = inTotalCost.sub(variance);
      } else if (params.valuationMethod === 'FIFO') {
        this.fifoLayers.push({
          layerId: this.nextLayerId++,
          itemCode: params.itemCode,
          warehouseCode: params.warehouseCode,
          postingDateIso: params.postingDateIso,
          initialQty: qty.toFixed(6),
          openQty: qty.toFixed(6),
          unitCostLc: inUnitCost.toFixed(6),
          openValueLc: inTotalCost.toFixed(2),
          isClosed: false,
        });
        stock.inStockQty = stock.inStockQty.add(qty);
        stock.stockValueLc = stock.stockValueLc.add(inTotalCost);
        transValue = inTotalCost;
      } else {
        // STANDARD
        const stdVal = qty.mul(stock.standardCostLc, 2);
        variance = inTotalCost.sub(stdVal);
        stock.inStockQty = stock.inStockQty.add(qty);
        stock.stockValueLc = stock.stockValueLc.add(stdVal);
        transValue = stdVal;
      }
    } else {
      // OUT
      if (stock.inStockQty.lt(qty) && (params.allowNegativeStock ?? 'BLOCK') === 'BLOCK') {
        throw new Error(
          `Stock insuficiente para '${params.itemCode}' en '${params.warehouseCode}': disponible=${stock.inStockQty.toFixed(2)}, solicitado=${qty.toFixed(2)}.`
        );
      }

      if (params.valuationMethod === 'MOVING_AVERAGE') {
        if (qty.eq(stock.inStockQty)) {
          transValue = stock.stockValueLc.negate();
        } else {
          transValue = qty.mul(stock.avgUnitCostLc, 2).negate();
        }
        stock.inStockQty = stock.inStockQty.sub(qty);
        stock.stockValueLc = stock.stockValueLc.add(transValue);
      } else if (params.valuationMethod === 'FIFO') {
        const layers = this.fifoLayers
          .filter(
            (l) =>
              l.itemCode === params.itemCode &&
              l.warehouseCode === params.warehouseCode &&
              !l.isClosed
          )
          .sort(
            (a, b) =>
              a.postingDateIso.localeCompare(b.postingDateIso) || a.layerId - b.layerId
          );

        let remaining = qty;
        let outTotal = ErpDecimal.zero(4);

        for (const layer of layers) {
          if (remaining.isZero()) break;
          const layerOpen = ErpDecimal.from(layer.openQty, 6);
          const layerOpenVal = ErpDecimal.from(layer.openValueLc, 2);
          const layerCost = ErpDecimal.from(layer.unitCostLc, 6);

          if (remaining.gte(layerOpen)) {
            outTotal = outTotal.add(layerOpenVal);
            pendingConsumptions.push({
              layerId: layer.layerId,
              qtyConsumed: layerOpen.toFixed(6),
              costAbsorbedLc: layerOpenVal.toFixed(2),
            });
            remaining = remaining.sub(layerOpen);
            layer.openQty = '0.000000';
            layer.openValueLc = '0.00';
            layer.isClosed = true;
          } else {
            const consumedVal = remaining.mul(layerCost, 2);
            outTotal = outTotal.add(consumedVal);
            pendingConsumptions.push({
              layerId: layer.layerId,
              qtyConsumed: remaining.toFixed(6),
              costAbsorbedLc: consumedVal.toFixed(2),
            });
            layer.openQty = layerOpen.sub(remaining).toFixed(6);
            layer.openValueLc = layerOpenVal.sub(consumedVal).toFixed(2);
            remaining = ErpDecimal.zero(6);
          }
        }

        if (remaining.gt(0)) {
          const fallbackVal = remaining.mul(stock.avgUnitCostLc, 2);
          outTotal = outTotal.add(fallbackVal);
        }

        transValue = outTotal.negate();
        stock.inStockQty = stock.inStockQty.sub(qty);
        stock.stockValueLc = stock.stockValueLc.add(transValue);
      } else {
        // STANDARD
        transValue = qty.mul(stock.standardCostLc, 2).negate();
        stock.inStockQty = stock.inStockQty.sub(qty);
        stock.stockValueLc = stock.stockValueLc.add(transValue);
      }
    }

    this.stocks.set(k, stock);

    const transSeq = this.nextSeq++;
    for (const c of pendingConsumptions) {
      this.fifoConsumptions.push({
        consumptionId: this.nextConsumptionId++,
        transSeq,
        layerId: c.layerId,
        itemCode: params.itemCode,
        warehouseCode: params.warehouseCode,
        qtyConsumed: c.qtyConsumed,
        costAbsorbedLc: c.costAbsorbedLc,
        isReversed: false,
      });
    }

    const entry: InvAuditLogEntry = {
      transSeq,
      postingDateIso: params.postingDateIso,
      itemCode: params.itemCode,
      warehouseCode: params.warehouseCode,
      valuationMethod: params.valuationMethod,
      inQty: params.direction === 'IN' ? qty.toFixed(6) : '0.000000',
      outQty: params.direction === 'OUT' ? qty.toFixed(6) : '0.000000',
      transValueLc: transValue.toFixed(2),
      varianceLc: variance.toFixed(2),
      cumulativeQty: stock.inStockQty.toFixed(6),
      cumulativeValueLc: stock.stockValueLc.toFixed(2),
    };
    this.auditLog.push(entry);
    return entry;
  }

  /**
   * Ejecuta un movimiento con bloqueo pesimista ordenado por (itemCode ASC, warehouseCode ASC)
   * equivalente a SELECT ... FOR UPDATE bajo alta concurrencia.
   */
  async postMovementWithLock(
    params: Parameters<InventoryValuationEngine['postMovement']>[0] & {
      companyId?: string;
    }
  ): Promise<InvAuditLogEntry> {
    const companyId = params.companyId ?? 'DEFAULT_CO';
    return globalCoreLockManager.withInventoryLocks(
      [
        {
          companyId,
          itemCode: params.itemCode,
          warehouseCode: params.warehouseCode,
        },
      ],
      async () => this.postMovement(params)
    );
  }

  /**
   * Reversión exacta de consumos FIFO al cancelar un documento OUT:
   * restaura openQty / openValueLc de cada capa origen y registra entrada en Kardex.
   */
  reverseFifoConsumption(
    outTransSeq: number,
    cancelPostingDateIso: string
  ): InvAuditLogEntry {
    assertPureIsoDate(cancelPostingDateIso, 'cancelPostingDate');
    const targets = this.fifoConsumptions.filter(
      (c) => c.transSeq === outTransSeq && !c.isReversed
    );
    if (targets.length === 0) {
      throw new Error(`No existen consumos FIFO activos para transSeq=${outTransSeq}.`);
    }

    const itemCode = targets[0].itemCode;
    const warehouseCode = targets[0].warehouseCode;
    const k = this.key(itemCode, warehouseCode);
    const stock = this.stocks.get(k);
    if (!stock) {
      throw new Error(`Stock no inicializado para '${itemCode}' en '${warehouseCode}'.`);
    }

    let restoredQty = ErpDecimal.zero(6);
    let restoredVal = ErpDecimal.zero(4);

    for (const c of targets) {
      const layer = this.fifoLayers.find((l) => l.layerId === c.layerId);
      if (!layer) {
        throw new Error(`Capa FIFO #${c.layerId} inexistente durante reversión.`);
      }
      const q = ErpDecimal.from(c.qtyConsumed, 6);
      const v = ErpDecimal.from(c.costAbsorbedLc, 2);
      layer.openQty = ErpDecimal.from(layer.openQty, 6).add(q).toFixed(6);
      layer.openValueLc = ErpDecimal.from(layer.openValueLc, 2).add(v).toFixed(2);
      layer.isClosed = false;
      c.isReversed = true;
      restoredQty = restoredQty.add(q);
      restoredVal = restoredVal.add(v);
    }

    stock.inStockQty = stock.inStockQty.add(restoredQty);
    stock.stockValueLc = stock.stockValueLc.add(restoredVal);
    this.stocks.set(k, stock);

    const revEntry: InvAuditLogEntry = {
      transSeq: this.nextSeq++,
      postingDateIso: cancelPostingDateIso,
      itemCode,
      warehouseCode,
      valuationMethod: 'FIFO',
      inQty: restoredQty.toFixed(6),
      outQty: '0.000000',
      transValueLc: restoredVal.toFixed(2),
      varianceLc: '0.00',
      cumulativeQty: stock.inStockQty.toFixed(6),
      cumulativeValueLc: stock.stockValueLc.toFixed(2),
    };
    this.auditLog.push(revEntry);
    return revEntry;
  }

  getFifoLayers(itemCode?: string, warehouseCode?: string): FifoLayerRecord[] {
    return this.fifoLayers
      .filter(
        (l) =>
          (!itemCode || l.itemCode === itemCode) &&
          (!warehouseCode || l.warehouseCode === warehouseCode)
      )
      .map((l) => ({ ...l }));
  }

  getFifoConsumptions(transSeq?: number): FifoConsumptionRecord[] {
    return this.fifoConsumptions
      .filter((c) => transSeq === undefined || c.transSeq === transSeq)
      .map((c) => ({ ...c }));
  }

  getStockSnapshot(itemCode: string, warehouseCode: string) {
    const cur = this.stocks.get(this.key(itemCode, warehouseCode));
    if (!cur) return null;
    return {
      inStockQty: cur.inStockQty.toFixed(6),
      avgUnitCostLc: cur.avgUnitCostLc.toFixed(6),
      standardCostLc: cur.standardCostLc.toFixed(6),
      stockValueLc: cur.stockValueLc.toFixed(2),
    };
  }

  snapshotState() {
    return {
      nextLayerId: this.nextLayerId,
      nextConsumptionId: this.nextConsumptionId,
      nextSeq: this.nextSeq,
      stocks: Array.from(this.stocks.entries()).map(([k, v]) => [
        k,
        {
          inStockQty: v.inStockQty.toFixed(6),
          avgUnitCostLc: v.avgUnitCostLc.toFixed(6),
          standardCostLc: v.standardCostLc.toFixed(6),
          stockValueLc: v.stockValueLc.toFixed(4),
        },
      ] as const),
      fifoLayers: this.fifoLayers.map((l) => ({ ...l })),
      fifoConsumptions: this.fifoConsumptions.map((c) => ({ ...c })),
      auditLog: this.auditLog.map((a) => ({ ...a })),
    };
  }

  restoreState(snap: ReturnType<InventoryValuationEngine['snapshotState']>): void {
    this.nextLayerId = snap.nextLayerId;
    this.nextConsumptionId = snap.nextConsumptionId;
    this.nextSeq = snap.nextSeq;
    this.stocks.clear();
    for (const [k, v] of snap.stocks) {
      this.stocks.set(k, {
        inStockQty: ErpDecimal.from(v.inStockQty, 6),
        avgUnitCostLc: ErpDecimal.from(v.avgUnitCostLc, 6),
        standardCostLc: ErpDecimal.from(v.standardCostLc, 6),
        stockValueLc: ErpDecimal.from(v.stockValueLc, 4),
      });
    }
    this.fifoLayers.length = 0;
    this.fifoLayers.push(...snap.fifoLayers.map((l) => ({ ...l })));
    this.fifoConsumptions.length = 0;
    this.fifoConsumptions.push(...snap.fifoConsumptions.map((c) => ({ ...c })));
    this.auditLog.length = 0;
    this.auditLog.push(...snap.auditLog.map((a) => ({ ...a })));
  }

  verifyInventoryGlReconciliation(
    itemCode: string,
    warehouseCode: string
  ): {
    reconciled: boolean;
    auditSumValueLc: string;
    currentStockValueLc: string;
    differenceLc: string;
  } {
    const matching = this.auditLog.filter(
      (e) => e.itemCode === itemCode && e.warehouseCode === warehouseCode
    );
    const auditSum = ErpDecimal.sum(matching.map((e) => e.transValueLc), 2);
    const stock = this.stocks.get(this.key(itemCode, warehouseCode));
    const currentVal = stock ? stock.stockValueLc.round(2) : ErpDecimal.zero(2);
    const diff = auditSum.sub(currentVal);
    return {
      reconciled: diff.isZero(),
      auditSumValueLc: auditSum.toFixed(2),
      currentStockValueLc: currentVal.toFixed(2),
      differenceLc: diff.toFixed(2),
    };
  }
}

// ============================================================================
// MOTOR 4: IMPUESTOS COMPUESTOS, CASCADA Y RETENCIONES WHT
// ============================================================================

export interface TaxCodeComponentDef {
  componentId: string;
  taxTypeCode: string;
  validFromIso: string;
  validToIso?: string;
  ratePct: string | number;
  nonDeductiblePct?: string | number;
  taxOnTaxBaseId?: string;
  calcOrder: number;
}

export const PARAGUAY_TAX_PRESETS: Record<'IVA10' | 'IVA5' | 'EXO', TaxCodeComponentDef[]> = {
  IVA10: [
    {
      componentId: 'PY_IVA_10',
      taxTypeCode: 'IVA',
      validFromIso: '2020-01-01',
      ratePct: 10,
      nonDeductiblePct: 0,
      calcOrder: 1,
    },
  ],
  IVA5: [
    {
      componentId: 'PY_IVA_5',
      taxTypeCode: 'IVA',
      validFromIso: '2020-01-01',
      ratePct: 5,
      nonDeductiblePct: 0,
      calcOrder: 1,
    },
  ],
  EXO: [
    {
      componentId: 'PY_EXO',
      taxTypeCode: 'EXENTO',
      validFromIso: '2020-01-01',
      ratePct: 0,
      nonDeductiblePct: 0,
      calcOrder: 1,
    },
  ],
};

export interface WhtRuleDef {
  whtCode: string;
  baseType: 'NET' | 'VAT';
  basePct: string | number;
  ratePct: string | number;
  thresholdAmount: string | number;
}

export class TaxAndWhtEngine {
  calculateLineTaxes(params: {
    amount: string | number | ErpDecimal;
    taxMode: 'NET' | 'GROSS';
    components: readonly TaxCodeComponentDef[];
    taxDateIso: string;
    currency: ExtendedCurrencyCode;
  }): {
    netAmount: string;
    totalTax: string;
    deductibleTax: string;
    nonDeductibleTax: string;
    grossAmount: string;
    breakdown: {
      componentId: string;
      taxTypeCode: string;
      taxAmount: string;
      deductible: string;
      nonDeductible: string;
    }[];
  } {
    assertPureIsoDate(params.taxDateIso, 'taxDate');
    const dec = ISO_CURRENCY_DECIMALS[params.currency];
    const hundred = ErpDecimal.from(100, 6);

    const active = params.components
      .filter(
        (c) =>
          c.validFromIso <= params.taxDateIso &&
          (!c.validToIso || c.validToIso >= params.taxDateIso)
      )
      .sort((a, b) => a.calcOrder - b.calcOrder);

    let effectiveRateSum = ErpDecimal.zero(6);
    for (const c of active) {
      effectiveRateSum = effectiveRateSum.add(ErpDecimal.from(c.ratePct, 6));
    }

    const inputAmount = ErpDecimal.from(params.amount, 6);
    const netAmount =
      params.taxMode === 'GROSS'
        ? inputAmount.div(ErpDecimal.from(1, 6).add(effectiveRateSum.div(hundred, 6)), 6)
        : inputAmount;

    const computedMap = new Map<string, ErpDecimal>();
    let totalTax = ErpDecimal.zero(dec);
    let totalNonDeduct = ErpDecimal.zero(dec);
    const breakdown: {
      componentId: string;
      taxTypeCode: string;
      taxAmount: string;
      deductible: string;
      nonDeductible: string;
    }[] = [];

    for (const comp of active) {
      const baseTaxAddon = comp.taxOnTaxBaseId
        ? computedMap.get(comp.taxOnTaxBaseId) ?? ErpDecimal.zero(6)
        : ErpDecimal.zero(6);
      const baseAmount = netAmount.add(baseTaxAddon);
      const taxAmt = baseAmount.mul(comp.ratePct, 6).div(hundred, dec);
      const nonDed = taxAmt.mul(comp.nonDeductiblePct ?? 0, 6).div(hundred, dec);
      const ded = taxAmt.sub(nonDed);

      computedMap.set(comp.componentId, taxAmt);
      totalTax = totalTax.add(taxAmt);
      totalNonDeduct = totalNonDeduct.add(nonDed);

      breakdown.push({
        componentId: comp.componentId,
        taxTypeCode: comp.taxTypeCode,
        taxAmount: taxAmt.toFixed(dec),
        deductible: ded.toFixed(dec),
        nonDeductible: nonDed.toFixed(dec),
      });
    }

    const netRounded = netAmount.round(dec);
    const grossRounded =
      params.taxMode === 'GROSS' ? inputAmount.round(dec) : netRounded.add(totalTax);

    return {
      netAmount: netRounded.toFixed(dec),
      totalTax: totalTax.toFixed(dec),
      deductibleTax: totalTax.sub(totalNonDeduct).toFixed(dec),
      nonDeductibleTax: totalNonDeduct.toFixed(dec),
      grossAmount: grossRounded.toFixed(dec),
      breakdown,
    };
  }

  calculateWithholdingTax(params: {
    netAmount: string | number | ErpDecimal;
    vatAmount: string | number | ErpDecimal;
    rule: WhtRuleDef;
    currency: ExtendedCurrencyCode;
  }): { triggered: boolean; whtAmount: string } {
    const dec = ISO_CURRENCY_DECIMALS[params.currency];
    const hundred = ErpDecimal.from(100, 6);
    const net = ErpDecimal.from(params.netAmount, 6);
    const vat = ErpDecimal.from(params.vatAmount, 6);
    const threshold = ErpDecimal.from(params.rule.thresholdAmount, 6);

    const refBase = params.rule.baseType === 'NET' ? net : vat;
    if (refBase.lt(threshold)) {
      return { triggered: false, whtAmount: ErpDecimal.zero(dec).toFixed(dec) };
    }

    const baseSubject = refBase.mul(params.rule.basePct, 6).div(hundred, 6);
    const wht = baseSubject.mul(params.rule.ratePct, 6).div(hundred, dec);
    return { triggered: true, whtAmount: wht.toFixed(dec) };
  }
}

// ============================================================================
// MOTOR 5: JERARQUÍA DE PRECIOS Y DESCUENTOS (6 NIVELES SAP B1)
// ============================================================================

export type DiscountCombineRule = 'LOWEST' | 'HIGHEST' | 'AVERAGE' | 'TOTAL' | 'MULTIPLIED';

export interface PricingQuery {
  bpCode: string;
  bpGroupId?: string;
  itemCode: string;
  itemGroupId?: string;
  quantity: string | number;
  docDateIso: string;
  priceListId: string;
  discountCombineRule?: DiscountCombineRule;
  effectivePriceMode?: 'HIERARCHY' | 'LOWEST_PRICE';
}

export interface PricingDataSources {
  blanketAgreements: readonly {
    bpCode: string;
    itemCode: string;
    validFromIso: string;
    validToIso: string;
    unitPrice: string | number;
  }[];
  specialPricesBp: readonly {
    bpCode: string;
    itemCode: string;
    minQty: number;
    unitPrice: string | number;
    discountPct: string | number;
  }[];
  discountGroups: readonly {
    bpCode?: string;
    bpGroupId?: string;
    itemCode?: string;
    itemGroupId?: string;
    discountPct: string | number;
  }[];
  periodVolumeDiscounts: readonly {
    priceListId: string;
    itemCode: string;
    minQty: number;
    priceAfterDiscount: string | number;
    discountPct: string | number;
  }[];
  priceListItems: readonly {
    priceListId: string;
    itemCode: string;
    price: string | number;
  }[];
  systemFallbackPrice?: string | number;
}

export class PricingHierarchyEngine {
  resolvePrice(
    query: PricingQuery,
    sources: PricingDataSources
  ): { netUnitPrice: string; discountPct: string; sourceLevel: string } {
    assertPureIsoDate(query.docDateIso, 'docDate');
    const qty = ErpDecimal.from(query.quantity, 6);
    const hundred = ErpDecimal.from(100, 6);

    const candidates: { netUnitPrice: ErpDecimal; discountPct: ErpDecimal; sourceLevel: string }[] =
      [];

    // NIVEL 1: Blanket Agreement
    const blanket = sources.blanketAgreements.find(
      (b) =>
        b.bpCode === query.bpCode &&
        b.itemCode === query.itemCode &&
        b.validFromIso <= query.docDateIso &&
        b.validToIso >= query.docDateIso
    );
    if (blanket) {
      return {
        netUnitPrice: ErpDecimal.from(blanket.unitPrice, 4).toFixed(4),
        discountPct: '0.00',
        sourceLevel: 'BLANKET_AGREEMENT',
      };
    }

    // NIVEL 5 base price lookup (needed for discount groups & fallback)
    const listItem = sources.priceListItems.find(
      (p) => p.priceListId === query.priceListId && p.itemCode === query.itemCode
    );
    const basePrice = listItem
      ? ErpDecimal.from(listItem.price, 6)
      : ErpDecimal.from(sources.systemFallbackPrice ?? 0, 6);

    // NIVEL 2: Special Prices for BP
    const specialMatches = sources.specialPricesBp
      .filter(
        (s) =>
          s.bpCode === query.bpCode &&
          s.itemCode === query.itemCode &&
          qty.gte(ErpDecimal.from(s.minQty, 6))
      )
      .sort((a, b) =>
        ErpDecimal.from(b.minQty, 6).gt(ErpDecimal.from(a.minQty, 6))
          ? 1
          : ErpDecimal.from(b.minQty, 6).lt(ErpDecimal.from(a.minQty, 6))
            ? -1
            : 0
      );
    if (specialMatches.length > 0) {
      const top = specialMatches[0];
      const disc = ErpDecimal.from(top.discountPct, 4);
      const net = ErpDecimal.from(top.unitPrice, 6).mul(
        hundred.sub(disc).div(hundred, 6),
        4
      );
      if (query.effectivePriceMode !== 'LOWEST_PRICE') {
        return {
          netUnitPrice: net.toFixed(4),
          discountPct: disc.toFixed(2),
          sourceLevel: 'SPECIAL_PRICE_BP',
        };
      }
      candidates.push({ netUnitPrice: net, discountPct: disc, sourceLevel: 'SPECIAL_PRICE_BP' });
    }

    // NIVEL 3: Discount Groups
    const discMatches = sources.discountGroups.filter(
      (g) =>
        (!g.bpCode || g.bpCode === query.bpCode) &&
        (!g.bpGroupId || g.bpGroupId === query.bpGroupId) &&
        (!g.itemCode || g.itemCode === query.itemCode) &&
        (!g.itemGroupId || g.itemGroupId === query.itemGroupId)
    );
    if (discMatches.length > 0 && basePrice.gt(0)) {
      const rule = query.discountCombineRule ?? 'HIGHEST';
      const vals = discMatches.map((d) => ErpDecimal.from(d.discountPct, 6));
      let combinedDisc = vals[0];
      if (rule === 'LOWEST') {
        combinedDisc = vals.reduce((m, v) => (v.lt(m) ? v : m), vals[0]);
      } else if (rule === 'HIGHEST') {
        combinedDisc = vals.reduce((m, v) => (v.gt(m) ? v : m), vals[0]);
      } else if (rule === 'AVERAGE') {
        combinedDisc = ErpDecimal.sum(vals, 6).div(ErpDecimal.from(vals.length, 6), 6);
      } else if (rule === 'TOTAL') {
        const s = ErpDecimal.sum(vals, 6);
        combinedDisc = s.gt(hundred) ? hundred : s;
      } else {
        // MULTIPLIED: 1 - Π(1 - d_i/100)
        let prod = ErpDecimal.from(1, 6);
        for (const v of vals) {
          prod = prod.mul(ErpDecimal.from(1, 6).sub(v.div(hundred, 6)), 6);
        }
        combinedDisc = ErpDecimal.from(1, 6).sub(prod).mul(hundred, 6);
      }
      const net = basePrice.mul(hundred.sub(combinedDisc).div(hundred, 6), 4);
      if (query.effectivePriceMode !== 'LOWEST_PRICE') {
        return {
          netUnitPrice: net.toFixed(4),
          discountPct: combinedDisc.toFixed(2),
          sourceLevel: 'DISCOUNT_GROUP',
        };
      }
      candidates.push({
        netUnitPrice: net,
        discountPct: combinedDisc,
        sourceLevel: 'DISCOUNT_GROUP',
      });
    }

    // NIVEL 4: Period & Volume Discount
    const pvd = sources.periodVolumeDiscounts
      .filter(
        (v) =>
          v.priceListId === query.priceListId &&
          v.itemCode === query.itemCode &&
          qty.gte(ErpDecimal.from(v.minQty, 6))
      )
      .sort((a, b) =>
        ErpDecimal.from(b.minQty, 6).gt(ErpDecimal.from(a.minQty, 6))
          ? 1
          : ErpDecimal.from(b.minQty, 6).lt(ErpDecimal.from(a.minQty, 6))
            ? -1
            : 0
      );
    if (pvd.length > 0) {
      const hit = pvd[0];
      const net = ErpDecimal.from(hit.priceAfterDiscount, 4);
      const disc = ErpDecimal.from(hit.discountPct, 2);
      if (query.effectivePriceMode !== 'LOWEST_PRICE') {
        return {
          netUnitPrice: net.toFixed(4),
          discountPct: disc.toFixed(2),
          sourceLevel: 'PERIOD_VOLUME_DISCOUNT',
        };
      }
      candidates.push({
        netUnitPrice: net,
        discountPct: disc,
        sourceLevel: 'PERIOD_VOLUME_DISCOUNT',
      });
    }

    if (listItem) {
      candidates.push({
        netUnitPrice: basePrice.round(4),
        discountPct: ErpDecimal.zero(2),
        sourceLevel: 'PRICE_LIST',
      });
    }

    if (candidates.length > 0) {
      const winner =
        query.effectivePriceMode === 'LOWEST_PRICE'
          ? candidates.reduce((best, c) => (c.netUnitPrice.lt(best.netUnitPrice) ? c : best))
          : candidates[0];
      return {
        netUnitPrice: winner.netUnitPrice.toFixed(4),
        discountPct: winner.discountPct.toFixed(2),
        sourceLevel: winner.sourceLevel,
      };
    }

    return {
      netUnitPrice: basePrice.round(4).toFixed(4),
      discountPct: '0.00',
      sourceLevel: 'SYSTEM_FALLBACK',
    };
  }
}

// ============================================================================
// MOTOR 6: PROPIEDAD DE DATOS (DATA OWNERSHIP) Y APROBACIÓN MULTI-ETAPA
// ============================================================================

export type OrgRelationship =
  | 'SELF'
  | 'PEER'
  | 'SUBORDINATE'
  | 'MANAGER'
  | 'SAME_DEPARTMENT'
  | 'SAME_BRANCH'
  | 'SAME_TEAM'
  | 'OTHER';

export type AccessPermissionLevel = 'FULL' | 'READ_ONLY' | 'NONE';

export interface ApprovalStageDef {
  stageOrder: number;
  stageName: string;
  authorizerUserIds: readonly string[];
  requiredApprovals: number;
  requiredRejections: number;
}

export interface MultiStageApprovalRequest {
  requestId: string;
  draftObjType: typeof SAP_OBJ_TYPE.DRAFT;
  targetObjType: number;
  originatorUserId: string;
  currentStageOrder: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  stages: ApprovalStageDef[];
  votes: { stageOrder: number; userId: string; decision: 'APPROVE' | 'REJECT' }[];
}

export class DataOwnershipAndApprovalEngine {
  evaluateDataOwnership(
    relationship: OrgRelationship,
    objType: number,
    matrix: readonly {
      objType: number;
      relationship: OrgRelationship;
      access: AccessPermissionLevel;
    }[]
  ): AccessPermissionLevel {
    if (relationship === 'SELF') return 'FULL';
    const match = matrix.find(
      (m) => m.objType === objType && m.relationship === relationship
    );
    return match?.access ?? 'NONE';
  }

  createApprovalRequest(params: {
    requestId: string;
    targetObjType: number;
    originatorUserId: string;
    stages: ApprovalStageDef[];
  }): MultiStageApprovalRequest {
    if (params.stages.length === 0) {
      throw new Error('Un flujo de aprobación requiere al menos 1 etapa.');
    }
    const sorted = [...params.stages].sort((a, b) => a.stageOrder - b.stageOrder);
    return {
      requestId: params.requestId,
      draftObjType: SAP_OBJ_TYPE.DRAFT,
      targetObjType: params.targetObjType,
      originatorUserId: params.originatorUserId,
      currentStageOrder: sorted[0].stageOrder,
      status: 'PENDING',
      stages: sorted,
      votes: [],
    };
  }

  recordApprovalDecision(
    req: MultiStageApprovalRequest,
    params: { userId: string; decision: 'APPROVE' | 'REJECT' }
  ): MultiStageApprovalRequest {
    if (req.status !== 'PENDING') {
      throw new Error(`La solicitud ${req.requestId} ya finalizó con estado ${req.status}.`);
    }
    const stage = req.stages.find((s) => s.stageOrder === req.currentStageOrder);
    if (!stage) {
      throw new Error(`Etapa ${req.currentStageOrder} no encontrada.`);
    }
    if (!stage.authorizerUserIds.includes(params.userId)) {
      throw new Error(`Usuario ${params.userId} no autorizado para aprobar etapa '${stage.stageName}'.`);
    }
    if (
      req.votes.some(
        (v) => v.stageOrder === stage.stageOrder && v.userId === params.userId
      )
    ) {
      throw new Error(`Usuario ${params.userId} ya votó en etapa ${stage.stageOrder}.`);
    }

    const nextVotes = [
      ...req.votes,
      { stageOrder: stage.stageOrder, userId: params.userId, decision: params.decision },
    ];
    const stageVotes = nextVotes.filter((v) => v.stageOrder === stage.stageOrder);
    const approvals = stageVotes.filter((v) => v.decision === 'APPROVE').length;
    const rejections = stageVotes.filter((v) => v.decision === 'REJECT').length;

    if (rejections >= stage.requiredRejections) {
      return { ...req, votes: nextVotes, status: 'REJECTED' };
    }

    if (approvals >= stage.requiredApprovals) {
      const nextStage = req.stages.find((s) => s.stageOrder > stage.stageOrder);
      if (!nextStage) {
        return { ...req, votes: nextVotes, status: 'APPROVED' };
      }
      return {
        ...req,
        votes: nextVotes,
        currentStageOrder: nextStage.stageOrder,
      };
    }

    return { ...req, votes: nextVotes };
  }
}
