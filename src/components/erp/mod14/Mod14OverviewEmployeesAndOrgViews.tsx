'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarPlus,
  LayoutGrid,
  List,
  Lock,
  Network,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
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

interface HrEmployeeDto {
  employeeId: number;
  empCode: string;
  firstName: string;
  lastName: string;
  fullName: string;
  jobTitle: string | null;
  departmentId: number | null;
  departmentName: string | null;
  positionId: number | null;
  positionName: string | null;
  managerEmpId: number | null;
  workEmail: string | null;
  mobilePhone: string | null;
  workCity: string | null;
  isActive: boolean;
  isAnonymized: boolean;
  roles: string[];
  teams: Array<{ teamId: number; teamCode: string; teamName: string; roleInTeam: string }>;
  startDate?: string;
  statusCode?: string | null;
  statusName?: string | null;
  annualVacationDaysQuota?: string;
  dim1Code?: string | null;
  personalData?: {
    nationalId: string | null;
    birthDate: string | null;
    maritalStatus: string | null;
    personalEmail: string | null;
  };
  financialData?: {
    salaryAmount: string;
    salaryCurrency: string;
    salaryUnit: string;
    employeeCostAmount: string;
    employeeCostUnit: string;
    bankCode: string | null;
    bankAccount: string | null;
  };
}

interface OrgChartNode {
  employeeId: number;
  empCode: string;
  fullName: string;
  jobTitle: string | null;
  departmentName: string | null;
  managerEmpId: number | null;
  isActive: boolean;
  subordinates: OrgChartNode[];
}

