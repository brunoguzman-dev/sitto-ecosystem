'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { sittoErpFetch, SittoHttpError } from '@/lib/sitto-http-client';
import {
  buildCrmLeadPayloadFromConnectInquiry,
  findImportedOpportunityByAttribution,
  type ConnectInquiryBridgeItem,
} from '@/modules/bridges/ecosystem-bridges-domain';
import { buildLocalConnectBridgeInquiries } from '@/modules/crm/crm-local-demo';
import {
  classifyActivityTrafficLight,
  type CrmBusinessPartnerSummaryDto,
  type CrmDuplicateMatchDto,
  type CrmLeadFiscalMode,
  type CrmOverviewPayload,
  type CrmQualifyLeadInput,
  type CrmQuickLeadInput,
} from '@/modules/crm/crm-standalone-domain';
import type { CrmActivityDto, CrmOpportunityDto } from '@/modules/crm/mod03-shared';

interface CreateActivityInput {
  actionType: CrmActivityDto['actionType'];
  assignedUserId?: number | null;
  bpId?: number | null;
  linkedDocEntry?: number | null;
  startDatetime: string;
  endDatetime?: string;
  priority?: 'LOW' | 'NORMAL' | 'HIGH';
  notes: string;
}

interface CreateQuickLeadResult {
  ok: boolean;
  duplicates?: CrmDuplicateMatchDto[];
  error?: string;
}

interface CrmContextValue {
  overview: CrmOverviewPayload | null;
  loading: boolean;
  error: string | null;
  isLocalFallback: boolean;
  leadsCount: number;
  urgentActivitiesCount: number;
  selectedOppId: number | null;
  setSelectedOppId: (id: number | null) => void;
  quickLeadOpen: boolean;
  setQuickLeadOpen: (open: boolean) => void;
  qualifyLeadBp: CrmBusinessPartnerSummaryDto | null;
  setQualifyLeadBp: (bp: CrmBusinessPartnerSummaryDto | null) => void;
  newOppOpen: boolean;
  newOppBpId: number | null;
  openNewOpportunityModal: (bpId?: number | null) => void;
  closeNewOpportunityModal: () => void;
  reload: () => Promise<void>;
  createQuickLead: (input: CrmQuickLeadInput) => Promise<CreateQuickLeadResult>;
  qualifyLead: (bpId: number, input: CrmQualifyLeadInput) => Promise<boolean>;
  createOpportunity: (input: {
    bpId: number;
    name: string;
    potentialAmtDoc: number | string;
    currencyCode: 'PYG' | 'USD';
    stageDefId?: number | null;
    predictedClosingDate?: string;
    infoSourceId?: number | null;
    salespersonId?: number | null;
    remarks?: string | null;
  }) => Promise<boolean>;
  updateOpportunity: (
    oppId: number,
    patch: {
      name?: string;
      predictedClosingDate?: string;
      potentialAmtDoc?: number | string;
      currencyCode?: 'PYG' | 'USD';
      infoSourceId?: number | null;
      salespersonId?: number | null;
      remarks?: string | null;
      expectedVersion?: number;
    }
  ) => Promise<boolean>;
  advanceStage: (oppId: number, stageDefId: number) => Promise<boolean>;
  closeOpportunity: (
    oppId: number,
    status: 'WON' | 'LOST',
    reasonId?: number | null,
    remarks?: string | null
  ) => Promise<boolean>;
  reopenOpportunity: (oppId: number) => Promise<boolean>;
  convertToQuotation: (oppId: number) => Promise<boolean>;
  updateContact: (
    bpId: number,
    patch: {
      bpName?: string;
      phone?: string | null;
      email?: string | null;
      city?: string | null;
      taxDocType?: CrmLeadFiscalMode;
      taxId?: string | null;
      bpType?: 'LEAD' | 'CUSTOMER';
      remarks?: string | null;
    }
  ) => Promise<boolean>;
  importCsvLeads: (payload: {
    csvText: string;
    createOpportunity?: boolean;
    skipDuplicates?: boolean;
  }) => Promise<{
    ok: boolean;
    importedCount: number;
    skippedDuplicates: number;
    truncated?: boolean;
    errors: Array<{ rowNumber: number; message: string }>;
  }>;
  connectInquiries: ConnectInquiryBridgeItem[];
  loadingConnectInquiries: boolean;
  loadConnectInquiries: () => Promise<void>;
  importConnectInquiry: (inquiry: ConnectInquiryBridgeItem) => Promise<boolean>;
  createWorkspaceProjectFromOpp: (
    oppId: number,
    opts?: { orgId?: string | null; includeBudget?: boolean }
  ) => Promise<{ code: string; name: string } | null>;
  createActivity: (input: CreateActivityInput) => Promise<boolean>;
  closeActivity: (activityId: number) => Promise<boolean>;
  snoozeActivity: (activityId: number, activity?: CrmActivityDto) => Promise<boolean>;
  createCatalogEntry: (catalog: string, payload: Record<string, unknown>) => Promise<boolean>;
}

