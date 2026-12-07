# Plan de Refactoring (2 Etapas) y Estándares de Ingeniería

Documento técnico de trabajo posterior a la limpieza 5S (`v0.1.0-alpha.1`), pensado para ejecutar **2 etapas ordenadas de refactoring de código** con trazabilidad en Git, comentarios técnicos claros y verificación continua.

---

## Estándares de Código, Comentarios y Commits (Obligatorios en las 2 Etapas)

### 1. Comentarios y Docstrings en Código
- Toda función o servicio público nuevo o refactorizado debe llevar docstring breve explicando **contrato, efectos transaccionales y precondiciones**.
- Los comentarios en línea explican **el porqué** (invariantes contables, reglas tributarias PY, prevención de *race conditions* o aislamiento RLS), nunca obviedades del syntax.
- Preservar comentarios normativos existentes (`ErpDecimal`, RLS `company_id`, Ley Laboral / DNIT).

### 2. Convención de Commits y Ramas (`Conventional Commits`)
- **Ramas por etapa:** `refactor/etapa-1-seguridad-persistencia` y `refactor/etapa-2-rendimiento-escalabilidad`.
- **Formato de commit:** `<tipo>(<alcance>): <resumen imperativo en español o inglés consistente>`
  - `refactor(auth): persistir Gate ERP y MFA TOTP en PostgreSQL`
  - `fix(security): eliminar spoofing de X-Company-Id y x-sitto-rpt-* en mod01/mod02/reporting`
  - `refactor(sales): reemplazar vistas demo-o2c por endpoints reales /api/v1/sales/*`
  - `perf(erp): cargar módulos 01..16 bajo demanda con next/dynamic`
  - `docs(architecture): actualizar contratos tras etapa 1`
- **Compuerta por commit:** antes de confirmar cambios estructurales, correr `npx tsc --noEmit`, `npm run lint`, `CI=1 npm test` (con OrbStack encendido) y `NODE_ENV=production npm run build`.

---

## Etapa 1 — Endurecimiento de Seguridad, Identidad Única y Desacople de Legacy/Demo

**Objetivo:** Eliminar riesgos críticos de autorización, retirar fallbacks en memoria/`localStorage` en flujos principales y unificar las pantallas ERP y Workspaces contra PostgreSQL 17.

### 1.1 Cierre de brechas de Seguridad HTTP y Tenant Isolation
1. **`src/modules/finance/mod02-http.ts` y `src/modules/administration/mod01-http.ts`:**
   - Derivar `ctx.companyId` y `ctx.userId` **exclusivamente** del token/sesión verificada del actor (`verified.user.userId` y empresa autorizada `claims.tid`), impidiendo sobrescritura por query `?companyId=` o headers `x-company-id` / `x-user-id` sin verificación.
   - Proteger `GET /api/v1/admin/companies` (`listCompaniesUnscoped`) para listar únicamente sociedades del usuario autenticado.
2. **`src/modules/reporting/reporting-http.ts` y `src/modules/hr/mod14-http.ts`:**
   - Eliminar `fallbackSuperuser = true` y los headers confiables del cliente (`x-sitto-rpt-superuser`, `x-sitto-rpt-confidential`, `x-sitto-rpt-hr-salary`, `x-sitto-rpt-group-mask`), consultando permisos reales desde `sec_user_permissions` / `adm_users`.
   - Restringir `x-hr-simulate-perms` / `?simulatePerms=` estrictamente a `process.env.VITEST === 'true'`.
3. **Fail-fast de secretos y rutas demo:**
   - Eliminar fallbacks de secretos hardcoded en `src/modules/hr/mod14-shared.ts` (`SITTO_PII_ENCRYPTION_KEY`) y `src/iam/iam.service.ts` (`SITTO_*_BACKCHANNEL_SECRET`) cuando `NODE_ENV === 'production'`.
   - Exigir validación de firma real en `/api/v1/workspaces/kanban-bridge/route.ts` y `/api/v1/finance/demo-o2c*/route.ts` (o retirarlos tras migración UI).
4. **Sitto Wallet (`src/modules/workspaces/workspaces-wallet-pg.service.ts`):**
   - Corregir `resolveWalletAccess()` para que recargas sobre wallets personales (`owner_type = 'USER'`) solo puedan ser aprobadas por cuentas operadoras de plataforma Sitto, no por cualquier `ADMIN_CORP` externo.

