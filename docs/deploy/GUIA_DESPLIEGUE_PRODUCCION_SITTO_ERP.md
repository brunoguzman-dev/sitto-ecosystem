# Guía de Despliegue y Operación — Sitto Ecosystem (`v0.1.0-alpha.1`)

Guía alineada con la arquitectura vigente del repositorio (Next.js 14 + PostgreSQL 17+ mediante `pg` y scripts SQL idempotentes en `prisma/*.sql`).

> **Importante — Estado Alpha:** Antes de exponer Sitto ERP a usuarios externos en Internet público, deben completarse los puntos de endurecimiento de seguridad de la **Etapa 1** descritos en [REFACTORING_ROADMAP.md](../architecture/REFACTORING_ROADMAP.md) (eliminación de spoofing por headers/query y migración de tokens Gate/IAM a almacenamiento 100% persistente).

---

## 1. Arquitectura de Bases de Datos Requerida (PostgreSQL 17+)

El sistema utiliza **6 bases lógicas** configuradas vía variables de entorno (`.env.example`):

| Variable | Base por Defecto (`:54322`) | Scripts SQL (`prisma/`) |
| :--- | :--- | :--- |
| `IAM_DATABASE_URL` | `sitto_iam_db` | `sitto_iam_schema.sql` |
| `WORKSPACES_DATABASE_URL` | `sitto_workspaces_db` | `sitto_workspaces_schema.sql` |
| `ERP_GATE_DATABASE_URL` | `sitto_erp_db` | `sitto_erp_auth_gate.sql` |
| `GATE00_DATABASE_URL` | `sitto_erp_gate00` | `erp_core_gate00.sql` |
| `MOD01_DATABASE_URL` | `sitto_erp_mod01_db` | `erp_mod01_administration.sql` |
| `MOD02_DATABASE_URL` | `sitto_erp_mod02_db` | `erp_mod02_finance.sql` .. `erp_mod18_sprint6_py_hr_bi.sql` (16 scripts) |

> Para desarrollo local en macOS con **OrbStack**, PostgreSQL 17 corre en `127.0.0.1:54322`. En nube (Supabase, RDS, Cloud SQL o Railway), configurar `PGSSL_MODE=require` (o `verify-full` + `PGSSL_CA`) y límites bajos por instancia serverless (`PG_POOL_MAX=5`, `PG_POOL_MAX_GATE00=5`).

---

## 2. Variables de Entorno Críticas (`.env.example`)

Copiar `.env.example` a `.env.local` en local o cargar en el gestor de secretos del proveedor cloud:

```bash
NEXT_PUBLIC_APP_URL=https://tu-dominio.com

# Bases PostgreSQL
IAM_DATABASE_URL=postgresql://USER:PASS@HOST:5432/sitto_iam_db
WORKSPACES_DATABASE_URL=postgresql://USER:PASS@HOST:5432/sitto_workspaces_db
ERP_GATE_DATABASE_URL=postgresql://USER:PASS@HOST:5432/sitto_erp_db
GATE00_DATABASE_URL=postgresql://USER:PASS@HOST:5432/sitto_erp_gate00
MOD01_DATABASE_URL=postgresql://USER:PASS@HOST:5432/sitto_erp_mod01_db
MOD02_DATABASE_URL=postgresql://USER:PASS@HOST:5432/sitto_erp_mod02_db

PGSSL_MODE=require
PG_POOL_MAX=5
PG_POOL_MAX_GATE00=5

# Modo productivo y fiscal
SITTO_DEMO_ENABLED=false
FISCAL_MODE=OFFLINE_VALIDATED

# Secretos obligatorios en producción (generar con openssl rand -base64 32/48)
SITTO_WS_BACKCHANNEL_SECRET=
SITTO_ERP_BACKCHANNEL_SECRET=
SIFEN_CERT_ENCRYPTION_KEY=
SITTO_PII_ENCRYPTION_KEY=
```

- **`SITTO_DEMO_ENABLED=false`:** bloquea seeding demo automático y exige credenciales en endpoints protegidos.
- **`FISCAL_MODE=OFFLINE_VALIDATED`:** valida XML DE v150, CDC y KuDE localmente sin emitir tráfico saliente hacia servidores de la DNIT.
- **`SIFEN_CERT_ENCRYPTION_KEY`:** obligatoria en producción estricta para la bóveda AES-256-GCM de certificados `.p12`/CSC.

---

## 3. Bootstrap, Seed y Mantenimiento de Esquemas

No utilizar `npx prisma migrate deploy` (el archivo `prisma/schema.prisma` corresponde a un modelo heredado y no refleja las 21 definiciones `.sql` vigentes). Ejecutar los CLIs oficiales en `scripts/`:

```bash
# 1. Crear bases e inicializar los 21 esquemas SQL + RLS
npm run db:bootstrap

# 2. (Opcional en local/QA) Inicializar bases aisladas *_test
npm run db:bootstrap:test

# 3. Verificar estado de tablas y filas
npm run db:status
npm run db:status -- --include-test

# 4. (Opcional) Cargar datos maestros iniciales reales
npm run db:seed:real

# 5. Vaciar completamente todas las tablas operativas (requiere confirmación explícita)
npm run db:clean -- --confirm
```

---

## 4. Compilación y Verificación Pre-Despliegue

Antes de construir o desplegar la imagen/artefacto Next.js:

```bash
npx tsc --noEmit
npm run lint
CI=1 npm test                     # Requiere PostgreSQL test accesible en TEST_*_DATABASE_URL
NODE_ENV=production npm run build
```

### Checklist Post-Deploy

- [ ] `GET /api/v1/health` responde HTTP `200` con `"ok": true`.
- [ ] `GET /api/v1/localization?ruc=80091234-9` valida dígito verificador Módulo 11.
- [ ] Cabeceras de seguridad HTTP activas en respuestas (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, sin `X-Powered-By`).
- [ ] Páginas `/`, `/acceso`, `/erp`, `/erp/gate` y `/workspaces` renderizan en Dark Mode y Crisp Light.
- [ ] `npm run db:status` confirma bases operativas limpias (sin datos demo si `SITTO_DEMO_ENABLED=false`).
