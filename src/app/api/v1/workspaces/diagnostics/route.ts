import { NextRequest, NextResponse } from 'next/server';
import {
  resolveVerifiedWorkspaceActor,
  withWorkspacesRoute,
} from '@/modules/workspaces/workspaces-http';
import { WorkspacesPgError } from '@/modules/workspaces/workspaces-projects-pg.service';
import { getWorkspacesDiagnosticsSnapshot } from '@/modules/workspaces/workspaces-telemetry';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return withWorkspacesRoute(
    req,
    { routeName: 'GET /api/v1/workspaces/diagnostics' },
    async () => {
      if (
        process.env.NODE_ENV === 'production' &&
        process.env.SITTO_DIAGNOSTICS_ENABLED !== 'true'
      ) {
        throw new WorkspacesPgError(
          403,
          'DIAGNOSTICS_DISABLED',
          'El panel de diagnóstico está deshabilitado en producción.'
        );
      }

      await resolveVerifiedWorkspaceActor(req);
      const diagnostics = getWorkspacesDiagnosticsSnapshot();
      return NextResponse.json(
        { ok: true, diagnostics },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  );
}
