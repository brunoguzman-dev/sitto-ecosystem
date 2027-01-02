import { NextRequest, NextResponse } from 'next/server';
import { erpGateErrorResponse, extractGateRequestMeta } from '@/erp/auth-gate/http';
import { getErpAuthGateRuntime } from '@/erp/auth-gate/runtime';
import { ErpGateError } from '@/erp/auth-gate/types';
import {
  isDemoSeedingAllowed,
  isDirectPgTestBypassAllowed,
  isUnauthenticatedAccessAllowed,
} from '@/lib/demo-mode';
import type { ErpPermissionCode } from '@/modules/administration/erp-rbac-domain';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import { resolveErpSessionContextFromCookie } from '@/modules/administration/erp-session-auth';
import { type Mod02Context, getMod02Pool } from './mod02-db';
import { Mod02FixedAssetsPgService } from './mod02-fixed-assets.service';
import { Mod02FinancePgService } from './mod02-postgres.service';
import { Mod02PyTaxPgService } from './mod02-py-tax.service';
import { Mod02ApiError } from './mod02-shared';

let sharedFinanceService: Mod02FinancePgService | null = null;
let sharedFixedAssetsService: Mod02FixedAssetsPgService | null = null;
let sharedPyTaxService: Mod02PyTaxPgService | null = null;

export function getMod02FinanceService(): Mod02FinancePgService {
  if (!sharedFinanceService) {
    sharedFinanceService = new Mod02FinancePgService(getMod02Pool());
  }
  return sharedFinanceService;
}

export function getMod02FixedAssetsService(): Mod02FixedAssetsPgService {
  if (!sharedFixedAssetsService) {
    sharedFixedAssetsService = new Mod02FixedAssetsPgService(
      getMod02FinanceService(),
      getMod02Pool()
    );
  }
  return sharedFixedAssetsService;
}

export function getMod02PyTaxService(): Mod02PyTaxPgService {
  if (!sharedPyTaxService) {
    sharedPyTaxService = new Mod02PyTaxPgService(getMod02Pool());
  }
  return sharedPyTaxService;
}

