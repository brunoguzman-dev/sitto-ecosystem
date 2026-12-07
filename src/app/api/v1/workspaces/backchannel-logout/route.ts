import { NextRequest, NextResponse } from 'next/server';
import {
  getWorkspacesAuthRuntime,
  WorkspacesAuthError,
} from '@/modules/workspaces/workspaces-auth.service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signatureHex = req.headers.get('x-sitto-iam-signature') ?? '';
    const res = await getWorkspacesAuthRuntime().handleBackchannelLogout({
      rawBody,
      signatureHex,
    });
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    if (err instanceof WorkspacesAuthError) {
      return NextResponse.json(
        { code: err.code, message: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { code: 'WS_INTERNAL_ERROR', message: 'Error interno.' },
      { status: 500 }
    );
  }
}
