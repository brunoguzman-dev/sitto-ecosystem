// ============================================================================
// SITTO ERP KERNEL — MÁQUINA DE ESTADOS DOCUMENTAL Y NUMERACIÓN CORRELATIVA
// Garantiza trazabilidad sin huecos ni borrados físicos (estándar SAP / ISO).
// ============================================================================

import type { DocumentLifecycleStatus, ErpDocumentType } from './types';

const ALLOWED_TRANSITIONS: Record<DocumentLifecycleStatus, DocumentLifecycleStatus[]> = {
  DRAFT: ['PENDING_APPROVAL', 'APPROVED', 'VOIDED'],
  PENDING_APPROVAL: ['APPROVED', 'DRAFT', 'VOIDED'],
  APPROVED: ['PARTIAL', 'POSTED', 'CLOSED', 'VOIDED'],
  PARTIAL: ['POSTED', 'CLOSED', 'VOIDED'],
  POSTED: ['CLOSED', 'VOIDED'],
  CLOSED: [], // Un documento cerrado es inmutable; cualquier ajuste requiere contra-documento
  VOIDED: [], // Estado terminal auditable
};

export function canTransitionDocumentStatus(
  from: DocumentLifecycleStatus,
  to: DocumentLifecycleStatus
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertValidDocumentTransition(
  from: DocumentLifecycleStatus,
  to: DocumentLifecycleStatus,
  docRef: string
): void {
  if (!canTransitionDocumentStatus(from, to)) {
    throw new Error(
      `Transición documental prohibida en ${docRef}: ${from} -> ${to}.`
    );
  }
}

export function canHardDeleteDocument(status: DocumentLifecycleStatus): boolean {
  // Estándar ERP: ningún documento aprobado, contabilizado o cerrado puede borrarse físicamente.
  return status === 'DRAFT';
}

const DOC_PREFIX: Record<ErpDocumentType, string> = {
  BP: 'BP',       // Socio de Negocio Unificado
  LEAVE: 'AUS',   // Solicitud de Ausencia / Vacaciones
  PRJ: 'PRJ',     // Proyecto / Objetivo (OKR)
  TSK: 'TSK',     // Tarea Operativa
  PR: 'SC',       // Solicitud de Compra
  PO: 'OC',       // Orden de Compra
  GRN: 'REC',     // Recepción
  QT: 'COT',      // Cotización
  SO: 'PV',       // Pedido de Venta
  DN: 'ENT',      // Entrega / Despacho
  INV_MOV: 'KDX', // Movimiento Kardex
  JE: 'AST',      // Asiento Universal (ACDOCA)
  RSV: 'RSV',     // Reserva Espacio Aliado
  WAL: 'BIL',     // Movimiento Billetera Interna
};

/**
 * Genera numeración documental correlativa sin saltos (ej. OC-2026-000001).
 */
export function formatCorrelativeDocumentNumber(
  docType: ErpDocumentType,
  year: number,
  sequenceNumber: number
): string {
  if (!Number.isInteger(sequenceNumber) || sequenceNumber <= 0) {
    throw new Error('El número secuencial documental debe ser un entero positivo.');
  }
  const padded = String(sequenceNumber).padStart(6, '0');
  return `${DOC_PREFIX[docType]}-${year}-${padded}`;
}
