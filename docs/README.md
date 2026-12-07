# Documentación de Sitto Ecosystem (`v0.1.0-alpha.1`)

Índice central de documentación técnica, funcional y estratégica organizada bajo metodología 5S.

---

## Estructura de Carpetas

| Carpeta | Propósito | Archivos |
| :--- | :--- | :--- |
| `architecture/` | Visión técnica integral, topología PostgreSQL, seguridad, rendimiento y plan de refactoring | [ARQUITECTURA_TECNICA.md](architecture/ARQUITECTURA_TECNICA.md), [REFACTORING_ROADMAP.md](architecture/REFACTORING_ROADMAP.md) |
| `specs/` | Inventario técnico por módulo (páginas, APIs, servicios, esquemas SQL y tests) y normas de diseño | [MODULOS_CATALOGO_TECNICO.md](specs/MODULOS_CATALOGO_TECNICO.md) |
| `deploy/` | Requisitos de entorno, variables, bootstrap PostgreSQL, comandos CLI y verificación de despliegue | [GUIA_DESPLIEGUE_PRODUCCION_SITTO_ERP.md](deploy/GUIA_DESPLIEGUE_PRODUCCION_SITTO_ERP.md) |
| `srs/` | Especificación formal de Requisitos de Software (ERP, Workspaces y Ecosystem) | [GOB_02_SRS_20261025_REV1.0.md](srs/GOB_02_SRS_20261025_REV1.0.md) |
| `negocio/` | Documentación estratégica y de modelo de negocio | [NEG-01-LEANCANVAS_20261116_REV5.0.md](negocio/NEG-01-LEANCANVAS_20261116_REV5.0.md), `EST-01-GOLDENCIRCLE_20261116_REV2.0.docx` |
| `external/` | **Excluida de Git (`.gitignore`):** referencias externas DNIT SIFEN (`DocumentacionSifen/`, sin modificar) y referencias visuales UI (`graphic-references/`) | — |

---

## Documentos Raíz Complementarios

- [README.md](../README.md) — Resumen del repositorio, requisitos locales, scripts npm y enlaces principales.
- [AGENTS.md](../AGENTS.md) — Reglas obligatorias de ingeniería para agentes de IA en el repositorio.
- [DESIGN.md](../DESIGN.md) — Sistema visual *Precision Studio* (Obsidian Dark & Crisp Light).
- [PRODUCT.md](../PRODUCT.md) — Reglas de producto, separación entre Sitto ERP y Sitto Workspaces, y lineamientos operativos.
