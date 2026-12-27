'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { isSittoErpRouteAccessible } from '@/lib/sitto-public-flags';
import { useCrmContext } from './CrmContextProvider';
import { CRM_BTN_PRIMARY, CRM_CARD, CRM_INPUT, CRM_LABEL } from './crm-ui-styles';

export function CrmSettingsView() {
  const { overview, loading, createCatalogEntry } = useCrmContext();
  const [sourceName, setSourceName] = useState('');
  const [reasonName, setReasonName] = useState('');
  const [reasonStatus, setReasonStatus] = useState<'WON' | 'LOST' | 'BOTH'>('LOST');
  const [saving, setSaving] = useState(false);

  const erpEnabled = isSittoErpRouteAccessible();

  if (loading && !overview) {
    return <div className={`${CRM_CARD} h-48 animate-pulse`} aria-busy="true" />;
  }

  const salesStages = (overview?.catalogs.stages ?? [])
    .filter((s) => s.isSalesStage && !s.isCancelled)
    .sort((a, b) => a.stageNum - b.stageNum);

  const handleAddSource = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!sourceName.trim()) return;
    setSaving(true);
    const ok = await createCatalogEntry('info-sources', { name: sourceName.trim() });
    setSaving(false);
    if (ok) setSourceName('');
  };

  const handleAddReason = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!reasonName.trim()) return;
    setSaving(true);
    const ok = await createCatalogEntry('opportunity-reasons', {
      name: reasonName.trim(),
      applicableStatus: reasonStatus,
    });
    setSaving(false);
    if (ok) setReasonName('');
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="space-y-1">
        <h1 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
          Ajustes CRM
        </h1>
        <p className="text-[13px] text-[var(--studio-muted)]">
          Etapas del pipeline, canales de captación y conexiones con el ecosistema Sitto.
        </p>
      </div>

      {/* Etapas */}
      <section className={`${CRM_CARD} p-5 space-y-3`}>
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Etapas del pipeline</h2>
        <div className="divide-y divide-[var(--studio-border)]">
          {salesStages.map((st) => (
            <div key={st.stageDefId} className="py-2.5 flex items-center justify-between gap-2 text-[13px]">
              <span className="font-semibold text-[var(--studio-ink)]">{st.name}</span>
              <span className="font-mono text-[12px] text-[var(--studio-muted)] tabular-nums">
                {Math.round(Number(st.defaultClosingPct))}% prob.
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Orígenes y Motivos */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className={`${CRM_CARD} p-5 space-y-3`}>
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Canales de origen</h2>
          <ul className="space-y-1.5 text-[13px] text-[var(--studio-body)]">
            {(overview?.catalogs.infoSources ?? []).map((src) => (
              <li key={src.sourceId} className="flex items-center justify-between">
                <span>{src.name}</span>
              </li>
            ))}
          </ul>
          <form onSubmit={handleAddSource} className="flex gap-2 pt-2 border-t border-[var(--studio-border)]">
            <input
              type="text"
              placeholder="Nuevo canal (ej. WhatsApp)"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              className={CRM_INPUT}
              aria-label="Nuevo canal de origen"
            />
            <button
              type="submit"
              disabled={saving}
              aria-label="Agregar canal de origen"
              className={CRM_BTN_PRIMARY}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>
        </section>

        <section className={`${CRM_CARD} p-5 space-y-3`}>
          <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">Motivos de cierre</h2>
          <ul className="space-y-1.5 text-[13px] text-[var(--studio-body)]">
            {(overview?.catalogs.reasons ?? []).map((r) => (
              <li key={r.reasonId} className="flex items-center justify-between gap-2">
                <span>{r.name}</span>
                <span className="text-[11.5px] text-[var(--studio-muted)]">
                  {r.applicableStatus === 'WON'
                    ? 'Ganada'
                    : r.applicableStatus === 'LOST'
                      ? 'Perdida'
                      : 'Ambos'}
                </span>
              </li>
            ))}
          </ul>
          <form onSubmit={handleAddReason} className="space-y-2 pt-2 border-t border-[var(--studio-border)]">
            <label htmlFor="crm-reason-name" className={CRM_LABEL}>
              Agregar motivo
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="crm-reason-name"
                type="text"
                placeholder="Ej. Precio fuera de rango"
                value={reasonName}
                onChange={(e) => setReasonName(e.target.value)}
                className={CRM_INPUT}
              />
              <div className="flex gap-2">
                <select
                  value={reasonStatus}
                  onChange={(e) => setReasonStatus(e.target.value as 'WON' | 'LOST' | 'BOTH')}
                  className={`${CRM_INPUT} flex-1 sm:max-w-[130px]`}
                  aria-label="Tipo de cierre"
                >
                  <option value="LOST">Perdida</option>
                  <option value="WON">Ganada</option>
                  <option value="BOTH">Ambos</option>
                </select>
                <button
                  type="submit"
                  disabled={saving}
                  aria-label="Agregar motivo de cierre"
                  className={CRM_BTN_PRIMARY}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </form>
        </section>
      </div>

      {/* Estado de conexiones */}
      <section className={`${CRM_CARD} p-5 space-y-3`}>
        <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
          Conexiones del ecosistema
        </h2>
        <div className="divide-y divide-[var(--studio-border)] text-[13px]">
          <div className="py-2.5 flex items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-[var(--studio-ink)]">Sitto Connect → CRM</p>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Ingesta de consultas recibidas por aliados como prospectos.
              </p>
            </div>
            <Link
              href="/crm/leads"
              className="text-[12px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
            >
              Activo
            </Link>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-[var(--studio-ink)]">CRM → Workspace</p>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Creación opcional de proyectos operativos sin exponer datos fiscales ni contables.
              </p>
            </div>
            <span className="text-[12px] font-semibold text-[#495F08] dark:text-[#CBE766]">
              Activo
            </span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-[var(--studio-ink)]">CRM → Sitto ERP (Presupuestos)</p>
              <p className="text-[12px] text-[var(--studio-muted)]">
                Paso directo de oportunidades calificadas al ciclo de ventas.
              </p>
            </div>
            <span className="text-[12px] font-semibold text-[var(--studio-ink)]">
              {erpEnabled ? 'Activo' : 'ERP deshabilitado'}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
