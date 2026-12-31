# Documentación Pública Completa de Sitto ERP (Módulos 01 al 16)

**Sitto ERP (`/erp`)** es el sistema de gestión empresarial diseñado para MiPymes y empresas en Paraguay. Integra en un solo lugar administración societaria, contabilidad, ventas, punto de venta, compras, inventario, logística, producción, recursos humanos, proyectos e inteligencia analítica, sin obligarte a usar pantallas que tu negocio todavía no necesita.

---

## 1. Acceso protegido y modos de navegación

Para cuidar el aislamiento entre organizaciones, toda sesión en **Sitto ERP** ingresa a través del [Portal Gate](/erp/gate) con **regla de acceso 1 a 1** (una sola empresa activa por sesión). Si querés revisar cómo **Centro ID** entrega tu `@usuario` y cómo funciona la validación con Código de Empresa + Credencial ERP, consultá la [guía de Arquitectura de Acceso (Gate) y Privacidad](/docs/guides/acceso-gate-y-privacidad).

Una vez dentro de tu empresa, podés alternar en el encabezado entre dos modos de navegación sin borrar ni afectar ningún dato guardado:

| Modo de vista | Módulos visibles en el menú | Recomendado para |
| :--- | :--- | :--- |
| **Core MiPyME (7 módulos)** | Gestión (`01`), Finanzas (`02`), Ventas (`05`), Compras (`06`), Socios (`07`), Bancos (`08`) e Inventario (`09`), más Caja PDV y Portal Contador. | Emprendimientos, comercios y MiPymes que priorizan rapidez en la operación diaria. |
| **Avanzado (16 módulos)** | Suma CRM interno (`03`), Oportunidades (`04`), Recursos (`10`), Producción (`11`), MRP (`12`), Servicio (`13`), RRHH (`14`), Proyectos (`15`) e Informes BI & IA (`16`). | Empresas medianas, distribuidoras, servicios técnicos, industrias o multi-sucursal. |

---

## 2. Límites de creación de empresas según tu plan

El permiso para crear nuevas sociedades en **Sitto ERP** depende del plan activo de tu cuenta en **Centro ID**:

| Plan en Centro ID | Precio de referencia | Límite de creación de empresas | Qué incluye |
| :--- | :--- | :--- | :--- |
| **Free** | **Gs. 0 / mes** | **0 empresas propias** | Podés operar como miembro invitado dentro de una empresa vigente que te asigne su Código de Empresa, rol y credencial. |
| **Core (MiPyME)** | **Gs. 55.000 / usuario / mes** *(base 4 usuarios: Gs. 220.000/mes)* | Hasta **1 empresa** propia | Administración completa de una sociedad, sus sucursales, timbrados, Caja PDV, Libro IVA RG 90 y hasta 25 asientos. |
| **Pro (Crecimiento)** | **Gs. 85.000 / usuario / mes** *(base 5 usuarios: Gs. 425.000/mes)* | Hasta **2 empresas** propias | Permite crear y gobernar hasta dos sociedades separadas con los 16 módulos completos, SIFEN y BI hasta 100 asientos. |
| **Enterprise** | **Gs. 125.000 / usuario / mes** *(o a convenir desde 10 usuarios)* | Desde **3 empresas** base | Pensado para grupos empresariales e industrias multi-sucursal, con cupos adicionales escalables y SLA dedicado. |

### Qué se crea al registrar una empresa

Desde la pestaña **Crear empresa** en `/erp/gate`:

1. El **RUC paraguayo** (validado con Módulo 11) es opcional mientras estás en borrador y obligatorio al emitir documentos fiscales.
2. En una sola operación consistente el sistema prepara:
   - Tu sociedad y **Sucursal `001` (Casa Matriz)**.
   - Moneda base en **Guaraníes (`PYG`)** y moneda de sistema en **Dólares (`USD`)**.
   - El cliente real inicial **Consumidor Final / Innominado (`CF-0001`)**.
   - Tu membresía fundadora como **Propietario / Administrador (`OWNER_ADMIN`)**.
