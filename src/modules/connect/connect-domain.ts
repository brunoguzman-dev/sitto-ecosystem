// ============================================================================
// SITTO CONNECT — DOMINIO PURO (PRO_02_SITTOCONNECT_20261025_REV2.0)
// Catálogos de Servicios Profesionales (SC-01) y Espacios Privados (SC-02),
// formateo de tarifas PYG/USD y construcción de enlaces optimizados wa.me / mailto:.
// ============================================================================

export type ConnectListingKind = 'SERVICE' | 'SPACE';

export type ConnectServiceNature =
  | 'CONSULTORIA'
  | 'ASESORIA_LEGAL'
  | 'FINANZAS'
  | 'INGENIERIA'
  | 'MARKETING'
  | 'LOGISTICA'
  | 'TECNOLOGIA'
  | 'OTRO_SERVICIO';

export type ConnectSpaceNature =
  | 'COWORKING'
  | 'OFICINA_PRIVADA'
  | 'CAFETERIA'
  | 'HOT_DESK'
  | 'DEDICATED_DESK'
  | 'SALA_REUNIONES'
  | 'AUDITORIO'
  | 'ESPACIO_SOCIAL';

export type ConnectListingNature = ConnectServiceNature | ConnectSpaceNature;
export type ConnectCoverageMode = 'IN_PERSON' | 'HYBRID' | 'REMOTE';
export type ConnectPriceUnit = 'HORA' | 'DIA' | 'MES' | 'PROYECTO' | 'CONSULTAR';
export type ConnectCurrency = 'PYG' | 'USD';
export type ConnectListingStatus =
  | 'DRAFT'
  | 'PUBLISHED'
  | 'LOW_VISIBILITY'
  | 'PAUSED'
  | 'ARCHIVED';
export type ConnectContactChannel = 'WHATSAPP' | 'EMAIL';
export type ConnectCatalogSort = 'POPULAR' | 'PRICE_ASC' | 'PRICE_DESC' | 'RECENT';

export const CONNECT_SERVICE_NATURES: Array<{
  id: ConnectServiceNature;
  label: string;
}> = [
  { id: 'CONSULTORIA', label: 'Consultoría' },
  { id: 'ASESORIA_LEGAL', label: 'Asesoría Legal' },
  { id: 'FINANZAS', label: 'Finanzas y Contabilidad' },
  { id: 'INGENIERIA', label: 'Ingeniería y Técnica' },
  { id: 'MARKETING', label: 'Marketing y Comercial' },
  { id: 'LOGISTICA', label: 'Logística y Operaciones' },
  { id: 'TECNOLOGIA', label: 'Tecnología y Software' },
  { id: 'OTRO_SERVICIO', label: 'Otros Servicios' },
];

export const CONNECT_SPACE_NATURES: Array<{
  id: ConnectSpaceNature;
  label: string;
}> = [
  { id: 'COWORKING', label: 'Coworking' },
  { id: 'OFICINA_PRIVADA', label: 'Oficina Privada' },
  { id: 'CAFETERIA', label: 'Cafetería para Trabajo' },
  { id: 'HOT_DESK', label: 'Hot Desk' },
  { id: 'DEDICATED_DESK', label: 'Dedicated Desk' },
  { id: 'SALA_REUNIONES', label: 'Sala de Reuniones' },
  { id: 'AUDITORIO', label: 'Auditorio' },
  { id: 'ESPACIO_SOCIAL', label: 'Espacio Social / Eventos' },
];

export const CONNECT_COVERAGE_LABELS: Record<ConnectCoverageMode, string> = {
  IN_PERSON: 'Presencial',
  HYBRID: 'Híbrido',
  REMOTE: 'Remoto / Nacional',
};

export const CONNECT_PRICE_UNIT_LABELS: Record<ConnectPriceUnit, string> = {
  HORA: '/ hora',
  DIA: '/ día',
  MES: '/ mes',
  PROYECTO: '/ proyecto',
  CONSULTAR: 'A consultar',
};

export const SITTO_CONNECT_ONBOARDING_EMAIL = 'sittoadministracion@gmail.com';

