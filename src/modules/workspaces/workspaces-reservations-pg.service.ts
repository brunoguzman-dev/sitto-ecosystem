import type { PoolClient } from 'pg';
import {
  generateUuidV7,
  randomBytes,
  sha256Hex,
  timingSafeEqualStr,
} from '@/iam/crypto';
import {
  getIamPgPool,
  type IamCompanySummaryDto,
} from '@/iam/iam-postgres.service';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import { WorkspacesPgError } from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  holdWalletFundsTx,
  releaseWalletHoldTx,
  settleWalletHoldTx,
  type WalletOwnerType,
} from '@/modules/workspaces/workspaces-wallet-pg.service';

export type ReservationStatus =
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW';

export type AttendeeStatus =
  | 'ASSIGNED'
  | 'CHECKED_IN'
  | 'CHECKED_OUT'
  | 'CANCELLED';

export type WalkInStatus = 'CHECKED_IN' | 'CHECKED_OUT';

export interface ReservationAttendeeDto {
  attendeeId: string;
  reservationId: string;
  sittoAccountId: string | null;
  handle: string | null;
  guestName: string;
  guestEmail: string | null;
  passCode: string;
  qrPayload: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  status: AttendeeStatus;
  createdAt: string;
}

export interface IssuedPassWithPinDto extends ReservationAttendeeDto {
  pin: string;
}

export interface SpaceReservationDto {
  reservationId: string;
  reservationCode: string;
  spaceId: string;
  spaceCode: string;
  spaceName: string;
  spaceZone: string;
  spaceAddress: string;
  rateId: string | null;
  rateLabel: string | null;
  projectId: string | null;
  orgId: string | null;
  bookedByAccountId: string;
  bookedByHandle: string;
  walletId: string;
  walletLabel: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  seatsCount: number;
  totalPyg: number;
  commissionBps: number;
  status: ReservationStatus;
  notes: string | null;
  attendees: ReservationAttendeeDto[];
  canCancel: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CafeWalkInVisitDto {
  visitId: string;
  spaceId: string;
  spaceCode: string;
  spaceName: string;
  spaceZone: string;
  sittoAccountId: string;
  passCode: string;
  qrPayload: string;
  benefitApplied: string;
  consumedRefPyg: number;
  commissionBps: number;
  checkInAt: string;
  checkOutAt: string | null;
  status: WalkInStatus;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

function assertUuid(val: unknown, label = 'ID'): string {
  const s = String(val ?? '').trim();
  if (!UUID_REGEX.test(s)) {
    throw new WorkspacesPgError(
      400,
      'INVALID_UUID',
      `${label} con formato UUID inválido.`
    );
  }
  return s;
}

function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  return String(val ?? new Date().toISOString());
}

function toDateOnly(val: unknown): string {
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val ?? '').slice(0, 10);
}

function toTimeHHMM(val: unknown): string {
  return String(val ?? '').slice(0, 5);
}

function randomHexUpper(byteLen: number): string {
  const bytes = randomBytes(byteLen);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function generateSixDigitPin(): string {
  const bytes = randomBytes(4);
  const n =
    ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  return String(100000 + (n % 900000));
}

function buildQrPayload(passCode: string, reservationCode: string): string {
  return `SITTO-PASS|${passCode}|${reservationCode}`;
}

export function extractPassCode(rawInput: unknown): string {
  const clean = String(rawInput ?? '').trim();
  if (clean.startsWith('SITTO-PASS|')) {
    const parts = clean.split('|');
    if (parts[1]) return parts[1].trim().toUpperCase();
  }
  return clean.toUpperCase();
}

interface RawSpaceRow {
  space_id: string;
  code: string;
  name: string;
  category: string;
  zone: string;
  address: string;
  total_seats: number;
  benefit_summary: string;
  walk_in_without_wallet: boolean;
  commission_bps: number;
  active: boolean;
}

async function resolveActiveSpace(
  runner: { query: PoolClient['query'] },
  spaceIdOrCode: string
): Promise<RawSpaceRow> {
  const raw = String(spaceIdOrCode ?? '').trim();
  if (!raw) {
    throw new WorkspacesPgError(
      422,
      'INVALID_SPACE',
      'Debes indicar el identificador o código del espacio.'
    );
  }
  const byUuid = UUID_REGEX.test(raw);
  const res = await runner.query<RawSpaceRow>(
    byUuid
      ? `SELECT space_id, code, name, category, zone, address, total_seats, benefit_summary, walk_in_without_wallet, commission_bps, active
           FROM ws_spaces WHERE space_id = $1 LIMIT 1`
      : `SELECT space_id, code, name, category, zone, address, total_seats, benefit_summary, walk_in_without_wallet, commission_bps, active
           FROM ws_spaces WHERE UPPER(code) = UPPER($1) LIMIT 1`,
    [raw]
  );

  if (res.rows.length === 0 || !res.rows[0].active) {
    throw new WorkspacesPgError(
      404,
      'SPACE_NOT_FOUND',
      'El espacio solicitado no existe o no está activo.'
    );
  }
  return res.rows[0];
}

async function hydrateIamUsers(
  accountIds: Array<string | null | undefined>
): Promise<Map<string, { handle: string; fullName: string; email: string }>> {
  const unique = Array.from(
    new Set(
      accountIds.filter(
        (id): id is string => typeof id === 'string' && UUID_REGEX.test(id)
      )
    )
  );
  const map = new Map<
    string,
    { handle: string; fullName: string; email: string }
  >();
  if (unique.length === 0) return map;

  const iamPool = getIamPgPool();
  const res = await iamPool.query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
    primary_email: string;
  }>(
    `SELECT sitto_account_id, handle, full_name, primary_email
       FROM iam_accounts
      WHERE sitto_account_id = ANY($1::uuid[])`,
    [unique]
  );
  for (const r of res.rows) {
    map.set(r.sitto_account_id, {
      handle: r.handle,
      fullName: r.full_name,
      email: r.primary_email,
    });
  }
  return map;
}

