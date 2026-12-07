import { NextRequest, NextResponse } from 'next/server';
import {
  getWorkspacesAuthRuntime,
  WorkspacesAuthError,
} from '@/modules/workspaces/workspaces-auth.service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const claims = await getWorkspacesAuthRuntime().requireWorkspacesAuth(
      req.headers.get('authorization')
    );
    return NextResponse.json(
      {
        authenticated: true,
        audience: claims.aud,
        sittoAccountId: claims.sub,
        handle: claims.handle,
        name: claims.name,
        email: claims.email,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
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
