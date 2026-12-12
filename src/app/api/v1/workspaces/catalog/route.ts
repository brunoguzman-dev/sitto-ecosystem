import { NextRequest, NextResponse } from 'next/server';
import {
  SITTO_MANAGED_SPACES,
  type WorkspacePublicCategory,
} from '@/data/sitto-workspaces-network';
import { listCatalogSpacesPg } from '@/modules/workspaces/workspaces-pg';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const rawCat = req.nextUrl.searchParams.get('category')?.toUpperCase();
  const category: WorkspacePublicCategory | 'TODOS' =
    rawCat === 'COWORKINGS' ||
    rawCat === 'OFICINAS_PRIVADAS' ||
    rawCat === 'CAFETERIAS' ||
    rawCat === 'OTROS'
      ? rawCat
      : 'TODOS';
  const search = req.nextUrl.searchParams.get('q') ?? undefined;
  const onlyWalkIn = req.nextUrl.searchParams.get('walkIn') === 'true';

  try {
    const spaces = await listCatalogSpacesPg({ category, search, onlyWalkIn });
    return NextResponse.json(
      { ok: true, source: 'postgresql', spaces },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120',
        },
      }
    );
  } catch {
    const q = search?.trim().toLowerCase();
    const fallback = SITTO_MANAGED_SPACES.filter((s) => {
      if (category !== 'TODOS' && s.publicCategory !== category) return false;
      if (onlyWalkIn && !s.walkInWithoutWallet) return false;
      if (
        q &&
        !s.name.toLowerCase().includes(q) &&
        !s.zone.toLowerCase().includes(q) &&
        !s.address.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    return NextResponse.json(
      { ok: true, source: 'catalog_fallback', spaces: fallback },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
