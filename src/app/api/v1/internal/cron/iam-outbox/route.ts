import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { processIamSyncOutboxBatch } from '@/modules/administration/erp-governance-pg.service';
import { logSitto } from '@/lib/sitto-logger';
import {
  cronOutboxQuerySchema,
  parseWithSchema,
  validationErrorResponse,
} from '@/lib/sitto-validation';

export const dynamic = 'force-dynamic';

function timingSafeBearerMatch(receivedHeader: string, expectedSecret: string): boolean {
  const expected = `Bearer ${expectedSecret}`;
  const a = Buffer.from(receivedHeader);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'CRON_SECRET_MISSING',
          message: 'CRON_SECRET no está configurado en el servidor.',
        },
      },
      { status: 503 }
    );
  }

  const authHeader = req.headers.get('authorization')?.trim() ?? '';
  if (!authHeader || !timingSafeBearerMatch(authHeader, cronSecret)) {
    logSitto('warn', 'cron', 'iam_outbox.unauthorized', {
      hasAuthHeader: Boolean(authHeader),
    });
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Autorización inválida para cron interno.',
        },
      },
      { status: 401 }
    );
  }

  const parsedQuery = parseWithSchema(cronOutboxQuerySchema, {
    limit: req.nextUrl.searchParams.get('limit') ?? undefined,
  });
  if (!parsedQuery.ok) {
    return validationErrorResponse(parsedQuery.error);
  }

  const limit = parsedQuery.data.limit ?? 50;
  try {
    const result = await processIamSyncOutboxBatch(limit);
    logSitto('info', 'cron', 'iam_outbox.completed', {
      limit,
      processed: result.processed,
    });
    return NextResponse.json({
      ok: true,
      data: result,
    });
  } catch (err) {
    logSitto('error', 'cron', 'iam_outbox.failed', {
      limit,
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: 'CRON_OUTBOX_FAILED',
          message: err instanceof Error ? err.message : 'Fallo procesando outbox IAM.',
        },
      },
      { status: 500 }
    );
  }
}
