'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Activity,
  ArrowUpRight,
  BadgeCheck,
  Briefcase,
  Building2,
  Compass,
  Filter,
  Globe,
  LayoutGrid,
  Map as MapIcon,
  MapPin,
  Search,
  Sparkles,
  Star,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AccountSegmentOnboardingModal } from '@/components/auth/AccountSegmentOnboardingModal';
import { ConnectAllyOnboardingModal } from '@/components/connect/ConnectAllyOnboardingModal';
import {
  StudioAppShell,
  type StudioMobileNavItem,
  type StudioNavGroup,
} from '@/components/studio/StudioAppShell';
import {
  CONNECT_COVERAGE_LABELS,
  CONNECT_SERVICE_NATURES,
  CONNECT_SPACE_NATURES,
  formatConnectPrice,
  type ConnectCatalogResponseDto,
  type ConnectCatalogSort,
  type ConnectCoverageMode,
  type ConnectListingKind,
  type ConnectListingSummaryDto,
} from '@/modules/connect/connect-domain';
import { isLocalScreenshotDemoClient } from '@/lib/local-demo-screenshots';
import {
  asegurarRehidratacionSitto,
  sincronizarSesionServidorSiAplica,
  useSittoOpsStore,
} from '@/store/useSittoOpsStore';

const SittoConnectMap = dynamic(
  () =>
    import('@/components/connect/SittoConnectMap').then(
      (mod) => mod.SittoConnectMap
    ),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-elevated)] h-[calc(100vh-220px)] min-h-[500px] w-full flex items-center justify-center text-xs text-[var(--studio-muted)]">
        Inicializando mapa OpenFreeMap...
      </div>
    ),
  }
);

type ViewMode = 'split' | 'list' | 'map';

const EMPTY_CATALOG: ConnectCatalogResponseDto = {
  items: [],
  totalCount: 0,
  facets: {
    byKind: { SERVICE: 0, SPACE: 0 },
    byCategory: [],
    byNature: [],
    byCoverage: { IN_PERSON: 0, HYBRID: 0, REMOTE: 0 },
    popularCount: 0,
    geoCount: 0,
    remoteCount: 0,
  },
};

export interface ConnectCatalogClientProps {
  initialKind?: ConnectListingKind | null;
  initialSearch?: string;
  initialCity?: string;
}

function readInitialSearchParam(key: string): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get(key)?.trim() ?? '';
}

