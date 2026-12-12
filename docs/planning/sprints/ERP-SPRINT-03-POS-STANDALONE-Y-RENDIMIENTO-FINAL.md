# ERP-SPRINT-03 — Módulo 17 Punto de Venta (`/erp/pos`) Estilo Odoo + Hardening Final

> **Objetivo:** Promover **Punto de Venta / Caja (PDV, `SRS ERP 17`)** a módulo raíz dedicado `/erp/pos` con arquitectura inspirada en **`point_of_sale` de Odoo** (sesiones de caja, movimientos/sangrías, Corte X, Corte Z ciego, Step-Up de supervisor y cola offline resiliente), completar la auditoría SQL (`LIMIT <= 100` + índices compuestos), conectar `Cmd+K` ERP a PG y certificar el lanzamiento MVP de Sitto ERP.

---

## Historias Ejecutables (`ERP-3.1` a `ERP-3.4`)

| ID | Alcance | Archivos Objetivo |
| :-: | :--- | :--- |
| `ERP-3.1` | Esquema SQL PDV (`sls_pos_movements`, `sls_pos_z_closures`) + Servicio Transaccional Atómico | `prisma/erp_mod05_sales.sql`, `src/modules/sales/mod05-postgres.service.ts` (o `mod17-pos-postgres.service.ts`) |
| `ERP-3.2` | Rutas API `/api/v1/pos/*` (Sesión, Movimientos, Step-Up Supervisor, Corte X/Z, Checkout Atómico) | `src/app/api/v1/pos/**`, `mod05-http.ts` |
| `ERP-3.3` | Módulo Raíz `/erp/pos` (`POS Counter` 65/35, Lector Barras, Atajos `F2`/`F4`, Ticket 80mm / KuDE Offline, Cola `IndexedDB`) | `erp-sidebar-tree.ts`, `ErpModuleScreenShell.tsx`, `src/components/erp/pos/*` |
| `ERP-3.4` | Auditoría Paginación/Índices (`RISK-13`), `ErpEnterpriseSearchModal` PG, QA Concurrencia y Gate Final | `prisma/erp_mod02..16.sql`, `ErpEnterpriseSearchModal.tsx`, Tests Vitest |

---

## `ERP-3.1` — Esquema SQL y Motor Contable/Fiscal PDV (`Blueprint 01 §S4.1`)

1. **DDL Idempotente en `prisma/erp_mod05_sales.sql`:**
   - `sls_pos_movements`: `movement_id BIGINT IDENTITY PK`, `company_id BIGINT NOT NULL`, `pos_session_id BIGINT NOT NULL`, `movement_type` (`OPENING_FLOAT | CASH_IN | CASH_DROP | SALE_CASH | REFUND_CASH`), `amount_pyg NUMERIC(19,0) NOT NULL CHECK (amount_pyg > 0)`, `reason VARCHAR(200) NOT NULL`, `authorized_by_user_id BIGINT`, `idempotency_key VARCHAR(100)`, `created_at TIMESTAMPTZ DEFAULT NOW()`. `UNIQUE (company_id, idempotency_key)`.
   - `sls_pos_z_closures`: `closure_id BIGINT IDENTITY PK`, `company_id BIGINT NOT NULL`, `pos_session_id BIGINT NOT NULL UNIQUE`, `expected_cash_pyg NUMERIC(19,0)`, `counted_cash_pyg NUMERIC(19,0)`, `variance_pyg NUMERIC(19,0)`, `card_total_pyg NUMERIC(19,0)`, `qr_sipap_total_pyg NUMERIC(19,0)`, `usd_collected NUMERIC(19,2)`, `journal_entry_id BIGINT`, `closed_by_user_id BIGINT`, `closed_at TIMESTAMPTZ DEFAULT NOW()`.
   - Activar `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` (`company_id`) e índices compuestos `(company_id, created_at DESC)` y `(company_id, pos_session_id)` (`DB-02`, `DB-08`).
2. **Invariantes Transaccionales (`ErpDecimal`, `withMod02CompanyTx`):**
   - Cada cobro ejecuta en **1 sola transacción ACID**:
     1. Validar `Idempotency-Key` (`API-03`).
     2. Bloquear `adm_fiscal_timbrados` (`SELECT ... FOR UPDATE`), verificar vigencia y rango `current_number <= range_end` (`FIN-07`).
     3. Bloquear `inv_stock_balances` ordenados por `item_id ASC` (`DB-09`) y descontar stock.
     4. Insertar `sls_invoices` + `sls_official_receipts` + `sls_pos_movements` (`SALE_CASH` si aplica).
     5. Contabilizar `fin_journal_entries` verificando `SUM(debit) === SUM(credit)` (`FIN-03`) y registrar libro `fin_py_rg90_ledger`.
     6. Generar payload XML DE v150 / CDC / KuDE **strictly `OFFLINE_VALIDATED`** (`INV-03`).

