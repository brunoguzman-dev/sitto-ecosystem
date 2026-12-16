'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Briefcase,
  Building2,
  Globe,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
  Star,
  X,
} from 'lucide-react';
import {
  buildExternalMapsUrl,
  clusterGeoItemsByPixel,
} from '@/components/connect/connect-ui-helpers';
import { type ConnectListingSummaryDto } from '@/modules/connect/connect-domain';

const OPENFREEMAP_LIGHT_STYLE =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL?.trim() ||
  'https://tiles.openfreemap.org/styles/positron';
const OPENFREEMAP_DARK_STYLE =
  process.env.NEXT_PUBLIC_MAP_DARK_STYLE_URL?.trim() ||
  'https://tiles.openfreemap.org/styles/dark';
const DEFAULT_CENTER: [number, number] = [-57.5759, -25.2867]; // Asunción, Paraguay

export interface SittoConnectMapProps {
  listings: ConnectListingSummaryDto[];
  selectedListingId?: string | null;
  hoveredListingId?: string | null;
  onSelectListing?: (listing: ConnectListingSummaryDto | null) => void;
  onHoverListing?: (listingId: string | null) => void;
  heightClassName?: string;
  showFooterBar?: boolean;
  hidePreviewCard?: boolean;
  remoteCountOverride?: number;
  resizeTrigger?: string | number;
  /** 'detail' navega a /connect/[slug] (catálogo); 'maps' abre la ubicación en Google Maps (ficha). */
  cardCtaMode?: 'detail' | 'maps';
}

interface MarkerDomRecord {
  btn: HTMLButtonElement;
  markerEl: HTMLElement;
  itemIds: string[];
  isCluster: boolean;
  isCircular?: boolean;
}

function getAllyInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

function applyMarkerVisualState(
  record: MarkerDomRecord,
  params: {
    selectedId: string | null;
    hoveredId: string | null;
    isDark: boolean;
  }
) {
  const { btn, markerEl, itemIds, isCluster, isCircular } = record;
  const hasSelection = Boolean(params.selectedId);
  const isSelected = Boolean(
    params.selectedId && itemIds.includes(params.selectedId)
  );
  const isHovered = Boolean(
    params.hoveredId && itemIds.includes(params.hoveredId)
  );
  const isHighlighted = isSelected || isHovered;

  const accentRing = params.isDark ? '#B4D927' : '#6E8B14';

  if (isHighlighted) {
    markerEl.style.zIndex = '6';
    btn.style.opacity = '1';
    btn.style.transform = isCircular ? 'scale(1.1)' : 'scale(1.04)';
    btn.style.borderColor = accentRing;
    btn.style.boxShadow = isCircular
      ? `0 0 0 2px ${accentRing}, 0 8px 18px rgba(0, 0, 0, 0.3)`
      : `0 0 0 1.5px ${accentRing}, 0 8px 18px rgba(0, 0, 0, 0.28)`;
    return;
  }

  markerEl.style.zIndex = '1';
  btn.style.transform = 'scale(1)';

  if (isCluster) {
    btn.style.opacity = hasSelection ? '0.68' : '0.98';
    btn.style.borderColor = params.isDark
      ? 'rgba(255, 255, 255, 0.18)'
      : 'rgba(14, 18, 16, 0.16)';
    btn.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.2)';
    return;
  }

  btn.style.opacity = hasSelection ? '0.62' : '0.97';
  btn.style.borderColor = params.isDark
    ? 'rgba(255, 255, 255, 0.16)'
    : 'rgba(14, 18, 16, 0.14)';
  btn.style.boxShadow = '0 3px 10px rgba(0, 0, 0, 0.16)';
}

