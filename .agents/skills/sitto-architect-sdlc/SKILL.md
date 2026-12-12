---
name: sitto-architect-sdlc
description: Operational SDLC runbook for Sitto Ecosystems. Activate when designing, implementing, refactoring, testing, or reviewing backend APIs, PostgreSQL schemas, frontend routes, security controls, or DevOps pipelines.
---

# Sitto Architect & SDLC Runbook

Execute every engineering task in Sitto Ecosystems with minimal context token waste and strict compliance with the SRS and Precision Studio v4.0 standards.

## 1. Context Routing & Surgical Reading
1. Identify your task domain from `.agents/rules/sitto-architecture-gate.md`.
2. Read **only** the matching section(s) of `docs/architecture/blueprint/00..06-*.md` using bounded `StartLine`/`EndLine` slices.
3. Locate target code with `rg -n "<symbol|route|table>" src/ prisma/ scripts/`.
4. Read `<= 160` lines around the match. **Never** read `> 2,000`-line service files (`mod05`, `mod06`, `mod07`, `mod09`, `mod11`, `mod12`, `mod13`, `mod14`, `mod15`, `reporting`, `iam-postgres`) in full.
5. **Hard Exclusion:** Never read or touch `docs/external/DocumentacionSifen/`, `prisma/schema.prisma`, or `prisma/rls_policies.sql`.

## 2. Backend & Database Contract Check
Before writing or modifying API/DB code, confirm:
- **4-Layer Separation:** `src/app/api/v1/.../route.ts` -> `modXX-http.ts` -> `modXX-postgres.service.ts` -> `with*CompanyTx` (`SET LOCAL ROLE erp_app_user` + `set_config('app.current_company_id', ..., true)`).
- **Zero Header/Query Spoofing:** Derive `companyId` and `userId` strictly from verified session/Gate tokens (`04-SECURITY-COMPLIANCE-AND-RISK-REGISTER.md#s1-identity-authentication--session-lifecycle-sec-0112`).
- **Financial & Concurrency Integrity:** Use `ErpDecimal` (`src/erp/kernel/core-engines/decimal.ts`) for all numeric math, `SELECT ... FOR UPDATE` in deterministic order, `Idempotency-Key` on mutations, `version` optimistic locking, and `LIMIT <= 100` on `GET` lists.
- **Schema Discipline:** Add idempotent SQL to `prisma/*.sql` with `FORCE ROW LEVEL SECURITY` and composite `(company_id, ...)` indexes; apply via `npm run db:bootstrap:test`. Never execute runtime DDL or `npx prisma migrate`.

## 3. Frontend & UX Contract Check
When touching UI (`src/app/` or `src/components/`):
- Activate `sitto-design-director` and verify `DESIGN.md` + `.agents/rules/sitto-ui-ux-mandamientos.md`.
- Maintain strict separation: `/erp` (no Workspaces/Wallet), `/workspaces` (no ERP modules), `/acceso` (credentials + TOTP only).
- Use `var(--studio-*)` tokens for Obsidian Dark (`html.sitto-dark`) & Crisp Light parity, `tabular-nums` on numbers/amounts, `lucide-react` icons, `next/dynamic` for ERP module screens/maps, and unified `sittoFetch` (never `demo-o2c`).
- Zero eyebrows above `H1/H2/H3`, zero gradient text, zero emojis, zero `border-l-4` accents on rounded cards.

## 4. Risk Mitigation & Testing Protocol
For any non-trivial change, check affected rows in `docs/architecture/blueprint/04-SECURITY-COMPLIANCE-AND-RISK-REGISTER.md#s4-enterprise-risk-register-risk-0120` and write Vitest tests (`src/modules/__tests__/`) against isolated `*_test` PG17 databases (`127.0.0.1:54322`) covering:
1. Domain / `ErpDecimal` / Paraguay 2026 rules.
2. Cross-tenant RLS isolation (Tenant B cannot read/mutate Tenant A, spoofed headers rejected).
3. Concurrency (`Promise.all`) & `Idempotency-Key` replay safety.

## 5. Mandatory Verification Gate
After your final edit, execute in sequence and report exact pass/fail status:
```bash
npx tsc --noEmit
npm run lint
CI=1 npm test          # Requires PostgreSQL test DBs running on :54322
NODE_ENV=production npm run build
```
If modifying only documentation/rules without touching runtime code, verify `npx tsc --noEmit`, `npm run lint`, and relative Markdown links.