---

## `ERP-3.2` — Endpoints `/api/v1/pos/*` y Autorización Step-Up

- `GET/POST /api/v1/pos/sessions` (abrir turno con `openingFloatPyg`, listar sesiones de caja con `LIMIT <= 100`).
- `POST /api/v1/pos/sessions/[sessionId]/movements` (ingresos `CASH_IN` y sangrías `CASH_DROP`).
- `POST /api/v1/pos/supervisor-authorize` (valida credenciales/PIN de supervisor autorizado antes de habilitar sangrías, anulaciones o descuentos `> max_cashier_discount_pct`).
- `GET /api/v1/pos/sessions/[sessionId]/x-cut` (reporte parcial no destructivo con totales por medio de pago y saldo teórico en caja).
- `POST /api/v1/pos/sessions/[sessionId]/z-close` (cierre ciego: recibe `countedCashPyg`, calcula `variancePyg` en servidor y contabiliza diferencia en `fin_journal_entries`).
- `POST /api/v1/pos/checkout` (venta rápida con medios mixtos `PYG` / `USD` / Tarjeta / QR SIPAP + `Idempotency-Key`).

---

## `ERP-3.3` — Interfaz `POS Counter` (`/erp/pos`) Estilo Odoo POS

1. Registrar módulo raíz **`17. Punto de Venta (PDV)`** en `src/erp/navigation/erp-sidebar-tree.ts` y crear `/erp/pos` (manteniendo alias o redirección limpia desde `/erp/sales/invoices-with-payment`).
2. **Layout `POS Counter` (*Precision Studio v4.0*, `03 §S1`):**
   - Pantalla dividida **65% catálogo táctil** (búsqueda instantánea + captura directa por lector de código de barras con `Enter` + filtro por categoría/almacén) / **35% ticket/carrito** (cliente con RUC Módulo 11 o *Consumidor Final*, cantidades, descuentos, IVA 10%/5%/Exento en `tabular-nums`).
   - Botones táctiles `>= 48px`, atajos de teclado (`F2` cobrar, `F4` sangría/movimiento, `F8` Corte X).
   - Modal de **Cobro Mixto** (`Efectivo PYG/USD` con cálculo exacto de vuelto vía `ErpDecimal`, `Tarjeta`, `QR/Transferencia SIPAP`).
   - **Impresión / Vista previa Ticket 80mm y KuDE Offline** con código CDC y datos del Timbrado.
   - **Resiliencia Offline (inspirada en Odoo `point_of_sale`):** si falla la red durante el turno, guardar pedidos pendientes en cola local `IndexedDB` con su `Idempotency-Key` pre-generado y badge visible de estado, sincronizando automáticamente al reconectar (respetando que `sw.js` nunca cachee `/api/v1/*`, `RISK-17`).

---

## `ERP-3.4` — Auditoría SQL (`RISK-13`), `Cmd+K` ERP y Gate Final de Lanzamiento

1. **Auditoría SQL y Paginación (`DB-08`, `DB-10`, `API-02`):**
   - Recorrer con `rg -n` las consultas `SELECT` sin `LIMIT` en `src/modules/` y aplicar paginación `LIMIT <= 100` en endpoints `GET` de listados.
   - Verificar índices compuestos `(company_id, posting_date DESC)` y `(company_id, status)` en `prisma/erp_mod02..16.sql`.
2. **`ErpEnterpriseSearchModal.tsx` (`Cmd+K`):** conectar búsqueda global a PostgreSQL sobre Socios (`bp_master`), Artículos (`inv_items`), Facturas/Pedidos y Asientos del tenant verificado (cero datos mock).
3. **Tests de Concurrencia (`QA-04`):**
   - `Promise.all(15)` en checkout `/api/v1/pos/checkout` sobre el mismo Timbrado y mismo ítem: verificar numeración correlativa sin huecos ni duplicados (`23505`), stock exacto no negativo, `SUM(debit) === SUM(credit)` en asientos y cierre Z cuadrado.
4. **Compuerta Obligatoria:**
   ```bash
   npm run db:bootstrap:test
   npx tsc --noEmit
   npm run lint
   CI=1 npm test
   NODE_ENV=production npm run build
   ```
