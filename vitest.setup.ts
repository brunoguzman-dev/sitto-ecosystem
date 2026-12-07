/**
 * Garantiza que toda ejecución de Vitest apunte exclusivamente a las bases *_test,
 * anulando cualquier variable operativa cargada desde .env / .env.local.
 */
const testDbUrls = {
  IAM_DATABASE_URL:
    process.env.TEST_IAM_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_test',
  WORKSPACES_DATABASE_URL:
    process.env.TEST_WORKSPACES_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_workspaces_test',
  ERP_GATE_DATABASE_URL:
    process.env.TEST_ERP_GATE_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_gate_test',
  GATE00_DATABASE_URL:
    process.env.TEST_GATE00_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_gate00_test',
  MOD01_DATABASE_URL:
    process.env.TEST_MOD01_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod01_test',
  MOD02_DATABASE_URL:
    process.env.TEST_MOD02_DATABASE_URL ??
    'postgresql://postgres:postgres@127.0.0.1:54322/sitto_erp_mod02_test',
};

for (const [key, value] of Object.entries(testDbUrls)) {
  process.env[key] = value;
}

delete process.env.DATABASE_URL;
process.env.PGSSL_MODE = process.env.TEST_PGSSL_MODE ?? 'disable';
