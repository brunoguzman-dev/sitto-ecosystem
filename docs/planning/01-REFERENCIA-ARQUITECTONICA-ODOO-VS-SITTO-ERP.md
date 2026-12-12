# 01 — Referencia Arquitectónica: `odoo/odoo` → **Sitto ERP** (`/erp`, `Mod 01..17` + `Gate ERP`)

> **Fuente estudiada:** `https://github.com/odoo/odoo` (`addons/account`, `stock`, `sale`, `purchase`, `crm`, `point_of_sale`, `mrp`, `hr`, `project`, `base_import`, ORM `ir.rule` / `res.company` / `mail.thread` y Web Client OWL).
> **Mandato de Producto y Arquitectura:**
> 1. **Involucra estrictamente los 17 módulos existentes de Sitto ERP + Gate ERP** (`src/erp/navigation/erp-sidebar-tree.ts` + PDV `/erp/pos`). Cero módulos extra inventados (ni Website, eCommerce, Forum, Discuss o Fleet) y **cero mezcla** con Sitto Workspaces/Wallet (`INV-01`).
> 2. **Esquema y arquitectura backend equivalentes a Odoo** adaptados al stack Sitto (Next.js 14 App Router, TypeScript estricto, PostgreSQL 17 raw SQL `prisma/*.sql` con `FORCE ROW LEVEL SECURITY`, `ErpDecimal` `BigInt` sin punto flotante y localización Paraguay 2026 `FISCAL_MODE=OFFLINE_VALIDATED`).
> 3. **Visual adaptado a *Precision Studio v4.0*** ([DESIGN.md](../../DESIGN.md)): adoptamos los patrones de productividad de Odoo (*Statusbar*, *Smart Buttons*, *Form/List/Kanban/Pivot*, *Conciliación 2-Panes*, *Importador con Dry-Run* y *POS táctil offline*) con estética Obsidian Dark (`#090A0C`) / Crisp Light (`#FFFFFF`).

---

## 1. Diagnóstico Real del Estado Actual de Sitto ERP (Línea Base 10/12/2026)

| Área | Lo Verificado Hoy en el Código | Brecha Crítica a Resolver |
| :--- | :--- | :--- |
| **Seguridad HTTP & Tenant (`RISK-01`, `02`, `05`)** | `mod01-http.ts` (`L138-153`) y `mod02-http.ts` (`L216-236`) aceptan `x-company-id`/`?companyId=` sobrescribiendo el token Gate; `reporting-http.ts` (`L26-73`) usa `fallbackSuperuser=true` y `x-sitto-rpt-*`; `mod14-http.ts` (`L26-34`) confía en `x-hr-simulate-perms` en producción; `SittoErpGateView` / `ErpAuthGateService` corren en memoria/`localStorage`. | Derivar `companyId`/`userId` **solo** de sesión/Gate verificado en PG (`sitto_erp_db` / `sitto_iam_db`), `fallbackSuperuser=false` consultando `sec_user_permissions`, confinar bypasses a `VITEST === 'true' && NODE_ENV !== 'production'`. |
| **Bundle & Cliente HTTP (`RISK-12`, `15`, `16`)** | `ErpModuleScreenShell.tsx` (`L29-44`) importa estáticamente los **16 módulos**; `mod01-client.ts` usa `sessionStorage`, `mod02/03/05/06/08/09/13` usan `localStorage`, y `mod04/07/10/11/12/14/15/16` omiten contexto; `pg-core-gate00.ts` (`L34`) usa `PG_POOL_MAX_GATE00=60`. | `next/dynamic` por módulo, cliente único `sittoErpFetch`, `PG_POOL_MAX=5..10`, límites `LIMIT <= 100` e índices compuestos. |
| **Contaminación `demo-o2c` (`FE-05`)** | `ErpSalesModule05Screens.tsx` (`L8-13`) sigue montando 5 pantallas `o2c/*` (`/api/v1/finance/demo-o2c`); `sales/invoices/route.ts` (`L18-84`) tiene fast-path en memoria; `Mod 07/08/09` duplican componentes `o2c`; `Mod 12` (`L226`) envía `demoHist`; `Mod 16` (`L941`) lista `demo_o2c_flows`. | Conectar 100% Ventas a `/api/v1/sales/*` (`Mod05SalesPgService`), limpiar duplicados en `Mod 07/08/09`, eliminar `demoHist`/`demo_*`/rutas `demo-*` y borrar `src/components/erp/o2c/*`. |
| **Brechas Funcionales vs. Odoo** | `/dtw` muestra tarjeta estática (`Mod01S17RoadmapView`); `Mod 02` sin fechas de bloqueo ni conciliación parcial UI; `Mod 06` sin tablero 3-Way Match explícito; `Mod 08` sin parser OFX/MT940 ni conciliación 2-panes; `Mod 10/11/13/14/15` con formularios incompletos; `Mod 17` POS embebido sin sangrías/Corte X/Z ciego/offline. | Aplicar exactamente los patrones probados de `odoo/odoo` en cada uno de los **17 módulos** existentes, sin romper `INV-01..15`. |

