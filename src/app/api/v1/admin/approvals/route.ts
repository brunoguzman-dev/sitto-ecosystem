import { NextRequest, NextResponse } from 'next/server';
import { assertErpPermissions } from '@/modules/administration/erp-rbac-guard';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    assertErpPermissions(ctx, ['ADM.COMPANY.MANAGE', 'ERP.DASHBOARD.VIEW']);
    const service = getMod01Service();
    const [overview, users] = await Promise.all([
      service.listApprovalOverview(ctx),
      service.listUsers(ctx),
    ]);
    return NextResponse.json({ ...overview, users }, { status: 200 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as Record<string, unknown>;
    const service = getMod01Service();

    if (body.action === 'REGISTER_SUBSTITUTE') {
      assertErpPermissions(ctx, ['ADM.COMPANY.MANAGE']);
      const sub = await service.registerApprovalSubstitute(
        ctx,
        body.payload as Parameters<typeof service.registerApprovalSubstitute>[1]
      );
      return NextResponse.json(sub, { status: 201 });
    }

    if (body.action === 'CREATE_REQUEST') {
      assertErpPermissions(ctx, [
        'ADM.COMPANY.MANAGE',
        'SALES.DOCS.WRITE',
        'PURCH.DOCS.WRITE',
        'FIN.LEDGER.POST',
      ]);
      const created = await service.createApprovalRequest(
        ctx,
        body.payload as Parameters<typeof service.createApprovalRequest>[1]
      );
      return NextResponse.json(created, { status: 201 });
    }

    if (body.action === 'DECIDE') {
      assertErpPermissions(ctx, [
        'ADM.COMPANY.MANAGE',
        'SALES.DOCS.WRITE',
        'PURCH.DOCS.WRITE',
        'FIN.LEDGER.POST',
      ]);
      const rawPayload = (body.payload ?? {}) as Record<string, unknown>;
      const decided = await service.decideApprovalRequest(ctx, {
        ...(rawPayload as Parameters<typeof service.decideApprovalRequest>[1]),
        decidedByUserId: ctx.userId,
      });
      return NextResponse.json(decided, { status: 200 });
    }

    assertErpPermissions(ctx, ['ADM.COMPANY.MANAGE']);
    const setup = await service.createApprovalWorkflowSetup(
      ctx,
      (body.payload ?? body) as Parameters<typeof service.createApprovalWorkflowSetup>[1]
    );
    return NextResponse.json(setup, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
