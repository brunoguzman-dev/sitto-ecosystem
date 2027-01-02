import { ERP_16_MODULES_TREE } from '@/erp/navigation/erp-sidebar-tree';
import { Mod01ApiError } from './mod01-shared';
import { getMod01Service } from './mod01-http';
import type { Mod01Context } from './mod01-postgres.service';

export const ERP_CORE_MODULE_CODES = [
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
  '16',
] as const;

export const ERP_ADVANCED_BETA_MODULE_CODES = [
  '10',
  '11',
  '12',
  '13',
  '14',
  '15',
] as const;

const CORE_CODE_SET = new Set<string>(ERP_CORE_MODULE_CODES);

export interface CompanyModuleStatusDto {
  moduleCode: string;
  label: string;
  summary: string;
  tier: 'CORE' | 'ADVANCED_BETA';
  isEnabled: boolean;
  isCoreLocked: boolean;
  updatedAt: string | null;
}

export function buildDefaultCompanyModules(): CompanyModuleStatusDto[] {
  return ERP_16_MODULES_TREE.map((mod) => {
    const isCore = CORE_CODE_SET.has(mod.moduleCode);
    return {
      moduleCode: mod.moduleCode,
      label: mod.label,
      summary: mod.summary,
      tier: isCore ? 'CORE' : 'ADVANCED_BETA',
      isEnabled: isCore,
      isCoreLocked: mod.moduleCode === '01',
      updatedAt: null,
    };
  });
}

function isPgUndefinedTableError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'code' in err &&
      String((err as { code?: unknown }).code) === '42P01'
  );
}

export class ErpTenantModulesPgService {
  async listCompanyModules(ctx: Mod01Context): Promise<CompanyModuleStatusDto[]> {
    const defaults = buildDefaultCompanyModules();
    try {
      const mod01 = getMod01Service();
      const rows = await mod01.withCompanyTx(ctx, async (client) => {
        const res = await client.query(
          `SELECT module_code, is_enabled, tier, updated_at
             FROM adm_company_modules
            WHERE company_id = $1`,
          [ctx.companyId]
        );
        return res.rows;
      });
      const byCode = new Map<
        string,
        { isEnabled: boolean; tier: 'CORE' | 'ADVANCED_BETA'; updatedAt: string | null }
      >();
      for (const r of rows) {
        const code = String(r.module_code);
        byCode.set(code, {
          isEnabled: Boolean(r.is_enabled),
          tier: String(r.tier) === 'ADVANCED_BETA' ? 'ADVANCED_BETA' : 'CORE',
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
        });
      }
      return defaults.map((d) => {
        const saved = byCode.get(d.moduleCode);
        if (!saved) return d;
        return {
          ...d,
          isEnabled: d.isCoreLocked ? true : saved.isEnabled,
          updatedAt: saved.updatedAt,
        };
      });
    } catch (err) {
      if (isPgUndefinedTableError(err)) {
        return defaults;
      }
      throw err;
    }
  }

  async setCompanyModuleEnabled(
    ctx: Mod01Context,
    moduleCode: string,
    isEnabled: boolean
  ): Promise<CompanyModuleStatusDto[]> {
    const cleanCode = moduleCode.trim();
    const valid = ERP_16_MODULES_TREE.find((m) => m.moduleCode === cleanCode);
    if (!valid) {
      throw new Mod01ApiError(422, 'ADM_MODULE_INVALID', `Módulo '${cleanCode}' inválido.`);
    }
    if (cleanCode === '01' && !isEnabled) {
      throw new Mod01ApiError(
        409,
        'ADM_CORE_MODULE_LOCKED',
        'El módulo 01. Gestión no puede desactivarse.'
      );
    }
    const tier: 'CORE' | 'ADVANCED_BETA' = CORE_CODE_SET.has(cleanCode)
      ? 'CORE'
      : 'ADVANCED_BETA';

    const mod01 = getMod01Service();
    await mod01.withCompanyTx(ctx, async (client) => {
      await client.query(
        `INSERT INTO adm_company_modules (company_id, module_code, is_enabled, tier, updated_at, updated_by)
         VALUES ($1, $2, $3, $4, NOW(), $5)
         ON CONFLICT (company_id, module_code)
         DO UPDATE SET is_enabled = EXCLUDED.is_enabled,
                       tier = EXCLUDED.tier,
                       updated_at = NOW(),
                       updated_by = EXCLUDED.updated_by`,
        [ctx.companyId, cleanCode, isEnabled, tier, ctx.userId]
      );
    });
    return this.listCompanyModules(ctx);
  }
}

let sharedTenantModulesSvc: ErpTenantModulesPgService | null = null;

export function getErpTenantModulesService(): ErpTenantModulesPgService {
  if (!sharedTenantModulesSvc) {
    sharedTenantModulesSvc = new ErpTenantModulesPgService();
  }
  return sharedTenantModulesSvc;
}
