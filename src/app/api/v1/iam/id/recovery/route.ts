import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  IamPgServiceError,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import {
  confirmEmailVerification,
  confirmPasswordRecovery,
  requestEmailVerification,
  requestPasswordRecovery,
} from '@/iam/sitto-id-center-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      action?:
        | 'request-password-reset'
        | 'confirm-password-reset'
        | 'request-email-verify'
        | 'confirm-email-verify';
      identifier?: string;
      token?: string;
      newPassword?: string;
    };

    if (body.action === 'request-password-reset') {
      const result = await requestPasswordRecovery({
        identifier: body.identifier ?? '',
        clientIp,
        userAgent,
      });
      return NextResponse.json(result, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    if (body.action === 'confirm-password-reset') {
      const result = await confirmPasswordRecovery({
        token: body.token ?? '',
        newPassword: body.newPassword ?? '',
        clientIp,
        userAgent,
      });
      return NextResponse.json(result, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    if (body.action === 'request-email-verify') {
      const session = await resolveDbSessionFromRequest(req);
      const result = await requestEmailVerification({
        sittoAccountId: session.account.sittoAccountId,
      });
      return NextResponse.json(result, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    if (body.action === 'confirm-email-verify') {
      const result = await confirmEmailVerification({
        token: body.token ?? '',
        clientIp,
        userAgent,
      });
      return NextResponse.json(result, {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    throw new IamPgServiceError(
      400,
      'IAM_RECOVERY_INVALID_ACTION',
      'Acción de recuperación no soportada.'
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
