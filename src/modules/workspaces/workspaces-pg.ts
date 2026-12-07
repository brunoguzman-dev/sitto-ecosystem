// ============================================================================
// SITTO WORKSPACES — SERVICIO POSTGRESQL DEDICADO (sitto_workspaces_db)
// Totalmente desacoplado de sitto_erp_* y sitto_iam_db (solo UUIDs de referencia).
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { buildPgPoolConfig } from '@/lib/pg-ssl';
import {
  SITTO_MANAGED_SPACES,
  mapPublicToAlliedCategory,
  mapPublicToSqlCategory,
  type SittoManagedSpaceProfile,
  type WorkspacePublicCategory,
  type WorkspaceRateType,
} from '@/data/sitto-workspaces-network';

let sharedWorkspacesPool: Pool | null = null;
let schemaBootstrapPromise: Promise<void> | null = null;

function getWorkspacesConnectionString(): string {
  return (
    process.env.WORKSPACES_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_workspaces_db'
  );
}

export function getWorkspacesPgPool(): Pool {
  if (!sharedWorkspacesPool) {
    sharedWorkspacesPool = new Pool({
      ...buildPgPoolConfig(getWorkspacesConnectionString()),
      max: Number(process.env.PG_POOL_MAX ?? 6),
      idleTimeoutMillis: 15_000,
    });
  }
  return sharedWorkspacesPool;
}

async function ensureDatabaseExistsIfMissing(): Promise<void> {
  const cs = getWorkspacesConnectionString();
  let dbName = 'sitto_workspaces_db';
  let adminUrl = cs;
  try {
    const parsed = new URL(cs);
    const rawName = parsed.pathname.replace(/^\/+/, '').trim();
    if (rawName && /^[a-zA-Z0-9_]+$/.test(rawName)) {
      dbName = rawName;
    }
    parsed.pathname = '/postgres';
    adminUrl = parsed.toString();
  } catch {
    return;
  }

  const adminPool = new Pool({
    ...buildPgPoolConfig(adminUrl),
    max: 1,
    idleTimeoutMillis: 5_000,
  });
  try {
    const existsRes = await adminPool.query<{ ok: number }>(
      `SELECT 1 AS ok FROM pg_database WHERE datname = $1`,
      [dbName]
    );
    if (existsRes.rows.length === 0) {
      // CREATE DATABASE no puede correr dentro de una transacción
      await adminPool.query(`CREATE DATABASE "${dbName}"`);
    }
  } finally {
    await adminPool.end();
  }
}

function sqlToPublicCategory(sqlCat: string): WorkspacePublicCategory {
  if (sqlCat === 'COWORKING') return 'COWORKINGS';
  if (sqlCat === 'OFICINA_PRIVADA') return 'OFICINAS_PRIVADAS';
  if (sqlCat === 'CAFETERIA') return 'CAFETERIAS';
  return 'OTROS';
}

