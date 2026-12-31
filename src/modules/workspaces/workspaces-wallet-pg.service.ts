import type { PoolClient } from 'pg';
import { generateUuidV7, sha256Hex } from '@/iam/crypto';
import {
  getIamPgPool,
  type IamCompanySummaryDto,
} from '@/iam/iam-postgres.service';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import { WorkspacesPgError } from '@/modules/workspaces/workspaces-projects-pg.service';

export type WalletOwnerType = 'USER' | 'ORGANIZATION' | 'PROJECT';
export type WalletStatus = 'ACTIVE' | 'FROZEN' | 'CLOSED';
export type LedgerEntryType =
  | 'TOPUP_CREDIT'
  | 'HOLD_LOCK'
  | 'HOLD_SETTLE'
  | 'HOLD_RELEASE'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'ADJUSTMENT';
export type TopupStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface WalletAccountDto {
  walletId: string;
  ownerType: WalletOwnerType;
  ownerId: string;
  label: string;
  currency: 'PYG';
  balanceAvailablePyg: number;
  balanceHeldPyg: number;
  status: WalletStatus;
  version: number;
  canView: boolean;
  canRequestTopup: boolean;
  canApproveTopup: boolean;
  canTransferOut: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WalletLedgerEntryDto {
  entryId: number;
  walletId: string;
  walletLabel?: string;
  walletOwnerType?: WalletOwnerType;
  entryType: LedgerEntryType;
  amountPyg: number;
  balanceAfterPyg: number;
  heldAfterPyg: number;
  refType: string | null;
  refId: string | null;
  idempotencyKey: string | null;
  actorAccountId: string;
  actorHandle: string;
  actorName: string;
  memo: string;
  entryHashSha256: string;
  createdAt: string;
}

export interface WalletLedgerIntegrityDto {
  valid: boolean;
  entriesChecked: number;
  latestHash: string;
  mismatchReason?: string;
}

export interface WalletTopupRequestDto {
  topupId: string;
  walletId: string;
  walletLabel: string;
  walletOwnerType: WalletOwnerType;
  requestedByAccountId: string;
  requestedByHandle: string;
  requestedByName: string;
  amountPyg: number;
  bankReference: string;
  receiptUrl: string | null;
  whatsappUrl: string;
  whatsappNotifiedAt: string | null;
  status: TopupStatus;
  reviewNote: string | null;
  reviewedByAccountId: string | null;
  reviewedByHandle: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface ParaguayBankInstructionsDto {
  bankName: string;
  alias: string;
  accountNumber: string;
  holderName: string;
  ruc: string;
  currency: 'PYG';
  transferChannel: string;
  whatsappNumber: string;
  whatsappDisplay: string;
  supportEmail: string;
  isBankConfigured: boolean;
}

export interface WalletProjectCandidateDto {
  projectId: string;
  code: string;
  name: string;
  orgId: string | null;
  myRole: 'LEAD' | 'MEMBER' | 'VIEWER';
  hasWallet: boolean;
}

export interface WalletDashboardDto {
  wallets: WalletAccountDto[];
  projectCandidates: WalletProjectCandidateDto[];
  recentEntries: WalletLedgerEntryDto[];
  myTopups: WalletTopupRequestDto[];
  pendingReviewTopups: WalletTopupRequestDto[];
  bankInstructions: ParaguayBankInstructionsDto;
  summary: {
    personalAvailablePyg: number;
    corporateAvailablePyg: number;
    projectAvailablePyg: number;
    totalHeldPyg: number;
    pendingTopupCount: number;
  };
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_ENTRY_TYPES: ReadonlySet<LedgerEntryType> =
  new Set<LedgerEntryType>([
    'TOPUP_CREDIT',
    'HOLD_LOCK',
    'HOLD_SETTLE',
    'HOLD_RELEASE',
    'TRANSFER_OUT',
    'TRANSFER_IN',
    'ADJUSTMENT',
  ]);

const MIN_TOPUP_PYG = 10_000;
const MAX_TOPUP_PYG = 500_000_000;

function assertUuid(value: unknown, label = 'ID'): string {
  const s = String(value ?? '').trim();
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

function assertPositiveInt(value: unknown, code = 'INVALID_AMOUNT'): number {
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) {
    throw new WorkspacesPgError(
      422,
      code,
      'El monto en guaraníes debe ser un entero mayor a 0.'
    );
  }
  return n;
}

function sanitizeOptionalReceiptUrl(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  if (trimmed.length > 1500 || /[\s<>"'`]/.test(trimmed)) {
    throw new WorkspacesPgError(
      422,
      'INVALID_RECEIPT_URL',
      'La URL del comprobante contiene caracteres inválidos o excede 1500 caracteres.'
    );
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) {
      throw new WorkspacesPgError(
        422,
        'INVALID_RECEIPT_URL',
        'Rutas protocol-relative no permitidas en el comprobante.'
      );
    }
    return trimmed;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new WorkspacesPgError(
      422,
      'INVALID_RECEIPT_URL',
      'URL de comprobante inválida. Use https://, http:// o una ruta interna (/...).'
    );
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new WorkspacesPgError(
      422,
      'UNSAFE_RECEIPT_PROTOCOL',
      'El comprobante solo admite enlaces http://, https:// o rutas internas.'
    );
  }
  return parsed.toString();
}

export const SITTO_WALLET_SUPPORT_EMAIL = 'sittoadministracion@gmail.com';

export function getParaguayTopupInstructions(): ParaguayBankInstructionsDto {
  const isStrictProd =
    process.env.NODE_ENV === 'production' && process.env.VITEST !== 'true';
  const envBank = process.env.SITTO_PY_BANK_NAME?.trim() || '';
  const envAlias = process.env.SITTO_PY_BANK_ALIAS?.trim() || '';
  const envAcct = process.env.SITTO_PY_BANK_ACCOUNT?.trim() || '';
  const envHolder = process.env.SITTO_PY_BANK_HOLDER?.trim() || '';
  const envRuc = process.env.SITTO_PY_BANK_RUC?.trim() || '';

  const hasProdBankEnv = Boolean(envAlias && envAcct);
  const isBankConfigured = isStrictProd ? hasProdBankEnv : true;

  const bankName = envBank || (isStrictProd ? '' : 'Banco Itaú Paraguay S.A.');
  const alias = envAlias || (isStrictProd ? '' : 'sitto.py');
  const accountNumber = envAcct || (isStrictProd ? '' : '700-452819-0');
  const holderName = envHolder || (isStrictProd ? '' : 'Sitto Paraguay S.A.');
  const ruc = envRuc || (isStrictProd ? '' : '80123456-7');

  return {
    bankName,
    alias,
    accountNumber,
    holderName,
    ruc,
    currency: 'PYG',
    transferChannel: 'SIPAP 24/7 / Alias Bancario Paraguay',
    whatsappNumber: '',
    whatsappDisplay: SITTO_WALLET_SUPPORT_EMAIL,
    supportEmail: SITTO_WALLET_SUPPORT_EMAIL,
    isBankConfigured,
  };
}

export function buildTopupSupportMailtoUrl(params: {
  topupId: string;
  walletLabel: string;
  requesterHandle: string;
  amountPyg: number;
  bankReference: string;
  receiptUrl?: string | null;
}): string {
  const shortCode = params.topupId.slice(0, 8).toUpperCase();
  const formattedPyg = new Intl.NumberFormat('es-PY').format(params.amountPyg);
  const subject = `Comprobante de recarga Sitto Wallet #${shortCode} (@${params.requesterHandle})`;
  const lines = [
    `Hola equipo Sitto Wallet Paraguay, envío comprobante de recarga:`,
    `- Código: #${shortCode}`,
    `- Wallet: ${params.walletLabel}`,
    `- Solicitante: @${params.requesterHandle}`,
    `- Monto: Gs. ${formattedPyg}`,
    `- Referencia SIPAP/Banco: ${params.bankReference}`,
  ];
  if (params.receiptUrl) {
    lines.push(`- Comprobante: ${params.receiptUrl}`);
  }
  return `mailto:${SITTO_WALLET_SUPPORT_EMAIL}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(lines.join('\n'))}`;
}

export const buildTopupWhatsAppUrl = buildTopupSupportMailtoUrl;

export function buildLedgerHashPayload(input: {
  prevHash: string;
  walletId: string;
  entryType: LedgerEntryType;
  amountPyg: number;
  balanceAfterPyg: number;
  heldAfterPyg: number;
  refType?: string | null;
  refId?: string | null;
  actorAccountId: string;
  memo: string;
}): string {
  return `${input.prevHash}|${input.walletId}|${input.entryType}|${input.amountPyg}|${input.balanceAfterPyg}|${input.heldAfterPyg}|${input.refType ?? ''}|${input.refId ?? ''}|${input.actorAccountId}|${input.memo}`;
}

interface RawWalletRow {
  wallet_id: string;
  owner_type: WalletOwnerType;
  owner_id: string;
  label: string;
  currency: string;
  balance_available_pyg: string | number;
  balance_held_pyg: string | number;
  status: WalletStatus;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawLedgerRow {
  entry_id: string | number;
  wallet_id: string;
  entry_type: LedgerEntryType;
  amount_pyg: string | number;
  balance_after_pyg: string | number;
  held_after_pyg: string | number;
  ref_type: string | null;
  ref_id: string | null;
  idempotency_key: string | null;
  actor_account_id: string;
  memo: string;
  entry_hash_sha256: string;
  created_at: Date | string;
}

interface RawTopupRow {
  topup_id: string;
  wallet_id: string;
  requested_by_account_id: string;
  amount_pyg: string | number;
  bank_reference: string;
  receipt_url: string | null;
  whatsapp_notified_at: Date | string | null;
  status: TopupStatus;
  review_note: string | null;
  reviewed_by_account_id: string | null;
  reviewed_at: Date | string | null;
  created_at: Date | string;
}

interface WalletAccess {
  canView: boolean;
  canRequestTopup: boolean;
  canApproveTopup: boolean;
  canTransferOut: boolean;
}

async function hydrateIamHandles(
  accountIds: Array<string | null | undefined>
): Promise<Map<string, { handle: string; fullName: string }>> {
  const unique = Array.from(
    new Set(
      accountIds.filter(
        (id): id is string => typeof id === 'string' && UUID_REGEX.test(id)
      )
    )
  );
  const map = new Map<string, { handle: string; fullName: string }>();
  if (unique.length === 0) return map;

  const iamPool = getIamPgPool();
  const res = await iamPool.query<{
    sitto_account_id: string;
    handle: string;
    full_name: string;
  }>(
    `SELECT sitto_account_id, handle, full_name
       FROM iam_accounts
      WHERE sitto_account_id = ANY($1::uuid[])`,
    [unique]
  );
  for (const r of res.rows) {
    map.set(r.sitto_account_id, {
      handle: r.handle,
      fullName: r.full_name,
    });
  }
  return map;
}

function hasActiveCorpAdminRole(companies: IamCompanySummaryDto[]): boolean {
  return companies.some(
    (c) => c.memberStatus !== 'SUSPENDED' && c.roleInCompany === 'ADMIN_CORP'
  );
}

function isPlatformOperatorAccount(accountId: string): boolean {
  const raw = process.env.SITTO_PLATFORM_OPERATORS ?? '';
  if (!raw.trim()) return false;
  const target = accountId.trim().toLowerCase();
  return raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .includes(target);
}

async function resolveWalletAccess(
  wallet: Pick<RawWalletRow, 'owner_type' | 'owner_id'>,
  actorAccountId: string,
  companies: IamCompanySummaryDto[],
  client?: PoolClient
): Promise<WalletAccess> {
  if (wallet.owner_type === 'USER') {
    const isOwner = wallet.owner_id === actorAccountId;
    return {
      canView: isOwner,
      canRequestTopup: isOwner,
      // SEC-06: solo operadores de plataforma verificados pueden aprobar recargas USER
      canApproveTopup: isPlatformOperatorAccount(actorAccountId),
      canTransferOut: isOwner,
    };
  }

  const isGlobalCorpAdmin = hasActiveCorpAdminRole(companies);

  if (wallet.owner_type === 'ORGANIZATION') {
    const company = companies.find(
      (c) => c.orgId === wallet.owner_id && c.memberStatus !== 'SUSPENDED'
    );
    if (!company) {
      return {
        canView: false,
        canRequestTopup: false,
        canApproveTopup: false,
        canTransferOut: false,
      };
    }
    const isAdmin = company.roleInCompany === 'ADMIN_CORP';
    const isLeader = company.roleInCompany === 'LIDER_EQUIPO';
    return {
      canView: true,
      canRequestTopup: isAdmin || isLeader,
      // SEC: solo operadores verificados de plataforma pueden acreditar recargas bancarias
      canApproveTopup: isPlatformOperatorAccount(actorAccountId),
      canTransferOut: isAdmin,
    };
  }

  // PROJECT
  const runner = client ?? getWorkspacesPgPool();
  const projRes = await runner.query<{
    org_id: string | null;
    project_role: 'LEAD' | 'MEMBER' | 'VIEWER' | null;
  }>(
    `SELECT p.org_id, pm.project_role
       FROM ws_projects p
  LEFT JOIN ws_project_members pm
         ON pm.project_id = p.project_id
        AND pm.sitto_account_id = $2
      WHERE p.project_id = $1
      LIMIT 1`,
    [wallet.owner_id, actorAccountId]
  );

  if (projRes.rows.length === 0) {
    return {
      canView: false,
      canRequestTopup: false,
      canApproveTopup: false,
      canTransferOut: false,
    };
  }

  const { org_id: projOrgId, project_role: projRole } = projRes.rows[0];
  const orgMembership = projOrgId
    ? companies.find(
        (c) => c.orgId === projOrgId && c.memberStatus !== 'SUSPENDED'
      )
    : undefined;
  const isOrgAdmin = orgMembership?.roleInCompany === 'ADMIN_CORP';
  const isLead = projRole === 'LEAD';

  return {
    canView: projRole !== null || isOrgAdmin,
    canRequestTopup: isLead || isOrgAdmin,
    // SEC: solo operadores verificados de plataforma pueden acreditar recargas bancarias
    canApproveTopup: isPlatformOperatorAccount(actorAccountId),
    canTransferOut: isLead || isOrgAdmin,
  };
}

function mapWalletRow(
  row: RawWalletRow,
  access: WalletAccess
): WalletAccountDto {
  return {
    walletId: row.wallet_id,
    ownerType: row.owner_type,
    ownerId: row.owner_id,
    label: row.label,
    currency: 'PYG',
    balanceAvailablePyg: Number(row.balance_available_pyg ?? 0),
    balanceHeldPyg: Number(row.balance_held_pyg ?? 0),
    status: row.status,
    version: Number(row.version ?? 1),
    canView: access.canView,
    canRequestTopup: access.canRequestTopup,
    canApproveTopup: access.canApproveTopup,
    canTransferOut: access.canTransferOut,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapLedgerRow(
  row: RawLedgerRow,
  handles: Map<string, { handle: string; fullName: string }>,
  walletMeta?: { label?: string; ownerType?: WalletOwnerType }
): WalletLedgerEntryDto {
  const actor = handles.get(row.actor_account_id);
  return {
    entryId: Number(row.entry_id),
    walletId: row.wallet_id,
    walletLabel: walletMeta?.label,
    walletOwnerType: walletMeta?.ownerType,
    entryType: row.entry_type,
    amountPyg: Number(row.amount_pyg),
    balanceAfterPyg: Number(row.balance_after_pyg),
    heldAfterPyg: Number(row.held_after_pyg),
    refType: row.ref_type,
    refId: row.ref_id,
    idempotencyKey: row.idempotency_key,
    actorAccountId: row.actor_account_id,
    actorHandle: actor?.handle ?? 'usuario',
    actorName: actor?.fullName ?? 'Usuario Sitto',
    memo: row.memo,
    entryHashSha256: row.entry_hash_sha256,
    createdAt: toIso(row.created_at),
  };
}

async function ensureWalletByOwner(params: {
  ownerType: WalletOwnerType;
  ownerId: string;
  label: string;
  client?: PoolClient;
}): Promise<RawWalletRow> {
  await ensureWorkspacesPgSchema();
  const runner = params.client ?? getWorkspacesPgPool();
  const walletId = generateUuidV7();
  const cleanLabel = params.label.trim().slice(0, 120) || 'Sitto Wallet';

  await runner.query(
    `INSERT INTO wal_accounts (
       wallet_id, owner_type, owner_id, label, currency, balance_available_pyg, balance_held_pyg, status
     ) VALUES ($1, $2, $3, $4, 'PYG', 0, 0, 'ACTIVE')
     ON CONFLICT (owner_type, owner_id) DO NOTHING`,
    [walletId, params.ownerType, params.ownerId, cleanLabel]
  );

  const res = await runner.query<RawWalletRow>(
    `SELECT * FROM wal_accounts WHERE owner_type = $1 AND owner_id = $2 LIMIT 1`,
    [params.ownerType, params.ownerId]
  );
  if (res.rows.length === 0) {
    throw new WorkspacesPgError(
      500,
      'WALLET_PROVISION_FAILED',
      'No se pudo aprovisionar la cuenta Sitto Wallet.'
    );
  }
  return res.rows[0];
}

export async function ensurePersonalWallet(
  sittoAccountId: string,
  handle: string
): Promise<WalletAccountDto> {
  const validId = assertUuid(sittoAccountId, 'sittoAccountId');
  const cleanHandle = String(handle ?? '').trim().replace(/^@+/, '');
  const row = await ensureWalletByOwner({
    ownerType: 'USER',
    ownerId: validId,
    label: cleanHandle ? `Wallet Personal · @${cleanHandle}` : 'Wallet Personal',
  });
  return mapWalletRow(row, {
    canView: true,
    canRequestTopup: true,
    canApproveTopup: false,
    canTransferOut: true,
  });
}

export async function ensureOrganizationWallet(
  orgId: string,
  legalName: string
): Promise<WalletAccountDto> {
  const validOrgId = assertUuid(orgId, 'orgId');
  const row = await ensureWalletByOwner({
    ownerType: 'ORGANIZATION',
    ownerId: validOrgId,
    label: `Wallet Corp · ${legalName}`,
  });
  return mapWalletRow(row, {
    canView: true,
    canRequestTopup: true,
    canApproveTopup: true,
    canTransferOut: true,
  });
}

export async function ensureProjectWallet(params: {
  projectId: string;
  actorAccountId: string;
  companies: IamCompanySummaryDto[];
}): Promise<WalletAccountDto> {
  const validProjectId = assertUuid(params.projectId, 'projectId');
  await ensureWorkspacesPgSchema();
  const wsPool = getWorkspacesPgPool();

  const projRes = await wsPool.query<{
    project_id: string;
    code: string;
    name: string;
    org_id: string | null;
    project_role: 'LEAD' | 'MEMBER' | 'VIEWER' | null;
  }>(
    `SELECT p.project_id, p.code, p.name, p.org_id, pm.project_role
       FROM ws_projects p
  LEFT JOIN ws_project_members pm
         ON pm.project_id = p.project_id
        AND pm.sitto_account_id = $2
      WHERE p.project_id = $1
      LIMIT 1`,
    [validProjectId, params.actorAccountId]
  );

  if (projRes.rows.length === 0) {
    throw new WorkspacesPgError(
      404,
      'PROJECT_NOT_FOUND',
      'El proyecto indicado no existe.'
    );
  }

  const p = projRes.rows[0];
  const isOrgAdmin =
    p.org_id !== null &&
    params.companies.some(
      (c) =>
        c.orgId === p.org_id &&
        c.memberStatus !== 'SUSPENDED' &&
        c.roleInCompany === 'ADMIN_CORP'
    );
  if (p.project_role !== 'LEAD' && !isOrgAdmin) {
    throw new WorkspacesPgError(
      403,
      'PROJECT_WALLET_FORBIDDEN',
      'Solo un Líder del proyecto o Admin Corporativo puede habilitar su wallet.'
    );
  }

  const row = await ensureWalletByOwner({
    ownerType: 'PROJECT',
    ownerId: validProjectId,
    label: `Wallet Proyecto · ${p.code}`,
  });
  const access = await resolveWalletAccess(
    row,
    params.actorAccountId,
    params.companies
  );
  return mapWalletRow(row, access);
}

export async function postLedgerEntryTx(
  client: PoolClient,
  params: {
    walletId: string;
    entryType: LedgerEntryType;
    amountPyg: number;
    actorAccountId: string;
    memo: string;
    refType?: string | null;
    refId?: string | null;
    idempotencyKey?: string | null;
  }
): Promise<RawLedgerRow> {
  const validWalletId = assertUuid(params.walletId, 'walletId');
  const amount = assertPositiveInt(params.amountPyg);
  if (!VALID_ENTRY_TYPES.has(params.entryType)) {
    throw new WorkspacesPgError(
      422,
      'INVALID_ENTRY_TYPE',
      'Tipo de movimiento ledger inválido.'
    );
  }

  const walletRes = await client.query<RawWalletRow>(
    `SELECT * FROM wal_accounts WHERE wallet_id = $1 FOR UPDATE`,
    [validWalletId]
  );
  if (walletRes.rows.length === 0) {
    throw new WorkspacesPgError(
      404,
      'WALLET_NOT_FOUND',
      'La cuenta Sitto Wallet especificada no existe.'
    );
  }
  const wallet = walletRes.rows[0];
  if (wallet.status !== 'ACTIVE') {
    throw new WorkspacesPgError(
      409,
      'WALLET_FROZEN',
      'Esta cuenta Sitto Wallet no se encuentra activa.'
    );
  }

  const cleanIdempotency = params.idempotencyKey?.trim() || null;
  if (cleanIdempotency) {
    const existingRes = await client.query<RawLedgerRow>(
      `SELECT * FROM wal_ledger_entries WHERE idempotency_key = $1 LIMIT 1`,
      [cleanIdempotency]
    );
    if (existingRes.rows.length > 0) {
      const existing = existingRes.rows[0];
      if (existing.wallet_id !== validWalletId) {
        throw new WorkspacesPgError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'La clave de idempotencia ya fue utilizada en otra cuenta.'
        );
      }
      return existing;
    }
  }

  const currentAvail = Number(wallet.balance_available_pyg);
  const currentHeld = Number(wallet.balance_held_pyg);
  let nextAvail = currentAvail;
  let nextHeld = currentHeld;

  switch (params.entryType) {
    case 'TOPUP_CREDIT':
    case 'TRANSFER_IN':
    case 'ADJUSTMENT':
      nextAvail = currentAvail + amount;
      break;
    case 'HOLD_LOCK':
      if (currentAvail < amount) {
        throw new WorkspacesPgError(
          409,
          'INSUFFICIENT_FUNDS',
          'Saldo disponible insuficiente para retener en garantía.'
        );
      }
      nextAvail = currentAvail - amount;
      nextHeld = currentHeld + amount;
      break;
    case 'HOLD_SETTLE':
      if (currentHeld < amount) {
        throw new WorkspacesPgError(
          409,
          'INSUFFICIENT_HELD_FUNDS',
          'Saldo retenido insuficiente para liquidar la reserva.'
        );
      }
      nextHeld = currentHeld - amount;
      break;
    case 'HOLD_RELEASE':
      if (currentHeld < amount) {
        throw new WorkspacesPgError(
          409,
          'INSUFFICIENT_HELD_FUNDS',
          'Saldo retenido insuficiente para liberar la garantía.'
        );
      }
      nextHeld = currentHeld - amount;
      nextAvail = currentAvail + amount;
      break;
    case 'TRANSFER_OUT':
      if (currentAvail < amount) {
        throw new WorkspacesPgError(
          409,
          'INSUFFICIENT_FUNDS',
          'Saldo disponible insuficiente para realizar la transferencia.'
        );
      }
      nextAvail = currentAvail - amount;
      break;
  }

  const prevRes = await client.query<{ entry_hash_sha256: string }>(
    `SELECT entry_hash_sha256
       FROM wal_ledger_entries
      WHERE wallet_id = $1
      ORDER BY entry_id DESC
      LIMIT 1`,
    [validWalletId]
  );
  const prevHash = prevRes.rows[0]?.entry_hash_sha256 ?? 'GENESIS';
  const cleanMemo =
    String(params.memo ?? '').trim().slice(0, 250) || 'Movimiento Sitto Wallet';
  const cleanRefType = params.refType?.trim().slice(0, 40) || null;
  const cleanRefId = params.refId?.trim().slice(0, 64) || null;

  const entryHash = await sha256Hex(
    buildLedgerHashPayload({
      prevHash,
      walletId: validWalletId,
      entryType: params.entryType,
      amountPyg: amount,
      balanceAfterPyg: nextAvail,
      heldAfterPyg: nextHeld,
      refType: cleanRefType,
      refId: cleanRefId,
      actorAccountId: params.actorAccountId,
      memo: cleanMemo,
    })
  );

  await client.query(
    `UPDATE wal_accounts
        SET balance_available_pyg = $2,
            balance_held_pyg = $3,
            version = version + 1,
            updated_at = NOW()
      WHERE wallet_id = $1`,
    [validWalletId, nextAvail, nextHeld]
  );

  const insertRes = await client.query<RawLedgerRow>(
    `INSERT INTO wal_ledger_entries (
       wallet_id, entry_type, amount_pyg, balance_after_pyg, held_after_pyg,
       ref_type, ref_id, idempotency_key, actor_account_id, memo, entry_hash_sha256
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING *`,
    [
      validWalletId,
      params.entryType,
      amount,
      nextAvail,
      nextHeld,
      cleanRefType,
      cleanRefId,
      cleanIdempotency,
      params.actorAccountId,
      cleanMemo,
      entryHash,
    ]
  );

  return insertRes.rows[0];
}

export async function holdWalletFundsTx(
  client: PoolClient,
  params: {
    walletId: string;
    amountPyg: number;
    actorAccountId: string;
    memo: string;
    refType?: string;
    refId?: string;
    idempotencyKey?: string;
  }
): Promise<RawLedgerRow> {
  return postLedgerEntryTx(client, {
    ...params,
    entryType: 'HOLD_LOCK',
  });
}

export async function settleWalletHoldTx(
  client: PoolClient,
  params: {
    walletId: string;
    amountPyg: number;
    actorAccountId: string;
    memo: string;
    refType?: string;
    refId?: string;
    idempotencyKey?: string;
  }
): Promise<RawLedgerRow> {
  return postLedgerEntryTx(client, {
    ...params,
    entryType: 'HOLD_SETTLE',
  });
}

export async function releaseWalletHoldTx(
  client: PoolClient,
  params: {
    walletId: string;
    amountPyg: number;
    actorAccountId: string;
    memo: string;
    refType?: string;
    refId?: string;
    idempotencyKey?: string;
  }
): Promise<RawLedgerRow> {
  return postLedgerEntryTx(client, {
    ...params,
    entryType: 'HOLD_RELEASE',
  });
}

async function runWalletTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function holdWalletFunds(params: {
  walletId: string;
  amountPyg: number;
  actorAccountId: string;
  memo: string;
  refType?: string;
  refId?: string;
  idempotencyKey?: string;
}): Promise<WalletLedgerEntryDto> {
  const row = await runWalletTx((client) => holdWalletFundsTx(client, params));
  const handles = await hydrateIamHandles([row.actor_account_id]);
  return mapLedgerRow(row, handles);
}

export async function settleWalletHold(params: {
  walletId: string;
  amountPyg: number;
  actorAccountId: string;
  memo: string;
  refType?: string;
  refId?: string;
  idempotencyKey?: string;
}): Promise<WalletLedgerEntryDto> {
  const row = await runWalletTx((client) => settleWalletHoldTx(client, params));
  const handles = await hydrateIamHandles([row.actor_account_id]);
  return mapLedgerRow(row, handles);
}

export async function releaseWalletHold(params: {
  walletId: string;
  amountPyg: number;
  actorAccountId: string;
  memo: string;
  refType?: string;
  refId?: string;
  idempotencyKey?: string;
}): Promise<WalletLedgerEntryDto> {
  const row = await runWalletTx((client) => releaseWalletHoldTx(client, params));
  const handles = await hydrateIamHandles([row.actor_account_id]);
  return mapLedgerRow(row, handles);
}

export async function verifyWalletLedgerIntegrity(
  walletId: string
): Promise<WalletLedgerIntegrityDto> {
  const validWalletId = assertUuid(walletId, 'walletId');
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();

  const [accRes, entriesRes] = await Promise.all([
    pool.query<{
      balance_available_pyg: string | number;
      balance_held_pyg: string | number;
    }>(
      `SELECT balance_available_pyg, balance_held_pyg FROM wal_accounts WHERE wallet_id = $1 LIMIT 1`,
      [validWalletId]
    ),
    pool.query<RawLedgerRow>(
      `SELECT * FROM wal_ledger_entries WHERE wallet_id = $1 ORDER BY entry_id ASC`,
      [validWalletId]
    ),
  ]);

  if (accRes.rows.length === 0) {
    throw new WorkspacesPgError(404, 'WALLET_NOT_FOUND', 'Wallet no encontrado.');
  }

  const account = accRes.rows[0];
  const currentAvail = Number(account.balance_available_pyg);
  const currentHeld = Number(account.balance_held_pyg);

  if (entriesRes.rows.length === 0) {
    const valid = currentAvail === 0 && currentHeld === 0;
    return {
      valid,
      entriesChecked: 0,
      latestHash: 'GENESIS',
      mismatchReason: valid
        ? undefined
        : 'Saldo en cuenta sin movimientos en el libro mayor.',
    };
  }

  let prevHash = 'GENESIS';
  for (const row of entriesRes.rows) {
    const expectedHash = await sha256Hex(
      buildLedgerHashPayload({
        prevHash,
        walletId: row.wallet_id,
        entryType: row.entry_type,
        amountPyg: Number(row.amount_pyg),
        balanceAfterPyg: Number(row.balance_after_pyg),
        heldAfterPyg: Number(row.held_after_pyg),
        refType: row.ref_type,
        refId: row.ref_id,
        actorAccountId: row.actor_account_id,
        memo: row.memo,
      })
    );
    if (expectedHash !== row.entry_hash_sha256) {
      return {
        valid: false,
        entriesChecked: entriesRes.rows.length,
        latestHash: row.entry_hash_sha256,
        mismatchReason: `Desajuste criptográfico en asiento #${row.entry_id}.`,
      };
    }
    prevHash = row.entry_hash_sha256;
  }

  const last = entriesRes.rows[entriesRes.rows.length - 1];
  if (
    Number(last.balance_after_pyg) !== currentAvail ||
    Number(last.held_after_pyg) !== currentHeld
  ) {
    return {
      valid: false,
      entriesChecked: entriesRes.rows.length,
      latestHash: prevHash,
      mismatchReason: 'El saldo de la cuenta difiere del último asiento del ledger.',
    };
  }

  return {
    valid: true,
    entriesChecked: entriesRes.rows.length,
    latestHash: prevHash,
  };
}

export async function getWalletLedger(params: {
  walletId: string;
  actorAccountId: string;
  companies: IamCompanySummaryDto[];
  entryType?: LedgerEntryType;
  limit?: number;
}): Promise<{
  wallet: WalletAccountDto;
  entries: WalletLedgerEntryDto[];
  integrity: WalletLedgerIntegrityDto;
}> {
  const validWalletId = assertUuid(params.walletId, 'walletId');
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();

  const wRes = await pool.query<RawWalletRow>(
    `SELECT * FROM wal_accounts WHERE wallet_id = $1 LIMIT 1`,
    [validWalletId]
  );
  if (wRes.rows.length === 0) {
    throw new WorkspacesPgError(404, 'WALLET_NOT_FOUND', 'Wallet no encontrado.');
  }
  const wRow = wRes.rows[0];
  const access = await resolveWalletAccess(
    wRow,
    params.actorAccountId,
    params.companies
  );
  if (!access.canView) {
    throw new WorkspacesPgError(
      403,
      'WALLET_FORBIDDEN',
      'No tienes permiso para ver los movimientos de esta wallet.'
    );
  }

  const safeLimit = Math.min(Math.max(Number(params.limit ?? 50), 1), 200);
  const values: unknown[] = [validWalletId];
  let typeClause = '';
  if (params.entryType && VALID_ENTRY_TYPES.has(params.entryType)) {
    values.push(params.entryType);
    typeClause = `AND entry_type = $${values.length}`;
  }
  values.push(safeLimit);

  const [entriesRes, integrity] = await Promise.all([
    pool.query<RawLedgerRow>(
      `SELECT *
         FROM wal_ledger_entries
        WHERE wallet_id = $1 ${typeClause}
        ORDER BY entry_id DESC
        LIMIT $${values.length}`,
      values
    ),
    verifyWalletLedgerIntegrity(validWalletId),
  ]);

  const handles = await hydrateIamHandles(
    entriesRes.rows.map((e) => e.actor_account_id)
  );

  return {
    wallet: mapWalletRow(wRow, access),
    entries: entriesRes.rows.map((e) =>
      mapLedgerRow(e, handles, { label: wRow.label, ownerType: wRow.owner_type })
    ),
    integrity,
  };
}

export async function getWalletDashboard(params: {
  sittoAccountId: string;
  handle: string;
  companies: IamCompanySummaryDto[];
}): Promise<WalletDashboardDto> {
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();

  // Auto-provisiona wallet personal y wallets de organizaciones activas
  await ensurePersonalWallet(params.sittoAccountId, params.handle);
  const activeCompanies = params.companies.filter(
    (c) => c.memberStatus !== 'SUSPENDED'
  );
  for (const c of activeCompanies) {
    await ensureOrganizationWallet(c.orgId, c.legalName);
  }

  // Proyectos donde participa el actor
  const projRes = await pool.query<{
    project_id: string;
    code: string;
    name: string;
    org_id: string | null;
    project_role: 'LEAD' | 'MEMBER' | 'VIEWER';
  }>(
    `SELECT p.project_id, p.code, p.name, p.org_id, pm.project_role
       FROM ws_projects p
       JOIN ws_project_members pm ON pm.project_id = p.project_id
      WHERE pm.sitto_account_id = $1 AND p.status <> 'ARCHIVED'
      ORDER BY p.updated_at DESC`,
    [params.sittoAccountId]
  );

  const orgIds = activeCompanies.map((c) => c.orgId);
  const projectIds = projRes.rows.map((p) => p.project_id);

  const walletsRes = await pool.query<RawWalletRow>(
    `SELECT *
       FROM wal_accounts
      WHERE (owner_type = 'USER' AND owner_id = $1)
         OR (owner_type = 'ORGANIZATION' AND CARDINALITY($2::uuid[]) > 0 AND owner_id = ANY($2::uuid[]))
         OR (owner_type = 'PROJECT' AND CARDINALITY($3::uuid[]) > 0 AND owner_id = ANY($3::uuid[]))
      ORDER BY CASE owner_type WHEN 'USER' THEN 0 WHEN 'ORGANIZATION' THEN 1 ELSE 2 END,
               created_at ASC`,
    [params.sittoAccountId, orgIds, projectIds]
  );

  const wallets: WalletAccountDto[] = [];
  for (const row of walletsRes.rows) {
    const access = await resolveWalletAccess(
      row,
      params.sittoAccountId,
      params.companies
    );
    if (access.canView) {
      wallets.push(mapWalletRow(row, access));
    }
  }

  const walletById = new Map(wallets.map((w) => [w.walletId, w]));
  const visibleWalletIds = wallets.map((w) => w.walletId);

  const [recentEntriesRes, myTopupsRes, pendingAllRes] = await Promise.all([
    visibleWalletIds.length > 0
      ? pool.query<RawLedgerRow>(
          `SELECT *
             FROM wal_ledger_entries
            WHERE wallet_id = ANY($1::uuid[])
            ORDER BY entry_id DESC
            LIMIT 25`,
          [visibleWalletIds]
        )
      : Promise.resolve({ rows: [] as RawLedgerRow[] }),
    visibleWalletIds.length > 0
      ? pool.query<RawTopupRow & { wallet_label: string; wallet_owner_type: WalletOwnerType }>(
          `SELECT tr.*, wa.label AS wallet_label, wa.owner_type AS wallet_owner_type
             FROM wal_topup_requests tr
             JOIN wal_accounts wa ON wa.wallet_id = tr.wallet_id
            WHERE tr.wallet_id = ANY($1::uuid[])
               OR tr.requested_by_account_id = $2
            ORDER BY tr.created_at DESC
            LIMIT 25`,
          [visibleWalletIds, params.sittoAccountId]
        )
      : pool.query<RawTopupRow & { wallet_label: string; wallet_owner_type: WalletOwnerType }>(
          `SELECT tr.*, wa.label AS wallet_label, wa.owner_type AS wallet_owner_type
             FROM wal_topup_requests tr
             JOIN wal_accounts wa ON wa.wallet_id = tr.wallet_id
            WHERE tr.requested_by_account_id = $1
            ORDER BY tr.created_at DESC
            LIMIT 25`,
          [params.sittoAccountId]
        ),
    pool.query<
      RawTopupRow & {
        wallet_label: string;
        wallet_owner_type: WalletOwnerType;
        wallet_owner_id: string;
      }
    >(
      `SELECT tr.*,
              wa.label AS wallet_label,
              wa.owner_type AS wallet_owner_type,
              wa.owner_id AS wallet_owner_id
         FROM wal_topup_requests tr
         JOIN wal_accounts wa ON wa.wallet_id = tr.wallet_id
        WHERE tr.status = 'PENDING'
        ORDER BY tr.created_at ASC
        LIMIT 50`
    ),
  ]);

  const approvablePendingRows: Array<
    RawTopupRow & {
      wallet_label: string;
      wallet_owner_type: WalletOwnerType;
    }
  > = [];

  for (const row of pendingAllRes.rows) {
    const access = await resolveWalletAccess(
      { owner_type: row.wallet_owner_type, owner_id: row.wallet_owner_id },
      params.sittoAccountId,
      params.companies
    );
    if (access.canApproveTopup) {
      approvablePendingRows.push(row);
    }
  }

  const accountIdsToHydrate: Array<string | null> = [
    ...recentEntriesRes.rows.map((e) => e.actor_account_id),
    ...myTopupsRes.rows.flatMap((t) => [
      t.requested_by_account_id,
      t.reviewed_by_account_id,
    ]),
    ...approvablePendingRows.flatMap((t) => [
      t.requested_by_account_id,
      t.reviewed_by_account_id,
    ]),
  ];
  const handles = await hydrateIamHandles(accountIdsToHydrate);

  const mapTopup = (
    row: RawTopupRow & {
      wallet_label: string;
      wallet_owner_type: WalletOwnerType;
    }
  ): WalletTopupRequestDto => {
    const reqActor = handles.get(row.requested_by_account_id);
    const revActor = row.reviewed_by_account_id
      ? handles.get(row.reviewed_by_account_id)
      : undefined;
    const reqHandle = reqActor?.handle ?? 'usuario';
    return {
      topupId: row.topup_id,
      walletId: row.wallet_id,
      walletLabel: row.wallet_label,
      walletOwnerType: row.wallet_owner_type,
      requestedByAccountId: row.requested_by_account_id,
      requestedByHandle: reqHandle,
      requestedByName: reqActor?.fullName ?? 'Usuario Sitto',
      amountPyg: Number(row.amount_pyg),
      bankReference: row.bank_reference,
      receiptUrl: row.receipt_url,
      whatsappUrl: buildTopupWhatsAppUrl({
        topupId: row.topup_id,
        walletLabel: row.wallet_label,
        requesterHandle: reqHandle,
        amountPyg: Number(row.amount_pyg),
        bankReference: row.bank_reference,
        receiptUrl: row.receipt_url,
      }),
      whatsappNotifiedAt: row.whatsapp_notified_at
        ? toIso(row.whatsapp_notified_at)
        : null,
      status: row.status,
      reviewNote: row.review_note,
      reviewedByAccountId: row.reviewed_by_account_id,
      reviewedByHandle: revActor?.handle ?? null,
      reviewedAt: row.reviewed_at ? toIso(row.reviewed_at) : null,
      createdAt: toIso(row.created_at),
    };
  };

  const projectWalletOwnerIds = new Set(
    wallets.filter((w) => w.ownerType === 'PROJECT').map((w) => w.ownerId)
  );

  let personalAvailablePyg = 0;
  let corporateAvailablePyg = 0;
  let projectAvailablePyg = 0;
  let totalHeldPyg = 0;
  for (const w of wallets) {
    totalHeldPyg += w.balanceHeldPyg;
    if (w.ownerType === 'USER') personalAvailablePyg += w.balanceAvailablePyg;
    if (w.ownerType === 'ORGANIZATION') {
      corporateAvailablePyg += w.balanceAvailablePyg;
    }
    if (w.ownerType === 'PROJECT') projectAvailablePyg += w.balanceAvailablePyg;
  }

  return {
    wallets,
    projectCandidates: projRes.rows.map((p) => ({
      projectId: p.project_id,
      code: p.code,
      name: p.name,
      orgId: p.org_id,
      myRole: p.project_role,
      hasWallet: projectWalletOwnerIds.has(p.project_id),
    })),
    recentEntries: recentEntriesRes.rows.map((e) => {
      const w = walletById.get(e.wallet_id);
      return mapLedgerRow(e, handles, {
        label: w?.label,
        ownerType: w?.ownerType,
      });
    }),
    myTopups: myTopupsRes.rows.map(mapTopup),
    pendingReviewTopups: approvablePendingRows.map(mapTopup),
    bankInstructions: getParaguayTopupInstructions(),
    summary: {
      personalAvailablePyg,
      corporateAvailablePyg,
      projectAvailablePyg,
      totalHeldPyg,
      pendingTopupCount: approvablePendingRows.length,
    },
  };
}

export async function createTopupRequest(params: {
  walletId: string;
  actorAccountId: string;
  handle: string;
  companies: IamCompanySummaryDto[];
  amountPyg: number;
  bankReference: string;
  receiptUrl?: string | null;
}): Promise<{
  topup: WalletTopupRequestDto;
  whatsappUrl: string;
  bankInstructions: ParaguayBankInstructionsDto;
}> {
  const validWalletId = assertUuid(params.walletId, 'walletId');
  const amount = assertPositiveInt(params.amountPyg, 'INVALID_TOPUP_AMOUNT');
  if (amount < MIN_TOPUP_PYG || amount > MAX_TOPUP_PYG) {
    throw new WorkspacesPgError(
      422,
      'INVALID_TOPUP_RANGE',
      `El monto de recarga debe estar entre Gs. ${MIN_TOPUP_PYG.toLocaleString('es-PY')} y Gs. ${MAX_TOPUP_PYG.toLocaleString('es-PY')}.`
    );
  }

  const cleanRef = String(params.bankReference ?? '').trim();
  if (cleanRef.length < 3 || cleanRef.length > 120) {
    throw new WorkspacesPgError(
      422,
      'INVALID_BANK_REFERENCE',
      'La referencia bancaria o SIPAP debe tener entre 3 y 120 caracteres.'
    );
  }

  const bankInstructions = getParaguayTopupInstructions();
  if (!bankInstructions.isBankConfigured) {
    throw new WorkspacesPgError(
      503,
      'WALLET_BANK_NOT_CONFIGURED',
      `Las recargas bancarias SIPAP requieren configurar la cuenta recaudadora oficial. Escribinos a ${SITTO_WALLET_SUPPORT_EMAIL}.`
    );
  }

  const cleanReceipt = sanitizeOptionalReceiptUrl(params.receiptUrl);
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();

  const wRes = await pool.query<RawWalletRow>(
    `SELECT * FROM wal_accounts WHERE wallet_id = $1 LIMIT 1`,
    [validWalletId]
  );
  if (wRes.rows.length === 0) {
    throw new WorkspacesPgError(404, 'WALLET_NOT_FOUND', 'Wallet no encontrado.');
  }
  const wRow = wRes.rows[0];
  if (wRow.status !== 'ACTIVE') {
    throw new WorkspacesPgError(
      409,
      'WALLET_FROZEN',
      'No se puede recargar una wallet inactiva o congelada.'
    );
  }

  const access = await resolveWalletAccess(
    wRow,
    params.actorAccountId,
    params.companies
  );
  if (!access.canRequestTopup) {
    throw new WorkspacesPgError(
      403,
      'TOPUP_REQUEST_FORBIDDEN',
      'No tienes permiso para solicitar recargas sobre esta wallet.'
    );
  }

  const topupId = generateUuidV7();
  const insertRes = await pool.query<RawTopupRow>(
    `INSERT INTO wal_topup_requests (
       topup_id, wallet_id, requested_by_account_id, amount_pyg, bank_reference, receipt_url, status
     ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')
     RETURNING *`,
    [topupId, validWalletId, params.actorAccountId, amount, cleanRef, cleanReceipt]
  );
  const row = insertRes.rows[0];
  const handles = await hydrateIamHandles([params.actorAccountId]);
  const reqActor = handles.get(params.actorAccountId);
  const reqHandle = reqActor?.handle ?? params.handle;

  const whatsappUrl = buildTopupWhatsAppUrl({
    topupId: row.topup_id,
    walletLabel: wRow.label,
    requesterHandle: reqHandle,
    amountPyg: Number(row.amount_pyg),
    bankReference: row.bank_reference,
    receiptUrl: row.receipt_url,
  });

  return {
    topup: {
      topupId: row.topup_id,
      walletId: row.wallet_id,
      walletLabel: wRow.label,
      walletOwnerType: wRow.owner_type,
      requestedByAccountId: row.requested_by_account_id,
      requestedByHandle: reqHandle,
      requestedByName: reqActor?.fullName ?? 'Usuario Sitto',
      amountPyg: Number(row.amount_pyg),
      bankReference: row.bank_reference,
      receiptUrl: row.receipt_url,
      whatsappUrl,
      whatsappNotifiedAt: null,
      status: row.status,
      reviewNote: row.review_note,
      reviewedByAccountId: null,
      reviewedByHandle: null,
      reviewedAt: null,
      createdAt: toIso(row.created_at),
    },
    whatsappUrl,
    bankInstructions: getParaguayTopupInstructions(),
  };
}

export async function markTopupWhatsappNotified(params: {
  topupId: string;
  actorAccountId: string;
  companies: IamCompanySummaryDto[];
}): Promise<{ topupId: string; whatsappNotifiedAt: string }> {
  const validTopupId = assertUuid(params.topupId, 'topupId');
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();

  const res = await pool.query<
    RawTopupRow & {
      wallet_owner_type: WalletOwnerType;
      wallet_owner_id: string;
    }
  >(
    `SELECT tr.*, wa.owner_type AS wallet_owner_type, wa.owner_id AS wallet_owner_id
       FROM wal_topup_requests tr
       JOIN wal_accounts wa ON wa.wallet_id = tr.wallet_id
      WHERE tr.topup_id = $1
      LIMIT 1`,
    [validTopupId]
  );

  if (res.rows.length === 0) {
    throw new WorkspacesPgError(
      404,
      'TOPUP_NOT_FOUND',
      'Solicitud de recarga no encontrada.'
    );
  }
  const t = res.rows[0];
  const access = await resolveWalletAccess(
    { owner_type: t.wallet_owner_type, owner_id: t.wallet_owner_id },
    params.actorAccountId,
    params.companies
  );
  if (
    t.requested_by_account_id !== params.actorAccountId &&
    !access.canView &&
    !access.canApproveTopup
  ) {
    throw new WorkspacesPgError(
      403,
      'TOPUP_FORBIDDEN',
      'No tienes permiso para actualizar esta solicitud.'
    );
  }

  const upd = await pool.query<{ whatsapp_notified_at: Date | string }>(
    `UPDATE wal_topup_requests
        SET whatsapp_notified_at = COALESCE(whatsapp_notified_at, NOW())
      WHERE topup_id = $1
      RETURNING whatsapp_notified_at`,
    [validTopupId]
  );

  return {
    topupId: validTopupId,
    whatsappNotifiedAt: toIso(upd.rows[0]?.whatsapp_notified_at),
  };
}

export async function reviewTopupRequest(params: {
  topupId: string;
  actorAccountId: string;
  companies: IamCompanySummaryDto[];
  decision: 'APPROVE' | 'REJECT';
  reviewNote?: string;
}): Promise<{
  topup: WalletTopupRequestDto;
  ledgerEntry: WalletLedgerEntryDto | null;
}> {
  const validTopupId = assertUuid(params.topupId, 'topupId');
  if (params.decision !== 'APPROVE' && params.decision !== 'REJECT') {
    throw new WorkspacesPgError(
      422,
      'INVALID_REVIEW_DECISION',
      'Decisión inválida. Use APPROVE o REJECT.'
    );
  }

  const cleanNote = String(params.reviewNote ?? '').trim().slice(0, 250);
  if (params.decision === 'REJECT' && !cleanNote) {
    throw new WorkspacesPgError(
      422,
      'REVIEW_NOTE_REQUIRED',
      'Indica el motivo al rechazar una solicitud de recarga.'
    );
  }

  const txResult = await runWalletTx(async (client) => {
    const trRes = await client.query<RawTopupRow>(
      `SELECT * FROM wal_topup_requests WHERE topup_id = $1 FOR UPDATE`,
      [validTopupId]
    );
    if (trRes.rows.length === 0) {
      throw new WorkspacesPgError(
        404,
        'TOPUP_NOT_FOUND',
        'Solicitud de recarga no encontrada.'
      );
    }
    const topupRow = trRes.rows[0];

    const wRes = await client.query<RawWalletRow>(
      `SELECT * FROM wal_accounts WHERE wallet_id = $1 FOR UPDATE`,
      [topupRow.wallet_id]
    );
    if (wRes.rows.length === 0) {
      throw new WorkspacesPgError(404, 'WALLET_NOT_FOUND', 'Wallet no encontrado.');
    }
    const walletRow = wRes.rows[0];

    const access = await resolveWalletAccess(
      walletRow,
      params.actorAccountId,
      params.companies,
      client
    );
    if (!access.canApproveTopup) {
      throw new WorkspacesPgError(
        403,
        'TOPUP_APPROVAL_FORBIDDEN',
        'No tienes privilegios de administración para validar esta recarga.'
      );
    }

    if (topupRow.status !== 'PENDING') {
      throw new WorkspacesPgError(
        409,
        'TOPUP_ALREADY_REVIEWED',
        `Esta solicitud ya fue procesada (${topupRow.status}).`
      );
    }

    const nextStatus: TopupStatus =
      params.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';

    let rawEntry: RawLedgerRow | null = null;
    if (params.decision === 'APPROVE') {
      rawEntry = await postLedgerEntryTx(client, {
        walletId: walletRow.wallet_id,
        entryType: 'TOPUP_CREDIT',
        amountPyg: Number(topupRow.amount_pyg),
        actorAccountId: params.actorAccountId,
        refType: 'TOPUP_REQUEST',
        refId: topupRow.topup_id,
        idempotencyKey: `topup-approve:${topupRow.topup_id}`,
        memo: `Recarga aprobada · Ref ${topupRow.bank_reference}${
          cleanNote ? ` (${cleanNote})` : ''
        }`.slice(0, 250),
      });
    }

    const updRes = await client.query<RawTopupRow>(
      `UPDATE wal_topup_requests
          SET status = $2,
              review_note = $3,
              reviewed_by_account_id = $4,
              reviewed_at = NOW()
        WHERE topup_id = $1
        RETURNING *`,
      [validTopupId, nextStatus, cleanNote || null, params.actorAccountId]
    );

    return {
      updatedTopup: updRes.rows[0],
      walletRow,
      rawEntry,
    };
  });

  const handles = await hydrateIamHandles([
    txResult.updatedTopup.requested_by_account_id,
    txResult.updatedTopup.reviewed_by_account_id,
    txResult.rawEntry?.actor_account_id,
  ]);

  const reqActor = handles.get(txResult.updatedTopup.requested_by_account_id);
  const revActor = txResult.updatedTopup.reviewed_by_account_id
    ? handles.get(txResult.updatedTopup.reviewed_by_account_id)
    : undefined;
  const reqHandle = reqActor?.handle ?? 'usuario';

  return {
    topup: {
      topupId: txResult.updatedTopup.topup_id,
      walletId: txResult.updatedTopup.wallet_id,
      walletLabel: txResult.walletRow.label,
      walletOwnerType: txResult.walletRow.owner_type,
      requestedByAccountId: txResult.updatedTopup.requested_by_account_id,
      requestedByHandle: reqHandle,
      requestedByName: reqActor?.fullName ?? 'Usuario Sitto',
      amountPyg: Number(txResult.updatedTopup.amount_pyg),
      bankReference: txResult.updatedTopup.bank_reference,
      receiptUrl: txResult.updatedTopup.receipt_url,
      whatsappUrl: buildTopupWhatsAppUrl({
        topupId: txResult.updatedTopup.topup_id,
        walletLabel: txResult.walletRow.label,
        requesterHandle: reqHandle,
        amountPyg: Number(txResult.updatedTopup.amount_pyg),
        bankReference: txResult.updatedTopup.bank_reference,
        receiptUrl: txResult.updatedTopup.receipt_url,
      }),
      whatsappNotifiedAt: txResult.updatedTopup.whatsapp_notified_at
        ? toIso(txResult.updatedTopup.whatsapp_notified_at)
        : null,
      status: txResult.updatedTopup.status,
      reviewNote: txResult.updatedTopup.review_note,
      reviewedByAccountId: txResult.updatedTopup.reviewed_by_account_id,
      reviewedByHandle: revActor?.handle ?? null,
      reviewedAt: txResult.updatedTopup.reviewed_at
        ? toIso(txResult.updatedTopup.reviewed_at)
        : null,
      createdAt: toIso(txResult.updatedTopup.created_at),
    },
    ledgerEntry: txResult.rawEntry
      ? mapLedgerRow(txResult.rawEntry, handles, {
          label: txResult.walletRow.label,
          ownerType: txResult.walletRow.owner_type,
        })
      : null,
  };
}

export async function transferBetweenWallets(params: {
  sourceWalletId: string;
  targetWalletId?: string;
  targetHandle?: string;
  actorAccountId: string;
  companies: IamCompanySummaryDto[];
  amountPyg: number;
  memo: string;
  idempotencyKey?: string;
}): Promise<{
  transferRefId: string;
  outEntry: WalletLedgerEntryDto;
  inEntry: WalletLedgerEntryDto;
}> {
  const validSourceId = assertUuid(params.sourceWalletId, 'sourceWalletId');
  const amount = assertPositiveInt(params.amountPyg, 'INVALID_TRANSFER_AMOUNT');
  const cleanMemo =
    String(params.memo ?? '').trim().slice(0, 220) ||
    'Asignación de saldo Sitto Wallet';

  await ensureWorkspacesPgSchema();

  let resolvedTargetWalletId = params.targetWalletId?.trim() || '';
  if (!resolvedTargetWalletId && params.targetHandle?.trim()) {
    const cleanHandle = params.targetHandle
      .trim()
      .replace(/^@+/, '')
      .toLowerCase();
    const iamPool = getIamPgPool();
    const accRes = await iamPool.query<{
      sitto_account_id: string;
      handle: string;
    }>(
      `SELECT sitto_account_id, handle
         FROM iam_accounts
        WHERE (LOWER(handle) = $1 OR LOWER(primary_email) = $1)
          AND status <> 'DELETED'
        LIMIT 1`,
      [cleanHandle]
    );
    if (accRes.rows.length === 0) {
      throw new WorkspacesPgError(
        404,
        'TARGET_ACCOUNT_NOT_FOUND',
        `No se encontró cuenta Sitto ID activa para "${params.targetHandle}".`
      );
    }
    const targetWallet = await ensurePersonalWallet(
      accRes.rows[0].sitto_account_id,
      accRes.rows[0].handle
    );
    resolvedTargetWalletId = targetWallet.walletId;
  }

  const validTargetId = assertUuid(resolvedTargetWalletId, 'targetWalletId');
  if (validSourceId === validTargetId) {
    throw new WorkspacesPgError(
      422,
      'SAME_WALLET_TRANSFER',
      'La wallet de origen y destino deben ser distintas.'
    );
  }

  const cleanIdempotency = params.idempotencyKey?.trim() || null;

  const txResult = await runWalletTx(async (client) => {
    if (cleanIdempotency) {
      const prevOut = await client.query<RawLedgerRow>(
        `SELECT * FROM wal_ledger_entries WHERE idempotency_key = $1 LIMIT 1`,
        [`${cleanIdempotency}:out`]
      );
      const prevIn = await client.query<RawLedgerRow>(
        `SELECT * FROM wal_ledger_entries WHERE idempotency_key = $1 LIMIT 1`,
        [`${cleanIdempotency}:in`]
      );
      if (prevOut.rows.length > 0 && prevIn.rows.length > 0) {
        if (
          prevOut.rows[0].wallet_id !== validSourceId ||
          prevOut.rows[0].actor_account_id !== params.actorAccountId
        ) {
          throw new WorkspacesPgError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'Clave de idempotencia asociada a otra operación.'
          );
        }
        return {
          transferRefId: prevOut.rows[0].ref_id ?? generateUuidV7(),
          outRow: prevOut.rows[0],
          inRow: prevIn.rows[0],
          sourceLabel: 'Wallet Origen',
          sourceOwnerType: 'ORGANIZATION' as WalletOwnerType,
          targetLabel: 'Wallet Destino',
          targetOwnerType: 'USER' as WalletOwnerType,
        };
      }
    }

    // Orden determinístico para evitar deadlocks en concurrencia
    const orderedIds = [validSourceId, validTargetId].sort();
    const lockRes = await client.query<RawWalletRow>(
      `SELECT * FROM wal_accounts WHERE wallet_id = ANY($1::uuid[]) ORDER BY wallet_id ASC FOR UPDATE`,
      [orderedIds]
    );
    const byId = new Map(lockRes.rows.map((r) => [r.wallet_id, r]));
    const sourceRow = byId.get(validSourceId);
    const targetRow = byId.get(validTargetId);

    if (!sourceRow) {
      throw new WorkspacesPgError(
        404,
        'SOURCE_WALLET_NOT_FOUND',
        'Wallet de origen no encontrada.'
      );
    }
    if (!targetRow) {
      throw new WorkspacesPgError(
        404,
        'TARGET_WALLET_NOT_FOUND',
        'Wallet de destino no encontrada.'
      );
    }

    const sourceAccess = await resolveWalletAccess(
      sourceRow,
      params.actorAccountId,
      params.companies,
      client
    );
    if (!sourceAccess.canTransferOut) {
      throw new WorkspacesPgError(
        403,
        'WALLET_TRANSFER_FORBIDDEN',
        'No tienes permiso para transferir o asignar fondos desde esta wallet.'
      );
    }

    // Validación corporativa estricta si origen es ORGANIZATION
    if (sourceRow.owner_type === 'ORGANIZATION') {
      if (targetRow.owner_type === 'USER') {
        const iamPool = getIamPgPool();
        const memCheck = await iamPool.query(
          `SELECT 1
             FROM iam_organization_members
            WHERE org_id = $1
              AND sitto_account_id = $2
              AND status = 'ACTIVE'
            LIMIT 1`,
          [sourceRow.owner_id, targetRow.owner_id]
        );
        if (memCheck.rows.length === 0) {
          throw new WorkspacesPgError(
            422,
            'TARGET_NOT_IN_ORG',
            'Solo puedes asignar fondos corporativos a miembros activos de la misma empresa.'
          );
        }
      } else if (targetRow.owner_type === 'PROJECT') {
        const projCheck = await client.query<{ org_id: string | null }>(
          `SELECT org_id FROM ws_projects WHERE project_id = $1 LIMIT 1`,
          [targetRow.owner_id]
        );
        if (
          projCheck.rows.length === 0 ||
          projCheck.rows[0].org_id !== sourceRow.owner_id
        ) {
          throw new WorkspacesPgError(
            422,
            'PROJECT_NOT_IN_ORG',
            'El proyecto destino debe estar vinculado a la misma organización.'
          );
        }
      }
    }

    const transferRefId = generateUuidV7();
    const outRow = await postLedgerEntryTx(client, {
      walletId: sourceRow.wallet_id,
      entryType: 'TRANSFER_OUT',
      amountPyg: amount,
      actorAccountId: params.actorAccountId,
      refType: 'WALLET_TRANSFER',
      refId: transferRefId,
      idempotencyKey: cleanIdempotency ? `${cleanIdempotency}:out` : null,
      memo: `Transferencia hacia ${targetRow.label} · ${cleanMemo}`.slice(
        0,
        250
      ),
    });

    const inRow = await postLedgerEntryTx(client, {
      walletId: targetRow.wallet_id,
      entryType: 'TRANSFER_IN',
      amountPyg: amount,
      actorAccountId: params.actorAccountId,
      refType: 'WALLET_TRANSFER',
      refId: transferRefId,
      idempotencyKey: cleanIdempotency ? `${cleanIdempotency}:in` : null,
      memo: `Recibido desde ${sourceRow.label} · ${cleanMemo}`.slice(0, 250),
    });

    return {
      transferRefId,
      outRow,
      inRow,
      sourceLabel: sourceRow.label,
      sourceOwnerType: sourceRow.owner_type,
      targetLabel: targetRow.label,
      targetOwnerType: targetRow.owner_type,
    };
  });

  const handles = await hydrateIamHandles([params.actorAccountId]);
  return {
    transferRefId: txResult.transferRefId,
    outEntry: mapLedgerRow(txResult.outRow, handles, {
      label: txResult.sourceLabel,
      ownerType: txResult.sourceOwnerType,
    }),
    inEntry: mapLedgerRow(txResult.inRow, handles, {
      label: txResult.targetLabel,
      ownerType: txResult.targetOwnerType,
    }),
  };
}
