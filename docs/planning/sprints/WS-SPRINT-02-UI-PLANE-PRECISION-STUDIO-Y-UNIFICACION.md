# WS-SPRINT-02 — Rediseño Visual y UX Estilo Plane (`Precision Studio v4.0`) + Unificación Total

> **Objetivo:** Adaptar la interfaz de **Sitto Workspaces (`/workspaces`)** al nivel visual, fluidez e interactividad de **`https://plane.so/`** utilizando nuestro diseño **Precision Studio v4.0** (Obsidian Dark & Crisp Light), exclusivamente sobre nuestros módulos (**Panel Ágil, Proyectos/Tareas/Kanban, Equipos/Carga/Modalidad/Asientos+Suscripción e ID/Perfil + `Cmd+K`**), eliminando el 100% de `fetch()` sueltos, fallbacks de `useSittoOpsStore` y referencias a Espacios/Wallet.

---

## Historias Ejecutables (`WS-2.1` a `WS-2.6`)

| ID | Alcance UI / Cliente | Archivos Objetivo |
| :-: | :--- | :--- |
| `WS-2.1` | Sidebar Estilo Plane + Navegación Limpia por Proyecto + Flags MVP + Contexto Único | `src/app/workspaces/page.tsx`, `src/components/studio/StudioAppShell.tsx` (solo si requiere soporte sub-árbol) |
| `WS-2.2` | Panel Ágil Estilo `Your Work` 100% PG (Sin Espacios/Wallet ni `useSittoOpsStore` de datos) | Reemplazo/refactor de `WorkspacesAgileOverview.tsx` |
| `WS-2.3` | Descomposición Modular de `WorkspacesProjectsBoard` (`Board`, `List`, `Table` + Bulk, `Cronograma`, `Display` GroupBy/SubGroupBy, Inline Add/Edit) | `WorkspacesProjectsBoard.tsx` (`< 500` L) + `src/components/workspaces/views/*` |
| `WS-2.4` | Drawer `Peek / Modal / Full`, Relaciones, Etiquetas con Color, Bitácora (`Activity`) y Ajustes de Proyecto (5 State Groups) | `WorkspacesTaskForumDrawer.tsx`, `WorkspacesKanbanSettingsModal.tsx`, `WorkspacesProjectSettingsPanel.tsx` |
| `WS-2.5` | Equipos + Asientos/Suscripciones por Chat en PG + `Cmd+K` Real + 100% `workspacesFetch` | `WorkspacesSeatsSubscriptionPanel.tsx`, `WorkspacesTeamModalityPanel.tsx`, `WorkspacesTeamsPanel.tsx`, `CommandPaletteSitto.tsx` |
| `WS-2.6` | Auditoría Visual Precision Studio v4.0 (Dark/Light, `375px`/`1280px`), QA E2E y Despliegue Producción | Gate 14 puntos + Vercel/Neon check |

---

## `WS-2.1` — Sidebar Limpia Estilo Plane y Rutas Coherentes (`/workspaces`)

1. Consultar `GET /api/v1/workspaces/capabilities` al cargar `/workspaces`. Mientras `spacesEnabled === false` y `walletEnabled === false`:
   - Ocultar por completo *Espacios y Mapa*, *Sitto Wallet* y la tarjeta de *Red Administrada por Sitto*.
   - Si no hay sesión activa y `spacesEnabled === false`, mostrar pantalla limpia de acceso Sitto ID (`/acceso?producto=workspaces`) sin listar cafeterías ni coworkings.
2. **Estructura del Sidebar (`StudioAppShell`):**
   - **Cabecera:** Organización activa + badge discreto del Plan (`FREE` / `CORE` / `PRO`), acceso rápido a búsqueda (`Cmd+K`) y botón `+ Nueva tarea`.
   - **Bloque Trabajo:** `Panel Ágil` (Mi Trabajo), `Equipos` (`Equipos y Permisos`, `Carga de Trabajo`, `Modalidad Semanal`, `Asientos y Suscripción`), `Mi Perfil Sitto ID`.
   - **Bloque Proyectos (Árbol expandible estilo Plane):** lista directa de proyectos accesibles; al seleccionar/expandir uno, muestra sus accesos directos: `Tablero y Tareas`, `Cronograma`, `Vistas Guardadas`, `Ajustes del Proyecto`.
   - Sincronizar URL (`?seccion=PROYECTOS&projectId=...&view=...&tareaId=...`) para navegación directa y enlaces compartibles.

