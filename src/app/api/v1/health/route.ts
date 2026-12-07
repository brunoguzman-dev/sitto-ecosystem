import { NextResponse } from 'next/server';
import { ERP_TABLE_NAMES, getErpPersistenceDriver } from '@/erp/kernel';

export const dynamic = 'force-dynamic';

export async function GET() {
  const driver = getErpPersistenceDriver();
  const dbHealth = await driver.healthCheck();
  const now = new Date();

  const asuncionTime = new Intl.DateTimeFormat('es-PY', {
    timeZone: 'America/Asuncion',
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(now);

  return NextResponse.json(
    {
      ok: dbHealth.healthy,
      service: 'sitto-ecosystem-core',
      architecture: 'modular-monolith-hexagonal',
      version: '0.1.0-alpha.1',
      timestampUtc: now.toISOString(),
      timestampAsuncion: asuncionTime,
      persistence: {
        driver: dbHealth.driver,
        healthy: dbHealth.healthy,
        latencyMs: dbHealth.latencyMs,
        registeredTables: ERP_TABLE_NAMES.length,
        zeroSeedBoot: true,
      },
      security: {
        passwordKdf: 'PBKDF2-HMAC-SHA256-120k',
        identityProvider: 'Sitto ID OAuth2.1 + OIDC + PKCE (sitto_iam_db)',
        erpGateTokenIsolation: 'aud=sitto-erp-gate -> aud=sitto-erp',
        auditChain: 'SHA-256-append-only',
        multiTenantIsolation: 'strict-tenant-id',
        segregationOfDuties: true,
        localizationFiscal: 'PY_SIFEN_DE_v150_RG90_TESAKA',
        financialCore: 'ACDOCA_TRIMONEDA_NIC16_NIC21_NIIF15',
        sittoWalletDecoupled: true,
      },
    },
    {
      status: dbHealth.healthy ? 200 : 503,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
