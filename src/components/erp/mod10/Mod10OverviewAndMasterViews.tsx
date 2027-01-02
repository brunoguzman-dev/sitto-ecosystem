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
  mod10TodayIso,
  type Mod10OverviewData,
} from './mod10-client';
import { ErpResponsiveTable } from '@/components/erp/core/ErpResponsiveTable';

// ----------------------------------------------------------------------------
// 1. /erp/resources — Centro de Recursos, Grupos, 10 Costos y Feriados
// ----------------------------------------------------------------------------
export function Mod10OverviewHub() {
  const [data, setData] = useState<Mod10OverviewData | null>(null);
  const [holWarehouse, setHolWarehouse] = useState('ALL');
  const [holDate, setHolDate] = useState(() => mod10TodayIso());
  const [holDesc, setHolDesc] = useState('');
  const [holMult, setHolMult] = useState('0');
  const [grpCode, setGrpCode] = useState('');
  const [grpName, setGrpName] = useState('');
  const [grpType, setGrpType] = useState<'MACHINE' | 'LABOR' | 'OTHER'>('MACHINE');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });

  const load = useCallback(async () => {
    try {
      const res = await mod10FetchJson<Mod10OverviewData>('/api/v1/resources/overview');
      setData(res);
      if (res.warehouses?.length && holWarehouse === 'ALL') {
        setHolWarehouse(res.warehouses[0].warehouseCode);
      }
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando centro de recursos.', ok: null });
    }
  }, [holWarehouse]);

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
          warehouseCode: holWarehouse || data?.warehouses?.[0]?.warehouseCode || 'ALL',
          holidayDate: holDate,
          description: holDesc.trim() || 'Jornada especial de planta',
          capacityMultiplier: holMult,
        }),
      });
      setNotice({ error: null, ok: `Feriado/jornada especial '${holDesc.trim() || holDate}' registrado.` });
      setHolDesc('');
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
          Recursos y costos
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Administrá máquinas, mano de obra, costos estándar y feriados de planta.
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
            Componentes de costo estándar
          </h3>
          <ErpResponsiveTable
            rows={data?.costComponents ?? []}
            rowKey={(c) => c.component_num}
            emptyText="Sin componentes de costo configurados."
            mobileTitle={(c) => `#${c.component_num} · ${c.name}`}
            mobileSubtitle={(c) => `Cuenta ${c.default_gl_account_code ?? '5.1.03.001'}`}
            columns={[
              {
                key: 'num',
                header: '#',
                cellClassName: 'font-mono font-bold tabular-nums',
                render: (c) => c.component_num,
              },
              {
                key: 'name',
                header: 'Concepto',
                render: (c) => c.name,
              },
              {
                key: 'acct',
                header: 'Cuenta Absorción Contable',
                align: 'right',
                cellClassName: 'font-mono tabular-nums',
                render: (c) => c.default_gl_account_code ?? '5.1.03.001',
              },
            ]}
          />
        </div>

        <div className="studio-card rounded-[13px] p-4 border border-[var(--studio-border)] space-y-3">
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Feriados y jornadas especiales
          </h3>
          <form onSubmit={(e) => void addHoliday(e)} className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-end">
            <select aria-label="Almacén del feriado" value={holWarehouse} onChange={(e) => setHolWarehouse(e.target.value)} className={MOD10_INPUT}>
              <option value="ALL">Todos los almacenes</option>
              {(data?.warehouses ?? []).map((w) => (
                <option key={w.warehouseCode} value={w.warehouseCode}>
                  {w.warehouseCode} — {w.name}
                </option>
              ))}
            </select>
            <input type="date" aria-label="Fecha del feriado" value={holDate} onChange={(e) => setHolDate(e.target.value)} className={MOD10_INPUT} required />
            <input aria-label="Descripción del feriado" value={holDesc} onChange={(e) => setHolDesc(e.target.value)} placeholder="Descripción de jornada o feriado" className={`${MOD10_INPUT} sm:col-span-2`} required />
            <div className="flex gap-1.5">
              <select aria-label="Multiplicador de capacidad" value={holMult} onChange={(e) => setHolMult(e.target.value)} className={MOD10_INPUT}>
                <option value="0">0.0 (Cerrado)</option>
                <option value="0.5">0.5 (Media Jorn.)</option>
              </select>
              <button type="submit" aria-label="Agregar feriado" className={MOD10_BTN_PRIMARY}>
                <CalendarPlus className="w-4 h-4" aria-hidden="true" />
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
              <p className="text-[11px] text-[var(--studio-muted)] mt-1">Unidad: {g.default_uom_text} · Emisión: {g.default_issue_method}</p>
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
  const [resourceCode, setResourceCode] = useState('');
  const [resourceName, setResourceName] = useState('');
  const [defaultWarehouseCode, setDefaultWarehouseCode] = useState('');
  const [resourceType, setResourceType] = useState<'MACHINE' | 'LABOR' | 'OTHER'>('MACHINE');
  const [issueMethod, setIssueMethod] = useState<'BACKFLUSH' | 'MANUAL'>('BACKFLUSH');
  const [uomText, setUomText] = useState('HORA');
  const [allowOverloadMode, setAllowOverloadMode] = useState<'BLOCK' | 'WARN' | 'ALLOW'>('BLOCK');
  const [defaultAllocMethod, setDefaultAllocMethod] = useState<'ON_START_DATE' | 'ON_END_DATE' | 'START_DATE_FORWARD' | 'END_DATE_BACKWARD'>('START_DATE_FORWARD');
  const [c1, setC1] = useState('0');
  const [c2, setC2] = useState('0');
  const [c3, setC3] = useState('0');
  const [c4, setC4] = useState('0');
  const [factor1, setFactor1] = useState('1');
  const [factor2, setFactor2] = useState('8');
  const [factor3, setFactor3] = useState('1');
  const [factor4, setFactor4] = useState('1');
  const [singleRunCap, setSingleRunCap] = useState('8');
  const [assetIdText, setAssetIdText] = useState('');
  const [empIdText, setEmpIdText] = useState('');
  const [notice, setNotice] = useState<{ error: string | null; ok: string | null }>({ error: null, ok: null });
  const [selectedResourceId, setSelectedResourceId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const ov = await mod10FetchJson<Mod10OverviewData>('/api/v1/resources/overview');
      setOverview(ov);
      if (!defaultWarehouseCode && ov.warehouses?.length) {
        setDefaultWarehouseCode(ov.warehouses[0].warehouseCode);
      }
    } catch (e) {
      setNotice({ error: e instanceof Error ? e.message : 'Error cargando maestro de recursos.', ok: null });
    }
  }, [defaultWarehouseCode]);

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
            defaultWarehouseCode: defaultWarehouseCode || undefined,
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
          Catálogo de recursos
        </h2>
        <p className="text-[12.5px] text-[var(--studio-muted)]">
          Registrá máquinas o personal, costos por unidad y reglas diarias de capacidad.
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
                <input value={resourceCode} onChange={(e) => setResourceCode(e.target.value)} placeholder="Ej: MAQ-PRENSA-01" className={MOD10_INPUT} required />
              </label>
              <label className="space-y-1 text-[12px] font-semibold md:col-span-2">
                <span>Descripción / Nombre</span>
                <input value={resourceName} onChange={(e) => setResourceName(e.target.value)} placeholder="Nombre de máquina, línea o puesto" className={MOD10_INPUT} required />
              </label>
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Almacén / Planta</span>
                <select value={defaultWarehouseCode} onChange={(e) => setDefaultWarehouseCode(e.target.value)} className={MOD10_INPUT}>
                  {(overview?.warehouses ?? []).map((w) => (
                    <option key={w.warehouseCode} value={w.warehouseCode}>
                      {w.warehouseCode} — {w.name}
                    </option>
                  ))}
                  {(!overview?.warehouses || overview.warehouses.length === 0) && (
                    <option value="">Almacén principal</option>
                  )}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              <label className="space-y-1 text-[12px] font-semibold">
                <span>Tipo de Recurso</span>
                <select value={resourceType} onChange={(e) => setResourceType(e.target.value as 'MACHINE' | 'LABOR' | 'OTHER')} className={MOD10_INPUT}>
                  <option value="MACHINE">MACHINE (Maquinaria)</option>
                  <option value="LABOR">LABOR (Mano de Obra)</option>
                  <option value="OTHER">OTHER (Otros)</option>
                </select>
              </label>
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
          <h3 className="text-[15px] font-bold text-[var(--studio-ink)]">Recursos registrados</h3>
        </div>
        <ErpResponsiveTable
          rows={overview?.resources ?? []}
          rowKey={(r) => String(r.resource_id)}
          emptyText="Sin recursos registrados todavía."
          mobileTitle={(r) => `${String(r.resource_code)} — ${String(r.resource_name)}`}
          mobileSubtitle={(r) => `${String(r.resource_type)} · ${String(r.issue_method)} · ${String(r.allow_overload_mode)}`}
          mobileBadge={(r) => (
            <span className="font-mono text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)]">
              Gs. {fmtMod10Pyg(String(r.total_std_cost_lc))}
            </span>
          )}
          mobileActions={(r) => {
            const rid = String(r.resource_id);
            const isSelected = selectedResourceId === rid;
            return (
              <button
                type="button"
                onClick={() => setSelectedResourceId(isSelected ? null : rid)}
                className={MOD10_BTN_SECONDARY}
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isSelected ? 'Ocultar' : 'Ver ficha'}</span>
              </button>
            );
          }}
          columns={[
            {
              key: 'code',
              header: 'Código',
              hideOnMobile: true,
              cellClassName: 'font-mono font-bold',
              render: (r) => (
                <span className="inline-flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
                  {String(r.resource_code)}
                </span>
              ),
            },
            {
              key: 'name',
              header: 'Descripción',
              hideOnMobile: true,
              cellClassName: 'font-semibold',
              render: (r) => String(r.resource_name),
            },
            {
              key: 'type',
              header: 'Tipo / Emisión',
              render: (r) => `${String(r.resource_type)} · ${String(r.issue_method)}`,
            },
            {
              key: 'policy',
              header: 'Sobrecarga / Asig.',
              cellClassName: 'text-[11.5px]',
              render: (r) => `${String(r.allow_overload_mode)} · ${String(r.default_alloc_method)}`,
            },
            {
              key: 'cost',
              header: 'Costo Estándar / Unidad',
              align: 'right',
              cellClassName: 'tabular-nums font-bold',
              render: (r) => `Gs. ${fmtMod10Pyg(String(r.total_std_cost_lc))} / ${String(r.uom_text)}`,
            },
            {
              key: 'action',
              header: 'Ficha',
              align: 'right',
              hideOnMobile: true,
              render: (r) => {
                const rid = String(r.resource_id);
                const isSelected = selectedResourceId === rid;
                return (
                  <button
                    type="button"
                    onClick={() => setSelectedResourceId(isSelected ? null : rid)}
                    className={MOD10_BTN_SECONDARY}
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isSelected ? 'Ocultar' : 'Ver ficha'}</span>
                  </button>
                );
              },
            },
          ]}
        />
        {(() => {
          const r = (overview?.resources ?? []).find((x) => String(x.resource_id) === selectedResourceId);
          if (!r) return null;
          return (
            <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-center">
                    <Cpu className="w-5 h-5 text-[#495F08] dark:text-[#B4D927]" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-[14px] font-bold text-[var(--studio-ink)]">{String(r.resource_name)}</div>
                    <div className="text-[11.5px] font-mono text-[var(--studio-muted)]">
                      {String(r.resource_code)} · {String(r.resource_type)} · Unidad {String(r.uom_text)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedResourceId(null)}
                  className={MOD10_BTN_SECONDARY}
                  aria-label="Cerrar ficha técnica de recurso"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" /> Cerrar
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
                  <div className="font-bold tabular-nums text-[var(--studio-ink)]">Gs. {fmtMod10Pyg(String(r.total_std_cost_lc))}</div>
                </div>
                <div className="rounded-[10px] border border-[var(--studio-border)] p-2.5">
                  <div className="text-[10.5px] text-[var(--studio-muted)] uppercase">Capacidad / Estado</div>
                  <div className="font-semibold text-[var(--studio-ink)] tabular-nums">
                    {fmtMod10Num(String(r.daily_capacity_units ?? r.cap_factor_1 ?? 1), 2)} {String(r.uom_text)} / día
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
      </section>
    </div>
  );
}