export async function seedCatalogSpacesIfEmpty(pool: Pool): Promise<void> {
  for (const sp of SITTO_MANAGED_SPACES) {
    const existing = await pool.query<{ space_id: string }>(
      `SELECT space_id FROM ws_spaces WHERE code = $1 LIMIT 1`,
      [sp.code]
    );

    let spaceId: string;
    if (existing.rows.length > 0) {
      spaceId = String(existing.rows[0].space_id);
    } else {
      spaceId = generateUuidV7();
      await pool.query(
        `INSERT INTO ws_spaces (
           space_id, code, name, category, zone, address, lat, lng,
           hours_label, hours_json, total_seats, wifi_mbps, amenities_json,
           benefit_summary, walk_in_without_wallet, commission_bps, active
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8,
           $9, $10::jsonb, $11, $12, $13::jsonb,
           $14, $15, $16, TRUE
         )
         ON CONFLICT (code) DO NOTHING`,
        [
          spaceId,
          sp.code,
          sp.name,
          mapPublicToSqlCategory(sp.publicCategory),
          sp.zone,
          sp.address,
          sp.geoCoords.lat,
          sp.geoCoords.lng,
          sp.hoursLabel,
          JSON.stringify({ label: sp.hoursLabel, mapCoords: sp.mapCoords }),
          sp.totalSeats,
          sp.wifiMbps,
          JSON.stringify(sp.amenities),
          sp.benefitSummary,
          sp.walkInWithoutWallet,
          sp.commissionBps,
        ]
      );
      const reload = await pool.query<{ space_id: string }>(
        `SELECT space_id FROM ws_spaces WHERE code = $1 LIMIT 1`,
        [sp.code]
      );
      spaceId = String(reload.rows[0]?.space_id ?? spaceId);
    }

    const photoCnt = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM ws_space_photos WHERE space_id = $1`,
      [spaceId]
    );
    if (Number(photoCnt.rows[0]?.cnt ?? 0) === 0) {
      for (let idx = 0; idx < sp.photos.length; idx += 1) {
        const ph = sp.photos[idx];
        await pool.query(
          `INSERT INTO ws_space_photos (photo_id, space_id, url, caption, sort_order, is_cover)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [generateUuidV7(), spaceId, ph.url, ph.caption, idx, idx === 0]
        );
      }
    }

    const rateCnt = await pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM ws_space_rates WHERE space_id = $1`,
      [spaceId]
    );
    if (Number(rateCnt.rows[0]?.cnt ?? 0) === 0) {
      for (const rt of sp.rates) {
        await pool.query(
          `INSERT INTO ws_space_rates (
             rate_id, space_id, rate_type, label, price_pyg, requires_wallet, min_seats, max_seats, active
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE)`,
          [
            generateUuidV7(),
            spaceId,
            rt.rateType,
            rt.label,
            rt.pricePyg,
            rt.requiresWallet,
            rt.minSeats,
            rt.maxSeats,
          ]
        );
      }
    }
  }
}

export async function ensureWorkspacesPgSchema(): Promise<void> {
  if (!schemaBootstrapPromise) {
    schemaBootstrapPromise = (async () => {
      const pool = getWorkspacesPgPool();
      try {
        await pool.query('SELECT 1');
      } catch (err) {
        const pgErr = err as { code?: string };
        if (pgErr?.code === '3D000') {
          await ensureDatabaseExistsIfMissing();
        } else {
          throw err;
        }
      }

      const ddlPath = path.resolve(process.cwd(), 'prisma/sitto_workspaces_schema.sql');
      if (fs.existsSync(ddlPath)) {
        const ddl = fs.readFileSync(ddlPath, 'utf8');
        await pool.query(ddl);
      }

      await seedCatalogSpacesIfEmpty(pool);
    })().catch((err) => {
      schemaBootstrapPromise = null;
      throw err;
    });
  }
  await schemaBootstrapPromise;
}

export async function listCatalogSpacesPg(filter?: {
  category?: WorkspacePublicCategory | 'TODOS';
  search?: string;
  onlyWalkIn?: boolean;
}): Promise<SittoManagedSpaceProfile[]> {
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();

  const [spacesRes, photosRes, ratesRes, occupiedRes] = await Promise.all([
    pool.query<{
      space_id: string;
      code: string;
      name: string;
      category: string;
      zone: string;
      address: string;
      lat: number;
      lng: number;
      hours_label: string;
      hours_json: { mapCoords?: { x: number; y: number } } | null;
      total_seats: number;
      wifi_mbps: number;
      amenities_json: string[] | null;
      benefit_summary: string;
      walk_in_without_wallet: boolean;
      commission_bps: number;
    }>(
      `SELECT space_id, code, name, category, zone, address, lat, lng,
              hours_label, hours_json, total_seats, wifi_mbps, amenities_json,
              benefit_summary, walk_in_without_wallet, commission_bps
       FROM ws_spaces
       WHERE active = TRUE
       ORDER BY name ASC`
    ),
    pool.query<{
      space_id: string;
      url: string;
      caption: string;
      is_cover: boolean;
      sort_order: number;
    }>(
      `SELECT space_id, url, caption, is_cover, sort_order
       FROM ws_space_photos
       ORDER BY sort_order ASC, is_cover DESC`
    ),
    pool.query<{
      rate_id: string;
      space_id: string;
      rate_type: string;
      label: string;
      price_pyg: string;
      requires_wallet: boolean;
      min_seats: number;
      max_seats: number;
    }>(
      `SELECT rate_id, space_id, rate_type, label, price_pyg::text, requires_wallet, min_seats, max_seats
       FROM ws_space_rates
       WHERE active = TRUE
       ORDER BY price_pyg ASC`
    ),
    pool.query<{ space_id: string; seats_used: string }>(
      `SELECT space_id, COALESCE(SUM(seats_count), 0)::text AS seats_used
       FROM ws_reservations
       WHERE scheduled_date = CURRENT_DATE
         AND status IN ('CONFIRMED', 'CHECKED_IN')
       GROUP BY space_id`
    ),
  ]);

  const photosBySpace = new Map<string, Array<{ url: string; caption: string; isCover: boolean }>>();
  for (const p of photosRes.rows) {
    const sid = String(p.space_id);
    const list = photosBySpace.get(sid) ?? [];
    list.push({ url: p.url, caption: p.caption, isCover: p.is_cover });
    photosBySpace.set(sid, list);
  }

  const ratesBySpace = new Map<string, SittoManagedSpaceProfile['rates']>();
  for (const r of ratesRes.rows) {
    const sid = String(r.space_id);
    const list = ratesBySpace.get(sid) ?? [];
    list.push({
      rateId: r.rate_id,
      rateType: r.rate_type as WorkspaceRateType,
      label: r.label,
      pricePyg: Number(r.price_pyg),
      requiresWallet: r.requires_wallet,
      minSeats: Number(r.min_seats),
      maxSeats: Number(r.max_seats),
    });
    ratesBySpace.set(sid, list);
  }

  const usedSeatsMap = new Map<string, number>();
  for (const o of occupiedRes.rows) {
    usedSeatsMap.set(String(o.space_id), Number(o.seats_used));
  }

  const fallbackByCode = new Map(SITTO_MANAGED_SPACES.map((s) => [s.code, s]));

  const out: SittoManagedSpaceProfile[] = spacesRes.rows.map((row) => {
    const sid = String(row.space_id);
    const pubCat = sqlToPublicCategory(row.category);
    const fallback = fallbackByCode.get(row.code);
    const photosRaw = photosBySpace.get(sid) ?? [];
    const coverPhoto =
      photosRaw.find((p) => p.isCover)?.url ??
      photosRaw[0]?.url ??
      fallback?.coverPhotoUrl ??
      '/workspaces/cowork-villa-morra.svg';
    const rates = ratesBySpace.get(sid) ?? fallback?.rates ?? [];
    const primaryPaidRate = rates.find((r) => r.pricePyg > 0) ?? rates[0];
    const usedToday = usedSeatsMap.get(sid) ?? 0;

    return {
      id: fallback?.id ?? sid,
      spaceId: sid,
      code: row.code,
      name: row.name,
      publicCategory: pubCat,
      backendCategory: mapPublicToAlliedCategory(pubCat),
      zone: row.zone,
      address: row.address,
      hoursLabel: row.hours_label,
      totalSeats: Number(row.total_seats),
      availableSeats: Math.max(0, Number(row.total_seats) - usedToday),
      wifiMbps: Number(row.wifi_mbps),
      amenities: Array.isArray(row.amenities_json) ? row.amenities_json : [],
      ratePerPersonPyg: primaryPaidRate?.pricePyg ?? fallback?.ratePerPersonPyg ?? 40000,
      benefitSummary: row.benefit_summary,
      walkInWithoutWallet: Boolean(row.walk_in_without_wallet),
      mapCoords: row.hours_json?.mapCoords ?? fallback?.mapCoords ?? { x: 50, y: 50 },
      geoCoords: { lat: Number(row.lat), lng: Number(row.lng) },
      coverPhotoUrl: coverPhoto,
      photos:
        photosRaw.length > 0
          ? photosRaw.map((p) => ({ url: p.url, caption: p.caption }))
          : fallback?.photos ?? [{ url: coverPhoto, caption: row.name }],
      rates,
      commissionBps: Number(row.commission_bps),
      managedBy: 'SITTO',
    };
  });

  const q = filter?.search?.trim().toLowerCase();
  return out.filter((s) => {
    if (filter?.category && filter.category !== 'TODOS' && s.publicCategory !== filter.category) {
      return false;
    }
    if (filter?.onlyWalkIn && !s.walkInWithoutWallet) return false;
    if (
      q &&
      !s.name.toLowerCase().includes(q) &&
      !s.zone.toLowerCase().includes(q) &&
      !s.address.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });
}

export interface WorkspacesOverviewDto {
  projectsCount: number;
  openTasksCount: number;
  spacesCount: number;
  upcomingReservationsCount: number;
  walletAvailablePyg: number;
}

export async function getWorkspacesOverviewPg(params: {
  sittoAccountId: string;
  orgIds: string[];
}): Promise<WorkspacesOverviewDto> {
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();

  const [projRes, taskRes, spaceRes, rsvRes, walRes] = await Promise.all([
    pool.query<{ cnt: number }>(
      `SELECT COUNT(DISTINCT p.project_id)::int AS cnt
       FROM ws_projects p
       LEFT JOIN ws_project_members m
         ON m.project_id = p.project_id AND m.sitto_account_id = $1
       WHERE p.status = 'ACTIVE'
         AND (
           p.owner_account_id = $1
           OR m.sitto_account_id = $1
           OR ($2::uuid[] IS NOT NULL AND CARDINALITY($2::uuid[]) > 0 AND p.org_id = ANY($2::uuid[]))
         )`,
      [params.sittoAccountId, params.orgIds]
    ),
    pool.query<{ cnt: number }>(
      `SELECT COUNT(DISTINCT t.task_id)::int AS cnt
       FROM ws_tasks t
       JOIN ws_projects p ON p.project_id = t.project_id
       LEFT JOIN ws_project_members m
         ON m.project_id = p.project_id AND m.sitto_account_id = $1
       WHERE t.status <> 'DONE'
         AND p.status = 'ACTIVE'
         AND (
           p.owner_account_id = $1
           OR m.sitto_account_id = $1
         )`,
      [params.sittoAccountId]
    ),
    pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM ws_spaces WHERE active = TRUE`
    ),
    pool.query<{ cnt: number }>(
      `SELECT COUNT(DISTINCT r.reservation_id)::int AS cnt
       FROM ws_reservations r
       LEFT JOIN ws_reservation_attendees a
         ON a.reservation_id = r.reservation_id AND a.sitto_account_id = $1
       WHERE r.scheduled_date >= CURRENT_DATE
         AND r.status IN ('CONFIRMED', 'CHECKED_IN')
         AND (r.booked_by_account_id = $1 OR a.sitto_account_id = $1)`,
      [params.sittoAccountId]
    ),
    pool.query<{ total: string }>(
      `SELECT COALESCE(SUM(balance_available_pyg), 0)::text AS total
       FROM wal_accounts
       WHERE status = 'ACTIVE'
         AND (
           (owner_type = 'USER' AND owner_id = $1)
           OR (owner_type = 'ORGANIZATION' AND $2::uuid[] IS NOT NULL AND CARDINALITY($2::uuid[]) > 0 AND owner_id = ANY($2::uuid[]))
         )`,
      [params.sittoAccountId, params.orgIds]
    ),
  ]);

  return {
    projectsCount: Number(projRes.rows[0]?.cnt ?? 0),
    openTasksCount: Number(taskRes.rows[0]?.cnt ?? 0),
    spacesCount: Number(spaceRes.rows[0]?.cnt ?? 0),
    upcomingReservationsCount: Number(rsvRes.rows[0]?.cnt ?? 0),
    walletAvailablePyg: Number(walRes.rows[0]?.total ?? 0),
  };
}
