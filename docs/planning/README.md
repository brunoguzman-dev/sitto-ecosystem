# Planificación Ejecutable del Ecosistema Sitto (Workspaces + ERP)

> **Alcance estricto:** Cada documento aplica patrones arquitectónicos, de esquema y UX de clase mundial sobre **únicamente los módulos existentes** en Sitto, manteniendo separación total entre productos (`INV-01`) y cumpliendo los 15 invariantes (`INV-01..15`).
> - **Sitto Workspaces (`/workspaces`):** Referencia **`https://plane.so/`** (`makeplane/plane`) → solo **Panel Ágil, Proyectos, Tareas, Kanban, Equipos/Carga/Modalidad/Asientos+Suscripciones e ID/Perfil** (sin Espacios, Wallet ni Pasarelas hasta Post-MVP).
> - **Sitto ERP (`/erp`):** Referencia **`https://github.com/odoo/odoo`** → **Gate ERP + Módulos `01..16` + Módulo `17` Punto de Venta / Caja (`/erp/pos`)** con `FISCAL_MODE=OFFLINE_VALIDATED` (`INV-03`).

---

## 1. Mapa de Documentos

### A. Sitto Workspaces (`plane.so` → *Precision Studio v4.0*)

| Orden | Archivo | Propósito |
| :-: | :--- | :--- |
| **0** | [00-REFERENCIA-ARQUITECTONICA-PLANE-VS-SITTO-WORKSPACES.md](./00-REFERENCIA-ARQUITECTONICA-PLANE-VS-SITTO-WORKSPACES.md) | Inventario estricto de módulos, diagnóstico real y mapeo `plane.so` → Sitto Workspaces |
| **W1** | [WS-SPRINT-01-BASE-SCHEMA-SEGURIDAD-Y-MOTOR-PLANE.md](./sprints/WS-SPRINT-01-BASE-SCHEMA-SEGURIDAD-Y-MOTOR-PLANE.md) | Limpieza P0, Flags OFF, Suscripciones Chat+BD, `ASIENTOS_HR` PG, `5 State Groups`, `pg_advisory_xact_lock`, `sort_order O(1)`, relaciones, bitácora, vistas y Vitest |
| **W2** | [WS-SPRINT-02-UI-PLANE-PRECISION-STUDIO-Y-UNIFICACION.md](./sprints/WS-SPRINT-02-UI-PLANE-PRECISION-STUDIO-Y-UNIFICACION.md) | Rediseño UI estilo Plane sobre *Precision Studio v4.0*, Panel Ágil PG, Board/List/Table+Bulk/Cronograma modulares, `Display`, Drawer `Peek/Modal/Full`, `Cmd+K` y `workspacesFetch` al 100% |
| **W3** | [WS-SPRINT-03-POSTMVP-ESPACIOS-TERCERIZADOS-PAGOS.md](./sprints/WS-SPRINT-03-POSTMVP-ESPACIOS-TERCERIZADOS-PAGOS.md) | **Post-MVP (Flags OFF):** Espacios Aliados, Servicios Tercerizados B2B y Pasarelas de Pago |

### B. Sitto ERP (`odoo/odoo` → *Precision Studio v4.0* + Paraguay 2026)

