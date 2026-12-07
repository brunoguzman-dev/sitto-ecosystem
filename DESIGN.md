---
name: Sitto 4.0 — Precision Studio (Obsidian Dark & Crisp Light)
description: Sistema gráfico unificado para Sitto Home, Landing Estratégico, Sitto ERP, Sitto Workspaces y Sitto ID basado en docs/external/graphic-references/, Google AI Studio y GitHub. Soporta exclusivamente Obsidian Dark Mode y Crisp Light/White Mode (sin selectores de estilos alternativos).
colors:
  obsidian-canvas: "#090A0C"
  obsidian-rail: "#0F1114"
  obsidian-surface: "#14161A"
  obsidian-elevated: "#1B1E24"
  obsidian-active: "#232833"
  obsidian-border: "#22262E"
  obsidian-border-strong: "#2F3542"
  obsidian-border-active: "#343B49"
  obsidian-ink: "#F4F5F7"
  obsidian-body: "#C6CCD6"
  obsidian-muted: "#8B93A1"
  crisp-canvas: "#F7F8FA"
  crisp-surface: "#FFFFFF"
  crisp-elevated: "#EFF1F4"
  crisp-border: "#E5E7EB"
  crisp-border-strong: "#D1D5DB"
  crisp-ink: "#0E1210"
  crisp-body: "#4B5563"
  crisp-muted: "#6B7280"
  cypress-forest: "#243016"
  cypress-forest-top: "#1B2410"
  cypress-forest-ink: "#D9E2C4"
  cypress-forest-soft: "#EBF1DC"
  electric-moss: "#6E8B14"
  electric-moss-hover: "#556D10"
  electric-moss-ink: "#495F08"
  lime-pulse: "#B4D927"
  lime-soft: "#DDF38B"
  moss-live: "#6E8B14"
  amber-warn: "#B45309"
  crimson-alert: "#B42318"
typography:
  display:
    fontFamily: "var(--font-sitto-sans), -apple-system, BlinkMacSystemFont, \"Plus Jakarta Sans\", sans-serif"
    fontSize: "3.25rem"
    fontWeight: 700
    lineHeight: 1.04
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "var(--font-sitto-sans), -apple-system, BlinkMacSystemFont, \"Plus Jakarta Sans\", sans-serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  body:
    fontFamily: "var(--font-sitto-sans), -apple-system, BlinkMacSystemFont, \"Plus Jakarta Sans\", sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "-0.012em"
  mono:
    fontFamily: "var(--font-sitto-mono), ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.3
rounded:
  chip: "6px"
  control: "10px"
  btn: "12px"
  card: "16px"
  panel: "20px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "48px"
components:
  button-primary:
    backgroundColor: "{colors.electric-moss}"
    textColor: "#FFFFFF"
    rounded: "{rounded.btn}"
    padding: "10px 18px"
  card-studio:
    backgroundColor: "{colors.obsidian-surface}"
    borderColor: "{colors.obsidian-border}"
    textColor: "{colors.obsidian-ink}"
    rounded: "{rounded.card}"
    padding: "20px"
---

# Sitto 4.0 — Precision Studio (Obsidian Dark & Crisp Light)

## 1. Principio Rector de Identidad

Sitto proyecta **precisión empresarial paraguaya con estética moderna de software profesional**. No usa adornos gratuitos, gradientes genéricos violeta/azul ni interfaces recargadas. Cada píxel responde a dos modos visuales oficiales únicamente:

- **Obsidian Dark Mode** (superficies neutras `#090A0C` -> `#0F1114` -> `#14161A` -> `#1B1E24`, texto `#F4F5F7`, bordes hairline `1px #22262E`).
- **Crisp Light / White Mode** (superficies luminosas `#F7F8FA` / `#FFFFFF` -> `#EFF1F4`, texto `#0E1210`, bordes hairline `1px #E5E7EB`).

**Regla de temas:** **Nunca implementar un interruptor entre diseños alternativos.** Solo existe alternancia limpia entre **Dark Mode** y **White/Light Mode** (`html.sitto-dark`).

---

## 2. Firma Cromática Quirúrgica (< 10% del viewport)

- **Electric Moss (`#6E8B14` / hover `#556D10`)**: Botones primarios, focos de navegación, badges de acción y acentos en ambos modos.
- **Lime Pulse (`#B4D927` / `#D5F062`)**: Indicadores activos sobre Obsidian Dark, puntos de estado vivo y series destacadas en gráficos.
- **Deep Cypress Forest (`#243016` / `#1B2410`)**: Ancla institucional de marca (la misma gama oficial del isotipo Sitto), atmósfera sutil en héroes y sellos *Walk-in*.
- **Semánticos armonizados**: Activo/Éxito `#495F08` / `#6E8B14` (`#CBE766` sobre oscuro), Advertencia `#B45309` (ocre cálido), Crítico `#B42318` (carmín terracota).