3. En el primer ingreso configurás tu **Credencial ERP dedicada** (mínimo 8 caracteres, distinta de tu contraseña de Centro ID).

---

## 3. Cómo usar los Módulos Core MiPyME (01, 02, 05, 06, 07, 08 y 09)

### Módulo 01 · Gestión y Administración de Empresas (`/erp/admin`)

Es el punto de partida donde configurás las reglas de toda tu empresa antes de facturar o cargar stock.

- **Selección de sociedad (`/erp/admin/companies`):** consulta rápida de la empresa activa en sesión y sus datos de identificación.
- **Detalles de la sociedad (`/erp/admin/init/company-details`):** razón social, nombre comercial, RUC con dígito verificador, domicilio fiscal y sucursales.
- **Parametrizaciones generales (`/erp/admin/init/general-settings`):** moneda local/sistema, decimales, método de costeo por defecto y reglas operativas de inventario negativo o límite de crédito.
- **Períodos contables (`/erp/admin/init/posting-periods`):** creación de ejercicios fiscales y meses contables con estados (*Desbloqueado*, *Cierre*, *Bloqueado*) para impedir cargas fuera de fecha.
- **Numeración y parametrizaciones de documentos (`/erp/admin/init/document-numbering` y `/erp/admin/init/document-settings`):** definición de series (`001-001`), rangos correlativos por comprobante y comportamiento por tipo de documento.
- **Usuarios, licencias, autorizaciones y propiedad de datos (`/erp/admin/init/users`, `/erp/admin/init/authorizations`, `/erp/admin/init/data-ownership`):** alta e invitación de colaboradores, asignación de roles (`OWNER_ADMIN`, `GENERAL_MANAGER`, `SALES_LEAD`, `SALES_REP`, `CASHIER_POS`, `INVENTORY_OPS`, `EXTERNAL_ACCOUNTANT`), restricción por sucursal/caja PDV y revocación inmediata de credenciales.
- **Saldos iniciales (`/erp/admin/init/opening-balances`):** carga ordenada de saldos de apertura de cuentas contables (G/L), socios de negocio e inventario al migrar desde otro sistema o planilla.
- **Definiciones y Tipos de cambio (`/erp/admin/definitions`, `/erp/admin/exchange-rates`):** catálogos maestros, monedas, impuestos (`IVA 10%`, `IVA 5%`, `Exento`) y cotizaciones diarias (`USD`/`PYG`).
- **Aprobaciones y Alertas (`/erp/admin/approvals`, `/erp/admin/alerts`):** reglas de autorización por monto o documento (ej. compras o descuentos altos) y avisos internos automáticos.
- **DTW, Localización Paraguay, Personalización y Utilidades (`/erp/admin/dtw`, `/erp/admin/localization`, `/erp/admin/customization`, `/erp/admin/utilities`):** importación/exportación masiva de datos, gestión de **timbrados vigentes y monitor SIFEN** (en modo `OFFLINE_VALIDATED`), campos/tablas de usuario (UDF/UDT/UDO) y utilidades de integridad y privacidad.

### Módulo 02 · Finanzas y Contabilidad (`/erp/finance`)

Reúne toda la contabilidad bimoneda (`PYG` / `USD`), los libros legales de Paraguay y el control presupuestario.

