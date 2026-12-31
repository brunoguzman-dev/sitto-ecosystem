'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  Filter,
  Maximize2,
  PanelRight,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';

export interface PlaneViewModeOption<T extends string = string> {
  id: T;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string | number;
}

export interface PlaneDisplaySelectOption {
  value: string;
  label: string;
}

export interface PlaneDisplayToggleOption {
  id: string;
  label: string;
  checked: boolean;
  onToggle: () => void;
}

export interface PlaneDisplayConfig {
  groupBy?: {
    label?: string;
    value: string;
    options: PlaneDisplaySelectOption[];
    onChange: (value: string) => void;
  };
  subGroupBy?: {
    label?: string;
    value: string;
    options: PlaneDisplaySelectOption[];
    onChange: (value: string) => void;
  };
  sortBy?: {
    label?: string;
    value: string;
    options: PlaneDisplaySelectOption[];
    onChange: (value: string) => void;
  };
  toggles?: PlaneDisplayToggleOption[];
}

export interface PlaneToolbarHeaderProps<T extends string = string> {
  title: string;
  subtitle?: string;
  icon?: React.ComponentType<{ className?: string }>;
  count?: number;
  countLabel?: string;
  leadingSlot?: React.ReactNode;
  viewModes?: PlaneViewModeOption<T>[];
  activeViewMode?: T;
  onViewModeChange?: (mode: T) => void;
  filterCount?: number;
  filterOpen?: boolean;
  onToggleFilter?: () => void;
  filterLabel?: string;
  displayConfig?: PlaneDisplayConfig;
  extraActions?: React.ReactNode;
  primaryAction?: {
    label: string;
    shortLabel?: string;
    icon?: React.ComponentType<{ className?: string }>;
    onClick: () => void;
    disabled?: boolean;
    ariaLabel?: string;
  };
  headingLevel?: 'h1' | 'h2';
}

