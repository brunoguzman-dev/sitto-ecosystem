'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  PackagePlus,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  FormModeToolbar,
  GoldenArrowLink,
  type FormMode,
  type RecordNavDirection,
} from '@/components/erp/core';
import { formatMoney, useO2cWorkspaceData } from './o2c-client';

export function ErpBusinessPartnerMasterScreen() {
  const {
    state,
    loading,
    submitting,
    errorMsg,
    statusMsg,
    loadState,
    executeAction,
  } = useO2cWorkspaceData();

  const [mode, setMode] = useState<FormMode>('VIEW_EDIT');
  const [search, setSearch] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  const [bpCode, setBpCode] = useState('');
  const [bpName, setBpName] = useState('');
  const [docType, setDocType] = useState<'RUC' | 'CI'>('RUC');
  const [taxId, setTaxId] = useState('');

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return state.customers;
    return state.customers.filter(
      (c) =>
        c.bpCode.toLowerCase().includes(q) ||
        c.bpName.toLowerCase().includes(q) ||
        c.taxId.toLowerCase().includes(q)
    );
  }, [state.customers, search]);

  const activeCustomer =
    filteredCustomers[selectedIdx] ?? filteredCustomers[0] ?? null;

  const handleNavigate = (dir: RecordNavDirection) => {
    if (filteredCustomers.length === 0) return;
    if (dir === 'FIRST') setSelectedIdx(0);
    else if (dir === 'LAST') setSelectedIdx(filteredCustomers.length - 1);
    else if (dir === 'PREV') setSelectedIdx((i) => Math.max(0, i - 1));
    else if (dir === 'NEXT')
      setSelectedIdx((i) => Math.min(filteredCustomers.length - 1, i + 1));
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await executeAction(
      {
        action: 'CREATE_CUSTOMER',
        bpCode,
        bpName,
        docType,
        taxId,
      },
      `Socio de Negocio ${bpCode.toUpperCase()} (${docType} ${taxId}) registrado en PostgreSQL.`
    );
    if (res.ok) {
      setBpCode('');
      setBpName('');
      setTaxId('');
      setMode('VIEW_EDIT');
    }
  };

  return (
    <div className="space-y-5">
      <section className="studio-card rounded-[16px] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-[20px] sm:text-[22px] font-bold text-[var(--studio-ink)]">
              Datos maestros de socio de negocios
            </h1>
            <p className="text-[12.5px] text-[var(--studio-body)]">
              ObjType #2 · Sociedad <strong className="text-[var(--studio-ink)]">{state.company.legalName}</strong> (RUC{' '}
              <span className="font-mono font-semibold">{state.company.taxId}</span>) · Validación DNIT Módulo 11 (RUC) y Cédula de Identidad.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadState()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766] ${loading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
            <Link
              href={
                activeCustomer
                  ? `/erp/sales/quotations?bpCode=${encodeURIComponent(activeCustomer.bpCode)}`
                  : '/erp/sales/quotations'
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] bg-[#556D10] hover:bg-[#44580C] text-white text-[12px] font-bold transition-colors"
            >
              <span>Nueva Oferta de venta</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        <FormModeToolbar
          mode={mode}
          onModeChange={setMode}
          status={activeCustomer ? 'Abierto' : undefined}
          onNavigateRecord={handleNavigate}
          canNavigate={filteredCustomers.length > 1}
        />

        {statusMsg && (
          <div className="rounded-[10px] bg-[#556D10]/15 border border-[#6E8B14] px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-[12px] bg-[#FEF3F2] dark:bg-rose-950/50 border border-[#FDA29B] dark:border-rose-500/40 px-3.5 py-2.5 text-[12.5px] font-semibold text-[#B42318] dark:text-rose-200">
            {errorMsg}
          </div>
        )}
      </section>

      {mode === 'CREATE' && (
        <form
          onSubmit={handleCreateCustomer}
          className="studio-card rounded-[16px] p-5 space-y-4 border border-[#6E8B14]/40"
        >
          <div className="flex items-center gap-2 text-[14px] font-bold text-[var(--studio-ink)]">
            <UserPlus className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <span>Alta de Cliente B2B / Consumidor Final Paraguay</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Código SN *
              </label>
              <input
                required
                value={bpCode}
                onChange={(e) => setBpCode(e.target.value)}
                placeholder="C-SUR-05"
                className="w-full px-3 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12.5px] font-mono text-[var(--studio-ink)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Razón Social / Nombre *
              </label>
              <input
                required
                value={bpName}
                onChange={(e) => setBpName(e.target.value)}
                placeholder="Industrias del Paraguay S.A."
                className="w-full px-3 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12.5px] text-[var(--studio-ink)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Tipo Documento *
              </label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value === 'CI' ? 'CI' : 'RUC')}
                className="w-full px-3 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-ink)]"
              >
                <option value="RUC">RUC (Validación Módulo 11)</option>
                <option value="CI">CI (Cédula de Identidad)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                {docType === 'RUC' ? 'Número RUC (ej. 80099112-5) *' : 'Número CI *'}
              </label>
              <input
                required
                value={taxId}
                onChange={(e) => setTaxId(e.target.value)}
                placeholder={docType === 'RUC' ? '80099112-5' : '4521890'}
                className="w-full px-3 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12.5px] font-mono text-[var(--studio-ink)]"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMode('VIEW_EDIT')}
              className="px-3.5 py-2 rounded-[9px] studio-elevated text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-[9px] bg-[#556D10] hover:bg-[#44580C] text-white text-[12px] font-bold cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Guardando...' : 'Guardar Socio de Negocio'}
            </button>
          </div>
        </form>
      )}

      <section className="studio-card rounded-[16px] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <h2 className="text-[14.5px] font-bold text-[var(--studio-ink)]">
              Clientes registrados ({filteredCustomers.length})
            </h2>
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setSelectedIdx(0);
            }}
            placeholder="Buscar por código, razón social o RUC/CI..."
            className="w-full sm:w-72 px-3 py-1.5 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12.5px] text-[var(--studio-ink)]"
          />
        </div>

        <div className="overflow-x-auto rounded-[12px] border border-[var(--studio-border)]">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
              <tr>
                <th className="px-3 py-2 font-semibold">Código SN</th>
                <th className="px-3 py-2 font-semibold">Razón Social</th>
                <th className="px-3 py-2 font-semibold">Identificación Fiscal</th>
                <th className="px-3 py-2 font-semibold">Cuenta Control</th>
                <th className="px-3 py-2 font-semibold text-right">Saldo PYG</th>
                <th className="px-3 py-2 font-semibold text-right">Saldo USD</th>
                <th className="px-3 py-2 font-semibold text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--studio-border)]">
              {filteredCustomers.map((c, idx) => {
                const isSel = activeCustomer?.bpCode === c.bpCode;
                return (
                  <tr
                    key={c.bpCode}
                    onClick={() => setSelectedIdx(idx)}
                    className={`cursor-pointer transition-colors ${
                      isSel ? 'bg-[#556D10]/10' : 'hover:bg-[var(--studio-elevated)]/60'
                    }`}
                  >
                    <td className="px-3 py-2.5 font-mono font-bold text-[var(--studio-ink)]">
                      {c.bpCode}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-[var(--studio-ink)]">
                      {c.bpName}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[var(--studio-body)]">
                      <span className="px-1.5 py-0.5 rounded studio-elevated text-[10.5px] font-bold mr-1.5">
                        {c.docType}
                      </span>
                      {c.taxId}
                    </td>
                    <td className="px-3 py-2.5">
                      <GoldenArrowLink
                        code={c.controlAcctCode}
                        entityType="ACCOUNT"
                      />
                    </td>
                    <td className="px-3 py-2.5 font-mono text-right tabular-nums text-[var(--studio-ink)]">
                      {formatMoney(c.balanceLc, 'PYG')}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-right tabular-nums text-[var(--studio-muted)]">
                      {formatMoney(c.balanceSc, 'USD')}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Link
                        href={`/erp/sales/quotations?bpCode=${encodeURIComponent(c.bpCode)}`}
                        className="text-[11.5px] font-bold text-[#495F08] dark:text-[#CBE766] hover:underline"
                      >
                        Cotizar &rarr;
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function ErpItemMasterScreen() {
  const {
    state,
    loading,
    submitting,
    errorMsg,
    statusMsg,
    loadState,
    executeAction,
  } = useO2cWorkspaceData();

  const [mode, setMode] = useState<FormMode>('VIEW_EDIT');
  const [search, setSearch] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  const [itemCode, setItemCode] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemUom, setItemUom] = useState('UN');
  const [itemPricePyg, setItemPricePyg] = useState('');
  const [itemAvgCost, setItemAvgCost] = useState('');
  const [itemStock, setItemStock] = useState('10');
  const [itemTaxRate, setItemTaxRate] = useState<10 | 5 | 0>(10);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return state.items;
    return state.items.filter(
      (it) =>
        it.itemCode.toLowerCase().includes(q) ||
        it.name.toLowerCase().includes(q)
    );
  }, [state.items, search]);

  const activeItem = filteredItems[selectedIdx] ?? filteredItems[0] ?? null;

  const totalInventoryValPyg = useMemo(
    () =>
      state.items.reduce(
        (acc, it) => acc + Number(it.qtyOnHand) * Number(it.avgCostPyg),
        0
      ),
    [state.items]
  );

  const handleNavigate = (dir: RecordNavDirection) => {
    if (filteredItems.length === 0) return;
    if (dir === 'FIRST') setSelectedIdx(0);
    else if (dir === 'LAST') setSelectedIdx(filteredItems.length - 1);
    else if (dir === 'PREV') setSelectedIdx((i) => Math.max(0, i - 1));
    else if (dir === 'NEXT')
      setSelectedIdx((i) => Math.min(filteredItems.length - 1, i + 1));
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await executeAction(
      {
        action: 'CREATE_ITEM',
        itemCode,
        name: itemName,
        unitMeasure: itemUom,
        unitPricePyg: itemPricePyg,
        avgCostPyg: itemAvgCost || '0',
        qtyOnHand: itemStock,
        taxRatePct: itemTaxRate,
        dim1Code: 'PROD',
      },
      `Artículo ${itemCode.toUpperCase()} registrado con ${itemStock} ${itemUom} en Stock (IVA ${itemTaxRate === 0 ? 'Exento' : `${itemTaxRate}%`}).`
    );
    if (res.ok) {
      setItemCode('');
      setItemName('');
      setItemPricePyg('');
      setItemAvgCost('');
      setItemStock('10');
      setMode('VIEW_EDIT');
    }
  };

  return (
    <div className="space-y-5">
      <section className="studio-card rounded-[16px] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-[20px] sm:text-[22px] font-bold text-[var(--studio-ink)]">
              Datos maestros de artículo e inventario
            </h1>
            <p className="text-[12.5px] text-[var(--studio-body)]">
              ObjType #4 · Valorización por Costo Promedio Ponderado · Stock En Mano, Comprometido y Disponible conectado a Pedidos y Entregas.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1.5 rounded-[9px] studio-elevated text-[12px] font-mono font-bold text-[var(--studio-ink)] tabular-nums">
              Valoración Stock: {formatMoney(totalInventoryValPyg, 'PYG')}
            </span>
            <button
              type="button"
              onClick={() => void loadState()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] studio-elevated hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766] ${loading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        <FormModeToolbar
          mode={mode}
          onModeChange={setMode}
          status={activeItem ? 'Abierto' : undefined}
          onNavigateRecord={handleNavigate}
          canNavigate={filteredItems.length > 1}
        />

        {statusMsg && (
          <div className="rounded-[10px] bg-[#556D10]/15 border border-[#6E8B14] px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-[12px] bg-[#FEF3F2] dark:bg-rose-950/50 border border-[#FDA29B] dark:border-rose-500/40 px-3.5 py-2.5 text-[12.5px] font-semibold text-[#B42318] dark:text-rose-200">
            {errorMsg}
          </div>
        )}
      </section>

      {mode === 'CREATE' && (
        <form
          onSubmit={handleCreateItem}
          className="studio-card rounded-[16px] p-5 space-y-4 border border-[#6E8B14]/40"
        >
          <div className="flex items-center gap-2 text-[14px] font-bold text-[var(--studio-ink)]">
            <PackagePlus className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <span>Nuevo Artículo / Servicio con Costo Promedio y Alícuota IVA</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-7 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Código *
              </label>
              <input
                required
                value={itemCode}
                onChange={(e) => setItemCode(e.target.value)}
                placeholder="IND-005"
                className="w-full px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] font-mono text-[var(--studio-ink)]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Descripción *
              </label>
              <input
                required
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="Transformador Industrial Trifásico 250kVA"
                className="w-full px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] text-[var(--studio-ink)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                U.M.
              </label>
              <input
                value={itemUom}
                onChange={(e) => setItemUom(e.target.value)}
                className="w-full px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] font-mono text-[var(--studio-ink)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Precio PYG *
              </label>
              <input
                required
                type="number"
                value={itemPricePyg}
                onChange={(e) => setItemPricePyg(e.target.value)}
                placeholder="8500000"
                className="w-full px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] font-mono text-[var(--studio-ink)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Costo Promedio PYG *
              </label>
              <input
                required
                type="number"
                value={itemAvgCost}
                onChange={(e) => setItemAvgCost(e.target.value)}
                placeholder="5400000"
                className="w-full px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] font-mono text-[var(--studio-ink)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                En Stock / IVA
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  required
                  type="number"
                  value={itemStock}
                  onChange={(e) => setItemStock(e.target.value)}
                  className="w-full px-2 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12px] font-mono text-[var(--studio-ink)]"
                />
                <select
                  value={String(itemTaxRate)}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setItemTaxRate(n === 5 ? 5 : n === 0 ? 0 : 10);
                  }}
                  className="w-full px-1.5 py-2 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[11.5px] font-bold text-[var(--studio-ink)]"
                >
                  <option value="10">10%</option>
                  <option value="5">5%</option>
                  <option value="0">Ex.</option>
                </select>
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMode('VIEW_EDIT')}
              className="px-3.5 py-2 rounded-[9px] studio-elevated text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-[9px] bg-[#556D10] hover:bg-[#44580C] text-white text-[12px] font-bold cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Guardando...' : 'Guardar Artículo'}
            </button>
          </div>
        </form>
      )}

      <section className="studio-card rounded-[16px] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Boxes className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <h2 className="text-[14.5px] font-bold text-[var(--studio-ink)]">
              Existencias por artículo ({filteredItems.length})
            </h2>
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setSelectedIdx(0);
            }}
            placeholder="Filtrar artículos por código o descripción..."
            className="w-full sm:w-72 px-3 py-1.5 rounded-[8px] bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[12.5px] text-[var(--studio-ink)]"
          />
        </div>

        <div className="overflow-x-auto rounded-[12px] border border-[var(--studio-border)]">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead className="bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
              <tr>
                <th className="px-3 py-2 font-semibold">Código</th>
                <th className="px-3 py-2 font-semibold">Descripción</th>
                <th className="px-3 py-2 font-semibold">IVA</th>
                <th className="px-3 py-2 font-semibold text-right">En Stock</th>
                <th className="px-3 py-2 font-semibold text-right">Comprometido</th>
                <th className="px-3 py-2 font-semibold text-right">Disponible</th>
                <th className="px-3 py-2 font-semibold text-right">Costo Promedio</th>
                <th className="px-3 py-2 font-semibold text-right">Valorización</th>
                <th className="px-3 py-2 font-semibold text-right">Precio PYG / USD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--studio-border)]">
              {filteredItems.map((it, idx) => {
                const isSel = activeItem?.itemCode === it.itemCode;
                const valTotal = Number(it.qtyOnHand) * Number(it.avgCostPyg);
                return (
                  <tr
                    key={it.itemCode}
                    onClick={() => setSelectedIdx(idx)}
                    className={`cursor-pointer transition-colors ${
                      isSel ? 'bg-[#556D10]/10' : 'hover:bg-[var(--studio-elevated)]/60'
                    }`}
                  >
                    <td className="px-3 py-2.5 font-mono font-bold text-[var(--studio-ink)]">
                      {it.itemCode}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-[var(--studio-ink)]">
                      {it.name}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="px-1.5 py-0.5 rounded studio-elevated font-mono text-[10.5px] font-bold">
                        {it.taxRatePct === 0 ? 'Exento' : `${it.taxRatePct}%`}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-right tabular-nums font-bold text-[var(--studio-ink)]">
                      {it.qtyOnHand} {it.unitMeasure}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-right tabular-nums text-[#B54708] font-semibold">
                      {it.qtyCommitted}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-right tabular-nums font-bold text-[#495F08] dark:text-[#CBE766]">
                      {it.qtyAvailable}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-right tabular-nums text-[var(--studio-body)]">
                      {formatMoney(it.avgCostPyg, 'PYG')}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-right tabular-nums text-[var(--studio-ink)]">
                      {formatMoney(valTotal, 'PYG')}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-right tabular-nums text-[var(--studio-body)]">
                      {formatMoney(it.unitPricePyg, 'PYG')} · {formatMoney(it.unitPriceUsd, 'USD')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
