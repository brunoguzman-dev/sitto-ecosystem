import { NextResponse } from 'next/server';
import { getErpPersistenceDriver } from '@/erp/kernel';
import { getIamPgPool } from '@/iam/iam-postgres.service';
import { getMod01Pool } from '@/modules/administration/mod01-postgres.service';

export const dynamic = 'force-dynamic';

async function probePostgresPool(
  queryFn: (sql: string) => Promise<unknown>,
  timeoutMs = 2000
): Promise<boolean> {
  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('DB_HEALTH_TIMEOUT')), timeoutMs);
  });
  await Promise.race([queryFn('SELECT 1'), timeoutPromise]);
  return true;
}

export async function GET() {
  const now = new Date();
  const startedAt = Date.now();
  let ok = false;

  if (process.env.VITEST === 'true') {
    const dbHealth = await getErpPersistenceDriver().healthCheck();
    ok = dbHealth.healthy;
  } else {
    try {
      const iamPool = getIamPgPool();
      await probePostgresPool((sql) => iamPool.query(sql));
      const mod01Dsn = process.env.MOD01_DATABASE_URL?.trim();
      const iamDsn = process.env.IAM_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim();
      if (mod01Dsn && mod01Dsn !== iamDsn) {
        const mod01Pool = getMod01Pool();
        await probePostgresPool((sql) => mod01Pool.query(sql));
      }
      ok = true;
    } catch {
      ok = false;
    }
  }

  return NextResponse.json(
    {
      ok,
      status: ok ? 'ok' : 'degraded',
      service: 'sitto-ecosystem-core',
      timestampUtc: now.toISOString(),
      latencyMs: Date.now() - startedAt,
    },
    {
      status: ok ? 200 : 503,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
