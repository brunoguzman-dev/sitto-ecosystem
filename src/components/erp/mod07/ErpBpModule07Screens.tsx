'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Building2,
  Eye,
  PlusCircle,
  RefreshCw,
  Save,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import type { ErpResolvedRoute } from '@/erp/navigation/erp-sidebar-tree';
import { ErpBusinessPartnerMasterScreen } from '@/components/erp/o2c';
import {
  PY_CREDIT_ENFORCEMENT_LABELS,
  PY_DEPARTMENTS_SIFEN,
  PY_PAYMENT_CONDITIONS,
  PY_TAX_DOC_TYPE_LABELS,
  PY_TAXPAYER_TYPE_LABELS,
  PY_WHT_CODES,
  validateParaguayPartnerIdentity,
  validateTimbradoNumber,
  type PyCreditEnforcement,
  type PyPaymentConditionCode,
  type PyTaxDocType,
  type PyTaxpayerType,
} from '@/lib/paraguay-catalog-2026';
import type {
  BlanketAgreementDto,
  BpCatalogNumberDto,
  BpCreditEvaluationDto,
  BpDunningRunDto,
  BpDunningTermDto,
  BpGroupDto,
  BpMasterDto,
  BpReconOpenItemDto,
  HistoricalAgingReportDto,
} from '@/modules/mdm/mod07-shared';
import {
  fmtMod07Num,
  MOD07_BTN_PRIMARY,
  MOD07_BTN_SECONDARY,
  MOD07_INPUT,
  mod07FetchJson,
  Mod07Notice,
  Mod07SubNav,
} from './mod07-client';

