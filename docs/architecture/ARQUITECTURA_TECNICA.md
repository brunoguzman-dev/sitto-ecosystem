# Arquitectura Técnica — Sitto Ecosystem (`v0.1.0-alpha.1`)

Este documento describe la arquitectura real implementada en el código de Sitto (Next.js App Router, TypeScript estricto, Tailwind CSS y PostgreSQL 17+), incluyendo su modelo multi-base, flujo de autenticación, aislamiento multi-tenant y las zonas de transición actualmente presentes antes del ciclo de refactoring.

---

## 1. Stack Tecnológico

| Capa | Tecnología / Versión (`package.json`) | Configuración Clave |
| :--- | :--- | :--- |
| Framework Web / API | `next` `14.2.16` (App Router) + `react` `18.3.1` | `next.config.mjs` (`reactStrictMode: true`, `poweredByHeader: false`, cabeceras de seguridad HTTP) |
| Lenguaje | `typescript` `5.6.3` (`strict: true`) | `tsconfig.json` (alias `@/* -> ./src/*`, excluye `docs/external`) |
| Estilos / UI | `tailwindcss` `3.4.14` + `lucide-react` `0.454.0` | `tailwind.config.ts` (`darkMode: ['selector', '.sitto-dark']`), temas Obsidian Dark (`#090A0C`) y Crisp Light (`#FFFFFF`) |
| Estado Cliente | `zustand` `5.0.1` | `src/store/useSittoOpsStore.ts` (estado cliente/sesión con rehidratación) |
| Base de Datos | PostgreSQL `17+` + driver `pg` `8.23.1` | Pool por dominio (`pg-core-gate00.ts`, `mod01-postgres.service.ts`, `mod02-db.ts`, `iam-postgres.service.ts`, `workspaces-pg.ts`) |
| Mapas y QR | `leaflet` `1.9.4` + `qrcode` `1.5.4` | Mapa interactivo de espacios aliados y generación de pases SVG QR |
| Testing | `vitest` `1.6.1` | `vitest.config.ts` (`testTimeout: 20_000`, 54 archivos de prueba aislados contra bases `*_test` en `:54322`) |
| PWA | Manifiesto Web + Service Worker | `public/manifest.json`, `public/sw.js` (`sitto-ops-cache-v3`), `src/components/PwaRegistrar.tsx` |

---

## 2. Arquitectura Lógica y Rutas de Aplicación

```mermaid
flowchart TB
  Browser["Navegador / PWA (Obsidian Dark & Crisp Light)"] --> Home["/ (Sitto Home)"]
  Browser --> Acceso["/acceso (Sitto ID)"]
  Browser --> Gate["/erp/gate y /gate (Gate Multi-Empresa)"]
  Browser --> Erp["/erp y /erp/[...slug] (16 Módulos ERP + PDV en Ventas)"]
  Browser --> Ws["/workspaces (Panel Ágil, Proyectos/Kanban, Equipos, Espacios, Wallet)"]

  Home --> Api["Next.js App Router API (/api/v1/* — 403 Route Handlers)"]
  Acceso --> Api
  Gate --> Api
  Erp --> Api
  Ws --> Api

  Api --> PgIam[("sitto_iam_db (15 tablas)")]
  Api --> PgWs[("sitto_workspaces_db (15 tablas)")]
  Api --> PgGate[("sitto_erp_db (6 tablas)")]
  Api --> PgM01[("sitto_erp_mod01_db (60 tablas)")]
  Api --> PgM02[("sitto_erp_mod02_db (317 defs en 16 SQL)")]
```

### Rutas App Router (`src/app/`)

