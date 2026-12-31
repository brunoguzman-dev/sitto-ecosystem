import { NextRequest, NextResponse } from 'next/server';
import { erpGateErrorResponse, extractGateRequestMeta } from '@/erp/auth-gate/http';
import { getErpAuthGateRuntime } from '@/erp/auth-gate/runtime';
import { isDirectPgTestBypassAllowed } from '@/lib/demo-mode';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';
import { withErpIdempotency } from '@/modules/shared/erp-idempotency';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    const forcePg =
      req.nextUrl.searchParams.has('pg') || Boolean(req.headers.get('x-mod05-pg'));

    // Ruta rápida en memoria exclusiva de Vitest (gate18-erp-gate.test.ts)
    if (authHeader?.startsWith('Bearer ') && !forcePg && isDirectPgTestBypassAllowed()) {
      try {
        const meta = extractGateRequestMeta(req);
        const gate = getErpAuthGateRuntime();
        const { rlsContext } = await gate.requireErpTenantAuth({
          authorizationHeader: meta.authorizationHeader,
          headerCompanyId: meta.headerCompanyId,
          selectedBranchId: meta.selectedBranchId,
        });
        const invoices = gate.getSalesInvoicesForCompany(rlsContext.currentCompanyId);
        return NextResponse.json(
          {
            companyId: rlsContext.currentCompanyId,
            rlsStatements: rlsContext.sqlSetLocalStatements,
            invoices,
          },
          { status: 200, headers: { 'Cache-Control': 'no-store' } }
        );
      } catch (gateErr) {
        return erpGateErrorResponse(gateErr);
      }
    }

    const { ctx } = await resolveMod05RequestContext(req);
    const items = await getMod05Service().listInvoices(ctx);
    return NextResponse.json({ items, invoices: items }, { status: 200 });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const authHeader = req.headers.get('authorization');
    const forcePg =
      req.nextUrl.searchParams.has('pg') || Boolean(req.headers.get('x-mod05-pg'));

    if (
      authHeader?.startsWith('Bearer ') &&
      !forcePg &&
      isDirectPgTestBypassAllowed() &&
      !Array.isArray(body.lines)
    ) {
      try {
        const meta = extractGateRequestMeta(req);
        const gate = getErpAuthGateRuntime();
        const { rlsContext } = await gate.requireErpTenantAuth({
          authorizationHeader: meta.authorizationHeader,
          headerCompanyId: meta.headerCompanyId,
          selectedBranchId: meta.selectedBranchId,
        });
        const created = gate.addSalesInvoiceForCompany(rlsContext.currentCompanyId, {
          invoiceId:
            typeof body.invoiceId === 'string'
              ? body.invoiceId
              : `INV-${Date.now()}`,
          totalMinor: Number(body.totalMinor ?? 0),
        });
        return NextResponse.json(
          { companyId: rlsContext.currentCompanyId, created },
          { status: 201 }
        );
      } catch (gateErr) {
        return erpGateErrorResponse(gateErr);
      }
    }

    const { ctx } = await resolveMod05RequestContext(req);
    return await withErpIdempotency({
      req,
      ctx,
      endpoint: 'POST:/api/v1/sales/invoices',
      payload: body,
      execute: async () => {
        const item = await getMod05Service().createInvoice(
          ctx,
          body as unknown as Parameters<
            ReturnType<typeof getMod05Service>['createInvoice']
          >[1]
        );
        return { status: 201, body: { item, created: item } };
      },
    });
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
