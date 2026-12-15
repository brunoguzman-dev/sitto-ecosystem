import { NextRequest, NextResponse } from 'next/server';
import {
  type CompanyRoleDto,
  addOrganizationMemberByIdentifier,
  createDbOrganizationInvite,
  extractIamRequestMeta,
  iamPgErrorResponse,
  listOrganizationMembers,
  removeOrganizationMember,
  resolveDbSessionFromRequest,
  revokeDbOrganizationInvite,
  updateOrganizationMember,
} from '@/iam/iam-postgres.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const companyCode =
      req.nextUrl.searchParams.get('companyCode')?.trim() ||
      session.companies[0]?.companyCode ||
      '';
    if (!companyCode) {
      return NextResponse.json(
        {
          ok: true,
          organization: null,
          callerRole: null,
          members: [],
          invites: [],
          auditLog: [],
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const result = await listOrganizationMembers({
      actorAccountId: session.account.sittoAccountId,
      companyCode,
    });
    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      action?: 'ADD_MEMBER' | 'CREATE_INVITE';
      companyCode?: string;
      identifier?: string;
      companyRole?: CompanyRoleDto;
      teamName?: string;
      department?: string;
      jobTitle?: string;
      targetEmail?: string;
      targetHandle?: string;
      maxUses?: number;
      ttlHours?: number;
    };

    const companyCode = body.companyCode?.trim() || '';
    if (body.action === 'CREATE_INVITE') {
      const created = await createDbOrganizationInvite({
        actorAccountId: session.account.sittoAccountId,
        companyCode,
        presetRole: body.companyRole ?? 'COLABORADOR',
        targetEmail: body.targetEmail ?? null,
        targetHandle: body.targetHandle ?? null,
        teamName: body.teamName,
        maxUses: body.maxUses,
        ttlHours: body.ttlHours,
        clientIp,
      });
      return NextResponse.json(
        { ok: true, ...created },
        { status: 201, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const member = await addOrganizationMemberByIdentifier({
      actorAccountId: session.account.sittoAccountId,
      companyCode,
      identifier: body.identifier ?? '',
      companyRole: body.companyRole ?? 'COLABORADOR',
      teamName: body.teamName,
      department: body.department,
      jobTitle: body.jobTitle,
      clientIp,
    });
    return NextResponse.json(
      { ok: true, member },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      companyCode?: string;
      targetAccountId?: string;
      companyRole?: CompanyRoleDto;
      teamName?: string;
      department?: string;
      jobTitle?: string;
      status?: 'ACTIVE' | 'SUSPENDED';
    };

    const member = await updateOrganizationMember({
      actorAccountId: session.account.sittoAccountId,
      companyCode: body.companyCode ?? '',
      targetAccountId: body.targetAccountId ?? '',
      companyRole: body.companyRole,
      teamName: body.teamName,
      department: body.department,
      jobTitle: body.jobTitle,
      status: body.status,
      clientIp,
    });
    return NextResponse.json(
      { ok: true, member },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      companyCode?: string;
      targetAccountId?: string;
      inviteId?: string;
    };
    const companyCode =
      req.nextUrl.searchParams.get('companyCode') ?? body.companyCode ?? '';
    const targetAccountId =
      req.nextUrl.searchParams.get('targetAccountId') ?? body.targetAccountId ?? '';

    if (targetAccountId) {
      await removeOrganizationMember({
        actorAccountId: session.account.sittoAccountId,
        companyCode,
        targetAccountId,
        clientIp,
      });
      return NextResponse.json(
        { ok: true },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const inviteId =
      req.nextUrl.searchParams.get('inviteId') ?? body.inviteId ?? '';
    await revokeDbOrganizationInvite({
      actorAccountId: session.account.sittoAccountId,
      companyCode,
      inviteId,
      clientIp,
    });
    return NextResponse.json(
      { ok: true },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
