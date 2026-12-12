import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  assertVerifiedOrgScope,
  parsePaginationParams,
  type VerifiedWorkspaceActor,
} from '@/modules/workspaces/workspaces-http';
import { WorkspacesPgError } from '@/modules/workspaces/workspaces-projects-pg.service';
import {
  buildServerTimingHeader,
  getWorkspacesDiagnosticsSnapshot,
  recordDbQueryTiming,
  recordRouteCompletion,
  resetWorkspacesDiagnosticsForTest,
  runInRequestTelemetryContext,
} from '@/modules/workspaces/workspaces-telemetry';

describe('Workspaces Telemetry & HTTP Adapter', () => {
  beforeEach(() => {
    resetWorkspacesDiagnosticsForTest();
  });

  it('builds valid Server-Timing headers and tracks request + DB timings in context', async () => {
    expect(buildServerTimingHeader(42.345, 11.2, 3)).toBe(
      'app;dur=42.35, db;dur=11.2;desc="3 queries"'
    );

    const reqId = '0195f1e2-1111-7000-8000-000000000001';
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    process.env.SITTO_SLOW_QUERY_MS = '25';
    process.env.SITTO_OBS_CONSOLE = 'true';

    try {
      const result = await runInRequestTelemetryContext(
        {
          requestId: reqId,
          route: 'workspaces.projects.tasks.list',
          method: 'GET',
        },
        async () => {
          const fast = recordDbQueryTiming({
            queryName: 'fast_query',
            sql: 'SELECT 1',
            durationMs: 4.5,
            rowCount: 1,
          });
          const slow = recordDbQueryTiming({
            queryName: 'slow_query',
            sql: 'SELECT * FROM ws_tasks WHERE project_id = $1',
            durationMs: 48.25,
            rowCount: 12,
          });
          const completion = recordRouteCompletion({ statusCode: 200 });
          return { fast, slow, completion };
        }
      );

      expect(result.fast.isSlow).toBe(false);
      expect(result.slow.isSlow).toBe(true);
      expect(result.completion.dbQueryCount).toBe(2);
      expect(result.completion.dbMs).toBeCloseTo(52.75, 1);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0]?.[0]).toContain('[SITTO:WS:SLOW_SQL]');

      const snap = getWorkspacesDiagnosticsSnapshot();
      expect(snap.totalRequests).toBe(1);
      expect(snap.slowQueriesCount).toBe(1);
      expect(snap.slowQueries[0]?.queryName).toBe('slow_query');
      expect(snap.recentRequests[0]?.requestId).toBe(reqId);
    } finally {
      warnSpy.mockRestore();
      delete process.env.SITTO_SLOW_QUERY_MS;
      delete process.env.SITTO_OBS_CONSOLE;
    }
  });

  it('caps diagnostic ring buffers at 200 entries and logs 4xx/5xx route errors', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    process.env.SITTO_OBS_CONSOLE = 'true';

    try {
      for (let i = 0; i < 215; i += 1) {
        await runInRequestTelemetryContext(
          {
            requestId: `req-${i}`,
            route: 'workspaces.test',
            method: 'POST',
          },
          async () => {
            recordRouteCompletion({
              statusCode: 403,
              errorCode: 'ORG_MEMBERSHIP_REQUIRED',
              errorMessage: 'Acceso denegado',
            });
          }
        );
      }

      const snap = getWorkspacesDiagnosticsSnapshot();
      expect(snap.totalRequests).toBe(215);
      expect(snap.recentRequests.length).toBeLessThanOrEqual(50);
      expect(snap.recentErrorsCount).toBe(200);
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
      delete process.env.SITTO_OBS_CONSOLE;
    }
  });

  it('clamps pagination bounds via parsePaginationParams', () => {
    const defaultReq = new NextRequest('http://localhost:3000/api/v1/workspaces/projects');
    expect(parsePaginationParams(defaultReq, 50, 100)).toEqual({
      limit: 50,
      offset: 0,
    });

    const boundedReq = new NextRequest(
      'http://localhost:3000/api/v1/workspaces/projects?limit=999&offset=-12'
    );
    expect(parsePaginationParams(boundedReq, 50, 100)).toEqual({
      limit: 100,
      offset: 0,
    });

    const zeroReq = new NextRequest(
      'http://localhost:3000/api/v1/workspaces/projects?limit=0&offset=25'
    );
    expect(parsePaginationParams(zeroReq, 50, 100)).toEqual({
      limit: 1,
      offset: 25,
    });
  });

  it('enforces verified org scope and rejects invalid UUIDs or non-member orgs', () => {
    const actor: VerifiedWorkspaceActor = {
      sittoAccountId: '0195f1e2-aaaa-7000-8000-000000000001',
      handle: 'ana',
      fullName: 'Ana Demo',
      activeOrgIds: ['0195f1e2-bbbb-7000-8000-000000000002'],
      companies: [
        {
          orgId: '0195f1e2-bbbb-7000-8000-000000000002',
          legalName: 'Sitto Demo SA',
        },
      ],
    };

    expect(assertVerifiedOrgScope(actor, null)).toBeNull();
    expect(assertVerifiedOrgScope(actor, '   ')).toBeNull();
    expect(
      assertVerifiedOrgScope(actor, '0195f1e2-bbbb-7000-8000-000000000002')
    ).toBe('0195f1e2-bbbb-7000-8000-000000000002');

    expect(() => assertVerifiedOrgScope(actor, 'not-a-uuid')).toThrowError(
      WorkspacesPgError
    );

    try {
      assertVerifiedOrgScope(actor, '0195f1e2-cccc-7000-8000-000000000003');
      expect.unreachable('Should reject non-member orgId');
    } catch (err) {
      expect(err).toBeInstanceOf(WorkspacesPgError);
      expect((err as WorkspacesPgError).statusCode).toBe(403);
      expect((err as WorkspacesPgError).code).toBe('ORG_MEMBERSHIP_REQUIRED');
    }
  });
});
