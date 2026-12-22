import { NextRequest, NextResponse } from 'next/server';
import type { ErpDataScope, ErpRoleCode } from '@/modules/administration/erp-rbac-domain';
import {
  createCompanyInvite,
  getMemberActorContext,
  listCompanyInvites,
  revokeCompanyInvite,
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
    const invites = await listCompanyInvites(ctx);
    return NextResponse.json(
      { invites },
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
      inviteType?: 'PERSONAL' | 'TEAM_TOKEN';
      targetHandle?: string | null;
      targetEmail?: string | null;
      presetRoleCode?: ErpRoleCode;
      presetDataScope?: ErpDataScope;
      presetBranchIds?: number[];
      presetPosRegisters?: string[];
      maxUses?: number;
      ttlHours?: number;
    };
    const created = await createCompanyInvite(ctx, actor, body);
    return NextResponse.json(
      { ok: true, ...created },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const actor = await getMemberActorContext(ctx.companyId, ctx.userId);
    const inviteId = req.nextUrl.searchParams.get('inviteId')?.trim() ?? '';
    if (!inviteId) {
      throw new Mod01ApiError(422, 'INVALID_INVITE_ID', 'Parámetro inviteId requerido.');
    }
    const invite = await revokeCompanyInvite(ctx, actor, inviteId);
    return NextResponse.json(
      { ok: true, invite },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
