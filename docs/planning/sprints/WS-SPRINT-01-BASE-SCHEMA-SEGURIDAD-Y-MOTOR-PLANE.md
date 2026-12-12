# WS-SPRINT-01 — Limpieza P0, Suscripciones BD y Motor Backend/Schema Estilo Plane

> **Objetivo:** Dejar la capa de datos, seguridad y backend de **Sitto Workspaces** idéntica en calidad arquitectónica y de esquema a **`plane.so`** (aplicada exclusivamente a **Panel Ágil, Proyectos, Tareas, Kanban, Equipos, Asientos/Suscripciones e ID/Perfil**), cerrando todas las brechas P0 y dejando la suite Vitest 100% en verde antes de rediseñar la UI en el Sprint 2.

---

## Historias Ejecutables (`WS-1.1` a `WS-1.5`)

| ID | Alcance | Archivos Principales |
| :-: | :--- | :--- |
| `WS-1.1` | Infraestructura Base (`docker-compose.yml`, `.github/workflows/ci.yml`), `PG_POOL_MAX=5` y Secretos Fail-Fast | `/docker-compose.yml`, `/.github/workflows/ci.yml`, `src/lib/sitto-env.ts`, `src/modules/workspaces/workspaces-pg.ts` |
| `WS-1.2` | Cero DDL Runtime, Retiro `kanban-bridge`, `SEC-06` en Wallet y Feature Flags MVP | `workspaces-pg.ts`, `workspaces-wallet-pg.service.ts`, `kanban-bridge/route.ts`, `src/lib/sitto-features.ts`, `capabilities/route.ts` |
| `WS-1.3` | Suscripciones (`ws_org_subscriptions`) por Chat+BD y Migración de `ASIENTOS_HR` a PG (`ws_seat_plans`) | `prisma/sitto_workspaces_schema.sql`, `workspaces-subscriptions-pg.service.ts`, `workspaces-seats-pg.service.ts`, `scripts/ws-subscription-admin.mjs`, `/subscription`, `/seats/**` |
| `WS-1.4` | Evolución Schema Plane (`5 State Groups`, `sequence_num`, `sort_order O(1)`, `ws_project_labels`, `ws_task_relations`, `ws_task_activity`, `ws_saved_views`) | `prisma/sitto_workspaces_schema.sql`, `workspaces-rbac.ts`, `workspaces-projects-pg.service.ts`, `workspaces-kanban-pg.service.ts` |
| `WS-1.5` | Servicios + Endpoints Plane (`tasks/bulk`, `relations`, `activity`, `labels`, `views`, `search`, Cursor Pagination) + Tests Vitest | `workspaces-relations-pg.service.ts`, `workspaces-activity-pg.service.ts`, `workspaces-views-pg.service.ts`, `workspaces-http.ts`, `mod36-*` test |

---

## `WS-1.1` — Infraestructura Base, Pool Serverless y Fail-Fast de Secretos

1. Crear `/docker-compose.yml` (PostgreSQL `17-alpine` en `127.0.0.1:54322`, `max_connections=200`, healthcheck) y `/.github/workflows/ci.yml` (`static-gate` con bloqueo si se toca `docs/external/DocumentacionSifen/`, `integration-test` PG17 `*_test`, `production-build`) siguiendo `docs/architecture/blueprint/05-DEVOPS-CICD-OBSERVABILITY-AND-SCALING.md`.
2. Crear `src/lib/sitto-env.ts` validando fail-fast en `NODE_ENV === 'production'` que `SITTO_WS_BACKCHANNEL_SECRET`, `SITTO_ERP_BACKCHANNEL_SECRET`, `SIFEN_CERT_ENCRYPTION_KEY` y `SITTO_PII_ENCRYPTION_KEY` existan y tengan `>= 32` bytes (`INV-11`, `SEC-10`).
3. Confirmar en `src/modules/workspaces/workspaces-pg.ts` que `PG_POOL_MAX` sea `5` por defecto (`DB-05`, compatibilidad PgBouncer Transaction Mode en Neon) y `statement_timeout = 5000`.

---

## `WS-1.2` — Cero DDL en Runtime, `SEC-06`, Flags MVP y Retiro Legacy