function parsePositiveInt(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw.trim());
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function seedCompanyDefaultsIfEmpty(
  companyCode: string,
  legalName: string
): Promise<Mod02Context> {
  const pool = getMod02Pool();
  const existing = await pool.query(
    `SELECT company_id FROM adm_companies WHERE company_code = $1 LIMIT 1`,
    [companyCode]
  );
  if (existing.rows.length) {
    const cid = Number(existing.rows[0].company_id);
    const usr = await pool.query(
      `SELECT user_id FROM adm_users WHERE company_id = $1 ORDER BY user_id ASC LIMIT 1`,
      [cid]
    );
    return {
      companyId: cid,
      userId: usr.rows.length ? Number(usr.rows[0].user_id) : 1,
      branchId: null,
    };
  }

  const finance = getMod02FinanceService();
  const fa = getMod02FixedAssetsService();
  const created = await finance.createFinanceCompany({
    companyCode,
    legalName,
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    exchangeRateDisplayMode: 'DIRECT',
    decimalsAmounts: 0,
    enableBudget: false,
    fiscalYear: 2026,
  });
  const ctx: Mod02Context = {
    companyId: created.companyId,
    userId: created.adminUserId,
    branchId: created.mainBranchId,
  };

  await finance.seedStandard8DrawerAccounts(ctx);
  await finance.setExchangeRate(ctx, 'USD', '2026-01-01', '7550');
  await finance.setExchangeRate(ctx, 'USD', '2026-11-30', '7550');

  await finance.configureCostDimension(ctx, { dimCode: 1, dimName: 'Unidad de Negocio' });
  await finance.configureCostDimension(ctx, { dimCode: 2, dimName: 'Departamento' });
  await finance.createCostCenter(ctx, { dimCode: 1, code: 'ADM', name: 'Administración Central' });
  await finance.createCostCenter(ctx, { dimCode: 1, code: 'COM', name: 'Comercial y Ventas' });

  const scen = await finance.createBudgetScenario(ctx, {
    name: 'Presupuesto Principal 2026',
    fiscalYear: 2026,
    isMainScenario: true,
  });
  await finance.createBudgetDistributionMethod(ctx, {
    name: 'Igual Mensual',
    monthlyWeights: Array(12).fill('1'),
  });
  await finance.upsertAccountBudget(ctx, {
    scenarioId: scen.scenarioId,
    accountCode: '6.1.01.001',
    annualDebitLc: '120000000',
  });

  await fa.upsertDepreciationArea(ctx, {
    code: 'IFRS_MAIN',
    name: 'Área Contable NIIF Principal',
    areaType: 'POSTING_TO_GL',
    postingMethod: 'INDIRECT',
    retirementPostingMode: 'NET',
    isMainArea: true,
  });
  await fa.upsertDepreciationType(ctx, {
    code: 'LINEAL_60M',
    name: 'Lineal 60 Meses',
    method: 'STRAIGHT_LINE',
  });
  await fa.upsertDepreciationType(ctx, {
    code: 'DDB_SL',
    name: 'Saldo Decreciente 200% + Cambio a Lineal',
    method: 'DECLINING_BALANCE',
    decliningFactor: '2.0',
    switchToStraightLine: true,
  });
  await fa.upsertAccountDetermination(ctx, {
    code: 'AF_DEFAULT',
    name: 'Determinación Estándar Activos Fijos',
    assetBalanceAcctCode: '1.2.01.001',
    acquisitionClearingAcctCode: '1.2.09.001',
    accumDepAcctCode: '1.2.01.099',
    depExpenseAcctCode: '6.1.02.001',
    revaluationReserveAcctCode: '3.3.01.001',
    retirementRevenueAcctCode: '8.1.01.001',
    retirementNbvAcctCode: '6.2.09.001',
    retirementGainAcctCode: '4.2.09.001',
    retirementLossAcctCode: '6.2.09.001',
  });
  await fa.createAssetClass(ctx, {
    code: 'RODADOS',
    name: 'Vehículos y Rodados (Dec. 3.182/19)',
    areas: [
      {
        areaCode: 'IFRS_MAIN',
        acctDetCode: 'AF_DEFAULT',
        depTypeCode: 'LINEAL_60M',
        usefulLifeMonths: 60,
        salvageValuePct: '20',
      },
    ],
  });
  await fa.createAssetClass(ctx, {
    code: 'EQUIPOS_INF',
    name: 'Equipos Informáticos y Hardware',
    areas: [
      {
        areaCode: 'IFRS_MAIN',
        acctDetCode: 'AF_DEFAULT',
        depTypeCode: 'LINEAL_60M',
        usefulLifeMonths: 24,
        salvageValuePct: '10',
      },
    ],
  });
  await fa.createAssetClass(ctx, {
    code: 'MUEBLES_UTILES',
    name: 'Muebles, Útiles y Enseres',
    areas: [
      {
        areaCode: 'IFRS_MAIN',
        acctDetCode: 'AF_DEFAULT',
        depTypeCode: 'LINEAL_60M',
        usefulLifeMonths: 60,
        salvageValuePct: '10',
      },
    ],
  });

  return ctx;
}

export function resolveDefaultMod02Permissions(
  method: string,
  pathname: string
): readonly ErpPermissionCode[] {
  if (!pathname.startsWith('/api/v1/finance')) {
    return [];
  }
  const m = method.toUpperCase();
  const isRead = m === 'GET' || m === 'HEAD';
  if (pathname.startsWith('/api/v1/finance/period-end-closing')) {
    return isRead
      ? ['FIN.LEDGER.READ', 'FIN.TAX_CLOSE.READ']
      : ['FIN.LEDGER.POST', 'FIN.TAX_CLOSE.POST'];
  }
  if (pathname.startsWith('/api/v1/finance/tax-py')) {
    return isRead
      ? ['FIN.TAX_CLOSE.READ', 'FIN.TAX_CLOSE.EXPORT', 'FIN.LEDGER.READ']
      : ['FIN.LEDGER.POST', 'FIN.TAX_CLOSE.EXPORT', 'FIN.TAX_CLOSE.POST'];
  }
  if (
    pathname.startsWith('/api/v1/finance/reports/') ||
    pathname === '/api/v1/finance/journal-entries/simulate'
  ) {
    return ['FIN.LEDGER.READ', 'FIN.TAX_CLOSE.READ', 'RPT.STANDARD.READ'];
  }
  return isRead ? ['FIN.LEDGER.READ', 'FIN.TAX_CLOSE.READ'] : ['FIN.LEDGER.POST'];
}

