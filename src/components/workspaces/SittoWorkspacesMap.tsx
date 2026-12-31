'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Compass, Layers, MapPin } from 'lucide-react';
import type { SittoManagedSpaceProfile } from '@/data/sitto-workspaces-network';

interface SittoWorkspacesMapProps {
  spaces: SittoManagedSpaceProfile[];
  selectedSpaceId: string | null;
  onSelectSpace: (spaceId: string) => void;
}

const MAP_ZONES = [
  { name: 'Las Mercedes', x: 24, y: 31 },
  { name: 'Centro', x: 14, y: 63 },
  { name: 'Carmelitas', x: 58, y: 18 },
  { name: 'Eje Corporativo', x: 77, y: 21 },
  { name: 'Villa Morra', x: 47, y: 74 },
  { name: 'San Lorenzo', x: 83, y: 84 },
];

type MapLibreNamespace = typeof import('maplibre-gl');

function getRasterStyle(dark: boolean): import('maplibre-gl').StyleSpecification {
  const tiles = dark
    ? [
        'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
        'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
        'https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
      ]
    : [
        'https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
        'https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
        'https://c.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
      ];
  return {
    version: 8,
    sources: {
      carto: {
        type: 'raster',
        tiles,
        tileSize: 256,
      },
    },
    layers: [
      {
        id: 'carto-base',
        type: 'raster',
        source: 'carto',
        minzoom: 0,
        maxzoom: 19,
      },
    ],
  };
}

