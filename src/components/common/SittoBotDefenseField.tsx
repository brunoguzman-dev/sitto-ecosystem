'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';

export type ClientBotScope = 'LOGIN' | 'REGISTER' | 'ALLY_ONBOARDING';

export interface BotChallengeState {
  token: string;
  requireInteractive: boolean;
  prompt?: string;
}

export interface BotRequestPayload {
  botToken: string;
  botHoneypot: string;
  botAnswer: string;
  botSignals: { ix: number; dt: number };
}

export function useSittoBotDefense(scope: ClientBotScope, active = true) {
  const [challenge, setChallenge] = useState<BotChallengeState>({
    token: '',
    requireInteractive: false,
  });
  const [honeypot, setHoneypot] = useState('');
  const [answer, setAnswer] = useState('');

  const tokenRef = useRef('');
  const honeypotRef = useRef('');
  const answerRef = useRef('');
  const interactionsRef = useRef(0);
  const mountedAtRef = useRef(0);
  const appliedRef = useRef(false);
  const inflightRef = useRef<Promise<void> | null>(null);

  honeypotRef.current = honeypot;
  answerRef.current = answer;

  const storeChallenge = useCallback((next: Partial<BotChallengeState>) => {
    if (!next.token) return;
    tokenRef.current = next.token;
    setChallenge({
      token: next.token,
      requireInteractive: Boolean(next.requireInteractive),
      prompt: next.prompt,
    });
    setAnswer('');
    answerRef.current = '';
  }, []);

  const refreshChallenge = useCallback((): Promise<void> => {
    if (inflightRef.current) return inflightRef.current;
    const p = (async () => {
      try {
        const res = await fetch(`/api/v1/security/bot-challenge?scope=${scope}`, {
          cache: 'no-store',
          credentials: 'include',
        });
        if (!res.ok) return;
        const data = (await res.json()) as Partial<BotChallengeState>;
        storeChallenge(data);
      } catch {
        // Silencioso: el servidor rechazará el envío sin token y reintentamos
      } finally {
        inflightRef.current = null;
      }
    })();
    inflightRef.current = p;
    return p;
  }, [scope, storeChallenge]);

  // Señales de comportamiento humano (sin contenido de teclas ni coordenadas)
  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    interactionsRef.current = 0;
    mountedAtRef.current = performance.now();
    const bump = () => {
      interactionsRef.current += 1;
    };
    const events: Array<keyof WindowEventMap> = [
      'pointermove',
      'pointerdown',
      'keydown',
      'touchstart',
      'wheel',
    ];
    events.forEach((ev) => window.addEventListener(ev, bump, { passive: true }));
    void refreshChallenge();
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, bump));
    };
  }, [active, refreshChallenge]);

  /** Garantiza que haya token antes de enviar (espera la carga en curso o la repite). */
  const ensureToken = useCallback(async (): Promise<string> => {
    if (!tokenRef.current) await refreshChallenge();
    return tokenRef.current;
  }, [refreshChallenge]);

  const buildPayload = useCallback((): BotRequestPayload => {
    return {
      botToken: tokenRef.current,
      botHoneypot: honeypotRef.current,
      botAnswer: answerRef.current,
      botSignals: {
        ix: interactionsRef.current,
        dt: Math.max(0, Math.round(performance.now() - mountedAtRef.current)),
      },
    };
  }, []);

  /** El servidor devolvió un reto nuevo (p. ej. riesgo elevado): se muestra y no se pisa. */
  const applyServerChallenge = useCallback(
    (next?: Partial<BotChallengeState> | null) => {
      if (!next?.token) return;
      appliedRef.current = true;
      storeChallenge(next);
    },
    [storeChallenge]
  );

  /** El token es de un solo uso: tras cada intento fallido se pide uno nuevo. */
  const afterSubmit = useCallback(() => {
    if (appliedRef.current) {
      appliedRef.current = false;
      return;
    }
    tokenRef.current = '';
    void refreshChallenge();
  }, [refreshChallenge]);

  return {
    botToken: challenge.token,
    botHoneypot: honeypot,
    setBotHoneypot: setHoneypot,
    botAnswer: answer,
    setBotAnswer: setAnswer,
    requireInteractive: challenge.requireInteractive,
    prompt: challenge.prompt,
    applyServerChallenge,
    refreshChallenge,
    ensureToken,
    buildPayload,
    afterSubmit,
  };
}

export function SittoBotDefenseField({
  honeypot,
  onHoneypotChange,
  requireInteractive,
  prompt,
  answer,
  onAnswerChange,
}: {
  honeypot: string;
  onHoneypotChange: (v: string) => void;
  requireInteractive: boolean;
  prompt?: string;
  answer: string;
  onAnswerChange: (v: string) => void;
}) {
  return (
    <>
      {/* Honeypot: nombre neutro y sin autocompletado para no afectar a usuarios reales */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="sitto-hp-field">Dejá este campo vacío</label>
        <input
          id="sitto-hp-field"
          type="text"
          name="sitto_hp_field"
          tabIndex={-1}
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore="true"
          data-form-type="other"
          value={honeypot}
          onChange={(e) => onHoneypotChange(e.target.value)}
        />
      </div>
      {requireInteractive && (
        <div className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3 space-y-2">
          <p className="text-[11.5px] font-semibold text-[var(--studio-ink)] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927] shrink-0" />
            <span>{prompt || 'Verificación rápida de seguridad'}</span>
          </p>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-label="Respuesta de la verificación de seguridad"
            value={answer}
            onChange={(e) => onAnswerChange(e.target.value)}
            placeholder="Escribí el resultado"
            className="w-full min-h-[38px] rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 text-[13px] text-[var(--studio-ink)] tabular-nums focus:outline-none focus:border-[#6E8B14]"
          />
        </div>
      )}
    </>
  );
}
