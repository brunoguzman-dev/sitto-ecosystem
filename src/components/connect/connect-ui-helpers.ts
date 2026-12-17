import type {
  ConnectActivityAllyItemDto,
  ConnectActivityClientItemDto,
  ConnectContactChannel,
  ConnectListingKind,
} from '@/modules/connect/connect-domain';

export interface GeoClusterInput<T> {
  item: T;
  x: number;
  y: number;
  lng: number;
  lat: number;
}

export interface GeoCluster<T> {
  id: string;
  items: T[];
  lng: number;
  lat: number;
  minLng: number;
  maxLng: number;
  minLat: number;
  maxLat: number;
}

/**
 * Agrupa elementos geolocalizados de forma determinística según cercanía en píxeles.
 */
export function clusterGeoItemsByPixel<T>(
  entries: GeoClusterInput<T>[],
  radiusPx = 46
): GeoCluster<T>[] {
  if (entries.length === 0) return [];
  const effectiveRadiusSq = Math.max(8, radiusPx) ** 2;
  const groups: Array<{
    items: T[];
    sumX: number;
    sumY: number;
    sumLng: number;
    sumLat: number;
    minLng: number;
    maxLng: number;
    minLat: number;
    maxLat: number;
  }> = [];

  for (const entry of entries) {
    let matchedIndex = -1;
    let bestDistSq = effectiveRadiusSq;

    for (let i = 0; i < groups.length; i += 1) {
      const g = groups[i];
      const cx = g.sumX / g.items.length;
      const cy = g.sumY / g.items.length;
      const dx = entry.x - cx;
      const dy = entry.y - cy;
      const distSq = dx * dx + dy * dy;
      if (distSq <= bestDistSq) {
        bestDistSq = distSq;
        matchedIndex = i;
      }
    }

    if (matchedIndex >= 0) {
      const g = groups[matchedIndex];
      g.items.push(entry.item);
      g.sumX += entry.x;
      g.sumY += entry.y;
      g.sumLng += entry.lng;
      g.sumLat += entry.lat;
      g.minLng = Math.min(g.minLng, entry.lng);
      g.maxLng = Math.max(g.maxLng, entry.lng);
      g.minLat = Math.min(g.minLat, entry.lat);
      g.maxLat = Math.max(g.maxLat, entry.lat);
    } else {
      groups.push({
        items: [entry.item],
        sumX: entry.x,
        sumY: entry.y,
        sumLng: entry.lng,
        sumLat: entry.lat,
        minLng: entry.lng,
        maxLng: entry.lng,
        minLat: entry.lat,
        maxLat: entry.lat,
      });
    }
  }

  return groups.map((g, idx) => ({
    id: `cluster-${idx}-${g.items.length}`,
    items: g.items,
    lng: g.sumLng / g.items.length,
    lat: g.sumLat / g.items.length,
    minLng: g.minLng,
    maxLng: g.maxLng,
    minLat: g.minLat,
    maxLat: g.maxLat,
  }));
}

export type ConnectAmenityIconKey =
  | 'wifi'
  | 'snowflake'
  | 'coffee'
  | 'headphones'
  | 'tv'
  | 'car'
  | 'printer'
  | 'shield'
  | 'zap'
  | 'check';

/**
 * Mapea una amenidad textual de espacio hacia un identificador semántico de icono Lucide.
 */
export function resolveAmenityIconKey(label: string): ConnectAmenityIconKey {
  const normalized = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (/(wi-?fi|fibra|internet|red|mbps|lan|ethernet)/.test(normalized)) {
    return 'wifi';
  }
  if (/(aire|a\/a|climatiz|acondicionado|frio)/.test(normalized)) {
    return 'snowflake';
  }
  if (/(cafe|agua|cocina|bar|kitchenette|bebida|refrigerio|infusion)/.test(normalized)) {
    return 'coffee';
  }
  if (/(cabina|call|acustic|audio|microfono|sonido|silencio|podcast)/.test(normalized)) {
    return 'headphones';
  }
  if (/(tv|pantalla|proyector|pizarra|hdmi|monitor|smart|presentacion)/.test(normalized)) {
    return 'tv';
  }
  if (/(estacionamiento|cochera|parking|vehiculo|valet|bici)/.test(normalized)) {
    return 'car';
  }
  if (/(impresora|escaner|copiadora|impresion)/.test(normalized)) {
    return 'printer';
  }
  if (/(seguridad|recepcion|acceso|24\/7|guardia|cctv|llave|locker)/.test(normalized)) {
    return 'shield';
  }
  if (/(energia|ups|generador|enchufe|toma|corriente|respaldo)/.test(normalized)) {
    return 'zap';
  }
  return 'check';
}

