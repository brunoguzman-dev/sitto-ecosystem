import { NextRequest, NextResponse } from 'next/server';
import { getLatestErpAccessRequestForAccount } from '@/iam/erp-access-requests-pg.service';
import {
  resolveErpCookieIdentity,
  SITTO_ERP_SESSION_COOKIE,
} from '@/modules/administration/erp-session-auth';
import { validateErpSessionByToken } from '@/modules/administration/erp-governance-pg.service';
import { mod01ErrorResponse } from '@/modules/administration/mod01-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const identity = await resolveErpCookieIdentity(req, {
      allowUnenrolledForInvite: true,
    });
    if (!identity) {
      return NextResponse.json(
        {
          authenticated: false,
          account: null,
          entitlements: null,
          companies: [],
          activeSession: null,
          latestRequest: null,
        },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const erpToken = req.cookies.get(SITTO_ERP_SESSION_COOKIE)?.value?.trim();
    const [activeSession, latestRequest] = await Promise.all([
      erpToken
        ? validateErpSessionByToken({
            plainToken: erpToken,
            sittoAccountId: identity.sittoAccountId,
          }).catch(() => null)
        : Promise.resolve(null),
      getLatestErpAccessRequestForAccount(identity.sittoAccountId).catch(() => null),
    ]);

    return NextResponse.json(
      {
        authenticated: true,
        account: {
          sittoAccountId: identity.sittoAccountId,
          handle: identity.session.account.handle,
          fullName: identity.session.account.fullName,
          email: identity.session.account.email,
          mfaEnabled: Boolean(identity.session.account.mfaEnabled),
        },
        entitlements: {
          canCreateErpCompany: identity.canCreateErpCompany,
          canAccessErp: identity.canAccessErp,
          erpAccess: identity.erpAccess,
          erpMembershipsCount: identity.authorizedCompanies.length,
          erpBlockedReason: identity.erpBlockedReason,
        },
        companies: identity.authorizedCompanies,
        activeSession: activeSession
          ? {
              erpSessionId: activeSession.erpSessionId,
              companyId: activeSession.companyId,
              userId: activeSession.userId,
              branchId: activeSession.branchId,
              posRegister: activeSession.posRegister,
              roleCode: activeSession.roleCode,
              isPrimaryOwner: activeSession.isPrimaryOwner,
              dataScope: activeSession.dataScope,
              landingRoute: activeSession.landingRoute,
              sessionEpoch: activeSession.sessionEpoch,
            }
          : null,
        latestRequest,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
