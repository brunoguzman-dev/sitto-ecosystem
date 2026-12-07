'use client';

// ============================================================================
// SITTO WORKSPACES & SITTO WALLET (ESTILO NEWGRAPHICREFERENCE IMG_1979 / 1983)
// - Cafeterías Aliadas: beneficios walk-in por Check-in/Check-out SIN Wallet.
// - Reservas (Cafetería, Coworking, Oficina Privada): obligatoriamente con Sitto Wallet.
// - HR / Workplace Admins: partida consolidada única + escala de asientos.
// - Sitto Wallet es 100% opcional frente a Finanzas/Contabilidad general del ERP.
// ============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { getSittoErpRuntime } from '@/erp/runtime-services';
import { formatearGuaranies } from '@/lib/formatters';
import type {
  AlliedSpaceCategory,
  CafeBenefitVisitRecord,
  PartnerSpaceRecord,
  RedemptionVoucherRecord,
  SpaceReservationRecord,
  TeamWorkspaceSeatPlanRecord,
  WorkspaceAnalyticsSnapshot,
} from '@/modules/workspaces';
import type {
  PartnerCommissionSettlementRow,
  WalletAllocationRecord,
  WalletMovementRecord,
} from '@/modules/wallet';
import { useWorkspaceActor } from './useWorkspaceActor';
import {
  WorkspaceEmptyState,
  WorkspaceFeedbackBanner,
  WorkspaceLoadingCard,
  WorkspaceSubTabs,
  useWorkspaceFeedback,
} from './WorkspacesUiPrimitives';

export type SubTabWorkspaces =
  | 'ESPACIOS'
  | 'RESERVAS_ASIENTOS'
  | 'WALLET'
  | 'ASIENTOS_HR';

export interface WorkspacesWalletPanelProps {
  activeTab?: SubTabWorkspaces;
  onTabChange?: (tab: SubTabWorkspaces) => void;
  hideInternalSubTabs?: boolean;
}

const SPACE_CATEGORY_LABELS: Record<AlliedSpaceCategory, string> = {
  COWORKING: 'Coworkings',
  ALQUILER_OFICINA: 'Oficinas Privadas',
  CAFETERIA_WORKFRIENDLY: 'Cafeterías',
  PRIMERA_OFICINA: 'Oficinas Privadas (1ª Of.)',
  OTROS: 'Otros',
};

