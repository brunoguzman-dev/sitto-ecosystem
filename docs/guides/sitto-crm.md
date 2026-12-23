# Documentación Pública de Sitto CRM

**Sitto CRM (`/crm`)** es la herramienta comercial dedicada para ordenar consultas, prospectos, oportunidades y agenda de seguimiento de tu negocio. Funciona de manera ágil desde cualquier celular o computadora, sin obligarte a cargar datos contables desde el primer contacto.

---

## 1. Acceso protegido y conectado a tu empresa

Al igual que Sitto ERP, **Sitto CRM** opera bajo la arquitectura de **acceso 1 a 1 del [Portal Gate](/erp/gate)**:

1. Tu cuenta de **Centro ID** valida automáticamente tu **`@usuario` (handle)**.
2. Ingresás mediante **Código de Empresa + Credencial** para asegurar que los prospectos, clientes y métricas comerciales pertenezcan exclusivamente a esa sociedad.
3. Si necesitás operar otra empresa distinta, cerrás la sesión empresarial actual en el Gate e ingresás a la siguiente.

> Para conocer todo el flujo paso a paso, consultá la [guía de Arquitectura de Acceso (Gate) y Privacidad](/docs/guides/acceso-gate-y-privacidad).

---

## 2. Segmentación Empresa / Usuario desde el registro

Para ofrecer métricas y flujos acordes a cada realidad, al crear una cuenta en **Centro ID** (tanto por formulario tradicional como al completar tu ingreso con **Google**), Sitto te consulta de forma rápida en qué segmento operás:

| Segmento | Datos solicitados | Para qué se utiliza |
| :--- | :--- | :--- |
| **Empresa** | Nombre comercial o de empresa, rubro (comercio, servicios, tecnología, gastronomía, industria, salud/educación u otro), tamaño de equipo, ciudad y objetivo principal. | Adapta la experiencia comercial del CRM/ERP y alimenta estadísticas claras de negocio sin pasos innecesarios. |
| **Usuario** | Ocupación o área de trabajo y objetivo principal en Sitto. | Personaliza la bienvenida, guías sugeridas y accesos iniciales según tu forma de trabajar. |

Esta segmentación pide solo lo esencial y se configura en menos de un minuto.

---

## 3. Submódulos principales de Sitto CRM

### 3.1 Gestión de Contactos y Cuentas (`/crm/leads` y `/crm/contacts`)

Pensado para que ningún interesado se pierda por falta de datos fiscales en la primera llamada:

- **Prospectos sin fricción (`/crm/leads`):** desde cualquier pantalla del CRM podés abrir el botón **+ Nuevo** y registrar un prospecto en segundos con nombre, teléfono o correo, origen de la consulta y una nota breve — **sin exigir RUC ni dirección fiscal** al empezar.
- **Calificación inteligente:** cuando el prospecto avanza a una negociación formal, lo calificás cargando su documento (`RUC`, `CI` o `Innominado`). El sistema valida automáticamente el dígito verificador **Módulo 11** en documentos paraguayos.
- **Contactos y Empresas (`/crm/contacts`):** directorio ordenado de tus cuentas activas y clientes ya convertidos, con acceso rápido a sus datos de contacto y situación fiscal.

### 3.2 Embudo de Ventas / Pipeline (`/crm`)

Visualizá en un solo vistazo en qué etapa está cada negocio y cuánto dinero hay en juego:

- **Tablero Kanban por etapas:** organizá cada oportunidad desde el primer contacto hasta el cierre (**Nuevo · Calificado · Propuesta · Negociación · Ganado · Perdido**).
- **Carga incremental inteligente:** cada columna muestra un lote inicial ágil con botón **"Mostrar más"** para evitar listas interminables y mantener la velocidad incluso con cientos de oportunidades.
- **Panel lateral (*Side-Peek*):** al tocar cualquier tarjeta se abre un resumen lateral con monto estimado, responsable, etapa, origen y acciones rápidas, sin sacarte del tablero.
- **Puente comercial directo a ERP:** cuando ganás una oportunidad, podés convertirla en presupuesto dentro de **Sitto ERP** conservando la trazabilidad de origen (`source_opportunity_id`), sin volver a tipear los datos del cliente.

### 3.3 Atención, Agenda y Seguimiento (`/crm/activities` y `/crm/insights`)

Vender bien depende del seguimiento oportuno:

- **Agenda con semáforo de prioridad (`/crm/activities`):** clasifica automáticamente tus llamadas, reuniones, demos y seguimientos en tres estados claros:
  - **Vencida:** pasó la fecha acordada; requiere contacto inmediato.
  - **Hoy:** compromisos agendados para la jornada actual.
  - **Próxima:** tareas programadas para los días siguientes.
- **Resultados e Insights (`/crm/insights`):** resumen visual de conversión por etapa, valor total en embudo, oportunidades ganadas vs. perdidas y desempeño por origen de prospecto.
- **Ajustes CRM (`/crm/settings`):** configuración rápida del tablero, parámetros del equipo comercial y preferencias operativas.

---

## 4. Enfoque UI Mobile First y Privacidad por defecto

### Diseñado primero para pantallas móviles (`375px`+)

El equipo comercial trabaja en la calle, visitas a clientes y mostrador. Por eso Sitto CRM prioriza el celular:

- **Barra inferior fija para una mano:** navegación inmediata entre **Pipeline · Prospectos · Agenda · Contactos**, sin depender de menús laterales en pantallas chicas.
- **Cambio de etapa por chips táctiles:** en móvil reemplazamos el arrastre horizontal complejo por selectores de etapa simples y botones amplios (`min-h-[40px]`).
- **Captura rápida desde cualquier vista:** el botón **Nuevo prospecto** abre un cajón limpio adaptado a la pantalla del teléfono.

### Privacidad por defecto

- **Datos privados resguardados:** en **Centro ID**, el correo electrónico, teléfono personal, zona y horario de cada vendedor permanecen ocultos por defecto hasta que cada usuario decida compartirlos.
- **Separación estricta entre empresas:** gracias al acceso **1 a 1** del Portal Gate, las carteras de clientes y prospectos quedan completamente aisladas por sociedad y por permisos de rol (`SALES_REP`, `SALES_LEAD`, `GENERAL_MANAGER`, `OWNER_ADMIN`).

---

## Canales oficiales y recursos

- [Arquitectura de Acceso (Portal Gate), Centro ID y Privacidad](/docs/guides/acceso-gate-y-privacidad)
- [Guía práctica para Vendedores y Jefes Comerciales](/docs/guides/equipo-comercial-crm)
- [Documentación Pública de Sitto ERP](/docs/guides/sitto-erp)
- **Soporte:** `sittoadministracion@gmail.com` · Instagram `@sitto.py` · [LinkedIn Sitto Paraguay](https://www.linkedin.com/in/sittoparaguay)
