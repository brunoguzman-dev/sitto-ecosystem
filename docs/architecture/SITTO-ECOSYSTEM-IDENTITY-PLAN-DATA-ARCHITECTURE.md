# Arquitectura de Identidad Sitto ID, Planes y Conexión Intra/Inter-Soluciones

## 1. Modelo Unificado de Identidad Sitto ID (inspirado en Plane)

Toda persona interactúa con el ecosistema Sitto mediante **una sola cuenta global Sitto ID** almacenada en `sitto_iam_db` (`iam_accounts`, `iam_account_profiles`, `iam_sessions`), con autenticación exclusiva por credenciales (`@handle` o correo + contraseña `scrypt`), verificación 2FA TOTP (`AES-256-GCM`) y recuperación por token temporal (`INV-02`).

```mermaid
flowchart TD
  User["Usuario (@handle / correo)"] --> Acceso["/acceso (Login o Registro 4 pasos)"]
  Acceso -->|Registro Sitto ID| IAM["sitto_iam_db (iam_accounts + iam_account_subscriptions)"]
  IAM -->|Por defecto sin plan pago| Free["Plan FREE: workspacesAccess = true, erpAccess = false"]
  IAM -->|Plan pago personal o Org activa paga| Paid["Plan CORE/PRO/ENTERPRISE (ACTIVE/TRIAL): workspacesAccess = true, erpAccess = true"]
  Free --> WS["Sitto Workspaces (/workspaces)"]
  Paid --> WS
  Paid --> ERP["Sitto ERP (/erp y /erp/gate)"]
  Free -->|Bloqueado en compuerta| Gate["/erp/gate -> Upgrade en /id?seccion=SUBSCRIPTIONS"]
```

## 2. Regla de Acceso por Plan (`FREE` vs Plan Pago)