export function SittoWorkspacesMap({
  spaces,
  selectedSpaceId,
  onSelectSpace,
}: SittoWorkspacesMapProps) {
  const [mapMode, setMapMode] = useState<'GEO' | 'ZONAL'>('GEO');
  const [geoReady, setGeoReady] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import('maplibre-gl').Map | null>(null);
  const maplibreRef = useRef<MapLibreNamespace | null>(null);
  const markersRef = useRef<import('maplibre-gl').Marker[]>([]);
  const onSelectRef = useRef(onSelectSpace);
  onSelectRef.current = onSelectSpace;

  useEffect(() => {
    if (mapMode !== 'GEO') return;
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    const isDark = () =>
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('sitto-dark');

    import('maplibre-gl')
      .then((mod) => {
        if (cancelled || !containerRef.current) return;
        const modUnknown = mod as unknown as { default?: MapLibreNamespace };
        const maplibregl = modUnknown.default ?? (mod as unknown as MapLibreNamespace);
        if (typeof maplibregl.setWorkerUrl === 'function') {
          maplibregl.setWorkerUrl('/vendor/maplibre-gl-worker.mjs');
        }
        maplibreRef.current = maplibregl;

        if (!mapRef.current) {
          const map = new maplibregl.Map({
            container: containerRef.current,
            style: getRasterStyle(isDark()),
            center: [-57.585, -25.291],
            zoom: 12.6,
            attributionControl: false,
          });
          map.addControl(
            new maplibregl.NavigationControl({ showCompass: false }),
            'top-left'
          );
          map.on('error', () => {
            if (!cancelled) setMapMode('ZONAL');
          });
          mapRef.current = map;
          setGeoReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) setMapMode('ZONAL');
      });

    const observer =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            const map = mapRef.current;
            if (map) {
              map.setStyle(getRasterStyle(isDark()));
            }
          })
        : null;
    if (observer && typeof document !== 'undefined') {
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      });
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [mapMode]);

  useEffect(() => {
    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      setGeoReady(false);
    };
  }, []);

  useEffect(() => {
    if (mapMode === 'ZONAL' && mapRef.current) {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      mapRef.current.remove();
      mapRef.current = null;
      setGeoReady(false);
    }
  }, [mapMode]);

  useEffect(() => {
    const maplibregl = maplibreRef.current;
    const map = mapRef.current;
    if (mapMode !== 'GEO' || !maplibregl || !map || !geoReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    let selectedCoords: [number, number] | null = null;

    for (const space of spaces) {
      const lat = space.geoCoords?.lat;
      const lng = space.geoCoords?.lng;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const selected = space.id === selectedSpaceId;
      if (selected) {
        selectedCoords = [lng, lat];
      }

      const isCafe = space.publicCategory === 'CAFETERIAS';
      const el = document.createElement('button');
      el.type = 'button';
      el.title = `${space.name} · ${space.availableSeats} disp.`;
      el.setAttribute(
        'aria-label',
        `${space.name} (${space.availableSeats} lugares disponibles)`
      );
      el.style.display = 'inline-flex';
      el.style.alignItems = 'center';
      el.style.justifyContent = 'center';
      el.style.gap = '4px';
      el.style.padding = '4px 9px';
      el.style.borderRadius = '9999px';
      el.style.fontWeight = '700';
      el.style.fontSize = '11px';
      el.style.cursor = 'pointer';
      el.style.whiteSpace = 'nowrap';
      el.style.boxShadow = '0 3px 10px rgba(0,0,0,0.35)';
      el.style.background = selected ? '#B4D927' : isCafe ? '#243016' : '#1B1E24';
      el.style.color = selected ? '#090A0C' : '#F4F5F7';
      el.style.border = `1.5px solid ${
        selected ? '#0E1210' : isCafe ? '#364720' : '#6E8B14'
      }`;
      el.textContent = `${space.availableSeats} disp.`;
      el.addEventListener('click', () => onSelectRef.current(space.id));

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([lng, lat])
        .addTo(map);
      markersRef.current.push(marker);
    }

    if (selectedCoords) {
      map.flyTo({
        center: selectedCoords,
        zoom: Math.max(map.getZoom(), 14),
        duration: 450,
      });
    }
  }, [mapMode, geoReady, spaces, selectedSpaceId]);

  return (
    <div
      aria-label="Mapa interactivo de espacios Sitto en Asunción y Central"
      className="relative w-full h-[290px] sm:h-[330px] rounded-[16px] studio-card overflow-hidden select-none"
    >
      <div className="absolute top-2.5 right-2.5 z-[400] inline-flex rounded-[9px] studio-card border border-[var(--studio-border)] p-0.5 shadow-sm">
        <button
          type="button"
          onClick={() => setMapMode('GEO')}
          aria-pressed={mapMode === 'GEO'}
          className={`inline-flex items-center gap-1 rounded-[7px] px-2.5 py-1 text-[10.5px] font-bold cursor-pointer transition-colors ${
            mapMode === 'GEO'
              ? 'bg-[#6E8B14] text-white'
              : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
          }`}
        >
          <Compass className="h-3 w-3" />
          Mapa Geográfico
        </button>
        <button
          type="button"
          onClick={() => setMapMode('ZONAL')}
          aria-pressed={mapMode === 'ZONAL'}
          className={`inline-flex items-center gap-1 rounded-[7px] px-2.5 py-1 text-[10.5px] font-bold cursor-pointer transition-colors ${
            mapMode === 'ZONAL'
              ? 'bg-[#6E8B14] text-white'
              : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
          }`}
        >
          <Layers className="h-3 w-3" />
          Esquema Zonal
        </button>
      </div>

      {mapMode === 'GEO' ? (
        <div
          ref={containerRef}
          className="absolute inset-0 w-full h-full z-10"
          style={{ backgroundColor: 'var(--studio-rail)' }}
        />
      ) : (
        <>
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            <rect x="0" y="0" width="100" height="100" fill="var(--studio-rail)" />
            <path
              d="M 5 55 Q 40 48, 95 72"
              fill="none"
              stroke="var(--studio-border-strong)"
              strokeWidth="0.6"
            />
            <path
              d="M 10 38 Q 48 34, 92 28"
              fill="none"
              stroke="var(--studio-border-strong)"
              strokeWidth="0.6"
            />
            <path
              d="M 28 8 L 36 92"
              fill="none"
              stroke="var(--studio-border)"
              strokeWidth="0.45"
            />
            <path
              d="M 55 10 L 64 90"
              fill="none"
              stroke="var(--studio-border)"
              strokeWidth="0.45"
            />
            <path
              d="M 8 76 L 94 46"
              fill="none"
              stroke="var(--studio-border)"
              strokeWidth="0.45"
            />
          </svg>

          {MAP_ZONES.map((zone) => (
            <span
              key={zone.name}
              style={{ left: `${zone.x}%`, top: `${zone.y}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 text-[10px] font-semibold text-[var(--studio-muted)] pointer-events-none tracking-tight"
            >
              {zone.name}
            </span>
          ))}

          {spaces.map((space) => {
            const selected = space.id === selectedSpaceId;
            const isCafe = space.publicCategory === 'CAFETERIAS';
            return (
              <button
                key={space.id}
                type="button"
                onClick={() => onSelectSpace(space.id)}
                aria-label={`${space.name} (${space.availableSeats} lugares disponibles)`}
                aria-pressed={selected}
                style={{
                  left: `${space.mapCoords.x}%`,
                  top: `${space.mapCoords.y}%`,
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-full border text-[11px] font-bold tabular-nums inline-flex items-center gap-1 cursor-pointer transition-all shadow-sm ${
                  selected
                    ? 'z-20 scale-110 bg-[#B4D927] text-[#090A0C] border-[#0E1210]'
                    : isCafe
                    ? 'z-10 bg-[#243016] text-[#EBF1DC] border-[#364720] hover:border-[#B4D927]'
                    : 'z-10 bg-[var(--studio-surface)] text-[var(--studio-ink)] border-[var(--studio-border-strong)] hover:border-[#6E8B14]'
                }`}
              >
                <MapPin className="w-3 h-3 shrink-0" />
                <span>{space.availableSeats}</span>
              </button>
            );
          })}
        </>
      )}

      <div className="absolute bottom-2.5 left-2.5 right-2.5 z-[400] flex items-center justify-between gap-2 pointer-events-none">
        <span className="px-2.5 py-1 rounded-[8px] studio-card text-[10.5px] font-semibold text-[var(--studio-body)]">
          Red administrada por Sitto · Asunción y Central
        </span>
        <span className="px-2.5 py-1 rounded-[8px] studio-card text-[10.5px] font-mono font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums">
          {spaces.length} ubicaciones
        </span>
      </div>
    </div>
  );
}
