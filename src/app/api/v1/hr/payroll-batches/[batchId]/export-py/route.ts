import { NextRequest, NextResponse } from 'next/server';
import {
  getMod14Service,
  mod14ErrorResponse,
  resolveMod14RequestContext,
} from '@/modules/hr/mod14-http';
import { Mod14ApiError, type PyPayrollExportFormat } from '@/modules/hr/mod14-shared';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { batchId: string } }
) {
  try {
    const { ctx, actorOpts } = await resolveMod14RequestContext(req);
    const batchId = Number(params.batchId);
    if (!Number.isFinite(batchId) || batchId <= 0) {
      throw new Mod14ApiError(400, 'HR_INVALID_BATCH_ID', 'Identificador de lote inválido.');
    }
    const formatRaw = (req.nextUrl.searchParams.get('format') ?? 'REI_IPS').toUpperCase();
    const format: PyPayrollExportFormat = formatRaw === 'MTESS_CSV' ? 'MTESS_CSV' : 'REI_IPS';
    const download = req.nextUrl.searchParams.get('download') === '1';

    const exp = await getMod14Service().exportPyPayrollRegulatoryFile(
      ctx,
      batchId,
      format,
      actorOpts
    );

    if (download) {
      return new NextResponse(exp.content, {
        status: 200,
        headers: {
          'Content-Type': exp.mimeType,
          'Content-Disposition': `attachment; filename="${exp.filename}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    return NextResponse.json(exp, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return mod14ErrorResponse(err);
  }
}
