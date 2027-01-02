import { NextRequest, NextResponse } from 'next/server';
import { rejectLegacyRouteOutsideTest } from '@/lib/legacy-route-guard';
import { erpGateErrorResponse, extractGateRequestMeta } from '@/erp/auth-gate/http';
import { getErpAuthGateRuntime } from '@/erp/auth-gate/runtime';
import type { ErpInviteType, ErpLicenseType } from '@/erp/auth-gate/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const retired = rejectLegacyRouteOutsideTest();
  if (retired) return retired;
  try {
    const meta = extractGateRequestMeta(req);
    const gate = getErpAuthGateRuntime();
    const { claims } = await gate.requireErpTenantAuth({
      authorizationHeader: meta.authorizationHeader,
      headerCompanyId: meta.headerCompanyId,
      selectedBranchId: meta.selectedBranchId,
    });
    const invitations = gate.listInvites(claims);
    return NextResponse.json({ invitations }, { status: 200 });
  } catch (err) {
    return erpGateErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  const retired = rejectLegacyRouteOutsideTest();
  if (retired) return retired;
  try {
    const meta = extractGateRequestMeta(req);
    const gate = getErpAuthGateRuntime();
    const { claims } = await gate.requireErpTenantAuth({
      authorizationHeader: meta.authorizationHeader,
      headerCompanyId: meta.headerCompanyId,
      selectedBranchId: meta.selectedBranchId,
    });
    const body = (await req.json()) as {
      inviteType?: ErpInviteType;
      targetEmail?: string | null;
      targetHandle?: string | null;
      presetUserCode?: string | null;
      presetGroupIds?: string[];
      presetBranchIds?: string[];
      presetEmployeeId?: string | null;
      presetLicenseType?: ErpLicenseType;
      maxUses?: number;
      ttlHours?: number;
    };
    const created = await gate.createInvite(claims, body);
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return erpGateErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  const retired = rejectLegacyRouteOutsideTest();
  if (retired) return retired;
  try {
    const meta = extractGateRequestMeta(req);
    const gate = getErpAuthGateRuntime();
    const { claims } = await gate.requireErpTenantAuth({
      authorizationHeader: meta.authorizationHeader,
      headerCompanyId: meta.headerCompanyId,
      selectedBranchId: meta.selectedBranchId,
    });
    const inviteId = req.nextUrl.searchParams.get('inviteId') ?? '';
    const res = gate.revokeInvite(claims, inviteId);
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return erpGateErrorResponse(err);
  }
}
