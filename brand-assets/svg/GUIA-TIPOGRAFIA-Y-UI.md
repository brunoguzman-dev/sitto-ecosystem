# Especificaciones Tipográficas, Iconografía y Componentes UI — Sitto Ecosystems (v4.0)

Guía técnica extraída directamente de `src/app/layout.tsx`, `src/app/globals.css` y `DESIGN.md` para mantener fidelidad visual al trabajar en **Adobe Illustrator**, Figma o piezas externas.

---

## 1. Familias Tipográficas Oficiales

| Rol | Fuente Principal | Pesos Activos | Descarga / Origen | Respaldo (Fallback) |
| :--- | :--- | :--- | :--- | :--- |
| **Interfaz y Títulos (Sans)** | **Plus Jakarta Sans** | `400 Regular`, `500 Medium`, `600 SemiBold`, `700 Bold` | Google Fonts (`Plus_Jakarta_Sans`) | `-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif` |
| **Códigos y Cifras (Mono)** | **JetBrains Mono** | `400 Regular`, `500 Medium`, `600 SemiBold`, `700 Bold` | Google Fonts (`JetBrains_Mono`) | `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` |

> **Regla numérica obligatoria:** Toda cifra en `Gs.`, `USD`, porcentajes, fechas, horas y contadores debe activar **Números Tabulares** (`tabular-nums` / OpenType `tnum`). Los códigos (`SC-...`, `WS-...`, `@handle`, IDs) usan **JetBrains Mono**.

---

## 2. Escala de Tamaños de Letra y Espaciado

| Nivel / Uso en Plataforma | Fuente | Tamaño Web (`rem` → `px/pt`) | Peso | Interlineado | Tracking (`letter-spacing`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Hero Home (`/home`)** | Plus Jakarta Sans | `36px` móvil → `60px` desktop (`3.75rem`) | `700 Bold` | `1.03` | `-0.04em` (`-2.4pt` aprox. en 60pt) |
| **Display Editorial** | Plus Jakarta Sans | `52px` (`3.25rem`) | `700 Bold` | `1.04` | `-0.035em` |
| **Hero Overview (`/overview`)** | Plus Jakarta Sans | `24px` móvil → `30px` desktop | `700 Bold` | `1.15` | `-0.03em` |
| **H1 App Shell (`.sitto-h1`)** | Plus Jakarta Sans | `18px` → `24px` (`1.125rem`–`1.5rem`) | `700 Bold` | `1.20` | `-0.025em` |
| **H2 Sección (`.sitto-h2`)** | Plus Jakarta Sans | `15.2px` → `18px` (`0.95rem`–`1.125rem`) | `600 SemiBold` | `1.25` | `-0.02em` |
| **H3 Subtítulo (`.sitto-h3`)** | Plus Jakarta Sans | `14px` → `15.2px` | `600 SemiBold` | `1.30` | `0em` |
| **KPI / Cifras Destacadas (`.sitto-kpi`)** | Plus Jakarta Sans (`tnum`) | `20px` → `26px` (`1.25rem`–`1.625rem`) | `700 Bold` | `1.15` | `-0.02em` |
| **Párrafo Landing (`body` / `lead`)** | Plus Jakarta Sans | `16px` (`1rem`) | `400 Regular` | `1.55` | `-0.012em` |
| **Párrafo App (`.sitto-body`)** | Plus Jakarta Sans | `14px` (`0.875rem`) | `400 Regular` | `1.50` | `0em` |
| **Metadatos / Captions (`.sitto-meta`)** | Plus Jakarta Sans / JetBrains Mono | `12px` (`0.75rem`) | `400–500` | `1.40` | `0em` |
| **Chips / Badges / Labels compactos** | Plus Jakarta Sans | `11px` – `12px` | `600 SemiBold` | `1.20` | `0em` |
| **Botones CTA (Landing / Auth)** | Plus Jakarta Sans | `14px` (`0.875rem`) | `600 SemiBold` | `1.25` | `0em` |
| **Botones Operativos (App Shell)** | Plus Jakarta Sans | `12px` – `13px` | `600 SemiBold` | `1.20` | `0em` |

---

## 3. Reglas de Estilo: Sólido vs Glassmorphism (`.sitto-glass-surface`)

### Estilo Sólido (Superficies Base y Operación)
- **Crisp Light:** Fondo `#FFFFFF` (sobre canvas `#F7F8FA`), borde hairline `1px solid #E5E7EB` (hover/secundario `#D1D5DB`), texto `#0E1210` / cuerpo `#4B5563`.
- **Obsidian Dark:** Fondo `#14161A` (sobre canvas `#090A0C`), borde hairline `1px solid #22262E` (hover/secundario `#2F3542`), texto `#F4F5F7` / cuerpo `#C6CCD6`.
- **Botón Primario:** Light `#6E8B14` con texto `#FFFFFF`; Dark `#B4D927` con texto `#090A0C`. Radio `12px`, alto mínimo `40px–46px`.
- **Cards:** Radio `16px`, borde completo `1px` (prohibido usar bordes gruesos en un solo lado como `border-l-4`).

### Estilo Glassmorphism (`.sitto-glass-surface`, Popovers, Navbar y Flotantes sobre Foto)
- **Crisp Light Glass:** Relleno `#FFFFFF` al `78%` de opacidad (`rgba(255, 255, 255, 0.78)`), `backdrop-filter: blur(14px)`, borde `1px solid rgba(14, 18, 16, 0.09)`, sombra `0 10px 30px -12px rgba(14, 18, 16, 0.14)`.
- **Obsidian Dark Glass:** Relleno `#14161A` al `78%` de opacidad (`rgba(20, 22, 26, 0.78)`), `backdrop-filter: blur(14px)`, borde `1px solid rgba(255, 255, 255, 0.12)`, sombra `0 12px 32px -12px rgba(0, 0, 0, 0.55)`.
- **Nota para Adobe Illustrator:** En los archivos `*-glass-*.svg` incluimos una capa llamada `fondo-muestra-eliminar` (o `escena-fondo-eliminar`) para visualizar el efecto cristal al abrir el archivo. Ocultá o eliminá esa capa antes de colocar el botón/card sobre tu fotografía o diseño final, y aplicá *Efecto → Desenfocar → Desenfoque gaussiano (~14 px)* si querés simular el `backdrop-blur` sobre una copia recortada del fondo.

---

## 4. Iconografía del Sistema (`04-iconografia-sistema/`)
- Todos los iconos funcionales de `04-iconografia-sistema/` corresponden exactamente al set activo de la interfaz web (**Lucide `24x24`**):
  - `stroke-width: 2px`
  - `stroke-linecap: round`
  - `stroke-linejoin: round`
  - Color maestro `#0E1210` (sin `currentColor`, fácil de recolorear globalmente en Illustrator).
