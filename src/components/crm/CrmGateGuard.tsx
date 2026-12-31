'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ShieldAlert } from 'lucide-react';
import { AuthOnboardingModal } from '@/components/auth/AuthOnboardingModal';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { ErpAccessRequestView } from '@/components/erp/ErpAccessRequestView';
import { SittoErpGateView } from '@/components/erp/SittoErpGateView';
import type { ErpAccessRequestDto } from '@/iam/erp-access-requests-pg.service';
import type { SittoProductEntitlementsDto } from '@/iam/sitto-id-domain';
import {
  asegurarRehidratacionSitto,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';
import { CrmContextProvider } from './CrmContextProvider';
import { CrmShellLayout } from './CrmShellLayout';

interface CrmGateAccessState {
  status: 'IDLE' | 'LOADING' | 'READY' | 'ERROR';
  account: { sittoAccountId: string; handle: string; fullName: string; email: string } | null;
  entitlements: SittoProductEntitlementsDto | null;
  latestRequest: ErpAccessRequestDto | null;
  activeSession: {
    companyId: number;
    companyCode: string;
    legalName: string;
    fromCurrentBrowser: boolean;
  } | null;
  errorText: string | null;
}

export function CrmGateGuard({ children }: { children: React.ReactNode }) {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const [accessState, setAccessState] = useState<CrmGateAccessState>({
    status: 'IDLE',
    account: null,
    entitlements: null,
    latestRequest: null,
    activeSession: null,
    errorText: null,
  });

  const loadCrmAccess = useCallback(async () => {
    setAccessState((prev) => ({ ...prev, status: 'LOADING', errorText: null }));
    try {
      const [reqRes, gateRes] = await Promise.all([
        fetch('/api/v1/iam/id/erp-access-request', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        }),
        fetch('/api/v1/erp/gate/my-companies', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        }).catch(() => null),
      ]);

      if (reqRes.status === 401) {
        setAccessState({
          status: 'ERROR',
          account: null,
          entitlements: null,
          latestRequest: null,
          activeSession: null,
          errorText: 'Tu sesión de Centro ID expiró. Iniciá sesión nuevamente.',
        });
        return;
      }

      const data = (await reqRes.json().catch(() => ({}))) as {
        account?: { sittoAccountId: string; handle: string; fullName: string; email: string };
        entitlements?: SittoProductEntitlementsDto;
        latestRequest?: ErpAccessRequestDto | null;
        error?: string;
      };

      if (!reqRes.ok || !data.entitlements || !data.account) {
        setAccessState({
          status: 'ERROR',
          account: null,
          entitlements: null,
          latestRequest: null,
          activeSession: null,
          errorText: data.error ?? 'No se pudo verificar el acceso a Sitto CRM.',
        });
        return;
      }

      const gateData =
        gateRes && gateRes.ok
          ? ((await gateRes.json().catch(() => null)) as {
              activeSession?: {
                companyId: number;
                companyCode: string;
                legalName: string;
                fromCurrentBrowser?: boolean;
              } | null;
            } | null)
          : null;

      const activeSession = gateData?.activeSession
        ? {
            companyId: gateData.activeSession.companyId,
            companyCode: gateData.activeSession.companyCode,
            legalName: gateData.activeSession.legalName,
            fromCurrentBrowser: Boolean(gateData.activeSession.fromCurrentBrowser),
          }
        : null;

      setAccessState({
        status: 'READY',
        account: data.account,
        entitlements: data.entitlements,
        latestRequest: data.latestRequest ?? null,
        activeSession,
        errorText: null,
      });
    } catch {
      setAccessState({
        status: 'ERROR',
        account: null,
        entitlements: null,
        latestRequest: null,
        activeSession: null,
        errorText: 'Sin conexión con el servidor para validar acceso a Sitto CRM.',
      });
    }
  }, []);

  useEffect(() => {
    void asegurarRehidratacionSitto();
  }, []);

  useEffect(() => {
    if (sesionAuthActiva) {
      void loadCrmAccess();
    }
  }, [sesionAuthActiva, loadCrmAccess]);

  if (!sesionAuthActiva) {
    return (
      <AuthOnboardingModal
        abierto={true}
        modoPantallaCompleta={true}
        initialTab="LOGIN"
        targetProduct="ERP"
        onCerrar={() => {
          if (typeof window !== 'undefined') window.location.assign('/crm');
        }}
      />
    );
  }

  if (accessState.status === 'IDLE' || accessState.status === 'LOADING') {
    return (
      <div className="min-h-screen studio-canvas flex items-center justify-center p-6">
        <div className="max-w-sm w-full studio-card rounded-[14px] p-6 text-center space-y-2">
          <div className="flex justify-center">
            <SittoLogo variant="color" className="h-5 w-auto" />
          </div>
          <p className="text-[13px] text-[var(--studio-muted)]">
            Verificando acceso empresarial de Sitto CRM...
          </p>
        </div>
      </div>
    );
  }

  if (accessState.status === 'ERROR' || !accessState.entitlements || !accessState.account) {
    return (
      <div className="min-h-screen studio-canvas flex items-center justify-center p-6">
        <div className="max-w-md w-full studio-card rounded-[16px] p-6 space-y-4 text-center">
          <div className="flex justify-center">
            <SittoLogo variant="color" className="h-6 w-auto" />
          </div>
          <div className="w-11 h-11 rounded-[12px] bg-[#FEF3F2] dark:bg-rose-950/50 border border-[#FDA29B] dark:border-rose-500/40 text-[#B42318] dark:text-rose-200 mx-auto flex items-center justify-center">
            <ShieldAlert className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-[18px] font-bold text-[var(--studio-ink)]">
              No se pudo verificar tu acceso a CRM
            </h1>
            <p className="text-[13px] text-[var(--studio-body)] leading-relaxed">
              {accessState.errorText ?? 'Reintentá en unos segundos o verificá tu sesión Centro ID.'}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void loadCrmAccess()}
              className="flex-1 min-h-[40px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#5E7810] text-white text-[12.5px] font-semibold transition-colors"
            >
              Reintentar
            </button>
            <Link
              href="/overview"
              className="min-h-[40px] px-4 py-2 rounded-[10px] studio-elevated text-[var(--studio-ink)] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1"
            >
              <span>Volver a Overview</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!accessState.entitlements.erpAccess) {
    return (
      <ErpAccessRequestView
        account={accessState.account}
        entitlements={accessState.entitlements}
        latestRequest={accessState.latestRequest}
        onRefresh={loadCrmAccess}
      />
    );
  }

  if (!accessState.activeSession || !accessState.activeSession.fromCurrentBrowser) {
    return (
      <SittoErpGateView
        defaultDestination="/crm"
        onEnteredErp={() => void loadCrmAccess()}
      />
    );
  }

  return (
    <CrmContextProvider>
      <CrmShellLayout activeCompany={accessState.activeSession}>
        {children}
      </CrmShellLayout>
    </CrmContextProvider>
  );
}
