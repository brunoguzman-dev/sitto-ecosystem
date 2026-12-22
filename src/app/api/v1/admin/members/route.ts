import { NextRequest, NextResponse } from 'next/server';
import {
  ALL_ERP_PERMISSIONS,
  ERP_ROLE_LIST,
  type ErpDataScope,
  type ErpMembershipStatus,
  type ErpPermissionOverride,
  type ErpRoleCode,
} from '@/modules/administration/erp-rbac-domain';
import {
  getMemberActorContext,
  listCompanyMembers,
  updateMemberGovernance,
} from '@/modules/administration/erp-governance-pg.service';
import {
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';
import { Mod01ApiError } from '@/modules/administration/mod01-shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const members = await listCompanyMembers(ctx);
    return NextResponse.json(
      {
        members,
        roles: ERP_ROLE_LIST,
        permissions: ALL_ERP_PERMISSIONS,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const actor = await getMemberActorContext(ctx.companyId, ctx.userId);
    const body = (await req.json().catch(() => ({}))) as {
      targetUserId?: number;
      roleCode?: ErpRoleCode;
      dataScope?: ErpDataScope;
      allowedBranchIds?: number[];
      allowedPosRegisters?: string[];
      membershipStatus?: ErpMembershipStatus;
      isActive?: boolean;
      overrides?: ErpPermissionOverride[];
    };
    const targetUserId = Number(body.targetUserId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      throw new Mod01ApiError(422, 'INVALID_USER_ID', 'targetUserId válido requerido.');
    }

    const member = await updateMemberGovernance(ctx, actor, {
      targetUserId,
      roleCode: body.roleCode,
      dataScope: body.dataScope,
      allowedBranchIds: body.allowedBranchIds,
      allowedPosRegisters: body.allowedPosRegisters,
      membershipStatus: body.membershipStatus,
      isActive: body.isActive,
      overrides: body.overrides,
    });
    return NextResponse.json(
      { ok: true, member },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const actor = await getMemberActorContext(ctx.companyId, ctx.userId);
    const targetUserId = Number(req.nextUrl.searchParams.get('userId'));
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      throw new Mod01ApiError(422, 'INVALID_USER_ID', 'Parámetro userId inválido.');
    }
    const member = await updateMemberGovernance(ctx, actor, {
      targetUserId,
      membershipStatus: 'REVOKED',
      isActive: false,
    });
    return NextResponse.json(
      { ok: true, member },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
