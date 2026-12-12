# ERP-SPRINT-02 — Patrones Odoo sobre Módulos `Mod 01..16` y UX *Precision Studio v4.0*

> **Objetivo:** Elevar los **16 módulos raíz de Sitto ERP** al nivel arquitectónico y de usabilidad de **`odoo/odoo`** sobre nuestro sistema visual **Precision Studio v4.0**, cerrando las brechas funcionales y de interfaz pendientes en `Mod 01..16`.

---

## Historias Ejecutables (`ERP-2.1` a `ERP-2.6`)

| ID | Módulos | Patrón Odoo Aplicado |
| :-: | :--- | :--- |
| `ERP-2.1` | Core UI (`src/components/erp/core/`) | **Statusbar + Smart Buttons** (`GoldenArrowLink` vivo) + `FormModeToolbar` conectado + Auditoría documental |
| `ERP-2.2` | `Mod 01` (`/admin/dtw`) | **Importador Masivo (`base_import`)** CSV/XLSX con mapeo, dry-run PY (`RUC Mod 11` / `ErpDecimal`) y commit ACID |
| `ERP-2.3` | `Mod 02` + `Mod 07` + `Mod 08` | **Fechas de Bloqueo Contable (`account.lock.dates`)**, Conciliación Parcial CxC/CxP, Parser **OFX/MT940/CSV** y **Conciliación Bancaria 2-Panes** |
| `ERP-2.4` | `Mod 03..06` + `Mod 09` | Puente Won→Cotización real, **3-Way Matching (`OC-Recepción-Factura`)**, upload PDF/XML, Costos en Destino y Doble Entrada WMS + Remisiones `NRE` |
| `ERP-2.5` | `Mod 10..15` | Completitud UI de Recursos, Producción (selectores maestros), MRP (demanda real PG + `orderpoint`), Servicios (`bill-invoice` + agenda), RR.HH. (legajo) y Proyectos (Gantt interactivo + capitalización) |
| `ERP-2.6` | `Mod 16` BI & IA | Pivot multidimensional limpio sin `demo_*`, 7 compuertas AST bajo `erp_readonly_role` (`15s` timeout) |

---

## `ERP-2.1` — Core UX Estilo Odoo Adaptado a *Precision Studio v4.0*

1. En `src/components/erp/core/`:
   - Crear `ErpDocumentStatusbar.tsx`: barra de etapas limpia en cabecera de documentos (`Borrador → Confirmado → Entregado/Recibido → Contabilizado/Pagado → Anulado`) usando `--studio-*` + `#6E8B14` (sin `border-l-4` ni gradientes).
   - Evolucionar `GoldenArrowLink.tsx` para soportar **Smart Buttons** con contador `tabular-nums` en cabecera (ej. en Pedido: `Entregas (N)`, `Facturas (N)`, `Asientos (N)`).
   - Conectar `FormModeToolbar` (`CREATE | FIND | VIEW_EDIT`) de forma uniforme en `ErpFinanceModule02Screens.tsx` (`Mod 02`) y pantallas maestras/documentales clave.
   - Integrar `JournalPreviewModal` y pestaña/panel de auditoría histórica (`sys_audit_log` del registro) en documentos contabilizados.

---

## `ERP-2.2` — Importador Real `/erp/admin/dtw` (Patrón `base_import` de Odoo)

1. Reemplazar `Mod01S17RoadmapView` (`src/components/erp/mod01/Mod01OpsViews.tsx` `L876`) por `Mod01DtwImporterView.tsx` + endpoints `/api/v1/admin/dtw/{preview,commit}`.
2. Flujo de 3 pasos en UI:
   - **1. Subir archivo** (CSV/TSV/XLSX) y elegir entidad destino (`Plan de Cuentas`, `Socios de Negocio`, `Artículos`, `Saldos Iniciales`).
   - **2. Mapeo y Dry-Run:** previsualiza primeras filas, valida RUC Módulo 11 (`validateParaguayRuc`), montos con `ErpDecimal` (`INV-06`) y duplicados por código antes de escribir.
   - **3. Commit ACID:** inserta dentro de `withMod02CompanyTx` con `Idempotency-Key` y devuelve reporte exacto de creados/actualizados/errores por número de fila.

---

## `ERP-2.3` — Contabilidad (`Mod 02`), Socios (`Mod 07`) y Conciliación Bancaria (`Mod 08`)

1. **Fechas de Bloqueo (`Mod 02` - patrón `account.lock.dates`):**
   - Agregar tabla/columnas `fin_lock_dates` (`general_lock_date`, `tax_lock_date`, `fiscal_lock_date`) en `prisma/erp_mod02_finance.sql` con `FORCE ROW LEVEL SECURITY`.
   - Validar en `createJournalEntry` / `reverseJournalEntry` / `postInvoice` que `posting_date > lock_date` (si no, `422 PERIOD_LOCKED`).
