'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BellRing,
  CheckCircle2,
  DatabaseZap,
  Download,
  GitBranch,
  Plus,
  ShieldAlert,
  Sparkles,
  UserX,
  Wrench,
} from 'lucide-react';
import {
  DEFAULT_SYSTEM_ALERTS,
  type Mod01BranchDto,
  type Mod01CurrencyDto,
  type Mod01ExchangeRateDto,
  type Mod01IntegrityAuditReport,
  type Mod01UserDto,
} from '@/modules/administration/mod01-shared';
import { mod01FetchJson, preventSubmitDefault } from './mod01-client';

const BTN_PRIMARY =
  'inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold transition-colors cursor-pointer disabled:opacity-50';
const BTN_SECONDARY =
  'inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[var(--studio-ink)] text-[12px] font-semibold transition-colors cursor-pointer';
const INPUT_CLS =
  'w-full px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';

function OpsBanner({ error, ok }: { error: string | null; ok: string | null }) {
  if (!error && !ok) return null;
  return (
    <div
      role="status"
      className={`rounded-[10px] px-4 py-2.5 text-[13px] font-medium flex items-center gap-2 border ${
        error
          ? 'bg-[#B42318]/10 border-[#B42318]/40 text-[#B42318] dark:text-[#FCA5A5]'
          : 'bg-[#556D10]/12 border-[#556D10]/40 text-[#3B4D0B] dark:text-[#D9F99D]'
      }`}
    >
      {error ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
      <span>{error ?? ok}</span>
    </div>
  );
}

export function Mod01DefinitionsScreen() {
  const [subTab, setSubTab] = useState<'BRANCHES' | 'PAYMENTS' | 'GL_RULES' | 'WAREHOUSES'>('BRANCHES');
  const [branches, setBranches] = useState<Mod01BranchDto[]>([]);
  const [paymentTerms, setPaymentTerms] = useState<Array<{ payment_terms_id: number; name: string; num_installments: number; max_credit_default: string }>>([]);
  const [glRules, setGlRules] = useState<Array<{ rule_id: number; scope_type: string; scope_code: string; warehouse_code: string; gl_role: string; account_code: string }>>([]);
  const [warehouses, setWarehouses] = useState<Array<{ warehouse_id: number; warehouse_code: string; name: string; branch_id: number | null }>>([]);
  const [accounts, setAccounts] = useState<Array<{ account_id: number; account_code: string; account_name: string }>>([]);

  const [branchCode, setBranchCode] = useState('SUC-ESTE');
  const [branchName, setBranchName] = useState('Sucursal Ciudad del Este');
  const [ptName, setPtName] = useState('Crédito 30/60 Días (50/50)');
  const [p1, setP1] = useState('50');
  const [p2, setP2] = useState('50');
  const [glRole, setGlRole] = useState('REVENUE_ACCOUNT');
  const [glAcctCode, setGlAcctCode] = useState('410100001');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [bRes, dRes] = await Promise.all([
        mod01FetchJson<{ branches: Mod01BranchDto[] }>('/api/v1/admin/branches'),
        mod01FetchJson<{
          paymentTerms: typeof paymentTerms;
          glRules: typeof glRules;
          warehouses: typeof warehouses;
          accounts: typeof accounts;
        }>('/api/v1/admin/definitions'),
      ]);
      setBranches(bRes.branches);
      setPaymentTerms(dRes.paymentTerms);
      setGlRules(dRes.glRules);
      setWarehouses(dRes.warehouses);
      setAccounts(dRes.accounts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando definiciones');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleActivateMultiBranch = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod01FetchJson<{ mainBranchId: number; updatedWarehouses: number; grantedUsers: number }>(
        '/api/v1/admin/branches',
        { method: 'POST', body: JSON.stringify({ action: 'ACTIVATE_MULTI_BRANCH_LATE' }) }
      );
      setOk(`Multi-Sucursal activado: sucursal MAIN #${res.mainBranchId} · ${res.updatedWarehouses} almacenes y ${res.grantedUsers} usuarios asignados.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error en asistente Multi-Branch');
    }
  };

  const handleCreateBranch = async () => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson('/api/v1/admin/branches', {
        method: 'POST',
        body: JSON.stringify({ branchCode, name: branchName }),
      });
      setOk(`Sucursal ${branchCode} creada.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando sucursal');
    }
  };

  const handleCreatePaymentTerm = async () => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson('/api/v1/admin/definitions', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'PAYMENT_TERMS',
          payload: {
            name: ptName,
            extraDays: 60,
            installments: [
              { daysOffset: 30, percentage: p1 },
              { daysOffset: 60, percentage: p2 },
            ],
          },
        }),
      });
      setOk(`Condición '${ptName}' guardada (suma exacta 100%).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando condición de pago');
    }
  };

  const handleCreateGlRule = async () => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson('/api/v1/admin/gl-determination/rules', {
        method: 'PUT',
        body: JSON.stringify({
          scopeType: 'COMPANY_DEFAULT',
          scopeCode: '*',
          warehouseCode: '*',
          glRole,
          accountCode: glAcctCode,
        }),
      });
      setOk(`Regla G/L ${glRole} -> ${glAcctCode} registrada.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando regla G/L');
    }
  };

  return (
    <div className="space-y-4">
      <OpsBanner error={error} ok={ok} />
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => setSubTab('BRANCHES')} className={subTab === 'BRANCHES' ? BTN_PRIMARY : BTN_SECONDARY}>Sucursales (Multi-Branch)</button>
        <button type="button" onClick={() => setSubTab('PAYMENTS')} className={subTab === 'PAYMENTS' ? BTN_PRIMARY : BTN_SECONDARY}>Condiciones de Pago (Cuotas 100%)</button>
        <button type="button" onClick={() => setSubTab('GL_RULES')} className={subTab === 'GL_RULES' ? BTN_PRIMARY : BTN_SECONDARY}>Determinación Cuentas G/L</button>
        <button type="button" onClick={() => setSubTab('WAREHOUSES')} className={subTab === 'WAREHOUSES' ? BTN_PRIMARY : BTN_SECONDARY}>Almacenes y Plan Soporte ({accounts.length})</button>
      </div>

      {subTab === 'BRANCHES' && (
        <div className="studio-card rounded-[14px] p-5 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <form onSubmit={(e) => { preventSubmitDefault(e); handleCreateBranch(); }} className="flex flex-wrap items-end gap-2">
              <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Código</span>
                <input value={branchCode} onChange={(e) => setBranchCode(e.target.value)} className={`${INPUT_CLS} w-36`} />
              </label>
              <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
                <span>Nombre sucursal</span>
                <input value={branchName} onChange={(e) => setBranchName(e.target.value)} className={`${INPUT_CLS} w-64`} />
              </label>
              <button type="submit" className={BTN_PRIMARY}>Agregar sucursal</button>
            </form>
            <button type="button" onClick={handleActivateMultiBranch} className={BTN_SECONDARY}>
              <GitBranch className="w-3.5 h-3.5" />
              <span>Asistente Activación Tardía Multi-Branch</span>
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Código</th>
                  <th className="py-2 pr-3">Nombre</th>
                  <th className="py-2">Tipo</th>
                </tr>
              </thead>
              <tbody>
                {branches.map((b) => (
                  <tr key={b.branchId} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-2 pr-3 font-mono font-bold">{b.branchCode}</td>
                    <td className="py-2 pr-3">{b.name}</td>
                    <td className="py-2">{b.isMainBranch ? 'Principal (MAIN)' : 'Operativa'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'PAYMENTS' && (
        <div className="studio-card rounded-[14px] p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)] md:col-span-2">
              <span>Nombre condición</span>
              <input value={ptName} onChange={(e) => setPtName(e.target.value)} className={INPUT_CLS} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Cuota 1 (%) / Cuota 2 (%)</span>
              <div className="flex gap-1.5">
                <input value={p1} onChange={(e) => setP1(e.target.value)} className={INPUT_CLS} />
                <input value={p2} onChange={(e) => setP2(e.target.value)} className={INPUT_CLS} />
              </div>
            </label>
            <button type="button" onClick={handleCreatePaymentTerm} className={BTN_PRIMARY}>Guardar condición</button>
          </div>
          <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
            {paymentTerms.map((pt) => (
              <li key={pt.payment_terms_id} className="py-2 flex justify-between">
                <span className="font-semibold text-[var(--studio-ink)]">{pt.name}</span>
                <span className="font-mono text-[var(--studio-muted)]">{pt.num_installments} cuota(s)</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {subTab === 'GL_RULES' && (
        <div className="studio-card rounded-[14px] p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Rol contable</span>
              <input value={glRole} onChange={(e) => setGlRole(e.target.value)} className={INPUT_CLS} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Cuenta G/L asignada</span>
              <input value={glAcctCode} onChange={(e) => setGlAcctCode(e.target.value)} className={INPUT_CLS} />
            </label>
            <button type="button" onClick={handleCreateGlRule} className={BTN_PRIMARY}>Guardar regla G/L</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Alcance</th>
                  <th className="py-2 pr-3">Rol Contable</th>
                  <th className="py-2">Cuenta G/L</th>
                </tr>
              </thead>
              <tbody>
                {glRules.map((r) => (
                  <tr key={r.rule_id} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-2 pr-3 font-mono">{r.scope_type} ({r.scope_code})</td>
                    <td className="py-2 pr-3 font-semibold">{r.gl_role}</td>
                    <td className="py-2 font-mono font-bold">{r.account_code}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'WAREHOUSES' && (
        <div className="studio-card rounded-[14px] p-5">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Código Almacén</th>
                  <th className="py-2 pr-3">Nombre</th>
                  <th className="py-2">Sucursal asignada</th>
                </tr>
              </thead>
              <tbody>
                {warehouses.map((w) => (
                  <tr key={w.warehouse_id} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-2 pr-3 font-mono font-bold">{w.warehouse_code}</td>
                    <td className="py-2 pr-3">{w.name}</td>
                    <td className="py-2 font-mono">{w.branch_id ?? 'Sin asignar'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export function Mod01ExchangeRatesScreen() {
  const [rates, setRates] = useState<Mod01ExchangeRateDto[]>([]);
  const [currencies, setCurrencies] = useState<Mod01CurrencyDto[]>([]);
  const [displayMode, setDisplayMode] = useState<'DIRECT' | 'INDIRECT'>('DIRECT');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [rateDate, setRateDate] = useState('2026-03-15');
  const [rateVal, setRateVal] = useState('7550');
  const [calcAmt, setCalcAmt] = useState('100');
  const [calcOut, setCalcOut] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [rRes, cRes] = await Promise.all([
        mod01FetchJson<{ rates: Mod01ExchangeRateDto[]; displayMode: 'DIRECT' | 'INDIRECT' }>('/api/v1/admin/exchange-rates'),
        mod01FetchJson<{ currencies: Mod01CurrencyDto[] }>('/api/v1/admin/currencies'),
      ]);
      setRates(rRes.rates);
      setDisplayMode(rRes.displayMode);
      setCurrencies(cRes.currencies);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando tipos de cambio');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveRate = async () => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson('/api/v1/admin/exchange-rates', {
        method: 'PUT',
        body: JSON.stringify({ rates: [{ currencyCode, rateDate, rate: rateVal, source: 'MANUAL' }] }),
      });
      setOk(`Tasa ${currencyCode} para ${rateDate} guardada.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error guardando tasa');
    }
  };

  const handleConvert = async () => {
    setError(null);
    try {
      const res = await mod01FetchJson<{ localCurrency: string; localAmount: string; mode: string }>(
        '/api/v1/admin/exchange-rates',
        {
          method: 'POST',
          body: JSON.stringify({
            action: 'CONVERT',
            payload: { currencyCode, rateDate, amount: calcAmt },
          }),
        }
      );
      setCalcOut(`${calcAmt} ${currencyCode} -> ${res.localAmount} ${res.localCurrency} (Modo ${res.mode})`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falta tasa de cambio para la fecha indicada');
    }
  };

  return (
    <div className="space-y-4">
      <OpsBanner error={error} ok={ok} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="studio-card rounded-[14px] p-5 space-y-3">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">Carga de tasa diaria (Modo {displayMode})</h2>
          <div className="grid grid-cols-3 gap-2.5">
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Moneda</span>
              <select value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)} className={INPUT_CLS}>
                {currencies.map((c) => (
                  <option key={c.currencyCode} value={c.currencyCode}>{c.currencyCode}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Fecha</span>
              <input type="date" value={rateDate} onChange={(e) => setRateDate(e.target.value)} className={INPUT_CLS} />
            </label>
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
              <span>Tasa</span>
              <input value={rateVal} onChange={(e) => setRateVal(e.target.value)} className={INPUT_CLS} />
            </label>
          </div>
          <button type="button" onClick={handleSaveRate} className={BTN_PRIMARY}>Guardar tasa</button>
        </div>

        <div className="studio-card rounded-[14px] p-5 space-y-3">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">Simulador de cambio</h2>
          <div className="flex gap-2 items-end">
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)] flex-1">
              <span>Importe en {currencyCode}</span>
              <input value={calcAmt} onChange={(e) => setCalcAmt(e.target.value)} className={INPUT_CLS} />
            </label>
            <button type="button" onClick={handleConvert} className={BTN_SECONDARY}>
              <ArrowLeftRight className="w-4 h-4" />
              <span>Convertir</span>
            </button>
          </div>
          {calcOut && (
            <p className="font-mono font-bold text-[14px] text-[#556D10] dark:text-[#A3E635]">{calcOut}</p>
          )}
        </div>
      </div>

      <div className="studio-card rounded-[14px] p-5 overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3">Moneda</th>
              <th className="py-2 pr-3">Tasa exacta (NUMERIC 19,8)</th>
              <th className="py-2">Origen</th>
            </tr>
          </thead>
          <tbody>
            {rates.map((r) => (
              <tr key={`${r.rateDate}-${r.currencyCode}`} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 font-mono">{r.rateDate}</td>
                <td className="py-2 pr-3 font-mono font-bold">{r.currencyCode}</td>
                <td className="py-2 pr-3 font-mono tabular-nums">{r.rate}</td>
                <td className="py-2 text-[12px]">{r.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Mod01ApprovalsScreen() {
  const [templates, setTemplates] = useState<Array<{ template_id: number; name: string; stage_name: string; obj_type: number }>>([]);
  const [substitutes, setSubstitutes] = useState<Array<{ substitute_id: number; original_user_id: number; substitute_user_id: number; valid_from: string; valid_to: string }>>([]);
  const [requests, setRequests] = useState<Array<{ request_id: number; draft_entry: number; obj_type: number; status: string }>>([]);
  const [users, setUsers] = useState<Mod01UserDto[]>([]);
  const [stageName, setStageName] = useState('Aprobación Gerencia Comercial');
  const [tplName, setTplName] = useState('Pedidos > 10.000 USD');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod01FetchJson<{
        templates: typeof templates;
        substitutes: typeof substitutes;
        requests: typeof requests;
        users: Mod01UserDto[];
      }>('/api/v1/admin/approvals');
      setTemplates(res.templates);
      setSubstitutes(res.substitutes);
      setRequests(res.requests);
      setUsers(res.users);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando aprobaciones');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateSetup = async () => {
    setError(null);
    setOk(null);
    try {
      const authorizerId = users[0]?.userId ?? 1;
      await mod01FetchJson('/api/v1/admin/approvals', {
        method: 'POST',
        body: JSON.stringify({
          stageName,
          requiredApprovals: 1,
          authorizerUserIds: [authorizerId],
          templateName: tplName,
          objType: 17,
        }),
      });
      setOk(`Etapa '${stageName}' y modelo '${tplName}' creados.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando flujo de aprobación');
    }
  };

  return (
    <div className="space-y-4">
      <OpsBanner error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Nombre de etapa</span>
          <input value={stageName} onChange={(e) => setStageName(e.target.value)} className={INPUT_CLS} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Nombre de modelo</span>
          <input value={tplName} onChange={(e) => setTplName(e.target.value)} className={INPUT_CLS} />
        </label>
        <button type="button" onClick={handleCreateSetup} className={BTN_PRIMARY}>
          <Plus className="w-4 h-4" />
          <span>Crear modelo de autorización</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="studio-card rounded-[14px] p-5 space-y-2">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Modelos activos ({templates.length})</h2>
          <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
            {templates.map((t) => (
              <li key={t.template_id} className="py-2 flex justify-between">
                <span className="font-semibold">{t.name}</span>
                <span className="font-mono text-[var(--studio-muted)]">{t.stage_name}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="studio-card rounded-[14px] p-5 space-y-2">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Sustitutos y solicitudes</h2>
          <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
            {substitutes.map((s) => (
              <li key={s.substitute_id} className="py-2 flex justify-between font-mono text-[12px]">
                <span>User #{s.original_user_id} -&gt; Sustituto #{s.substitute_user_id}</span>
                <span>{String(s.valid_from).slice(0, 10)}..{String(s.valid_to).slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

export function Mod01AlertsScreen() {
  const [alerts, setAlerts] = useState<Array<{ alert_id: number; name: string; alert_type: string; priority: string }>>([]);
  const [messages, setMessages] = useState<Array<{ message_id: number; subject: string; body: string }>>([]);
  const [name, setName] = useState('Control Socios Crédito Alto');
  const [querySql, setQuerySql] = useState('SELECT bp_code, bp_name, credit_limit_lc FROM bp_master LIMIT 10');
  const [dryRunRows, setDryRunRows] = useState<Array<Record<string, unknown>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod01FetchJson<{ alerts: typeof alerts; messages: typeof messages }>('/api/v1/admin/alerts');
      setAlerts(res.alerts);
      setMessages(res.messages);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando alertas');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleDryRun = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod01FetchJson<{ rowCount: number; rows: Array<Record<string, unknown>> }>(
        '/api/v1/admin/alerts',
        { method: 'POST', body: JSON.stringify({ action: 'DRY_RUN_SQL', querySql }) }
      );
      setDryRunRows(res.rows);
      setOk(`Sandbox READ ONLY ejecutado: ${res.rowCount} filas retornadas.`);
    } catch (e) {
      setDryRunRows(null);
      setError(e instanceof Error ? e.message : 'Consulta bloqueada por sandbox');
    }
  };

  const handleCreateAlert = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod01FetchJson<{ alertId: number; matchedRows: number }>('/api/v1/admin/alerts', {
        method: 'POST',
        body: JSON.stringify({ name, alertType: 'USER_QUERY', priority: 'HIGH', querySql }),
      });
      setOk(`Alerta #${res.alertId} guardada y evaluada (${res.matchedRows} coincidencias).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando alerta');
    }
  };

  return (
    <div className="space-y-4">
      <OpsBanner error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 space-y-3">
        <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
          <BellRing className="w-4 h-4 text-[#556D10]" />
          <span>Nueva alerta personalizada</span>
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
            <span>Nombre de alerta</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className={INPUT_CLS} />
          </label>
          <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)] md:col-span-2">
            <span>Consulta SQL SELECT (validación AST + erp_readonly_role)</span>
            <input value={querySql} onChange={(e) => setQuerySql(e.target.value)} className={`${INPUT_CLS} font-mono text-[12px]`} />
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleDryRun} className={BTN_SECONDARY}>Probar en Sandbox READ ONLY</button>
          <button type="button" onClick={handleCreateAlert} className={BTN_PRIMARY}>Guardar y evaluar alerta</button>
        </div>
        {dryRunRows && (
          <pre className="p-3 rounded-[10px] studio-elevated text-[11.5px] font-mono overflow-x-auto">
            {JSON.stringify(dryRunRows, null, 2)}
          </pre>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="studio-card rounded-[14px] p-5 space-y-2">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Catálogo de alertas del sistema</h2>
          <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
            {DEFAULT_SYSTEM_ALERTS.map((s) => (
              <li key={s.systemCode} className="py-2 flex justify-between">
                <span>{s.name}</span>
                <span className="font-mono text-[11px] text-[var(--studio-muted)]">{s.systemCode}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="studio-card rounded-[14px] p-5 space-y-2">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Alertas activas ({alerts.length}) y Bandeja ({messages.length})</h2>
          <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
            {messages.map((m) => (
              <li key={m.message_id} className="py-2">
                <p className="font-bold text-[var(--studio-ink)]">{m.subject}</p>
                <p className="text-[12px] text-[var(--studio-muted)]">{m.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

export function Mod01CustomizationScreen() {
  const [udfs, setUdfs] = useState<Array<{ udf_id: number; target_table: string; field_name: string; description: string; data_type: string }>>([]);
  const [fms, setFms] = useState<Array<{ fms_id: number; target_obj_type: number; target_field: string; query_sql: string }>>([]);
  const [targetTable, setTargetTable] = useState('mkt_doc_snapshots');
  const [fieldName, setFieldName] = useState('U_CanalVenta');
  const [description, setDescription] = useState('Canal comercial de origen');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await mod01FetchJson<{ udfs: typeof udfs; formattedSearches: typeof fms }>(
        '/api/v1/admin/extensibility'
      );
      setUdfs(res.udfs);
      setFms(res.formattedSearches);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando extensibilidad');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAddUdf = async () => {
    setError(null);
    setOk(null);
    try {
      await mod01FetchJson('/api/v1/admin/extensibility', {
        method: 'POST',
        body: JSON.stringify({
          targetTable,
          fieldName,
          description,
          dataType: 'ALPHANUMERIC',
        }),
      });
      setOk(`Campo definido por usuario ${fieldName} creado en PostgreSQL.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error creando UDF');
    }
  };

  return (
    <div className="space-y-4">
      <OpsBanner error={error} ok={ok} />
      <div className="studio-card rounded-[14px] p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Tabla destino</span>
          <input value={targetTable} onChange={(e) => setTargetTable(e.target.value)} className={INPUT_CLS} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Nombre campo (U_*)</span>
          <input value={fieldName} onChange={(e) => setFieldName(e.target.value)} className={INPUT_CLS} />
        </label>
        <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)]">
          <span>Descripción</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} className={INPUT_CLS} />
        </label>
        <button type="button" onClick={handleAddUdf} className={BTN_PRIMARY}>
          <Sparkles className="w-4 h-4" />
          <span>Registrar UDF</span>
        </button>
      </div>

      <div className="studio-card rounded-[14px] p-5 space-y-2">
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Campos y búsquedas personalizadas</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Tabla</th>
                <th className="py-2 pr-3">Campo</th>
                <th className="py-2 pr-3">Tipo</th>
                <th className="py-2">Descripción</th>
              </tr>
            </thead>
            <tbody>
              {udfs.map((u) => (
                <tr key={u.udf_id} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-3 font-mono">{u.target_table}</td>
                  <td className="py-2 pr-3 font-mono font-bold">{u.field_name}</td>
                  <td className="py-2 pr-3 font-mono text-[12px]">{u.data_type}</td>
                  <td className="py-2">{u.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function Mod01UtilitiesScreen() {
  const [report, setReport] = useState<Mod01IntegrityAuditReport | null>(null);
  const [bps, setBps] = useState<Array<{ bp_id: number; bp_code: string; bp_name: string; balance_lc: string }>>([]);
  const [selectedBpId, setSelectedBpId] = useState<number>(0);
  const [quickCopyJson, setQuickCopyJson] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const loadPrivacy = useCallback(async () => {
    try {
      const res = await mod01FetchJson<{ businessPartners: typeof bps }>('/api/v1/admin/privacy/anonymize');
      setBps(res.businessPartners);
      if (res.businessPartners[0]) setSelectedBpId(res.businessPartners[0].bp_id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando socios PII');
    }
  }, []);

  useEffect(() => {
    loadPrivacy();
  }, [loadPrivacy]);

  const handleAudit = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod01FetchJson<Mod01IntegrityAuditReport>('/api/v1/admin/utilities/integrity-audit', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setReport(res);
      setOk(res.healthy ? 'Auditoría completada: 4/4 invariantes contables saludables.' : 'Se detectaron discrepancias en la auditoría.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error ejecutando auditoría');
    }
  };

  const handleAnonymize = async () => {
    setError(null);
    setOk(null);
    try {
      const res = await mod01FetchJson<{ pseudonymName: string; anonymizedSnapshotsCount: number }>(
        '/api/v1/admin/privacy/anonymize',
        { method: 'POST', body: JSON.stringify({ bpId: selectedBpId }) }
      );
      setOk(`Socio anonimizado a ${res.pseudonymName} (${res.anonymizedSnapshotsCount} snapshots actualizados, montos preservados).`);
      await loadPrivacy();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Anonimización bloqueada por saldo, documentos abiertos o retención legal');
    }
  };

  const handleQuickCopy = async () => {
    setError(null);
    try {
      const res = await mod01FetchJson<{ bundle: Record<string, unknown> }>('/api/v1/admin/utilities/integrity-audit', {
        method: 'POST',
        body: JSON.stringify({ action: 'EXPORT_QUICKCOPY' }),
      });
      setQuickCopyJson(JSON.stringify(res.bundle, null, 2));
      setOk('Configuración Quick Copy exportada.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error exportando Quick Copy');
    }
  };

  return (
    <div className="space-y-4">
      <OpsBanner error={error} ok={ok} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="studio-card rounded-[14px] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <DatabaseZap className="w-4 h-4 text-[#556D10]" />
              <span>Verificador de integridad contable</span>
            </h2>
            <button type="button" onClick={handleAudit} className={BTN_PRIMARY}>Ejecutar auditoría</button>
          </div>
          {report && (
            <ul className="divide-y divide-[var(--studio-border)] text-[13px]">
              {report.checks.map((chk) => (
                <li key={chk.code} className="py-2 flex items-center justify-between gap-2">
                  <span>{chk.label}</span>
                  <span className={`font-mono font-bold text-[12px] ${chk.passed ? 'text-[#556D10] dark:text-[#A3E635]' : 'text-[#B42318]'}`}>
                    {chk.passed ? 'OK (0)' : `FAIL (${chk.discrepancyCount})`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="studio-card rounded-[14px] p-5 space-y-3">
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#556D10]" />
            <span>Privacidad y anonimización</span>
          </h2>
          <div className="flex gap-2 items-end">
            <label className="space-y-1 text-[12px] font-semibold text-[var(--studio-body)] flex-1">
              <span>Socio de negocio</span>
              <select value={selectedBpId} onChange={(e) => setSelectedBpId(Number(e.target.value))} className={INPUT_CLS}>
                {bps.map((b) => (
                  <option key={b.bp_id} value={b.bp_id}>{b.bp_code} — {b.bp_name} (Saldo: {b.balance_lc})</option>
                ))}
              </select>
            </label>
            <button type="button" onClick={handleAnonymize} className={BTN_SECONDARY}>
              <UserX className="w-4 h-4" />
              <span>Anonimizar PII</span>
            </button>
          </div>
          <div className="pt-2 border-t border-[var(--studio-border)] flex justify-between items-center">
            <span className="text-[12.5px] text-[var(--studio-muted)]">Migración entre ambientes (Quick Copy)</span>
            <button type="button" onClick={handleQuickCopy} className={BTN_SECONDARY}>
              <Download className="w-3.5 h-3.5" />
              <span>Exportar JSON</span>
            </button>
          </div>
          {quickCopyJson && (
            <pre className="p-3 rounded-[10px] studio-elevated text-[11px] font-mono overflow-x-auto max-h-48">
              {quickCopyJson}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}

export function Mod01S17RoadmapView({ pathname }: { pathname: string }) {
  const isDtw = pathname.includes('/dtw');
  return (
    <div className="studio-card rounded-[14px] p-5 space-y-2">
      <h2 className="text-[16px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
        <Wrench className="w-4 h-4 text-[#556D10]" />
        <span>
          {isDtw
            ? 'Importar y exportar datos'
            : 'Facturación electrónica SIFEN'}
        </span>
      </h2>
      <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
        {isDtw
          ? 'Plantillas CSV y Excel para cargar plan de cuentas, socios, artículos y saldos iniciales.'
          : 'Certificados digitales, timbrados DNIT y emisión de comprobantes electrónicos.'}
      </p>
    </div>
  );
}
