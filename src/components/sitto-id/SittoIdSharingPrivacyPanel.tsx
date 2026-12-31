'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  Shield,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import type {
  SittoConsentKey,
  SittoIdOverviewDto,
  SittoOrgVisibilitySettings,
} from '@/iam/sitto-id-domain';
import { sittoIdFetch } from '@/lib/sitto-id-client';
import { purgeSittoClientData } from '@/lib/sitto-logout';
import {
  FIELD_INPUT_CLS,
  FIELD_LABEL_CLS,
  SittoIdFeedbackBanner,
} from './SittoIdUiHelpers';

const CORE_VISIBILITY_OPTIONS: Array<{
  key: keyof SittoOrgVisibilitySettings;
  label: string;
  desc: string;
}> = [
  {
    key: 'showEmailInProjects',
    label: 'Correo en equipos y proyectos',
    desc: 'Permite a tus compañeros ver tu email corporativo o personal.',
  },
  {
    key: 'showZoneInProjects',
    label: 'Modalidad de trabajo',
    desc: 'Muestra si trabajás en oficina, coworking o remoto.',
  },
  {
    key: 'showScheduleInProjects',
    label: 'Horario habitual',
    desc: 'Indica tu franja horaria laboral en paneles de equipo.',
  },
  {
    key: 'showPhoneInOrganization',
    label: 'Teléfono para administradores',
    desc: 'Visible solo para líderes y administradores de tus organizaciones.',
  },
];

const EXTRA_VISIBILITY_OPTIONS: Array<{
  key: keyof SittoOrgVisibilitySettings;
  label: string;
}> = [
  { key: 'showBioInDirectory', label: 'Mostrar biografía en directorio Sitto' },
  {
    key: 'showBillingToOrgAdmins',
    label: 'Permitir ver datos de facturación a administradores',
  },
  { key: 'showKycBadgeInDirectory', label: 'Mostrar insignia de verificación' },
  { key: 'showActivityStatus', label: 'Mostrar marca de última actividad' },
];

