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
import { SittoProfileGlassBanner } from '@/components/common/SittoProfileGlassBanner';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { validateIamHandle } from '@/iam/handle';
import {
  AVATAR_ACCENT_PRESETS,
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
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(
    null
  );

  const initials = calcularInicialesNombre(fullName || handle || overview.account.handle);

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
      void fetch(
        `/api/v1/iam/check-handle?handle=${encodeURIComponent(localCheck.normalized)}`
      )
        .then((r) => r.json())
        .then((data: { available?: boolean; reason?: string }) => {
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
    setUploadingPhoto(true);
    setFeedback(null);
    try {
      const compactDataUrl = await compressAvatarToDataUrl(file);
      setAvatarUrl(compactDataUrl);
      setFeedback({
        tipo: 'ok',
        texto: 'Foto optimizada (256x256). Presiona "Guardar customización" para aplicarla en todo Sitto.',
      });
      emitSittoToast({
        nivel: 'info',
        titulo: 'Foto lista',
        mensaje: 'Tocá "Guardar customización" para aplicar.',
      });
    } catch (err) {
      setFeedback({
        tipo: 'err',
        texto:
          err instanceof Error
            ? err.message
            : 'No se pudo procesar la foto seleccionada.',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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

  return (
    <form onSubmit={handleSubmit} className="space-y-5 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.03em] text-[var(--studio-ink)]">
            Perfil y Customización de Identidad
          </h1>
          <p className="text-[13px] text-[var(--studio-muted)]">
            Datos personales, foto de perfil o monograma, biografía, idioma y zona horaria.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12.5px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
        >
          <Save className="w-4 h-4" aria-hidden="true" />
          <span>{saving ? 'Guardando...' : 'Guardar customización'}</span>
        </button>
      </div>

      <SittoIdFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Vista previa de tarjeta de identidad + personalización visual Apple Glass */}
      <section className="relative isolate rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
        <SittoProfileGlassBanner
          avatarUrl={avatarUrl}
          accentColor={avatarAccent}
          heightClass="h-24"
        />
        <div className="relative z-10 p-5 -mt-10 flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-end gap-4 min-w-0">
            <div
              className="relative z-10 w-16 h-16 rounded-[16px] border-2 border-[var(--studio-surface)] ring-1 ring-[var(--studio-border)]/40 text-white text-[20px] font-bold flex items-center justify-center overflow-hidden shrink-0 shadow-md"
              style={{ backgroundColor: avatarAccent }}
            >
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarUrl} alt={fullName} className="w-full h-full object-cover" />
              ) : (
                <span>{initials}</span>
              )}
            </div>
            <div className="pt-10 min-w-0">
              <p className="text-[17px] font-bold text-[var(--studio-ink)] truncate">{fullName}</p>
              <p className="text-[12.5px] text-[var(--studio-muted)] truncate">
                <span className="font-mono text-[#495F08] dark:text-[#B4D927]">
                  @{handle.trim().toLowerCase().replace(/^@+/, '') || overview.account.handle}
                </span>{' '}
                · {displayTitle || especialidad}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-2 sm:pt-10">
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-ink)] cursor-pointer">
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
                  onClick={() => setAvatarUrl('')}
                  className="text-[11.5px] font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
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
                <div className="flex items-center gap-1.5">
                  {AVATAR_ACCENT_PRESETS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Color ${hex}`}
                      onClick={() => setAvatarAccent(hex)}
                      className={`w-6 h-6 rounded-full cursor-pointer border-2 transition-transform ${
                        avatarAccent === hex
                          ? 'border-[var(--studio-ink)] scale-110'
                          : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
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
                minLength={TEXT_LIMITS.HANDLE_MIN}
                maxLength={TEXT_LIMITS.HANDLE_MAX}
                value={handle}
                onChange={(e) =>
                  setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ''))
                }
                placeholder="tu.usuario"
                className={`${FIELD_INPUT_CLS} pl-7 font-mono`}
              />
            </div>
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
                    label: 'Resumen diario de tareas y reservas asignadas',
                  },
                  {
                    key: 'productUpdates' as const,
                    label: 'Notas de versión y mejoras normativas Paraguay',
                  },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-3 p-2.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] cursor-pointer text-[12px]"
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
    </form>
  );
}
