# ERP-SPRINT-01 — Seguridad P0, Gate ERP en PG, `sittoErpFetch`, `next/dynamic` y Cero `demo-o2c`

> **Objetivo:** Eliminar todas las vulnerabilidades P0 de multi-tenancy/RBAC en Sitto ERP, persistir el Gate ERP + MFA en PostgreSQL, unificar el transporte HTTP cliente (`sittoErpFetch`), habilitar `next/dynamic` en el shell de 16 módulos y erradicar el 100% de las pantallas y rutas `demo-o2c`.

---

## Historias Ejecutables (`ERP-1.1` a `ERP-1.5`)

| ID | Alcance | Archivos Objetivo |
| :-: | :--- | :--- |
| `ERP-1.1` | Cerrar Spoofing HTTP y Escalada de Privilegios (`mod01`, `mod02`, `reporting`, `mod14`, `pg-core-gate00`) | `mod01-http.ts`, `mod02-http.ts`, `reporting-http.ts`, `mod14-http.ts`, `Mod14OverviewEmployeesAndOrgViews.tsx`, `pg-core-gate00.ts` |
| `ERP-1.2` | Persistir Gate ERP, MFA TOTP y JWKS en PostgreSQL + Limpiar `ErpShellLayout` | `src/erp/auth-gate/*`, `SittoErpGateView.tsx`, `src/iam/iam-postgres.service.ts`, `ErpShellLayout.tsx` |
| `ERP-1.3` | Cliente HTTP Único (`sittoErpFetch`) + Code-Splitting `next/dynamic` en `ErpModuleScreenShell` | `src/lib/sitto-erp-client.ts`, `src/components/erp/mod01..mod16/*-client*`, `ErpModuleScreenShell.tsx` |
| `ERP-1.4` | Retirar `demo-o2c` de Ventas (`Mod 05`) y Duplicados en `Mod 07/08/09/12/16` + Fast-Path `sales/invoices` | `ErpSalesModule05Screens.tsx`, `sales/invoices/route.ts`, `ErpBpModule07Screens.tsx`, `ErpBankingModule08Screens.tsx`, `ErpInventoryModule09Screens.tsx`, `Mod12*`, `Mod16*`, borrar `src/components/erp/o2c/*` y `/api/v1/finance/demo-*` |
| `ERP-1.5` | Suite Vitest de Seguridad Negativa Cross-Tenant, Persistencia Gate y O2C Real en PG | `src/modules/**/__tests__/`, compuerta 4 comandos |

---

## `ERP-1.1` — Cierre de Spoofing HTTP, RBAC Real y Pools PgBouncer (`RISK-01`, `02`, `12`)

1. **`src/modules/administration/mod01-http.ts` (`L132-180`) y `src/modules/finance/mod02-http.ts` (`L195-298`):**
   - Derivar `ctx.companyId` y `ctx.userId` **exclusivamente** de la sesión/token verificado del Gate (`verified.rlsContext.currentCompanyId` y `verified.user.userId`).
   - Ignorar/rechazar `x-company-id`, `?companyId=`, `x-user-id` cuando difieran del token o fuera de `process.env.VITEST === 'true' && process.env.NODE_ENV !== 'production'`.
   - Eliminar el fallback no acotado `SELECT company_id FROM adm_companies ... LIMIT 1` en producción (`SITTO_DEMO_ENABLED=false`) y restringir `GET /api/v1/admin/companies` (`listCompaniesUnscoped`) a sociedades donde el actor tenga membresía activa en `adm_users` / Gate.
2. **`src/modules/reporting/reporting-http.ts` (`L24-73`):**
   - Cambiar `fallbackSuperuser` a `false` (deny-by-default).
   - Eliminar confianza en `x-sitto-rpt-superuser`, `x-sitto-rpt-confidential`, `x-sitto-rpt-hr-salary`, `x-sitto-rpt-group-mask`, `x-sitto-rpt-allowed-obj-types` fuera de tests Vitest (`VITEST === 'true' && NODE_ENV !== 'production'`); consultar derechos reales desde `adm_users.is_superuser` y `sec_user_permissions`.
3. **`src/modules/hr/mod14-http.ts` (`L21-43`) y `Mod14OverviewEmployeesAndOrgViews.tsx` (`L443-445`):**
   - Bloquear `x-hr-simulate-perms` / `?simulatePerms=` fuera de `VITEST === 'true' && NODE_ENV !== 'production'` y retirar el envío de `x-hr-simulate-perms` desde la UI.
4. **Pools PostgreSQL (`src/erp/kernel/postgres/pg-core-gate00.ts` `L34`, `mod01-db.ts`, `mod02-db.ts`):**
   - Estandarizar `PG_POOL_MAX_GATE00` y `PG_POOL_MAX` por defecto en `5` (`<= 10`) y confirmar `statement_timeout = 5000` (`15000` en `erp_readonly_role`).

---

## `ERP-1.2` — Persistencia Real de Gate ERP, MFA TOTP y JWKS (`RISK-05`, `SEC-07`)