export function ConnectCatalogClient({
  initialKind = null,
  initialSearch = '',
  initialCity = '',
}: ConnectCatalogClientProps) {
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);

  const [kindFilter, setKindFilter] = useState<'ALL' | ConnectListingKind>(() => {
    const k = readInitialSearchParam('kind').toUpperCase();
    if (k === 'SERVICE' || k === 'SPACE') return k;
    return initialKind ?? 'ALL';
  });
  const [natureFilter, setNatureFilter] = useState<string>(() =>
    readInitialSearchParam('nature').toUpperCase()
  );
  const [coverageFilter, setCoverageFilter] = useState<'' | ConnectCoverageMode>(() => {
    const cov = readInitialSearchParam('coverageMode').toUpperCase();
    if (cov === 'IN_PERSON' || cov === 'HYBRID' || cov === 'REMOTE') return cov;
    return '';
  });
  const [cityFilter, setCityFilter] = useState<string>(
    () => readInitialSearchParam('city') || initialCity
  );
  const [searchInput, setSearchInput] = useState<string>(
    () => readInitialSearchParam('search') || initialSearch
  );
  const [debouncedSearch, setDebouncedSearch] = useState<string>(
    () => readInitialSearchParam('search') || initialSearch
  );
  const [popularOnly, setPopularOnly] = useState<boolean>(
    () => readInitialSearchParam('popularOnly').toLowerCase() === 'true'
  );
  const [maxPriceInput, setMaxPriceInput] = useState<string>(() =>
    readInitialSearchParam('maxPrice')
  );
  const [sort, setSort] = useState<ConnectCatalogSort>(() => {
    const srt = readInitialSearchParam('sort').toUpperCase();
    if (srt === 'POPULAR' || srt === 'PRICE_ASC' || srt === 'PRICE_DESC' || srt === 'RECENT') {
      return srt;
    }
    return 'POPULAR';
  });
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      return 'list';
    }
    return 'split';
  });
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(false);

  const [catalog, setCatalog] = useState<ConnectCatalogResponseDto>(EMPTY_CATALOG);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null);
  const [hoveredListingId, setHoveredListingId] = useState<string | null>(null);

  useEffect(() => {
    void asegurarRehidratacionSitto().then(() => sincronizarSesionServidorSiAplica(false));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 260);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const setOrDel = (k: string, v: string) => {
      if (v) url.searchParams.set(k, v);
      else url.searchParams.delete(k);
    };
    setOrDel('kind', kindFilter !== 'ALL' ? kindFilter : '');
    setOrDel('nature', natureFilter);
    setOrDel('coverageMode', coverageFilter);
    setOrDel('city', cityFilter.trim());
    setOrDel('search', debouncedSearch);
    setOrDel('popularOnly', popularOnly ? 'true' : '');
    setOrDel(
      'maxPrice',
      maxPriceInput.trim() && Number(maxPriceInput) > 0
        ? String(Math.trunc(Number(maxPriceInput)))
        : ''
    );
    setOrDel('sort', sort !== 'POPULAR' ? sort : '');
    window.history.replaceState({}, '', url.toString());
  }, [
    kindFilter,
    natureFilter,
    coverageFilter,
    cityFilter,
    debouncedSearch,
    popularOnly,
    maxPriceInput,
    sort,
  ]);

  const buildFilterQuery = useCallback(
    (offset = 0) => {
      const qs = new URLSearchParams();
      if (kindFilter !== 'ALL') qs.set('kind', kindFilter);
      if (natureFilter) qs.set('nature', natureFilter);
      if (coverageFilter) qs.set('coverageMode', coverageFilter);
      if (cityFilter.trim()) qs.set('city', cityFilter.trim());
      if (debouncedSearch) qs.set('search', debouncedSearch);
      if (popularOnly) qs.set('popularOnly', 'true');
      if (maxPriceInput.trim() && Number(maxPriceInput) > 0) {
        qs.set('maxPrice', String(Math.trunc(Number(maxPriceInput))));
      }
      qs.set('sort', sort);
      qs.set('limit', '60');
      if (offset > 0) qs.set('offset', String(offset));
      qs.set('demo', isLocalScreenshotDemoClient() ? '1' : '0');
      return qs;
    },
    [
      kindFilter,
      natureFilter,
      coverageFilter,
      cityFilter,
      debouncedSearch,
      popularOnly,
      maxPriceInput,
      sort,
    ]
  );

  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = buildFilterQuery(0);
      const res = await fetch(`/api/v1/connect/listings?${qs.toString()}`);
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        items?: ConnectListingSummaryDto[];
        totalCount?: number;
        facets?: ConnectCatalogResponseDto['facets'];
      };

      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? 'No se pudo cargar el catálogo de Sitto Connect.');
      }

      const nextCatalog: ConnectCatalogResponseDto = {
        items: json.items ?? [],
        totalCount: json.totalCount ?? 0,
        facets: json.facets ?? EMPTY_CATALOG.facets,
      };
      setCatalog(nextCatalog);

      setSelectedListingId((prev) =>
        prev && nextCatalog.items.some((item) => item.listingId === prev)
          ? prev
          : null
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Error inesperado al cargar ofertas de Sitto Connect.'
      );
    } finally {
      setLoading(false);
    }
  }, [buildFilterQuery]);

  const handleLoadMoreCatalog = async () => {
    if (loadingMore || catalog.items.length >= catalog.totalCount) return;
    setLoadingMore(true);
    try {
      const qs = buildFilterQuery(catalog.items.length);
      const res = await fetch(`/api/v1/connect/listings?${qs.toString()}`);
      const json = (await res.json()) as {
        ok?: boolean;
        items?: ConnectListingSummaryDto[];
        totalCount?: number;
      };
      if (res.ok && json.ok && Array.isArray(json.items)) {
        setCatalog((prev) => ({
          ...prev,
          totalCount: json.totalCount ?? prev.totalCount,
          items: [
            ...prev.items,
            ...json.items!.filter(
              (n) => !prev.items.some((e) => e.listingId === n.listingId)
            ),
          ],
        }));
      }
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  const availableNatures = useMemo(() => {
    const countMap = new Map(catalog.facets.byNature.map((n) => [n.nature, n.count]));
    const source =
      kindFilter === 'SERVICE'
        ? CONNECT_SERVICE_NATURES
        : kindFilter === 'SPACE'
          ? CONNECT_SPACE_NATURES
          : [...CONNECT_SERVICE_NATURES, ...CONNECT_SPACE_NATURES];

    return source.map((n) => ({
      ...n,
      count: countMap.get(n.id) ?? 0,
    }));
  }, [catalog.facets.byNature, kindFilter]);

  const hasActiveFilters = Boolean(
    kindFilter !== 'ALL' ||
      natureFilter ||
      coverageFilter ||
      cityFilter.trim() ||
      debouncedSearch ||
      popularOnly ||
      maxPriceInput.trim()
  );

  const clearFilters = () => {
    setKindFilter('ALL');
    setNatureFilter('');
    setCoverageFilter('');
    setCityFilter('');
    setSearchInput('');
    setDebouncedSearch('');
    setPopularOnly(false);
    setMaxPriceInput('');
    setSort('POPULAR');
  };

  const navGroups: StudioNavGroup[] = [
    {
      title: 'Catálogo Sitto Connect',
      items: [
        {
          id: 'connect-all',
          label: 'Explorar todo',
          active: kindFilter === 'ALL',
          onClick: () => {
            setKindFilter('ALL');
            setNatureFilter('');
          },
          badge: catalog.facets.byKind.SERVICE + catalog.facets.byKind.SPACE,
          icon: <Compass className="w-4 h-4" />,
        },
        {
          id: 'connect-services',
          label: 'Servicios Profesionales',
          active: kindFilter === 'SERVICE',
          onClick: () => {
            setKindFilter('SERVICE');
            setNatureFilter('');
          },
          badge: catalog.facets.byKind.SERVICE,
          icon: <Briefcase className="w-4 h-4" />,
        },
        {
          id: 'connect-spaces',
          label: 'Espacios Privados',
          active: kindFilter === 'SPACE',
          onClick: () => {
            setKindFilter('SPACE');
            setNatureFilter('');
          },
          badge: catalog.facets.byKind.SPACE,
          icon: <Building2 className="w-4 h-4" />,
        },
      ],
    },
    {
      title: 'Cobertura',
      items: [
        {
          id: 'cov-inperson',
          label: 'Presencial',
          active: coverageFilter === 'IN_PERSON',
          onClick: () =>
            setCoverageFilter((prev) => (prev === 'IN_PERSON' ? '' : 'IN_PERSON')),
          badge: catalog.facets.byCoverage.IN_PERSON,
          icon: <MapPin className="w-4 h-4" />,
        },
        {
          id: 'cov-hybrid',
          label: 'Híbrido',
          active: coverageFilter === 'HYBRID',
          onClick: () =>
            setCoverageFilter((prev) => (prev === 'HYBRID' ? '' : 'HYBRID')),
          badge: catalog.facets.byCoverage.HYBRID,
          icon: <LayoutGrid className="w-4 h-4" />,
        },
        {
          id: 'cov-remote',
          label: 'Remoto / Nacional',
          active: coverageFilter === 'REMOTE',
          onClick: () =>
            setCoverageFilter((prev) => (prev === 'REMOTE' ? '' : 'REMOTE')),
          badge: catalog.facets.byCoverage.REMOTE,
          icon: <Globe className="w-4 h-4" />,
        },
      ],
    },
    {
      title: 'Mi Cuenta',
      items: [
        {
          id: 'connect-activity',
          label: 'Mi Actividad',
          href: '/connect/actividad',
          icon: <Activity className="w-4 h-4" />,
        },
        {
          id: 'connect-become-ally',
          label: 'Sumarme como aliado',
          onClick: () => setOnboardingOpen(true),
          icon: <UserPlus className="w-4 h-4" />,
        },
      ],
    },
  ];

  const mobilePrimaryItems: StudioMobileNavItem[] = [
    {
      id: 'mob-all',
      label: 'Catálogo',
      active: viewMode !== 'map' && kindFilter === 'ALL',
      onClick: () => {
        setKindFilter('ALL');
        setViewMode('list');
      },
      icon: <Compass className="w-4 h-4" />,
    },
    {
      id: 'mob-services',
      label: 'Servicios',
      active: kindFilter === 'SERVICE' && viewMode !== 'map',
      onClick: () => {
        setKindFilter('SERVICE');
        setNatureFilter('');
        setViewMode('list');
      },
      icon: <Briefcase className="w-4 h-4" />,
    },
    {
      id: 'mob-spaces',
      label: 'Espacios',
      active: kindFilter === 'SPACE' && viewMode !== 'map',
      onClick: () => {
        setKindFilter('SPACE');
        setNatureFilter('');
        setViewMode('list');
      },
      icon: <Building2 className="w-4 h-4" />,
    },
    {
      id: 'mob-map',
      label: 'Mapa',
      active: viewMode === 'map',
      onClick: () => setViewMode('map'),
      icon: <MapIcon className="w-4 h-4" />,
    },
  ];

  return (
    <StudioAppShell
      product="CONNECT"
      breadcrumbCurrent="Catálogo"
      navGroups={navGroups}
      mobilePrimaryItems={mobilePrimaryItems}
      disableCommandPalette
      headerActions={
        !sesionAuthActiva ? (
          <Link
            href="/acceso?next=%2Fconnect"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] px-3 py-1.5 text-xs font-semibold text-white transition-colors"
          >
            <span>Iniciar sesión</span>
          </Link>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {/* Cabecera minimalista sin eyebrows */}
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-[var(--studio-border)]">
          <div className="min-w-0">
            <h1 className="sitto-h1 text-[var(--studio-ink)]">
              Servicios y espacios verificados en Paraguay
            </h1>
            <p className="text-xs sm:text-sm text-[var(--studio-muted)] mt-1 max-w-xl">
              Aliados auditados por Sitto según rubro, modalidad y ubicación.
            </p>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
            <div
              role="group"
              aria-label="Modo de visualización"
              className="inline-flex rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode('split')}
                className={`hidden md:inline-flex items-center gap-1.5 min-h-[40px] px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  viewMode === 'split'
                    ? 'bg-[var(--studio-active-bg)] text-[var(--studio-active-ink)]'
                    : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Dual</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  viewMode === 'list'
                    ? 'bg-[var(--studio-active-bg)] text-[var(--studio-active-ink)]'
                    : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <Briefcase className="w-3.5 h-3.5" />
                <span>Lista</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  viewMode === 'map'
                    ? 'bg-[var(--studio-active-bg)] text-[var(--studio-active-ink)]'
                    : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>Mapa</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setMobileFiltersOpen((v) => !v)}
              className={`md:hidden inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 min-h-[40px] text-xs font-medium transition-colors ${
                mobileFiltersOpen || hasActiveFilters
                  ? 'border-[#6E8B14] bg-[#6E8B14]/10 text-[var(--studio-ink)]'
                  : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-ink)]'
              }`}
              aria-expanded={mobileFiltersOpen}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Filtros</span>
            </button>
          </div>
        </section>

        {/* Barra de Filtros Única (minimalista y responsiva) */}
        <section
          aria-label="Filtros de búsqueda"
          className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)]/75 p-2"
        >
          <div className="flex flex-col md:flex-row md:flex-wrap lg:flex-nowrap items-stretch md:items-center gap-2">
            {/* Buscador + Populares en primera fila móvil */}
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-[var(--studio-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Buscar servicio, espacio o barrio..."
                  aria-label="Buscar ofertas en Sitto Connect"
                  className="w-full h-9 pl-8 pr-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus:border-[#6E8B14]"
                />
              </div>

              <button
                type="button"
                onClick={() => setPopularOnly((v) => !v)}
                aria-pressed={popularOnly}
                className={`md:hidden inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border text-xs font-medium transition-colors shrink-0 ${
                  popularOnly
                    ? 'border-[#6E8B14] bg-[#6E8B14]/12 text-[#495F08] dark:text-[#B4D927]'
                    : 'border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-body)]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Populares</span>
              </button>
            </div>

            <div
              className={`${
                mobileFiltersOpen ? 'grid grid-cols-2' : 'hidden'
              } md:flex md:flex-wrap lg:flex-nowrap items-center gap-2 shrink-0`}
            >
              {/* Naturaleza */}
              <div className="col-span-2 md:w-44 shrink-0">
                <label htmlFor="connect-nature-select" className="sr-only">
                  Naturaleza de la oferta
                </label>
                <select
                  id="connect-nature-select"
                  value={natureFilter}
                  onChange={(e) => setNatureFilter(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                >
                  <option value="">Todas las naturalezas</option>
                  {availableNatures.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.label} ({n.count})
                    </option>
                  ))}
                </select>
              </div>

              {/* Ciudad */}
              <div className="md:w-32 lg:w-36 shrink-0">
                <label htmlFor="connect-city-input" className="sr-only">
                  Ciudad o zona
                </label>
                <input
                  id="connect-city-input"
                  type="text"
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  placeholder="Ciudad"
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] focus:outline-none focus:border-[#6E8B14]"
                />
              </div>

              {/* Tarifa máxima */}
              <div className="md:w-32 lg:w-36 shrink-0">
                <label htmlFor="connect-max-price" className="sr-only">
                  Tarifa máxima en Guaraníes
                </label>
                <input
                  id="connect-max-price"
                  type="number"
                  min={0}
                  value={maxPriceInput}
                  onChange={(e) => setMaxPriceInput(e.target.value)}
                  placeholder="Máx. (Gs.)"
                  title="Tope máximo en Guaraníes (convierte ofertas en USD automáticamente)"
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] placeholder:text-[var(--studio-muted)] tabular-nums focus:outline-none focus:border-[#6E8B14]"
                />
              </div>

              {/* Populares (desktop) */}
              <button
                type="button"
                onClick={() => setPopularOnly((v) => !v)}
                aria-pressed={popularOnly}
                className={`hidden md:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-medium transition-colors shrink-0 ${
                  popularOnly
                    ? 'border-[#6E8B14] bg-[#6E8B14]/12 text-[#495F08] dark:text-[#B4D927]'
                    : 'border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Populares</span>
              </button>

              {/* Ordenamiento */}
              <div className="col-span-2 md:col-span-1 flex items-center gap-1.5 shrink-0">
                <label htmlFor="connect-sort-select" className="sr-only">
                  Ordenar resultados
                </label>
                <select
                  id="connect-sort-select"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as ConnectCatalogSort)}
                  className="flex-1 md:w-36 h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                >
                  <option value="POPULAR">Más relevantes</option>
                  <option value="PRICE_ASC">Menor tarifa</option>
                  <option value="PRICE_DESC">Mayor tarifa</option>
                  <option value="RECENT">Más recientes</option>
                </select>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    aria-label="Limpiar filtros"
                    className="h-9 px-2.5 rounded-lg border border-[var(--studio-border)] hover:border-[var(--studio-border-strong)] text-xs text-[var(--studio-muted)] hover:text-[var(--studio-ink)] shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Estado de resultados */}
        <div className="flex items-center justify-between gap-2 text-xs text-[var(--studio-muted)]">
          <span className="tabular-nums">
            {loading
              ? 'Actualizando catálogo...'
              : `${catalog.totalCount} oferta(s) verificada(s)`}
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)] underline underline-offset-2 cursor-pointer"
            >
              Limpiar filtros
            </button>
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => void fetchCatalog()}
              className="px-2.5 py-1 rounded-md border border-current font-semibold shrink-0"
            >
              Reintentar
            </button>
          </div>
        )}

        {/* Vista Dual / Lista / Mapa */}
        <div
          className={
            viewMode === 'split'
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 items-start'
              : 'space-y-4'
          }
        >
          {viewMode !== 'map' && (
            <div
              className={
                viewMode === 'split'
                  ? 'lg:col-span-7 space-y-3'
                  : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3'
              }
            >
              {!loading && catalog.items.length === 0 ? (
                <div className="col-span-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-8 text-center">
                  <Compass className="w-7 h-7 text-[var(--studio-muted)] mx-auto mb-2.5" />
                  <h2 className="sitto-h2 text-[var(--studio-ink)]">
                    No hay ofertas publicadas para esta búsqueda
                  </h2>
                  <p className="sitto-body text-[var(--studio-muted)] mt-1 max-w-md mx-auto">
                    {hasActiveFilters
                      ? 'Probá ampliando la zona, quitando el tope de tarifa o explorando todas las categorías.'
                      : 'Todavía no hay servicios ni espacios publicados en el entorno actual.'}
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] px-3.5 py-2 text-xs font-semibold text-white transition-colors"
                    >
                      Restablecer filtros
                    </button>
                  )}
                </div>
              ) : (
                catalog.items.map((item) => {
                  const isSelected = item.listingId === selectedListingId;
                  const isHovered = item.listingId === hoveredListingId;
                  return (
                    <Link
                      key={item.listingId}
                      href={`/connect/${encodeURIComponent(item.slug)}`}
                      onMouseEnter={() => setHoveredListingId(item.listingId)}
                      onMouseLeave={() =>
                        setHoveredListingId((prev) =>
                          prev === item.listingId ? null : prev
                        )
                      }
                      className={`group sitto-motion-card block rounded-2xl border bg-[var(--studio-surface)] overflow-hidden ${
                        isSelected && viewMode === 'split'
                          ? 'border-[#6E8B14] dark:border-[#B4D927]'
                          : isHovered && viewMode === 'split'
                            ? 'border-[var(--studio-border-strong)] dark:border-white/25'
                            : 'border-[var(--studio-border)] hover:border-[var(--studio-border-strong)] dark:hover:border-white/25'
                      }`}
                    >
                      <div
                        className={
                          viewMode === 'split'
                            ? 'flex flex-col sm:flex-row'
                            : 'flex flex-col h-full'
                        }
                      >
                        <div
                          className={
                            viewMode === 'split'
                              ? 'w-full sm:w-44 aspect-[4/3] shrink-0 bg-[var(--studio-elevated)] relative overflow-hidden'
                              : 'w-full aspect-[4/3] bg-[var(--studio-elevated)] relative overflow-hidden'
                          }
                        >
                          {item.coverImageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.coverImageUrl}
                              alt={item.title}
                              loading="lazy"
                              decoding="async"
                              className="sitto-img-zoom group-hover:scale-[1.03] w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[var(--studio-muted)]">
                              {item.listingKind === 'SPACE' ? (
                                <Building2 className="w-7 h-7" />
                              ) : (
                                <Briefcase className="w-7 h-7" />
                              )}
                            </div>
                          )}
                        </div>

                        <div className="p-4 flex-1 min-w-0 flex flex-col justify-between gap-3">
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="text-[var(--studio-muted)] truncate font-medium">
                                {item.listingKind === 'SPACE' ? 'Espacio' : 'Servicio'} ·{' '}
                                {item.natureLabel}
                              </span>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {item.verifiedReviewsCount > 0 && (
                                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--studio-ink)] tabular-nums">
                                    <Star className="w-3 h-3 fill-[#6E8B14] text-[#6E8B14]" />
                                    {item.avgRating.toFixed(1)}
                                  </span>
                                )}
                                {item.isPopular && (
                                  <span className="bg-[#6E8B14]/12 text-[#495F08] dark:text-[#B4D927] rounded-md px-2 py-0.5 font-semibold">
                                    Popular
                                  </span>
                                )}
                              </div>
                            </div>

                            <h2 className="text-[15px] font-bold tracking-[-0.02em] text-[var(--studio-ink)] line-clamp-1 group-hover:underline">
                              {item.title}
                            </h2>

                            <p className="text-xs text-[var(--studio-body)] line-clamp-2 leading-relaxed">
                              {item.summary}
                            </p>
                          </div>

                          <div className="pt-2.5 border-t border-[var(--studio-border)] flex flex-wrap items-center justify-between gap-2 mt-auto">
                            <div className="flex items-center gap-1.5 min-w-0 text-xs text-[var(--studio-body)]">
                              {item.ally.verifiedBadge && (
                                <BadgeCheck className="w-3.5 h-3.5 text-[#6E8B14] dark:text-[#B4D927] shrink-0" />
                              )}
                              <span className="font-medium text-[var(--studio-ink)] truncate">
                                {item.ally.displayName}
                              </span>
                              {item.city && (
                                <>
                                  <span className="text-[var(--studio-muted)]">·</span>
                                  <span className="text-[var(--studio-muted)] truncate">
                                    {item.city}
                                  </span>
                                </>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {item.capacity !== null && item.capacity > 0 && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-[var(--studio-muted)] tabular-nums">
                                  <Users className="w-3 h-3" />
                                  {item.capacity}
                                </span>
                              )}
                              <span className="text-sm font-bold text-[var(--studio-ink)] tabular-nums">
                                {formatConnectPrice(
                                  item.priceAmount,
                                  item.currency,
                                  item.priceUnit
                                )}
                              </span>
                              <ArrowUpRight
                                aria-hidden="true"
                                className="w-4 h-4 text-[var(--studio-muted)] opacity-60 group-hover:opacity-100 group-hover:text-[var(--studio-ink)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </Link>
                  );
                })
              )}

              {catalog.items.length < catalog.totalCount && (
                <div className="col-span-full flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMoreCatalog()}
                    className="min-h-[42px] px-5 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-xs font-semibold text-[var(--studio-ink)] cursor-pointer disabled:opacity-50 tabular-nums"
                  >
                    {loadingMore
                      ? 'Cargando más ofertas...'
                      : `Cargar más ofertas (${catalog.items.length} de ${catalog.totalCount})`}
                  </button>
                </div>
              )}
            </div>
          )}

          {viewMode !== 'list' && (
            <div
              className={
                viewMode === 'split'
                  ? 'lg:col-span-5 lg:sticky lg:top-16 self-start'
                  : 'w-full'
              }
            >
              <SittoConnectMap
                listings={catalog.items}
                selectedListingId={selectedListingId}
                hoveredListingId={hoveredListingId}
                onSelectListing={(item) =>
                  setSelectedListingId(item ? item.listingId : null)
                }
                onHoverListing={setHoveredListingId}
                heightClassName={
                  viewMode === 'map'
                    ? 'h-[calc(100vh-160px)] min-h-[520px] w-full'
                    : 'h-[calc(100vh-140px)] min-h-[480px] w-full'
                }
                remoteCountOverride={catalog.facets.remoteCount}
                resizeTrigger={viewMode}
              />
            </div>
          )}
        </div>
      </div>
      <ConnectAllyOnboardingModal
        open={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
      />
      <AccountSegmentOnboardingModal />
    </StudioAppShell>
  );
}
