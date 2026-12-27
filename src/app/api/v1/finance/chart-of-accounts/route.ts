import { NextRequest, NextResponse } from 'next/server';
import {
  getMod02FinanceService,
  mod02ErrorResponse,
  resolveMod02ContextFromRequest,
} from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx, gateCompanyId, rlsStatements } = await resolveMod02ContextFromRequest(req);
    const service = getMod02FinanceService();
    const accounts = await service.listChartOfAccountsTree(ctx);
    return NextResponse.json(
      {
        companyId: gateCompanyId,
        rlsStatements,
        accounts,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as
      | { action: 'APPLY_RG49_TEMPLATE' }
      | Parameters<ReturnType<typeof getMod02FinanceService>['createAccount']>[1];
    const service = getMod02FinanceService();
    if ('action' in body && body.action === 'APPLY_RG49_TEMPLATE') {
      const result = await service.applyParaguayRg49CoaTemplate(ctx);
      return NextResponse.json({ applied: true, ...result }, { status: 200 });
    }
    const account = await service.createAccount(
      ctx,
      body as Parameters<ReturnType<typeof getMod02FinanceService>['createAccount']>[1]
    );
    return NextResponse.json({ account }, { status: 201 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const body = (await req.json()) as {
      accountId: number;
      patch: Parameters<ReturnType<typeof getMod02FinanceService>['updateAccount']>[2];
    };
    const account = await getMod02FinanceService().updateAccount(
      ctx,
      Number(body.accountId),
      body.patch
    );
    return NextResponse.json({ account }, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { ctx } = await resolveMod02ContextFromRequest(req);
    const id = Number(req.nextUrl.searchParams.get('accountId'));
    await getMod02FinanceService().deleteAccount(ctx, id);
    return NextResponse.json({ deleted: true }, { status: 200 });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