function isOrgAdmin(
  orgId: string | null | undefined,
  companies: IamCompanySummaryDto[]
): boolean {
  if (!orgId) return false;
  return companies.some(
    (c) =>
      c.orgId === orgId &&
      c.memberStatus !== 'SUSPENDED' &&
      c.roleInCompany === 'ADMIN_CORP'
  );
}

// ============================================================================
// WALK-IN EN CAFETERÍAS SIN WALLET
// ============================================================================

export async function startCafeWalkInVisit(params: {
  spaceIdOrCode: string;
  actorAccountId: string;
}): Promise<CafeWalkInVisitDto> {
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const space = await resolveActiveSpace(wsPool, params.spaceIdOrCode);

  if (!space.walk_in_without_wallet) {
    throw new WorkspacesPgError(
      422,
      'WALKIN_NOT_SUPPORTED',
      'Este espacio requiere reserva previa con Sitto Wallet.'
    );
  }

  const openRes = await wsPool.query<{ visit_id: string }>(
    `SELECT visit_id
       FROM ws_walkin_visits
      WHERE space_id = $1 AND sitto_account_id = $2 AND status = 'CHECKED_IN'
      LIMIT 1`,
    [space.space_id, params.actorAccountId]
  );
  if (openRes.rows.length > 0) {
    throw new WorkspacesPgError(
      409,
      'ALREADY_CHECKED_IN',
      'Ya tienes un check-in walk-in abierto en esta cafetería.'
    );
  }

  const visitId = generateUuidV7();
  const passCode = `WALK-${randomHexUpper(4)}`;
  const benefit =
    space.benefit_summary.trim().slice(0, 200) ||
    'Beneficio Sitto Cafetería Work-Friendly';

  const insertRes = await wsPool.query<{
    visit_id: string;
    space_id: string;
    sitto_account_id: string;
    pass_code: string;
    benefit_applied: string;
    consumed_ref_pyg: string | number;
    commission_bps: number;
    check_in_at: Date | string;
    check_out_at: Date | string | null;
    status: WalkInStatus;
  }>(
    `INSERT INTO ws_walkin_visits (
       visit_id, space_id, sitto_account_id, pass_code, benefit_applied,
       consumed_ref_pyg, commission_bps, status
     ) VALUES ($1, $2, $3, $4, $5, 0, $6, 'CHECKED_IN')
     RETURNING *`,
    [
      visitId,
      space.space_id,
      params.actorAccountId,
      passCode,
      benefit,
      space.commission_bps,
    ]
  );

  const row = insertRes.rows[0];
  return {
    visitId: row.visit_id,
    spaceId: row.space_id,
    spaceCode: space.code,
    spaceName: space.name,
    spaceZone: space.zone,
    sittoAccountId: row.sitto_account_id,
    passCode: row.pass_code,
    qrPayload: `SITTO-WALKIN|${row.pass_code}|${space.code}`,
    benefitApplied: row.benefit_applied,
    consumedRefPyg: Number(row.consumed_ref_pyg ?? 0),
    commissionBps: Number(row.commission_bps),
    checkInAt: toIso(row.check_in_at),
    checkOutAt: row.check_out_at ? toIso(row.check_out_at) : null,
    status: row.status,
  };
}