- **Plan de cuentas (`/erp/finance/chart-of-accounts` y `/edit`):** estructura jerárquica en 5 cajones contables (Activo, Pasivo, Patrimonio, Ingresos, Egresos) con cuentas imputables y de control.
- **Asientos contables y preliminares (`/erp/finance/journal-entries` y `/journal-vouchers`):** visualización y carga manual por partida doble (`Debe = Haber`), además de lotes preliminares para revisión previa antes de impactar el Libro Mayor.
- **Automatización contable (`/erp/finance/posting-templates`, `/recurring-postings`, `/reverse-transactions`):** plantillas porcentuales reutilizables, contabilizaciones mensuales periódicas (alquileres, abonos) y anulaciones con asiento inverso trazable.
- **Reconciliación interna y cierre (`/erp/finance/reconciliations`, `/fx-differences`, `/conversion-differences`, `/period-end-closing`):** cruce de débitos y créditos pendientes en G/L, cálculo de diferencias de cambio y cierre ordenado de resultados al fin del ejercicio.
- **Contabilidad de costos y Presupuestos (`/erp/finance/cost-accounting`, `/budgets`):** dimensiones por sucursal/línea, centros de costo, normas de reparto y control de desvíos frente a escenarios presupuestados.
- **Activos fijos (`/erp/finance/fixed-assets`):** alta de bienes de uso, vida útil fiscal paraguaya, depreciación mensual automática y baja/venta de activos.
- **Informes financieros y Tributación Paraguay (`/erp/finance/report-templates`, `/reports`, `/tax-paraguay` y `/erp/accounting/tax-close`):** Libro Mayor, Balance de Sumas y Saldos, Balance General, Estado de Resultados, Flujo de Caja, preparación de **Libro IVA RG 90 / Form. 120, IRE e IDU**, y acceso dedicado para **Contadores Externos** con Checklist Pre-Marangatu y descarga CSV.

### Módulo 05 · Ventas, Clientes y Caja PDV (`/erp/sales` y `/erp/pos`)

Administra todo el ciclo comercial desde la primera cotización hasta la cobranza o la venta rápida en mostrador.

- **Pre-venta y logística de salida:** **Oferta de venta** (`/erp/sales/quotations`, con opción de origen desde Sitto CRM), **Pedido de venta** (`/erp/sales/orders` con reserva de stock ATP) y **Entrega** (`/erp/sales/deliveries` con descuento real de inventario).
- **Devoluciones y anticipos:** **Solicitud de devolución** (`/return-requests`), **Devolución** (`/returns`), **Solicitud de anticipo** (`/down-payment-requests`) y **Factura de anticipo** (`/down-payment-invoices`).
- **Facturación y notas fiscales:** **Factura de clientes** (`/invoices`), **Factura + Pago** (`/invoices-with-payment`), **Factura de reserva** (`/reserve-invoices`), **Nota de crédito** (`/credit-memos`) y **Nota de débito NDE** (`/debit-memos`) con validación de RUC, timbrado y cálculo exacto de IVA.
- **Cobranzas y automatización (`/erp/sales/receipts`, `/doc-generation-wizard`, `/recurring`, `/drafts`, `/reports`):** recibos oficiales vinculados a facturas, facturación por lotes, abonos recurrentes, borradores e informes de ventas, margen bruto, backorder y **Libro IVA Ventas**.
- **Caja PDV (`/erp/pos`):** pantalla táctil de mostrador sin menú lateral para cobrar en segundos con lector de código de barras, atajos `F2` (cobro mixto: Efectivo, SIPAP/QR, Tarjeta, Cheque) y `F4` (sangrías/ingresos), apertura y cierre con **Corte X / Corte Z** e impresión térmica 80mm.

### Módulo 06 · Compras y Proveedores (`/erp/purchasing`)

Controla cada gasto y reposición de mercadería desde la solicitud interna hasta la factura e impuestos.

- **Abastecimiento y cotizaciones:** **Solicitud de compra** (`/erp/purchasing/requests`), **Oferta de compra RFQ** (`/quotations`) y **Asistente comparador de RFQ** (`/quotations/compare`) para elegir la mejor propuesta entre proveedores.
- **Pedidos y recepción física:** **Pedido de compra** (`/orders`) y **Entrada de mercancías GRPO** (`/goods-receipts`), que ingresa el stock al depósito seleccionado y valoriza el inventario.
- **Devoluciones y anticipos:** **Solicitud de devolución** (`/return-requests`), **Devolución de mercancías** (`/goods-returns`), **Solicitud** (`/down-payment-requests`) y **Factura de anticipo de proveedores** (`/down-payment-invoices`).
- **Facturación, Autofacturas e importaciones:** **Factura de proveedores** (`/invoices`), **Factura de reserva** (`/reserve-invoices`), **Nota de crédito** (`/credit-memos`), **Autofacturas DNIT AFE** (`/autofacturas`) para compras a proveedores sin RUC o régimen especial, y **Precios de entrega (Landed Costs)** (`/landed-costs`) para prorratear fletes y despachos sobre el costo del producto.
- **Informes y periodicidad (`/recurring`, `/reports`):** compras recurrentes, análisis por proveedor, partidas abiertas, **Libro IVA Compras** y retenciones.

