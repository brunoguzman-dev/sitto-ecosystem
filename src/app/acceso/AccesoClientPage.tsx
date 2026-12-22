'use client';

import React, { useEffect, useState } from 'react';
import { AccountSegmentOnboardingModal } from '@/components/auth/AccountSegmentOnboardingModal';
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
  const [returnUrl, setReturnUrl] = useState<string>('');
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

      const rawReturnUrl =
        params.get('returnUrl')?.trim() || params.get('next')?.trim() || '';
      if (rawReturnUrl.startsWith('/') && !rawReturnUrl.startsWith('//')) {
        setReturnUrl(rawReturnUrl);
      }
    }
  }, [erpEnabled]);

  const tabInicial = inviteCode
    ? 'REGISTRO'
    : requestedTab ?? (sesionAuthActiva ? 'CUENTA' : 'LOGIN');

  const redirectTarget =
    returnUrl ||
    (targetProduct === 'ERP' && erpEnabled
      ? '/erp'
      : targetProduct === 'WORKSPACES'
        ? '/workspaces'
        : '/overview');

  return (
    <div className="min-h-dvh studio-canvas flex flex-col">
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
        googleRedirectNext={redirectTarget}
        onCerrar={() => {
          if (typeof window !== 'undefined') {
            window.location.assign(redirectTarget);
          }
        }}
      />
      <AccountSegmentOnboardingModal />
    </div>
  );
}
