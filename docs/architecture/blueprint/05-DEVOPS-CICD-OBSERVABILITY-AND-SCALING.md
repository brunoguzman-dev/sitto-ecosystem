---
doc_id: ARCH-BP-05
version: 1.0.0
status: ACTIVE
load_when: Configuring OrbStack/PostgreSQL, GitHub Actions CI/CD, database migrations, cloud scaling, or observability
depends_on:
  - docs/deploy/GUIA_DESPLIEGUE_PRODUCCION_SITTO_ERP.md
  - docs/negocio/NEG-01-LEANCANVAS_20261116_REV5.0.md
  - scripts/_db-cli-utils.mjs
standards:
  - 12-Factor App
  - DORA Metrics
  - OpenTelemetry JSON Logging
  - Semantic Versioning
---

# 05 — DevOps, CI/CD, Observability & Cost-Elastic Scaling

## Section Index
- [S1. Standardized Local Dev Environment (npm + OrbStack :54322) (OPS-01..09)](#s1-standardized-local-dev-environment-npm--orbstack-54322-ops-0109)
- [S2. Git Workflow & GitHub Actions CI/CD Pipeline](#s2-git-workflow--github-actions-cicd-pipeline)
- [S3. Zero-Downtime DB Evolution & Backup/DR Protocol](#s3-zero-downtime-db-evolution--backupdr-protocol)
- [S4. Cost-Elastic 3-Tramo Cloud Architecture](#s4-cost-elastic-3-tramo-cloud-architecture)
- [S5. Structured Observability, SLIs/SLOs & Health Contracts](#s5-structured-observability-slisslos--health-contracts)

---

## S1. Standardized Local Dev Environment (`npm` + OrbStack `:54322`) (`OPS-01..09`)

| Rule ID | DevOps & Infrastructure Requirement |
| :--- | :--- |
| **`OPS-01`** | **Runtime Baseline:** `Node.js 20 LTS`, `npm ci` (lockfile parity), PostgreSQL `17+` on `127.0.0.1:54322` via OrbStack. |
| **`OPS-02`** | **Official DB CLIs Only:** Manage databases strictly through `scripts/db-bootstrap-schemas.mjs` (`npm run db:bootstrap` / `db:bootstrap:test` / `db:status` / `db:clean -- --confirm`). Never invoke `npx prisma migrate`. |
| **`OPS-03`** | **12-Factor Strict Config:** All secrets and DB URLs come from environment variables (`.env.local` locally, Secret Manager in cloud). Never commit `.env.local` or secrets. |
| **`OPS-04`** | **Production Flags Enforcement:** Production deployments MUST set `SITTO_DEMO_ENABLED=false`, `FISCAL_MODE=OFFLINE_VALIDATED`, `PGSSL_MODE=require` (or `verify-full`), and `PG_POOL_MAX=5`. |
| **`OPS-05`** | **Zero Runtime DDL:** Containers start assuming schemas are already bootstrapped by the deploy job (`DB-04`). |
| **`OPS-06`** | **Zero-Downtime Expand-and-Contract:** Additive schema changes deploy before application code; destructive drops happen only in a follow-up release after traffic drains. |
| **`OPS-07`** | **Immutable Schema Ledger (Stage 2):** Track applied SQL script SHA-256 checksums in `sys_schema_migrations` before executing `prisma/*.sql` in CI/CD. |
| **`OPS-08`** | **Fail-Closed Health Checks:** `/api/v1/health` checks real PostgreSQL pool responsiveness (`SELECT 1`) without leaking DSNs or credentials. |
| **`OPS-09`** | **Budget-Aligned Scaling:** Infrastructure scales across Tramo 1 -> 2 -> 3 (`§S4`) tied strictly to paid SME count and SLO pressure. |

### Canonical Local PostgreSQL 17 Container Reference (`docker-compose.yml` for OrbStack)

```yaml
services:
  sitto-postgres:
    image: postgres:17-alpine
    container_name: sitto-pg17
    restart: unless-stopped
    ports:
      - "127.0.0.1:54322:5432"
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: ${LOCAL_PG_PASSWORD:-postgres}
      POSTGRES_DB: postgres
      POSTGRES_INITDB_ARGS: "--encoding=UTF8 --locale=C.UTF-8"
    command:
      - postgres
      - -c
      - max_connections=200
      - -c
      - shared_buffers=256MB
      - -c
      - log_min_duration_statement=500
    volumes:
      - sitto_pg17_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 5s
      timeout: 5s
      retries: 10

volumes:
  sitto_pg17_data:
```

---

## S2. Git Workflow & GitHub Actions CI/CD Pipeline

### Branching & Commit Standard
- **Branches:** `main` (protected production releases) <- `staging` (pre-prod QA) <- short-lived `feat/<scope>-<slug>`, `fix/<scope>-<slug>`, `refactor/<scope>-<slug>`.
- **Commit Format (Conventional Commits):** `<type>(<scope>): <imperative summary>` (e.g., `fix(security): strip client x-company-id override in mod02-http`, `feat(pos): add blind Z-closure reconciliation`).

### Canonical CI/CD Pipeline (`.github/workflows/ci.yml` Blueprint)

```yaml
name: Sitto Ecosystem CI/CD
on:
  pull_request:
    branches: [main, staging]
  push:
    branches: [main, staging]

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  static-gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
          cache: "npm"
      - name: Verify Protected SIFEN Docs Untouched
        run: |
          if [ -n "${{ github.base_ref }}" ]; then
            git fetch origin "${{ github.base_ref }}" --depth=1
            if git diff --name-only "origin/${{ github.base_ref }}...HEAD" | grep -q "^docs/external/DocumentacionSifen/"; then
              echo "ERROR: docs/external/DocumentacionSifen/ must not be modified." && exit 1
            fi
          fi
      - run: npm ci
      - run: npx tsc --noEmit
      - run: npm run lint

  integration-test:
    needs: static-gate
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:17-alpine
        env:
          POSTGRES_USER: postgres
          POSTGRES_PASSWORD: postgres_ci_password
          POSTGRES_DB: postgres
        ports:
          - 54322:5432
        options: >-
          --health-cmd="pg_isready -U postgres"
          --health-interval=5s
          --health-timeout=5s
          --health-retries=10
    env:
      PGSSL_MODE: disable
      TEST_PGSSL_MODE: disable
      VITEST: "true"
      TEST_IAM_DATABASE_URL: postgresql://postgres:postgres_ci_password@127.0.0.1:54322/sitto_iam_test
      TEST_WORKSPACES_DATABASE_URL: postgresql://postgres:postgres_ci_password@127.0.0.1:54322/sitto_workspaces_test
      TEST_ERP_GATE_DATABASE_URL: postgresql://postgres:postgres_ci_password@127.0.0.1:54322/sitto_erp_gate_test
      TEST_GATE00_DATABASE_URL: postgresql://postgres:postgres_ci_password@127.0.0.1:54322/sitto_erp_gate00_test
      TEST_MOD01_DATABASE_URL: postgresql://postgres:postgres_ci_password@127.0.0.1:54322/sitto_erp_mod01_test
      TEST_MOD02_DATABASE_URL: postgresql://postgres:postgres_ci_password@127.0.0.1:54322/sitto_erp_mod02_test
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
          cache: "npm"
      - run: npm ci
      - run: npm run db:bootstrap:test
      - run: CI=1 npm test

  production-build:
    needs: integration-test
    runs-on: ubuntu-latest
    env:
      NODE_ENV: production
      SITTO_DEMO_ENABLED: "false"
      FISCAL_MODE: OFFLINE_VALIDATED
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
          cache: "npm"
      - run: npm ci
      - run: npm run build
```

---

## S3. Zero-Downtime DB Evolution & Backup/DR Protocol

1. **Expand-and-Contract Rule:**
   - *Phase 1 (Expand):* Add nullable columns, new tables, or concurrent indexes (`CREATE INDEX CONCURRENTLY`) in `prisma/*.sql`. Deploy code that writes both old & new fields.
   - *Phase 2 (Backfill):* Batched `UPDATE` (`LIMIT 1000` per transaction) avoiding full-table locks.
   - *Phase 3 (Contract):* Enforce `NOT NULL` / drop obsolete columns in the subsequent release after zero old replicas remain.
2. **Schema Tracking Ledger (`sys_schema_migrations`):** Record `(script_name, checksum_sha256, applied_at, execution_ms)` so `scripts/db-bootstrap-schemas.mjs` logs drift deterministically.
3. **Backup & Disaster Recovery Targets:**
   - **RPO `<= 5 min` / RTO `<= 30 min`:** Continuous WAL archiving (PITR) on Managed PG17 + automated encrypted daily logical `pg_dump` snapshots stored in off-region object storage, tested quarterly via automated restore into an ephemeral `*_dr_test` database + `npm run db:status`.

---

## S4. Cost-Elastic 3-Tramo Cloud Architecture

Aligned directly with `docs/negocio/NEG-01-LEANCANVAS_20261116_REV5.0.md` (§21 OPEX Elástico):

| Tramo | Scale Target | Monthly OPEX Target | Topology & Components | Trigger to Upgrade |
| :-: | :--- | :--- | :--- | :--- |
| **Tramo 1** (Validation) | `1`–`10` SMEs (~`150` users) | **USD 80 – 135 / mo** (`Gs. 499k–842k`) | Serverless/Container Next.js (`PG_POOL_MAX=5`) + Single Managed PG17 (PgBouncer Transaction Mode) + Cron Outbox Trigger + Sentry + Email | `> 10` active SMEs or BI reads competing with OLTP latency |
| **Tramo 2** (Traction) | `30`–`80` SMEs (~`1,500` users) | **USD 330 – 560 / mo** (`Gs. 2.06M–3.49M`) | Multi-replica Next.js + PG17 Primary + **Read Replica** (`Mod 16` BI/OData) + **Managed Redis** (rate limits, short locks, session cache) + **S3/R2 Storage** (attachments/receipts) | `> 80` SMEs or heavy daily batch exports/integrations |
| **Tramo 3** (Regional Scale) | `200+` SMEs (`5,000+` users) | **USD 750 – 1,200 / mo** (`Gs. 4.68M–7.49M`) | Consolidated 3-DB PG17 + **Range/Hash Partitioning** (`wal_ledger_entries`, `fin_journal_lines`, `sls_invoices`, `sys_audit_log`) + **Dedicated Async Worker Fleet** (BI/SAP exports, Outbox, WA/SMTP) + Edge CDN for `/workspaces` public catalog | Cross-country expansion (`LATAM` localization packs) |

---

## S5. Structured Observability, SLIs/SLOs & Health Contracts

### Structured JSON Log Schema (Stdout -> Log Aggregator)

```json
{
  "timestamp": "2026-12-07T19:30:00.123Z",
  "level": "info",
  "service": "sitto-ecosystem",
  "requestId": "0193a7b2-...",
  "route": "/api/v1/sales/invoices",
  "method": "POST",
  "status": 201,
  "tenantId": "company:12",
  "actorId": "account:0193...",
  "durationMs": 84,
  "dbQueryCount": 6,
  "errCode": null
}
```
*Redaction Mandate:* NEVER log `password`, `authorization` headers, cookies, `totpSecret`, `.p12` bytes, `RUC` bank account numbers, or raw SQL parameter values containing PII.

### Service Level Objectives (SLOs)

| Surface / Operation | SLI Target (`p95`) | Availability / Freshness | Hard Timeout |
| :--- | :--- | :--- | :--- |
| **POS Checkout & Inventory Lookup** | `< 150 ms` | `>= 99.9%` | `5,000 ms` |
| **ERP / Wallet ACID Mutations** | `< 300 ms` | `>= 99.9%` (Zero data loss) | `5,000 ms` |
| **Workspaces Kanban & Space Search** | `< 150 ms` | `>= 99.9%` | `5,000 ms` |
| **Mod 16 BI / Pivot / Query Manager** | `< 1,500 ms` | `>= 99.5%` | `15,000 ms` (`erp_readonly_role`) |
| **Outbox Async Processing Lag** | `< 10 s` | Zero silent drops (`DEAD_LETTER` alerted) | `30,000 ms` per job |

### Post-Deploy Verification Checklist
1. `GET /api/v1/health` -> `HTTP 200` `{ ok: true, db: "connected" }`.
2. `GET /api/v1/localization?ruc=80091234-9` -> `HTTP 200` valid Modulo 11 response.
3. Verify HTTP headers: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, absence of `X-Powered-By`, and `Cache-Control: no-store` on `/api/v1/*`.
4. Verify `/`, `/acceso`, `/erp`, `/erp/gate`, and `/workspaces` in Obsidian Dark and Crisp Light.
5. `npm run db:status` confirms clean baseline (`SITTO_DEMO_ENABLED=false`).
