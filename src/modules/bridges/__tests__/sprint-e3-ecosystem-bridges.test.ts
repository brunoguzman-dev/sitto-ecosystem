import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildConnectAttributionMarker,
  buildCrmLeadPayloadFromConnectInquiry,
  buildCrmOpportunityProjectRef,
  buildQuotationBridgePayload,
  buildWorkspaceProjectPayloadFromOpportunity,
  computeCrmToErpRoiSummary,
  extractSourceOpportunityId,
  findImportedOpportunityByAttribution,
  parseCrmOpportunityProjectRef,
} from '@/modules/bridges/ecosystem-bridges-domain';
import { validateQuickLeadInput } from '@/modules/crm/crm-standalone-domain';

describe('Sprint E3 — Puentes Conectados ACL (Connect -> CRM -> ERP / Workspace)', () => {
  it('construye un lead válido desde Connect incluso sin email público (privacidad) y detecta duplicados', () => {
    const inquiry = {
      confirmationId: 'conf-123',
      attributionCode: 'SC-AB12CD',
      listingTitle: 'Consultoría Contable Mensual',
      listingKind: 'SERVICE' as const,
      clientName: 'Taller Norte SRL',
      clientHandle: 'tallernorte.py',
      clientEmail: null,
      clientPhone: null,
      channel: 'SITTO_CONNECT',
      city: 'Asunción',
      estimatedAmount: 4500000,
      currencyCode: 'PYG' as const,
      contactedAt: '2026-12-21T10:00:00.000Z',
      status: 'PENDING_ALLY',
    };

    const payload = buildCrmLeadPayloadFromConnectInquiry(inquiry);
    expect(payload.notes).toContain(buildConnectAttributionMarker('sc-ab12cd'));
    expect(validateQuickLeadInput(payload).ok).toBe(true);

    const existing = findImportedOpportunityByAttribution(
      [{ oppId: 9, remarks: 'Lead originado en [Connect:SC-AB12CD] vía catálogo.' }],
      'sc-ab12cd'
    );
    expect(existing?.oppId).toBe(9);
  });

  it('genera payload de presupuesto ERP con sourceOpportunityId y calcula ROI atribuido', () => {
    const opp = {
      oppId: 42,
      oppType: 'SALES' as const,
      name: 'Implementación Anual',
      currencyCode: 'PYG',
      predictedClosingDate: '2027-01-20',
    };

    const quotePayload = buildQuotationBridgePayload(opp, { postingDate: '2026-12-21' });
    expect(quotePayload.sourceOpportunityId).toBe(42);
    expect(quotePayload.remarks).toContain('[CRM-OPP:#42]');
    expect(extractSourceOpportunityId({ remarks: quotePayload.remarks })).toBe(42);
    expect(extractSourceOpportunityId({ sourceOpportunityId: 77, remarks: '[CRM-OPP:#12]' })).toBe(77);

    const roi = computeCrmToErpRoiSummary(
      [
        { oppId: 42, status: 'WON', linkedFinalDocEntry: 500 },
        { oppId: 43, status: 'WON', linkedFinalDocEntry: null },
      ],
      [
        { objType: 23, docStatus: 'OPEN', docTotalLc: 10000000, sourceOpportunityId: 42 },
        { objType: 13, docStatus: 'OPEN', docTotalLc: 10000000, sourceOpportunityId: 42 },
        { objType: 13, docStatus: 'CANCELLED', docTotalLc: 9999999, sourceOpportunityId: 42 },
      ]
    );

    expect(roi).toEqual({
      wonOpportunitiesCount: 2,
      linkedQuotationsCount: 1,
      attributedSalesCount: 1,
      attributedRevenueLc: 10000000,
      conversionToQuotePct: 50,
    });
  });

  it('crea proyecto operativo en Workspace respetando aislamiento INV-01 (sin RUC ni presupuesto por defecto)', () => {
    const ref = buildCrmOpportunityProjectRef(3, 88);
    expect(ref).toBe('CRM:3:OPP:88');
    expect(parseCrmOpportunityProjectRef(ref)).toEqual({ companyId: 3, oppId: 88 });

    const opp = {
      companyId: 3,
      oppId: 88,
      oppNum: 1088,
      name: 'Implementación Clínica del Este',
      bpName: 'Clínica del Este',
      predictedClosingDate: '2027-02-01',
      potentialAmtLc: '12500000',
    };

    const withoutBudget = buildWorkspaceProjectPayloadFromOpportunity(opp);
    expect(withoutBudget.erpProjectRef).toBe('CRM:3:OPP:88');
    expect(withoutBudget.budgetPyg).toBeUndefined();
    expect(withoutBudget.description.toLowerCase()).not.toContain('ruc');
    expect(withoutBudget.description.toLowerCase()).not.toContain('iva');

    const withBudget = buildWorkspaceProjectPayloadFromOpportunity(opp, {
      orgId: 'org-1',
      includeBudget: true,
    });
    expect(withBudget.budgetPyg).toBe(12500000);
    expect(withBudget.orgId).toBe('org-1');
  });

  it('cumple INV-01: src/erp y src/modules/sales no importan workspaces ni connect', () => {
    const filesToCheck = [
      'src/modules/sales/mod05-postgres.service.ts',
      'src/modules/sales/mod05-shared.ts',
      'src/modules/crm/mod03-postgres.service.ts',
      'src/components/erp/ErpShellLayout.tsx',
      'src/components/erp/ErpModuleScreenShell.tsx',
    ];

    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(content).not.toMatch(/from\s+['"]@\/modules\/workspaces/);
      expect(content).not.toMatch(/from\s+['"]@\/modules\/connect/);
    }
  });
});
