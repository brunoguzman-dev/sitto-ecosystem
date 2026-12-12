# 00 — Referencia Arquitectónica: `plane.so` Aplicado Estrictamente a los Módulos de Sitto Workspaces

> **Mandato de Producto y Arquitectura:**
> 1. **Solo los módulos que tenemos en Sitto Workspaces** (`GOB_02_SRS_20261025_REV1.0.md` + estado real del repositorio, excluyendo Espacios, Servicios Tercerizados, Wallet y Pasarelas de Pago hasta acuerdos firmados).
> 2. **Esquema y arquitectura lo más idéntica posible a Plane (`https://plane.so/` / `makeplane/plane`)** dentro del stack Sitto (Next.js 14 App Router, TypeScript estricto, PostgreSQL 17 raw SQL).
> 3. **Visual adaptado a Sitto (*Precision Studio v4.0*):** tomamos la claridad espacial, jerarquía y micro-interacciones sin fricción de `plane.so`, implementadas 100% con los tokens, tipografía y reglas de [DESIGN.md](../../DESIGN.md).

---

## 1. Inventario Estricto de Módulos (Dentro vs. Fuera)

### Módulos Activos en Sitto Workspaces (MVP)

| Módulo Sitto Workspaces | Qué Existe Hoy en el Repo | Qué Adoptamos de `plane.so` (Esquema, Arquitectura y UX) |
| :--- | :--- | :--- |
| **Panel Ágil** *(Inicio)* | [WorkspacesAgileOverview.tsx](../../src/components/workspaces/WorkspacesAgileOverview.tsx) (mezcla `useSittoOpsStore` y tarjetas de Espacios/Wallet) | Equivalente al **Home / Your Work** de Plane aplicado a nuestros datos: KPIs reales en PG, mis tareas asignadas/vencidas/para hoy, proyectos activos con avance calculado por `state_group` y presencia/modalidad del equipo. Cero menciones a Espacios/Wallet. |
| **1. Proyectos y Tareas** | `ws_projects`, `ws_project_members`, `ws_tasks` (subtareas, checklists, etiquetas JSON, adjuntos `BYTEA`, comentarios), [WorkspacesProjectsBoard.tsx](../../src/components/workspaces/WorkspacesProjectsBoard.tsx) (`2,924` L) y [WorkspacesTaskForumDrawer.tsx](../../src/components/workspaces/WorkspacesTaskForumDrawer.tsx) | • **Esquema Plane:** `sequence_num` atómico por proyecto (`pg_advisory_xact_lock`), `sort_order` espaciado (`65535`) `O(1)`, `ws_project_labels` con color, `ws_task_relations` (`BLOCKS` / `RELATES_TO` / `DUPLICATE_OF`), `ws_task_activity` (auditoría diff automática), `ws_saved_views` (vistas guardadas por proyecto), `archived_at` (archivo lógico).<br>• **UX Plane adaptada:** vistas **Board**, **Lista**, **Tabla (Spreadsheet)** con edición inline + barra de acciones masivas, **Calendario/Cronograma**, barra **Display** (`Group by`, `Sub-group by`, toggles de propiedades en tarjeta), drawer seleccionable en modo **Peek Lateral / Modal / Pantalla Completa**. |
| **2. Kanban** | `ws_kanban_boards`, `ws_kanban_columns` (WIP `WARN/STRICT`), `workspaces-kanban-pg.service.ts` (bucle `O(N)` de `UPDATE` en `moveKanbanTask`), [WorkspacesKanbanSettingsModal.tsx](../../src/components/workspaces/WorkspacesKanbanSettingsModal.tsx) | • **Esquema Plane:** columna `state_group` obligatoria con los **5 grupos semánticos** (`BACKLOG`, `UNSTARTED`, `STARTED`, `COMPLETED`, `CANCELLED`) para métricas consistentes.<br>• **Motor Plane:** `moveKanbanTask` en **`O(1)`** (1 `UPDATE` por movimiento calculando punto medio de `sort_order`, con rebalanceo CTE solo ante colapso de brecha) + botón **`+ Añadir tarea` inline** dentro de cada columna y edición rápida en tarjeta. |
| **3. Equipos, Modalidad y Asientos** | `ws_teams`, `ws_team_members`, `ws_project_teams`, [WorkspacesTeamsPanel.tsx](../../src/components/workspaces/WorkspacesTeamsPanel.tsx) (`TEAMS` + `WORKLOAD`), [WorkspacesTeamModalityPanel.tsx](../../src/components/workspaces/WorkspacesTeamModalityPanel.tsx), `ASIENTOS_HR` en memoria (`WorkspacesWalletPanel`) | • **Arquitectura Plane `Teamspaces` + Sitto:** equipos y carga semanal integrados limpiamente; **migrar `ASIENTOS_HR` de memoria a PostgreSQL** (`ws_seat_plans`, `ws_seat_assignments`) y añadir **`ws_org_subscriptions`** (`FREE`/`CORE`/`PRO`) gestionado vía **chat + actualización en BD**. |
| **7. ID y Perfil + Búsqueda** | `Sitto ID` (`/acceso`), `SittoIdProfilePanel`, [CommandPaletteSitto.tsx](../../src/components/common/CommandPaletteSitto.tsx) (lee `useSittoOpsStore` mock) | • **Búsqueda global (`Cmd+K`)** conectada a PostgreSQL (`GET /api/v1/workspaces/search`) sobre proyectos, tareas y equipos del actor (respetando aislamiento `INV-01` frente a `/erp`).<br>• **Cliente único `workspacesFetch`** en el 100% de componentes (cero `fetch()` crudo y cero fallback de datos en `useSittoOpsStore`). |