---

## 3. Tipografía y Numerales

- **UI / Display**: `Plus Jakarta Sans` (`next/font/google`, pesos `400, 500, 600, 700, 800`).
  - Encabezados `H1`: tracking `-0.035em`, interlineado `1.04`–`1.08`, máximo 2 líneas en desktop, sin kickers/eyebrows encima.
  - Cuerpo: `14px`–`17px`, medida controlada `58ch`–`72ch`, interlineado `1.55`.
- **Datos / Códigos**: `JetBrains Mono` únicamente para códigos técnicos (`RSV-`, `ALPHA-PY-1`, `80091234-9`, hashes SHA-256) y `font-variant-numeric: tabular-nums` obligatorio en toda cifra en Guaraníes (`PYG`), `USD`, horas y tablas.

---

## 4. Arquitectura Visual y Patrones Aprobados (`docs/external/graphic-references/` + AI Studio + GitHub)

1. **Separación Estricta de Soluciones**:
   - **Sitto ERP (`/erp`)**: Gestión empresarial autónoma (Finanzas PYG/USD, Compras, Ventas, Inventario, RR. HH., Proyectos ERP, Producción, Fiscal PY). **Cero** mención a Workspaces ni Wallet.
   - **Sitto Workspaces (`/workspaces`)**: Panel Ágil, Proyectos/Kanban, Equipo Híbrido, Red de Espacios (4 categorías: `Coworkings`, `Oficinas Privadas`, `Cafeterías`, `Otros`) y **Sitto Wallet Dual** opcional. **Cero** mención a módulos ERP.
   - **Sitto Home (`/`)**: Launcher limpio del ecosistema dual hacia `/erp`, `/workspaces` y `/acceso` + guía visual interactiva.
2. **Hero Atmosférico + Ventana de Producto (`Kito`, `Proxima`, `Google AI Studio /home`, `GitHub /home`)**:
   - Navbar sticky sobria (`1px` borde inferior, logo + máximo 4 enlaces + toggle Dark/Light + 1 CTA).
   - Titular fuerte sin eyebrow encima + subtítulo concreto + máx. 2 botones principales, seguido inmediatamente por una **ventana interactiva del producto real** conmutando vistas (`ERP`, `Workspaces`, `Kanban & Equipo`, `Wallet`).
3. **Precision Split Card (`331085...`)**:
   - Tarjeta pareada Light/Elevated vs Obsidian Dark para contrastar las dos soluciones autónomas o formulario vs resumen ejecutivo.
4. **Value Comparator & Architectural Specs (`Value Section — Aeye Tech`)**:
   - Cuadrícula sutil de puntos (`.sitto-dot-grid`), 3 bloques técnicos con diagramas geométricos `1px`, tabla `2x2` en `tabular-nums` y comparador interactivo *Antes vs Con Sitto*.
5. **Editorial Space Cards (`Ocamba` / `Lush and green`)**:
   - Tarjetas `rounded-2xl` con fotografía arquitectónica limpia, coordenadas/ubicación discreta, micro-etiqueta de alto contraste y 3 niveles de lectura claros.
6. **Operate Shell (`Unique`, `Design Lab`, `Spark Pixel`, `Modulix`, `Findexa`, `SevenTeen`)**:
   - **Dual-Rail Studio**: Rail de producto (`56px`) + árbol contextual (`240px`) + barra superior limpia con breadcrumb.
   - **KPIs con Micro-gráficos**: Cifra tabular + variación porcentual + sparkline o barras minimalistas de `1.5px`–`3px` (sin recuadros con barras gruesas laterales).
   - **Kanban & Equipo**: Tarjetas densas pero respirables (`border 1px`, chips compactos, barras finas de carga/progreso horizontal).

---

## 5. Prohibiciones Absolutas (Zero-Tolerance Craft Floor)

- **Prohibido** colocar *eyebrows* o *kickers* sobre encabezados `H1`, `H2` o `H3`. El título habla por sí solo.
- **Prohibido** usar texto en gradiente (`bg-clip-text text-transparent`) para énfasis. Usar peso, tamaño y contraste sólido.
- **Prohibido** reemplazar iconos SVG (`lucide-react`) por emojis o glifos Unicode en UI productiva.
- **Prohibido** colocar bordes gruesos de acento en un solo lado (`border-l-4 border-...`) sobre cajas redondeadas; usar borde completo `1px`, tinte sutil o chip superior.
- **Prohibido** usar *glassmorphism* borroso gratuito como decoración en tarjetas internas.
- **Prohibido** inventar datos de competidores, credenciales de ejemplo o referencias eliminadas de Google/Microsoft/Atlassian en Sitto ID.
- **Prohibido** crear botones o switches entre múltiples "estilos/diseños": únicamente Dark Mode y Light Mode.
