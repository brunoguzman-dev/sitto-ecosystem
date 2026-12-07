# Sitto Ecosystem (`v0.1.0-alpha.1`)

Ecosistema empresarial integrado para **MiPyMEs, comercios, gastronomía, industrias y equipos en Paraguay**, construido con Next.js 14 (App Router), TypeScript estricto, Tailwind CSS y PostgreSQL 17+.

Se organiza en **tres soluciones desacopladas** sobre identidad única **Sitto ID**:

1. **Sitto Home (`/`)** — Portal de entrada y acceso unificado al ecosistema.
2. **Sitto ID (`/acceso`, `/erp/gate`, `/gate`)** — Autenticación por credenciales (`@handle` o email + contraseña), gestión de organizaciones, roles y sesiones en PostgreSQL.
3. **Sitto ERP (`/erp`)** — Monolito modular de **16 módulos raíz en navegación** (con **Punto de Venta / Caja** embebido bajo Ventas en `/erp/sales/invoices-with-payment`) más motor de localización fiscal Paraguay (`PY_SIFEN` offline, RUC Módulo 11, Timbrados, Form. 120, RG 90, IPS/MTESS).
4. **Sitto Workspaces (`/workspaces`)** — Panel ágil, proyectos/Kanban, equipos/modalidad, catálogo y mapa de espacios aliados (4 categorías: `Coworkings`, `Oficinas Privadas`, `Cafeterías`, `Otros`), reservas QR/PIN, walk-in cafeterías y **Sitto Wallet** dual.

---

## Mapa del Repositorio

```text
├── prisma/                       # 21 scripts SQL activos por base + schema.prisma/rls_policies.sql heredados
├── public/                       # Manifiesto PWA (manifest.json), Service Worker (sw.js) e íconos/assets
├── scripts/                      # CLIs de ciclo de vida PostgreSQL (bootstrap, audit, reset, seed)
├── src/
│   ├── app/                      # Páginas App Router (/, /acceso, /erp, /erp/gate, /workspaces) y 403 API Routes (/api/v1/*)
│   ├── components/               # UI modular por dominio (home, auth, erp/mod01..16, workspaces, studio, common)
│   ├── data/                     # Catálogos base y red inicial de espacios en Asunción y Central
│   ├── domain/                   # Reglas de dominio, máquina de estados, micromódulos y pruebas SSR
│   ├── erp/                      # Kernel ERP (ErpDecimal, ObjType, motores core, Auth Gate, sidebar, drivers)
│   ├── iam/                      # Proveedor de identidad Sitto ID (PG + crypto PBKDF2/ES256/TOTP + motor in-memory)
│   ├── lib/                      # Catálogo normativo Paraguay 2026, validación fiscal, demo guard, helpers PG/SSL
│   ├── modules/                  # Servicios de negocio PostgreSQL por módulo (mod01..17, workspaces) + legacy
│   ├── store/                    # Estado cliente Zustand (useSittoOpsStore)
│   └── types/                    # Tipos globales operativos
└── docs/                         # Documentación técnica y estratégica ordenada (metodología 5S)
    ├── README.md                 # Índice maestro de documentación
    ├── architecture/             # Arquitectura técnica, topología DB y roadmap de refactoring (2 etapas)
    ├── specs/                    # Catálogo técnico de módulos, APIs, tablas SQL y pruebas
    ├── deploy/                   # Guía de despliegue y operación en producción / OrbStack
    ├── srs/                      # Especificación de Requisitos de Software (SRS)
    ├── negocio/                  # Documentación de negocio (Golden Circle, Lean Canvas)
    └── external/                 # Material externo excluido de Git (.gitignore): DocumentacionSifen y graphic-references
```

---

## Requisitos Locales y Arranque

- **Node.js** `20+` y `npm`
- **PostgreSQL** `17+` ejecutándose en local / **OrbStack** (puerto por defecto `54322`) con **6 bases lógicas** (y sus 6 pares aislados `*_test` para Vitest):