1. **Cero DDL en runtime (`DB-04`, `INV-07`):**
   - Inspeccionar `src/modules/workspaces/workspaces-pg.ts` (líneas `42-75`, `174-202`) y callers (`rg -n "ensureWorkspacesPgSchema" src/modules/workspaces`).
   - Retirar `ensureDatabaseExistsIfMissing()` y la lectura/ejecución de `prisma/sitto_workspaces_schema.sql` de `ensureWorkspacesPgSchema()` durante requests HTTP; dejar el bootstrap de esquema y `seedCatalogSpacesIfEmpty` únicamente en `scripts/db-bootstrap-schemas.mjs` y `scripts/seed-sitto-real-db.mjs`.
2. **Retirar `kanban-bridge` legacy:**
   - Verificar referencias con `rg -n "kanban-bridge"` y eliminar la dependencia a `getMod02O2cDemoService()` en `src/app/api/v1/workspaces/kanban-bridge/route.ts` (devolver `410 GONE` o retirar si no hay callers).
3. **Corregir `SEC-06` (`RISK-03`):**
   - En `src/modules/workspaces/workspaces-wallet-pg.service.ts` (`resolveWalletAccess`, ~línea `377`), cambiar `canApproveTopup: isGlobalCorpAdmin` en `owner_type === 'USER'` para permitir aprobación **exclusivamente** a cuentas operadoras de plataforma Sitto (`SITTO_PLATFORM_OPERATORS` o rol interno verificado), nunca a un `ADMIN_CORP` externo.
   - Asegurar test negativo `403` en `mod33-wallet-dual-postgres.test.ts`.
4. **Feature Flags MVP (`src/lib/sitto-features.ts` + `.env.example`):**
   - `SITTO_SPACES_ENABLED=false`, `SITTO_WALLET_ENABLED=false`, `SITTO_MARKETPLACE_ENABLED=false`, `SITTO_PAYMENTS_GATEWAY_ENABLED=false`.
   - Exponer `GET /api/v1/workspaces/capabilities` con los flags activos + resumen del plan de suscripción.
   - En `/api/v1/workspaces/reservations/**`, `/walkin`, `/checkin`, `/wallet/topups`, `/wallet/transfer`: devolver `403 FEATURE_DISABLED_MVP` cuando su flag esté en `false` (manteniendo override explícito bajo `process.env.VITEST === 'true'` para no romper `mod33`/`mod34`).
5. **Service Worker (`public/sw.js`):** confirmar que `/api/`, `/workspaces`, `/acceso`, `/erp`, `/gate` jamás se cacheen (`RISK-17`).

---

## `WS-1.3` — Suscripciones por Chat + BD y Migración de `ASIENTOS_HR` a PostgreSQL

1. **DDL Idempotente en `prisma/sitto_workspaces_schema.sql`:**
   - `ws_org_subscriptions`: `subscription_id UUID PK`, `org_id UUID UNIQUE`, `plan_code` (`FREE | CORE | PRO | ENTERPRISE`), `billing_cycle` (`FREE | MONTHLY | ANNUAL`), `status` (`ACTIVE | TRIAL | PAST_DUE | SUSPENDED | CANCELLED`), `seat_limit INT DEFAULT 5`, `max_projects INT DEFAULT 3`, `price_per_seat_pyg BIGINT DEFAULT 0`, `valid_from`, `valid_until`, `activation_channel` (`SELF_FREE | CHAT_MANUAL | ADMIN_OVERRIDE`), `notes TEXT`, `updated_by_actor`, `version INT DEFAULT 1`, `created_at`, `updated_at`.
   - `ws_subscription_events`: historial inmutable de upgrades, cambios de asientos y referencia de chat (`chat_reference`).
   - `ws_seat_plans`: `plan_id UUID PK`, `org_id UUID`, `team_id UUID REFERENCES ws_teams(team_id) ON DELETE SET NULL`, `team_name`, `seat_limit`, `monthly_credit_seat_pyg BIGINT DEFAULT 0`, `active`, `version`, `created_by`, `created_at`, `updated_at`.
   - `ws_seat_assignments`: `assignment_id UUID PK`, `plan_id UUID REFERENCES ws_seat_plans(plan_id) ON DELETE CASCADE`, `sitto_account_id UUID`, `assigned_by`, `assigned_at`, `UNIQUE(plan_id, sitto_account_id)`.
