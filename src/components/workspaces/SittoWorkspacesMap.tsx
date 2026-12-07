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

type LeafletModule = typeof import('leaflet');

export function SittoWorkspacesMap({
  spaces,
  selectedSpaceId,
  onSelectSpace,
}: SittoWorkspacesMapProps) {
  const [mapMode, setMapMode] = useState<'GEO' | 'ZONAL'>('GEO');
  const [geoReady, setGeoReady] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import('leaflet').Map | null>(null);
  const leafletRef = useRef<LeafletModule | null>(null);
  const tileLayerRef = useRef<import('leaflet').TileLayer | null>(null);
  const markersLayerRef = useRef<import('leaflet').LayerGroup | null>(null);
  const onSelectRef = useRef(onSelectSpace);
  onSelectRef.current = onSelectSpace;

  useEffect(() => {
    if (mapMode !== 'GEO') return;
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;

    const getTileUrl = () => {
      const dark =
        typeof document !== 'undefined' &&
        document.documentElement.classList.contains('sitto-dark');
      return dark
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png';
    };

    import('leaflet')
      .then((mod) => {
        if (cancelled || !containerRef.current) return;
        const L = (mod.default ?? mod) as LeafletModule;
        leafletRef.current = L;

        if (!mapRef.current) {
          const map = L.map(containerRef.current, {
            center: [-25.291, -57.585],
            zoom: 13,
            zoomControl: true,
            attributionControl: false,
          });
          const tiles = L.tileLayer(getTileUrl(), {
            subdomains: 'abcd',
            maxZoom: 19,
          }).addTo(map);
          const group = L.layerGroup().addTo(map);

          mapRef.current = map;
          tileLayerRef.current = tiles;
          markersLayerRef.current = group;
          setGeoReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) setMapMode('ZONAL');
      });

    // Sincronizar tema claro/oscuro en tiles
    const observer =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            const tiles = tileLayerRef.current;
            if (tiles) {
              tiles.setUrl(getTileUrl());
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
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        tileLayerRef.current = null;
        markersLayerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (mapMode === 'ZONAL' && mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
      setGeoReady(false);
    }
  }, [mapMode]);

  // Actualizar marcadores cuando cambian espacios o selección
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const group = markersLayerRef.current;
    if (mapMode !== 'GEO' || !L || !map || !group) return;

    group.clearLayers();
    let selectedSpaceCoords: [number, number] | null = null;

    for (const space of spaces) {
      const lat = space.geoCoords?.lat;
      const lng = space.geoCoords?.lng;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const selected = space.id === selectedSpaceId;
      if (selected) {
        selectedSpaceCoords = [lat, lng];
      }

      const isCafe = space.publicCategory === 'CAFETERIAS';
      const bg = selected ? '#B4D927' : isCafe ? '#243016' : '#1B1E24';
      const fg = selected ? '#090A0C' : '#F4F5F7';
      const border = selected ? '#0E1210' : isCafe ? '#364720' : '#6E8B14';

      const icon = L.divIcon({
        className: 'sitto-leaflet-pin',
        iconSize: [44, 28],
        iconAnchor: [22, 14],
        html: `<div style="display:inline-flex;align-items:center;justify-content:center;gap:3px;padding:3px 8px;border-radius:9999px;background:${bg};color:${fg};border:1.5px solid ${border};font-weight:700;font-size:11px;box-shadow:0 3px 10px rgba(0,0,0,0.35);white-space:nowrap;"><span>●</span><span>${space.availableSeats}</span></div>`,
      });

      const marker = L.marker([lat, lng], { icon, title: space.name }).addTo(
        group
      );
      marker.bindTooltip(`${space.name} · ${space.availableSeats} disp.`, {
        direction: 'top',
        offset: [0, -10],
      });
      marker.on('click', () => {
        onSelectRef.current(space.id);
      });
    }

    if (selectedSpaceCoords) {
      map.flyTo(selectedSpaceCoords, Math.max(map.getZoom(), 14), {
        duration: 0.45,
      });
    }
  }, [mapMode, geoReady, spaces, selectedSpaceId]);

  return (
    <div
      aria-label="Mapa interactivo de espacios Sitto en Asunción y Central"
      className="relative w-full h-[290px] sm:h-[330px] rounded-[16px] studio-card overflow-hidden select-none"
    >
      {/* Toggle Mapa Geográfico vs Esquema Zonal */}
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
          {/* Capa vectorial de cuadrícula vial limpia Asunción / Central */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            <rect
              x="0"
              y="0"
              width="100"
              height="100"
              fill="var(--studio-rail)"
            />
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

      {/* Pie informativo de la red Sitto */}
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
