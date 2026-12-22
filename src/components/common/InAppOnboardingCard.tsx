'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, BookOpen, CheckCircle2, Circle, X } from 'lucide-react';
import type { OnboardingStepItem } from '@/erp/navigation/erp-experience-mode';

export interface InAppOnboardingCardProps {
  scope: 'erp' | 'crm';
  title: string;
  subtitle: string;
  steps: readonly OnboardingStepItem[];
  guideHref: string;
  guideLabel?: string;
  forceOpen?: boolean;
  onDismiss?: () => void;
}

function getStorageKey(scope: string) {
  return `sitto:onboarding:${scope}`;
}

interface StoredOnboardingState {
  completed: string[];
  dismissed: boolean;
}

export function InAppOnboardingCard({
  scope,
  title,
  subtitle,
  steps,
  guideHref,
  guideLabel = 'Ver guía completa',
  forceOpen = false,
  onDismiss,
}: InAppOnboardingCardProps) {
  const [completed, setCompleted] = useState<string[]>([]);
  const [dismissed, setDismissed] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(getStorageKey(scope));
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredOnboardingState>;
        if (Array.isArray(parsed.completed)) {
          setCompleted(parsed.completed.filter((id) => typeof id === 'string'));
        }
        if (typeof parsed.dismissed === 'boolean') {
          setDismissed(parsed.dismissed);
        }
      }
    } catch {
      // Ignorar errores de acceso a storage en navegación privada
    } finally {
      setHydrated(true);
    }
  }, [scope]);

  const persist = (nextCompleted: string[], nextDismissed: boolean) => {
    setCompleted(nextCompleted);
    setDismissed(nextDismissed);
    try {
      window.localStorage.setItem(
        getStorageKey(scope),
        JSON.stringify({ completed: nextCompleted, dismissed: nextDismissed })
      );
    } catch {
      // Sin persistencia disponible
    }
  };

  if (!hydrated) return null;
  if (dismissed && !forceOpen) return null;

  const doneCount = steps.filter((step) => completed.includes(step.id)).length;
  const pct = steps.length > 0 ? Math.round((doneCount / steps.length) * 100) : 0;

  const toggleStep = (id: string) => {
    const next = completed.includes(id)
      ? completed.filter((item) => item !== id)
      : [...completed, id];
    persist(next, dismissed && !forceOpen);
  };

  const handleDismiss = () => {
    persist(completed, true);
    onDismiss?.();
  };

  return (
    <section
      aria-label={title}
      className="rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 sm:p-5 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-[16px] font-semibold text-[var(--studio-ink)] leading-snug">
            {title}
          </h2>
          <p className="text-[13px] text-[var(--studio-muted)] leading-relaxed">
            {subtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Ocultar guía de inicio"
          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-[8px] border border-[var(--studio-border)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors shrink-0"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[12px] text-[var(--studio-muted)] tabular-nums">
          <span>
            {doneCount} de {steps.length} pasos completados
          </span>
          <span className="font-semibold text-[var(--studio-ink)]">{pct}%</span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-[var(--studio-elevated)] overflow-hidden">
          <div
            className="h-full bg-[#6E8B14] transition-all duration-200"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {steps.map((step) => {
          const isDone = completed.includes(step.id);
          return (
            <div
              key={step.id}
              className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)]/40 p-3 flex items-start gap-2.5"
            >
              <button
                type="button"
                onClick={() => toggleStep(step.id)}
                aria-label={
                  isDone ? `Desmarcar paso: ${step.title}` : `Marcar como listo: ${step.title}`
                }
                aria-pressed={isDone}
                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-[6px] shrink-0 text-[#6E8B14] hover:bg-[var(--studio-elevated)] transition-colors"
              >
                {isDone ? (
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Circle className="w-4 h-4 text-[var(--studio-muted)]" aria-hidden="true" />
                )}
              </button>
              <div className="min-w-0 flex-1 space-y-1">
                <p
                  className={`text-[13px] font-semibold leading-snug ${
                    isDone ? 'line-through text-[var(--studio-muted)]' : 'text-[var(--studio-ink)]'
                  }`}
                >
                  {step.title}
                </p>
                <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
                  {step.description}
                </p>
                <Link
                  href={step.href}
                  className="inline-flex items-center gap-1 pt-0.5 text-[12px] font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
                >
                  <span>{step.ctaLabel}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--studio-border)]">
        <Link
          href={guideHref}
          className="min-h-[36px] inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
        >
          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{guideLabel}</span>
        </Link>
        <button
          type="button"
          onClick={handleDismiss}
          className="min-h-[36px] px-3 rounded-[8px] border border-[var(--studio-border)] text-[12px] font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
        >
          Ocultar por ahora
        </button>
      </div>
    </section>
  );
}