---

## 2. Mapa Estratégico: Patrones de `odoo/odoo` → Módulos Sitto ERP (`Mod 01..17`)

| Módulo Sitto ERP | Modelo / Patrón de `odoo/odoo` | Implementación Estratégica en Sitto ERP (PG17 + `ErpDecimal` + PY 2026) |
| :--- | :--- | :--- |
| **Gate ERP + `01. Gestión`** | `res.company` + `ir.rule` + `_check_company_auto` + `ir.sequence` + `base_import` | • Gate persistido en `sitto_erp_db` (`adm_erp_sessions`, `adm_company_auth_policies`) + `FORCE RLS` bajo `erp_app_user`.<br>• **`/erp/admin/dtw`** (estilo `base_import`): asistente real CSV/XLSX con mapeo de columnas, validación previa (`validateParaguayRuc`, `ErpDecimal`) y commit ACID para Plan de Cuentas, Socios, Artículos y Saldos Iniciales. |
| **`02. Finanzas`** | `account.move` + `account.partial.reconcile` + `account.lock.dates` + `account.tax` | • Conectar `FormModeToolbar` + **Fechas de Bloqueo Contable** (`fin_lock_dates`: impedir asientos anteriores a cierre fiscal/IVA Form. 120).<br>• Conciliación parcial/total CxC/CxP con saldo vivo en `ErpDecimal` y preview contable (`JournalPreviewModal`). |
| **`03. CRM` & `04. Oportunidades`** | `crm.lead` (pipeline etapas + probabilidad ponderada + `Won -> sale.order`) | • Unificar cliente `sittoErpFetch`, pipeline Kanban/Lista en PG y conversión directa de Oportunidad Ganada a Cotización real en `/api/v1/sales/quotations`. |
| **`05. Ventas – Clientes`** | `sale.order` -> `stock.picking` -> `account.move` (O2C trazable + Smart Buttons) | • Retirar `o2c/*`; vistas reales `/quotations`, `/orders`, `/deliveries`, `/invoices`, `/reports` con Smart Buttons entre documentos relacionados, lock `FOR UPDATE` en Timbrado y DE/KuDE `OFFLINE_VALIDATED`. |
| **`06. Compras – Proveedores`** | `purchase.order` + **3-Way Matching** (`PO` vs `Receipt` vs `Vendor Bill`) + `stock.landed.cost` | • Indicador explícito de 3-Way Match (`LISTA_PAGO | EXCEPCION`), costos en destino prorrateados a valoración de inventario, carga de comprobantes PDF/XML y Autofacturas RG 90 PY. |
| **`07. Socios de Negocio`** | `res.partner` unificado (empresa/sucursales, RUC, límite de crédito, CxC/CxP) | • Retirar duplicado `o2c` en `/master`; ficha 360° con antigüedad de saldos (*Aged Receivable/Payable*) y validación RUC Módulo 11. |
| **`08. Gestión de Bancos`** | `account.bank.statement.line` + **Widget Conciliación 2-Panes** | • Retirar duplicado `o2c` en `/incoming-payments`; parser real **OFX / MT940 / CSV** y conciliador 2-panes (`Extracto` ↔ `Partidas Abiertas` + asiento resultante). |
| **`09. Inventario`** | **Doble Entrada (`stock.location -> stock.location`)** + `stock.quant` + `stock.valuation.layer` | • Retirar duplicado `o2c` en `/items`; trazabilidad por ubicación origen→destino (`Proveedor/Almacén/Producción/Cliente/Merma`), lotes/series, capas FIFO/AVCO y Remisiones PY (`NRE` offline). |
| **`10. Recursos`, `11. Producción`, `12. MRP`** | `mrp.workcenter` + `mrp.bom` + `mrp.production` + `stock.warehouse.orderpoint` | • `Mod 10`: edición de recursos y costos. `Mod 11`: selectores maestros de ítems/BOM sin captura manual ciega. `Mod 12`: reglas min/max (`orderpoint`) + lectura de demanda histórica real en PG (sin `demoHist`). |
| **`13. Servicios`, `14. RR.HH.`, `15. Proyectos`** | `helpdesk/fsm` SLA + `hr.payslip` PY + `account.analytic` | • `Mod 13`: calendario de técnicos y facturación `bill-invoice`. `Mod 14`: legajo completo (educación/evaluaciones), nómina IPS/MTESS/SML 2026 sin `x-hr-simulate-perms`. `Mod 15`: Gantt interactivo, análisis analítico costo-ingreso y UI `/capitalize-to-fixed-asset`. |
| **`16. Informes, BI & IA`** | `ir.ui.view` (`pivot` + `graph`) + `ir.cron` + Read-Only Sandbox | • Retirar `demo_*`; 7 compuertas AST + `erp_readonly_role` (`15s` timeout); motor Pivot dinámico por períodos/dimensiones y cola `rpt_schedules`. |
| **`17. Punto de Venta / Caja`** (`/erp/pos`) | `point_of_sale` (`pos.config`, `pos.session` cash control, `pos.order`, offline queue) | • Módulo raíz dedicado `/erp/pos`: apertura con fondo, movimientos (`CASH_IN`/`CASH_DROP` con Step-Up supervisor), Corte X, Corte Z ciego con asiento automático, lector barras, teclado (`F2`/`F4`), cola `IndexedDB` resiliente a cortes de red, Timbrado `FOR UPDATE` y ticket 80mm / KuDE offline. |

