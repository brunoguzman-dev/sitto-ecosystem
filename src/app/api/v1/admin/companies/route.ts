import { NextRequest, NextResponse } from 'next/server';
import { isUnauthenticatedAccessAllowed } from '@/lib/demo-mode';
import {
  createErpSession,
  getActiveErpSessionForAccount,
  processIamSyncOutboxBatch,
} from '@/modules/administration/erp-governance-pg.service';
import {
  buildErpSessionCookieOptions,
  resolveErpCookieIdentity,
  SITTO_ERP_SESSION_COOKIE,
} from '@/modules/administration/erp-session-auth';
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
    const [allCompanies, overview] = await Promise.all([
      service.listCompaniesUnscoped(),
      service.getOverviewSnapshot(ctx),
    ]);
    const companies = isUnauthenticatedAccessAllowed()
      ? allCompanies
      : allCompanies.filter((c) => c.companyId === ctx.companyId);
    return NextResponse.json({ activeContext: ctx, companies, overview }, { status: 200 });
  } catch (err) {
    if (err instanceof Mod01ApiError && err.code === 'COMPANY_NOT_PROVISIONED') {
      return NextResponse.json(
        { activeContext: null, companies: [], overview: null },
        { status: 200 }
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
        `Alcanzaste el límite de ${cookieIdentity.maxErpCompanies} ${cookieIdentity.maxErpCompanies === 1 ? 'empresa' : 'empresas'} para tu plan ${cookieIdentity.effectivePlanCode} (Pro: hasta 1; Core y Enterprise: hasta 2, ampliable según demanda y precio a convenir).`
      );
    }

    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod01Service>['createCompany']
    >[0];
    const idempotencyKey = req.headers.get('idempotency-key') ?? undefined;

    const created = await getMod01Service().createCompany({
      ...body,
      founderSittoAccountId: cookieIdentity?.sittoAccountId ?? body.founderSittoAccountId ?? null,
      founderHandle: cookieIdentity?.session.account.handle ?? body.founderHandle ?? null,
      adminUserCode:
        body.adminUserCode ??
        (cookieIdentity ? cookieIdentity.session.account.handle.slice(0, 40) : undefined),
      adminFullName:
        body.adminFullName ??
        (cookieIdentity ? cookieIdentity.session.account.fullName : undefined),
      adminEmail:
        body.adminEmail ??
        (cookieIdentity ? cookieIdentity.session.account.email : undefined),
      idempotencyKey,
    });

    if (cookieIdentity && created?.company?.companyId && created?.adminUser?.userId) {
      await processIamSyncOutboxBatch(20).catch(() => undefined);
      const activeOther = await getActiveErpSessionForAccount(
        cookieIdentity.sittoAccountId
      ).catch(() => null);
      if (activeOther && activeOther.companyId !== created.company.companyId) {
        return NextResponse.json(
          {
            ...created,
            activeSessionConflict: true,
            landingRoute: '/erp/gate',
            message: `Empresa creada. Ya tenés una sesión abierta en ${activeOther.legalName} (${activeOther.companyCode}); cerrala desde el Portal ERP para ingresar a la nueva sociedad.`,
          },
          { status: 201, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const erpSession = await createErpSession({
        companyId: created.company.companyId,
        userId: created.adminUser.userId,
        sittoAccountId: cookieIdentity.sittoAccountId,
        branchId: created.mainBranch.branchId,
        mfaVerified: Boolean(cookieIdentity.session.account.mfaEnabled),
        ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
        userAgent: req.headers.get('user-agent') ?? null,
      });

      const res = NextResponse.json(
        {
          ...created,
          activeSessionConflict: false,
          landingRoute: erpSession.landingRoute,
          roleCode: erpSession.roleCode,
          sessionEpoch: erpSession.sessionEpoch,
        },
        { status: 201, headers: { 'Cache-Control': 'no-store' } }
      );
      res.cookies.set(
        SITTO_ERP_SESSION_COOKIE,
        erpSession.plainToken,
        buildErpSessionCookieOptions()
      );
      return res;
    }

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
