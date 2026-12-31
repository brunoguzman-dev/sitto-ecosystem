# Arquitectura de Acceso (Portal Gate), Centro ID y Privacidad

En **Sitto Ecosystems**, tu cuenta personal y el acceso a los datos internos de cada empresa están separados por diseño. Esta guía explica en lenguaje simple cómo ingresás sin mezclar información entre negocios y cómo cuidamos tu privacidad desde el primer día.

---

## 1. Dos niveles claros: Centro ID y Portal Gate

Para trabajar con orden y seguridad, Sitto divide el ingreso en dos pasos bien definidos:

| Capa | Qué hace | Qué te pide |
| :--- | :--- | :--- |
| **Centro ID** (`/id` y `/acceso`) | Es tu identidad única en todo el ecosistema Sitto. Provee automáticamente tu `@usuario` (handle) y verifica quién sos. | Tu correo electrónico o `@usuario` y contraseña (o ingreso con Google). |
| **Portal Gate** (`/erp/gate`) | Es la puerta de entrada dedicada e independiente para operar dentro de **Sitto ERP** y **Sitto CRM**. | **Código de Empresa** + tu **Credencial ERP** asignada o configurada para esa sociedad. |

> **Centro ID no guarda secretos internos de tu empresa, y el Portal Gate no cambia tu perfil personal.** Cada uno cumple una función concreta.

---

## 2. Cómo provee Centro ID tu identidad (`@usuario`)

Cuando iniciás sesión en Sitto con tu cuenta de **Centro ID**:

1. El sistema reconoce automáticamente tu **`@usuario` (handle)** y verifica que tu cuenta esté activa.
2. Si creaste tu cuenta mediante **Google** y todavía no definiste una contraseña propia de Centro ID, el Portal Gate te guía en pantalla para crearla una sola vez antes de habilitar módulos empresariales.
3. Si tu plan personal es **Free**, igual podés operar en el ERP o CRM cuando el administrador de una empresa vigente te invita como colaborador.

---

## 3. Cómo funciona el ingreso por Portal Gate

El Portal Gate valida tres elementos en conjunto en el servidor antes de abrir cualquier pantalla de negocio:

1. **Tu identidad activa de Centro ID** (`@usuario`).
2. **El Código de Empresa** exacto de la organización a la que querés entrar (por ejemplo: `SITTO-GRAN-ASUNCION`).
3. **Tu Credencial ERP personal** vinculada a esa sociedad.

### Primer ingreso según tu rol

- **Si sos quien creó la empresa:** al ingresar por primera vez en el Gate, el sistema verifica tu titularidad y te pide registrar tu **Credencial ERP dedicada** (mínimo 8 caracteres, distinta de tu contraseña de Centro ID). Desde el siguiente acceso entrás con Código de Empresa + esa credencial.
- **Si sos colaborador invitado:** el administrador de la empresa te entrega el Código de Empresa y tu credencial inicial (o te pide definir la tuya propia en el primer ingreso).

### Validación continua de pertenencia y límites por plan

Cada vez que ingresás o realizás operaciones, el backend verifica que tu membresía en esa empresa siga **activa** y coincide con tu `session_epoch`. Si un colaborador es desvinculado o cambia su rol en la empresa, el acceso queda bloqueado o actualizado de inmediato sin esperar a que expire un token antiguo.

La creación de empresas propias desde Centro ID sigue estos cupos según tu plan activo:

| Plan | Empresas incluidas | Precio mensual referencial |
| :--- | :--- | :--- |
| **Free** | 0 propias (podés operar como invitado) | `Gs. 0` |
| **Core** | Hasta **1 empresa** | `Gs. 55.000 / mes` |
| **Pro** | Hasta **2 empresas** | `Gs. 85.000 / mes` |
| **Enterprise** | **3 o más empresas** (escalable) | `Gs. 125.000 / mes` |

---

## 4. Regla de acceso 1 a 1 por sesión

En **Sitto ERP** y **Sitto CRM**, **solo podés tener una única empresa abierta por sesión**.

- Cuando ingresás a `MI-EMPRESA-A`, toda la navegación, facturas, clientes, prospectos y saldos que ves pertenecen exclusivamente a `MI-EMPRESA-A`.
- No existe mezcla ni cambio silencioso entre empresas dentro de una misma sesión activa.
- Si trabajás con más de una sociedad (por ejemplo, como dueño de dos comercios o contador externo) y necesitás pasar a `MI-EMPRESA-B`:
  1. Abrí el **Portal Gate** (`/erp/gate`).
  2. Hacé clic en **Cerrar sesión de `MI-EMPRESA-A`**.
  3. Ingresá el **Código de Empresa** y la **Credencial ERP** correspondientes a `MI-EMPRESA-B`.

Esta regla previene errores humanos críticos como facturar con el timbrado equivocado o cargar un prospecto en la empresa incorrecta.

---

## 5. Privacidad por defecto en Centro ID

En **Centro ID (`/id`)**, tu información sensible nace **oculta por defecto**. Sitto no expone datos privados de contacto ni detalles personales salvo que vos lo habilites explícitamente.

| Dato del perfil | Estado por defecto | Dónde se ajusta |
| :--- | :--- | :--- |
| **`@usuario` (handle), nombre visible, foto de perfil, biografía y rol** | **Público** | Centro ID (`/id`) — Perfil |
| **Correo electrónico y teléfono** | **Ocultos** | Centro ID (`/id`) — Privacidad |
| **Zona operativa y horario habitual** | **Ocultos** | Centro ID (`/id`) — Privacidad |
| **Datos de facturación ante administradores** | **Ocultos** | Centro ID (`/id`) — Privacidad |

Además, podés limitar el historial visible, controlar sesiones activas por dispositivo y navegador, y revocar accesos cuando lo necesites.

---

## 6. Experiencia Mobile First

Tanto el **Portal Gate** como **Sitto ERP** y **Sitto CRM** están diseñados con prioridad móvil (*Mobile First* desde `375px`):

- **Botones táctiles cómodos (`40px`+):** campos claros, interruptores accesibles y lectura nítida tanto en modo claro como en modo oscuro.
- **Barras de navegación pensadas para el pulgar:** accesos rápidos inferiores en celular para moverte sin tapar la pantalla ni depender de menús complejos.
- **Cero saturación:** en pantallas pequeñas se priorizan las acciones urgentes (cargar un prospecto, consultar stock o confirmar un cobro) y se ordenan los formularios paso a paso.

---

## Canales oficiales de soporte

Si necesitás ayuda con tu acceso, código de empresa o configuración de cuenta, escribinos por los canales oficiales de Sitto:

- **Correo:** `sittoadministracion@gmail.com`
- **Instagram:** `@sitto.py`
- **LinkedIn:** [Sitto Paraguay](https://www.linkedin.com/in/sittoparaguay)
