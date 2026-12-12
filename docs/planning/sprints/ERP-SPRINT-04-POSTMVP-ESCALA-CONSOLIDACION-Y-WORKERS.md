# ERP-SPRINT-04 (Post-MVP / Etapa 2) — Consolidación 3-DB, Workers Outbox y Escala Tramo 2

> **Estado:** **POST-MVP / ETAPA 2** (`REFACTORING_ROADMAP.md` §2.2 & `Blueprint 05 §S3–S4`) — Ejecutar tras validar el MVP en producción (Tramo 1).

---

## Alcance de Evolución (Sin Bloquear Salida MVP)

1. **Consolidación 3-DB de PostgreSQL (`ADR-002`, `ARCH-06`):**
   - Consolidar `sitto_erp_db` (Gate), `sitto_erp_gate00`, `sitto_erp_mod01_db` y `sitto_erp_mod02_db` como esquemas separados (`adm_gate`, `gate00`, `adm`, `fin`, `crm`, `sls`, `pur`, `bp`, `bnk`, `inv`, `rsc`, `prd`, `mrp`, `svc`, `hr`, `prj`, `analytics`) dentro de una única base lógica `sitto_erp_db`, recuperando FKs ACID entre Administración y Operación y eliminando sincronizaciones duplicadas de `adm_companies`/`adm_users` (`RISK-11`).
   - Mantener `sitto_iam_db` y `sitto_workspaces_db` físicamente aisladas permanentemente.
2. **Ledger Inmutable de Migraciones (`OPS-07`):**
   - Tabla `sys_schema_migrations` (`script_name`, `checksum_sha256`, `applied_at`, `execution_ms`) en `scripts/db-bootstrap-schemas.mjs`.
3. **Workers Asíncronos (`SKIP LOCKED` sobre `sys_outbox_events`):**
   - Procesador de `rpt_schedules` (envíos SMTP programados de `Mod 16`), escalamientos SLA `svc_monitor_outbox` (`Mod 13`), campañas `Mod 03` y puente ACL opcional `Mod 14/15 ↔ Workspaces` (`ARCH-04`).
4. **Escala Tramo 2 (30–80 MiPyMEs) y SIFEN Online (Solo con Autorización Explícita):**
   - Read Replica PostgreSQL para `Mod 16` BI/OData, Redis gestionado para rate-limits/sesiones, Storage S3/R2 para comprobantes y homologación SIFEN únicamente bajo autorización formal (`INV-03`).
