import { execSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { POST as dbLoginPost } from '@/app/api/v1/iam/db-login/route';

const IAM_URL =
  process.env.IAM_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_db';

describe('Autenticación Real PostgreSQL (/api/v1/iam/db-login)', () => {
  beforeAll(async () => {
    const pool = new Pool({ connectionString: IAM_URL, max: 2 });
    try {
      const check = await pool.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM iam_accounts WHERE LOWER(handle) = 'diego.ventas'`
      );
      if (Number(check.rows[0]?.cnt ?? 0) === 0) {
        execSync('node scripts/seed-sitto-real-db.mjs --iam-only', { stdio: 'inherit' });
      }
      await pool.query(
        `UPDATE iam_accounts
         SET failed_login_count = 0, locked_until = NULL
         WHERE LOWER(handle) IN ('valeria.dominguez', 'diego.ventas', 'rodrigo.acosta')`
      );
    } catch {
      execSync('node scripts/seed-sitto-real-db.mjs --iam-only', { stdio: 'inherit' });
    } finally {
      await pool.end();
    }
  }, 30_000);

  it('rechaza contraseña incorrecta con 401 genérico', async () => {
    const res = await dbLoginPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          identifier: '@valeria.dominguez',
          password: 'ClaveIncorrecta#999',
        }),
      })
    );
    expect(res.status).toBe(401);
    const json = (await res.json()) as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
    expect(json.error).toContain('Credenciales inválidas');
  });

  it('autentica usuario real de Grupo Industrial Sur S.A. con aislamiento estricto frente a ANDP', async () => {
    const res = await dbLoginPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          identifier: '@diego.ventas',
          password: 'VentasSur#2026',
        }),
      })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      account: { handle: string; rolOperativo: string; email: string };
      companies: Array<{ companyCode: string; legalName: string }>;
      teammates: Array<{ handle: string; fullName: string }>;
    };
    expect(json.ok).toBe(true);
    expect(json.account.handle).toBe('diego.ventas');
    expect(json.account.rolOperativo).toBe('LIDER_EQUIPO');
    expect(json.companies).toHaveLength(1);
    expect(json.companies[0].companyCode).toBe('GRUPO-IND-SUR-PY');
    expect(json.teammates.some((t) => t.handle === 'raul.logistica')).toBe(true);
    expect(json.teammates.some((t) => t.handle === 'rodrigo.acosta')).toBe(false);
  });

  it('autentica usuario real de ANDP-PY sin filtrar datos ni compañeros de Grupo Industrial Sur S.A.', async () => {
    const res = await dbLoginPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          identifier: 'rodrigo.acosta',
          password: 'AdminPub#2026',
        }),
      })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      account: { handle: string; rolOperativo: string };
      companies: Array<{ companyCode: string }>;
      teammates: Array<{ handle: string }>;
    };
    expect(json.ok).toBe(true);
    expect(json.account.handle).toBe('rodrigo.acosta');
    expect(json.companies).toHaveLength(1);
    expect(json.companies[0].companyCode).toBe('ANDP-PY');
    expect(json.teammates.some((t) => t.handle === 'diego.ventas')).toBe(false);
    expect(json.teammates.some((t) => t.handle === 'valeria.dominguez')).toBe(false);
  });
});
