import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SittoSolutionMark } from '@/components/brand/SittoSolutionMarks';
import { getEcosystemModuleById } from '@/config/sitto-ecosystem';
import {
  classifyActivityTrafficLight,
  computeOpportunityNextActivity,
  formatCrmMoney,
  groupOpportunitiesByStage,
  paginateCrmItems,
  validateLeadQualificationInput,
  validateQuickLeadInput,
} from '@/modules/crm/crm-standalone-domain';
import type { CrmActivityDto, CrmOpportunityDto, CrmStageDefDto } from '@/modules/crm/mod03-shared';

function makeOpp(overrides: Partial<CrmOpportunityDto>): CrmOpportunityDto {
  return {
    oppId: 1,
    companyId: 1,
    oppNum: 1001,
    oppType: 'SALES',
    name: 'Oportunidad test',
    bpId: 10,
    bpCode: 'LD-01',
    bpName: 'Comercio Demo',
    contactPersonId: null,
    channelBpId: null,
    territoryId: null,
    salespersonId: null,
    ownerEmployeeId: null,
    branchId: null,
    projectCode: null,
    infoSourceId: null,
    campaignId: null,
    techContactEmpId: null,
    startDate: '2026-12-01',
    predictedClosingDate: '2026-12-30',
    predictedClosingDays: 29,
    actualClosingDate: null,
    status: 'OPEN',
    currentStageLineNum: 1,
    currentStageDefId: 1,
    closingPct: '50',
    interestLevelId: null,
    currencyCode: 'PYG',
    exchangeRate: '1',
    potentialAmtDoc: '1000000',
    potentialAmtLc: '1000000',
    potentialAmtSc: '133',
    weightedAmtDoc: '500000',
    weightedAmtLc: '500000',
    weightedAmtSc: '66.5',
    grossProfitPct: '0',
    grossProfitTotalDoc: '0',
    grossProfitTotalLc: '0',
    remarks: null,
    linkedFinalObjType: null,
    linkedFinalDocEntry: null,
    version: 1,
    stages: [],
    partners: [],
    competitors: [],
    interestRangeIds: [],
    reasons: [],
    ...overrides,
  };
}

function makeActivity(overrides: Partial<CrmActivityDto>): CrmActivityDto {
  return {
    activityId: 1,
    companyId: 1,
    actionType: 'PHONE_CALL',
    actTypeId: null,
    actSubjectId: null,
    statusId: null,
    priority: 'NORMAL',
    assignedUserId: 1,
    assignedEmployeeId: null,
    handledByUserId: 1,
    isPersonal: false,
    isInactive: false,
    isClosed: false,
    closedAt: null,
    bpId: 10,
    contactPersonId: null,
    phone: null,
    linkedObjType: 97,
    linkedDocEntry: 1,
    linkedOppStageLine: null,
    parentActivityId: null,
    startDatetime: '2026-12-21T14:00:00.000Z',
    endDatetime: '2026-12-21T15:00:00.000Z',
    durationMinutes: 60,
    isAllDay: false,
    locationId: null,
    meetingAddress: null,
    reminderEnabled: false,
    reminderQty: 15,
    reminderUnit: 'MINUTES',
    reminderTriggerAt: null,
    reminderSent: false,
    reminderSnoozedUntil: null,
    recurrenceId: null,
    recurrenceSeqNum: null,
    isRecurrenceException: false,
    notes: 'Seguimiento',
    contentRichText: null,
    version: 1,
    ...overrides,
  };
}

const STAGES: CrmStageDefDto[] = [
  {
    stageDefId: 1,
    stageNum: 1,
    name: 'Prospecto',
    defaultClosingPct: '15',
    isSalesStage: true,
    isPurchasingStage: false,
    isCancelled: false,
  },
  {
    stageDefId: 2,
    stageNum: 2,
    name: 'Propuesta',
    defaultClosingPct: '50',
    isSalesStage: true,
    isPurchasingStage: false,
    isCancelled: false,
  },
];

