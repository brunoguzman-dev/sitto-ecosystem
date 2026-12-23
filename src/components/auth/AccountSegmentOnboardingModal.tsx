'use client';

import React, { useEffect, useState } from 'react';
import { Building2, KeyRound, User, X } from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import {
  SITTO_CITIES_PY,
  SITTO_COMPANY_SECTORS,
  SITTO_COMPANY_TEAM_SIZES,
  type SittoAccountProfiling,
  type SittoAccountSegment,
} from '@/iam/sitto-id-domain';

const DISMISS_KEY = 'sitto_segment_onboarding_dismissed';

const COMPANY_GOALS = [
  'Organizar equipo en Workspace',
  'Encontrar servicios o espacios en Connect',
  'Ambos (Workspace + Connect)',
  'Prepararme para Sitto ERP',
] as const;

const INDIVIDUAL_GOALS = [
  'Proyectos personales o freelance',
  'Buscar servicios o espacios en Connect',
  'Sumarme como aliado en Connect',
  'Colaborar con un equipo',
] as const;

export function AccountSegmentOnboardingModal() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'PASSWORD' | 'SEGMENT'>('SEGMENT');
  const [needsSegmentAfterPassword, setNeedsSegmentAfterPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [segment, setSegment] = useState<'COMPANY' | 'INDIVIDUAL'>('COMPANY');
  const [companyName, setCompanyName] = useState('');
  const [industry, setIndustry] = useState<string>(SITTO_COMPANY_SECTORS[0]);
  const [teamSize, setTeamSize] = useState<string>(SITTO_COMPANY_TEAM_SIZES[0]);
  const [occupation, setOccupation] = useState('');
  const [city, setCity] = useState<string>(SITTO_CITIES_PY[0]);
  const [primaryGoal, setPrimaryGoal] = useState<string>(COMPANY_GOALS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const wantsSegment = params.get('onboarding') === 'segment';
    const wantsPassword = params.get('setupPassword') === '1' || params.get('oauth') === 'google';
    if (!wantsSegment && !wantsPassword) return;
    if (window.sessionStorage.getItem(DISMISS_KEY) === '1' && params.get('setupPassword') !== '1') return;

    let cancelled = false;
    void fetch('/api/v1/iam/session?silent=1', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: {
        authenticated?: boolean;
        account?: { accountSegment?: SittoAccountSegment; hasPassword?: boolean };
      }) => {
        if (cancelled) return;
        const seg = d?.account?.accountSegment;
        const needsSeg = Boolean(d?.authenticated && (!seg || seg === 'UNSPECIFIED'));
        const needsPwd = Boolean(d?.authenticated && d?.account?.hasPassword === false);
        if (!needsSeg && !needsPwd) return;

        setNeedsSegmentAfterPassword(needsSeg);
        setStep(needsPwd ? 'PASSWORD' : 'SEGMENT');
        setOpen(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const clearUrlFlag = () => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('onboarding');
    url.searchParams.delete('setupPassword');
    url.searchParams.delete('oauth');
    window.history.replaceState(null, '', url.pathname + (url.search ? url.search : ''));
  };

  const handleDismiss = () => {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(DISMISS_KEY, '1');
    }
    setOpen(false);
    clearUrlFlag();
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (newPassword.length < 10) {
      setError('Tu contraseña de Centro ID debe tener al menos 10 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Las contraseñas ingresadas no coinciden.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/v1/iam/id/security/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: '',
          newPassword,
          revokeOtherSessions: false,
        }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? 'No pudimos guardar tu contraseña de Centro ID.');
      }
      emitSittoToast({
        nivel: 'success',
        titulo: 'Contraseña de Centro ID creada',
        mensaje: 'Tu cuenta quedó protegida y habilitada para acceder al Portal ERP y CRM.',
      });
      setNewPassword('');
      setConfirmPassword('');
      if (needsSegmentAfterPassword) {
        setStep('SEGMENT');
      } else {
        setOpen(false);
        clearUrlFlag();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos guardar tu contraseña.');
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (segment === 'COMPANY' && companyName.trim().length < 2) {
      setError('Ingresá el nombre de tu empresa o negocio.');
      return;
    }

    setBusy(true);
    const profiling: SittoAccountProfiling =
      segment === 'COMPANY'
        ? {
            companyName: companyName.trim(),
            industry,
            teamSize,
            city,
            primaryGoal,
          }
        : {
            occupation: occupation.trim() || 'Profesional independiente',
            city,
            primaryGoal,
          };

    try {
      const res = await fetch('/api/v1/iam/id/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountSegment: segment,
          accountProfiling: profiling,
        }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? 'No pudimos guardar tu perfil.');
      }
      emitSittoToast({
        nivel: 'success',
        titulo: 'Perfil completado',
        mensaje: 'Adaptamos Sitto a tu tipo de cuenta.',
      });
      setOpen(false);
      clearUrlFlag();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos guardar tu perfil.');
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const inputCls =
    'w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-3 text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]';
  const labelCls = 'block text-[11.5px] font-semibold text-[var(--studio-body)] mb-1';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="segment-onboarding-title"
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
    >
      <div className="sitto-modal-in w-full max-w-md rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="segment-onboarding-title" className="sitto-h2 text-[var(--studio-ink)] flex items-center gap-2">
              {step === 'PASSWORD' && (
                <KeyRound className="w-4 h-4 text-[#6E8B14] shrink-0" aria-hidden="true" />
              )}
              <span>
                {step === 'PASSWORD'
                  ? 'Creá tu contraseña de Centro ID'
                  : 'Contanos cómo vas a usar Sitto'}
              </span>
            </h2>
            <p className="text-xs text-[var(--studio-body)] mt-1">
              {step === 'PASSWORD'
                ? 'Iniciaste sesión con Google. Definí una contraseña para proteger tu cuenta y habilitar el ingreso al Portal ERP y CRM.'
                : 'Un paso rápido para personalizar tu experiencia.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Completar más tarde"
            className="w-8 h-8 shrink-0 rounded-lg border border-[var(--studio-border)] flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {step === 'PASSWORD' ? (
          <form onSubmit={handleSavePassword} className="space-y-3.5">
            <div>
              <label htmlFor="oauth-setup-pwd" className={labelCls}>
                Contraseña de Centro ID (mínimo 10 caracteres)
              </label>
              <input
                id="oauth-setup-pwd"
                type="password"
                required
                minLength={10}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mínimo 10 caracteres"
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="oauth-setup-pwd-confirm" className={labelCls}>
                Confirmar contraseña
              </label>
              <input
                id="oauth-setup-pwd-confirm"
                type="password"
                required
                minLength={10}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repetí tu contraseña"
                className={inputCls}
              />
            </div>

            {error && (
              <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                {error}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  if (needsSegmentAfterPassword) {
                    setStep('SEGMENT');
                  } else {
                    handleDismiss();
                  }
                }}
                disabled={busy}
                className="text-xs font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer py-2"
              >
                Completar más tarde
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Guardando...' : 'Guardar contraseña'}
              </button>
            </div>
          </form>
        ) : (
        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'COMPANY', label: 'Empresa', sub: 'Equipo o negocio', Icon: Building2 },
                { id: 'INDIVIDUAL', label: 'Usuario', sub: 'Cuenta personal', Icon: User },
              ] as const
            ).map(({ id, label, sub, Icon }) => {
              const active = segment === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setSegment(id);
                    setPrimaryGoal(id === 'COMPANY' ? COMPANY_GOALS[0] : INDIVIDUAL_GOALS[0]);
                  }}
                  className={`min-h-[54px] rounded-xl border px-3 py-2 text-left flex items-center gap-2.5 cursor-pointer transition-colors ${
                    active
                      ? 'border-[#6E8B14] bg-[#6E8B14]/12 text-[var(--studio-ink)]'
                      : 'border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-body)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0 text-[#495F08] dark:text-[#B4D927]" />
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-bold leading-tight">{label}</p>
                    <p className="text-[11px] text-[var(--studio-muted)] truncate">{sub}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {segment === 'COMPANY' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="seg-company" className={labelCls}>
                  Nombre de la empresa *
                </label>
                <input
                  id="seg-company"
                  type="text"
                  value={companyName}
                  maxLength={120}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Ej. Estudio Guaraní S.A."
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="seg-industry" className={labelCls}>
                  Rubro
                </label>
                <select
                  id="seg-industry"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className={inputCls}
                >
                  {SITTO_COMPANY_SECTORS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="seg-size" className={labelCls}>
                  Tamaño del equipo
                </label>
                <select
                  id="seg-size"
                  value={teamSize}
                  onChange={(e) => setTeamSize(e.target.value)}
                  className={inputCls}
                >
                  {SITTO_COMPANY_TEAM_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s} personas
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="seg-occupation" className={labelCls}>
                Ocupación o rol (opcional)
              </label>
              <input
                id="seg-occupation"
                type="text"
                value={occupation}
                maxLength={80}
                onChange={(e) => setOccupation(e.target.value)}
                placeholder="Ej. Diseñador, Consultor, Freelancer"
                className={inputCls}
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="seg-city" className={labelCls}>
                Ciudad
              </label>
              <select
                id="seg-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={inputCls}
              >
                {SITTO_CITIES_PY.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="seg-goal" className={labelCls}>
                Objetivo principal
              </label>
              <select
                id="seg-goal"
                value={primaryGoal}
                onChange={(e) => setPrimaryGoal(e.target.value)}
                className={inputCls}
              >
                {(segment === 'COMPANY' ? COMPANY_GOALS : INDIVIDUAL_GOALS).map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleDismiss}
              disabled={busy}
              className="text-xs font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer py-2"
            >
              Completar más tarde
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Guardando...' : 'Continuar'}
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  );
}
