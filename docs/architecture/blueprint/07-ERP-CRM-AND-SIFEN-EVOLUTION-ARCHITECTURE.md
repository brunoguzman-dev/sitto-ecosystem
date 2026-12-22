---
doc_id: ARCH-BP-07
version: 1.0.0
status: ACTIVE
load_when: Designing or implementing standalone Sitto CRM (/crm), ERP hardening, Lead-to-Invoice bridges, or SIFEN v150 XML pipeline upgrades
depends_on:
  - AGENTS.md
  - PRODUCT.md
  - docs/architecture/blueprint/00-AI-CONTEXT-AND-TOKEN-PROTOCOL.md
  - docs/architecture/blueprint/01-SYSTEM-ARCHITECTURE-AND-SRS-MATRIX.md
  - docs/architecture/blueprint/02-BACKEND-DATA-AND-DOMAIN-CONTRACTS.md
  - docs/architecture/REFACTORING_ROADMAP.md
standards:
  - ISO/IEC/IEEE 42010
  - C4 Model (Level 1-2)
  - DNIT SIFEN v150 (OFFLINE_VALIDATED)
---

# 07 — Evolution Architecture: Sitto ERP, Standalone Sitto CRM (`/crm`) & SIFEN v150 Pipeline

> **Guardrail (`INV-03`):** Este blueprint se basa en el análisis de repositorios públicos (`odoo/odoo` y `TIPS-SA/facturacionelectronicapy-xmlgen`) y en el código fuente actual de Sitto. No lee ni modifica `docs/external/DocumentacionSifen/`, y mantiene `FISCAL_MODE=OFFLINE_VALIDATED` por defecto.