export function SittoIdSharingPrivacyPanel({
  overview,
  onReload,
}: {
  overview: SittoIdOverviewDto;
  onReload: () => Promise<void>;
}) {
  const [orgPrivacy, setOrgPrivacy] = useState<SittoOrgVisibilitySettings>(
    overview.profile.privacySettings
  );
  const [showMoreVisibility, setShowMoreVisibility] = useState(false);
  const [savingOrg, setSavingOrg] = useState(false);

  const [consentMap, setConsentMap] = useState<Record<SittoConsentKey, boolean>>(() => {
    const rec = {} as Record<SittoConsentKey, boolean>;
    for (const c of overview.consents) rec[c.key] = c.granted;
    return rec;
  });
  const [savingConsents, setSavingConsents] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Desactivación voluntaria (colapsada por defecto)
  const [showDeactivate, setShowDeactivate] = useState(false);
  const [deactPassword, setDeactPassword] = useState('');
  const [deactReason, setDeactReason] = useState('');
  const [deactBusy, setDeactBusy] = useState(false);

  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(
    null
  );

  const handleSaveOrgPrivacy = async () => {
    setFeedback(null);
    setSavingOrg(true);
    try {
      await sittoIdFetch('/api/v1/iam/id/profile', {
        method: 'PATCH',
        body: JSON.stringify({ privacySettings: orgPrivacy }),
      });
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto: 'Visibilidad de perfil guardada correctamente.',
      });
      emitSittoToast({ nivel: 'success', titulo: 'Privacidad actualizada' });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo guardar visibilidad.',
      });
    } finally {
      setSavingOrg(false);
    }
  };

  const handleSaveConsents = async () => {
    setFeedback(null);
    setSavingConsents(true);
    try {
      await sittoIdFetch('/api/v1/iam/id/consents', {
        method: 'PATCH',
        body: JSON.stringify({ updates: consentMap }),
      });
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto: 'Preferencias de datos actualizadas.',
      });
      emitSittoToast({ nivel: 'success', titulo: 'Preferencias guardadas' });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo guardar preferencias.',
      });
    } finally {
      setSavingConsents(false);
    }
  };

  const handleExportData = async () => {
    setFeedback(null);
    setExporting(true);
    try {
      const res = await sittoIdFetch<{ exportData: unknown }>('/api/v1/iam/id/export');
      const jsonStr = JSON.stringify(res.data.exportData, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `sitto-id-${overview.account.handle}-datos.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      await onReload();
      setFeedback({
        tipo: 'ok',
        texto: 'Copia de tus datos descargada en formato JSON.',
      });
      emitSittoToast({ nivel: 'success', titulo: 'Datos exportados' });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo exportar tus datos.',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleDeactivateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setDeactBusy(true);
    try {
      await sittoIdFetch('/api/v1/iam/id/lifecycle', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: deactPassword,
          reason: deactReason || 'Desactivación voluntaria desde Sitto ID',
        }),
      });
      await purgeSittoClientData({ preserveTheme: true });
      if (typeof window !== 'undefined') {
        window.location.replace('/acceso');
      }
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo desactivar la cuenta.',
      });
    } finally {
      setDeactBusy(false);
    }
  };

  const optionalConsents = overview.consents.filter((c) => !c.mandatory);
  const mandatoryCount = overview.consents.filter((c) => c.mandatory).length;

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <div>
        <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.03em] text-[var(--studio-ink)]">
          Privacidad y Datos
        </h1>
        <p className="text-[13px] text-[var(--studio-muted)]">
          Definí qué ven tus equipos, gestioná tus consentimientos o descargá una copia de tus datos.
        </p>
      </div>

      <SittoIdFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <div className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-4 py-3 text-[12.5px] text-[var(--studio-body)]">
        <span className="font-semibold text-[var(--studio-ink)]">Por defecto:</span> solo son visibles tu nombre,{' '}
        <span className="font-mono">@usuario</span>, foto de perfil, biografía y rol. Tu correo (Gmail) y datos privados permanecen ocultos salvo que los habilites abajo.
      </div>

      {/* 1. Visibilidad en tus equipos */}
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <span>Visibilidad en tus equipos</span>
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              Tu nombre y @{overview.account.handle} identifican siempre autoría de tareas y documentos.
            </p>
          </div>
          <button
            type="button"
            disabled={savingOrg}
            onClick={() => void handleSaveOrgPrivacy()}
            className="min-h-[40px] sm:min-h-[38px] px-4 py-1.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
          >
            {savingOrg ? 'Guardando...' : 'Guardar visibilidad'}
          </button>
        </div>

        <div className="divide-y divide-[var(--studio-border)] rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] overflow-hidden">
          {CORE_VISIBILITY_OPTIONS.map((opt) => (
            <label
              key={opt.key}
              className="min-h-[48px] px-4 py-3 flex items-center justify-between gap-4 cursor-pointer hover:bg-[var(--studio-surface)]/50 transition-colors"
            >
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--studio-ink)]">
                  {opt.label}
                </p>
                <p className="text-[12px] text-[var(--studio-muted)]">
                  {opt.desc}
                </p>
              </div>
              <input
                type="checkbox"
                checked={orgPrivacy[opt.key]}
                onChange={(e) =>
                  setOrgPrivacy((prev) => ({
                    ...prev,
                    [opt.key]: e.target.checked,
                  }))
                }
                className="w-5 h-5 sm:w-4 sm:h-4 accent-[#6E8B14] shrink-0"
              />
            </label>
          ))}
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowMoreVisibility((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
          >
            {showMoreVisibility ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              {showMoreVisibility
                ? 'Ocultar opciones adicionales'
                : 'Opciones adicionales de directorio (4)'}
            </span>
          </button>

          {showMoreVisibility && (
            <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {EXTRA_VISIBILITY_OPTIONS.map((opt) => (
                <label
                  key={opt.key}
                  className="px-3.5 py-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] flex items-center justify-between gap-3 cursor-pointer text-[12px] text-[var(--studio-body)]"
                >
                  <span>{opt.label}</span>
                  <input
                    type="checkbox"
                    checked={orgPrivacy[opt.key]}
                    onChange={(e) =>
                      setOrgPrivacy((prev) => ({
                        ...prev,
                        [opt.key]: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-[#6E8B14] shrink-0"
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 2. Consentimientos y Descarga de Datos */}
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15.5px] font-bold text-[var(--studio-ink)] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
              <span>Tus datos y consentimientos</span>
            </h2>
            <p className="text-[12px] text-[var(--studio-muted)]">
              {mandatoryCount > 0
                ? `Incluye ${mandatoryCount} consentimientos esenciales activos para operar tu cuenta.`
                : 'Controlá comunicaciones opcionales y exportá tu información personal.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportData()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{exporting ? 'Exportando...' : 'Descargar mis datos (JSON)'}</span>
            </button>
            {optionalConsents.length > 0 && (
              <button
                type="button"
                disabled={savingConsents}
                onClick={() => void handleSaveConsents()}
                className="min-h-[38px] px-4 py-1.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold cursor-pointer"
              >
                {savingConsents ? 'Guardando...' : 'Guardar preferencias'}
              </button>
            )}
          </div>
        </div>

        {optionalConsents.length > 0 && (
          <div className="divide-y divide-[var(--studio-border)] rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] overflow-hidden">
            {optionalConsents.map((c) => (
              <label
                key={c.key}
                className="min-h-[48px] px-4 py-3 flex items-center justify-between gap-4 cursor-pointer hover:bg-[var(--studio-surface)]/50 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-[var(--studio-ink)]">
                    {c.title}
                  </p>
                  <p className="text-[12px] text-[var(--studio-muted)]">
                    {c.description}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(consentMap[c.key])}
                  onChange={(e) =>
                    setConsentMap((prev) => ({
                      ...prev,
                      [c.key]: e.target.checked,
                    }))
                  }
                  className="w-5 h-5 sm:w-4 sm:h-4 accent-[#6E8B14] shrink-0"
                />
              </label>
            ))}
          </div>
        )}
      </section>

      {/* 3. Control de cuenta */}
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3">
        <div>
          <h2 className="text-[15.5px] font-bold text-[var(--studio-ink)]">
            Control de cuenta
          </h2>
          <p className="text-[12px] text-[var(--studio-muted)]">
            Si necesitás pausar tu acceso, podés desactivar tu cuenta en cualquier momento.
          </p>
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowDeactivate((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#B42318] dark:text-rose-300 hover:underline cursor-pointer"
          >
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {showDeactivate ? 'Ocultar desactivación de cuenta' : 'Desactivar mi cuenta Sitto ID'}
            </span>
          </button>

          {showDeactivate && (
            <form
              onSubmit={handleDeactivateAccount}
              className="mt-3 rounded-[12px] border border-rose-500/35 bg-[var(--studio-canvas)] p-4 space-y-3"
            >
              <p className="text-[12px] text-[var(--studio-body)]">
                Cierra tus sesiones activas y pausa el acceso a tu cuenta. Si iniciaste sesión únicamente con Google, definí primero una contraseña en la pestaña Seguridad.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="id-deact-pwd" className={FIELD_LABEL_CLS}>
                    Confirmar contraseña actual
                  </label>
                  <input
                    id="id-deact-pwd"
                    type="password"
                    required
                    value={deactPassword}
                    onChange={(e) => setDeactPassword(e.target.value)}
                    className={FIELD_INPUT_CLS}
                  />
                </div>
                <div>
                  <label htmlFor="id-deact-reason" className={FIELD_LABEL_CLS}>
                    Motivo (opcional)
                  </label>
                  <input
                    id="id-deact-reason"
                    type="text"
                    value={deactReason}
                    onChange={(e) => setDeactReason(e.target.value)}
                    placeholder="Ej. Pausa temporal"
                    className={FIELD_INPUT_CLS}
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={deactBusy}
                className="min-h-[38px] px-4 py-1.5 rounded-[10px] border border-rose-500/45 bg-rose-500/15 text-[#B42318] dark:text-rose-200 text-[12px] font-semibold cursor-pointer"
              >
                {deactBusy ? 'Desactivando...' : 'Confirmar desactivación'}
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