export const RESERVED_CONNECT_SLUGS = new Set([
  'admin',
  'actividad',
  'activity',
  'nuevo',
  'api',
]);

export function slugifyConnectValue(raw: string): string {
  const normalized = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96)
    .replace(/-+$/g, '');
  return normalized || 'oferta-sitto';
}

export function isValidNatureForKind(
  kind: ConnectListingKind,
  nature: string
): boolean {
  const upper = String(nature ?? '').trim().toUpperCase();
  if (kind === 'SERVICE') {
    return CONNECT_SERVICE_NATURES.some((n) => n.id === upper);
  }
  return CONNECT_SPACE_NATURES.some((n) => n.id === upper);
}

export function getNatureLabel(nature: string): string {
  const upper = nature.toUpperCase();
  const found =
    CONNECT_SERVICE_NATURES.find((n) => n.id === upper) ??
    CONNECT_SPACE_NATURES.find((n) => n.id === upper);
  return found?.label ?? nature;
}

export function formatConnectPrice(
  priceAmount: number,
  currency: ConnectCurrency,
  priceUnit: ConnectPriceUnit
): string {
  if (priceUnit === 'CONSULTAR' || priceAmount <= 0) {
    return 'A consultar';
  }
  const unitLabel = CONNECT_PRICE_UNIT_LABELS[priceUnit] ?? '';
  if (currency === 'USD') {
    const formatted = new Intl.NumberFormat('en-US', {
      maximumFractionDigits: 0,
    }).format(priceAmount);
    return `USD ${formatted} ${unitLabel}`.trim();
  }
  const formatted = new Intl.NumberFormat('es-PY', {
    maximumFractionDigits: 0,
  }).format(priceAmount);
  return `Gs. ${formatted} ${unitLabel}`.trim();
}