## Section Index
- [S1. Comparative Analysis: Odoo & TIPS-SA vs. Current Sitto ERP](#s1-comparative-analysis-odoo--tips-sa-vs-current-sitto-erp)
- [S2. Sitto CRM Standalone & Connected Architecture (/crm — CRM-01..06)](#s2-sitto-crm-standalone--connected-architecture-crm--crm-0106)
- [S3. Sitto ERP Core Consolidation & Accounting/Stock Hardening](#s3-sitto-erp-core-consolidation--accountingstock-hardening)
- [S4. SIFEN v150 Deterministic Architecture (SIF-01..06, TIPS-SA Pattern)](#s4-sifen-v150-deterministic-architecture-sif-0106-tips-sa-pattern)
- [S5. Consecutive Strategic Sprint Roadmap (Sprints E1..E6)](#s5-consecutive-strategic-sprint-roadmap-sprints-e1e6)

---

## S1. Comparative Analysis: Odoo & TIPS-SA vs. Current Sitto ERP

### 1.1 Patrones clave adoptados de `odoo/odoo`
Referencia: `addons/crm/models/crm_lead.py`, `addons/sale_crm/`, `res.partner`, `account.move`, `stock.move`.

| Patrón Odoo | Mecánica real | Adaptación a Sitto (Paraguay) |
| :--- | :--- | :--- |
| **App autónoma + Módulo puente (`crm` + `sale_crm`)** | `crm` funciona sin contabilidad ni inventario; `sale_crm` inyecta la relación `order_ids` y smart buttons cuando Ventas está instalado. | **Sitto CRM** vive en `/crm` como solución propia (accesible desde `/overview` y desde `/erp`). Si la empresa activa Sitto ERP, se habilita el puente hacia `sls_quotations` (`Mod 05`) sin obligar a usar el ERP completo. |
| **Entidad unificada `crm.lead` (`lead` vs `opportunity`)** | Permite capturar prospectos informales con datos mínimos (`contact_name`, `email_from`, `phone`) y convertirlos en `opportunity` creando/vinculando `res.partner` sin duplicados. | Unificar captura rápida **sin RUC** (`stage_kind = 'LEAD'`) y promoción en 1 clic a `OPPORTUNITY` resolviendo o creando `bp_master` (Consumidor Final, CI o RUC con DV Módulo 11). |
| **Actividades programables (`mail.activity`)** | Toda oportunidad tiene próxima acción con semáforo de vencimiento (*Hoy*, *Planificado*, *Vencido*). | Semáforo diario de seguimiento comercial (llamada, correo, reunión presencial, visita) optimizado para móviles. |
| **Libro y stock de doble entrada (`account.move`, `stock.move`)** | Máquina de estados atómica `DRAFT -> POSTED -> CANCELLED` con trazabilidad inversa hasta la oportunidad origen y conciliación parcial. | Mantener `fin_journal_entries` + `fin_internal_reconciliations` y enlaces documentales `source_opportunity_id` -> `sls_quotations` -> `sls_invoices`. |

### 1.2 Patrones clave adoptados de `TIPS-SA/facturacionelectronicapy-xmlgen`
Referencia: `TIPS-SA/facturacionelectronicapy-xmlgen` (y su suite modular `xmlsign`, `qrgen`, `kude`, `setapi`).

| Patrón TIPS-SA | Mecánica real | Adaptación a Sitto (`src/modules/sifen/`) |
| :--- | :--- | :--- |
| **Separación `params` vs `data`** | `params` agrupa identidad estática del contribuyente emisor (RUC, actividades económicas, establecimientos, timbrado); `data` contiene solo la transacción dinámica. | Separar `IssuerParams` (cacheable por `company_id` / sucursal) de `DocumentData` (factura, autofactura, nota o remisión). |
| **Validación preventiva pre-XML** | Controla longitudes, formatos, dígitos verificadores e interdependencias (ej. `gCamDEAsoc` en NC/ND) antes de serializar. | Validar estrictamente con catálogos tipados DNIT (Departamentos/Distritos/Ciudades, UoM, Monedas, Motivos) antes de emitir o firmar. |
| **Afectación IVA completa (`iAfecIVA` `1..4`)** | Contempla Gravado (`1`), Exonerado (`2`), Exento (`3`) y Gravado parcial (`4`) con `dPropIVA` y cálculo exacto de `dBasGravIVA`. | Soportar las 4 afectaciones usando **`ErpDecimal`** (nunca `Number()` ni `Math.round()`). |
| **Suite desacoplada en 5 etapas** | `xmlgen` → `xmlsign` → `qrgen` → `kude` → `setapi` como librerías independientes. | Mantener 5 servicios puros encadenados por DTOs inmutables, dejando el dispatcher externo (`setapi`) desactivado en `OFFLINE_VALIDATED`. |

### 1.3 Diagnóstico del código actual de Sitto ERP, CRM y SIFEN

| Área | Archivo / Evidencia actual | Fortaleza | Brecha / Riesgo detectado |
| :--- | :--- | :--- | :--- |
| **CRM dividido y rígido** | `src/components/erp/mod03/mod03-client.tsx` · `src/components/erp/mod04/mod04-client.tsx` · `prisma/erp_mod03_crm.sql` | Esquema SQL amplio (`25` tablas entre CRM, actividades, campañas y oportunidades). | Separado en `mod03` (usa `localStorage` para `X-Company-Id`) y `mod04` (7 pestañas pesadas sin enviar headers de auth). Exige `bp_id` previo y no permite capturar leads rápidos sin RUC. |
| **Seguridad multi-tenant (`INV-04`)** | `src/modules/finance/mod02-http.ts` (`L220-275`) · `src/modules/crm/mod03-http.ts` (`L21-30`) | Existen middlewares Gate y `FORCE ROW LEVEL SECURITY` en SQL. | `mod02-http.ts` y `mod03-http.ts` aún aceptan `x-company-id` / `x-viewer-user-id` / `?companyId=` y hacen fallback a la primera fila de `adm_companies`. |
| **Topología de bases ERP** | `prisma/erp_core_gate00.sql`, `erp_mod01_administration.sql`, `erp_mod02_finance.sql` | Separación limpia de `sitto_iam_db`, `sitto_workspaces_db` y `sitto_connect_db`. | ERP está fragmentado en 4 bases (`sitto_erp_db`, `gate00`, `mod01`, `mod02`) con duplicación de `adm_companies` / `adm_users` y ausencia de FKs ACID transversales. |
| **Bundle y UI legacy** | `src/components/erp/ErpModuleScreenShell.tsx` (`L25-40`) | Precisión visual v4.0 y pantallas por módulo ya creadas (`mod01..mod16`). | Importa estáticamente los 16 módulos (`~456 kB` First Load JS en `/erp/[...slug]`) y mantiene vistas `demo-o2c` duplicadas en Ventas, Socios, Bancos e Inventario. |
| **Motor SIFEN v150** | `src/modules/sifen/sifen-xmlgen-v150.ts` (`L34-41`, `L244-279`, `L364-440`, `L482-493`) | Ya implementa CDC de 44 dígitos (Mod 11), `buildSifenQrUrlV150`, firma XMLDSig y soporte de FE/AFE/NCE/NDE/NRE. | 1) Usa `Number()` y `Math.round()` en lugar de `ErpDecimal` (`INV-06`). 2) Solo contempla `iAfecIVA = 1 | 3` (faltan `2` Exonerado y `4` Gravado parcial con `dPropIVA`). 3) Solo emite 1 forma de pago en `gPaConEIni` (sin pagos mixtos PDV). 4) Falta `gCuotas[]` en crédito y validación obligatoria de `gCamDEAsoc` en `NCE`/`NDE`. |

---

## S2. Sitto CRM Standalone & Connected Architecture (/crm — `CRM-01..06`)

```mermaid
flowchart LR
  subgraph Acquisition["Canales de Entrada"]
    SC["Sitto Connect<br/>(Consulta de Aliado)"]
    WEB["Formulario / Carga Rápida<br/>(Sin RUC obligatorio)"]
  end

  subgraph CRM["Sitto CRM (/crm) — Módulo Autónomo"]
    LEAD["Leads (stage_kind = LEAD)<br/>Contacto, Ciudad PY, Rubro, Monto"]
    OPP["Oportunidades (Kanban + Side-Peek)<br/>Actividades + Semáforo"]
  end

  subgraph Shared["Identidad y Maestro Compartido"]
    BP["bp_master (res.partner)<br/>CI / RUC Mod 11 / Consumidor Final"]
  end

  subgraph Connected["Puentes ACL Opcionales"]
    ERP["Sitto ERP (/erp)<br/>sls_quotations -> sls_invoices -> RG 90 / SIFEN"]
    WS["Workspace (/workspaces)<br/>Proyecto Operativo (erp_project_ref)"]
  end

  SC -->|"connect.inquiry.created"| LEAD
  WEB --> LEAD
  LEAD -->|"Calificar en 1 clic"| BP
  LEAD -->|"Promover"| OPP
  BP --> OPP
  OPP -.->|"crm.opportunity.won_to_quote"| ERP
  OPP -.->|"crm.opportunity.won_to_project"| WS
```

| Rule ID | Regla Arquitectónica de Sitto CRM |
| :--- | :--- |
| **`CRM-01`** | **Solución de Primer Nivel + Acceso desde ERP:** Sitto CRM vive en `/crm`, registrado en `sitto-ecosystem.ts`, accesible desde `/overview`, `StudioAppShell` y como acceso contextual directo desde `/erp`. Una MiPyME puede operar `/crm` **sin activar Sitto ERP**, o usar ambos sobre la misma sociedad. |
| **`CRM-02`** | **Ciclo Unificado `Lead -> Oportunidad -> Cliente` (Paraguay-First):** Evolucionar el modelo comercial (`crm_opportunities` o tabla `crm_leads` unificada) con `stage_kind IN ('LEAD', 'OPPORTUNITY')`. Captura rápida **sin RUC** (nombre o comercio, teléfono, correo, ciudad/departamento PY, canal, rubro, monto estimado en `PYG`/`USD`). Calificación en 1 clic que busca o crea `bp_master` (soportando Consumidor Final, CI o RUC con validación Módulo 11) y promueve al Kanban. |
| **`CRM-03`** | **Puentes ACL Nativos con el Ecosistema Sitto:** (a) *Connect → CRM* (`connect.inquiry.created`): las consultas recibidas por un aliado en `/connect` pueden ingresar como `LEAD` en su `/crm`; (b) *CRM → ERP Ventas* (`crm.opportunity.won_to_quote`): acción *"Crear Presupuesto"* prellenando `sls_quotations` (`bp_id`, moneda, ítems) y propagando `source_opportunity_id` hasta `sls_invoices` para medir ROI real cobrado; (c) *CRM → Workspace* (`crm.opportunity.won_to_project`): creación opcional de proyecto operativo en `/workspaces` vía ACL sin exponer contabilidad ni impuestos (`INV-01`). |
| **`CRM-04`** | **UX Mobile-First para Vendedores en Calle:** Vistas intercambiables (Kanban fluido con carga paginada por columna, Lista compacta, Calendario de seguimiento y Pronóstico en `Gs.`/`USD` con `tabular-nums`). Semáforo de próxima actividad (*Vencida*, *Hoy*, *Próxima*). Ficha lateral *Side-Peek* limpia que reemplaza las 7 pestañas pesadas de `mod04`. |
| **`CRM-05`** | **Maestro Compartido de Socios (`bp_master` como `res.partner`):** `bp_master` + `bp_contacts` + `bp_addresses` es la única fuente de verdad compartida entre `/crm` y `/erp`, aislada estrictamente por `company_id` con `FORCE ROW LEVEL SECURITY`. |
| **`CRM-06`** | **RBAC Adaptado a Actores de Paraguay:** `OWNER_ADMIN` (Dueño / Gerente MiPyME), `SALES_LEAD` (Jefe Comercial), `SALES_REP` (Vendedor: gestiona sus leads y equipo sin acceso a nómina ni contabilidad), `EXTERNAL_ACCOUNTANT` (Contador externo: acceso multi-empresa a Finanzas, RG 90 y SIFEN sin modificar el pipeline comercial), `CASHIER_POS` (Cajero PDV). |

---

## S3. Sitto ERP Core Consolidation & Accounting/Stock Hardening

1. **Consolidación progresiva a `sitto_erp_db` única (`ARCH-06`):** Migrar gradualmente `gate00`, `mod01` y `mod02` hacia esquemas lógicos (`gate00`, `adm`, `fin`, `crm`, `sls`, `pur`, `inv`, `hr`, `analytics`) dentro de una sola `sitto_erp_db`, manteniendo físicamente separadas `sitto_iam_db`, `sitto_workspaces_db` y `sitto_connect_db`. Esto elimina la duplicación de `adm_companies`/`adm_users` y habilita FKs relacionales ACID.
2. **Cierre de brechas de autorización (`INV-04`, `SEC-01..12`):**
   - Retirar confianza en `x-company-id`, `x-user-id`, `x-viewer-user-id`, `?companyId=` y `x-sitto-rpt-*` fuera de `VITEST === 'true'` en `mod01-http.ts`, `mod02-http.ts`, `mod03-http.ts` y `reporting-http.ts`.
   - Eliminar el fallback automático a la primera empresa de `adm_companies` cuando falta sesión Gate.
   - Reemplazar `mod03FetchJson` / `mod04FetchJson` y clientes dispersos por un único cliente **`sittoErpFetch`** con sesión verificada (`Sitto ID` + `ERP Gate`) y manejo estándar de errores RFC 9457.
3. **Retiro de legacy `demo-o2c` y optimización de bundle (`INV-13`):**
   - Conectar definitivamente Ventas, Socios, Bancos e Inventario a endpoints PostgreSQL reales y retirar componentes `src/components/erp/o2c/*` y rutas `demo-*`.
   - Cambiar los 16 imports estáticos de `src/components/erp/ErpModuleScreenShell.tsx` a `next/dynamic` por módulo para reducir el First Load JS inicial de `/erp/[...slug]` en **`> 60%`**.
4. **Activación gradual para MiPyME paraguaya:**
   - **Core MiPyME (activo por defecto):** Ventas y PDV, Compras, Stock simple, Caja/Bancos, Contabilidad automática y Libro IVA RG 90.
   - **Módulos Avanzados (activables bajo demanda):** Producción/BOM (`Mod 11`), MRP (`Mod 12`), Activos Fijos complejos (`Mod 02/FA`) y Proyectos capitalizables (`Mod 15`).

---

## S4. SIFEN v150 Deterministic Architecture (`SIF-01..06`, TIPS-SA Pattern)

```mermaid
flowchart LR
  IN["Documento Comercial<br/>(sls_invoices / NCE / NDE / NRE)"]
  S1["1. Validator & Canonical Mapper<br/>(IssuerParams + DocumentData + Catálogos DNIT)"]
  S2["2. XML Generator v150<br/>(ErpDecimal + iAfecIVA 1..4 + gPaConEIni[] + gCuotas[])"]
  S3["3. XMLDSig Signer<br/>(AES-256-GCM .p12 solo en memoria)"]
  S4["4. QR & KuDE Generator<br/>(cHashQR SHA-256 + PDF A4 / 80mm térmico)"]
  S5["5. Async Batch Dispatcher<br/>(sys_outbox_events -> DNIT WS)<br/>APAGADO en OFFLINE_VALIDATED"]

  IN --> S1 --> S2 --> S3 --> S4 --> S5
```

| Rule ID | Regla Técnica SIFEN v150 |
| :--- | :--- |
| **`SIF-01`** | **Cero Punto Flotante (`ErpDecimal` end-to-end):** Reemplazar todo `Number()` / `Math.round()` en `sifen-xmlgen-v150.ts` por `ErpDecimal` con redondeo oficial por moneda (`0` decimales en `PYG`, `2–4` en `USD`), garantizando cuadre exacto entre `gCamItem` y `gTotSub`. |
| **`SIF-02`** | **Motor Completo de Afectación IVA (`iAfecIVA` `1..4`):** Implementar `1` (Gravado 10%/5%), `2` (Exonerado), `3` (Exento) y `4` (Gravado parcial con `dPropIVA` configurable, ej. `30%`/`100%`), calculando `dBasGravIVA` y `dLiqIVAItem` con precisión exacta. |
| **`SIF-03`** | **Separación `IssuerParams` / `DocumentData` + Pagos Mixtos, Cuotas y Asociados:** Soportar múltiples actividades económicas (`gActEco[]`), múltiples medios de pago en contado (`gPaConEIni[]` para Efectivo + SIPAP/QR + Tarjeta en PDV), cronograma `gCuotas[]` en crédito y validación obligatoria de `gCamDEAsoc` (CDC electrónico o timbrado físico) en `NCE` y `NDE`. |
| **`SIF-04`** | **Catálogos Oficiales DNIT Tipados:** Validación preventiva local de jerarquía Departamento → Distrito → Ciudad, Unidades de Medida SIFEN, Monedas y Motivos de Emisión antes de construir el XML. |
| **`SIF-05`** | **Pipeline Desacoplado en 5 Etapas:** Separar estrictamente Validación, Serialización XML, Firma XMLDSig (certificado `.p12` descifrado en memoria desde bóveda AES-256-GCM), QR/KuDE (A4 y ticket 80mm) y Despacho Asíncrono por Outbox (`SKIP LOCKED`), permaneciendo en `FISCAL_MODE=OFFLINE_VALIDATED` hasta autorización explícita (`INV-03`). |
| **`SIF-06`** | **Convivencia Preimpreso / Autoimpresor / Electrónico:** Permitir operar desde el día 1 con **Timbrado Tradicional o Autoimpresor (RG 90)** y activar emisión electrónica SIFEN por punto de expedición cuando la MiPyME obtenga su `.p12` y `CSC` en Marangatu, sin bloquear la operación comercial. |

---

## S5. Consecutive Strategic Sprint Roadmap (Sprints E1..E6)

| Sprint | Enfoque Principal | Entregables Verificables |
| :-: | :--- | :--- |
| **E1** | **Seguridad Multi-Tenant, Gate PG y Limpieza Legacy ERP** | Cierre de spoofing (`x-company-id`, `x-sitto-rpt-*`, `x-viewer-user-id`) en `mod01`/`mod02`/`mod03`/`reporting`; persistencia PG de `/erp/gate`; cliente único `sittoErpFetch`; `next/dynamic` en `ErpModuleScreenShell.tsx`; retiro de vistas `demo-o2c`. |
| **E2** | **Sitto CRM (`/crm`) Independiente y Mobile-First** | Registro de CRM en `sitto-ecosystem.ts` y ruta `/crm` separada (con acceso desde `/erp`); ciclo unificado `Lead (sin RUC) -> Calificación -> Oportunidad Kanban`; ficha *Side-Peek*; actividades con semáforo de vencimiento; maestro compartido `bp_master` con `FORCE RLS`. |
| **E3** | **Puentes Conectados (`Connect -> CRM -> Ventas ERP / Workspace`)** | Ingesta ACL de consultas de aliados desde `/connect` hacia `/crm`; puente estilo `sale_crm` (*Oportunidad Ganada → Presupuesto `sls_quotations`* con `source_opportunity_id`); creación opcional de proyecto en `/workspaces` vía ACL (`erp_project_ref` / `crm_lead_ref`). |
| **E4** | **Core Comercial, Tesorería PY y PDV Ágil (`/erp/pos`)** | Flujo completo `Presupuesto -> Pedido -> Entrega/Stock -> Factura -> Cobro`; pagos mixtos (Efectivo, SIPAP/QR, Tarjeta, Cheque diferido); conciliación bancaria por CSV/extracto; caja PDV ágil con apertura, sangría y *Corte X/Z*. |
| **E5** | **Core Contable Automático, Rol Contador y RG 90 / SIFEN v150 (`ErpDecimal`)** | Asientos automáticos cuadrados (`SUM(debit) === SUM(credit)`); rol `EXTERNAL_ACCOUNTANT` multi-empresa; Libro IVA Compras/Ventas RG 90 exportable para Marangatu; refactor `ErpDecimal` + validaciones v150 estilo TIPS-SA (`iAfecIVA 1..4`, `gPaConEIni[]`, `gCuotas[]`, `gCamDEAsoc`) en `OFFLINE_VALIDATED` + KuDE A4/80mm. |
| **E6** | **UX Mobile-First, Onboarding In-App y Documentación Web (`.md`)** | Guías interactivas contextuales no intrusivas en `/crm` y `/erp`; selector *Core MiPyME* vs *Avanzado*; centro de guías prácticas `.md` renderizadas en web para dueños, vendedores, cajeros y contadores externos. |
