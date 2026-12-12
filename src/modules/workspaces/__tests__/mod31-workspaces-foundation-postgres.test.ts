import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { GET as wsCatalogGet } from '@/app/api/v1/workspaces/catalog/route';
import { GET as wsOverviewGet } from '@/app/api/v1/workspaces/overview/route';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import {
  GET as iamProfileGet,
  PATCH as iamProfilePatch,
} from '@/app/api/v1/iam/profile/route';
import { GET as iamPublicProfileGet } from '@/app/api/v1/iam/profile/[handle]/route';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
  seedCatalogSpacesIfEmpty,
} from '@/modules/workspaces/workspaces-pg';
import { resetIamPgRateLimiterForTest } from '@/iam/iam-postgres.service';

const IAM_URL =
  process.env.IAM_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_db';

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/sitto_id_session=([^;]+)/);
  return match ? match[1] : '';
}

describe('Módulo 3.1 — Base PostgreSQL Workspaces (sitto_workspaces_db), Catálogo GPS/Fotos y Perfil Sitto ID', () => {
  it('crea de forma idempotente las 15 tablas ws_*/wal_* aisladas y expone catálogo con GPS real, fotos y tarifas', async () => {
    await ensureWorkspacesPgSchema();
    const wsPool = getWorkspacesPgPool();
    await seedCatalogSpacesIfEmpty(wsPool);

    const tblRes = await wsPool.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename ASC`
    );
    const wsTables = tblRes.rows.map((r) => r.tablename);

    const expectedTables = [
      'ws_projects',
      'ws_project_members',
      'ws_tasks',
      'ws_task_assignees',
      'ws_task_attachments',
      'ws_task_comments',
      'ws_spaces',
      'ws_space_photos',
      'ws_space_rates',
      'ws_reservations',
      'ws_reservation_attendees',
      'ws_walkin_visits',
      'wal_accounts',
      'wal_ledger_entries',
      'wal_topup_requests',
    ];
    for (const tbl of expectedTables) {
      expect(wsTables).toContain(tbl);
    }

    // Aislamiento estricto: cero tablas ERP (adm_*, fin_*) o IAM (iam_*) en sitto_workspaces_db
    expect(
      wsTables.some((t) => t.startsWith('adm_') || t.startsWith('fin_') || t.startsWith('iam_'))
    ).toBe(false);

    // Verificar aislamiento inverso en sitto_iam_db (sin tablas ws_* o wal_*)
    const iamPool = new Pool({ connectionString: IAM_URL, max: 2 });
    try {
      const iamTblRes = await iamPool.query<{ tablename: string }>(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
      );
      const iamTables = iamTblRes.rows.map((r) => r.tablename);
      expect(iamTables.some((t) => t.startsWith('ws_') || t.startsWith('wal_'))).toBe(false);
    } finally {
      await iamPool.end();
    }

    // Consultar catálogo por API y verificar coordenadas GPS reales de Asunción/Central, fotos y tarifas
    const catRes = await wsCatalogGet(
      new NextRequest('http://localhost:3000/api/v1/workspaces/catalog')
    );
    expect(catRes.status).toBe(200);
    const catJson = (await catRes.json()) as {
      ok: boolean;
      source: string;
      spaces: Array<{
        code: string;
        geoCoords: { lat: number; lng: number };
        coverPhotoUrl: string;
        photos: Array<{ url: string }>;
        rates: Array<{ label: string; pricePyg: number }>;
      }>;
    };
    expect(catJson.ok).toBe(true);
    expect(catJson.source).toBe('postgresql');
    expect(catJson.spaces.length).toBeGreaterThanOrEqual(8);
    for (const sp of catJson.spaces) {
      expect(sp.geoCoords.lat).toBeLessThan(-24);
      expect(sp.geoCoords.lng).toBeLessThan(-56);
      expect(sp.coverPhotoUrl).toMatch(/^\/workspaces\/.+\.svg$/);
      expect(sp.photos.length).toBeGreaterThanOrEqual(1);
      expect(sp.rates.length).toBeGreaterThanOrEqual(1);
    }
  }, 25_000);

  it('gestiona Perfil Público y Privado Sitto ID (HU 6) sanitizando teléfono privado y switches de privacidad', async () => {
    resetIamPgRateLimiterForTest();
    const suffix = Date.now().toString(36).slice(-5);
    const handle = `prof.test.${suffix}`;
    const viewerHandle = `prof.view.${suffix}`;

    const regRes = await dbRegisterPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Sofía Mendoza',
          handle,
          email: `${handle}@sitto.test.py`,
          password: 'PerfilSeguro#2026PY',
          mode: 'CUENTA_SOLA',
        }),
      })
    );
    expect(regRes.status).toBe(201);
    const ownerCookie = extractSessionCookie(regRes);

    const viewerReg = await dbRegisterPost(
      new NextRequest('http://localhost:3000/api/v1/iam/db-register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Carlos Compañero',
          handle: viewerHandle,
          email: `${viewerHandle}@sitto.test.py`,
          password: 'ViewerSeguro#2026PY',
          mode: 'CUENTA_SOLA',
        }),
      })
    );
    expect(viewerReg.status).toBe(201);
    const viewerCookie = extractSessionCookie(viewerReg);

    try {
      // Actualizar perfil propio con teléfono privado, bio, skills y privacidad estricta
      const patchRes = await iamProfilePatch(
        new NextRequest('http://localhost:3000/api/v1/iam/profile', {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${ownerCookie}`,
          },
          body: JSON.stringify({
            fullName: 'Sofía Mendoza PY',
            bio: 'Product Designer en Asunción.',
            especialidad: 'Producto Digital',
            area: 'Diseño UX',
            zonaPreferida: 'COWORKING',
            horarioHabitual: '09:00 a 18:00',
            skills: ['Figma', 'Design Systems', 'Next.js'],
            phonePrivate: '+595981999111',
            privacySettings: {
              showEmailInProjects: false,
              showZoneInProjects: false,
              showScheduleInProjects: true,
              showBioInDirectory: true,
            },
          }),
        })
      );
      expect(patchRes.status).toBe(200);

      // Perfil propio SÍ incluye phonePrivate y privacySettings
      const myRes = await iamProfileGet(
        new NextRequest('http://localhost:3000/api/v1/iam/profile', {
          headers: { authorization: `Bearer ${ownerCookie}` },
        })
      );
      expect(myRes.status).toBe(200);
      const myJson = (await myRes.json()) as {
        profile: {
          fullName: string;
          phonePrivate: string | null;
          skills: string[];
          privacySettings: { showEmailInProjects: boolean };
        };
      };
      expect(myJson.profile.fullName).toBe('Sofía Mendoza PY');
      expect(myJson.profile.phonePrivate).toBe('+595981999111');
      expect(myJson.profile.skills).toEqual(['Figma', 'Design Systems', 'Next.js']);
      expect(myJson.profile.privacySettings.showEmailInProjects).toBe(false);

      // Perfil público visto por otro usuario NUNCA expone phonePrivate, email ni zona oculta
      const pubRes = await iamPublicProfileGet(
        new NextRequest(`http://localhost:3000/api/v1/iam/profile/${handle}`, {
          headers: { authorization: `Bearer ${viewerCookie}` },
        }),
        { params: { handle } }
      );
      expect(pubRes.status).toBe(200);
      const pubJson = (await pubRes.json()) as {
        profile: Record<string, unknown>;
      };
      expect(pubJson.profile.fullName).toBe('Sofía Mendoza PY');
      expect(pubJson.profile.bio).toBe('Product Designer en Asunción.');
      expect(pubJson.profile.horarioHabitual).toBe('09:00 a 18:00');
      expect(pubJson.profile.email).toBeNull();
      expect(pubJson.profile.zonaPreferida).toBeNull();
      expect('phonePrivate' in pubJson.profile).toBe(false);
      expect('privacySettings' in pubJson.profile).toBe(false);

      // Overview autenticado responde desde PostgreSQL sin errores
      const ovRes = await wsOverviewGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/overview', {
          headers: { authorization: `Bearer ${ownerCookie}` },
        })
      );
      expect(ovRes.status).toBe(200);
      const ovJson = (await ovRes.json()) as {
        ok: boolean;
        overview: { spacesCount: number };
      };
      expect(ovJson.ok).toBe(true);
      expect(ovJson.overview.spacesCount).toBeGreaterThanOrEqual(8);
    } finally {
      const iamCleanup = new Pool({ connectionString: IAM_URL, max: 2 });
      try {
        await iamCleanup.query(
          `DELETE FROM iam_accounts WHERE handle = ANY($1::text[])`,
          [[handle, viewerHandle]]
        );
      } finally {
        await iamCleanup.end();
      }
    }
  }, 25_000);
});
