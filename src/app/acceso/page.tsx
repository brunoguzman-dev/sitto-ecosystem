'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AuthOnboardingModal } from '@/components/auth/AuthOnboardingModal';
import { isSittoErpEnabled } from '@/lib/sitto-public-flags';
import {
  asegurarRehidratacionSitto,
  sincronizarSesionServidorSiAplica,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';
import type { IdPlantillaEquipo } from '@/lib/ops-logic';
import type { RolOperativo } from '@/types/sitto-ops';

type EscalaEmpresaSitto = 'MIPYME' | 'MEDIANA' | 'CORPORATIVA';

function mapEscalaAPlantilla(escala: EscalaEmpresaSitto): IdPlantillaEquipo {
  if (escala === 'MIPYME') return 'STARTUP_TECH';
  if (escala === 'MEDIANA') return 'CONSULTORA_B2B';
  return 'CORPORATIVO_ENTERPRISE';
}

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: 'Cancelaste el inicio de sesión con Google.',
  state_mismatch: 'La sesión OAuth expiró por seguridad. Intentá de nuevo.',
  email_unverified: 'Tu cuenta de Google necesita tener el correo verificado.',
  account_blocked: 'Tu cuenta Sitto ID está suspendida o bloqueada.',
  google_not_configured:
    'Google OAuth2 aún no está configurado en el servidor (faltan GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).',
  token_exchange_failed: 'Google rechazó el intercambio de token. Verificá la URI autorizada.',
  userinfo_failed: 'No se pudo obtener tu perfil de Google. Intentá nuevamente.',
  google_oauth_failed: 'No se pudo completar el acceso con Google. Intentá nuevamente.',
};

export default function AccesoSittoPage() {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const erpEnabled = isSittoErpEnabled();
  const [inviteCode, setInviteCode] = useState('');
  const [requestedTab, setRequestedTab] = useState<'LOGIN' | 'REGISTRO' | undefined>(
    undefined
  );
  const [plantillaSugerida, setPlantillaSugerida] = useState<
    IdPlantillaEquipo | undefined
  >(undefined);
  const [rolSugerido, setRolSugerido] = useState<RolOperativo | undefined>(undefined);
  const [pilotoRef, setPilotoRef] = useState('');
  const [oauthErrorMsg, setOauthErrorMsg] = useState<string | null>(null);
  const [targetProduct, setTargetProduct] = useState<'HOME' | 'ERP' | 'WORKSPACES'>(
    erpEnabled ? 'HOME' : 'WORKSPACES'
  );

  useEffect(() => {
    void asegurarRehidratacionSitto().then(() =>
      sincronizarSesionServidorSiAplica(false)
    );
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('invitacion')?.trim() || '';
      if (code) setInviteCode(code);

      const productoParam = params.get('producto')?.toLowerCase();
      if (productoParam === 'erp' && erpEnabled) {
        setTargetProduct('ERP');
      } else if (productoParam === 'workspaces') {
        setTargetProduct('WORKSPACES');
      }

      const oauthErr = params.get('oauthError')?.trim();
      if (oauthErr) {
        setOauthErrorMsg(
          OAUTH_ERROR_MESSAGES[oauthErr] ??
            'No se pudo iniciar sesión con Google. Intentá nuevamente.'
        );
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
  }, [erpEnabled]);

  const tabInicial = inviteCode
    ? 'REGISTRO'
    : requestedTab ?? (sesionAuthActiva ? 'CUENTA' : 'LOGIN');

  const redirectTarget =
    targetProduct === 'ERP' && erpEnabled
      ? '/erp'
      : targetProduct === 'WORKSPACES' || !erpEnabled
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
            {targetProduct === 'ERP' && erpEnabled
              ? 'Ir a Sitto ERP'
              : targetProduct === 'WORKSPACES' || !erpEnabled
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
        initialOAuthError={oauthErrorMsg}
        onCerrar={() => {
          if (typeof window !== 'undefined') {
            window.location.assign(redirectTarget);
          }
        }}
      />
    </div>
  );
}
