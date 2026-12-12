import { NextRequest, NextResponse } from 'next/server';
import {
  extractIamRequestMeta,
  iamPgErrorResponse,
  IamPgServiceError,
  resolveDbSessionFromRequest,
} from '@/iam/iam-postgres.service';
import {
  confirmMyTotpMfa,
  disableMyTotpMfa,
  enrollMyTotpMfa,
} from '@/iam/sitto-id-center-pg.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const session = await resolveDbSessionFromRequest(req);
    const { clientIp, userAgent } = extractIamRequestMeta(req);
    const body = (await req.json().catch(() => ({}))) as {
      action?: 'enroll' | 'confirm' | 'disable';
      code?: string;
      currentPassword?: string;
    };

    const action = body.action;
    if (action === 'enroll') {
      const enrollment = await enrollMyTotpMfa({
        sittoAccountId: session.account.sittoAccountId,
      });
      return NextResponse.json(
        { ok: true, ...enrollment },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (action === 'confirm') {
      const result = await confirmMyTotpMfa({
        sittoAccountId: session.account.sittoAccountId,
        code: body.code ?? '',
        clientIp,
        userAgent,
      });
      return NextResponse.json(
        { ok: true, ...result },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (action === 'disable') {
      const result = await disableMyTotpMfa({
        sittoAccountId: session.account.sittoAccountId,
        currentPassword: body.currentPassword ?? '',
        code: body.code ?? '',
        clientIp,
        userAgent,
      });
      return NextResponse.json(
        { ok: true, ...result },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    throw new IamPgServiceError(
      400,
      'IAM_MFA_INVALID_ACTION',
      'Acción MFA inválida. Usa enroll, confirm o disable.'
    );
  } catch (err) {
    return iamPgErrorResponse(err);
  }
}
