---
doc_id: ARCH-BP-08
version: 1.0.0
status: ACTIVE
load_when: Designing or implementing UI screens, navigation, Kanban/table layouts, mobile views, or POS flows for Sitto CRM (/crm) and Sitto ERP (/erp, /erp/pos)
depends_on:
  - DESIGN.md
  - .agents/rules/sitto-ui-ux-mandamientos.md
  - .agents/skills/sitto-design-director/SKILL.md
  - docs/architecture/blueprint/03-FRONTEND-UX-AND-CLIENT-ARCHITECTURE.md
  - docs/architecture/blueprint/07-ERP-CRM-AND-SIFEN-EVOLUTION-ARCHITECTURE.md
standards:
  - Precision Studio v4.0 (Obsidian Dark & Crisp Light)
  - WCAG 2.1 Level AA
  - Mobile-First (375px / 768px / 1280px+)
---

# 08 — UI & UX Architecture: Sitto CRM (`/crm`), Sitto ERP (`/erp`) & Caja PDV (`/erp/pos`)

> **Propósito:** Dar a todo agente de IA y diseñador una visión visual exacta (wireframes Desktop y Móvil `375px`, árboles de navegación simplificados, flujos de usuario y mapa de componentes reales) para implementar `/crm`, `/erp` y `/erp/pos` con cero ambigüedad y máxima consistencia.