---

## `WS-2.2` — Panel Ágil Estilo Plane (`Your Work`) Conectado a PG

1. Refactorizar `src/components/workspaces/WorkspacesAgileOverview.tsx` consumiendo `GET /api/v1/workspaces/my-work` vía `workspacesFetch` (eliminar `SITTO_MANAGED_SPACES`, `walletAvailable`, y contadores de `useSittoOpsStore.tareas/miembros`).
2. Diseño *Precision Studio v4.0*:
   - Cabecera limpia (sin eyebrows sobre `H1`) con botón `+ Nueva tarea`.
   - Máximo `4` tarjetas KPI `tabular-nums`: **Asignadas abiertas**, **Vencidas**, **Para esta semana**, **Proyectos activos**.
   - Tabs rápidas estilo Plane en el Panel Ágil: **Mis Tareas** (con cambio rápido de estado/columna sin salir del panel y clic directo al Drawer), **Proyectos Activos** (barra de progreso real por `state_group`), y **Presencia del Equipo** (resumen de modalidad semanal).

---

## `WS-2.3` — Proyectos & Kanban Nivel Plane (`Board`, `List`, `Table`, `Display`, `Inline`, `Bulk`)

Descomponer el archivo monolítico `WorkspacesProjectsBoard.tsx` (`2,924` L) en un contenedor coordinador ligero (`< 500` L) que cargue con `next/dynamic` (`FE-01`, `FE-02`) las siguientes vistas sobre una única colección sincronizada de tareas:

1. **`WorkspacesDisplayToolbar.tsx` (Controles `Display` + Filtros + Vistas Guardadas):**
   - Selector de layout: `Board`, `Lista`, `Tabla`, `Cronograma`.
   - Popover **Display** estilo Plane:
     - `Agrupar por`: `Columna / Estado`, `Grupo de Estado` (`5 State Groups`), `Prioridad`, `Asignado`, `Sin agrupar`.
     - `Sub-agrupar por` (swimlanes horizontales en `Board`): `Ninguno`, `Prioridad`, `Asignado`.
     - Toggles de propiedades visibles en tarjetas/filas (`Código`, `Prioridad`, `Etiquetas`, `Fecha límite`, `Subtareas`, `Checklists`, `Asignados`, `Bloqueos`).
   - Botón **"Guardar vista"** (persiste en `ws_saved_views` como vista privada o del proyecto) + selector rápido de Vistas Guardadas.
2. **`WorkspacesBoardView.tsx` (Board / Kanban Nivel Plane):**
   - Drag & drop suave enviando `prevTaskId` / `nextTaskId` a `POST /api/v1/workspaces/tasks/[taskId]/move` (`O(1)`) con **actualización optimista** y rollback automático si hay `409 VERSION_CONFLICT` o `422 WIP_LIMIT_EXCEEDED`.
   - **`+ Añadir tarea` inline** al pie/tope de cada columna (título + Enter crea la tarea directo en esa columna sin abrir modal).
   - Quick-edit inline en tarjeta (clic en pill de prioridad o fecha o avatar sin abrir el drawer completo) + indicador discreto de bloqueos (`ws_task_relations`).
3. **`WorkspacesListView.tsx` (Lista Agrupada Colapsable):**
   - Grupos colapsables con contador `tabular-nums`, fila compacta inline-editable y `+ Añadir tarea` inline por grupo.
4. **`WorkspacesTableView.tsx` (Tabla / Spreadsheet + Acciones Masivas):**
   - Grilla densa con selección múltiple (`checkbox`), edición inline de columna/estado, prioridad, asignados, fecha inicio y vencimiento.
   - Barra flotante de **acciones masivas** al seleccionar `>= 1` filas (`Cambiar estado`, `Cambiar prioridad`, `Asignar responsable`, `Archivar`) conectada a `PATCH .../tasks/bulk`.
5. **Vista `Cronograma` (`WorkspacesProjectCalendarView.tsx`):**
   - Mantener Calendario mensual + Cronograma con edición de fechas y visualización de hitos del proyecto y relaciones bloqueantes.

---

## `WS-2.4` — Drawer `Peek / Modal / Full`, Relaciones, Bitácora y Ajustes de Proyecto

