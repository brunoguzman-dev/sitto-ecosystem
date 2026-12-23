'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { SittoBetaFeedbackModal, type BetaFeedbackType } from '@/components/common/SittoBetaFeedbackModal';
import { ConnectAllyOnboardingModal } from '@/components/connect/ConnectAllyOnboardingModal';
import {
  SITTO_OFFICIAL_CHANNELS,
  SITTO_OVERVIEW_FAQ_ITEMS,
  buildOfficialAllyContactLinks,
} from '@/config/sitto-ecosystem';

export function OverviewSupportStrip({ handle }: { handle: string }) {
  const [openFaqId, setOpenFaqId] = useState<string | null>(
    SITTO_OVERVIEW_FAQ_ITEMS[0].id
  );
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [feedbackModal, setFeedbackModal] = useState<{ open: boolean; type: BetaFeedbackType }>({
    open: false,
    type: 'BUG',
  });

  const allyLinks = buildOfficialAllyContactLinks(handle);

  return (
    <>
      <section
        aria-label="Soporte y postulación de aliados"
        className="border-t border-[var(--studio-border)] pt-7 sm:pt-10 grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8"
      >
        {/* Columna 1: ¿Ofrecés servicios o espacios? */}
        <div className="flex flex-col justify-between gap-4 sm:gap-5">
          <div className="space-y-1.5">
            <h2 className="sitto-h2 text-[var(--studio-ink)]">
              ¿Ofrecés servicios o espacios?
            </h2>
            <p className="text-xs text-[var(--studio-body)] leading-relaxed max-w-md">
              Postulate usando tu usuario{' '}
              <span className="font-mono font-semibold text-[var(--studio-ink)]">
                @{handle.replace(/^@+/, '')}
              </span>{' '}
              de Centro ID para que el equipo audite tu propuesta y la publique en Connect.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-4 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 transition-colors cursor-pointer"
            >
              Postularme ahora
            </button>
            <a
              href={allyLinks.mailtoHref}
              className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] px-3.5 py-1.5 text-xs font-semibold text-[var(--studio-ink)] transition-colors"
            >
              Gmail
            </a>
            <a
              href={SITTO_OFFICIAL_CHANNELS.instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] px-3.5 py-1.5 text-xs font-semibold text-[var(--studio-ink)] transition-colors"
            >
              @{SITTO_OFFICIAL_CHANNELS.instagramHandle}
            </a>
            <a
              href={SITTO_OFFICIAL_CHANNELS.linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] px-3.5 py-1.5 text-xs font-semibold text-[var(--studio-ink)] transition-colors"
            >
              LinkedIn
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[var(--studio-muted)]">
            <button
              type="button"
              onClick={() => setFeedbackModal({ open: true, type: 'BUG' })}
              className="hover:text-[var(--studio-ink)] font-medium cursor-pointer"
            >
              Reportar bug
            </button>
            <button
              type="button"
              onClick={() => setFeedbackModal({ open: true, type: 'SUGGESTION' })}
              className="hover:text-[var(--studio-ink)] font-medium cursor-pointer"
            >
              Enviar sugerencias
            </button>
          </div>
        </div>

        {/* Columna 2: Preguntas frecuentes y soporte */}
        <div className="space-y-3">
          <h2 className="sitto-h2 text-[var(--studio-ink)]">
            Preguntas frecuentes y soporte
          </h2>
          <div className="divide-y divide-[var(--studio-border)] border-t border-[var(--studio-border)]">
            {SITTO_OVERVIEW_FAQ_ITEMS.map((item) => {
              const isOpen = openFaqId === item.id;
              return (
                <div key={item.id} className="py-3">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                    className="w-full flex items-center justify-between gap-2 text-left text-xs font-semibold text-[var(--studio-ink)] cursor-pointer"
                  >
                    <span>{item.question}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <p className="text-xs text-[var(--studio-body)] leading-relaxed pt-2 pr-4">
                      {item.answer}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <div className="pt-1">
            <Link
              href="/docs/guides"
              className="inline-flex items-center text-xs font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
            >
              Ver documentación pública: Portal Gate, Sitto ERP (16 módulos) y CRM
            </Link>
          </div>
        </div>
      </section>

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
