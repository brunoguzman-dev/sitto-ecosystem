import { NextRequest, NextResponse } from 'next/server';
import {
  getMod01Service,
  mod01ErrorResponse,
  resolveMod01ContextFromRequest,
} from '@/modules/administration/mod01-http';
import { Mod01ApiError, type OpeningBalanceCategory } from '@/modules/administration/mod01-shared';

export const dynamic = 'force-dynamic';

function mapOpeningBalanceType(raw: string): OpeningBalanceCategory {
  const norm = raw.trim().toLowerCase();
  if (norm === 'gl-accounts' || norm === 'gl_account') return 'GL_ACCOUNT';
  if (norm === 'bp' || norm === 'business-partners' || norm === 'business_partner') {
    return 'BUSINESS_PARTNER';
  }
  if (norm === 'inventory') return 'INVENTORY';
  throw new Mod01ApiError(
    400,
    'ADM_VALIDATION_ERROR',
    `Tipo de saldo inicial no soportado: ${raw}`
  );
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await resolveMod01ContextFromRequest(req);
    const service = getMod01Service();
    const [history, accounts, warehouses, businessPartners] = await Promise.all([
      service.listOpeningBalancesHistory(ctx),
      service.listChartOfAccounts(ctx),
      service.listWarehouses(ctx),
      service.listBusinessPartners(ctx),
    ]);
    return NextResponse.json(
      { history, accounts, warehouses, businessPartners },
      { status: 200 }
    );
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ type: string }> }
) {
  try {
    const { type } = await params;
    const obType = mapOpeningBalanceType(type);
    const ctx = await resolveMod01ContextFromRequest(req);
    const body = (await req.json()) as Omit<
      Parameters<ReturnType<typeof getMod01Service>['postOpeningBalances']>[1],
      'obType'
    >;
    const result = await getMod01Service().postOpeningBalances(ctx, {
      ...body,
      obType,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return mod01ErrorResponse(err);
  }
}
