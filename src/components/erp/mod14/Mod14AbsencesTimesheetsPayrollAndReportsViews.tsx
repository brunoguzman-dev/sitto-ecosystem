'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FileCheck2,
  FileSpreadsheet,
  Plus,
  Receipt,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { PyPayrollSlipDto } from '@/modules/hr/mod14-shared';
import {
  fmtMod14Num,
  fmtMod14Pyg,
  MOD14_BTN_DANGER,
  MOD14_BTN_PRIMARY,
  MOD14_BTN_SECONDARY,
  MOD14_INPUT,
  mod14FetchJson,
  Mod14Notice,
  type Mod14OverviewData,
} from './mod14-client';

interface SimpleEmp {
  employeeId: number;
  empCode: string;
  fullName: string;
}

export function Mod14AbsencesView() {
  const [overview, setOverview] = useState<Mod14OverviewData | null>(null);
  const [employees, setEmployees] = useState<SimpleEmp[]>([]);
  const [absences, setAbsences] = useState<Array<Record<string, unknown>>>([]);
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [balance, setBalance] = useState<{
    annualQuotaDays: string;
    approvedUsedDays: string;
    pendingRequestedDays: string;
    availableDays: string;
  } | null>(null);
  const [absenceTypeCode, setAbsenceTypeCode] = useState('VACATION');
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10));
  const [halfDay, setHalfDay] = useState(false);
  const [reason, setReason] = useState('Vacaciones anuales programadas');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const ov = await mod14FetchJson<Mod14OverviewData>('/api/v1/hr/overview');
      setOverview(ov);
      const emps = await mod14FetchJson<{ employees: SimpleEmp[] }>('/api/v1/hr/employees');
      setEmployees(emps.employees);
      const absRes = await mod14FetchJson<{ rows: Array<Record<string, unknown>> }>(
        '/api/v1/hr/employees/all/absences'
      );
      setAbsences(absRes.rows);
      const eid = selectedEmpId || (emps.employees[0] ? String(emps.employees[0].employeeId) : '');
      if (eid) {
        if (!selectedEmpId) setSelectedEmpId(eid);
        const bal = await mod14FetchJson<{ balance: typeof balance }>(
          `/api/v1/hr/employees/${eid}/vacation-balance`
        );
        setBalance(bal.balance);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando ausencias');
    }
  }, [selectedEmpId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSubmitAbsence = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!selectedEmpId) return;
    setError(null);
    setOk(null);
    try {
      const res = await mod14FetchJson<{ item: { durationDays: string; holidaysExcluded: string[] } }>(
        `/api/v1/hr/employees/${selectedEmpId}/absences`,
        {
          method: 'POST',
          body: JSON.stringify({
            absenceTypeCode,
            fromDate,
            toDate,
            halfDay,
            reason,
          }),
        }
      );
      setOk(
        `Solicitud registrada (${fmtMod14Num(res.item.durationDays)} días hábiles${
          res.item.holidaysExcluded.length
            ? `, feriados descontados: ${res.item.holidaysExcluded.join(', ')}`
            : ''
        }).`
      );
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando solicitud de ausencia');
    }
  };

  const handleDecision = async (absenceId: number, decision: 'APPROVE' | 'REJECT') => {
    setError(null);
    setOk(null);
    try {
      const res = await mod14FetchJson<{ impactWarnings: string[] }>(
        `/api/v1/hr/absences/${absenceId}/decision`,
        {
          method: 'POST',
          body: JSON.stringify({ decision }),
        }
      );
      const warnText = res.impactWarnings.length ? ` Aviso: ${res.impactWarnings.join(' ')}` : '';
      setOk(`Ausencia #${absenceId} marcada como ${decision === 'APPROVE' ? 'APROBADA' : 'RECHAZADA'}.${warnText}`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error procesando ausencia');
    }
  };

  return (
    <div className="space-y-4">
      <Mod14Notice error={error} ok={ok} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Solicitar Ausencia o Vacaciones
          </h2>
          {balance && (
            <div className="grid grid-cols-3 gap-2 p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 text-center">
              <div>
                <p className="text-[11px] text-[var(--studio-muted)]">Cupo Anual</p>
                <p className="text-[14px] font-bold text-[var(--studio-ink)]">{balance.annualQuotaDays} d</p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--studio-muted)]">Tomados</p>
                <p className="text-[14px] font-bold text-[var(--studio-ink)] tabular-nums">{balance.approvedUsedDays} d</p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--studio-muted)]">Disponibles</p>
                <p className="text-[14px] font-bold text-[#495F08] dark:text-[#B4D927] tabular-nums">{balance.availableDays} d</p>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmitAbsence} className="space-y-2.5">
            <div>
              <label htmlFor="abs-emp" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Empleado
              </label>
              <select
                id="abs-emp"
                value={selectedEmpId}
                onChange={(e) => setSelectedEmpId(e.target.value)}
                className={MOD14_INPUT}
              >
                {employees.map((e) => (
                  <option key={e.employeeId} value={String(e.employeeId)}>
                    {e.empCode} — {e.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="abs-type" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Tipo de Ausencia
              </label>
              <select
                id="abs-type"
                value={absenceTypeCode}
                onChange={(e) => setAbsenceTypeCode(e.target.value)}
                className={MOD14_INPUT}
              >
                {(overview?.absenceTypes ?? []).map((t) => (
                  <option key={t.absence_type_id} value={t.code}>
                    {t.name} ({t.deducts_annual_quota ? 'Descuenta cupo' : 'Sin descuento cupo'})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="abs-from" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Desde
                </label>
                <input id="abs-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} required className={MOD14_INPUT} />
              </div>
              <div>
                <label htmlFor="abs-to" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Hasta
                </label>
                <input id="abs-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} required className={MOD14_INPUT} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-[12px] text-[var(--studio-body)] cursor-pointer">
              <input type="checkbox" checked={halfDay} onChange={(e) => setHalfDay(e.target.checked)} />
              <span>Media jornada (0.5 días hábiles)</span>
            </label>
            <div>
              <label htmlFor="abs-reason" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Motivo
              </label>
              <input id="abs-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={MOD14_INPUT} />
            </div>
            <button type="submit" className={MOD14_BTN_PRIMARY + ' w-full justify-center'}>
              <Plus className="w-3.5 h-3.5" />
              <span>Registrar Solicitud</span>
            </button>
          </form>
        </section>

        <section className="lg:col-span-2 studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Bandeja de Ausencias y Vacaciones ({absences.length})
          </h2>
          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Empleado</th>
                  <th className="px-3 py-2 font-semibold">Tipo</th>
                  <th className="px-3 py-2 font-semibold">Período</th>
                  <th className="px-3 py-2 font-semibold">Días Hábiles</th>
                  <th className="px-3 py-2 font-semibold">Estado</th>
                  <th className="px-3 py-2 font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)]">
                {absences.map((a) => {
                  const st = String(a.approval_status);
                  const aid = Number(a.absence_id);
                  return (
                    <tr key={aid}>
                      <td className="px-3 py-2 font-semibold text-[var(--studio-ink)]">
                        {String(a.full_name)}
                      </td>
                      <td className="px-3 py-2 text-[var(--studio-body)]">{String(a.absence_type_name)}</td>
                      <td className="px-3 py-2 font-mono text-[12px]">
                        {String(a.from_date)} .. {String(a.to_date)}
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold">
                        {fmtMod14Num(a.duration_days as string)}
                      </td>
                      <td className="px-3 py-2">
                        <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] text-[11px] font-semibold">
                          {st}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        {st === 'PENDING' ? (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleDecision(aid, 'APPROVE')}
                              className="px-2 py-1 rounded-[6px] bg-[#556D10] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              <span>Aprobar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDecision(aid, 'REJECT')}
                              className={MOD14_BTN_DANGER + ' !px-2 !py-1 !text-[11px]'}
                            >
                              <X className="w-3 h-3" />
                              <span>Rechazar</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11.5px] text-[var(--studio-muted)]">Procesada</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {absences.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-[12.5px] text-[var(--studio-muted)]">
                      No hay solicitudes registradas aún.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

export function Mod14TimesheetsView() {
  const [overview, setOverview] = useState<Mod14OverviewData | null>(null);
  const [employees, setEmployees] = useState<SimpleEmp[]>([]);
  const [timesheets, setTimesheets] = useState<Array<Record<string, unknown>>>([]);
  const [employeeId, setEmployeeId] = useState('');
  const [workDate, setWorkDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('08:00:00');
  const [endTime, setEndTime] = useState('12:00:00');
  const [billableMinutes, setBillableMinutes] = useState('180');
  const [nonBillableMinutes, setNonBillableMinutes] = useState('60');
  const [actCode, setActCode] = useState('FIELD_REPAIR');
  const [bpCode, setBpCode] = useState('');
  const [projectCode, setProjectCode] = useState(() => `PRJ-ERP-${new Date().getFullYear()}`);
  const [notes, setNotes] = useState('Soporte técnico en sitio y configuración de sistema');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const ov = await mod14FetchJson<Mod14OverviewData>('/api/v1/hr/overview');
      setOverview(ov);
      if (!bpCode && ov.businessPartners.length > 0) {
        const cust = ov.businessPartners.find((b) => b.bp_type === 'CUSTOMER') ?? ov.businessPartners[0];
        if (cust) setBpCode(cust.bp_code);
      }
      const emps = await mod14FetchJson<{ employees: SimpleEmp[] }>('/api/v1/hr/employees');
      setEmployees(emps.employees);
      if (!employeeId && emps.employees.length > 0) {
        setEmployeeId(String(emps.employees[0].employeeId));
      }
      const ts = await mod14FetchJson<{ timesheets: Array<Record<string, unknown>> }>('/api/v1/hr/timesheets');
      setTimesheets(ts.timesheets);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando hojas de horas');
    }
  }, [bpCode, employeeId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateTimesheet = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!employeeId) return;
    setError(null);
    setOk(null);
    try {
      const res = await mod14FetchJson<{ timesheet: { ts_entry: number; total_labor_cost_lc: string } }>(
        '/api/v1/hr/timesheets',
        {
          method: 'POST',
          body: JSON.stringify({
            employeeId: Number(employeeId),
            dateFrom: workDate,
            dateTo: workDate,
            lines: [
              {
                workDate,
                startTime,
                endTime,
                breakMinutes: 0,
                billableMinutes: Number(billableMinutes),
                nonBillableMinutes: Number(nonBillableMinutes),
                tsActTypeCode: actCode,
                bpCode: bpCode || null,
                projectCode: projectCode || null,
                notes,
              },
            ],
          }),
        }
      );
      setOk(
        `Hoja de horas #${res.timesheet.ts_entry} registrada con costo laboral calculado ${fmtMod14Pyg(res.timesheet.total_labor_cost_lc)} Gs.`
      );
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error registrando hoja de horas');
    }
  };

  const handleTransition = async (tsEntry: number, action: 'submit' | 'approve' | 'reject') => {
    setError(null);
    setOk(null);
    try {
      await mod14FetchJson(`/api/v1/hr/timesheets/${tsEntry}/${action}`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setOk(`Hoja de horas #${tsEntry} actualizada (${action}).`);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cambiando estado de Time Sheet');
    }
  };

  const handleBillToInvoice = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod14FetchJson<{
        billedLinesCount: number;
        totalBilledHours: string;
        createdInvoices: Array<{ invoiceNumber: string; bpCode: string }>;
      }>('/api/v1/hr/timesheets/bill-to-invoice', {
        method: 'POST',
        body: JSON.stringify({ postingDate: workDate }),
      });
      if (res.billedLinesCount === 0) {
        setOk('No quedan líneas aprobadas facturables pendientes de cobro.');
      } else {
        setOk(
          `Facturadas ${res.billedLinesCount} líneas (${res.totalBilledHours} h) -> ${res.createdInvoices
            .map((i) => i.invoiceNumber)
            .join(', ')}`
        );
      }
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error facturando horas');
    }
  };

  return (
    <div className="space-y-4">
      <Mod14Notice error={error} ok={ok} />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Registrar Hoja de Horas
          </h2>
          <form onSubmit={handleCreateTimesheet} className="space-y-2.5">
            <div>
              <label htmlFor="ts-emp" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Empleado
              </label>
              <select id="ts-emp" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className={MOD14_INPUT}>
                {employees.map((e) => (
                  <option key={e.employeeId} value={String(e.employeeId)}>
                    {e.empCode} — {e.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ts-act" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Actividad (Multiplicador de Costo)
              </label>
              <select id="ts-act" value={actCode} onChange={(e) => setActCode(e.target.value)} className={MOD14_INPUT}>
                {(overview?.timesheetActivities ?? []).map((a) => (
                  <option key={a.ts_act_type_id} value={a.code}>
                    {a.name} ({Number(a.cost_multiplier).toFixed(2)}x)
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="ts-date" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Fecha
                </label>
                <input id="ts-date" type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} required className={MOD14_INPUT} />
              </div>
              <div>
                <label htmlFor="ts-st" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Inicio
                </label>
                <input id="ts-st" value={startTime} onChange={(e) => setStartTime(e.target.value)} required className={MOD14_INPUT} />
              </div>
              <div>
                <label htmlFor="ts-et" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Fin
                </label>
                <input id="ts-et" value={endTime} onChange={(e) => setEndTime(e.target.value)} required className={MOD14_INPUT} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="ts-bill" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Min. Facturables
                </label>
                <input id="ts-bill" value={billableMinutes} onChange={(e) => setBillableMinutes(e.target.value)} className={MOD14_INPUT} />
              </div>
              <div>
                <label htmlFor="ts-nbill" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Min. Internos
                </label>
                <input id="ts-nbill" value={nonBillableMinutes} onChange={(e) => setNonBillableMinutes(e.target.value)} className={MOD14_INPUT} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="ts-bp" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Cliente (Código SN)
                </label>
                <input id="ts-bp" value={bpCode} onChange={(e) => setBpCode(e.target.value)} placeholder="Ej. C-00105" className={MOD14_INPUT} />
              </div>
              <div>
                <label htmlFor="ts-proj" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Proyecto
                </label>
                <input id="ts-proj" value={projectCode} onChange={(e) => setProjectCode(e.target.value)} className={MOD14_INPUT} />
              </div>
            </div>
            <div>
              <label htmlFor="ts-notes" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Descripción
              </label>
              <input id="ts-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className={MOD14_INPUT} />
            </div>
            <button type="submit" className={MOD14_BTN_PRIMARY + ' w-full justify-center'}>
              <Plus className="w-3.5 h-3.5" />
              <span>Guardar Hoja de Horas</span>
            </button>
          </form>
        </section>

        <section className="xl:col-span-2 studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Hojas de Horas Registradas ({timesheets.length})
            </h2>
            <button type="button" onClick={() => void handleBillToInvoice()} className={MOD14_BTN_SECONDARY}>
              <Receipt className="w-3.5 h-3.5 text-[#556D10]" />
              <span>Facturar Horas Aprobadas al Cliente</span>
            </button>
          </div>

          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <tr>
                  <th className="px-3 py-2 font-semibold"># Doc</th>
                  <th className="px-3 py-2 font-semibold">Empleado</th>
                  <th className="px-3 py-2 font-semibold">Período</th>
                  <th className="px-3 py-2 font-semibold">Horas / Fact.</th>
                  <th className="px-3 py-2 font-semibold">Costo Laboral</th>
                  <th className="px-3 py-2 font-semibold">Estado</th>
                  <th className="px-3 py-2 font-semibold">Flujo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)]">
                {timesheets.map((ts) => {
                  const id = Number(ts.ts_entry);
                  const st = String(ts.status);
                  const lines = (ts.lines as Array<Record<string, unknown>>) ?? [];
                  const allBilled = lines.length > 0 && lines.every((l) => Boolean(l.is_billed_to_customer));
                  return (
                    <tr key={id}>
                      <td className="px-3 py-2 font-mono text-[12px]">TS-{String(ts.doc_num)}</td>
                      <td className="px-3 py-2 font-semibold text-[var(--studio-ink)]">{String(ts.full_name)}</td>
                      <td className="px-3 py-2 font-mono text-[12px]">
                        {String(ts.date_from)} .. {String(ts.date_to)}
                      </td>
                      <td className="px-3 py-2 font-mono text-[12px]">
                        {(Number(ts.total_work_minutes) / 60).toFixed(2)}h /{' '}
                        {(Number(ts.total_billable_minutes) / 60).toFixed(2)}h
                        {allBilled ? ' (Facturada)' : ''}
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold">
                        {fmtMod14Pyg(ts.total_labor_cost_lc as string)} Gs.
                      </td>
                      <td className="px-3 py-2">
                        <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] text-[11px] font-semibold">
                          {st}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex gap-1.5">
                          {st === 'DRAFT' && (
                            <button
                              type="button"
                              onClick={() => void handleTransition(id, 'submit')}
                              className={MOD14_BTN_SECONDARY + ' !px-2.5 !text-[11px]'}
                            >
                              <Send className="w-3 h-3" />
                              <span>Enviar</span>
                            </button>
                          )}
                          {(st === 'DRAFT' || st === 'SUBMITTED') && (
                            <button
                              type="button"
                              onClick={() => void handleTransition(id, 'approve')}
                              className="min-h-[40px] px-2.5 py-1.5 rounded-[6px] bg-[#556D10] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              <span>Aprobar</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {timesheets.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-[12.5px] text-[var(--studio-muted)]">
                      No hay hojas de horas registradas.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

export function Mod14PayrollBridgeView() {
  const [employees, setEmployees] = useState<SimpleEmp[]>([]);
  const [batches, setBatches] = useState<Array<Record<string, unknown>>>([]);
  const [periodYear, setPeriodYear] = useState(() => new Date().getFullYear());
  const [periodMonth, setPeriodMonth] = useState(() => new Date().getMonth() + 1);
  const [payrollType, setPayrollType] = useState<'REGULAR' | 'BONUS_AGUINALDO'>('REGULAR');
  const [includeAguinaldoProvision, setIncludeAguinaldoProvision] = useState(true);
  const [batchCode, setBatchCode] = useState(() => {
    const now = new Date();
    return `NOM-PY-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [postingDate, setPostingDate] = useState(() => {
    const now = new Date();
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return `${lastDay.getFullYear()}-${String(lastDay.getMonth() + 1).padStart(2, '0')}-${String(lastDay.getDate()).padStart(2, '0')}`;
  });
  const [activeSlips, setActiveSlips] = useState<PyPayrollSlipDto[]>([]);
  const [lastTotals, setLastTotals] = useState<Record<string, number> | null>(null);
  const [regulatoryPreview, setRegulatoryPreview] = useState<{
    filename: string;
    content: string;
  } | null>(null);
  const [xmlPreview, setXmlPreview] = useState<string | null>(null);
  const [showSettlement, setShowSettlement] = useState(false);
  const [settleEmpId, setSettleEmpId] = useState('');
  const [settleDate, setSettleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [settleType, setSettleType] = useState<
    'RESIGNATION' | 'DISMISSAL_UNJUSTIFIED' | 'DISMISSAL_JUSTIFIED' | 'MUTUAL_AGREEMENT'
  >('DISMISSAL_UNJUSTIFIED');
  const [settleWorkedDays, setSettleWorkedDays] = useState('30');
  const [settleVacDays, setSettleVacDays] = useState('0');
  const [settleResult, setSettleResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const emps = await mod14FetchJson<{ employees: SimpleEmp[] }>('/api/v1/hr/employees');
      setEmployees(emps.employees);
      if (emps.employees.length > 0) {
        setSettleEmpId((prev) => prev || String(emps.employees[0].employeeId));
      }
      const res = await mod14FetchJson<{ batches: Array<Record<string, unknown>> }>(
        '/api/v1/hr/payroll-batches'
      );
      setBatches(res.batches);
      const firstWithSlips = res.batches.find(
        (b) => Array.isArray(b.pySlips) && (b.pySlips as unknown[]).length > 0
      );
      if (firstWithSlips) {
        setActiveSlips(firstWithSlips.pySlips as PyPayrollSlipDto[]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando nómina Paraguay 2026');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleGeneratePyPayroll = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod14FetchJson<{
        batch: Record<string, unknown>;
        slips: PyPayrollSlipDto[];
        totals: Record<string, number>;
        warnings: string[];
      }>('/api/v1/hr/payroll-batches/generate-py', {
        method: 'POST',
        body: JSON.stringify({
          batchCode: batchCode.trim() || undefined,
          periodYear,
          periodMonth,
          payrollType,
          postingDate,
          includeAguinaldoProvision,
        }),
      });
      setActiveSlips(res.slips ?? []);
      setLastTotals(res.totals ?? null);
      const warnSuffix = res.warnings?.length ? ` (${res.warnings.length} advertencia(s) SML/Bonif.)` : '';
      setOk(
        `Nómina PY 2026 '${String(res.batch.batch_code)}' generada para ${res.slips.length} colaborador(es)${warnSuffix}.`
      );
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error generando nómina Paraguay 2026');
    }
  };

  const handlePostBatch = async (batchId: number) => {
    setError(null);
    setOk(null);
    try {
      const res = await mod14FetchJson<{ journalEntry: { transId: number; totalDebitLc: string } }>(
        `/api/v1/hr/payroll-batches/${batchId}/post`,
        { method: 'POST' }
      );
      setOk(
        `Lote #${batchId} contabilizado en Asiento Confidencial #${res.journalEntry.transId} (Debe = Haber = ${fmtMod14Pyg(res.journalEntry.totalDebitLc)} Gs.) sin exponer nombres individuales.`
      );
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error contabilizando nómina');
    }
  };

  const handleExportPain001 = async (batchId: number) => {
    setError(null);
    setOk(null);
    try {
      const res = await mod14FetchJson<{ xml: string; txCount: number; totalControlSum: string }>(
        `/api/v1/hr/payroll-batches/${batchId}/generate-bank-file`,
        { method: 'POST', body: JSON.stringify({ executionDate: postingDate }) }
      );
      setXmlPreview(res.xml);
      setOk(
        `Archivo bancario ISO 20022 pain.001 generado (${res.txCount} pagos, controlSum ${res.totalControlSum}, BtchBookg=true).`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error generando pain.001');
    }
  };

  const handleExportRegulatory = async (batchId: number, format: 'REI_IPS' | 'MTESS_CSV') => {
    setError(null);
    setOk(null);
    try {
      const res = await mod14FetchJson<{
        filename: string;
        content: string;
        rowsCount: number;
        totalIps255Pyg: number;
      }>(`/api/v1/hr/payroll-batches/${batchId}/export-py?format=${format}`);
      setRegulatoryPreview({ filename: res.filename, content: res.content });
      const blob = new Blob([res.content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
      setOk(
        `Exportado ${res.filename} (${res.rowsCount} registros · Aporte IPS 25,5%: ${fmtMod14Pyg(res.totalIps255Pyg)} Gs.).`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error exportando archivo IPS/MTESS');
    }
  };

  const handleRunSettlement = async (dryRun: boolean) => {
    if (!settleEmpId) return;
    setError(null);
    setOk(null);
    try {
      const res = await mod14FetchJson<{
        saved: boolean;
        calculation: Record<string, number>;
        payrollBatch: { batch_code?: string } | null;
      }>(`/api/v1/hr/employees/${settleEmpId}/final-settlement`, {
        method: 'POST',
        body: JSON.stringify({
          terminationDate: settleDate,
          terminationType: settleType,
          workedDaysInFinalMonth: Number(settleWorkedDays || 0),
          unusedAccruedVacationDays: Number(settleVacDays || 0),
          createPayrollBatch: !dryRun,
          dryRun,
        }),
      });
      setSettleResult(res.calculation);
      setOk(
        dryRun
          ? `Simulación de liquidación final calculada (Neto: ${fmtMod14Pyg(res.calculation.netSettlementPyg)} Gs.).`
          : `Liquidación final guardada y lote '${String(res.payrollBatch?.batch_code ?? 'LIQ')}' preparado para contabilizar.`
      );
      if (!dryRun) await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error calculando liquidación final');
    }
  };

  return (
    <div className="space-y-4">
      <Mod14Notice error={error} ok={ok} />

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#6E8B14]" />
            <span>Liquidación de nómina</span>
          </h2>
          <span className="text-[12px] text-[var(--studio-muted)] tabular-nums">
            SML Gs. 3.044.000 · IPS 9% / 16,5% · Bonif. Familiar Gs. 152.200/hijo
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <div>
            <label htmlFor="py-year" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Año
            </label>
            <input
              id="py-year"
              type="number"
              value={periodYear}
              onChange={(e) => setPeriodYear(Number(e.target.value))}
              className={`${MOD14_INPUT} tabular-nums`}
            />
          </div>
          <div>
            <label htmlFor="py-month" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Mes
            </label>
            <input
              id="py-month"
              type="number"
              min={1}
              max={12}
              value={periodMonth}
              onChange={(e) => setPeriodMonth(Number(e.target.value))}
              className={`${MOD14_INPUT} tabular-nums`}
            />
          </div>
          <div>
            <label htmlFor="py-type" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Tipo Liquidación
            </label>
            <select
              id="py-type"
              value={payrollType}
              onChange={(e) => setPayrollType(e.target.value as 'REGULAR' | 'BONUS_AGUINALDO')}
              className={MOD14_INPUT}
            >
              <option value="REGULAR">Regular Mensual + IPS</option>
              <option value="BONUS_AGUINALDO">Aguinaldo Legal (1/12)</option>
            </select>
          </div>
          <div>
            <label htmlFor="pay-code" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Código Lote
            </label>
            <input id="pay-code" value={batchCode} onChange={(e) => setBatchCode(e.target.value)} className={MOD14_INPUT} />
          </div>
          <div>
            <label htmlFor="pay-date" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Fecha Contable
            </label>
            <input id="pay-date" type="date" value={postingDate} onChange={(e) => setPostingDate(e.target.value)} className={`${MOD14_INPUT} tabular-nums`} />
          </div>
          <button
            type="button"
            onClick={() => void handleGeneratePyPayroll()}
            className={`${MOD14_BTN_PRIMARY} min-h-[40px] justify-center`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Liquidar Nómina PY</span>
          </button>
        </div>

        {payrollType === 'REGULAR' && (
          <label className="inline-flex items-center gap-2 text-[12px] text-[var(--studio-body)] cursor-pointer">
            <input
              type="checkbox"
              checked={includeAguinaldoProvision}
              onChange={(e) => setIncludeAguinaldoProvision(e.target.checked)}
            />
            <span>Provisionar Aguinaldo mensual (1/12) en cuentas 5.1.02.003 / 2.1.03.004</span>
          </label>
        )}

        {lastTotals && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2">
            <div className="p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[11px] text-[var(--studio-muted)]">Base Imponible IPS</div>
              <div className="text-[13.5px] font-bold text-[var(--studio-ink)] tabular-nums">
                {fmtMod14Pyg(lastTotals.totalTaxablePyg)} Gs.
              </div>
            </div>
            <div className="p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[11px] text-[var(--studio-muted)]">IPS Obrero (9%)</div>
              <div className="text-[13.5px] font-bold text-[var(--studio-ink)] tabular-nums">
                {fmtMod14Pyg(lastTotals.totalIpsEmployee9Pyg)} Gs.
              </div>
            </div>
            <div className="p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[11px] text-[var(--studio-muted)]">IPS Patronal (16,5%)</div>
              <div className="text-[13.5px] font-bold text-[var(--studio-ink)] tabular-nums">
                {fmtMod14Pyg(lastTotals.totalIpsEmployer165Pyg)} Gs.
              </div>
            </div>
            <div className="p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[11px] text-[var(--studio-muted)]">Bonificación Familiar</div>
              <div className="text-[13.5px] font-bold text-[var(--studio-ink)] tabular-nums">
                {fmtMod14Pyg(lastTotals.totalFamilyBonusPyg)} Gs.
              </div>
            </div>
            <div className="p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[11px] text-[var(--studio-muted)]">Neto a Pagar</div>
              <div className="text-[13.5px] font-bold text-[#6E8B14] dark:text-[#B4D927] tabular-nums">
                {fmtMod14Pyg(lastTotals.totalNetPayablePyg)} Gs.
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
          Lotes de nómina ({batches.length})
        </h2>
        <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
          <table className="w-full text-left text-[12.5px]">
            <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
              <tr>
                <th className="px-3 py-2 font-semibold">Código Lote</th>
                <th className="px-3 py-2 font-semibold">Tipo / Fecha</th>
                <th className="px-3 py-2 font-semibold">Haberes Brutos</th>
                <th className="px-3 py-2 font-semibold">Deducciones</th>
                <th className="px-3 py-2 font-semibold">Neto a Pagar</th>
                <th className="px-3 py-2 font-semibold">Estado / Asiento</th>
                <th className="px-3 py-2 font-semibold">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--studio-border)]">
              {batches.map((b) => {
                const bid = Number(b.payroll_batch_id);
                const st = String(b.status);
                const slips = (Array.isArray(b.pySlips) ? b.pySlips : []) as PyPayrollSlipDto[];
                return (
                  <tr key={bid}>
                    <td className="px-3 py-2 font-mono font-semibold text-[var(--studio-ink)]">{String(b.batch_code)}</td>
                    <td className="px-3 py-2 text-[12px] tabular-nums">
                      {String(b.payroll_type ?? 'REGULAR')} · {String(b.posting_date)}
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums">{fmtMod14Pyg(b.total_gross_lc as string)} Gs.</td>
                    <td className="px-3 py-2 font-mono tabular-nums">{fmtMod14Pyg(b.total_deductions_lc as string)} Gs.</td>
                    <td className="px-3 py-2 font-mono font-bold text-[var(--studio-ink)] tabular-nums">
                      {fmtMod14Pyg(b.total_net_payable_lc as string)} Gs.
                    </td>
                    <td className="px-3 py-2 text-[12px] tabular-nums">
                      {st}
                      {b.journal_trans_id ? ` (Asiento #${String(b.journal_trans_id)})` : ''}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1.5">
                        {st === 'DRAFT' && (
                          <button
                            type="button"
                            onClick={() => void handlePostBatch(bid)}
                            className="px-2.5 py-1 rounded-[6px] bg-[#6E8B14] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FileCheck2 className="w-3 h-3" />
                            <span>Contabilizar 5D</span>
                          </button>
                        )}
                        {slips.length > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => setActiveSlips(slips)}
                              className={MOD14_BTN_SECONDARY + ' !px-2.5 !text-[11px]'}
                            >
                              <span>Recibos ({slips.length})</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleExportRegulatory(bid, 'REI_IPS')}
                              className={MOD14_BTN_SECONDARY + ' !px-2.5 !text-[11px]'}
                            >
                              <Download className="w-3 h-3" />
                              <span>REI IPS (.txt)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleExportRegulatory(bid, 'MTESS_CSV')}
                              className={MOD14_BTN_SECONDARY + ' !px-2.5 !text-[11px]'}
                            >
                              <Download className="w-3 h-3" />
                              <span>MTESS (.csv)</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleExportPain001(bid)}
                          className={MOD14_BTN_SECONDARY + ' !px-2.5 !text-[11px]'}
                        >
                          <Download className="w-3 h-3" />
                          <span>XML pain.001</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {batches.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-[12.5px] text-[var(--studio-muted)]">
                    Ejecutá la liquidación Paraguay 2026 para generar recibos, asiento contable y archivos IPS/MTESS.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {activeSlips.length > 0 && (
          <div className="space-y-2 pt-2">
            <h3 className="text-[13px] font-bold text-[var(--studio-ink)]">
              Detalle de Recibos Individuales ({activeSlips.length})
            </h3>
            <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
              <table className="w-full text-left text-[12px]">
                <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                  <tr>
                    <th className="px-2.5 py-2 font-semibold">Empleado</th>
                    <th className="px-2.5 py-2 font-semibold">Días</th>
                    <th className="px-2.5 py-2 font-semibold">Salario Base</th>
                    <th className="px-2.5 py-2 font-semibold">Horas Extra</th>
                    <th className="px-2.5 py-2 font-semibold">Bonif. Fam.</th>
                    <th className="px-2.5 py-2 font-semibold">IPS 9%</th>
                    <th className="px-2.5 py-2 font-semibold">IPS Pat. 16,5%</th>
                    <th className="px-2.5 py-2 font-semibold">Neto Gs.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--studio-border)] tabular-nums">
                  {activeSlips.map((s) => (
                    <tr key={`${s.periodYyyymm}-${s.employeeId}`}>
                      <td className="px-2.5 py-1.5 font-medium text-[var(--studio-ink)]">
                        <span className="font-mono text-[11px] text-[var(--studio-muted)] mr-1.5">{s.empCode}</span>
                        {s.fullName}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono">{s.workedDays}</td>
                      <td className="px-2.5 py-1.5 font-mono">{fmtMod14Pyg(s.baseSalaryPyg)}</td>
                      <td className="px-2.5 py-1.5 font-mono">{fmtMod14Pyg(s.overtime50Pyg + s.overtime100Pyg)}</td>
                      <td className="px-2.5 py-1.5 font-mono">{fmtMod14Pyg(s.familyBonusPyg)}</td>
                      <td className="px-2.5 py-1.5 font-mono">{fmtMod14Pyg(s.ipsEmployee9Pyg)}</td>
                      <td className="px-2.5 py-1.5 font-mono">{fmtMod14Pyg(s.ipsEmployer165Pyg)}</td>
                      <td className="px-2.5 py-1.5 font-mono font-bold text-[var(--studio-ink)]">
                        {fmtMod14Pyg(s.netPayablePyg)} Gs.
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {regulatoryPreview && (
          <div className="space-y-1.5 pt-2">
            <h3 className="text-[13px] font-bold text-[var(--studio-ink)]">
              Vista previa archivo oficial: {regulatoryPreview.filename}
            </h3>
            <pre className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11.5px] font-mono overflow-x-auto max-h-[220px] text-[var(--studio-body)]">
              {regulatoryPreview.content}
            </pre>
          </div>
        )}

        {xmlPreview && (
          <div className="space-y-1.5 pt-2">
            <h3 className="text-[13px] font-bold text-[var(--studio-ink)]">
              Vista previa de pago bancario
            </h3>
            <pre className="p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11.5px] font-mono overflow-x-auto max-h-[240px] text-[var(--studio-body)]">
              {xmlPreview}
            </pre>
          </div>
        )}
      </section>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <button
          type="button"
          onClick={() => setShowSettlement((v) => !v)}
          className="w-full flex items-center justify-between text-left cursor-pointer"
        >
          <span className="text-[14.5px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[#6E8B14]" />
            <span>Simulador y Liquidación Final de Haberes (Código del Trabajo PY)</span>
          </span>
          {showSettlement ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showSettlement && (
          <div className="space-y-3 pt-2 border-t border-[var(--studio-border)]">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div>
                <label htmlFor="stl-emp" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Colaborador
                </label>
                <select
                  id="stl-emp"
                  value={settleEmpId}
                  onChange={(e) => setSettleEmpId(e.target.value)}
                  className={MOD14_INPUT}
                >
                  {employees.map((e) => (
                    <option key={e.employeeId} value={e.employeeId}>
                      {e.empCode} — {e.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="stl-date" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Fecha Egreso
                </label>
                <input id="stl-date" type="date" value={settleDate} onChange={(e) => setSettleDate(e.target.value)} className={`${MOD14_INPUT} tabular-nums`} />
              </div>
              <div>
                <label htmlFor="stl-type" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Causal Legal
                </label>
                <select
                  id="stl-type"
                  value={settleType}
                  onChange={(e) => setSettleType(e.target.value as typeof settleType)}
                  className={MOD14_INPUT}
                >
                  <option value="DISMISSAL_UNJUSTIFIED">Despido Injustificado (Preaviso + Indem.)</option>
                  <option value="RESIGNATION">Renuncia Voluntaria</option>
                  <option value="MUTUAL_AGREEMENT">Mutuo Acuerdo</option>
                  <option value="DISMISSAL_JUSTIFIED">Despido con Causa Justificada</option>
                </select>
              </div>
              <div>
                <label htmlFor="stl-days" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Días Último Mes / Vac. Pend.
                </label>
                <div className="flex gap-2">
                  <input aria-label="Días trabajados último mes" type="number" value={settleWorkedDays} onChange={(e) => setSettleWorkedDays(e.target.value)} className={`${MOD14_INPUT} tabular-nums`} />
                  <input aria-label="Días vacaciones causadas pendientes" type="number" value={settleVacDays} onChange={(e) => setSettleVacDays(e.target.value)} className={`${MOD14_INPUT} tabular-nums`} />
                </div>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => void handleRunSettlement(true)} className={`${MOD14_BTN_SECONDARY} min-h-[40px]`}>
                  <span>Simular</span>
                </button>
                <button type="button" onClick={() => void handleRunSettlement(false)} className={`${MOD14_BTN_PRIMARY} min-h-[40px]`}>
                  <span>Guardar Finiquito</span>
                </button>
              </div>
            </div>

            {settleResult && (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-[12px] tabular-nums">
                <div className="p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
                  <div className="text-[var(--studio-muted)]">Salario Último Mes</div>
                  <div className="font-mono font-semibold">{fmtMod14Pyg(settleResult.finalMonthSalaryPyg as number)} Gs.</div>
                </div>
                <div className="p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
                  <div className="text-[var(--studio-muted)]">Preaviso ({String(settleResult.preavisoDays)}d)</div>
                  <div className="font-mono font-semibold">{fmtMod14Pyg(settleResult.preavisoPyg as number)} Gs.</div>
                </div>
                <div className="p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
                  <div className="text-[var(--studio-muted)]">Indemnización ({String(settleResult.indemnizacionDays)}d)</div>
                  <div className="font-mono font-semibold">{fmtMod14Pyg(settleResult.indemnizacionPyg as number)} Gs.</div>
                </div>
                <div className="p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
                  <div className="text-[var(--studio-muted)]">Vacaciones Causadas/Prop.</div>
                  <div className="font-mono font-semibold">
                    {fmtMod14Pyg(Number(settleResult.vacationsCausedPyg ?? 0) + Number(settleResult.vacationsProportionalPyg ?? 0))} Gs.
                  </div>
                </div>
                <div className="p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
                  <div className="text-[var(--studio-muted)]">Aguinaldo Prop.</div>
                  <div className="font-mono font-semibold">{fmtMod14Pyg(settleResult.aguinaldoProportionalPyg as number)} Gs.</div>
                </div>
                <div className="p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)]">
                  <div className="text-[var(--studio-muted)]">Neto Finiquito (-IPS 9%)</div>
                  <div className="font-mono font-bold text-[#6E8B14] dark:text-[#B4D927]">{fmtMod14Pyg(settleResult.netSettlementPyg as number)} Gs.</div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

export function Mod14ReportsView() {
  const [reportKey, setReportKey] = useState<
    'employee-list' | 'phone-book' | 'absences' | 'timesheet-utilization' | 'headcount-turnover'
  >('timesheet-utilization');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState<string | null>(null);

  const runReport = useCallback(async (key: typeof reportKey) => {
    setError(null);
    try {
      const res = await mod14FetchJson<{ rows: Array<Record<string, unknown>> }>(
        `/api/v1/hr/reports/${key}`
      );
      setRows(res.rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando informe');
    }
  }, []);

  useEffect(() => {
    void runReport(reportKey);
  }, [reportKey, runReport]);

  const cols = rows.length > 0 ? Object.keys(rows[0]).filter((k) => k !== 'personalData' && k !== 'financialData' && k !== 'roles' && k !== 'teams') : [];

  return (
    <div className="space-y-4">
      <Mod14Notice error={error} ok={null} />

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-wrap gap-2">
        {(
          [
            ['employee-list', 'Lista de Empleados'],
            ['phone-book', 'Directorio Corporativo (Sin PII)'],
            ['absences', 'Ausencias y Vacaciones'],
            ['timesheet-utilization', 'Utilización Time Sheets'],
            ['headcount-turnover', 'Dotación y Rotación'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setReportKey(k)}
            className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold border cursor-pointer transition-colors ${
              reportKey === k
                ? 'studio-pill-active'
                : 'border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
          Resultados ({rows.length} filas)
        </h2>
        <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
          <table className="w-full text-left text-[12px]">
            <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
              <tr>
                {cols.map((c) => (
                  <th key={c} className="px-3 py-2 font-semibold whitespace-nowrap">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--studio-border)]">
              {rows.map((r, i) => (
                <tr key={i}>
                  {cols.map((c) => (
                    <td key={c} className="px-3 py-2 font-mono text-[11.5px] whitespace-nowrap">
                      {r[c] === null || r[c] === undefined ? '—' : String(r[c])}
                    </td>
                  ))}
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td className="px-3 py-6 text-center text-[var(--studio-muted)]">
                    Sin filas para este informe.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
