'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  CheckCircle2,
  Coffee,
  Layers,
  Moon,
  Sparkles,
  Sun,
  TrendingUp,
  UserPlus,
  Workflow,
} from 'lucide-react';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { isSittoErpEnabled } from '@/lib/sitto-public-flags';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

const STEPS = [
  {
    icon: UserPlus,
    title: 'Creá tu cuenta Sitto ID',
    text: 'Una sola identidad para todo Sitto. Es gratis y toma menos de un minuto.',
  },
  {
    icon: Layers,
    title: 'Armá tu Workspace',
    text: 'Creá un espacio, sumá a tu equipo con un código o enlace y empezá con tus primeros proyectos.',
  },
  {
    icon: Workflow,
    title: 'Organizá tu trabajo',
    text: 'Tableros, tareas, iniciativas y dashboards para que nada se pierda.',
  },
];

const FAQ = [
  {
    q: '¿Cuánto cuesta empezar?',
    a: 'Sitto Workspaces es gratis para comenzar. Las funciones de empresa llegan con planes pensados para pymes de Paraguay.',
  },
  {
    q: '¿Necesito el ERP para usar Workspaces?',
    a: 'No. Con tu cuenta Sitto ID ya podés usar Workspaces. El ERP se suma cuando tu empresa lo necesite.',
  },
  {
    q: '¿Cómo invito a mi equipo?',
    a: 'Desde tu workspace compartís un enlace o código de invitación. Quien lo reciba se une en un paso.',
  },
];