### Módulo 07 · Socios de Negocios (`/erp/business-partners`)

Centraliza el padrón unificado de clientes, proveedores y leads comerciales de la empresa.

- **Datos maestros de socio de negocios (`/erp/business-partners/master`):** alta y edición de clientes y proveedores, validación automática de RUC Módulo 11, direcciones, contactos, condición de pago, lista de precios, límite de crédito y datos de timbrado del proveedor.
- **Catálogo por socio y acuerdos (`/catalog-numbers`, `/blanket-agreements`):** equivalencia entre tu SKU y el código que usa cada cliente/proveedor, además de acuerdos globales por cantidad o precio pactado.
- **Reconciliaciones, cobranzas e informes (`/reconciliations`, `/dunning`, `/reports`):** cruce de saldos entre facturas, notas de crédito y pagos, asistente de recordatorios de deuda vencida (*Dunning Wizard*) y estados de cuenta por antigüedad de saldos.

### Módulo 08 · Gestión de Bancos (`/erp/banking`)

Mantiene al día el efectivo, las transferencias, los cheques y la conciliación con tus cuentas bancarias.

- **Movimientos de cobro y pago:** **Pagos recibidos** (`/erp/banking/incoming-payments`), **Depósitos** (`/deposits`), **Pagos efectuados** (`/outgoing-payments`) y **Asistente de pagos masivos** (`/payment-wizard`) para liquidar múltiples facturas de proveedores en un lote.
- **Medios de pago específicos:** **Cheques** (`/checks`, recibidos y emitidos con seguimiento de estado), **Vouchers de tarjeta de crédito** (`/credit-vouchers`) y **Letras de cambio** (`/bills-of-exchange`).
- **Extractos y conciliación (`/statements`, `/external-reconciliations`, `/reports`):** carga de extractos bancarios (BSP), conciliación línea contra línea frente a tu contabilidad e informes de previsión y **Estado de Flujo de Caja (NIC 7)**.

### Módulo 09 · Inventario y Logística (`/erp/inventory`)

Supervisa existencias con **trazabilidad estricta de doble entrada (`Origen → Destino`)**, semáforo visual de reposición (verde, amarillo y rojo), depósitos, vencimientos y documentos de traslado. Podés seguir el tutorial completo en la [Guía de Inventario Paso a Paso para MiPyMEs](/docs/guides/inventario-paso-a-paso).

- **Catálogo visual y alta de productos (`/erp/inventory`, `/items`, `/warehouses-bins`):** fichas técnicas con fotos optimizadas, SKU, código de barras, categoría, costo de referencia, precio de venta para PDV, stock mínimo para alertas en semáforo, depósitos y ubicaciones internas.
- **Trazabilidad y almacenamiento avanzado (`/batches-serials`, `/pick-pack`, `/pricing`):** seguimiento por **lotes, fechas de vencimiento y números de serie**, preparación de pedidos y listas de precios o descuentos por grupo.
- **Operaciones guiadas con confirmación:** **Recibir Mercancía** (`/goods-receipts`), **Transferir entre depósitos** (`/stock-transfers`), **Ajuste / Pérdida** (`/goods-issues`), **Conteo Cíclico** (`/countings`), **Aplicar diferencias de conteo** (`/stock-postings`), **Actualizar costos** (`/revaluations`) y **Notas de Remisión DNIT NRE** (`/remisiones`).
- **Informes (`/reports`):** **Kardex** movimiento por movimiento, auditoría de inventario contra cuentas contables G/L, stock por ubicación y simulación de valoración (Promedio Ponderado / FIFO / Estándar).

