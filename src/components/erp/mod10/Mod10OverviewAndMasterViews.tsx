'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CalendarPlus,
  Cpu,
  Eye,
  Plus,
  Save,
  Wrench,
  X,
} from 'lucide-react';
import {
  MOD10_BTN_PRIMARY,
  MOD10_BTN_SECONDARY,
  MOD10_INPUT,
  Mod10Notice,
  fmtMod10Num,
  fmtMod10Pyg,
  mod10FetchJson,
  mod10StopSubmit,
  type Mod10OverviewData,
} from './mod10-client';

// ----------------------------------------------------------------------------
// 1. /erp/resources — Centro de Recursos, Grupos, 10 Costos y Feriados
// ----------------------------------------------------------------------------
export function Mod10OverviewHub() {
  const [data, setData] = useState<Mod10OverviewData | null>(null);
  const [holDate, setHolDate] = useState('2026-12-25');
  const [holDesc, setHolDesc] = useState('Navidad — Planta Cerrada');
  const [holMult, setHolMult] = useState('0');
  const [grpCode, setGrpCode] = useState('');
  const [grpName, setGrpName] = useState('');
  const [grpType, setGrpType] = useState<'MACHINE' | 'LABOR' | 'OTHER'>('MACHINE');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });
  const [selectedResourceId, setSelectedResourceId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod10FetchJson<Mod10OverviewData>('/api/v1/resources/overview');
      setData(res);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando centro de recursos.', ok: null });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const addHoliday = async (ev: React.FormEvent) => {
    mod10StopSubmit(ev);
    setNotice({ error: null, ok: null });
    try {
      await mod10FetchJson('/api/v1/resources/setup/holidays', {
        method: 'POST',
        body: JSON.stringify({
          warehouseCode: 'ALM-PLANTA-01',
          holidayDate: holDate,
          description: holDesc,
          capacityMultiplier: holMult,
        }),
      });
      setNotice({ error: null, ok: `Feriado/jornada especial '${holDesc}' registrado.` });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error guardando feriado.', ok: null });
    }
  };

  const addGroup = async (ev: React.FormEvent) => {
    mod10StopSubmit(ev);
    if (!grpCode.trim() || !grpName.trim()) return;
    setNotice({ error: null, ok: null });
    try {
      await mod10FetchJson('/api/v1/resources/setup/groups', {
        method: 'POST',
        body: JSON.stringify({
          code: grpCode,
          name: grpName,
          resourceType: grpType,
        }),
      });
      setNotice({ error: null, ok: `Grupo '${grpCode}' guardado.` });
      setGrpCode('');
      setGrpName('');
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error creando grupo.', ok: null });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Centro de Recursos Productivos y Definiciones de Planta
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Administra maquinaria, mano de obra y puestos de ensayo con sus 10 componentes de costo estándar, feriados y absorción WIP.
        </p>
      </div>

      <Mod10Notice error={notice.error} ok={notice.ok} />

      <section className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Recursos Activos</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {data?.kpis.activeResourcesCount ?? 0}
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Capacidad Interna / Disponible</p>
          <p className="text-[20px] font-bold text-[#556D10] dark:text-[#D9F99D] tabular-nums">
            {fmtMod10Num(data?.kpis.totalInternalCap)} / {fmtMod10Num(data?.kpis.totalAvailableCap)}
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Comprometida / Consumida</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            {fmtMod10Num(data?.kpis.totalCommittedCap)} / {fmtMod10Num(data?.kpis.totalConsumedCap)}
          </p>
        </div>
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-1">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Costo Absorbido a WIP</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] tabular-nums">
            Gs. {fmtMod10Pyg(data?.kpis.totalWipAbsorbedLc)}
          </p>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Definición de los 10 Componentes de Costo Estándar
          </h3>
          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                  <th className="py-1.5 pr-2">#</th>
                  <th className="py-1.5 pr-2">Concepto</th>
                  <th className="py-1.5 text-right">Cuenta Absorción G/L</th>
                </tr>
              </thead>
              <tbody>
                {(data?.costComponents ?? []).map((c) => (
                  <tr key={c.component_num} className="border-b border-[var(--studio-border)]/40">
                    <td className="py-1.5 pr-2 font-mono font-bold">{c.component_num}</td>
                    <td className="py-1.5 pr-2">{c.name}</td>
                    <td className="py-1.5 text-right font-mono">{c.default_gl_account_code ?? '5.1.03.001'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Calendario de Feriados y Jornadas Especiales de Planta
          </h3>
          <form onSubmit={(e) => void addHoliday(e)} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
            <input type="date" value={holDate} onChange={(e) => setHolDate(e.target.value)} className={MOD10_INPUT} required />
            <input value={holDesc} onChange={(e) => setHolDesc(e.target.value)} placeholder="Descripción" className={`${MOD10_INPUT} sm:col-span-2`} required />
            <div className="flex gap-1.5">
              <select value={holMult} onChange={(e) => setHolMult(e.target.value)} className={MOD10_INPUT}>
                <option value="0">0.0 (Cerrado)</option>
                <option value="0.5">0.5 (Media Jorn.)</option>
              </select>
              <button type="submit" className={MOD10_BTN_PRIMARY}>
                <CalendarPlus className="w-4 h-4" />
              </button>
            </div>
          </form>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {(data?.holidays ?? []).map((h) => (
              <div key={h.holiday_id} className="rounded-[8px] studio-elevated px-3 py-1.5 text-[12px] flex justify-between">
                <span className="font-semibold">{h.holiday_date} — {h.description}</span>
                <span className="font-mono text-[var(--studio-muted)]">Mult {h.capacity_multiplier}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">Grupos de Recursos</h3>
          <div className="flex gap-2">
            <Link href="/erp/resources/master" className={MOD10_BTN_SECONDARY}>
              <span>Gestionar Recursos</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
            </Link>
            <Link href="/erp/resources/capacities" className={MOD10_BTN_PRIMARY}>
              <span>Ir a Matriz de Capacidad</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        <form onSubmit={(e) => void addGroup(e)} className="grid grid-cols-1 md:grid-cols-4 gap-2.5 items-end">
          <input value={grpCode} onChange={(e) => setGrpCode(e.target.value)} placeholder="Código (ej. PRE-HID)" className={MOD10_INPUT} />
          <input value={grpName} onChange={(e) => setGrpName(e.target.value)} placeholder="Nombre de Grupo" className={MOD10_INPUT} />
          <select value={grpType} onChange={(e) => setGrpType(e.target.value as 'MACHINE' | 'LABOR' | 'OTHER')} className={MOD10_INPUT}>
            <option value="MACHINE">MACHINE (Maquinaria)</option>
            <option value="LABOR">LABOR (Mano de Obra)</option>
            <option value="OTHER">OTHER (Otros)</option>
          </select>
          <button type="submit" className={MOD10_BTN_SECONDARY}>
            <Plus className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
            <span>Agregar Grupo</span>
          </button>
        </form>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {(data?.groups ?? []).map((g) => (
            <div key={g.res_group_id} className="rounded-[9px] studio-elevated p-3 text-[12px] border border-[var(--studio-border)]">
              <p className="font-mono font-bold text-[var(--studio-ink)]">{g.code} ({g.resource_type})</p>
              <p className="text-[var(--studio-body)]">{g.name}</p>
              <p className="text-[11px] text-[var(--studio-muted)] mt-1">UoM: {g.default_uom_text} · Emisión: {g.default_issue_method}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

// ----------------------------------------------------------------------------
// 2. /erp/resources/master — Datos Maestros de Recursos (ObjType 290)
// ----------------------------------------------------------------------------
export function Mod10ResourceMasterView() {
  const [overview, setOverview] = useState<Mod10OverviewData | null>(null);
  const [tab, setTab] = useState<'GENERAL' | 'RULES' | 'LINKS'>('GENERAL');
  const [resourceCode, setResourceCode] = useState('MAQ-PRENSA-02');
  const [resourceName, setResourceName] = useState('Prensa Hidráulica Automática 80T');
  const [resourceType, setResourceType] = useState<'MACHINE' | 'LABOR' | 'OTHER'>('MACHINE');
  const [issueMethod, setIssueMethod] = useState<'BACKFLUSH' | 'MANUAL'>('BACKFLUSH');
  const [uomText, setUomText] = useState('HORA');
  const [allowOverloadMode, setAllowOverloadMode] = useState<'BLOCK' | 'WARN' | 'ALLOW'>('BLOCK');
  const [defaultAllocMethod, setDefaultAllocMethod] = useState<'ON_START_DATE' | 'ON_END_DATE' | 'START_DATE_FORWARD' | 'END_DATE_BACKWARD'>('START_DATE_FORWARD');
  const [c1, setC1] = useState('35000');
  const [c2, setC2] = useState('15000');
  const [c3, setC3] = useState('25000');
  const [c4, setC4] = useState('10000');
  const [factor1, setFactor1] = useState('2');
  const [factor2, setFactor2] = useState('8');
  const [factor3, setFactor3] = useState('1');
  const [factor4, setFactor4] = useState('0.90');
  const [singleRunCap, setSingleRunCap] = useState('7.20');
  const [assetIdText, setAssetIdText] = useState('');
  const [empIdText, setEmpIdText] = useState('');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });
  const [selectedResourceId, setSelectedResourceId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const ov = await mod10FetchJson<Mod10OverviewData>('/api/v1/resources/overview');
      setOverview(ov);
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando maestro de recursos.', ok: null });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (ev: React.FormEvent) => {
    mod10StopSubmit(ev);
    setNotice({ error: null, ok: null });
    try {
      const dailyRules = [1, 2, 3, 4, 5, 6, 7].map((wd) => ({
        weekdayNum: wd,
        isWorkingDay: wd <= 6,
        factor1: wd === 6 ? 1 : factor1,
        factor2: wd === 6 ? 6 : factor2,
        factor3: factor3,
        factor4: factor4,
        singleRunCap: wd === 6 ? '5.40' : singleRunCap,
      }));
      const faIds = assetIdText.trim()
        ? assetIdText.split(',').map((s) => Number(s.trim())).filter(Boolean)
        : [];
      const emps = empIdText.trim()
        ? empIdText.split(',').map((s) => ({ employeeId: Number(s.trim()) })).filter((x) => x.employeeId > 0)
        : [];

      const res = await mod10FetchJson<{ resourceCode: string; totalStdCostLc: string }>(
        '/api/v1/resources/master',
        {
          method: 'POST',
          body: JSON.stringify({
            resourceCode,
            resourceName,
            resourceType,
            uomText,
            issueMethod,
            allowOverloadMode,
            defaultAllocMethod,
            standardCostsLc: { '1': c1, '2': c2, '3': c3, '4': c4 },
            dailyCapacityRules: dailyRules,
            linkedFixedAssetIds: faIds,
            linkedEmployees: emps,
          }),
        }
      );
      setNotice({
        error: null,
        ok: `Recurso ${res.resourceCode} creado con Costo Estándar Total Gs. ${fmtMod10Pyg(res.totalStdCostLc)}/${uomText}.`,
      });
      await load();
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error creando recurso.', ok: null });
    }
  };

  const dailyPreview = (
    Number(factor1) * Number(factor2) * Number(factor3) * Number(factor4)
  ).toFixed(2);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-[18px] font-bold text-[var(--studio-ink)]">
          Maestro de Recursos Productivos (ObjType 290)
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Define tipo (Maquinaria, Mano de Obra, Otros), costos estándar desglosados en 10 componentes, reglas de 4 factores y segregación Activos/Empleados.
        </p>
      </div>

      <Mod10Notice error={notice.error} ok={notice.ok} />

      <form onSubmit={(e) => void submit(e)} className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-wrap gap-2 border-b border-[var(--studio-border)] pb-3">
          {([
            { id: 'GENERAL', label: '1. General y Costos Estándar (1..10)' },
            { id: 'RULES', label: '2. Regla Capacidad 4 Factores' },
            { id: 'LINKS', label: '3. Vínculo Activos Fijos / Empleados' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold border cursor-pointer ${
                tab === t.id
                  ? 'bg-[#556D10] text-white border-[#556D10]'
                  : 'studio-elevated border-[var(--studio-border)] text-[var(--studio-ink)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'GENERAL' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Código Recurso</span>
                <input value={resourceCode} onChange={(e) => setResourceCode(e.target.value)} className={MOD10_INPUT} required />
              </label>
              <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
                <span>Descripción / Nombre</span>
                <input value={resourceName} onChange={(e) => setResourceName(e.target.value)} className={MOD10_INPUT} required />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Tipo de Recurso</span>
                <select value={resourceType} onChange={(e) => setResourceType(e.target.value as 'MACHINE' | 'LABOR' | 'OTHER')} className={MOD10_INPUT}>
                  <option value="MACHINE">MACHINE (Maquinaria)</option>
                  <option value="LABOR">LABOR (Mano de Obra)</option>
                  <option value="OTHER">OTHER (Otros)</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Unidad de Medida</span>
                <input value={uomText} onChange={(e) => setUomText(e.target.value)} className={MOD10_INPUT} />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Método de Emisión</span>
                <select value={issueMethod} onChange={(e) => setIssueMethod(e.target.value as 'BACKFLUSH' | 'MANUAL')} className={MOD10_INPUT}>
                  <option value="BACKFLUSH">BACKFLUSH (Notificación Automática)</option>
                  <option value="MANUAL">MANUAL</option>
                </select>
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Política Sobrecarga</span>
                <select value={allowOverloadMode} onChange={(e) => setAllowOverloadMode(e.target.value as 'BLOCK' | 'WARN' | 'ALLOW')} className={MOD10_INPUT}>
                  <option value="BLOCK">BLOCK (Bloquear si falta capacidad)</option>
                  <option value="WARN">WARN (Advertir sobrecarga)</option>
                  <option value="ALLOW">ALLOW (Permitir libremente)</option>
                </select>
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Asignación por Defecto</span>
                <select value={defaultAllocMethod} onChange={(e) => setDefaultAllocMethod(e.target.value as typeof defaultAllocMethod)} className={MOD10_INPUT}>
                  <option value="START_DATE_FORWARD">Desde Fecha Inicio Adelante</option>
                  <option value="END_DATE_BACKWARD">Desde Fecha Fin Atrás</option>
                  <option value="ON_START_DATE">100% en Fecha Inicio</option>
                  <option value="ON_END_DATE">100% en Fecha Fin</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-1">
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Comp. 1: Mano Obra (PYG)</span>
                <input type="number" value={c1} onChange={(e) => setC1(e.target.value)} className={MOD10_INPUT} />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Comp. 2: Energía (PYG)</span>
                <input type="number" value={c2} onChange={(e) => setC2(e.target.value)} className={MOD10_INPUT} />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Comp. 3: Depreciación (PYG)</span>
                <input type="number" value={c3} onChange={(e) => setC3(e.target.value)} className={MOD10_INPUT} />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Comp. 4: Mantenimiento (PYG)</span>
                <input type="number" value={c4} onChange={(e) => setC4(e.target.value)} className={MOD10_INPUT} />
              </label>
            </div>
          </div>
        )}

        {tab === 'RULES' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Factor 1 (Turnos/día)</span>
                <input type="number" step="0.1" value={factor1} onChange={(e) => setFactor1(e.target.value)} className={MOD10_INPUT} />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Factor 2 (Horas/turno)</span>
                <input type="number" step="0.5" value={factor2} onChange={(e) => setFactor2(e.target.value)} className={MOD10_INPUT} />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Factor 3 (Máquinas/Pers.)</span>
                <input type="number" step="1" value={factor3} onChange={(e) => setFactor3(e.target.value)} className={MOD10_INPUT} />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Factor 4 (Eficiencia)</span>
                <input type="number" step="0.05" value={factor4} onChange={(e) => setFactor4(e.target.value)} className={MOD10_INPUT} />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Single Run Cap ({uomText})</span>
                <input type="number" step="0.1" value={singleRunCap} onChange={(e) => setSingleRunCap(e.target.value)} className={MOD10_INPUT} />
              </label>
            </div>
            <p className="text-[12.5px] font-semibold text-[#556D10] dark:text-[#D9F99D]">
              Capacidad Interna Diaria Calculada (Lun–Vie): {dailyPreview} {uomText}/día
            </p>
          </div>
        )}

        {tab === 'LINKS' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="space-y-1 text-[12px] font-semibold">
              <span>IDs Activos Fijos Vinculados (solo si Tipo = MACHINE, separados por coma)</span>
              <input value={assetIdText} onChange={(e) => setAssetIdText(e.target.value)} placeholder="Ej: 101, 102" className={MOD10_INPUT} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold">
              <span>IDs Empleados Vinculados (solo si Tipo = LABOR, separados por coma)</span>
              <input value={empIdText} onChange={(e) => setEmpIdText(e.target.value)} placeholder="Ej: 501, 502" className={MOD10_INPUT} />
            </label>
          </div>
        )}

        <div className="flex justify-end">
          <button type="submit" className={MOD10_BTN_PRIMARY}>
            <Save className="w-4 h-4" />
            <span>Guardar Recurso Maestro</span>
          </button>
        </div>
      </form>

      <section className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">Recursos Maestros Registrados</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <th className="py-2 pr-3">Código</th>
                <th className="py-2 pr-3">Descripción</th>
                <th className="py-2 pr-3">Tipo / Emisión</th>
                <th className="py-2 pr-3">Sobrecarga / Asig.</th>
                <th className="py-2 pr-3 text-right">Costo Estándar / UoM</th>
                <th className="py-2 text-right">Ficha</th>
              </tr>
            </thead>
            <tbody>
              {(overview?.resources ?? []).map((r) => {
                const rid = String(r.resource_id);
                const isSelected = selectedResourceId === rid;
                return (
                  <React.Fragment key={rid}>
                    <tr className="border-b border-[var(--studio-border)]/50">
                      <td className="py-2 pr-3 font-mono font-bold">
                        <span className="inline-flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" />
                          {String(r.resource_code)}
                        </span>
                      </td>
                      <td className="py-2 pr-3 font-semibold">{String(r.resource_name)}</td>
                      <td className="py-2 pr-3">{String(r.resource_type)} · {String(r.issue_method)}</td>
                      <td className="py-2 pr-3 text-[11.5px]">{String(r.allow_overload_mode)} · {String(r.default_alloc_method)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums font-bold">
                        Gs. {fmtMod10Pyg(String(r.total_std_cost_lc))} / {String(r.uom_text)}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedResourceId(isSelected ? null : rid)}
                          className={MOD10_BTN_SECONDARY}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{isSelected ? 'Ocultar' : 'Ver ficha'}</span>
                        </button>
                      </td>
                    </tr>
                    {isSelected && (
                      <tr className="border-b border-[var(--studio-border)] bg-[var(--studio-surface)]">
                        <td colSpan={6} className="p-3">
                          <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-center">
                                  <Cpu className="w-5 h-5 text-[#6E8B14]" />
                                </div>
                                <div>
                                  <div className="text-[14px] font-bold text-[var(--studio-ink)]">
                                    {String(r.resource_name)}
                                  </div>
                                  <div className="text-[11.5px] font-mono text-[var(--studio-muted)]">
                                    {String(r.resource_code)} · {String(r.resource_type)} · UoM {String(r.uom_text)}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setSelectedResourceId(null)}
                                className={MOD10_BTN_SECONDARY}
                                aria-label="Cerrar ficha técnica de recurso"
                              >
                                <X className="w-3.5 h-3.5" /> Cerrar
                              </button>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12px]">
                              <div className="rounded-[10px] border border-[var(--studio-border)] p-2.5">
                                <div className="text-[10.5px] text-[var(--studio-muted)] uppercase">Método Emisión</div>
                                <div className="font-semibold text-[var(--studio-ink)]">{String(r.issue_method)}</div>
                              </div>
                              <div className="rounded-[10px] border border-[var(--studio-border)] p-2.5">
                                <div className="text-[10.5px] text-[var(--studio-muted)] uppercase">Sobrecarga / Asignación</div>
                                <div className="font-semibold text-[var(--studio-ink)]">{String(r.allow_overload_mode)} · {String(r.default_alloc_method)}</div>
                              </div>
                              <div className="rounded-[10px] border border-[var(--studio-border)] p-2.5">
                                <div className="text-[10.5px] text-[var(--studio-muted)] uppercase">Costo Estándar Total</div>
                                <div className="font-bold tabular-nums text-[var(--studio-ink)]">
                                  Gs. {fmtMod10Pyg(String(r.total_std_cost_lc))}
                                </div>
                              </div>
                              <div className="rounded-[10px] border border-[var(--studio-border)] p-2.5">
                                <div className="text-[10.5px] text-[var(--studio-muted)] uppercase">Capacidad / Estado</div>
                                <div className="font-semibold text-[var(--studio-ink)] tabular-nums">
                                  {fmtMod10Num(String(r.daily_capacity_units ?? r.cap_factor_1 ?? 1), 2)} {String(r.uom_text)} / día
                                </div>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
