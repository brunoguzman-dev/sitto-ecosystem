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

  return (
    <>
      {/* FAQ Minimalista en 1 Columna */}
      <section
        id="faq"
        className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-12 sm:py-20"
      >
        <div className="max-w-3xl mx-auto space-y-6">
          <h2 className="sitto-h1 text-[var(--studio-ink)]">
            Preguntas frecuentes
          </h2>

          {/* Barra horizontal de 5 categorías */}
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

          <div
            key={activeCategory.id}
            role="tabpanel"
            aria-label={activeCategory.label}
            className="sitto-panel-in divide-y divide-[var(--studio-border)] border-y border-[var(--studio-border)]"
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
        </div>
      </section>

      {/* CTA Final Contrastado (Negro + Verde Deep Cypress / Lime) */}
      <section className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 pb-12 sm:pb-20">
        <div className="rounded-3xl bg-[#0E1210] dark:bg-[#14161A] border border-[#243016] dark:border-[var(--studio-border-strong)] text-white px-6 py-12 sm:px-12 sm:py-16 text-center space-y-5">
          <div className="max-w-lg mx-auto space-y-2">
            <h2 className="text-2xl sm:text-[2.1rem] font-bold tracking-[-0.03em] leading-[1.1] text-white">
              Empezá gratis con Sitto hoy
            </h2>
            <p className="text-sm sm:text-[15px] text-zinc-300">
              Creá tu cuenta en segundos. Sin tarjeta, sin spam.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
            {isAuthenticated ? (
              <Link
                href="/overview"
                className="sitto-motion-btn inline-flex min-h-[46px] w-full sm:w-auto items-center justify-center rounded-xl bg-[#B4D927] hover:bg-[#a3c71f] px-6 py-2.5 text-sm font-semibold text-[#0E1210] transition-colors"
              >
                Ir a mi Overview
              </Link>
            ) : (
              <Link
                href="/acceso?tab=registro&returnUrl=%2Foverview"
                className="sitto-motion-btn inline-flex min-h-[46px] w-full sm:w-auto items-center justify-center rounded-xl bg-[#B4D927] hover:bg-[#a3c71f] px-6 py-2.5 text-sm font-semibold text-[#0E1210] transition-colors"
              >
                Crear cuenta gratis
              </Link>
            )}

            <Link
              href="/connect"
              className="sitto-motion-btn inline-flex min-h-[46px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/5 hover:bg-white/10 px-6 py-2.5 text-sm font-semibold text-white transition-colors"
            >
              <span>Explorar Connect</span>
              <ArrowUpRight className="w-4 h-4 text-zinc-300" aria-hidden="true" />
            </Link>
          </div>

          <p className="text-xs text-zinc-400 inline-flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[#B4D927]" aria-hidden="true" />
            <span>Datos privados por defecto · Hecho en Paraguay</span>
          </p>
        </div>
      </section>

      {/* Footer Compacto */}
      <footer className="border-t border-[var(--studio-border)] bg-[var(--studio-rail)] mt-auto">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-10 sm:py-12 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-8 text-xs">
          <div className="col-span-2 lg:col-span-1 space-y-2.5">
            <SittoLogo />
            <p className="text-[var(--studio-muted)] leading-relaxed max-w-xs">
              Ecosistema operativo para MiPymes en Paraguay.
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
                <Link href="/connect/actividad" className="hover:text-[var(--studio-ink)]">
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
                <Link href="/docs/guides" className="hover:text-[var(--studio-ink)]">
                  Documentación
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