2. **Servicios y Rutas:**
   - `workspaces-subscriptions-pg.service.ts` (`getOrgSubscriptionSummary`, enforcement `PLAN_LIMIT_REACHED` al crear proyectos por encima de `max_projects` o asignar asientos por encima de `seat_limit` bloqueando `ws_org_subscriptions` con `SELECT ... FOR UPDATE`).
   - `workspaces-seats-pg.service.ts` + rutas `/api/v1/workspaces/subscription` (`GET`) y `/api/v1/workspaces/seats/**` (`GET/POST/PATCH` y asignaciones) dentro de `withWorkspacesRoute` + `withWorkspacesTx`.
   - CLI `scripts/ws-subscription-admin.mjs` (script npm `ws:sub`) para actualizar planes/asientos tras confirmación por chat dejando rastro en `ws_subscription_events`.

---

## `WS-1.4` — Esquema Plane (`5 State Groups`, `sort_order O(1)`, `pg_advisory_xact_lock`, Relaciones, Etiquetas, Bitácora, Vistas)

1. **Evolución SQL Idempotente (`prisma/sitto_workspaces_schema.sql`):**
   - `ws_kanban_columns`: agregar `state_group VARCHAR(20) NOT NULL DEFAULT 'UNSTARTED' CHECK (state_group IN ('BACKLOG','UNSTARTED','STARTED','COMPLETED','CANCELLED'))`, `description VARCHAR(200) NOT NULL DEFAULT ''`, y backfill SQL idempotente desde `mapped_status` (`BACKLOG -> BACKLOG`, `TODO -> UNSTARTED`, `IN_PROGRESS|IN_REVIEW|BLOCKED -> STARTED`, `DONE -> COMPLETED`).
   - `ws_projects`: agregar `archived_at TIMESTAMPTZ` e índice `(org_id, archived_at, updated_at DESC)`.
   - `ws_tasks`: agregar `sequence_num INT`, `sort_order DOUBLE PRECISION NOT NULL DEFAULT 65535`, `archived_at TIMESTAMPTZ` + índice `(column_id, sort_order ASC, created_at ASC) WHERE column_id IS NOT NULL AND archived_at IS NULL` + backfill inicial idempotente de `sort_order` desde `position * 65535` donde `sort_order = 65535`.
   - `ws_project_labels`: `label_id UUID PK`, `project_id UUID REFERENCES ws_projects ON DELETE CASCADE`, `name VARCHAR(80)`, `color VARCHAR(24)`, `description VARCHAR(200)`, `sort_order DOUBLE PRECISION DEFAULT 65535`, `UNIQUE(project_id, LOWER(name))`.
   - `ws_task_relations`: `relation_id UUID PK`, `project_id UUID REFERENCES ws_projects ON DELETE CASCADE`, `source_task_id UUID REFERENCES ws_tasks ON DELETE CASCADE`, `target_task_id UUID REFERENCES ws_tasks ON DELETE CASCADE`, `relation_type VARCHAR(24) CHECK (relation_type IN ('BLOCKS','RELATES_TO','DUPLICATE_OF'))`, `created_by UUID`, `created_at TIMESTAMPTZ`, `CHECK (source_task_id <> target_task_id)`, `UNIQUE(source_task_id, target_task_id, relation_type)`.
   - `ws_task_activity`: `activity_id BIGINT GENERATED ALWAYS AS IDENTITY PK`, `project_id UUID REFERENCES ws_projects ON DELETE CASCADE`, `task_id UUID REFERENCES ws_tasks ON DELETE CASCADE`, `actor_account_id UUID`, `field_name VARCHAR(40)`, `verb VARCHAR(24) CHECK (verb IN ('CREATED','UPDATED','MOVED','ASSIGNED','UNASSIGNED','COMMENTED','ATTACHED','LINKED','ARCHIVED'))`, `old_value TEXT`, `new_value TEXT`, `metadata_json JSONB DEFAULT '{}'`, `created_at TIMESTAMPTZ`. Index `(task_id, created_at DESC)`.
   - `ws_saved_views`: `view_id UUID PK`, `project_id UUID REFERENCES ws_projects ON DELETE CASCADE`, `owner_account_id UUID`, `name VARCHAR(120)`, `description VARCHAR(240) DEFAULT ''`, `layout VARCHAR(20) CHECK (layout IN ('KANBAN','LISTA','TABLA','CRONOGRAMA'))`, `group_by VARCHAR(24) CHECK (group_by IN ('STATUS','STATE_GROUP','PRIORITY','ASSIGNEE','NONE'))`, `sub_group_by VARCHAR(24) CHECK (sub_group_by IN ('NONE','PRIORITY','ASSIGNEE'))`, `filters_json JSONB DEFAULT '{}'`, `display_props_json JSONB DEFAULT '{}'`, `visibility VARCHAR(16) CHECK (visibility IN ('PRIVATE','PROJECT'))`, `sort_order DOUBLE PRECISION DEFAULT 65535`, `created_at`, `updated_at`.