---

## 4. Cómo usar los Módulos del Modo Avanzado (03, 04 y 10 al 16)

Cuando activás **Avanzado (16)** desde el selector superior del ERP, sumás herramientas especializadas para escalar áreas comerciales, productivas y analíticas:

### Módulo 03 · CRM Comercial Interno (`/erp/crm`)

Complementa tu operación dentro del ERP (además de contar con el módulo independiente [Sitto CRM](/crm)):

- **Actividad y Calendario (`/erp/crm/activities`, `/calendar`):** registro de llamadas, reuniones y tareas vinculadas a socios o documentos.
- **Campañas y Grupos objetivo (`/campaigns/wizard`, `/campaigns`, `/target-groups`, `/reports`):** segmentación de clientes para acciones comerciales y medición de retorno (ROI).

### Módulo 04 · Oportunidades (`/erp/opportunities`)

Permite llevar oportunidades comerciales directamente dentro del circuito ERP.

- **Gestión de oportunidad (`/erp/opportunities/manage`):** registro de oportunidades de venta o compra por etapas, probabilidad de cierre, responsable y documentos enlazados.
- **Embudo / Pipeline e Informes (`/pipeline`, `/reports`):** vista visual por etapas, previsión de ingresos, estadísticas de ganadas/perdidas y causas de cierre.

### Módulo 10 · Recursos (`/erp/resources`)

Administra capacidades no inventariables necesarias para producir o prestar servicios (maquinarias, equipos técnicos, horas-hombre o estaciones de trabajo).

- **Datos maestros y Capacidades (`/erp/resources/master`, `/capacities`, `/reports`):** definición de costo estándar por unidad de tiempo, matriz de capacidad diaria disponible, asignación interna y reportes de utilización y cuellos de botella.

### Módulo 11 · Producción (`/erp/production`)

Conecta recetas técnicas con consumos reales de materia prima y costeo de producto terminado.

- **Listas de materiales (BOM) (`/erp/production/boms`, `/boms/management`):** definición de fórmulas con artículos, subproductos y recursos, además de actualización global de precios de componentes.
- **Órdenes de fabricación (`/orders`, `/issue`, `/receipt`, `/reports`):** lanzamiento de órdenes estándar, especiales o de desmontaje, **Emisión para producción** de materiales, **Recibo de producto terminado** en almacén e informes de varianzas y genealogía de lotes.

### Módulo 12 · MRP — Planificación de Materiales (`/erp/mrp`)

Calcula qué tenés que comprar o fabricar y en qué fecha para no quedarte sin stock ni sobrestockearte.

- **Previsiones de demanda (`/erp/mrp/forecasts`):** proyección manual o estadística de ventas futuras.
- **Asistente MRP y Recomendaciones (`/wizard`, `/recommendations`, `/reports`):** ejecución en 6 pasos considerando stock actual, pedidos abiertos y plazos de entrega (*lead time*), generando órdenes de compra o fabricación sugeridas con conversión en un clic.

### Módulo 13 · Servicio y Postventa (`/erp/service`)

Pensado para empresas con soporte técnico, garantías, instalaciones o mantenimientos programados.

- **Llamadas de servicio y Tarjetas de equipo (`/erp/service/calls`, `/equipment-cards`):** apertura de tickets vinculados a clientes y números de serie vendidos, registrando historial completo de reparaciones.
- **Contratos, Base de conocimiento y SLA (`/contracts`, `/solutions`, `/monitor`, `/reports`):** cobertura de contratos vigentes, biblioteca de soluciones frecuentes y monitor de tiempos de respuesta (MTTR y cumplimiento SLA).

### Módulo 14 · Recursos Humanos (`/erp/hr`)

Centraliza la estructura interna de colaboradores y su carga de horas operativa.