1. **Evolucionar `WorkspacesTaskForumDrawer.tsx`:**
   - Botón en cabecera para cambiar modo de visualización estilo Plane: **Peek Lateral (`560px`)**, **Modal Centrado** o **Pantalla Completa** (con soporte `Esc`).
   - Usar `workspacesFetch` en todas sus llamadas.
   - Incorporar selector de **Etiquetas (`ws_project_labels`)** con color, sección **Relaciones (`ws_task_relations`: Bloquea / Bloqueada por / Relacionada)** y pestaña **Actividad (`ws_task_activity`)** junto a los comentarios en hilo.
2. **Crear `WorkspacesProjectSettingsPanel.tsx` (y alinear `WorkspacesKanbanSettingsModal.tsx`):**
   - Pestañas internas: **General** (nombre, código, visibilidad, fechas, hitos, archivar proyecto), **Estados y Flujos** (agrupados visualmente bajo los **5 State Groups** estilo Plane: `Backlog`, `Por iniciar`, `En curso`, `Completado`, `Cancelado`, con colores, orden y límites WIP `WARN`/`STRICT`), **Etiquetas** (CRUD con paleta limpia) y **Miembros y Equipos** (RBAC).

---

## `WS-2.5` — Equipos, Asientos/Suscripciones por Chat, `workspacesFetch` al 100% y `Cmd+K` Real

1. **Conectar `ASIENTOS_HR` a PG (`WorkspacesSeatsSubscriptionPanel.tsx`):**
   - Reemplazar el antiguo `<WorkspacesWalletPanel activeTab="ASIENTOS_HR" />` en `src/app/workspaces/page.tsx`.
   - Mostrar plan vigente (`FREE` / `CORE` / `PRO`), barra de uso `asientos asignados / límite` y `proyectos activos / límite`, tabla de planes por equipo (`ws_seat_plans`), asignación de miembros y botón explícito **"Solicitar cambio de plan / asientos por chat"** (copiando referencia de organización o abriendo `NEXT_PUBLIC_SITTO_SUPPORT_CHAT_URL`).
2. **Unificación 100% `workspacesFetch` y Limpieza de Estado:**
   - Migrar los `fetch()` restantes en `WorkspacesTeamModalityPanel.tsx`, `WorkspacesKanbanSettingsModal.tsx`, `WorkspacesTaskForumDrawer.tsx` y `src/app/workspaces/page.tsx` hacia `workspacesFetch` (extender `workspacesFetch` para soportar `FormData` en subida de archivos adjuntos).
   - Eliminar toda lectura de `tareas` / `miembros` desde `useSittoOpsStore` en componentes de Workspaces (dejar `useSittoOpsStore` solo para sesión y preferencias UI).
3. **Command Palette Real (`CommandPaletteSitto.tsx`):**
   - Cuando la ruta activa pertenece a `/workspaces`, consultar `GET /api/v1/workspaces/search?q=...` con debounce (`200ms`) para saltar directo a proyectos, tareas (`SQ4-12`), equipos o acciones rápidas (`Nueva tarea`, `Cambiar tema Dark/Light`), manteniendo separación estricta frente a `/erp` (`INV-01`).

---

## `WS-2.6` — Auditoría Visual *Precision Studio v4.0*, Pruebas y Gate Final

1. **Verificación UI (`INV-12`, `FE-06..10`):**
   - Revisar cada vista nueva/modificada en **Obsidian Dark (`html.sitto-dark`)** y **Crisp Light** en `375px` y `1280px`.
   - Cero eyebrows sobre `H1/H2/H3`, cero emojis como iconos, cero gradientes en texto, cero `border-l-4` en tarjetas redondeadas, `tabular-nums` en todas las cifras/fechas/contadores.
2. **Pruebas UI / Integración (`src/modules/workspaces/__tests__/`):**
   - Verificar que `WorkspacesAgileOverview`, `WorkspacesProjectsBoard` y `CommandPaletteSitto` no consumen datos de `SITTO_MANAGED_SPACES` ni `WorkspacesService` en memoria cuando corren en modo PG.
3. **Compuerta Obligatoria:**
   ```bash
   npm run db:bootstrap:test
   npx tsc --noEmit
   npm run lint
   CI=1 npm test
   NODE_ENV=production npm run build
   ```
   - Confirmar en `NODE_ENV=production npm run build` que `/workspaces` mantiene chunks contenidos gracias a `next/dynamic` (`FE-01`).
