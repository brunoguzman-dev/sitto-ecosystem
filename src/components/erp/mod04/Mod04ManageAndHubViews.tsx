'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FilePlus2,
  Link2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Target,
  UserCheck,
} from 'lucide-react';
import type {
  CrmActivityDto,
  CrmCampaignDto,
  CrmOpportunityDto,
  CrmSetupCatalogsDto,
} from '@/modules/crm/mod03-shared';
import {
  MOD04_BTN_PRIMARY,
  MOD04_BTN_SECONDARY,
  MOD04_INPUT,
  Mod04Notice,
  mod04FetchJson,
  mod04StopSubmit,
} from './mod04-client';

interface BpMini {
  bpId: number;
  bpCode: string;
  bpName: string;
  bpType: string;
}

interface OverviewPayload {
  catalogs: CrmSetupCatalogsDto;
  opportunities: CrmOpportunityDto[];
  activities: CrmActivityDto[];
  campaigns: CrmCampaignDto[];
  businessPartners: BpMini[];
}

export function Mod04OpportunitiesOverviewHub() {
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [reportSummary, setReportSummary] = useState<{
    totalOpenPotentialLc: string;
    totalOpenWeightedLc: string;
    winRatePct: string;
    salesCount: number;
    purchasingCount: number;
  } | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const load = useCallback(async () => {
    try {
      const [ov, rep] = await Promise.all([
        mod04FetchJson<OverviewPayload>('/api/v1/crm/overview'),
        mod04FetchJson<{ summary: NonNullable<typeof reportSummary> }>(
          '/api/v1/crm/reports/statistics',
          { method: 'POST', body: JSON.stringify({ rateMode: 'HISTORICAL' }) }
        ),
      ]);
      setData(ov);
      setReportSummary(rep.summary);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cargando Centro de Oportunidades.',
        ok: null,
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const opps = data?.opportunities ?? [];

  return (
    <div className="space-y-5">
      <Mod04Notice error={notice.error} ok={notice.ok} />

      <section className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">
            Pipeline Abierto (Potencial)
          </p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            Gs. {Number(reportSummary?.totalOpenPotentialLc ?? 0).toLocaleString('es-PY')}
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">
            Importe Ponderado Previsible
          </p>
          <p className="text-[20px] font-bold text-[#556D10] dark:text-[#D9F99D] tabular-nums">
            Gs. {Number(reportSummary?.totalOpenWeightedLc ?? 0).toLocaleString('es-PY')}
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Tasa de Éxito (Win)</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {reportSummary?.winRatePct ?? '0.00'}%
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">
            Oportunidades (Ventas / Compras)
          </p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {reportSummary?.salesCount ?? 0} / {reportSummary?.purchasingCount ?? 0}
          </p>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <Link
          href="/erp/opportunities/manage"
          className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)] hover:border-[#556D10] transition-colors flex flex-col justify-between gap-2"
        >
          <div className="space-y-1">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Oportunidad (Ventas y Compras)
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Ficha completa de 7 pestañas con ponderación trimoneda, etapas, socios, competidores, documentos vinculados y conversión de Lead.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[#556D10] dark:text-[#A3E635]">
            Abrir ficha <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </Link>
        <Link
          href="/erp/opportunities/pipeline"
          className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)] hover:border-[#556D10] transition-colors flex flex-col justify-between gap-2"
        >
          <div className="space-y-1">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Embudo / Pipeline</h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Tablero visual por etapa comercial y de compras con conmutador entre Tasa Histórica y Tasa Vigente de Hoy.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[#556D10] dark:text-[#A3E635]">
            Ver embudo <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </Link>
        <Link
          href="/erp/opportunities/reports"
          className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)] hover:border-[#556D10] transition-colors flex flex-col justify-between gap-2"
        >
          <div className="space-y-1">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Informes de Oportunidades
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Previsión mensual, análisis de conversión por etapa, estadísticas por fuente y análisis de ganadas/perdidas.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[#556D10] dark:text-[#A3E635]">
            Abrir analítica <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </Link>
      </section>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Cartera Activa de Oportunidades ({opps.length})
          </h2>
          <Link href="/erp/opportunities/manage" className={MOD04_BTN_PRIMARY}>
            <Plus className="w-3.5 h-3.5" /> Nueva Oportunidad
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                <th className="py-2 px-2">#</th>
                <th className="py-2 px-2">Tipo</th>
                <th className="py-2 px-2">Nombre</th>
                <th className="py-2 px-2">Socio de Negocio</th>
                <th className="py-2 px-2">Estado</th>
                <th className="py-2 px-2">% Cierre</th>
                <th className="py-2 px-2">Potencial (Gs.)</th>
                <th className="py-2 px-2">Ponderado (Gs.)</th>
              </tr>
            </thead>
            <tbody>
              {opps.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-5 text-center text-[var(--studio-muted)]">
                    No existen oportunidades registradas en la sociedad activa.
                  </td>
                </tr>
              ) : (
                opps.slice(0, 10).map((o) => (
                  <tr key={o.oppId} className="border-b border-[var(--studio-border)]/45">
                    <td className="py-2 px-2 font-mono">{o.oppNum}</td>
                    <td className="py-2 px-2 font-mono">{o.oppType}</td>
                    <td className="py-2 px-2 font-semibold text-[var(--studio-ink)]">{o.name}</td>
                    <td className="py-2 px-2 text-[var(--studio-muted)]">{o.bpName}</td>
                    <td className="py-2 px-2 font-mono font-bold">{o.status}</td>
                    <td className="py-2 px-2 font-mono tabular-nums">
                      {Number(o.closingPct).toFixed(0)}%
                    </td>
                    <td className="py-2 px-2 font-mono tabular-nums">
                      {Number(o.potentialAmtLc).toLocaleString('es-PY')}
                    </td>
                    <td className="py-2 px-2 font-mono font-bold tabular-nums">
                      {Number(o.weightedAmtLc).toLocaleString('es-PY')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

type OppTab =
  | 'POTENTIAL'
  | 'GENERAL'
  | 'STAGES'
  | 'PARTNERS'
  | 'COMPETITORS'
  | 'SUMMARY'
  | 'ACTIVITIES';

export function Mod04OpportunityManageScreen() {
  const [payload, setPayload] = useState<OverviewPayload | null>(null);
  const [mode, setMode] = useState<'VIEW' | 'CREATE' | 'FIND'>('VIEW');
  const [searchText, setSearchText] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<OppTab>('POTENTIAL');

  // Form state para Crear / Editar
  const [oppType, setOppType] = useState<'SALES' | 'PURCHASING'>('SALES');
  const [name, setName] = useState('');
  const [bpId, setBpId] = useState<number>(0);
  const [currencyCode, setCurrencyCode] = useState('PYG');
  const [startDate, setStartDate] = useState('2026-11-21');
  const [predictedClosingDate, setPredictedClosingDate] = useState('2026-12-31');
  const [predictedClosingDays, setPredictedClosingDays] = useState(40);
  const [potentialAmtDoc, setPotentialAmtDoc] = useState('50000000');
  const [grossProfitPct, setGrossProfitPct] = useState('30');
  const [interestLevelId, setInterestLevelId] = useState<number>(0);
  const [infoSourceId, setInfoSourceId] = useState<number>(0);
  const [channelBpId, setChannelBpId] = useState<string>('');
  const [projectCode, setProjectCode] = useState('');
  const [campaignId, setCampaignId] = useState<string>('');
  const [interestRangeIds, setInterestRangeIds] = useState<number[]>([]);
  const [remarks, setRemarks] = useState('');

  // Tab acciones: Etapas, Doc link, Partners, Competitors, Resumen, Actividades
  const [nextStageDefId, setNextStageDefId] = useState<number>(0);
  const [stageRemarks, setStageRemarks] = useState('');
  const [linkObjType, setLinkObjType] = useState(23);
  const [linkDocEntry, setLinkDocEntry] = useState('1001');
  const [linkAutoClose, setLinkAutoClose] = useState(false);

  const [partnerName, setPartnerName] = useState('');
  const [partnerRelId, setPartnerRelId] = useState<number>(0);
  const [competitorId, setCompetitorId] = useState<number>(0);
  const [threatLevel, setThreatLevel] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('MEDIUM');
  const [closeReasonId, setCloseReasonId] = useState<number>(0);
  const [closeWinnerCompId, setCloseWinnerCompId] = useState<string>('');
  const [leadTaxId, setLeadTaxId] = useState('80099112-4');

  const [actNotes, setActNotes] = useState('Llamada de seguimiento sobre oportunidad');
  const [actStart, setActStart] = useState('2026-11-24T09:00:00-03:00');
  const [actEnd, setActEnd] = useState('2026-11-24T10:00:00-03:00');

  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const opportunities = useMemo(() => {
    const all = payload?.opportunities ?? [];
    if (!searchText.trim()) return all;
    const q = searchText.trim().toLowerCase();
    return all.filter(
      (o) =>
        o.name.toLowerCase().includes(q) ||
        o.bpName.toLowerCase().includes(q) ||
        String(o.oppNum).includes(q)
    );
  }, [payload, searchText]);

  const currentOpp = opportunities[selectedIndex] ?? opportunities[0] ?? null;

  const hydrateFormFromOpp = useCallback((opp: CrmOpportunityDto) => {
    setOppType(opp.oppType);
    setName(opp.name);
    setBpId(opp.bpId);
    setCurrencyCode(opp.currencyCode);
    setStartDate(opp.startDate);
    setPredictedClosingDate(opp.predictedClosingDate);
    setPredictedClosingDays(opp.predictedClosingDays ?? 30);
    setPotentialAmtDoc(opp.potentialAmtDoc);
    setGrossProfitPct(opp.grossProfitPct);
    setInterestLevelId(opp.interestLevelId ?? 0);
    setInfoSourceId(opp.infoSourceId ?? 0);
    setChannelBpId(opp.channelBpId ? String(opp.channelBpId) : '');
    setProjectCode(opp.projectCode ?? '');
    setCampaignId(opp.campaignId ? String(opp.campaignId) : '');
    setInterestRangeIds(opp.interestRangeIds);
    setRemarks(opp.remarks ?? '');
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await mod04FetchJson<OverviewPayload>('/api/v1/crm/overview');
      setPayload(res);
      if (res.catalogs.relationships[0] && partnerRelId === 0) {
        setPartnerRelId(res.catalogs.relationships[0].relationshipId);
      }
      if (res.catalogs.competitors[0] && competitorId === 0) {
        setCompetitorId(res.catalogs.competitors[0].competitorId);
      }
      if (res.catalogs.reasons[0] && closeReasonId === 0) {
        setCloseReasonId(res.catalogs.reasons[0].reasonId);
      }
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'No se pudo cargar la ficha de Oportunidad.',
        ok: null,
      });
    }
  }, [closeReasonId, competitorId, partnerRelId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (mode === 'VIEW' && currentOpp) {
      hydrateFormFromOpp(currentOpp);
    }
  }, [mode, currentOpp, hydrateFormFromOpp]);

  const eligibleBps = useMemo(() => {
    const all = payload?.businessPartners ?? [];
    return all.filter((b) =>
      oppType === 'SALES' ? ['CUSTOMER', 'LEAD'].includes(b.bpType) : b.bpType === 'VENDOR'
    );
  }, [payload, oppType]);

  const compatibleStages = useMemo(() => {
    return (payload?.catalogs.stages ?? []).filter((s) =>
      oppType === 'SALES' ? s.isSalesStage : s.isPurchasingStage
    );
  }, [payload, oppType]);

  const enterCreateMode = () => {
    setMode('CREATE');
    setName('Nueva Oportunidad Comercial');
    setOppType('SALES');
    const firstBp = (payload?.businessPartners ?? []).find((b) =>
      ['CUSTOMER', 'LEAD'].includes(b.bpType)
    );
    setBpId(firstBp?.bpId ?? 0);
    setPotentialAmtDoc('35000000');
    setGrossProfitPct('30');
    setRemarks('');
    setNotice({ error: null, ok: null });
  };

  const handleSaveHeader = async () => {
    setNotice({ error: null, ok: null });
    try {
      if (mode === 'CREATE') {
        const res = await mod04FetchJson<{ opportunity: CrmOpportunityDto }>(
          '/api/v1/crm/opportunities',
          {
            method: 'POST',
            body: JSON.stringify({
              oppType,
              name,
              bpId,
              currencyCode,
              startDate,
              predictedClosingDate,
              predictedClosingDays,
              potentialAmtDoc,
              grossProfitPct,
              interestLevelId: interestLevelId || null,
              infoSourceId: infoSourceId || null,
              channelBpId: channelBpId ? Number(channelBpId) : null,
              projectCode: projectCode.trim() || null,
              campaignId: campaignId ? Number(campaignId) : null,
              interestRangeIds,
              remarks: remarks.trim() || null,
            }),
          }
        );
        setMode('VIEW');
        setSelectedIndex(0);
        setNotice({
          error: null,
          ok: `Oportunidad #${res.opportunity.oppNum} creada en estado ${res.opportunity.status}.`,
        });
        await load();
        return;
      }

      if (!currentOpp) return;
      const res = await mod04FetchJson<{ opportunity: CrmOpportunityDto }>(
        `/api/v1/crm/opportunities/${currentOpp.oppId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            name,
            bpId,
            predictedClosingDate,
            predictedClosingDays,
            potentialAmtDoc,
            grossProfitPct,
            interestLevelId: interestLevelId || null,
            infoSourceId: infoSourceId || null,
            channelBpId: channelBpId ? Number(channelBpId) : null,
            projectCode: projectCode.trim() || null,
            campaignId: campaignId ? Number(campaignId) : null,
            interestRangeIds,
            remarks: remarks.trim() || null,
            expectedVersion: currentOpp.version,
          }),
        }
      );
      setNotice({
        error: null,
        ok: `Oportunidad #${res.opportunity.oppNum} actualizada (v${res.opportunity.version}).`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error guardando oportunidad.',
        ok: null,
      });
    }
  };

  const handleAdvanceStage = async () => {
    if (!currentOpp) return;
    const targetStageId = nextStageDefId || compatibleStages[0]?.stageDefId;
    if (!targetStageId) return;
    setNotice({ error: null, ok: null });
    try {
      const res = await mod04FetchJson<{ opportunity: CrmOpportunityDto }>(
        `/api/v1/crm/opportunities/${currentOpp.oppId}/stages`,
        {
          method: 'POST',
          headers: { 'If-Match': String(currentOpp.version) },
          body: JSON.stringify({
            stageDefId: targetStageId,
            expectedVersion: currentOpp.version,
            remarks: stageRemarks.trim() || undefined,
          }),
        }
      );
      setStageRemarks('');
      setNotice({
        error: null,
        ok: `Etapa avanzada correctamente (${res.opportunity.closingPct}% ponderación).`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error avanzando etapa.',
        ok: null,
      });
    }
  };

  const handleLinkDoc = async () => {
    if (!currentOpp) return;
    setNotice({ error: null, ok: null });
    try {
      const res = await mod04FetchJson<{ opportunity: CrmOpportunityDto }>(
        `/api/v1/crm/opportunities/${currentOpp.oppId}/link-document`,
        {
          method: 'POST',
          body: JSON.stringify({
            objType: linkObjType,
            docEntry: Number(linkDocEntry) || 1001,
            autoCloseWon: linkAutoClose,
          }),
        }
      );
      setNotice({
        error: null,
        ok: `Documento ObjType ${linkObjType} vinculado (estado actual: ${res.opportunity.status}).`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error vinculando documento.',
        ok: null,
      });
    }
  };

  const handleAddPartner = async () => {
    if (!currentOpp) return;
    setNotice({ error: null, ok: null });
    try {
      await mod04FetchJson(`/api/v1/crm/opportunities/${currentOpp.oppId}/partners`, {
        method: 'POST',
        body: JSON.stringify({ partnerName, relationshipId: partnerRelId }),
      });
      setPartnerName('');
      setNotice({ error: null, ok: 'Socio colaborador agregado.' });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error agregando socio.',
        ok: null,
      });
    }
  };

  const handleAddCompetitor = async () => {
    if (!currentOpp) return;
    setNotice({ error: null, ok: null });
    try {
      await mod04FetchJson(`/api/v1/crm/opportunities/${currentOpp.oppId}/competitors`, {
        method: 'POST',
        body: JSON.stringify({ competitorId, threatLevel }),
      });
      setNotice({ error: null, ok: 'Competidor agregado a la oportunidad.' });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error agregando competidor.',
        ok: null,
      });
    }
  };

  const handleClose = async (status: 'WON' | 'LOST') => {
    if (!currentOpp) return;
    setNotice({ error: null, ok: null });
    try {
      await mod04FetchJson(`/api/v1/crm/opportunities/${currentOpp.oppId}/close`, {
        method: 'POST',
        body: JSON.stringify({
          status,
          reasonIds: closeReasonId ? [closeReasonId] : undefined,
          winnerCompetitorId:
            status === 'LOST' && closeWinnerCompId ? Number(closeWinnerCompId) : null,
        }),
      });
      setNotice({
        error: null,
        ok: `Oportunidad cerrada como ${status === 'WON' ? 'GANADA (100%)' : 'PERDIDA (0%)'}.`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cerrando oportunidad.',
        ok: null,
      });
    }
  };

  const handleReopen = async () => {
    if (!currentOpp) return;
    setNotice({ error: null, ok: null });
    try {
      await mod04FetchJson(`/api/v1/crm/opportunities/${currentOpp.oppId}/reopen`, {
        method: 'POST',
      });
      setNotice({ error: null, ok: 'Oportunidad reabierta a estado OPEN.' });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error reabriendo oportunidad.',
        ok: null,
      });
    }
  };

  const handleConvertLead = async () => {
    if (!currentOpp) return;
    setNotice({ error: null, ok: null });
    try {
      const res = await mod04FetchJson<{ previousType: string; currentType: string }>(
        `/api/v1/crm/opportunities/${currentOpp.oppId}/convert-lead`,
        {
          method: 'POST',
          body: JSON.stringify({ taxId: leadTaxId }),
        }
      );
      setNotice({
        error: null,
        ok: `Socio convertido de ${res.previousType} a ${res.currentType}.`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error convirtiendo Lead.',
        ok: null,
      });
    }
  };

  const handleCreateOppActivity = async () => {
    if (!currentOpp) return;
    setNotice({ error: null, ok: null });
    try {
      await mod04FetchJson('/api/v1/crm/activities', {
        method: 'POST',
        body: JSON.stringify({
          actionType: 'PHONE_CALL',
          bpId: currentOpp.bpId,
          linkedObjType: 97,
          linkedDocEntry: currentOpp.oppId,
          linkedOppStageLine: currentOpp.currentStageLineNum,
          startDatetime: actStart,
          endDatetime: actEnd,
          notes: actNotes,
        }),
      });
      setNotice({
        error: null,
        ok: `Actividad vinculada a Oportunidad #${currentOpp.oppNum}.`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error creando actividad vinculada.',
        ok: null,
      });
    }
  };

  const linkedActivities = useMemo(() => {
    if (!currentOpp) return [];
    return (payload?.activities ?? []).filter(
      (a) => a.linkedObjType === 97 && a.linkedDocEntry === currentOpp.oppId
    );
  }, [payload, currentOpp]);

  const tabItems: Array<{ id: OppTab; label: string }> = [
    { id: 'POTENTIAL', label: '1. Potencial' },
    { id: 'GENERAL', label: '2. General' },
    { id: 'STAGES', label: '3. Etapas' },
    { id: 'PARTNERS', label: '4. Socios' },
    { id: 'COMPETITORS', label: '5. Competidores' },
    { id: 'SUMMARY', label: '6. Resumen' },
    { id: 'ACTIVITIES', label: '7. Actividades' },
  ];

  return (
    <div className="space-y-4">
      <Mod04Notice error={notice.error} ok={notice.ok} />

      {/* Barra Form Mode + Navegación de Registros */}
      <section className="studio-card rounded-[13px] p-3.5 border border-[var(--studio-border)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={enterCreateMode}
            className={mode === 'CREATE' ? MOD04_BTN_PRIMARY : MOD04_BTN_SECONDARY}
          >
            <FilePlus2 className="w-3.5 h-3.5" /> Crear
          </button>
          <button
            type="button"
            onClick={() => setMode(mode === 'FIND' ? 'VIEW' : 'FIND')}
            className={mode === 'FIND' ? MOD04_BTN_PRIMARY : MOD04_BTN_SECONDARY}
          >
            <Search className="w-3.5 h-3.5" /> Buscar
          </button>
          <button
            type="button"
            onClick={() => setMode('VIEW')}
            className={mode === 'VIEW' ? MOD04_BTN_PRIMARY : MOD04_BTN_SECONDARY}
          >
            <Target className="w-3.5 h-3.5" /> Ver / Editar
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={opportunities.length === 0}
            onClick={() => {
              setMode('VIEW');
              setSelectedIndex(0);
            }}
            className={MOD04_BTN_SECONDARY}
            aria-label="Primero"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={selectedIndex <= 0}
            onClick={() => {
              setMode('VIEW');
              setSelectedIndex((i) => Math.max(0, i - 1));
            }}
            className={MOD04_BTN_SECONDARY}
            aria-label="Anterior"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-[12px] font-mono px-2 text-[var(--studio-muted)]">
            {opportunities.length === 0
              ? '0 / 0'
              : `${selectedIndex + 1} / ${opportunities.length}`}
          </span>
          <button
            type="button"
            disabled={selectedIndex >= opportunities.length - 1}
            onClick={() => {
              setMode('VIEW');
              setSelectedIndex((i) => Math.min(opportunities.length - 1, i + 1));
            }}
            className={MOD04_BTN_SECONDARY}
            aria-label="Siguiente"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={opportunities.length === 0}
            onClick={() => {
              setMode('VIEW');
              setSelectedIndex(Math.max(0, opportunities.length - 1));
            }}
            className={MOD04_BTN_SECONDARY}
            aria-label="Último"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {mode === 'FIND' && (
        <section className="studio-card rounded-[13px] p-3.5 border border-[var(--studio-border)] space-y-2">
          <input
            value={searchText}
            onChange={(e) => {
              setSearchText(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Filtrar oportunidades por número, nombre o socio..."
            className={MOD04_INPUT}
          />
        </section>
      )}

      {/* Cabecera de 2 Columnas */}
      <form
        onSubmit={(e) => {
          mod04StopSubmit(e);
          void handleSaveHeader();
        }}
        className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              {mode === 'CREATE'
                ? 'Nueva Oportunidad (ObjType 97)'
                : currentOpp
                  ? `Oportunidad #${currentOpp.oppNum} — ${currentOpp.name}`
                  : 'Oportunidad (Ventas y Compras)'}
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              {currentOpp && mode !== 'CREATE'
                ? `Estado: ${currentOpp.status} · Cierre: ${Number(currentOpp.closingPct).toFixed(0)}% · Versión #${currentOpp.version}`
                : 'Completa cabecera, potencial en múltiples monedas y las 7 pestañas de gestión.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {currentOpp?.bpType === 'LEAD' && mode !== 'CREATE' && (
              <div className="flex items-center gap-1.5">
                <input
                  value={leadTaxId}
                  onChange={(e) => setLeadTaxId(e.target.value)}
                  placeholder="RUC/CI"
                  className={`${MOD04_INPUT} max-w-[130px] font-mono`}
                />
                <button type="button" onClick={handleConvertLead} className={MOD04_BTN_SECONDARY}>
                  <UserCheck className="w-3.5 h-3.5" /> Convertir Lead a Cliente
                </button>
              </div>
            )}
            <button type="submit" className={MOD04_BTN_PRIMARY}>
              <Save className="w-3.5 h-3.5" />{' '}
              {mode === 'CREATE' ? 'Crear Oportunidad' : 'Guardar Cambios'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Tipo Oportunidad
                </label>
                <select
                  value={oppType}
                  disabled={mode !== 'CREATE'}
                  onChange={(e) => setOppType(e.target.value as 'SALES' | 'PURCHASING')}
                  className={MOD04_INPUT}
                >
                  <option value="SALES">Ventas (SALES)</option>
                  <option value="PURCHASING">Compras (PURCHASING)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Moneda Documento
                </label>
                <select
                  value={currencyCode}
                  disabled={mode !== 'CREATE'}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className={MOD04_INPUT}
                >
                  <option value="PYG">PYG (Guaraníes)</option>
                  <option value="USD">USD (Dólares)</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                Nombre de la Oportunidad
              </label>
              <input value={name} onChange={(e) => setName(e.target.value)} className={MOD04_INPUT} />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                Socio de Negocio ({oppType === 'SALES' ? 'Cliente / Lead' : 'Proveedor'})
              </label>
              <select
                value={bpId}
                onChange={(e) => setBpId(Number(e.target.value))}
                className={MOD04_INPUT}
              >
                {eligibleBps.map((b) => (
                  <option key={b.bpId} value={b.bpId}>
                    {b.bpCode} — {b.bpName} ({b.bpType})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Fecha Inicio
                </label>
                <input
                  type="date"
                  value={startDate}
                  disabled={mode !== 'CREATE'}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={MOD04_INPUT}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Días Cierre Previsto
                </label>
                <input
                  type="number"
                  min={0}
                  value={predictedClosingDays}
                  onChange={(e) => {
                    const days = Number(e.target.value) || 0;
                    setPredictedClosingDays(days);
                    const ms = Date.parse(`${startDate}T00:00:00Z`);
                    if (Number.isFinite(ms)) {
                      setPredictedClosingDate(new Date(ms + days * 86400000).toISOString().slice(0, 10));
                    }
                  }}
                  className={`${MOD04_INPUT} font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Fecha Cierre Prevista
                </label>
                <input
                  type="date"
                  value={predictedClosingDate}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setPredictedClosingDate(nextDate);
                    const sMs = Date.parse(`${startDate}T00:00:00Z`);
                    const eMs = Date.parse(`${nextDate}T00:00:00Z`);
                    if (Number.isFinite(sMs) && Number.isFinite(eMs)) {
                      setPredictedClosingDays(Math.max(0, Math.round((eMs - sMs) / 86400000)));
                    }
                  }}
                  className={MOD04_INPUT}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Importe Potencial ({currencyCode})
                </label>
                <input
                  value={potentialAmtDoc}
                  onChange={(e) => setPotentialAmtDoc(e.target.value)}
                  className={`${MOD04_INPUT} font-mono`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Ponderado Actual (Gs. / USD)
                </label>
                <div className="px-3 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] font-mono font-bold text-[#556D10] dark:text-[#D9F99D] tabular-nums">
                  {currentOpp && mode !== 'CREATE'
                    ? `Gs. ${Number(currentOpp.weightedAmtLc).toLocaleString('es-PY')} · USD ${Number(currentOpp.weightedAmtSc).toFixed(2)}`
                    : 'Calculado al guardar'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* Cuerpo de 7 Pestañas */}
      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap gap-1.5 border-b border-[var(--studio-border)] pb-3">
          {tabItems.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold border cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#556D10] text-white border-[#556D10]'
                  : 'bg-[var(--studio-surface)] text-[var(--studio-ink)] border-[var(--studio-border)] hover:border-[#556D10]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {activeTab === 'POTENTIAL' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                Ganancia Bruta Esperada (%)
              </label>
              <input
                value={grossProfitPct}
                onChange={(e) => setGrossProfitPct(e.target.value)}
                className={`${MOD04_INPUT} font-mono`}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                Nivel de Interés
              </label>
              <select
                value={interestLevelId}
                onChange={(e) => setInterestLevelId(Number(e.target.value))}
                className={MOD04_INPUT}
              >
                <option value={0}>(Sin especificar)</option>
                {(payload?.catalogs.interestLevels ?? []).map((il) => (
                  <option key={il.interestLevelId} value={il.interestLevelId}>
                    {il.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                Ámbitos de Interés
              </label>
              <div className="flex flex-wrap gap-2 pt-1">
                {(payload?.catalogs.interestRanges ?? []).map((ir) => {
                  const checked = interestRangeIds.includes(ir.interestRangeId);
                  return (
                    <label
                      key={ir.interestRangeId}
                      className="inline-flex items-center gap-1.5 text-[12px] px-2.5 py-1 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setInterestRangeIds((prev) =>
                            e.target.checked
                              ? [...prev, ir.interestRangeId]
                              : prev.filter((x) => x !== ir.interestRangeId)
                          );
                        }}
                      />
                      {ir.name}
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'GENERAL' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                Fuente de Información
              </label>
              <select
                value={infoSourceId}
                onChange={(e) => setInfoSourceId(Number(e.target.value))}
                className={MOD04_INPUT}
              >
                <option value={0}>(Sin fuente)</option>
                {(payload?.catalogs.infoSources ?? []).map((s) => (
                  <option key={s.sourceId} value={s.sourceId}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                Campaña CRM Atribuida
              </label>
              <select
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
                className={MOD04_INPUT}
              >
                <option value="">(Sin campaña)</option>
                {(payload?.campaigns ?? []).map((c) => (
                  <option key={c.campaignId} value={c.campaignId}>
                    #{c.campaignNum} — {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                Socio de Canal / Distribuidor
              </label>
              <select
                value={channelBpId}
                onChange={(e) => setChannelBpId(e.target.value)}
                className={MOD04_INPUT}
              >
                <option value="">(Venta directa)</option>
                {(payload?.businessPartners ?? []).map((b) => (
                  <option key={b.bpId} value={b.bpId}>
                    {b.bpCode} — {b.bpName}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                Código de Proyecto
              </label>
              <input
                value={projectCode}
                onChange={(e) => setProjectCode(e.target.value)}
                placeholder="PRJ-2026-01"
                className={MOD04_INPUT}
              />
            </div>
            <div className="md:col-span-2 space-y-1">
              <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                Comentarios Generales
              </label>
              <textarea
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className={MOD04_INPUT}
              />
            </div>
          </div>
        )}

        {activeTab === 'STAGES' && currentOpp && (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                    <th className="py-1.5 px-2">Línea</th>
                    <th className="py-1.5 px-2">Etapa</th>
                    <th className="py-1.5 px-2">% Cierre</th>
                    <th className="py-1.5 px-2">Ponderado (Gs.)</th>
                    <th className="py-1.5 px-2">Documento</th>
                    <th className="py-1.5 px-2">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {currentOpp.stages.map((s) => (
                    <tr key={s.lineNum} className="border-b border-[var(--studio-border)]/45">
                      <td className="py-1.5 px-2 font-mono">{s.lineNum + 1}</td>
                      <td className="py-1.5 px-2 font-semibold">{s.stageName}</td>
                      <td className="py-1.5 px-2 font-mono">
                        {Number(s.stageClosingPct).toFixed(0)}%
                      </td>
                      <td className="py-1.5 px-2 font-mono tabular-nums">
                        {Number(s.weightedAmtLc).toLocaleString('es-PY')}
                      </td>
                      <td className="py-1.5 px-2 font-mono">
                        {s.linkedObjType ? `Obj ${s.linkedObjType} #${s.linkedDocEntry}` : '-'}
                      </td>
                      <td className="py-1.5 px-2 font-mono font-bold">{s.stageStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {currentOpp.status === 'OPEN' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--studio-border)]">
                <div className="space-y-2">
                  <h3 className="text-[13px] font-bold text-[var(--studio-ink)]">
                    Avanzar a Siguiente Etapa (If-Match v{currentOpp.version})
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={nextStageDefId}
                      onChange={(e) => setNextStageDefId(Number(e.target.value))}
                      className={MOD04_INPUT}
                    >
                      <option value={0}>(Elegir etapa de avance)</option>
                      {compatibleStages.map((s) => (
                        <option key={s.stageDefId} value={s.stageDefId}>
                          {s.name} ({Number(s.defaultClosingPct).toFixed(0)}%)
                        </option>
                      ))}
                    </select>
                    <input
                      value={stageRemarks}
                      onChange={(e) => setStageRemarks(e.target.value)}
                      placeholder="Nota de etapa"
                      className={MOD04_INPUT}
                    />
                    <button type="button" onClick={handleAdvanceStage} className={MOD04_BTN_PRIMARY}>
                      <Target className="w-3.5 h-3.5" /> Avanzar Etapa
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-[13px] font-bold text-[var(--studio-ink)]">
                    Vincular Documento Comercial a Etapa Actual
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={linkObjType}
                      onChange={(e) => setLinkObjType(Number(e.target.value))}
                      className={MOD04_INPUT}
                    >
                      {currentOpp.oppType === 'SALES' ? (
                        <>
                          <option value={23}>Oferta de Venta (23)</option>
                          <option value={17}>Pedido de Venta (17)</option>
                          <option value={15}>Entrega (15)</option>
                          <option value={13}>Factura Clientes (13)</option>
                        </>
                      ) : (
                        <>
                          <option value={540000006}>Oferta Compra (540000006)</option>
                          <option value={22}>Pedido de Compra (22)</option>
                          <option value={20}>Entrada Mercancías (20)</option>
                          <option value={18}>Factura Proveedor (18)</option>
                        </>
                      )}
                    </select>
                    <input
                      value={linkDocEntry}
                      onChange={(e) => setLinkDocEntry(e.target.value)}
                      placeholder="DocEntry"
                      className={`${MOD04_INPUT} font-mono`}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--studio-muted)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={linkAutoClose}
                        onChange={(e) => setLinkAutoClose(e.target.checked)}
                      />
                      Auto-cerrar como WON si es Pedido o Factura
                    </label>
                    <button type="button" onClick={handleLinkDoc} className={MOD04_BTN_SECONDARY}>
                      <Link2 className="w-3.5 h-3.5" /> Vincular
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'PARTNERS' && currentOpp && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 items-end">
              <div className="flex-1 min-w-[200px] space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Nombre Socio / Integrador
                </label>
                <input
                  value={partnerName}
                  onChange={(e) => setPartnerName(e.target.value)}
                  placeholder="Consultora Implementadora S.A."
                  className={MOD04_INPUT}
                />
              </div>
              <div className="w-[220px] space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Relación
                </label>
                <select
                  value={partnerRelId}
                  onChange={(e) => setPartnerRelId(Number(e.target.value))}
                  className={MOD04_INPUT}
                >
                  {(payload?.catalogs.relationships ?? []).map((r) => (
                    <option key={r.relationshipId} value={r.relationshipId}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <button type="button" onClick={handleAddPartner} className={MOD04_BTN_PRIMARY}>
                <Plus className="w-3.5 h-3.5" /> Agregar Socio
              </button>
            </div>
            <div className="space-y-1.5">
              {currentOpp.partners.map((p) => (
                <div
                  key={p.lineNum}
                  className="p-2.5 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12.5px] flex justify-between"
                >
                  <span className="font-semibold">{p.partnerName}</span>
                  <span className="font-mono text-[var(--studio-muted)]">{p.relationshipName}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'COMPETITORS' && currentOpp && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 items-end">
              <div className="flex-1 min-w-[200px] space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Competidor
                </label>
                <select
                  value={competitorId}
                  onChange={(e) => setCompetitorId(Number(e.target.value))}
                  className={MOD04_INPUT}
                >
                  {(payload?.catalogs.competitors ?? []).map((c) => (
                    <option key={c.competitorId} value={c.competitorId}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-[180px] space-y-1">
                <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                  Nivel de Amenaza
                </label>
                <select
                  value={threatLevel}
                  onChange={(e) => setThreatLevel(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH')}
                  className={MOD04_INPUT}
                >
                  <option value="LOW">Bajo (LOW)</option>
                  <option value="MEDIUM">Medio (MEDIUM)</option>
                  <option value="HIGH">Alto (HIGH)</option>
                </select>
              </div>
              <button type="button" onClick={handleAddCompetitor} className={MOD04_BTN_PRIMARY}>
                <Plus className="w-3.5 h-3.5" /> Agregar Competidor
              </button>
            </div>
            <div className="space-y-1.5">
              {currentOpp.competitors.map((c) => (
                <div
                  key={c.lineNum}
                  className="p-2.5 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12.5px] flex justify-between"
                >
                  <span className="font-semibold">
                    {c.competitorName} {c.isWinner ? '(Ganador)' : ''}
                  </span>
                  <span className="font-mono text-[var(--studio-muted)]">{c.threatLevel}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'SUMMARY' && currentOpp && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[13px]">
              <div className="p-3 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)]">
                <p className="text-[11px] text-[var(--studio-muted)]">Estado</p>
                <p className="font-mono font-bold text-[15px]">{currentOpp.status}</p>
              </div>
              <div className="p-3 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)]">
                <p className="text-[11px] text-[var(--studio-muted)]">Cierre Real</p>
                <p className="font-mono font-bold text-[15px]">
                  {currentOpp.actualClosingDate ?? 'Pendiente'}
                </p>
              </div>
              <div className="p-3 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)]">
                <p className="text-[11px] text-[var(--studio-muted)]">Motivo / Cierre</p>
                <p className="font-semibold text-[13px]">
                  {currentOpp.reasons.map((r) => r.reasonName).join(', ') || 'Sin motivos'}
                </p>
              </div>
            </div>

            {currentOpp.status === 'OPEN' ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 items-end pt-2 border-t border-[var(--studio-border)]">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                    Motivo de Cierre
                  </label>
                  <select
                    value={closeReasonId}
                    onChange={(e) => setCloseReasonId(Number(e.target.value))}
                    className={MOD04_INPUT}
                  >
                    {(payload?.catalogs.reasons ?? []).map((r) => (
                      <option key={r.reasonId} value={r.reasonId}>
                        {r.name} ({r.applicableStatus})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
                    Competidor Ganador (si Perdida)
                  </label>
                  <select
                    value={closeWinnerCompId}
                    onChange={(e) => setCloseWinnerCompId(e.target.value)}
                    className={MOD04_INPUT}
                  >
                    <option value="">(Ninguno)</option>
                    {(payload?.catalogs.competitors ?? []).map((c) => (
                      <option key={c.competitorId} value={c.competitorId}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleClose('WON')}
                    className={MOD04_BTN_PRIMARY}
                  >
                    Cerrar como Ganada
                  </button>
                  <button
                    type="button"
                    onClick={() => handleClose('LOST')}
                    className={MOD04_BTN_SECONDARY}
                  >
                    Cerrar como Perdida
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <button type="button" onClick={handleReopen} className={MOD04_BTN_SECONDARY}>
                  <RotateCcw className="w-3.5 h-3.5" /> Reabrir Oportunidad
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'ACTIVITIES' && currentOpp && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
              <input
                value={actNotes}
                onChange={(e) => setActNotes(e.target.value)}
                placeholder="Detalle actividad"
                className={MOD04_INPUT}
              />
              <input
                value={actStart}
                onChange={(e) => setActStart(e.target.value)}
                className={`${MOD04_INPUT} font-mono`}
              />
              <input
                value={actEnd}
                onChange={(e) => setActEnd(e.target.value)}
                className={`${MOD04_INPUT} font-mono`}
              />
              <button type="button" onClick={handleCreateOppActivity} className={MOD04_BTN_PRIMARY}>
                <Plus className="w-3.5 h-3.5" /> Registrar Actividad
              </button>
            </div>
            <div className="space-y-1.5">
              {linkedActivities.length === 0 ? (
                <p className="text-[12.5px] text-[var(--studio-muted)]">
                  Sin actividades vinculadas a esta oportunidad aún.
                </p>
              ) : (
                linkedActivities.map((a) => (
                  <div
                    key={a.activityId}
                    className="p-2.5 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] flex justify-between"
                  >
                    <span className="font-semibold">{a.notes}</span>
                    <span className="font-mono text-[var(--studio-muted)]">
                      {a.startDatetime.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