2. **Motor de Concurrencia y `sort_order` `O(1)`:**
   - En `workspaces-projects-pg.service.ts` (`createProjectTask`): usar `SELECT pg_advisory_xact_lock(hashtext('ws_task_seq:' || $1::text))` dentro de `withWorkspacesTx` para asignar `sequence_num` correlativo atómico y `sort_order = COALESCE(MAX(sort_order), 0) + 65535` (y devolver `sortOrder`, `stateGroup`, `sequenceNum` en los DTOs).
   - En `workspaces-kanban-pg.service.ts` (`moveKanbanTask`): soportar `prevTaskId` / `nextTaskId` (y retrocompatibilidad con `targetPosition`), calcular punto medio `(prevSort + nextSort) / 2` y ejecutar **un único `UPDATE`** sobre la fila movida (eliminando los bucles `O(N)` de `reorder_dest` y `reorder_src`), disparando rebalanceo en 1 sola consulta CTE únicamente cuando la brecha `< 0.001`.
   - Actualizar `listProjectTasksPaginated` y `hydrateBoardsForProject` para ordenar por `sort_order ASC, created_at ASC` y exponer contadores de progreso por `state_group` (`completedCount`, `startedCount`, `unstartedCount`, `backlogCount`, `cancelledCount`).

---

## `WS-1.5` — Endpoints Restantes y Suite Vitest de Regresión Completa

1. **Paginación por Cursor (`workspaces-http.ts`):** `parseCursorParams` con `limit` (`default 50`, `max 100`) y `cursor` Base64URL (`sortOrder, createdAt, taskId`), soportado en `GET /api/v1/workspaces/projects/[projectId]/tasks`.
2. **Nuevos Servicios y Rutas (`/api/v1/workspaces/...`):**
   - `PATCH /projects/[projectId]/tasks/bulk` (actualiza `status`/`columnId`/`priority`/`assigneeIds`/`dueAt`/`archived` hasta `50` tareas en 1 transacción, validando RBAC y registrando `ws_task_activity`).
   - `GET/POST/DELETE /tasks/[taskId]/relations` (`workspaces-relations-pg.service.ts` con detección de ciclo `A BLOCKS B` ↔ `B BLOCKS A` → `422 RELATION_CYCLE_DETECTED`).
   - `GET /tasks/[taskId]/activity` (`workspaces-activity-pg.service.ts`, integrado en todas las mutaciones de tareas).
   - `GET/POST/PATCH/DELETE /projects/[projectId]/labels` y `/projects/[projectId]/views/**`.
   - `GET /api/v1/workspaces/search?q=...` (busca proyectos, tareas por código/título y equipos accesibles por el actor; `LIMIT <= 20`).
   - `GET /api/v1/workspaces/my-work` (resumen real para el **Panel Ágil**: tareas asignadas, creadas, vencidas, para hoy, proyectos activos con % calculado por `state_group` y presencia/modalidad del equipo).
3. **Suite Vitest Obligatoria (`src/modules/workspaces/__tests__/mod36-plane-engine-subscriptions-postgres.test.ts`):**
   - Concurrencia `Promise.all(10)` creando tareas simultáneas → códigos correlativos únicos sin duplicados.
   - `moveKanbanTask` validando punto medio `sort_order` O(1) y rebalanceo ante brecha mínima.
   - Paginación por cursor sin repeticiones ni omisiones.
   - Relaciones `BLOCKS` (incluyendo rechazo de auto-ciclo) + registro automático en `ws_task_activity`.
   - `PATCH .../tasks/bulk` con verificación `403` para rol `VIEWER`.
   - Suscripciones (`ws_org_subscriptions`) + límite de asientos en `ws_seat_plans` con concurrencia + aislamiento cross-tenant (`QA-03`).

### Compuerta de Cierre Sprint 1
```bash
npm run db:bootstrap:test
npx tsc --noEmit
npm run lint
CI=1 npm test
NODE_ENV=production npm run build
```