2. **Conciliación Parcial/Total CxC y CxP (`Mod 02` + `Mod 07`):**
   - Exponer partidas abiertas por `bp_master` en Ficha 360° de Socios (`Mod 07`), con antigüedad de saldos (*Por vencer, 1–30, 31–60, 61–90, +90 días*) en `tabular-nums`.
3. **Parser Bancario y Widget 2-Panes (`Mod 08`):**
   - Implementar parser en servidor para extractos **CSV, OFX y MT940** en `/api/v1/banking/statements/import`.
   - Construir vista de **Conciliación Bancaria 2-Panes estilo Odoo**: izquierda (líneas pendientes del extracto), derecha (cobros/pagos/facturas abiertas sugeridas por monto/fecha/RUC con tolerancia) y vista previa del asiento cuadrado antes de confirmar.

---

## `ERP-2.4` — CRM (`Mod 03/04`), Ventas (`Mod 05`), Compras (`Mod 06`) e Inventario (`Mod 09`)

1. **CRM & Oportunidades (`Mod 03/04`):** conectar botón *"Generar Cotización"* en oportunidad ganada directamente a `POST /api/v1/sales/quotations` (`Mod 05`) cargando socio, moneda y líneas.
2. **Compras P2P (`Mod 06`) — 3-Way Matching y Costos en Destino:**
   - Mostrar columna/estado explícito de **3-Way Match** (`OC vs Recepción Física vs Factura Proveedor` → `LISTA_PAGO` | `DIFERENCIA_CANTIDAD` | `DIFERENCIA_PRECIO`).
   - Habilitar subida validada (MIME + magic-bytes, `SEC-12`) de factura PDF/XML en compras y verificación end-to-end de **Costos en Destino (`Landed Costs`)** prorrateados al inventario y Autofacturas RG 90.
3. **Inventario WMS (`Mod 09`) — Doble Entrada y Remisiones PY:**
   - Reforzar vista de movimientos origen → destino (`Proveedor` / `Almacén` / `Producción` / `Cliente` / `Merma`), trazabilidad por lote/serie y generación de Remisión PY (`NRE`) vía `SifenPgService` en modo `OFFLINE_VALIDATED` (`INV-03`).

---

## `ERP-2.5` — Completitud UI en `Mod 10`, `Mod 11`, `Mod 12`, `Mod 13`, `Mod 14` y `Mod 15`

- **`Mod 10` Recursos (`/resources`):** agregar drawer de edición de recurso/centro de trabajo y formulario UI para crear/editar `rsc_cost_component_defs`.
- **`Mod 11` Producción (`/production`):** reemplazar campos de código manual en BOM y Órdenes de Producción por selectores buscables contra `inv_items` (`Mod 09`) y `rsc_resources` (`Mod 10`).
- **`Mod 12` MRP (`/mrp`):** calcular recomendaciones desde demanda real de pedidos/salidas en PG + reglas mínimo/máximo por almacén (`orderpoint`) sin ningún dato hardcoded.
- **`Mod 13` Servicios (`/service`):** completar flujo UI de `bill-invoice` hacia Ventas/Facturación y calendario visual de asignación por técnico + alertas SLA.
- **`Mod 14` RR.HH. (`/hr`):** completar pestañas de educación y evaluaciones en el legajo del colaborador manteniendo 100% parámetros PY 2026 (`src/lib/paraguay-catalog-2026.ts`: SML `3.044.000 Gs.`, IPS `9%`/`16.5%`, Aguinaldo, `pain.001`).
- **`Mod 15` Proyectos (`/projects`):** convertir Gantt de solo lectura en cronograma interactivo (edición de fechas/dependencias), añadir UI para `/capitalize-to-fixed-asset` (`Mod 02`) y consolidar costos reales (`Compras + Inventario + Timesheets`) vs. facturación.

---

## `ERP-2.6` — Informes y BI (`Mod 16`) Limpio y Seguro

- Verificar que todas las vistas Pivot y Tableros Ejecutivos (incl. Libro RG 90 y Form. 120) operen exclusivamente sobre tablas PG reales dentro de `SET TRANSACTION READ ONLY` + `SET LOCAL ROLE erp_readonly_role` + `statement_timeout = 15000` (`SEC-09`).
- Pruebas Vitest de inyección AST en Query Manager / AI Copilot (`RISK-19`) y ejecución completa del gate (`tsc`, `lint`, `CI=1 npm test`, `build`).