export interface HighlightSegment {
  text: string;
  highlight: boolean;
}

const HIGHLIGHT_PATTERN =
  /(\d+(?:[.,]\d+)?%|Gs\.?\s?[\d.,]+|USD\s?[\d.,]+|\b\d+\s?(?:horas?|h|días?|dias?|minutos?|personas?)\b)/gi;

/**
 * Divide un texto de condición o requisito resaltando cifras, porcentajes, montos y plazos.
 */
export function splitHighlightedSegments(text: string): HighlightSegment[] {
  if (!text) return [];
  const segments: HighlightSegment[] = [];
  const regex = new RegExp(HIGHLIGHT_PATTERN.source, HIGHLIGHT_PATTERN.flags);
  let lastIndex = 0;
  let match: RegExpExecArray | null = null;

  while ((match = regex.exec(text)) !== null) {
    const idx = match.index;
    if (idx > lastIndex) {
      segments.push({ text: text.slice(lastIndex, idx), highlight: false });
    }
    segments.push({ text: match[0], highlight: true });
    lastIndex = idx + match[0].length;
    if (match[0].length === 0) {
      regex.lastIndex += 1;
    }
  }

  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), highlight: false });
  }

  return segments.length > 0 ? segments : [{ text, highlight: false }];
}

/**
 * Construye el enlace universal de Google Maps (navegador en desktop, app nativa en móvil).
 */
