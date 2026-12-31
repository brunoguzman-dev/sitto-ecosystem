import { describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { Mod03CrmPgService } from '@/modules/crm/mod03-postgres.service';

describe('Mod03CrmPgService.createQuickLead — compatibilidad estricta con bp_master (mod01 + mod03)', () => {
  it('resuelve control_account_id, evita NULL en tax_id/email y omite currency_code si no existe', async () => {
    const capturedQueries: Array<{ sql: string; params: unknown[] }> = [];

    const strictMod01Cols = [
      'bp_id',
      'company_id',
      'bp_code',
      'bp_name',
      'bp_type',
      'tax_id',
      'email',
      'phone',
      'address_street',
      'control_account_id',
      'credit_limit_lc',
      'commitment_limit_lc',
      'balance_lc',
      'is_active',
      'last_tx_date',
      'py_city_name',
      'py_department_code',
      'remarks',
    ];

    const clientMock = {
      query: vi.fn(async (sql: string, params: unknown[] = []) => {
        capturedQueries.push({ sql, params });

        if (sql.includes("FROM crm_stage_definitions") && sql.includes("COUNT(*)")) {
          return { rows: [{ cnt: 5 }] };
        }
        if (sql.includes('information_schema.columns') && sql.includes("'bp_master'")) {
          return {
            rows: strictMod01Cols.map((column_name) => ({ column_name })),
          };
        }
        if (sql.includes('SELECT control_account_id') && sql.includes('FROM bp_master')) {
          return { rows: [{ control_account_id: 77 }] };
        }
        if (sql.includes('INSERT INTO bp_master')) {
          return {
            rows: [
              {
                bp_id: 501,
                bp_code: params[1],
                bp_name: params[2],
                bp_type: 'LEAD',
                tax_id: '',
                consent_marketing: true,
                email: '',
                phone: '(098) 234567',
                py_city_name: 'Asunción',
                py_department_code: null,
                remarks: 'Consulta por gmail',
              },
            ],
          };
        }
        return { rows: [] };
      }),
      release: vi.fn(),
    } as unknown as PoolClient;

    const poolMock = {
      connect: vi.fn(async () => clientMock),
      query: vi.fn(async (sql: string, params: unknown[] = []) =>
        (clientMock.query as unknown as (s: string, p?: unknown[]) => Promise<unknown>)(sql, params)
      ),
    } as unknown as Pool;

    const svc = new Mod03CrmPgService(poolMock);
    vi.spyOn(svc, 'ensureCompanyCrmBootstrapped').mockResolvedValue();

    const result = await svc.createQuickLead(
      { companyId: 1, userId: 10 },
      {
        contactOrCompanyName: 'Comespai',
        phone: '(098) 234567',
        city: 'Asunción',
        currencyCode: 'PYG',
        notes: 'Consulta por gmail',
        createOpportunity: false,
      }
    );

    const insertCall = capturedQueries.find((q) => q.sql.includes('INSERT INTO bp_master'));
    expect(insertCall).toBeDefined();
    expect(insertCall!.sql).toContain('control_account_id');
    expect(insertCall!.sql).not.toContain('currency_code');

    const colsMatch = insertCall!.sql.match(/INSERT INTO bp_master \(([^)]+)\)/);
    const cols = colsMatch![1].split(',').map((c) => c.trim());
    const colValueMap = Object.fromEntries(cols.map((c, idx) => [c, insertCall!.params[idx]]));
    expect(colValueMap.control_account_id).toBe(77);
    expect(colValueMap.tax_id).toBe('');
    expect(colValueMap.email).toBe('');
    expect(colValueMap.phone).toBe('(098) 234567');
    expect(colValueMap.address_street).toBe('');
    expect(colValueMap.py_department_code).toBeNull();

    expect(result.leadBp.bpId).toBe(501);
    expect(result.leadBp.taxId).toBeNull();
    expect(result.leadBp.email).toBeNull();
    expect(result.leadBp.phone).toBe('(098) 234567');
  });
});
