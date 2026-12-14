'use client';

import React, { useState } from 'react';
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
import {
  AVATAR_ACCENT_PRESETS,
  type SittoIdOverviewDto,
} from '@/iam/sitto-id-domain';
import { compressAvatarToDataUrl } from '@/lib/client-media-compress';
import { calcularInicialesNombre } from '@/lib/ops-logic';
import { sittoIdFetch } from '@/lib/sitto-id-client';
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

  const initials = calcularInicialesNombre(fullName || overview.account.handle);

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
      const skills = skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12);

      await sittoIdFetch('/api/v1/iam/id/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName,
          displayTitle,
          avatarUrl: avatarUrl.trim() || null,
          avatarAccent,
          bio,
          especialidad,
          area,
          skills,
          phonePrivate: phonePrivate.trim() || null,
          locale,
          timezoneIana,
          notificationPreferences: notifPrefs,
        }),
      });

      useSittoOpsStore.getState().actualizarAvatarSesion(avatarUrl.trim() || null);

      await onReload();
      setFeedback({
        tipo: 'ok',
        texto: 'Perfil personal y preferencias guardadas en PostgreSQL.',
      });
      emitSittoToast({
        nivel: 'success',
        titulo: 'Perfil actualizado',
        mensaje: 'Tus cambios se guardaron correctamente.',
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
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
        <SittoProfileGlassBanner
          avatarUrl={avatarUrl}
          accentColor={avatarAccent}
          heightClass="h-24"
        />
        <div className="p-5 -mt-10 flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-end gap-4">
            <div
              className="w-16 h-16 rounded-[16px] border-2 border-[var(--studio-surface)] text-white text-[20px] font-bold flex items-center justify-center overflow-hidden shrink-0"
              style={{ backgroundColor: avatarAccent }}
            >
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarUrl} alt={fullName} className="w-full h-full object-cover" />
              ) : (
                <span>{initials}</span>
              )}
            </div>
            <div className="pt-2">
              <p className="text-[17px] font-bold text-[var(--studio-ink)]">{fullName}</p>
              <p className="text-[12.5px] text-[var(--studio-muted)]">
                <span className="font-mono text-[#495F08] dark:text-[#B4D927]">
                  @{overview.account.handle}
                </span>{' '}
                · {displayTitle || especialidad}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="id-prof-name" className={FIELD_LABEL_CLS}>
                Nombre completo
              </label>
              <input
                id="id-prof-name"
                type="text"
                required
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
                value={displayTitle}
                onChange={(e) => setDisplayTitle(e.target.value)}
                placeholder="Ej. Directora de Operaciones"
                className={FIELD_INPUT_CLS}
              />
            </div>
          </div>

          <div>
            <label htmlFor="id-prof-bio" className={FIELD_LABEL_CLS}>
              Biografía breve
            </label>
            <textarea
              id="id-prof-bio"
              rows={3}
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
          <p className="text-[11.5px] text-[var(--studio-muted)]">
            Alterná entre Dark Mode y Light Mode en cualquier momento desde el botón de tema en la barra superior o menú lateral.
          </p>
        </section>
      </div>

      {/* Personalización avanzada y notificaciones (colapsable) */}
      <section className="rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden">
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