### 1.2 Unificación de Contexto Cliente y Retiro de Vistas `demo-o2c` / `localStorage`
1. **Clientes HTTP ERP (`src/components/erp/mod01..mod16`):**
   - Estandarizar un único cliente HTTP compartido que adjunte sesión/Bearer real y empresa activa desde una fuente única (corrigiendo `mod03`/`mod05`/`mod13` en `localStorage` vs `mod01` en `sessionStorage`, y agregando el contexto faltante en `mod04`, `mod07`, `mod10`, `mod11`, `mod12`, `mod14`, `mod15`, `mod16`).
2. **Sustitución de `src/components/erp/o2c/*` (`demo-o2c`):**
   - Conectar `/erp/sales/{quotations,orders,deliveries,invoices,reports}` directamente a `/api/v1/sales/*` (`Mod05SalesPgService`) y retirar el fast-path en memoria de `src/app/api/v1/sales/invoices/route.ts`.
   - Remover los paneles `demo-o2c` duplicados en `/erp/business-partners/master` (`Mod 07`), `/erp/banking/incoming-payments` (`Mod 08`) y `/erp/inventory/items` (`Mod 09`), y retirar `demo_items`/`demo_o2c_flows` del Query Builder (`Mod 16`) y `demoHist` hardcoded en MRP (`Mod 12`).
3. **Sitto ID, Gate ERP y Workspaces en PostgreSQL:**
   - Migrar `/erp/gate` (`SittoErpGateView`) de `localStorage` / `ErpAuthGateService` (memoria) a `sitto_erp_db` (`adm_erp_sessions`, `adm_company_auth_policies`) y habilitar MFA TOTP real + cambio/recuperación de clave en `src/iam/iam-postgres.service.ts`.
   - Migrar `ASIENTOS_HR` (`WorkspacesWalletPanel` sobre `WorkspacesService` en memoria) a tablas PostgreSQL en `sitto_workspaces_db`.

---

## Etapa 2 — Rendimiento, Consolidación DB, Workers y CI/CD

**Objetivo:** Preparar el sistema para carga sostenida en producción multi-empresa, menor tamaño de bundle cliente, consistencia referencial SQL y automatización operativa.

### 2.1 Rendimiento Frontend y Acceso a Datos
1. **Code-Splitting en Sitto ERP:**
   - Reemplazar las importaciones estáticas de los 16 módulos en `src/components/erp/ErpModuleScreenShell.tsx` por `next/dynamic` por módulo para reducir drásticamente el JS descargado al ingresar a `/erp`.
2. **Pools PostgreSQL, Índices y Paginación:**
   - Estandarizar límites de pool (`PG_POOL_MAX_GATE00` de `60` a `5–10` por proceso) y compatibilidad con PgBouncer.
   - Auditar ~83 consultas `SELECT` sin `LIMIT` en `src/modules/`, exigir paginación consistente e incorporar índices compuestos `(company_id, posting_date)` y `(company_id, status)`.
   - Optimizar imágenes en `SittoWorkspacesExplorer.tsx` y adjuntos (`next/image` o carga diferida).

### 2.2 Consolidación de Base de Datos y Escalabilidad Horizontal
1. **Esquemas y Consistencia:**
   - Evaluar la consolidación de bases ERP (`sitto_erp_gate00`, `sitto_erp_mod01_db`, `sitto_erp_mod02_db`) manteniendo separadas `sitto_iam_db` y `sitto_workspaces_db` para eliminar duplicación de `adm_companies`/`adm_users` y recuperar FKs relacionales ACID.
   - Retirar ejecución de `CREATE DATABASE` / DDL en runtime (`workspaces-pg.ts`) dejando la gestión de esquema estrictamente en scripts CLI/migraciones.
   - Persistir llaves JWKS (`iam_signing_keys`) y rate-limit compartido para soportar múltiples réplicas o funciones serverless sin estado en memoria.
2. **Workers Asíncronos y Automatización:**
   - Implementar worker / cron job para procesar `sys_outbox_events`, sincronización confiable IAM ↔ ERP con reintentos, envíos SMTP reales de `rpt_schedules`, alertas `svc_monitor_outbox` y marcación `NO_SHOW` en `ws_reservations`.
3. **CI/CD en GitHub e Infraestructura:**
   - Agregar `.github/workflows/ci.yml` (`tsc`, `lint`, `vitest`, `build`), archivo `docker-compose.yml` para PostgreSQL 17 en OrbStack y observabilidad estructurada con métricas de latencia SQL/HTTP.
