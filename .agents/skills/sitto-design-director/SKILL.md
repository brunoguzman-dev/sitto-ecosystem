---
name: sitto-design-director
description: Manual operativo de diseño UI/UX para Sitto (Precision Studio v4.0) aplicado a Landing, Home, Sitto ERP, Sitto Workspaces y Sitto ID.
---

# Director de Diseño Sitto (Precision Studio v4.0)

Usa este skill cuando diseñes o mejores cualquier pantalla del ecosistema Sitto.

## 1. Elección del Modo de Superficie

- **Superficie `Persuade` (Landing Estratégico `/`, Home Portal `/`):**
  - Header sticky minimalista (`h-16`, `backdrop-blur`, logo + máximo 4 enlaces + botón Dark/Light + CTA pill contrastado).
  - Hero directo con titular en 1–2 líneas (`tracking-[-0.035em]`), subtítulo breve (`max-w-[60ch]`) y ventana de producto interactiva debajo (*Product-Led Hero* estilo Google AI Studio / GitHub / Kito).
  - Tarjetas *Precision Split* (contraste superficie clara vs Obsidian `#0E1115` o viceversa) y grilla arquitectónica con `.sitto-dot-grid`.
- **Superficie `Operate` (Sitto ERP, Sitto Workspaces, Wallet, Sitto ID Gate):**
  - Shell Dual-Rail (`56px` rail de producto + `240px` árbol contextual + topbar con breadcrumb y toggle Dark/Light).
  - Máximo 4 KPIs superiores con micro-sparklines o variaciones tabulares.
  - Conmutador limpio entre **Tarjetas**, **Kanban** y **Lista/Tabla**.
  - Drawers laterales para detalle y foros de tareas en lugar de llenar el viewport con texto largo.
  - Para pantallas de **Sitto CRM (`/crm`)**, **Sitto ERP (`/erp`)** y **Caja PDV (`/erp/pos`)**, consultar obligatoriamente los wireframes, árbol simplificado y flujos Mobile-First en `docs/architecture/blueprint/08-ERP-AND-CRM-UI-UX-ARCHITECTURE.md`.

## 2. Recetas de Componentes Sitto

- **Botón Primario:** `bg-[#6E8B14] hover:bg-[#556D10] text-white rounded-[12px] font-semibold`. En hero/footer contrastado también se admite pill monocromático sólido (`#0E1210` en Light / `#F4F5F7` en Dark).
- **Tarjeta Base:** `studio-card rounded-2xl border border-[var(--studio-border)]`. Elevación interior con `studio-elevated rounded-xl`. Nunca apiles más de 2 niveles de tarjetas anidadas.
- **Gráficas y Micro-indicadores:** Líneas SVG de `1.5px`–`2px` o barras limpias con hover tooltip discreto (`tabular-nums`). Colores: `#6E8B14` / `#B4D927` para activo y `rgba(139,147,161,0.28)` para base comparativa.
- **Formularios:** `<label>` explícito arriba de cada input, bordes `1px var(--studio-border)`, foco visible con ring Electric Moss, validación amigable en español indicando qué falta y cómo resolverlo.

## 3. Verificación Obligatoria

1. Confirmar soporte completo de `Dark Mode` y `Light Mode` (sin selectores de diseños extras).
2. Ejecutar detector mecánico Impeccable cuando aplique y resolver hallazgos de `craft-floor.md`.
3. Validar `npx tsc --noEmit`, `npm run lint` y `NODE_ENV=production npm run build`.