La función pura [`resolveProductEntitlements`](file:///Users/brguzz/Desktop/sitto-ecosystems/src/iam/sitto-id-domain.ts) y el servicio [`getMyProductEntitlements`](file:///Users/brguzz/Desktop/sitto-ecosystems/src/iam/sitto-id-center-pg.service.ts) evalúan en tiempo real:

1. **Cuentas sin plan pago (`FREE` personal sin organizaciones en plan pago `ACTIVE`/`TRIAL`)**:
   - `workspacesAccess = true` (acceso a espacio personal, proyectos, tareas, tipos/flujos e invitaciones de proyecto).
   - `erpAccess = false` (bloqueado en `/erp`, `/erp/gate` y `SittoIdOverviewPanel`).
2. **Cuentas con plan pago (`CORE`, `PRO`, `ENTERPRISE` en estado `ACTIVE` o `TRIAL`, ya sea a nivel personal en `iam_account_subscriptions` o mediante membresía `ACTIVE` en una organización en `iam_organization_subscriptions`)**:
   - `workspacesAccess = true`
   - `erpAccess = true`
3. **Administración de planes**: desde `/id` (consola `PLATFORM_ADMIN` -> acción `SET_PLAN` en `/api/v1/iam/id/admin/accounts`) sin pasarelas externas dentro de Workspaces.

## 3. Arquitectura de Datos Intra-Solución

### 3.1 Sitto Workspaces (`sitto_workspaces_db`)

Sigue la jerarquía de trabajo y permisos inspirada en Plane:

```mermaid
erDiagram
  IAM_ACCOUNT ||--o{ WS_WORKSPACES : posee
  WS_WORKSPACES ||--o{ WS_INITIATIVES : agrupa
  WS_INITIATIVES }o--o{ WS_PROJECTS : vincula
  WS_PROJECTS ||--o{ WS_PROJECT_MEMBERS : membresia_directa
  WS_PROJECTS ||--o{ WS_PROJECT_TEAMS : acceso_por_equipo
  WS_PROJECTS ||--o{ WS_PROJECT_INVITES : invitaciones_PRJ
  WS_PROJECTS ||--o{ WS_WORK_ITEM_TYPES : tipos_y_propiedades
  WS_PROJECTS ||--o{ WS_WORKFLOWS : maquinas_de_estado
  WS_PROJECTS ||--o{ WS_PROJECT_TASKS : work_items
  WS_TEAMS ||--o{ WS_TEAM_MEMBERS : integrantes
  WS_TEAMS ||--o{ WS_PROJECT_TEAMS : participa
```

- **Resolución de rol efectivo por proyecto**: `resolveEffectiveProjectRole()` combina el rol directo en `ws_project_members`, los roles por equipo en `ws_project_teams` y la visibilidad `ORGANIZATION` para entregar un único rol efectivo (`ADMIN | LEAD | EDITOR | MEMBER | COLLABORATOR | VIEWER`).
- **Invitaciones de proyecto (`ws_project_invites`)**: permiten emitir tokens `PRJ-...` dirigidos a un `@handle`/correo o enlaces abiertos, con rol preasignado, expiración de hasta 30 días, revocación desde Ajustes del Proyecto y aceptación/canje desde `/id` (`/api/v1/workspaces/project-invites` + `/api/v1/workspaces/access-map`).

### 3.2 Sitto ERP (`sitto_erp_db`)

- Opera bajo aislamiento multi-empresa (`company_id` + RLS PostgreSQL) para los 16 módulos empresariales (Finanzas, Ventas, Compras, Inventario, RR.HH., Manufactura, POS, Proyectos ERP, etc.).
- El ingreso exige: sesión Sitto ID válida + entitlement `erpAccess === true` + contexto de empresa activa en `/erp/gate` (`COMPANY_CODE` o `INVITE_TOKEN`) y verificación de capacidades por rol corporativo (`ADMIN_CORP` / `LIDER_EQUIPO`).

## 4. Fronteras Estrictas entre Soluciones (INV-01 & INV-05)

- **Cero Foreign Keys cross-database**: `sitto_iam_db`, `sitto_workspaces_db` y `sitto_erp_db` son bases separadas. Las referencias entre identidad (`sitto_account_id`), organizaciones (`org_id`) y proyectos/empresas se guardan como UUIDs sin FK inter-BD y se hidratan explícitamente en la capa de servicios.
- **Cero mezcla de UI ni navegación cruzada indebida**:
  - `StudioAppShell` con `product="ERP"` nunca expone rutas de Workspaces; `SelectorContextoDinamico` solo se renderiza dentro de `product="ERP"`.
  - `StudioAppShell` con `product="WORKSPACES"` nunca expone rutas ni menciones a `ERP` (verificado por `workspaces-sprint2-ui-isolation.test.ts`).
  - Todas las vistas de Workspaces utilizan `workspacesFetch` y las vistas de Sitto ID utilizan `sittoIdFetch`.

## 5. Mapeo de Entidades de Referencia (Plane + Odoo -> Sitto)

Para mantener simplicidad operativa sin perder potencia corporativa, Sitto adopta lo mejor de la jerarquía ágil de **Plane** y el gobierno multi-compañía de **Odoo**:

| Concepto | Referencia Plane | Referencia Odoo | Implementación en Sitto |
| --- | --- | --- | --- |
| Identidad global | `User` + `Profile` | `res.users` + `res.partner` | `iam_accounts` + `iam_account_profiles` (SSO único `/id`, preferencias y contexto `workspaceScope`) |
| Contenedor organizacional | `Workspace` + `WorkspaceMember` | `res.company` + `company_ids` | `iam_organizations` + `iam_organization_members` (aislamiento de datos y selector `ALL \| PERSONAL \| orgId`) |
| Equipos y asientos | `Teamspace` | `res.groups` + licencias | `ws_teams` + `ws_team_members` + `ws_seat_plans` vinculados opcionalmente a `team_id` |
| Proyectos | `Project` + `ProjectMember` + `StateGroup` | `project.project` | `ws_projects` + `ws_project_members` + `ws_project_invites` + `ws_kanban_columns` + `ws_work_item_types` |