1. **Gate ERP en `sitto_erp_db` (`prisma/sitto_erp_auth_gate.sql`):**
   - Conectar `src/erp/auth-gate/erp-auth-gate.service.ts` y `runtime.ts` directamente a PostgreSQL (`adm_companies`, `adm_users`, `adm_company_auth_policies`, `adm_company_access_invites`, `adm_erp_sessions`), reemplazando mapas en memoria.
   - Migrar `src/components/erp/SittoErpGateView.tsx` fuera de `localStorage`: toda selección de empresa, código de empresa, redención de invitación y policy check opera vía `/api/v1/auth/*` con cookie `HttpOnly` + sesión persistida en `adm_erp_sessions`.
2. **Sitto ID en `sitto_iam_db` (`src/iam/iam-postgres.service.ts`):**
   - Completar persistencia en `iam_accounts` / `iam_signing_keys` / `iam_action_tokens` para enrolamiento/verificación MFA TOTP (`AES-256-GCM`), cambio/recuperación de clave, rotación de llaves JWKS y contadores de lockout (`SEC-01`, `SEC-02`, `SEC-03`).
3. **Limpieza `ErpShellLayout.tsx` (`L138`, `L230`):**
   - Conectar empresa activa desde la sesión real del Gate (sin depender de `useSittoOpsStore.empresaActivaId` ni `verificarIntegridadLedger()` en memoria) y corregir el texto en `L230` removiendo la referencia a *"espacios"*.

---

## `ERP-1.3` — Cliente Único `sittoErpFetch` y `next/dynamic` en `/erp` (`FE-01`, `FE-04`)

1. **Crear `src/lib/sitto-erp-client.ts` (`sittoErpFetch`):**
   - Usa `credentials: 'include'` + token/sesión verificada del Gate ERP desde contexto único en memoria/cookie (prohibido guardar secretos en `localStorage`).
   - Genera `Idempotency-Key: crypto.randomUUID()` en mutaciones `POST`/`PATCH` financieras y de inventario.
   - Maneja `401` (redirigiendo a `/acceso?producto=erp`) y `403 TENANT_GATE_REQUIRED` (redirigiendo a `/erp/gate`), parseando sobres RFC 9457.
2. **Adoptar `sittoErpFetch` en `src/components/erp/mod01` a `mod16`:**
   - Retirar `sessionStorage` en `mod01-client.ts` y `localStorage` en `mod02/03/05/06/08/09/13` y agregar contexto faltante en `mod04/07/10/11/12/14/15/16`.
3. **Code-Splitting en `src/components/erp/ErpModuleScreenShell.tsx` (`L29-44`):**
   - Reemplazar los 16 imports estáticos de `Erp*ModuleXXScreens` por `next/dynamic(..., { loading: () => <ErpModuleSkeleton /> })` manteniendo presupuesto de chunk de entrada `< 220 KB`.

---

## `ERP-1.4` — Erradicar `demo-o2c` y Fast-Path en Memoria (`FE-05`, `RISK-16`)

1. **Ventas (`src/components/erp/mod05/ErpSalesModule05Screens.tsx`):**
   - Reemplazar `ErpSalesQuotationScreen`, `ErpSalesOrderScreen`, `ErpSalesDeliveryScreen`, `ErpSalesInvoiceScreen` y `ErpSalesReportsScreen` importados de `@/components/erp/o2c` por vistas PG reales conectadas a `/api/v1/sales/{quotations,orders,deliveries,invoices,reports}` (`Mod05SalesPgService`).
   - Retirar el fast-path en memoria de `src/app/api/v1/sales/invoices/route.ts` (`L18-40`, `L57-84`) para que siempre consulte/persista en PostgreSQL (ajustar tests de gate si dependían del mock en memoria).
2. **Eliminar duplicados y referencias residuales `demo-o2c` / `demo_*`:**
   - `ErpBpModule07Screens.tsx` (`L531`): quitar `<ErpBusinessPartnerMasterScreen />`.
   - `ErpBankingModule08Screens.tsx` (`L1286`): quitar `<ErpIncomingPaymentScreen />`.
   - `ErpInventoryModule09Screens.tsx` (`L1210`): quitar `<ErpItemMasterScreen />`.
   - `Mod16CatalogAndQueryViews.tsx` (`L941`): quitar `demo_o2c_flows` y tablas `demo_*`.
   - `Mod12OverviewAndForecastsViews.tsx` (`L226`): eliminar `demoHist` hardcoded (leer historial real de ventas/inventario en PG).
3. **Borrado limpio:** una vez pasados los tests y build, eliminar `src/components/erp/o2c/**` y las rutas `/api/v1/finance/demo-*`.

---

## `ERP-1.5` — Pruebas de Seguridad, Persistencia Gate y Flujo O2C Real

1. Validar que un intento cross-tenant con `x-company-id` o `?companyId=` falsificado en `mod01`, `mod02`, `reporting` y `mod14` devuelva `403` o quede aislado estrictamente al tenant del token Gate (`QA-03`).
2. Validar que reiniciar el runtime de Gate (`resetErpAuthGateRuntimeForTest`) no pierda la sesión ni las políticas en `sitto_erp_db`.
3. Ejecutar compuerta completa:
   ```bash
   npm run db:bootstrap:test
   npx tsc --noEmit
   npm run lint
   CI=1 npm test
   NODE_ENV=production npm run build
   ```