- **Empleados y Organigrama (`/erp/hr/employees`, `/org-chart`):** legajo básico de empleados, cargos, sucursal y organigrama por áreas.
- **Ausencias, Hoja de horas y Nómina (`/absences`, `/timesheets`, `/payroll-bridge`, `/reports`):** control de vacaciones/licencias, registro de horas trabajadas para imputar a proyectos o servicios, puente exportable hacia liquidación externa de salarios (IPS/MTESS) e informes de dotación y rotación.

### Módulo 15 · Gestión de Proyectos (`/erp/projects`)

Controla obras, implementaciones o servicios largos con presupuesto, etapas y facturación asociada.

- **Proyectos financieros y WBS (`/erp/projects/financial-projects`, `/manage`, `/gantt`):** estructura desglosada de trabajo (WBS), subproyectos, etapas, seguimiento de asuntos/incidentes y diagrama de Gantt con ruta crítica.
- **Facturación y NIIF 15 (`/billing-wizard`, `/revenue-recognition`, `/reports`):** asistente para facturar hitos u horas acumuladas, reconocimiento de ingresos por avance de obra y reportes de rentabilidad y Valor Ganado (EVM).

### Módulo 16 · Informes, BI & IA (`/erp/reports`)

Reúne las herramientas transversales de análisis y reportería de toda la empresa.

- **Catálogo, Consultas y Layouts (`/erp/reports/catalog`, `/query-manager`, `/layouts`):** informes estándar por área, generador de consultas personalizadas y configuración de diseños de impresión.
- **KPIs, Pivot, Programación y Copiloto IA (`/dashboards`, `/pivot`, `/schedules`, `/ai-copilot`):** tableros gerenciales (*Pervasive Analytics*), tablas dinámicas tipo cubo para cruzar variables, envío periódico programado y **Copiloto IA Analítico** para consultar métricas del negocio en lenguaje natural.

---

## 5. Flujo recomendado de puesta en marcha

Para arrancar sin fricciones en una MiPyME:

1. **Módulo 01 (Gestión):** verificá RUC, razón social, sucursales, timbrados vigentes y creá los accesos de tu equipo.
2. **Módulos 02, 07 y 09:** revisá tu plan de cuentas base, cargá tus artículos/almacenes e importá tus clientes y proveedores principales (o cargalos de a poco).
3. **Operación diaria (Módulos 05, 06 y 08 + PDV):** registrá compras con `GRPO` + factura proveedor, vendé desde Mostrador (`Caja PDV`) o Facturación, y conciliá tus cobros y pagos en Gestión de Bancos.
4. **Cierre mensual (Módulo 02 + Portal Contador):** corré el Checklist Pre-Marangatu en `/erp/accounting/tax-close`, verificá que no haya comprobantes sin RUC válido ni timbrados vencidos y descargá tus archivos CSV RG 90.

---

## 6. Enfoque UI Mobile First y Privacidad

- **Navegación Mobile First (`375px`+):** en teléfonos tenés una barra inferior táctica (**Módulos · Ventas · PDV · Stock**) y acceso al menú lateral completo desde el botón superior, evitando desbordamientos horizontales.
- **Lectura clara de montos:** todas las tablas, montos en `PYG` / `USD` y totales contables usan alineación tabular (`tabular-nums`) tanto en **Modo Claro** como en **Obsidian Dark**.
- **Privacidad por defecto y aislamiento:** tus datos personales de **Centro ID** permanecen protegidos por tus ajustes de privacidad, y cada empresa opera aislada mediante el acceso **1 a 1** del Portal Gate.

---

## Recursos relacionados

- [Arquitectura de Acceso (Portal Gate), Centro ID y Privacidad](/docs/guides/acceso-gate-y-privacidad)
- [Documentación Pública de Sitto CRM](/docs/guides/sitto-crm)
- [Guía práctica para Dueños y Administradores de MiPyME](/docs/guides/dueno-mipyme)
- [Guía operativa de Caja PDV para Cajeros](/docs/guides/caja-pdv-cajeros)
- [Guía para Contadores Externos y Cierre RG 90](/docs/guides/contador-externo-rg90)
