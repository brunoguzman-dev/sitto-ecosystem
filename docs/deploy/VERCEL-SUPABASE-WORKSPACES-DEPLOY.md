# Guía de Despliegue a Producción — Sitto Workspaces (Vercel + Supabase)

Esta guía habilita **Sitto Workspaces + Sitto ID (con Google OAuth2)** en producción sobre **Vercel** y **Supabase PostgreSQL**, dejando **Sitto ERP deshabilitado** (`NEXT_PUBLIC_SITTO_ERP_ENABLED=false`) para pruebas con usuarios reales.

> [!CAUTION]
> **Seguridad de Credenciales**: Antes de abrir la beta a terceros, rotá el `Client Secret` de Google OAuth en Google Cloud Console si fue compartido en un chat o terminal, y **nunca** subas `.env.local` ni secretos reales a GitHub.

---

## 1. Qué subir a GitHub

Asegurate de que `.env.local` permanezca ignorado (ya está en `.gitignore`) y verificá antes de commitear:

```bash
git status
```

Debés subir únicamente código fuente, migraciones SQL, tests y documentación (`src/`, `prisma/`, `scripts/supabase-workspaces-init.mjs`, `docs/deploy/`, `package.json`, `.env.example`, etc.):

```bash
git add .env.example AGENTS.md docs/ package.json prisma/ scripts/ src/ public/ .agents/ .github/
git status   # Confirmar que NO aparece .env.local ni credenciales GOCSPX-
git commit -m "feat(workspaces): OAuth2 Google, adjuntos comprimidos, solicitud Gmail y deploy Vercel+Supabase"
git push origin main
```

---

## 2. Configurar Supabase PostgreSQL (1 sola base `postgres`)

Todas las tablas de Sitto ID (`iam_*`) y Sitto Workspaces (`ws_*`, `wal_*`) comparten sin colisión el esquema `public` de tu base `postgres` en Supabase.

1. Creá un proyecto nuevo en [Supabase](https://supabase.com/dashboard).
2. En **SQL Editor → New Query**, pegá y ejecutá el contenido completo de [supabase-workspaces-init.sql](file:///Users/brguzz/Desktop/sitto-ecosystems/docs/deploy/supabase-workspaces-init.sql).
   - *Alternativa por CLI*: desde tu máquina, ejecutá:
     ```bash
     DATABASE_URL="postgresql://postgres.<ref>:<PASSWORD>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true" npm run db:bootstrap:supabase
     ```
3. Copiá el **Connection String** en **Connect → Connection String → Transaction pooler (puerto `6543`)**.
   - Si usás Transaction Pooler en Serverless, el formato típico es:
     `postgresql://postgres.<project_ref>:<PASSWORD>@aws-0-<region>.pooler.supabase.com:6543/postgres`

---

## 3. Configurar Google Cloud Console (OAuth 2.0)

En [Google Cloud Console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials), abrí tu cliente OAuth 2.0 (`GOOGLE_CLIENT_ID`):

1. **Authorized JavaScript origins**:
   - `http://localhost:3000`
   - `https://<tu-proyecto>.vercel.app` (y tu dominio propio si usás uno)
2. **Authorized redirect URIs**:
   - `http://localhost:3000/api/v1/iam/google/callback`
   - `https://<tu-proyecto>.vercel.app/api/v1/iam/google/callback`
3. Guardá los cambios y, si vas a rotar el secreto, generá un nuevo Client Secret en esa misma pantalla antes de cargarlo en Vercel.

---

## 4. Variables de Entorno en Vercel

Importá el repositorio en [Vercel](https://vercel.com/new) y cargá estas variables en **Settings → Environment Variables** (para **Production** y opcionalmente **Preview**):

### App & Feature Flags (Solo Workspaces esta semana)
| Variable | Valor recomendado |
| :--- | :--- |
| `NEXT_PUBLIC_APP_URL` | `https://<tu-proyecto>.vercel.app` |
| `NEXT_PUBLIC_SITTO_ERP_ENABLED` | `false` |
| `SITTO_DEMO_ENABLED` | `false` |
| `FISCAL_MODE` | `OFFLINE_VALIDATED` |
| `SITTO_SPACES_ENABLED` | `false` |
| `SITTO_WALLET_ENABLED` | `false` |
| `SITTO_MARKETPLACE_ENABLED` | `false` |
| `SITTO_PAYMENTS_GATEWAY_ENABLED` | `false` |

### Base de Datos Supabase (1 sola BD)
| Variable | Valor recomendado |
| :--- | :--- |
| `DATABASE_URL` | Tu URI de Supabase Transaction Pooler (puerto `6543`) |
| `IAM_DATABASE_URL` | La misma URI de Supabase (`DATABASE_URL`) |
| `WORKSPACES_DATABASE_URL` | La misma URI de Supabase (`DATABASE_URL`) |
| `PGSSL_MODE` | `require` |
| `PG_POOL_MAX` | `5` |
| `PG_STATEMENT_TIMEOUT_MS` | `5000` |

### Google OAuth2
| Variable | Valor recomendado |
| :--- | :--- |
| `GOOGLE_CLIENT_ID` | Tu Client ID de Google (`...apps.googleusercontent.com`) |
| `GOOGLE_CLIENT_SECRET` | Tu Client Secret de Google (rotado) |

### Secretos Criptográficos Obligatorios (mínimo 32 bytes)
Generá 4 valores distintos ejecutando `openssl rand -base64 36`:

- `SITTO_WS_BACKCHANNEL_SECRET`
- `SITTO_ERP_BACKCHANNEL_SECRET`
- `SIFEN_CERT_ENCRYPTION_KEY`
- `SITTO_PII_ENCRYPTION_KEY`

> Luego hacé clic en **Deploy** (o **Redeploy** si agregaste variables después del primer build).

---

## 5. Checklist de Pruebas para Testers & Administración de Suscripciones

1. **Acceso y Google OAuth2**:
   - Ingresar a `/acceso` -> probar `Continuar con Google` y creación de cuenta por correo.
   - Confirmar que `/erp` y `/erp/gate` muestran *"Sitto ERP se habilita en la siguiente etapa"* sin errores 500.
2. **Workspaces, Kanban y Adjuntos Comprimidos**:
   - Crear proyecto, confirmar que `+ Añadir tarea` aparece al fondo de cada columna Kanban.
   - Subir una imagen o PDF desde el drawer de tarea y validar optimización/descarga inline.
3. **Solicitudes de Suscripción (`sittoadministracion@gmail.com`)**:
   - Al superar cupo de proyectos (3 en FREE) o asientos (5 en FREE), o desde **Asientos y Suscripción** / **Sitto ID → Plan y Suscripciones**, confirmar que el botón abre Gmail hacia `sittoadministracion@gmail.com` con asunto `Subcripcion - ...` y los IDs (`org_id`, `sitto_account_id`, `@handle`, correo).
4. **Habilitar / cambiar suscripción de un tester en Supabase**:
   - Usando `scripts/ws-subscription-admin.mjs`:
     ```bash
     WORKSPACES_DATABASE_URL="postgresql://..." npm run ws:sub -- --org-id=<ORG_UUID> --plan=PRO --seats=50 --max-projects=40 --chat-ref="MAIL-001" --notes="Aprobado por correo"
     ```
   - O ejecutando directo en **Supabase SQL Editor**:
     ```sql
     UPDATE ws_org_subscriptions
     SET plan_code = 'PRO', seat_limit = 50, max_projects = 40, status = 'ACTIVE', activation_channel = 'CHAT_MANUAL', updated_at = NOW()
     WHERE org_id = '<ORG_UUID>';
     ```
