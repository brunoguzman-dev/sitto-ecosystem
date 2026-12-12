---
doc_id: ARCH-BP-06
version: 1.0.0
status: ACTIVE
load_when: Executing feature work, refactoring, Vitest writing, bug fixing, or PR code review
depends_on:
  - docs/architecture/blueprint/00-AI-CONTEXT-AND-TOKEN-PROTOCOL.md
  - docs/architecture/REFACTORING_ROADMAP.md
  - vitest.config.ts
standards:
  - Test-Driven Bug Reproduction
  - Strangler-Fig Refactoring
  - Conventional Commits
---

# 06 — SDLC Playbooks & Quality Gates for AI Agents

## Section Index
- [S1. Universal AI Execution Loop (5 Phases)](#s1-universal-ai-execution-loop-5-phases)
- [S2. Playbook A — Feature & Greenfield Module Implementation](#s2-playbook-a--feature--greenfield-module-implementation)
- [S3. Playbook B — Safe Legacy Refactoring (Strangler-Fig Alpha -> MVP)](#s3-playbook-b--safe-legacy-refactoring-strangler-fig-alpha---mvp)
- [S4. Playbook C — Testing & Quality Assurance Standards (QA-01..08)](#s4-playbook-c--testing--quality-assurance-standards-qa-0108)
- [S5. Playbook D — Bug Triage & Query Performance Tuning](#s5-playbook-d--bug-triage--query-performance-tuning)
- [S6. Master 14-Point AI Pre-Commit & Code Review Gate](#s6-master-14-point-ai-pre-commit--code-review-gate)

---

## S1. Universal AI Execution Loop (5 Phases)

```text
[1. Classify & Route] -> Read ONLY the blueprint section(s) matching the task (Tier 0 table).
         |
[2. Surgical Locate]  -> Use rg/grep to pinpoint target lines; bounded read_file (<= 160 lines).
         |
[3. Contract Check]   -> Verify RLS, ErpDecimal, Idempotency, Dark/Light UI, and Risk impacts.
         |
[4. Atomic Edit]      -> Apply minimal cohesive diffs; preserve unrelated comments/docstrings.
         |
[5. Verify Gate]      -> Run tsc + lint + Vitest (isolated *_test DBs) + production build.
```

---

## S2. Playbook A — Feature & Greenfield Module Implementation

Execute strictly in bottom-up dependency order so TypeScript types and SQL constraints catch mismatches immediately:

1. **Schema First (`prisma/*.sql`):**
   - Add idempotent DDL (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, composite `(company_id, ...)` indexes, `UNIQUE (company_id, idempotency_key)` for mutations).
   - Enable `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` for every ERP table (`DB-02`).
   - Run `npm run db:bootstrap:test` to verify SQL syntax and idempotency on `:54322`.
2. **Domain Types & Pure Math (`src/modules/<mod>/types.ts`, `modXX-shared.ts`):**
   - Define strict DTO interfaces and Zod/manual payload validators.
   - Implement all monetary/quantity/rate math using `ErpDecimal` (`FIN-01`, `FIN-02`) and Paraguay constants from `src/lib/paraguay-catalog-2026.ts` (`FIN-08`).
3. **PostgreSQL Service (`src/modules/<mod>/modXX-postgres.service.ts`):**
   - Execute inside `withMod02CompanyTx` / `withPgCompanyTx` / `withWorkspacesTx`.
   - Enforce `SELECT ... FOR UPDATE` on balances/sequences (`DB-09`), `version` check (`API-04`), paginated `LIMIT <= 100` (`API-02`), and transactional outbox inserts (`sys_outbox_events`) when cross-context sync is needed.
   - Write brief JSDoc on public methods documenting **contract, transactional side effects, and preconditions**.
4. **HTTP Adapter & Route Handler (`modXX-http.ts` -> `src/app/api/v1/.../route.ts`):**
   - Resolve `ctx` strictly from verified session/Gate (`SEC-04`). Reject unauthenticated requests when `SITTO_DEMO_ENABLED=false`.
   - Enforce `Idempotency-Key` on financial/inventory/wallet mutations (`API-03`).
5. **UI Surface (`src/components/...`):**
   - Check `ARCH-01` (ERP vs Workspaces isolation) and `FE-06..10` (Obsidian Dark & Crisp Light `--studio-*` tokens, zero eyebrows/emojis/gradients/`border-l-4`, `tabular-nums`, `lucide-react`, explicit `<label>`).
   - Wire through unified `sittoFetch` (`FE-04`) and register with `next/dynamic` in `ErpModuleScreenShell.tsx` (`FE-01`).
6. **Vitest Integration Suite (`src/modules/__tests__/` or `<mod>/__tests__/`):**
   - Test happy path, cross-tenant RLS rejection, concurrency/idempotency, and validation errors (`§S4`).

---

## S3. Playbook B — Safe Legacy Refactoring (Strangler-Fig Alpha -> MVP)

Follow this exact dependency-safe order when executing `REFACTORING_ROADMAP.md` (`[STAGE-1-HARDEN]`):

| Wave | Refactoring Scope | Safety Guardrail Before Deleting Legacy |
| :-: | :--- | :--- |
| **Wave 1** | **Close HTTP Spoofing (`mod01`, `mod02`, `reporting`, `mod14`, `workspaces-wallet`)** | Keep `x-mod02-direct-pg` / `x-hr-simulate-perms` gated behind `process.env.VITEST === 'true' && process.env.NODE_ENV !== 'production'` so existing Vitest suites keep running while production is 100% locked down. |
| **Wave 2** | **Fail-Fast Production Secrets & Runtime DDL Removal** | Enforce `NODE_ENV === 'production'` key checks (`SEC-10`); move `workspaces-pg.ts` DDL strictly to `prisma/sitto_workspaces_schema.sql`. |
| **Wave 3** | **Unify `sittoFetch` & Rewire `demo-o2c` UI Screens** | Replace `src/components/erp/o2c/*` view by view (`/sales/quotations` -> `/orders` -> `/deliveries` -> `/invoices` -> `/reports`, then `/business-partners/master`, `/banking/incoming-payments`, `/inventory/items`) onto real `/api/v1/*` PG endpoints; delete `o2c/*` and `demo-*` routes only after all 54+ Vitest suites & build pass. |
| **Wave 4** | **Persist Auth Gate, TOTP MFA & `ASIENTOS_HR` to PG** | Dual-verify `SittoErpGateView` against `sitto_erp_db` and `WorkspacesWalletPanel` (`ASIENTOS_HR`) against `sitto_workspaces_db`; remove `ErpAuthGateService` & `WorkspacesService` in-memory fallbacks. |
| **Wave 5** | **Bundle Code-Splitting & Query Hardening (`Stage 2`)** | Convert `ErpModuleScreenShell.tsx` to `next/dynamic`; add missing `LIMIT` clauses & composite indexes; migrate ERP schemas into consolidated `sitto_erp_db`. |

---

## S4. Playbook C — Testing & Quality Assurance Standards (`QA-01..08`)

Tests execute in Vitest (`vitest.config.ts`) against isolated `*_test` PostgreSQL 17 databases on `127.0.0.1:54322` (`maxThreads: 4`, `PG_POOL_MAX: 4`).

| Rule ID | Mandatory Testing Standard |
| :--- | :--- |
| **`QA-01`** | **Real PostgreSQL Over Mocks:** Business services and HTTP handlers MUST be tested against real `*_test` PostgreSQL instances (`RLS` active under `erp_app_user`), never mocking out `pg` SQL execution. |
| **`QA-02`** | **4 Mandatory Test Layers per Feature:** (1) Domain/`ErpDecimal`/Paraguay tax unit tests; (2) Cross-tenant RLS isolation tests; (3) Concurrency (`Promise.all`) & `Idempotency-Key` tests; (4) SSR/component render tests when UI changes. |
| **`QA-03`** | **Cross-Tenant Negative Proof:** Every new ERP/Workspaces endpoint test suite MUST create **Tenant A** and **Tenant B**, assert Tenant B receives `0` rows / `403` / `404` on Tenant A IDs, and test spoofed `x-company-id` headers are ignored/rejected. |
| **`QA-04`** | **Concurrency & Financial Balance Assertions:** Wallet/POS/Inventory tests MUST run parallel `Promise.all` bursts verifying: `balance_available_pyg >= 0`, `SUM(debit) === SUM(credit)`, sequential Timbrado numbering without gaps/duplicates, and intact SHA-256 ledger hash chains. |
| **`QA-05`** | **Test Isolation Cleanup:** Use unique per-test company/org prefixes (`crypto.randomUUID()`) or transactional cleanup so parallel Vitest threads (`maxThreads: 4`) never collide. |
| **`QA-06`** | **No Skipped or Relaxed Assertions:** Never mark broken tests `.skip` or weaken status/amount assertions to make CI pass. |
| **`QA-07`** | **UI Dual-Theme & Craft Check:** Verify affected UI renders cleanly in Obsidian Dark (`html.sitto-dark`) and Crisp Light without horizontal overflow at `375px` or `1280px`. |
| **`QA-08`** | **Full Gate Before Commit:** Always run the 4-command verification gate (`§S6`) after the final edit. |

---

## S5. Playbook D — Bug Triage & Query Performance Tuning

1. **Reproduce First:** Write a minimal failing Vitest test reproducing the bug (or cross-tenant leak) *before* editing production code.
2. **Isolate Layer:** Determine whether failure is HTTP Auth (`modXX-http.ts`), Business/Decimal (`modXX-postgres.service.ts`), SQL/RLS (`prisma/*.sql`), or Client State (`sittoFetch`/component).
3. **SQL Performance Triage:**
   - Run `EXPLAIN (ANALYZE, BUFFERS)` in a local transaction under `SET LOCAL ROLE erp_app_user` and `set_config('app.current_company_id', ...)`.
   - Eliminate N+1 queries inside loops by batching with `WHERE id = ANY($1::bigint[])` or SQL CTEs/`json_agg`.
   - Ensure every filtered `WHERE company_id = $1 ... ORDER BY ... LIMIT $N` hits a composite index (`DB-08`).

---

## S6. Master 14-Point AI Pre-Commit & Code Review Gate

Before reporting any task complete, verify every applicable item:

- [ ] **1. Bounded Context (`INV-01`, `ARCH-01`):** Zero cross-contamination between `/erp`, `/workspaces`+`Wallet`, and `/acceso` UI.
- [ ] **2. SIFEN Boundary (`INV-03`, `FIN-09`):** `docs/external/DocumentacionSifen/` untouched; `FISCAL_MODE=OFFLINE_VALIDATED` preserved.
- [ ] **3. Sitto ID Exclusivity (`INV-02`, `ARCH-02`):** Credential + TOTP only; zero social login buttons.
- [ ] **4. Tenant Isolation (`INV-04`, `SEC-04`):** Context derived solely from verified session/Gate; `FORCE RLS` + `erp_app_user` active.
- [ ] **5. Privilege & Wallet Safety (`SEC-05`, `SEC-06`):** Zero `fallbackSuperuser=true`; `USER` wallet top-ups restricted to Platform Operator.
- [ ] **6. Precision Math (`INV-06`, `FIN-01..03`):** `ErpDecimal` used for all money/tax/FX/qty; `SUM(debit) == SUM(credit)` verified.
- [ ] **7. Concurrency & Idempotency (`API-03`, `API-04`, `DB-09`):** `Idempotency-Key`, `SELECT ... FOR UPDATE`, and `version` checks on mutations.
- [ ] **8. Pagination & Timeouts (`API-02`, `DB-10`):** Every `GET` list enforces `LIMIT <= 100` and composite `(company_id, ...)` index.
- [ ] **9. Schema Discipline (`INV-07`, `DB-01`, `DB-04`):** Idempotent `prisma/*.sql` via `npm run db:bootstrap*`; zero runtime DDL; zero `prisma migrate`.
- [ ] **10. Secrets Hygiene (`SEC-10`, `SEC-11`):** Zero hardcoded prod fallbacks or PII in logs; AES-256-GCM keys fail-fast in prod.
- [ ] **11. Precision Studio UI (`FE-06..10`):** Dark + Light `--studio-*` parity, `tabular-nums`, `lucide-react`, zero eyebrows/emojis/gradients/`border-l-4`.
- [ ] **12. Client Performance (`FE-01..04`):** `next/dynamic` for heavy/ERP modules, `sittoFetch` unified auth client, no `demo-o2c` usage.
- [ ] **13. Test Coverage (`QA-01..06`):** Real `*_test` PG tests passing, including negative cross-tenant & concurrency checks.
- [ ] **14. Mandatory CLI Gate Passed After Final Edit:**
  ```bash
  npx tsc --noEmit
  npm run lint
  CI=1 npm test
  NODE_ENV=production npm run build
  ```
