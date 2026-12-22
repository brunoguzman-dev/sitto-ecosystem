import type { CrmQuickLeadInput } from '@/modules/crm/crm-standalone-domain';
import type { CrmOpportunityDto } from '@/modules/crm/mod03-shared';

export interface ConnectInquiryBridgeItem {
  confirmationId: string;
  attributionCode: string;
  listingTitle: string;
  listingKind: 'SERVICE' | 'SPACE';
  clientName: string;
  clientHandle: string | null;
  clientEmail?: string | null;
  clientPhone?: string | null;
  channel: string;
  city?: string | null;
  estimatedAmount?: number | null;
  currencyCode?: 'PYG' | 'USD';
  contactedAt: string;
  status: string;
  alreadyImported?: boolean;
  importedOppId?: number | null;
}

export interface CrmToErpRoiSummary {
  wonOpportunitiesCount: number;
  linkedQuotationsCount: number;
  attributedSalesCount: number;
  attributedRevenueLc: number;
  conversionToQuotePct: number;
}

export interface WorkspaceProjectBridgePayload {
  name: string;
  code: string;
  description: string;
  orgId: string | null;
  targetDate: string | null;
  erpProjectRef: string;
  budgetPyg?: number;
}

export function buildConnectAttributionMarker(attributionCode: string): string {
  return `[Connect:${attributionCode.trim().toUpperCase()}]`;
}

export function findImportedOpportunityByAttribution(
  opportunities: readonly Pick<CrmOpportunityDto, 'oppId' | 'remarks'>[],
  attributionCode: string
): Pick<CrmOpportunityDto, 'oppId' | 'remarks'> | null {
  const cleanCode = attributionCode.trim();
  if (!cleanCode) return null;
  const marker = buildConnectAttributionMarker(cleanCode).toLowerCase();
  return (
    opportunities.find((opp) => (opp.remarks ?? '').toLowerCase().includes(marker)) ??
    null
  );
}

export function buildCrmLeadPayloadFromConnectInquiry(
  inquiry: ConnectInquiryBridgeItem
): CrmQuickLeadInput {
  const handleClean = (inquiry.clientHandle ?? '').trim().replace(/^@+/, '');
  const contactOrCompanyName =
    inquiry.clientName.trim() ||
    (handleClean ? `@${handleClean}` : 'Cliente Sitto Connect');
  const marker = buildConnectAttributionMarker(inquiry.attributionCode);

  const phone =
    (inquiry.clientPhone ?? '').trim() ||
    (handleClean ? `@${handleClean}` : 'Contacto vía Sitto Connect');
  const email = (inquiry.clientEmail ?? '').trim() || null;

  const estimatedAmount =
    typeof inquiry.estimatedAmount === 'number' &&
    Number.isFinite(inquiry.estimatedAmount) &&
    inquiry.estimatedAmount >= 0
      ? inquiry.estimatedAmount
      : 0;

  return {
    contactOrCompanyName,
    phone,
    email,
    city: inquiry.city?.trim() || 'Asunción',
    estimatedAmount,
    currencyCode: inquiry.currencyCode === 'USD' ? 'USD' : 'PYG',
    opportunityName: `${inquiry.listingTitle.trim()} — ${contactOrCompanyName}`.slice(
      0,
      140
    ),
    notes: `${marker} Consulta por "${inquiry.listingTitle.trim()}" vía ${inquiry.channel}.`,
    createOpportunity: true,
  };
}

export function buildCrmOpportunityMarker(oppId: number): string {
  return `[CRM-OPP:#${Math.trunc(oppId)}]`;
}