export function normalizeParaguayWhatsAppDigits(rawPhone: string): string {
  const digits = String(rawPhone ?? '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('595')) return digits;
  if (digits.startsWith('0') && digits.length >= 9) {
    return `595${digits.slice(1)}`;
  }
  if (digits.length === 9 && digits.startsWith('9')) {
    return `595${digits}`;
  }
  return digits;
}

export function buildOptimizedWhatsAppUrl(params: {
  whatsappE164: string;
  listingTitle: string;
  allyName: string;
  clientName: string;
  clientHandle: string;
  attributionCode: string;
}): string | null {
  const digits = normalizeParaguayWhatsAppDigits(params.whatsappE164);
  if (digits.length < 8) return null;

  const cleanHandle = params.clientHandle.replace(/^@+/, '');
  const message = [
    `Hola ${params.allyName}, te contacto desde *Sitto Connect*.`,
    `Me interesa la oferta: *${params.listingTitle}*.`,
    `Soy ${params.clientName} (@${cleanHandle}).`,
    `Referencia de seguimiento: ${params.attributionCode}`,
  ].join('\n');

  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function buildOptimizedMailtoUrl(params: {
  contactEmail: string;
  listingTitle: string;
  allyName: string;
  clientName: string;
  clientHandle: string;
  attributionCode: string;
}): string | null {
  const email = String(params.contactEmail ?? '').trim();
  if (!email.includes('@')) return null;

  const cleanHandle = params.clientHandle.replace(/^@+/, '');
  const subject = `[Sitto Connect · ${params.attributionCode}] Consulta: ${params.listingTitle}`;
  const body = [
    `Hola ${params.allyName},`,
    '',
    `Te escribo desde Sitto Connect porque estoy interesado en "${params.listingTitle}".`,
    '',
    `Datos de contacto en Sitto ID:`,
    `- Nombre: ${params.clientName}`,
    `- Usuario: @${cleanHandle}`,
    `- Referencia de atribución: ${params.attributionCode}`,
    '',
    'Quedo atento a tu respuesta para coordinar disponibilidad y detalles.',
  ].join('\n');

  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(body)}`;
}

export function buildAllyOnboardingWhatsAppUrl(params: {
  sittoWhatsapp?: string;
  businessName: string;
  kind: ConnectListingKind;
  category: string;
  city: string;
  sittoHandle: string;
  contactPhone?: string;
  contactEmail?: string;
  notes?: string;
  /** Líneas estructuradas adicionales del wizard de postulación (opcional). */
  detailLines?: string[];
}): string {
  const digits =
    normalizeParaguayWhatsAppDigits(params.sittoWhatsapp || '595981555100') ||
    '595981555100';
  const cleanHandle = params.sittoHandle.trim().replace(/^@+/, '');
  const kindLabel =
    params.kind === 'SPACE' ? 'Espacio Privado' : 'Servicio Profesional';
  const lines = [
    'Hola equipo *Sitto*, quiero postularme como aliado verificado en *Sitto Connect*.',
    `• Organización / Marca: ${params.businessName.trim()}`,
    `• Modalidad: ${kindLabel} (${params.category.trim() || 'Por definir'})`,
    `• Ciudad / Cobertura: ${params.city.trim() || 'Asunción / Central'}`,
    `• Cuenta Centro Sitto ID (obligatoria): @${cleanHandle}`,
    params.contactPhone?.trim()
      ? `• Teléfono / WhatsApp comercial: ${params.contactPhone.trim()}`
      : null,
    params.contactEmail?.trim()
      ? `• Correo comercial: ${params.contactEmail.trim()}`
      : null,
    params.notes?.trim()
      ? `• Descripción y tarifas: ${params.notes.trim()}`
      : null,
    ...(params.detailLines ?? []).map((l) => `• ${l}`),
  ].filter(Boolean);

  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildAllyOnboardingMailtoUrl(params: {
  businessName: string;
  kind: ConnectListingKind;
  category: string;
  city: string;
  sittoHandle: string;
  contactEmail?: string;
  notes?: string;
  detailLines?: string[];
}): string {
  const cleanHandle = params.sittoHandle.trim().replace(/^@+/, '');
  const kindLabel =
    params.kind === 'SPACE' ? 'Espacio Privado' : 'Servicio Profesional';
  const subject = `[Sitto Connect · Postulación Aliado] ${params.businessName.trim()} (@${cleanHandle})`;
  const body = [
    'Hola Administración de Sitto,',
    '',
    'Solicitamos el alta y auditoría de nuestra oferta en Sitto Connect:',
    `- Nombre comercial / Organización: ${params.businessName.trim()}`,
    `- Tipo de oferta: ${kindLabel}`,
    `- Rubro / Categoría: ${params.category.trim() || 'Por definir'}`,
    `- Ciudad / Zona: ${params.city.trim() || 'Paraguay'}`,
    `- Cuenta activa en Centro Sitto ID: @${cleanHandle}`,
    params.contactEmail?.trim()
      ? `- Correo comercial de contacto: ${params.contactEmail.trim()}`
      : null,
    params.notes?.trim() ? `- Detalles adicionales: ${params.notes.trim()}` : null,
    ...(params.detailLines ?? []).map((l) => `- ${l}`),
    '',
    'Entendemos que la carga y modificación del catálogo es administrada exclusivamente por Sitto tras verificación.',
  ]
    .filter((v): v is string => v !== null)
    .join('\n');

  return `mailto:${SITTO_CONNECT_ONBOARDING_EMAIL}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(body)}`;
}

export const CONNECT_REPORT_REASONS: Array<{ code: string; label: string }> = [
  { code: 'INFO_INCORRECTA', label: 'Información incorrecta o engañosa' },
  { code: 'PRECIO_DESACTUALIZADO', label: 'Precio o disponibilidad desactualizados' },
  { code: 'NO_RESPONDE', label: 'El aliado no responde' },
  { code: 'CONTENIDO_INAPROPIADO', label: 'Contenido inapropiado' },
  { code: 'OTRO', label: 'Otro motivo' },
];

export const CONNECT_REPORT_DETAILS_MAX = 600;

export function isValidConnectReportReason(code: string): boolean {
  const upper = String(code ?? '').trim().toUpperCase();
  return CONNECT_REPORT_REASONS.some((r) => r.code === upper);
}

export function buildConnectListingShareUrl(origin: string, slug: string): string {
  const base = String(origin ?? '').replace(/\/+$/, '');
  return `${base}/connect/${encodeURIComponent(slug)}`;
}

export interface ConnectAllyApplicationFields {
  kind: ConnectListingKind;
  legalName?: string;
  ruc?: string;
  zone?: string;
  offerTitle?: string;
  natureLabel?: string;
  coverageMode?: ConnectCoverageMode;
  address?: string;
  currency?: ConnectCurrency;
  priceAmount?: string;
  priceUnit?: string;
  ivaIncluded?: boolean;
  coverage?: string;
  responseTime?: string;
  estimatedDuration?: string;
  deliverables?: string;
  exclusions?: string;
  spaceMode?: string;
  capacityMax?: string;
  wifiMbps?: string;
  schedule?: string;
  minimumConsumption?: string;
  amenities?: string[];
  rules?: string;
}

/** Serializa los campos del wizard de postulación en líneas legibles para admin. */
export function buildAllyApplicationDetailLines(
  f: ConnectAllyApplicationFields
): string[] {
  const out: string[] = [];
  const add = (label: string, value?: string | null) => {
    const v = String(value ?? '').trim();
    if (v) out.push(`${label}: ${v}`);
  };
  add('Razón social', f.legalName);
  add('RUC', f.ruc);
  add('Barrio / Zona', f.zone);
  add('Título de la oferta', f.offerTitle);
  add('Rubro', f.natureLabel);
  if (f.coverageMode) add('Modalidad', CONNECT_COVERAGE_LABELS[f.coverageMode]);
  add('Dirección', f.address);
  const amount = String(f.priceAmount ?? '').trim();
  if (amount) {
    const unit = f.priceUnit ? ` ${f.priceUnit}` : '';
    out.push(
      `Tarifa: ${f.currency === 'USD' ? 'USD' : 'Gs.'} ${amount}${unit} (${
        f.ivaIncluded ? 'IVA incluido' : '+ IVA'
      })`
    );
  } else {
    out.push('Tarifa: A consultar');
  }
  if (f.kind === 'SERVICE') {
    add('Cobertura', f.coverage);
    add('Tiempo de respuesta', f.responseTime);
    add('Duración estimada', f.estimatedDuration);
    add('Entregables', f.deliverables);
    add('No incluye', f.exclusions);
  } else {
    add('Tipo de espacio', f.spaceMode);
    add('Capacidad máxima', f.capacityMax);
    add('Wi-Fi (Mbps)', f.wifiMbps);
    add('Horario', f.schedule);
    add('Consumo mínimo (Gs.)', f.minimumConsumption);
    if (f.amenities && f.amenities.length > 0) {
      add('Equipamiento', f.amenities.join(', '));
    }
    add('Reglas', f.rules);
  }
  return out;
}

export interface ConnectAllyPublicDto {
  allyId: string;
  slug: string;
  displayName: string;
  legalName: string;
  logoUrl: string | null;
  bio: string;
  city: string;
  zone: string;
  websiteUrl: string | null;
  verifiedBadge: boolean;
}

export interface ConnectMediaDto {
  mediaId: string;
  publicUrl: string;
  altText: string;
  sortOrder: number;
  isCover: boolean;
}

export interface ConnectReviewPublicDto {
  reviewId: string;
  rating: number;
  comment: string;
  authorName: string;
  authorHandle: string;
  createdAt: string;
}

export interface ConnectListingSummaryDto {
  listingId: string;
  slug: string;
  listingKind: ConnectListingKind;
  nature: string;
  natureLabel: string;
  category: string;
  title: string;
  summary: string;
  coverageMode: ConnectCoverageMode;
  city: string;
  zone: string;
  address: string;
  lat: number | null;
  lng: number | null;
  currency: ConnectCurrency;
  priceAmount: number;
  priceUnit: ConnectPriceUnit;
  capacity: number | null;
  status: ConnectListingStatus;
  isPopular: boolean;
  scoreCurrent: number;
  avgRating: number;
  verifiedReviewsCount: number;
  coverImageUrl: string | null;
  ally: Pick<
    ConnectAllyPublicDto,
    'allyId' | 'slug' | 'displayName' | 'logoUrl' | 'verifiedBadge'
  >;
}

export interface ServiceSpecs {
  modality: 'presential' | 'hybrid' | 'remote';
  coverage: string;
  response_time: string;
  estimated_duration: string;
  deliverables: string[];
  exclusions?: string[];
  client_requirements?: string[];
  iva_included: boolean;
}

export interface SpaceSpecs {
  space_mode: string;
  capacity_max: number;
  wifi_mbps?: number;
  schedule: string;
  amenities: string[];
  rules?: string[];
  minimum_consumption?: number | null;
  iva_included: boolean;
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => String(item ?? '').trim())
    .filter(Boolean)
    .map((item) => item.slice(0, 160))
    .slice(0, 20);
}

function mapCoverageToModality(
  coverageMode: ConnectCoverageMode
): 'presential' | 'hybrid' | 'remote' {
  if (coverageMode === 'REMOTE') return 'remote';
  if (coverageMode === 'HYBRID') return 'hybrid';
  return 'presential';
}

export function normalizeListingSpecs(params: {
  listingKind: ConnectListingKind;
  rawSpecs: unknown;
  coverageMode: ConnectCoverageMode;
  city: string;
  zone: string;
  natureLabel: string;
  capacity: number | null;
  requirements: string[];
  conditions: string[];
  amenities: string[];
}): { serviceSpecs: ServiceSpecs | null; spaceSpecs: SpaceSpecs | null } {
  const raw =
    params.rawSpecs && typeof params.rawSpecs === 'object'
      ? (params.rawSpecs as Record<string, unknown>)
      : {};

  if (params.listingKind === 'SERVICE') {
    const rawModality = String(raw.modality ?? '').trim().toLowerCase();
    const modality: 'presential' | 'hybrid' | 'remote' =
      rawModality === 'presential' ||
      rawModality === 'hybrid' ||
      rawModality === 'remote'
        ? rawModality
        : mapCoverageToModality(params.coverageMode);

    const defaultCoverage =
      params.coverageMode === 'REMOTE'
        ? 'Remoto / Todo Paraguay'
        : params.zone
          ? `${params.zone}, ${params.city}`
          : params.city || 'Asunción y Gran Asunción';

    const deliverables = asStringArray(raw.deliverables);
    const exclusions = asStringArray(raw.exclusions);
    const clientRequirements = asStringArray(raw.client_requirements);

    return {
      serviceSpecs: {
        modality,
        coverage: String(raw.coverage ?? '').trim() || defaultCoverage,
        response_time:
          String(raw.response_time ?? '').trim() || '< 24 horas hábiles',
        estimated_duration:
          String(raw.estimated_duration ?? '').trim() || 'Según alcance acordado',
        deliverables:
          deliverables.length > 0 ? deliverables : params.amenities,
        exclusions: exclusions.length > 0 ? exclusions : undefined,
        client_requirements:
          clientRequirements.length > 0
            ? clientRequirements
            : params.requirements.length > 0
              ? params.requirements
              : undefined,
        iva_included:
          typeof raw.iva_included === 'boolean' ? raw.iva_included : true,
      },
      spaceSpecs: null,
    };
  }

  const rawCap = Number(raw.capacity_max);
  const capacityMax =
    Number.isFinite(rawCap) && rawCap > 0
      ? Math.trunc(rawCap)
      : params.capacity && params.capacity > 0
        ? params.capacity
        : 1;

  const rawWifi = Number(raw.wifi_mbps);
  const wifiMbps =
    Number.isFinite(rawWifi) && rawWifi > 0 ? Math.trunc(rawWifi) : undefined;

  const rawMinCons =
    raw.minimum_consumption === null || raw.minimum_consumption === undefined
      ? null
      : Number(raw.minimum_consumption);
  const minimumConsumption =
    rawMinCons !== null && Number.isFinite(rawMinCons) && rawMinCons > 0
      ? Math.trunc(rawMinCons)
      : null;

  const rawAmenities = asStringArray(raw.amenities);
  const rawRules = asStringArray(raw.rules);

  return {
    serviceSpecs: null,
    spaceSpecs: {
      space_mode:
        String(raw.space_mode ?? '').trim() || params.natureLabel || 'Espacio privado',
      capacity_max: capacityMax,
      wifi_mbps: wifiMbps,
      schedule:
        String(raw.schedule ?? '').trim() || 'Lun–Vie 08:00–19:00',
      amenities: rawAmenities.length > 0 ? rawAmenities : params.amenities,
      rules:
        rawRules.length > 0
          ? rawRules
          : params.conditions.length > 0
            ? params.conditions
            : undefined,
      minimum_consumption: minimumConsumption,
      iva_included:
        typeof raw.iva_included === 'boolean' ? raw.iva_included : true,
    },
  };
}

export interface ConnectListingDetailDto extends ConnectListingSummaryDto {
  description: string;
  requirements: string[];
  conditions: string[];
  amenities: string[];
  serviceSpecs: ServiceSpecs | null;
  spaceSpecs: SpaceSpecs | null;
  media: ConnectMediaDto[];
  reviews: ConnectReviewPublicDto[];
  hasWhatsapp: boolean;
  hasEmail: boolean;
  ally: ConnectAllyPublicDto;
}

export interface ConnectCatalogFacetsDto {
  byKind: Record<ConnectListingKind, number>;
  byCategory: Array<{ category: string; count: number }>;
  byNature: Array<{ nature: string; label: string; count: number }>;
  byCoverage: Record<ConnectCoverageMode, number>;
  popularCount: number;
  geoCount: number;
  remoteCount: number;
}

export interface ConnectCatalogResponseDto {
  items: ConnectListingSummaryDto[];
  totalCount: number;
  facets: ConnectCatalogFacetsDto;
}

export interface ConnectContactChannelResultDto {
  contactEventId: string;
  attributionCode: string;
  channel: ConnectContactChannel;
  launchUrl: string;
  whatsappUrl: string | null;
  mailtoUrl: string | null;
}

export interface ConnectAdminPaginationDto {
  limit: number;
  offset: number;
  totalCount: number;
  page: number;
  totalPages: number;
  hasMore: boolean;
}

export function buildConnectPaginationDto(
  totalCount: number,
  limit: number,
  offset: number
): ConnectAdminPaginationDto {
  const safeLimit = Math.max(1, Math.trunc(limit));
  const safeOffset = Math.max(0, Math.trunc(offset));
  const safeTotal = Math.max(0, Math.trunc(totalCount));
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeLimit));
  const page = Math.min(totalPages, Math.floor(safeOffset / safeLimit) + 1);
  const hasMore = safeOffset + safeLimit < safeTotal;
  return {
    limit: safeLimit,
    offset: safeOffset,
    totalCount: safeTotal,
    page,
    totalPages,
    hasMore,
  };
}

export interface ConnectAdminAccountLookupDto {
  sittoAccountId: string;
  fullName: string;
  handle: string;
  email: string;
  status: string;
}

export type ConnectCommissionModel =
  | 'PERCENTAGE_PER_CLIENT'
  | 'FIXED_PER_CLIENT'
  | 'HYBRID_PER_CLIENT'
  | 'NONE';

export const CONNECT_COMMISSION_MODEL_LABELS: Record<
  ConnectCommissionModel,
  string
> = {
  PERCENTAGE_PER_CLIENT: '% por cliente atendido',
  FIXED_PER_CLIENT: 'Monto fijo por cliente',
  HYBRID_PER_CLIENT: 'Híbrido (fijo + %)',
  NONE: 'Sin comisión',
};

export interface ConnectEffectiveCommissionDto {
  model: ConnectCommissionModel;
  pct: number;
  fixedAmount: number;
  currency: ConnectCurrency;
  isInherited: boolean;
}

export interface ConnectAdminAllyDto {
  allyId: string;
  ownerAccountId: string;
  ownerHandle: string;
  ownerFullName: string;
  slug: string;
  displayName: string;
  legalName: string;
  logoUrl: string | null;
  bio: string;
  city: string;
  zone: string;
  whatsappE164: string;
  contactEmail: string;
  websiteUrl: string | null;
  verifiedBadge: boolean;
  commissionModel: ConnectCommissionModel;
  commissionPct: number;
  commissionFixedAmount: number;
  commissionCurrency: ConnectCurrency;
  status: 'ACTIVE' | 'SUSPENDED';
  listingsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectAdminListingDto extends ConnectListingSummaryDto {
  description: string;
  requirements: string[];
  conditions: string[];
  amenities: string[];
  serviceSpecs: ServiceSpecs | null;
  spaceSpecs: SpaceSpecs | null;
  media: ConnectMediaDto[];
  commissionModel: ConnectCommissionModel | null;
  commissionPct: number | null;
  commissionFixedAmount: number | null;
  effectiveCommission: ConnectEffectiveCommissionDto;
  contactEventsCount: number;
  publishedAt: string | null;
  updatedAt: string;
}

export interface ConnectAdminAuditEntryDto {
  auditId: string;
  actorLabel: string;
  entityType: string;
  entityId: string | null;
  action: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export type ConnectConfirmationStatus = 'PENDING_ALLY' | 'VERIFIED' | 'EXPIRED';
export type ConnectScoringPhase = 'PHASE_1_MVP' | 'PHASE_2_SCALE';

export interface ConnectScoringConfigDto {
  activePhase: ConnectScoringPhase;
  wVerified30d: number;
  wVerified60d: number;
  wExpired60d: number;
  popularTopPct: number;
  inactivityDaysP1: number;
  consecutiveExpiredLimit: number;
  phase2MinVerified: number;
  phase2MinConfirmRate: number;
  phase2LowVisRate: number;
  phase2InactivityDays: number;
  confirmWindowDays: number;
  usdToPygRate: number;
  updatedAt: string;
}

export interface ConnectActivityReviewDto {
  reviewId: string;
  rating: number;
  comment: string;
  isPublic: boolean;
  createdAt: string;
}

export interface ConnectActivityClientItemDto {
  contactEventId: string;
  attributionCode: string;
  channel: ConnectContactChannel;
  contactedAt: string;
  listingId: string;
  listingSlug: string;
  listingTitle: string;
  listingKind: ConnectListingKind;
  natureLabel: string;
  city: string;
  priceAmount: number;
  currency: ConnectCurrency;
  priceUnit: ConnectPriceUnit;
  listingStatus: ConnectListingStatus;
  canRequestAgain: boolean;
  allyDisplayName: string;
  allyVerifiedBadge: boolean;
  confirmation: {
    confirmationId: string;
    status: ConnectConfirmationStatus;
    clientConfirmedAt: string;
    allyConfirmedAt: string | null;
    expiresAt: string;
  } | null;
  review: ConnectActivityReviewDto | null;
}

export interface ConnectActivityAllyItemDto {
  confirmationId: string;
  contactEventId: string;
  attributionCode: string;
  listingId: string;
  listingSlug: string;
  listingTitle: string;
  listingKind: ConnectListingKind;
  allyId: string;
  allyDisplayName: string;
  clientAccountId: string;
  clientName: string;
  clientHandle: string;
  status: ConnectConfirmationStatus;
  clientConfirmedAt: string;
  allyConfirmedAt: string | null;
  expiresAt: string;
}

export interface ConnectActivityOverviewDto {
  clientItems: ConnectActivityClientItemDto[];
  allyItems: ConnectActivityAllyItemDto[];
  ownedAllies: Array<{
    allyId: string;
    displayName: string;
    status: 'ACTIVE' | 'SUSPENDED';
    verifiedBadge: boolean;
  }>;
  counts: {
    totalContacts: number;
    pendingAllyConfirmations: number;
    verifiedClientUses: number;
    allyPendingInbox: number;
  };
}

export interface ConnectScoringRecalcSummaryDto {
  activePhase: ConnectScoringPhase;
  expiredConfirmations: number;
  evaluatedListings: number;
  popularListings: number;
  lowVisibilityListings: number;
  restoredListings: number;
}
