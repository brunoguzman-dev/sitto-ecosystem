import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { getEcosystemModuleById } from '@/config/sitto-ecosystem';
import { isSittoErpRouteAccessible } from '@/lib/sitto-public-flags';

export function FutureRoadmapSection() {
  const erpModule = getEcosystemModuleById('erp');
  const erpAccessible = isSittoErpRouteAccessible();

  return (
    <section
      id="erp"
      className="border-t border-[var(--studio-border)] mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-10 sm:py-16"
    >
      <div
        id="hoja-de-ruta"
        className="rounded-3xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden grid grid-cols-1 lg:grid-cols-12"
      >
        <div className="lg:col-span-7 p-5 sm:p-8 flex flex-col justify-between gap-6 min-w-0">
          <div className="space-y-3 sm:space-y-4">
            <h2 className="sitto-h1 text-[var(--studio-ink)]">
              {erpModule.name}: control comercial, financiero y fiscal
            </h2>
            <p className="sitto-body text-[var(--studio-body)]">
              Administrá ventas, compras, caja PDV, inventario, finanzas bimoneda, RRHH, producción y cierre tributario RG 90 en un solo sistema pensado para Paraguay.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3.5">
              <p className="text-xs font-semibold text-[var(--studio-ink)]">
                Límites por plan y acceso 1 a 1
              </p>
              <p className="text-xs text-[var(--studio-muted)] mt-1">
                Creá 1 empresa en Pro y hasta 2 en Core o Enterprise. Ingresá de forma aislada con tu Código de Empresa y credencial dedicada en el Portal Gate.
              </p>
            </div>

            <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-3.5">
              <p className="text-xs font-semibold text-[var(--studio-ink)]">
                Conectado con CRM y Centro ID
              </p>
              <p className="text-xs text-[var(--studio-muted)] mt-1">
                Centro ID aporta tu @usuario manteniendo tu correo y teléfono ocultos por defecto, con control inmediato de sesiones activas.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {erpAccessible ? (
              <>
                <Link
                  href="/erp"
                  className="sitto-motion-btn inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#6E8B14] hover:bg-[#556D10] dark:bg-[#B4D927] dark:hover:bg-[#a3c71f] px-5 py-2 text-xs sm:text-sm font-semibold text-white dark:text-zinc-950"
                >
                  <span>Abrir Sitto ERP</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/erp/gate"
                  className="sitto-motion-btn inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[var(--studio-border-strong)] bg-[var(--studio-canvas)] hover:bg-[var(--studio-elevated)] px-5 py-2 text-xs sm:text-sm font-semibold text-[var(--studio-ink)]"
                >
                  Ingresar en Portal Gate
                </Link>
              </>
            ) : (
              <span className="inline-flex min-h-[40px] items-center rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-4 py-2 text-xs font-semibold text-[var(--studio-muted)]">
                Lanzamiento progresivo
              </span>
            )}
            <Link
              href="/docs/guides/sitto-erp"
              className="inline-flex min-h-[42px] items-center px-2 text-xs sm:text-sm font-semibold text-[#495F08] dark:text-[#B4D927] hover:underline"
            >
              Documentación ERP (16 módulos)
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 min-h-[260px] bg-[var(--studio-elevated)] overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={erpModule.image}
            alt="Oficina empresarial operando Sitto ERP"
            loading="lazy"
            className="w-full h-full object-cover"
          />
        </div>
      </div>
    </section>
  );
}