const CrmContext = createContext<CrmContextValue | null>(null);

export function useCrmContext(): CrmContextValue {
  const ctx = useContext(CrmContext);
  if (!ctx) {
    throw new Error('useCrmContext debe usarse dentro de CrmContextProvider.');
  }
  return ctx;
}

export function CrmContextProvider({ children }: { children: React.ReactNode }) {
  const [overview, setOverview] = useState<CrmOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isLocalFallback, setIsLocalFallback] = useState(false);
  const [selectedOppId, setSelectedOppId] = useState<number | null>(null);
  const [quickLeadOpen, setQuickLeadOpen] = useState(false);
  const [qualifyLeadBp, setQualifyLeadBp] = useState<CrmBusinessPartnerSummaryDto | null>(null);
  const [newOppOpen, setNewOppOpen] = useState(false);
  const [newOppBpId, setNewOppBpId] = useState<number | null>(null);
  const [connectInquiries, setConnectInquiries] = useState<ConnectInquiryBridgeItem[]>([]);
  const [loadingConnectInquiries, setLoadingConnectInquiries] = useState(false);

  const openNewOpportunityModal = useCallback((bpId?: number | null) => {
    setNewOppBpId(bpId ?? null);
    setNewOppOpen(true);
  }, []);

  const closeNewOpportunityModal = useCallback(() => {
    setNewOppOpen(false);
    setNewOppBpId(null);
  }, []);

  const reload = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await sittoErpFetch<CrmOverviewPayload>('/api/v1/crm/overview');
      setOverview(data);
      setIsLocalFallback(false);
    } catch (err) {
      setIsLocalFallback(false);
      setError(
        err instanceof Error
          ? err.message
          : 'No pudimos cargar tu espacio CRM. Verificá tu sesión empresarial en el Portal ERP.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const createQuickLead = useCallback(
    async (input: CrmQuickLeadInput): Promise<CreateQuickLeadResult> => {
      try {
        if (isLocalFallback) {
          setOverview((prev) => {
            if (!prev) return prev;
            const nextBpId = Math.max(100, ...prev.businessPartners.map((b) => b.bpId)) + 1;
            const nextOppId = Math.max(0, ...prev.opportunities.map((o) => o.oppId)) + 1;
            const firstStage = [...prev.catalogs.stages]
              .filter((s) => s.isSalesStage)
              .sort((a, b) => a.stageNum - b.stageNum)[0];
            const amt = Number(input.estimatedAmount ?? 0) || 0;
            const cur = input.currencyCode === 'USD' ? 'USD' : 'PYG';
            const bpCode = `LD-${String(nextBpId).slice(-4)}`;
            const newBp: CrmBusinessPartnerSummaryDto = {
              bpId: nextBpId,
              bpCode,
              bpName: input.contactOrCompanyName.trim(),
              bpType: 'LEAD',
              taxId: input.taxId?.trim() || null,
              consentMarketing: true,
              email: input.email?.trim() || null,
              phone: input.phone?.trim() || null,
              pyCityName: input.city?.trim() || null,
              remarks: input.notes?.trim() || null,
            };
            const today = new Date().toISOString().slice(0, 10);
            const closing = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
            const pct = Number(firstStage?.defaultClosingPct ?? 15);
            const amtLc = cur === 'USD' ? amt * 7500 : amt;
            const newOpp: CrmOpportunityDto = {
              oppId: nextOppId,
              companyId: prev.companyId,
              oppNum: 1000 + nextOppId,
              oppType: 'SALES',
              name: input.opportunityName?.trim() || newBp.bpName,
              bpId: nextBpId,
              bpCode,
              bpName: newBp.bpName,
              bpType: 'LEAD',
              contactPersonId: null,
              channelBpId: null,
              territoryId: null,
              salespersonId: null,
              ownerEmployeeId: null,
              branchId: null,
              projectCode: null,
              infoSourceId: input.infoSourceId ?? null,
              campaignId: null,
              techContactEmpId: null,
              startDate: today,
              predictedClosingDate: closing,
              predictedClosingDays: 30,
              actualClosingDate: null,
              status: 'OPEN',
              currentStageLineNum: 1,
              currentStageDefId: firstStage?.stageDefId ?? null,
              closingPct: String(pct),
              interestLevelId: null,
              currencyCode: cur,
              exchangeRate: cur === 'USD' ? '7500' : '1',
              potentialAmtDoc: String(amt),
              potentialAmtLc: String(amtLc),
              potentialAmtSc: String(amtLc / 7500),
              weightedAmtDoc: String((amt * pct) / 100),
              weightedAmtLc: String((amtLc * pct) / 100),
              weightedAmtSc: String((amtLc * pct) / 750000),
              grossProfitPct: '0',
              grossProfitTotalDoc: '0',
              grossProfitTotalLc: '0',
              remarks: newBp.remarks ?? null,
              linkedFinalObjType: null,
              linkedFinalDocEntry: null,
              version: 1,
              stages: [],
              partners: [],
              competitors: [],
              interestRangeIds: [],
              reasons: [],
            };
            return {
              ...prev,
              businessPartners: [newBp, ...prev.businessPartners],
              opportunities: input.createOpportunity === false
                ? prev.opportunities
                : [newOpp, ...prev.opportunities],
            };
          });
          emitSittoToast({
            titulo: 'Prospecto guardado',
            mensaje: `${input.contactOrCompanyName.trim()} ya está en tu bandeja comercial.`,
            nivel: 'success',
          });
          return { ok: true };
        }

        await sittoErpFetch('/api/v1/crm/leads', {
          method: 'POST',
          body: JSON.stringify(input),
        });
        await reload();
        emitSittoToast({
          titulo: 'Prospecto guardado',
          mensaje: `${input.contactOrCompanyName.trim()} fue registrado correctamente.`,
          nivel: 'success',
        });
        return { ok: true };
      } catch (err) {
        if (err instanceof SittoHttpError && err.status === 409 && err.code === 'CRM_DUPLICATE_LEAD') {
          const details = err.details as { duplicates?: CrmDuplicateMatchDto[] } | undefined;
          return {
            ok: false,
            duplicates: details?.duplicates ?? [],
            error: err.message,
          };
        }
        const msg =
          err instanceof Error ? err.message : 'Revisá los campos e intentá de nuevo.';
        emitSittoToast({
          titulo: 'No se pudo guardar el prospecto',
          mensaje: msg,
          nivel: 'error',
        });
        return { ok: false, error: msg };
      }
    },
    [isLocalFallback, reload]
  );

  const qualifyLead = useCallback(
    async (bpId: number, input: CrmQualifyLeadInput): Promise<boolean> => {
      try {
        if (isLocalFallback) {
          setOverview((prev) => {
            if (!prev) return prev;
            const targetStage = prev.catalogs.stages.find((s) => s.stageDefId === input.stageDefId);
            const updatedBps = prev.businessPartners.map((bp) =>
              bp.bpId === bpId
                ? {
                    ...bp,
                    bpType: input.promoteToCustomer ? 'CUSTOMER' : bp.bpType,
                    taxId: input.taxId?.trim() || bp.taxId,
                    remarks: input.notes?.trim() || bp.remarks,
                  }
                : bp
            );
            const existingOpp = prev.opportunities.find((o) => o.bpId === bpId && o.status === 'OPEN');
            const updatedOpps = existingOpp
              ? prev.opportunities.map((o) =>
                  o.oppId === existingOpp.oppId
                    ? {
                        ...o,
                        bpType: input.promoteToCustomer ? 'CUSTOMER' : o.bpType,
                        currentStageDefId: input.stageDefId ?? o.currentStageDefId,
                        closingPct: targetStage?.defaultClosingPct ?? o.closingPct,
                        predictedClosingDate: input.predictedClosingDate ?? o.predictedClosingDate,
                        potentialAmtDoc:
                          input.estimatedAmount !== undefined && input.estimatedAmount !== null
                            ? String(input.estimatedAmount)
                            : o.potentialAmtDoc,
                        potentialAmtLc:
                          input.estimatedAmount !== undefined && input.estimatedAmount !== null
                            ? String(
                                (input.currencyCode === 'USD' ? 7500 : 1) *
                                  Number(input.estimatedAmount)
                              )
                            : o.potentialAmtLc,
                      }
                    : o
                )
              : prev.opportunities;
            return { ...prev, businessPartners: updatedBps, opportunities: updatedOpps };
          });
          emitSittoToast({
            titulo: 'Prospecto calificado',
            mensaje: 'El contacto ya está listo en tu Pipeline.',
            nivel: 'success',
          });
          return true;
        }

        await sittoErpFetch(`/api/v1/crm/leads/${bpId}/qualify`, {
          method: 'POST',
          body: JSON.stringify(input),
        });
        await reload();
        emitSittoToast({
          titulo: 'Prospecto calificado',
          mensaje: 'Actualizado en el directorio comercial y Pipeline.',
          nivel: 'success',
        });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo calificar el prospecto',
          mensaje: err instanceof Error ? err.message : 'Verificá el documento fiscal e intentá nuevamente.',
          nivel: 'error',
        });
        return false;
      }
    },
    [isLocalFallback, reload]
  );

  const advanceStage = useCallback(
    async (oppId: number, stageDefId: number): Promise<boolean> => {
      try {
        if (isLocalFallback) {
          setOverview((prev) => {
            if (!prev) return prev;
            const stage = prev.catalogs.stages.find((s) => s.stageDefId === stageDefId);
            const pct = Number(stage?.defaultClosingPct ?? 50);
            return {
              ...prev,
              opportunities: prev.opportunities.map((o) =>
                o.oppId === oppId
                  ? {
                      ...o,
                      currentStageDefId: stageDefId,
                      closingPct: String(pct),
                      weightedAmtLc: String(((Number(o.potentialAmtLc) || 0) * pct) / 100),
                      weightedAmtDoc: String(((Number(o.potentialAmtDoc) || 0) * pct) / 100),
                      version: o.version + 1,
                    }
                  : o
              ),
            };
          });
          emitSittoToast({ titulo: 'Etapa actualizada', nivel: 'success' });
          return true;
        }

        const current = overview?.opportunities.find((o) => o.oppId === oppId);
        await sittoErpFetch(`/api/v1/crm/opportunities/${oppId}/stages`, {
          method: 'POST',
          body: JSON.stringify({
            stageDefId,
            expectedVersion: current?.version,
          }),
        });
        await reload();
        emitSittoToast({ titulo: 'Etapa actualizada', nivel: 'success' });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'Error al mover de etapa',
          mensaje: err instanceof Error ? err.message : 'Intentá de nuevo.',
          nivel: 'error',
        });
        return false;
      }
    },
    [isLocalFallback, overview, reload]
  );

  const closeOpportunity = useCallback(
    async (
      oppId: number,
      status: 'WON' | 'LOST',
      reasonId?: number | null,
      remarks?: string | null
    ): Promise<boolean> => {
      try {
        if (isLocalFallback) {
          setOverview((prev) => {
            if (!prev) return prev;
            const today = new Date().toISOString().slice(0, 10);
            return {
              ...prev,
              opportunities: prev.opportunities.map((o) =>
                o.oppId === oppId
                  ? {
                      ...o,
                      status,
                      actualClosingDate: today,
                      closingPct: status === 'WON' ? '100.00' : '0.00',
                      weightedAmtLc: status === 'WON' ? o.potentialAmtLc : '0',
                      remarks: remarks?.trim() || o.remarks,
                    }
                  : o
              ),
            };
          });
          emitSittoToast({
            titulo: status === 'WON' ? 'Oportunidad ganada' : 'Oportunidad cerrada como perdida',
            nivel: status === 'WON' ? 'success' : 'info',
          });
          return true;
        }

        await sittoErpFetch(`/api/v1/crm/opportunities/${oppId}/close`, {
          method: 'POST',
          body: JSON.stringify({
            status,
            ...(reasonId ? { reasonIds: [reasonId] } : {}),
            ...(remarks?.trim() ? { remarks: remarks.trim() } : {}),
          }),
        });
        await reload();
        emitSittoToast({
          titulo: status === 'WON' ? 'Oportunidad ganada' : 'Oportunidad cerrada como perdida',
          nivel: status === 'WON' ? 'success' : 'info',
        });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo cerrar la oportunidad',
          mensaje: err instanceof Error ? err.message : 'Intentá nuevamente.',
          nivel: 'error',
        });
        return false;
      }
    },
    [isLocalFallback, reload]
  );

  const reopenOpportunity = useCallback(
    async (oppId: number): Promise<boolean> => {
      try {
        if (isLocalFallback) {
          setOverview((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              opportunities: prev.opportunities.map((o) =>
                o.oppId === oppId
                  ? {
                      ...o,
                      status: 'OPEN',
                      actualClosingDate: null,
                      closingPct: '25.00',
                      weightedAmtLc: String((Number(o.potentialAmtLc) || 0) * 0.25),
                    }
                  : o
              ),
            };
          });
          emitSittoToast({ titulo: 'Oportunidad reabierta', nivel: 'success' });
          return true;
        }
        await sittoErpFetch(`/api/v1/crm/opportunities/${oppId}/reopen`, {
          method: 'POST',
        });
        await reload();
        emitSittoToast({ titulo: 'Oportunidad reabierta', nivel: 'success' });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo reabrir la oportunidad',
          mensaje: err instanceof Error ? err.message : 'Intentá de nuevo.',
          nivel: 'error',
        });
        return false;
      }
    },
    [isLocalFallback, reload]
  );

  const createOpportunity = useCallback(
    async (input: {
      bpId: number;
      name: string;
      potentialAmtDoc: number | string;
      currencyCode: 'PYG' | 'USD';
      stageDefId?: number | null;
      predictedClosingDate?: string;
      infoSourceId?: number | null;
      salespersonId?: number | null;
      remarks?: string | null;
    }): Promise<boolean> => {
      try {
        if (isLocalFallback) {
          emitSittoToast({
            titulo: 'Disponible con base de datos conectada',
            nivel: 'info',
          });
          return false;
        }
        await sittoErpFetch('/api/v1/crm/opportunities', {
          method: 'POST',
          body: JSON.stringify({
            oppType: 'SALES',
            bpId: input.bpId,
            name: input.name,
            potentialAmtDoc: input.potentialAmtDoc,
            currencyCode: input.currencyCode,
            predictedClosingDate: input.predictedClosingDate,
            infoSourceId: input.infoSourceId ?? null,
            salespersonId: input.salespersonId ?? null,
            remarks: input.remarks ?? null,
            ...(input.stageDefId ? { initialStage: { stageDefId: input.stageDefId } } : {}),
          }),
        });
        await reload();
        emitSittoToast({
          titulo: 'Oportunidad creada',
          mensaje: `${input.name} ya está en el Pipeline.`,
          nivel: 'success',
        });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo crear la oportunidad',
          mensaje: err instanceof Error ? err.message : 'Revisá los datos e intentá nuevamente.',
          nivel: 'error',
        });
        return false;
      }
    },
    [isLocalFallback, reload]
  );

  const updateOpportunity = useCallback(
    async (
      oppId: number,
      patch: {
        name?: string;
        predictedClosingDate?: string;
        potentialAmtDoc?: number | string;
        currencyCode?: 'PYG' | 'USD';
        infoSourceId?: number | null;
        salespersonId?: number | null;
        remarks?: string | null;
        expectedVersion?: number;
      }
    ): Promise<boolean> => {
      try {
        if (isLocalFallback) {
          setOverview((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              opportunities: prev.opportunities.map((o) =>
                o.oppId === oppId
                  ? {
                      ...o,
                      ...(patch.name ? { name: patch.name } : {}),
                      ...(patch.predictedClosingDate
                        ? { predictedClosingDate: patch.predictedClosingDate }
                        : {}),
                      ...(patch.currencyCode ? { currencyCode: patch.currencyCode } : {}),
                      ...(patch.potentialAmtDoc !== undefined
                        ? { potentialAmtDoc: String(patch.potentialAmtDoc) }
                        : {}),
                      ...(patch.salespersonId !== undefined
                        ? { salespersonId: patch.salespersonId }
                        : {}),
                      ...(patch.remarks !== undefined ? { remarks: patch.remarks } : {}),
                    }
                  : o
              ),
            };
          });
          emitSittoToast({ titulo: 'Oportunidad actualizada', nivel: 'success' });
          return true;
        }
        await sittoErpFetch(`/api/v1/crm/opportunities/${oppId}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
        await reload();
        emitSittoToast({ titulo: 'Oportunidad actualizada', nivel: 'success' });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo actualizar la oportunidad',
          mensaje: err instanceof Error ? err.message : 'Intentá de nuevo.',
          nivel: 'error',
        });
        return false;
      }
    },
    [isLocalFallback, reload]
  );

  const updateContact = useCallback(
    async (
      bpId: number,
      patch: {
        bpName?: string;
        phone?: string | null;
        email?: string | null;
        city?: string | null;
        taxDocType?: CrmLeadFiscalMode;
        taxId?: string | null;
        bpType?: 'LEAD' | 'CUSTOMER';
        remarks?: string | null;
      }
    ): Promise<boolean> => {
      try {
        if (isLocalFallback) {
          setOverview((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              businessPartners: prev.businessPartners.map((b) =>
                b.bpId === bpId
                  ? {
                      ...b,
                      ...(patch.bpName ? { bpName: patch.bpName } : {}),
                      ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
                      ...(patch.email !== undefined ? { email: patch.email } : {}),
                      ...(patch.city !== undefined ? { pyCityName: patch.city } : {}),
                      ...(patch.taxId !== undefined ? { taxId: patch.taxId } : {}),
                      ...(patch.bpType ? { bpType: patch.bpType } : {}),
                      ...(patch.remarks !== undefined ? { remarks: patch.remarks } : {}),
                    }
                  : b
              ),
            };
          });
          emitSittoToast({ titulo: 'Contacto actualizado', nivel: 'success' });
          return true;
        }
        await sittoErpFetch(`/api/v1/crm/contacts/${bpId}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
        await reload();
        emitSittoToast({ titulo: 'Contacto actualizado', nivel: 'success' });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo actualizar el contacto',
          mensaje: err instanceof Error ? err.message : 'Revisá los datos ingresados.',
          nivel: 'error',
        });
        return false;
      }
    },
    [isLocalFallback, reload]
  );

  const importCsvLeads = useCallback(
    async (payload: {
      csvText: string;
      createOpportunity?: boolean;
      skipDuplicates?: boolean;
    }): Promise<{
      ok: boolean;
      importedCount: number;
      skippedDuplicates: number;
      truncated?: boolean;
      errors: Array<{ rowNumber: number; message: string }>;
    }> => {
      try {
        if (isLocalFallback) {
          return {
            ok: false,
            importedCount: 0,
            skippedDuplicates: 0,
            errors: [{ rowNumber: 1, message: 'Importación masiva disponible con PostgreSQL conectado.' }],
          };
        }
        const res = await sittoErpFetch<{
          importedCount: number;
          skippedDuplicates: number;
          truncated?: boolean;
          errors: Array<{ rowNumber: number; message: string }>;
        }>('/api/v1/crm/leads/import-csv', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await reload();
        emitSittoToast({
          titulo: 'Importación finalizada',
          mensaje: `${res.importedCount} importado(s), ${res.skippedDuplicates} duplicado(s) omitido(s).`,
          nivel: res.importedCount > 0 ? 'success' : 'info',
        });
        return { ok: true, ...res };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo procesar el CSV.';
        emitSittoToast({
          titulo: 'Error al importar CSV',
          mensaje: msg,
          nivel: 'error',
        });
        return {
          ok: false,
          importedCount: 0,
          skippedDuplicates: 0,
          errors: [{ rowNumber: 1, message: msg }],
        };
      }
    },
    [isLocalFallback, reload]
  );

  const convertToQuotation = useCallback(
    async (oppId: number): Promise<boolean> => {
      try {
        if (isLocalFallback) {
          emitSittoToast({
            titulo: 'Presupuesto simulado en modo local',
            mensaje: 'En entorno conectado a PostgreSQL se genera el presupuesto en Sitto ERP.',
            nivel: 'info',
          });
          return true;
        }
        const postingDate = new Date().toISOString().slice(0, 10);
        const res = await sittoErpFetch<{ alreadyConverted?: boolean }>(
          `/api/v1/crm/opportunities/${oppId}/convert-to-quotation`,
          {
            method: 'POST',
            headers: {
              'Idempotency-Key': `crm-conv-opp-${oppId}-${postingDate}`,
            },
            body: JSON.stringify({
              postingDate,
            }),
          }
        );
        await reload();
        emitSittoToast({
          titulo: res.alreadyConverted
            ? 'Presupuesto ya generado'
            : 'Presupuesto creado en Sitto ERP',
          mensaje: 'La oportunidad quedó vinculada con el módulo de Ventas.',
          nivel: res.alreadyConverted ? 'info' : 'success',
        });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo generar el presupuesto',
          mensaje: err instanceof Error ? err.message : 'Verificá que Sitto ERP esté habilitado.',
          nivel: 'error',
        });
        return false;
      }
    },
    [isLocalFallback, reload]
  );

  const loadConnectInquiries = useCallback(async () => {
    try {
      setLoadingConnectInquiries(true);
      if (isLocalFallback) {
        const demoItems = buildLocalConnectBridgeInquiries().map((item) => {
          const existing = findImportedOpportunityByAttribution(
            overview?.opportunities ?? [],
            item.attributionCode
          );
          return {
            ...item,
            alreadyImported: Boolean(existing),
            importedOppId: existing?.oppId ?? null,
          };
        });
        setConnectInquiries(demoItems);
        return;
      }
      const res = await sittoErpFetch<{ ok: boolean; inquiries: ConnectInquiryBridgeItem[] }>(
        '/api/v1/bridges/connect-to-crm'
      );
      setConnectInquiries(res.inquiries ?? []);
    } catch (err) {
      emitSittoToast({
        titulo: 'No se pudieron consultar leads de Connect',
        mensaje: err instanceof Error ? err.message : 'Verificá tu sesión de Sitto ID.',
        nivel: 'error',
      });
    } finally {
      setLoadingConnectInquiries(false);
    }
  }, [isLocalFallback, overview?.opportunities]);

  const importConnectInquiry = useCallback(
    async (inquiry: ConnectInquiryBridgeItem): Promise<boolean> => {
      try {
        if (isLocalFallback) {
          const existing = findImportedOpportunityByAttribution(
            overview?.opportunities ?? [],
            inquiry.attributionCode
          );
          if (existing) {
            emitSittoToast({
              titulo: 'Consulta ya importada',
              mensaje: 'Este prospecto ya se encuentra en tu Pipeline.',
              nivel: 'info',
            });
            return true;
          }
          const payload = buildCrmLeadPayloadFromConnectInquiry(inquiry);
          const result = await createQuickLead(payload);
          if (result.ok) {
            setConnectInquiries((prev) =>
              prev.map((it) =>
                it.confirmationId === inquiry.confirmationId
                  ? { ...it, alreadyImported: true }
                  : it
              )
            );
          }
          return result.ok;
        }

        const res = await sittoErpFetch<{
          ok: boolean;
          alreadyExisted?: boolean;
          opportunity?: { oppId: number };
        }>('/api/v1/bridges/connect-to-crm', {
          method: 'POST',
          body: JSON.stringify({
            confirmationId: inquiry.confirmationId,
            attributionCode: inquiry.attributionCode,
          }),
        });
        await reload();
        setConnectInquiries((prev) =>
          prev.map((it) =>
            it.confirmationId === inquiry.confirmationId
              ? {
                  ...it,
                  alreadyImported: true,
                  importedOppId: res.opportunity?.oppId ?? it.importedOppId ?? null,
                }
              : it
          )
        );
        emitSittoToast({
          titulo: res.alreadyExisted ? 'Consulta ya importada' : 'Prospecto importado desde Connect',
          mensaje: `${inquiry.clientName} ya está disponible en tu Pipeline.`,
          nivel: res.alreadyExisted ? 'info' : 'success',
        });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo importar desde Connect',
          mensaje: err instanceof Error ? err.message : 'Intentá nuevamente.',
          nivel: 'error',
        });
        return false;
      }
    },
    [createQuickLead, isLocalFallback, overview?.opportunities, reload]
  );

  const createWorkspaceProjectFromOpp = useCallback(
    async (
      oppId: number,
      opts?: { orgId?: string | null; includeBudget?: boolean }
    ): Promise<{ code: string; name: string } | null> => {
      try {
        if (isLocalFallback) {
          const code = `CRM${oppId}`;
          const oppName =
            overview?.opportunities.find((o) => o.oppId === oppId)?.name ?? `Proyecto ${code}`;
          setOverview((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              opportunities: prev.opportunities.map((o) =>
                o.oppId === oppId ? { ...o, projectCode: code } : o
              ),
            };
          });
          emitSittoToast({
            titulo: 'Proyecto vinculado (modo local)',
            mensaje: `Código operativo ${code} asociado a la oportunidad.`,
            nivel: 'success',
          });
          return { code, name: oppName };
        }

        const res = await sittoErpFetch<{
          ok: boolean;
          alreadyExisted?: boolean;
          project: { code: string; name: string };
        }>('/api/v1/bridges/crm-to-workspace', {
          method: 'POST',
          body: JSON.stringify({
            oppId,
            orgId: opts?.orgId ?? null,
            includeBudget: opts?.includeBudget === true,
          }),
        });
        await reload();
        emitSittoToast({
          titulo: res.alreadyExisted
            ? 'Proyecto ya vinculado en Workspace'
            : 'Proyecto creado en Workspace',
          mensaje: `Código ${res.project.code} listo para seguimiento operativo.`,
          nivel: res.alreadyExisted ? 'info' : 'success',
        });
        return res.project;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo crear el proyecto en Workspace',
          mensaje: err instanceof Error ? err.message : 'Verificá tu sesión e intentá de nuevo.',
          nivel: 'error',
        });
        return null;
      }
    },
    [isLocalFallback, overview?.opportunities, reload]
  );

  const createActivity = useCallback(
    async (input: CreateActivityInput): Promise<boolean> => {
      try {
        if (isLocalFallback) {
          setOverview((prev) => {
            if (!prev) return prev;
            const nextId = Math.max(0, ...prev.activities.map((a) => a.activityId)) + 1;
            const bp = prev.businessPartners.find((b) => b.bpId === input.bpId);
            const newAct: CrmActivityDto = {
              activityId: nextId,
              companyId: prev.companyId,
              actionType: input.actionType,
              actTypeId: null,
              actSubjectId: null,
              statusId: null,
              priority: input.priority ?? 'NORMAL',
              assignedUserId: 1,
              assignedEmployeeId: null,
              handledByUserId: 1,
              isPersonal: false,
              isInactive: false,
              isClosed: false,
              closedAt: null,
              bpId: input.bpId ?? null,
              bpCode: bp?.bpCode ?? null,
              bpName: bp?.bpName ?? null,
              contactPersonId: null,
              phone: bp?.phone ?? null,
              linkedObjType: input.linkedDocEntry ? 97 : null,
              linkedDocEntry: input.linkedDocEntry ?? null,
              linkedOppStageLine: null,
              parentActivityId: null,
              startDatetime: input.startDatetime,
              endDatetime: input.endDatetime ?? input.startDatetime,
              durationMinutes: 30,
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
              notes: input.notes,
              contentRichText: null,
              version: 1,
            };
            return { ...prev, activities: [newAct, ...prev.activities] };
          });
          emitSittoToast({ titulo: 'Seguimiento agendado', nivel: 'success' });
          return true;
        }

        await sittoErpFetch('/api/v1/crm/activities', {
          method: 'POST',
          body: JSON.stringify({
            actionType: input.actionType,
            assignedUserId: input.assignedUserId ?? null,
            bpId: input.bpId ?? null,
            linkedObjType: input.linkedDocEntry ? 97 : null,
            linkedDocEntry: input.linkedDocEntry ?? null,
            startDatetime: input.startDatetime,
            endDatetime: input.endDatetime ?? input.startDatetime,
            priority: input.priority ?? 'NORMAL',
            notes: input.notes,
          }),
        });
        await reload();
        emitSittoToast({ titulo: 'Seguimiento agendado', nivel: 'success' });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo agendar la actividad',
          mensaje: err instanceof Error ? err.message : 'Intentá de nuevo.',
          nivel: 'error',
        });
        return false;
      }
    },
    [isLocalFallback, reload]
  );

  const closeActivity = useCallback(
    async (activityId: number): Promise<boolean> => {
      try {
        if (isLocalFallback) {
          setOverview((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              activities: prev.activities.map((a) =>
                a.activityId === activityId
                  ? { ...a, isClosed: true, closedAt: new Date().toISOString() }
                  : a
              ),
            };
          });
          emitSittoToast({ titulo: 'Actividad completada', nivel: 'success' });
          return true;
        }
        await sittoErpFetch(`/api/v1/crm/activities/${activityId}/close`, {
          method: 'POST',
        });
        await reload();
        emitSittoToast({ titulo: 'Actividad completada', nivel: 'success' });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo completar la actividad',
          mensaje: err instanceof Error ? err.message : 'Intentá de nuevo.',
          nivel: 'error',
        });
        return false;
      }
    },
    [isLocalFallback, reload]
  );

  const snoozeActivity = useCallback(
    async (activityId: number, activity?: CrmActivityDto): Promise<boolean> => {
      try {
        const current = activity ?? overview?.activities.find((a) => a.activityId === activityId);
        const startMs = current ? new Date(current.startDatetime).getTime() : NaN;
        const endMs = current ? new Date(current.endDatetime).getTime() : NaN;
        const durationMs =
          Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
            ? endMs - startMs
            : 0;
        const baseMs = Number.isFinite(startMs) ? Math.max(Date.now(), startMs) : Date.now();
        const nextStartIso = new Date(baseMs + 24 * 60 * 60 * 1000).toISOString();
        const nextEndIso = new Date(baseMs + 24 * 60 * 60 * 1000 + durationMs).toISOString();

        if (isLocalFallback) {
          setOverview((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              activities: prev.activities.map((a) =>
                a.activityId === activityId
                  ? { ...a, startDatetime: nextStartIso, endDatetime: nextEndIso }
                  : a
              ),
            };
          });
          emitSittoToast({ titulo: 'Reprogramada para mañana', nivel: 'info' });
          return true;
        }
        await sittoErpFetch('/api/v1/crm/activities', {
          method: 'PATCH',
          body: JSON.stringify({
            activityId,
            startDatetime: nextStartIso,
            endDatetime: nextEndIso,
            scope: 'THIS_ONLY',
          }),
        });
        await reload();
        emitSittoToast({ titulo: 'Reprogramada para mañana', nivel: 'info' });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo reprogramar la actividad',
          mensaje: err instanceof Error ? err.message : 'Intentá de nuevo.',
          nivel: 'error',
        });
        return false;
      }
    },
    [isLocalFallback, overview?.activities, reload]
  );

  const createCatalogEntry = useCallback(
    async (catalog: string, payload: Record<string, unknown>): Promise<boolean> => {
      try {
        if (isLocalFallback) {
          emitSittoToast({
            titulo: 'Cambio disponible con PostgreSQL conectado',
            mensaje: 'En modo local de demostración los catálogos son de solo lectura.',
            nivel: 'info',
          });
          return false;
        }
        await sittoErpFetch(`/api/v1/crm/setup/${catalog}`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await reload();
        emitSittoToast({ titulo: 'Configuración guardada', nivel: 'success' });
        return true;
      } catch (err) {
        emitSittoToast({
          titulo: 'No se pudo guardar la configuración',
          mensaje: err instanceof Error ? err.message : 'Revisá los datos ingresados.',
          nivel: 'error',
        });
        return false;
      }
    },
    [isLocalFallback, reload]
  );

  const leadsCount = useMemo(() => {
    if (!overview) return 0;
    return overview.businessPartners.filter((b) => b.bpType.toUpperCase() === 'LEAD').length;
  }, [overview]);

  const urgentActivitiesCount = useMemo(() => {
    if (!overview) return 0;
    return overview.activities.filter((a) => {
      const light = classifyActivityTrafficLight(a);
      return light === 'OVERDUE' || light === 'TODAY';
    }).length;
  }, [overview]);

  const value: CrmContextValue = {
    overview,
    loading,
    error,
    isLocalFallback,
    leadsCount,
    urgentActivitiesCount,
    selectedOppId,
    setSelectedOppId,
    quickLeadOpen,
    setQuickLeadOpen,
    qualifyLeadBp,
    setQualifyLeadBp,
    newOppOpen,
    newOppBpId,
    openNewOpportunityModal,
    closeNewOpportunityModal,
    reload,
    createQuickLead,
    qualifyLead,
    createOpportunity,
    updateOpportunity,
    advanceStage,
    closeOpportunity,
    reopenOpportunity,
    convertToQuotation,
    updateContact,
    importCsvLeads,
    connectInquiries,
    loadingConnectInquiries,
    loadConnectInquiries,
    importConnectInquiry,
    createWorkspaceProjectFromOpp,
    createActivity,
    closeActivity,
    snoozeActivity,
    createCatalogEntry,
  };

  return <CrmContext.Provider value={value}>{children}</CrmContext.Provider>;
}