| Orden | Archivo | Propósito |
| :-: | :--- | :--- |
| **1** | [01-REFERENCIA-ARQUITECTONICA-ODOO-VS-SITTO-ERP.md](./01-REFERENCIA-ARQUITECTONICA-ODOO-VS-SITTO-ERP.md) | Diagnóstico real del repo ERP y mapeo estratégico `odoo/odoo` → `Mod 01..17` + Gate ERP |
| **E1** | [ERP-SPRINT-01-SEGURIDAD-GATE-CLIENT-Y-RETIRO-DEMO-O2C.md](./sprints/ERP-SPRINT-01-SEGURIDAD-GATE-CLIENT-Y-RETIRO-DEMO-O2C.md) | Cierre spoofing HTTP (`mod01/02/reporting/14`), Gate ERP+MFA en PG, `PG_POOL_MAX=5`, `sittoErpFetch`, `next/dynamic` en `ErpModuleScreenShell` y retiro total de `demo-o2c` |
| **E2** | [ERP-SPRINT-02-CORE-ODOO-UX-Y-MODULOS-01-A-16.md](./sprints/ERP-SPRINT-02-CORE-ODOO-UX-Y-MODULOS-01-A-16.md) | Statusbar + Smart Buttons, `/dtw` (`base_import`), Fechas de Bloqueo + Conciliación CxC/CxP, Parser OFX/MT940 + Conciliación Bancaria 2-Panes, 3-Way Match Compras, Doble Entrada WMS y completitud `Mod 10..16` |
| **E3** | [ERP-SPRINT-03-POS-STANDALONE-Y-RENDIMIENTO-FINAL.md](./sprints/ERP-SPRINT-03-POS-STANDALONE-Y-RENDIMIENTO-FINAL.md) | Módulo 17 Punto de Venta (`/erp/pos`: `sls_pos_movements`, Corte X/Z ciego, Step-Up, ticket 80mm/KuDE offline, cola `IndexedDB`), `LIMIT <= 100`, índices compuestos, `Cmd+K` PG y gate final |
| **E4** | [ERP-SPRINT-04-POSTMVP-ESCALA-CONSOLIDACION-Y-WORKERS.md](./sprints/ERP-SPRINT-04-POSTMVP-ESCALA-CONSOLIDACION-Y-WORKERS.md) | **Post-MVP / Etapa 2:** Consolidación 3-DB ERP (`ADR-002`), `sys_schema_migrations`, Workers `SKIP LOCKED`, Réplica BI + Redis |

---

## 2. Reglas Obligatorias de Ejecución (`INV-01..15` & `TOK-01..08`)

1. **Orden Bottom-Up:** `prisma/*.sql` (`npm run db:bootstrap:test`) → Dominio (`ErpDecimal` / RBAC) → Servicio PG (`with*Tx` + `FORCE RLS`) → HTTP Adapter → UI (`workspacesFetch` / `sittoErpFetch`, `next/dynamic`, *Precision Studio v4.0*) → Vitest real en `*_test`.
2. **Economía de tokens (`TOK-02..04`):** Prohibido leer completos servicios mega-archivo (`mod05`, `mod06`, `mod07`, `mod09`, `mod11..15`, `reporting`, `iam-postgres`) o `WorkspacesProjectsBoard.tsx`; usar `rg -n` y `read_file` acotado `<= 160` líneas.
3. **Prohibiciones:** no tocar `docs/external/DocumentacionSifen/` (`INV-03`), no mezclar `/erp` y `/workspaces` (`INV-01`), no usar `prisma migrate`, no DDL en runtime (`DB-04`), no `.skip` en tests (`QA-06`).
4. **Compuerta tras cada sprint:**
   ```bash
   npm run db:bootstrap:test
   npx tsc --noEmit
   npm run lint
   CI=1 npm test
   NODE_ENV=production npm run build
   ```

---

## 3. Prompts Directos para Arrancar Ejecución

### Para Sitto Workspaces (Sprint W1)
```text
Ejecuta el Sprint W1 definido en:
docs/planning/sprints/WS-SPRINT-01-BASE-SCHEMA-SEGURIDAD-Y-MOTOR-PLANE.md

Contexto previo obligatorio:
1. `.agents/rules/sitto-architecture-gate.md`
2. `.agents/rules/sitto-ui-ux-mandamientos.md`
3. `docs/planning/00-REFERENCIA-ARQUITECTONICA-PLANE-VS-SITTO-WORKSPACES.md`

Reglas clave: solo los módulos existentes de Workspaces (Panel Ágil, Proyectos, Tareas, Kanban, Equipos/Carga/Modalidad/Asientos+Suscripciones e ID/Perfil), lectura acotada `<= 160` líneas (`TOK-03`), cumplimiento `INV-01..15` y gate completo al cierre.
```

### Para Sitto ERP (Sprint E1)
```text
Ejecuta el Sprint E1 definido en:
docs/planning/sprints/ERP-SPRINT-01-SEGURIDAD-GATE-CLIENT-Y-RETIRO-DEMO-O2C.md

Contexto previo obligatorio:
1. `.agents/rules/sitto-architecture-gate.md`
2. `.agents/rules/sitto-ui-ux-mandamientos.md`
3. `docs/planning/01-REFERENCIA-ARQUITECTONICA-ODOO-VS-SITTO-ERP.md`

Reglas clave: solo los módulos existentes de Sitto ERP (`Mod 01..17` + Gate ERP), PROHIBIDO tocar `docs/external/DocumentacionSifen/` (`INV-03`) o leer mega-archivos completos (`TOK-04`), lectura acotada `<= 160` líneas y gate completo al cierre.
```
