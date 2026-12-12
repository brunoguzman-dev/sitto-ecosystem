'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { CornerDownLeft, FileText, FolderTree, Search, X } from 'lucide-react';
import {
  flattenErpSearchIndex,
  type ErpSearchEntry,
} from '@/erp/navigation/erp-sidebar-tree';

interface ErpEnterpriseSearchModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate?: (path: string) => void;
}

export function ErpEnterpriseSearchModal({
  open,
  onClose,
  onNavigate,
}: ErpEnterpriseSearchModalProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const index = useMemo(() => flattenErpSearchIndex(), []);

  const results: ErpSearchEntry[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return index.slice(0, 14);
    }
    return index
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.breadcrumb.toLowerCase().includes(q) ||
          item.path.toLowerCase().includes(q) ||
          (item.objType !== undefined && String(item.objType) === q)
      )
      .slice(0, 20);
  }, [index, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setSelectedIndex(0);
      return;
    }
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  if (!open) return null;

  const navigateTo = (entry: ErpSearchEntry) => {
    onClose();
    if (onNavigate) {
      onNavigate(entry.path);
    } else if (typeof window !== 'undefined') {
      window.location.assign(entry.path);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Buscador Empresarial Sitto ERP"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-start justify-center pt-16 sm:pt-24 px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-[12px] bg-[var(--studio-surface)] border border-[var(--studio-border)] shadow-2xl overflow-hidden animate-fade-up">
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-[var(--studio-border)] bg-[var(--studio-rail)]">
          <Search className="w-4 h-4 text-[var(--studio-muted)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((prev) =>
                  results.length === 0 ? 0 : (prev + 1) % results.length
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((prev) =>
                  results.length === 0
                    ? 0
                    : (prev - 1 + results.length) % results.length
                );
              } else if (e.key === 'Enter' && results[selectedIndex]) {
                e.preventDefault();
                navigateTo(results[selectedIndex]);
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder="Buscar módulo, documento, ruta (/erp/...) u ObjType..."
            className="flex-1 bg-transparent text-[13.5px] text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar buscador empresarial"
            className="p-1 rounded-[7px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto divide-y divide-[var(--studio-border)]">
          {results.length === 0 ? (
            <div className="px-4 py-8 text-center text-[13px] text-[var(--studio-muted)]">
              Sin coincidencias para &ldquo;{query}&rdquo; en los 16 módulos de Sitto ERP.
            </div>
          ) : (
            results.map((entry, idx) => {
              const active = idx === selectedIndex;
              return (
                <Link
                  key={entry.id}
                  href={entry.path}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => onClose()}
                  className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                    active
                      ? 'bg-[var(--studio-elevated)]'
                      : 'hover:bg-[var(--studio-elevated)]'
                  }`}
                >
                  <div className="min-w-0 flex items-start gap-2.5">
                    {entry.path.split('/').length <= 3 ? (
                      <FolderTree className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] mt-0.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <FileText className="w-4 h-4 text-[var(--studio-muted)] mt-0.5 shrink-0" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[var(--studio-ink)] truncate">
                        {entry.label}
                      </p>
                      <p className="text-[11.5px] text-[var(--studio-muted)] truncate">
                        {entry.breadcrumb} · <span className="font-[family-name:var(--font-sitto-mono)]">{entry.path}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {entry.objType !== undefined && (
                      <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-rail)] border border-[var(--studio-border)] text-[10.5px] font-[family-name:var(--font-sitto-mono)] tabular-nums font-semibold text-[var(--studio-body)]">
                        #{entry.objType}
                      </span>
                    )}
                    <span className="px-1.5 py-0.5 rounded-[5px] bg-[var(--studio-rail)] border border-[var(--studio-border)] text-[10.5px] font-[family-name:var(--font-sitto-mono)] tabular-nums font-bold text-[var(--studio-muted)]">
                      {entry.targetSprint}
                    </span>
                    {active && <CornerDownLeft className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]" aria-hidden="true" />}
                  </div>
                </Link>
              );
            })
          )}
        </div>

        <div className="px-3.5 py-2 border-t border-[var(--studio-border)] bg-[var(--studio-rail)] flex items-center justify-between gap-2 text-[11px] text-[var(--studio-muted)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1 py-0.25 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[10px]">
                ↑↓
              </kbd>
              <span>Navegar</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1 py-0.25 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[10px]">
                ↵
              </kbd>
              <span>Abrir</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1 py-0.25 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] text-[10px]">
                Esc
              </kbd>
              <span>Cerrar</span>
            </span>
          </div>
          <span className="tabular-nums font-medium">
            {results.length} resultado{results.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>
    </div>
  );
}