export async function checkoutCafeWalkInVisit(params: {
  visitId: string;
  actorAccountId: string;
  companies: IamCompanySummaryDto[];
  consumedRefPyg?: number;
}): Promise<CafeWalkInVisitDto> {
  const validVisitId = assertUuid(params.visitId, 'visitId');
  const consumed = Math.trunc(Number(params.consumedRefPyg ?? 0));
  if (!Number.isFinite(consumed) || consumed < 0 || consumed > 50_000_000) {
    throw new WorkspacesPgError(
      422,
      'INVALID_CONSUMPTION',
      'El consumo de referencia debe ser mayor o igual a 0 Gs.'
    );
  }

  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();

  try {
    await client.query('BEGIN');
    const vRes = await client.query<{
      visit_id: string;
      space_id: string;
      sitto_account_id: string;
      pass_code: string;
      benefit_applied: string;
      consumed_ref_pyg: string | number;
      commission_bps: number;
      check_in_at: Date | string;
      check_out_at: Date | string | null;
      status: WalkInStatus;
      space_code: string;
      space_name: string;
      space_zone: string;
    }>(
      `SELECT v.*, s.code AS space_code, s.name AS space_name, s.zone AS space_zone
         FROM ws_walkin_visits v
         JOIN ws_spaces s ON s.space_id = v.space_id
        WHERE v.visit_id = $1
        FOR UPDATE OF v`,
      [validVisitId]
    );
    if (vRes.rows.length === 0) {
      throw new WorkspacesPgError(
        404,
        'WALKIN_NOT_FOUND',
        'Visita walk-in no encontrada.'
      );
    }
    const v = vRes.rows[0];
    const hasAdminCorp = params.companies.some(
      (c) => c.memberStatus !== 'SUSPENDED' && c.roleInCompany === 'ADMIN_CORP'
    );
    if (v.sitto_account_id !== params.actorAccountId && !hasAdminCorp) {
      throw new WorkspacesPgError(
        403,
        'WALKIN_FORBIDDEN',
        'No tienes permiso para cerrar esta visita.'
      );
    }
    if (v.status !== 'CHECKED_IN') {
      throw new WorkspacesPgError(
        409,
        'ALREADY_CHECKED_OUT',
        'Esta visita ya realizó check-out.'
      );
    }

    const upd = await client.query<{
      check_out_at: Date | string;
      consumed_ref_pyg: string | number;
      status: WalkInStatus;
    }>(
      `UPDATE ws_walkin_visits
          SET status = 'CHECKED_OUT',
              consumed_ref_pyg = $2,
              check_out_at = NOW()
        WHERE visit_id = $1
        RETURNING check_out_at, consumed_ref_pyg, status`,
      [validVisitId, consumed]
    );
    await client.query('COMMIT');

    const r = upd.rows[0];
    return {
      visitId: v.visit_id,
      spaceId: v.space_id,
      spaceCode: v.space_code,
      spaceName: v.space_name,
      spaceZone: v.space_zone,
      sittoAccountId: v.sitto_account_id,
      passCode: v.pass_code,
      qrPayload: `SITTO-WALKIN|${v.pass_code}|${v.space_code}`,
      benefitApplied: v.benefit_applied,
      consumedRefPyg: Number(r.consumed_ref_pyg),
      commissionBps: Number(v.commission_bps),
      checkInAt: toIso(v.check_in_at),
      checkOutAt: toIso(r.check_out_at),
      status: r.status,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function listMyWalkInVisits(params: {
  actorAccountId: string;
}): Promise<CafeWalkInVisitDto[]> {
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const res = await wsPool.query<{
    visit_id: string;
    space_id: string;
    sitto_account_id: string;
    pass_code: string;
    benefit_applied: string;
    consumed_ref_pyg: string | number;
    commission_bps: number;
    check_in_at: Date | string;
    check_out_at: Date | string | null;
    status: WalkInStatus;
    space_code: string;
    space_name: string;
    space_zone: string;
  }>(
    `SELECT v.*, s.code AS space_code, s.name AS space_name, s.zone AS space_zone
       FROM ws_walkin_visits v
       JOIN ws_spaces s ON s.space_id = v.space_id
      WHERE v.sitto_account_id = $1
      ORDER BY v.check_in_at DESC
      LIMIT 30`,
    [params.actorAccountId]
  );

  return res.rows.map((v) => ({
    visitId: v.visit_id,
    spaceId: v.space_id,
    spaceCode: v.space_code,
    spaceName: v.space_name,
    spaceZone: v.space_zone,
    sittoAccountId: v.sitto_account_id,
    passCode: v.pass_code,
    qrPayload: `SITTO-WALKIN|${v.pass_code}|${v.space_code}`,
    benefitApplied: v.benefit_applied,
    consumedRefPyg: Number(v.consumed_ref_pyg),
    commissionBps: Number(v.commission_bps),
    checkInAt: toIso(v.check_in_at),
    checkOutAt: v.check_out_at ? toIso(v.check_out_at) : null,
    status: v.status,
  }));
}

// ============================================================================
// RESERVAS NOMINALES + GARANTÍA WALLET + CHECK-IN QR/PIN
// ============================================================================

export interface NominalAttendeeInput {
  sittoAccountId?: string;
  handle?: string;
  guestName?: string;
  guestEmail?: string;
}

async function resolveNormalizedAttendees(params: {
  seatsCount: number;
  attendees?: NominalAttendeeInput[];
  actorAccountId: string;
}): Promise<
  Array<{
    sittoAccountId: string | null;
    guestName: string;
    guestEmail: string | null;
  }>
> {
  const rawList = Array.isArray(params.attendees) ? params.attendees : [];
  const iamPool = getIamPgPool();

  if (rawList.length === 0) {
    if (params.seatsCount !== 1) {
      throw new WorkspacesPgError(
        422,
        'ATTENDEES_COUNT_MISMATCH',
        `Debes nominar exactamente ${params.seatsCount} asistentes para completar la reserva.`
      );
    }
    const selfRes = await iamPool.query<{
      sitto_account_id: string;
      full_name: string;
      primary_email: string;
    }>(
      `SELECT sitto_account_id, full_name, primary_email FROM iam_accounts WHERE sitto_account_id = $1 LIMIT 1`,
      [params.actorAccountId]
    );
    const self = selfRes.rows[0];
    return [
      {
        sittoAccountId: params.actorAccountId,
        guestName: self?.full_name ?? 'Titular de Reserva',
        guestEmail: self?.primary_email ?? null,
      },
    ];
  }

  if (rawList.length !== params.seatsCount) {
    throw new WorkspacesPgError(
      422,
      'ATTENDEES_COUNT_MISMATCH',
      `La cantidad de asistentes (${rawList.length}) debe coincidir con los puestos reservados (${params.seatsCount}).`
    );
  }

  const out: Array<{
    sittoAccountId: string | null;
    guestName: string;
    guestEmail: string | null;
  }> = [];

  for (const item of rawList) {
    const cleanHandle = String(item.handle ?? '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase();
    const cleanAccId = String(item.sittoAccountId ?? '').trim();

    if (cleanAccId || cleanHandle) {
      const res = cleanAccId
        ? await iamPool.query<{
            sitto_account_id: string;
            full_name: string;
            primary_email: string;
          }>(
            `SELECT sitto_account_id, full_name, primary_email FROM iam_accounts WHERE sitto_account_id = $1 AND status <> 'DELETED' LIMIT 1`,
            [assertUuid(cleanAccId, 'attendee.sittoAccountId')]
          )
        : await iamPool.query<{
            sitto_account_id: string;
            full_name: string;
            primary_email: string;
          }>(
            `SELECT sitto_account_id, full_name, primary_email FROM iam_accounts WHERE (LOWER(handle) = $1 OR LOWER(primary_email) = $1) AND status <> 'DELETED' LIMIT 1`,
            [cleanHandle]
          );

      if (res.rows.length === 0) {
        throw new WorkspacesPgError(
          422,
          'ATTENDEE_NOT_FOUND',
          `No se encontró cuenta Sitto ID activa para "${item.handle || item.sittoAccountId}".`
        );
      }
      const a = res.rows[0];
      out.push({
        sittoAccountId: a.sitto_account_id,
        guestName: a.full_name,
        guestEmail: a.primary_email,
      });
    } else {
      const cleanName = String(item.guestName ?? '').trim().slice(0, 150);
      if (cleanName.length < 2) {
        throw new WorkspacesPgError(
          422,
          'INVALID_GUEST_NAME',
          'Cada invitado externo debe incluir nombre y apellido.'
        );
      }
      const cleanEmail = String(item.guestEmail ?? '').trim().slice(0, 180) || null;
      out.push({
        sittoAccountId: null,
        guestName: cleanName,
        guestEmail: cleanEmail,
      });
    }
  }

  return out;
}

async function resolveWalletCanSpend(
  client: PoolClient,
  walletId: string,
  actorAccountId: string,
  companies: IamCompanySummaryDto[]
): Promise<{
  walletId: string;
  ownerType: WalletOwnerType;
  ownerId: string;
  label: string;
}> {
  const validWalletId = assertUuid(walletId, 'walletId');
  const wRes = await client.query<{
    wallet_id: string;
    owner_type: WalletOwnerType;
    owner_id: string;
    label: string;
    status: string;
  }>(
    `SELECT wallet_id, owner_type, owner_id, label, status FROM wal_accounts WHERE wallet_id = $1 LIMIT 1`,
    [validWalletId]
  );

  if (wRes.rows.length === 0) {
    throw new WorkspacesPgError(404, 'WALLET_NOT_FOUND', 'Wallet no encontrado.');
  }
  const w = wRes.rows[0];
  if (w.status !== 'ACTIVE') {
    throw new WorkspacesPgError(
      409,
      'WALLET_FROZEN',
      'El wallet seleccionado no está activo.'
    );
  }

  if (w.owner_type === 'USER') {
    if (w.owner_id !== actorAccountId) {
      throw new WorkspacesPgError(
        403,
        'WALLET_SPEND_FORBIDDEN',
        'No puedes gastar desde la wallet personal de otro usuario.'
      );
    }
  } else if (w.owner_type === 'ORGANIZATION') {
    const comp = companies.find(
      (c) => c.orgId === w.owner_id && c.memberStatus !== 'SUSPENDED'
    );
    if (
      !comp ||
      (comp.roleInCompany !== 'ADMIN_CORP' &&
        comp.roleInCompany !== 'LIDER_EQUIPO')
    ) {
      throw new WorkspacesPgError(
        403,
        'WALLET_SPEND_FORBIDDEN',
        'Solo Admin Corporativo o Líder de Equipo puede reservar con la wallet de empresa.'
      );
    }
  } else if (w.owner_type === 'PROJECT') {
    const pRes = await client.query<{
      org_id: string | null;
      project_role: string | null;
    }>(
      `SELECT p.org_id, pm.project_role
         FROM ws_projects p
    LEFT JOIN ws_project_members pm
           ON pm.project_id = p.project_id AND pm.sitto_account_id = $2
        WHERE p.project_id = $1
        LIMIT 1`,
      [w.owner_id, actorAccountId]
    );
    const p = pRes.rows[0];
    const allowedByProject =
      p?.project_role === 'LEAD' || p?.project_role === 'MEMBER';
    const allowedByOrg = p?.org_id ? isOrgAdmin(p.org_id, companies) : false;
    if (!allowedByProject && !allowedByOrg) {
      throw new WorkspacesPgError(
        403,
        'WALLET_SPEND_FORBIDDEN',
        'No tienes permiso para reservar con la wallet de este proyecto.'
      );
    }
  }

  return {
    walletId: w.wallet_id,
    ownerType: w.owner_type,
    ownerId: w.owner_id,
    label: w.label,
  };
}

async function hydrateReservationDtos(
  reservationIds: string[],
  actorAccountId: string,
  companies: IamCompanySummaryDto[]
): Promise<SpaceReservationDto[]> {
  if (reservationIds.length === 0) return [];
  const wsPool = getWorkspacesPgPool();

  const [rsvRes, attRes] = await Promise.all([
    wsPool.query<{
      reservation_id: string;
      reservation_code: string;
      space_id: string;
      space_code: string;
      space_name: string;
      space_zone: string;
      space_address: string;
      rate_id: string | null;
      rate_label: string | null;
      project_id: string | null;
      org_id: string | null;
      booked_by_account_id: string;
      wallet_id: string;
      wallet_label: string;
      scheduled_date: Date | string;
      start_time: string;
      end_time: string;
      seats_count: number;
      total_pyg: string | number;
      commission_bps: number;
      status: ReservationStatus;
      notes: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `SELECT r.*,
              s.code AS space_code,
              s.name AS space_name,
              s.zone AS space_zone,
              s.address AS space_address,
              sr.label AS rate_label,
              wa.label AS wallet_label
         FROM ws_reservations r
         JOIN ws_spaces s ON s.space_id = r.space_id
    LEFT JOIN ws_space_rates sr ON sr.rate_id = r.rate_id
         JOIN wal_accounts wa ON wa.wallet_id = r.wallet_id
        WHERE r.reservation_id = ANY($1::uuid[])
        ORDER BY r.scheduled_date DESC, r.created_at DESC`,
      [reservationIds]
    ),
    wsPool.query<{
      attendee_id: string;
      reservation_id: string;
      sitto_account_id: string | null;
      guest_name: string;
      guest_email: string | null;
      pass_code: string;
      check_in_at: Date | string | null;
      check_out_at: Date | string | null;
      status: AttendeeStatus;
      created_at: Date | string;
    }>(
      `SELECT attendee_id, reservation_id, sitto_account_id, guest_name, guest_email,
              pass_code, check_in_at, check_out_at, status, created_at
         FROM ws_reservation_attendees
        WHERE reservation_id = ANY($1::uuid[])
        ORDER BY created_at ASC`,
      [reservationIds]
    ),
  ]);

  const userMap = await hydrateIamUsers([
    ...rsvRes.rows.map((r) => r.booked_by_account_id),
    ...attRes.rows.map((a) => a.sitto_account_id),
  ]);

  const codeByReservation = new Map(
    rsvRes.rows.map((r) => [r.reservation_id, r.reservation_code])
  );
  const attendeesByReservation = new Map<string, ReservationAttendeeDto[]>();
  for (const a of attRes.rows) {
    const rCode = codeByReservation.get(a.reservation_id) ?? 'RSV';
    const list = attendeesByReservation.get(a.reservation_id) ?? [];
    list.push({
      attendeeId: a.attendee_id,
      reservationId: a.reservation_id,
      sittoAccountId: a.sitto_account_id,
      handle: a.sitto_account_id
        ? userMap.get(a.sitto_account_id)?.handle ?? null
        : null,
      guestName: a.guest_name,
      guestEmail: a.guest_email,
      passCode: a.pass_code,
      qrPayload: buildQrPayload(a.pass_code, rCode),
      checkInAt: a.check_in_at ? toIso(a.check_in_at) : null,
      checkOutAt: a.check_out_at ? toIso(a.check_out_at) : null,
      status: a.status,
      createdAt: toIso(a.created_at),
    });
    attendeesByReservation.set(a.reservation_id, list);
  }

  return rsvRes.rows.map((r) => ({
    reservationId: r.reservation_id,
    reservationCode: r.reservation_code,
    spaceId: r.space_id,
    spaceCode: r.space_code,
    spaceName: r.space_name,
    spaceZone: r.space_zone,
    spaceAddress: r.space_address,
    rateId: r.rate_id,
    rateLabel: r.rate_label,
    projectId: r.project_id,
    orgId: r.org_id,
    bookedByAccountId: r.booked_by_account_id,
    bookedByHandle:
      userMap.get(r.booked_by_account_id)?.handle ?? 'usuario',
    walletId: r.wallet_id,
    walletLabel: r.wallet_label,
    scheduledDate: toDateOnly(r.scheduled_date),
    startTime: toTimeHHMM(r.start_time),
    endTime: toTimeHHMM(r.end_time),
    seatsCount: Number(r.seats_count),
    totalPyg: Number(r.total_pyg),
    commissionBps: Number(r.commission_bps),
    status: r.status,
    notes: r.notes,
    attendees: attendeesByReservation.get(r.reservation_id) ?? [],
    canCancel:
      r.status === 'CONFIRMED' &&
      (r.booked_by_account_id === actorAccountId ||
        isOrgAdmin(r.org_id, companies)),
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  }));
}

export async function createSpaceReservation(params: {
  spaceIdOrCode: string;
  rateId?: string;
  rateType?: string;
  walletId: string;
  projectId?: string | null;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  seatsCount: number;
  attendees?: NominalAttendeeInput[];
  notes?: string;
  actorAccountId: string;
  companies: IamCompanySummaryDto[];
}): Promise<{
  reservation: SpaceReservationDto;
  issuedPasses: IssuedPassWithPinDto[];
}> {
  const cleanDate = String(params.scheduledDate ?? '').trim();
  if (!DATE_REGEX.test(cleanDate) || Number.isNaN(Date.parse(cleanDate))) {
    throw new WorkspacesPgError(
      422,
      'INVALID_SCHEDULED_DATE',
      'Fecha de reserva inválida. Usa formato YYYY-MM-DD.'
    );
  }

  const startStr = String(params.startTime ?? '').trim();
  const endStr = String(params.endTime ?? '').trim();
  const startMatch = TIME_REGEX.exec(startStr);
  const endMatch = TIME_REGEX.exec(endStr);
  if (!startMatch || !endMatch) {
    throw new WorkspacesPgError(
      422,
      'INVALID_TIME_FORMAT',
      'Horario inválido. Usa formato HH:MM.'
    );
  }
  const startMin = Number(startMatch[1]) * 60 + Number(startMatch[2]);
  const endMin = Number(endMatch[1]) * 60 + Number(endMatch[2]);
  if (endMin <= startMin) {
    throw new WorkspacesPgError(
      422,
      'INVALID_TIME_RANGE',
      'La hora de salida debe ser posterior a la hora de entrada.'
    );
  }
  const durationHours = Math.max(1, Math.ceil((endMin - startMin) / 60));

  const seatsCount = Math.trunc(Number(params.seatsCount ?? 1));
  if (!Number.isFinite(seatsCount) || seatsCount < 1 || seatsCount > 50) {
    throw new WorkspacesPgError(
      422,
      'INVALID_SEATS_COUNT',
      'La cantidad de lugares debe ser un entero entre 1 y 50.'
    );
  }

  const validProjectId =
    params.projectId && String(params.projectId).trim() !== ''
      ? assertUuid(params.projectId, 'projectId')
      : null;

  const normalizedAttendees = await resolveNormalizedAttendees({
    seatsCount,
    attendees: params.attendees,
    actorAccountId: params.actorAccountId,
  });

  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();
  const reservationId = generateUuidV7();
  const reservationCode = `RSV-${randomHexUpper(4)}`;

  const issuedPlainPasses: Array<{
    attendeeId: string;
    sittoAccountId: string | null;
    guestName: string;
    guestEmail: string | null;
    passCode: string;
    pin: string;
    qrPayload: string;
  }> = [];

  try {
    await client.query('BEGIN');

    const space = await resolveActiveSpace(client, params.spaceIdOrCode);
    // Serializa reservas concurrentes por espacio
    await client.query(
      `SELECT space_id FROM ws_spaces WHERE space_id = $1 FOR UPDATE`,
      [space.space_id]
    );

    const rateRes = await client.query<{
      rate_id: string;
      rate_type: string;
      label: string;
      price_pyg: string;
      requires_wallet: boolean;
      min_seats: number;
      max_seats: number;
    }>(
      `SELECT rate_id, rate_type, label, price_pyg::text, requires_wallet, min_seats, max_seats
         FROM ws_space_rates
        WHERE space_id = $1 AND active = TRUE
        ORDER BY requires_wallet DESC, price_pyg ASC`,
      [space.space_id]
    );

    if (rateRes.rows.length === 0) {
      throw new WorkspacesPgError(
        422,
        'NO_RATES_AVAILABLE',
        'El espacio no tiene tarifas activas disponibles para reservar.'
      );
    }

    let chosenRate = rateRes.rows[0];
    if (params.rateId) {
      const validRateId = assertUuid(params.rateId, 'rateId');
      const found = rateRes.rows.find((r) => r.rate_id === validRateId);
      if (!found) {
        throw new WorkspacesPgError(
          422,
          'RATE_NOT_FOUND',
          'La tarifa indicada no pertenece a este espacio.'
        );
      }
      chosenRate = found;
    } else if (params.rateType) {
      const found = rateRes.rows.find((r) => r.rate_type === params.rateType);
      if (!found) {
        throw new WorkspacesPgError(
          422,
          'RATE_NOT_FOUND',
          'Tipo de tarifa no disponible en este espacio.'
        );
      }
      chosenRate = found;
    }

    if (!chosenRate.requires_wallet || Number(chosenRate.price_pyg) <= 0) {
      throw new WorkspacesPgError(
        422,
        'RATE_REQUIRES_WALKIN',
        'Esta tarifa corresponde a beneficio walk-in sin Wallet; usa Check-in Walk-in o selecciona pase pago.'
      );
    }

    if (seatsCount < chosenRate.min_seats || seatsCount > chosenRate.max_seats) {
      throw new WorkspacesPgError(
        422,
        'SEATS_OUT_OF_RATE_RANGE',
        `La tarifa "${chosenRate.label}" admite entre ${chosenRate.min_seats} y ${chosenRate.max_seats} lugares.`
      );
    }

    const occRes = await client.query<{ used: string }>(
      `SELECT COALESCE(SUM(seats_count), 0)::text AS used
         FROM ws_reservations
        WHERE space_id = $1
          AND scheduled_date = $2::date
          AND status IN ('CONFIRMED', 'CHECKED_IN')`,
      [space.space_id, cleanDate]
    );
    const usedSeats = Number(occRes.rows[0]?.used ?? 0);
    if (usedSeats + seatsCount > space.total_seats) {
      throw new WorkspacesPgError(
        409,
        'INSUFFICIENT_SEATS',
        `Capacidad insuficiente para ${cleanDate}. Disponibles: ${Math.max(
          0,
          space.total_seats - usedSeats
        )}.`
      );
    }

    const wallet = await resolveWalletCanSpend(
      client,
      params.walletId,
      params.actorAccountId,
      params.companies
    );

    if (validProjectId) {
      const pMem = await client.query(
        `SELECT 1 FROM ws_project_members WHERE project_id = $1 AND sitto_account_id = $2 LIMIT 1`,
        [validProjectId, params.actorAccountId]
      );
      if (pMem.rows.length === 0) {
        throw new WorkspacesPgError(
          403,
          'PROJECT_FORBIDDEN',
          'No eres miembro del proyecto vinculado a la reserva.'
        );
      }
    }

    const unitPrice = Number(chosenRate.price_pyg);
    const totalPyg =
      chosenRate.rate_type === 'HOUR_ROOM'
        ? unitPrice * durationHours
        : unitPrice * seatsCount;

    await holdWalletFundsTx(client, {
      walletId: wallet.walletId,
      amountPyg: totalPyg,
      actorAccountId: params.actorAccountId,
      refType: 'RESERVATION',
      refId: reservationId,
      idempotencyKey: `rsv-hold:${reservationId}`,
      memo: `Garantía reserva ${reservationCode} · ${space.name}`,
    });

    const reservationOrgId =
      wallet.ownerType === 'ORGANIZATION' ? wallet.ownerId : null;
    const cleanNotes = params.notes
      ? String(params.notes).trim().slice(0, 600)
      : null;

    await client.query(
      `INSERT INTO ws_reservations (
         reservation_id, reservation_code, space_id, rate_id, project_id, org_id,
         booked_by_account_id, wallet_id, scheduled_date, start_time, end_time,
         seats_count, total_pyg, commission_bps, status, notes
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, $10::time, $11::time, $12, $13, $14, 'CONFIRMED', $15)`,
      [
        reservationId,
        reservationCode,
        space.space_id,
        chosenRate.rate_id,
        validProjectId,
        reservationOrgId,
        params.actorAccountId,
        wallet.walletId,
        cleanDate,
        `${startStr}:00`,
        `${endStr}:00`,
        seatsCount,
        totalPyg,
        space.commission_bps,
        cleanNotes,
      ]
    );

    for (const att of normalizedAttendees) {
      const attendeeId = generateUuidV7();
      const passCode = `PASS-${randomHexUpper(4)}`;
      const pinPlain = generateSixDigitPin();
      const pinHash = await sha256Hex(`${passCode}:${pinPlain}`);

      await client.query(
        `INSERT INTO ws_reservation_attendees (
           attendee_id, reservation_id, sitto_account_id, guest_name, guest_email,
           pass_code, pin_hash_sha256, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'ASSIGNED')`,
        [
          attendeeId,
          reservationId,
          att.sittoAccountId,
          att.guestName,
          att.guestEmail,
          passCode,
          pinHash,
        ]
      );

      issuedPlainPasses.push({
        attendeeId,
        sittoAccountId: att.sittoAccountId,
        guestName: att.guestName,
        guestEmail: att.guestEmail,
        passCode,
        pin: pinPlain,
        qrPayload: buildQrPayload(passCode, reservationCode),
      });
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  const [hydrated] = await hydrateReservationDtos(
    [reservationId],
    params.actorAccountId,
    params.companies
  );

  const attById = new Map(
    hydrated.attendees.map((a) => [a.attendeeId, a])
  );

  return {
    reservation: hydrated,
    issuedPasses: issuedPlainPasses.map((p) => ({
      ...(attById.get(p.attendeeId) as ReservationAttendeeDto),
      pin: p.pin,
    })),
  };
}

export async function listMyReservations(params: {
  actorAccountId: string;
  companies: IamCompanySummaryDto[];
}): Promise<SpaceReservationDto[]> {
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const adminOrgIds = params.companies
    .filter((c) => c.memberStatus !== 'SUSPENDED' && c.roleInCompany === 'ADMIN_CORP')
    .map((c) => c.orgId);

  const res = await wsPool.query<{ reservation_id: string }>(
    `SELECT DISTINCT r.reservation_id
       FROM ws_reservations r
  LEFT JOIN ws_reservation_attendees a ON a.reservation_id = r.reservation_id
      WHERE r.booked_by_account_id = $1
         OR a.sitto_account_id = $1
         OR (CARDINALITY($2::uuid[]) > 0 AND r.org_id = ANY($2::uuid[]))
      LIMIT 60`,
    [params.actorAccountId, adminOrgIds]
  );

  return hydrateReservationDtos(
    res.rows.map((r) => r.reservation_id),
    params.actorAccountId,
    params.companies
  );
}

export async function getReservationDetail(params: {
  reservationId: string;
  actorAccountId: string;
  companies: IamCompanySummaryDto[];
}): Promise<SpaceReservationDto> {
  const validId = assertUuid(params.reservationId, 'reservationId');
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();

  const checkRes = await wsPool.query<{
    reservation_id: string;
    booked_by_account_id: string;
    org_id: string | null;
    is_attendee: boolean;
  }>(
    `SELECT r.reservation_id,
            r.booked_by_account_id,
            r.org_id,
            EXISTS (
              SELECT 1 FROM ws_reservation_attendees a
               WHERE a.reservation_id = r.reservation_id AND a.sitto_account_id = $2
            ) AS is_attendee
       FROM ws_reservations r
      WHERE r.reservation_id = $1
      LIMIT 1`,
    [validId, params.actorAccountId]
  );

  if (checkRes.rows.length === 0) {
    throw new WorkspacesPgError(
      404,
      'RESERVATION_NOT_FOUND',
      'La reserva solicitada no existe.'
    );
  }
  const row = checkRes.rows[0];
  if (
    row.booked_by_account_id !== params.actorAccountId &&
    !row.is_attendee &&
    !isOrgAdmin(row.org_id, params.companies)
  ) {
    throw new WorkspacesPgError(
      403,
      'RESERVATION_FORBIDDEN',
      'No tienes permiso para ver esta reserva.'
    );
  }

  const list = await hydrateReservationDtos(
    [validId],
    params.actorAccountId,
    params.companies
  );
  return list[0];
}

export async function cancelSpaceReservation(params: {
  reservationId: string;
  actorAccountId: string;
  companies: IamCompanySummaryDto[];
  reason?: string;
}): Promise<SpaceReservationDto> {
  const validId = assertUuid(params.reservationId, 'reservationId');
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();

  try {
    await client.query('BEGIN');
    const rsvRes = await client.query<{
      reservation_id: string;
      reservation_code: string;
      booked_by_account_id: string;
      org_id: string | null;
      wallet_id: string;
      total_pyg: string | number;
      status: ReservationStatus;
    }>(
      `SELECT reservation_id, reservation_code, booked_by_account_id, org_id, wallet_id, total_pyg, status
         FROM ws_reservations
        WHERE reservation_id = $1
        FOR UPDATE`,
      [validId]
    );

    if (rsvRes.rows.length === 0) {
      throw new WorkspacesPgError(
        404,
        'RESERVATION_NOT_FOUND',
        'Reserva no encontrada.'
      );
    }
    const rsv = rsvRes.rows[0];
    if (
      rsv.booked_by_account_id !== params.actorAccountId &&
      !isOrgAdmin(rsv.org_id, params.companies)
    ) {
      throw new WorkspacesPgError(
        403,
        'RESERVATION_CANCEL_FORBIDDEN',
        'Solo el titular o un Admin Corporativo puede cancelar esta reserva.'
      );
    }

    if (rsv.status !== 'CONFIRMED') {
      throw new WorkspacesPgError(
        409,
        'CANNOT_CANCEL_AFTER_CHECKIN',
        `No es posible cancelar una reserva en estado ${rsv.status}.`
      );
    }

    const attCheck = await client.query<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt
         FROM ws_reservation_attendees
        WHERE reservation_id = $1 AND status IN ('CHECKED_IN', 'CHECKED_OUT')`,
      [validId]
    );
    if (Number(attCheck.rows[0]?.cnt ?? 0) > 0) {
      throw new WorkspacesPgError(
        409,
        'CANNOT_CANCEL_AFTER_CHECKIN',
        'Ya se registró al menos un check-in en esta reserva.'
      );
    }

    await client.query(
      `UPDATE ws_reservations SET status = 'CANCELLED', updated_at = NOW() WHERE reservation_id = $1`,
      [validId]
    );
    await client.query(
      `UPDATE ws_reservation_attendees SET status = 'CANCELLED' WHERE reservation_id = $1`,
      [validId]
    );

    const reasonText = params.reason?.trim() ? ` (${params.reason.trim()})` : '';
    await releaseWalletHoldTx(client, {
      walletId: rsv.wallet_id,
      amountPyg: Number(rsv.total_pyg),
      actorAccountId: params.actorAccountId,
      refType: 'RESERVATION',
      refId: rsv.reservation_id,
      idempotencyKey: `rsv-release:${rsv.reservation_id}`,
      memo: `Garantía liberada reserva ${rsv.reservation_code}${reasonText}`.slice(
        0,
        250
      ),
    });

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  return getReservationDetail({
    reservationId: validId,
    actorAccountId: params.actorAccountId,
    companies: params.companies,
  });
}

export async function checkInReservationAttendee(params: {
  passCode: string;
  pin: string;
  actorAccountId: string;
  companies: IamCompanySummaryDto[];
}): Promise<SpaceReservationDto> {
  const cleanPassCode = extractPassCode(params.passCode);
  const cleanPin = String(params.pin ?? '').trim();
  if (!cleanPassCode || !/^\d{6}$/.test(cleanPin)) {
    throw new WorkspacesPgError(
      422,
      'INVALID_CHECKIN_CREDENTIALS',
      'Ingresa un código de pase válido y su PIN de 6 dígitos.'
    );
  }

  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();
  let targetReservationId = '';

  try {
    await client.query('BEGIN');

    const attRes = await client.query<{
      attendee_id: string;
      reservation_id: string;
      sitto_account_id: string | null;
      pass_code: string;
      pin_hash_sha256: string;
      status: AttendeeStatus;
    }>(
      `SELECT attendee_id, reservation_id, sitto_account_id, pass_code, pin_hash_sha256, status
         FROM ws_reservation_attendees
        WHERE UPPER(pass_code) = $1
        FOR UPDATE`,
      [cleanPassCode]
    );

    if (attRes.rows.length === 0) {
      throw new WorkspacesPgError(
        404,
        'PASS_NOT_FOUND',
        'No existe ningún pase con ese código.'
      );
    }
    const att = attRes.rows[0];
    targetReservationId = att.reservation_id;

    const rsvRes = await client.query<{
      reservation_id: string;
      booked_by_account_id: string;
      org_id: string | null;
      status: ReservationStatus;
    }>(
      `SELECT reservation_id, booked_by_account_id, org_id, status
         FROM ws_reservations
        WHERE reservation_id = $1
        FOR UPDATE`,
      [att.reservation_id]
    );
    const rsv = rsvRes.rows[0];

    const hasPerm =
      att.sitto_account_id === params.actorAccountId ||
      rsv.booked_by_account_id === params.actorAccountId ||
      isOrgAdmin(rsv.org_id, params.companies);
    if (!hasPerm) {
      throw new WorkspacesPgError(
        403,
        'CHECKIN_FORBIDDEN',
        'No tienes permiso para validar el check-in de este pase.'
      );
    }

    if (rsv.status !== 'CONFIRMED' && rsv.status !== 'CHECKED_IN') {
      throw new WorkspacesPgError(
        409,
        'RESERVATION_NOT_ACTIVE',
        `La reserva no acepta check-in en estado ${rsv.status}.`
      );
    }

    if (att.status !== 'ASSIGNED') {
      throw new WorkspacesPgError(
        409,
        'PASS_ALREADY_USED',
        `Este pase ya se encuentra en estado ${att.status}.`
      );
    }

    const candidateHash = await sha256Hex(`${att.pass_code}:${cleanPin}`);
    if (!timingSafeEqualStr(candidateHash, att.pin_hash_sha256)) {
      throw new WorkspacesPgError(
        401,
        'INVALID_PASS_PIN',
        'PIN de acceso incorrecto para este pase.'
      );
    }

    await client.query(
      `UPDATE ws_reservation_attendees
          SET status = 'CHECKED_IN',
              check_in_at = NOW()
        WHERE attendee_id = $1`,
      [att.attendee_id]
    );
    await client.query(
      `UPDATE ws_reservations
          SET status = 'CHECKED_IN',
              updated_at = NOW()
        WHERE reservation_id = $1 AND status = 'CONFIRMED'`,
      [rsv.reservation_id]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  return getReservationDetail({
    reservationId: targetReservationId,
    actorAccountId: params.actorAccountId,
    companies: params.companies,
  });
}

export async function checkOutReservationAttendee(params: {
  passCode?: string;
  attendeeId?: string;
  actorAccountId: string;
  companies: IamCompanySummaryDto[];
}): Promise<SpaceReservationDto> {
  const cleanPassCode = params.passCode ? extractPassCode(params.passCode) : '';
  const cleanAttendeeId = params.attendeeId
    ? assertUuid(params.attendeeId, 'attendeeId')
    : '';
  if (!cleanPassCode && !cleanAttendeeId) {
    throw new WorkspacesPgError(
      422,
      'CHECKOUT_TARGET_REQUIRED',
      'Indica attendeeId o passCode para registrar check-out.'
    );
  }

  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();
  const client = await wsPool.connect();
  let targetReservationId = '';

  try {
    await client.query('BEGIN');

    const attRes = await client.query<{
      attendee_id: string;
      reservation_id: string;
      sitto_account_id: string | null;
      status: AttendeeStatus;
    }>(
      cleanAttendeeId
        ? `SELECT attendee_id, reservation_id, sitto_account_id, status FROM ws_reservation_attendees WHERE attendee_id = $1 FOR UPDATE`
        : `SELECT attendee_id, reservation_id, sitto_account_id, status FROM ws_reservation_attendees WHERE UPPER(pass_code) = $1 FOR UPDATE`,
      [cleanAttendeeId || cleanPassCode]
    );

    if (attRes.rows.length === 0) {
      throw new WorkspacesPgError(
        404,
        'PASS_NOT_FOUND',
        'Pase o asistente no encontrado.'
      );
    }
    const att = attRes.rows[0];
    targetReservationId = att.reservation_id;

    const rsvRes = await client.query<{
      reservation_id: string;
      reservation_code: string;
      booked_by_account_id: string;
      org_id: string | null;
      wallet_id: string;
      total_pyg: string | number;
      status: ReservationStatus;
    }>(
      `SELECT reservation_id, reservation_code, booked_by_account_id, org_id, wallet_id, total_pyg, status
         FROM ws_reservations
        WHERE reservation_id = $1
        FOR UPDATE`,
      [att.reservation_id]
    );
    const rsv = rsvRes.rows[0];

    const hasPerm =
      att.sitto_account_id === params.actorAccountId ||
      rsv.booked_by_account_id === params.actorAccountId ||
      isOrgAdmin(rsv.org_id, params.companies);
    if (!hasPerm) {
      throw new WorkspacesPgError(
        403,
        'CHECKOUT_FORBIDDEN',
        'No tienes permiso para registrar el check-out de este pase.'
      );
    }

    if (att.status !== 'CHECKED_IN') {
      throw new WorkspacesPgError(
        409,
        'NOT_CHECKED_IN',
        `El asistente debe estar en estado CHECKED_IN para realizar check-out (actual: ${att.status}).`
      );
    }

    await client.query(
      `UPDATE ws_reservation_attendees
          SET status = 'CHECKED_OUT',
              check_out_at = NOW()
        WHERE attendee_id = $1`,
      [att.attendee_id]
    );

    const remainingRes = await client.query<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt
         FROM ws_reservation_attendees
        WHERE reservation_id = $1 AND status IN ('ASSIGNED', 'CHECKED_IN')`,
      [rsv.reservation_id]
    );

    if (Number(remainingRes.rows[0]?.cnt ?? 0) === 0) {
      await client.query(
        `UPDATE ws_reservations SET status = 'COMPLETED', updated_at = NOW() WHERE reservation_id = $1`,
        [rsv.reservation_id]
      );
      await settleWalletHoldTx(client, {
        walletId: rsv.wallet_id,
        amountPyg: Number(rsv.total_pyg),
        actorAccountId: params.actorAccountId,
        refType: 'RESERVATION',
        refId: rsv.reservation_id,
        idempotencyKey: `rsv-settle:${rsv.reservation_id}`,
        memo: `Liquidación check-out reserva ${rsv.reservation_code}`.slice(0, 250),
      });
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  return getReservationDetail({
    reservationId: targetReservationId,
    actorAccountId: params.actorAccountId,
    companies: params.companies,
  });
}
