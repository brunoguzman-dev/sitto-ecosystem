import { NextRequest, NextResponse } from 'next/server';
import { isUnauthenticatedAccessAllowed } from '@/lib/demo-mode';
import {
  linkCookieAccountToCreatedCompany,
  resolveErpCookieIdentity,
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
    }

    const body = (await req.json()) as Parameters<
      ReturnType<typeof getMod01Service>['createCompany']
    >[0];
    const created = await getMod01Service().createCompany(body);

    if (cookieIdentity && created?.company?.companyId && created?.adminUser?.userId) {
      await linkCookieAccountToCreatedCompany({
        companyId: created.company.companyId,
        adminUserId: created.adminUser.userId,
        sittoAccountId: cookieIdentity.sittoAccountId,
        handle: cookieIdentity.session.account.handle,
      });
    }

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