function BpFicha360Panel({
  bp,
  onClose,
}: {
  bp: BpMasterDto;
  onClose: () => void;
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
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar ficha 360 del socio"
          className="p-1.5 rounded-[8px] studio-elevated text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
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
                className="w-32 px-2.5 py-1 rounded-[7px] bg-[var(--studio-surface)] border border-[var(--studio-border)] font-mono tabular-nums text-[12px] text-[var(--studio-ink)]"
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
  const [err, setErr] = useState<string | null>(null);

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

  return (
    <div className="space-y-4">
      <Mod07Notice error={err} ok={null} />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
          <div className="text-[12px] font-semibold text-[var(--studio-muted)]">Clientes activos</div>
          <div className="text-[24px] font-bold tabular-nums text-[var(--studio-ink)]">{customers}</div>
          <div className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">{leads} Leads pendientes de conversión</div>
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
              Maestro SN
            </Link>
            <Link href="/erp/business-partners/dunning" className={MOD07_BTN_SECONDARY}>
              Reclamaciones
            </Link>
          </div>
        </div>
      </div>

      {selectedBp && <BpFicha360Panel bp={selectedBp} onClose={() => setSelectedBp(null)} />}

      <div className="studio-card rounded-[12px] p-4 border border-[var(--studio-border)]">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
            Directorio Unificado de Socios de Negocios
          </h2>
          <button type="button" onClick={() => void load()} className={MOD07_BTN_SECONDARY}>
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualizar</span>
          </button>
        </div>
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
              {bps.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[var(--studio-muted)]">
                    No hay socios comerciales registrados aún. Usá &quot;Maestro SN&quot; para dar de alta tu primer cliente o proveedor.
                  </td>
                </tr>
              ) : (
                bps.map((bp) => (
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
                      <button
                        type="button"
                        onClick={() => setSelectedBp(bp)}
                        className={MOD07_BTN_SECONDARY}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Ver ficha 360°</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Mod07MasterEnrichedView() {
  const [bps, setBps] = useState<BpMasterDto[]>([]);
  const [selectedBp, setSelectedBp] = useState<BpMasterDto | null>(null);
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

  const handleConvertLead = async (bp: BpMasterDto) => {
    try {
      setErr(null);
      await mod07FetchJson(`/api/v1/business-partners/${bp.bpId}/convert-lead`, {
        method: 'POST',
        body: JSON.stringify({ taxId: bp.taxId || '80099900-2' }),
      });
      setOk(`Lead '${bp.bpCode}' convertido a CUSTOMER.`);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error convirtiendo Lead');
    }
  };

  return (
    <div className="space-y-6">
      <ErpBusinessPartnerMasterScreen />

      <div className="studio-card rounded-[14px] p-4 sm:p-5 border border-[var(--studio-border)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
              Alta Transaccional Paraguay (Clientes, Proveedores y Leads)
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Validación de RUC Módulo 11, límite de crédito con bloqueo configurable y timbrado/retenciones de proveedor.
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

        {selectedBp && <BpFicha360Panel bp={selectedBp} onClose={() => setSelectedBp(null)} />}

        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] text-left">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Código</th>
                <th className="py-2 pr-3">Razón Social</th>
                <th className="py-2 pr-3">Tipo</th>
                <th className="py-2 pr-3">Doc / RUC</th>
                <th className="py-2 pr-3">Condición / Límite</th>
                <th className="py-2 pr-3 text-right">Contactos / Dir.</th>
                <th className="py-2 pr-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {bps.map((b) => (
                <tr key={b.bpId} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-3 font-mono font-semibold text-[var(--studio-ink)]">{b.bpCode}</td>
                  <td className="py-2 pr-3 text-[var(--studio-ink)]">{b.bpName}</td>
                  <td className="py-2 pr-3 text-[var(--studio-muted)]">{b.bpType}</td>
                  <td className="py-2 pr-3 font-mono text-[var(--studio-muted)]">
                    {b.taxDocType}: {b.taxId ?? '—'}
                  </td>
                  <td className="py-2 pr-3 text-[11.5px] font-mono tabular-nums text-[var(--studio-body)]">
                    {b.paymentConditionCode} · Gs. {fmtMod07Num(b.creditLimitLc, 0)} ({b.creditLimitEnforcement})
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-muted)]">
                    {b.contacts.length} / {b.addresses.length}
                  </td>
                  <td className="py-2 pr-3 text-right">
                    <div className="inline-flex items-center gap-1.5 justify-end">
                      <button
                        type="button"
                        onClick={() => setSelectedBp(b)}
                        className={MOD07_BTN_SECONDARY}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Ficha 360°</span>
                      </button>
                      {b.bpType === 'LEAD' && (
                        <button type="button" onClick={() => void handleConvertLead(b)} className={MOD07_BTN_SECONDARY}>
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Convertir</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Mod07CatalogView() {
  const [items, setItems] = useState<BpCatalogNumberDto[]>([]);
  const [bpCode, setBpCode] = useState('C-IND-SUR');
  const [itemCode, setItemCode] = useState('ART-1001');
  const [bpCatalogNo, setBpCatalogNo] = useState('');
  const [desc, setDesc] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await mod07FetchJson<{ items: BpCatalogNumberDto[] }>('/api/v1/business-partners/catalog-numbers');
      setItems(r.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando catálogo SN');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      setOk(null);
      await mod07FetchJson('/api/v1/business-partners/catalog-numbers', {
        method: 'POST',
        body: JSON.stringify({ bpCode, itemCode, bpCatalogNo, bpItemDescription: desc }),
      });
      setOk(`Mapeo '${bpCatalogNo}' <-> '${itemCode}' guardado.`);
      setBpCatalogNo('');
      setDesc('');
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error guardando catálogo');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
        Catálogo de Números de Artículo por Socio de Negocios
      </h2>
      <Mod07Notice error={err} ok={ok} />
      <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Código SN</label>
          <input className={MOD07_INPUT} value={bpCode} onChange={(e) => setBpCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Artículo Interno</label>
          <input className={MOD07_INPUT} value={itemCode} onChange={(e) => setItemCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">SKU Externo SN</label>
          <input className={MOD07_INPUT} value={bpCatalogNo} onChange={(e) => setBpCatalogNo(e.target.value)} placeholder="SKU-CLI-900" required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Descripción Externa</label>
          <input className={MOD07_INPUT} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Descripción cliente" />
        </div>
        <div className="sm:col-span-4 flex justify-end">
          <button type="submit" className={MOD07_BTN_PRIMARY}>
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Vincular SKU de SN</span>
          </button>
        </div>
      </form>
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px] text-left">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Socio</th>
              <th className="py-2 pr-3">SKU Externo (SN)</th>
              <th className="py-2 pr-3">Artículo Interno</th>
              <th className="py-2 pr-3">Descripción</th>
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.catalogId} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 text-[var(--studio-ink)]">{c.bpCode} — {c.bpName}</td>
                <td className="py-2 pr-3 font-mono font-semibold text-[var(--studio-ink)]">{c.bpCatalogNo}</td>
                <td className="py-2 pr-3 font-mono text-[var(--studio-muted)]">{c.itemCode}</td>
                <td className="py-2 pr-3 text-[var(--studio-muted)]">{c.bpItemDescription ?? c.itemName}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Mod07BlanketAgreementsView() {
  const [items, setItems] = useState<BlanketAgreementDto[]>([]);
  const [bpCode, setBpCode] = useState('C-IND-SUR');
  const [itemCode, setItemCode] = useState('ART-1001');
  const [plannedQty, setPlannedQty] = useState('100');
  const [unitPriceDoc, setUnitPriceDoc] = useState('3150000');
  const [agreementType, setAgreementType] = useState<'GENERAL' | 'SPECIFIC'>('SPECIFIC');
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await mod07FetchJson<{ items: BlanketAgreementDto[] }>('/api/v1/business-partners/blanket-agreements');
      setItems(r.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando acuerdos');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setErr(null);
      await mod07FetchJson('/api/v1/business-partners/blanket-agreements', {
        method: 'POST',
        body: JSON.stringify({
          agreementScope: 'SALES',
          agreementType,
          agreementMethod: 'ITEM',
          bpCode,
          currencyCode: 'PYG',
          description: 'Acuerdo comercial anual',
          startDate: '2026-01-01',
          endDate: '2026-12-31',
          status: 'APPROVED',
          lines: [{ itemCode, plannedQty, unitPriceDoc }],
        }),
      });
      setOk('Acuerdo Global creado y aprobado.');
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error creando acuerdo');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
        Acuerdos Globales de Ventas y Compras (ObjType 1250000025)
      </h2>
      <Mod07Notice error={err} ok={ok} />
      <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Socio</label>
          <input className={MOD07_INPUT} value={bpCode} onChange={(e) => setBpCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Tipo</label>
          <select className={MOD07_INPUT} value={agreementType} onChange={(e) => setAgreementType(e.target.value as 'GENERAL' | 'SPECIFIC')}>
            <option value="SPECIFIC">Específico (Estricto)</option>
            <option value="GENERAL">General</option>
          </select>
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Artículo</label>
          <input className={MOD07_INPUT} value={itemCode} onChange={(e) => setItemCode(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Cantidad Planificada</label>
          <input className={MOD07_INPUT} value={plannedQty} onChange={(e) => setPlannedQty(e.target.value)} required />
        </div>
        <div>
          <label className="block text-[11.5px] font-semibold text-[var(--studio-muted)] mb-1">Precio Pactado</label>
          <input className={MOD07_INPUT} value={unitPriceDoc} onChange={(e) => setUnitPriceDoc(e.target.value)} required />
        </div>
        <div className="sm:col-span-5 flex justify-end">
          <button type="submit" className={MOD07_BTN_PRIMARY}>
            <Save className="w-3.5 h-3.5" />
            <span>Crear y Aprobar Acuerdo</span>
          </button>
        </div>
      </form>
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px] text-left">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Nro</th>
              <th className="py-2 pr-3">Socio</th>
              <th className="py-2 pr-3">Tipo / Método</th>
              <th className="py-2 pr-3">Estado</th>
              <th className="py-2 pr-3 text-right">Planificado / Abierto</th>
            </tr>
          </thead>
          <tbody>
            {items.map((a) => (
              <tr key={a.agreementId} className="border-b border-[var(--studio-border)]/60">
                <td className="py-2 pr-3 font-mono font-semibold text-[var(--studio-ink)]">#{a.agreementNum}</td>
                <td className="py-2 pr-3 text-[var(--studio-ink)]">{a.bpCode} — {a.bpName}</td>
                <td className="py-2 pr-3 text-[var(--studio-muted)]">{a.agreementType} / {a.agreementMethod}</td>
                <td className="py-2 pr-3 font-semibold text-[var(--studio-ink)]">{a.status}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-[var(--studio-ink)]">
                  {a.lines[0] ? `${fmtMod07Num(a.lines[0].plannedQty)} / ${fmtMod07Num(a.lines[0].openQty)}` : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Mod07ReconciliationsView() {
  const [openItems, setOpenItems] = useState<BpReconOpenItemDto[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await mod07FetchJson<{ items: BpReconOpenItemDto[] }>('/api/v1/business-partners/reconciliations/open-items');
      setOpenItems(r.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando partidas abiertas');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReconcile = async () => {
    const picked = openItems.filter((i) => selected[`${i.transId}:${i.lineId}`]);
    if (picked.length < 2) {
      setErr('Seleccione al menos 2 partidas equilibradas para reconciliar.');
      return;
    }
    try {
      setErr(null);
      const res = await mod07FetchJson<{ reconNum: number; transferTransId: number | null }>(
        '/api/v1/business-partners/reconciliations',
        {
          method: 'POST',
          body: JSON.stringify({
            reconDate: new Date().toISOString().slice(0, 10),
            lines: picked.map((p) => ({
              transId: p.transId,
              lineId: p.lineId,
              amountToReconcileLc: p.openBalanceLc,
            })),
          }),
        }
      );
      setOk(`Reconciliación #${res.reconNum} ejecutada correctamente.`);
      setSelected({});
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error al reconciliar');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Reconciliaciones Internas (Individual y Multi-SN Transacción 321)
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Compense partidas abiertas de clientes, proveedores o subsidiarias en moneda local/extranjera.
          </p>
        </div>
        <button type="button" onClick={() => void handleReconcile()} className={MOD07_BTN_PRIMARY}>
          <span>Ejecutar Reconciliación Seleccionada</span>
        </button>
      </div>
      <Mod07Notice error={err} ok={ok} />
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px] text-left">
          <thead>
            <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
              <th className="py-2 pr-3">Sel</th>
              <th className="py-2 pr-3">Asiento</th>
              <th className="py-2 pr-3">Socio</th>
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3">Naturaleza</th>
              <th className="py-2 pr-3 text-right">Saldo Abierto LC</th>
            </tr>
          </thead>
          <tbody>
            {openItems.map((it) => {
              const key = `${it.transId}:${it.lineId}`;
              return (
                <tr key={key} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-3">
                    <input
                      type="checkbox"
                      checked={Boolean(selected[key])}
                      onChange={(e) =>
                        setSelected((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                    />
                  </td>
                  <td className="py-2 pr-3 font-mono text-[var(--studio-ink)]">#{it.transId}.{it.lineId}</td>
                  <td className="py-2 pr-3 text-[var(--studio-ink)]">{it.bpCode} ({it.bpType})</td>
                  <td className="py-2 pr-3 text-[var(--studio-muted)]">{it.postingDate}</td>
                  <td className="py-2 pr-3 text-[var(--studio-muted)]">{it.isCredit ? 'Crédito (Haber)' : 'Débito (Debe)'}</td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold text-[var(--studio-ink)]">
                    {fmtMod07Num(it.openBalanceLc)}
                  </td>
                </tr>
              );
            })}
            {openItems.length === 0 && (
              <tr>
                <td colSpan={6} className="py-4 text-center text-[var(--studio-muted)]">
                  Sin partidas abiertas pendientes de reconciliación en este momento.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Mod07DunningView() {
  const [terms, setTerms] = useState<BpDunningTermDto[]>([]);
  const [run, setRun] = useState<BpDunningRunDto | null>(null);
  const [runDate, setRunDate] = useState(new Date().toISOString().slice(0, 10));
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const loadTerms = useCallback(async () => {
    try {
      const r = await mod07FetchJson<{ items: BpDunningTermDto[] }>('/api/v1/business-partners/dunning/terms');
      setTerms(r.items ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error cargando condiciones de reclamación');
    }
  }, []);

  useEffect(() => {
    void loadTerms();
  }, [loadTerms]);

  const handleRecommend = async () => {
    try {
      setErr(null);
      const res = await mod07FetchJson<{ run: BpDunningRunDto }>(
        '/api/v1/business-partners/dunning/runs/recommend',
        { method: 'POST', body: JSON.stringify({ runDate }) }
      );
      setRun(res.run);
      setOk(`Asistente generó recomendación '${res.run.runCode}' (${res.run.lines.length} cuotas elegibles).`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error simulando reclamaciones');
    }
  };

  const handleExecute = async () => {
    if (!run) return;
    try {
      setErr(null);
      const res = await mod07FetchJson<{ run: BpDunningRunDto }>(
        `/api/v1/business-partners/dunning/runs/${run.runId}/execute`,
        { method: 'POST' }
      );
      setRun(res.run);
      setOk(`Corrida '${res.run.runCode}' ejecutada con emisión de avisos.`);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Error ejecutando reclamaciones');
    }
  };

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Asistente de Reclamaciones y Cobranzas (Dunning Wizard)
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Cálculo exacto de mora por cuota vencida, niveles 1..10 y auto-facturación de intereses/gastos.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input type="date" className={MOD07_INPUT} value={runDate} onChange={(e) => setRunDate(e.target.value)} />
          <button type="button" onClick={() => void handleRecommend()} className={MOD07_BTN_PRIMARY}>
            Simular Cuotas Vencidas
          </button>
          {run && run.status !== 'EXECUTED' && (
            <button type="button" onClick={() => void handleExecute()} className={MOD07_BTN_SECONDARY}>
              Ejecutar Corrida
            </button>
          )}
        </div>
      </div>
      <Mod07Notice error={err} ok={ok} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {terms.map((t) => (
          <div key={t.dunningTermId} className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-surface)]">
            <div className="font-bold text-[13px] text-[var(--studio-ink)]">{t.code} — {t.name}</div>
            <div className="text-[12px] text-[var(--studio-muted)]">
              Interés anual {t.annualInterestPct}% ({t.daysInYear} días) · {t.levels.length} niveles · Auto-contabilización: {t.autoPostType}
            </div>
          </div>
        ))}
      </div>
      {run && (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] text-left">
            <thead>
              <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                <th className="py-2 pr-3">Cliente</th>
                <th className="py-2 pr-3">Factura / Cuota</th>
                <th className="py-2 pr-3">Días Mora</th>
                <th className="py-2 pr-3">Nivel</th>
                <th className="py-2 pr-3 text-right">Saldo</th>
                <th className="py-2 pr-3 text-right">Interés + Cargo</th>
              </tr>
            </thead>
            <tbody>
              {run.lines.map((l) => (
                <tr key={l.lineNum} className="border-b border-[var(--studio-border)]/60">
                  <td className="py-2 pr-3 text-[var(--studio-ink)]">{l.bpCode} — {l.bpName}</td>
                  <td className="py-2 pr-3 font-mono text-[var(--studio-muted)]">#{l.docNum} / C{l.installmentId}</td>
                  <td className="py-2 pr-3 tabular-nums text-[var(--studio-ink)]">{l.overdueDays} días</td>
                  <td className="py-2 pr-3 text-[var(--studio-ink)]">N{l.prevDunningLevel} → N{l.newDunningLevel}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{fmtMod07Num(l.openAmountLc)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {fmtMod07Num(l.interestAmountLc)} + {fmtMod07Num(l.feeAmountLc)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Mod07ReportsView() {
  const [agingDate, setAgingDate] = useState(new Date().toISOString().slice(0, 10));
  const [bpType, setBpType] = useState<'CUSTOMER' | 'VENDOR'>('CUSTOMER');
  const [report, setReport] = useState<HistoricalAgingReportDto | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const r = await mod07FetchJson<HistoricalAgingReportDto>(
        '/api/v1/business-partners/reports/aging',
        {
          method: 'POST',
          body: JSON.stringify({ bpType, agingDate, dateBasis: 'DUE_DATE' }),
        }
      );
      setReport(r);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error generando antigüedad');
    }
  }, [agingDate, bpType]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-bold text-[var(--studio-ink)]">
            Antigüedad de Saldos Retroactiva (Historical Aging) y Cuadre Contable
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Reconstruye saldos abiertos exactos a la fecha de corte y verifica varianza 0.00 contra cuentas asociadas.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select className={MOD07_INPUT} value={bpType} onChange={(e) => setBpType(e.target.value as 'CUSTOMER' | 'VENDOR')}>
            <option value="CUSTOMER">Clientes (CxC)</option>
            <option value="VENDOR">Proveedores (CxP)</option>
          </select>
          <input type="date" className={MOD07_INPUT} value={agingDate} onChange={(e) => setAgingDate(e.target.value)} />
          <button type="button" onClick={() => void load()} className={MOD07_BTN_PRIMARY}>
            Calcular Corte
          </button>
        </div>
      </div>
      <Mod07Notice error={err} ok={null} />
      {report && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[11.5px] text-[var(--studio-muted)]">Total Aging a {report.agingDate}</div>
              <div className="text-[18px] font-bold tabular-nums text-[var(--studio-ink)]">{fmtMod07Num(report.agingTotalLc)}</div>
            </div>
            <div className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[11.5px] text-[var(--studio-muted)]">Saldo Mayor Cuenta Asociada</div>
              <div className="text-[18px] font-bold tabular-nums text-[var(--studio-ink)]">{fmtMod07Num(report.controlAccountBalanceLc)}</div>
            </div>
            <div className="rounded-[10px] p-3 border border-[var(--studio-border)] bg-[var(--studio-surface)]">
              <div className="text-[11.5px] text-[var(--studio-muted)]">Diferencia Auditoría</div>
              <div className="text-[18px] font-bold tabular-nums text-[#556D10]">{fmtMod07Num(report.varianceLc)}</div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px] text-left">
              <thead>
                <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                  <th className="py-2 pr-3">Socio</th>
                  <th className="py-2 pr-3 text-right">Por Vencer</th>
                  <th className="py-2 pr-3 text-right">1-30 Días</th>
                  <th className="py-2 pr-3 text-right">31-60 Días</th>
                  <th className="py-2 pr-3 text-right">61-90 Días</th>
                  <th className="py-2 pr-3 text-right">&gt; 90 Días</th>
                  <th className="py-2 pr-3 text-right">Total Abierto</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={r.bpId} className="border-b border-[var(--studio-border)]/60">
                    <td className="py-2 pr-3 text-[var(--studio-ink)]">{r.bpCode} — {r.bpName}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod07Num(r.futureNotDueLc)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod07Num(r.bucket1To30Lc)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod07Num(r.bucket31To60Lc)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod07Num(r.bucket61To90Lc)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmtMod07Num(r.bucketOver90Lc)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums font-bold">{fmtMod07Num(r.totalOpenLc)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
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
      <div className="studio-card rounded-[14px] p-4 border border-[var(--studio-border)]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3">
          <div>
            <h1 className="text-[20px] font-bold text-[var(--studio-ink)]">
              {resolved.submodule?.label ?? resolved.module.label}
            </h1>
            <p className="text-[12.5px] text-[var(--studio-muted)]">
              Maestro Unificado de Socios de Negocios, Acuerdos Globales, Reconciliación Multi-SN y Reclamaciones
            </p>
          </div>
          {resolved.submodule?.objType && (
            <span className="px-2.5 py-1 rounded-[7px] studio-elevated text-[11px] font-semibold text-[var(--studio-ink)] shrink-0">
              ObjType {resolved.submodule.objType}
            </span>
          )}
        </div>
        <Mod07SubNav pathname={clean} />
      </div>
      {renderBody()}
    </div>
  );
}
