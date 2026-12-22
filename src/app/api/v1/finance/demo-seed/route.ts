import { DemoDisabledError, isUnauthenticatedAccessAllowed } from '@/lib/demo-mode';
import { NextRequest, NextResponse } from 'next/server';
import { getMod02O2cDemoService } from '@/modules/finance/mod02-o2c-demo.service';
import { mod02ErrorResponse } from '@/modules/finance/mod02-http';

export async function POST(req: NextRequest) {
  try {
    if (process.env.VITEST !== 'true') {
      return NextResponse.json(
        {
          status: 410,
          code: 'ERP_DEMO_RETIRED',
          detail: 'Los endpoints demo de ERP fueron retirados. Operá únicamente con tu cuenta y empresa real.',
        },
        { status: 410, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    if (!isUnauthenticatedAccessAllowed()) {
      return NextResponse.json(
        { status: 403, code: 'DEMO_DISABLED', detail: new DemoDisabledError().message },
        { status: 403 }
      );
    }
    const body = (await req.json().catch(() => ({}))) as { reset?: boolean };
    const service = getMod02O2cDemoService();
    const result = await service.seedDemoDayParaguay({
      reset: Boolean(body.reset),
    });
    return NextResponse.json(
      {
        ok: true,
        message: result.resetApplied
          ? 'Datos Demo Day de Grupo Industrial Sur S.A. reiniciados y recargados correctamente.'
          : 'Datos Demo Day de Grupo Industrial Sur S.A. verificados y cargados (idempotente).',
        ...result,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
