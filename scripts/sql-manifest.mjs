/**
 * Fuente única de verdad para el orden de ejecución de migraciones SQL idempotentes
 * en esquemas separados (multi-DB local/test) y esquema único (Supabase).
 *
 * REGLA CRÍTICA: `prisma/erp_security_hardening_2026.sql` SIEMPRE debe ejecutarse
 * al final de todo bootstrap ERP para garantizar revocación y RLS consistentes.
 */

export const IAM_SQL_FILES = [
  'prisma/sitto_iam_schema.sql',
  'prisma/sitto_iam_erp_access.sql',
];

export const WORKSPACES_CONNECT_SQL_FILES = [
  'prisma/sitto_workspaces_schema.sql',
  'prisma/sitto_connect_schema.sql',
];

export const ERP_GATE_SQL_FILES = [
  'prisma/sitto_erp_auth_gate.sql',
];

export const ERP_GATE00_SQL_FILES = [
  'prisma/erp_core_gate00.sql',
];

export const ERP_MOD01_SQL_FILES = [
  'prisma/erp_mod01_administration.sql',
  'prisma/erp_mod01_rbac_governance.sql',
  'prisma/erp_sprint_b_fiscal_infra_2026.sql',
  'prisma/erp_sprint7_analytics_and_modules_2026.sql',
  'prisma/erp_security_hardening_2026.sql',
];

export const ERP_MOD02_SQL_FILES = [
  'prisma/erp_mod02_finance.sql',
  'prisma/erp_mod03_crm.sql',
  'prisma/erp_mod05_sales.sql',
  'prisma/erp_mod06_purchasing.sql',
  'prisma/erp_mod07_bp.sql',
  'prisma/erp_mod08_banking.sql',
  'prisma/erp_mod09_inventory.sql',
  'prisma/erp_mod10_resources.sql',
  'prisma/erp_mod11_production.sql',
  'prisma/erp_mod12_mrp.sql',
  'prisma/erp_mod13_service.sql',
  'prisma/erp_mod14_hr.sql',
  'prisma/erp_mod15_projects.sql',
  'prisma/erp_mod16_reporting_bi_ai.sql',
  'prisma/erp_mod17_sifen.sql',
  'prisma/erp_mod18_sprint6_py_hr_bi.sql',
  'prisma/erp_mod19_py_fiscal_phase1.sql',
  'prisma/erp_mod20_py_accounting_phase2.sql',
  'prisma/erp_mod21_pos_commercial_v2.sql',
  'prisma/erp_mod01_rbac_governance.sql',
  'prisma/erp_sprint_b_fiscal_infra_2026.sql',
  'prisma/erp_sprint2_commercial_integrity_2026.sql',
  'prisma/erp_sprint3_crm_commercial_2026.sql',
  'prisma/erp_sprint4_sifen_online_2026.sql',
  'prisma/erp_sprint7_analytics_and_modules_2026.sql',
  'prisma/erp_security_hardening_2026.sql',
];

export const SUPABASE_SINGLE_DB_SQL_FILES = [
  ...IAM_SQL_FILES,
  ...WORKSPACES_CONNECT_SQL_FILES,
  ...ERP_GATE_SQL_FILES,
  'prisma/erp_mod01_administration.sql',
  'prisma/erp_single_db_compat.sql',
  'prisma/erp_mod02_finance.sql',
  'prisma/erp_mod03_crm.sql',
  'prisma/erp_mod05_sales.sql',
  'prisma/erp_mod06_purchasing.sql',
  'prisma/erp_mod07_bp.sql',
  'prisma/erp_mod08_banking.sql',
  'prisma/erp_mod09_inventory.sql',
  'prisma/erp_mod10_resources.sql',
  'prisma/erp_mod11_production.sql',
  'prisma/erp_mod12_mrp.sql',
  'prisma/erp_mod13_service.sql',
  'prisma/erp_mod14_hr.sql',
  'prisma/erp_mod15_projects.sql',
  'prisma/erp_mod16_reporting_bi_ai.sql',
  'prisma/erp_mod17_sifen.sql',
  'prisma/erp_mod18_sprint6_py_hr_bi.sql',
  'prisma/erp_mod19_py_fiscal_phase1.sql',
  'prisma/erp_mod20_py_accounting_phase2.sql',
  'prisma/erp_mod21_pos_commercial_v2.sql',
  'prisma/erp_mod01_rbac_governance.sql',
  'prisma/erp_single_db_post_compat.sql',
  'prisma/erp_sprint_b_fiscal_infra_2026.sql',
  'prisma/erp_sprint2_commercial_integrity_2026.sql',
  'prisma/erp_sprint3_crm_commercial_2026.sql',
  'prisma/erp_sprint4_sifen_online_2026.sql',
  'prisma/erp_sprint7_analytics_and_modules_2026.sql',
  'prisma/erp_security_hardening_2026.sql',
];
