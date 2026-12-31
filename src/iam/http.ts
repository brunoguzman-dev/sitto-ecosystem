import { NextRequest, NextResponse } from 'next/server';
import { IamServiceError } from './types';

export function extractRequestMeta(req: NextRequest) {
  const forwarded = req.headers.get('x-forwarded-for');
  const clientIp = forwarded ? forwarded.split(',')[0].trim() : '127.0.0.1';
  const userAgent = req.headers.get('user-agent') ?? 'sitto-client';
  return { clientIp, userAgent };
}

export function iamErrorResponse(err: unknown) {
  if (err instanceof IamServiceError) {
    return NextResponse.json(
      {
        error: err.code,
        code: err.code,
        message: err.message,
        ...(err.details ? err.details : {}),
      },
      { status: err.statusCode, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  console.error(
    JSON.stringify({
      level: 'error',
      scope: 'iam-http',
      error: err instanceof Error ? err.message : String(err),
    })
  );
  return NextResponse.json(
    {
      error: 'IAM_INTERNAL_ERROR',
      code: 'IAM_INTERNAL_ERROR',
      message:
        process.env.VITEST === 'true' && err instanceof Error
          ? err.message
          : 'Error interno de identidad.',
    },
    { status: 500, headers: { 'Cache-Control': 'no-store' } }
  );
}