### Módulos NO Incluidos (Cortados en UI / Apagados con Flags)

- ❌ **NO se agregan módulos nuevos ajenos al SRS/repo actual de Workspaces:** sin `Wiki / Collections`, sin `Pages`, sin `Intake`, sin `Stickies`, sin `Cycles` ni `Modules` separados. Toda la potencia de `plane.so` se concentra al 100% en **Panel Ágil, Proyectos, Tareas, Kanban, Equipos/Carga/Modalidad/Asientos/Suscripciones e ID/Perfil**.
- ❌ **Exclusiones diferidas a Post-MVP (sujetas a acuerdos comerciales firmados):** Espacios Aliados (`SRS WS 04`), Servicios Tercerizados B2B (`SRS WS 05`), Sitto Wallet comercial (`SRS WS 06`) y Pasarelas de Pago (`SITTO_SPACES_ENABLED=false`, `SITTO_WALLET_ENABLED=false`, `SITTO_MARKETPLACE_ENABLED=false`, `SITTO_PAYMENTS_GATEWAY_ENABLED=false`).

---

## 2. Anatomía Visual y de Esquema (Plane → *Precision Studio v4.0*)

### 2.1 Estructura del Layout (`/workspaces`)

```text
StudioAppShell (product="WORKSPACES" — Obsidian Dark #090A0C / Crisp Light #FFFFFF)
├── Rail Producto (56px) + Sidebar Contextual (240px, colapsable):
│   ├── Header Org + Plan activo (FREE/CORE/PRO) + Botón Cmd+K + "+ Nueva tarea"
│   ├── Navegación Principal:
│   │   ├── Panel Ágil (Resumen operativo personal y del equipo en PG)
│   │   ├── Proyectos (Árbol expandible de proyectos activos):
│   │   │   └── [Proyecto seleccionado] -> Tablero & Tareas | Cronograma | Vistas Guardadas | Ajustes
│   │   └── Equipos -> Equipos y Permisos | Carga de Trabajo | Modalidad Semanal | Asientos y Suscripción
│   └── Footer Sidebar: Mi Perfil Sitto ID + Tarjeta discreta de Plan/Suscripción (soporte por chat)
└── Área Principal (Operate Density):
    ├── Topbar: Breadcrumb + Selector rápido de proyecto + Tema Dark/Light + Acción primaria
    └── Vistas modulares lazy-loaded (next/dynamic, skeletons altura fija CLS < 0.05)
```

