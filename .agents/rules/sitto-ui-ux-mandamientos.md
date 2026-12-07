---
trigger: always_on
description: Mandamientos oficiales de dirección gráfica UI y experiencia UX de Sitto para cualquier agente de IA.
---

# Mandamientos UI / UX de Sitto (Precision Studio v4.0)

Basados en `DESIGN.md`, `docs/external/graphic-references/`, Google AI Studio y GitHub. Aplica estas 10 reglas de oro en cada componente nuevo o modificado:

1. **Solo Dark Mode y White/Light Mode:** Usa exclusivamente tokens CSS `var(--studio-canvas)`, `var(--studio-rail)`, `var(--studio-surface)`, `var(--studio-elevated)`, `var(--studio-border)`, `var(--studio-ink)`, `var(--studio-body)` y `var(--studio-muted)` para que toda interfaz conmute limpiamente entre **Obsidian Dark (`#090A0C`)** y **Crisp Light (`#FFFFFF`)**. Prohibido crear selectores de estilos o temas alternativos.
2. **Neutralidad Puro + Acento Quirúrgico (<10%):** La interfaz descansa sobre grises neutros limpios (sin tintes azulados ni neón violeta). Reserva **Electric Moss (`#6E8B14`)** para CTAs primarios, **Lime Pulse (`#B4D927`)** para puntos de datos/activos sobre oscuro y **Deep Cypress Emerald (`#143D2E`)** para acentos de marca.
3. **Sin Eyebrows sobre Encabezados:** Nunca coloques una etiqueta, píldora o texto pequeño encima de un `H1`, `H2` o `H3`. El título principal lleva todo el protagonismo.
4. **Sin Texto en Gradiente ni Emojis Decorativos:** La jerarquía tipográfica viene del peso (`600`/`700`), tamaño y tracking (`-0.03em` a `-0.035em`). Usa siempre iconos `lucide-react` con trazo consistente en lugar de emojis.
5. **Bordes Hairline `1px` sobre Cajas Limpias:** Prohibido añadir barras gruesas de color en un solo costado (`border-l-4 border-...`) sobre tarjetas redondeadas. Usa bordes completos de `1px`, fondos ligeramente elevados o chips discretos dentro del encabezado de tarjeta.
6. **Datos Numéricos Tabulares (`tabular-nums`):** Todo monto en Guaraníes (`PYG`), `USD`, porcentaje, fecha, hora y contador de tabla debe usar `tabular-nums`. Los códigos (`RSV-`, `ALPHA-PY`, RUC, hashes) usan fuente mono `--font-sitto-mono`.
7. **Claridad por Mínima Fricción (UX Paraguaya):** Nombres de acción explícitos ("Confirmar reserva con Sitto Wallet", "Registrar Check-out", "Crear cuenta"), mensajes de error claros que explican causa + recuperación, sin jerga innecesaria ni campos escondidos.
8. **Separación de Soluciones:** Nunca mezcles módulos de `Sitto ERP` (`/erp`) dentro de `/workspaces` ni menciones `Sitto Wallet` / espacios dentro de `/erp`.
9. **Accesibilidad & Móvil Primero:** Contraste WCAG AA (≥4.5:1 texto, ≥3:1 títulos), `focus-visible` marcado en Electric Moss, controles táctiles cómodos (`min-h-[40px]`), sin overflow horizontal en `375px` y respeto a `prefers-reduced-motion`.
10. **Densidad Proporcional al Modo:**
    - *Landing / Home (`Persuade`)*: Espacio negativo amplio, un foco visual interactivo a la vez, tarjetas editoriales con fotografía o diagramas `1px`.
    - *App (`Operate`)*: Vistas intercambiables (Tarjetas / Kanban / Tabla / Mapa), filtros claros en una línea y formularios progresivos sin modales redundantes.

## Checklist Rápido Antes de Entregar UI
- [ ] ¿Se ve impecable tanto en Obsidian Dark como en Crisp Light?
- [ ] ¿Eliminé todos los eyebrows sobre `H1/H2/H3`, emojis como iconos y textos en gradiente?
- [ ] ¿Los montos en `Gs.` y columnas numéricas tienen `tabular-nums`?
- [ ] ¿Todos los enlaces, botones y selects tienen `aria-label` o `<label>` accesible y estado disabled/loading?
- [ ] ¿Corrí `npx tsc --noEmit`, `npm run lint` y el build sin errores?
