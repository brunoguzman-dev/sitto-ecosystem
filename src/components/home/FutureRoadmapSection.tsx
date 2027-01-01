import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { SITTO_ECOSYSTEM_MEDIA } from '@/config/sitto-ecosystem';
import { isSittoErpRouteAccessible } from '@/lib/sitto-public-flags';

export function FutureRoadmapSection() {
  const erpAccessible = isSittoErpRouteAccessible();

  return (
    <section
      id="erp"
      className="w-full bg-[#0E1210] dark:bg-[#111317] text-white"
    >
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        <div className="lg:col-span-7 flex flex-col justify-between gap-7 min-w-0">
          <div className="space-y-3">
            <h2 className="text-2xl sm:text-[2.15rem] font-bold tracking-[-0.03em] leading-[1.1] text-white">
              Sitto ERP y CRM para operar a escala
            </h2>
            <p className="text-sm sm:text-[15.5px] text-zinc-300 max-w-lg leading-relaxed">
              Del primer prospecto al cierre fiscal, con acceso aislado 1 a 1 en el Portal Gate.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 border-t border-white/10 pt-5 max-w-md">
            <div>
              <p className="text-xs text-zinc-400">Empresas por plan</p>
              <p className="text-sm font-semibold text-white mt-0.5 tabular-nums">
                1 en Pro · 2 en Core
              </p>
            </div>
            <div>
              <p className="text-xs text-zinc-400">Acceso aislado</p>
              <p className="text-sm font-semibold text-white mt-0.5">
                Código + credencial
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {erpAccessible ? (
              <Link
                href="/erp/gate"
                className="sitto-motion-btn inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#B4D927] hover:bg-[#a3c71f] px-5 py-2.5 text-sm font-semibold text-[#0E1210]"
              >
                <span>Ingresar en Portal Gate</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            ) : (
              <span className="inline-flex min-h-[42px] items-center rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-zinc-300">
                Lanzamiento progresivo
              </span>
            )}
            <Link
              href="/docs/guides/sitto-erp"
              className="inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-[#B4D927] hover:underline"
            >
              Ver guía ERP
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 min-w-0">
          <div className="aspect-[4/3] w-full bg-[#1B1E24] overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={SITTO_ECOSYSTEM_MEDIA.spaceCafe}
              alt="Espacio de trabajo empresarial operando Sitto ERP y CRM"
              loading="lazy"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