describe('Sprint E2 — Sitto CRM Standalone Domain & Branding', () => {
  it('valida captura rápida de prospecto sin exigir RUC', () => {
    const okPhone = validateQuickLeadInput({
      contactOrCompanyName: 'Tienda Bella Vista',
      phone: '0981 555 010',
      city: 'Asunción',
      estimatedAmount: 4500000,
      currencyCode: 'PYG',
    });
    expect(okPhone.ok).toBe(true);
    expect(okPhone.data?.estimatedAmount).toBe(4500000);

    const okEmail = validateQuickLeadInput({
      contactOrCompanyName: 'Estudio Guaraní',
      email: 'hola@estudioguarani.com.py',
    });
    expect(okEmail.ok).toBe(true);

    expect(
      validateQuickLeadInput({ contactOrCompanyName: 'A', phone: '0981' }).ok
    ).toBe(false);
    expect(
      validateQuickLeadInput({ contactOrCompanyName: 'Sin Contacto' }).ok
    ).toBe(false);
    expect(
      validateQuickLeadInput({
        contactOrCompanyName: 'Monto Negativo',
        phone: '0981 111 222',
        estimatedAmount: -100,
      }).ok
    ).toBe(false);
  });

  it('valida calificación de lead: sin documento o RUC con Módulo 11', () => {
    expect(
      validateLeadQualificationInput({
        fiscalDocType: 'INNOMINADO',
        predictedClosingDate: '2027-01-15',
      }).ok
    ).toBe(true);

    const goodRuc = validateLeadQualificationInput({
      fiscalDocType: 'RUC',
      taxId: '80012345-0',
    });
    expect(goodRuc.ok).toBe(true);

    const badRuc = validateLeadQualificationInput({
      fiscalDocType: 'RUC',
      taxId: '80012345-9',
    });
    expect(badRuc.ok).toBe(false);

    const emptyRuc = validateLeadQualificationInput({
      fiscalDocType: 'RUC',
      taxId: '',
    });
    expect(emptyRuc.ok).toBe(false);

    const goodCi = validateLeadQualificationInput({
      fiscalDocType: 'CI',
      taxId: '4567890',
    });
    expect(goodCi.ok).toBe(true);
  });

  it('clasifica semáforo de actividades (OVERDUE, TODAY, UPCOMING, CLOSED)', () => {
    const now = new Date(2026, 11, 21, 12, 0, 0); // 21 dic 2026 local

    expect(
      classifyActivityTrafficLight(
        makeActivity({
          startDatetime: new Date(2026, 11, 20, 10, 0, 0).toISOString(),
          endDatetime: new Date(2026, 11, 20, 11, 0, 0).toISOString(),
        }),
        now
      )
    ).toBe('OVERDUE');

    expect(
      classifyActivityTrafficLight(
        makeActivity({
          startDatetime: new Date(2026, 11, 21, 15, 0, 0).toISOString(),
          endDatetime: new Date(2026, 11, 21, 16, 0, 0).toISOString(),
        }),
        now
      )
    ).toBe('TODAY');

    expect(
      classifyActivityTrafficLight(
        makeActivity({
          startDatetime: new Date(2026, 11, 24, 9, 0, 0).toISOString(),
          endDatetime: new Date(2026, 11, 24, 10, 0, 0).toISOString(),
        }),
        now
      )
    ).toBe('UPCOMING');

    expect(classifyActivityTrafficLight(makeActivity({ isClosed: true }), now)).toBe('CLOSED');

    const opp = makeOpp({ oppId: 5, bpId: 99 });
    const next = computeOpportunityNextActivity(
      opp,
      [
        makeActivity({
          activityId: 11,
          linkedDocEntry: 5,
          bpId: 99,
          startDatetime: new Date(2026, 11, 21, 17, 0, 0).toISOString(),
          endDatetime: new Date(2026, 11, 21, 18, 0, 0).toISOString(),
        }),
        makeActivity({
          activityId: 12,
          linkedDocEntry: 5,
          bpId: 99,
          startDatetime: new Date(2026, 11, 19, 9, 0, 0).toISOString(),
          endDatetime: new Date(2026, 11, 19, 10, 0, 0).toISOString(),
        }),
      ],
      now
    );
    expect(next.trafficLight).toBe('OVERDUE');
    expect(next.label).toBe('Vencida');
  });

  it('agrupa por etapa respetando el tope inicial de 8 tarjetas y totales ponderados', () => {
    const opps = Array.from({ length: 10 }, (_, idx) =>
      makeOpp({
        oppId: idx + 1,
        currentStageDefId: 1,
        potentialAmtLc: '1000000',
        weightedAmtLc: '150000',
      })
    );

    const cols = groupOpportunitiesByStage(opps, STAGES, { status: 'OPEN' });
    expect(cols).toHaveLength(2);
    expect(cols[0].totalCount).toBe(10);
    expect(cols[0].visibleItems).toHaveLength(8);
    expect(cols[0].hasMore).toBe(true);
    expect(cols[0].potentialTotalLc).toBe(10000000);
    expect(cols[0].weightedTotalLc).toBe(1500000);

    const expanded = groupOpportunitiesByStage(opps, STAGES, { status: 'OPEN' }, { 1: 16 });
    expect(expanded[0].visibleItems).toHaveLength(10);
    expect(expanded[0].hasMore).toBe(false);
  });

  it('pagina listas en bloques de 20 registros y formatea montos PYG/USD', () => {
    const items = Array.from({ length: 45 }, (_, i) => i + 1);
    const p1 = paginateCrmItems(items, 1, 20);
    expect(p1.totalPages).toBe(3);
    expect(p1.items).toHaveLength(20);
    expect(p1.items[0]).toBe(1);

    const p3 = paginateCrmItems(items, 3, 20);
    expect(p3.items).toHaveLength(5);
    expect(p3.items[4]).toBe(45);

    expect(formatCrmMoney('14500000', 'PYG')).toContain('Gs.');
    expect(formatCrmMoney('1250.5', 'USD')).toContain('USD');
  });

  it('registra módulo CRM en ecosistema y renderiza su isotipo SVG', () => {
    const crm = getEcosystemModuleById('crm');
    expect(crm.id).toBe('crm');
    expect(crm.href).toBe('/crm');
    expect(crm.status).toBe('active');

    const svg = renderToString(React.createElement(SittoSolutionMark, { id: 'crm', size: 'sm' }));
    expect(svg).toContain('aria-label="CRM"');
    expect(svg).toContain('<rect');
    expect(svg).toContain('<circle');
  });
});