function createAvatarBox(params: {
  logoUrl: string | null;
  displayName: string;
  sizePx: number;
  isDark: boolean;
  overlap?: boolean;
  containerBg: string;
}): HTMLElement {
  const box = document.createElement('span');
  box.style.width = `${params.sizePx}px`;
  box.style.height = `${params.sizePx}px`;
  box.style.borderRadius = '8px';
  box.style.overflow = 'hidden';
  box.style.display = 'inline-flex';
  box.style.alignItems = 'center';
  box.style.justifyContent = 'center';
  box.style.flexShrink = '0';
  box.style.backgroundColor = params.isDark
    ? 'rgba(39, 43, 49, 0.95)'
    : 'rgba(241, 243, 246, 0.98)';
  box.style.border = params.overlap
    ? `2px solid ${params.containerBg}`
    : params.isDark
      ? '1px solid rgba(255, 255, 255, 0.14)'
      : '1px solid rgba(14, 18, 16, 0.12)';
  if (params.overlap) {
    box.style.marginLeft = '-7px';
  }

  const renderFallback = () => {
    box.replaceChildren();
    const span = document.createElement('span');
    span.textContent = getAllyInitials(params.displayName);
    span.style.fontSize = params.sizePx <= 24 ? '9.5px' : '10.5px';
    span.style.fontWeight = '700';
    span.style.letterSpacing = '-0.02em';
    span.style.lineHeight = '1';
    span.style.color = params.isDark ? '#e4e4e7' : '#18181b';
    box.appendChild(span);
  };

  if (params.logoUrl) {
    const img = document.createElement('img');
    img.src = params.logoUrl;
    img.alt = params.displayName;
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'cover';
    img.style.display = 'block';
    img.addEventListener('error', renderFallback, { once: true });
    box.appendChild(img);
  } else {
    renderFallback();
  }

  return box;
}

function createCircularPinButton(
  item: ConnectListingSummaryDto,
  isDark: boolean
): HTMLButtonElement {
  const categoryText = item.listingKind === 'SPACE' ? 'Espacio' : 'Servicio';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.title = `${item.ally.displayName} · ${categoryText} · ${item.natureLabel}`;
  btn.setAttribute(
    'aria-label',
    `${item.ally.displayName}, ${categoryText}, ${item.natureLabel}`
  );
  btn.style.width = '48px';
  btn.style.height = '48px';
  btn.style.borderRadius = '9999px';
  btn.style.padding = '4px';
  btn.style.display = 'inline-flex';
  btn.style.alignItems = 'center';
  btn.style.justifyContent = 'center';
  btn.style.cursor = 'pointer';
  btn.style.borderWidth = '2px';
  btn.style.borderStyle = 'solid';
  btn.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(14, 18, 16, 0.16)';
  btn.style.backgroundColor = isDark ? '#18181b' : '#ffffff';
  btn.style.transition =
    'transform 150ms ease, opacity 150ms ease, box-shadow 150ms ease, border-color 150ms ease';

  const inner = document.createElement('span');
  inner.style.width = '100%';
  inner.style.height = '100%';
  inner.style.borderRadius = '9999px';
  inner.style.overflow = 'hidden';
  inner.style.display = 'inline-flex';
  inner.style.alignItems = 'center';
  inner.style.justifyContent = 'center';
  inner.style.backgroundColor = isDark
    ? 'rgba(39, 43, 49, 0.95)'
    : 'rgba(241, 243, 246, 0.98)';

  const renderFallback = () => {
    inner.replaceChildren();
    const span = document.createElement('span');
    span.textContent = getAllyInitials(item.ally.displayName);
    span.style.fontSize = '12px';
    span.style.fontWeight = '700';
    span.style.letterSpacing = '-0.02em';
    span.style.lineHeight = '1';
    span.style.color = isDark ? '#e4e4e7' : '#18181b';
    inner.appendChild(span);
  };

  if (item.ally.logoUrl) {
    const img = document.createElement('img');
    img.src = item.ally.logoUrl;
    img.alt = item.ally.displayName;
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'cover';
    img.style.display = 'block';
    img.addEventListener('error', renderFallback, { once: true });
    inner.appendChild(img);
  } else {
    renderFallback();
  }

  btn.appendChild(inner);
  return btn;
}

