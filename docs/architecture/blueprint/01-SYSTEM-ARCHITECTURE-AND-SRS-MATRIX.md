---
doc_id: ARCH-BP-01
version: 1.0.0
status: ACTIVE
load_when: Designing cross-module features, checking SRS coverage, resolving domain boundaries, or implementing POS/B2B Marketplace
depends_on:
  - docs/srs/GOB_02_SRS_20261025_REV1.0.md
  - PRODUCT.md
  - docs/negocio/NEG-01-LEANCANVAS_20261116_REV5.0.md
standards:
  - ISO/IEC/IEEE 42010
  - C4 Model (Level 1-2)
  - ISO/IEC 25010
---

# 01 — System Architecture, Bounded Contexts & SRS Traceability Matrix

## Section Index
- [S1. C4 Level 1 & Level 2 Architecture](#s1-c4-level-1--level-2-architecture)
- [S2. Bounded Contexts & Anti-Corruption Layer (ARCH-01..06)](#s2-bounded-contexts--anti-corruption-layer-arch-0106)
- [S3. Complete 28-Domain SRS Traceability Matrix](#s3-complete-28-domain-srs-traceability-matrix)
- [S4. Target Blueprints for Incomplete SRS Domains (PDV & Servicios Tercerizados)](#s4-target-blueprints-for-incomplete-srs-domains-pdv--servicios-tercerizados)
- [S5. Architecture Decision Records (ADR-001..008)](#s5-architecture-decision-records-adr-001008)

---

## S1. C4 Level 1 & Level 2 Architecture

Sitto Ecosystems is structured as a **Domain-Driven Modular Monolith** built on Next.js 14 (App Router), strict TypeScript, Tailwind CSS (*Precision Studio v4.0*), and PostgreSQL 17+. It serves two independent commercial products (**Sitto ERP** and **Sitto Workspaces + Sitto Wallet**) unified exclusively beneath the **Sitto ID** authentication plane.

```mermaid
flowchart TB
  subgraph Clients["C4 Level 1: Actors & Delivery Surfaces"]
    U_ERP["SME Admin / Accountant / Cashier<br/>(/erp, /erp/pos)"]
    U_WS["Team Leader / Collaborator<br/>(/workspaces)"]
    U_HOST["Allied Host & B2B Provider<br/>(Workspaces Partner Surface)"]
    U_HOME["Prospect / Returning User<br/>(/ Sitto Home & /acceso Sitto ID)"]
  end

  subgraph App["C4 Level 2: Sitto Modular Monolith (Next.js 14 + PWA + Node 20)"]
    UI["App Router UI & RSC Shell<br/>Precision Studio v4.0 (Dark/Light)"]
    API["REST + OData v4 Gateway (/api/v1/*)<br/>Auth/Gate Middleware + Idempotency"]
    subgraph Domains["Isolated Business Contexts"]
      D_IAM["Sitto ID Context (src/iam/)<br/>PBKDF2, TOTP, HttpOnly Sessions"]
      D_GATE["ERP Gate Context (src/erp/auth-gate/)<br/>Company Policy & Step-Up Auth"]
      D_ERP["Sitto ERP Mod 01-17 + Kernel<br/>(ErpDecimal, PY 2026, SIFEN Offline)"]
      D_WS["Sitto Workspaces + Wallet + B2B<br/>(Projects, Kanban, Spaces, Ledger)"]
    end
    ACL["Anti-Corruption Layer & Outbox Worker<br/>(sys_outbox_events / SKIP LOCKED)"]
  end

  subgraph Data["PostgreSQL 17+ Persistence Plane (FORCE RLS)"]
    DB_IAM[("sitto_iam_db<br/>(15 tables)")]
    DB_WS[("sitto_workspaces_db<br/>(15+ tables)")]
    DB_GATE[("sitto_erp_db<br/>(6 tables)")]
    DB_G00[("sitto_erp_gate00<br/>(Outbox, Audit, Seq)")]
    DB_M01[("sitto_erp_mod01_db<br/>(60 tables: Admin, RBAC, Timbrados)")]
    DB_M02[("sitto_erp_mod02_db<br/>(Mod 02-18 + analytics.*)")]
  end

  subgraph External["External & Regulated Boundaries"]
    EXT_SIPAP["SIPAP Bank Transfer + WhatsApp<br/>(Manual Verification Today -> API Future)"]
    EXT_PAY["Future Local Payment Gateway<br/>(Bancard / Pagopar Webhook Adapter)"]
    EXT_SIFEN["DNIT SIFEN v150 Boundary<br/>(STRICTLY OFFLINE_VALIDATED)"]
  end

  U_HOME --> UI
  U_ERP --> UI
  U_WS --> UI
  U_HOST --> UI
  UI --> API
  API --> D_IAM & D_GATE & D_ERP & D_WS
  D_IAM --> DB_IAM
  D_GATE --> DB_GATE
  D_ERP --> DB_G00 & DB_M01 & DB_M02
  D_WS --> DB_WS
  D_ERP -.->|"Async Events"| ACL
  D_WS -.->|"Async Events"| ACL
  ACL -.-> DB_G00 & DB_M02 & DB_WS
  D_WS -.-> EXT_SIPAP & EXT_PAY
  D_ERP -.->|"XML + CDC + KuDE Only"| EXT_SIFEN
```

---

## S2. Bounded Contexts & Anti-Corruption Layer (`ARCH-01..06`)

| Rule ID | Bounded Context Rule |
| :--- | :--- |
| **`ARCH-01`** | **Strict UI & Route Separation:** `/erp/*` MUST contain zero references to Workspaces, Spaces, or Sitto Wallet. `/workspaces/*` MUST contain zero references to ERP accounting, purchasing, inventory, or SIFEN modules. `/` (Sitto Home) acts solely as a clean launcher between `/erp`, `/workspaces`, and `/acceso`. |
| **`ARCH-02`** | **Sitto ID Credential Exclusivity:** `/acceso` (`Sitto ID`) authenticates exclusively via `@handle` or email + password + MFA TOTP (`RFC 6238`). Never render Google, Microsoft Entra ID, or Atlassian login buttons (`AGENTS.md` Rule 3, `DESIGN.md` §5). |
| **`ARCH-03`** | **No Cross-Database Joins or Foreign Keys:** `sitto_iam_db`, `sitto_workspaces_db`, and ERP databases NEVER query each other via SQL joins or DB links. Identity coupling uses immutable opaque keys (`sitto_account_id`, `org_id`, `company_id`). |
| **`ARCH-04`** | **Anti-Corruption Layer (ACL) for SRS Bridges:** All SRS cross-domain flows execute server-side through versioned outbox events or dedicated ACL adapters, preserving domain autonomy. |
| **`ARCH-05`** | **Operator ERP vs. Client Tenant Separation:** When Sitto Wallet consolidates monthly invoices or settles payouts to allied cafes/coworkings/B2B providers (`SRS Workspace 04/05/06`), those financial entries post into Sitto's **Platform Operator ERP** (`Mod 02/06/08/17`), never mutating client SME tenants' ledgers. |
| **`ARCH-06`** | **Stage-2 ERP Consolidation Path:** Currently ERP spans `erpGate` + `gate00` + `mod01` + `mod02`. In Stage 2 (`REFACTORING_ROADMAP.md` §2.2), consolidate those 4 ERP databases into a single `sitto_erp_db` using PostgreSQL schemas (`gate00`, `adm`, `fin`, `sls`, `pur`, `inv`, `hr`, `analytics`) while keeping `sitto_iam_db` and `sitto_workspaces_db` physically independent. |

### Cross-Domain ACL Integration Contracts

| SRS Bridge | Source Context | Target Context | Sync Mechanism & Key | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Auth & Org Sync** | `Sitto ID` (`iam_organizations`) | `ERP Gate` (`adm_companies`) | Outbox event `iam.org.provisioned` + `/erp/gate` membership verification (`[STAGE-1-HARDEN]` persist to PG) | `[STAGE-1-HARDEN]` |
| **ERP Projects ↔ WS Kanban** | `ERP Mod 15` (`prj_projects`) | `WS Mod 01/02` (`ws_projects`, `ws_tasks`) | Optional opt-in link `erp_project_ref` via ACL service; tasks roll up logged hours without exposing ERP GL in `/workspaces` | `[STAGE-2-SCALE]` |
| **ERP HR ↔ WS Teams** | `ERP Mod 14` (`hr_employees`) | `WS Mod 03` (`ws_teams`, `ws_project_members`) | `iam.member.synced` event mapping `sitto_account_id` to department/team modality | `[STAGE-2-SCALE]` |
| **Allied Spaces / B2B ↔ Operator ERP** | `WS Mod 04/05/06` (`wal_ledger_entries`) | `Operator ERP` (`bp_master`, `ap_invoices`, `fin_journal_entries`) | Nightly/batch settlement outbox `ws.settlement.batch_ready` emitting `bp_master` AP vouchers & monthly consolidated fee invoice | `[STAGE-2-SCALE]` |

---

## S3. Complete 28-Domain SRS Traceability Matrix

Status Tags: `[LIVE]` = PG-backed production path; `[STAGE-1-HARDEN]` = PG exists, security/UI wiring cleanup required; `[PARTIAL-UI]` = PG service exists, UI incomplete; `[GREENFIELD]` = target architecture specified, code/SQL pending.

### A. Sitto ERP (`SRS SITTO ERP 01..17`)

| SRS # & Module | Code Module & UI Route (`/erp/...`) | API Group (`/api/v1/...`) & SQL File | Status | Key Gap / Required Evolution |
| :-: | :--- | :--- | :--- | :--- |
| **01 Gestión** | `administration` (`/admin/*`) | `admin/*` (`23`), `sifen/*` (`8`) · `erp_mod01_administration.sql` (`60` tbl) | `[STAGE-1-HARDEN]` | Strip `?companyId=` / `x-company-id` override in `mod01-http.ts`; protect `listCompaniesUnscoped`; build `/dtw` import runner. |
| **02 Finanzas** | `finance` (`/finance/*`) | `finance/*` (`40`) · `erp_mod02_finance.sql` (`50` tbl incl. `5` `demo_*`) | `[STAGE-1-HARDEN]` | Strip header/query spoofing in `mod02-http.ts`; remove `demo-*` routes; wire `FormModeToolbar`. |
| **03 CRM** | `crm` (`/crm/*`) | `crm/*` · `erp_mod03_crm.sql` (`13` CRM tbl) | `[STAGE-1-HARDEN]` | Replace `localStorage` context in `mod03-client.tsx` with unified `sittoFetch`; add SMTP/WA campaign outbox dispatch. |
| **04 Oportunidades** | `crm` (`/opportunities/*`) | `crm/opportunities/*` (`24` total CRM) · `erp_mod03_crm.sql` (`12` opp tbl) | `[STAGE-1-HARDEN]` | Add missing `X-Company-Id`/Bearer via unified client in `mod04-client.tsx`; connect Won->Quote to real `/api/v1/sales/quotations`. |
| **05 Ventas – Clientes** | `sales` (`/sales/*`) | `sales/*` (`28`) · `erp_mod05_sales.sql` (`29` tbl) | `[STAGE-1-HARDEN]` | Replace `src/components/erp/o2c/*` (`demo-o2c`) in 5 views (`/quotations`, `/orders`, `/deliveries`, `/invoices`, `/reports`); remove in-memory fast-path in `sales/invoices/route.ts`. |
| **06 Compras – Proveedores** | `purchasing` (`/purchasing/*`) | `purchasing/*` (`29`) · `erp_mod06_purchasing.sql` (`29` tbl) | `[LIVE]` | Add supplier invoice PDF/XML upload (`Object Storage`) and optional autofactura DE SIFEN offline payload. |
| **07 Socios de Negocios** | `mdm` (`/business-partners/*`) | `business-partners/*` (`18`) · `erp_mod07_bp.sql` (`17` tbl + `bp_master`) | `[STAGE-1-HARDEN]` | Remove duplicated `<ErpBusinessPartnerMasterScreen />` (`demo-o2c`) above PG panel; use unified `sittoFetch`. |
| **08 Gestión de Bancos** | `banking` (`/banking/*`) | `banking/*` (`27`) · `erp_mod08_banking.sql` (`21` tbl) | `[STAGE-1-HARDEN]` | Remove duplicated `demo-o2c` screen in `/incoming-payments`; add OFX/MT940/CSV bank statement parser. |
| **09 Inventario** | `inventory` (`/inventory/*`) | `inventory/*` (`34`) · `erp_mod09_inventory.sql` (`39` tbl) | `[STAGE-1-HARDEN]` | Remove duplicated `demo-o2c` screen in `/items`; connect Remisiones PY to offline NRE SIFEN generator. |
| **10 Recursos** | `resources` (`/resources/*`) | `resources/*` (`14`) · `erp_mod10_resources.sql` (`11` tbl) | `[PARTIAL-UI]` | Use unified `sittoFetch`; add UI edit drawer and `rsc_cost_component_defs` creation form. |
| **11 Producción** | `production` (`/production/*`) | `production/*` (`16`) · `erp_mod11_production.sql` (`9` tbl) | `[PARTIAL-UI]` | Use unified `sittoFetch`; replace manual item/BOM text inputs with master-data lookup pickers. |
| **12 MRP** | `mrp` (`/mrp/*`) | `mrp/*` (`13`) · `erp_mod12_mrp.sql` (`12` tbl) | `[STAGE-1-HARDEN]` | Remove hardcoded `demoHist` in `onGenerateIntelligent` UI; read real sales/inventory demand history; use `sittoFetch`. |
| **13 Servicios** | `service` (`/service/*`) | `service/*` (`19`) · `erp_mod13_service.sql` (`19` tbl) | `[PARTIAL-UI]` | Migrate `mod13-client.tsx` off `localStorage`; complete `bill-invoice` UI and technician dispatch calendar. |
| **14 RR.HH** | `hr` (`/hr/*`) | `hr/*` (`18`) · `erp_mod14_hr.sql` (`22`) + `erp_mod18_*` (`2`) | `[STAGE-1-HARDEN]` | Restrict `x-hr-simulate-perms` strictly to `VITEST === 'true'`; use `sittoFetch`; complete legajo education/eval UI. |
| **15 Gestión de Proyectos** | `projects` (`/projects/*`) | `projects/*` (`15`) · `erp_mod15_projects.sql` (`10` tbl) | `[PARTIAL-UI]` | Use `sittoFetch`; make Gantt interactive; add `/capitalize-to-fixed-asset` UI; add Stage-2 ACL link to `ws_projects`. |
| **16 Informes, BI** | `reporting` (`/reports/*`) | `reporting/*` (`23`) · `erp_mod16_reporting_bi_ai.sql` (`14` + `analytics.*`) | `[STAGE-1-HARDEN]` | Remove `fallbackSuperuser=true` & `x-sitto-rpt-*` trust in `reporting-http.ts`; remove `demo_*` sources; add cron worker for `rpt_schedules`. |
| **17 Punto de Venta / Caja** | `sales` (`/sales/invoices-with-payment`, target `/erp/pos`) | `sales/pos-sessions/*`, `sales/invoices/with-payment` · `erp_mod05_sales.sql` | `[PARTIAL-UI]` | Promote to dedicated POS root mode (`§S4.1`): barcode/touch grid, cash-in/drop, Corte X/Z, 80mm thermal/KuDE offline receipt. |

### B. Sitto Workspaces (`SRS SITTO WORKSPACE 01..07`)

| SRS # & Module | UI Surface (`/workspaces` / `/acceso`) | API & SQL (`sitto_workspaces_db` / `sitto_iam_db`) | Status | Key Gap / Required Evolution |
| :-: | :--- | :--- | :--- | :--- |
| **01 Proyectos** | `WorkspacesAgileOverview`, `WorkspacesProjectsBoard` | `workspaces/projects/*`, `workspaces/tasks/*` · `ws_projects`, `ws_tasks*` | `[LIVE]` | Add real binary file upload (S3/R2 signed URLs) replacing external URL-only attachments. |
| **02 Kanban** | `WorkspacesProjectsBoard`, `WorkspacesTaskForumDrawer` | `workspaces/tasks/*` · `ws_tasks`, `ws_task_comments` | `[STAGE-1-HARDEN]` | Persist WIP limits & intra-column ordering in PG; remove legacy `kanban-bridge` or enforce HMAC verification. |
| **03 Equipos** | `WorkspacesTeamModalityPanel`, `ASIENTOS_HR` tab | `workspaces/projects/[id]/members` · `ws_project_members` | `[STAGE-1-HARDEN]` | Add normalized `ws_teams`, `ws_team_members`, `ws_seat_plans` in PG; migrate `ASIENTOS_HR` off in-memory `WorkspacesService`. |
| **04 Espacios** | `SittoWorkspacesExplorer`, `SittoWorkspacesMap`, `ReservationsPanel`, `QrPassCard` | `workspaces/catalog`, `reservations/*`, `checkin`, `walkin` · `ws_spaces*`, `ws_reservations*`, `ws_walkin_visits` | `[STAGE-1-HARDEN]` | Add intra-day time-slot overlap exclusion (`tstzrange`), admin Space CRUD, Partner Host portal, and PG settlement ledger. |
| **05 Servicios Tercerizados** | Target: `/workspaces?seccion=MARKETPLACE` | Target: `workspaces/marketplace/*` · `ws_b2b_*` (`§S4.2`) | `[GREENFIELD]` | Implement verified B2B catalog, RFQ, Wallet escrow milestones, commission split (`bps`), and review system. |
| **06 Wallet de Créditos** | `WorkspacesWalletDualPanel` | `workspaces/wallet/*` · `wal_accounts`, `wal_ledger_entries`, `wal_topup_requests` | `[STAGE-1-HARDEN]` | Fix `resolveWalletAccess()` so personal `USER` top-ups require Sitto Platform Operator role; add cancellation refund rules & future Pagopar/Bancard webhook adapter. |
| **07 ID y Perfil** | `/acceso`, `/erp/gate`, `/workspaces?seccion=PERFIL` | `iam/*` (`22`), `auth/*` (`8`) · `sitto_iam_schema.sql` (`15`), `sitto_erp_auth_gate.sql` (`6`) | `[STAGE-1-HARDEN]` | Migrate MFA TOTP, password reset, JWKS keys, and `/erp/gate` (`ErpAuthGateService`) from in-memory/`localStorage` to PostgreSQL. |

### C. Sitto Ecosystem Pillars (`SRS SITTO ECOSYSTEM 01..04`)

| Pillar | Architectural Implementation | Target Blueprint |
| :--- | :--- | :--- |
| **01 Arquitectura** | Next.js 14 App Router, TypeScript `strict: true`, Tailwind CSS, PG17 raw SQL (`prisma/*.sql`), npm + OrbStack `:54322`, Git/GitHub | `01`, `02`, `03`, `05` |
| **02 Seguridad** | Verified `HttpOnly` sessions, RBAC + `FORCE ROW LEVEL SECURITY`, anti-spoofing HTTP gate, SHA-256 Wallet hash chain, AES-256-GCM vault | `04-SECURITY-COMPLIANCE-AND-RISK-REGISTER.md` |
| **03 Rendimiento** | `next/dynamic` module code-splitting, mandatory `LIMIT` pagination, composite `(company_id, posting_date)` indexes, PG read replica (Tramo 2) | `02`, `03`, `05` |
| **04 Escalabilidad** | 3-Tramo cost-elastic infrastructure (`USD 80` -> `USD 1,200/mo`), PgBouncer pooling, Outbox `SKIP LOCKED` workers, table partitioning (Tramo 3) | `05-DEVOPS-CICD-OBSERVABILITY-AND-SCALING.md` |

---

## S4. Target Blueprints for Incomplete SRS Domains (PDV & Servicios Tercerizados)

### S4.1 ERP Mod 17 — Standalone Punto de Venta / Caja (`/erp/pos`) `[PARTIAL-UI]`

1. **Shift & Cash Drawer State Machine (`sls_pos_sessions` + `sls_pos_movements`):**
   ```
   [CLOSED] --(openPosSession + openingFloatPyg)--> [OPEN]
   [OPEN]   <--(cashIn / cashDrop "sangría" + supervisorPin?)--> [OPEN]
   [OPEN]   --(xCutReport)--> [OPEN] (non-closing mid-shift audit)
   [OPEN]   --(blindCloseCount -> zCloseReconcile)--> [CLOSED] (posts variance to fin_journal_entries)
   ```
2. **Table Extensions (`prisma/erp_mod05_sales.sql`):**
   - `sls_pos_movements`: `movement_id`, `company_id`, `pos_session_id`, `movement_type` (`OPENING_FLOAT | CASH_IN | CASH_DROP | SALE_CASH | REFUND_CASH`), `amount_pyg NUMERIC(19,0)`, `reason`, `authorized_by_user_id`, `created_at`.
   - `sls_pos_z_closures`: `closure_id`, `company_id`, `pos_session_id`, `expected_cash_pyg`, `counted_cash_pyg`, `variance_pyg`, `card_total_pyg`, `qr_sipap_total_pyg`, `usd_collected`, `journal_entry_id`, `closed_by_user_id`, `closed_at`.
3. **Operational Invariants:**
   - All cart totals, IVA (`10%`/`5%`/`EXENTO`), discounts, and change in `PYG`/`USD` MUST compute through `ErpDecimal`.
   - Voids, line discounts `> max_cashier_discount_pct`, and cash drops require a verified **Supervisor Step-Up Token** (`POST /api/v1/pos/supervisor-authorize`).
   - Sale completion executes atomically in a single `withMod02CompanyTx`: lock Timbrado sequence (`SELECT ... FOR UPDATE`), deduct stock (`inv_stock_balances`), insert `sls_invoices` + `sls_official_receipts`, post `fin_journal_entries`, and generate offline 80mm thermal / KuDE payload.

### S4.2 Workspace Mod 05 — Servicios Tercerizados B2B Marketplace `[GREENFIELD]`

1. **PostgreSQL Schema (`prisma/sitto_workspaces_schema.sql` additions in `sitto_workspaces_db`):**
   - `ws_b2b_providers` (`provider_id UUID PK`, `org_id`, `sitto_account_id`, `bp_partner_ref`, `display_name`, `category`, `ruc`, `verification_status`, `commission_bps INT DEFAULT 1200`, `avg_rating NUMERIC(3,2)`).
   - `ws_b2b_service_packages` (`package_id UUID PK`, `provider_id FK`, `title`, `scope_summary`, `pricing_model` (`FIXED | RETAINER | HOURLY`), `price_pyg BIGINT`, `sla_days INT`, `is_active BOOL`).
   - `ws_b2b_contracts` (`contract_id UUID PK`, `client_org_id`, `provider_id FK`, `package_id FK NULL`, `wallet_id FK`, `status`, `gross_amount_pyg BIGINT`, `commission_bps INT`, `net_payout_pyg BIGINT`, `idempotency_key TEXT UNIQUE`).
   - `ws_b2b_milestones` (`milestone_id UUID PK`, `contract_id FK`, `title`, `amount_pyg BIGINT`, `status`, `linked_ws_project_id UUID NULL`, `delivered_at`, `approved_at`).
   - `ws_b2b_reviews` (`review_id UUID PK`, `contract_id FK UNIQUE`, `reviewer_account_id`, `rating SMALLINT CHECK (1..5)`, `comment`, `created_at`).
2. **Contract & Escrow Lifecycle:**
   ```mermaid
   stateDiagram-v2
     [*] --> REQUESTED: Client submits RFQ / package order
     REQUESTED --> QUOTED: Provider confirms scope & PYG price
     QUOTED --> WALLET_ESCROW_HELD: Client accepts -> Wallet HOLD_LOCK
     WALLET_ESCROW_HELD --> IN_EXECUTION: Kickoff / optional ws_project created
     IN_EXECUTION --> DELIVERED: Provider submits milestone deliverable
     DELIVERED --> SETTLED: Client approves -> HOLD_SETTLE (net + bps fee)
     DELIVERED --> DISPUTED: Client flags SLA breach
     WALLET_ESCROW_HELD --> CANCELLED: Mutual cancel -> HOLD_RELEASE
     DISPUTED --> SETTLED: Sitto Ops resolves payout
     DISPUTED --> CANCELLED: Sitto Ops refunds HOLD_RELEASE
   ```
3. **API Surface (`/api/v1/workspaces/marketplace/*`):** `GET /catalog`, `POST /rfq`, `POST /contracts/[id]/accept` (atomic Wallet `HOLD_LOCK` + `Idempotency-Key`), `POST /contracts/[id]/milestones/[mid]/approve` (`HOLD_SETTLE` + outbox settlement event), `POST /contracts/[id]/review`.

---

## S5. Architecture Decision Records (`ADR-001`..`008`)

| ADR | Decision | Context & Rationale | Trade-offs / Revisit Trigger |
| :-: | :--- | :--- | :--- |
| **`ADR-001`** | **Modular Monolith (Next.js 14 + TS Strict)** | Aligns with lean team (2–4 devs) and Lean Canvas CAPEX (`USD 15.6k`). Zero network serialization latency across ERP modules. | Enforce strict folder boundaries (`src/modules/<mod>`). Extract heavy BI/worker loops before splitting into microservices (`Tramo 3`). |
| **`ADR-002`** | **Logical Multi-DB -> Stage-2 3-DB Consolidation** | Currently uses 6 PG17 logical DBs (`iam`, `workspaces`, `erpGate`, `gate00`, `mod01`, `mod02`). Consolidating the 4 ERP DBs into schemas inside `sitto_erp_db` eliminates `adm_companies`/`adm_users` sync drift and restores ACID FKs. | Keep `sitto_iam_db` and `sitto_workspaces_db` physically separate permanently. |
| **`ADR-003`** | **Idempotent Raw SQL (`prisma/*.sql`) + `pg` Pools** | `pg` allows explicit `SET LOCAL ROLE`, `set_config`, `SELECT ... FOR UPDATE`, and `SKIP LOCKED` without ORM abstraction leaks. | `prisma/schema.prisma` is deprecated; all schema changes go via `prisma/*.sql` + `scripts/db-bootstrap-schemas.mjs`. |
| **`ADR-004`** | **`ErpDecimal` (`BigInt` Fixed-Scale) Everywhere** | Prevents IEEE-754 rounding drift across `PYG` (`0` decimals), `USD` (`2` decimals), FX rates, IVA, and Wallet ledger entries. | Slightly higher CPU verbosity; non-negotiable for financial integrity. |
| **`ADR-005`** | **PG `FORCE ROW LEVEL SECURITY` + Verified Gate** | Defense-in-depth tenant isolation: even a buggy `WHERE` clause cannot leak rows across `company_id` under `erp_app_user`. | Requires stripping all client-supplied `x-company-id` / `x-sitto-rpt-*` trust in Stage 1 (`SEC-04`). |
| **`ADR-006`** | **PostgreSQL Transactional Outbox (`SKIP LOCKED`)** | Guarantees atomic domain write + event scheduling in one DB transaction without running Kafka/RabbitMQ in Tramo 1–2. | Revisit dedicated message broker only if async event throughput exceeds `500 events/sec`. |
| **`ADR-007`** | **`FISCAL_MODE=OFFLINE_VALIDATED` & AES-256-GCM Vault** | Protects legal compliance by generating valid DE v150 XML, 44-digit CDC, and KuDE PDFs without unintended DNIT network traffic. | Outbound DNIT SOAP/REST adapter stays disabled until explicit formal authorization + homologation. |
| **`ADR-008`** | **3-Tramo Cost-Elastic Cloud Topology** | Keeps OPEX at `USD 80–135/mo` (Tramo 1, break-even at 4–5 SMEs) while scaling cleanly via Read Replicas, Redis, and Partitioning to 5,000+ users. | Requires strict pool limits (`PG_POOL_MAX=5..10`) and zero in-memory stateful singletons. |