export function WorkspacesWalletPanel({
  activeTab,
  onTabChange,
  hideInternalSubTabs = false,
}: WorkspacesWalletPanelProps = {}) {
  const { tenantId, actor, bootstrapped } = useWorkspaceActor();

  const [subTabInterna, setSubTabInterna] = useState<SubTabWorkspaces>('ESPACIOS');
  const subTab = activeTab ?? subTabInterna;
  const setSubTab = (next: SubTabWorkspaces) => {
    setSubTabInterna(next);
    onTabChange?.(next);
  };
  const [cargando, setCargando] = useState(true);
  const { mensaje, setMensaje, ejecutarConFeedback } = useWorkspaceFeedback();
  const [walletEnabled, setWalletEnabled] = useState(true);
  const [ultimoPinEmitido, setUltimoPinEmitido] = useState<{
    voucherCode: string;
    pin: string;
  } | null>(null);

  // Divulgación progresiva
  const [mostrarFormEspacio, setMostrarFormEspacio] = useState(false);
  const [mostrarFormReserva, setMostrarFormReserva] = useState(false);
  const [mostrarValidadorPin, setMostrarValidadorPin] = useState(false);
  const [mostrarFormSeatPlan, setMostrarFormSeatPlan] = useState(false);
  const [mostrarFormWallet, setMostrarFormWallet] = useState(false);

  // Datos Workspaces
  const [spaces, setSpaces] = useState<PartnerSpaceRecord[]>([]);
  const [reservations, setReservations] = useState<SpaceReservationRecord[]>([]);
  const [vouchers, setVouchers] = useState<RedemptionVoucherRecord[]>([]);
  const [cafeVisits, setCafeVisits] = useState<CafeBenefitVisitRecord[]>([]);
  const [seatPlans, setSeatPlans] = useState<TeamWorkspaceSeatPlanRecord[]>([]);
  const [analytics, setAnalytics] = useState<WorkspaceAnalyticsSnapshot | null>(null);

  // Datos Sitto Wallet
  const [walletOverview, setWalletOverview] = useState<{
    totalLimitPyg: number;
    totalReservedPyg: number;
    totalConsumedPyg: number;
    totalAvailablePyg: number;
    allocations: WalletAllocationRecord[];
    settlements: PartnerCommissionSettlementRow[];
  } | null>(null);
  const [walletMovements, setWalletMovements] = useState<WalletMovementRecord[]>([]);

  // Form Nuevo Aliado
  const [spcCode, setSpcCode] = useState('');
  const [spcName, setSpcName] = useState('');
  const [spcCat, setSpcCat] = useState<AlliedSpaceCategory>('CAFETERIA_WORKFRIENDLY');
  const [spcZone, setSpcZone] = useState('Villa Morra · Central');
  const [spcAddr, setSpcAddr] = useState('');
  const [spcCap, setSpcCap] = useState('12');
  const [spcRate, setSpcRate] = useState('45000');
  const [spcCommissionPct, setSpcCommissionPct] = useState('10');
  const [spcBenefit, setSpcBenefit] = useState('Café + Wi-Fi dedicado + Mesa reservable');

  // Checkout consumo ref en cafetería
  const [checkoutConsumoPyg, setCheckoutConsumoPyg] = useState<Record<string, string>>({});

  // Form Reserva con Wallet
  const [rsvSpaceId, setRsvSpaceId] = useState('');
  const [rsvWalletId, setRsvWalletId] = useState('');
  const [rsvDate, setRsvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rsvAttendees, setRsvAttendees] = useState('3');

  // Form Validador PIN
  const [valCode, setValCode] = useState('');
  const [valPin, setValPin] = useState('');

  // Form Asientos por plantilla (HR)
  const [seatTeamName, setSeatTeamName] = useState('Equipo Operativo Central');
  const [seatLimit, setSeatLimit] = useState('5');
  const [seatCreditPerSeat, setSeatCreditPerSeat] = useState('250000');
  const [nuevoMiembroAsiento, setNuevoMiembroAsiento] = useState<Record<string, string>>({});

  // Form Nueva Billetera de Equipo
  const [walLabel, setWalLabel] = useState('Créditos Equipo Central');
  const [walLimit, setWalLimit] = useState('1500000');
  const [walPeriod, setWalPeriod] = useState(() => new Date().toISOString().slice(0, 7));

  const refrescar = useCallback(async () => {
    if (!tenantId || !actor) {
      setCargando(false);
      return;
    }
    setCargando(true);
    try {
      const erp = getSittoErpRuntime();
      await erp.kernel.driver.initialize();
      const isWalOn = await erp.kernel.modules.isModuleEnabled(
        tenantId,
        'SITTO_WALLET_INTERNAL'
      );
      setWalletEnabled(isWalOn);

      const [spcs, rsvs, vchs, visits, plans, anl] = await Promise.all([
        erp.workspaces.listPartnerSpaces(tenantId),
        erp.workspaces.listReservations(tenantId),
        erp.workspaces.listVouchers(tenantId),
        erp.workspaces.listCafeBenefitVisits(tenantId),
        erp.workspaces.listTeamSeatPlans(tenantId),
        erp.workspaces.getAnalytics(tenantId),
      ]);
      setSpaces(spcs);
      setReservations(rsvs);
      setVouchers(vchs);
      setCafeVisits(visits);
      setSeatPlans(plans);
      setAnalytics(anl);
      setRsvSpaceId((prev) => prev || (spcs[0]?.id ?? ''));

      if (isWalOn) {
        const [ov, movs] = await Promise.all([
          erp.wallet.getCompanyWalletOverview(tenantId),
          erp.wallet.listMovements(tenantId),
        ]);
        setWalletOverview(ov);
        setWalletMovements(movs);
        setRsvWalletId((prev) => prev || (ov.allocations[0]?.id ?? ''));
      } else {
        setWalletOverview(null);
        setWalletMovements([]);
        setRsvWalletId('');
      }
    } catch (err) {
      setMensaje({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Error al sincronizar Sitto Workspaces.',
      });
    } finally {
      setCargando(false);
    }
  }, [tenantId, actor, setMensaje]);

  useEffect(() => {
    void refrescar();
  }, [refrescar, bootstrapped]);

  if (!tenantId || !actor) {
    return (
      <WorkspaceEmptyState
        title="Sin empresa activa para Sitto Workspaces"
        description="Creá o seleccioná tu empresa para gestionar espacios aliados en Central, check-ins en cafeterías, asientos y Sitto Wallet."
      />
    );
  }

  const ejecutar = (fn: () => Promise<void>, exito: string) =>
    ejecutarConFeedback(fn, exito, refrescar, 'Error en operación de Workspaces.');

  return (
    <section
      aria-label="Sitto Workspaces y Sitto Wallet"
      className="space-y-4"
    >
      {/* Cabecera Studio */}
      <div className="p-4 sm:p-5 rounded-[16px] studio-card studio-hairline-emerald flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[18px] font-extrabold text-[var(--studio-ink)]">
              {subTab === 'WALLET'
                ? 'Sitto Wallet · Billetera Exclusiva de Workspaces'
                : subTab === 'ASIENTOS_HR'
                  ? 'Sitto Workspaces · Asientos HR por Plantilla'
                  : subTab === 'ESPACIOS'
                    ? 'Operación de Red Sitto · Espacios y Beneficios'
                    : 'Sitto Workspaces · Check-ins y Reservas'}
            </h2>
            <span className="px-2.5 py-0.5 rounded-[6px] text-[11px] font-bold studio-elevated text-[var(--studio-body)] tabular-nums">
              Redención: {analytics?.redemptionRatePct ?? 0}%
            </span>
          </div>
          <p className="text-[12.5px] text-[var(--studio-body)]">
            Red verificada en Central (Coworkings, Oficinas Privadas, Cafeterías y Otros) · Cafeterías walk-in sin Wallet · Reservas y asientos HR con Sitto Wallet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {subTab === 'ESPACIOS' && (
            <button
              type="button"
              onClick={() => setMostrarFormEspacio((v) => !v)}
              className="min-h-[38px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold cursor-pointer"
            >
              {mostrarFormEspacio ? 'Cerrar formulario' : '+ Nuevo Aliado'}
            </button>
          )}
          {subTab === 'RESERVAS_ASIENTOS' && (
            <>
              <button
                type="button"
                onClick={() => {
                  setMostrarFormReserva((v) => !v);
                  setMostrarValidadorPin(false);
                }}
                className="min-h-[38px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold cursor-pointer"
              >
                {mostrarFormReserva ? 'Cerrar reserva' : '+ Reservar con Wallet'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMostrarValidadorPin((v) => !v);
                  setMostrarFormReserva(false);
                }}
                className="min-h-[38px] px-4 py-2 rounded-[10px] bg-[#243016] hover:bg-[#1B2410] border border-[#364720] text-[#EBF1DC] text-[12.5px] font-bold cursor-pointer"
              >
                {mostrarValidadorPin ? 'Ocultar validador' : 'Validar PIN Anfitrión'}
              </button>
            </>
          )}
          {subTab === 'WALLET' && walletEnabled && (
            <button
              type="button"
              onClick={() => setMostrarFormWallet((v) => !v)}
              className="min-h-[38px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold cursor-pointer"
            >
              {mostrarFormWallet ? 'Cerrar formulario' : '+ Asignar Billetera'}
            </button>
          )}
        </div>
      </div>

      {/* KPIs compactos Workspaces + Asientos + Wallet */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-[16px] studio-card">
          <p className="text-[11.5px] text-[var(--studio-muted)] font-semibold">Aliados en Central</p>
          <p className="text-[20px] font-extrabold text-[var(--studio-ink)] tabular-nums mt-0.5">
            {analytics?.spacesCount ?? spaces.length}
          </p>
        </div>
        <div className="p-3.5 rounded-[16px] studio-card">
          <p className="text-[11.5px] text-[var(--studio-muted)] font-semibold">Visitas Café (Sin Wallet)</p>
          <p className="text-[20px] font-extrabold text-[var(--studio-ink)] tabular-nums mt-0.5">
            {analytics?.cafeWalkInVisitsCount ?? cafeVisits.length}
            <span className="text-[11.5px] font-normal text-[var(--studio-muted)] ml-1.5">
              ({analytics?.activeCafeCheckInsCount ?? 0} activas)
            </span>
          </p>
        </div>
        <div className="p-3.5 rounded-[16px] studio-card">
          <p className="text-[11.5px] text-[var(--studio-muted)] font-semibold">Asientos de Plantilla</p>
          <p className="text-[20px] font-extrabold text-[var(--studio-ink)] tabular-nums mt-0.5">
            {analytics?.totalAssignedSeats ?? 0} / {analytics?.totalSeatCapacity ?? 0}
          </p>
        </div>
        <div className="p-3.5 rounded-[16px] studio-card">
          <p className="text-[11.5px] text-[var(--studio-muted)] font-semibold">Sitto Wallet Disponible</p>
          <p className="text-[20px] font-extrabold text-[var(--studio-ink)] tabular-nums mt-0.5">
            {walletEnabled
              ? `Gs. ${formatearGuaranies(walletOverview?.totalAvailablePyg ?? 0)}`
              : 'Desactivada'}
          </p>
        </div>
      </div>

      {!hideInternalSubTabs && (
        <WorkspaceSubTabs
          active={subTab}
          onSelect={setSubTab}
          tabs={[
            { id: 'ESPACIOS', label: `Red Sitto (${spaces.length})` },
            {
              id: 'RESERVAS_ASIENTOS',
              label: `Check-ins & Reservas (${reservations.length})`,
            },
            {
              id: 'ASIENTOS_HR',
              label: `Asientos HR (${seatPlans.length})`,
            },
            {
              id: 'WALLET',
              label: `Sitto Wallet (${walletOverview?.allocations.length ?? 0})`,
            },
          ]}
        />
      )}

      <WorkspaceFeedbackBanner mensaje={mensaje} onClose={() => setMensaje(null)} />

      {ultimoPinEmitido && (
        <div className="p-4 rounded-[14px] bg-[#243016] border border-[#364720] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold text-[#B4D927]">
              Voucher QR/PIN Emitido (visible una sola vez)
            </p>
            <p className="text-[14px] font-bold font-mono tabular-nums mt-0.5">
              Código: {ultimoPinEmitido.voucherCode} · PIN: {ultimoPinEmitido.pin}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setValCode(ultimoPinEmitido.voucherCode);
              setValPin(ultimoPinEmitido.pin);
              setSubTab('RESERVAS_ASIENTOS');
              setMostrarValidadorPin(true);
              setMostrarFormReserva(false);
            }}
            className="px-3 py-1.5 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-bold cursor-pointer shrink-0"
          >
            Validar este PIN &rarr;
          </button>
        </div>
      )}

      {cargando ? (
        <WorkspaceLoadingCard text="Sincronizando Sitto Workspaces y Wallet..." />
      ) : subTab === 'ESPACIOS' ? (
        <div className="space-y-4">
          {mostrarFormEspacio && (
            <form
              className="p-5 rounded-[16px] studio-card border border-[#6E8B14]/50 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void ejecutar(async () => {
                  const pct = Math.min(18, Math.max(5, Number(spcCommissionPct) || 5));
                  await getSittoErpRuntime().workspaces.registerPartnerSpace({
                    actor,
                    code: spcCode.trim() || undefined,
                    name: spcName,
                    category: spcCat,
                    zone: spcZone,
                    address: spcAddr || `${spcZone}, Central`,
                    capacitySeats: Math.max(1, Math.round(Number(spcCap) || 1)),
                    referenceRatePerPersonPyg: Math.max(0, Math.round(Number(spcRate) || 0)),
                    benefitDescription: spcBenefit,
                    commercialCommissionBps: Math.round(pct * 100),
                  });
                  setSpcCode('');
                  setSpcName('');
                  setSpcAddr('');
                  setMostrarFormEspacio(false);
                }, `Aliado "${spcName}" incorporado a Sitto Workspaces.`);
              }}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-extrabold text-[var(--studio-ink)]">
                  Nuevo Espacio Aliado en Central
                </h3>
                <button
                  type="button"
                  onClick={() => setMostrarFormEspacio(false)}
                  className="text-[12px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  value={spcName}
                  onChange={(e) => setSpcName(e.target.value)}
                  placeholder="Nombre del aliado *"
                  required
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
                <select
                  value={spcCat}
                  onChange={(e) => setSpcCat(e.target.value as AlliedSpaceCategory)}
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                >
                  {(Object.keys(SPACE_CATEGORY_LABELS) as AlliedSpaceCategory[]).map((k) => (
                    <option key={k} value={k}>
                      {SPACE_CATEGORY_LABELS[k]}
                    </option>
                  ))}
                </select>
                <input
                  value={spcZone}
                  onChange={(e) => setSpcZone(e.target.value)}
                  placeholder="Zona / Ciudad en Central"
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
                <input
                  value={spcAddr}
                  onChange={(e) => setSpcAddr(e.target.value)}
                  placeholder="Dirección exacta (opcional)"
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
                <input
                  type="number"
                  min={1}
                  value={spcCap}
                  onChange={(e) => setSpcCap(e.target.value)}
                  placeholder="Aforo puestos"
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] text-[var(--studio-ink)] tabular-nums focus:outline-none focus:border-[#6E8B14]"
                />
                <input
                  type="number"
                  min={0}
                  step={5000}
                  value={spcRate}
                  onChange={(e) => setSpcRate(e.target.value)}
                  placeholder="Tarifa ref./persona (Gs.)"
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] text-[var(--studio-ink)] tabular-nums focus:outline-none focus:border-[#6E8B14]"
                />
                <input
                  type="number"
                  min={5}
                  max={18}
                  step={0.5}
                  value={spcCommissionPct}
                  onChange={(e) => setSpcCommissionPct(e.target.value)}
                  placeholder="Comisión aliado % (5–18)"
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] text-[var(--studio-ink)] tabular-nums focus:outline-none focus:border-[#6E8B14]"
                />
                <input
                  value={spcCode}
                  onChange={(e) => setSpcCode(e.target.value)}
                  placeholder="Código auto (opcional)"
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] font-mono text-[12.5px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
                <input
                  value={spcBenefit}
                  onChange={(e) => setSpcBenefit(e.target.value)}
                  placeholder="Beneficio del acuerdo"
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold cursor-pointer"
                >
                  Guardar Espacio Aliado
                </button>
              </div>
            </form>
          )}

          {/* Catálogo de Aliados en Central */}
          <div className="p-5 rounded-[16px] studio-card space-y-3">
            <h3 className="text-[15px] font-extrabold text-[var(--studio-ink)]">
              Catálogo en Central ({spaces.length})
            </h3>
            {spaces.length === 0 ? (
              <div className="p-6 rounded-[12px] studio-elevated border border-dashed border-[var(--studio-border-strong)] text-center space-y-2">
                <p className="text-[13px] font-semibold text-[var(--studio-ink)]">
                  Tu red de espacios aliados arranca limpia (Zero-Seed)
                </p>
                <p className="text-[12px] text-[var(--studio-muted)]">
                  Incorporá espacios de las categorías Coworkings, Oficinas Privadas, Cafeterías y Otros a la red administrada por Sitto (comisiones 5%–18%).
                </p>
                <button
                  type="button"
                  onClick={() => setMostrarFormEspacio(true)}
                  className="px-4 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-bold cursor-pointer"
                >
                  + Registrar primer aliado
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {spaces.map((s) => {
                  const esCafeteria = s.category === 'CAFETERIA_WORKFRIENDLY';
                  return (
                    <div
                      key={s.id}
                      className="p-4 rounded-[14px] studio-elevated flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[14px] font-bold text-[var(--studio-ink)]">{s.name}</span>
                          <span className="font-mono text-[10.5px] text-[#495F08] dark:text-[#CBE766] font-bold">
                            {s.code}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <span className="px-2 py-0.5 rounded-[6px] text-[10.5px] font-bold studio-card text-[var(--studio-body)]">
                            {SPACE_CATEGORY_LABELS[s.category]} · {s.zone}
                          </span>
                          <span className="px-2 py-0.5 rounded-[6px] text-[10.5px] font-bold bg-[#ECF4CE] text-[#3B4F08] dark:bg-[#19210E] dark:text-[#DDF38B] tabular-nums">
                            {Math.round(s.commercialCommissionBps / 10) / 10}% com.
                          </span>
                        </div>
                        <p className="text-[12px] text-[var(--studio-body)]">{s.benefitDescription}</p>
                        <p className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                          {esCafeteria
                            ? 'Walk-in: Check-in/Check-out sin Wallet · Reserva con Wallet'
                            : `Reserva obligatoria con Sitto Wallet · Ref. Gs. ${formatearGuaranies(s.referenceRatePerPersonPyg)}/p`}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-[var(--studio-border)] flex flex-wrap gap-2">
                        {esCafeteria && (
                          <button
                            type="button"
                            onClick={() =>
                              void ejecutar(async () => {
                                await getSittoErpRuntime().workspaces.checkInCafeBenefit({
                                  actor,
                                  spaceId: s.id,
                                });
                              }, `Check-in sin Wallet confirmado en ${s.name}.`)
                            }
                            className="flex-1 px-3 py-1.5 rounded-[8px] bg-[#243016] hover:bg-[#1B2410] text-[#EBF1DC] text-[11.5px] font-bold cursor-pointer"
                          >
                            Check-in (Sin Wallet)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setRsvSpaceId(s.id);
                            setSubTab('RESERVAS_ASIENTOS');
                            setMostrarFormReserva(true);
                          }}
                          className="flex-1 px-3 py-1.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11.5px] font-bold cursor-pointer"
                        >
                          Reservar (Wallet)
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Visitas Walk-In Cafeterías (Check-in / Check-out sin Wallet) */}
          <div className="p-5 rounded-[16px] studio-card space-y-3">
            <h3 className="text-[15px] font-extrabold text-[var(--studio-ink)]">
              Visitas Cafetería · Check-in y Check-out sin Wallet ({cafeVisits.length})
            </h3>
            {cafeVisits.length === 0 ? (
              <p className="text-[12.5px] text-[var(--studio-muted)]">
                Sin check-ins en cafeterías todavía. Tocá &ldquo;Check-in (Sin Wallet)&rdquo; en cualquier cafetería aliada para activar beneficios al instante.
              </p>
            ) : (
              <div className="space-y-2">
                {cafeVisits.map((v) => {
                  const spaceName =
                    spaces.find((s) => s.id === v.spaceId)?.name ?? v.spaceId;
                  return (
                    <div
                      key={v.id}
                      className="p-3.5 rounded-[12px] studio-elevated flex flex-col md:flex-row md:items-center justify-between gap-3 text-[12px]"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[var(--studio-ink)]">
                            {v.checkInCode}
                          </span>
                          <span className="font-bold text-[var(--studio-ink)]">{spaceName}</span>
                          <span
                            className={`px-2 py-0.5 rounded-[6px] text-[10.5px] font-bold ${
                              v.status === 'CHECKED_IN'
                                ? 'bg-[#ECF4CE] text-[#3B4F08] dark:bg-[#19210E] dark:text-[#DDF38B]'
                                : 'studio-card text-[var(--studio-body)]'
                            }`}
                          >
                            {v.status === 'CHECKED_IN' ? 'En curso (Sin Wallet)' : 'Check-out cerrado'}
                          </span>
                        </div>
                        <p className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                          Beneficio: {v.benefitApplied}
                          {v.status === 'CHECKED_OUT' &&
                            ` · Consumo ref. Gs. ${formatearGuaranies(v.consumedReferencePyg)} · Comisión aliado: Gs. ${formatearGuaranies(v.commissionAmountPyg)}`}
                        </p>
                      </div>

                      {v.status === 'CHECKED_IN' && (
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="number"
                            min={0}
                            step={5000}
                            value={checkoutConsumoPyg[v.id] ?? '45000'}
                            onChange={(e) =>
                              setCheckoutConsumoPyg((prev) => ({
                                ...prev,
                                [v.id]: e.target.value,
                              }))
                            }
                            aria-label={`Consumo referencia ${v.checkInCode}`}
                            placeholder="Gs. ref."
                            className="w-28 px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void ejecutar(async () => {
                                const amt = Math.max(
                                  0,
                                  Math.round(Number(checkoutConsumoPyg[v.id] ?? '0') || 0)
                                );
                                await getSittoErpRuntime().workspaces.checkOutCafeBenefit({
                                  actor,
                                  visitId: v.id,
                                  consumedReferencePyg: amt,
                                });
                              }, `Check-out completado para ${v.checkInCode}.`)
                            }
                            className="px-3 py-1.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11.5px] font-bold cursor-pointer"
                          >
                            Registrar Check-out
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : subTab === 'RESERVAS_ASIENTOS' || subTab === 'ASIENTOS_HR' ? (
        <div className="space-y-4">
          {mostrarFormReserva && (
            <form
              className="p-5 rounded-[16px] studio-card border border-[#6E8B14]/50 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void ejecutar(async () => {
                  const res =
                    await getSittoErpRuntime().workspaces.reserveSpaceWithWalletPolicy({
                      actor,
                      spaceId: rsvSpaceId,
                      walletAllocationId: rsvWalletId,
                      scheduledDateIso: rsvDate,
                      attendeesCount: Math.max(1, Math.round(Number(rsvAttendees) || 1)),
                    });
                  setUltimoPinEmitido({
                    voucherCode: res.voucher.voucherCode,
                    pin: res.plainRedemptionPin,
                  });
                  setMostrarFormReserva(false);
                }, 'Reserva confirmada con Sitto Wallet y voucher QR/PIN emitido.');
              }}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-extrabold text-[var(--studio-ink)]">
                  Nueva Reserva con Sitto Wallet Obligatoria
                </h3>
                <button
                  type="button"
                  onClick={() => setMostrarFormReserva(false)}
                  className="text-[12px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
              {!walletEnabled || (walletOverview?.allocations.length ?? 0) === 0 ? (
                <div className="p-3.5 rounded-[12px] bg-[#FEF3C7] border border-[#FCD34D] text-[12.5px] text-[#B45309] dark:bg-[#282011] dark:border-[#5C461E] dark:text-[#FDE68A] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Necesitás una Sitto Wallet activa con créditos para confirmar reservas (para Cafeterías sin reserva usá Check-in walk-in).
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSubTab('WALLET');
                      setMostrarFormWallet(true);
                    }}
                    className="px-3 py-1 rounded-[8px] bg-[#243016] border border-[#364720] text-[#EBF1DC] text-[11.5px] font-bold cursor-pointer"
                  >
                    Ir a Sitto Wallet &rarr;
                  </button>
                </div>
              ) : null}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <select
                  value={rsvSpaceId}
                  onChange={(e) => setRsvSpaceId(e.target.value)}
                  required
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                >
                  <option value="">Seleccioná espacio aliado</option>
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({SPACE_CATEGORY_LABELS[s.category]})
                    </option>
                  ))}
                </select>
                <select
                  value={rsvWalletId}
                  onChange={(e) => setRsvWalletId(e.target.value)}
                  required
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                >
                  <option value="">Seleccioná Sitto Wallet</option>
                  {(walletOverview?.allocations ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label || a.code} (Disp. Gs. {formatearGuaranies(a.availablePyg)})
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={rsvDate}
                  onChange={(e) => setRsvDate(e.target.value)}
                  required
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] text-[var(--studio-ink)] tabular-nums focus:outline-none focus:border-[#6E8B14]"
                />
                <input
                  type="number"
                  min={1}
                  value={rsvAttendees}
                  onChange={(e) => setRsvAttendees(e.target.value)}
                  placeholder="Asistentes"
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[12.5px] text-[var(--studio-ink)] tabular-nums focus:outline-none focus:border-[#6E8B14]"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={spaces.length === 0 || !rsvWalletId}
                  className="px-5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] disabled:opacity-50 text-white text-[12.5px] font-bold cursor-pointer"
                >
                  Confirmar Reserva con Wallet
                </button>
              </div>
            </form>
          )}

          {mostrarValidadorPin && (
            <form
              className="p-5 rounded-[16px] studio-card border border-[var(--studio-border-strong)] space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void ejecutar(async () => {
                  const res =
                    await getSittoErpRuntime().agile.executeAgileWorkspaceRedemption({
                      actor,
                      voucherCode: valCode,
                      redemptionPin: valPin,
                      consumedAmountPyg: 0,
                    });
                  setValCode('');
                  setValPin('');
                  setMostrarValidadorPin(false);
                  setMensaje({ tipo: 'ok', texto: res.summary });
                }, `Voucher ${valCode.toUpperCase()} validado correctamente.`);
              }}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-extrabold text-[var(--studio-ink)]">
                  Validador de Anfitrión Aliado (Check-in QR/PIN)
                </h3>
                <button
                  type="button"
                  onClick={() => setMostrarValidadorPin(false)}
                  className="text-[12px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  value={valCode}
                  onChange={(e) => setValCode(e.target.value)}
                  placeholder="Código voucher (ej. SITTO-RSV-2026-000001)"
                  required
                  className="sm:col-span-2 px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[13px] font-mono text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
                <input
                  value={valPin}
                  onChange={(e) => setValPin(e.target.value)}
                  placeholder="PIN 6 caracteres"
                  required
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[13px] font-mono uppercase text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-5 py-2 rounded-[10px] bg-[#243016] hover:bg-[#1B2410] border border-[#364720] text-[#EBF1DC] text-[12.5px] font-bold cursor-pointer"
                >
                  Confirmar Check-in de Voucher
                </button>
              </div>
            </form>
          )}

          {/* Visitas Walk-In Cafeterías (Check-in / Check-out sin Wallet) en Check-ins & Reservas */}
          {subTab === 'RESERVAS_ASIENTOS' && (
            <div className="p-5 rounded-[16px] studio-card space-y-3">
              <h3 className="text-[15px] font-extrabold text-[var(--studio-ink)]">
                Visitas en Cafeterías · Check-in y Check-out sin Wallet ({cafeVisits.length})
              </h3>
              {cafeVisits.length === 0 ? (
                <p className="text-[12.5px] text-[var(--studio-muted)]">
                  Sin check-ins registrados todavía. Usá el explorador de Sitto Workspaces en categoría Cafeterías para activar un Check-in sin Wallet.
                </p>
              ) : (
                <div className="space-y-2">
                  {cafeVisits.map((v) => {
                    const spaceName =
                      spaces.find((s) => s.id === v.spaceId)?.name ?? v.spaceId;
                    return (
                      <div
                        key={v.id}
                        className="p-3.5 rounded-[12px] studio-elevated flex flex-col md:flex-row md:items-center justify-between gap-3 text-[12px]"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[var(--studio-ink)]">
                              {v.checkInCode}
                            </span>
                            <span className="font-bold text-[var(--studio-ink)]">{spaceName}</span>
                            <span
                              className={`px-2 py-0.5 rounded-[6px] text-[10.5px] font-bold ${
                                v.status === 'CHECKED_IN'
                                  ? 'bg-[#ECF4CE] text-[#3B4F08] dark:bg-[#19210E] dark:text-[#DDF38B]'
                                  : 'studio-card text-[var(--studio-body)]'
                              }`}
                            >
                              {v.status === 'CHECKED_IN'
                                ? 'En curso (Sin Wallet)'
                                : 'Check-out cerrado'}
                            </span>
                          </div>
                          <p className="text-[11.5px] text-[var(--studio-muted)]">
                            Beneficio: {v.benefitApplied}
                          </p>
                        </div>

                        {v.status === 'CHECKED_IN' && (
                          <button
                            type="button"
                            onClick={() =>
                              void ejecutar(async () => {
                                await getSittoErpRuntime().workspaces.checkOutCafeBenefit({
                                  actor,
                                  visitId: v.id,
                                  consumedReferencePyg: 0,
                                });
                              }, `Check-out completado para ${v.checkInCode}.`)
                            }
                            className="px-3 py-1.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11.5px] font-bold cursor-pointer self-start"
                          >
                            Registrar Check-out
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Escala de Asientos por Equipo para HR / Workplace Admins */}
          {(subTab === 'ASIENTOS_HR' || !hideInternalSubTabs) && (
          <div className="p-5 rounded-[16px] studio-card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-extrabold text-[var(--studio-ink)]">
                  Asientos por Plantilla ({seatPlans.length}) · Partida Consolidada Única
                </h3>
                <p className="text-[12px] text-[var(--studio-muted)]">
                  Agregá o eliminá asientos según crecimiento del equipo o rotación híbrida sin reembolsos sueltos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMostrarFormSeatPlan((v) => !v)}
                className="px-3.5 py-1.5 rounded-[9px] bg-[#243016] hover:bg-[#1B2410] border border-[#364720] text-[#EBF1DC] text-[12px] font-bold cursor-pointer"
              >
                {mostrarFormSeatPlan ? 'Cerrar' : '+ Configurar Plan de Asientos'}
              </button>
            </div>

            {mostrarFormSeatPlan && (
              <form
                className="p-4 rounded-[12px] studio-elevated grid grid-cols-1 sm:grid-cols-4 gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void ejecutar(async () => {
                    const slugTeam = seatTeamName
                      .trim()
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-');
                    await getSittoErpRuntime().workspaces.upsertTeamSeatPlan({
                      actor,
                      teamId: slugTeam || 'team-central',
                      teamName: seatTeamName,
                      seatLimit: Math.max(1, Math.round(Number(seatLimit) || 1)),
                      monthlyCreditPerSeatPyg: Math.max(
                        0,
                        Math.round(Number(seatCreditPerSeat) || 0)
                      ),
                    });
                    setMostrarFormSeatPlan(false);
                  }, `Plan de asientos "${seatTeamName}" actualizado.`);
                }}
              >
                <input
                  value={seatTeamName}
                  onChange={(e) => setSeatTeamName(e.target.value)}
                  placeholder="Nombre del equipo"
                  required
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
                <input
                  type="number"
                  min={1}
                  value={seatLimit}
                  onChange={(e) => setSeatLimit(e.target.value)}
                  placeholder="Cantidad de asientos"
                  required
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] text-[var(--studio-ink)] tabular-nums focus:outline-none focus:border-[#6E8B14]"
                />
                <input
                  type="number"
                  min={0}
                  step={50000}
                  value={seatCreditPerSeat}
                  onChange={(e) => setSeatCreditPerSeat(e.target.value)}
                  placeholder="Crédito/asiento Gs."
                  className="px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12.5px] text-[var(--studio-ink)] tabular-nums focus:outline-none focus:border-[#6E8B14]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-bold cursor-pointer"
                >
                  Guardar Asientos
                </button>
              </form>
            )}

            {seatPlans.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {seatPlans.map((plan) => (
                  <div
                    key={plan.id}
                    className="p-4 rounded-[12px] studio-elevated space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[13.5px] font-bold text-[var(--studio-ink)]">{plan.teamName}</p>
                        <p className="text-[11.5px] text-[var(--studio-muted)] tabular-nums">
                          {plan.assignedMemberIds.length} / {plan.seatLimit} asientos ocupados · Partida única
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void ejecutar(async () => {
                            await getSittoErpRuntime().workspaces.upsertTeamSeatPlan({
                              actor,
                              teamId: plan.teamId,
                              teamName: plan.teamName,
                              seatLimit: plan.seatLimit + 1,
                              monthlyCreditPerSeatPyg: plan.monthlyCreditPerSeatPyg,
                            });
                          }, `+1 asiento agregado a ${plan.teamName}.`)
                        }
                        className="px-2.5 py-1 rounded-[7px] studio-card hover:border-[#6E8B14] text-[11px] font-bold text-[var(--studio-ink)] cursor-pointer transition-colors"
                      >
                        +1 asiento
                      </button>
                    </div>

                    <div className="flex gap-2">
                      <input
                        value={nuevoMiembroAsiento[plan.id] ?? ''}
                        onChange={(e) =>
                          setNuevoMiembroAsiento((prev) => ({
                            ...prev,
                            [plan.id]: e.target.value,
                          }))
                        }
                        placeholder="Usuario o nombre para asignar asiento"
                        className="flex-1 px-2.5 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[12px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void ejecutar(async () => {
                            const member = nuevoMiembroAsiento[plan.id] ?? '';
                            await getSittoErpRuntime().workspaces.assignWorkspaceSeat({
                              actor,
                              planId: plan.id,
                              memberId: member,
                            });
                            setNuevoMiembroAsiento((prev) => ({ ...prev, [plan.id]: '' }));
                          }, 'Asiento asignado.')
                        }
                        className="px-3 py-1.5 rounded-[8px] bg-[#243016] hover:bg-[#1B2410] border border-[#364720] text-[#EBF1DC] text-[11.5px] font-bold cursor-pointer"
                      >
                        Asignar
                      </button>
                    </div>

                    {plan.assignedMemberIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {plan.assignedMemberIds.map((m) => (
                          <span
                            key={m}
                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[6px] studio-card text-[11.5px] font-semibold text-[var(--studio-ink)]"
                          >
                            {m}
                            <button
                              type="button"
                              onClick={() =>
                                void ejecutar(async () => {
                                  await getSittoErpRuntime().workspaces.removeWorkspaceSeat({
                                    actor,
                                    planId: plan.id,
                                    memberId: m,
                                  });
                                }, `Asiento liberado para ${m}.`)
                              }
                              aria-label={`Quitar asiento a ${m}`}
                              className="text-[var(--studio-muted)] hover:text-[#B42318] font-bold cursor-pointer"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          )}

          {subTab === 'RESERVAS_ASIENTOS' && (
          <div className="p-5 rounded-[16px] studio-card space-y-3">
            <h3 className="text-[15px] font-extrabold text-[var(--studio-ink)]">
              Reservas y Vouchers Emitidos ({reservations.length})
            </h3>
            {vouchers.length === 0 ? (
              <p className="text-[12.5px] text-[var(--studio-muted)] studio-elevated p-4 rounded-[12px] border border-dashed border-[var(--studio-border)]">
                Sin reservas emitidas todavía. Usá &ldquo;+ Reservar con Wallet&rdquo; para asignar espacios en Central.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {vouchers.map((v) => (
                  <div
                    key={v.id}
                    className="p-3.5 rounded-[12px] studio-elevated flex items-center justify-between gap-2 text-[12px]"
                  >
                    <div>
                      <span className="font-mono font-bold text-[var(--studio-ink)] block">
                        {v.voucherCode}
                      </span>
                      <span className="text-[11px] text-[var(--studio-muted)] tabular-nums">
                        Máx. Gs. {formatearGuaranies(v.maxBenefitPyg)} · Verificación SHA-256
                      </span>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-[6px] text-[11px] font-bold border ${
                        v.status === 'REDEEMED'
                          ? 'bg-[#ECF4CE] dark:bg-[#B4D927]/15 text-[#3B4F08] dark:text-[#CBE766] border-[#C5DE7A] dark:border-[#6E8B14]/45'
                          : 'bg-[var(--studio-surface)] text-[var(--studio-body)] border-[var(--studio-border)]'
                      }`}
                    >
                      {v.status === 'REDEEMED' ? 'Redimido' : 'Emitido'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}
        </div>
      ) : (
        /* TAB 3: SITTO WALLET + COMISIONES ALIADOS */
        <div className="space-y-4">
          <div className="p-4 rounded-[14px] studio-elevated flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[13px] font-bold text-[var(--studio-ink)]">
                Sitto Wallet es la billetera de créditos exclusiva de Sitto Workspaces
              </p>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Administrá presupuestos por equipo, reservas en Coworkings, Oficinas Privadas y Otros espacios de la red Sitto desde una partida única.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-[6px] text-[11px] font-bold bg-[#ECF4CE] dark:bg-[#B4D927]/15 text-[#3B4F08] dark:text-[#CBE766] border border-[#C5DE7A] dark:border-[#6E8B14]/45">
              {walletEnabled ? 'Módulo Wallet Activo' : 'Módulo Wallet Desactivado'}
            </span>
          </div>

          {mostrarFormWallet && walletEnabled && (
            <form
              className="p-5 rounded-[16px] studio-card border-[#6E8B14]/45 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void ejecutar(async () => {
                  await getSittoErpRuntime().wallet.createAllocation({
                    actor,
                    label: walLabel,
                    periodYearMonth: walPeriod,
                    allocatedLimitPyg: Math.max(50_000, Math.round(Number(walLimit) || 50_000)),
                  });
                  setMostrarFormWallet(false);
                }, `Billetera "${walLabel}" creada.`);
              }}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-extrabold text-[var(--studio-ink)]">
                  Nueva Billetera / Presupuesto de Equipo
                </h3>
                <button
                  type="button"
                  onClick={() => setMostrarFormWallet(false)}
                  className="text-[12px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer transition-colors"
                >
                  Cancelar
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  value={walLabel}
                  onChange={(e) => setWalLabel(e.target.value)}
                  placeholder="Nombre equipo / área *"
                  required
                  className="px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-ink)] text-[13px]"
                />
                <input
                  type="month"
                  value={walPeriod}
                  onChange={(e) => setWalPeriod(e.target.value)}
                  required
                  className="px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-ink)] text-[13px] font-mono tabular-nums"
                />
                <input
                  type="number"
                  min={50000}
                  step={50000}
                  value={walLimit}
                  onChange={(e) => setWalLimit(e.target.value)}
                  placeholder="Créditos en Gs."
                  required
                  className="px-3 py-2 rounded-[9px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[var(--studio-ink)] text-[13px] tabular-nums"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="min-h-[40px] px-5 py-2 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-bold cursor-pointer transition-colors"
                >
                  Asignar Créditos
                </button>
              </div>
            </form>
          )}

          {walletEnabled && walletOverview && (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Tarjeta Balance Principal Sitto Wallet */}
                <div className="lg:col-span-5 p-5 rounded-[16px] studio-card space-y-4">
                  <div>
                    <p className="text-[12px] font-semibold text-[var(--studio-muted)]">
                      Balance Total Sitto Wallet
                    </p>
                    <p className="text-[32px] font-extrabold text-[var(--studio-ink)] tabular-nums mt-1 leading-tight">
                      Gs. {formatearGuaranies(walletOverview.totalAvailablePyg)}
                    </p>
                    <p className="text-[12px] text-[var(--studio-muted)] mt-1 tabular-nums">
                      Asignado: Gs. {formatearGuaranies(walletOverview.totalLimitPyg)} · Reservado: Gs. {formatearGuaranies(walletOverview.totalReservedPyg)}
                    </p>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[var(--studio-border)]">
                    <p className="text-[12px] font-bold text-[var(--studio-ink)]">
                      Sub-billeteras activas ({walletOverview.allocations.length})
                    </p>
                    {walletOverview.allocations.length === 0 ? (
                      <p className="text-[12px] text-[var(--studio-muted)]">
                        Todavía no hay billeteras asignadas a equipos.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {walletOverview.allocations.map((a) => (
                          <div
                            key={a.id}
                            className="p-3 rounded-[12px] studio-elevated"
                          >
                            <p className="text-[11.5px] font-bold text-[var(--studio-ink)] truncate">
                              {a.label || a.code}
                            </p>
                            <p className="text-[16px] font-extrabold text-[var(--studio-ink)] tabular-nums mt-0.5">
                              Gs. {formatearGuaranies(a.availablePyg)}
                            </p>
                            <p className="text-[10.5px] text-[var(--studio-muted)] font-mono tabular-nums">
                              {a.periodYearMonth} · {a.status === 'ACTIVE' ? 'Activa' : a.status}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Movimientos Recientes Sitto Wallet */}
                <div className="lg:col-span-7 p-5 rounded-[16px] studio-card space-y-3">
                  <h3 className="text-[15px] font-extrabold text-[var(--studio-ink)]">
                    Movimientos de Créditos ({walletMovements.length})
                  </h3>
                  {walletMovements.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--studio-muted)]">
                      Sin movimientos registrados todavía.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[12px]">
                        <thead>
                          <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                            <th className="py-2 font-semibold">Doc.</th>
                            <th className="py-2 font-semibold">Detalle</th>
                            <th className="py-2 font-semibold text-right">Monto</th>
                            <th className="py-2 font-semibold text-right">Comisión</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--studio-border)]">
                          {walletMovements.slice(0, 8).map((m) => (
                            <tr key={m.id}>
                              <td className="py-2 font-mono font-bold text-[var(--studio-ink)]">
                                {m.documentNumber}
                              </td>
                              <td className="py-2 text-[var(--studio-body)]">{m.memo}</td>
                              <td className="py-2 text-right font-bold tabular-nums text-[var(--studio-ink)]">
                                Gs. {formatearGuaranies(m.amountPyg)}
                              </td>
                              <td className="py-2 text-right tabular-nums text-[#495F08] dark:text-[#CBE766] font-semibold">
                                Gs. {formatearGuaranies(m.commissionPyg)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Liquidación por Aliado (5% - 18%) */}
              <div className="p-5 rounded-[16px] studio-card space-y-3">
                <h3 className="text-[15px] font-extrabold text-[var(--studio-ink)]">
                  Liquidación de Venues &amp; Comisiones por Aliado (5%–18%)
                </h3>
                {walletOverview.settlements.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--studio-muted)]">
                    Cuando los colaboradores completen check-outs o rediman vouchers QR/PIN, verás aquí el total por venue y la comisión correspondiente.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[12.5px]">
                      <thead>
                        <tr className="border-b border-[var(--studio-border)] text-[var(--studio-muted)]">
                          <th className="py-2 font-semibold">Aliado / Venue</th>
                          <th className="py-2 font-semibold text-right">Usos</th>
                          <th className="py-2 font-semibold text-right">Total Venue</th>
                          <th className="py-2 font-semibold text-right">% Com.</th>
                          <th className="py-2 font-semibold text-right">Comisión Sitto</th>
                          <th className="py-2 font-semibold text-right">Neto Aliado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--studio-border)]">
                        {walletOverview.settlements.map((row) => (
                          <tr key={row.spaceId}>
                            <td className="py-2 font-bold text-[var(--studio-ink)]">{row.spaceName}</td>
                            <td className="py-2 text-right tabular-nums text-[var(--studio-body)]">{row.redemptionsCount}</td>
                            <td className="py-2 text-right tabular-nums text-[var(--studio-body)]">
                              Gs. {formatearGuaranies(row.totalConsumedPyg)}
                            </td>
                            <td className="py-2 text-right tabular-nums font-bold text-[#495F08] dark:text-[#CBE766]">
                              {row.commissionRatePct}%
                            </td>
                            <td className="py-2 text-right tabular-nums font-bold text-[#495F08] dark:text-[#CBE766]">
                              Gs. {formatearGuaranies(row.totalCommissionPyg)}
                            </td>
                            <td className="py-2 text-right tabular-nums text-[var(--studio-ink)]">
                              Gs. {formatearGuaranies(row.netManualReferencePyg)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
