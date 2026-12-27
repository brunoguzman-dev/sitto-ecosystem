import { NextRequest, NextResponse } from 'next/server';
import {
  getMod05Service,
  mod05ErrorResponse,
  resolveMod05RequestContext,
} from '@/modules/sales/mod05-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod05RequestContext(req);
    const svc = getMod05Service();
    await svc.syncMod09Catalog(ctx);
    const [quotations, orders, deliveries, invoices, downPayments, creditMemos, drafts, recurring] =
      await Promise.all([
        svc.listQuotations(ctx),
        svc.listOrders(ctx),
        svc.listDeliveries(ctx),
        svc.listInvoices(ctx),
        svc.listDownPayments(ctx),
        svc.listCreditMemos(ctx),
        svc.listDrafts(ctx),
        svc.listRecurringTemplates(ctx),
      ]);
    return NextResponse.json(
      {
        counts: {
          quotations: quotations.length,
          orders: orders.length,
          deliveries: deliveries.length,
          invoices: invoices.length,
          downPayments: downPayments.length,
          creditMemos: creditMemos.length,
          drafts: drafts.length,
          recurring: recurring.length,
        },
        quotations,
        orders,
        deliveries,
        invoices,
        downPayments,
        creditMemos,
        drafts,
        recurring,
      },
      { status: 200 }
    );
  } catch (err) {
    return mod05ErrorResponse(err);
  }
}
