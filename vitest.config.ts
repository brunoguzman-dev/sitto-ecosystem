import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    testTimeout: 20_000,
    setupFiles: ['./vitest.setup.ts'],
    poolOptions: {
      threads: { maxThreads: 4, minThreads: 1 },
      forks: { maxForks: 4, minForks: 1 },
    },
    env: {
      PG_POOL_MAX: process.env.TEST_PG_POOL_MAX ?? '4',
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
      PGSSL_MODE: process.env.TEST_PGSSL_MODE ?? 'disable',
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
