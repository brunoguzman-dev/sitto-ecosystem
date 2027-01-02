import { NextRequest, NextResponse } from 'next/server';
import { DemoDisabledError, isUnauthenticatedAccessAllowed } from '@/lib/demo-mode';
import type { ParaguayDocKind } from '@/lib/paraguay-fiscal-docs';
import { getMod02O2cDemoService } from '@/modules/finance/mod02-o2c-demo.service';
import { mod02ErrorResponse } from '@/modules/finance/mod02-http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    if (process.env.VITEST !== 'true') {
      return NextResponse.json(
        {
          status: 410,
          code: 'ERP_DEMO_RETIRED',
          detail:
            'Los endpoints demo de ERP fueron retirados. Operá únicamente con tu cuenta y empresa real.',
        },
        { status: 410, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    if (!req.headers.get('authorization')?.startsWith('Bearer ') && !isUnauthenticatedAccessAllowed()) {
      return NextResponse.json(
        { status: 403, code: 'DEMO_DISABLED', detail: new DemoDisabledError().message },
        { status: 403 }
      );
    }

    const flowId = Number(req.nextUrl.searchParams.get('flowId'));
    const rawType = (req.nextUrl.searchParams.get('type') ?? 'KUDE').toUpperCase();
    const validTypes = new Set(['QUOTATION', 'ORDER', 'DELIVERY', 'KUDE', 'XML', 'RECEIPT']);
    if (!Number.isInteger(flowId) || flowId <= 0 || !validTypes.has(rawType)) {
      return NextResponse.json(
        { status: 400, code: 'O2C_DOC_INVALID_PARAMS', detail: 'flowId y type válidos son requeridos.' },
        { status: 400 }
      );
    }

    const service = getMod02O2cDemoService();
    const ctx = await service.ensureContext();
    const doc = await service.generateDocumentDownload(ctx, flowId, rawType as ParaguayDocKind | 'XML');

    return new NextResponse(new Uint8Array(doc.buffer), {
      status: 200,
      headers: {
        'Content-Type': doc.contentType,
        'Content-Disposition': `attachment; filename="${doc.filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
