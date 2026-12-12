---
doc_id: ARCH-BP-04
version: 1.0.0
status: ACTIVE
load_when: Touching authentication, RBAC, multi-tenancy, encryption, Wallet approvals, BI query sandboxing, or threat reviews
depends_on:
  - docs/architecture/REFACTORING_ROADMAP.md
  - docs/architecture/blueprint/02-BACKEND-DATA-AND-DOMAIN-CONTRACTS.md
standards:
  - OWASP ASVS v4.0 Level 2
  - OWASP Top 10 (2021)
  - RFC 6238 (TOTP MFA)
  - NIST SP 800-63B
---

# 04 — Security, Compliance & Enterprise Risk Register

## Section Index
- [S1. Identity, Authentication & Session Lifecycle (SEC-01..12)](#s1-identity-authentication--session-lifecycle-sec-0112)
- [S2. 4-Layer Multi-Tenant Authorization & Anti-Spoofing Defense](#s2-4-layer-multi-tenant-authorization--anti-spoofing-defense)
- [S3. Cryptography, Secrets & HTTP Hardening](#s3-cryptography-secrets--http-hardening)
- [S4. Enterprise Risk Register (RISK-01..20)](#s4-enterprise-risk-register-risk-0120)

---

## S1. Identity, Authentication & Session Lifecycle (`SEC-01..12`)

```mermaid
sequenceDiagram
  autonumber
  actor U as User (/acceso)
  participant ID as Sitto ID (/api/v1/iam/*)
  participant DB_I as sitto_iam_db
  participant Gate as ERP Gate (/api/v1/auth/*)
  participant DB_G as sitto_erp_db
  participant ERP as ERP API (/api/v1/*)
  participant DB_E as ERP PG (FORCE RLS)

  U->>ID: POST login (@handle/email + password)
  ID->>DB_I: Constant-time PBKDF2-HMAC-SHA256 (120k iter) + Lockout/Rate check
  alt Invalid credentials
    ID-->>U: 401 (or 423 after 5 failures / 429 rate limit)
  else Valid credentials
    ID->>DB_I: Insert SHA-256(sessionToken) in iam_sessions
    ID-->>U: Set-Cookie sitto_session (HttpOnly, Secure, SameSite=Lax)
  end
  U->>Gate: POST /erp/gate (companyCode or inviteToken + TOTP if required)
  Gate->>DB_G: Verify adm_users membership, IP Allowlist & adm_company_auth_policies
  Gate-->>U: Issue aud="sitto-erp-gate" short-lived signed token (tid=company_id)
  U->>ERP: Request with Cookie + Verified Gate Bearer (NO raw x-company-id trust)
  ERP->>DB_E: BEGIN; SET LOCAL ROLE erp_app_user; set_config('app.current_company_id', tid, true)
  DB_E-->>ERP: RLS-filtered rows -> COMMIT
```

| Rule ID | Security & Identity Requirement |
| :--- | :--- |
| **`SEC-01`** | **Credential Policy (NIST SP 800-63B):** Passwords MUST be `>= 10` characters, hashed via `PBKDF2-HMAC-SHA256` (`>= 120,000` iterations, 16-byte CSPRNG salt). Unknown accounts MUST run `executeDummyPasswordWork()` (`src/iam/crypto.ts`) to prevent timing-based user enumeration. |
| **`SEC-02`** | **Brute-Force & Abuse Controls:** Lock accounts progressively after `5` consecutive failed logins (`HTTP 423`), enforce sliding-window rate limits per IP + identifier (`HTTP 429`), and persist rate-limit/lockout counters in PostgreSQL (Tramo 1) or Redis (Tramo 2) rather than process memory. |
| **`SEC-03`** | **Audience-Isolated Tokens & Global Logout:** `Sitto ID` issues audience-scoped tokens (`aud = 'sitto-workspaces'` vs `aud = 'sitto-erp-gate'`). Global logout revokes `iam_sessions` and fans out HMAC-SHA256 signed Back-Channel Logout notifications using `SITTO_WS_BACKCHANNEL_SECRET` and `SITTO_ERP_BACKCHANNEL_SECRET`. |
| **`SEC-04`** | **Eliminate Header/Query Tenant Spoofing (`[STAGE-1-HARDEN]`):** In `mod01-http.ts`, `mod02-http.ts`, `reporting-http.ts`, and `mod14-http.ts`, `ctx.companyId` and `ctx.userId` MUST come **exclusively** from the verified session/Gate token (`verified.user.userId` + verified `claims.tid`). Never trust client `?companyId=`, `x-company-id`, `x-user-id`, `x-sitto-rpt-*`, or `x-hr-simulate-perms` outside `process.env.VITEST === 'true' && process.env.NODE_ENV === 'test'`. |
| **`SEC-05`** | **Eliminate `fallbackSuperuser = true` (`[STAGE-1-HARDEN]`):** `reporting-http.ts` MUST query real permissions from `sec_user_permissions` / `adm_users.is_superuser`; default permission is `'NONE'` (deny-by-default). |
| **`SEC-06`** | **Strict Wallet Top-Up Approval Boundary (`[STAGE-1-HARDEN]`):** In `workspaces-wallet-pg.service.ts` (`resolveWalletAccess`), approving `wal_topup_requests` on personal wallets (`owner_type = 'USER'`) MUST be restricted solely to verified **Sitto Platform Operator** accounts — never external organization `ADMIN_CORP` admins. |
| **`SEC-07`** | **Zero Volatile Auth State in Production (`[STAGE-1-HARDEN]`):** Complete migration of MFA TOTP (`RFC 6238`), password recovery, JWKS signing keys (`iam_signing_keys`), and `/erp/gate` (`ErpAuthGateService`) from in-memory maps/`localStorage` to `sitto_iam_db` and `sitto_erp_db`. |
| **`SEC-08`** | **PostgreSQL `FORCE ROW LEVEL SECURITY`:** Never execute ERP operational queries under a PostgreSQL role with `BYPASSRLS`. Every transaction runs as `erp_app_user`. |
| **`SEC-09`** | **7-Gate BI Read-Only Sandbox (`Mod 16`):** Query Manager & AI Copilot SQL runs ONLY after 7 AST/regex validation gates (single `SELECT`/`WITH`, no DML/DDL, no `pg_*`/`information_schema` system access, enforced `LIMIT`, `statement_timeout`) inside `SET TRANSACTION READ ONLY` + `SET LOCAL ROLE erp_readonly_role`. |
| **`SEC-10`** | **Production Fail-Fast Secret Validation:** On boot when `NODE_ENV === 'production'`, throw immediately if `SITTO_WS_BACKCHANNEL_SECRET`, `SITTO_ERP_BACKCHANNEL_SECRET`, `SIFEN_CERT_ENCRYPTION_KEY`, or `SITTO_PII_ENCRYPTION_KEY` is empty, `< 32` bytes, or matches a dev placeholder (`[STAGE-1-HARDEN]`). |
| **`SEC-11`** | **Encryption at Rest (`AES-256-GCM`):** Encrypt employee banking/PII fields (`Mod 14`) with `SITTO_PII_ENCRYPTION_KEY` and DNIT `.p12`/CSC certificates (`src/modules/sifen/sifen-crypto-vault.ts`) with `SIFEN_CERT_ENCRYPTION_KEY` using unique 96-bit IVs and authenticated tags. |
| **`SEC-12`** | **CSRF, Headers & Upload Hygiene:** Enforce `Origin`/`Sec-Fetch-Site` checks on cookie-authenticated state mutations; preserve `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, and `poweredByHeader: false`; enforce MIME allowlist + magic-byte check on uploaded receipts/attachments. |

---

## S2. 4-Layer Multi-Tenant Authorization & Anti-Spoofing Defense

```text
Request -> [Layer 1: HttpOnly Cookie / Verified Bearer Signature & Audience Check]
        -> [Layer 2: Tenant Membership & Gate Policy Check (adm_users / iam_organization_members)]
        -> [Layer 3: Module RBAC Object & Scope Check (sec_user_permissions / Workspace Role)]
        -> [Layer 4: PostgreSQL SET LOCAL ROLE erp_app_user + FORCE ROW LEVEL SECURITY]
```

**Scoped Exception Rule for Automated Tests (`VITEST`):**
Direct PG bypass headers (`x-mod02-direct-pg`, `x-hr-simulate-perms`) are permitted **only** when BOTH `process.env.VITEST === 'true'` AND `process.env.NODE_ENV !== 'production'` evaluate true, and databases point to `*_test`. Any occurrence of those flags in production code paths must short-circuit to `401`/`403`.

---

## S3. Cryptography, Secrets & HTTP Hardening

| Asset / Secret | Algorithm / Standard | Storage / Rotation Policy |
| :--- | :--- | :--- |
| **User Passwords** | `PBKDF2-HMAC-SHA256` (`120k` iter, 16B salt) | `iam_accounts.password_hash` (`sitto_iam_db`) |
| **Session Cookies** | 32-byte CSPRNG opaque token -> `SHA-256` digest | Digest only in `iam_sessions`; raw token in `HttpOnly; Secure; SameSite=Lax` cookie |
| **OAuth/Gate Tokens** | `ES256` (`ECDSA P-256`) / `HMAC-SHA256` | Persisted JWKS keys (`iam_signing_keys`); 90-day key rotation with `kid` |
| **Wallet Ledger Integrity** | `SHA-256` chained hash per wallet | `wal_ledger_entries.entry_hash_sha256` |
| **HR PII & SIFEN `.p12`** | `AES-256-GCM` (`32`-byte key, `12`-byte IV, `16`-byte tag) | Env secret (`SIFEN_CERT_ENCRYPTION_KEY`, `SITTO_PII_ENCRYPTION_KEY`); never logged |
| **MFA TOTP Secrets** | `RFC 6238` (`SHA-1`/`SHA-256`, 30s window) encrypted `AES-256-GCM` | `iam_mfa_devices` (`sitto_iam_db`) `[STAGE-1-HARDEN]` |

---

## S4. Enterprise Risk Register (`RISK-01..20`)

Severity Scale: **CRITICAL** (Immediate Stage-1 blocker before external exposure), **HIGH** (Stage-1/MVP blocker), **MEDIUM-HIGH** (Stage-2 / scale hardening), **MEDIUM** (Operational quality).

| ID | Category | Severity | Root Cause / Affected Component | Mandatory Mitigation Rule | Verification Check |
| :-: | :--- | :-: | :--- | :--- | :--- |
| **`RISK-01`** | Security (IDOR) | **CRITICAL** | `mod01-http.ts`, `mod02-http.ts` honor `?companyId=` / `x-company-id` overriding token tenant | Enforce `SEC-04`: derive `companyId`/`userId` strictly from verified Gate token | Cross-tenant Vitest spoofing attempt returns `403` |
| **`RISK-02`** | Security (PrivEsc) | **CRITICAL** | `reporting-http.ts` defaults `fallbackSuperuser=true` & trusts `x-sitto-rpt-*`; `mod14-http.ts` header simulation | Enforce `SEC-05` & `SEC-04`: query `sec_user_permissions`, deny-by-default | Unprivileged user BI/HR query returns `403`/masked |
| **`RISK-03`** | Security (AuthZ) | **HIGH** | `workspaces-wallet-pg.service.ts` `resolveWalletAccess()` allows external `ADMIN_CORP` to approve `USER` top-ups | Enforce `SEC-06`: restrict `USER` wallet top-up approval to Sitto Platform Operators | Vitest asserts external `ADMIN_CORP` receives `403` |
| **`RISK-04`** | Security (Crypto) | **CRITICAL** | Dev fallback secrets in `mod14-shared.ts` / `iam.service.ts` if env vars missing | Enforce `SEC-10`: fail-fast crash on boot when `NODE_ENV==='production'` | Unit test boot check throws without prod keys |
| **`RISK-05`** | Availability / Auth | **HIGH** | In-memory `IamService`, `ErpAuthGateService`, `JWKS`, rate-limiters, and `ASIENTOS_HR` | Enforce `SEC-07`: persist all sessions, TOTP, JWKS, Gate, and seats in PostgreSQL | Restarting Node server preserves active sessions & Gate |
| **`RISK-06`** | Financial Integrity | **CRITICAL** | Concurrent Wallet holds/transfers or POS checkouts causing negative balances | Enforce `FIN-04` + `DB-09`: `SELECT ... FOR UPDATE` ordered + `version` check + `Idempotency-Key` | `Promise.all(20)` concurrency test in Vitest |
| **`RISK-07`** | Financial Precision | **HIGH** | Any IEEE-754 JS `number` arithmetic in IVA, FX, payroll, or `bps` fees | Enforce `FIN-01`, `FIN-02`: `ErpDecimal` exclusively | `ErpDecimal` rounding unit suite + balanced JE checks |
| **`RISK-08`** | Fiscal / Legal | **HIGH** | Confusing allied space GMV with Sitto platform revenue in consolidated invoicing (IVA/IRE double-taxation) | Enforce `ARCH-05`: separate mandate pass-through ledger from Sitto commission revenue (`5%`–`20%` + `2%`) | Accounting reconciliation tests on settlement batch |
| **`RISK-09`** | Regulatory (DNIT) | **CRITICAL** | Accidental outbound network call to DNIT or edits to `docs/external/DocumentacionSifen/` | Enforce `INV-03`, `FIN-09`: `FISCAL_MODE=OFFLINE_VALIDATED`, hard path exclusion | `git diff` & network-mock guard confirm zero DNIT egress |
| **`RISK-10`** | Fiscal (POS/Sales) | **HIGH** | Duplicate fiscal document numbers or expired Timbrado under concurrent POS sales | Enforce `FIN-07`: `SELECT ... FOR UPDATE` on `adm_fiscal_timbrados` + date/range guard | Concurrent POS invoice test yields sequential unique numbers |
| **`RISK-11`** | Data Consistency | **HIGH** | Duplicated `adm_companies` / `adm_users` across `erpGate`, `mod01`, `mod02` drifting out of sync | Enforce `ARCH-06`: Outbox sync in Stage 1; consolidate ERP DBs into schemas in Stage 2 | `db:status` + outbox sync integration test |
| **`RISK-12`** | Scalability (DB) | **HIGH** | `PG_POOL_MAX_GATE00=60` across 6 pools exhausting managed PG connection limits | Enforce `DB-05`: set `PG_POOL_MAX=5..10` + PgBouncer transaction-mode compatibility | Load test under `max_connections=100` with `PG_POOL_MAX=5` |
| **`RISK-13`** | Performance (SQL) | **MED-HIGH** | ~83 `SELECT` queries without `LIMIT` and missing `(company_id, posting_date)` indexes | Enforce `API-02`, `DB-08`, `DB-10`: `LIMIT <= 100`, composite indexes, `5s` timeout | SQL `EXPLAIN ANALYZE` audit + lint/test check |
| **`RISK-14`** | Operations (DDL) | **MED-HIGH** | `workspaces-pg.ts` executing `CREATE DATABASE`/DDL inside live request paths | Enforce `DB-04`: move all DDL strictly to `scripts/db-bootstrap-schemas.mjs` | Request path works under restricted `erp_app_user` |
| **`RISK-15`** | Performance (Web) | **MEDIUM** | Static import of 16 ERP modules in `ErpModuleScreenShell.tsx` bloating initial JS bundle | Enforce `FE-01`, `FE-02`: `next/dynamic` per module + `ssr: false` for Leaflet/Gantt | `npm run build` chunk inspection (`< 220 KB` entry) |
| **`RISK-16`** | UX / Data Integrity | **HIGH** | `demo-o2c` screens & `localStorage`/`sessionStorage` split showing stale/mock data in `/erp` | Enforce `FE-04`, `FE-05`: unified `sittoFetch` + real `/api/v1/sales/*` PG endpoints | E2E/Vitest UI test verifies PG persistence |
| **`RISK-17`** | Security (PWA) | **HIGH** | Service Worker (`public/sw.js`) caching authenticated `/api/v1/*` JSON on shared terminals | Enforce §03 S4: strict `NetworkOnly` + `Cache-Control: no-store` on API/Auth routes | Inspect `sw.js` fetch handler & response headers |
| **`RISK-18`** | Domain (Workspaces) | **MED-HIGH** | Missing intra-day time-slot overlap guard in `ws_reservations` allowing double-bookings | Enforce `FIN-06`: PostgreSQL `tstzrange` overlap constraint / transactional lock check | Concurrent overlapping reservation test returns `409` |
| **`RISK-19`** | Security (BI/AI) | **MED-HIGH** | NL2SQL prompt injection or expensive cross-join DoS in Mod 16 Query Manager | Enforce `SEC-09`: 7-gate AST allowlist + `erp_readonly_role` + `5s` statement timeout | Injection payload test suite rejected by AST validator |
| **`RISK-20`** | AI SDLC Drift | **MED-HIGH** | AI models wasting context on mega-files, hallucinating Prisma ORM, or breaking Precision Studio UI | Enforce `TOK-01..08` + `INV-01..15` via Tier-0 Gate + 14-point pre-commit checklist | Audit PR diffs against `.agents/rules/sitto-architecture-gate.md` |
