import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  IamPgServiceError,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import {
  adminReviewAccountKyc,
  adminUpdateAccountStatus,
  adminUpdateAccountSubscriptionPlan,
  listPlatformAccounts,
} from '@/iam/sitto-id-center-pg.service';
import type {
  SittoAccountStatus,
  SittoKycLevel,
  SittoSubscriptionPlanCode,
  SittoSubscriptionStatus,
} from '@/iam/sitto-id-domain';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const sp = req.nextUrl.searchParams;
    const accounts = await listPlatformAccounts({
      actorAccountId: session.account.sittoAccountId,
      search: sp.get('search') ?? undefined,
      statusFilter: sp.get('status') ?? undefined,
      kycFilter: sp.get('kycStatus') ?? undefined,
      limit: sp.get('limit') ? Number(sp.get('limit')) : 50,
    });
    return NextResponse.json(
      { ok: true, accounts },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      action?: 'SET_STATUS' | 'REVIEW_KYC' | 'SET_PLAN';
      targetAccountId?: string;
      nextStatus?: SittoAccountStatus;
      reason?: string;
      decision?: 'VERIFIED' | 'REJECTED';
      rejectionReason?: string;
      approvedLevel?: SittoKycLevel;
      planCode?: SittoSubscriptionPlanCode;
      planStatus?: SittoSubscriptionStatus;
      notes?: string;
    };

    if (body.action === 'SET_STATUS') {
      const result = await adminUpdateAccountStatus({
        actorAccountId: session.account.sittoAccountId,
        targetAccountId: body.targetAccountId ?? '',
        nextStatus: body.nextStatus ?? 'ACTIVE',
        reason: body.reason ?? '',
        clientIp,
        userAgent,
      });
      return NextResponse.json(result, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    if (body.action === 'REVIEW_KYC') {
      const result = await adminReviewAccountKyc({
        actorAccountId: session.account.sittoAccountId,
        targetAccountId: body.targetAccountId ?? '',
        decision: body.decision ?? 'REJECTED',
        rejectionReason: body.rejectionReason,
        approvedLevel: body.approvedLevel,
        clientIp,
        userAgent,
      });
      return NextResponse.json(result, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    if (body.action === 'SET_PLAN') {
      const result = await adminUpdateAccountSubscriptionPlan({
        actorAccountId: session.account.sittoAccountId,
        targetAccountId: body.targetAccountId ?? '',
        planCode: body.planCode ?? 'FREE',
        status: body.planStatus,
        notes: body.notes,
        clientIp,
        userAgent,
      });
      return NextResponse.json(result, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    throw new IamPgServiceError(
      400,
      'IAM_ADMIN_INVALID_ACTION',
      'Acción administrativa inválida. Usa SET_STATUS, REVIEW_KYC o SET_PLAN.'
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