---

## 3. Reglas de Seguridad, Precisión y UX (Inamovibles)

1. **Multi-Tenancy (`INV-04`, `INV-05`):** Toda transacción ERP corre dentro de `withMod02CompanyTx` / `withPgCompanyTx` con `SET LOCAL ROLE erp_app_user` (`NOBYPASSRLS`) y `FORCE ROW LEVEL SECURITY` usando el `company_id` verificado del token Gate (nunca headers/queries del cliente).
2. **Aritmética Cero Float (`INV-06`):** Todo importe (`PYG: 0`, `USD: 2`), IVA (`10%`/`5%`/`EXENTO`), tipo de cambio, costo unitario, arqueo POS y salario IPS/MTESS se calcula con `ErpDecimal` (`SUM(debit) === SUM(credit)`).
3. **Límites Legales y de Alcance (`INV-01`, `INV-03`, `INV-10`):**
   - `docs/external/DocumentacionSifen/` permanece intacto; `FISCAL_MODE=OFFLINE_VALIDATED`.
   - Cero menciones a Workspaces/Wallet dentro de `/erp` (ajustar también el copy en `ErpShellLayout.tsx` `L230` para evitar referencias a "espacios").
4. **Patrón Visual ERP en *Precision Studio v4.0* (`INV-12`):**
   - **Statusbar + Smart Buttons** en cabecera de documentos, `FormModeToolbar` funcional, `tabular-nums` en todas las cifras/cantidades/fechas, fuente mono en códigos/RUC/CDC/Timbrado, `lucide-react`, paridad Obsidian Dark y Crisp Light en `375px` y `1280px`.
