import { NextRequest, NextResponse } from 'next/server';
import { DemoDisabledError, isUnauthenticatedAccessAllowed } from '@/lib/demo-mode';
import { type KanbanColumn, getMod02O2cDemoService } from '@/modules/finance/mod02-o2c-demo.service';
import { mod02ErrorResponse } from '@/modules/finance/mod02-http';

export async function GET(req: NextRequest) {
  try {
    if (!req.headers.get('authorization')?.startsWith('Bearer ') && !isUnauthenticatedAccessAllowed()) {
      return NextResponse.json(
        { status: 403, code: 'DEMO_DISABLED', detail: new DemoDisabledError().message },
        { status: 403 }
      );
    }

    const service = getMod02O2cDemoService();
    const ctx = await service.ensureContext();
    const state = await service.getState(ctx);

    return NextResponse.json(
      {
        ok: true,
        source: 'Puente Operativo Comercial',
        companyName: state.company.legalName,
        cards: state.kanbanCards,
        outboxEvents: state.outboxEvents,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!req.headers.get('authorization')?.startsWith('Bearer ') && !isUnauthenticatedAccessAllowed()) {
      return NextResponse.json(
        { status: 403, code: 'DEMO_DISABLED', detail: new DemoDisabledError().message },
        { status: 403 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const service = getMod02O2cDemoService();
    const ctx = await service.ensureContext();

    if (body.action === 'MOVE_CARD') {
      const cardId = Number(body.cardId);
      const colRaw = String(body.kanbanColumn ?? 'EN_PROGRESO').toUpperCase();
      const nextCol: KanbanColumn =
        colRaw === 'PENDIENTE' ? 'PENDIENTE' : colRaw === 'COMPLETADA' ? 'COMPLETADA' : 'EN_PROGRESO';
      const card = await service.moveKanbanCard(ctx, cardId, nextCol);
      const state = await service.getState(ctx);
      return NextResponse.json(
        { ok: true, card, cards: state.kanbanCards, outboxEvents: state.outboxEvents },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const state = await service.getState(ctx);
    return NextResponse.json(
      {
        ok: true,
        source: 'Puente Operativo Comercial',
        cards: state.kanbanCards,
        outboxEvents: state.outboxEvents,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