### 2.2 Paridad de Esquema y Backend (`sitto_workspaces_db`)

1. **5 State Groups en `ws_kanban_columns` (`state_group`):**
   - Toda columna personalizable pertenece a uno de `BACKLOG | UNSTARTED | STARTED | COMPLETED | CANCELLED`.
   - `is_done_column = TRUE` se sincroniza con `state_group = 'COMPLETED'`.
   - Cualquier proyecto calcula su porcentaje de avance real como `COMPLETED / (total - CANCELLED)` (exactamente igual que Plane).
2. **`sequence_num` Atómico (`pg_advisory_xact_lock`):**
   - Al crear tareas en `workspaces-projects-pg.service.ts`, adquirir `SELECT pg_advisory_xact_lock(hashtext('ws_task_seq:' || $1::text))` dentro de `withWorkspacesTx` antes de calcular `MAX(sequence_num) + 1`.
3. **`sort_order` Espaciado (`65535`) en `O(1)`:**
   - Nuevas tareas reciben `COALESCE(MAX(sort_order), 0) + 65535` en la columna destino.
   - Al mover una tarjeta entre `prev` y `next`, `moveKanbanTask` calcula `(prevSort + nextSort) / 2` y ejecuta **1 único `UPDATE`** sobre la tarea movida. Solo si `Math.abs(next - prev) < 0.001` dispara una recompactación CTE en esa columna.
4. **Propiedades Relacionales y Trazabilidad en Tareas:**
   - **`ws_project_labels`:** catálogo de etiquetas por proyecto (`label_id`, `name`, `color`, `sort_order`).
   - **`ws_task_relations`:** dependencias `BLOCKS | RELATES_TO | DUPLICATE_OF` con detección de ciclos directos (`422 RELATION_CYCLE_DETECTED`).
   - **`ws_task_activity`:** bitácora inmutable de cambios (`field_name`, `verb`, `old_value`, `new_value`, `actor_account_id`, `created_at`).
   - **`ws_saved_views`:** filtros, `layout` (`KANBAN | LISTA | TABLA | CRONOGRAMA`), `group_by` (`STATUS | STATE_GROUP | PRIORITY | ASSIGNEE | NONE`), `sub_group_by` y propiedades visibles guardadas por proyecto o privadas del usuario.
5. **Paginación por Cursor + Cliente Normalizado:**
   - Endpoints paginados aceptan `cursor` opaco + `limit <= 100` (`API-02`).
   - Cero DDL en runtime (`ensureWorkspacesPgSchema` retirado de rutas HTTP, `DB-04`).
   - Todas las mutaciones usan `version` optimista (`409 VERSION_CONFLICT`) y rollback optimista en UI.

### 2.3 Adaptación Visual al Lenguaje *Precision Studio v4.0* (`DESIGN.md`)

- **Paleta:** superficies limpias neutras (`--studio-canvas`, `--studio-rail`, `--studio-surface`, `--studio-elevated`, `--studio-border` hairline `1px`); acento quirúrgico exclusivamente en Electric Moss (`#6E8B14`) para CTA activo/enfoque y Lime Pulse (`#B4D927`) en puntos de estado activos sobre oscuro.
- **Disciplina tipográfica y de componentes:**
  - `tabular-nums` en códigos numéricos, conteos WIP (`3/5`), fechas, cargas (`%`) y montos de suscripción en `Gs.`.
  - `--font-sitto-mono` para códigos de proyecto/tarea (`SQ4-12`).
  - Iconografía uniforme `lucide-react` (cero emojis decorativos, cero eyebrows sobre `H1..H3`, cero textos en gradiente, cero `border-l-4` en tarjetas redondeadas).
  - Controles táctiles `min-h-[40px]` y `0` overflow horizontal en `375px` y `1280px`.
