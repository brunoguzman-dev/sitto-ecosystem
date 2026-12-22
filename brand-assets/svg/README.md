# Repositorio SVG de Identidad Visual — Sitto Ecosystems (Precision Studio v4.0)

Todos los archivos SVG de este directorio están alineados con la plataforma web actual y estructurados para edición directa en **Adobe Illustrator**, Figma y herramientas externas:

- **Sin `currentColor`, clases CSS ni variables**: colores hexadecimales explícitos (`#0E1210`, `#F4F5F7`, `#FFFFFF`, `#6E8B14`, `#B4D927`, `#243016`, `#143D2E`).
- **Capas separadas (`<g id="...">`)**: fondo, brillos especulares, iconos, glifos y textos en grupos independientes.
- **Sin transformaciones anidadas**: coordenadas `1:1` respecto al `viewBox`.

## Contenido

- `01-logotipos/` — Imagotipos horizontales, apilados y wordmark `sitto` en variantes Color, Inverso, Tinta y Blanco.
- `02-celda-y-favicon/` — Isotipo `La Celda` (5 tonos), monograma `tt` y favicon/app icon.
- `03-isotipos-soluciones/` — Los 5 isotipos minimalistas (`ecosystem`, `workspace`, `connect`, `erp`, `centro-id`) en Light y Dark.
- `04-iconografia-sistema/` — **66 iconos funcionales UI** reales de la web actual (`24x24`, trazo `2px`, terminación `round`, sin `currentColor`).
- `05-componentes-visuales/` —
  - `botones/` — Botones Primarios y Secundarios en estilo **Sólido** y **Glassmorphism** (Light y Dark).
  - `tarjetas/` — Cards de plataforma en estilo **Sólido** (`.card`) y **Glassmorphism** (`.sitto-glass-surface`) en Light y Dark.
  - `sitto-badge-auditado-{light,dark}.svg`, `sitto-pin-mapa-aliado.svg`, `sitto-paleta-oficial-v4.svg` y `sitto-escala-tipografica-v4.svg`.
- `GUIA-TIPOGRAFIA-Y-UI.md` — Instrucciones precisas de **Plus Jakarta Sans**, **JetBrains Mono**, tamaños, pesos, tracking y construcción Sólido vs Glass.
