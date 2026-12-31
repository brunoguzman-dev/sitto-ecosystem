'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Eye,
  Lock,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCircle2,
} from 'lucide-react';
import type {
  IamMyFullProfileDto,
  IamProfilePrivacySettings,
  ZonaDto,
} from '@/iam/iam-postgres.service';
import { calcularInicialesNombre } from '@/lib/ops-logic';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

const ZONA_OPTIONS: { id: ZonaDto; label: string }[] = [
  { id: 'OFICINA_PROPIA', label: 'Oficina Propia' },
  { id: 'COWORKING', label: 'Coworking Sitto' },
  { id: 'HOME', label: 'Remoto / Home' },
];

export function SittoIdProfilePanel() {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const cuentasRegistradas = useSittoOpsStore((s) => s.cuentasRegistradas);

  const cuentaLocal = sesionAuthActiva
    ? cuentasRegistradas.find((c) => c.idUsuario === sesionAuthActiva.usuarioId)
    : undefined;

  const [loading, setLoading] = useState(true);
  const [dbBacked, setDbBacked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'err'; msg: string } | null>(
    null
  );

  const [handle, setHandle] = useState(sesionAuthActiva?.username ?? 'usuario');
  const [fullName, setFullName] = useState(sesionAuthActiva?.nombre ?? 'Usuario Sitto');
  const [email, setEmail] = useState(sesionAuthActiva?.email ?? '');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bio, setBio] = useState('');
  const [especialidad, setEspecialidad] = useState(
    cuentaLocal?.especialidad ?? 'Integrante operativo'
  );
  const [area, setArea] = useState(cuentaLocal?.area ?? 'Operaciones');
  const [zonaPreferida, setZonaPreferida] = useState<ZonaDto>(
    cuentaLocal?.zonaPreferida === 'COWORKING' ||
      cuentaLocal?.zonaPreferida === 'HOME'
      ? cuentaLocal.zonaPreferida
      : 'OFICINA_PROPIA'
  );
  const [horarioHabitual, setHorarioHabitual] = useState(
    cuentaLocal?.horarioHabitual ?? '08:00 a 17:00'
  );
  const [skillsText, setSkillsText] = useState('');
  const [phonePrivate, setPhonePrivate] = useState('');
  const [privacy, setPrivacy] = useState<IamProfilePrivacySettings>({
    showEmailInProjects: false,
    showZoneInProjects: false,
    showScheduleInProjects: false,
    showBioInDirectory: true,
  });

  const cargarPerfil = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/iam/profile', { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        profile?: IamMyFullProfileDto;
      };
      if (res.ok && data.ok && data.profile) {
        const p = data.profile;
        setDbBacked(true);
        setHandle(p.handle);
        setFullName(p.fullName);
        setEmail(p.email);
        setAvatarUrl(p.avatarUrl ?? '');
        setBio(p.bio ?? '');
        setEspecialidad(p.especialidad);
        setArea(p.area);
        setZonaPreferida(p.zonaPreferida);
        setHorarioHabitual(p.horarioHabitual);
        setSkillsText(p.skills.join(', '));
        setPhonePrivate(p.phonePrivate ?? '');
        setPrivacy(p.privacySettings);
      } else {
        setDbBacked(false);
      }
    } catch {
      setDbBacked(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void cargarPerfil();
  }, [cargarPerfil]);

  const parsedSkills = skillsText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!dbBacked) {
      setFeedback({
        tipo: 'err',
        msg: 'Tu sesión actual es solo local. Iniciá sesión con credenciales PostgreSQL en Sitto ID para guardar el perfil en la base.',
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/v1/iam/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          avatarUrl: avatarUrl.trim() || null,
          bio,
          especialidad,
          area,
          zonaPreferida,
          horarioHabitual,
          skills: parsedSkills,
          phonePrivate: phonePrivate.trim() || null,
          privacySettings: privacy,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        profile?: IamMyFullProfileDto;
      };
      if (!res.ok || !data.ok) {
        setFeedback({
          tipo: 'err',
          msg: data.error ?? 'No se pudieron guardar los cambios del perfil.',
        });
        return;
      }
      setFeedback({
        tipo: 'ok',
        msg: 'Perfil público y preferencias privadas guardados en Sitto ID.',
      });
    } catch {
      setFeedback({
        tipo: 'err',
        msg: 'Error de red al actualizar tu perfil.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-6 rounded-[16px] studio-card flex items-center gap-2.5 text-[13px] text-[var(--studio-muted)]">
        <RefreshCw className="w-4 h-4 animate-spin text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />
        <span>Cargando perfil público y privacidad de Sitto ID...</span>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* Cabecera */}
      <section className="relative overflow-hidden p-5 rounded-[16px] studio-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-24 sitto-hero-glow"
        />
        <div className="relative space-y-1">
          <h1 className="text-[20px] font-bold tracking-[-0.025em] text-[var(--studio-ink)] flex items-center gap-2">
            <UserCircle2 className="w-5 h-5 text-[#495F08] dark:text-[#CBE766]" />
            <span>Mi Perfil Sitto ID</span>
          </h1>
          <p className="text-[12.5px] text-[var(--studio-muted)]">
            Definí qué información ven tus compañeros de proyecto y mantené resguardados tus datos privados y de seguridad.
          </p>
        </div>

        <Link
          href="/acceso?producto=workspaces"
          className="relative min-h-[38px] px-3.5 py-2 rounded-[10px] studio-elevated hover:border-[#6E8B14] text-[12px] font-bold text-[var(--studio-ink)] inline-flex items-center gap-1.5 shrink-0"
        >
          <ShieldCheck className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
          <span>Empresas, Roles y Seguridad</span>
        </Link>
      </section>

      {!dbBacked && (
        <div className="p-3.5 rounded-[12px] studio-elevated border-[#F59E0B]/40 text-[12px] text-[var(--studio-body)] flex items-center justify-between gap-3 flex-wrap">
          <span>
            Vista previa local para <strong className="font-mono">@{handle}</strong>. Para persistir cambios en la base de identidad, ingresá con una cuenta registrada en Sitto ID.
          </span>
          <Link
            href="/acceso?producto=workspaces"
            className="font-bold text-[#495F08] dark:text-[#CBE766] hover:underline"
          >
            Ir a Sitto ID →
          </Link>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-[12px] border text-[12.5px] font-semibold flex items-center gap-2 ${
            feedback.tipo === 'ok'
              ? 'bg-[#ECF4CE] border-[#C5DE7A] text-[#495F08] dark:bg-[#19210E] dark:border-[#364720] dark:text-[#DDF38B]'
              : 'bg-[#FEE4E2] border-[#FDA29B] text-[#B42318] dark:bg-[#291416] dark:border-[#5E2829] dark:text-[#FECACA]'
          }`}
        >
          {feedback.tipo === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.msg}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Columna izquierda: Edición Público + Privado */}
        <div className="lg:col-span-7 space-y-5">
          {/* Bloque 1: Perfil Público */}
          <div className="p-5 rounded-[16px] studio-card space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--studio-border)] pb-3">
              <div>
                <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                  Perfil Público en Proyectos
                </h2>
                <p className="text-[11.5px] text-[var(--studio-muted)]">
                  Visible en tarjetas de equipo, tareas y foros internos.
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-[6px] studio-elevated font-mono text-[11px] font-bold text-[#495F08] dark:text-[#CBE766]">
                @{handle}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Nombre completo
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  URL de Avatar (opcional)
                </label>
                <input
                  type="text"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://... o /icons/icon-192x192.png"
                  className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Especialidad / Rol operativo
                </label>
                <input
                  type="text"
                  value={especialidad}
                  onChange={(e) => setEspecialidad(e.target.value)}
                  placeholder="Ej. Diseño de Producto / Ventas B2B"
                  className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Área o departamento
                </label>
                <input
                  type="text"
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  placeholder="Ej. Operaciones"
                  className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Modalidad o zona preferida
                </label>
                <select
                  value={zonaPreferida}
                  onChange={(e) => setZonaPreferida(e.target.value as ZonaDto)}
                  className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                >
                  {ZONA_OPTIONS.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Horario habitual
                </label>
                <input
                  type="text"
                  value={horarioHabitual}
                  onChange={(e) => setHorarioHabitual(e.target.value)}
                  placeholder="08:00 a 17:00"
                  className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Bio corta (máx. 400 caracteres)
              </label>
              <textarea
                rows={3}
                maxLength={400}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Contá brevemente en qué trabajás o cómo coordinar mejor con vos..."
                className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                Habilidades / Etiquetas (separadas por coma)
              </label>
              <input
                type="text"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder="Ej. UI/UX, Ventas B2B, Finanzas PYG, Logística"
                className="w-full px-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
              />
            </div>
          </div>

          {/* Bloque 2: Información Privada y Visibilidad */}
          <div className="p-5 rounded-[16px] studio-card space-y-4">
            <div className="flex items-center gap-2 border-b border-[var(--studio-border)] pb-3">
              <Lock className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
              <div>
                <h2 className="text-[15px] font-bold text-[var(--studio-ink)]">
                  Información Privada y Privacidad
                </h2>
                <p className="text-[11.5px] text-[var(--studio-muted)]">
                  Tu teléfono privado nunca se expone en el directorio público ni en APIs de terceros.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Correo de cuenta Sitto ID
                </label>
                <div className="px-3 py-2 rounded-[10px] studio-elevated text-[13px] text-[var(--studio-body)] flex items-center gap-2 truncate">
                  <Mail className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" />
                  <span className="truncate">{email || 'Sin correo configurado'}</span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--studio-muted)] mb-1">
                  Teléfono / WhatsApp privado
                </label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={phonePrivate}
                    onChange={(e) => setPhonePrivate(e.target.value)}
                    placeholder="+595 981 000 000"
                    className="w-full pl-8 pr-3 py-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[13px] text-[var(--studio-ink)] tabular-nums focus:outline-none focus:border-[#6E8B14]"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <p className="text-[11.5px] font-bold text-[var(--studio-ink)]">
                Controles de visibilidad frente a otros miembros:
              </p>
              {(
                [
                  { key: 'showEmailInProjects', label: 'Mostrar mi correo corporativo en proyectos compartidos' },
                  { key: 'showZoneInProjects', label: 'Mostrar mi zona/modalidad preferida' },
                  { key: 'showScheduleInProjects', label: 'Mostrar mi horario habitual de trabajo' },
                  { key: 'showBioInDirectory', label: 'Mostrar mi biografía en el directorio de equipo' },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2.5 text-[12.5px] text-[var(--studio-body)] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={privacy[item.key]}
                    onChange={(e) =>
                      setPrivacy((prev) => ({
                        ...prev,
                        [item.key]: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-[#6E8B14]"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-5 py-2.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-bold cursor-pointer transition-colors disabled:opacity-60"
              >
                {saving ? 'Guardando...' : 'Guardar Perfil Sitto ID'}
              </button>
            </div>
          </div>
        </div>

        {/* Columna derecha: Vista previa en vivo */}
        <aside className="lg:col-span-5 p-5 rounded-[16px] studio-card space-y-4">
          <div className="flex items-center gap-2 text-[12px] font-bold text-[var(--studio-muted)]">
            <Eye className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]" />
            <span>Así te ven otros miembros de proyecto</span>
          </div>

          <div className="p-4 rounded-[14px] studio-elevated space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-[#243016] text-[#EBF1DC] border border-[#364720] flex items-center justify-center text-[15px] font-bold shrink-0">
                {calcularInicialesNombre(fullName || handle)}
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-[var(--studio-ink)] truncate">
                  {fullName || 'Usuario Sitto'}
                </p>
                <p className="text-[12px] font-mono text-[#495F08] dark:text-[#CBE766] truncate">
                  @{handle}
                </p>
                <p className="text-[11.5px] text-[var(--studio-muted)] truncate">
                  {especialidad} · {area}
                </p>
              </div>
            </div>

            {privacy.showBioInDirectory && bio.trim() && (
              <p className="text-[12.5px] text-[var(--studio-body)] leading-relaxed pt-1 border-t border-[var(--studio-border)]">
                {bio}
              </p>
            )}

            {parsedSkills.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {parsedSkills.map((sk) => (
                  <span
                    key={sk}
                    className="px-2 py-0.5 rounded-[6px] studio-card text-[10.5px] font-semibold text-[var(--studio-ink)]"
                  >
                    {sk}
                  </span>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-[var(--studio-border)] space-y-1 text-[11.5px] text-[var(--studio-muted)]">
              <p className="flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5" />
                <span>
                  {privacy.showEmailInProjects
                    ? email || 'correo@empresa.py'
                    : 'Correo oculto por privacidad'}
                </span>
              </p>
              <p className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" />
                <span>
                  {privacy.showZoneInProjects
                    ? ZONA_OPTIONS.find((z) => z.id === zonaPreferida)?.label
                    : 'Zona oculta'}
                  {privacy.showScheduleInProjects ? ` · ${horarioHabitual}` : ''}
                </span>
              </p>
              <p className="flex items-center gap-1.5 text-[11px] opacity-80">
                <Lock className="w-3.5 h-3.5" />
                <span>Teléfono privado resguardado (no visible a terceros)</span>
              </p>
            </div>
          </div>
        </aside>
      </form>
    </div>
  );
}
