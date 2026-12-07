'use client';

import React from 'react';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  SlidersHorizontal,
} from 'lucide-react';

export type FormMode = 'CREATE' | 'SEARCH' | 'VIEW_EDIT';
export type RecordNavDirection = 'FIRST' | 'PREV' | 'NEXT' | 'LAST';
export type FormRecordStatus =
  | 'Abierto'
  | 'Cerrado'
  | 'Cancelado'
  | 'Borrador'
  | 'Pendiente Aprobación'
  | 'Núcleo Core S00';

export interface FormModeToolbarProps {
  mode: FormMode;
  onModeChange: (nextMode: FormMode) => void;
  status?: FormRecordStatus;
  onNavigateRecord?: (direction: RecordNavDirection) => void;
  canNavigate?: boolean;
  recordCounterLabel?: string;
  extraActions?: React.ReactNode;
}

const STATUS_STYLE: Record<FormRecordStatus, string> = {
  Abierto: 'bg-[#556D10] text-white',
  Cerrado: 'studio-elevated text-[var(--studio-ink)]',
  Cancelado: 'bg-[#B42318] text-white',
  Borrador: 'bg-[#B54708] text-white',
  'Pendiente Aprobación': 'bg-[#1D4ED8] text-white',
  'Núcleo Core S00': 'bg-[#556D10] text-white',
};

export function FormModeToolbar({
  mode,
  onModeChange,
  status = 'Abierto',
  onNavigateRecord,
  canNavigate = false,
  recordCounterLabel,
  extraActions,
}: FormModeToolbarProps) {
  const navButtons: Array<{
    dir: RecordNavDirection;
    label: string;
    icon: React.ReactNode;
  }> = [
    { dir: 'FIRST', label: 'Primero', icon: <ChevronFirst className="w-3.5 h-3.5" /> },
    { dir: 'PREV', label: 'Anterior', icon: <ChevronLeft className="w-3.5 h-3.5" /> },
    { dir: 'NEXT', label: 'Siguiente', icon: <ChevronRight className="w-3.5 h-3.5" /> },
    { dir: 'LAST', label: 'Último', icon: <ChevronLast className="w-3.5 h-3.5" /> },
  ];

  const modeOptions: Array<{
    key: FormMode;
    label: string;
    icon: React.ReactNode;
  }> = [
    { key: 'CREATE', label: 'Crear', icon: <Plus className="w-3.5 h-3.5" /> },
    { key: 'SEARCH', label: 'Buscar', icon: <Search className="w-3.5 h-3.5" /> },
    {
      key: 'VIEW_EDIT',
      label: 'Ver/Editar',
      icon: <SlidersHorizontal className="w-3.5 h-3.5" />,
    },
  ];

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--studio-border)]">
      <div className="flex flex-wrap items-center gap-2.5">
        <div
          role="group"
          aria-label="Modo de formulario ERP"
          className="inline-flex p-0.5 rounded-[9px] bg-[var(--studio-elevated)] border border-[var(--studio-border)]"
        >
          {modeOptions.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => onModeChange(opt.key)}
              aria-pressed={mode === opt.key}
              className={`px-3 py-1.5 rounded-[7px] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                mode === opt.key
                  ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                  : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
              }`}
            >
              {opt.icon}
              <span>{opt.label}</span>
            </button>
          ))}
        </div>

        <span
          className={`px-2.5 py-1 rounded-[8px] text-[11.5px] font-bold ${STATUS_STYLE[status]}`}
        >
          Estado: {status}
        </span>

        {recordCounterLabel && (
          <span className="text-[11.5px] font-mono text-[var(--studio-muted)] tabular-nums">
            {recordCounterLabel}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Navegación secuencial de registros"
          className="inline-flex items-center gap-1"
        >
          {navButtons.map((btn) =>
            onNavigateRecord && canNavigate ? (
              <button
                key={btn.dir}
                type="button"
                onClick={() => onNavigateRecord(btn.dir)}
                title={btn.label}
                aria-label={btn.label}
                className="px-2 py-1.5 rounded-[8px] studio-elevated hover:border-[#6E8B14] text-[11.5px] font-semibold text-[var(--studio-ink)] inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                {btn.icon}
                <span className="hidden sm:inline">{btn.label}</span>
              </button>
            ) : (
              <span
                key={btn.dir}
                title={btn.label}
                className="px-2 py-1.5 rounded-[8px] studio-elevated text-[11.5px] font-semibold text-[var(--studio-muted)] inline-flex items-center gap-1 select-none"
              >
                {btn.icon}
                <span className="hidden sm:inline">{btn.label}</span>
              </span>
            )
          )}
        </div>
        {extraActions}
      </div>
    </div>
  );
}
