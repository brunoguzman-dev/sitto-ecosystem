import React from 'react';
import Link from 'next/link';
import { SITTO_ECOSYSTEM_MEDIA } from '@/config/sitto-ecosystem';

export function SittoIdSection({
  isAuthenticated,
}: {
  isAuthenticated: boolean;
}) {
  return (
    <section
      id="sitto-id"
      className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-10 sm:py-16"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-10 items-center">
        <div className="lg:col-span-6 space-y-4 sm:space-y-5 min-w-0">
          <h2 className="sitto-h1 text-[var(--studio-ink)]">
            Centro ID unifica el acceso de toda tu empresa
          </h2>
          <p className="sitto-body text-[var(--studio-body)] max-w-xl">
            Una sola cuenta para dueños, equipos y aliados en Paraguay. Administrá tu perfil, organizaciones y permisos sin duplicar usuarios.
          </p>

          <ul className="space-y-3 text-sm text-[var(--studio-body)] pt-1">
            <li className="border-t border-[var(--studio-border)] pt-3">
              <strong className="font-semibold text-[var(--studio-ink)]">
                Para clientes y equipos:
              </strong>{' '}
              habilitá contacto directo en Connect y coordiná proyectos en Workspace sin cambiar de cuenta.
            </li>
            <li className="border-t border-[var(--studio-border)] pt-3">
              <strong className="font-semibold text-[var(--studio-ink)]">
                Para aliados auditados:
              </strong>{' '}
              validá atenciones recibidas en tu Bandeja de Aliado y construí reputación verificada.
            </li>
            <li className="border-t border-[var(--studio-border)] pt-3">
              <strong className="font-semibold text-[var(--studio-ink)]">
                Privacidad bajo tu control:
              </strong>{' '}
              decidís qué datos compartís dentro de cada proyecto y revocás sesiones cuando quieras.
            </li>
          </ul>

          <div className="pt-2">
            {isAuthenticated ? (
              <Link
                href="/id"
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-5 py-2.5 text-sm font-semibold text-white dark:text-zinc-950 transition-colors"
              >
                Gestionar Centro ID
              </Link>
            ) : (
              <Link
                href="/acceso?tab=registro&returnUrl=%2Foverview"
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-5 py-2.5 text-sm font-semibold text-white dark:text-zinc-950 transition-colors"
              >
                Crear cuenta
              </Link>
            )}
          </div>
        </div>

        {/* Columna Derecha: Fotografía humana limpia sin overlay */}
        <div className="lg:col-span-6 min-w-0">
          <div className="rounded-3xl overflow-hidden border border-[var(--studio-border)] bg-[var(--studio-elevated)] aspect-[4/3]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={SITTO_ECOSYSTEM_MEDIA.sittoIdMobile}
              alt="Persona gestionando su identidad en Centro ID desde smartphone y laptop"
              loading="lazy"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
