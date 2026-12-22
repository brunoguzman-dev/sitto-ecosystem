---
doc_id: ARCH-BP-00
version: 1.0.0
status: ACTIVE
load_when: First-time orientation, ambiguous domain terms, or planning multi-file tasks
depends_on:
  - AGENTS.md
  - PRODUCT.md
  - docs/srs/GOB_02_SRS_20261025_REV1.0.md
standards:
  - ISO/IEC/IEEE 42010
  - Progressive Context Disclosure
---

# 00 — AI Context Protocol, Token Economy & Master Glossary

## Section Index
- [S1. 3-Tier Progressive Context Architecture](#s1-3-tier-progressive-context-architecture)
- [S2. Token Economy & Surgical Code Reading Rules (TOK-01..08)](#s2-token-economy--surgical-code-reading-rules-tok-0108)
- [S3. Rule ID Taxonomy](#s3-rule-id-taxonomy)
- [S4. Master Domain Glossary (SRS / Paraguay Legal ↔ Code & SQL)](#s4-master-domain-glossary-srs--paraguay-legal--code--sql)

---

## S1. 3-Tier Progressive Context Architecture

AI models MUST load only the context tier required for the active task. Never preload all architecture blueprints into a single prompt.

```mermaid
flowchart TB
  T0["Tier 0: Always-On Entry (< 4.5 KB total)<br/>AGENTS.md + sitto-ui-ux-mandamientos.md + sitto-architecture-gate.md"]
  T1["Tier 1: On-Demand Operational Skill (~35 tokens idle)<br/>.agents/skills/sitto-architect-sdlc/SKILL.md + sitto-design-director/SKILL.md"]
  T2["Tier 2: Targeted Blueprint Slice (docs/architecture/blueprint/00..06)<br/>Read ONLY the file + ## Sx section matching the task"]
  Code["Tier 3: Surgical Source Slice<br/>rg/grep symbol -> read_file(StartLine, EndLine <= 160)"]

  T0 -->|"Classify task domain"| T1
  T1 -->|"Route via table"| T2
  T2 -->|"Verify contract & SQL"| Code
```

| Tier | Files | Purpose | Max Context Footprint |
| :--- | :--- | :--- | :--- |
| **Tier 0** | `AGENTS.md`, `.agents/rules/sitto-ui-ux-mandamientos.md`, `.agents/rules/sitto-architecture-gate.md` | Immutable invariants (`INV-01..15`), UI bans, routing table | `< 4.5 KB` for architecture gate |
| **Tier 1** | `.agents/skills/sitto-architect-sdlc/SKILL.md`, `.agents/skills/sitto-design-director/SKILL.md` | SDLC execution loop, UI recipes, verification commands | Loaded only when skill activates |
| **Tier 2** | `docs/architecture/blueprint/00..06-*.md` | Deep specs, C4 diagrams, schemas, risk register, CI/CD | Read `1`–`2` sections (`<= 180` lines) per turn |
| **Tier 3** | `src/**`, `prisma/*.sql`, `scripts/**` | Actual implementation targeted via `rg` + line ranges | Bounded `read_file` slices only |

---

## S2. Token Economy & Surgical Code Reading Rules (`TOK-01..08`)

| Rule ID | Mandatory Protocol | Rationale / Anti-Pattern Prevented |
| :--- | :--- | :--- |
| **`TOK-01`** | **Enforce Per-Task Context Budgets:** `XS` bugfix `<= 8k` tokens; `S` endpoint/UI component `<= 15k`; `M` multi-layer feature `<= 25k`; `L` cross-module refactor `<= 45k`. | Prevents context-window saturation and early loss of invariant recall. |
| **`TOK-02`** | **Search Before Reading (`rg -n`):** Locate exact symbol, route handler, or table name with `rg` / `grep` before calling `read_file`. | Eliminates blind file-tree wandering and speculative reads. |
| **`TOK-03`** | **Bounded Reads (`<= 160` Lines):** Always pass `StartLine` and `EndLine` when reading files `> 200` lines. Never re-read unchanged slices in the same session. | Cuts input token consumption by `70%`–`90%` on service files. |
| **`TOK-04`** | **Mega-File Full-Read Ban:** NEVER read these large files end-to-end; inspect only the target method slice:<br/>• `src/modules/purchasing/mod06-postgres.service.ts` (`~6,982` L)<br/>• `src/modules/sales/mod05-postgres.service.ts` (`~6,160` L)<br/>• `src/modules/hr/mod14-postgres.service.ts` (`~5,038` L)<br/>• `src/modules/inventory/mod09-postgres.service.ts` (`~4,917` L)<br/>• `src/modules/reporting/reporting-postgres.service.ts` (`~4,138` L)<br/>• `src/modules/production/mod11-postgres.service.ts` (`~4,105` L)<br/>• `src/modules/mdm/mod07-postgres.service.ts` (`~4,023` L)<br/>• `src/modules/service/mod13-postgres.service.ts` (`~3,739` L)<br/>• `src/modules/projects/mod15-postgres.service.ts` (`~3,144` L)<br/>• `src/iam/iam-postgres.service.ts` (`~2,538` L)<br/>• `src/modules/mrp/mod12-postgres.service.ts` (`~2,325` L) | Reading even two of these files whole wastes `> 50,000` tokens. |
| **`TOK-05`** | **Hard Exclusion Paths:** Never list, read, or edit:<br/>• `docs/external/DocumentacionSifen/**` (protected DNIT external spec)<br/>• `prisma/schema.prisma` & `prisma/rls_policies.sql` (legacy inactive artifacts)<br/>• `.next/**`, `node_modules/**`, `tsconfig.tsbuildinfo`, `package-lock.json` | Avoids policy violations, stale schema hallucinations, and lockfile bloat. |
| **`TOK-06`** | **State Tag Awareness:** Respect lifecycle tags `[LIVE]`, `[STAGE-1-HARDEN]`, `[STAGE-2-SCALE]`, and `[GREENFIELD]` across blueprints. | Stops agents from copying deprecated `demo-o2c`, in-memory `IamService`, or `x-company-id` spoofing patterns. |
| **`TOK-07`** | **Delegate Broad Exploration:** For `> 5` directory/file surveys across modules, invoke the `research` subagent with a strict output schema. | Keeps main coordinator context clean for implementation and verification. |
| **`TOK-08`** | **Concise Output & Diffs:** Cite rule IDs (e.g., `SEC-04`, `FIN-01`) instead of re-explaining rules; emit targeted `edit_file` patches instead of rewriting entire files. | Minimizes output token cost and preserves existing comments/docstrings. |

---

## S3. Rule ID Taxonomy

| Prefix | Blueprint File | Scope |
| :--- | :--- | :--- |
| **`INV-01..15`** | `.agents/rules/sitto-architecture-gate.md` | Always-on non-negotiable engineering invariants |
| **`TOK-01..08`** | `00-AI-CONTEXT-AND-TOKEN-PROTOCOL.md` | Context routing, reading limits, excluded paths |
| **`ARCH-01..06`** | `01-SYSTEM-ARCHITECTURE-AND-SRS-MATRIX.md` | Bounded contexts, ACL bridges, ADRs, greenfield targets |
| **`API-01..08`** | `02-BACKEND-DATA-AND-DOMAIN-CONTRACTS.md` | 4-layer Next.js API handlers, pagination, RFC 9457, idempotency |
| **`DB-01..10`** | `02-BACKEND-DATA-AND-DOMAIN-CONTRACTS.md` | PG17 multi-DB topology, RLS `erp_app_user`, PgBouncer, Outbox |
| **`FIN-01..09`** | `02-BACKEND-DATA-AND-DOMAIN-CONTRACTS.md` | `ErpDecimal`, double-entry, Sitto Wallet hash-chain, Paraguay 2026 |
| **`FE-01..10`** | `03-FRONTEND-UX-AND-CLIENT-ARCHITECTURE.md` | Surface modes, `next/dynamic`, `sittoFetch`, Precision Studio v4.0 |
| **`SEC-01..12`** | `04-SECURITY-COMPLIANCE-AND-RISK-REGISTER.md` | Sitto ID sessions, anti-spoofing, AES-256-GCM, 20-item risk register |
| **`OPS-01..09`** | `05-DEVOPS-CICD-OBSERVABILITY-AND-SCALING.md` | OrbStack `:54322`, CI/CD GitHub Actions, 3-Tramo cloud, SLOs |
| **`QA-01..08`** | `06-SDLC-PLAYBOOKS-FOR-AI-AGENTS.md` | Vitest 4-layer testing, refactoring playbooks, 14-point gate |
| **`CRM-01..06`** | `07-ERP-CRM-AND-SIFEN-EVOLUTION-ARCHITECTURE.md` | Standalone `/crm` surface, Lead-to-Quote bridge, Connect/WS ACL |
| **`SIF-01..06`** | `07-ERP-CRM-AND-SIFEN-EVOLUTION-ARCHITECTURE.md` | Deterministic `ErpDecimal` SIFEN v150 5-stage pipeline (TIPS-SA pattern) |
| **`UX-01..08`** | `08-ERP-AND-CRM-UI-UX-ARCHITECTURE.md` | Visual wireframes, mobile-first flows & navigation for `/crm`, `/erp` & `/erp/pos` |

---

## S4. Master Domain Glossary (SRS / Paraguay Legal ↔ Code & SQL)

| Spanish SRS / Paraguay Term | Canonical Code / SQL Identifier | Context & Technical Meaning |
| :--- | :--- | :--- |
| **Sociedad / Empresa (ERP)** | `company_id` / `adm_companies` | Legal accounting entity inside Sitto ERP (`sitto_erp_db`, `gate00`, `mod01`, `mod02`). Isolated by PostgreSQL `FORCE ROW LEVEL SECURITY`. |
| **Organización (IAM / Workspaces)** | `org_id` / `iam_organizations` | Collaborative workspace tenant in `sitto_iam_db` and `sitto_workspaces_db`. Bridged to `company_id` only via verified ACL/Gate mapping. |
| **Identidad Única (`Sitto ID`)** | `sittoAccountId` / `iam_accounts` | Unified user credential (`@handle` or email + PBKDF2-HMAC-SHA256 password + TOTP MFA). Cookie `HttpOnly` SHA-256 digest in `iam_sessions`. |
| **Gate ERP** | `/erp/gate` / `adm_company_auth_policies` | Company-level ERP entry gate enforcing Company Code/Invite Token, Step-Up MFA, and IP Allowlist before issuing ERP tenant session. |
| **Socio de Negocio (BP)** | `bp_master` (`Mod 07`) | Unified third-party master (`CLIENT`, `SUPPLIER`, `ALLY`, `MIXED`) feeding CRM, Sales, Purchasing, Finance, and ACL partner settlements. |
| **Plan de Cuentas / Asiento** | `fin_coa_accounts` / `fin_journal_entries` | Trimoneda general ledger (`LC` Local `PYG`, `SC` System `USD`, `FC` Foreign Currency) governed by `ErpDecimal` (`SUM(debit) == SUM(credit)`). |
| **RUC Módulo 11 (Paraguay)** | `validateParaguayRuc` (`src/lib/paraguay-fiscal-docs.ts`) | Paraguayan taxpayer ID (`base-dv`); check digit computed via Modulo 11 algorithm. Registration must not hard-block users without RUC unless fiscal emission requires it. |
| **Timbrado DNIT** | `adm_fiscal_timbrados` (`Mod 01`) | 8-digit DNIT authorization with `valid_from`..`valid_to` and `estab-punto-numero` sequence lock (`SELECT ... FOR UPDATE`). |
| **DE v150 / CDC / KuDE** | `src/modules/sifen/` (`Mod 17` SQL) | Paraguayan Electronic Tax Document XML v150, 44-digit Control Code (`CDC`), and PDF representation (`KuDE`). Operates strictly in `FISCAL_MODE=OFFLINE_VALIDATED`. |
| **Libro RG 90 / Form. 120** | `fin_py_rg90_ledger` (`Mod 02/16`) | DNIT Resolución General 90 purchase/sales tax ledger and monthly VAT Form 120 aggregation (`10%`, `5%`, `EXENTO`). |
| **Nómina PY 2026 (IPS / MTESS / SML)** | `src/lib/paraguay-catalog-2026.ts` (`Mod 14`) | Statutory parameters (Nov 2026): SML `3.044.000 Gs.`, IPS `9%` employee / `16.5%` employer, Aguinaldo, Art. 218/87/91/94 Labor Code, `pain.001` bank export. |
| **Punto de Venta / Caja (PDV)** | `sls_pos_sessions`, `sls_official_receipts` | Counter sales terminal (`SRS ERP 17`). Shift open, cash in/drop (*sangría*), *Corte X* (mid-shift), *Corte Z* (final blind reconciliation), mixed tenders. |
| **Espacios Aliados & Walk-in** | `ws_spaces`, `ws_reservations`, `ws_walkin_visits` | 4 categories: `Coworkings`, `Oficinas Privadas`, `Cafeterías`, `Otros`. Cafeteria walk-ins use Check-in/Check-out without Wallet; all reservations require Sitto Wallet holds. |
| **Billetera Sitto (`Sitto Wallet`)** | `wal_accounts`, `wal_ledger_entries`, `wal_topup_requests` | Exclusive Workspaces credit ledger (`PYG`, integer minor units, SHA-256 hash chain). Top-ups via SIPAP transfer + WhatsApp confirmation; holds lock/settle/release. |
| **Comisión Red / Take-Rate** | `500..2000` bps (`5%`–`20%`) | Platform take-rate managed by Sitto across allied spaces (`10%`–`12%` Cafeterías on `50.000 Gs.` min consumption; `15%`–`20%` Coworkings/Offices; `2%` Wallet SIPAP consolidation fee). |
| **Servicios Tercerizados** | `ws_b2b_*` `[GREENFIELD]` | Integrated B2B professional services marketplace inside Workspaces (`SRS Workspace 05`) using Wallet escrow milestones. |
