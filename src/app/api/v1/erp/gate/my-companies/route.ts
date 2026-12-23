import { NextRequest, NextResponse } from 'next/server';
import { getLatestErpAccessRequestForAccount } from '@/iam/erp-access-requests-pg.service';
import {
  resolveErpCookieIdentity,
  SITTO_ERP_SESSION_COOKIE,
} from '@/modules/administration/erp-session-auth';
import {
  getActiveErpSessionForAccount,
  validateErpSessionByToken,
} from '@/modules/administration/erp-governance-pg.service';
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
    const [cookieSession, accountSession, latestRequest] = await Promise.all([
      erpToken
        ? validateErpSessionByToken({
            plainToken: erpToken,
            sittoAccountId: identity.sittoAccountId,
          }).catch(() => null)
        : Promise.resolve(null),
      getActiveErpSessionForAccount(identity.sittoAccountId).catch(() => null),
      getLatestErpAccessRequestForAccount(identity.sittoAccountId).catch(() => null),
    ]);

    const matchedCompany = cookieSession
      ? identity.authorizedCompanies.find((c) => c.companyId === cookieSession.companyId)
      : null;

    const activeSession = cookieSession
      ? {
          erpSessionId: cookieSession.erpSessionId,
          companyId: cookieSession.companyId,
          companyCode: matchedCompany?.companyCode ?? accountSession?.companyCode ?? '',
          legalName: matchedCompany?.legalName ?? accountSession?.legalName ?? '',
          userId: cookieSession.userId,
          userCode: matchedCompany?.userCode ?? accountSession?.userCode ?? '',
          branchId: cookieSession.branchId,
          posRegister: cookieSession.posRegister,
          roleCode: cookieSession.roleCode,
          isPrimaryOwner: cookieSession.isPrimaryOwner,
          dataScope: cookieSession.dataScope,
          landingRoute: cookieSession.landingRoute,
          sessionEpoch: cookieSession.sessionEpoch,
          expiresAt: accountSession?.expiresAt ?? null,
          fromCurrentBrowser: true,
        }
      : accountSession
        ? {
            erpSessionId: accountSession.erpSessionId,
            companyId: accountSession.companyId,
            companyCode: accountSession.companyCode,
            legalName: accountSession.legalName,
            userId: accountSession.userId,
            userCode: accountSession.userCode,
            branchId: accountSession.branchId,
            posRegister: accountSession.posRegister,
            roleCode: accountSession.roleCode,
            isPrimaryOwner: false,
            dataScope: accountSession.dataScope,
            landingRoute: accountSession.landingRoute,
            sessionEpoch: accountSession.sessionEpoch,
            expiresAt: accountSession.expiresAt,
            fromCurrentBrowser: false,
          }
        : null;

    return NextResponse.json(
      {
        authenticated: true,
        account: {
          sittoAccountId: identity.sittoAccountId,
          handle: identity.session.account.handle,
          fullName: identity.session.account.fullName,
          email: identity.session.account.email,
          mfaEnabled: Boolean(identity.session.account.mfaEnabled),
          hasPassword: Boolean(identity.session.account.hasPassword),
        },
        entitlements: {
          effectivePlanCode: identity.effectivePlanCode,
          canCreateErpCompany: identity.canCreateErpCompany,
          maxErpCompanies: identity.maxErpCompanies,
          maxErpCompaniesOverride: identity.maxErpCompaniesOverride,
          ownedErpCompaniesCount: identity.ownedErpCompaniesCount,
          remainingErpCompanySlots: identity.remainingErpCompanySlots,
          canAccessErp: identity.canAccessErp,
          erpAccess: identity.erpAccess,
          erpMembershipsCount: identity.authorizedCompanies.length,
          erpBlockedReason: identity.erpBlockedReason,
        },
        // Nunca exponemos la lista de empresas en el Gate (cero enumeración de tenants)
        companies: [],
        activeSession,
        latestRequest,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
