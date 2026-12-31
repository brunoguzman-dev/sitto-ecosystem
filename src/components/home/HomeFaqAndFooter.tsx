'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ChevronDown, ShieldCheck } from 'lucide-react';
import { SittoBetaFeedbackModal, type BetaFeedbackType } from '@/components/common/SittoBetaFeedbackModal';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { ConnectAllyOnboardingModal } from '@/components/connect/ConnectAllyOnboardingModal';
import {
  SITTO_OFFICIAL_CHANNELS,
  SITTO_PUBLIC_FAQ_CATEGORIES,
  type SittoFaqCategoryId,
  buildOfficialAllyContactLinks,
} from '@/config/sitto-ecosystem';
import { isSittoErpRouteAccessible } from '@/lib/sitto-public-flags';

export function HomeFaqAndFooter({
  isAuthenticated,
}: {
  isAuthenticated: boolean;
}) {
  const erpAccessible = isSittoErpRouteAccessible();
  const [activeCategoryId, setActiveCategoryId] = useState<SittoFaqCategoryId>(
    SITTO_PUBLIC_FAQ_CATEGORIES[0].id
  );
  const [openFaqIds, setOpenFaqIds] = useState<string[]>([
    SITTO_PUBLIC_FAQ_CATEGORIES[0].items[0].id,
  ]);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [feedbackModal, setFeedbackModal] = useState<{ open: boolean; type: BetaFeedbackType }>({
    open: false,
    type: 'BUG',
  });

  const activeCategory =
    SITTO_PUBLIC_FAQ_CATEGORIES.find((cat) => cat.id === activeCategoryId) ??
    SITTO_PUBLIC_FAQ_CATEGORIES[0];

  const allExpanded = activeCategory.items.every((item) =>
    openFaqIds.includes(item.id)
  );
  const allyLinks = buildOfficialAllyContactLinks();

  const handleSelectCategory = (categoryId: SittoFaqCategoryId) => {
    setActiveCategoryId(categoryId);
    const nextCat = SITTO_PUBLIC_FAQ_CATEGORIES.find((c) => c.id === categoryId);
    if (nextCat && nextCat.items.length > 0) {
      setOpenFaqIds((prev) =>
        prev.includes(nextCat.items[0].id) ? prev : [...prev, nextCat.items[0].id]
      );
    }
  };

  const toggleFaq = (id: string) => {
    setOpenFaqIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleAllFaqs = () => {
    const categoryIds = activeCategory.items.map((item) => item.id);
    if (allExpanded) {
      setOpenFaqIds((prev) => prev.filter((id) => !categoryIds.includes(id)));
    } else {
      setOpenFaqIds((prev) => Array.from(new Set([...prev, ...categoryIds])));
    }
  };

  return (
    <>
      {/* FAQ Split */}
      <section
        id="faq"
        className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-12 sm:py-20 space-y-6 sm:space-y-8"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1.5">
            <h2 className="sitto-h1 text-[var(--studio-ink)]">
              Preguntas frecuentes
            </h2>
            <p className="text-sm text-[var(--studio-body)]">
              Elegí un tema para resolver dudas sobre Workspace, Connect, CRM, Sitto ERP y Centro ID.
            </p>
          </div>

          <button
            type="button"
            onClick={toggleAllFaqs}
            className="sitto-motion-btn self-start sm:self-auto min-h-[38px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[var(--studio-border-strong)] px-3.5 py-1.5 text-xs font-semibold text-[var(--studio-ink)] cursor-pointer shrink-0"
          >
            {allExpanded ? 'Contraer categoría' : 'Expandir categoría'}
          </button>
        </div>

        {/* Selector de categorías temáticas */}
        <div
          role="tablist"
          aria-label="Categorías de preguntas frecuentes"
          className="flex flex-nowrap sm:flex-wrap gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:pb-0"
        >
          {SITTO_PUBLIC_FAQ_CATEGORIES.map((category) => {
            const isSelected = category.id === activeCategory.id;
            return (
              <button
                key={category.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSelectCategory(category.id)}
                className={`sitto-motion-btn min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'border-[#6E8B14] dark:border-[#B4D927] bg-[#6E8B14]/10 dark:bg-[#B4D927]/12 text-[#495F08] dark:text-[#CBE766]'
                    : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:border-[var(--studio-border-strong)]'
                }`}
              >
                {category.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Izquierda: Acordeón FAQ por categoría */}
          <div
            key={activeCategory.id}
            role="tabpanel"
            aria-label={activeCategory.label}
            className="lg:col-span-8 sitto-panel-in divide-y divide-[var(--studio-border)] border-y border-[var(--studio-border)]"
          >
            {activeCategory.items.map((item) => {
              const isOpen = openFaqIds.includes(item.id);
              return (
                <div key={item.id} className="py-4">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggleFaq(item.id)}
                    className="w-full flex items-center justify-between gap-4 text-left cursor-pointer group"
                  >
                    <span className="text-sm font-semibold text-[var(--studio-ink)] group-hover:text-[#495F08] dark:group-hover:text-[#B4D927] transition-colors">
                      {item.question}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[var(--studio-muted)] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <p className="sitto-panel-in text-sm text-[var(--studio-body)] leading-relaxed pt-2.5 pr-4 sm:pr-6">
                      {item.answer}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Derecha: 2 Tarjetas laterales */}
          <div className="lg:col-span-4 space-y-4">
            <div className="sitto-motion-card rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3.5">
              <p className="text-xs font-semibold text-[#495F08] dark:text-[#B4D927]">
                Acceso libre
              </p>
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Explorá el catálogo de Connect
              </h3>
              <p className="text-xs text-[var(--studio-body)] leading-relaxed">
                Filtrá servicios profesionales y espacios privados por ciudad, rubro o tarifa máxima antes de crear tu cuenta.
              </p>
              <Link
                href="/connect"
                className="sitto-motion-btn inline-flex min-h-[40px] w-full items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-canvas)] hover:bg-[var(--studio-elevated)] px-4 py-2 text-xs font-semibold text-[var(--studio-ink)]"
              >
                Abrir catálogo público
              </Link>
            </div>

            <div className="sitto-motion-card rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-3.5">
              <p className="text-xs font-semibold text-[#495F08] dark:text-[#B4D927]">
                Red de Aliados
              </p>
              <h3 className="sitto-h2 text-[var(--studio-ink)]">
                Postulate como aliado auditado
              </h3>
              <p className="text-xs text-[var(--studio-body)] leading-relaxed">
                ¿Ofrecés servicios profesionales o espacios privados? Enviá tu postulación usando tu usuario de Centro ID.
              </p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setOnboardingOpen(true)}
                  className="sitto-motion-btn inline-flex min-h-[40px] w-full items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-4 py-2 text-xs font-semibold text-white dark:text-zinc-950 cursor-pointer"
                >
                  Postularme como aliado
                </button>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                  <a
                    href={allyLinks.mailtoHref}
                    className="text-[var(--studio-body)] hover:text-[var(--studio-ink)] font-medium truncate"
                  >
                    {allyLinks.emailAddress}
                  </a>
                  <div className="flex items-center gap-3">
                    <a
                      href={SITTO_OFFICIAL_CHANNELS.instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--studio-body)] hover:text-[var(--studio-ink)] font-medium"
                    >
                      @{SITTO_OFFICIAL_CHANNELS.instagramHandle}
                    </a>
                    <a
                      href={SITTO_OFFICIAL_CHANNELS.linkedinUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--studio-body)] hover:text-[var(--studio-ink)] font-medium"
                    >
                      LinkedIn
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Banner Final Contrastado Precision Studio */}
      <section className="border-t border-[var(--studio-border)]">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
          <div className="rounded-3xl border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] dark:bg-[var(--studio-rail)] px-5 py-10 sm:px-10 sm:py-14 text-center space-y-5 sm:space-y-6">
            <div className="max-w-xl mx-auto space-y-2.5">
              <h2 className="sitto-h1 text-[var(--studio-ink)]">
                Empezá a operar con Sitto hoy
              </h2>
              <p className="sitto-body text-[var(--studio-body)]">
                Creá tu cuenta en Centro ID en segundos, sumá a tu equipo o explorá aliados verificados en Paraguay.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              {isAuthenticated ? (
                <Link
                  href="/overview"
                  className="sitto-motion-btn inline-flex min-h-[46px] w-full sm:w-auto items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-6 py-2.5 text-sm font-semibold text-white dark:text-zinc-950 transition-colors"
                >
                  Ir a mi Overview
                </Link>
              ) : (
                <Link
                  href="/acceso?tab=registro&returnUrl=%2Foverview"
                  className="sitto-motion-btn inline-flex min-h-[46px] w-full sm:w-auto items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-6 py-2.5 text-sm font-semibold text-white dark:text-zinc-950 transition-colors"
                >
                  Crear cuenta gratis
                </Link>
              )}

              <Link
                href="/connect"
                className="sitto-motion-btn inline-flex min-h-[46px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-canvas)] hover:bg-[var(--studio-elevated)] px-6 py-2.5 text-sm font-semibold text-[var(--studio-ink)] transition-colors"
              >
                <span>Explorar Connect</span>
                <ArrowUpRight className="w-4 h-4 text-[var(--studio-muted)]" aria-hidden="true" />
              </Link>
            </div>

            <p className="text-xs text-[var(--studio-muted)] inline-flex items-center justify-center gap-1.5">
              <ShieldCheck
                className="w-3.5 h-3.5 shrink-0 text-[#6E8B14] dark:text-[#B4D927]"
                aria-hidden="true"
              />
              <span>Cuenta Centro ID gratuita · Datos privados por defecto · Hecho en Paraguay</span>
            </p>
          </div>
        </div>
      </section>

      {/* Footer 4 Columnas (2 columnas compactas en móvil) */}
      <footer className="border-t border-[var(--studio-border)] bg-[var(--studio-rail)] mt-auto">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-10 sm:py-12 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-8 text-xs">
          <div className="col-span-2 lg:col-span-1 space-y-3">
            <SittoLogo />
            <p className="text-[var(--studio-muted)] leading-relaxed max-w-xs">
              Soluciones para MiPymes y equipos en Paraguay conectadas en una única plataforma.
            </p>
          </div>

          <div className="space-y-2.5">
            <p className="font-semibold text-[var(--studio-ink)]">Soluciones</p>
            <ul className="space-y-2 text-[var(--studio-body)]">
              <li>
                <Link href="/workspaces" className="hover:text-[var(--studio-ink)]">
                  Workspace
                </Link>
              </li>
              <li>
                <Link href="/connect" className="hover:text-[var(--studio-ink)]">
                  Connect
                </Link>
              </li>
              <li>
                <Link href="/crm" className="hover:text-[var(--studio-ink)]">
                  CRM
                </Link>
              </li>
              <li>
                <Link href="/id" className="hover:text-[var(--studio-ink)]">
                  Centro ID
                </Link>
              </li>
              <li>
                {erpAccessible ? (
                  <Link href="/erp" className="hover:text-[var(--studio-ink)]">
                    Sitto ERP
                  </Link>
                ) : (
                  <a href="#erp" className="hover:text-[var(--studio-ink)]">
                    Sitto ERP
                  </a>
                )}
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <p className="font-semibold text-[var(--studio-ink)]">Red y Soporte</p>
            <ul className="space-y-2 text-[var(--studio-body)]">
              <li>
                <Link href="/connect" className="hover:text-[var(--studio-ink)]">
                  Catálogo público
                </Link>
              </li>
              <li>
                <Link
                  href="/connect/actividad"
                  className="hover:text-[var(--studio-ink)]"
                >
                  Mi Actividad
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setOnboardingOpen(true)}
                  className="hover:text-[var(--studio-ink)] cursor-pointer text-left"
                >
                  Sumarme como aliado
                </button>
              </li>
              <li>
                <a
                  href={`mailto:${allyLinks.emailAddress}`}
                  title={allyLinks.emailAddress}
                  aria-label={`Enviar correo a ${allyLinks.emailAddress}`}
                  className="hover:text-[var(--studio-ink)]"
                >
                  Gmail
                </a>
              </li>
              <li>
                <a
                  href={SITTO_OFFICIAL_CHANNELS.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[var(--studio-ink)]"
                >
                  Instagram (@{SITTO_OFFICIAL_CHANNELS.instagramHandle})
                </a>
              </li>
              <li>
                <a
                  href={SITTO_OFFICIAL_CHANNELS.linkedinUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[var(--studio-ink)]"
                >
                  LinkedIn ({SITTO_OFFICIAL_CHANNELS.linkedinLabel})
                </a>
              </li>
            </ul>
          </div>

          <div className="col-span-2 lg:col-span-1 space-y-2.5">
            <p className="font-semibold text-[var(--studio-ink)]">Cuenta</p>
            <ul className="grid grid-cols-2 lg:grid-cols-1 gap-2 text-[var(--studio-body)]">
              {isAuthenticated ? (
                <li>
                  <Link href="/overview" className="hover:text-[var(--studio-ink)]">
                    Ir a mi Overview
                  </Link>
                </li>
              ) : (
                <>
                  <li>
                    <Link
                      href="/acceso?tab=login&returnUrl=%2Foverview"
                      className="hover:text-[var(--studio-ink)]"
                    >
                      Iniciar sesión
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/acceso?tab=registro&returnUrl=%2Foverview"
                      className="hover:text-[var(--studio-ink)]"
                    >
                      Crear cuenta
                    </Link>
                  </li>
                </>
              )}
              <li>
                <a href="#faq" className="hover:text-[var(--studio-ink)]">
                  Preguntas frecuentes
                </a>
              </li>
              <li>
                <Link href="/docs/guides" className="hover:text-[var(--studio-ink)]">
                  Documentación y guías
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setFeedbackModal({ open: true, type: 'BUG' })}
                  className="hover:text-[var(--studio-ink)] cursor-pointer text-left"
                >
                  Reportar bug
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setFeedbackModal({ open: true, type: 'SUGGESTION' })}
                  className="hover:text-[var(--studio-ink)] cursor-pointer text-left"
                >
                  Enviar sugerencias
                </button>
              </li>
            </ul>
          </div>
        </div>
      </footer>

      <ConnectAllyOnboardingModal
        open={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
      />
      <SittoBetaFeedbackModal
        open={feedbackModal.open}
        initialType={feedbackModal.type}
        onClose={() => setFeedbackModal((p) => ({ ...p, open: false }))}
      />
    </>
  );
}
