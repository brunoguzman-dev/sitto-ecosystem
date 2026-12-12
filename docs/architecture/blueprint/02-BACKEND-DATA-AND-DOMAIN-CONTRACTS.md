---
doc_id: ARCH-BP-02
version: 1.0.0
status: ACTIVE
load_when: Implementing or refactoring API routes, PostgreSQL schemas, queries, financial math, Wallet, or Outbox workers
depends_on:
  - docs/architecture/blueprint/01-SYSTEM-ARCHITECTURE-AND-SRS-MATRIX.md
  - docs/architecture/ARQUITECTURA_TECNICA.md
  - src/erp/kernel/core-engines/decimal.ts
standards:
  - RFC 9457 (Problem Details)
  - OData v4 Query Subset
  - PostgreSQL 17 ACID & FORCE RLS
---

# 02 — Backend, Data Architecture & Domain Contracts

## Section Index
- [S1. Canonical 4-Layer Backend Architecture (API-01..08)](#s1-canonical-4-layer-backend-architecture-api-0108)
- [S2. REST & OData v4 API Contracts](#s2-rest--odata-v4-api-contracts)
- [S3. PostgreSQL 17 Data Architecture & Lifecycle (DB-01..10)](#s3-postgresql-17-data-architecture--lifecycle-db-0110)
- [S4. Financial, Wallet & Paraguay 2026 Invariants (FIN-01..09)](#s4-financial-wallet--paraguay-2026-invariants-fin-0109)
- [S5. Transactional Outbox & Background Worker Architecture](#s5-transactional-outbox--background-worker-architecture)

---

## S1. Canonical 4-Layer Backend Architecture (`API-01..08`)

Every endpoint under `src/app/api/v1/` MUST strictly separate HTTP transport, tenant authorization, domain service logic, and RLS database transactions:

| Layer | File Pattern | Allowed Responsibilities | Strictly Forbidden |
| :--- | :--- | :--- | :--- |
| **1. Route Handler** | `src/app/api/v1/<domain>/**/route.ts` | Verb dispatch (`GET`/`POST`/`PATCH`/`DELETE`), parse body/params, delegate to `<domain>-http.ts` | Direct `Pool` queries, business math, hardcoded tenant IDs |
| **2. HTTP Adapter** | `src/modules/<mod>/modXX-http.ts` or `src/iam/http.ts` | Verify Bearer/Cookie session, check RBAC permission, validate payload, map errors to HTTP status | Trusting `x-company-id`, `?companyId=`, `x-user-id`, or `x-sitto-rpt-*` without session verification |
| **3. Domain Service** | `src/modules/<mod>/modXX-postgres.service.ts` | Business state machines, `ErpDecimal` math, SQL queries via `PoolClient`, outbox inserts | Creating new `Pool` instances per call, bypassing `with*CompanyTx`, float math |
| **4. DB & RLS Driver** | `mod02-db.ts`, `pg-core-gate00.ts`, `workspaces-pg.ts` | Singleton `Pool`, `BEGIN` -> `SET LOCAL ROLE erp_app_user` -> `set_config` -> `COMMIT`/`ROLLBACK` | `CREATE DATABASE` or DDL execution inside request handlers (`[STAGE-1-HARDEN]`) |

### Canonical Backend Handler Pattern

```typescript
// 1. src/app/api/v1/<mod>/<resource>/route.ts
export async function POST(req: NextRequest) {
  return handleCreateResource(req);
}

// 2. src/modules/<mod>/modXX-http.ts
export async function handleCreateResource(req: NextRequest): Promise<NextResponse> {
  try {
    // Derive ctx ONLY from verified Gate/IAM token (never raw query/headers)
    const { ctx } = await resolveVerifiedErpContext(req);
    const idempotencyKey = req.headers.get('idempotency-key')?.trim() ?? null;
    const payload = validateCreatePayload(await req.json());
    const data = await getModService().createResource(ctx, payload, idempotencyKey);
    return NextResponse.json({ ok: true, data }, { status: 201 });
  } catch (err) {
    return mapDomainErrorToResponse(err);
  }
}

// 3. src/modules/<mod>/modXX-postgres.service.ts
async createResource(ctx: ModContext, input: CreateDto, idemKey: string | null) {
  return withMod02CompanyTx(this.pool, ctx, async (client) => {
    await assertPermissionInTx(client, ctx, 'MOD_XX_CREATE', 'FULL');
    if (idemKey) {
      const replay = await findIdempotentReplay(client, ctx.companyId, idemKey);
      if (replay) return replay;
    }
    // Execute domain logic with ErpDecimal + INSERT ... RETURNING + sys_outbox_events
  });
}
```

| Rule ID | API Contract Requirement |
| :--- | :--- |
| **`API-01`** | **Mandatory Input Validation:** Validate types, string lengths, enums, ISO dates, and `ErpDecimal` parseability at the HTTP boundary before starting any DB transaction. |
| **`API-02`** | **Mandatory Pagination on List Endpoints:** Every `GET` collection route MUST apply `limit` (default `25`, max `100`) and `offset` or keyset cursor (`afterId`). Zero unbounded `SELECT *` queries (`REFACTORING_ROADMAP.md` §2.1 targets ~83 legacy unbounded queries). |
| **`API-03`** | **Mandatory Idempotency on Financial/Inventory/Wallet Mutations:** `POST` operations creating invoices, journal entries, POS receipts, stock moves, Wallet top-ups/transfers/holds, or B2B contracts MUST accept `Idempotency-Key` (header or body), enforce `UNIQUE (company_id, idempotency_key)` / `UNIQUE (wallet_id, idempotency_key)`, and return the original payload on retry (`HTTP 200`/`201`) or `409 IDEMPOTENCY_CONFLICT` on payload mismatch. |
| **`API-04`** | **Optimistic Concurrency Control:** Stateful entities (`ws_tasks`, `wal_accounts`, `sls_orders`, `ws_reservations`) MUST carry an integer `version` column checked via `WHERE id = $1 AND version = $2`, returning `409 VERSION_CONFLICT` when stale. |
| **`API-05`** | **OData v4 Read-Only Governance:** `/api/v1/odata` validates `$select`, `$filter`, `$orderby`, `$top` (`<= 100`), `$skip` through AST allowlisting over `ERP_TABLE_NAMES` inside `SET TRANSACTION READ ONLY` + RLS. |
| **`API-06`** | **No Demo Fast-Paths in Production:** Endpoints under `/api/v1/sales/invoices` and `/api/v1/finance/demo-*` MUST NOT fall back to in-memory data when `SITTO_DEMO_ENABLED=false` (`[STAGE-1-HARDEN]`). |
| **`API-07`** | **Consistent Error Envelope:** All `4xx`/`5xx` JSON responses use a deterministic structure without leaking stack traces or SQL messages in production. |
| **`API-08`** | **Deterministic Request Correlation:** Attach `x-request-id` (UUID) to every response and structured error log. |

---

## S2. REST & OData v4 API Contracts

### Deterministic Response Envelopes

```json
// Success (Single or Collection)
{
  "ok": true,
  "data": { "...": "..." },
  "meta": { "limit": 25, "offset": 0, "total": 142, "nextCursor": null, "requestId": "019..." }
}

// Error (RFC 9457 Aligned)
{
  "ok": false,
  "error": {
    "code": "WAL_INSUFFICIENT_FUNDS",
    "message": "Saldo disponible insuficiente en Sitto Wallet para reservar este espacio.",
    "status": 422,
    "detail": { "availablePyg": 35000, "requiredPyg": 50000 },
    "requestId": "019..."
  }
}
```

### Canonical HTTP Status Code Matrix

| HTTP Status | Canonical Error Codes | Trigger Condition |
| :-: | :--- | :--- |
| **`200` / `201`** | — | Query success (`200`), new entity created (`201`), or idempotent replay |
| **`400`** | `INVALID_PAYLOAD`, `INVALID_DECIMAL`, `INVALID_RUC` | Malformed JSON, failed schema validation, invalid Modulo 11 RUC |
| **`401`** | `AUTH_REQUIRED`, `SESSION_EXPIRED`, `MFA_REQUIRED` | Missing/expired Sitto ID session or pending TOTP step-up |
| **`403`** | `FORBIDDEN_TENANT`, `RBAC_DENIED`, `ADMIN_ONLY` | Actor lacks role/permission or attempts cross-tenant access |
| **`404`** | `NOT_FOUND` | Entity does not exist **or** belongs to another tenant (never confirm existence) |
| **`409`** | `VERSION_CONFLICT`, `IDEMPOTENCY_CONFLICT`, `SLOT_OVERLAP` | Stale optimistic lock, reused idempotency key with different body, double-booked space |
| **`422`** | `UNBALANCED_JE`, `INSUFFICIENT_STOCK`, `WAL_INSUFFICIENT_FUNDS`, `TIMBRADO_EXPIRED` | Valid syntax violating accounting, inventory, Wallet, or fiscal invariants |
| **`423`** | `ACCOUNT_LOCKED` | Progressive lockout triggered after 5 failed authentication attempts |
| **`429`** | `RATE_LIMITED` | Sliding-window IP or account request quota exceeded |
| **`500`** | `INTERNAL_ERROR` | Unhandled server/DB error (sanitized message; full trace logged server-side only) |

---

## S3. PostgreSQL 17 Data Architecture & Lifecycle (`DB-01..10`)

### Current 6-Database Topology & Stage-2 Target (`scripts/_db-cli-utils.mjs`)

| Key | Prod DB / Test DB (`:54322`) | Env Var | Active SQL Files (`prisma/`) | Stage-2 Target |
| :--- | :--- | :--- | :--- | :--- |
| `iam` | `sitto_iam_db` / `sitto_iam_test` | `IAM_DATABASE_URL` | `sitto_iam_schema.sql` (`15` tables) | Keep isolated (`sitto_iam_db`) |
| `workspaces` | `sitto_workspaces_db` / `sitto_workspaces_test` | `WORKSPACES_DATABASE_URL` | `sitto_workspaces_schema.sql` (`15+` tables) | Keep isolated (`sitto_workspaces_db`) |
| `erpGate` | `sitto_erp_db` / `sitto_erp_gate_test` | `ERP_GATE_DATABASE_URL` | `sitto_erp_auth_gate.sql` (`6` tables) | Merge into `sitto_erp_db` (`adm_gate` schema) |
| `gate00` | `sitto_erp_gate00` / `sitto_erp_gate00_test` | `GATE00_DATABASE_URL` | `erp_core_gate00.sql` | Merge into `sitto_erp_db` (`gate00` schema) |
| `mod01` | `sitto_erp_mod01_db` / `sitto_erp_mod01_test` | `MOD01_DATABASE_URL` | `erp_mod01_administration.sql` (`60` tables) | Merge into `sitto_erp_db` (`adm` schema) |
| `mod02` | `sitto_erp_mod02_db` / `sitto_erp_mod02_test` | `MOD02_DATABASE_URL` | `erp_mod02_finance.sql` .. `erp_mod18_sprint6_py_hr_bi.sql` (`16` scripts) | Merge into `sitto_erp_db` (`fin`, `sls`, `pur`, `inv`, `hr`, `analytics`) |

> **Critical:** `prisma/schema.prisma` and `prisma/rls_policies.sql` are deprecated legacy files. Never run `npx prisma migrate`. All schema changes MUST be written as idempotent SQL in `prisma/*.sql` and applied via `npm run db:bootstrap` / `npm run db:bootstrap:test`.

| Rule ID | PostgreSQL Engineering Standard |
| :--- | :--- |
| **`DB-01`** | **Idempotent DDL Only:** Every `prisma/*.sql` file MUST re-run cleanly without errors using `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, and `DO $$ BEGIN ... EXCEPTION WHEN duplicate_object THEN NULL; END $$`. |
| **`DB-02`** | **Mandatory `FORCE ROW LEVEL SECURITY`:** Every ERP tenant table MUST include `company_id`, `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, and a policy bound to `NULLIF(current_setting('app.current_company_id', true), '')::INT` (or `::TEXT`). |
| **`DB-03`** | **Non-Superuser Execution Role:** App transactions MUST execute `SET LOCAL ROLE erp_app_user` (`NOBYPASSRLS`) and `set_config(..., true)` inside `BEGIN...COMMIT`. BI/Query Manager queries MUST execute `SET TRANSACTION READ ONLY` + `SET LOCAL ROLE erp_readonly_role`. |
| **`DB-04`** | **Zero Runtime DDL:** Never execute `CREATE DATABASE`, `CREATE TABLE`, or `ALTER TABLE` from Next.js request handlers (`[STAGE-1-HARDEN]` remove runtime `ensureWorkspacesPgSchema()` DDL in `workspaces-pg.ts`). |
| **`DB-05`** | **PgBouncer Transaction-Mode Compatibility:** Keep `PG_POOL_MAX=5` (prod serverless/containers) and `PG_POOL_MAX_GATE00=5..10`. Never rely on session-level `SET` without `LOCAL`, prepared statements across transactions, or advisory session locks. |
| **`DB-06`** | **Primary Key & Naming Conventions:** Prefix tables by domain (`iam_`, `ws_`, `wal_`, `adm_`, `fin_`, `crm_`, `sls_`, `pur_`, `bp_`, `bnk_`, `inv_`, `rsc_`, `prd_`, `mrp_`, `svc_`, `hr_`, `prj_`, `rpt_`, `sys_`). Use `UUID` (v7) for IAM/Workspaces/Outbox distributed IDs and `BIGINT GENERATED ALWAYS AS IDENTITY` for high-volume ERP rows. |
| **`DB-07`** | **Monetary & Timestamp Types:** Store timestamps as `TIMESTAMPTZ NOT NULL DEFAULT NOW()`. Store `PYG` Wallet amounts as `BIGINT` (integer Guaraníes) and multi-currency ERP amounts as `NUMERIC(19, 4)` (rates `NUMERIC(19, 6)`). Never use `FLOAT`/`REAL`/`DOUBLE PRECISION`. |
| **`DB-08`** | **Mandatory Composite Indexes:** Every multi-tenant table MUST index `(company_id, created_at DESC)`, `(company_id, status)` where applicable, and `(company_id, posting_date DESC)` on journal/document tables. |
| **`DB-09`** | **Deterministic Lock Ordering:** When locking multiple `wal_accounts` (transfers) or `inv_stock_balances` (multi-line orders), sort IDs lexicographically/numerically before issuing `SELECT ... FOR UPDATE` to guarantee deadlock freedom. |
| **`DB-10`** | **Query Timeout Guard:** Set `statement_timeout = 5000` (`5s`) on interactive API pools and `15000` (`15s`) on read-only BI pools. |

---

## S4. Financial, Wallet & Paraguay 2026 Invariants (`FIN-01..09`)

| Rule ID | Financial / Fiscal / Wallet Invariant |
| :--- | :--- |
| **`FIN-01`** | **Zero IEEE-754 Float Math:** All currency, tax, discount, FX conversion, payroll, inventory valuation, and commission calculations MUST use `ErpDecimal` (`src/erp/kernel/core-engines/decimal.ts`) backed by `BigInt` scaled arithmetic. |
| **`FIN-02`** | **ISO Currency Scale Enforcement:** Enforce `ISO_CURRENCY_DECIMALS` (`PYG: 0`, `USD: 2`, `EUR: 2`, `BRL: 2`) with explicit `HALF_UP` (fiscal/tax) or `HALF_EVEN` (bank/FX) rounding on final posting lines. |
| **`FIN-03`** | **Double-Entry Balance Invariant:** Every posted `fin_journal_entries` document MUST satisfy `SUM(debit_lc) === SUM(credit_lc)` and `SUM(debit_sc) === SUM(credit_sc)` within the same transaction before `COMMIT`. |
| **`FIN-04`** | **Sitto Wallet Double-Lock & Non-Negative Balance:** Every `wal_accounts` mutation acquires `SELECT ... FROM wal_accounts WHERE wallet_id = $1 FOR UPDATE`, asserts `balance_available_pyg >= 0` and `balance_held_pyg >= 0`, increments `version = version + 1`, and writes an immutable `wal_ledger_entries` row. |
| **`FIN-05`** | **Wallet SHA-256 Tamper-Evident Ledger Chain:** Each `wal_ledger_entries` row stores `entry_hash_sha256 = SHA256(prev_entry_hash || wallet_id || entry_type || amount_pyg || balance_after_pyg || held_after_pyg || ref_id || actor_account_id || created_at)`. Verification endpoint recomputes the full chain from genesis. |
| **`FIN-06`** | **Workspace Access vs. Reservation Billing Rules:** `Cafeterías` walk-in visits (`ws_walkin_visits`) require Check-in/Check-out without Sitto Wallet holds. All advance **Reservations** (`Coworkings`, `Oficinas Privadas`, `Cafeterías`, `Otros`) MUST atomically execute `HOLD_LOCK` in Sitto Wallet, validate no overlapping reservation (`tstzrange` overlap check), and calculate platform take-rate (`500..2000` bps) on `HOLD_SETTLE`. |
| **`FIN-07`** | **Paraguay RUC & Timbrado Integrity:** RUC validation uses `validateParaguayRuc` (Modulo 11 in `src/lib/paraguay-fiscal-docs.ts`). Fiscal invoice emission locks the active Timbrado (`adm_fiscal_timbrados`), checks `NOW() BETWEEN valid_from AND valid_to`, and atomically increments `current_number <= range_end`. |
| **`FIN-08`** | **Paraguay Tax & Labor 2026 Baseline:** VAT (`10%`, `5%`, `EXENTO`), RG 90 (`fin_py_rg90_ledger`), Form. 120, IPS (`9%` employee / `16.5%` employer), SML (`3.044.000 Gs.`), Aguinaldo, and Labor Code severance (`Art. 87/91/94/218 CT`) MUST source constants from `src/lib/paraguay-catalog-2026.ts` — never hardcode tax/salary magic numbers in components. |
| **`FIN-09`** | **Offline SIFEN Boundary:** `src/modules/sifen/` generates DE v150 XML, 44-digit CDC, and KuDE PDFs strictly under `FISCAL_MODE=OFFLINE_VALIDATED`. |

---

## S5. Transactional Outbox & Background Worker Architecture

To execute async workflows reliably without losing events on serverless timeouts or process restarts, Stage 2 promotes `sys_outbox_events` (`erp_core_gate00.sql`) + an equivalent `ws_outbox_events` table to a dedicated worker loop:

```sql
-- Atomic claim pattern (safe across N concurrent workers)
WITH claimed AS (
  SELECT event_id
  FROM sys_outbox_events
  WHERE status = 'PENDING' AND next_attempt_at <= NOW()
  ORDER BY created_at ASC
  LIMIT 25
  FOR UPDATE SKIP LOCKED
)
UPDATE sys_outbox_events e
SET status = 'PROCESSING', locked_at = NOW(), attempts = attempts + 1
FROM claimed c
WHERE e.event_id = c.event_id
RETURNING e.*;
```

| Job / Event Type | Source Table | Cadence / Trigger | Idempotent Handler Action | Failure Policy |
| :--- | :--- | :--- | :--- | :--- |
| `iam.org.synced` | `iam_outbox_events` | On org/member change | Syncs `adm_companies` / `adm_users` membership in ERP Gate | Exponential backoff (`2^n * 5s`, max `8` -> `DEAD_LETTER`) |
| `ws.reservation.noshow_sweep` | `ws_reservations` | Cron every `5m` | Marks expired un-checked-in reservations `NO_SHOW`; applies partial/full `HOLD_SETTLE` or `HOLD_RELEASE` per space policy | Idempotent status guard `WHERE status = 'CONFIRMED'` |
| `ws.settlement.batch_ready` | `ws_outbox_events` | Daily / Weekly cron | Aggregates settled reservations & B2B milestones into partner payout ledger & Operator ERP AP voucher | Manual Ops alert on `DEAD_LETTER` |
| `rpt.schedule.dispatch` | `rpt_schedules` | Cron every `15m` | Executes read-only BI report under `erp_readonly_role` and sends SMTP/CSV export | Retries `3x` with jitter; logs delivery audit |
| `svc.sla.escalation` | `svc_monitor_outbox` | Cron every `5m` | Checks `Mod 13` SLA breach thresholds and emits alert notification | Deduped by `(ticket_id, sla_level)` |
