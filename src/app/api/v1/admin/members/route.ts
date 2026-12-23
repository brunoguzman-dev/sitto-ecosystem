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
  processIamSyncOutboxBatch,
  provisionCompanyMemberWithCredentials,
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

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const actor = await getMemberActorContext(ctx.companyId, ctx.userId);
    const body = (await req.json().catch(() => ({}))) as {
      sittoHandle?: string;
      userCode?: string;
      erpPassword?: string;
      roleCode?: ErpRoleCode;
      dataScope?: ErpDataScope;
      allowedBranchIds?: number[];
      allowedPosRegisters?: string[];
      mustRotateOnFirstLogin?: boolean;
    };
    if (!body.sittoHandle?.trim() || !body.erpPassword?.trim()) {
      throw new Mod01ApiError(
        422,
        'MEMBER_CREDENTIALS_REQUIRED',
        'Indicá el @handle de Sitto ID y la clave de acceso ERP para registrar al usuario.'
      );
    }

    const member = await provisionCompanyMemberWithCredentials(ctx, actor, {
      sittoHandle: body.sittoHandle,
      userCode: body.userCode,
      erpPassword: body.erpPassword,
      roleCode: body.roleCode,
      dataScope: body.dataScope,
      allowedBranchIds: body.allowedBranchIds,
      allowedPosRegisters: body.allowedPosRegisters,
      mustRotateOnFirstLogin: Boolean(body.mustRotateOnFirstLogin),
    });
    await processIamSyncOutboxBatch(10).catch(() => undefined);
    return NextResponse.json(
      { ok: true, member },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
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
      userCode?: string;
      newErpPassword?: string;
      roleCode?: ErpRoleCode;
      dataScope?: ErpDataScope;
      allowedBranchIds?: number[];
      allowedPosRegisters?: string[];
      membershipStatus?: ErpMembershipStatus;
      isActive?: boolean;
      overrides?: ErpPermissionOverride[];
      mustRotateOnFirstLogin?: boolean;
    };
    const targetUserId = Number(body.targetUserId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      throw new Mod01ApiError(422, 'INVALID_USER_ID', 'targetUserId válido requerido.');
    }

    const member = await updateMemberGovernance(ctx, actor, {
      targetUserId,
      userCode: body.userCode,
      newErpPassword: body.newErpPassword,
      roleCode: body.roleCode,
      dataScope: body.dataScope,
      allowedBranchIds: body.allowedBranchIds,
      allowedPosRegisters: body.allowedPosRegisters,
      membershipStatus: body.membershipStatus,
      isActive: body.isActive,
      overrides: body.overrides,
      mustRotateOnFirstLogin: body.mustRotateOnFirstLogin,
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