export function extractSourceOpportunityId(doc: {
  sourceOpportunityId?: number | null;
  remarks?: string | null;
}): number | null {
  if (
    typeof doc.sourceOpportunityId === 'number' &&
    Number.isInteger(doc.sourceOpportunityId) &&
    doc.sourceOpportunityId > 0
  ) {
    return doc.sourceOpportunityId;
  }
  const remarks = doc.remarks ?? '';
  const match = /\[CRM-OPP:#([1-9]\d*)\]/i.exec(remarks);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function buildQuotationBridgePayload(
  opp: Pick<
    CrmOpportunityDto,
    'oppId' | 'oppType' | 'name' | 'currencyCode' | 'predictedClosingDate'
  >,
  opts?: {
    postingDate?: string;
    validUntilDate?: string;
    docType?: 'ITEM' | 'SERVICE';
    remarks?: string;
  }
): {
  postingDate: string;
  validUntilDate: string;
  currencyCode: string;
  docType: 'ITEM' | 'SERVICE';
  sourceOpportunityId: number;
  remarks: string;
} {
  if (opp.oppType !== 'SALES') {
    throw new Error('Solo oportunidades comerciales (SALES) pueden convertirse en presupuesto.');
  }
  const postingDate = opts?.postingDate ?? new Date().toISOString().slice(0, 10);
  const validUntilDate =
    opts?.validUntilDate ??
    (opp.predictedClosingDate && /^\d{4}-\d{2}-\d{2}$/.test(opp.predictedClosingDate)
      ? opp.predictedClosingDate
      : postingDate);
  const marker = buildCrmOpportunityMarker(opp.oppId);
  const baseRemarks = opts?.remarks?.trim() || `Generado desde Oportunidad CRM #${opp.oppId}`;
  const remarks = baseRemarks.includes(marker) ? baseRemarks : `${marker} ${baseRemarks}`;

  return {
    postingDate,
    validUntilDate,
    currencyCode: opp.currencyCode || 'PYG',
    docType: opts?.docType ?? 'SERVICE',
    sourceOpportunityId: opp.oppId,
    remarks,
  };
}

export function computeCrmToErpRoiSummary(
  opportunities: readonly Pick<CrmOpportunityDto, 'oppId' | 'status' | 'linkedFinalDocEntry'>[],
  salesDocs: readonly {
    objType: number;
    docStatus?: string;
    docTotalLc?: string | number;
    sourceOpportunityId?: number | null;
    remarks?: string | null;
  }[]
): CrmToErpRoiSummary {
  const wonOpportunitiesCount = opportunities.filter((o) => o.status === 'WON').length;
  const linkedOppIds = new Set<number>();
  let attributedSalesCount = 0;
  let attributedRevenueLc = 0;

  for (const opp of opportunities) {
    if (opp.linkedFinalDocEntry && opp.linkedFinalDocEntry > 0) {
      linkedOppIds.add(opp.oppId);
    }
  }

  for (const doc of salesDocs) {
    if (doc.docStatus === 'CANCELLED') continue;
    const srcOppId = extractSourceOpportunityId(doc);
    if (!srcOppId) continue;

    if (doc.objType === 23) {
      linkedOppIds.add(srcOppId);
    }
    if (doc.objType === 13) {
      attributedSalesCount += 1;
      attributedRevenueLc += Number(doc.docTotalLc ?? 0) || 0;
    }
  }

  const linkedQuotationsCount = linkedOppIds.size;
  const conversionToQuotePct =
    wonOpportunitiesCount > 0
      ? Math.round((linkedQuotationsCount / wonOpportunitiesCount) * 100)
      : 0;

  return {
    wonOpportunitiesCount,
    linkedQuotationsCount,
    attributedSalesCount,
    attributedRevenueLc: Math.round(attributedRevenueLc),
    conversionToQuotePct,
  };
}

export function buildCrmOpportunityProjectRef(companyId: number, oppId: number): string {
  return `CRM:${Math.trunc(companyId)}:OPP:${Math.trunc(oppId)}`;
}

export function parseCrmOpportunityProjectRef(
  ref: string | null | undefined
): { companyId: number; oppId: number } | null {
  if (!ref) return null;
  const match = /^CRM:([1-9]\d*):OPP:([1-9]\d*)$/i.exec(ref.trim());
  if (!match) return null;
  return {
    companyId: Number(match[1]),
    oppId: Number(match[2]),
  };
}

export function buildWorkspaceProjectPayloadFromOpportunity(
  opp: Pick<
    CrmOpportunityDto,
    | 'companyId'
    | 'oppId'
    | 'oppNum'
    | 'name'
    | 'bpName'
    | 'predictedClosingDate'
    | 'potentialAmtLc'
  >,
  opts?: {
    orgId?: string | null;
    includeBudget?: boolean;
  }
): WorkspaceProjectBridgePayload {
  const safeName = opp.name.trim().slice(0, 120) || `Entrega #${opp.oppNum}`;
  const code = `CRM${Math.trunc(opp.oppId)}`.slice(0, 12);
  // Garantía INV-01: solo contexto operativo; nunca RUC, impuestos ni cuentas contables.
  const description = `Proyecto operativo generado desde Oportunidad #${opp.oppNum} · Cliente: ${opp.bpName}.`;
  const payload: WorkspaceProjectBridgePayload = {
    name: safeName,
    code,
    description,
    orgId: opts?.orgId?.trim() || null,
    targetDate: opp.predictedClosingDate || null,
    erpProjectRef: buildCrmOpportunityProjectRef(opp.companyId, opp.oppId),
  };

  if (opts?.includeBudget === true) {
    const budget = Math.round(Number(opp.potentialAmtLc ?? 0) || 0);
    if (budget > 0) {
      payload.budgetPyg = budget;
    }
  }

  return payload;
}