export function Mod14OverviewHub() {
  const [overview, setOverview] = useState<Mod14OverviewData | null>(null);
  const [activeCatalog, setActiveCatalog] = useState<
    | 'positions'
    | 'statuses'
    | 'termination-reasons'
    | 'education-types'
    | 'roles'
    | 'teams'
    | 'absence-types'
    | 'timesheet-activities'
  >('positions');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [costMultiplier, setCostMultiplier] = useState('1.50');
  const [holidayDate, setHolidayDate] = useState(() => `${new Date().getFullYear()}-12-08`);
  const [holidayDesc, setHolidayDesc] = useState('Día de la Virgen de Caacupé');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const data = await mod14FetchJson<Mod14OverviewData>('/api/v1/hr/overview');
      setOverview(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando Centro RRHH');
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSaveCatalogItem = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setSaving(true);
    setError(null);
    setOk(null);
    try {
      await mod14FetchJson(`/api/v1/hr/setup/${activeCatalog}`, {
        method: 'POST',
        body: JSON.stringify({ code, name, description, costMultiplier }),
      });
      setCode('');
      setName('');
      setDescription('');
      setOk(`Registro '${code}' guardado en catálogo '${activeCatalog}'.`);
      await loadOverview();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar en catálogo');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveHoliday = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setSaving(true);
    setError(null);
    setOk(null);
    try {
      await mod14FetchJson('/api/v1/hr/setup/holidays', {
        method: 'POST',
        body: JSON.stringify({ holidayDate, description: holidayDesc }),
      });
      setOk(`Feriado ${holidayDate} registrado para descuento automático en vacaciones.`);
      await loadOverview();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar feriado');
    } finally {
      setSaving(false);
    }
  };

  const catalogRows: Array<Record<string, unknown>> = overview
    ? ((
        {
          positions: overview.positions,
          statuses: overview.statuses,
          'termination-reasons': overview.terminationReasons,
          'education-types': overview.educationTypes,
          roles: overview.roles,
          teams: overview.teams,
          'absence-types': overview.absenceTypes,
          'timesheet-activities': overview.timesheetActivities,
        }[activeCatalog] ?? []
      ) as Array<Record<string, unknown>>)
    : [];

  return (
    <div className="space-y-4">
      <Mod14Notice error={error} ok={ok} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="studio-card rounded-[12px] p-3.5 border border-[var(--studio-border)]">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Dotación Activa</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] mt-1">
            {overview?.kpis.activeEmployees ?? 0} / {overview?.kpis.totalEmployees ?? 0}
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] mt-0.5">
            Anonimizados GDPR: {overview?.kpis.anonymizedEmployees ?? 0}
          </p>
        </div>

        <div className="studio-card rounded-[12px] p-3.5 border border-[var(--studio-border)]">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Ausencias y Vacaciones</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] mt-1">
            {overview?.kpis.pendingAbsences ?? 0} pendientes
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] mt-0.5">
            Aprobadas: {overview?.kpis.approvedAbsences ?? 0}
          </p>
        </div>

        <div className="studio-card rounded-[12px] p-3.5 border border-[var(--studio-border)]">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Horas Aprobadas</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] mt-1">
            {fmtMod14Num(overview?.kpis.approvedWorkHours)} h
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] mt-0.5">
            Facturables: {fmtMod14Num(overview?.kpis.approvedBillableHours)} h
          </p>
        </div>

        <div className="studio-card rounded-[12px] p-3.5 border border-[var(--studio-border)]">
          <p className="text-[12px] text-[var(--studio-muted)] font-medium">Nómina Contabilizada</p>
          <p className="text-[20px] font-bold text-[var(--studio-ink)] mt-1">
            {fmtMod14Pyg(overview?.kpis.totalPostedNetLc)} Gs.
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] mt-0.5">
            Lotes: {overview?.kpis.postedPayrollBatches ?? 0} / {overview?.kpis.totalPayrollBatches ?? 0}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                Catálogos de RRHH
              </h2>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Cargos, estados laborales, motivos de baja, roles, equipos y actividades.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['positions', 'Cargos'],
                  ['statuses', 'Estados'],
                  ['termination-reasons', 'Motivos Baja'],
                  ['education-types', 'Formación'],
                  ['roles', 'Roles'],
                  ['teams', 'Equipos'],
                  ['absence-types', 'Ausencias'],
                  ['timesheet-activities', 'Actividades'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setActiveCatalog(k)}
                  className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold border cursor-pointer transition-colors ${
                    activeCatalog === k
                      ? 'studio-pill-active'
                      : 'border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSaveCatalogItem} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
            <div>
              <label htmlFor="mod14-cat-code" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Código
              </label>
              <input
                id="mod14-cat-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Ej. POS-SUP"
                required
                className={MOD14_INPUT}
              />
            </div>
            <div>
              <label htmlFor="mod14-cat-name" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Nombre / Descripción
              </label>
              <input
                id="mod14-cat-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nombre del elemento"
                required
                className={MOD14_INPUT}
              />
            </div>
            <div>
              <label htmlFor="mod14-cat-extra" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                {activeCatalog === 'timesheet-activities' ? 'Multiplicador Costo' : 'Observación'}
              </label>
              {activeCatalog === 'timesheet-activities' ? (
                <input
                  id="mod14-cat-extra"
                  value={costMultiplier}
                  onChange={(e) => setCostMultiplier(e.target.value)}
                  placeholder="1.50"
                  className={MOD14_INPUT}
                />
              ) : (
                <input
                  id="mod14-cat-extra"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Opcional"
                  className={MOD14_INPUT}
                />
              )}
            </div>
            <div className="flex items-end">
              <button type="submit" disabled={saving} className={MOD14_BTN_PRIMARY + ' w-full justify-center'}>
                <Plus className="w-3.5 h-3.5" />
                <span>Guardar</span>
              </button>
            </div>
          </form>

          <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
            <table className="w-full text-left text-[12.5px]">
              <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Código</th>
                  <th className="px-3 py-2 font-semibold">Nombre</th>
                  <th className="px-3 py-2 font-semibold">Detalle / Atributo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)]">
                {catalogRows.map((row, idx) => {
                  const rCode = String(row.code ?? row.role_code ?? row.team_code ?? '');
                  const rName = String(row.name ?? row.role_name ?? row.team_name ?? '');
                  const detail =
                    row.cost_multiplier !== undefined
                      ? `Multiplicador ${Number(row.cost_multiplier).toFixed(2)}x`
                      : row.deducts_annual_quota !== undefined
                        ? row.deducts_annual_quota
                          ? 'Descuenta saldo vacacional'
                          : 'No descuenta saldo'
                        : row.is_active_employment !== undefined
                          ? row.is_active_employment
                            ? 'Relación laboral activa'
                            : 'Baja / Inactivo'
                          : String(row.description ?? 'Activo');
                  return (
                    <tr key={`${rCode}-${idx}`}>
                      <td className="px-3 py-2 font-mono text-[12px] text-[var(--studio-ink)]">{rCode}</td>
                      <td className="px-3 py-2 font-medium text-[var(--studio-ink)]">{rName}</td>
                      <td className="px-3 py-2 text-[var(--studio-body)]">{detail}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div>
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Calendario de Feriados
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Descontados automáticamente al calcular días hábiles de vacaciones
            </p>
          </div>
          <form onSubmit={handleSaveHoliday} className="space-y-2.5">
            <div>
              <label htmlFor="mod14-hol-date" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Fecha del Feriado
              </label>
              <input
                id="mod14-hol-date"
                type="date"
                value={holidayDate}
                onChange={(e) => setHolidayDate(e.target.value)}
                required
                className={MOD14_INPUT}
              />
            </div>
            <div>
              <label htmlFor="mod14-hol-desc" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Motivo / Feriado Nacional
              </label>
              <input
                id="mod14-hol-desc"
                value={holidayDesc}
                onChange={(e) => setHolidayDesc(e.target.value)}
                required
                className={MOD14_INPUT}
              />
            </div>
            <button type="submit" disabled={saving} className={MOD14_BTN_SECONDARY + ' w-full justify-center'}>
              <CalendarPlus className="w-3.5 h-3.5" />
              <span>Registrar Feriado</span>
            </button>
          </form>

          <div className="space-y-1.5 pt-2 border-t border-[var(--studio-border)] max-h-[240px] overflow-y-auto">
            {(overview?.holidays ?? []).length === 0 ? (
              <p className="text-[12px] text-[var(--studio-muted)]">Sin feriados cargados aún.</p>
            ) : (
              (overview?.holidays ?? []).map((h) => (
                <div
                  key={h.holiday_id}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] text-[12px]"
                >
                  <span className="font-mono font-semibold text-[var(--studio-ink)]">{h.holiday_date}</span>
                  <span className="text-[var(--studio-body)] truncate ml-2">{h.description}</span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

export function Mod14EmployeesView() {
  const [overview, setOverview] = useState<Mod14OverviewData | null>(null);
  const [employees, setEmployees] = useState<HrEmployeeDto[]>([]);
  const [selectedEmp, setSelectedEmp] = useState<HrEmployeeDto | null>(null);
  const [viewMode, setViewMode] = useState<'CARDS' | 'TABLE'>('CARDS');
  const [localSearch, setLocalSearch] = useState('');
  const [odataFilter, setOdataFilter] = useState('');
  const [empCode, setEmpCode] = useState('EMP-0050');
  const [firstName, setFirstName] = useState('Sofía');
  const [lastName, setLastName] = useState('Giménez');
  const [jobTitle, setJobTitle] = useState('Especialista de Soporte Campo');
  const [nationalId, setNationalId] = useState('4850120');
  const [salaryAmount, setSalaryAmount] = useState('7800000');
  const [costAmount, setCostAmount] = useState('68000');
  const [bankAccount, setBankAccount] = useState('700891220');
  const [dim1Code, setDim1Code] = useState('ADM');
  const [managerEmpId, setManagerEmpId] = useState('');
  const [offboardReassignId, setOffboardReassignId] = useState('');
  const [offboardReport, setOffboardReport] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const ov = await mod14FetchJson<Mod14OverviewData>('/api/v1/hr/overview');
      setOverview(ov);

      const qs = odataFilter.trim()
        ? `?$filter=${encodeURIComponent(odataFilter.trim())}`
        : '';
      const res = await mod14FetchJson<{ employees: HrEmployeeDto[] }>(
        `/api/v1/hr/employees${qs}`
      );
      setEmployees(res.employees);
      setSelectedEmp((prev) =>
        prev
          ? res.employees.find((e) => e.employeeId === prev.employeeId) ?? res.employees[0] ?? null
          : res.employees[0] ?? null
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error consultando empleados');
    }
  }, [odataFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateEmployee = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const created = await mod14FetchJson<{ employee: HrEmployeeDto }>('/api/v1/hr/employees', {
        method: 'POST',
        body: JSON.stringify({
          empCode,
          firstName,
          lastName,
          jobTitle,
          departmentId: overview?.departments[0]?.department_id ?? null,
          managerEmpId: managerEmpId ? Number(managerEmpId) : null,
          startDate: new Date().toISOString().slice(0, 10),
          dim1Code,
          roleCodes: ['TECHNICIAN'],
          personalData: { nationalId, citizenshipCountry: 'PY' },
          financialData: {
            salaryAmount,
            salaryCurrency: 'PYG',
            salaryUnit: 'MONTHLY',
            employeeCostAmount: costAmount,
            employeeCostCurrency: 'PYG',
            employeeCostUnit: 'HOURLY',
            bankCountryCode: 'PY',
            bankCode: 'ITAU',
            bankAccount,
          },
        }),
      });
      setOk(
        `Empleado ${created.employee.fullName} (${created.employee.empCode}) registrado con cifrado PII AES-256-GCM.`
      );
      await loadData();
      setSelectedEmp(created.employee);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar empleado');
    } finally {
      setBusy(false);
    }
  };

  const handleOffboard = async (emp: HrEmployeeDto) => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await mod14FetchJson<Record<string, unknown>>(
        `/api/v1/hr/employees/${emp.employeeId}/offboard`,
        {
          method: 'POST',
          body: JSON.stringify({
            terminationDate: new Date().toISOString().slice(0, 10),
            terminationReasonCode: 'VOLUNTARY_RESIGN',
            deactivateLinkedUser: true,
            reassignSubordinatesToEmpId: offboardReassignId ? Number(offboardReassignId) : null,
          }),
        }
      );
      setOffboardReport(res);
      setOk(`Desvinculación completada para ${emp.fullName} con auditoría de pendientes.`);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error en desvinculación');
    } finally {
      setBusy(false);
    }
  };

  const handleAnonymize = async (emp: HrEmployeeDto) => {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await mod14FetchJson(`/api/v1/hr/employees/${emp.employeeId}/offboard`, {
        method: 'POST',
        body: JSON.stringify({ action: 'anonymize' }),
      });
      setOk(`Legajo #${emp.employeeId} anonimizado conforme a política GDPR/LGPD.`);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error anonimizando');
    } finally {
      setBusy(false);
    }
  };

  const filteredEmployees = employees.filter((emp) => {
    const q = localSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      emp.fullName.toLowerCase().includes(q) ||
      emp.empCode.toLowerCase().includes(q) ||
      (emp.jobTitle ?? '').toLowerCase().includes(q) ||
      (emp.departmentName ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <Mod14Notice error={error} ok={ok} />

      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="mod14-local-search" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Buscar colaborador
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute left-3 top-3" />
              <input
                id="mod14-local-search"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder="Nombre, código, cargo o área..."
                className={`${MOD14_INPUT} pl-8 min-w-[240px]`}
              />
            </div>
          </div>
          <div>
            <label htmlFor="mod14-odata-filter" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
              Filtro avanzado ($filter)
            </label>
            <input
              id="mod14-odata-filter"
              value={odataFilter}
              onChange={(e) => setOdataFilter(e.target.value)}
              placeholder="Ej. contains(fullName, 'Carlos')"
              className={MOD14_INPUT + ' min-w-[230px]'}
            />
          </div>
          <button type="button" onClick={() => void loadData()} className={MOD14_BTN_SECONDARY}>
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Consultar</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[9px] border border-[var(--studio-border)] p-0.5 bg-[var(--studio-surface)]">
            <button
              type="button"
              onClick={() => setViewMode('CARDS')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[12px] font-semibold cursor-pointer ${
                viewMode === 'CARDS' ? 'bg-[#6E8B14] text-white' : 'text-[var(--studio-muted)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Tarjetas</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('TABLE')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[12px] font-semibold cursor-pointer ${
                viewMode === 'TABLE' ? 'bg-[#6E8B14] text-white' : 'text-[var(--studio-muted)]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Tabla</span>
            </button>
          </div>
          <div className="flex items-center gap-1.5 text-[12px] text-[var(--studio-muted)]">
            <Lock className="w-3.5 h-3.5 text-[#556D10]" />
            <span>PII cifrada AES-256-GCM</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="xl:col-span-2 studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Colaboradores y Legajos ({filteredEmployees.length})
          </h2>

          {viewMode === 'CARDS' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredEmployees.map((emp) => {
                const selected = selectedEmp?.employeeId === emp.employeeId;
                const initials = `${emp.firstName?.[0] ?? ''}${emp.lastName?.[0] ?? ''}`.toUpperCase() || 'EM';
                return (
                  <button
                    key={emp.employeeId}
                    type="button"
                    onClick={() => setSelectedEmp(emp)}
                    className={`text-left rounded-[12px] p-3.5 border transition-colors cursor-pointer space-y-2 ${
                      selected
                        ? 'border-[#6E8B14] bg-[#556D10]/8'
                        : 'border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14]/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-[#143D2E] text-white text-[12px] font-bold flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-[13.5px] text-[var(--studio-ink)] truncate">
                            {emp.fullName}
                          </p>
                          <p className="text-[11.5px] text-[var(--studio-muted)] truncate">
                            {emp.jobTitle ?? 'Sin cargo asignado'}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-[6px] text-[10.5px] font-semibold border shrink-0 ${
                          emp.isAnonymized
                            ? 'border-[var(--studio-border)] text-[var(--studio-muted)]'
                            : emp.isActive
                              ? 'border-[#556D10]/40 bg-[#556D10]/10 text-[#3B4D0B] dark:text-[#D9F99D]'
                              : 'border-[#B42318]/40 bg-[#B42318]/10 text-[#B42318] dark:text-[#FCA5A5]'
                        }`}
                      >
                        {emp.isAnonymized ? 'Anonimizado' : emp.isActive ? 'Activo' : 'Baja'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--studio-border)]/70 text-[11.5px]">
                      <span className="font-mono text-[var(--studio-muted)]">
                        {emp.empCode}
                        {emp.departmentName ? ` · ${emp.departmentName}` : ''}
                      </span>
                      <span className="tabular-nums font-semibold text-[var(--studio-ink)]">
                        {emp.financialData
                          ? `Gs. ${fmtMod14Pyg(emp.financialData.salaryAmount)}`
                          : 'Salario restringido'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="overflow-x-auto border border-[var(--studio-border)] rounded-[10px]">
              <table className="w-full text-left text-[12.5px]">
                <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)] border-b border-[var(--studio-border)]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Código</th>
                    <th className="px-3 py-2 font-semibold">Nombre Completo</th>
                    <th className="px-3 py-2 font-semibold">Cargo / Depto</th>
                    <th className="px-3 py-2 font-semibold">Cédula</th>
                    <th className="px-3 py-2 font-semibold">Salario / Costo Hora</th>
                    <th className="px-3 py-2 font-semibold">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--studio-border)]">
                  {filteredEmployees.map((emp) => {
                    const selected = selectedEmp?.employeeId === emp.employeeId;
                    return (
                      <tr
                        key={emp.employeeId}
                        tabIndex={0}
                        role="button"
                        onClick={() => setSelectedEmp(emp)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedEmp(emp);
                          }
                        }}
                        className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6E8B14] ${
                          selected ? 'bg-[#556D10]/10' : 'hover:bg-[var(--studio-elevated)]/60'
                        }`}
                      >
                        <td className="px-3 py-2 font-mono text-[12px]">{emp.empCode}</td>
                        <td className="px-3 py-2 font-semibold text-[var(--studio-ink)]">{emp.fullName}</td>
                        <td className="px-3 py-2 text-[var(--studio-body)]">
                          {emp.jobTitle ?? '—'}
                          {emp.departmentName ? ` · ${emp.departmentName}` : ''}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-[12px]">
                          {emp.personalData ? emp.personalData.nationalId ?? '—' : 'Restringido'}
                        </td>
                        <td className="px-3 py-2 tabular-nums text-[12px]">
                          {emp.financialData
                            ? `${fmtMod14Pyg(emp.financialData.salaryAmount)} / ${fmtMod14Pyg(emp.financialData.employeeCostAmount)} h`
                            : 'Restringido'}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border ${
                              emp.isAnonymized
                                ? 'border-[var(--studio-border)] text-[var(--studio-muted)]'
                                : emp.isActive
                                  ? 'border-[#556D10]/40 bg-[#556D10]/10 text-[#3B4D0B] dark:text-[#D9F99D]'
                                  : 'border-[#B42318]/40 bg-[#B42318]/10 text-[#B42318] dark:text-[#FCA5A5]'
                            }`}
                          >
                            {emp.isAnonymized ? 'Anonimizado' : emp.isActive ? 'Activo' : 'Baja'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {selectedEmp && (
            <div className="rounded-[12px] p-3.5 border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-bold text-[var(--studio-ink)]">
                    Legajo #{selectedEmp.employeeId} — {selectedEmp.fullName}
                  </h3>
                  <p className="text-[12px] text-[var(--studio-muted)]">
                    Correo: {selectedEmp.workEmail ?? '—'} · Roles:{' '}
                    {selectedEmp.roles.length ? selectedEmp.roles.join(', ') : 'Estándar'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Reasignar subordinados al desvincular"
                    value={offboardReassignId}
                    onChange={(e) => setOffboardReassignId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[16px] sm:text-[12px] text-[var(--studio-ink)]"
                  >
                    <option value="">Sin reasignar subordinados</option>
                    {employees
                      .filter((x) => x.employeeId !== selectedEmp.employeeId && x.isActive)
                      .map((x) => (
                        <option key={x.employeeId} value={String(x.employeeId)}>
                          Reasignar a {x.fullName}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy || !selectedEmp.isActive}
                    onClick={() => void handleOffboard(selectedEmp)}
                    className={MOD14_BTN_DANGER}
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                    <span>Desvincular</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy || selectedEmp.isAnonymized}
                    onClick={() => void handleAnonymize(selectedEmp)}
                    className={MOD14_BTN_SECONDARY}
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Anonimizar GDPR</span>
                  </button>
                </div>
              </div>

              {offboardReport && (
                <pre className="p-2.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11.5px] font-mono overflow-x-auto text-[var(--studio-body)]">
                  {JSON.stringify(offboardReport.openDependencies ?? offboardReport, null, 2)}
                </pre>
              )}
            </div>
          )}
        </section>

        <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Nuevo empleado
          </h2>
          <form onSubmit={handleCreateEmployee} className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="emp-code" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Código
                </label>
                <input id="emp-code" value={empCode} onChange={(e) => setEmpCode(e.target.value)} required className={MOD14_INPUT} />
              </div>
              <div>
                <label htmlFor="emp-dim1" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Dimensión Costo 1
                </label>
                <input id="emp-dim1" value={dim1Code} onChange={(e) => setDim1Code(e.target.value)} className={MOD14_INPUT} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="emp-fn" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Nombres
                </label>
                <input id="emp-fn" value={firstName} onChange={(e) => setFirstName(e.target.value)} required className={MOD14_INPUT} />
              </div>
              <div>
                <label htmlFor="emp-ln" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Apellidos
                </label>
                <input id="emp-ln" value={lastName} onChange={(e) => setLastName(e.target.value)} required className={MOD14_INPUT} />
              </div>
            </div>

            <div>
              <label htmlFor="emp-job" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Cargo
              </label>
              <input id="emp-job" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className={MOD14_INPUT} />
            </div>

            <div>
              <label htmlFor="emp-mgr" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                Jefe Directo
              </label>
              <select
                id="emp-mgr"
                value={managerEmpId}
                onChange={(e) => setManagerEmpId(e.target.value)}
                className={MOD14_INPUT}
              >
                <option value="">Sin jefe superior (Raíz)</option>
                {employees.map((e) => (
                  <option key={e.employeeId} value={String(e.employeeId)}>
                    {e.empCode} — {e.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="emp-ci" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Cédula PII (AES-256)
                </label>
                <input id="emp-ci" value={nationalId} onChange={(e) => setNationalId(e.target.value)} className={MOD14_INPUT} />
              </div>
              <div>
                <label htmlFor="emp-bank" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Cuenta Bancaria
                </label>
                <input id="emp-bank" value={bankAccount} onChange={(e) => setBankAccount(e.target.value)} className={MOD14_INPUT} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="emp-sal" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Salario Mensual (Gs.)
                </label>
                <input id="emp-sal" value={salaryAmount} onChange={(e) => setSalaryAmount(e.target.value)} className={MOD14_INPUT} />
              </div>
              <div>
                <label htmlFor="emp-cost" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Costo Hora Empresa
                </label>
                <input id="emp-cost" value={costAmount} onChange={(e) => setCostAmount(e.target.value)} className={MOD14_INPUT} />
              </div>
            </div>

            <button type="submit" disabled={busy} className={MOD14_BTN_PRIMARY + ' w-full justify-center'}>
              <Plus className="w-3.5 h-3.5" />
              <span>Crear Empleado Cifrado</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}

function OrgTreeBranch({ node, depth = 0 }: { node: OrgChartNode; depth?: number }) {
  return (
    <div className={depth > 0 ? 'pl-5 border-l border-[var(--studio-border)] ml-3 space-y-2' : 'space-y-2'}>
      <div className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-surface)] flex items-center justify-between gap-2">
        <div>
          <p className="text-[13px] font-bold text-[var(--studio-ink)]">
            {node.fullName}{' '}
            <span className="font-mono text-[11.5px] font-normal text-[var(--studio-muted)]">
              ({node.empCode})
            </span>
          </p>
          <p className="text-[12px] text-[var(--studio-body)]">
            {node.jobTitle ?? 'Colaborador'} {node.departmentName ? `· ${node.departmentName}` : ''}
          </p>
        </div>
        <span className="text-[11px] px-2 py-0.5 rounded-[6px] studio-elevated font-semibold text-[var(--studio-muted)]">
          ID #{node.employeeId}
        </span>
      </div>
      {node.subordinates.map((sub) => (
        <OrgTreeBranch key={sub.employeeId} node={sub} depth={depth + 1} />
      ))}
    </div>
  );
}

export function Mod14OrgChartView() {
  const [tree, setTree] = useState<OrgChartNode[]>([]);
  const [nodes, setNodes] = useState<OrgChartNode[]>([]);
  const [teams, setTeams] = useState<
    Array<{
      teamId: number;
      teamCode: string;
      teamName: string;
      members: Array<{ employeeId: number; fullName: string; roleInTeam: string }>;
    }>
  >([]);
  const [viewerEmpId, setViewerEmpId] = useState('');
  const [ownerEmpId, setOwnerEmpId] = useState('');
  const [resolution, setResolution] = useState<{
    relation: string;
    allActiveRelations: string[];
  } | null>(null);
  const [targetEmpId, setTargetEmpId] = useState('');
  const [newManagerId, setNewManagerId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const loadChart = useCallback(
    async (checkRel = false) => {
      setError(null);
      try {
        const params = new URLSearchParams();
        if (checkRel && viewerEmpId && ownerEmpId) {
          params.set('viewerEmpId', viewerEmpId);
          params.set('ownerEmpId', ownerEmpId);
        }
        const q = params.toString() ? `?${params.toString()}` : '';
        const res = await mod14FetchJson<{
          tree: OrgChartNode[];
          nodes: OrgChartNode[];
          teams: typeof teams;
          ownershipResolution: typeof resolution;
        }>(`/api/v1/hr/employees/org-chart${q}`);
        setTree(res.tree);
        setNodes(res.nodes);
        setTeams(res.teams);
        if (res.ownershipResolution) setResolution(res.ownershipResolution);
        if (!viewerEmpId && res.nodes.length >= 2) {
          setViewerEmpId(String(res.nodes[0].employeeId));
          setOwnerEmpId(String(res.nodes[res.nodes.length - 1].employeeId));
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Error cargando organigrama');
      }
    },
    [viewerEmpId, ownerEmpId]
  );

  useEffect(() => {
    void loadChart(false);
  }, [loadChart]);

  const handleReassignManager = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    setOk(null);
    const emp = nodes.find((n) => String(n.employeeId) === targetEmpId);
    if (!emp) return;
    try {
      await mod14FetchJson('/api/v1/hr/employees', {
        method: 'PATCH',
        body: JSON.stringify({
          employeeId: emp.employeeId,
          empCode: emp.empCode,
          firstName: '',
          lastName: '',
          startDate: '',
          managerEmpId: newManagerId ? Number(newManagerId) : null,
        }),
      });
      setOk(`Línea de reporte actualizada para ${emp.fullName}.`);
      await loadChart(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al reasignar manager');
    }
  };

  return (
    <div className="space-y-4">
      <Mod14Notice error={error} ok={ok} />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="xl:col-span-2 studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <Network className="w-4 h-4 text-[#556D10]" />
              <span>Organigrama</span>
            </h2>
            <span className="text-[12px] text-[var(--studio-muted)]">{nodes.length} empleados en grafo</span>
          </div>
          <div className="space-y-3">
            {tree.map((root) => (
              <OrgTreeBranch key={root.employeeId} node={root} />
            ))}
          </div>
        </section>

        <div className="space-y-4">
          <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Visibilidad de datos
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Verificá el nivel de relación entre dos colaboradores (propio, equipo, área o jefatura).
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="m6-viewer" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Observador (Viewer)
                </label>
                <select
                  id="m6-viewer"
                  value={viewerEmpId}
                  onChange={(e) => setViewerEmpId(e.target.value)}
                  className={MOD14_INPUT}
                >
                  {nodes.map((n) => (
                    <option key={n.employeeId} value={String(n.employeeId)}>
                      {n.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="m6-owner" className="text-[11px] font-semibold text-[var(--studio-muted)] block mb-1">
                  Propietario (Owner)
                </label>
                <select
                  id="m6-owner"
                  value={ownerEmpId}
                  onChange={(e) => setOwnerEmpId(e.target.value)}
                  className={MOD14_INPUT}
                >
                  {nodes.map((n) => (
                    <option key={n.employeeId} value={String(n.employeeId)}>
                      {n.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadChart(true)}
              className={MOD14_BTN_PRIMARY + ' w-full justify-center'}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Resolver Relación Jerárquica</span>
            </button>
            {resolution && (
              <div className="p-3 rounded-[9px] border border-[#556D10]/40 bg-[#556D10]/10 text-[12.5px] space-y-1">
                <p className="font-bold text-[var(--studio-ink)]">
                  Relación principal: <span className="font-mono">{resolution.relation}</span>
                </p>
                <p className="text-[11.5px] text-[var(--studio-body)]">
                  Vínculos activos: {resolution.allActiveRelations.join(', ')}
                </p>
              </div>
            )}
          </section>

          <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-3">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
              Reasignar jefatura
            </h2>
            <form onSubmit={handleReassignManager} className="space-y-2">
              <select
                aria-label="Empleado a reasignar"
                value={targetEmpId}
                onChange={(e) => setTargetEmpId(e.target.value)}
                required
                className={MOD14_INPUT}
              >
                <option value="">Seleccionar empleado...</option>
                {nodes.map((n) => (
                  <option key={n.employeeId} value={String(n.employeeId)}>
                    {n.empCode} — {n.fullName}
                  </option>
                ))}
              </select>
              <select
                aria-label="Nuevo jefe directo"
                value={newManagerId}
                onChange={(e) => setNewManagerId(e.target.value)}
                className={MOD14_INPUT}
              >
                <option value="">Sin jefe (Raíz)</option>
                {nodes.map((n) => (
                  <option key={n.employeeId} value={String(n.employeeId)}>
                    Reporta a: {n.fullName}
                  </option>
                ))}
              </select>
              <button type="submit" className={MOD14_BTN_SECONDARY + ' w-full justify-center'}>
                Actualizar Reporte
              </button>
            </form>
          </section>

          <section className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-2.5">
            <h2 className="text-[15px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#556D10]" />
              <span>Equipos Funcionales ({teams.length})</span>
            </h2>
            {teams.map((t) => (
              <div key={t.teamId} className="p-2.5 rounded-[9px] border border-[var(--studio-border)] space-y-1">
                <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                  {t.teamName} <span className="font-mono text-[11px] text-[var(--studio-muted)]">({t.teamCode})</span>
                </p>
                <p className="text-[12px] text-[var(--studio-body)]">
                  {t.members.length
                    ? t.members.map((m) => `${m.fullName} [${m.roleInTeam}]`).join(', ')
                    : 'Sin integrantes asignados'}
                </p>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