export function buildExternalMapsUrl(params: {
  lat: number | null;
  lng: number | null;
  zone?: string;
  city?: string;
  address?: string;
  title: string;
}): string {
  if (
    typeof params.lat === 'number' &&
    typeof params.lng === 'number' &&
    Number.isFinite(params.lat) &&
    Number.isFinite(params.lng)
  ) {
    return `https://www.google.com/maps/search/?api=1&query=${params.lat},${params.lng}`;
  }
  const textQuery = [params.address, params.zone, params.city, 'Paraguay']
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    textQuery || params.title
  )}`;
}

/**
 * Normaliza enlaces wa.me hacia api.whatsapp.com/send para evitar bloqueos o
 * páginas en blanco al abrir WhatsApp Web / Desktop en PC y notebooks,
 * conservando la apertura directa de app en dispositivos móviles.
 */
export function resolveWhatsAppExternalUrl(rawUrl: string): string {
  const clean = String(rawUrl ?? '').trim();
  if (!clean || clean === '#') return clean;
  try {
    const parsed = new URL(clean);
    if (parsed.hostname === 'wa.me' || parsed.hostname === 'www.wa.me') {
      const digits = parsed.pathname.replace(/\D+/g, '');
      if (digits.length >= 6) {
        const text = parsed.searchParams.get('text') ?? '';
        const target = new URL('https://api.whatsapp.com/send/');
        target.searchParams.set('phone', digits);
        if (text) {
          target.searchParams.set('text', text);
        }
        target.searchParams.set('type', 'phone_number');
        target.searchParams.set('app_absent', '0');
        return target.toString();
      }
    }
  } catch {
    // Si no es una URL absoluta válida, devolver sin modificar
  }
  return clean;
}

export type ConnectClientActivityStatusFilter =
  | 'ALL'
  | 'CONFIRMED'
  | 'PENDING'
  | 'CONSULTED_ONLY'
  | 'MOST_USED';

export type ConnectClientActivitySort = 'RECENT' | 'MOST_USED' | 'PENDING_FIRST';

export type ConnectAllyActivityStatusFilter =
  | 'ALL'
  | 'PENDING_ALLY'
  | 'VERIFIED'
  | 'EXPIRED';

export interface ClientListingUsageStats {
  contactsCount: number;
  verifiedCount: number;
}

export function computeClientListingUsageCounts(
  items: ConnectActivityClientItemDto[]
): Map<string, ClientListingUsageStats> {
  const map = new Map<string, ClientListingUsageStats>();
  for (const item of items) {
    const prev = map.get(item.listingId) ?? { contactsCount: 0, verifiedCount: 0 };
    map.set(item.listingId, {
      contactsCount: prev.contactsCount + 1,
      verifiedCount:
        prev.verifiedCount + (item.confirmation?.status === 'VERIFIED' ? 1 : 0),
    });
  }
  return map;
}

export function filterAndSortClientActivities(
  items: ConnectActivityClientItemDto[],
  filters: {
    statusFilter?: ConnectClientActivityStatusFilter;
    kindFilter?: 'ALL' | ConnectListingKind;
    channelFilter?: 'ALL' | ConnectContactChannel;
    search?: string;
    sort?: ConnectClientActivitySort;
  }
): ConnectActivityClientItemDto[] {
  const usageMap = computeClientListingUsageCounts(items);
  const statusFilter = filters.statusFilter ?? 'ALL';
  const kindFilter = filters.kindFilter ?? 'ALL';
  const channelFilter = filters.channelFilter ?? 'ALL';
  const sortMode = filters.sort ?? 'RECENT';
  const needle = (filters.search ?? '').trim().toLowerCase();

  const hasRepeated = items.some((it) => {
    const st = usageMap.get(it.listingId);
    return (st?.contactsCount ?? 0) >= 2;
  });

  const filtered = items.filter((item) => {
    const st = usageMap.get(item.listingId);
    const conf = item.confirmation;

    if (statusFilter === 'CONFIRMED' && conf?.status !== 'VERIFIED') {
      return false;
    }
    if (
      statusFilter === 'PENDING' &&
      conf !== null &&
      conf.status !== 'PENDING_ALLY'
    ) {
      return false;
    }
    if (statusFilter === 'CONSULTED_ONLY' && conf !== null) {
      return false;
    }
    if (statusFilter === 'MOST_USED') {
      if (hasRepeated) {
        if ((st?.contactsCount ?? 0) < 2) return false;
      } else if (conf?.status !== 'VERIFIED') {
        return false;
      }
    }

    if (kindFilter !== 'ALL' && item.listingKind !== kindFilter) {
      return false;
    }
    if (channelFilter !== 'ALL' && item.channel !== channelFilter) {
      return false;
    }
    if (needle) {
      const hay =
        `${item.listingTitle} ${item.allyDisplayName} ${item.natureLabel} ${item.attributionCode} ${item.city}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  const effectiveSort =
    statusFilter === 'MOST_USED' && sortMode === 'RECENT' ? 'MOST_USED' : sortMode;

  return [...filtered].sort((a, b) => {
    if (effectiveSort === 'MOST_USED') {
      const sa = usageMap.get(a.listingId);
      const sb = usageMap.get(b.listingId);
      const scoreA = (sa?.verifiedCount ?? 0) * 10 + (sa?.contactsCount ?? 0);
      const scoreB = (sb?.verifiedCount ?? 0) * 10 + (sb?.contactsCount ?? 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
    } else if (effectiveSort === 'PENDING_FIRST') {
      const rank = (it: ConnectActivityClientItemDto) => {
        if (!it.confirmation) return 0;
        if (it.confirmation.status === 'PENDING_ALLY') return 1;
        if (it.confirmation.status === 'VERIFIED') return 2;
        return 3;
      };
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
    }
    return new Date(b.contactedAt).getTime() - new Date(a.contactedAt).getTime();
  });
}

export function filterAllyActivities(
  items: ConnectActivityAllyItemDto[],
  filters: {
    statusFilter?: ConnectAllyActivityStatusFilter;
    kindFilter?: 'ALL' | ConnectListingKind;
    search?: string;
  }
): ConnectActivityAllyItemDto[] {
  const statusFilter = filters.statusFilter ?? 'ALL';
  const kindFilter = filters.kindFilter ?? 'ALL';
  const needle = (filters.search ?? '').trim().toLowerCase();

  return items.filter((item) => {
    if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
    if (kindFilter !== 'ALL' && item.listingKind !== kindFilter) return false;
    if (needle) {
      const hay =
        `${item.listingTitle} ${item.clientName} ${item.clientHandle} ${item.attributionCode} ${item.allyDisplayName}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}
