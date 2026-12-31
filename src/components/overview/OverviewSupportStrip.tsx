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
  const [faqVisible, setFaqVisible] = useState(false);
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
        className="border-t border-[var(--studio-border)] pt-6 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              className="inline-flex min-h-[38px] items-center justify-center rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-3.5 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 transition-colors cursor-pointer"
            >
              Postularme como aliado
            </button>
            <button
              type="button"
              onClick={() => setFaqVisible((prev) => !prev)}
              aria-expanded={faqVisible}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] px-3.5 py-1.5 text-xs font-semibold text-[var(--studio-ink)] transition-colors cursor-pointer"
            >
              <span>Preguntas frecuentes</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--studio-muted)] transition-transform ${
                  faqVisible ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--studio-body)]">
            <Link href="/docs/guides" className="hover:text-[var(--studio-ink)] font-medium">
              Guías
            </Link>
            <a href={allyLinks.mailtoHref} className="hover:text-[var(--studio-ink)]">
              Gmail
            </a>
            <a
              href={SITTO_OFFICIAL_CHANNELS.instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--studio-ink)]"
            >
              @{SITTO_OFFICIAL_CHANNELS.instagramHandle}
            </a>
            <a
              href={SITTO_OFFICIAL_CHANNELS.linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--studio-ink)]"
            >
              LinkedIn
            </a>
            <button
              type="button"
              onClick={() => setFeedbackModal({ open: true, type: 'BUG' })}
              className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
            >
              Reportar bug
            </button>
            <button
              type="button"
              onClick={() => setFeedbackModal({ open: true, type: 'SUGGESTION' })}
              className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
            >
              Sugerencias
            </button>
          </div>
        </div>

        {faqVisible && (
          <div className="sitto-panel-in rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] px-4 divide-y divide-[var(--studio-border)]">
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
        )}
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
