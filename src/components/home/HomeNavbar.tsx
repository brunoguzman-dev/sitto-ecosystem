'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

const SECTION_LINKS = [
  { href: '#soluciones', label: 'Soluciones' },
  { href: '#erp', label: 'ERP y CRM' },
  { href: '#faq', label: 'FAQ' },
] as const;

export function HomeNavbar({
  isAuthenticated,
}: {
  isAuthenticated: boolean;
}) {
  const temaVisual = useSittoOpsStore((s) => s.temaVisual);
  const setTemaVisual = useSittoOpsStore((s) => s.setTemaVisual);
  const esOscuro = temaVisual === 'OSCURO';
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sitto-safe-header sticky top-0 z-40 w-full bg-[var(--studio-canvas)]/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 sm:h-16 max-w-6xl items-center justify-between gap-2.5 sm:gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-6 min-w-0">
          <Link
            href="/home"
            aria-label="Sitto Ecosystems"
            className="inline-flex items-center shrink-0"
          >
            <SittoLogo />
          </Link>

          <nav
            aria-label="Navegación principal"
            className="hidden lg:flex items-center gap-1"
          >
            <a
              href="#soluciones"
              className="px-3 py-1.5 rounded-lg text-[13px] font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors whitespace-nowrap"
            >
              Soluciones
            </a>
            <a
              href="#erp"
              className="px-3 py-1.5 rounded-lg text-[13px] font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors whitespace-nowrap"
            >
              ERP y CRM
            </a>
            <Link
              href="/docs/guides"
              className="px-3 py-1.5 rounded-lg text-[13px] font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors whitespace-nowrap"
            >
              Guías
            </Link>
            <a
              href="#faq"
              className="px-3 py-1.5 rounded-lg text-[13px] font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors whitespace-nowrap"
            >
              FAQ
            </a>
          </nav>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTemaVisual(esOscuro ? 'CLARO' : 'OSCURO')}
            aria-label={esOscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            className="sitto-motion-btn flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] text-[var(--studio-ink)] cursor-pointer transition-colors"
          >
            {esOscuro ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {isAuthenticated ? (
            <Link
              href="/overview"
              className="sitto-motion-btn inline-flex min-h-[38px] items-center justify-center rounded-lg bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-3.5 py-2 text-xs sm:text-[13px] font-semibold text-white dark:text-zinc-950 whitespace-nowrap"
            >
              Ir a mi Overview
            </Link>
          ) : (
            <>
              <Link
                href="/acceso?tab=login&returnUrl=%2Foverview"
                className="sitto-motion-btn hidden sm:inline-flex min-h-[38px] items-center rounded-lg px-3 py-2 text-[13px] font-medium text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] whitespace-nowrap"
              >
                Iniciar sesión
              </Link>
              <Link
                href="/acceso?tab=registro&returnUrl=%2Foverview"
                className="sitto-motion-btn inline-flex min-h-[38px] items-center justify-center rounded-lg bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-3.5 py-2 text-xs sm:text-[13px] font-semibold text-white dark:text-zinc-950 whitespace-nowrap"
              >
                Crear cuenta gratis
              </Link>
            </>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
            aria-expanded={mobileMenuOpen}
            className="sitto-motion-btn lg:hidden flex h-9 w-9 items-center justify-center rounded-lg border border-transparent hover:bg-[var(--studio-elevated)] text-[var(--studio-ink)] cursor-pointer transition-colors"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="lg:hidden mx-4 mb-3 rounded-2xl sitto-glass-surface sitto-popover-in px-3 py-3 space-y-1.5">
          {SECTION_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center min-h-[44px] px-3 py-2 rounded-lg text-sm font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
            >
              {item.label}
            </a>
          ))}
          <Link
            href="/docs/guides"
            onClick={() => setMobileMenuOpen(false)}
            className="flex items-center min-h-[44px] px-3 py-2 rounded-lg text-sm font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
          >
            Guías
          </Link>
          {!isAuthenticated && (
            <div className="pt-2 border-t border-[var(--studio-border)] flex items-center gap-2">
              <Link
                href="/acceso?tab=login&returnUrl=%2Foverview"
                onClick={() => setMobileMenuOpen(false)}
                className="flex-1 min-h-[40px] inline-flex items-center justify-center rounded-lg border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-ink)]"
              >
                Iniciar sesión
              </Link>
              <Link
                href="/acceso?tab=registro&returnUrl=%2Foverview"
                onClick={() => setMobileMenuOpen(false)}
                className="flex-1 min-h-[40px] inline-flex items-center justify-center rounded-lg bg-[#6E8B14] dark:bg-[#B4D927] text-xs font-semibold text-white dark:text-zinc-950"
              >
                Crear cuenta
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
