'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Pipette } from 'lucide-react';

export const SITTO_EXTENDED_COLOR_PALETTE = [
  '#6E8B14',
  '#143D2E',
  '#243016',
  '#16A34A',
  '#0D9488',
  '#0EA5E9',
  '#2563EB',
  '#4F46E5',
  '#7C3AED',
  '#A855F7',
  '#DB2777',
  '#E11D48',
  '#DC2626',
  '#EA580C',
  '#D97706',
  '#CA8A04',
  '#475569',
  '#111827',
] as const;

const CUSTOM_COLORS_KEY = 'sitto_custom_colors_v1';
const HEX_6_RE = /^#[0-9A-Fa-f]{6}$/;

function normalizeHex(raw: string): string | null {
  const trimmed = raw.trim();
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (HEX_6_RE.test(withHash)) return withHash.toUpperCase();
  if (/^#[0-9A-Fa-f]{3}$/.test(withHash)) {
    const r = withHash[1];
    const g = withHash[2];
    const b = withHash[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

function readStoredCustomColors(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_COLORS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeHex(String(item)))
      .filter((c): c is string => Boolean(c))
      .slice(0, 6);
  } catch {
    return [];
  }
}

export interface SittoColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
  ariaLabel?: string;
  disabled?: boolean;
  compact?: boolean;
}

export function SittoColorPicker({
  value,
  onChange,
  ariaLabel = 'Seleccionar color',
  disabled = false,
  compact = false,
}: SittoColorPickerProps) {
  const safeColor = normalizeHex(value) ?? '#6E8B14';
  const [open, setOpen] = useState(false);
  const [customHex, setCustomHex] = useState(safeColor);
  const [customColors, setCustomColors] = useState<string[]>([]);
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setCustomHex(safeColor);
  }, [safeColor]);

  useEffect(() => {
    if (open) {
      setCustomColors(readStoredCustomColors());
    }
  }, [open]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popWidth = 264;
    const popHeight = 270;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < popHeight && rect.top > popHeight;
    const rawLeft = Math.min(rect.left, window.innerWidth - popWidth - 12);
    const left = Math.max(12, rawLeft);
    const top = openUp ? Math.max(12, rect.top - 8) : rect.bottom + 8;
    setCoords({ top, left, openUp });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onReposition = () => updatePosition();

    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [open, updatePosition]);

  const selectPreset = (hex: string) => {
    onChange(hex);
    setCustomHex(hex);
    setOpen(false);
  };

  const applyCustomColor = (rawHex: string, closePopover = true) => {
    const normalized = normalizeHex(rawHex);
    if (!normalized) return;
    onChange(normalized);
    setCustomHex(normalized);
    if (
      !SITTO_EXTENDED_COLOR_PALETTE.includes(
        normalized as (typeof SITTO_EXTENDED_COLOR_PALETTE)[number]
      )
    ) {
      const next = [normalized, ...customColors.filter((c) => c !== normalized)].slice(0, 6);
      setCustomColors(next);
      try {
        window.localStorage.setItem(CUSTOM_COLORS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    }
    if (closePopover) setOpen(false);
  };

  return (
    <div className="inline-block">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        className="min-h-[38px] px-2.5 py-1.5 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] hover:border-[#6E8B14] inline-flex items-center gap-2 text-[12px] text-[var(--studio-ink)] cursor-pointer disabled:opacity-55 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
      >
        <span
          className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20 shrink-0"
          style={{ backgroundColor: safeColor }}
        />
        {!compact && (
          <span className="font-mono text-[11.5px] font-medium text-[var(--studio-body)] tabular-nums">
            {safeColor}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--studio-muted)] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              transform: coords.openUp ? 'translateY(-100%)' : undefined,
            }}
            className="z-[140] w-[264px] rounded-[14px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5 shadow-2xl space-y-3 animate-fade-up"
          >
            <div>
              <p className="text-[11px] font-semibold text-[var(--studio-muted)] mb-2">
                Paleta predeterminada
              </p>
              <div className="grid grid-cols-6 gap-2">
                {SITTO_EXTENDED_COLOR_PALETTE.map((hex) => {
                  const active = safeColor === hex;
                  return (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Color ${hex}`}
                      onClick={() => selectPreset(hex)}
                      className={`w-7 h-7 rounded-full border-2 flex items-center justify-center cursor-pointer transition-transform hover:scale-105 ${
                        active
                          ? 'border-[var(--studio-ink)] scale-110'
                          : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                    >
                      {active && (
                        <Check className="w-3.5 h-3.5 text-white drop-shadow" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {customColors.length > 0 && (
              <div className="pt-2 border-t border-[var(--studio-border)]">
                <p className="text-[11px] font-semibold text-[var(--studio-muted)] mb-1.5">
                  Tus colores recientes
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {customColors.map((hex) => {
                    const active = safeColor === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Color personalizado ${hex}`}
                        onClick={() => selectPreset(hex)}
                        className={`w-6 h-6 rounded-full border-2 flex items-center justify-center cursor-pointer transition-transform ${
                          active
                            ? 'border-[var(--studio-ink)] scale-110'
                            : 'border-transparent'
                        }`}
                        style={{ backgroundColor: hex }}
                      >
                        {active && (
                          <Check className="w-3 h-3 text-white drop-shadow" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-[var(--studio-border)] space-y-2">
              <p className="text-[11px] font-semibold text-[var(--studio-muted)] flex items-center gap-1.5">
                <Pipette className="w-3 h-3 text-[#6E8B14]" aria-hidden="true" />
                <span>Color personalizado</span>
              </p>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  aria-label="Selector visual de color personalizado"
                  value={normalizeHex(customHex) ?? safeColor}
                  onChange={(e) => applyCustomColor(e.target.value, false)}
                  className="w-9 h-9 rounded-[8px] border border-[var(--studio-border)] bg-transparent p-0.5 cursor-pointer shrink-0"
                />
                <input
                  type="text"
                  maxLength={7}
                  value={customHex}
                  onChange={(e) => setCustomHex(e.target.value.toUpperCase())}
                  placeholder="#6E8B14"
                  aria-label="Código hexadecimal de color"
                  className="flex-1 min-w-0 h-9 rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-2 text-[12px] font-mono text-[var(--studio-ink)]"
                />
                <button
                  type="button"
                  disabled={!normalizeHex(customHex)}
                  onClick={() => applyCustomColor(customHex, true)}
                  className="h-9 px-2.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#556D10] disabled:opacity-45 text-white text-[11.5px] font-semibold cursor-pointer shrink-0"
                >
                  Aplicar
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
