'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AuthOnboardingModal } from '@/components/auth/AuthOnboardingModal';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import type { IdPlantillaEquipo } from '@/lib/ops-logic';
import type { RolOperativo } from '@/types/sitto-ops';

type EscalaEmpresaSitto = 'MIPYME' | 'MEDIANA' | 'CORPORATIVA';

function mapEscalaAPlantilla(escala: EscalaEmpresaSitto): IdPlantillaEquipo {
  if (escala === 'MIPYME') return 'STARTUP_TECH';
  if (escala === 'MEDIANA') return 'CONSULTORA_B2B';
  return 'CORPORATIVO_ENTERPRISE';
}

export default function AccesoSittoPage() {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const [inviteCode, setInviteCode] = useState('');
  const [requestedTab, setRequestedTab] = useState<'LOGIN' | 'REGISTRO' | undefined>(
    undefined
  );
  const [plantillaSugerida, setPlantillaSugerida] = useState<
    IdPlantillaEquipo | undefined
  >(undefined);
  const [rolSugerido, setRolSugerido] = useState<RolOperativo | undefined>(undefined);
  const [pilotoRef, setPilotoRef] = useState('');
  const [targetProduct, setTargetProduct] = useState<'HOME' | 'ERP' | 'WORKSPACES'>('HOME');

  useEffect(() => {
    useSittoOpsStore.persist.rehydrate();
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('invitacion')?.trim() || '';
      if (code) setInviteCode(code);

      const productoParam = params.get('producto')?.toLowerCase();
      if (productoParam === 'erp') {
        setTargetProduct('ERP');
      } else if (productoParam === 'workspaces') {
        setTargetProduct('WORKSPACES');
      }

      const tabParam = params.get('tab')?.toLowerCase();
      if (tabParam === 'registro') {
        setRequestedTab('REGISTRO');
      } else if (tabParam === 'login') {
        setRequestedTab('LOGIN');
      }

      const escalaParam = params.get('escala')?.toUpperCase() as
        | EscalaEmpresaSitto
        | undefined;
      if (
        escalaParam === 'MIPYME' ||
        escalaParam === 'MEDIANA' ||
        escalaParam === 'CORPORATIVA'
      ) {
        setPlantillaSugerida(mapEscalaAPlantilla(escalaParam));
        setRolSugerido(escalaParam === 'CORPORATIVA' ? 'ADMIN_CORP' : 'LIDER_EQUIPO');
      }

      const piloto = params.get('piloto')?.trim() || '';
      if (piloto) {
        setPilotoRef(piloto);
        setRequestedTab('REGISTRO');
      }
    }
  }, []);

  const tabInicial = inviteCode
    ? 'REGISTRO'
    : requestedTab ?? (sesionAuthActiva ? 'CUENTA' : 'LOGIN');

  const redirectTarget =
    targetProduct === 'ERP'
      ? '/erp'
      : targetProduct === 'WORKSPACES'
        ? '/workspaces'
        : '/';

  return (
    <div className="min-h-dvh studio-canvas flex flex-col">
      {sesionAuthActiva && (
        <div className="px-4 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+1rem)] flex flex-wrap items-center justify-between gap-2 max-w-5xl w-full mx-auto">
          <Link
            href={redirectTarget}
            className="inline-flex items-center px-3.5 py-2 rounded-[10px] studio-card text-[12px] font-semibold text-[var(--studio-ink)] hover:border-[#6E8B14] transition-colors"
          >
            {targetProduct === 'ERP'
              ? 'Ir a Sitto ERP'
              : targetProduct === 'WORKSPACES'
                ? 'Ir a Sitto Workspaces'
                : 'Volver a mi workspace'}
          </Link>
          <span className="text-[12px] text-[var(--studio-muted)]">
            Sesión actual:{' '}
            <strong className="text-[var(--studio-ink)]">{sesionAuthActiva.nombre}</strong> (@
            {sesionAuthActiva.username})
          </span>
        </div>
      )}

      <AuthOnboardingModal
        abierto={true}
        modoPantallaCompleta={true}
        targetProduct={targetProduct}
        initialTab={tabInicial}
        initialInviteCode={inviteCode}
        initialPlantillaId={plantillaSugerida}
        initialRol={rolSugerido}
        initialPilotoRef={pilotoRef}
        onCerrar={() => {
          if (typeof window !== 'undefined') {
            window.location.assign(redirectTarget);
          }
        }}
      />
    </div>
  );
}