export function SittoHomeView() {
  const temaVisual = useSittoOpsStore((s) => s.temaVisual);
  const setTemaVisual = useSittoOpsStore((s) => s.setTemaVisual);
  const erpDisponible = isSittoErpEnabled();
  const esOscuro = temaVisual !== 'CLARO';

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('sitto-high-contrast');
    root.classList.toggle('sitto-dark', esOscuro);
    const color = esOscuro ? '#090A0C' : '#F7F8FA';
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute('content', color);
    });
  }, [esOscuro]);

  return (
    <div className="studio-canvas flex min-h-screen flex-col">
      <header className="sitto-safe-header sticky top-0 z-40 w-full border-b border-[var(--studio-border)] bg-[var(--studio-canvas)]">
        <div className="mx-auto flex h-16 max-w-[1100px] items-center justify-between gap-3 px-4 sm:px-8">
          <SittoLogo />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTemaVisual(esOscuro ? 'CLARO' : 'OSCURO')}
              aria-label={esOscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)]"
            >
              {esOscuro ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Link
              href="/acceso?tab=login"
              className="hidden min-h-[40px] items-center rounded-[10px] px-3 text-sm font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] sm:inline-flex"
            >
              Iniciar sesión
            </Link>
            <Link
              href="/acceso?tab=registro"
              className="inline-flex min-h-[40px] items-center rounded-[10px] bg-[#6E8B14] px-4 text-sm font-semibold text-white hover:bg-[#556D10]"
            >
              Crear cuenta
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto max-w-[1100px] px-4 py-14 sm:px-8 sm:py-20">
          <h1 className="max-w-3xl text-4xl font-semibold tracking-[-0.035em] text-[var(--studio-ink)] sm:text-5xl">
            Organizá tu trabajo y tu empresa en un solo lugar
          </h1>
          <p className="mt-4 max-w-2xl text-base text-[var(--studio-body)] sm:text-lg">
            Sitto reúne gestión de proyectos, equipos y administración para pymes de Paraguay. Empezá gratis con tu
            cuenta Sitto ID.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              href="/acceso?tab=registro"
              className="inline-flex min-h-[48px] items-center gap-2 rounded-[12px] bg-[#6E8B14] px-6 text-sm font-semibold text-white hover:bg-[#556D10]"
            >
              Crear cuenta <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/acceso?tab=login"
              className="inline-flex min-h-[48px] items-center rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-6 text-sm font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
            >
              Iniciar sesión
            </Link>
          </div>
        </section>

        <section className="border-t border-[var(--studio-border)] bg-[var(--studio-surface)]">
          <div className="mx-auto max-w-[1100px] px-4 py-12 sm:px-8">
            <h2 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--studio-ink)]">
              ¿Cómo empezar en 3 pasos?
            </h2>
            <ol className="mt-6 grid gap-4 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className="rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-5">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#6E8B14]/15 text-sm font-semibold tabular-nums text-[var(--studio-ink)]">
                      {i + 1}
                    </span>
                    <s.icon className="h-5 w-5 text-[#6E8B14]" aria-hidden="true" />
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-[var(--studio-ink)]">{s.title}</h3>
                  <p className="mt-1 text-sm text-[var(--studio-body)]">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-[1100px] px-4 py-12 sm:px-8">
          <h2 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--studio-ink)]">
            Soluciones del ecosistema
          </h2>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <Link
              href="/workspaces"
              className="group rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 hover:border-[#6E8B14]"
            >
              <Layers className="h-6 w-6 text-[#6E8B14]" aria-hidden="true" />
              <h3 className="mt-3 text-base font-semibold text-[var(--studio-ink)]">Sitto Workspaces</h3>
              <p className="mt-1 text-sm text-[var(--studio-body)]">
                Proyectos, tareas, equipos e iniciativas. Gratis con tu Sitto ID.
              </p>
              <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[var(--studio-ink)]">
                Abrir Workspaces <ArrowRight className="h-4 w-4" />
              </span>
            </Link>
            <Link
              href="/erp"
              className="group rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 hover:border-[#6E8B14]"
            >
              <BriefcaseBusiness className="h-6 w-6 text-[#6E8B14]" aria-hidden="true" />
              <h3 className="mt-3 text-base font-semibold text-[var(--studio-ink)]">Sitto ERP</h3>
              <p className="mt-1 text-sm text-[var(--studio-body)]">
                Gestión completa para tu empresa: ventas, compras, inventario y finanzas.
              </p>
              <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[var(--studio-ink)]">
                {erpDisponible ? 'Conocer el ERP' : 'Próximamente'} <ArrowRight className="h-4 w-4" />
              </span>
            </Link>
            <Link
              href="/crm"
              className="group rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 hover:border-[#6E8B14]"
            >
              <TrendingUp className="h-6 w-6 text-[#6E8B14]" aria-hidden="true" />
              <h3 className="mt-3 text-base font-semibold text-[var(--studio-ink)]">Sitto CRM</h3>
              <p className="mt-1 text-sm text-[var(--studio-body)]">
                Prospectos sin RUC, embudo comercial y seguimiento de oportunidades integrado al ERP.
              </p>
              <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[var(--studio-ink)]">
                Abrir CRM <ArrowRight className="h-4 w-4" />
              </span>
            </Link>
          </div>

          <div className="mt-6 rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="flex items-center gap-2 text-base font-semibold text-[var(--studio-ink)]">
                <Sparkles className="h-4 w-4 text-[#6E8B14]" aria-hidden="true" />
                Sitto Connect · Espacios y servicios aliados
              </h3>
              <Link
                href="/connect"
                className="inline-flex items-center gap-1 text-sm font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
              >
                Explorar catálogo <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <ul className="mt-3 flex flex-wrap gap-2 text-sm text-[var(--studio-body)]">
              {[
                { label: 'Coworkings', icon: Building2 },
                { label: 'Oficinas Privadas', icon: BriefcaseBusiness },
                { label: 'Cafeterías', icon: Coffee },
                { label: 'Otros', icon: Layers },
              ].map((x) => (
                <li
                  key={x.label}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--studio-border)] px-3 py-1.5"
                >
                  <x.icon className="h-3.5 w-3.5 text-[#6E8B14]" aria-hidden="true" />
                  {x.label}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="border-t border-[var(--studio-border)] bg-[var(--studio-surface)]">
          <div className="mx-auto max-w-[1100px] px-4 py-12 sm:px-8">
            <h2 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--studio-ink)]">Preguntas frecuentes</h2>
            <dl className="mt-6 grid gap-4 md:grid-cols-3">
              {FAQ.map((f) => (
                <div key={f.q} className="rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-5">
                  <dt className="flex items-start gap-2 text-sm font-semibold text-[var(--studio-ink)]">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#6E8B14]" aria-hidden="true" />
                    {f.q}
                  </dt>
                  <dd className="mt-2 text-sm text-[var(--studio-body)]">{f.a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="mx-auto max-w-[1100px] px-4 py-14 text-center sm:px-8">
          <h2 className="text-3xl font-semibold tracking-[-0.03em] text-[var(--studio-ink)]">
            Empezá hoy, es gratis
          </h2>
          <div className="mt-6 flex justify-center">
            <Link
              href="/acceso?tab=registro"
              className="inline-flex min-h-[48px] items-center gap-2 rounded-[12px] bg-[#6E8B14] px-6 text-sm font-semibold text-white hover:bg-[#556D10]"
            >
              Crear cuenta <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--studio-border)] py-6 text-center text-xs text-[var(--studio-muted)]">
        Sitto · Hecho en Paraguay
      </footer>
    </div>
  );
}
