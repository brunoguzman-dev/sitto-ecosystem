import { NextRequest, NextResponse } from 'next/server';
import { DemoDisabledError, isUnauthenticatedAccessAllowed } from '@/lib/demo-mode';
import { getMod02O2cDemoService } from '@/modules/finance/mod02-o2c-demo.service';
import { mod02ErrorResponse } from '@/modules/finance/mod02-http';

export async function GET(req: NextRequest) {
  try {
    if (!req.headers.get('authorization')?.startsWith('Bearer ') && !isUnauthenticatedAccessAllowed()) {
      return NextResponse.json(
        { status: 403, code: 'DEMO_DISABLED', detail: new DemoDisabledError().message },
        { status: 403 }
      );
    }

    const format = (req.nextUrl.searchParams.get('format') ?? 'CSV').toUpperCase() === 'JSON' ? 'JSON' : 'CSV';
    const service = getMod02O2cDemoService();
    const ctx = await service.ensureContext();
    const exported = await service.generateRg90Report(ctx, format);

    return new NextResponse(exported.content, {
      status: 200,
      headers: {
        'Content-Type': exported.contentType,
        'Content-Disposition': `attachment; filename="${exported.filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return mod02ErrorResponse(err);
  }
}
