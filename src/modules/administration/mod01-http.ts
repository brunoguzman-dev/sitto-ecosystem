import { NextRequest, NextResponse } from 'next/server';
import { erpGateErrorResponse, extractGateRequestMeta } from '@/erp/auth-gate/http';
import { getErpAuthGateRuntime } from '@/erp/auth-gate/runtime';
import { ErpGateError } from '@/erp/auth-gate/types';
import {
  isDemoSeedingAllowed,
  isDirectPgTestBypassAllowed,
  isUnauthenticatedAccessAllowed,
} from '@/lib/demo-mode';
import {
  resolveErpSessionContextFromCookie,
  type ErpCookieSessionContext,
} from './erp-session-auth';
import type { ErpPermissionCode } from './erp-rbac-domain';
import { assertErpPermissions } from './erp-rbac-guard';
import { Mod01AdministrationPgService, type Mod01Context } from './mod01-postgres.service';
import { Mod01ApiError } from './mod01-shared';

let sharedMod01Service: Mod01AdministrationPgService | null = null;

export function getMod01Service(): Mod01AdministrationPgService {
  if (!sharedMod01Service) {
    sharedMod01Service = new Mod01AdministrationPgService();
  }
  return sharedMod01Service;
}

function parsePositiveInt(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const parsed = Number(raw.trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

async function ensureDefaultSeedCompany(
  service: Mod01AdministrationPgService
): Promise<Mod01Context> {
  const existing = await service.listCompaniesUnscoped();
  if (existing.length > 0) {
    const preferred =
      existing.find((c) => c.companyCode === 'GRUPO-IND-SUR-PY') ?? existing[0];
    const ctx: Mod01Context = { companyId: preferred.companyId, userId: 1 };
    return ctx;
  }

  const created = await service.createCompany({
    companyCode: 'SITTO-PY-01',
    legalName: 'Sitto Tecnología Empresarial S.A.',
    tradeName: 'Sitto ERP Paraguay',
    localCurrency: 'PYG',
    systemCurrency: 'USD',
    taxId: '80098765-9',
    countryCode: 'PY',
    localizationCode: 'PY-SIFEN',
    exchangeRateDisplayMode: 'DIRECT',
    usePerpetualInventory: true,
    defaultValuationMethod: 'MOVING_AVERAGE',
    glDeterminationMode: 'ADVANCED',
    adminUserCode: 'manager',
    adminFullName: 'Dirección Administrativa',
    adminEmail: 'admin@sitto.py',
  });

  const ctx: Mod01Context = {
    companyId: created.company.companyId,
    userId: created.adminUser.userId,
    branchId: created.mainBranch.branchId,
  };

  await service.generateFiscalYear(ctx, {
    fiscalYear: 2026,
    subperiodType: 'MONTH',
    periodIndId: created.defaultPeriodIndId,
  });

  const invAcct = await service.upsertChartAccount(ctx, {
    accountCode: '110400001',
    accountName: 'Mercaderías Inventario General',
    isInventoryAccount: true,
  });
  await service.upsertChartAccount(ctx, {
    accountCode: '310000001',
    accountName: 'Cuenta Puente Saldos Iniciales',
  });
  await service.upsertChartAccount(ctx, {
    accountCode: '110100001',
    accountName: 'Caja y Bancos Operativa',
  });
  const arAcct = await service.upsertChartAccount(ctx, {
    accountCode: '110200001',
    accountName: 'Clientes Cuentas por Cobrar',
    isControlAccount: true,
  });
  await service.upsertChartAccount(ctx, {
    accountCode: '210100001',
    accountName: 'Proveedores Cuentas por Pagar',
    isControlAccount: true,
  });

  await service.createWarehouse(ctx, {
    warehouseCode: '01',
    name: 'Depósito Central',
    branchId: created.mainBranch.branchId,
    inventoryAccountId: invAcct.accountId,
  });

  await service.createBusinessPartner(ctx, {
    bpCode: 'C0001',
    bpName: 'Distribuidora del Sur S.R.L.',
    bpType: 'CUSTOMER',
    taxId: '80012345-0',
    email: 'facturacion@delsur.com.py',
    controlAccountId: arAcct.accountId,
    creditLimitLc: '50000000',
    commitmentLimitLc: '65000000',
  });

  return ctx;
}

export interface Mod01VerifiedAuth {
  companyIdRaw: string;
  userIdRaw: string;
  branchIdRaw: string | null;
  cookieCtx?: ErpCookieSessionContext;
}

export async function assertMod01Authenticated(
  req: NextRequest
): Promise<Mod01VerifiedAuth | null> {
  const authHeader = req.headers.get('authorization');
  const allowDirectPgBypass =
    isDirectPgTestBypassAllowed() && Boolean(req.headers.get('x-mod01-direct-pg'));
  if (authHeader?.startsWith('Bearer ') && !allowDirectPgBypass) {
    if (process.env.VITEST !== 'true') {
      throw new Mod01ApiError(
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
    return {
      companyIdRaw: verified.rlsContext.currentCompanyId,
      userIdRaw: verified.rlsContext.currentUserId,
      branchIdRaw: verified.rlsContext.currentBranchId ?? null,
    };
  }

  if (!authHeader?.startsWith('Bearer ') && !allowDirectPgBypass) {
    const cookieCtx = await resolveErpSessionContextFromCookie(req);
    if (cookieCtx) {
      return {
        companyIdRaw: String(cookieCtx.companyId),
        userIdRaw: String(cookieCtx.userId),
        branchIdRaw: cookieCtx.branchId !== null ? String(cookieCtx.branchId) : null,
        cookieCtx,
      };
    }
  }

  if (!authHeader?.startsWith('Bearer ') && !isUnauthenticatedAccessAllowed()) {
    throw new Mod01ApiError(401, 'AUTH_REQUIRED', 'Autenticación requerida (Sitto ID o Bearer).');
  }
  return null;
}

export function resolveDefaultMod01Permissions(
  method: string,
  pathname: string
): readonly ErpPermissionCode[] {
  const m = method.toUpperCase();
  const isRead = m === 'GET' || m === 'HEAD';

  if (
    pathname.startsWith('/api/v1/admin/auth-policy') ||
    pathname.startsWith('/api/v1/admin/security')
  ) {
    return ['ADM.SECURITY.MANAGE'];
  }
  if (
    pathname.startsWith('/api/v1/admin/members') ||
    pathname.startsWith('/api/v1/admin/users') ||
    pathname.startsWith('/api/v1/admin/invites') ||
    pathname.startsWith('/api/v1/admin/authorizations')
  ) {
    return ['ADM.USERS.MANAGE', 'ADM.INVITES.MANAGE', 'ADM.COMPANY.MANAGE'];
  }
  if (isRead) {
    if (
      pathname.startsWith('/api/v1/admin/modules') ||
      pathname.startsWith('/api/v1/admin/readiness') ||
      pathname.startsWith('/api/v1/admin/company-settings') ||
      pathname.startsWith('/api/v1/admin/company-branding') ||
      pathname.startsWith('/api/v1/admin/branches') ||
      pathname.startsWith('/api/v1/admin/currencies') ||
      pathname.startsWith('/api/v1/admin/exchange-rates') ||
      pathname.startsWith('/api/v1/admin/document-series') ||
      pathname.startsWith('/api/v1/admin/timbrados') ||
      pathname.startsWith('/api/v1/admin/posting-periods') ||
      pathname.startsWith('/api/v1/admin/definitions') ||
      pathname.startsWith('/api/v1/admin/alerts') ||
      pathname.startsWith('/api/v1/admin/approvals') ||
      pathname.startsWith('/api/v1/admin/gl-determination') ||
      pathname.startsWith('/api/v1/admin/data-ownership') ||
      pathname.startsWith('/api/v1/admin/extensibility')
    ) {
      return [
        'ADM.COMPANY.MANAGE',
        'ADM.TIMBRADOS.MANAGE',
        'ERP.DASHBOARD.VIEW',
        'FIN.LEDGER.READ',
        'SALES.DOCS.READ',
        'POS.OPERATE',
        'INV.STOCK.READ',
        'CRM.ACCESS',
      ];
    }
    return ['ADM.COMPANY.MANAGE', 'ADM.USERS.MANAGE'];
  }

  if (pathname.startsWith('/api/v1/admin/timbrados')) {
    return ['ADM.TIMBRADOS.MANAGE', 'ADM.COMPANY.MANAGE'];
  }
  if (
    pathname.startsWith('/api/v1/admin/posting-periods') ||
    pathname.startsWith('/api/v1/admin/opening-balances') ||
    pathname.startsWith('/api/v1/admin/gl-determination') ||
    pathname.startsWith('/api/v1/admin/exchange-rates') ||
    pathname.startsWith('/api/v1/admin/currencies')
  ) {
    return ['ADM.COMPANY.MANAGE', 'FIN.LEDGER.POST'];
  }
  return ['ADM.COMPANY.MANAGE', 'ADM.USERS.MANAGE'];
}

export async function resolveMod01ContextFromRequest(
  req: NextRequest,
  options?: {
    requiredPermissions?: readonly ErpPermissionCode[];
    requireOwnerAdmin?: boolean;
  }
): Promise<Mod01Context> {
  const verified = await assertMod01Authenticated(req);

  const service = getMod01Service();
  const explicitCompanyId =
    parsePositiveInt(req.headers.get('x-company-id')) ??
    parsePositiveInt(req.nextUrl.searchParams.get('companyId'));
  const explicitUserId =
    parsePositiveInt(req.headers.get('x-user-id')) ??
    parsePositiveInt(req.nextUrl.searchParams.get('userId')) ??
    1;
  const explicitBranchId = parsePositiveInt(req.headers.get('x-branch-id'));

  const enforceMod01Rbac = (ctx: Mod01Context): Mod01Context => {
    const perms =
      options?.requiredPermissions ??
      resolveDefaultMod01Permissions(req.method, req.nextUrl.pathname);
    assertErpPermissions(ctx, perms, {
      requireOwnerAdmin: options?.requireOwnerAdmin,
    });
    return ctx;
  };

  if (verified !== null) {
    let resolvedCompanyId = parsePositiveInt(verified.companyIdRaw);
    if (!resolvedCompanyId) {
      const existing = await service.listCompaniesUnscoped();
      const matched = existing.find((c) => c.companyCode === verified.companyIdRaw);
      if (!matched) {
        throw new Mod01ApiError(
          404,
          'COMPANY_NOT_PROVISIONED',
          'La sociedad del token autenticado no está provisionada en Gestión.'
        );
      }
      resolvedCompanyId = matched.companyId;
    }

    if (explicitCompanyId && explicitCompanyId !== resolvedCompanyId) {
      throw new Mod01ApiError(
        403,
        'TENANT_SPOOFING_BLOCKED',
        'El tenant solicitado no coincide con el token autenticado.'
      );
    }

    return enforceMod01Rbac({
      companyId: resolvedCompanyId,
      userId: parsePositiveInt(verified.userIdRaw) ?? 1,
      branchId: parsePositiveInt(verified.branchIdRaw) ?? undefined,
      ...(verified.cookieCtx
        ? {
            roleCode: verified.cookieCtx.roleCode,
            dataScope: verified.cookieCtx.dataScope,
            allowedBranchIds: verified.cookieCtx.allowedBranchIds,
            allowedPosRegisters: verified.cookieCtx.allowedPosRegisters,
            effectivePermissions: verified.cookieCtx.effectivePermissions,
          }
        : {}),
    });
  }

  if (explicitCompanyId) {
    return enforceMod01Rbac({
      companyId: explicitCompanyId,
      userId: explicitUserId,
      branchId: explicitBranchId,
    });
  }

  const existing = await service.listCompaniesUnscoped();
  if (existing.length > 0) {
    const preferred =
      existing.find((c) => c.companyCode === 'GRUPO-IND-SUR-PY') ?? existing[0];
    return enforceMod01Rbac({
      companyId: preferred.companyId,
      userId: explicitUserId || 1,
      branchId: explicitBranchId,
    });
  }

  if (!isDemoSeedingAllowed()) {
    throw new Mod01ApiError(
      404,
      'COMPANY_NOT_PROVISIONED',
      'No existe una sociedad configurada. Completá el alta inicial de sociedad en Sitto ERP.'
    );
  }

  const seeded = await ensureDefaultSeedCompany(service);
  return enforceMod01Rbac({
    companyId: seeded.companyId,
    userId: explicitUserId || seeded.userId,
    branchId: explicitBranchId ?? seeded.branchId,
  });
}

export function mod01ErrorResponse(err: unknown) {
  if (err instanceof Mod01ApiError) {
    return NextResponse.json(
      {
        type: `https://erp.sitto.app/errors/admin/${err.code.toLowerCase()}`,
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
      scope: 'mod01-http',
      error: err instanceof Error ? err.message : String(err),
    })
  );
  return NextResponse.json(
    {
      type: 'https://erp.sitto.app/errors/internal',
      status: 500,
      code: 'MOD01_INTERNAL_ERROR',
      detail:
        process.env.VITEST === 'true' && err instanceof Error
          ? err.message
          : 'Error interno del servidor en Gestión.',
    },
    { status: 500, headers: { 'Cache-Control': 'no-store' } }
  );
}