| Ruta | Archivo | Responsabilidad |
| :--- | :--- | :--- |
| `/` | `src/app/page.tsx` | Portal unificado Sitto Home (`SittoHomeView`), selector hacia ERP, Workspaces y Acceso |
| `/acceso` | `src/app/acceso/page.tsx` | Portal Sitto ID: login por `@handle`/correo + contraseña y wizard de registro |
| `/erp` y `/erp/[...slug]` | `src/app/erp/page.tsx`, `src/app/erp/[...slug]/page.tsx` | Shell ERP (`ErpShellLayout` + `ErpModuleScreenShell`) sobre los 16 módulos de `erp-sidebar-tree.ts` |
| `/erp/gate` y `/gate` | `src/app/erp/gate/page.tsx`, `src/app/gate/page.tsx` | Gate de ingreso empresarial (`SittoErpGateView`) |
| `/workspaces` | `src/app/workspaces/page.tsx` | Shell de Sitto Workspaces: Panel Ágil, Proyectos/Kanban, Equipo, Espacios/Mapa, Wallet y Perfil |
| `/api/v1/*` | `src/app/api/v1/**` | `403` endpoints REST distribuidos en 22 grupos de dominio |

---

## 3. Topología PostgreSQL (6 Bases Operativas + 6 Test)

Todos los esquemas productivos se gestionan como SQL idempotente puro bajo `prisma/*.sql` mediante `scripts/_db-cli-utils.mjs` y `scripts/db-bootstrap-schemas.mjs` (en lugar de migraciones Prisma CLI en runtime).

| # | Clave | Base Prod / Test | Scripts SQL (`prisma/`) | Contenido Principal |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `iam` | `sitto_iam_db` / `sitto_iam_test` | `sitto_iam_schema.sql` | Cuentas (`iam_accounts`), perfiles, sesiones `HttpOnly` SHA-256 (`iam_sessions`), organizaciones, invitaciones, auditoría de seguridad y tablas OAuth/WebAuthn |
| 2 | `workspaces` | `sitto_workspaces_db` / `sitto_workspaces_test` | `sitto_workspaces_schema.sql` | Proyectos/Kanban (`ws_projects`, `ws_tasks*`), catálogo GPS de espacios y reservas (`ws_spaces*`, `ws_reservations*`, `ws_walkin_visits`) y Sitto Wallet (`wal_accounts`, `wal_ledger_entries`, `wal_topup_requests`) |
| 3 | `erpGate` | `sitto_erp_db` / `sitto_erp_gate_test` | `sitto_erp_auth_gate.sql` | Empresas habilitadas (`adm_companies`), usuarios ERP (`adm_users`), políticas de acceso e invitaciones |
| 4 | `gate00` | `sitto_erp_gate00` / `sitto_erp_gate00_test` | `erp_core_gate00.sql` | Núcleo Gate 00: módulos por tenant, outbox, workflows de aprobación, secuencias documentales y audit ledger |
| 5 | `mod01` | `sitto_erp_mod01_db` / `sitto_erp_mod01_test` | `erp_mod01_administration.sql` | Gestión ERP (Mod 01): sociedades, sucursales, períodos, series, monedas/tipos de cambio, autorizaciones RBAC, propiedad de datos, extensibilidad UDF/UDT y timbrados |
| 6 | `mod02` | `sitto_erp_mod02_db` / `sitto_erp_mod02_test` | `erp_mod02_finance.sql` .. `erp_mod18_sprint6_py_hr_bi.sql` (16 scripts) | Núcleo operativo ERP (`Mod 02–16` + `Mod 17 SIFEN` + `Sprint 6 HR/BI PY`) con esquema analítico `analytics.*` |

> **Nota de estado real:** `prisma/schema.prisma` y `prisma/rls_policies.sql` permanecen en `prisma/` como artefactos heredados de una fase previa; los esquemas reales vigentes son los 21 archivos `.sql` listados en `scripts/_db-cli-utils.mjs`.

---

## 4. Seguridad, Multi-Tenancy y Normativa Paraguay

