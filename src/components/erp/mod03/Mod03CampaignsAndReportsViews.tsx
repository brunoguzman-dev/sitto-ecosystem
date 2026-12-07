'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Check,
  Megaphone,
  Play,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  CrmCampaignDto,
  CrmCampaignRoiResultDto,
  CrmTargetGroupDto,
} from '@/modules/crm/mod03-shared';
import {
  MOD03_BTN_PRIMARY,
  MOD03_BTN_SECONDARY,
  MOD03_INPUT,
  Mod03Notice,
  mod03FetchJson,
  mod03StopSubmit,
} from './mod03-client';

export function Mod03TargetGroupsScreen() {
  const [groups, setGroups] = useState<CrmTargetGroupDto[]>([]);
  const [code, setCode] = useState('TG-CLIENTES-PY');
  const [name, setName] = useState('Segmento Clientes Activos Paraguay');
  const [groupType, setGroupType] = useState<'CUSTOMER' | 'LEAD' | 'VENDOR' | 'MIXED'>('MIXED');
  const [isDynamic, setIsDynamic] = useState(true);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const load = useCallback(async () => {
    try {
      const res = await mod03FetchJson<{ targetGroups: CrmTargetGroupDto[] }>(
        '/api/v1/crm/target-groups'
      );
      setGroups(res.targetGroups);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cargando grupos objetivo.',
        ok: null,
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod03FetchJson<{ targetGroup: CrmTargetGroupDto }>(
        '/api/v1/crm/target-groups',
        {
          method: 'POST',
          body: JSON.stringify({
            code,
            name,
            groupType,
            isDynamic,
            filterCriteria: isDynamic && groupType !== 'MIXED' ? { bpType: groupType } : {},
          }),
        }
      );
      setNotice({
        error: null,
        ok: `Grupo Objetivo ${res.targetGroup.code} creado (${res.targetGroup.membersCount} socios, ${res.targetGroup.optedOutCount} opt-out).`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error creando grupo objetivo.',
        ok: null,
      });
    }
  };

  const handleEvaluate = async (tgId: number) => {
    setNotice({ error: null, ok: null });
    try {
      const res = await mod03FetchJson<{ targetGroup: CrmTargetGroupDto }>(
        `/api/v1/crm/target-groups/${tgId}/evaluate`,
        { method: 'POST' }
      );
      setNotice({
        error: null,
        ok: `Grupo ${res.targetGroup.code} recalculado: ${res.targetGroup.membersCount} miembros válidos/deduplicados.`,
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error recalculando grupo.',
        ok: null,
      });
    }
  };

  return (
    <div className="space-y-5">
      <Mod03Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Grupos Objetivo y Segmentación de Audiencias
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Construí listas estáticas o dinámicas con deduplicación automática y control de consentimiento de marketing.
            </p>
          </div>
          <Users className="w-4 h-4 text-[#556D10]" />
        </div>

        <form
          onSubmit={(e) => {
            mod03StopSubmit(e);
            void handleCreate();
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
        >
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Código</label>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${MOD03_INPUT} font-mono`}
            />
          </div>
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Nombre</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className={MOD03_INPUT} />
          </div>
          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Tipo Socio
            </label>
            <select
              value={groupType}
              onChange={(e) =>
                setGroupType(e.target.value as 'CUSTOMER' | 'LEAD' | 'VENDOR' | 'MIXED')
              }
              className={MOD03_INPUT}
            >
              <option value="MIXED">Mixto (Todos)</option>
              <option value="CUSTOMER">Clientes</option>
              <option value="LEAD">Leads</option>
              <option value="VENDOR">Proveedores</option>
            </select>
          </div>
          <div className="md:col-span-2 flex items-center h-10 text-[12px] text-[var(--studio-muted)]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={isDynamic}
                onChange={(e) => setIsDynamic(e.target.checked)}
              />
              Segmentación dinámica
            </label>
          </div>
          <div className="md:col-span-2">
            <button type="submit" className={`${MOD03_BTN_PRIMARY} w-full justify-center`}>
              <Plus className="w-3.5 h-3.5" /> Crear grupo
            </button>
          </div>
        </form>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {groups.map((g) => (
          <div
            key={g.targetGroupId}
            className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)] space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[14px] font-bold text-[var(--studio-ink)]">{g.name}</p>
                <p className="text-[11px] font-mono text-[var(--studio-muted)]">
                  {g.code} · {g.groupType} · {g.isDynamic ? 'Dinámico' : 'Estático'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleEvaluate(g.targetGroupId)}
                className={MOD03_BTN_SECONDARY}
              >
                <RefreshCw className="w-3.5 h-3.5" /> Evaluar
              </button>
            </div>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Miembros: <strong className="text-[var(--studio-ink)]">{g.membersCount}</strong> ·
              Opt-out excluidos: <strong className="text-[var(--studio-ink)]">{g.optedOutCount}</strong>
            </p>
          </div>
        ))}
      </section>
    </div>
  );
}

export function Mod03CampaignWizardScreen() {
  const [targetGroups, setTargetGroups] = useState<CrmTargetGroupDto[]>([]);
  const [name, setName] = useState('Campaña Industrial Q4 Paraguay');
  const [campaignType, setCampaignType] = useState<'EMAIL' | 'PHONE_CALL' | 'SMS'>('EMAIL');
  const [targetGroupId, setTargetGroupId] = useState<number>(0);
  const [actualCostLc, setActualCostLc] = useState('2500000');
  const [templateSubject, setTemplateSubject] = useState('Condiciones Especiales Grupo Industrial');
  const [generateActivities, setGenerateActivities] = useState(true);
  const [execSummary, setExecSummary] = useState<{
    campaignId: number;
    sentCount: number;
    optedOutCount: number;
  } | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  useEffect(() => {
    mod03FetchJson<{ targetGroups: CrmTargetGroupDto[] }>('/api/v1/crm/target-groups')
      .then((res) => {
        setTargetGroups(res.targetGroups);
        if (res.targetGroups[0]) setTargetGroupId(res.targetGroups[0].targetGroupId);
      })
      .catch(() => undefined);
  }, []);

  const handleLaunch = async () => {
    setNotice({ error: null, ok: null });
    try {
      const created = await mod03FetchJson<{ campaign: CrmCampaignDto }>('/api/v1/crm/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name,
          campaignType,
          targetGroupId: targetGroupId || null,
          budgetLc: actualCostLc,
          actualCostLc,
          templateSubject,
        }),
      });
      const executed = await mod03FetchJson<{
        campaign: CrmCampaignDto;
        sentCount: number;
        optedOutCount: number;
      }>(`/api/v1/crm/campaigns/${created.campaign.campaignId}/execute`, {
        method: 'POST',
        body: JSON.stringify({ refreshTargetGroup: true, generateActivities }),
      });
      setExecSummary({
        campaignId: executed.campaign.campaignId,
        sentCount: executed.sentCount,
        optedOutCount: executed.optedOutCount,
      });
      setNotice({
        error: null,
        ok: `Campaña #${executed.campaign.campaignNum} ejecutada: ${executed.sentCount} envíos y ${executed.optedOutCount} opt-out omitidos.`,
      });
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error ejecutando asistente de campaña.',
        ok: null,
      });
    }
  };

  return (
    <div className="space-y-5">
      <Mod03Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-5 border border-[var(--studio-border)] space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Asistente de Generación y Lanzamiento de Campañas
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Paso 1: definí canal y presupuesto · Paso 2: seleccioná Grupo Objetivo · Paso 3: ejecutá envíos con exclusión automática GDPR/opt-out.
            </p>
          </div>
          <Sparkles className="w-4 h-4 text-[#556D10]" />
        </div>

        <form
          onSubmit={(e) => {
            mod03StopSubmit(e);
            void handleLaunch();
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-3"
        >
          <div className="md:col-span-5 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Nombre de la campaña
            </label>
            <input value={name} onChange={(e) => setName(e.target.value)} className={MOD03_INPUT} />
          </div>
          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">Canal</label>
            <select
              value={campaignType}
              onChange={(e) =>
                setCampaignType(e.target.value as 'EMAIL' | 'PHONE_CALL' | 'SMS')
              }
              className={MOD03_INPUT}
            >
              <option value="EMAIL">Email transaccional</option>
              <option value="PHONE_CALL">Llamada saliente (Actividades)</option>
              <option value="SMS">SMS</option>
            </select>
          </div>
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Costo real campaña (Gs.)
            </label>
            <input
              value={actualCostLc}
              onChange={(e) => setActualCostLc(e.target.value)}
              className={`${MOD03_INPUT} font-mono`}
            />
          </div>

          <div className="md:col-span-6 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Grupo Objetivo
            </label>
            <select
              value={targetGroupId}
              onChange={(e) => setTargetGroupId(Number(e.target.value))}
              className={MOD03_INPUT}
            >
              <option value={0}>(Sin grupo asignado)</option>
              {targetGroups.map((tg) => (
                <option key={tg.targetGroupId} value={tg.targetGroupId}>
                  {tg.code} — {tg.name} ({tg.membersCount} miembros)
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-6 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Asunto del mensaje
            </label>
            <input
              value={templateSubject}
              onChange={(e) => setTemplateSubject(e.target.value)}
              className={MOD03_INPUT}
            />
          </div>

          <div className="md:col-span-8 flex items-center text-[12.5px] text-[var(--studio-muted)]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={generateActivities}
                onChange={(e) => setGenerateActivities(e.target.checked)}
              />
              Generar automáticamente Actividades de seguimiento para destinatarios elegibles
            </label>
          </div>
          <div className="md:col-span-4 flex justify-end">
            <button type="submit" className={MOD03_BTN_PRIMARY}>
              <Send className="w-3.5 h-3.5" /> Ejecutar Asistente de Campaña
            </button>
          </div>
        </form>

        {execSummary && (
          <div className="p-3 rounded-[10px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12.5px]">
            Campaña ID <strong>#{execSummary.campaignId}</strong> despachada: {execSummary.sentCount}{' '}
            destinatarios encolados, {execSummary.optedOutCount} opt-out excluidos legalmente.
          </div>
        )}
      </section>
    </div>
  );
}

export function Mod03CampaignsScreen() {
  const [campaigns, setCampaigns] = useState<CrmCampaignDto[]>([]);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const load = useCallback(async () => {
    try {
      const res = await mod03FetchJson<{ campaigns: CrmCampaignDto[] }>('/api/v1/crm/campaigns');
      setCampaigns(res.campaigns);
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error cargando campañas.',
        ok: null,
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleMarkResponse = async (campaignId: number, bpId: number) => {
    setNotice({ error: null, ok: null });
    try {
      await mod03FetchJson(`/api/v1/crm/campaigns/${campaignId}/responses`, {
        method: 'POST',
        body: JSON.stringify({
          bpId,
          responseType: 'REQUESTED_QUOTE',
          createOpportunity: {
            name: `Oportunidad originada en Campaña #${campaignId}`,
            potentialAmtDoc: '15000000',
            wonImmediately: false,
          },
        }),
      });
      setNotice({
        error: null,
        ok: 'Respuesta registrada y Oportunidad comercial creada automáticamente.',
      });
      await load();
    } catch (e) {
      setNotice({
        error: e instanceof Error ? e.message : 'Error registrando respuesta.',
        ok: null,
      });
    }
  };

  return (
    <div className="space-y-5">
      <Mod03Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Campañas de Marketing y Respuestas de Destinatarios
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Monitoreá entregas, opt-outs legales y convertí respuestas interesadas directamente en Oportunidades.
            </p>
          </div>
          <Megaphone className="w-4 h-4 text-[#556D10]" />
        </div>

        {campaigns.length === 0 ? (
          <p className="text-[13px] text-[var(--studio-muted)]">
            No hay campañas registradas. Creá y lanzá la primera desde el Asistente de Campañas.
          </p>
        ) : (
          <div className="space-y-3">
            {campaigns.map((c) => (
              <div
                key={c.campaignId}
                className="rounded-[11px] p-4 border border-[var(--studio-border)] bg-[var(--studio-surface)] space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[14px] font-bold text-[var(--studio-ink)]">
                      #{c.campaignNum} — {c.name}
                    </p>
                    <p className="text-[11.5px] font-mono text-[var(--studio-muted)]">
                      {c.campaignType} · {c.status} · Costo real: Gs.{' '}
                      {Number(c.actualCostLc).toLocaleString('es-PY')} · Destinatarios: {c.bps.length}
                    </p>
                  </div>
                </div>

                {c.bps.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[12px]">
                      <thead>
                        <tr className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                          <th className="py-1.5 px-2">Socio</th>
                          <th className="py-1.5 px-2">Entrega</th>
                          <th className="py-1.5 px-2">Respondió</th>
                          <th className="py-1.5 px-2">Acción</th>
                        </tr>
                      </thead>
                      <tbody>
                        {c.bps.slice(0, 6).map((b) => (
                          <tr key={b.lineNum} className="border-b border-[var(--studio-border)]/45">
                            <td className="py-1.5 px-2">{b.bpName ?? b.bpId}</td>
                            <td className="py-1.5 px-2 font-mono">{b.deliveryStatus}</td>
                            <td className="py-1.5 px-2">
                              {b.hasResponded ? `Sí (${b.responseType})` : 'Pendiente'}
                            </td>
                            <td className="py-1.5 px-2">
                              {!b.hasResponded && b.deliveryStatus !== 'OPTED_OUT' && (
                                <button
                                  type="button"
                                  onClick={() => handleMarkResponse(c.campaignId, b.bpId)}
                                  className={MOD03_BTN_SECONDARY}
                                >
                                  <Check className="w-3 h-3" /> Registrar interés
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function Mod03CrmReportsScreen() {
  const [reportType, setReportType] = useState<
    'campaign-roi' | 'forecast' | 'activities-summary' | 'my-open-activities'
  >('campaign-roi');
  const [rateMode, setRateMode] = useState<'HISTORICAL' | 'CURRENT'>('HISTORICAL');
  const [reportData, setReportData] = useState<Record<string, unknown> | null>(null);
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({
    error: null,
    ok: null,
  });

  const runReport = useCallback(
    async (typeOverride = reportType, rMode = rateMode) => {
      setNotice({ error: null, ok: null });
      try {
        const res = await mod03FetchJson<Record<string, unknown>>(
          `/api/v1/crm/reports/${typeOverride}`,
          {
            method: 'POST',
            body: JSON.stringify({ rateMode: rMode }),
          }
        );
        setReportData(res);
      } catch (e) {
        setNotice({
          error: e instanceof Error ? e.message : 'Error generando informe CRM.',
          ok: null,
        });
      }
    },
    [rateMode, reportType]
  );

  useEffect(() => {
    void runReport('campaign-roi', 'HISTORICAL');
  }, [runReport]);

  const roiList = (reportData?.campaigns ?? []) as CrmCampaignRoiResultDto[];

  return (
    <div className="space-y-5">
      <Mod03Notice error={notice.error} ok={notice.ok} />

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Informes Analíticos CRM, Resumen de Actividades y ROI
            </h2>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Cálculo exacto de ROI deduplicado, tasa de respuesta, previsión multimoneda e inventario de actividades pendientes.
            </p>
          </div>
          <BarChart3 className="w-4 h-4 text-[#556D10]" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <div className="md:col-span-6 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Informe CRM
            </label>
            <select
              value={reportType}
              onChange={(e) => {
                const next = e.target.value as typeof reportType;
                setReportType(next);
                void runReport(next, rateMode);
              }}
              className={MOD03_INPUT}
            >
              <option value="campaign-roi">Lista de Campañas y Retorno de Inversión (ROI)</option>
              <option value="forecast">Previsión de Oportunidades y Embudo</option>
              <option value="activities-summary">Resumen General de Actividades</option>
              <option value="my-open-activities">Mis Actividades Abiertas</option>
            </select>
          </div>
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-semibold text-[var(--studio-muted)]">
              Tipo de cambio (Previsión)
            </label>
            <select
              value={rateMode}
              onChange={(e) => {
                const m = e.target.value as 'HISTORICAL' | 'CURRENT';
                setRateMode(m);
                void runReport(reportType, m);
              }}
              className={MOD03_INPUT}
            >
              <option value="HISTORICAL">Tasa Histórica de Oportunidad</option>
              <option value="CURRENT">Tasa Vigente de Hoy</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <button
              type="button"
              onClick={() => runReport()}
              className={`${MOD03_BTN_PRIMARY} w-full justify-center`}
            >
              <Play className="w-3.5 h-3.5" /> Ejecutar
            </button>
          </div>
        </div>
      </section>

      {reportType === 'campaign-roi' && (
        <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Rentabilidad y Tasa de Conversión por Campaña
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[11px] text-[var(--studio-muted)]">
                  <th className="py-2 px-2">Campaña</th>
                  <th className="py-2 px-2">Enviados</th>
                  <th className="py-2 px-2">Opt-Out</th>
                  <th className="py-2 px-2">Respuestas</th>
                  <th className="py-2 px-2">Tasa Resp. %</th>
                  <th className="py-2 px-2">Costo Real (Gs.)</th>
                  <th className="py-2 px-2">Ingreso Ganado (Gs.)</th>
                  <th className="py-2 px-2">ROI %</th>
                </tr>
              </thead>
              <tbody>
                {roiList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-5 text-center text-[var(--studio-muted)]">
                      Sin campañas evaluadas aún.
                    </td>
                  </tr>
                ) : (
                  roiList.map((r) => (
                    <tr key={r.campaignId} className="border-b border-[var(--studio-border)]/45">
                      <td className="py-2 px-2 font-semibold">{r.name}</td>
                      <td className="py-2 px-2 font-mono">{r.totalSent}</td>
                      <td className="py-2 px-2 font-mono">{r.totalOptedOut}</td>
                      <td className="py-2 px-2 font-mono">{r.totalResponses}</td>
                      <td className="py-2 px-2 font-mono font-bold">{r.responseRatePct}%</td>
                      <td className="py-2 px-2 font-mono tabular-nums">{r.actualCostLc}</td>
                      <td className="py-2 px-2 font-mono tabular-nums">{r.attributedWonRevenueLc}</td>
                      <td className="py-2 px-2 font-mono font-bold text-[#556D10] dark:text-[#D9F99D]">
                        {r.roiPct}%
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {reportType !== 'campaign-roi' && reportData && (
        <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">Resultado del Informe</h3>
          <pre className="p-3 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[11.5px] font-mono text-[var(--studio-ink)] overflow-x-auto max-h-[360px]">
            {JSON.stringify(reportData, null, 2)}
          </pre>
        </section>
      )}
    </div>
  );
}
