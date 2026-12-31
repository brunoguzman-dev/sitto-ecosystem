'use client';

import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';

export interface MobileBottomSheetOption {
  value: string;
  label: string;
  badge?: string;
  dotColor?: string;
  subtitle?: string;
}

export interface MobileBottomSheetSelectProps {
  value: string;
  options: MobileBottomSheetOption[];
  onChange: (value: string) => void;
  title: string;
  ariaLabel: string;
  triggerClassName?: string;
  leadingIcon?: React.ReactNode;
  disabled?: boolean;
  placeholder?: string;
}

export function MobileBottomSheetSelect({
  value,
  options,
  onChange,
  title,
  ariaLabel,
  triggerClassName,
  leadingIcon,
  disabled = false,
  placeholder = 'Seleccionar...',
}: MobileBottomSheetSelectProps) {
  const [open, setOpen] = useState(false);

  const selectedOption = options.find((opt) => opt.value === value) ?? null;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={
          triggerClassName ??
          'w-full min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-3 text-[13px] font-medium text-[var(--studio-ink)] inline-flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-50'
        }
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {leadingIcon && <span className="shrink-0">{leadingIcon}</span>}
          {selectedOption?.dotColor && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: selectedOption.dotColor }}
            />
          )}
          {selectedOption?.badge && (
            <span className="rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-1.5 py-0.5 font-[family-name:var(--font-sitto-mono)] text-[10.5px] font-semibold text-[#495F08] dark:text-[#CBE766] shrink-0">
              {selectedOption.badge}
            </span>
          )}
          <span className="truncate">
            {selectedOption?.label ?? placeholder}
          </span>
        </span>
        <ChevronDown className="w-4 h-4 shrink-0 text-[var(--studio-muted)]" />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={() => setOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-t-[18px] border-t border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] shadow-2xl space-y-3 max-h-[80dvh] flex flex-col"
          >
            <div
              aria-hidden="true"
              className="w-10 h-1 rounded-full bg-[var(--studio-border-strong)] mx-auto"
            />
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--studio-border)]">
              <h3 className="text-[14px] font-semibold text-[var(--studio-ink)]">
                {title}
              </h3>
              <button
                type="button"
                aria-label={`Cerrar ${title}`}
                onClick={() => setOpen(false)}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-1.5 pr-0.5">
              {options.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full min-h-[44px] rounded-[10px] border px-3 py-2 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#6E8B14] bg-[#B4D927]/12 text-[var(--studio-ink)]'
                        : 'border-transparent hover:bg-[var(--studio-elevated)] text-[var(--studio-body)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {opt.dotColor && (
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: opt.dotColor }}
                        />
                      )}
                      {opt.badge && (
                        <span className="rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-1.5 py-0.5 font-[family-name:var(--font-sitto-mono)] text-[10.5px] font-semibold text-[#495F08] dark:text-[#CBE766] shrink-0">
                          {opt.badge}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-medium text-[var(--studio-ink)]">
                          {opt.label}
                        </p>
                        {opt.subtitle && (
                          <p className="truncate text-[11.5px] font-normal tabular-nums text-[var(--studio-muted)]">
                            {opt.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 shrink-0 text-[#6E8B14]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
