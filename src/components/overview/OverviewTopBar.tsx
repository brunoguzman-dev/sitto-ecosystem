'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ChevronDown,
  ExternalLink,
  LogOut,
  Moon,
  Sun,
} from 'lucide-react';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { ConfirmLogoutModal } from '@/components/common/ConfirmLogoutModal';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import type {
  OverviewConnectSummary,
  OverviewUserProfile,
} from '@/components/overview/overview-types';
import {
  isSittoCrmRouteAccessible,
  isSittoErpRouteAccessible,
} from '@/lib/sitto-public-flags';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

export function OverviewTopBar({
  user,
  connectSummary,
}: {
  user: OverviewUserProfile;
  connectSummary: OverviewConnectSummary;
}) {
  const temaVisual = useSittoOpsStore((s) => s.temaVisual);
  const setTemaVisual = useSittoOpsStore((s) => s.setTemaVisual);
  const esOscuro = temaVisual === 'OSCURO';
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <>
      <header className="sitto-safe-header sticky top-0 z-50 w-full bg-[var(--studio-canvas)]/88 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-6 min-w-0">
            <Link
              href="/overview"
              aria-label="Sitto Ecosystems Overview"
              className="inline-flex items-center shrink-0"
            >
              <SittoLogo />
            </Link>

            <nav
              aria-label="Accesos directos del ecosistema"
              className="hidden md:flex items-center gap-1"
            >
              <Link
                href="/workspaces"
                className="px-3 py-1.5 rounded-lg text-[13px] font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors whitespace-nowrap"
              >
                Workspace
              </Link>

              <Link
                href="/connect"
                className="px-3 py-1.5 rounded-lg text-[13px] font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors whitespace-nowrap"
              >
                Connect
              </Link>

              {isSittoCrmRouteAccessible() && (
                <Link
                  href="/crm"
                  className="px-3 py-1.5 rounded-lg text-[13px] font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors whitespace-nowrap"
                >
                  CRM
                </Link>
              )}

              {isSittoErpRouteAccessible() && (
                <Link
                  href="/erp"
                  className="px-3 py-1.5 rounded-lg text-[13px] font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors whitespace-nowrap"
                >
                  Sitto ERP
                </Link>
              )}

              <Link
                href="/connect/actividad"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors whitespace-nowrap"
              >
                <span>Mi Actividad</span>
                {connectSummary.allyPendingInbox > 0 && (
                  <span className="rounded-md bg-[#6E8B14] dark:bg-[#B4D927] px-1.5 py-0.5 text-[10px] font-bold text-white dark:text-zinc-950 tabular-nums leading-none">
                    {connectSummary.allyPendingInbox}
                  </span>
                )}
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTemaVisual(esOscuro ? 'CLARO' : 'OSCURO')}
              aria-label={esOscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              className="sitto-motion-btn flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)] hover:border-[var(--studio-border-strong)] cursor-pointer"
            >
              {esOscuro ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label="Menú de cuenta Centro ID"
                className="sitto-motion-btn inline-flex items-center gap-2 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[var(--studio-border-strong)] pl-1.5 pr-2.5 py-1 cursor-pointer"
              >
                <SittoUserAvatar
                  name={user.fullName}
                  avatarUrl={user.avatarUrl}
                  size="sm"
                  showOnlineDot
                  onlineActive
                />
                <span className="hidden sm:inline-block max-w-[120px] truncate text-xs font-semibold text-[var(--studio-ink)]">
                  @{user.handle}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[var(--studio-muted)] transition-transform duration-150 ${
                    menuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label="Opciones de cuenta Centro ID"
                  className="sitto-glass-surface sitto-popover-in absolute right-0 mt-2 w-60 rounded-2xl p-2 space-y-1 z-50"
                >
                  <div className="px-2.5 py-2 border-b border-[var(--studio-border)] mb-1">
                    <p className="text-xs font-bold text-[var(--studio-ink)] truncate">
                      {user.fullName}
                    </p>
                    <p className="text-[11px] font-mono text-[var(--studio-muted)] truncate">
                      @{user.handle}
                    </p>
                  </div>

                  <Link
                    href="/id"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="block px-2.5 py-2 rounded-xl text-xs font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
                  >
                    Centro ID
                  </Link>

                  <Link
                    href="/home"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
                  >
                    <span>Ver portada pública</span>
                    <ExternalLink className="w-3 h-3 text-[var(--studio-muted)]" aria-hidden="true" />
                  </Link>

                  <div className="pt-1 mt-1 border-t border-[var(--studio-border)]">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setLogoutConfirmOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer text-left"
                    >
                      <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Cerrar sesión</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <ConfirmLogoutModal
        open={logoutConfirmOpen}
        userName={user.fullName}
        userHandle={user.handle}
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirmed={() => {
          if (typeof window !== 'undefined') {
            window.location.replace('/home');
          }
        }}
      />
    </>
  );
}
