import { NextRequest, NextResponse } from 'next/server';
import { iamErrorResponse } from '@/iam/http';
import { getSittoIamRuntime } from '@/iam/runtime';
import { IamServiceError, type IamFederatedProvider } from '@/iam/types';

export const dynamic = 'force-dynamic';

async function requireAccountId(req: NextRequest): Promise<string> {
  return getSittoIamRuntime().resolveAccountIdFromAuth({
    authorizationHeader: req.headers.get('authorization'),
    iamSessionToken: req.cookies.get('sitto_iam_session')?.value ?? req.headers.get('x-iam-session'),
  });
}

export async function GET(
  req: NextRequest,
  context: { params: { section: string } }
) {
  try {
    const accountId = await requireAccountId(req);
    const profile = getSittoIamRuntime().getSecurityProfile(accountId);
    const section = context.params.section.toLowerCase();

    if (section === 'profile') {
      return NextResponse.json(profile, { status: 200 });
    }
    if (section === 'linked-providers') {
      return NextResponse.json({ linkedProviders: profile.linkedProviders }, { status: 200 });
    }
    if (section === 'sessions') {
      return NextResponse.json({ activeSessions: profile.activeSessions }, { status: 200 });
    }
    if (section === 'mfa') {
      return NextResponse.json({ mfaEnabled: profile.account.mfaEnabled }, { status: 200 });
    }
    throw new IamServiceError(404, 'IAM_SECTION_NOT_FOUND', 'Sección no encontrada.');
  } catch (err) {
    return iamErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: { section: string } }
) {
  try {
    const accountId = await requireAccountId(req);
    const iam = getSittoIamRuntime();
    const section = context.params.section.toLowerCase();
    const body = (await req.json().catch(() => ({}))) as Record<string, string>;

    if (section === 'password') {
      const res = await iam.changePassword({
        sittoAccountId: accountId,
        currentPassword: body.currentPassword,
        newPassword: body.newPassword ?? '',
      });
      return NextResponse.json(res, { status: 200 });
    }

    if (section === 'mfa') {
      if (body.action === 'confirm') {
        const res = await iam.confirmTotpMfa(accountId, body.code ?? '');
        return NextResponse.json(res, { status: 200 });
      }
      const res = await iam.enrollTotpMfa(accountId);
      return NextResponse.json(res, { status: 200 });
    }

    throw new IamServiceError(400, 'IAM_UNSUPPORTED_SECTION', 'Operación no soportada.');
  } catch (err) {
    return iamErrorResponse(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: { section: string } }
) {
  try {
    const accountId = await requireAccountId(req);
    const iam = getSittoIamRuntime();
    const section = context.params.section.toLowerCase();

    if (section === 'linked-providers') {
      const provider = (req.nextUrl.searchParams.get('provider') ?? '').toUpperCase() as IamFederatedProvider;
      const res = iam.unlinkFederatedProvider(accountId, provider);
      return NextResponse.json(res, { status: 200 });
    }

    if (section === 'sessions') {
      const sessionId = req.nextUrl.searchParams.get('sessionId') ?? '';
      const res = iam.revokeSessionById(accountId, sessionId);
      return NextResponse.json(res, { status: 200 });
    }

    throw new IamServiceError(400, 'IAM_UNSUPPORTED_SECTION', 'Operación DELETE no soportada.');
  } catch (err) {
    return iamErrorResponse(err);
  }
}
