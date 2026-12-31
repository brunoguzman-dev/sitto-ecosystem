'use client';

import React, { useEffect, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronUp,
  Globe,
  ImagePlus,
  Palette,
  Save,
  UserCircle2,
} from 'lucide-react';
import { SittoColorPicker } from '@/components/common/SittoColorPicker';
import { SittoProfileGlassBanner } from '@/components/common/SittoProfileGlassBanner';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { validateIamHandle } from '@/iam/handle';
import {
  evaluateHandleChangeCooldown,
  SITTO_HANDLE_CHANGE_COOLDOWN_DAYS,
  type SittoIdOverviewDto,
} from '@/iam/sitto-id-domain';
import { compressAvatarToDataUrl } from '@/lib/client-media-compress';
import { calcularInicialesNombre } from '@/lib/ops-logic';
import { sittoIdFetch } from '@/lib/sitto-id-client';
import { TEXT_LIMITS } from '@/lib/text-limits';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import {
  FIELD_INPUT_CLS,
  FIELD_LABEL_CLS,
  SittoIdFeedbackBanner,
} from './SittoIdUiHelpers';

export function SittoIdProfileCustomPanel({
  overview,
  onReload,
}: {
  overview: SittoIdOverviewDto;
  onReload: () => Promise<void>;
}) {
  const [handle, setHandle] = useState(overview.account.handle);
  const [handleStatus, setHandleStatus] = useState<{
    state: 'IDLE' | 'CHECKING' | 'OK' | 'ERR';
    msg?: string;
  }>({ state: 'IDLE' });
  const [fullName, setFullName] = useState(overview.account.fullName);
  const [displayTitle, setDisplayTitle] = useState(overview.profile.displayTitle);
  const [avatarUrl, setAvatarUrl] = useState(overview.profile.avatarUrl ?? '');
  const [avatarAccent, setAvatarAccent] = useState(overview.profile.avatarAccent);
  const [bio, setBio] = useState(overview.profile.bio);
  const [especialidad, setEspecialidad] = useState(overview.profile.especialidad);
  const [area, setArea] = useState(overview.profile.area);
  const [skillsText, setSkillsText] = useState(overview.profile.skills.join(', '));
  const [phonePrivate, setPhonePrivate] = useState(overview.profile.phonePrivate ?? '');
  const [locale, setLocale] = useState(overview.account.locale || 'es-PY');
  const [timezoneIana, setTimezoneIana] = useState(
    overview.account.timezoneIana || 'America/Asuncion'
  );
  const [notifPrefs, setNotifPrefs] = useState(
    overview.profile.notificationPreferences
  );

  const [saving, setSaving] = useState(false);
  const [confirmHandleOpen, setConfirmHandleOpen] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const handleCooldown = evaluateHandleChangeCooldown(overview.account.handleChangedAt);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(
    null
  );

  const initials = calcularInicialesNombre(fullName || handle || overview.account.handle);

  const hasUnsavedChanges =
    handle.trim().toLowerCase().replace(/^@+/, '') !== overview.account.handle.toLowerCase() ||
    fullName.trim() !== overview.account.fullName.trim() ||
    displayTitle.trim() !== overview.profile.displayTitle.trim() ||
    avatarAccent !== overview.profile.avatarAccent ||
    bio.trim() !== overview.profile.bio.trim() ||
    especialidad.trim() !== overview.profile.especialidad.trim() ||
    area.trim() !== overview.profile.area.trim() ||
    skillsText.trim() !== overview.profile.skills.join(', ').trim() ||
    phonePrivate.trim() !== (overview.profile.phonePrivate ?? '').trim() ||
    locale !== (overview.account.locale || 'es-PY') ||
    timezoneIana !== (overview.account.timezoneIana || 'America/Asuncion') ||
    JSON.stringify(notifPrefs) !== JSON.stringify(overview.profile.notificationPreferences);

  useEffect(() => {
    const clean = handle.trim().toLowerCase().replace(/^@+/, '');
    if (clean === overview.account.handle.toLowerCase()) {
      setHandleStatus({ state: 'IDLE' });
      return;
    }
    const localCheck = validateIamHandle(clean);
    if (!localCheck.ok || localCheck.normalized.length > TEXT_LIMITS.HANDLE_MAX) {
      setHandleStatus({
        state: 'ERR',
        msg:
          localCheck.reason ??
          `Entre ${TEXT_LIMITS.HANDLE_MIN} y ${TEXT_LIMITS.HANDLE_MAX} caracteres.`,
      });
      return;
    }
    setHandleStatus({ state: 'CHECKING' });
    let cancelled = false;
    const timer = setTimeout(() => {
      void sittoIdFetch<{ available?: boolean; reason?: string }>(
        `/api/v1/iam/check-handle?handle=${encodeURIComponent(localCheck.normalized)}`
      )
        .then(({ data }) => {
          if (cancelled) return;
          if (data.available) {
            setHandleStatus({
              state: 'OK',
              msg: `@${localCheck.normalized} disponible`,
            });
          } else {
            setHandleStatus({
              state: 'ERR',
              msg: data.reason || `@${localCheck.normalized} no disponible`,
            });
          }
        })
        .catch(() => {
          if (!cancelled) setHandleStatus({ state: 'IDLE' });
        });
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [handle, overview.account.handle]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      const msg = 'La imagen supera los 12 MB permitidos.';
      setFeedback({ tipo: 'err', texto: msg });
      emitSittoToast({ nivel: 'error', titulo: 'Archivo demasiado grande', mensaje: msg });
      return;
    }

    setUploadingPhoto(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await sittoIdFetch<{
        ok: true;
        avatarUrl: string;
        originalBytes: number;
        finalBytes: number;
        savedPercent: number;
      }>('/api/v1/iam/id/avatar', {
        method: 'POST',
        body: fd,
      });

      const nextUrl = res.data.avatarUrl;
      setAvatarUrl(nextUrl);
      useSittoOpsStore.getState().actualizarIdentidadSesion({
        avatarUrl: nextUrl,
      });
      await onReload();

      const origKb = Math.max(1, Math.round(res.data.originalBytes / 1024));
      const finalKb = Math.max(1, Math.round(res.data.finalBytes / 1024));
      const ahorroTxt =
        res.data.savedPercent > 0
          ? ` (${origKb} KB a ${finalKb} KB · -${res.data.savedPercent}%)`
          : ` (${finalKb} KB)`;
      setFeedback({
        tipo: 'ok',
        texto: `Foto de perfil optimizada y guardada automáticamente${ahorroTxt}.`,
      });
      emitSittoToast({
        nivel: 'success',
        titulo: 'Foto de perfil actualizada',
        mensaje: `Optimizada en servidor${ahorroTxt}.`,
      });
    } catch {
      try {
        const compactDataUrl = await compressAvatarToDataUrl(file);
        const res = await sittoIdFetch<{ ok: true; avatarUrl: string }>(
          '/api/v1/iam/id/avatar',
          {
            method: 'POST',
            body: JSON.stringify({ dataUrl: compactDataUrl }),
          }
        );
        const nextUrl = res.data.avatarUrl;
        setAvatarUrl(nextUrl);
        useSittoOpsStore.getState().actualizarIdentidadSesion({
          avatarUrl: nextUrl,
        });
        await onReload();
        setFeedback({
          tipo: 'ok',
          texto: 'Foto de perfil optimizada y guardada en tu cuenta.',
        });
        emitSittoToast({
          nivel: 'success',
          titulo: 'Foto de perfil actualizada',
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'No se pudo procesar la foto seleccionada.';
        setFeedback({ tipo: 'err', texto: msg });
        emitSittoToast({ nivel: 'error', titulo: 'Error al subir foto', mensaje: msg });
      }
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setUploadingPhoto(true);
    setFeedback(null);
    try {
      await sittoIdFetch('/api/v1/iam/id/avatar', { method: 'DELETE' });
      setAvatarUrl('');
      useSittoOpsStore.getState().actualizarIdentidadSesion({
        avatarUrl: null,
      });
      await onReload();
      emitSittoToast({ nivel: 'info', titulo: 'Foto de perfil eliminada' });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo quitar la foto.',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const executeProfileSave = async (confirmHandleChange: boolean) => {
    setSaving(true);
    setFeedback(null);
    try {
      if (handleStatus.state === 'ERR') {
        throw new Error(handleStatus.msg || 'El @handle ingresado no es válido.');
      }
      const skills = skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12);

      const cleanHandle = handle.trim().toLowerCase().replace(/^@+/, '');
      const cleanName = fullName.trim().slice(0, TEXT_LIMITS.FULL_NAME_MAX);

      await sittoIdFetch('/api/v1/iam/id/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          handle: cleanHandle,
          confirmHandleChange,
          fullName: cleanName,
          displayTitle: displayTitle.trim().slice(0, TEXT_LIMITS.DISPLAY_TITLE_MAX),
          avatarUrl: avatarUrl.trim() || null,
          avatarAccent,
          bio: bio.trim().slice(0, TEXT_LIMITS.BIO_MAX),
          especialidad: especialidad.trim().slice(0, TEXT_LIMITS.SPECIALTY_MAX),
          area: area.trim().slice(0, TEXT_LIMITS.AREA_MAX),
          skills,
          phonePrivate: phonePrivate.trim().slice(0, TEXT_LIMITS.PHONE_MAX) || null,
          locale,
          timezoneIana,
          notificationPreferences: notifPrefs,
        }),
      });

      useSittoOpsStore.getState().actualizarIdentidadSesion({
        username: cleanHandle,
        nombreCompleto: cleanName,
        avatarUrl: avatarUrl.trim() || null,
      });

      setConfirmHandleOpen(false);
      await onReload();
      emitSittoToast({
        nivel: 'success',
        titulo: 'Perfil actualizado',
        mensaje: `Cambios guardados para @${cleanHandle}.`,
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto: err instanceof Error ? err.message : 'No se pudo actualizar el perfil.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHandle = handle.trim().toLowerCase().replace(/^@+/, '');
    const isChangingHandle = cleanHandle !== overview.account.handle.toLowerCase();
    if (isChangingHandle) {
      if (!handleCooldown.canChange) {
        setFeedback({
          tipo: 'err',
          texto: `Podés volver a cambiar tu @usuario en ${handleCooldown.daysRemaining} día(s) (1 cambio cada ${SITTO_HANDLE_CHANGE_COOLDOWN_DAYS} días).`,
        });
        return;
      }
      setConfirmHandleOpen(true);
      return;
    }
    await executeProfileSave(false);
  };

  const handleResetDrafts = () => {
    setHandle(overview.account.handle);
    setHandleStatus({ state: 'IDLE' });
    setFullName(overview.account.fullName);
    setDisplayTitle(overview.profile.displayTitle);
    setAvatarAccent(overview.profile.avatarAccent);
    setBio(overview.profile.bio);
    setEspecialidad(overview.profile.especialidad);
    setArea(overview.profile.area);
    setSkillsText(overview.profile.skills.join(', '));
    setPhonePrivate(overview.profile.phonePrivate ?? '');
    setLocale(overview.account.locale || 'es-PY');
    setTimezoneIana(overview.account.timezoneIana || 'America/Asuncion');
    setNotifPrefs(overview.profile.notificationPreferences);
    setFeedback(null);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 max-w-5xl mx-auto pb-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.03em] text-[var(--studio-ink)]">
            Perfil y Preferencias
          </h1>
          <p className="text-[13px] text-[var(--studio-muted)]">
            Datos personales, foto de perfil o monograma, biografía, idioma y zona horaria.
          </p>
        </div>
        <div className="hidden sm:flex items-center gap-2.5">
          {hasUnsavedChanges && (
            <span className="text-[11px] font-medium px-2.5 py-1 rounded-full border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300">
              Cambios sin guardar
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>{saving ? 'Guardando...' : 'Guardar cambios'}</span>
          </button>
        </div>
      </div>

      <SittoIdFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Tarjeta minimalista de identidad y foto de perfil */}
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
        <SittoProfileGlassBanner
          avatarUrl={avatarUrl}
          accentColor={avatarAccent}
          heightClass="h-24"
        />
        <div className="p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div
              className="w-16 h-16 rounded-2xl border border-[var(--studio-border)] text-white text-[20px] font-bold flex items-center justify-center overflow-hidden shrink-0"
              style={{ backgroundColor: avatarUrl ? 'var(--studio-elevated)' : avatarAccent }}
            >
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarUrl} alt={fullName} className="w-full h-full object-cover" />
              ) : (
                <span>{initials}</span>
              )}
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-[17px] font-bold text-[var(--studio-ink)] truncate">{fullName}</p>
              <p className="text-[12.5px] text-[var(--studio-muted)] truncate">
                <span className="font-mono text-[#495F08] dark:text-[#B4D927]">
                  @{handle.trim().toLowerCase().replace(/^@+/, '') || overview.account.handle}
                </span>{' '}
                · {displayTitle || especialidad}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3 w-full sm:w-auto">
            <div className="flex items-center gap-2.5">
              <label className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer transition-colors">
                <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{uploadingPhoto ? 'Optimizando...' : 'Subir foto'}</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadingPhoto || saving}
                  onChange={(e) => void handleAvatarUpload(e)}
                  className="sr-only"
                />
              </label>
              {avatarUrl && (
                <button
                  type="button"
                  disabled={uploadingPhoto || saving}
                  onClick={() => void handleRemoveAvatar()}
                  className="min-h-[40px] px-2 text-[12px] font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer disabled:opacity-50"
                >
                  Quitar foto
                </button>
              )}
            </div>
            {!avatarUrl && (
              <div>
                <span className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Color de monograma
                </span>
                <SittoColorPicker
                  ariaLabel="Color de monograma del perfil"
                  value={avatarAccent}
                  onChange={setAvatarAccent}
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Bloque 1 & 2 Esenciales: Identidad + Idioma/Tema */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
          <h2 className="sitto-h2 text-[var(--studio-ink)] flex items-center gap-2">
            <UserCircle2 className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
            <span>Identidad esencial</span>
          </h2>

          <div>
            <label htmlFor="id-prof-handle" className={FIELD_LABEL_CLS}>
              Usuario Sitto (@handle)
            </label>
            <div className="relative flex items-center">
              <span className="absolute left-3 text-[13px] font-mono text-[var(--studio-muted)] select-none">
                @
              </span>
              <input
                id="id-prof-handle"
                type="text"
                required
                disabled={!handleCooldown.canChange}
                minLength={TEXT_LIMITS.HANDLE_MIN}
                maxLength={TEXT_LIMITS.HANDLE_MAX}
                value={handle}
                onChange={(e) =>
                  setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ''))
                }
                placeholder="tu.usuario"
                className={`${FIELD_INPUT_CLS} pl-7 font-mono disabled:opacity-60 disabled:cursor-not-allowed`}
              />
            </div>
            {!handleCooldown.canChange ? (
              <p className="mt-1 text-[11px] text-[var(--studio-muted)] tabular-nums">
                Podrás volver a cambiar tu @usuario en {handleCooldown.daysRemaining} día(s)
                {handleCooldown.nextAllowedAt
                  ? ` (${new Date(handleCooldown.nextAllowedAt).toLocaleDateString('es-PY')})`
                  : ''}
                .
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-[var(--studio-muted)]">
                Límite Beta: podés cambiar tu @usuario una vez cada {SITTO_HANDLE_CHANGE_COOLDOWN_DAYS} días.
              </p>
            )}
            {handleStatus.state === 'CHECKING' && (
              <p className="mt-1 text-[11px] text-[var(--studio-muted)]">
                Verificando disponibilidad...
              </p>
            )}
            {handleStatus.state === 'OK' && (
              <p className="mt-1 text-[11px] text-[#495F08] dark:text-[#B4D927] font-medium">
                {handleStatus.msg}
              </p>
            )}
            {handleStatus.state === 'ERR' && (
              <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                {handleStatus.msg}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="id-prof-name" className={FIELD_LABEL_CLS}>
                Nombre completo
              </label>
              <input
                id="id-prof-name"
                type="text"
                required
                maxLength={TEXT_LIMITS.FULL_NAME_MAX}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className={FIELD_INPUT_CLS}
              />
            </div>

            <div>
              <label htmlFor="id-prof-title" className={FIELD_LABEL_CLS}>
                Rol o título visible
              </label>
              <input
                id="id-prof-title"
                type="text"
                maxLength={TEXT_LIMITS.DISPLAY_TITLE_MAX}
                value={displayTitle}
                onChange={(e) => setDisplayTitle(e.target.value)}
                placeholder="Ej. Directora de Operaciones"
                className={FIELD_INPUT_CLS}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label htmlFor="id-prof-bio" className={`${FIELD_LABEL_CLS} mb-0`}>
                Biografía breve
              </label>
              <span className="text-[11px] font-mono tabular-nums text-[var(--studio-muted)]">
                {bio.length}/{TEXT_LIMITS.BIO_MAX}
              </span>
            </div>
            <textarea
              id="id-prof-bio"
              rows={3}
              maxLength={TEXT_LIMITS.BIO_MAX}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Contá brevemente tu enfoque de trabajo dentro del ecosistema..."
              className={`${FIELD_INPUT_CLS} min-h-[84px]`}
            />
          </div>
        </section>

        <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
          <h2 className="sitto-h2 text-[var(--studio-ink)] flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
            <span>Idioma y zona horaria</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="id-pref-locale" className={FIELD_LABEL_CLS}>
                Idioma / Región
              </label>
              <select
                id="id-pref-locale"
                value={locale}
                onChange={(e) => setLocale(e.target.value)}
                className={FIELD_INPUT_CLS}
              >
                <option value="es-PY">Español (Paraguay · es-PY)</option>
                <option value="es-ES">Español (General · es-ES)</option>
                <option value="en-US">English (US)</option>
              </select>
            </div>

            <div>
              <label htmlFor="id-pref-tz" className={FIELD_LABEL_CLS}>
                Zona horaria
              </label>
              <select
                id="id-pref-tz"
                value={timezoneIana}
                onChange={(e) => setTimezoneIana(e.target.value)}
                className={FIELD_INPUT_CLS}
              >
                <option value="America/Asuncion">America/Asuncion (PYT UTC-3)</option>
                <option value="America/Argentina/Buenos_Aires">America/Buenos_Aires</option>
                <option value="America/Sao_Paulo">America/Sao_Paulo</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
          </div>
        </section>
      </div>

      {/* Personalización avanzada y notificaciones (colapsable) */}
      <section className="relative isolate rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          aria-expanded={showAdvanced}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--studio-elevated)] cursor-pointer transition-colors"
        >
          <span className="text-[13.5px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
            <span>Detalles profesionales y notificaciones</span>
          </span>
          {showAdvanced ? (
            <ChevronUp className="w-4 h-4 text-[var(--studio-muted)]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[var(--studio-muted)]" />
          )}
        </button>

        {showAdvanced && (
          <div className="p-5 border-t border-[var(--studio-border)] space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="id-prof-spec" className={FIELD_LABEL_CLS}>
                  Especialidad principal
                </label>
                <input
                  id="id-prof-spec"
                  type="text"
                  maxLength={TEXT_LIMITS.SPECIALTY_MAX}
                  value={especialidad}
                  onChange={(e) => setEspecialidad(e.target.value)}
                  className={FIELD_INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="id-prof-area" className={FIELD_LABEL_CLS}>
                  Área / Departamento
                </label>
                <input
                  id="id-prof-area"
                  type="text"
                  maxLength={TEXT_LIMITS.AREA_MAX}
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  className={FIELD_INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="id-prof-phone" className={FIELD_LABEL_CLS}>
                  Teléfono privado (PY)
                </label>
                <input
                  id="id-prof-phone"
                  type="tel"
                  maxLength={TEXT_LIMITS.PHONE_MAX}
                  value={phonePrivate}
                  onChange={(e) => setPhonePrivate(e.target.value)}
                  placeholder="+595 981 000 000"
                  className={FIELD_INPUT_CLS}
                />
              </div>
            </div>

            <div>
              <label htmlFor="id-prof-skills" className={FIELD_LABEL_CLS}>
                Habilidades (separadas por coma, máx. 12)
              </label>
              <input
                id="id-prof-skills"
                type="text"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder="Finanzas PY, Kanban, Auditoría"
                className={FIELD_INPUT_CLS}
              />
            </div>

            <div className="space-y-2 pt-2 border-t border-[var(--studio-border)]">
              <p className="text-[12.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-[#6E8B14]" aria-hidden="true" />
                <span>Preferencias de notificaciones</span>
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  {
                    key: 'securityEmails' as const,
                    label: 'Alertas de inicio de sesión y cambios MFA',
                  },
                  {
                    key: 'orgInvites' as const,
                    label: 'Invitaciones y cambios de rol en organizaciones',
                  },
                  {
                    key: 'taskDigest' as const,
                    label: 'Resumen diario de tareas asignadas',
                  },
                  {
                    key: 'productUpdates' as const,
                    label: 'Notas de versión y mejoras normativas Paraguay',
                  },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="min-h-[44px] flex items-center justify-between gap-3 p-3 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] cursor-pointer text-[12.5px]"
                  >
                    <span className="text-[var(--studio-ink)] font-medium">{item.label}</span>
                    <input
                      type="checkbox"
                      checked={notifPrefs[item.key]}
                      onChange={(e) =>
                        setNotifPrefs((prev) => ({
                          ...prev,
                          [item.key]: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 accent-[#6E8B14]"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {hasUnsavedChanges && (
        <div
          role="region"
          aria-label="Cambios pendientes de guardar"
          className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:bottom-4 z-20 rounded-[14px] border border-[#6E8B14]/45 bg-[var(--studio-surface)]/95 backdrop-blur-md shadow-xl px-4 py-3 flex items-center justify-between gap-3"
        >
          <span className="text-[12.5px] font-medium text-[var(--studio-ink)] truncate">
            Tenés cambios sin guardar
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={handleResetDrafts}
              className="min-h-[40px] px-3 rounded-[9px] border border-[var(--studio-border)] text-[12.5px] font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] cursor-pointer disabled:opacity-50"
            >
              Descartar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] px-4 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{saving ? 'Guardando...' : 'Guardar cambios'}</span>
            </button>
          </div>
        </div>
      )}

      {confirmHandleOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-handle-title"
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
          onClick={() => !saving && setConfirmHandleOpen(false)}
        >
          <div
            className="sitto-modal-in w-full max-w-md rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] shadow-xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="confirm-handle-title" className="sitto-h2 text-[var(--studio-ink)]">
              Confirmar cambio de @usuario
            </h2>
            <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
              Vas a cambiar tu identificador de{' '}
              <span className="font-mono font-semibold text-[var(--studio-ink)]">
                @{overview.account.handle}
              </span>{' '}
              a{' '}
              <span className="font-mono font-semibold text-[#495F08] dark:text-[#B4D927]">
                @{handle.trim().toLowerCase().replace(/^@+/, '')}
              </span>
              . Por seguridad en la etapa Beta, no podrás volver a cambiarlo durante{' '}
              <span className="font-semibold tabular-nums">
                {SITTO_HANDLE_CHANGE_COOLDOWN_DAYS} días
              </span>
              .
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmHandleOpen(false)}
                className="min-h-[40px] px-3.5 rounded-[10px] border border-[var(--studio-border)] text-[12.5px] font-semibold text-[var(--studio-body)] cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void executeProfileSave(true)}
                className="min-h-[40px] px-4 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Guardando...' : 'Confirmar cambio'}
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
