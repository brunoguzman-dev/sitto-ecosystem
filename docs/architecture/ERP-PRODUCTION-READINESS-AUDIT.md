# Auditoría Integral de Sitto ERP y Gestión de Suscripciones (Pre-Alpha / Producción)

Fecha: 2026-12-22
Alcance: 16 módulos ERP (`mod01`–`mod16`), Caja PDV (`/erp/pos`), Portal Contador RG 90 (`/erp/accounting/tax-close`), Auth Gate (`/erp/gate`), Entitlements IAM (`iam_account_subscriptions`), Solicitudes de Acceso ERP (`iam_erp_access_requests`), SIFEN v150 (`OFFLINE_VALIDATED`) y Panel Administrativo Local (`/admin`).

---

## 1. Inventario de Módulos Auditados

| Área | Estado pre-auditoría | Estado post-auditoría |
| :--- | :--- | :--- |
| **Auth / Entitlements ERP (`iam_account_subscriptions`)** | `resolveProductEntitlements()` ignoraba `erpAccessEnabled: true` cuando el plan estaba en `FREE`/`TRIAL`. | **Corregido (`AUD-01`).** Respeta tanto planes pagos activos como habilitación explícita `erpAccessEnabled: true` con suscripción `ACTIVE`/`TRIAL`. |
| **Sesión Cookie Sitto ID → APIs ERP (`mod01`–`mod16`, `SIFEN`)** | `mod01-http.ts` y `mod02-http.ts` solo aceptaban `Authorization: Bearer` (sin puente con la cookie de sesión de Sitto ID). | **Corregido (`AUD-04`).** Nuevo adaptador `erp-session-auth.ts` valida cookie Sitto ID, verifica `entitlements.erpAccess`, impide spoofing de `x-company-id` y vincula `adm_users.sitto_account_id`. |
| **Perfil Alpha Demo (`/alpha`, `@alpha.admin`)** | Bypass provisional en local. | **Retirado (`AUD-02`).** Archivos eliminados (`sitto-alpha-demo.ts`, `/alpha`, `AlphaTestingControlPage.tsx`, tests Alpha) y referencias limpiadas de `useSittoOpsStore.ts` y `ErpShellLayout.tsx`. |
| **Endpoints Demo de Finanzas** | `/api/v1/finance/demo-commercial`, `demo-o2c`, `demo-seed` seguían accesibles con flag demo. | **Retirados (`AUD-03`).** Responden `410 Gone (ERP_DEMO_RETIRED)` fuera de Vitest. |
| **Caja PDV (`/erp/pos`)** | Caía en `pos-local-demo.ts` con productos ficticios. | **Corregido (`AUD-06`).** Sin fallback demo; verifica `erpAccess`, carga artículos reales de `/api/v1/inventory/items` y turnos reales de `/api/v1/sales/pos-sessions`. |
| **Portal Contador RG 90 (`/erp/accounting/tax-close`)** | Caía en `tax-close-local-demo.ts` en dev. | **Corregido (`AUD-07`).** Sin fallback demo; lee exclusivamente `/api/v1/finance/tax-py/rg90` y muestra estado vacío/error real. |
| **Panel Administrativo Local (`/admin`)** | Solo editaba `status` y `platformRole` de usuarios. | **Optimizado (`AUD-05`).** Gestión centralizada de **plan (`FREE`/`CORE`/`PRO`/`ENTERPRISE`)**, **estado de suscripción**, **acceso ERP/Workspaces (1 clic)**, **notas internas**, **filtros avanzados**, **modal "Gestionar"** y nueva bandeja **"Solicitudes ERP"**. |
| **Selector de tablas BI (`Mod16`)** | Listaba `demo_items` y `demo_o2c_flows`. | **Limpiado.** Solo vistas semánticas reales y `bp_master`. |
| **SIFEN v150** | Aritmética exacta `ErpDecimal`, `iAfecIVA 1..4`, `<gActEco>`, `<gPaConEIni>`, `<gCuotas>`, `<gCamDEAsoc>`, KuDE 80mm. | **Estable y seguro.** Se mantiene estrictamente en `FISCAL_MODE=OFFLINE_VALIDATED` (sin transmisiones salientes a DNIT). |

---

## 2. Flujo Real de Acceso para Alpha Testers (Sin Demos)

1. El usuario **crea su cuenta** o **inicia sesión** con **Sitto ID** (`/acceso`).
2. Por defecto inicia en **Plan `FREE`** con acceso a **Sitto Workspaces** y `erp_access_enabled = FALSE`.
3. Al intentar ingresar a **`/erp`**, **`/erp/gate`**, **`/erp/pos`** o **`/erp/accounting/tax-close`**, si aún no tiene acceso aprobado, se muestra **`ErpAccessRequestView`** para que **solicite explícitamente** el acceso a Sitto ERP (razón social, RUC opcional validado con Módulo 11, tamaño de equipo, plan deseado y notas).
4. La solicitud se persiste en `iam_erp_access_requests` (`status = 'PENDING'`).
5. Desde el **Panel Administrativo Local (`/admin`)**:
   - Pestaña **Solicitudes ERP**: revisar datos, elegir plan (`CORE`, `PRO`, `ENTERPRISE` o `FREE` con ERP Alpha) y pulsar **Aprobar acceso ERP** o **Rechazar**.
   - Pestaña **Usuarios y Suscripciones**: ajustar en cualquier momento plan, estado de suscripción, toggle **ERP: Activo / Bloqueado**, toggle **WS: Activo / Bloqueado**, nombre, rol y notas internas.
6. Una vez aprobado, el usuario vuelve a `/erp` (o pulsa **Verificar aprobación**), accede al **Gate de Empresa** (`/erp/gate`) y crea o selecciona su **sociedad real** (`POST /api/v1/admin/companies`).
7. Desde ese momento opera los 16 módulos ERP (`Core MiPyME` o `Avanzado`), Caja PDV y Portal Contador RG 90 con datos reales aislados por `company_id`.

---

## 3. Hallazgos de Seguimiento Antes de Producción Beta (No Bloqueantes)

- **Hardening `POS` `bpCode` por defecto**: en `ErpPosTerminalPage.tsx`, la venta contado actualmente envía `bpCode: 'C-IND-SUR'` si no se selecciona cliente; antes de abrir a clientes reales conviene obligar a elegir o crear un cliente `Consumidor Final / Innominado` existente en `bp_master` de cada sociedad.
- **Migraciones SQL explícitas**: `iam_erp_access_requests` se auto-crea idempotente en `ensureErpAccessRequestsSchema()`, pero se recomienda incluir el `CREATE TABLE` en el script de migración versionado de Supabase en la próxima ventana de DB.
- **SIFEN Producción / Test**: `FISCAL_MODE` debe permanecer en `OFFLINE_VALIDATED` hasta contar con certificado digital real `.p12`, CSC oficial DNIT y aprobación explícita para pruebas controladas en `ekuatia-test`.

---

## 4. Checklist de Despliegue (Vercel / Supabase)

- Confirmar en Vercel que **NO** exista `SITTO_DEMO_ENABLED=true` ni `SITTO_LOCAL_DEMO_ENABLED=true`.
- Confirmar en Vercel que `VERCEL=1` mantiene bloqueados `/admin` y `/api/v1/admin/global/**` (uso exclusivo local con `SITTO_CONNECT_ADMIN_KEY`).
- Confirmar `NEXT_PUBLIC_SITTO_ERP_ENABLED=true` **únicamente** cuando quieras exponer `/erp` en producción a los Alpha Testers aprobados.
- Confirmar `FISCAL_MODE=OFFLINE_VALIDATED`.
