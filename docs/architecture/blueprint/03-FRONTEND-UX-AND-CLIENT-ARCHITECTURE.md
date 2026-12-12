---
doc_id: ARCH-BP-03
version: 1.0.0
status: ACTIVE
load_when: Creating or refactoring App Router pages, React components, state stores, or PWA behavior
depends_on:
  - DESIGN.md
  - .agents/rules/sitto-ui-ux-mandamientos.md
  - .agents/skills/sitto-design-director/SKILL.md
standards:
  - WCAG 2.1 Level AA
  - Core Web Vitals (LCP < 2.0s, INP < 100ms, CLS < 0.05)
  - Next.js 14 App Router
---

# 03 — Frontend, UX & Client Architecture

## Section Index
- [S1. Surface Modes & Route Topology (FE-01..10)](#s1-surface-modes--route-topology-fe-0110)
- [S2. RSC Boundaries, Code-Splitting & Bundle Budgets](#s2-rsc-boundaries-code-splitting--bundle-budgets)
- [S3. Unified Authenticated HTTP Client & State Governance](#s3-unified-authenticated-http-client--state-governance)
- [S4. Precision Studio v4.0 Enforcement, Accessibility & PWA](#s4-precision-studio-v40-enforcement-accessibility--pwa)

---

## S1. Surface Modes & Route Topology (`FE-01..10`)

Every route in `src/app/` belongs to one of four architectural surface modes. Never blend components across modes or across the ERP/Workspaces product boundary (`ARCH-01`).

| Surface Mode | Routes (`src/app/`) | Layout Pattern | Core UX Rules |
| :--- | :--- | :--- | :--- |
| **`Persuade`** (Sitto Home & Landing) | `/` (`SittoHomeView`) | Sticky `h-16` navbar (`<= 4` links + Dark/Light toggle + `1` CTA), Product-Led Hero, `.sitto-dot-grid`, Precision Split cards | Generous negative space, `1` interactive focus block at a time, clean architectural photography |
| **`Operate`** (Sitto ERP & Workspaces) | `/erp`, `/erp/[...slug]`, `/workspaces` | Dual-Rail Studio (`56px` product rail + `240px` contextual tree + breadcrumb topbar + Dark/Light toggle) | Max `4` top KPI cards with sparklines, view switchers (Cards/Kanban/Table/Map), side drawers for details |
| **`Identity & Gate`** | `/acceso`, `/erp/gate`, `/gate` | Centered Studio card (`max-w-md`), progressive wizard | Credential-only (`@handle`/email + password + TOTP MFA), zero social login buttons, clear recovery copy |
| **`POS Counter`** | `/erp/sales/invoices-with-payment` -> target `/erp/pos` | Split 65/35 catalog + receipt cart, touch-optimized | `>= 48px` touch targets, barcode Enter-capture, keyboard shortcuts (`F2` pay, `F4` cash drop), zero CLS |

| Rule ID | Frontend Engineering Rule |
| :--- | :--- |
| **`FE-01`** | **Mandatory `next/dynamic` Module Splitting:** `ErpModuleScreenShell.tsx` MUST lazy-load each ERP module (`mod01`..`mod17`) via `next/dynamic` with a skeleton matching the container height (`CLS < 0.05`). Never statically import all 16–17 modules into the `/erp` entry bundle. |
| **`FE-02`** | **Client-Only Heavy Widgets (`ssr: false`):** `Leaflet` (`SittoWorkspacesMap`), interactive Gantt timelines (`Mod 15`), and Pivot/BI charts (`Mod 16`) MUST load dynamically with `ssr: false`. |
| **`FE-03`** | **Server Components by Default:** `page.tsx` and layout shells remain React Server Components (RSC). Add `'use client'` only on leaf interactive components. |
| **`FE-04`** | **Unified `sittoFetch` Client:** All modules (`mod01..mod16` + `workspaces`) MUST route API requests through one shared client (`src/lib/sitto-http-client.ts`) instead of ad-hoc `fetch` reading inconsistent `localStorage` vs `sessionStorage` keys (`[STAGE-1-HARDEN]`). |
| **`FE-05`** | **Retire `demo-o2c` UI Screens:** `/erp/sales/{quotations,orders,deliveries,invoices,reports}`, `/business-partners/master`, `/banking/incoming-payments`, and `/inventory/items` MUST render strictly PG-backed components, deleting `src/components/erp/o2c/*` (`[STAGE-1-HARDEN]`). |
| **`FE-06`** | **Dual-Theme Parity Only:** Every new/modified UI MUST be verified in both **Obsidian Dark** (`html.sitto-dark`, `#090A0C`) and **Crisp Light** (`#F7F8FA` / `#FFFFFF`) using `--studio-*` CSS variables. |
| **`FE-07`** | **Zero-Tolerance Craft Bans:** Never add eyebrows/kickers above `H1/H2/H3`, gradient text (`bg-clip-text text-transparent`), emojis as UI icons (use `lucide-react`), `border-l-4` accent bars on rounded cards, glassmorphism on internal cards, or alternative theme/style switchers. |
| **`FE-08`** | **Tabular Numerals & Monospace Codes:** Apply `tabular-nums` to every `PYG`/`USD` amount, percentage, date, time, and numeric table cell. Apply `--font-sitto-mono` (`JetBrains Mono`) to codes (`RSV-`, RUC, CDC, SHA-256). |
| **`FE-09`** | **Explicit Paraguayan Spanish UX:** Use concrete action labels (*"Confirmar reserva con Sitto Wallet"*, *"Registrar Check-out"*, *"Emitir comprobante"*). Validation errors MUST state **cause + recovery step**. |
| **`FE-10`** | **Mobile-First & WCAG 2.1 AA:** Zero horizontal overflow at `375px`, `min-h-[40px]` interactive controls, `focus-visible` Electric Moss ring, explicit `<label>`/`aria-label`, and `prefers-reduced-motion` support. |

---

## S2. RSC Boundaries, Code-Splitting & Bundle Budgets

```mermaid
flowchart LR
  Req["GET /erp/sales/orders"] --> RSC["App Router RSC Layout/Page<br/>(Metadata, Shell Frame, ZERO heavy module JS)"]
  RSC --> Shell["ErpShellLayout ('use client' thin rail + theme)"]
  Shell --> Dyn["ErpModuleScreenShell<br/>next/dynamic(() => import('./mod05/...'))"]
  Dyn -->|"Chunk loaded on demand"| Mod05["Mod05 Sales Views<br/>(sittoFetch -> /api/v1/sales/*)"]
```

| Performance Metric | Target Budget | Measurement / Enforcement |
| :--- | :--- | :--- |
| **Entry Route JS (gzipped)** | `< 180 KB` (`/` and `/acceso`), `< 220 KB` (`/erp` shell) | `NODE_ENV=production npm run build` route chunk output |
| **LCP (Largest Contentful Paint)** | `< 2.0 s` on Fast 4G | `next/image` with `sizes` + `priority` on hero; lazy images in `SittoWorkspacesExplorer` |
| **INP (Interaction to Next Paint)** | `< 100 ms` | Debounced search (`250ms`), virtualized/paginated tables (`<= 50` rows/page) |
| **CLS (Cumulative Layout Shift)** | `< 0.05` | Fixed-height skeletons (`animate-pulse` respecting `prefers-reduced-motion`) and explicit SVG/image dimensions |

---

## S3. Unified Authenticated HTTP Client & State Governance

### Remedying Alpha Client Fragmentation (`[STAGE-1-HARDEN]`)

Currently, `mod03-client.tsx` and `mod13-client.tsx` read `X-Company-Id` from `localStorage`, `mod01` writes `sessionStorage`, and `mod04`/`mod07`/`mod10`/`mod11`/`mod12`/`mod14`/`mod15`/`mod16` omit tenant context headers.

**Target Contract (`src/lib/sitto-http-client.ts`):**
1. Uses `credentials: 'include'` so the `HttpOnly` `Sitto ID` cookie travels automatically (no auth secrets stored in `localStorage`).
2. Reads the active `companyId` / `branchId` / `orgId` from a single verified React/Zustand session context synchronized with `/api/v1/auth/session` and URL state.
3. Automatically attaches `Idempotency-Key: crypto.randomUUID()` on non-idempotent `POST` financial/booking mutations, retrying only on network/503 failure with the **same** key.
4. Handles `401` by redirecting cleanly to `/acceso?next=...` (or `/erp/gate` for `403 TENANT_GATE_REQUIRED`) and maps RFC 9457 error envelopes to structured UI toast/inline alerts.

### State Placement Matrix

| State Category | Authoritative Store | Persistence | Forbidden Anti-Pattern |
| :--- | :--- | :--- | :--- |
| **Authentication & Session** | `HttpOnly` Cookie + Server `iam_sessions` | Server PG (`sitto_iam_db`) | Storing JWTs, passwords, or Gate overrides in `localStorage` |
| **Filters, Active Tab, Pagination, Modal Drawer** | URL `searchParams` (`useSearchParams`) | Browser URL | Hiding shareable views in ephemeral component state |
| **Server Entities (ERP Docs, Stock, Wallet, Kanban)** | Direct API fetch (`sittoFetch`) + local optimistic UI | PostgreSQL 17 | Mirroring authoritative balances or ledgers in `useSittoOpsStore` (`localStorage`) |
| **Form Drafts & Complex Multi-Step Inputs** | React `useState` / controlled reducer | Memory (optional draft key) | Mutating global store on every keystroke |
| **UI Preferences (Dark/Light, Rail Collapsed, Offline POS Queue)** | `useSittoOpsStore` (Zustand) | `localStorage` (non-sensitive UI prefs only) | Storing tenant permissions or financial totals in Zustand |

---

## S4. Precision Studio v4.0 Enforcement, Accessibility & PWA

### Token & Contrast Contract (`DESIGN.md`)

| Semantic Token | Obsidian Dark (`html.sitto-dark`) | Crisp Light (default) | Usage |
| :--- | :--- | :--- | :--- |
| `--studio-canvas` | `#090A0C` | `#F7F8FA` | App viewport background |
| `--studio-rail` | `#0F1114` | `#FFFFFF` | Dual-rail navigation & topbar |
| `--studio-surface` | `#14161A` | `#FFFFFF` | Cards, panels, tables (`border 1px`) |
| `--studio-elevated` | `#1B1E24` | `#EFF1F4` | Nested surface (max 2 levels deep) |
| `--studio-border` | `#22262E` | `#E5E7EB` | Mandatory hairline `1px` container border |
| `--studio-ink` / `--studio-body` | `#F4F5F7` / `#C6CCD6` | `#0E1210` / `#4B5563` | High-contrast headings (`>= 4.5:1`) & body |
| **Surgical Accent (`< 10%` viewport)** | `#6E8B14` (CTA), `#B4D927` (live dot) | `#6E8B14` (CTA), `#243016` (Cypress anchor) | Primary CTAs, active nav focus, live status indicators |

### PWA & Service Worker Security Boundary (`public/sw.js`)

- **Cache ONLY static immutable build assets** (`/_next/static/*`, `/brand/*`, `/manifest.json`, fonts).
- **STRICT `NetworkOnly` / `no-store` bypass** for `/api/v1/*`, `/acceso`, `/erp/gate`, and authenticated HTML responses. Shared POS terminals or office tablets MUST NEVER serve a cached API response from a previous user's tenant session (`RISK-17`).
