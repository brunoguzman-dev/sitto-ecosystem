# Sitto Architecture Gate & Context Router (Token-Optimized)

Consult ONLY the blueprint section(s) matching your task before editing code.

## 15 Immutable Invariants (`INV-01..15`)

- **`INV-01` Bounded UI Separation:** `/erp` never mentions Workspaces/Wallet; `/workspaces` never mentions ERP modules.
- **`INV-02` Sitto ID Credential-Only:** `/acceso` uses `@handle`/email + password + TOTP MFA only (zero Google/Microsoft/Atlassian buttons).
- **`INV-03` SIFEN Guardrail:** NEVER read or touch `docs/external/DocumentacionSifen/`. Keep `FISCAL_MODE=OFFLINE_VALIDATED`.
- **`INV-04` Verified Tenant Context:** Derive `companyId`/`userId` strictly from verified session/Gate tokens; NEVER trust raw `x-company-id`, `?companyId=`, or `x-sitto-rpt-*` outside `VITEST === 'true'`.
- **`INV-05` PostgreSQL FORCE RLS:** Run all ERP DB queries inside `with*CompanyTx` (`SET LOCAL ROLE erp_app_user` + `set_config`).
- **`INV-06` Zero Float Math:** Use `ErpDecimal` (`BigInt` scaled) for all money, tax, FX, qty, and Wallet math; enforce `SUM(debit) === SUM(credit)`.
- **`INV-07` Idempotent Raw SQL Only:** Schema changes live in `prisma/*.sql` via `npm run db:bootstrap*`. NEVER run `npx prisma migrate` or runtime DDL.
- **`INV-08` Mutation Safety:** Enforce `Idempotency-Key`, `SELECT ... FOR UPDATE` (ordered), `version` checks, and `LIMIT <= 100` on list `GET`s.
- **`INV-09` Wallet & Access Boundaries:** Cafetería walk-ins need Check-in/out without Wallet; all reservations require Wallet `HOLD_LOCK` + SHA-256 ledger chain; `USER` top-ups require Platform Operator approval.
- **`INV-10` Paraguay 2026 Constants:** Source RUC Mod 11, Timbrados, IVA, RG 90, IPS (`9%`/`16.5%`), and SML from `src/lib/paraguay-*`.
- **`INV-11` Fail-Fast Prod Secrets:** Crash on boot in `NODE_ENV === 'production'` if encryption/backchannel keys are missing or `< 32` bytes.
- **`INV-12` Precision Studio v4.0:** Support Obsidian Dark (`html.sitto-dark`) & Crisp Light only (`--studio-*` tokens, `tabular-nums`, `lucide-react`); zero eyebrows, gradient text, emojis, or `border-l-4`.
- **`INV-13` Client Perf & Auth:** Use `next/dynamic` for ERP modules/maps, unified `sittoFetch`, never `demo-o2c`.
- **`INV-14` Token Economy:** Run `rg -n` first; read `<= 160` lines; NEVER full-read `> 2,000` LOC service files.
- **`INV-15` Mandatory Gate:** Run `npx tsc --noEmit`, `npm run lint`, `CI=1 npm test`, and `NODE_ENV=production npm run build`.

## Context Routing Table (Read Targeted Sections Only)

| Task Type | Blueprint File (`docs/architecture/blueprint/...`) |
| :--- | :--- |
| **Orientation / Terms / Token Limits** | `00-AI-CONTEXT-AND-TOKEN-PROTOCOL.md` (`#s1`–`#s4`) |
| **SRS Scope / Bounded Contexts / POS / B2B** | `01-SYSTEM-ARCHITECTURE-AND-SRS-MATRIX.md` (`#s1`–`#s5`) |
| **API Routes / PG17 / RLS / Wallet / Outbox** | `02-BACKEND-DATA-AND-DOMAIN-CONTRACTS.md` (`#s1`–`#s5`) |
| **UI / App Router / `sittoFetch` / PWA** | `03-FRONTEND-UX-AND-CLIENT-ARCHITECTURE.md` (`#s1`–`#s4`) |
| **Auth / Sitto ID / Gate / Risk Register** | `04-SECURITY-COMPLIANCE-AND-RISK-REGISTER.md` (`#s1`–`#s4`) |
| **OrbStack / CI-CD / Scaling / SLOs** | `05-DEVOPS-CICD-OBSERVABILITY-AND-SCALING.md` (`#s1`–`#s5`) |
| **Playbooks / Stage-1 Refactor / Vitest** | `06-SDLC-PLAYBOOKS-FOR-AI-AGENTS.md` (`#s1`–`#s6`) |
| **Standalone CRM (/crm) / ERP Evolution / SIFEN v150** | `07-ERP-CRM-AND-SIFEN-EVOLUTION-ARCHITECTURE.md` (`#s1`–`#s5`) |
| **CRM & ERP UI/UX Wireframes (/crm, /erp, /erp/pos)** | `08-ERP-AND-CRM-UI-UX-ARCHITECTURE.md` (`#s1`–`#s6`) |

## Forbidden Reads & Patterns
`docs/external/DocumentacionSifen/**`, `prisma/schema.prisma`, `prisma/rls_policies.sql`, `.next/**`, `package-lock.json`, full-file reads of `mod05`/`mod06`/`mod07`/`mod09`/`mod11`/`mod12`/`mod13`/`mod14`/`mod15`/`reporting`/`iam-postgres` services, `demo-o2c`, float math, and client-header tenant overrides.
