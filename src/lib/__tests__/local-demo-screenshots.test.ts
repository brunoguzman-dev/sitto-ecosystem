import { afterEach, describe, expect, it } from 'vitest';
import { isLocalScreenshotDemoServer } from '@/lib/local-demo-screenshots';
import {
  getDemoConnectListingBySlug,
  listDemoConnectListings,
} from '@/modules/connect/connect-demo-fixtures';
import { handleLocalDemoWorkspacesFetch } from '@/modules/workspaces/workspaces-local-demo';

describe('local-demo-screenshots', () => {
  const prevVercel = process.env.VERCEL;
  const prevVitest = process.env.VITEST;
  const prevFlag = process.env.SITTO_LOCAL_DEMO_ENABLED;

  afterEach(() => {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;

    if (prevVitest === undefined) delete process.env.VITEST;
    else process.env.VITEST = prevVitest;

    if (prevFlag === undefined) delete process.env.SITTO_LOCAL_DEMO_ENABLED;
    else process.env.SITTO_LOCAL_DEMO_ENABLED = prevFlag;
  });

  it('bloquea modo demo en Vercel y dentro de Vitest por defecto', () => {
    expect(isLocalScreenshotDemoServer('1')).toBe(false);
    process.env.VERCEL = '1';
    process.env.VITEST = 'false';
    process.env.SITTO_LOCAL_DEMO_ENABLED = 'true';
    expect(isLocalScreenshotDemoServer('1')).toBe(false);
  });

  it('sirve catálogo y fichas demo en Connect con filtros reales', () => {
    const all = listDemoConnectListings({});
    expect(all.totalCount).toBe(8);
    expect(all.facets.byKind.SERVICE).toBe(4);
    expect(all.facets.byKind.SPACE).toBe(4);

    const spacesOnly = listDemoConnectListings({ kind: 'SPACE' });
    expect(spacesOnly.items.every((i) => i.listingKind === 'SPACE')).toBe(true);

    const detail = getDemoConnectListingBySlug('sala-ejecutiva-carmelitas-nexo');
    expect(detail).not.toBeNull();
    expect(detail?.listingKind).toBe('SPACE');
    expect(detail?.spaceSpecs?.capacity_max).toBe(10);
  });

  it('responde endpoints de Workspaces en memoria para demos', async () => {
    const myWork = (await handleLocalDemoWorkspacesFetch('/api/v1/workspaces/my-work')) as {
      ok: boolean;
      myWork: { activeProjects: unknown[]; assignedTasks: unknown[] };
    };
    expect(myWork.ok).toBe(true);
    expect(myWork.myWork.activeProjects.length).toBeGreaterThan(0);
    expect(myWork.myWork.assignedTasks.length).toBeGreaterThan(0);

    const dashboards = (await handleLocalDemoWorkspacesFetch(
      '/api/v1/workspaces/dashboards/analytics'
    )) as {
      ok: boolean;
      analytics: { kpis: { totalTasks: number } };
    };
    expect(dashboards.ok).toBe(true);
    expect(dashboards.analytics.kpis.totalTasks).toBeGreaterThan(0);
  });
});