export function SittoConnectMap({
  listings,
  selectedListingId,
  hoveredListingId = null,
  onSelectListing,
  onHoverListing,
  heightClassName = 'h-[calc(100vh-120px)] min-h-[500px] w-full',
  showFooterBar = true,
  hidePreviewCard = false,
  remoteCountOverride,
  resizeTrigger,
  cardCtaMode = 'detail',
}: SittoConnectMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import('maplibre-gl').Map | null>(null);
  const maplibreRef = useRef<typeof import('maplibre-gl') | null>(null);
  const markersRef = useRef<import('maplibre-gl').Marker[]>([]);
  const markerRecordsRef = useRef<MarkerDomRecord[]>([]);
  const lastDatasetKeyRef = useRef<string>('');
  const appliedDarkRef = useRef<boolean | null>(null);

  const onSelectRef = useRef(onSelectListing);
  onSelectRef.current = onSelectListing;
  const onHoverRef = useRef(onHoverListing);
  onHoverRef.current = onHoverListing;
  const cardCtaModeRef = useRef(cardCtaMode);
  cardCtaModeRef.current = cardCtaMode;

  const [mapReady, setMapReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [viewportNonce, setViewportNonce] = useState(0);
  const [isDark, setIsDark] = useState(false);

  const geoListings = useMemo(
    () =>
      listings.filter(
        (item) =>
          item.lat !== null &&
          item.lng !== null &&
          Number.isFinite(item.lat) &&
          Number.isFinite(item.lng)
      ),
    [listings]
  );

  const remoteCount = useMemo(() => {
    if (typeof remoteCountOverride === 'number') return remoteCountOverride;
    return listings.filter(
      (item) => item.coverageMode === 'REMOTE' || item.lat === null || item.lng === null
    ).length;
  }, [listings, remoteCountOverride]);

  const selectedListing = useMemo(
    () =>
      geoListings.find((item) => item.listingId === selectedListingId) ??
      (cardCtaMode === 'maps' ? geoListings[0] ?? null : null),
    [geoListings, selectedListingId, cardCtaMode]
  );

  const selectedRef = useRef<string | null>(selectedListing?.listingId ?? null);
  selectedRef.current = selectedListing?.listingId ?? null;
  const hoveredRef = useRef<string | null>(hoveredListingId ?? null);
  hoveredRef.current = hoveredListingId ?? null;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncDark = () => {
      setIsDark(document.documentElement.classList.contains('sitto-dark'));
    };
    syncDark();
    const observer = new MutationObserver(syncDark);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let localMap: import('maplibre-gl').Map | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let canvasEl: HTMLCanvasElement | null = null;

    const handleContextLost = (event: Event) => {
      event.preventDefault?.();
      if (!cancelled) {
        setMapFailed(true);
      }
    };

    async function initMap() {
      const container = containerRef.current;
      if (!container) return;

      if (!detectWebGLSupport()) {
        if (!cancelled) {
          setMapFailed(true);
          setMapReady(false);
        }
        return;
      }

      setMapFailed(false);
      lastDatasetKeyRef.current = '';

      try {
        const maplibregl = await import('maplibre-gl');
        if (cancelled || !containerRef.current) return;

        if (typeof maplibregl.setWorkerUrl === 'function') {
          maplibregl.setWorkerUrl('/vendor/maplibre-gl-worker.mjs');
        }

        const initialDark = document.documentElement.classList.contains('sitto-dark');
        appliedDarkRef.current = initialDark;

        maplibreRef.current = maplibregl;
        localMap = new maplibregl.Map({
          container: containerRef.current,
          style: initialDark ? OPENFREEMAP_DARK_STYLE : OPENFREEMAP_LIGHT_STYLE,
          center: DEFAULT_CENTER,
          zoom: 12,
          attributionControl: { compact: true },
        });

        localMap.addControl(
          new maplibregl.NavigationControl({ showCompass: false }),
          'top-right'
        );

        canvasEl = localMap.getCanvas();
        canvasEl?.addEventListener('webglcontextlost', handleContextLost, false);

        localMap.on('load', () => {
          if (!cancelled) {
            setMapFailed(false);
            setMapReady(true);
            localMap?.resize();
            setViewportNonce((n) => n + 1);
          }
        });

        localMap.on('zoomend', () => {
          if (!cancelled) {
            setViewportNonce((n) => n + 1);
          }
        });

        localMap.on('click', () => {
          if (!cancelled && cardCtaModeRef.current === 'detail') {
            onSelectRef.current?.(null);
          }
        });

        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => {
            localMap?.resize();
          });
          resizeObserver.observe(containerRef.current);
        }

        mapRef.current = localMap;
        setMapReady(true);
      } catch {
        if (!cancelled) {
          setMapFailed(true);
        }
      }
    }

    initMap();

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      if (canvasEl) {
        canvasEl.removeEventListener('webglcontextlost', handleContextLost, false);
      }
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      markerRecordsRef.current = [];
      if (localMap) {
        localMap.remove();
      }
      mapRef.current = null;
      setMapReady(false);
    };
  }, [retryNonce]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || appliedDarkRef.current === isDark) return;
    appliedDarkRef.current = isDark;
    map.setStyle(isDark ? OPENFREEMAP_DARK_STYLE : OPENFREEMAP_LIGHT_STYLE);
  }, [isDark, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const raf = window.requestAnimationFrame(() => {
      map.resize();
      setViewportNonce((n) => n + 1);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [resizeTrigger]);

  const recenterMap = () => {
    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    if (!map || !maplibregl) return;

    if (geoListings.length === 0) {
      map.easeTo({ center: DEFAULT_CENTER, zoom: 12, duration: 450 });
      return;
    }

    if (geoListings.length === 1) {
      const only = geoListings[0];
      map.easeTo({
        center: [only.lng as number, only.lat as number],
        zoom: 15,
        duration: 450,
      });
      return;
    }

    const bounds = new maplibregl.LngLatBounds();
    geoListings.forEach((item) => {
      bounds.extend([item.lng as number, item.lat as number]);
    });
    map.fitBounds(bounds, { padding: 56, maxZoom: 15, duration: 450 });
  };

  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    if (!map || !maplibregl || !mapReady || mapFailed) return;

    const datasetKey = geoListings.map((l) => l.listingId).join('|');
    if (datasetKey !== lastDatasetKeyRef.current) {
      lastDatasetKeyRef.current = datasetKey;
      recenterMap();
    }

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    markerRecordsRef.current = [];

    const currentZoom = map.getZoom();
    const shouldCluster = geoListings.length > 1 && currentZoom < 14.4;

    const clusters = shouldCluster
      ? clusterGeoItemsByPixel(
          geoListings.map((item) => {
            const pt = map.project([item.lng as number, item.lat as number]);
            return {
              item,
              x: pt.x,
              y: pt.y,
              lng: item.lng as number,
              lat: item.lat as number,
            };
          }),
          76
        )
      : geoListings.map((item, idx) => ({
          id: `pin-${item.listingId}-${idx}`,
          items: [item],
          lng: item.lng as number,
          lat: item.lat as number,
          minLng: item.lng as number,
          maxLng: item.lng as number,
          minLat: item.lat as number,
          maxLat: item.lat as number,
        }));

    clusters.forEach((cluster) => {
      const cardBg = isDark
        ? 'rgba(18, 20, 24, 0.96)'
        : 'rgba(255, 255, 255, 0.97)';
      const borderDefault = isDark
        ? 'rgba(255, 255, 255, 0.16)'
        : 'rgba(14, 18, 16, 0.14)';

      if (cluster.items.length > 1) {
        const count = cluster.items.length;
        const previewItems = cluster.items.slice(0, 3);
        const overflowCount = Math.max(0, count - 3);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.title = `${count} aliados en esta zona`;
        btn.setAttribute(
          'aria-label',
          overflowCount > 0
            ? `Grupo de ${count} aliados (+${overflowCount} adicionales en esta zona)`
            : `${count} aliados agrupados en esta zona`
        );
        btn.style.display = 'inline-flex';
        btn.style.alignItems = 'center';
        btn.style.gap = '4px';
        btn.style.padding = '5px 7px';
        btn.style.borderRadius = '12px';
        btn.style.cursor = 'pointer';
        btn.style.borderWidth = '1px';
        btn.style.borderStyle = 'solid';
        btn.style.borderColor = borderDefault;
        btn.style.backgroundColor = cardBg;
        btn.style.transition =
          'transform 150ms ease, opacity 150ms ease, box-shadow 150ms ease, border-color 150ms ease';

        const stack = document.createElement('span');
        stack.style.display = 'inline-flex';
        stack.style.alignItems = 'center';

        previewItems.forEach((cItem, idx) => {
          stack.appendChild(
            createAvatarBox({
              logoUrl: cItem.ally.logoUrl,
              displayName: cItem.ally.displayName,
              sizePx: 26,
              isDark,
              overlap: idx > 0,
              containerBg: cardBg,
            })
          );
        });
        btn.appendChild(stack);

        if (overflowCount > 0) {
          const plusBadge = document.createElement('span');
          plusBadge.textContent = `+${overflowCount}`;
          plusBadge.style.display = 'inline-flex';
          plusBadge.style.alignItems = 'center';
          plusBadge.style.justifyContent = 'center';
          plusBadge.style.height = '24px';
          plusBadge.style.minWidth = '24px';
          plusBadge.style.padding = '0 5px';
          plusBadge.style.borderRadius = '8px';
          plusBadge.style.fontSize = '11px';
          plusBadge.style.fontWeight = '700';
          plusBadge.style.fontVariantNumeric = 'tabular-nums';
          plusBadge.style.backgroundColor = '#6E8B14';
          plusBadge.style.color = '#FFFFFF';
          btn.appendChild(plusBadge);
        }

        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const latSpan = Math.abs(cluster.maxLat - cluster.minLat);
          const lngSpan = Math.abs(cluster.maxLng - cluster.minLng);
          if (latSpan < 0.0002 && lngSpan < 0.0002) {
            map.easeTo({
              center: [cluster.lng, cluster.lat],
              zoom: Math.max(map.getZoom() + 2.5, 16.5),
              duration: 400,
            });
            return;
          }
          const bounds = new maplibregl.LngLatBounds(
            [cluster.minLng, cluster.minLat],
            [cluster.maxLng, cluster.maxLat]
          );
          map.fitBounds(bounds, { padding: 72, maxZoom: 16.5, duration: 420 });
        });

        const wrapper = document.createElement('div');
        wrapper.style.display = 'flex';
        wrapper.style.alignItems = 'center';
        wrapper.style.justifyContent = 'center';
        wrapper.appendChild(btn);

        const marker = new maplibregl.Marker({ element: wrapper, anchor: 'center' })
          .setLngLat([cluster.lng, cluster.lat])
          .addTo(map);
        markersRef.current.push(marker);

        const record: MarkerDomRecord = {
          btn,
          markerEl: marker.getElement(),
          itemIds: cluster.items.map((i) => i.listingId),
          isCluster: true,
        };
        applyMarkerVisualState(record, {
          selectedId: selectedRef.current,
          hoveredId: hoveredRef.current,
          isDark,
        });
        markerRecordsRef.current.push(record);
        return;
      }

      const item = cluster.items[0];
      const categoryText = item.listingKind === 'SPACE' ? 'Espacio' : 'Servicio';
      const useCircularPin =
        cardCtaMode === 'maps' || item.listingId === selectedListing?.listingId;

      let btn: HTMLButtonElement;
      if (useCircularPin) {
        btn = createCircularPinButton(item, isDark);
      } else {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.title = `${item.ally.displayName} · ${categoryText} · ${item.natureLabel}`;
        btn.setAttribute(
          'aria-label',
          `${item.ally.displayName}, ${categoryText}, ${item.natureLabel}`
        );
        btn.style.width = '136px';
        btn.style.padding = '7px 8px';
        btn.style.borderRadius = '12px';
        btn.style.display = 'flex';
        btn.style.flexDirection = 'column';
        btn.style.gap = '4px';
        btn.style.textAlign = 'left';
        btn.style.cursor = 'pointer';
        btn.style.borderWidth = '1px';
        btn.style.borderStyle = 'solid';
        btn.style.borderColor = borderDefault;
        btn.style.backgroundColor = cardBg;
        btn.style.color = isDark ? '#F3F4F6' : '#111316';
        btn.style.transition =
          'transform 150ms ease, opacity 150ms ease, box-shadow 150ms ease, border-color 150ms ease';

        const topRow = document.createElement('div');
        topRow.style.display = 'flex';
        topRow.style.alignItems = 'center';
        topRow.style.justifyContent = 'space-between';
        topRow.style.gap = '6px';
        topRow.style.width = '100%';

        topRow.appendChild(
          createAvatarBox({
            logoUrl: item.ally.logoUrl,
            displayName: item.ally.displayName,
            sizePx: 26,
            isDark,
            containerBg: cardBg,
          })
        );

        const catBadge = document.createElement('span');
        catBadge.textContent = categoryText;
        catBadge.style.fontSize = '9.5px';
        catBadge.style.fontWeight = '600';
        catBadge.style.padding = '2px 6px';
        catBadge.style.borderRadius = '6px';
        catBadge.style.lineHeight = '1.1';
        catBadge.style.border = isDark
          ? '1px solid rgba(180, 217, 39, 0.28)'
          : '1px solid rgba(110, 139, 20, 0.26)';
        catBadge.style.backgroundColor = isDark
          ? 'rgba(180, 217, 39, 0.12)'
          : 'rgba(110, 139, 20, 0.1)';
        catBadge.style.color = isDark ? '#B4D927' : '#495F08';
        topRow.appendChild(catBadge);

        const rubroEl = document.createElement('span');
        rubroEl.textContent = item.natureLabel;
        rubroEl.style.fontSize = '10px';
        rubroEl.style.lineHeight = '1.15';
        rubroEl.style.color = isDark ? '#9CA3AF' : '#52525B';
        rubroEl.style.whiteSpace = 'nowrap';
        rubroEl.style.overflow = 'hidden';
        rubroEl.style.textOverflow = 'ellipsis';
        rubroEl.style.width = '100%';

        const nameEl = document.createElement('span');
        nameEl.textContent = item.ally.displayName;
        nameEl.style.fontSize = '11.5px';
        nameEl.style.fontWeight = '600';
        nameEl.style.lineHeight = '1.2';
        nameEl.style.color = isDark ? '#F4F4F5' : '#0E1210';
        nameEl.style.whiteSpace = 'nowrap';
        nameEl.style.overflow = 'hidden';
        nameEl.style.textOverflow = 'ellipsis';
        nameEl.style.width = '100%';

        btn.appendChild(topRow);
        btn.appendChild(rubroEl);
        btn.appendChild(nameEl);
      }

      btn.addEventListener('mouseenter', () => {
        onHoverRef.current?.(item.listingId);
      });
      btn.addEventListener('mouseleave', () => {
        onHoverRef.current?.(null);
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectRef.current?.(item);
        map.easeTo({
          center: [item.lng as number, item.lat as number],
          zoom: Math.max(map.getZoom(), 14.5),
          duration: 380,
        });
      });

      const wrapper = document.createElement('div');
      wrapper.style.display = 'flex';
      wrapper.style.alignItems = 'center';
      wrapper.style.justifyContent = 'center';
      wrapper.appendChild(btn);

      const marker = new maplibregl.Marker({ element: wrapper, anchor: 'center' })
        .setLngLat([item.lng as number, item.lat as number])
        .addTo(map);
      markersRef.current.push(marker);

      const record: MarkerDomRecord = {
        btn,
        markerEl: marker.getElement(),
        itemIds: [item.listingId],
        isCluster: false,
        isCircular: useCircularPin,
      };
      applyMarkerVisualState(record, {
        selectedId: selectedRef.current,
        hoveredId: hoveredRef.current,
        isDark,
      });
      markerRecordsRef.current.push(record);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geoListings, mapReady, mapFailed, isDark, viewportNonce, cardCtaMode, selectedListing?.listingId]);

  useEffect(() => {
    const selectedId = selectedListing?.listingId ?? null;
    const hoveredId = hoveredListingId ?? null;
    markerRecordsRef.current.forEach((record) => {
      applyMarkerVisualState(record, { selectedId, hoveredId, isDark });
    });
  }, [selectedListing?.listingId, hoveredListingId, isDark]);

  return (
    <div
      className={`sitto-connect-map relative isolate z-0 [contain:layout_paint] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] overflow-hidden flex flex-col ${heightClassName}`}
    >
      <div className="relative w-full flex-1 min-h-0 overflow-hidden isolate bg-[var(--studio-elevated)]">
        <div
          ref={containerRef}
          className="absolute inset-0 w-full h-full"
          aria-label="Mapa interactivo de Sitto Connect con OpenFreeMap"
        />

        {mapFailed && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center bg-[var(--studio-elevated)]">
            <MapPin className="h-6 w-6 text-[var(--studio-muted)] mb-2" />
            <p className="text-sm font-semibold text-[var(--studio-ink)]">
              No se pudo inicializar la vista WebGL del mapa
            </p>
            <p className="text-xs text-[var(--studio-body)] mt-1.5 max-w-sm">
              Habilitá la aceleración por hardware o permití WebGL/Canvas en los ajustes de tu navegador (ej. Brave Shields). El catálogo lateral sigue funcionando normalmente.
            </p>
            <button
              type="button"
              onClick={() => setRetryNonce((n) => n + 1)}
              className="mt-3.5 inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-[var(--studio-ink)] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#6E8B14]" />
              <span>Reintentar mapa</span>
            </button>
          </div>
        )}

        {!mapFailed && (
          <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
            <button
              type="button"
              onClick={recenterMap}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--studio-ink)] hover:border-[#6E8B14] transition-colors shadow-md"
              aria-label="Centrar pines en el mapa"
            >
              <LocateFixed className="h-3.5 w-3.5 text-[#495F08] dark:text-[#B4D927]" />
              <span>Centrar</span>
            </button>
          </div>
        )}

        {!hidePreviewCard && selectedListing && (
          <div className="absolute bottom-10 left-3 right-3 sm:right-auto sm:w-[360px] z-20 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3 shadow-lg">
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-full overflow-hidden border border-[var(--studio-border)] bg-zinc-900/95 p-1 text-zinc-200 flex items-center justify-center shrink-0 text-xs font-semibold">
                  {selectedListing.ally.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={selectedListing.ally.logoUrl}
                      alt={selectedListing.ally.displayName}
                      className="h-full w-full object-contain rounded-full"
                    />
                  ) : (
                    getAllyInitials(selectedListing.ally.displayName)
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--studio-muted)]">
                    {selectedListing.listingKind === 'SPACE' ? (
                      <Building2 className="h-3 w-3 text-[#6E8B14] shrink-0" />
                    ) : (
                      <Briefcase className="h-3 w-3 text-[#6E8B14] shrink-0" />
                    )}
                    <span className="truncate font-medium text-[var(--studio-body)]">
                      {selectedListing.ally.displayName}
                    </span>
                    <span>·</span>
                    <span className="truncate">
                      {selectedListing.zone || selectedListing.city}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[var(--studio-ink)] truncate mt-0.5">
                    {selectedListing.title}
                  </p>
                  <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[var(--studio-muted)]">
                    <span className="truncate">{selectedListing.natureLabel}</span>
                    {selectedListing.verifiedReviewsCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-[var(--studio-body)] tabular-nums shrink-0">
                        <Star className="h-3 w-3 fill-[#6E8B14] text-[#6E8B14]" />
                        {selectedListing.avgRating.toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {cardCtaMode === 'maps' ? (
                  <a
                    href={buildExternalMapsUrl({
                      lat: selectedListing.lat,
                      lng: selectedListing.lng,
                      zone: selectedListing.zone,
                      city: selectedListing.city,
                      address: selectedListing.address,
                      title: selectedListing.title,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Ir a Maps: ${selectedListing.title}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] px-2.5 py-1.5 min-h-[36px] text-xs font-semibold text-white transition-colors"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    <span>Ir a Maps</span>
                  </a>
                ) : (
                  <Link
                    href={`/connect/${encodeURIComponent(selectedListing.slug)}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] px-2.5 py-1.5 min-h-[36px] text-xs font-semibold text-white transition-colors"
                  >
                    <span>Ver ficha</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                )}
                {cardCtaMode === 'detail' && onSelectListing && (
                  <button
                    type="button"
                    onClick={() => onSelectListing(null)}
                    aria-label="Cerrar tarjeta del mapa"
                    className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-[var(--studio-border)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:border-[var(--studio-border-strong)] transition-colors"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {showFooterBar && (
        <div className="px-3.5 py-2.5 border-t border-[var(--studio-border)] bg-[var(--studio-surface)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--studio-body)] shrink-0">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <MapPin className="h-3.5 w-3.5 text-[#6E8B14]" />
              <strong>{geoListings.length}</strong> con ubicación en mapa
            </span>
            {remoteCount > 0 && (
              <span className="inline-flex items-center gap-1.5 tabular-nums text-[var(--studio-muted)]">
                <Globe className="h-3.5 w-3.5" />
                <strong>{remoteCount}</strong> remoto / cobertura nacional
              </span>
            )}
          </div>
          <span className="text-[11px] text-[var(--studio-muted)]">
            OpenFreeMap · OpenStreetMap
          </span>
        </div>
      )}
    </div>
  );
}