### Aislamiento Multi-Tenant y Criptografía
- **RLS en PostgreSQL (`ERP`):** Las tablas operativas (`erp_core_gate00.sql` y `erp_mod01..18`) implementan `FORCE ROW LEVEL SECURITY` vinculada a `set_config('app.current_company_id', ...)` ejecutado dentro de transacciones con `SET LOCAL ROLE erp_app_user` (`src/modules/finance/mod02-db.ts` y `src/erp/kernel/postgres/pg-core-gate00.ts`).
- **Sandbox Analítico de Solo Lectura (`Mod 16`):** El Query Manager y Copiloto NL2SQL (`src/modules/reporting/`) aplican 7 barreras de validación AST/regex antes de ejecutar bajo `SET TRANSACTION READ ONLY` y `SET LOCAL ROLE erp_readonly_role`.
- **Sitto ID (`src/iam/iam-postgres.service.ts`, `src/iam/crypto.ts`):** Hash PBKDF2-HMAC-SHA256 (120.000 iteraciones + salt CSPRNG de 16 bytes), trabajo constante anti-enumeración, lockout progresivo tras 5 fallos (`423`), rate limit IP por ventana deslizante (`429`) y cookies `HttpOnly` cuyo digest SHA-256 se almacena en `iam_sessions`.
- **Cifrado en Reposo (`AES-256-GCM`):** Campos PII/bancarios de empleados en Mod 14 (`src/modules/hr/mod14-shared.ts`) y bóveda de certificados `.p12`/CSC SIFEN (`src/modules/sifen/sifen-crypto-vault.ts`, con bloqueo fail-fast en producción si falta `SIFEN_CERT_ENCRYPTION_KEY`).

### Motor Normativo y Fiscal Paraguay (`src/lib/`)
- **`paraguay-catalog-2026.ts` & `paraguay-fiscal-docs.ts`:** Validación RUC Módulo 11 (`computeParaguayRucDv`, `validateParaguayRuc`), control de timbrados DNIT (vigencia y rango numérico), alícuotas IVA (`10%`, `5%`, `EXENTO`), retenciones IVA/IRE, Formulario 120, Libro RG 90, liquidación mixta POS PYG/USD y parámetros laborales vigentes a noviembre 2026 (SML `3.044.000 Gs.`, IPS `9%` obrero / `16,5%` patronal, bonificación familiar, horas extras, aguinaldo, vacaciones Art. 218 CT y liquidación final Art. 87/91/94 CT).
- **SIFEN v150 Offline (`src/modules/sifen/`):** Generación XML DE v150, CDC de 44 dígitos, firma local y PDF KuDE operando estrictamente en `FISCAL_MODE=OFFLINE_VALIDATED` sin llamadas salientes a la DNIT.

### Precisión Numérica
- Todo cálculo monetario, tributario, cambiario o de cantidades utiliza `ErpDecimal` (`BigInt` con escala fija en `src/erp/kernel/core-engines/decimal.ts`), evitando errores de punto flotante IEEE-754.

---

## 5. Capas de Transición Activas (Contexto para Refactoring)

Al cierre de esta Alpha (`v0.1.0-alpha.1`), conviven intencionalmente tres implementaciones mientras avanza la consolidación a producción:

1. **Capa PostgreSQL Principal (`src/modules/<mod>/modXX-postgres.service.ts` + `src/iam/iam-postgres.service.ts` + `src/modules/workspaces/workspaces-*-pg.service.ts`):** Respalda la mayoría de endpoints `/api/v1/*` y constituye la arquitectura destino.
2. **Kernel Hexagonal / Drivers en Memoria e IndexedDB (`src/erp/persistence/`, `src/erp/runtime-services.ts`, `src/iam/iam.service.ts`, `src/erp/auth-gate/erp-auth-gate.service.ts`):** Mantiene estado en memoria en rutas de OAuth2/PKCE, MFA TOTP, Auth Gate y servicios legacy (`accounting`, `analytics`, `manufacturing`, `operations`, `wallet`).
3. **Flujos `demo-o2c` y Zustand `localStorage` (`src/components/erp/o2c/`, `src/store/useSittoOpsStore.ts`):** Algunas pantallas clave de UI en Ventas (`/quotations`, `/orders`, `/deliveries`, `/invoices`, `/reports`), Socios (`/master`), Bancos (`/incoming-payments`), Inventario (`/items`), Gate (`/erp/gate`) y el sub-tab `ASIENTOS_HR` de Workspaces todavía leen o alternan contra `/api/v1/finance/demo-o2c`, memoria o `localStorage`.

El detalle de resolución y endurecimiento de estas zonas está planificado en [REFACTORING_ROADMAP.md](REFACTORING_ROADMAP.md).
