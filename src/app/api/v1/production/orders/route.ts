import { NextRequest, NextResponse } from 'next/server';
import {
  getMod11ProductionService,
  mod11ErrorResponse,
  resolveMod11RequestContext,
} from '@/modules/production/mod11-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const orders = await getMod11ProductionService().listOrders(ctx);
    return NextResponse.json({ orders }, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const body = await req.json();
    const order = await getMod11ProductionService().createOrder(ctx, body);
    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { ctx } = await resolveMod11RequestContext(req);
    const body = await req.json();
    const docEntry = Number(body.docEntry);
    const order = await getMod11ProductionService().updateOrder(ctx, docEntry, body);
    return NextResponse.json({ order }, { status: 200 });
  } catch (err) {
    return mod11ErrorResponse(err);
  }
}