## Section Index
- [S1. Shared Design Governance & Surface Topology (UX-01..08)](#s1-shared-design-governance--surface-topology-ux-0108)
- [S2. Sitto CRM (/crm) — Information Architecture, Wireframes & User Flows](#s2-sitto-crm-crm--information-architecture-wireframes--user-flows)
- [S3. Sitto ERP (/erp) — Progressive Navigation, Wireframes & Role Views](#s3-sitto-erp-erp--progressive-navigation-wireframes--role-views)
- [S4. Punto de Venta / Caja (/erp/pos) — Counter & Mobile POS Wireframes](#s4-punto-de-venta--caja-erppos--counter--mobile-pos-wireframes)
- [S5. Component Reuse & Frontend Engineering Contract](#s5-component-reuse--frontend-engineering-contract)
- [S6. Responsive Breakpoints & Pre-Flight Checklist for AI Agents](#s6-responsive-breakpoints--pre-flight-checklist-for-ai-agents)

---

## S1. Shared Design Governance & Surface Topology (`UX-01..08`)

Todas las pantallas obedecen los **10 Mandamientos UI/UX** (`.agents/rules/sitto-ui-ux-mandamientos.md`): únicamente **Obsidian Dark (`#090A0C`)** y **Crisp Light (`#F7F8FA` / `#FFFFFF`)** mediante variables `var(--studio-*)`, acento quirúrgico **Electric Moss (`#6E8B14`)** / **Lime Pulse (`#B4D927`)** (`< 10%` del viewport), **cero eyebrows** sobre `H1/H2/H3`, **cero texto en gradiente**, **cero emojis decorativos** (`lucide-react`), bordes `1px` completos (sin `border-l-4`), **`tabular-nums`** en montos/fechas/contadores y **`--font-sitto-mono`** (`JetBrains Mono`) en códigos, RUC, facturas y CDC.

| Rule ID | Regla Visual / UX Obligatoria |
| :--- | :--- |
| **`UX-01`** | **Dos Soluciones con ADN Compartido (`StudioAppShell`):** `/crm` (`product="CRM"`, isotipo geométrico minimalista `24x24`) y `/erp` (`product="ERP"`). Acceso cruzado limpio en el selector de soluciones del rail izquierdo, enlace contextual *"Ir a CRM Comercial"* en `/erp` y botón *"Crear Presupuesto en ERP"* dentro de oportunidades ganadas en `/crm` (solo cuando la sociedad tiene ERP activo). Cero mención a Sitto Wallet o Espacios dentro de `/erp` (`INV-01`). |
| **`UX-02`** | **Navegación Progresiva en ERP (Adiós al árbol SAP de 16 módulos numerados):** Prohibido mostrar prefijos numéricos técnicos (`"01. Gestión"`, `"05. Ventas"`) o decenas de sub-rutas abiertas. Mostrar por defecto **7 secciones operativas (*Core MiPyME*)** + `Configuración` unificada por pestañas, dejando una sección colapsable `"Módulos Avanzados"` solo para los módulos que la empresa active explícitamente. |
| **`UX-03`** | **Ficha *Side-Peek* en lugar de Formularios de 7 Pestañas:** En `/crm` y maestros rápidos, los detalles se abren en `PlaneSidePeekShell` (`max-w-xl` en desktop, bottom-sheet completo en móvil) con máximo **3 sub-secciones**, nunca páginas pesadas de 7 pestañas. |
| **`UX-04`** | **Mobile-First Estricto (`375px`) y Filtro en Bottom-Sheet:** Prohibido apilar múltiples `<select>` de filtro en móvil; usar una sola fila `[ Buscador ] + [ Filtros (N) -> Bottom-Sheet ] + [ Vista ]`, barra inferior fija de 5 ítems (`min-h-[56px]` + `safe-area-inset-bottom`) y conversión automática de tablas anchas a tarjetas compactas de 3 líneas en `< 768px`. |
| **`UX-05`** | **Paginación y Tope por Columna Kanban:** Máximo **`8` tarjetas iniciales** por columna Kanban (+ botón *"Mostrar más"*) y **`20` filas por página** en tablas, garantizando `INP < 100ms` sin scroll infinito. |
| **`UX-06`** | **Documentos Comerciales Progresivos con Smart Pills:** Formularios de Venta/Compra con solo **4 campos esenciales visibles arriba** (*Cliente/Proveedor*, *Fecha*, *Condición Contado/Crédito*, *Moneda Gs./USD*), acordeón `"Opciones avanzadas"`, precios con IVA incluido por defecto para Paraguay, barra de estado `Borrador -> Emitido -> Cobrado` y *Smart Pills* a la derecha (`Entrega`, `Factura / KuDE`, `Asiento Contable` vía `JournalPreviewModal`). |
| **`UX-07`** | **Superficie Dedicada de Mostrador PDV (`/erp/pos`):** Pantalla completa sin sidebar del ERP, split `62%` catálogo/lector código de barras y `38%` ticket en desktop (`>= 1024px`), cobro mixto paraguayo (*Efectivo*, *SIPAP/QR*, *Tarjeta*) con cálculo de vuelto en `Gs.` y barra sticky inferior en móvil. |
| **`UX-08`** | **Orientación In-App No Intrusiva y Confirmaciones Claras:** Botón `? Guía` en topbar (popover de 3 pasos + vínculo a guía `.md`, nunca bloques fijos ocupando pantalla), toasts contextuales (`emitSittoToast`) en cada mutación y modales explícitos para acciones fiscales/destructivas (*Emitir Factura Timbrada*, *Nota de Crédito*, *Corte Z*). |

---

## S2. Sitto CRM (`/crm`) — Information Architecture, Wireframes & User Flows

### 2.1 Árbol de Navegación de `/crm`

| Superficie | Ítems de Navegación | Ruta | Detalle clave |
| :--- | :--- | :--- | :--- |
| **Desktop Sidebar (`5` + `Ajustes`)** | `Pipeline` | `/crm` | Kanban comercial + alternador Lista/Tabla + total ponderado en `Gs.` |
| | `Prospectos` | `/crm/leads` | Captura rápida sin RUC + consultas entrantes de Sitto Connect (badge de nuevos) |
| | `Agenda y Seguimiento` | `/crm/activities` | Bloques *Vencidas*, *Para hoy*, *Próximas* + Calendario semanal |
| | `Contactos y Empresas` | `/crm/contacts` | Directorio comercial `bp_master` compartido con ERP |
| | `Resultados` | `/crm/insights` | Embudo de conversión, ventas por vendedor/canal y motivos de pérdida |
| | `Ajustes CRM` | `/crm/settings` | Etapas, equipos comerciales, motivos de pérdida y puentes Connect/ERP |
| **Mobile Bottom Nav (`5` ítems)** | `Pipeline` · `Prospectos` · `+ Nuevo` · `Agenda` · `Contactos` | — | Acción central `+ Nuevo` abre Drawer ultrarrápido de prospecto (`< 10s`) |

### 2.2 Flujo UX del Usuario Comercial

```mermaid
flowchart LR
  IN["Entrada de Lead<br/>(Sitto Connect o carga rápida)"]
  L["Prospecto en /crm/leads<br/>(Sin RUC obligatorio)"]
  Q["Calificar en 1 paso<br/>(Crea o vincula bp_master)"]
  K["Oportunidad en Pipeline Kanban<br/>(Side-Peek + Semáforo actividad)"]
  W["Ganada"]
  ERP["Crear Presupuesto ERP<br/>(sls_quotations vía ACL)"]
  WS["Crear Proyecto Workspace<br/>(erp_project_ref vía ACL)"]

  IN --> L --> Q --> K --> W
  W -.->|"Si sociedad tiene ERP"| ERP
  W -.->|"Opcional entrega equipo"| WS
```

### 2.3 Wireframe A — `/crm` Pipeline Kanban + Side-Peek Drawer (Desktop `1280px+`)

```text
+---------------------------------------------------------------------------------------------------+
| [S] Sitto  /  CRM  /  Pipeline                 [Buscar (Cmd+K)]  [? Guia]  [Tema]  [Avatar @rep]  |
+----+-----------------------+--------------------------------------------------+-------------------+
| Rail| [Selector CRM v]     | Pipeline comercial                    [+ Nuevo]  | SIDE-PEEK DRAWER  |
| 56px|  * Pipeline          | [Kanban|Lista] [Buscar] [Filtros(2)]             | Distrib. Chaco SA |
|     |  * Prospectos   (3)  +--------------------------------------------------+-------------------+
| Home|  * Agenda       (2)  | Prospecto(4) | Propuesta(3) | Negociacion(2)     | Gs. 14.500.000    |
| CRM |  * Contactos         | Gs. 8.2M     | Gs. 24.5M    | Gs. 19.0M          | [Etapa: Propues v]|
| ERP |  * Resultados        | +----------+ | +----------+ | +----------+       | Vence: 28/12/2026 |
| WS  | -------------------- | | Studio X | | | Chaco SA | | | Ferret PY|       | Prox: Llamar HOY  |
| SC  |  Ajustes CRM         | | Gs. 2.5M | | | Gs.14.5M | | | Gs. 9.0M |       |-------------------|
| ID  |  Ir a ERP ->         | | [HOY]    | | | [VENC.]  | | | [26/12]  |       | Resumen|Seguim|Doc|
|     |                      | +----------+ | +----------+ | +----------+       | Contacto: J. Perez|
|     |                      | [Mostrar mas]| [Mostrar mas]|                    | Ciudad: Asuncion  |
|     |                      |              |              |                    | RUC: 80012345-6   |
|     |                      |              |              |                    | [Crear Presup.]   |
+-----+----------------------+--------------+--------------+--------------------+-------------------+
```

### 2.4 Wireframe B — Captura Rápida `"Nuevo Prospecto"` (`< 10s`) y `"Calificar"`

```text
+--------------------------------------------------+    +--------------------------------------------------+
| Nuevo prospecto                              [X] |    | Calificar prospecto                          [X] |
|--------------------------------------------------|    |--------------------------------------------------|
| Nombre o comercio *                              |    | Prospecto: Tienda Bella Vista                    |
| [ Ej. Distribuidora Central                    ] |    |                                                  |
|                                                  |    | [x] Crear nueva empresa/contacto en directorio   |
| Telefono o correo *            Ciudad (PY)       |    | [ ] Vincular a cliente existente                 |
| [ 0981 555 010               ] [ Asuncion    v ] |    |                                                  |
|                                                  |    | Documento fiscal (opcional ahora)                |
| Monto estimado (opcional)      Moneda            |    | [ ] Consumidor final / CI   [ ] RUC (Mod 11)     |
| [ 4.500.000                  ] [ Gs.         v ] |    |                                                  |
|                                                  |    | Etapa inicial en Pipeline     Cierre estimado    |
| Nota breve                                       |    | [ Propuesta enviada      v ]  [ 15/01/2027   ] |
| [ Consulta recibida por Instagram...           ] |    |                                                  |
|                                                  |    | [Cancelar]         [Calificar y abrir Kanban]    |
| [Cancelar]                  [Guardar prospecto]  |    +--------------------------------------------------+
+--------------------------------------------------+
```

### 2.5 Wireframe C — `/crm` Pipeline en Móvil (`375px`)

```text
+-----------------------------------+
| [=] Pipeline          [?] [+Nuevo]|
|-----------------------------------|
| [ Buscar...         ] [Filtros(1)]|
|-----------------------------------|
| [Prosp. 4] [Prop. 3]* [Negoc. 2]  |  <- chips deslizables con contador tabular
|-----------------------------------|
| Total etapa: Gs. 24.500.000       |
| +-------------------------------+ |
| | Distribuidora Chaco SA        | |  <- min-h-[44px], tap abre Side-Peek
| | Gs. 14.500.000 · @camila      | |     como bottom-sheet de pantalla completa
| | [HOY] Enviar presupuesto v2   | |
| +-------------------------------+ |
| +-------------------------------+ |
| | Clinica del Este              | |
| | Gs. 6.200.000 · @diego        | |
| | [26/12] Reunion presencial    | |
| +-------------------------------+ |
|-----------------------------------|
| [Pipe] [Prosp] [ + ] [Agen] [Cont]|  <- Mobile Bottom Nav (56px + safe area)
+-----------------------------------+
```

---

## S3. Sitto ERP (`/erp`) — Progressive Navigation, Wireframes & Role Views

### 3.1 Nuevo Árbol Simplificado de `/erp` (*Core MiPyME*)

Reemplaza visualmente la lista plana de 16 módulos numerados (`ERP_16_MODULES_TREE`) por una estructura progresiva comprensible por cualquier dueño, cajero o contador en Paraguay:

| Grupo Sidebar | Sección visible | Ruta | Notas de activación |
| :--- | :--- | :--- | :--- |
| **Operación Diaria** | `Resumen` | `/erp` | Dashboard ejecutivo (máx. 4 KPIs + alertas) |
| | `Ventas y Facturación` | `/erp/sales` | Presupuestos, pedidos, facturas + botón directo `Abrir Caja PDV` (`/erp/pos`) |
| | `Compras y Gastos` | `/erp/purchasing` | Facturas de proveedor, órdenes de compra y gastos |
| | `Productos y Stock` | `/erp/inventory` | Catálogo simple, existencias por depósito y remisiones |
| | `Clientes y Proveedores` | `/erp/partners` | Maestro `bp_master` (RUC Mod 11, CI, historial comercial) |
| | `Caja y Bancos` | `/erp/banking` | Cobros, pagos, transferencias SIPAP y conciliación CSV |
| | `Contabilidad e Impuestos PY` | `/erp/accounting` | Libro IVA RG 90, Timbrados/SIFEN, Asientos y Portal Contador |
| **Módulos Avanzados** *(colapsable)* | `RR.HH y Nómina IPS`, `Producción (BOM)`, `Planificación MRP`, `Servicios y SLA`, `Activos Fijos`, `Proyectos`, `Reportes y BI` | `/erp/*` | **Ocultos por defecto**; aparecen solo si la empresa los activa en Ajustes |
| **Pie de navegación** | `Ir a CRM Comercial` | `/crm` | Enlace contextual limpio (sin mezclar estados internos) |
| | `Configuración` | `/erp/settings` | Pestañas: *Sociedad y Sucursales*, *Timbrados y SIFEN*, *Usuarios y Contador*, *Impuestos y Monedas*, *Módulos Activos* |
| **Mobile Bottom Nav** | `Resumen` · `Ventas` · `+ Facturar` · `Compras` · `Más` | — | `Más` abre cajón con Stock, Socios, Caja, Contabilidad y Ajustes |

### 3.2 Experiencia por Rol Paraguayo

```mermaid
flowchart TD
  GATE["Sitto ID + Gate ERP<br/>(Selecciona sociedad verificada)"]
  R1["Dueño / Gerente MiPyME<br/>(OWNER_ADMIN)"]
  R2["Cajero de Mostrador<br/>(CASHIER_POS)"]
  R3["Contador Externo<br/>(EXTERNAL_ACCOUNTANT)"]

  GATE --> R1
  GATE --> R2
  GATE --> R3

  R1 --> V1["/erp (Resumen 4 KPIs, Ventas,<br/>Compras, Caja y Alertas)"]
  R2 --> V2["/erp/pos (Directo a Caja:<br/>Scanner, Cobro Mixto, Corte X/Z)"]
  R3 --> V3["/erp/accounting/tax-close<br/>(Multi-empresa: RG 90, Asientos, SIFEN)"]
```

### 3.3 Wireframe A — Resumen Ejecutivo MiPyME (`/erp`, Desktop `1280px+`)

```text
+---------------------------------------------------------------------------------------------------+
| [S] Sitto  /  ERP  /  Resumen  [Empresa Demo SA v]     [Buscar]  [? Guia]  [Tema]  [Avatar @dueno]|
+----+-----------------------+----------------------------------------------------------------------+
|    | Operacion Diaria      | Resumen ejecutivo                    [+ Factura] [+ Compra] [PDV ->] |
|    |  * Resumen            | +---------------+ +---------------+ +---------------+ +------------+|
|    |  * Ventas y Factura   | | Caja y Bancos | | Por Cobrar    | | Por Pagar     | | Ventas Mes ||
|    |  * Compras y Gastos   | | Gs. 48.200.000| | Gs. 19.450.000| | Gs. 11.800.000| | Gs.82.3M   ||
|    |  * Productos y Stock  | +---------------+ +---------------+ +---------------+ +------------+|
|    |  * Clientes / Prov.   | +---------------------------------+ +------------------------------+ |
|    |  * Caja y Bancos      | | Facturas por vencer (5)         | | Stock critico (3)            | |
|    |  * Contab. e Imp. PY  | | FV-001-00124  Chaco SA  Gs.4.2M | | Toner TN-1060     2 / min 5  | |
|    | > Modulos Avanzados   | | FV-001-00118  Norte SRL Gs.1.8M | | Papel A4 Resma    4 / min 10 | |
|    | --------------------- | +---------------------------------+ +------------------------------+ |
|    |  Ir a CRM Comercial-> | Estado fiscal dic. 2026:  Timbrado vigente  |  RG 90 listo p/ cierre |
|    |  Configuracion        |                                                                      |
+----+-----------------------+----------------------------------------------------------------------+
```

### 3.4 Wireframe B — Emisión de Factura / Presupuesto Paso a Paso (`/erp/sales/invoices/new`)

```text
+---------------------------------------------------------------------------------------------------+
| <- Ventas  /  Nueva factura      [Borrador]* -> [Emitida] -> [Cobrada]   [KuDE PDF] [Ver Asiento] |
+---------------------------------------------------------------------------------------------------+
| Cliente *                         Fecha emision       Condicion           Moneda                  |
| [ Distribuidora Chaco SA (RUC) v] [ 21/12/2026  ]     [ Contado       v ] [ PYG (Gs.)         v ] |
| > Opciones avanzadas (Sucursal, Punto expedicion, Timbrado 17492011, Precios IVA incluido: ON)    |
+---------------------------------------------------------------------------------------------------+
| Item / Descripcion                       Cant.    Precio Unit.      IVA         Subtotal          |
| [ Servicio consultoria mensual        ]  [  1 ]   [ 2.200.000 ]     [ 10% v ]   2.200.000         |
| [ Kit de insumos oficina              ]  [  2 ]   [   105.000 ]     [  5% v ]     210.000         |
| [+ Agregar linea]                                                                                 |
+---------------------------------------------------------------------------------------------------+
| Notas internas / observaciones          |  Exento:                     Gs.         0              |
| [ Factura correspondiente a diciembre ] |  Gravado 5% (IVA: 10.000):   Gs.   210.000              |
|                                         |  Gravado 10% (IVA: 200.000): Gs. 2.200.000              |
|                                         |  -----------------------------------------              |
|                                         |  TOTAL A PAGAR:              Gs. 2.410.000              |
+-----------------------------------------+---------------------------------------------------------+
|                                                     [Guardar borrador]   [Emitir comprobante]     |
+---------------------------------------------------------------------------------------------------+
```

### 3.5 Wireframe C — Portal Contador & Cierre Mensual RG 90 / SIFEN (`/erp/accounting/tax-close`)

```text
+---------------------------------------------------------------------------------------------------+
| Cierre fiscal mensual         [Sociedad: Empresa Demo SA v]  [Periodo: Dic 2026 v]  [Exportar CSV]|
+---------------------------------------------------------------------------------------------------+
| Checklist de consistencia pre-Marangatu                                                           |
| [OK] RUCs verificados (Mod 11) ........................ 48/48 socios sin observaciones            |
| [OK] Timbrados vigentes ............................... 001-001 (Vence 31/12/2027)                |
| [OK] Cuadre contable (Debe = Haber) ................... Diferencia: Gs. 0                         |
| [!]  Comprobantes de compra pendientes de imputar ..... 2 facturas sin centro/cuenta              |
+---------------------------------------------------------------------------------------------------+
| Resumen Libro IVA RG 90 (tabular-nums)                                                            |
| Concepto             | Exento       | Grav. 5% (IVA)         | Grav. 10% (IVA)        | Total     |
| Ventas del periodo   | Gs.        0 | Gs. 4.200.000 (200k)   | Gs. 78.100.000 (7.1M)  | Gs. 82.3M |
| Compras del periodo  | Gs.  650.000 | Gs. 2.100.000 (100k)   | Gs. 31.900.000 (2.9M)  | Gs. 34.6M |
+---------------------------------------------------------------------------------------------------+
| [Descargar Ventas RG 90 (.csv)]  [Descargar Compras RG 90 (.csv)]  [Ver Asientos]  [SIFEN Status] |
+---------------------------------------------------------------------------------------------------+
```

---

## S4. Punto de Venta / Caja (`/erp/pos`) — Counter & Mobile POS Wireframes

### 4.1 Desktop / Tablet (`>= 1024px`, Split `62%` / `38%`, sin sidebar ERP)

```text
+---------------------------------------------------------------------------------------------------+
| [<- ERP]  Caja 001 · Turno #42        [F4 Sangria/Ingreso]  [Corte X]  [Corte Z]  [Tema] [@cajero]|
+------------------------------------------------------------+--------------------------------------+
| [ Lector / Buscar por nombre o codigo de barras...       ] | Cliente: [ Innominado / RUC o CI v ] |
| [Todos] [Bebidas] [Panaderia] [Servicios] [Accesorios]     |--------------------------------------|
| +------------+ +------------+ +------------+ +-----------+ | Cafe Americano       x2   Gs. 36.000 |
| | Cafe Amer. | | Medialuna  | | Resma A4   | | Botella   | | Resma A4             x1   Gs. 49.000 |
| | Gs. 18.000 | | Gs.  6.000 | | Gs. 49.000 | | Gs.10.000 | | Sala 1 hora          x1   Gs.100.000 |
| | Stock: 42  | | Stock: 18  | | Stock: 10  | | Stock: 60 | |                                      |
| +------------+ +------------+ +------------+ +-----------+ |--------------------------------------|
|                                                            | IVA incluido (10%):     Gs. 16.818 |
|                                                            | TOTAL:                    Gs.185.000 |
|                                                            | [    F2 · COBRAR  Gs. 185.000      ] |
+------------------------------------------------------------+--------------------------------------+
```

**Modal Cobro Mixto (`F2`):**
- Selector acumulable de medios paraguayos: **Efectivo** (con campo *"Recibido"* y vuelto grande `tabular-nums`), **Transferencia SIPAP / QR**, **Tarjeta Débito / Crédito**.
- Saldo restante visible hasta llegar a **`Gs. 0`**, luego botón único **`Confirmar cobro e imprimir ticket (80mm / KuDE)`**.

### 4.2 Móvil (`375px`)

```text
+-----------------------------------+
| [<-] Caja 001 · Turno #42  [Menu] |
|-----------------------------------|
| [ Buscar o escanear codigo...   ] |
| [Todos] [Bebidas] [Servicios]     |
| +---------------+ +-------------+ |
| | Cafe Amer.    | | Resma A4    | |
| | Gs. 18.000    | | Gs. 49.000  | |
| | [ + Agregar ] | | [ + Agreg.] | |
| +---------------+ +-------------+ |
|-----------------------------------|
| [ Ticket (3) · Gs.185.000 Cobrar>]|  <- Barra sticky inferior (min-h-[56px])
+-----------------------------------+
```

---

## S5. Component Reuse & Frontend Engineering Contract

Antes de crear cualquier componente nuevo en los Sprints E1..E6, reutilizar las primitivas existentes del repositorio:

| Patrón UI / UX | Componente real a reutilizar / extender | Ruta |
| :--- | :--- | :--- |
| **Shell Dual-Rail y Bottom Nav Móvil** | `StudioAppShell` (extender `StudioProductKey` con `'CRM'`) | `src/components/studio/StudioAppShell.tsx` |
| **Isotipos minimalistas `24x24`** | `SittoSolutionMark` (agregar isotipo `'crm'` de trazo limpio) | `src/components/brand/SittoSolutionMarks.tsx` |
| **Toolbar de vista (`Kanban`/`Lista`/`Tabla`), filtros y Display** | `PlaneToolbarHeader` + `PlanePopoverMenu` | `src/components/studio/PlaneOperatePrimitives.tsx` |
| **Panel lateral de detalle / Bottom-Sheet móvil** | `PlaneSidePeekShell` | `src/components/studio/PlaneOperatePrimitives.tsx` |
| **Paginación unificada (`<= 20` filas)** | `ConnectPaginationControls` (promover a `src/components/common/` cuando se comparta) | `src/components/connect/ConnectPaginationControls.tsx` |
| **Documentos comerciales y preview contable** | `MarketingDocumentLayout` (simplificar a 4 campos + acordeón), `JournalPreviewModal`, `GoldenArrowLink` | `src/components/erp/core/` |
| **Notificaciones toast y avatares** | `emitSittoToast`, `SittoUserAvatar` | `src/components/common/` |
| **Cliente HTTP autenticado único** | `sittoErpFetch` (reemplaza `mod03FetchJson` / `mod04FetchJson` / `localStorage`) | `src/lib/sitto-http-client.ts` *(Sprint E1)* |

---

## S6. Responsive Breakpoints & Pre-Flight Checklist for AI Agents

### 6.1 Matriz de Comportamiento Responsivo

| Elemento | Móvil (`375px`) | Tablet (`768px`) | Desktop (`1280px+`) |
| :--- | :--- | :--- | :--- |
| **Sidebar / Navegación** | Drawer oculto + Bottom Nav fija (`5` ítems) | Rail compacto colapsable | Dual-Rail (`56px` + `240px`) |
| **Filtros** | Buscador + botón `Filtros (N)` → Bottom-Sheet | Buscador + 2 selects en línea | Barra horizontal limpia (1 línea) |
| **Kanban (`/crm`)** | Chips de etapa (1 columna visible a la vez) | 2 columnas con scroll horizontal | Todas las columnas (`max 8` cards + *"Mostrar más"*) |
| **Tablas** | Tarjetas compactas de 3 líneas (cero overflow X) | Columnas prioritarias + scroll suave | Tabla completa paginada (`20` filas/página) |
| **Formularios / Docs** | 1 columna + CTA fijo inferior | 2 columnas | 4 campos cabecera + tabla líneas + resumen |
| **Side-Peek Drawer** | Bottom-Sheet pantalla completa | Panel `420px` sobre backdrop | Panel lateral `max-w-xl` sin recarga |

### 6.2 Checklist Pre-Flight (10 puntos para agentes AI)
1. **Temas:** ¿Validado en **Obsidian Dark** (`html.sitto-dark`) y **Crisp Light** usando solo `var(--studio-*)`?
2. **Tipografía limpia:** ¿Cero eyebrows sobre `H1/H2/H3`, cero texto en gradiente y cero emojis como iconos (`lucide-react`)?
3. **Bordes:** ¿Bordes hairline completos de `1px` sin `border-l-4` ni más de 2 niveles de tarjetas anidadas?
4. **Números y códigos:** ¿`tabular-nums` en todo monto `Gs.`/`USD`, fecha, hora y contador; `--font-sitto-mono` en RUC, facturas y CDC?
5. **Separación de productos:** ¿`/erp` sin mención a Wallet/Espacios y `/crm` operativo sin obligar a activar ERP?
6. **Rendimiento:** ¿`next/dynamic` en pantallas de módulos pesados y paginación estricta (`8` Kanban / `20` tabla)?
7. **Móvil `375px`:** ¿Cero overflow horizontal, targets táctiles `>= 40px` (`>= 48px` en `/erp/pos`) y Bottom Nav respetando `safe-area-inset-bottom`?
8. **Accesibilidad:** ¿`<label>` / `aria-label` explícitos, `focus-visible` Electric Moss y contraste WCAG AA (`>= 4.5:1`)?
9. **UX en español PY:** ¿Acciones explícitas (*"Emitir comprobante"*, *"Calificar prospecto"*, *"Confirmar cobro"*), toasts de feedback y errores con causa + recuperación?
10. **Gate técnico:** ¿Corrieron `npx tsc --noEmit`, `npm run lint`, `CI=1 npm test` y `NODE_ENV=production npm run build`?