export function PlaneToolbarHeader<T extends string = string>({
  title,
  subtitle,
  icon: Icon,
  count,
  countLabel,
  leadingSlot,
  viewModes,
  activeViewMode,
  onViewModeChange,
  filterCount = 0,
  filterOpen = false,
  onToggleFilter,
  filterLabel = 'Filtros',
  displayConfig,
  extraActions,
  primaryAction,
  headingLevel = 'h2',
}: PlaneToolbarHeaderProps<T>) {
  const [displayOpen, setDisplayOpen] = useState(false);
  const displayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!displayOpen) return;
    const handlePointer = (event: MouseEvent) => {
      if (displayRef.current && !displayRef.current.contains(event.target as Node)) {
        setDisplayOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDisplayOpen(false);
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [displayOpen]);

  const HeadingTag = headingLevel;
  const PrimaryIcon = primaryAction?.icon ?? Plus;

  return (
    <div className="flex flex-col gap-2.5 pb-3 border-b border-[var(--studio-border)]">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {leadingSlot}
          {Icon && (
            <div
              className="w-7 h-7 rounded-[7px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] flex items-center justify-center text-[var(--studio-ink)] shrink-0"
              aria-hidden="true"
            >
              <Icon className="w-3.5 h-3.5" />
            </div>
          )}
          <div className="min-w-0 flex items-baseline gap-2 flex-wrap">
            <HeadingTag
              className={`${
                headingLevel === 'h1' ? 'sitto-h1' : 'sitto-h2'
              } text-[var(--studio-ink)] truncate`}
            >
              {title}
            </HeadingTag>
            {typeof count === 'number' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[11px] font-semibold tabular-nums text-[var(--studio-muted)]">
                {count}
                {countLabel ? ` ${countLabel}` : ''}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
          {viewModes && viewModes.length > 0 && onViewModeChange && (
            <div
              role="tablist"
              aria-label="Selector de visualización"
              className="inline-flex items-center p-0.5 rounded-[8px] bg-[var(--studio-elevated)] border border-[var(--studio-border)]"
            >
              {viewModes.map((mode) => {
                const ModeIcon = mode.icon;
                const active = activeViewMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onViewModeChange(mode.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] text-[12px] font-medium transition-colors cursor-pointer min-h-[30px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] ${
                      active
                        ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs border border-[var(--studio-border)] font-semibold'
                        : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)] border border-transparent'
                    }`}
                  >
                    <ModeIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">{mode.label}</span>
                    {mode.badge !== undefined && (
                      <span className="tabular-nums text-[10px] px-1 rounded bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
                        {mode.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {onToggleFilter && (
            <button
              type="button"
              onClick={onToggleFilter}
              aria-expanded={filterOpen}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border text-[12px] font-medium transition-colors cursor-pointer min-h-[34px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] ${
                filterOpen || filterCount > 0
                  ? 'bg-[#6E8B14]/12 border-[#6E8B14]/40 text-[#4E640C] dark:text-[#B4D927] font-semibold'
                  : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>{filterLabel}</span>
              {filterCount > 0 && (
                <span className="px-1.5 py-0.25 rounded-full bg-[#6E8B14] text-white text-[10px] font-bold tabular-nums">
                  {filterCount}
                </span>
              )}
            </button>
          )}

          {displayConfig && (
            <div className="relative" ref={displayRef}>
              <button
                type="button"
                onClick={() => setDisplayOpen((prev) => !prev)}
                aria-expanded={displayOpen}
                aria-haspopup="dialog"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border text-[12px] font-medium transition-colors cursor-pointer min-h-[34px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] ${
                  displayOpen
                    ? 'bg-[var(--studio-elevated)] border-[var(--studio-ink)]/30 text-[var(--studio-ink)]'
                    : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Visualización</span>
                <ChevronDown className="w-3 h-3 opacity-60" />
              </button>

              {displayOpen && (
                <div
                  role="dialog"
                  aria-label="Opciones de visualización"
                  className="fixed inset-x-3 top-24 max-h-[75vh] overflow-y-auto sm:top-auto sm:inset-x-auto sm:max-h-none sm:overflow-visible sm:absolute sm:right-0 sm:mt-1.5 w-auto sm:w-[272px] rounded-[10px] bg-[var(--studio-surface)] border border-[var(--studio-border)] shadow-xl p-3 z-50 space-y-3"
                >
                  {displayConfig.groupBy && (
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-[var(--studio-muted)]">
                        {displayConfig.groupBy.label ?? 'Agrupar por'}
                      </label>
                      <select
                        value={displayConfig.groupBy.value}
                        onChange={(e) => displayConfig.groupBy?.onChange(e.target.value)}
                        aria-label={displayConfig.groupBy.label ?? 'Agrupar por'}
                        className="w-full h-8 px-2 rounded-[7px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[12px] text-[var(--studio-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
                      >
                        {displayConfig.groupBy.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {displayConfig.subGroupBy && (
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-[var(--studio-muted)]">
                        {displayConfig.subGroupBy.label ?? 'Sub-agrupar por'}
                      </label>
                      <select
                        value={displayConfig.subGroupBy.value}
                        onChange={(e) => displayConfig.subGroupBy?.onChange(e.target.value)}
                        aria-label={displayConfig.subGroupBy.label ?? 'Sub-agrupar por'}
                        className="w-full h-8 px-2 rounded-[7px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[12px] text-[var(--studio-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
                      >
                        {displayConfig.subGroupBy.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {displayConfig.sortBy && (
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-[var(--studio-muted)]">
                        {displayConfig.sortBy.label ?? 'Ordenar por'}
                      </label>
                      <select
                        value={displayConfig.sortBy.value}
                        onChange={(e) => displayConfig.sortBy?.onChange(e.target.value)}
                        aria-label={displayConfig.sortBy.label ?? 'Ordenar por'}
                        className="w-full h-8 px-2 rounded-[7px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[12px] text-[var(--studio-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
                      >
                        {displayConfig.sortBy.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {displayConfig.toggles && displayConfig.toggles.length > 0 && (
                    <div className="pt-2 border-t border-[var(--studio-border)] space-y-1.5">
                      <p className="text-[11px] font-semibold text-[var(--studio-muted)]">
                        Propiedades visibles
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {displayConfig.toggles.map((toggle) => (
                          <button
                            key={toggle.id}
                            type="button"
                            onClick={toggle.onToggle}
                            aria-pressed={toggle.checked}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-[6px] border text-[11px] font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] ${
                              toggle.checked
                                ? 'bg-[#6E8B14]/12 border-[#6E8B14]/40 text-[#4E640C] dark:text-[#B4D927] font-semibold'
                                : 'bg-[var(--studio-elevated)] border-[var(--studio-border)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                            }`}
                          >
                            {toggle.checked && <Check className="w-2.5 h-2.5" />}
                            <span>{toggle.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {extraActions}

          {primaryAction && (
            <button
              type="button"
              onClick={primaryAction.onClick}
              disabled={primaryAction.disabled}
              aria-label={primaryAction.ariaLabel ?? primaryAction.label}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-50 disabled:cursor-not-allowed text-white text-[12px] font-semibold cursor-pointer min-h-[34px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B4D927]"
            >
              <PrimaryIcon className="w-3.5 h-3.5 shrink-0" />
              <span className={primaryAction.shortLabel ? 'hidden sm:inline' : ''}>
                {primaryAction.label}
              </span>
              {primaryAction.shortLabel && (
                <span className="sm:hidden">{primaryAction.shortLabel}</span>
              )}
            </button>
          )}
        </div>
      </div>

      {subtitle && (
        <p className="text-[12px] text-[var(--studio-muted)] leading-snug">
          {subtitle}
        </p>
      )}
    </div>
  );
}

export interface PlanePopoverOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
  dotColor?: string;
  icon?: React.ComponentType<{ className?: string }>;
}

export interface PlanePopoverMenuProps<T extends string = string> {
  trigger: React.ReactNode;
  options: PlanePopoverOption<T>[];
  value?: T | T[];
  onSelect: (value: T) => void;
  searchable?: boolean;
  searchPlaceholder?: string;
  align?: 'left' | 'right';
  widthClass?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

export function PlanePopoverMenu<T extends string = string>({
  trigger,
  options,
  value,
  onSelect,
  searchable = false,
  searchPlaceholder = 'Buscar...',
  align = 'left',
  widthClass = 'w-52',
  disabled = false,
  ariaLabel,
}: PlanePopoverMenuProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [floatingPos, setFloatingPos] = useState<{
    top: number;
    left: number;
    maxWidth: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const portalMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      if (!containerRef.current || typeof window === 'undefined') return;
      const rect = containerRef.current.getBoundingClientRect();
      const menuEl = portalMenuRef.current;
      const estW = menuEl?.offsetWidth || (widthClass.includes('36') ? 144 : 216);
      const estH = menuEl?.offsetHeight || Math.min(280, options.length * 34 + (searchable ? 46 : 16));

      const flipUp =
        rect.bottom + estH + 14 > window.innerHeight && rect.top > estH + 14;
      const rawTop = flipUp ? rect.top - estH - 6 : rect.bottom + 6;
      const top = Math.max(10, Math.min(rawTop, window.innerHeight - estH - 10));

      const rawLeft = align === 'right' ? rect.right - estW : rect.left;
      const left = Math.max(12, Math.min(rawLeft, window.innerWidth - estW - 12));

      setFloatingPos({
        top,
        left,
        maxWidth: Math.max(140, window.innerWidth - 24),
      });
    };

    updatePosition();
    const rafId = window.requestAnimationFrame(updatePosition);

    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const insideTrigger =
        containerRef.current && containerRef.current.contains(target);
      const insidePortal =
        portalMenuRef.current && portalMenuRef.current.contains(target);
      if (!insideTrigger && !insidePortal) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, align, options.length, searchable, widthClass]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.hint && opt.hint.toLowerCase().includes(q))
    );
  }, [options, query]);

  const isSelected = (optValue: T) =>
    Array.isArray(value) ? value.includes(optValue) : value === optValue;

  return (
    <div
      className="relative inline-block"
      ref={containerRef}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        aria-disabled={disabled}
        onClick={() => {
          if (!disabled) {
            setOpen((prev) => !prev);
            setQuery('');
          }
        }}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            setOpen((prev) => !prev);
            setQuery('');
          }
        }}
        className={disabled ? 'opacity-60 pointer-events-none' : 'cursor-pointer'}
      >
        {trigger}
      </div>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={portalMenuRef}
            role="listbox"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            style={
              floatingPos
                ? {
                    position: 'fixed',
                    top: `${floatingPos.top}px`,
                    left: `${floatingPos.left}px`,
                    maxWidth: `${floatingPos.maxWidth}px`,
                  }
                : { position: 'fixed', visibility: 'hidden', top: 0, left: 0 }
            }
            className={`${widthClass} rounded-[10px] bg-[var(--studio-surface)] border border-[var(--studio-border)] shadow-2xl z-[90] overflow-hidden`}
          >
            {searchable && (
              <div className="p-1.5 border-b border-[var(--studio-border)] flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-[var(--studio-muted)] ml-1 shrink-0" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  autoFocus
                  className="w-full bg-transparent text-[12px] text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] rounded-[4px] py-1 px-1"
                />
              </div>
            )}

            <div className="max-h-56 overflow-y-auto py-1">
              {filtered.length === 0 ? (
                <p className="px-3 py-2 text-[11px] text-[var(--studio-muted)]">
                  Sin resultados
                </p>
              ) : (
                filtered.map((opt) => {
                  const OptIcon = opt.icon;
                  const active = isSelected(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onSelect(opt.value);
                        if (!Array.isArray(value)) {
                          setOpen(false);
                        }
                      }}
                      className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 text-[12px] cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#6E8B14]/12 text-[var(--studio-ink)] font-semibold'
                          : 'text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] hover:text-[var(--studio-ink)]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {opt.dotColor && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: opt.dotColor }}
                            aria-hidden="true"
                          />
                        )}
                        {OptIcon && <OptIcon className="w-3.5 h-3.5 shrink-0 opacity-80" />}
                        <span className="truncate">{opt.label}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {opt.hint && (
                          <span className="text-[10px] tabular-nums text-[var(--studio-muted)]">
                            {opt.hint}
                          </span>
                        )}
                        {active && (
                          <Check className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927]" />
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export type PlaneDetailDisplayMode = 'peek' | 'modal' | 'full';

export interface PlaneSidePeekShellProps {
  open: boolean;
  onClose: () => void;
  titleCode?: string;
  breadcrumbText?: string;
  headerBadge?: React.ReactNode;
  headerActions?: React.ReactNode;
  mode?: PlaneDetailDisplayMode;
  onModeChange?: (mode: PlaneDetailDisplayMode) => void;
  inspector?: React.ReactNode;
  inspectorTitle?: string;
  children: React.ReactNode;
}

export function PlaneSidePeekShell({
  open,
  onClose,
  titleCode,
  breadcrumbText,
  headerBadge,
  headerActions,
  mode: controlledMode,
  onModeChange,
  inspector,
  inspectorTitle = 'Propiedades',
  children,
}: PlaneSidePeekShellProps) {
  const [internalMode, setInternalMode] = useState<PlaneDetailDisplayMode>('peek');
  const activeMode = controlledMode ?? internalMode;

  const setMode = (next: PlaneDetailDisplayMode) => {
    setInternalMode(next);
    onModeChange?.(next);
  };

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  if (!open) return null;

  const wrapperClass =
    activeMode === 'full'
      ? 'inset-2 sm:inset-4 rounded-[12px]'
      : activeMode === 'modal'
      ? 'inset-y-4 sm:inset-y-8 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[min(92vw,960px)] rounded-[12px]'
      : 'inset-y-0 right-0 w-full sm:w-[min(94vw,860px)] border-l';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`fixed ${wrapperClass} bg-[var(--studio-surface)] border border-[var(--studio-border)] shadow-2xl flex flex-col overflow-hidden`}
      >
        <div className="h-12 px-4 border-b border-[var(--studio-border)] bg-[var(--studio-rail)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {breadcrumbText && (
              <span className="text-[12px] text-[var(--studio-muted)] truncate hidden sm:inline">
                {breadcrumbText}
              </span>
            )}
            {breadcrumbText && titleCode && (
              <span className="text-[var(--studio-muted)] text-[12px] hidden sm:inline">/</span>
            )}
            {titleCode && (
              <span className="px-2 py-0.5 rounded-[5px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] font-[family-name:var(--font-sitto-mono)] tabular-nums text-[12px] font-semibold text-[var(--studio-ink)] shrink-0">
                {titleCode}
              </span>
            )}
            {headerBadge}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {headerActions}

            <div className="hidden md:inline-flex items-center p-0.5 rounded-[7px] bg-[var(--studio-elevated)] border border-[var(--studio-border)]">
              <button
                type="button"
                onClick={() => setMode('peek')}
                aria-label="Vista lateral"
                title="Vista lateral"
                className={`p-1 rounded-[5px] cursor-pointer ${
                  activeMode === 'peek'
                    ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <PanelRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setMode('modal')}
                aria-label="Vista centrada"
                title="Vista centrada"
                className={`p-1 rounded-[5px] cursor-pointer ${
                  activeMode === 'modal'
                    ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setMode('full')}
                aria-label="Vista completa"
                title="Vista completa"
                className={`p-1 rounded-[5px] cursor-pointer ${
                  activeMode === 'full'
                    ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-xs'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel"
              className="p-1.5 rounded-[7px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          <div className="flex-1 min-w-0 lg:overflow-y-auto p-4 sm:p-6">
            {children}
          </div>

          {inspector && (
            <aside className="w-full lg:w-[296px] xl:w-[316px] shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--studio-border)] bg-[var(--studio-rail)]/60 lg:overflow-y-auto p-4 space-y-4">
              <p className="text-[12px] font-semibold text-[var(--studio-muted)]">
                {inspectorTitle}
              </p>
              {inspector}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

export interface PlaneListGroupProps {
  title: string;
  count: number;
  dotColor?: string;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  onQuickAdd?: () => void;
  quickAddLabel?: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

export function PlaneListGroup({
  title,
  count,
  dotColor,
  icon,
  defaultOpen = true,
  onQuickAdd,
  quickAddLabel = 'Añadir elemento',
  rightSlot,
  children,
}: PlaneListGroupProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-visible">
      <div className="h-10 px-3 rounded-t-[9px] bg-[var(--studio-rail)] border-b border-[var(--studio-border)]/80 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="flex items-center gap-2 min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14] rounded-[6px] py-1 pr-2"
        >
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" />
          )}
          {dotColor && (
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: dotColor }}
              aria-hidden="true"
            />
          )}
          {icon}
          <span className="text-[13px] font-semibold text-[var(--studio-ink)] truncate">
            {title}
          </span>
          <span className="px-1.5 py-0.25 rounded-[5px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[11px] font-semibold tabular-nums text-[var(--studio-muted)]">
            {count}
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {rightSlot}
          {onQuickAdd && (
            <button
              type="button"
              onClick={onQuickAdd}
              aria-label={quickAddLabel}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] text-[11px] font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Añadir</span>
            </button>
          )}
        </div>
      </div>

      {open && <div className="divide-y divide-[var(--studio-border)]/70">{children}</div>}
    </section>
  );
}

export type PlanePriorityLevel = 'URGENT' | 'HIGH' | 'MEDIUM' | 'LOW';

export const PLANE_PRIORITY_META: Record<
  PlanePriorityLevel,
  { label: string; dotColor: string; cls: string; bars: number }
> = {
  URGENT: {
    label: 'Urgente',
    dotColor: '#DC2626',
    cls: 'border-rose-500/35 bg-rose-500/10 text-[#B42318] dark:text-rose-300',
    bars: 4,
  },
  HIGH: {
    label: 'Alta',
    dotColor: '#D97706',
    cls: 'border-amber-500/35 bg-amber-500/10 text-[#B45309] dark:text-amber-300',
    bars: 3,
  },
  MEDIUM: {
    label: 'Media',
    dotColor: '#6E8B14',
    cls: 'border-[#6E8B14]/35 bg-[#B4D927]/15 text-[#495F08] dark:text-[#CBE766]',
    bars: 2,
  },
  LOW: {
    label: 'Baja',
    dotColor: '#94A3B8',
    cls: 'border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-muted)]',
    bars: 1,
  },
};

export function PlanePriorityBadge({
  priority,
  compact = false,
}: {
  priority: PlanePriorityLevel;
  compact?: boolean;
}) {
  const meta = PLANE_PRIORITY_META[priority] ?? PLANE_PRIORITY_META.MEDIUM;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[5px] border text-[10.5px] font-medium ${meta.cls}`}
    >
      {priority === 'URGENT' ? (
        <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
      ) : (
        <span className="inline-flex items-end gap-[1.5px] h-2.5" aria-hidden="true">
          {[1, 2, 3].map((bar) => (
            <span
              key={bar}
              className={`w-[2.5px] rounded-[1px] ${
                bar <= meta.bars ? 'bg-current opacity-95' : 'bg-current opacity-25'
              }`}
              style={{ height: `${bar * 3 + 1}px` }}
            />
          ))}
        </span>
      )}
      {!compact && <span>{meta.label}</span>}
    </span>
  );
}

export function PlaneAvatarStack({
  assignees,
  maxVisible = 3,
}: {
  assignees: {
    sittoAccountId: string;
    fullName: string;
    handle: string;
    avatarUrl?: string | null;
  }[];
  maxVisible?: number;
}) {
  if (assignees.length === 0) {
    return (
      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full border border-dashed border-[var(--studio-border)] text-[10px] text-[var(--studio-muted)]">
        —
      </span>
    );
  }
  const visible = assignees.slice(0, maxVisible);
  const rest = assignees.length - visible.length;
  return (
    <span className="inline-flex items-center -space-x-1.5 shrink-0">
      {visible.map((a) => (
        <SittoUserAvatar
          key={a.sittoAccountId}
          name={a.fullName || a.handle || 'ST'}
          avatarUrl={a.avatarUrl}
          size="sm"
          title={`${a.fullName} (@${a.handle})`}
          className="border-[var(--studio-surface)]"
        />
      ))}
      {rest > 0 && (
        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[9.5px] font-semibold tabular-nums text-[var(--studio-body)]">
          +{rest}
        </span>
      )}
    </span>
  );
}
