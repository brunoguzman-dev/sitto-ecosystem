# Documentación de Sitto Ecosystem (`v0.1.0-alpha.1`)

Índice central de documentación técnica, funcional y estratégica organizada bajo metodología 5S.

---

## Estructura de Carpetas

| Carpeta | Propósito | Archivos |
| :--- | :--- | :--- |
| `architecture/` | Visión técnica integral, topología PostgreSQL, seguridad, rendimiento y plan de refactoring | [ARQUITECTURA_TECNICA.md](architecture/ARQUITECTURA_TECNICA.md), [REFACTORING_ROADMAP.md](architecture/REFACTORING_ROADMAP.md) |
| `architecture/blueprint/` | Especificación arquitectónica modular y playbooks SDLC optimizados para agentes IA | [00-Protocolo Contexto/Tokens](architecture/blueprint/00-AI-CONTEXT-AND-TOKEN-PROTOCOL.md), [01-Arquitectura & SRS](architecture/blueprint/01-SYSTEM-ARCHITECTURE-AND-SRS-MATRIX.md), [02-Backend & Datos](architecture/blueprint/02-BACKEND-DATA-AND-DOMAIN-CONTRACTS.md), [03-Frontend & UX](architecture/blueprint/03-FRONTEND-UX-AND-CLIENT-ARCHITECTURE.md), [04-Seguridad & Riesgos](architecture/blueprint/04-SECURITY-COMPLIANCE-AND-RISK-REGISTER.md), [05-DevOps & Escalado](architecture/blueprint/05-DEVOPS-CICD-OBSERVABILITY-AND-SCALING.md), [06-Playbooks SDLC](architecture/blueprint/06-SDLC-PLAYBOOKS-FOR-AI-AGENTS.md) |
| `planning/` | Planificación ejecutable por sprints asistida por agentes IA y análisis de repositorios de referencia (`plane.so` y `odoo/odoo`) | [Índice de Planificación](planning/README.md), [Plane → Workspaces](planning/00-REFERENCIA-ARQUITECTONICA-PLANE-VS-SITTO-WORKSPACES.md), [Odoo → Sitto ERP](planning/01-REFERENCIA-ARQUITECTONICA-ODOO-VS-SITTO-ERP.md) |
| `specs/` | Inventario técnico por módulo (páginas, APIs, servicios, esquemas SQL y tests) y normas de diseño | [MODULOS_CATALOGO_TECNICO.md](specs/MODULOS_CATALOGO_TECNICO.md) |
| `deploy/` | Requisitos de entorno, variables, bootstrap PostgreSQL, comandos CLI y verificación de despliegue | [GUIA_DESPLIEGUE_PRODUCCION_SITTO_ERP.md](deploy/GUIA_DESPLIEGUE_PRODUCCION_SITTO_ERP.md) |
| `guides/` | Documentación pública web (`/docs/guides`) sobre Acceso Gate/Privacidad, Sitto ERP, Sitto CRM y guías por rol | [Acceso Gate y Privacidad](guides/acceso-gate-y-privacidad.md), [Sitto ERP](guides/sitto-erp.md), [Sitto CRM](guides/sitto-crm.md), [Guías por rol](guides/dueno-mipyme.md) |
| `srs/` | Especificación formal de Requisitos de Software (ERP, Workspaces y Ecosystem) | [GOB_02_SRS_20261025_REV1.0.md](srs/GOB_02_SRS_20261025_REV1.0.md) |
| `negocio/` | Documentación estratégica y de modelo de negocio | [NEG-01-LEANCANVAS_20261116_REV5.0.md](negocio/NEG-01-LEANCANVAS_20261116_REV5.0.md), `EST-01-GOLDENCIRCLE_20261116_REV2.0.docx` |
| `external/` | **Excluida de Git (`.gitignore`):** referencias externas DNIT SIFEN (`DocumentacionSifen/`, sin modificar) y referencias visuales UI (`graphic-references/`) | — |

---

## Documentos Raíz Complementarios

- [README.md](../README.md) — Resumen del repositorio, requisitos locales, scripts npm y enlaces principales.
- [AGENTS.md](../AGENTS.md) — Reglas obligatorias de ingeniería para agentes de IA en el repositorio.
- [DESIGN.md](../DESIGN.md) — Sistema visual *Precision Studio* (Obsidian Dark & Crisp Light).
- [PRODUCT.md](../PRODUCT.md) — Reglas de producto, separación entre Sitto ERP y Sitto Workspaces, y lineamientos operativos.
- [sitto-architecture-gate.md](../.agents/rules/sitto-architecture-gate.md) — Invariantes arquitectónicos (`INV-01..15`) y enrutador de contexto token-eficiente.
- [sitto-architect-sdlc/SKILL.md](../.agents/skills/sitto-architect-sdlc/SKILL.md) — Runbook operativo SDLC bajo demanda para agentes de IA.