| Base Operativa | Base de Tests (`*_test`) | Variable `.env.local` | Rol Principal |
| :--- | :--- | :--- | :--- |
| `sitto_iam_db` | `sitto_iam_test` | `IAM_DATABASE_URL` | Sitto ID, sesiones `HttpOnly`, perfiles, organizaciones e invitaciones |
| `sitto_workspaces_db` | `sitto_workspaces_test` | `WORKSPACES_DATABASE_URL` | Proyectos, Kanban, espacios aliados, reservas QR/PIN, walk-in y Sitto Wallet |
| `sitto_erp_db` | `sitto_erp_gate_test` | `ERP_GATE_DATABASE_URL` | Registro de empresas y políticas de acceso del Gate ERP |
| `sitto_erp_gate00` | `sitto_erp_gate00_test` | `GATE00_DATABASE_URL` | Esquema núcleo Gate 00 (auditoría, outbox, workflows, secuencias) |
| `sitto_erp_mod01_db` | `sitto_erp_mod01_test` | `MOD01_DATABASE_URL` | Gestión/Administración ERP, timbrados DNIT, autorización y PII |
| `sitto_erp_mod02_db` | `sitto_erp_mod02_test` | `MOD02_DATABASE_URL` | Operación ERP (`Mod 02–16` + `SIFEN` + `Sprint 6 HR/BI` en 16 scripts SQL) |

### Puesta en marcha

1. **Variables de entorno:**
   ```bash
   cp .env.example .env.local
   ```
   Configurar credenciales PostgreSQL y secretos (`SITTO_WS_BACKCHANNEL_SECRET`, `SITTO_ERP_BACKCHANNEL_SECRET`, `SIFEN_CERT_ENCRYPTION_KEY`) en `.env.local`.

2. **Instalación y bootstrap de esquemas:**
   ```bash
   npm install
   npm run db:bootstrap
   npm run db:bootstrap:test
   ```

3. **Seed inicial (opcional según necesidad de datos base) y estado de bases:**
   ```bash
   npm run db:status
   npm run db:seed:real    # Opcional: datos base reales de arranque
   ```

4. **Servidor de desarrollo:**
   ```bash
   npm run dev
   ```
   Disponible en [http://localhost:3000](http://localhost:3000).

---

## Comandos de Verificación y Base de Datos

```bash
# Calidad de código y compilación
npx tsc --noEmit               # Verificación estricta TypeScript
npm run lint                   # ESLint (next/core-web-vitals)
CI=1 npm test                  # Suite Vitest (54 archivos; requiere PostgreSQL test activo en :54322)
NODE_ENV=production npm run build

# Gestión PostgreSQL (scripts/)
npm run db:bootstrap           # Crea e inicializa esquemas en las 6 bases operativas
npm run db:bootstrap:test      # Crea e inicializa esquemas en las 6 bases *_test
npm run db:status              # Audita tablas y filas en prod (-- --include-test incluye test)
npm run db:clean -- --confirm  # Vacía tablas operativas (TRUNCATE RESTART IDENTITY CASCADE)
npm run demo:seed              # Carga sociedad demo "Grupo Industrial Sur S.A." en mod02
```

---

## Documentación Técnica

- [Índice Maestro (`docs/README.md`)](docs/README.md)
- [Arquitectura Técnica del Sistema](docs/architecture/ARQUITECTURA_TECNICA.md)
- [Catálogo Técnico de Módulos y APIs](docs/specs/MODULOS_CATALOGO_TECNICO.md)
- [Roadmap de Refactoring (2 Etapas) y Estándares Git](docs/architecture/REFACTORING_ROADMAP.md)
- [Guía de Despliegue y Operación](docs/deploy/GUIA_DESPLIEGUE_PRODUCCION_SITTO_ERP.md)
- [Especificación de Requisitos de Software (SRS)](docs/srs/GOB_02_SRS_20261025_REV1.0.md)
