// ============================================================================
// SITTO WORKSPACES — SERVICIO POSTGRESQL DEDICADO (sitto_workspaces_db)
// Totalmente desacoplado de sitto_erp_* y sitto_iam_db (solo UUIDs de referencia).
// ============================================================================

import { Pool } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { buildPgPoolConfig } from '@/lib/pg-ssl';
import { validateProductionSecretsOrThrow } from '@/lib/sitto-env';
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
    process.env.WORKSPACES_DATABASE_URL?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_workspaces_db'
  );
}

export function getWorkspacesPgPool(): Pool {
  if (!sharedWorkspacesPool) {
    validateProductionSecretsOrThrow();
    sharedWorkspacesPool = new Pool({
      ...buildPgPoolConfig(getWorkspacesConnectionString()),
      max: Number(process.env.PG_POOL_MAX ?? 5),
      idleTimeoutMillis: 15_000,
      statement_timeout: Number(process.env.PG_STATEMENT_TIMEOUT_MS ?? 5000),
    });
  }
  return sharedWorkspacesPool;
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

export async function ensureWorkspacesPlaneExtendedSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ws_workflows (
      workflow_id         UUID PRIMARY KEY,
      project_id          UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
      name                VARCHAR(100) NOT NULL,
      description         VARCHAR(240) NOT NULL DEFAULT '',
      is_default          BOOLEAN NOT NULL DEFAULT FALSE,
      enforce_transitions BOOLEAN NOT NULL DEFAULT FALSE,
      created_by          UUID NOT NULL,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ws_workflows_project
      ON ws_workflows (project_id, is_default DESC, created_at ASC);

    CREATE TABLE IF NOT EXISTS ws_workflow_transitions (
      transition_id       UUID PRIMARY KEY,
      workflow_id         UUID NOT NULL REFERENCES ws_workflows(workflow_id) ON DELETE CASCADE,
      project_id          UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
      from_column_id      UUID NOT NULL REFERENCES ws_kanban_columns(column_id) ON DELETE CASCADE,
      to_column_id        UUID NOT NULL REFERENCES ws_kanban_columns(column_id) ON DELETE CASCADE,
      label               VARCHAR(80) NOT NULL DEFAULT '',
      allowed_roles_json  JSONB NOT NULL DEFAULT '["ADMIN","LEAD","EDITOR","COLLABORATOR","MEMBER"]'::jsonb,
      require_assignee    BOOLEAN NOT NULL DEFAULT FALSE,
      require_estimate    BOOLEAN NOT NULL DEFAULT FALSE,
      require_comment     BOOLEAN NOT NULL DEFAULT FALSE,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (workflow_id, from_column_id, to_column_id)
    );
    CREATE INDEX IF NOT EXISTS idx_ws_wf_transitions_wf
      ON ws_workflow_transitions (workflow_id, from_column_id);

    CREATE TABLE IF NOT EXISTS ws_work_item_types (
      type_id             UUID PRIMARY KEY,
      project_id          UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
      type_key            VARCHAR(32) NOT NULL,
      name                VARCHAR(80) NOT NULL,
      description         VARCHAR(240) NOT NULL DEFAULT '',
      icon                VARCHAR(32) NOT NULL DEFAULT 'check-square',
      color               VARCHAR(24) NOT NULL DEFAULT '#6E8B14',
      is_default          BOOLEAN NOT NULL DEFAULT FALSE,
      is_epic             BOOLEAN NOT NULL DEFAULT FALSE,
      is_active           BOOLEAN NOT NULL DEFAULT TRUE,
      workflow_id         UUID REFERENCES ws_workflows(workflow_id) ON DELETE SET NULL,
      position            INT NOT NULL DEFAULT 0,
      created_by          UUID NOT NULL,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_work_item_types_proj_key
      ON ws_work_item_types (project_id, LOWER(type_key));
    CREATE INDEX IF NOT EXISTS idx_ws_work_item_types_proj_pos
      ON ws_work_item_types (project_id, is_active, position ASC);

    CREATE TABLE IF NOT EXISTS ws_work_item_type_properties (
      property_id         UUID PRIMARY KEY,
      type_id             UUID NOT NULL REFERENCES ws_work_item_types(type_id) ON DELETE CASCADE,
      project_id          UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
      prop_key            VARCHAR(48) NOT NULL,
      display_name        VARCHAR(80) NOT NULL,
      description         VARCHAR(200) NOT NULL DEFAULT '',
      property_type       VARCHAR(20) NOT NULL
                          CHECK (property_type IN ('TEXT', 'NUMBER', 'SELECT', 'MULTI_SELECT', 'DATE', 'BOOLEAN', 'URL')),
      options_json        JSONB NOT NULL DEFAULT '[]'::jsonb,
      is_required         BOOLEAN NOT NULL DEFAULT FALSE,
      is_active           BOOLEAN NOT NULL DEFAULT TRUE,
      position            INT NOT NULL DEFAULT 0,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_type_props_key
      ON ws_work_item_type_properties (type_id, LOWER(prop_key));

    ALTER TABLE ws_tasks
      ADD COLUMN IF NOT EXISTS work_item_type_id UUID REFERENCES ws_work_item_types(type_id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS estimate_points INT,
      ADD COLUMN IF NOT EXISTS custom_properties_json JSONB NOT NULL DEFAULT '{}'::jsonb;

    ALTER TABLE ws_task_attachments
      ADD COLUMN IF NOT EXISTS original_size_bytes INT,
      ADD COLUMN IF NOT EXISTS content_encoding VARCHAR(16) NOT NULL DEFAULT 'identity';

    CREATE INDEX IF NOT EXISTS idx_ws_tasks_type
      ON ws_tasks (project_id, work_item_type_id)
      WHERE work_item_type_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS ws_task_subscribers (
      task_id             UUID NOT NULL REFERENCES ws_tasks(task_id) ON DELETE CASCADE,
      sitto_account_id    UUID NOT NULL,
      subscribed_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (task_id, sitto_account_id)
    );
    CREATE INDEX IF NOT EXISTS idx_ws_task_subscribers_account
      ON ws_task_subscribers (sitto_account_id, task_id);

    CREATE TABLE IF NOT EXISTS ws_initiatives (
      initiative_id       UUID PRIMARY KEY,
      org_id              UUID,
      owner_account_id    UUID NOT NULL,
      lead_account_id     UUID,
      code                VARCHAR(24) NOT NULL,
      name                VARCHAR(160) NOT NULL,
      description         TEXT NOT NULL DEFAULT '',
      color               VARCHAR(24) NOT NULL DEFAULT '#6E8B14',
      state               VARCHAR(20) NOT NULL DEFAULT 'PLANNED'
                          CHECK (state IN ('DRAFT', 'PLANNED', 'ACTIVE', 'COMPLETED', 'PAUSED', 'CANCELLED')),
      health              VARCHAR(20) NOT NULL DEFAULT 'ON_TRACK'
                          CHECK (health IN ('ON_TRACK', 'AT_RISK', 'OFF_TRACK', 'COMPLETED')),
      start_date          DATE,
      target_date         DATE,
      archived_at         TIMESTAMPTZ,
      version             INT NOT NULL DEFAULT 1,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_initiatives_org_code
      ON ws_initiatives (org_id, LOWER(code)) WHERE org_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_initiatives_owner_code
      ON ws_initiatives (owner_account_id, LOWER(code)) WHERE org_id IS NULL;
    CREATE INDEX IF NOT EXISTS idx_ws_initiatives_scope_upd
      ON ws_initiatives (org_id, owner_account_id, archived_at, updated_at DESC);

    CREATE TABLE IF NOT EXISTS ws_initiative_projects (
      initiative_id       UUID NOT NULL REFERENCES ws_initiatives(initiative_id) ON DELETE CASCADE,
      project_id          UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
      linked_by           UUID NOT NULL,
      linked_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (initiative_id, project_id)
    );
    CREATE INDEX IF NOT EXISTS idx_ws_initiative_projects_project
      ON ws_initiative_projects (project_id);

    CREATE TABLE IF NOT EXISTS ws_initiative_updates (
      update_id             UUID PRIMARY KEY,
      initiative_id         UUID NOT NULL REFERENCES ws_initiatives(initiative_id) ON DELETE CASCADE,
      author_account_id     UUID NOT NULL,
      health                VARCHAR(20) NOT NULL DEFAULT 'ON_TRACK'
                            CHECK (health IN ('ON_TRACK', 'AT_RISK', 'OFF_TRACK', 'COMPLETED')),
      title                 VARCHAR(160) NOT NULL,
      body                  TEXT NOT NULL DEFAULT '',
      progress_snapshot_pct INT NOT NULL DEFAULT 0 CHECK (progress_snapshot_pct BETWEEN 0 AND 100),
      created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ws_initiative_updates_init_created
      ON ws_initiative_updates (initiative_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS ws_dashboards (
      dashboard_id        UUID PRIMARY KEY,
      org_id              UUID,
      owner_account_id    UUID NOT NULL,
      name                VARCHAR(140) NOT NULL,
      description         VARCHAR(240) NOT NULL DEFAULT '',
      visibility          VARCHAR(16) NOT NULL DEFAULT 'WORKSPACE'
                          CHECK (visibility IN ('PRIVATE', 'WORKSPACE')),
      is_default          BOOLEAN NOT NULL DEFAULT FALSE,
      filters_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ws_dashboards_scope
      ON ws_dashboards (org_id, owner_account_id, is_default DESC, created_at ASC);

    CREATE TABLE IF NOT EXISTS ws_dashboard_widgets (
      widget_id           UUID PRIMARY KEY,
      dashboard_id        UUID NOT NULL REFERENCES ws_dashboards(dashboard_id) ON DELETE CASCADE,
      widget_key          VARCHAR(48) NOT NULL,
      title               VARCHAR(120) NOT NULL,
      width_span          SMALLINT NOT NULL DEFAULT 6 CHECK (width_span IN (4, 6, 12)),
      position            INT NOT NULL DEFAULT 0,
      config_json         JSONB NOT NULL DEFAULT '{}'::jsonb,
      is_visible          BOOLEAN NOT NULL DEFAULT TRUE,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ws_dashboard_widgets_dash_pos
      ON ws_dashboard_widgets (dashboard_id, position ASC);

    CREATE TABLE IF NOT EXISTS ws_project_invites (
      project_invite_id  UUID PRIMARY KEY,
      project_id         UUID NOT NULL REFERENCES ws_projects(project_id) ON DELETE CASCADE,
      org_id             UUID,
      token_hash_sha256  CHAR(64) NOT NULL UNIQUE,
      token_hint         VARCHAR(24) NOT NULL,
      target_email       VARCHAR(180),
      target_handle      VARCHAR(32),
      preset_role        VARCHAR(20) NOT NULL DEFAULT 'MEMBER'
                         CHECK (preset_role IN ('ADMIN', 'LEAD', 'EDITOR', 'COLLABORATOR', 'MEMBER', 'VIEWER')),
      status             VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                         CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED')),
      invited_by         UUID NOT NULL,
      expires_at         TIMESTAMPTZ NOT NULL,
      created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ws_project_invites_project
      ON ws_project_invites (project_id, status);
    CREATE INDEX IF NOT EXISTS idx_ws_project_invites_target
      ON ws_project_invites (LOWER(target_email), LOWER(target_handle))
      WHERE status = 'PENDING';

    CREATE INDEX IF NOT EXISTS idx_ws_tasks_col_active_sort
      ON ws_tasks (column_id, sort_order, created_at, task_id)
      WHERE archived_at IS NULL;

    CREATE TABLE IF NOT EXISTS ws_notifications (
      notification_id       UUID PRIMARY KEY,
      recipient_account_id  UUID NOT NULL,
      actor_account_id      UUID,
      actor_name            VARCHAR(120) NOT NULL DEFAULT '',
      actor_handle          VARCHAR(60) NOT NULL DEFAULT '',
      event_type            VARCHAR(32) NOT NULL
                            CHECK (event_type IN ('TASK_ASSIGNED', 'TASK_COMMENT', 'PROJECT_ADDED', 'WORKSPACE_ADDED')),
      title                 VARCHAR(160) NOT NULL,
      body                  VARCHAR(320) NOT NULL DEFAULT '',
      target_url            VARCHAR(280) NOT NULL DEFAULT '/workspaces',
      project_id            UUID,
      task_id               UUID,
      org_id                UUID,
      read_at               TIMESTAMPTZ,
      created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ws_notifications_recipient
      ON ws_notifications (recipient_account_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS ws_push_subscriptions (
      subscription_id       UUID PRIMARY KEY,
      sitto_account_id      UUID NOT NULL,
      endpoint              TEXT NOT NULL UNIQUE,
      p256dh                TEXT NOT NULL,
      auth_secret           TEXT NOT NULL,
      user_agent            VARCHAR(200) NOT NULL DEFAULT '',
      created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ws_push_subscriptions_account
      ON ws_push_subscriptions (sitto_account_id);
  `);
}

export async function ensureWorkspacesPgSchema(): Promise<void> {
  if (!schemaBootstrapPromise) {
    schemaBootstrapPromise = (async () => {
      const pool = getWorkspacesPgPool();
      await pool.query('SELECT 1');
      await ensureWorkspacesPlaneExtendedSchema(pool);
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
