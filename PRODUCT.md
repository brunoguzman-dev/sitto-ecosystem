# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Objective / Why

Facilitar a las micro, pequeñas y medianas empresas (MiPyMEs) en Paraguay acceso ágil a dos soluciones tecnológicas independientes: **Sitto ERP** (`/erp`, software ERP ágil y trazable para MiPyMEs) y **Sitto Workspaces** (`/workspaces`, red on-demand de espacios administrada por Sitto con **Coworkings**, **Oficinas Privadas**, **Cafeterías** y **Otros**), apoyada exclusivamente en Workspaces por **Sitto Wallet** como billetera de créditos para equipos.

## Las 2 Soluciones Tecnológicas de la Marca Sitto

### 1. Sitto ERP — Software ERP Ágil para MiPyMEs (`/erp`)
ERP enfocado en MiPyMEs en Paraguay considerando las exigencias reales del mercado, sin rigidez ni curvas complejas de adopción y 100% independiente de Sitto Workspaces y Sitto Wallet.
- **Principios:** Fácil de usar · Ágil de implementar · Accesible · Estándares profesionales.
- **Propósito sobre procesos y recursos clave:** Centralizar · Automatizar · Gestionar · Garantizar trazabilidad.
- **Arquitectura modular gradual (`docs/specs/modules/00..18`):**
  - *Etapa 1 (Core MiPyME):* Motores Core (`00`), Administración (`01`), Finanzas/Costos/Activos (`02`), CRM & Oportunidades (`03`), Ventas O2C (`04`), Compras P2P (`05`), Socios de Negocio 360° (`06`), Bancos/Tesorería (`07`), Inventario/WMS (`08`), Recursos Humanos (`13`), Proyectos & Rentabilidad (`14`), BI/Query Manager/IA (`15`).
  - *Etapa 2 (Avanzado activable bajo demanda):* Recursos & Capacidad (`09`), Producción/BOM (`10`), MRP (`11`), Servicio SLA (`12`) e Integraciones/Localización Fiscal SIFEN (`16`).

### 2. Sitto Workspaces — Accede a tu Workspace Ideal (`/workspaces`)
Plataforma on-demand administrada íntegramente por **Sitto** (no por empresas clientes) donde MiPyMEs y equipos distribuidos en Asunción y Central acceden a espacios y beneficios en 4 categorías: **Coworkings**, **Oficinas Privadas**, **Cafeterías** y **Otros**.
- **Para el Equipo:** Acceso instantáneo a espacios en Central sin papeleo ni registro por ubicación; check-in directo desde la app.
- **Para Administradores de RRHH y Workplace Admins:** Partida consolidada única en lugar de reembolsos individuales, visibilidad del uso por todo el equipo y **escala flexible de asientos por plantilla** (agregar o quitar asientos según crecimiento o modalidad híbrida).
- **Reglas de acceso y comisiones:**
  - **Cafeterías (beneficios walk-in):** Acceso **sin necesidad de Sitto Wallet**, mediante verificación **Check-in y Check-out** en la app.
  - **Reservas en Coworkings, Oficinas Privadas, Cafeterías y Otros:** Toda **reserva** requiere obligatoriamente **Sitto Wallet**.
  - **Comisión interna de red Sitto:** Cálculo del **5% al 18%** (`500` a `1800` bps) gestionado por Sitto en la administración de su red de espacios.

## Sitto Wallet — Billetera Exclusiva de Sitto Workspaces

- **Qué es:** Motor financiero de créditos convertibles en valor real para que HR, líderes y colaboradores administren presupuestos de equipo y reserven espacios dentro de Sitto Workspaces.
- **Separación total del ERP:** Sitto Wallet aplica exclusivamente en Sitto Workspaces. Sitto ERP opera finanzas, bancos, impuestos y contabilidad (`ACCOUNTING_INTERNAL`) de forma 100% autónoma sin billetera ni espacios.

## Users

- **Administrador / Dirección (`ADMIN_CORP`):** Administra Sitto ERP (módulos, finanzas, inventario, compras, ventas, SIFEN) o, por separado en Workspaces, la operación de red Sitto, Sitto Wallet y asientos del equipo.
- **Líder de Equipo (`LIDER_EQUIPO`):** Organiza modalidad L–V, asigna tareas/metas, coordina sesiones y gestiona asientos/reservas del equipo.
- **Colaborador / Personal (`COLABORADOR`):** Ejecuta foco (`WIP=1`), realiza Check-in/Check-out en cafeterías aliadas y redime reservas de espacios.

## Brand Commitments

- **Nombre y Arquitectura de Rutas:** Sitto separa sus dos soluciones independientes en aplicaciones dedicadas unidas por **Sitto Home** (`/`): **Sitto ERP** (`/erp`) y **Sitto Workspaces** (`/workspaces`), con billetera **Sitto Wallet** exclusiva en Workspaces.
- **Identidad Única Desacoplada (`Sitto ID`) y Gate ERP (`/erp/gate`):** `Sitto ID` provee autenticación única (`OAuth 2.1 + OIDC + PKCE`, contraseñas de mínimo 10 caracteres, `@handle` único, Google, Microsoft Entra ID, Atlassian y MFA TOTP RFC 6238) con tokens aislados por audiencia (`aud = sitto-workspaces` vs `aud = sitto-erp-gate`) y cierre de sesión global Back-Channel HMAC-SHA256. Al ingresar a **Sitto ERP**, cada usuario valida su empresa mediante el Gate por Código de Empresa o Token de Invitación con políticas Step-Up Auth, MFA e IP Allowlist.
- **Identidad Visual (Obsidian Dark Studio & Crisp Light — `docs/external/graphic-references/`):** Estética oscura predeterminada *Obsidian Studio* (`#090A0C` canvas / `#0F1114` dual-rail / `#14161A` superficies / `#22262E` bordes hairline) con conmutación instantánea a *Crisp Light* puro (`#FFFFFF` / `#F8F9FA` / `#E5E7EB`), acento Sitto Lima/Oliva (`#B4D927` / `#6E8B14`) y *Deep Cypress Emerald* (`#143D2E`).
- **Principios operativos vigentes:** Zero-Seed al arranque, alta ágil sin bloqueo por RUC con soporte completo de Localización Fiscal Paraguay (`PY_SIFEN` DNIT/SET, RUC Módulo 11, Timbrados, DE v150, KuDE, RG 90 y Tesaka), trazabilidad SHA-256 y cero punto flotante en cálculos financieros (`ErpDecimal`).
