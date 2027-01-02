import { NextRequest, NextResponse } from 'next/server';
import { isUnauthenticatedAccessAllowed } from '@/lib/demo-mode';
import {
  createCompanyBodySchema,
  parseWithSchema,
  validationErrorResponse,
} from '@/lib/sitto-validation';
import { processIamSyncOutboxBatch } from '@/modules/administration/erp-governance-pg.service';
import { resolveErpCookieIdentity } from '@/modules/administration/erp-session-auth';
import {
  assertMod01Authenticated,
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';
import { Mod01ApiError } from '@/modules/administration/mod01-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const service = getMod01Service();
    if (isUnauthenticatedAccessAllowed()) {
      const [companies, overview] = await Promise.all([
        service.listCompaniesUnscoped(),
        service.getOverviewSnapshot(ctx),
      ]);
      return NextResponse.json(
        { activeContext: ctx, companies, overview },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const overview = await service.getOverviewSnapshot(ctx);
    const companies = overview.company ? [overview.company] : [];
    return NextResponse.json(
      { activeContext: ctx, companies, overview },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof Mod01ApiError && err.code === 'COMPANY_NOT_PROVISIONED') {
      return NextResponse.json(
        { activeContext: null, companies: [], overview: null },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    const cookieIdentity = !authHeader?.startsWith('Bearer ')
      ? await resolveErpCookieIdentity(req)
      : null;

    if (!cookieIdentity) {
      await assertMod01Authenticated(req);
    } else if (!cookieIdentity.session.account.hasPassword) {
      throw new Mod01ApiError(
        403,
        'IAM_PASSWORD_REQUIRED',
        'Definí primero una contraseña en tu cuenta Centro ID antes de crear una empresa.'
      );
    } else if (!cookieIdentity.canCreateErpCompany) {
      throw new Mod01ApiError(
        403,
        'ERP_COMPANY_CREATION_REQUIRED',
        'Tu cuenta puede operar como miembro invitado, pero necesitás un plan pago o aprobación de administración para crear una sociedad propia.'
      );
    } else if (cookieIdentity.ownedErpCompaniesCount >= cookieIdentity.maxErpCompanies) {
      throw new Mod01ApiError(
        403,
        'ERP_COMPANY_LIMIT_REACHED',
        `Alcanzaste el límite de ${cookieIdentity.maxErpCompanies} ${cookieIdentity.maxErpCompanies === 1 ? 'empresa' : 'empresas'} para tu plan ${cookieIdentity.effectivePlanCode} (Core: hasta 1; Pro: hasta 2; Enterprise: desde 3, ampliable según demanda y precio a convenir).`
      );
    }

    const rawBody: unknown = await req.json();
    const parsedBody = parseWithSchema(createCompanyBodySchema, rawBody);
    if (!parsedBody.ok) {
      return validationErrorResponse(parsedBody.error);
    }
    const body = parsedBody.data as Parameters<
      ReturnType<typeof getMod01Service>['createCompany']
    >[0] & {
      pyLegalEntityType?: string | null;
      pyTaxRegime?: string | null;
    };
    const idempotencyKey = req.headers.get('idempotency-key') ?? undefined;
    const normalizedEntityType =
      body.legalEntityType ??
      (body.pyLegalEntityType as Parameters<ReturnType<typeof getMod01Service>['createCompany']>[0]['legalEntityType'] | undefined) ??
      undefined;
    const normalizedTaxRegime =
      body.taxRegime ??
      (body.pyTaxRegime as Parameters<ReturnType<typeof getMod01Service>['createCompany']>[0]['taxRegime'] | undefined) ??
      undefined;

    const created = await getMod01Service().createCompany({
      ...body,
      legalEntityType: normalizedEntityType,
      taxRegime: normalizedTaxRegime,
      founderSittoAccountId: cookieIdentity?.sittoAccountId ?? body.founderSittoAccountId ?? null,
      founderHandle: cookieIdentity?.session.account.handle ?? body.founderHandle ?? null,
      adminUserCode: cookieIdentity
        ? cookieIdentity.session.account.handle.slice(0, 40)
        : body.adminUserCode,
      adminFullName:
        body.adminFullName ??
        (cookieIdentity ? cookieIdentity.session.account.fullName : undefined),
      adminEmail:
        body.adminEmail ??
        (cookieIdentity ? cookieIdentity.session.account.email : undefined),
      // El creador define su Credencial ERP obligatoriamente en su primer ingreso por el Gate
      adminErpPassword: cookieIdentity ? null : body.adminErpPassword,
      idempotencyKey,
    });

    if (cookieIdentity && created?.company?.companyId && created?.adminUser?.userId) {
      await processIamSyncOutboxBatch(20).catch(() => undefined);
      return NextResponse.json(
        {
          ...created,
          requiresFirstLoginSetup: true,
          companyCode: created.company.companyCode,
          landingRoute: '/erp/gate',
          message: `Empresa ${created.company.companyCode} creada. Ingresá en el Portal ERP con tu contraseña de Centro ID para definir tu Credencial ERP en tu primer acceso.`,
        },
        { status: 201, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
