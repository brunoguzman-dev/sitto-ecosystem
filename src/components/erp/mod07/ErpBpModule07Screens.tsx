'use client';

import React, { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertTriangle,
  Building2,
  Eye,
  LayoutGrid,
  List,
  PlusCircle,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { ErpResponsiveTable } from '@/components/erp/core';
import { ErpModuleHeader } from '@/components/erp/core/ErpModuleHeader';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import {
  PY_CREDIT_ENFORCEMENT_LABELS,
  PY_DEPARTMENTS_SIFEN,
  PY_PAYMENT_CONDITIONS,
  PY_TAX_DOC_TYPE_LABELS,
  PY_TAXPAYER_TYPE_LABELS,
  PY_WHT_CODES,
  validateParaguayPartnerIdentity,
  validateParaguayRuc,
  validateTimbradoNumber,
  type PyCreditEnforcement,
  type PyPaymentConditionCode,
  type PyTaxDocType,
  type PyTaxpayerType,
} from '@/lib/paraguay-catalog-2026';
import type {
  BlanketAgreementDto,
  BpCreditEvaluationDto,
  BpGroupDto,
  BpMasterDto,
} from '@/modules/mdm/mod07-shared';
import { MOD07_BTN_PRIMARY, MOD07_BTN_SECONDARY, MOD07_INPUT, mod07FetchJson, Mod07Notice, Mod07SubNav, fmtMod07Num } from './mod07-client';

const Mod07CatalogView = dynamic(
  () => import('./Mod07ExtendedViews').then((m) => m.Mod07CatalogView),
  { ssr: false }
);
const Mod07BlanketAgreementsView = dynamic(
  () => import('./Mod07ExtendedViews').then((m) => m.Mod07BlanketAgreementsView),
  { ssr: false }
);
const Mod07ReconciliationsView = dynamic(
  () => import('./Mod07ExtendedViews').then((m) => m.Mod07ReconciliationsView),
  { ssr: false }
);
const Mod07DunningView = dynamic(
  () => import('./Mod07ExtendedViews').then((m) => m.Mod07DunningView),
  { ssr: false }
);
const Mod07ReportsView = dynamic(
  () => import('./Mod07ExtendedViews').then((m) => m.Mod07ReportsView),
  { ssr: false }
);

function BpEditPanel({
  bp,
  onClose,
  onSaved,
}: {
  bp: BpMasterDto;
  onClose: () => void;
  onSaved: (updated: BpMasterDto) => void;
}) {
  const [bpName, setBpName] = useState(bp.bpName);
  const [taxDocType, setTaxDocType] = useState<PyTaxDocType>(bp.taxDocType);
  const [taxId, setTaxId] = useState(bp.taxDocType === 'INNOMINADO' ? '0' : (bp.taxId ?? ''));
  const [paymentConditionCode, setPaymentConditionCode] = useState<PyPaymentConditionCode>(bp.paymentConditionCode);
  const [creditLimitLc, setCreditLimitLc] = useState(bp.creditLimitLc ?? '0');
  const [creditLimitEnforcement, setCreditLimitEnforcement] = useState<PyCreditEnforcement>(bp.creditLimitEnforcement);
  const [pyDepartmentCode, setPyDepartmentCode] = useState<number>(bp.pyDepartmentCode ?? 1);
  const [pyCityName, setPyCityName] = useState(bp.pyCityName ?? 'Asunción');
  const [vendorTimbradoNumber, setVendorTimbradoNumber] = useState(bp.vendorTimbradoNumber ?? '');
  const [vendorTimbradoValidTo, setVendorTimbradoValidTo] = useState(bp.vendorTimbradoValidTo ?? '');
  const [isActive, setIsActive] = useState<boolean>(bp.isActive);
  const [isFrozen, setIsFrozen] = useState<boolean>(bp.isFrozen);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      setErr(null);
      const idCheck = validateParaguayPartnerIdentity(taxDocType, taxDocType === 'INNOMINADO' ? '0' : taxId);
      if (!idCheck.valid) {
        setErr(idCheck.error ?? 'Documento tributario inválido.');
        return;
      }
      if (
        bp.bpType === 'VENDOR' &&
        vendorTimbradoNumber.trim().length > 0 &&
        !validateTimbradoNumber(vendorTimbradoNumber.trim())
      ) {
        setErr('El timbrado del proveedor debe tener exactamente 8 dígitos numéricos.');
        return;
      }
      const res = await mod07FetchJson<{ item: BpMasterDto }>('/api/v1/business-partners', {
        method: 'PATCH',
        body: JSON.stringify({
          bpId: bp.bpId,
          bpName: bpName.trim(),
          taxDocType,
          taxId: taxDocType === 'INNOMINADO' ? '0' : idCheck.formatted || null,
          paymentConditionCode,
          creditLimitLc,
          creditLimitEnforcement,
          pyDepartmentCode,
          pyCityName: pyCityName.trim() || null,
          vendorTimbradoNumber: bp.bpType === 'VENDOR' ? vendorTimbradoNumber.trim() || null : undefined,
          vendorTimbradoValidTo: bp.bpType === 'VENDOR' ? vendorTimbradoValidTo || null : undefined,
          isActive,
          isFrozen,
        }),
      });
      onSaved(res.item);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'No se pudieron guardar los cambios del socio.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSave(e)}
      className="studio-card rounded-[14px] p-5 border border-[#6E8B14]/45 space-y-3"
    >
      <div className="flex items-center justify-between border-b border-[var(--studio-border)] pb-2.5">
        <h3 className="text-[15.5px] font-bold text-[var(--studio-ink)]">
          Editar socio · <span className="font-mono">{bp.bpCode}</span> ({bp.bpType})
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar panel de edición del socio"
          className="p-1.5 rounded-[8px] studio-elevated cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <Mod07Notice error={err} ok={null} />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="space-y-1 text-[11.5px] font-semibold text-[var(--studio-muted)] lg:col-span-2">
          <span>Razón Social / Nombre</span>
          <input className={MOD07_INPUT} value={bpName} onChange={(e) => setBpName(e.target.value)} required />
        </label>
        <label className="space-y-1 text-[11.5px] font-semibold text-[var(--studio-muted)]">
          <span>Tipo Documento</span>
          <select
            className={MOD07_INPUT}
            value={taxDocType}
            onChange={(e) => {
              const nextDoc = e.target.value as PyTaxDocType;
              setTaxDocType(nextDoc);
              if (nextDoc === 'INNOMINADO') {
                setTaxId('0');
              } else if (taxId === '0' || taxId === 'X') {
                setTaxId('');
              }
            }}
          >
            {Object.entries(PY_TAX_DOC_TYPE_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>{lbl}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-[11.5px] font-semibold text-[var(--studio-muted)]">
          <span>RUC / CI</span>
          <input className={`${MOD07_INPUT} font-mono`} value={taxId} onChange={(e) => setTaxId(e.target.value)} disabled={taxDocType === 'INNOMINADO'} />
        </label>
        <label className="space-y-1 text-[11.5px] font-semibold text-[var(--studio-muted)]">
          <span>Condición de Pago</span>
          <select className={MOD07_INPUT} value={paymentConditionCode} onChange={(e) => setPaymentConditionCode(e.target.value as PyPaymentConditionCode)}>
            {PY_PAYMENT_CONDITIONS.map((c) => (
              <option key={c.code} value={c.code}>{c.label}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-[11.5px] font-semibold text-[var(--studio-muted)]">
          <span>Límite de Crédito (PYG)</span>
          <input type="number" min="0" className={`${MOD07_INPUT} tabular-nums`} value={creditLimitLc} onChange={(e) => setCreditLimitLc(e.target.value)} />
        </label>
        <label className="space-y-1 text-[11.5px] font-semibold text-[var(--studio-muted)]">
          <span>Política de Crédito</span>
          <select className={MOD07_INPUT} value={creditLimitEnforcement} onChange={(e) => setCreditLimitEnforcement(e.target.value as PyCreditEnforcement)}>
            {Object.entries(PY_CREDIT_ENFORCEMENT_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>{lbl}</option>
            ))}
          </select>
        </label>
        <div className="space-y-1 text-[11.5px] font-semibold text-[var(--studio-muted)]">
          <span>Departamento / Ciudad</span>
          <div className="flex gap-1.5">
            <select aria-label="Departamento" className={MOD07_INPUT} value={pyDepartmentCode} onChange={(e) => setPyDepartmentCode(Number(e.target.value))}>
              {PY_DEPARTMENTS_SIFEN.map((d) => (
                <option key={d.code} value={d.code}>{d.name}</option>
              ))}
            </select>
            <input aria-label="Ciudad" className={MOD07_INPUT} value={pyCityName} onChange={(e) => setPyCityName(e.target.value)} placeholder="Ciudad" />
          </div>
        </div>
        {bp.bpType === 'VENDOR' && (
          <>
            <label className="space-y-1 text-[11.5px] font-semibold text-[var(--studio-muted)]">
              <span>Timbrado Proveedor</span>
              <input className={`${MOD07_INPUT} font-mono`} maxLength={8} value={vendorTimbradoNumber} onChange={(e) => setVendorTimbradoNumber(e.target.value)} />
            </label>
            <label className="space-y-1 text-[11.5px] font-semibold text-[var(--studio-muted)]">
              <span>Vigencia Timbrado</span>
              <input type="date" className={`${MOD07_INPUT} tabular-nums`} value={vendorTimbradoValidTo} onChange={(e) => setVendorTimbradoValidTo(e.target.value)} />
            </label>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-4 text-[12px]">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>Activo</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={isFrozen} onChange={(e) => setIsFrozen(e.target.checked)} />
            <span>Congelado (bloqueado)</span>
          </label>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onClose} className={MOD07_BTN_SECONDARY}>Cancelar</button>
          <button type="submit" disabled={saving} className={MOD07_BTN_PRIMARY}>
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Guardando...' : 'Guardar Cambios'}</span>
          </button>
        </div>
      </div>
    </form>
  );
}

function BpFicha360Panel({
  bp,
  onClose,
  onEdit,
}: {
  bp: BpMasterDto;
  onClose: () => void;
  onEdit?: () => void;
}) {
  const [simAmount, setSimAmount] = useState('0');
  const [creditEval, setCreditEval] = useState<BpCreditEvaluationDto | null>(null);
  const [loadingCredit, setLoadingCredit] = useState(false);
  const [creditErr, setCreditErr] = useState<string | null>(null);

  const runCreditCheck = useCallback(
    async (amount: string) => {
      try {
        setLoadingCredit(true);
        setCreditErr(null);
        const res = await mod07FetchJson<BpCreditEvaluationDto>(
          `/api/v1/business-partners/${bp.bpId}/credit-check?amount=${encodeURIComponent(amount || '0')}`
        );
        setCreditEval(res);
      } catch (e) {
        setCreditErr(e instanceof Error ? e.message : 'Error evaluando crédito');
      } finally {
        setLoadingCredit(false);
      }
    },
    [bp.bpId]
  );

  useEffect(() => {
    void runCreditCheck('0');
  }, [runCreditCheck]);

  const dept = PY_DEPARTMENTS_SIFEN.find((d) => d.code === bp.pyDepartmentCode);

  return (
    <div className="studio-card rounded-[14px] p-5 border border-[#6E8B14]/45 space-y-4">
      <div className="flex items-start justify-between gap-3 border-b border-[var(--studio-border)] pb-3">
        <div>
          <h3 className="text-[16px] font-bold text-[var(--studio-ink)] flex flex-wrap items-center gap-2">
            <span className="font-mono">{bp.bpCode}</span>
            <span>· {bp.bpName}</span>
          </h3>
          <p className="text-[12px] text-[var(--studio-muted)]">
            {bp.bpType} · {PY_TAX_DOC_TYPE_LABELS[bp.taxDocType]} ·{' '}
            <span className="font-mono text-[var(--studio-ink)]">{bp.taxId ?? 'Sin documento'}</span>
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {onEdit && (
            <button type="button" onClick={onEdit} className={MOD07_BTN_SECONDARY}>
              <span>Editar</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ficha 360 del socio"
            className="p-1.5 rounded-[8px] studio-elevated text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[12.5px]">
        {/* Perfil fiscal y geográfico PY */}
        <div className="p-3.5 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-1.5">
          <div className="font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
            <Building2 className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
            <span>Perfil Tributario Paraguay</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[var(--studio-muted)]">Tipo contribuyente:</span>
            <span className="font-semibold text-right text-[var(--studio-ink)]">{bp.pyTaxpayerType}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[var(--studio-muted)]">Condición pago:</span>
            <span className="font-mono font-semibold text-[var(--studio-ink)]">{bp.paymentConditionCode}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[var(--studio-muted)]">Ubicación PY:</span>
            <span className="text-[var(--studio-ink)]">
              {dept ? dept.name : 'Paraguay'} · {bp.pyCityName ?? '—'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[var(--studio-muted)]">Retenciones:</span>
            <span className="font-mono text-[var(--studio-ink)]">
              {bp.whtLiable ? bp.defaultWhtCode ?? 'Sujeto a retención' : 'No aplica'}
            </span>
          </div>
          {bp.bpType === 'VENDOR' && (
            <div className="pt-1 border-t border-[var(--studio-border)] space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--studio-muted)]">Timbrado proveedor:</span>
                <span className="font-mono font-bold text-[var(--studio-ink)]">
                  {bp.vendorTimbradoNumber ?? 'Sin cargar'}
                </span>
              </div>
              {bp.vendorTimbradoValidTo && (
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--studio-muted)]">Vence:</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      bp.vendorTimbradoExpired
                        ? 'text-[#B42318] dark:text-[#FCA5A5]'
                        : 'text-[#495F08] dark:text-[#CBE766]'
                    }`}
                  >
                    {bp.vendorTimbradoValidTo} {bp.vendorTimbradoExpired ? '(VENCIDO)' : ''}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Saldos y Simulador de Exposición Crediticia */}
        <div className="md:col-span-2 p-3.5 rounded-[12px] studio-elevated border border-[var(--studio-border)] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="font-bold text-[var(--studio-ink)] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
              <span>Control de Crédito y Exposición en Tiempo Real</span>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor={`sim-${bp.bpId}`} className="text-[11.5px] text-[var(--studio-muted)]">
                Simular operación (Gs.):
              </label>
              <input
                id={`sim-${bp.bpId}`}
                type="number"
                min={0}
                value={simAmount}
                onChange={(e) => setSimAmount(e.target.value)}
                className="w-32 px-2.5 py-1 rounded-[7px] bg-[var(--studio-surface)] border border-[var(--studio-border)] font-mono tabular-nums text-[16px] sm:text-[12px] text-[var(--studio-ink)]"
              />
              <button
                type="button"
                onClick={() => void runCreditCheck(simAmount)}
                disabled={loadingCredit}
                className={MOD07_BTN_SECONDARY}
              >
                Evaluar
              </button>
            </div>
          </div>

          {creditErr && <p className="text-[12px] text-[#B42318] dark:text-[#FCA5A5]">{creditErr}</p>}

          {creditEval && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
                <div className="p-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)]">
                  <div className="text-[11px] text-[var(--studio-muted)]">Límite Crédito</div>
                  <div className="font-mono font-bold tabular-nums text-[var(--studio-ink)]">
                    Gs. {fmtMod07Num(creditEval.creditLimitLc, 0)}
                  </div>
                </div>
                <div className="p-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)]">
                  <div className="text-[11px] text-[var(--studio-muted)]">Saldo + Pedidos/Cheques</div>
                  <div className="font-mono font-bold tabular-nums text-[var(--studio-ink)]">
                    Gs. {fmtMod07Num(creditEval.currentBalanceLc, 0)}
                  </div>
                </div>
                <div className="p-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)]">
                  <div className="text-[11px] text-[var(--studio-muted)]">Exposición Proyectada</div>
                  <div className="font-mono font-bold tabular-nums text-[var(--studio-ink)]">
                    Gs. {fmtMod07Num(creditEval.projectedExposureLc, 0)}
                  </div>
                </div>
                <div className="p-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)]">
                  <div className="text-[11px] text-[var(--studio-muted)]">Crédito Disponible</div>
                  <div className="font-mono font-bold tabular-nums text-[#495F08] dark:text-[#CBE766]">
                    Gs. {fmtMod07Num(creditEval.availableCreditLc, 0)}
                  </div>
                </div>
              </div>

              <div
                className={`px-3 py-2 rounded-[8px] border text-[12px] font-semibold flex items-center gap-2 ${
                  creditEval.action === 'BLOCK'
                    ? 'bg-[#FEF3F2] dark:bg-rose-950/50 border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-[#FCA5A5]'
                    : creditEval.action === 'WARN'
                      ? 'bg-[#FEF3C7] dark:bg-amber-950/50 border-[#F59E0B]/40 text-[#92400E] dark:text-amber-200'
                      : 'bg-[#ECF4CE] dark:bg-[#243016]/50 border-[#C5DE7A] dark:border-[#364720] text-[#243016] dark:text-[#CBE766]'
                }`}
              >
                {creditEval.action === 'BLOCK' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : null}
                <span>
                  Política: {creditEval.enforcement} · Resultado: {creditEval.action}
                  {creditEval.reason ? ` — ${creditEval.reason}` : ' (Operación dentro de margen)'}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px] pt-1">
        <div className="p-3 rounded-[10px] studio-elevated border border-[var(--studio-border)]">
          <div className="font-bold text-[var(--studio-ink)] mb-1">Contactos ({bp.contacts.length})</div>
          {bp.contacts.length === 0 ? (
            <p className="text-[var(--studio-muted)]">Sin contactos registrados.</p>
          ) : (
            bp.contacts.slice(0, 3).map((c) => (
              <div key={c.contactId} className="text-[var(--studio-body)] truncate">
                {c.firstName ?? c.contactCode} {c.lastName ?? ''} {c.email ? `· ${c.email}` : ''}
              </div>
            ))
          )}
        </div>
        <div className="p-3 rounded-[10px] studio-elevated border border-[var(--studio-border)]">
          <div className="font-bold text-[var(--studio-ink)] mb-1">Direcciones ({bp.addresses.length})</div>
          {bp.addresses.length === 0 ? (
            <p className="text-[var(--studio-muted)]">Sin direcciones registradas.</p>
          ) : (
            bp.addresses.slice(0, 3).map((a) => (
              <div key={a.addressId} className="text-[var(--studio-body)] truncate">
                {a.addressType}: {a.addressName} {a.city ? `(${a.city})` : ''}
              </div>
            ))
          )}
        </div>
        <div className="p-3 rounded-[10px] studio-elevated border border-[var(--studio-border)]">
          <div className="font-bold text-[var(--studio-ink)] mb-1">Cuentas Bancarias ({bp.bankAccounts.length})</div>
          {bp.bankAccounts.length === 0 ? (
            <p className="text-[var(--studio-muted)]">Sin cuentas bancarias.</p>
          ) : (
            bp.bankAccounts.slice(0, 3).map((b) => (
              <div key={b.bpBankId} className="font-mono text-[var(--studio-body)] truncate">
                {b.bankCode} · {b.accountNumber}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function Mod07OverviewHub() {
  const [bps, setBps] = useState<BpMasterDto[]>([]);
  const [groups, setGroups] = useState<BpGroupDto[]>([]);
  const [agreements, setAgreements] = useState<BlanketAgreementDto[]>([]);
  const [selectedBp, setSelectedBp] = useState<BpMasterDto | null>(null);
  const [editingBp, setEditingBp] = useState<BpMasterDto | null>(null);
  const [viewMode, setViewMode] = useState<'CARDS' | 'TABLE'>('CARDS');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'CUSTOMER' | 'VENDOR' | 'LEAD'>('ALL');
  const [err, setErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const [bpRes, grpRes, agrRes] = await Promise.all([
        mod07FetchJson<{ items: BpMasterDto[] }>('/api/v1/business-partners'),
        mod07FetchJson<{ items: BpGroupDto[] }>('/api/v1/business-partners/groups'),
        mod07FetchJson<{ items: BlanketAgreementDto[] }>('/api/v1/business-partners/blanket-agreements'),
      ]);
      setBps(bpRes.items ?? []);
      setGroups(grpRes.items ?? []);
      setAgreements(agrRes.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando Socios de Negocios');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const customers = bps.filter((b) => b.bpType === 'CUSTOMER').length;
  const vendors = bps.filter((b) => b.bpType === 'VENDOR').length;
  const leads = bps.filter((b) => b.bpType === 'LEAD').length;
  const approvedAgrs = agreements.filter((a) => a.status === 'APPROVED').length;
  const filteredBps = bps.filter((bp) => {
    if (typeFilter !== 'ALL' && bp.bpType !== typeFilter) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      bp.bpName.toLowerCase().includes(q) ||
      bp.bpCode.toLowerCase().includes(q) ||
      (bp.taxId ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <Mod07Notice error={err} ok={okMsg} />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Clientes activos</div>
          <div className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">{customers}</div>
          <div className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">{leads} Prospectos por convertir</div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Proveedores</div>
          <div className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">{vendors}</div>
          <div className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">{groups.length} grupos configurados</div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Acuerdos Globales</div>
          <div className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">{approvedAgrs}</div>
          <div className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">{agreements.length} registrados en total</div>
        </div>
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Acciones rápidas</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link href="/erp/business-partners/master" className={MOD07_BTN_PRIMARY}>
              Nuevo Socio
            </Link>
            <Link href="/erp/business-partners/dunning" className={MOD07_BTN_SECONDARY}>
              Reclamaciones
            </Link>
          </div>
        </div>
      </div>

      {editingBp && (
        <BpEditPanel
          key={editingBp.bpId}
          bp={editingBp}
          onClose={() => setEditingBp(null)}
          onSaved={async (updated) => {
            setEditingBp(null);
            setSelectedBp(updated);
            setOkMsg(`Socio '${updated.bpCode}' actualizado correctamente.`);
            await load();
          }}
        />
      )}

      {selectedBp && (
        <BpFicha360Panel
          bp={selectedBp}
          onClose={() => setSelectedBp(null)}
          onEdit={() => setEditingBp(selectedBp)}
        />
      )}

      <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)] space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Clientes y proveedores ({filteredBps.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute left-3 top-2.5" />
              <input
                aria-label="Buscar socio comercial"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar nombre, código o RUC..."
                className={`${MOD07_INPUT} pl-8 py-1.5 min-w-[210px]`}
              />
            </div>
            <select
              aria-label="Filtrar por tipo de socio"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
              className={`${MOD07_INPUT} w-auto py-1.5`}
            >
              <option value="ALL">Todos</option>
              <option value="CUSTOMER">Clientes</option>
              <option value="VENDOR">Proveedores</option>
              <option value="LEAD">Prospectos</option>
            </select>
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
            <button type="button" onClick={() => void load()} className={MOD07_BTN_SECONDARY}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        {viewMode === 'CARDS' ? (
          filteredBps.length === 0 ? (
            <div className="py-6 text-center text-[13px] text-[var(--studio-muted)]">
              No hay socios comerciales con ese filtro. Usá &quot;Nuevo Socio&quot; para registrar un cliente o proveedor.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredBps.map((bp) => {
                const initials = bp.bpName
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((w) => w[0] ?? '')
                  .join('')
                  .toUpperCase() || 'SN';
                const isVendor = bp.bpType === 'VENDOR';
                return (
                  <div
                    key={bp.bpId}
                    className="rounded-[12px] p-3.5 border border-[var(--studio-border)] bg-[var(--studio-surface)] space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-[#143D2E] text-white text-[12px] font-bold flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-[13.5px] text-[var(--studio-ink)] truncate">
                            {bp.bpName}
                          </p>
                          <p className="text-[11px] font-mono text-[var(--studio-muted)] truncate">
                            {bp.bpCode} · RUC {bp.taxId ?? 'S/D'}
                          </p>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-[6px] border border-[var(--studio-border)] text-[10.5px] font-semibold shrink-0">
                        {isVendor ? 'Proveedor' : bp.bpType === 'LEAD' ? 'Prospecto' : 'Cliente'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[12px] pt-1 border-t border-[var(--studio-border)]/70">
                      <span className="text-[var(--studio-muted)]">Saldo {isVendor ? 'CxP' : 'CxC'}</span>
                      <span className="tabular-nums font-bold text-[var(--studio-ink)]">
                        Gs. {fmtMod07Num(bp.accountBalanceLc, 0)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedBp(bp)}
                        className={MOD07_BTN_SECONDARY}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Ficha 360°</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingBp(bp)}
                        className={MOD07_BTN_SECONDARY}
                      >
                        <span>Editar</span>
                      </button>
                      {isVendor ? (
                        <Link href="/erp/purchasing/orders" className={MOD07_BTN_SECONDARY}>
                          <span>Ordenar Compra</span>
                        </Link>
                      ) : (
                        <Link href="/erp/sales/invoices" className={MOD07_BTN_SECONDARY}>
                          <span>Facturar</span>
                        </Link>
                      )}
                      {Number(bp.accountBalanceLc ?? 0) > 0 && (
                        <Link
                          href={isVendor ? '/erp/banking/outgoing-payments' : '/erp/banking/incoming-payments'}
                          className={MOD07_BTN_PRIMARY}
                        >
                          <span>{isVendor ? 'Pagar' : 'Cobrar'}</span>
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px] text-left">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Código</th>
                  <th className="py-2 pr-3">Razón Social</th>
                  <th className="py-2 pr-3">Tipo</th>
                  <th className="py-2 pr-3">RUC / ID</th>
                  <th className="py-2 pr-3 text-right">Saldo CxC / CxP</th>
                  <th className="py-2 pr-3 text-right">Límite Crédito</th>
                  <th className="py-2 pr-3 text-right">Ficha 360°</th>
                </tr>
              </thead>
              <tbody>
                {filteredBps.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-[var(--studio-muted)]">
                      No hay socios comerciales con ese filtro.
                    </td>
                  </tr>
                ) : (
                  filteredBps.map((bp) => (
                    <tr key={bp.bpId} className="border-b border-[var(--studio-border)]/60">
                      <td className="py-2 pr-3 font-mono font-semibold text-[var(--studio-ink)]">{bp.bpCode}</td>
                      <td className="py-2 pr-3 text-[var(--studio-ink)]">{bp.bpName}</td>
                      <td className="py-2 pr-3 text-[var(--studio-muted)]">{bp.bpType}</td>
                      <td className="py-2 pr-3 font-mono text-[var(--studio-muted)]">{bp.taxId ?? '—'}</td>
                      <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-ink)]">
                        {fmtMod07Num(bp.accountBalanceLc, 0)}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-muted)]">
                        {fmtMod07Num(bp.creditLimitLc, 0)}
                      </td>
                      <td className="py-2 pr-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedBp(bp)}
                            className={MOD07_BTN_SECONDARY}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Ver ficha 360°</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingBp(bp)}
                            className={MOD07_BTN_SECONDARY}
                          >
                            <span>Editar</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Mod07MasterEnrichedView() {
  const [bps, setBps] = useState<BpMasterDto[]>([]);
  const [selectedBp, setSelectedBp] = useState<BpMasterDto | null>(null);
  const [editingBp, setEditingBp] = useState<BpMasterDto | null>(null);
  const [bpCode, setBpCode] = useState('');
  const [bpName, setBpName] = useState('');
  const [bpType, setBpType] = useState<'CUSTOMER' | 'VENDOR' | 'LEAD'>('CUSTOMER');
  const [taxDocType, setTaxDocType] = useState<PyTaxDocType>('RUC');
  const [taxId, setTaxId] = useState('');
  const [pyTaxpayerType, setPyTaxpayerType] = useState<PyTaxpayerType>('CONTRIBUYENTE_IRE_IVA');
  const [paymentConditionCode, setPaymentConditionCode] =
    useState<PyPaymentConditionCode>('CONTADO');
  const [creditLimitLc, setCreditLimitLc] = useState('50000000');
  const [creditLimitEnforcement, setCreditLimitEnforcement] =
    useState<PyCreditEnforcement>('WARN');
  const [whtLiable, setWhtLiable] = useState(false);
  const [defaultWhtCode, setDefaultWhtCode] = useState('RET-IVA-30');
  const [vendorTimbradoNumber, setVendorTimbradoNumber] = useState('');
  const [vendorTimbradoValidTo, setVendorTimbradoValidTo] = useState('');
  const [pyDepartmentCode, setPyDepartmentCode] = useState<number>(1);
  const [pyCityName, setPyCityName] = useState('Asunción');
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await mod07FetchJson<{ items: BpMasterDto[] }>('/api/v1/business-partners');
      setBps(r.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error listando socios');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const idValidation =
    taxDocType === 'INNOMINADO' || taxId.trim()
      ? validateParaguayPartnerIdentity(taxDocType, taxId)
      : null;

  const vendorTimbradoInvalid =
    bpType === 'VENDOR' &&
    vendorTimbradoNumber.trim().length > 0 &&
    !validateTimbradoNumber(vendorTimbradoNumber);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      setOk(null);
      if (idValidation && !idValidation.valid) {
        setErr(idValidation.error ?? 'Documento tributario inválido.');
        return;
      }
      if (vendorTimbradoInvalid) {
        setErr('El timbrado del proveedor debe tener exactamente 8 dígitos.');
        return;
      }
      const res = await mod07FetchJson<{ item: BpMasterDto }>('/api/v1/business-partners', {
        method: 'POST',
        body: JSON.stringify({
          bpCode,
          bpName,
          bpType,
          taxDocType,
          taxId: idValidation ? idValidation.formatted : taxId || undefined,
          pyTaxpayerType,
          paymentConditionCode,
          creditLimitLc,
          creditLimitEnforcement,
          whtLiable,
          defaultWhtCode: whtLiable ? defaultWhtCode : null,
          vendorTimbradoNumber:
            bpType === 'VENDOR' && vendorTimbradoNumber.trim()
              ? vendorTimbradoNumber.trim()
              : null,
          vendorTimbradoValidTo:
            bpType === 'VENDOR' && vendorTimbradoValidTo ? vendorTimbradoValidTo : null,
          pyDepartmentCode,
          pyCityName,
        }),
      });
      setOk(`Socio '${res.item.bpCode}' registrado en PostgreSQL.`);
      setBpCode('');
      setBpName('');
      setTaxId('');
      setVendorTimbradoNumber('');
      setVendorTimbradoValidTo('');
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error creando socio');
    }
  };

  const [convertingLeadId, setConvertingLeadId] = useState<number | null>(null);
  const [convertLeadRuc, setConvertLeadRuc] = useState('');

  const handleConvertLead = async (bp: BpMasterDto, explicitTaxId?: string) => {
    const candidate = (explicitTaxId ?? bp.taxId ?? '').trim();
    const rucCheck = validateParaguayRuc(candidate);
    if (!candidate || !rucCheck.valid) {
      setConvertingLeadId(bp.bpId);
      setConvertLeadRuc(candidate);
      setErr(
        rucCheck.error ??
          `Ingresá un RUC paraguayo válido (Módulo 11, ej. 80012345-7) para convertir al Lead '${bp.bpCode}' en Cliente.`
      );
      return;
    }
    try {
      setErr(null);
      await mod07FetchJson(`/api/v1/business-partners/${bp.bpId}/convert-lead`, {
        method: 'POST',
        body: JSON.stringify({ taxId: rucCheck.formatted }),
      });
      setConvertingLeadId(null);
      setConvertLeadRuc('');
      setOk(`Lead '${bp.bpCode}' convertido a CUSTOMER (RUC ${rucCheck.formatted}).`);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error convirtiendo Lead');
    }
  };

  return (
    <div className="space-y-6">
      <div className="studio-card rounded-[14px] p-4 sm:p-5 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Nuevo socio comercial
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Clientes, proveedores y prospectos con RUC verificado y límite de crédito.
            </p>
          </div>
          <button type="button" onClick={() => void load()} className={MOD07_BTN_SECONDARY}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Recargar</span>
          </button>
        </div>

        <Mod07Notice error={err} ok={ok} />

        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-start">
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Código SN</label>
            <input className={`${MOD07_INPUT} font-mono`} value={bpCode} onChange={(e) => setBpCode(e.target.value)} placeholder="C-00501" required />
          </div>
          <div className="lg:col-span-2">
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Razón Social / Nombre</label>
            <input className={MOD07_INPUT} value={bpName} onChange={(e) => setBpName(e.target.value)} placeholder="Comercial Paraguaya S.A." required />
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Tipo Socio</label>
            <select className={MOD07_INPUT} value={bpType} onChange={(e) => setBpType(e.target.value as 'CUSTOMER' | 'VENDOR' | 'LEAD')}>
              <option value="CUSTOMER">Cliente</option>
              <option value="VENDOR">Proveedor</option>
              <option value="LEAD">Lead / Prospecto</option>
            </select>
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Tipo Documento</label>
            <select className={MOD07_INPUT} value={taxDocType} onChange={(e) => setTaxDocType(e.target.value as PyTaxDocType)}>
              {Object.entries(PY_TAX_DOC_TYPE_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>{lbl}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">N° Documento / RUC</label>
            <input
              className={`${MOD07_INPUT} font-mono`}
              value={taxId}
              onChange={(e) => setTaxId(e.target.value)}
              placeholder={taxDocType === 'RUC' ? '80045120-1' : taxDocType === 'CI' ? '4512980' : '0'}
              disabled={taxDocType === 'INNOMINADO'}
            />
            {idValidation && !idValidation.valid && (
              <div className="mt-1 space-y-1 text-[11px] text-[#B42318] dark:text-[#FCA5A5]">
                <div>{idValidation.error}</div>
                {taxDocType === 'RUC' && idValidation.base && idValidation.dvComputed !== undefined && (
                  <button
                    type="button"
                    onClick={() => setTaxId(idValidation.formatted)}
                    className="px-2 py-0.5 rounded studio-elevated border border-[var(--studio-border)] text-[var(--studio-ink)] font-mono font-bold cursor-pointer"
                  >
                    Aplicar {idValidation.formatted}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Tipo Contribuyente</label>
            <select className={MOD07_INPUT} value={pyTaxpayerType} onChange={(e) => setPyTaxpayerType(e.target.value as PyTaxpayerType)}>
              {Object.entries(PY_TAXPAYER_TYPE_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>{lbl}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Condición de Pago</label>
            <select className={MOD07_INPUT} value={paymentConditionCode} onChange={(e) => setPaymentConditionCode(e.target.value as PyPaymentConditionCode)}>
              {PY_PAYMENT_CONDITIONS.map((p) => (
                <option key={p.code} value={p.code}>{p.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Límite Crédito (Gs.)</label>
            <input className={`${MOD07_INPUT} font-mono tabular-nums`} value={creditLimitLc} onChange={(e) => setCreditLimitLc(e.target.value)} />
          </div>
          <div className="lg:col-span-2">
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Acción al superar crédito</label>
            <select className={MOD07_INPUT} value={creditLimitEnforcement} onChange={(e) => setCreditLimitEnforcement(e.target.value as PyCreditEnforcement)}>
              {Object.entries(PY_CREDIT_ENFORCEMENT_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>{lbl}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Departamento PY</label>
            <select
              className={MOD07_INPUT}
              value={pyDepartmentCode}
              onChange={(e) => {
                const code = Number(e.target.value);
                setPyDepartmentCode(code);
                const found = PY_DEPARTMENTS_SIFEN.find((d) => d.code === code);
                if (found) setPyCityName(found.principalCity);
              }}
            >
              {PY_DEPARTMENTS_SIFEN.map((d) => (
                <option key={d.code} value={d.code}>{String(d.code).padStart(2, '0')} · {d.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Ciudad</label>
            <input className={MOD07_INPUT} value={pyCityName} onChange={(e) => setPyCityName(e.target.value)} />
          </div>

          <div className="flex flex-col justify-center pt-5">
            <label className="flex items-center gap-2 text-[12px] font-semibold text-[var(--studio-body)] cursor-pointer">
              <input type="checkbox" checked={whtLiable} onChange={(e) => setWhtLiable(e.target.checked)} className="accent-[#6E8B14]" />
              <span>Aplica retención</span>
            </label>
          </div>
          {whtLiable && (
            <div>
              <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Código Retención</label>
              <select className={MOD07_INPUT} value={defaultWhtCode} onChange={(e) => setDefaultWhtCode(e.target.value)}>
                {PY_WHT_CODES.map((w) => (
                  <option key={w.code} value={w.code}>{w.code} ({w.ratePct}%)</option>
                ))}
              </select>
            </div>
          )}

          {bpType === 'VENDOR' && (
            <>
              <div>
                <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Timbrado Proveedor</label>
                <input
                  className={`${MOD07_INPUT} font-mono`}
                  maxLength={8}
                  placeholder="16842519"
                  value={vendorTimbradoNumber}
                  onChange={(e) => setVendorTimbradoNumber(e.target.value)}
                />
                {vendorTimbradoInvalid && (
                  <span className="text-[11px] text-[#B42318] dark:text-[#FCA5A5]">Debe tener 8 dígitos</span>
                )}
              </div>
              <div>
                <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Vigencia Timbrado</label>
                <input
                  type="date"
                  className={`${MOD07_INPUT} font-mono`}
                  value={vendorTimbradoValidTo}
                  onChange={(e) => setVendorTimbradoValidTo(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="sm:col-span-2 lg:col-span-6 flex justify-end">
            <button type="submit" className={MOD07_BTN_PRIMARY}>
              <Save className="w-3.5 h-3.5" />
              <span>Registrar en Maestro SN</span>
            </button>
          </div>
        </form>

        {editingBp && (
        <BpEditPanel
          key={editingBp.bpId}
          bp={editingBp}
          onClose={() => setEditingBp(null)}
          onSaved={async (updated) => {
            setEditingBp(null);
            setSelectedBp(updated);
            setOk(`Socio '${updated.bpCode}' actualizado correctamente.`);
            await load();
          }}
        />
      )}

      {selectedBp && (
        <BpFicha360Panel
          bp={selectedBp}
          onClose={() => setSelectedBp(null)}
          onEdit={() => setEditingBp(selectedBp)}
        />
      )}

        <ErpResponsiveTable
          rows={bps}
          rowKey={(b) => b.bpId}
          tableClassName="w-full text-[12.5px] text-left"
          emptyText="Sin clientes o proveedores registrados."
          mobileTitle={(b) => b.bpName}
          mobileSubtitle={(b) => `${b.bpCode} · ${b.taxDocType}: ${b.taxId ?? '—'}`}
          mobileBadge={(b) => (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border border-[var(--studio-border)] bg-[var(--studio-elevated)]">
              {b.bpType}
            </span>
          )}
          mobileActions={(b) => (
            <div className="inline-flex flex-wrap items-center gap-1.5 justify-end w-full">
              <button type="button" onClick={() => setSelectedBp(b)} className={MOD07_BTN_SECONDARY}>
                <Eye className="w-3.5 h-3.5" />
                <span>Ficha 360°</span>
              </button>
              <button type="button" onClick={() => setEditingBp(b)} className={MOD07_BTN_SECONDARY}>
                <span>Editar</span>
              </button>
              {b.bpType === 'LEAD' && convertingLeadId === b.bpId ? (
                <div className="inline-flex flex-wrap items-center gap-1.5 w-full pt-1">
                  <input
                    type="text"
                    aria-label={`RUC para convertir ${b.bpCode}`}
                    placeholder="80012345-7"
                    value={convertLeadRuc}
                    onChange={(e) => setConvertLeadRuc(e.target.value)}
                    className={`${MOD07_INPUT} font-mono flex-1 min-w-[130px] min-h-[40px] sm:text-[12px]`}
                  />
                  <button
                    type="button"
                    onClick={() => void handleConvertLead(b, convertLeadRuc)}
                    className={MOD07_BTN_PRIMARY}
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Confirmar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConvertingLeadId(null);
                      setConvertLeadRuc('');
                      setErr(null);
                    }}
                    className={MOD07_BTN_SECONDARY}
                  >
                    Cancelar
                  </button>
                </div>
              ) : b.bpType === 'LEAD' ? (
                <button type="button" onClick={() => void handleConvertLead(b)} className={MOD07_BTN_SECONDARY}>
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Convertir</span>
                </button>
              ) : null}
            </div>
          )}
          columns={[
            {
              key: 'code',
              header: 'Código',
              hideOnMobile: true,
              cellClassName: 'font-mono font-semibold text-[var(--studio-ink)]',
              render: (b) => b.bpCode,
            },
            {
              key: 'name',
              header: 'Razón Social',
              hideOnMobile: true,
              cellClassName: 'text-[var(--studio-ink)]',
              render: (b) => b.bpName,
            },
            {
              key: 'type',
              header: 'Tipo',
              hideOnMobile: true,
              cellClassName: 'text-[var(--studio-muted)]',
              render: (b) => b.bpType,
            },
            {
              key: 'tax',
              header: 'Doc / RUC',
              hideOnMobile: true,
              cellClassName: 'font-mono text-[var(--studio-muted)]',
              render: (b) => `${b.taxDocType}: ${b.taxId ?? '—'}`,
            },
            {
              key: 'credit',
              header: 'Condición / Límite',
              cellClassName: 'text-[11.5px] font-mono tabular-nums text-[var(--studio-body)]',
              render: (b) =>
                `${b.paymentConditionCode} · Gs. ${fmtMod07Num(b.creditLimitLc, 0)} (${b.creditLimitEnforcement})`,
            },
            {
              key: 'contacts',
              header: 'Contactos / Dir.',
              align: 'right',
              cellClassName: 'tabular-nums text-[var(--studio-muted)]',
              render: (b) => `${b.contacts.length} / ${b.addresses.length}`,
            },
            {
              key: 'actions',
              header: 'Acciones',
              align: 'right',
              hideOnMobile: true,
              render: (b) => (
                <div className="inline-flex items-center gap-1.5 justify-end">
                  <button type="button" onClick={() => setSelectedBp(b)} className={MOD07_BTN_SECONDARY}>
                    <Eye className="w-3.5 h-3.5" />
                    <span>Ficha 360°</span>
                  </button>
                  <button type="button" onClick={() => setEditingBp(b)} className={MOD07_BTN_SECONDARY}>
                    <span>Editar</span>
                  </button>
                  {b.bpType === 'LEAD' && convertingLeadId === b.bpId ? (
                    <div className="inline-flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        aria-label={`RUC para convertir ${b.bpCode}`}
                        placeholder="80012345-7"
                        value={convertLeadRuc}
                        onChange={(e) => setConvertLeadRuc(e.target.value)}
                        className={`${MOD07_INPUT} font-mono w-32 min-h-[32px] py-1 sm:text-[12px]`}
                      />
                      <button
                        type="button"
                        onClick={() => void handleConvertLead(b, convertLeadRuc)}
                        className={MOD07_BTN_PRIMARY}
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Confirmar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConvertingLeadId(null);
                          setConvertLeadRuc('');
                          setErr(null);
                        }}
                        className={MOD07_BTN_SECONDARY}
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : b.bpType === 'LEAD' ? (
                    <button
                      type="button"
                      onClick={() => void handleConvertLead(b)}
                      className={MOD07_BTN_SECONDARY}
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Convertir</span>
                    </button>
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}

export function ErpBpModule07Screens({
  pathname,
  resolved,
}: {
  pathname: string;
  resolved: ErpResolvedRoute;
}) {
  const clean = pathname.replace(/\/+$/, '');

  const renderBody = () => {
    switch (clean) {
      case '/erp/business-partners':
        return <Mod07OverviewHub />;
      case '/erp/business-partners/master':
        return <Mod07MasterEnrichedView />;
      case '/erp/business-partners/catalog-numbers':
        return <Mod07CatalogView />;
      case '/erp/business-partners/blanket-agreements':
        return <Mod07BlanketAgreementsView />;
      case '/erp/business-partners/reconciliations':
        return <Mod07ReconciliationsView />;
      case '/erp/business-partners/dunning':
        return <Mod07DunningView />;
      case '/erp/business-partners/reports':
        return <Mod07ReportsView />;
      default:
        return <Mod07OverviewHub />;
    }
  };

  return (
    <div className="space-y-4">
      <ErpModuleHeader
        title={resolved.submodule?.label ?? resolved.module.label}
        subtitle="Maestro de clientes, proveedores, acuerdos globales y reconciliaciones."
      >
        <Mod07SubNav pathname={clean} />
      </ErpModuleHeader>
      {renderBody()}
    </div>
  );
}