export async function resolveMod02ContextFromRequest(
  req: NextRequest,
  options?: { requiredPermissions?: readonly ErpPermissionCode[] }
): Promise<{
  ctx: Mod02Context;
  gateCompanyId: string;
  rlsStatements: string[];
}> {
  const enforceFinanceRbac = (ctx: Mod02Context): void => {
    const perms =
      options?.requiredPermissions ??
      resolveDefaultMod02Permissions(req.method, req.nextUrl.pathname);
    if (perms.length > 0 || options?.requiredPermissions !== undefined) {
      assertErpPermissions(ctx, perms);
    }
  };
  const authHeader = req.headers.get('authorization');
  let gateCompanyId: string | null = null;
  let rlsStatements: string[] = [];

  const allowDirectPgBypass =
    isDirectPgTestBypassAllowed() && Boolean(req.headers.get('x-mod02-direct-pg'));
  let verifiedUserIdRaw: string | null = null;
  let verifiedBranchIdRaw: string | null = null;
  if (authHeader?.startsWith('Bearer ') && !allowDirectPgBypass) {
    if (process.env.VITEST !== 'true') {
      throw new Mod02ApiError(
        401,
        'AUTH_BEARER_DISABLED',
        'Autenticación ERP mediante sesión de Portal ERP requerida.'
      );
    }
    const meta = extractGateRequestMeta(req);
    const verified = await getErpAuthGateRuntime().requireErpTenantAuth({
      authorizationHeader: meta.authorizationHeader,
      headerCompanyId: meta.headerCompanyId,
      selectedBranchId: meta.selectedBranchId,
    });
    gateCompanyId = verified.rlsContext.currentCompanyId;
    verifiedUserIdRaw = verified.rlsContext.currentUserId;
    verifiedBranchIdRaw = verified.rlsContext.currentBranchId ?? null;
    rlsStatements = verified.rlsContext.sqlSetLocalStatements;
  }

  if (!authHeader?.startsWith('Bearer ') && !allowDirectPgBypass) {
    const cookieCtx = await resolveErpSessionContextFromCookie(req);
    if (cookieCtx) {
      const ctx: Mod02Context = {
        companyId: cookieCtx.companyId,
        userId: cookieCtx.userId,
        branchId: cookieCtx.branchId,
        roleCode: cookieCtx.roleCode,
        dataScope: cookieCtx.dataScope,
        allowedBranchIds: cookieCtx.allowedBranchIds,
        allowedPosRegisters: cookieCtx.allowedPosRegisters,
        effectivePermissions: cookieCtx.effectivePermissions,
      };
      enforceFinanceRbac(ctx);
      return {
        ctx,
        gateCompanyId: String(cookieCtx.companyId),
        rlsStatements: [`SET LOCAL app.current_company_id = '${cookieCtx.companyId}'`],
      };
    }
  }

  if (!authHeader?.startsWith('Bearer ') && !isUnauthenticatedAccessAllowed()) {
    throw new Mod02ApiError(401, 'AUTH_REQUIRED', 'Autenticación requerida (Sitto ID o Bearer).');
  }

  const explicitCompanyId =
    parsePositiveInt(req.headers.get('x-company-id')) ??
    parsePositiveInt(req.nextUrl.searchParams.get('companyId'));
  const explicitUserId =
    parsePositiveInt(req.headers.get('x-user-id')) ??
    parsePositiveInt(req.nextUrl.searchParams.get('userId'));
  const explicitBranchId = parsePositiveInt(req.headers.get('x-branch-id'));

  if (gateCompanyId && !allowDirectPgBypass) {
    const numericGateCompanyId = parsePositiveInt(gateCompanyId);
    if (numericGateCompanyId && explicitCompanyId && explicitCompanyId !== numericGateCompanyId) {
      throw new Mod02ApiError(
        403,
        'TENANT_SPOOFING_BLOCKED',
        'El tenant solicitado no coincide con el token autenticado.'
      );
    }

    const seeded = await seedCompanyDefaultsIfEmpty(
      gateCompanyId,
      `Empresa ${gateCompanyId}`
    );
    if (explicitCompanyId && explicitCompanyId !== seeded.companyId) {
      throw new Mod02ApiError(
        403,
        'TENANT_SPOOFING_BLOCKED',
        'El tenant solicitado no coincide con el token autenticado.'
      );
    }
    const ctx: Mod02Context = {
      companyId: seeded.companyId,
      userId: parsePositiveInt(verifiedUserIdRaw) ?? seeded.userId,
      branchId: parsePositiveInt(verifiedBranchIdRaw) ?? seeded.branchId,
    };
    enforceFinanceRbac(ctx);
    return {
      ctx,
      gateCompanyId,
      rlsStatements,
    };
  }

  if (explicitCompanyId) {
    const ctx: Mod02Context = {
      companyId: explicitCompanyId,
      userId: explicitUserId ?? 1,
      branchId: explicitBranchId,
    };
    enforceFinanceRbac(ctx);
    return {
      ctx,
      gateCompanyId: gateCompanyId ?? String(explicitCompanyId),
      rlsStatements: rlsStatements.length
        ? rlsStatements
        : [`SET LOCAL app.current_company_id = '${explicitCompanyId}'`],
    };
  }

  if (gateCompanyId) {
    const seeded = await seedCompanyDefaultsIfEmpty(
      gateCompanyId,
      `Empresa ${gateCompanyId}`
    );
    const ctx: Mod02Context = {
      companyId: seeded.companyId,
      userId: explicitUserId ?? seeded.userId,
      branchId: explicitBranchId ?? seeded.branchId,
    };
    enforceFinanceRbac(ctx);
    return {
      ctx,
      gateCompanyId,
      rlsStatements,
    };
  }

  if (!isUnauthenticatedAccessAllowed()) {
    throw new Mod02ApiError(
      401,
      'AUTH_REQUIRED',
      'Autenticación requerida (Sitto ID o Bearer).'
    );
  }

  const pool = getMod02Pool();
  const first = await pool.query(
    `SELECT company_id FROM adm_companies
     ORDER BY (company_code = 'GRUPO-IND-SUR-PY') DESC, company_id ASC
     LIMIT 1`
  );
  if (first.rows.length) {
    const cid = Number(first.rows[0].company_id);
    const usr = await pool.query(
      `SELECT user_id FROM adm_users WHERE company_id = $1 ORDER BY user_id ASC LIMIT 1`,
      [cid]
    );
    const ctx: Mod02Context = {
      companyId: cid,
      userId: explicitUserId ?? (usr.rows.length ? Number(usr.rows[0].user_id) : 1),
      branchId: explicitBranchId,
    };
    enforceFinanceRbac(ctx);
    return {
      ctx,
      gateCompanyId: String(cid),
      rlsStatements: [`SET LOCAL app.current_company_id = '${cid}'`],
    };
  }

  if (!isDemoSeedingAllowed()) {
    throw new Mod02ApiError(
      404,
      'COMPANY_NOT_PROVISIONED',
      'No existe una sociedad activa en Finanzas. Creá o seleccioná una sociedad en el Gate ERP.'
    );
  }

  const seeded = await seedCompanyDefaultsIfEmpty(
    'SITTO-PY-01',
    'Sitto Tecnología Empresarial S.A.'
  );
  const ctx: Mod02Context = {
    companyId: seeded.companyId,
    userId: explicitUserId ?? seeded.userId,
    branchId: explicitBranchId ?? seeded.branchId,
  };
  enforceFinanceRbac(ctx);
  return {
    ctx,
    gateCompanyId: String(seeded.companyId),
    rlsStatements: [`SET LOCAL app.current_company_id = '${seeded.companyId}'`],
  };
}

export function mod02ErrorResponse(err: unknown) {
  if (err instanceof Mod02ApiError) {
    return NextResponse.json(
      {
        type: `https://erp.sitto.app/errors/finance/${err.code.toLowerCase()}`,
        status: err.statusCode,
        code: err.code,
        detail: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
      { status: err.statusCode, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  if (err instanceof ErpGateError) {
    return erpGateErrorResponse(err);
  }
  console.error(
    JSON.stringify({
      level: 'error',
      scope: 'mod02-http',
      error: err instanceof Error ? err.message : String(err),
    })
  );
  return NextResponse.json(
    {
      type: 'https://erp.sitto.app/errors/internal',
      status: 500,
      code: 'MOD02_INTERNAL_ERROR',
      detail:
        process.env.VITEST === 'true' && err instanceof Error
          ? err.message
          : 'Error interno del servidor en Finanzas.',
    },
    { status: 500, headers: { 'Cache-Control': 'no-store' } }
  );
}
