'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  BadgeCheck,
  Briefcase,
  Building2,
  CheckCircle2,
  Eye,
  ExternalLink,
  Flag,
  Image as ImageIcon,
  KeyRound,
  Lock,
  MapPin,
  PauseCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sliders,
  Star,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { emitSittoToast } from '@/components/common/ToastNotificacion';
import { ConnectAdminAuditAnalytics } from '@/components/connect/ConnectAdminAuditAnalytics';
import {
  ConnectPaginationControls,
  type PaginationViewMode,
} from '@/components/connect/ConnectPaginationControls';
import {
  StudioAppShell,
  type StudioMobileNavItem,
  type StudioNavGroup,
} from '@/components/studio/StudioAppShell';
import { compressFileForUpload } from '@/lib/client-media-compress';
import { formatCommissionRuleShort } from '@/modules/connect/connect-commission-domain';
import {
  CONNECT_COMMISSION_MODEL_LABELS,
  CONNECT_SERVICE_NATURES,
  CONNECT_SPACE_NATURES,
  formatConnectPrice,
  type ConnectAdminAccountLookupDto,
  type ConnectAdminAllyDto,
  type ConnectAdminAuditEntryDto,
  type ConnectAdminListingDto,
  type ConnectAdminPaginationDto,
  type ConnectCommissionModel,
  type ConnectCoverageMode,
  type ConnectCurrency,
  type ConnectListingKind,
  type ConnectListingStatus,
  type ConnectPriceUnit,
  type ConnectScoringConfigDto,
  type ConnectScoringPhase,
  type ConnectScoringRecalcSummaryDto,
} from '@/modules/connect/connect-domain';
import {
  asegurarRehidratacionSitto,
  sincronizarSesionServidorSiAplica,
} from '@/store/useSittoOpsStore';

type AdminTab = 'ALLIES' | 'LISTINGS' | 'MEDIA' | 'SCORING' | 'REPORTS' | 'AUDIT';
type AllyFormCategory = 'IDENTITY' | 'CONTACT' | 'COMMERCIAL';
type ListingFormCategory = 'IDENTITY' | 'PRICING_SPECS' | 'LOCATION_COMM';

interface AdminReportItem {
  reportId: string;
  listingId: string;
  listingSlug: string;
  listingTitle: string;
  allyName: string;
  reporterHandle: string | null;
  reasonCode: string;
  details: string;
  status: 'OPEN' | 'RESOLVED' | 'DISMISSED';
  createdAt: string;
}

const DEFAULT_PAGINATION: ConnectAdminPaginationDto = {
  limit: 15,
  offset: 0,
  totalCount: 0,
  page: 1,
  totalPages: 1,
  hasMore: false,
};

const PRESET_COORDS: Array<{ label: string; city: string; zone: string; lat: number; lng: number }> = [
  { label: 'Villa Morra', city: 'Asunción', zone: 'Villa Morra', lat: -25.2916, lng: -57.5801 },
  { label: 'Microcentro', city: 'Asunción', zone: 'Centro', lat: -25.2819, lng: -57.635 },
  { label: 'Santa Teresa', city: 'Asunción', zone: 'Santa Teresa', lat: -25.2804, lng: -57.5612 },
  { label: 'San Lorenzo', city: 'San Lorenzo', zone: 'Centro', lat: -25.3401, lng: -57.5089 },
  { label: 'Ciudad del Este', city: 'Ciudad del Este', zone: 'Centro', lat: -25.5097, lng: -54.6111 },
  { label: 'Encarnación', city: 'Encarnación', zone: 'Centro', lat: -27.3306, lng: -55.8667 },
];

const LISTING_STATUS_LABELS: Record<ConnectListingStatus, string> = {
  DRAFT: 'Borrador',
  PUBLISHED: 'Publicado',
  LOW_VISIBILITY: 'Baja visibilidad',
  PAUSED: 'Pausado',
  ARCHIVED: 'Archivado',
};

function splitLines(raw: string): string[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

export function ConnectAdminClient() {
  const [activeTab, setActiveTab] = useState<AdminTab>('ALLIES');
  const [adminKeyInput, setAdminKeyInput] = useState('');
  const [storedAdminKey, setStoredAdminKey] = useState('');
  const [authBlocked, setAuthBlocked] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);

  const [allies, setAllies] = useState<ConnectAdminAllyDto[]>([]);
  const [alliesPagination, setAlliesPagination] =
    useState<ConnectAdminPaginationDto>(DEFAULT_PAGINATION);
  const [alliesPageMode, setAlliesPageMode] = useState<PaginationViewMode>('PAGES');
  const [alliesLimit, setAlliesLimit] = useState(15);
  const [alliesOffset, setAlliesOffset] = useState(0);
  const [alliesLoading, setAlliesLoading] = useState(false);
  const [allySearchFilter, setAllySearchFilter] = useState('');
  const [allyStatusFilter, setAllyStatusFilter] = useState('');
  const [allyCommFilter, setAllyCommFilter] = useState('');

  const [listings, setListings] = useState<ConnectAdminListingDto[]>([]);
  const [listingsPagination, setListingsPagination] =
    useState<ConnectAdminPaginationDto>(DEFAULT_PAGINATION);
  const [listingsPageMode, setListingsPageMode] =
    useState<PaginationViewMode>('PAGES');
  const [listingsLimit, setListingsLimit] = useState(15);
  const [listingsOffset, setListingsOffset] = useState(0);
  const [listingsLoading, setListingsLoading] = useState(false);
  const [reports, setReports] = useState<AdminReportItem[]>([]);
  const [reportsStatusFilter, setReportsStatusFilter] = useState<'OPEN' | 'RESOLVED' | 'DISMISSED' | 'ALL'>('OPEN');
  const [reportsLoading, setReportsLoading] = useState(false);
  const [moderatingReportId, setModeratingReportId] = useState<string | null>(null);
  const [listingKindFilter, setListingKindFilter] = useState<'' | ConnectListingKind>('');
  const [listingNatureFilter, setListingNatureFilter] = useState('');

  const [auditEntries, setAuditEntries] = useState<ConnectAdminAuditEntryDto[]>([]);
  const [scoringConfig, setScoringConfig] = useState<ConnectScoringConfigDto | null>(null);
  const [scoringRecalcPending, setScoringRecalcPending] = useState(false);

  const [allyFormCat, setAllyFormCat] = useState<AllyFormCategory>('IDENTITY');
  const [listingFormCat, setListingFormCat] =
    useState<ListingFormCategory>('IDENTITY');

  // Lookup Centro ID
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupResults, setLookupResults] = useState<ConnectAdminAccountLookupDto[]>([]);
  const [lookupPending, setLookupPending] = useState(false);

  // Ally form
  const [editingAllyId, setEditingAllyId] = useState<string | null>(null);
  const [allyOwnerId, setAllyOwnerId] = useState('');
  const [allyDisplayName, setAllyDisplayName] = useState('');
  const [allyLegalName, setAllyLegalName] = useState('');
  const [allySlug, setAllySlug] = useState('');
  const [allyCity, setAllyCity] = useState('Asunción');
  const [allyZone, setAllyZone] = useState('Central');
  const [allyWhatsapp, setAllyWhatsapp] = useState('');
  const [allyEmail, setAllyEmail] = useState('');
  const [allyBio, setAllyBio] = useState('');
  const [allyWebsite, setAllyWebsite] = useState('');
  const [allyVerifiedBadge, setAllyVerifiedBadge] = useState(true);
  const [allyStatus, setAllyStatus] = useState<'ACTIVE' | 'SUSPENDED'>('ACTIVE');
  const [allyCommModel, setAllyCommModel] = useState<ConnectCommissionModel>(
    'PERCENTAGE_PER_CLIENT'
  );
  const [allyCommPct, setAllyCommPct] = useState('10');
  const [allyCommFixed, setAllyCommFixed] = useState('0');
  const [allyCommCurrency, setAllyCommCurrency] = useState<ConnectCurrency>('PYG');

  // Listing form
  const [editingListingId, setEditingListingId] = useState<string | null>(null);
  const [editingListingAllyInfo, setEditingListingAllyInfo] = useState<{
    allyId: string;
    label: string;
  } | null>(null);
  const [listAllyId, setListAllyId] = useState('');
  const [listKind, setListKind] = useState<ConnectListingKind>('SERVICE');
  const [listNature, setListNature] = useState<string>('CONSULTORIA');
  const [listCategory, setListCategory] = useState('Consultoría');
  const [listTitle, setListTitle] = useState('');
  const [listSlug, setListSlug] = useState('');
  const [listSummary, setListSummary] = useState('');
  const [listDescription, setListDescription] = useState('');
  const [listCoverage, setListCoverage] = useState<ConnectCoverageMode>('IN_PERSON');
  const [listCity, setListCity] = useState('Asunción');
  const [listZone, setListZone] = useState('');
  const [listAddress, setListAddress] = useState('');
  const [listLat, setListLat] = useState('');
  const [listLng, setListLng] = useState('');
  const [listCurrency, setListCurrency] = useState<ConnectCurrency>('PYG');
  const [listPriceAmount, setListPriceAmount] = useState('150000');
  const [listPriceUnit, setListPriceUnit] = useState<ConnectPriceUnit>('HORA');
  const [listCapacity, setListCapacity] = useState('');
  const [listStatus, setListStatus] = useState<ConnectListingStatus>('DRAFT');
  const [listPopular, setListPopular] = useState(false);
  const [listCommMode, setListCommMode] = useState<'INHERIT' | ConnectCommissionModel>(
    'INHERIT'
  );
  const [listCommPct, setListCommPct] = useState('10');
  const [listCommFixed, setListCommFixed] = useState('0');
  const [listRequirements, setListRequirements] = useState('');
  const [listConditions, setListConditions] = useState('');
  const [listAmenities, setListAmenities] = useState('');
  // Specs SC-04
  const [specCoverage, setSpecCoverage] = useState('');
  const [specResponseTime, setSpecResponseTime] = useState('< 24 horas hábiles');
  const [specDuration, setSpecDuration] = useState('');
  const [specExclusions, setSpecExclusions] = useState('');
  const [specSpaceMode, setSpecSpaceMode] = useState('');
  const [specWifiMbps, setSpecWifiMbps] = useState('');
  const [specSchedule, setSpecSchedule] = useState('Lun–Vie 08:00–19:00');
  const [specMinConsumption, setSpecMinConsumption] = useState('');
  const [specIvaIncluded, setSpecIvaIncluded] = useState(true);
  const [listingSearch, setListingSearch] = useState('');
  const [listingStatusFilter, setListingStatusFilter] = useState<string>('');

  // Media tab
  const [mediaListingId, setMediaListingId] = useState<string>('');
  const [mediaAltText, setMediaAltText] = useState('');
  const [mediaAsCover, setMediaAsCover] = useState(true);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  const adminHeaders = useMemo<Record<string, string>>(() => {
    const h: Record<string, string> = {};
    if (storedAdminKey) {
      h['x-sitto-connect-admin-key'] = storedAdminKey;
    }
    return h;
  }, [storedAdminKey]);

  const adminFetch = useCallback(
    async <T,>(url: string, init?: RequestInit, keyOverride?: string): Promise<T> => {
      const key = keyOverride !== undefined ? keyOverride : storedAdminKey;
      const headers = new Headers(init?.headers ?? {});
      if (key) {
        headers.set('x-sitto-connect-admin-key', key);
      }
      const res = await fetch(url, {
        ...init,
        headers,
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        code?: string;
      } & T;

      if (!res.ok || !json.ok) {
        if (res.status === 401 || res.status === 403) {
          setAuthBlocked(
            json.error ??
              'Se requiere sesión PLATFORM_ADMIN o clave local de administración.'
          );
        }
        throw new Error(json.error ?? `Error ${res.status}`);
      }
      setAuthBlocked(null);
      return json;
    },
    [storedAdminKey]
  );

  const fetchAlliesPage = useCallback(
    async (opts?: {
      append?: boolean;
      nextOffset?: number;
      nextLimit?: number;
      keyOverride?: string;
    }) => {
      setAlliesLoading(true);
      try {
        const effLimit = opts?.nextLimit ?? alliesLimit;
        const effOffset = opts?.nextOffset ?? alliesOffset;
        const qs = new URLSearchParams();
        qs.set('limit', String(effLimit));
        qs.set('offset', String(effOffset));
        if (allySearchFilter.trim()) qs.set('search', allySearchFilter.trim());
        if (allyStatusFilter) qs.set('status', allyStatusFilter);
        if (allyCommFilter) qs.set('commissionModel', allyCommFilter);

        const res = await adminFetch<{
          allies: ConnectAdminAllyDto[];
          pagination?: ConnectAdminPaginationDto;
        }>(`/api/v1/connect/admin/allies?${qs.toString()}`, undefined, opts?.keyOverride);

        setAllies((prev) =>
          opts?.append
            ? [
                ...prev,
                ...res.allies.filter(
                  (a) => !prev.some((p) => p.allyId === a.allyId)
                ),
              ]
            : res.allies
        );
        if (res.pagination) setAlliesPagination(res.pagination);
        if (!listAllyId && res.allies[0]) {
          setListAllyId(res.allies[0].allyId);
        }
      } finally {
        setAlliesLoading(false);
      }
    },
    [
      adminFetch,
      alliesLimit,
      alliesOffset,
      allySearchFilter,
      allyStatusFilter,
      allyCommFilter,
      listAllyId,
    ]
  );

  const fetchListingsPage = useCallback(
    async (opts?: {
      append?: boolean;
      nextOffset?: number;
      nextLimit?: number;
      keyOverride?: string;
    }) => {
      setListingsLoading(true);
      try {
        const effLimit = opts?.nextLimit ?? listingsLimit;
        const effOffset = opts?.nextOffset ?? listingsOffset;
        const qs = new URLSearchParams();
        qs.set('limit', String(effLimit));
        qs.set('offset', String(effOffset));
        if (listingSearch.trim()) qs.set('search', listingSearch.trim());
        if (listingStatusFilter) qs.set('status', listingStatusFilter);
        if (listingKindFilter) qs.set('kind', listingKindFilter);
        if (listingNatureFilter) qs.set('nature', listingNatureFilter);

        const res = await adminFetch<{
          listings: ConnectAdminListingDto[];
          pagination?: ConnectAdminPaginationDto;
        }>(`/api/v1/connect/admin/listings?${qs.toString()}`, undefined, opts?.keyOverride);

        setListings((prev) =>
          opts?.append
            ? [
                ...prev,
                ...res.listings.filter(
                  (l) => !prev.some((p) => p.listingId === l.listingId)
                ),
              ]
            : res.listings
        );
        if (res.pagination) setListingsPagination(res.pagination);
        if (!mediaListingId && res.listings[0]) {
          setMediaListingId(res.listings[0].listingId);
        }
      } finally {
        setListingsLoading(false);
      }
    },
    [
      adminFetch,
      listingsLimit,
      listingsOffset,
      listingSearch,
      listingStatusFilter,
      listingKindFilter,
      listingNatureFilter,
      mediaListingId,
    ]
  );

  const fetchReportsList = useCallback(
    async (statusOverride?: 'OPEN' | 'RESOLVED' | 'DISMISSED' | 'ALL', keyOverride?: string) => {
      setReportsLoading(true);
      try {
        const targetStatus = statusOverride ?? reportsStatusFilter;
        const res = await adminFetch<{ items: AdminReportItem[] }>(
          `/api/v1/connect/admin/reports?status=${encodeURIComponent(targetStatus)}&limit=50`,
          undefined,
          keyOverride
        );
        setReports(res.items ?? []);
      } catch {
        // manejado por authBlocked/toast si corresponde
      } finally {
        setReportsLoading(false);
      }
    },
    [adminFetch, reportsStatusFilter]
  );

  const handleModerateReport = async (
    reportId: string,
    status: 'RESOLVED' | 'DISMISSED'
  ) => {
    setModeratingReportId(reportId);
    try {
      await adminFetch(`/api/v1/connect/admin/reports/${reportId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      emitSittoToast({
        nivel: 'success',
        titulo: status === 'RESOLVED' ? 'Reporte resuelto' : 'Reporte descartado',
      });
      await fetchReportsList();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'Error al moderar reporte',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setModeratingReportId(null);
    }
  };

  const loadAllAdminData = useCallback(
    async (keyOverride?: string) => {
      setLoading(true);
      try {
        const [, , auditRes, scoringRes] = await Promise.all([
          fetchAlliesPage({ nextOffset: 0, keyOverride }),
          fetchListingsPage({ nextOffset: 0, keyOverride }),
          adminFetch<{ entries: ConnectAdminAuditEntryDto[] }>(
            '/api/v1/connect/admin/audit?limit=15&offset=0',
            undefined,
            keyOverride
          ),
          adminFetch<{ config: ConnectScoringConfigDto }>(
            '/api/v1/connect/admin/scoring',
            undefined,
            keyOverride
          ),
          fetchReportsList('OPEN', keyOverride),
        ]);
        setAuditEntries(auditRes.entries);
        setScoringConfig(scoringRes.config);
      } catch {
        // Error ya reflejado en authBlocked o toast
      } finally {
        setLoading(false);
      }
    },
    [adminFetch, fetchAlliesPage, fetchListingsPage, fetchReportsList]
  );

  useEffect(() => {
    void asegurarRehidratacionSitto()
      .then(() => sincronizarSesionServidorSiAplica(false))
      .then(() => loadAllAdminData(''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchAlliesPageRef = useRef(fetchAlliesPage);
  fetchAlliesPageRef.current = fetchAlliesPage;
  const fetchListingsPageRef = useRef(fetchListingsPage);
  fetchListingsPageRef.current = fetchListingsPage;
  const mountedAlliesFilterRef = useRef(false);
  const mountedListingsFilterRef = useRef(false);

  useEffect(() => {
    if (!mountedAlliesFilterRef.current) {
      mountedAlliesFilterRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      setAlliesOffset(0);
      void fetchAlliesPageRef.current({ nextOffset: 0 });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [allySearchFilter, allyStatusFilter, allyCommFilter]);

  useEffect(() => {
    if (!mountedListingsFilterRef.current) {
      mountedListingsFilterRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      setListingsOffset(0);
      void fetchListingsPageRef.current({ nextOffset: 0 });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [listingSearch, listingStatusFilter, listingKindFilter, listingNatureFilter]);

  const handleUnlockWithKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = adminKeyInput.trim();
    if (!clean) return;
    setStoredAdminKey(clean);
    await loadAllAdminData(clean);
  };

  const handleLookupAccount = async () => {
    const q = lookupQuery.trim();
    if (!q) return;
    setLookupPending(true);
    try {
      const res = await adminFetch<{ accounts: ConnectAdminAccountLookupDto[] }>(
        `/api/v1/connect/admin/accounts/lookup?q=${encodeURIComponent(q)}`
      );
      setLookupResults(res.accounts);
      if (res.accounts.length === 0) {
        emitSittoToast({
          nivel: 'info',
          titulo: 'Sin coincidencias en Sitto ID',
          mensaje: 'Verificá el @handle o correo exacto.',
        });
      }
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'Error al buscar cuenta Sitto ID',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setLookupPending(false);
    }
  };

  const resetAllyForm = () => {
    setEditingAllyId(null);
    setAllyOwnerId('');
    setAllyDisplayName('');
    setAllyLegalName('');
    setAllySlug('');
    setAllyCity('Asunción');
    setAllyZone('Central');
    setAllyWhatsapp('');
    setAllyEmail('');
    setAllyBio('');
    setAllyWebsite('');
    setAllyVerifiedBadge(true);
    setAllyStatus('ACTIVE');
    setAllyCommModel('PERCENTAGE_PER_CLIENT');
    setAllyCommPct('10');
    setAllyCommFixed('0');
    setAllyCommCurrency('PYG');
  };

  const handleSaveAlly = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allyOwnerId.trim() || allyDisplayName.trim().length < 2) {
      setAllyFormCat('IDENTITY');
      emitSittoToast({
        nivel: 'error',
        titulo: 'Faltan datos de identidad',
        mensaje: 'Completá la cuenta Sitto ID y el nombre comercial del aliado.',
      });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ownerIdentifier: allyOwnerId,
        displayName: allyDisplayName,
        legalName: allyLegalName,
        slug: allySlug || undefined,
        city: allyCity,
        zone: allyZone,
        whatsappE164: allyWhatsapp,
        contactEmail: allyEmail,
        bio: allyBio,
        websiteUrl: allyWebsite || null,
        verifiedBadge: allyVerifiedBadge,
        status: allyStatus,
        commissionModel: allyCommModel,
        commissionPct: Number(allyCommPct || 0),
        commissionFixedAmount: Math.trunc(Number(allyCommFixed || 0)),
        commissionCurrency: allyCommCurrency,
      };
      if (editingAllyId) {
        await adminFetch(`/api/v1/connect/admin/allies/${editingAllyId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        emitSittoToast({ nivel: 'success', titulo: 'Aliado actualizado' });
      } else {
        await adminFetch('/api/v1/connect/admin/allies', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        emitSittoToast({ nivel: 'success', titulo: 'Aliado registrado en Connect' });
      }
      resetAllyForm();
      await loadAllAdminData();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'No se pudo guardar el aliado',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleEditAlly = (ally: ConnectAdminAllyDto) => {
    setEditingAllyId(ally.allyId);
    setAllyOwnerId(ally.ownerHandle || ally.ownerAccountId);
    setAllyDisplayName(ally.displayName);
    setAllyLegalName(ally.legalName);
    setAllySlug(ally.slug);
    setAllyCity(ally.city);
    setAllyZone(ally.zone);
    setAllyWhatsapp(ally.whatsappE164);
    setAllyEmail(ally.contactEmail);
    setAllyBio(ally.bio);
    setAllyWebsite(ally.websiteUrl ?? '');
    setAllyVerifiedBadge(ally.verifiedBadge);
    setAllyStatus(ally.status);
    setAllyCommModel(ally.commissionModel);
    setAllyCommPct(String(ally.commissionPct));
    setAllyCommFixed(String(ally.commissionFixedAmount));
    setAllyCommCurrency(ally.commissionCurrency);
  };

  const resetListingForm = () => {
    setEditingListingId(null);
    setListKind('SERVICE');
    setListNature('CONSULTORIA');
    setListCategory('Consultoría');
    setListTitle('');
    setListSlug('');
    setListSummary('');
    setListDescription('');
    setListCoverage('IN_PERSON');
    setListCity('Asunción');
    setListZone('');
    setListAddress('');
    setListLat('');
    setListLng('');
    setListCurrency('PYG');
    setListPriceAmount('150000');
    setListPriceUnit('HORA');
    setListCapacity('');
    setListStatus('DRAFT');
    setListPopular(false);
    setListCommMode('INHERIT');
    setListCommPct('10');
    setListCommFixed('0');
    setListRequirements('');
    setListConditions('');
    setListAmenities('');
    setSpecCoverage('');
    setSpecResponseTime('< 24 horas hábiles');
    setSpecDuration('');
    setSpecExclusions('');
    setSpecSpaceMode('');
    setSpecWifiMbps('');
    setSpecSchedule('Lun–Vie 08:00–19:00');
    setSpecMinConsumption('');
    setSpecIvaIncluded(true);
  };

  const handleKindChange = (nextKind: ConnectListingKind) => {
    setListKind(nextKind);
    if (nextKind === 'SERVICE') {
      setListNature('CONSULTORIA');
      setListCategory('Consultoría');
    } else {
      setListNature('COWORKING');
      setListCategory('Espacios Compartidos');
    }
  };

  const handleSaveListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listAllyId || listTitle.trim().length < 3) {
      setListingFormCat('IDENTITY');
      emitSittoToast({
        nivel: 'error',
        titulo: 'Faltan datos principales',
        mensaje: 'Seleccioná un aliado e ingresá el título público (mín. 3 caracteres).',
      });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        allyId: listAllyId,
        listingKind: listKind,
        nature: listNature,
        category: listCategory,
        title: listTitle,
        slug: listSlug || undefined,
        summary: listSummary,
        description: listDescription,
        coverageMode: listCoverage,
        city: listCity,
        zone: listZone,
        address: listAddress,
        lat: listLat.trim() ? Number(listLat) : null,
        lng: listLng.trim() ? Number(listLng) : null,
        currency: listCurrency,
        priceAmount: Number(listPriceAmount) || 0,
        priceUnit: listPriceUnit,
        capacity: listCapacity.trim() ? Number(listCapacity) : null,
        status: listStatus,
        isPopular: listPopular,
        commissionModel: listCommMode === 'INHERIT' ? null : listCommMode,
        commissionPct:
          listCommMode === 'INHERIT' ? null : Number(listCommPct || 0),
        commissionFixedAmount:
          listCommMode === 'INHERIT'
            ? null
            : Math.trunc(Number(listCommFixed || 0)),
        requirements: splitLines(listRequirements),
        conditions: splitLines(listConditions),
        amenities: splitLines(listAmenities),
        specs:
          listKind === 'SERVICE'
            ? {
                modality:
                  listCoverage === 'REMOTE'
                    ? 'remote'
                    : listCoverage === 'HYBRID'
                      ? 'hybrid'
                      : 'presential',
                coverage: specCoverage.trim(),
                response_time: specResponseTime.trim(),
                estimated_duration: specDuration.trim(),
                deliverables: splitLines(listAmenities),
                exclusions: splitLines(specExclusions),
                client_requirements: splitLines(listRequirements),
                iva_included: specIvaIncluded,
              }
            : {
                space_mode: specSpaceMode.trim(),
                capacity_max: listCapacity.trim() ? Number(listCapacity) : 1,
                wifi_mbps: specWifiMbps.trim() ? Number(specWifiMbps) : undefined,
                schedule: specSchedule.trim(),
                amenities: splitLines(listAmenities),
                rules: splitLines(listConditions),
                minimum_consumption: specMinConsumption.trim()
                  ? Number(specMinConsumption)
                  : null,
                iva_included: specIvaIncluded,
              },
      };
      if (editingListingId) {
        await adminFetch(`/api/v1/connect/admin/listings/${editingListingId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        emitSittoToast({ nivel: 'success', titulo: 'Oferta actualizada' });
      } else {
        const res = await adminFetch<{ listing: ConnectAdminListingDto }>(
          '/api/v1/connect/admin/listings',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }
        );
        setMediaListingId(res.listing.listingId);
        emitSittoToast({ nivel: 'success', titulo: 'Oferta creada en catálogo' });
      }
      resetListingForm();
      await loadAllAdminData();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'No se pudo guardar la oferta',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleEditListing = (l: ConnectAdminListingDto) => {
    setEditingListingId(l.listingId);
    setListAllyId(l.ally.allyId);
    setEditingListingAllyInfo({
      allyId: l.ally.allyId,
      label: `${l.ally.displayName} (/${l.ally.slug})`,
    });
    setListingFormCat('IDENTITY');
    setListKind(l.listingKind);
    setListNature(l.nature);
    setListCategory(l.category);
    setListTitle(l.title);
    setListSlug(l.slug);
    setListSummary(l.summary);
    setListDescription(l.description);
    setListCoverage(l.coverageMode);
    setListCity(l.city);
    setListZone(l.zone);
    setListAddress(l.address);
    setListLat(l.lat !== null ? String(l.lat) : '');
    setListLng(l.lng !== null ? String(l.lng) : '');
    setListCurrency(l.currency);
    setListPriceAmount(String(l.priceAmount));
    setListPriceUnit(l.priceUnit);
    setListCapacity(l.capacity !== null ? String(l.capacity) : '');
    setListStatus(l.status);
    setListPopular(l.isPopular);
    if (l.effectiveCommission.isInherited) {
      setListCommMode('INHERIT');
    } else {
      setListCommMode(l.effectiveCommission.model);
    }
    setListCommPct(String(l.effectiveCommission.pct));
    setListCommFixed(String(l.effectiveCommission.fixedAmount));
    setListRequirements(l.requirements.join('\n'));
    setListConditions(l.conditions.join('\n'));
    setListAmenities(l.amenities.join('\n'));
    if (l.serviceSpecs) {
      setSpecCoverage(l.serviceSpecs.coverage);
      setSpecResponseTime(l.serviceSpecs.response_time);
      setSpecDuration(l.serviceSpecs.estimated_duration);
      setSpecExclusions((l.serviceSpecs.exclusions ?? []).join('\n'));
      setSpecIvaIncluded(l.serviceSpecs.iva_included);
    } else if (l.spaceSpecs) {
      setSpecSpaceMode(l.spaceSpecs.space_mode);
      setSpecWifiMbps(l.spaceSpecs.wifi_mbps ? String(l.spaceSpecs.wifi_mbps) : '');
      setSpecSchedule(l.spaceSpecs.schedule);
      setSpecMinConsumption(
        l.spaceSpecs.minimum_consumption
          ? String(l.spaceSpecs.minimum_consumption)
          : ''
      );
      setSpecIvaIncluded(l.spaceSpecs.iva_included);
    }
    setActiveTab('LISTINGS');
  };

  const handleQuickListingStatus = async (
    listingId: string,
    status: ConnectListingStatus
  ) => {
    try {
      await adminFetch(`/api/v1/connect/admin/listings/${listingId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      emitSittoToast({
        nivel: 'success',
        titulo: `Estado actualizado a ${LISTING_STATUS_LABELS[status]}`,
      });
      await loadAllAdminData();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'No se pudo cambiar el estado',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const handleDeleteDraftListing = async (listingId: string) => {
    try {
      await adminFetch(`/api/v1/connect/admin/listings/${listingId}`, {
        method: 'DELETE',
      });
      emitSittoToast({ nivel: 'info', titulo: 'Borrador eliminado' });
      await loadAllAdminData();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'No se pudo eliminar',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const handleMediaFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !mediaListingId) return;

    setUploadingMedia(true);
    try {
      let uploadFile: File = file;
      let clientSavedPercent = 0;

      // Evitar doble compresión pérdida+pérdida en fotos <= 10 MB; sharp optimiza en alta nitidez en el servidor.
      if (file.size > 10 * 1024 * 1024) {
        const compressed = await compressFileForUpload(file, {
          maxDimension: 2400,
          quality: 0.92,
          maxUploadBytes: 12 * 1024 * 1024,
        });
        uploadFile = compressed.file;
        clientSavedPercent = compressed.savedPercent;
      }

      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('altText', mediaAltText.trim());
      fd.append('isCover', mediaAsCover ? 'true' : 'false');

      const res = await adminFetch<{
        storageBackend: string;
        sizeBytes: number;
        savedPercent?: number;
      }>(`/api/v1/connect/admin/listings/${mediaListingId}/media`, {
        method: 'POST',
        body: fd,
      });

      const effectiveSaved = res.savedPercent ?? clientSavedPercent;
      emitSittoToast({
        nivel: 'success',
        titulo: 'Imagen guardada en alta nitidez',
        mensaje:
          effectiveSaved > 0
            ? `Ahorro ${effectiveSaved}% (${Math.round(res.sizeBytes / 1024)} KB · ${res.storageBackend})`
            : `${Math.round(res.sizeBytes / 1024)} KB · ${res.storageBackend}`,
      });
      setMediaAltText('');
      await loadAllAdminData();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'Error al subir imagen',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSetMediaCover = async (listingId: string, mediaId: string) => {
    try {
      await adminFetch(
        `/api/v1/connect/admin/listings/${listingId}/media/${mediaId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isCover: true }),
        }
      );
      emitSittoToast({ nivel: 'success', titulo: 'Portada actualizada' });
      await loadAllAdminData();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'No se pudo cambiar portada',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const handleDeleteMedia = async (listingId: string, mediaId: string) => {
    try {
      await adminFetch(
        `/api/v1/connect/admin/listings/${listingId}/media/${mediaId}`,
        { method: 'DELETE' }
      );
      emitSittoToast({ nivel: 'info', titulo: 'Imagen eliminada' });
      await loadAllAdminData();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'No se pudo eliminar imagen',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const handleSaveScoringConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scoringConfig) return;
    setSaving(true);
    try {
      const res = await adminFetch<{ config: ConnectScoringConfigDto }>(
        '/api/v1/connect/admin/scoring',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(scoringConfig),
        }
      );
      setScoringConfig(res.config);
      emitSittoToast({
        nivel: 'success',
        titulo: 'Parámetros de scoring guardados',
        mensaje: `Fase activa: ${res.config.activePhase}`,
      });
      await loadAllAdminData();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'No se pudo guardar scoring',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRecalculateScoring = async () => {
    setScoringRecalcPending(true);
    try {
      const res = await adminFetch<{ summary: ConnectScoringRecalcSummaryDto }>(
        '/api/v1/connect/admin/scoring/recalculate',
        { method: 'POST' }
      );
      emitSittoToast({
        nivel: 'success',
        titulo: 'Scoring recalculado',
        mensaje: `${res.summary.evaluatedListings} evaluadas · ${res.summary.popularListings} populares · ${res.summary.lowVisibilityListings} en baja visibilidad.`,
      });
      await loadAllAdminData();
    } catch (err) {
      emitSittoToast({
        nivel: 'error',
        titulo: 'Error al recalcular scoring',
        mensaje: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setScoringRecalcPending(false);
    }
  };

  const selectedMediaListing = useMemo(
    () => listings.find((l) => l.listingId === mediaListingId) ?? listings[0] ?? null,
    [listings, mediaListingId]
  );

  const natureOptions =
    listKind === 'SERVICE' ? CONNECT_SERVICE_NATURES : CONNECT_SPACE_NATURES;

  const navGroups: StudioNavGroup[] = [
    {
      title: 'Consola Local Sitto Connect',
      items: [
        {
          id: 'adm-allies',
          label: 'Aliados verificados',
          active: activeTab === 'ALLIES',
          onClick: () => setActiveTab('ALLIES'),
          badge: alliesPagination.totalCount || allies.length,
          icon: <Users className="w-4 h-4" />,
        },
        {
          id: 'adm-listings',
          label: 'Ofertas y Moderación',
          active: activeTab === 'LISTINGS',
          onClick: () => setActiveTab('LISTINGS'),
          badge: listingsPagination.totalCount || listings.length,
          icon: <Briefcase className="w-4 h-4" />,
        },
        {
          id: 'adm-media',
          label: 'Galería y Medios',
          active: activeTab === 'MEDIA',
          onClick: () => setActiveTab('MEDIA'),
          icon: <ImageIcon className="w-4 h-4" />,
        },
        {
          id: 'adm-scoring',
          label: 'Scoring SC-07/08',
          active: activeTab === 'SCORING',
          onClick: () => setActiveTab('SCORING'),
          icon: <Sliders className="w-4 h-4" />,
        },
        {
          id: 'adm-reports',
          label: 'Reportes',
          active: activeTab === 'REPORTS',
          onClick: () => setActiveTab('REPORTS'),
          badge: reports.filter((r) => r.status === 'OPEN').length,
          icon: <Flag className="w-4 h-4" />,
        },
        {
          id: 'adm-audit',
          label: 'Auditoría',
          active: activeTab === 'AUDIT',
          onClick: () => setActiveTab('AUDIT'),
          badge: auditEntries.length,
          icon: <Activity className="w-4 h-4" />,
        },
      ],
    },
    {
      title: 'Catálogo Público y Global',
      items: [
        {
          id: 'adm-global-console',
          label: 'Panel Global (/admin)',
          href: '/admin',
          icon: <ExternalLink className="w-4 h-4" />,
        },
        {
          id: 'adm-public-catalog',
          label: 'Ver /connect público',
          href: '/connect',
          icon: <ExternalLink className="w-4 h-4" />,
        },
      ],
    },
  ];

  const mobilePrimaryItems: StudioMobileNavItem[] = [
    {
      id: 'mob-allies',
      label: 'Aliados',
      active: activeTab === 'ALLIES',
      onClick: () => setActiveTab('ALLIES'),
      icon: <Users className="w-4 h-4" />,
    },
    {
      id: 'mob-listings',
      label: 'Ofertas',
      active: activeTab === 'LISTINGS',
      onClick: () => setActiveTab('LISTINGS'),
      icon: <Briefcase className="w-4 h-4" />,
    },
    {
      id: 'mob-media',
      label: 'Medios',
      active: activeTab === 'MEDIA',
      onClick: () => setActiveTab('MEDIA'),
      icon: <ImageIcon className="w-4 h-4" />,
    },
    {
      id: 'mob-audit',
      label: 'Auditoría',
      active: activeTab === 'AUDIT',
      onClick: () => setActiveTab('AUDIT'),
      icon: <Activity className="w-4 h-4" />,
    },
  ];

  return (
    <StudioAppShell
      product="CONNECT"
      breadcrumbCurrent="Consola Local Admin"
      navGroups={navGroups}
      mobilePrimaryItems={mobilePrimaryItems}
      disableCommandPalette
      headerActions={
        <button
          type="button"
          onClick={() => void loadAllAdminData()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-[var(--studio-ink)] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Recargar</span>
        </button>
      }
    >
      <div className="space-y-5">
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-[var(--studio-border)]">
          <div>
            <h1 className="sitto-h1 text-[var(--studio-ink)]">
              Administración local de Sitto Connect
            </h1>
            <p className="sitto-body text-[var(--studio-body)] mt-1">
              Alta exclusiva de aliados vinculados a Centro Sitto ID, publicación de servicios/espacios y optimización de imágenes en Supabase Storage.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs font-medium text-[var(--studio-ink)] shrink-0">
            <Lock className="w-3.5 h-3.5 text-[#6E8B14]" />
            <span>Entorno local autorizado</span>
          </span>
        </header>

        {authBlocked ? (
          <section className="max-w-lg mx-auto rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-[#6E8B14] shrink-0 mt-0.5" />
              <div>
                <h2 className="sitto-h2 text-[var(--studio-ink)]">
                  Autorización requerida
                </h2>
                <p className="text-xs text-[var(--studio-body)] mt-1">
                  {authBlocked}
                </p>
              </div>
            </div>

            <form onSubmit={handleUnlockWithKey} className="space-y-2.5">
              <label
                htmlFor="admin-local-key"
                className="block text-xs font-semibold text-[var(--studio-ink)]"
              >
                Clave local de consola (SITTO_CONNECT_ADMIN_KEY)
              </label>
              <div className="flex gap-2">
                <input
                  id="admin-local-key"
                  type="password"
                  value={adminKeyInput}
                  onChange={(e) => setAdminKeyInput(e.target.value)}
                  placeholder="Ingresá la clave configurada en .env.local"
                  className="flex-1 h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] focus:outline-none focus:border-[#6E8B14]"
                />
                <button
                  type="submit"
                  className="h-9 px-3.5 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Desbloquear</span>
                </button>
              </div>
            </form>

            <div className="pt-3 border-t border-[var(--studio-border)] flex items-center justify-between text-xs">
              <span className="text-[var(--studio-muted)]">
                O iniciá sesión con una cuenta PLATFORM_ADMIN:
              </span>
              <Link
                href="/acceso?next=%2Fconnect%2Fadmin"
                className="font-semibold text-[#6E8B14] dark:text-[#B4D927] hover:underline"
              >
                Ir a Sitto ID
              </Link>
            </div>
          </section>
        ) : (
          <>
            {/* Tab Bar */}
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'ALLIES', label: `Aliados (${alliesPagination.totalCount || allies.length})` },
                  { id: 'LISTINGS', label: `Ofertas (${listingsPagination.totalCount || listings.length})` },
                  { id: 'MEDIA', label: 'Galería y Medios' },
                  { id: 'SCORING', label: 'Scoring SC-07/08' },
                  { id: 'REPORTS', label: `Reportes (${reports.length})` },
                  { id: 'AUDIT', label: `Auditoría (${auditEntries.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold tabular-nums transition-colors ${
                    activeTab === tab.id
                      ? 'border-[#6E8B14] bg-[#6E8B14] text-white'
                      : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {loading && (
              <p className="text-xs text-[var(--studio-muted)]">
                Sincronizando consola local...
              </p>
            )}

            {/* TAB 1: ALIADOS */}
            {activeTab === 'ALLIES' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <form
                  noValidate
                  onSubmit={handleSaveAlly}
                  className="lg:col-span-5 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="sitto-h2 text-[var(--studio-ink)]">
                      {editingAllyId ? 'Editar aliado' : 'Registrar nuevo aliado'}
                    </h2>
                    {editingAllyId && (
                      <button
                        type="button"
                        onClick={resetAllyForm}
                        className="text-xs text-[var(--studio-muted)] hover:underline"
                      >
                        Cancelar edición
                      </button>
                    )}
                  </div>

                  {/* Segmentación por categorías del formulario de aliado */}
                  <div
                    role="tablist"
                    aria-label="Categorías del formulario de aliado"
                    className="grid grid-cols-3 gap-1 p-1 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)]"
                  >
                    {(
                      [
                        { id: 'IDENTITY', label: 'Identidad' },
                        { id: 'CONTACT', label: 'Contacto' },
                        { id: 'COMMERCIAL', label: 'Comisión' },
                      ] as Array<{ id: AllyFormCategory; label: string }>
                    ).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        role="tab"
                        aria-selected={allyFormCat === cat.id}
                        onClick={() => setAllyFormCat(cat.id)}
                        className={`h-7 px-2 rounded-md text-[11px] font-semibold transition-colors ${
                          allyFormCat === cat.id
                            ? 'bg-[#6E8B14] text-white'
                            : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  {allyFormCat === 'IDENTITY' && (
                    <div className="space-y-3">
                      {/* Buscador Centro ID */}
                      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-2.5 space-y-2">
                        <label
                          htmlFor="adm-lookup-id"
                          className="block text-[11px] font-semibold text-[var(--studio-body)]"
                        >
                          Buscar cuenta en Centro Sitto ID (@handle, correo o UUID)
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            id="adm-lookup-id"
                            type="text"
                            value={lookupQuery}
                            onChange={(e) => setLookupQuery(e.target.value)}
                            placeholder="Ej. @estudio.py o correo..."
                            className="flex-1 h-8 px-2.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                          />
                          <button
                            type="button"
                            disabled={lookupPending}
                            onClick={() => void handleLookupAccount()}
                            className="h-8 px-2.5 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs font-semibold text-[var(--studio-ink)] hover:border-[#6E8B14]"
                          >
                            <Search className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {lookupResults.length > 0 && (
                          <ul className="space-y-1 max-h-32 overflow-y-auto">
                            {lookupResults.map((acc) => (
                              <li key={acc.sittoAccountId}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAllyOwnerId(acc.handle);
                                    setLookupResults([]);
                                  }}
                                  className="w-full text-left px-2 py-1 rounded-md hover:bg-[var(--studio-elevated)] text-xs flex items-center justify-between gap-2"
                                >
                                  <span className="truncate font-medium text-[var(--studio-ink)]">
                                    {acc.fullName} (@{acc.handle})
                                  </span>
                                  <span className="text-[10px] font-mono text-[var(--studio-muted)]">
                                    {acc.status}
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="adm-ally-owner"
                          className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                        >
                          Cuenta Centro Sitto ID vinculada *
                        </label>
                        <input
                          id="adm-ally-owner"
                          required
                          type="text"
                          value={allyOwnerId}
                          onChange={(e) => setAllyOwnerId(e.target.value)}
                          placeholder="@handle, email o UUID"
                          className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs font-mono text-[var(--studio-ink)]"
                        />
                      </div>

                      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)]/55 p-3 space-y-2.5">
                        <p className="text-[11px] font-semibold text-[var(--studio-ink)]">
                          2. Perfil comercial público
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label
                              htmlFor="adm-ally-name"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Nombre comercial *
                            </label>
                            <input
                              id="adm-ally-name"
                              required
                              type="text"
                              value={allyDisplayName}
                              onChange={(e) => setAllyDisplayName(e.target.value)}
                              className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="adm-ally-legal"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Razón social
                            </label>
                            <input
                              id="adm-ally-legal"
                              type="text"
                              value={allyLegalName}
                              onChange={(e) => setAllyLegalName(e.target.value)}
                              className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            />
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="adm-ally-bio"
                            className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                          >
                            Biografía pública
                          </label>
                          <textarea
                            id="adm-ally-bio"
                            rows={2}
                            value={allyBio}
                            onChange={(e) => setAllyBio(e.target.value)}
                            className="w-full p-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {allyFormCat === 'CONTACT' && (
                    <div className="space-y-3">
                      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)]/55 p-3 space-y-2.5">
                        <p className="text-[11px] font-semibold text-[var(--studio-ink)]">
                          1. Canales privados protegidos
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label
                              htmlFor="adm-ally-wa"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              WhatsApp privado (E.164)
                            </label>
                            <input
                              id="adm-ally-wa"
                              type="text"
                              value={allyWhatsapp}
                              onChange={(e) => setAllyWhatsapp(e.target.value)}
                              placeholder="+595981000000"
                              className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)] tabular-nums"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="adm-ally-mail"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Correo privado
                            </label>
                            <input
                              id="adm-ally-mail"
                              type="email"
                              value={allyEmail}
                              onChange={(e) => setAllyEmail(e.target.value)}
                              placeholder="contacto@aliado.com.py"
                              className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)]/55 p-3 space-y-2.5">
                        <p className="text-[11px] font-semibold text-[var(--studio-ink)]">
                          2. Ubicación y enlaces públicos
                        </p>
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label
                              htmlFor="adm-ally-city"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Ciudad
                            </label>
                            <input
                              id="adm-ally-city"
                              type="text"
                              value={allyCity}
                              onChange={(e) => setAllyCity(e.target.value)}
                              className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="adm-ally-zone"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Zona
                            </label>
                            <input
                              id="adm-ally-zone"
                              type="text"
                              value={allyZone}
                              onChange={(e) => setAllyZone(e.target.value)}
                              className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label
                              htmlFor="adm-ally-slug"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Slug público (opcional)
                            </label>
                            <input
                              id="adm-ally-slug"
                              type="text"
                              value={allySlug}
                              onChange={(e) => setAllySlug(e.target.value)}
                              placeholder="estudio-guarani"
                              className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs font-mono text-[var(--studio-ink)]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="adm-ally-web"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Sitio web (opcional)
                            </label>
                            <input
                              id="adm-ally-web"
                              type="url"
                              value={allyWebsite}
                              onChange={(e) => setAllyWebsite(e.target.value)}
                              placeholder="https://..."
                              className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {allyFormCat === 'COMMERCIAL' && (
                    <div className="space-y-3">
                      {/* Acuerdo comercial de comisión por cliente atendido */}
                      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-2.5 space-y-2">
                        <p className="text-[11px] font-semibold text-[var(--studio-ink)]">
                          Acuerdo de comisión por cliente atendido
                        </p>
                        <select
                          aria-label="Modelo de comisión del aliado"
                          value={allyCommModel}
                          onChange={(e) =>
                            setAllyCommModel(e.target.value as ConnectCommissionModel)
                          }
                          className="w-full h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                        >
                          {(
                            Object.keys(
                              CONNECT_COMMISSION_MODEL_LABELS
                            ) as ConnectCommissionModel[]
                          ).map((m) => (
                            <option key={m} value={m}>
                              {CONNECT_COMMISSION_MODEL_LABELS[m]}
                            </option>
                          ))}
                        </select>

                        <div className="grid grid-cols-3 gap-2">
                          {(allyCommModel === 'PERCENTAGE_PER_CLIENT' ||
                            allyCommModel === 'HYBRID_PER_CLIENT') && (
                            <div>
                              <label
                                htmlFor="adm-ally-comm-pct"
                                className="block text-[10px] text-[var(--studio-muted)] mb-0.5"
                              >
                                Comisión (%)
                              </label>
                              <input
                                id="adm-ally-comm-pct"
                                type="number"
                                min={0}
                                max={100}
                                step="0.5"
                                value={allyCommPct}
                                onChange={(e) => setAllyCommPct(e.target.value)}
                                className="w-full h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs tabular-nums text-[var(--studio-ink)]"
                              />
                            </div>
                          )}
                          {(allyCommModel === 'FIXED_PER_CLIENT' ||
                            allyCommModel === 'HYBRID_PER_CLIENT') && (
                            <>
                              <div>
                                <label
                                  htmlFor="adm-ally-comm-fixed"
                                  className="block text-[10px] text-[var(--studio-muted)] mb-0.5"
                                >
                                  Monto fijo
                                </label>
                                <input
                                  id="adm-ally-comm-fixed"
                                  type="number"
                                  min={0}
                                  value={allyCommFixed}
                                  onChange={(e) => setAllyCommFixed(e.target.value)}
                                  className="w-full h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs tabular-nums text-[var(--studio-ink)]"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor="adm-ally-comm-currency"
                                  className="block text-[10px] text-[var(--studio-muted)] mb-0.5"
                                >
                                  Moneda
                                </label>
                                <select
                                  id="adm-ally-comm-currency"
                                  value={allyCommCurrency}
                                  onChange={(e) =>
                                    setAllyCommCurrency(e.target.value as ConnectCurrency)
                                  }
                                  className="w-full h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                                >
                                  <option value="PYG">PYG</option>
                                  <option value="USD">USD</option>
                                </select>
                              </div>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <label className="inline-flex items-center gap-2 text-[var(--studio-ink)]">
                          <input
                            type="checkbox"
                            checked={allyVerifiedBadge}
                            onChange={(e) => setAllyVerifiedBadge(e.target.checked)}
                          />
                          <span>Sello Verificado Sitto</span>
                        </label>
                        <select
                          aria-label="Estado del aliado"
                          value={allyStatus}
                          onChange={(e) =>
                            setAllyStatus(e.target.value as 'ACTIVE' | 'SUSPENDED')
                          }
                          className="h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="SUSPENDED">SUSPENDED</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1">
                    {allyFormCat !== 'IDENTITY' ? (
                      <button
                        type="button"
                        onClick={() =>
                          setAllyFormCat(
                            allyFormCat === 'COMMERCIAL' ? 'CONTACT' : 'IDENTITY'
                          )
                        }
                        className="h-8 px-3 rounded-lg border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)]"
                      >
                        Anterior
                      </button>
                    ) : (
                      <span />
                    )}
                    {allyFormCat !== 'COMMERCIAL' && (
                      <button
                        type="button"
                        onClick={() =>
                          setAllyFormCat(
                            allyFormCat === 'IDENTITY' ? 'CONTACT' : 'COMMERCIAL'
                          )
                        }
                        className="h-8 px-3 rounded-lg border border-[var(--studio-border)] text-xs font-semibold text-[#495F08] dark:text-[#B4D927] hover:border-[#6E8B14]"
                      >
                        Siguiente categoría
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full h-9 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{editingAllyId ? 'Guardar cambios' : 'Crear aliado'}</span>
                  </button>
                </form>

                <div className="lg:col-span-7 space-y-3">
                  {/* Barra de filtros paginados desde backend */}
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="search"
                      aria-label="Buscar aliados por nombre, usuario o ciudad"
                      value={allySearchFilter}
                      onChange={(e) => setAllySearchFilter(e.target.value)}
                      placeholder="Buscar aliado, @usuario o ciudad..."
                      className="flex-1 min-w-[180px] h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                    />
                    <select
                      aria-label="Filtrar por estado de aliado"
                      value={allyStatusFilter}
                      onChange={(e) => setAllyStatusFilter(e.target.value)}
                      className="h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                    >
                      <option value="">Todos los estados</option>
                      <option value="ACTIVE">Activos</option>
                      <option value="SUSPENDED">Suspendidos</option>
                    </select>
                    <select
                      aria-label="Filtrar por modelo de comisión"
                      value={allyCommFilter}
                      onChange={(e) => setAllyCommFilter(e.target.value)}
                      className="h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                    >
                      <option value="">Todas las comisiones</option>
                      {(
                        Object.keys(
                          CONNECT_COMMISSION_MODEL_LABELS
                        ) as ConnectCommissionModel[]
                      ).map((m) => (
                        <option key={m} value={m}>
                          {CONNECT_COMMISSION_MODEL_LABELS[m]}
                        </option>
                      ))}
                    </select>
                  </div>

                  {allies.length === 0 ? (
                    <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 text-center text-xs text-[var(--studio-muted)]">
                      {alliesLoading
                        ? 'Cargando aliados...'
                        : 'No hay aliados para los filtros actuales.'}
                    </div>
                  ) : (
                    allies.map((a) => (
                      <div
                        key={a.allyId}
                        className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--studio-ink)] flex items-center gap-1">
                              {a.displayName}
                              {a.verifiedBadge && (
                                <BadgeCheck className="w-3.5 h-3.5 text-[#6E8B14]" />
                              )}
                            </span>
                            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full border border-[var(--studio-border)] text-[var(--studio-body)]">
                              @{a.ownerHandle}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                                a.status === 'ACTIVE'
                                  ? 'bg-[#6E8B14]/15 text-[#6E8B14] dark:text-[#B4D927]'
                                  : 'bg-red-500/15 text-red-600 dark:text-red-300'
                              }`}
                            >
                              {a.status}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--studio-muted)] tabular-nums">
                            {a.city} · {a.whatsappE164 || 'Sin WA'} ·{' '}
                            {a.contactEmail || 'Sin email'} · {a.listingsCount}{' '}
                            oferta(s) ·{' '}
                            <span className="font-semibold text-[#495F08] dark:text-[#B4D927]">
                              {formatCommissionRuleShort({
                                model: a.commissionModel,
                                pct: a.commissionPct,
                                fixedAmount: a.commissionFixedAmount,
                                currency: a.commissionCurrency,
                              })}
                            </span>
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              handleEditAlly(a);
                              setAllyFormCat('IDENTITY');
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-[var(--studio-border)] hover:border-[#6E8B14] text-xs font-semibold text-[var(--studio-ink)]"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setListAllyId(a.allyId);
                              setListingFormCat('IDENTITY');
                              setActiveTab('LISTINGS');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] text-xs font-semibold text-white"
                          >
                            + Oferta
                          </button>
                        </div>
                      </div>
                    ))
                  )}

                  <ConnectPaginationControls
                    pagination={alliesPagination}
                    loadedCount={allies.length}
                    mode={alliesPageMode}
                    loading={alliesLoading}
                    itemLabel="aliados"
                    onModeChange={(nextMode) => {
                      setAlliesPageMode(nextMode);
                      setAlliesOffset(0);
                      void fetchAlliesPage({ nextOffset: 0, append: false });
                    }}
                    onPageChange={(nextPage) => {
                      const nextOffset = (nextPage - 1) * alliesLimit;
                      setAlliesOffset(nextOffset);
                      void fetchAlliesPage({ nextOffset, append: false });
                    }}
                    onLoadMore={() => {
                      const nextOffset = allies.length;
                      setAlliesOffset(nextOffset);
                      void fetchAlliesPage({ nextOffset, append: true });
                    }}
                    onLimitChange={(nextLimit) => {
                      setAlliesLimit(nextLimit);
                      setAlliesOffset(0);
                      void fetchAlliesPage({
                        nextLimit,
                        nextOffset: 0,
                        append: false,
                      });
                    }}
                  />
                </div>
              </div>
            )}

            {/* TAB 2: OFERTAS */}
            {activeTab === 'LISTINGS' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <form
                  noValidate
                  onSubmit={handleSaveListing}
                  className="lg:col-span-5 rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="sitto-h2 text-[var(--studio-ink)]">
                      {editingListingId ? 'Editar oferta' : 'Nueva oferta en catálogo'}
                    </h2>
                    {editingListingId && (
                      <button
                        type="button"
                        onClick={() => {
                          resetListingForm();
                          setEditingListingAllyInfo(null);
                        }}
                        className="text-xs text-[var(--studio-muted)] hover:underline"
                      >
                        Cancelar edición
                      </button>
                    )}
                  </div>

                  {/* Segmentación por categorías del formulario de oferta */}
                  <div
                    role="tablist"
                    aria-label="Categorías del formulario de oferta"
                    className="grid grid-cols-3 gap-1 p-1 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)]"
                  >
                    {(
                      [
                        { id: 'IDENTITY', label: 'General y Tipo' },
                        { id: 'PRICING_SPECS', label: 'Tarifa y Ficha' },
                        { id: 'LOCATION_COMM', label: 'Ubicación / Com.' },
                      ] as Array<{ id: ListingFormCategory; label: string }>
                    ).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        role="tab"
                        aria-selected={listingFormCat === cat.id}
                        onClick={() => setListingFormCat(cat.id)}
                        className={`h-7 px-2 rounded-md text-[11px] font-semibold transition-colors ${
                          listingFormCat === cat.id
                            ? 'bg-[#6E8B14] text-white'
                            : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  {listingFormCat === 'IDENTITY' && (
                    <div className="space-y-3">
                      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)]/55 p-3 space-y-2.5">
                        <p className="text-[11px] font-semibold text-[var(--studio-ink)]">
                          1. Aliado y clasificación
                        </p>
                        <div>
                          <label
                            htmlFor="adm-list-ally"
                            className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                          >
                            Aliado responsable *
                          </label>
                          <select
                            id="adm-list-ally"
                            required
                            value={listAllyId}
                            onChange={(e) => setListAllyId(e.target.value)}
                            className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                          >
                            <option value="">Seleccioná un aliado</option>
                            {editingListingAllyInfo &&
                              !allies.some(
                                (a) => a.allyId === editingListingAllyInfo.allyId
                              ) && (
                                <option value={editingListingAllyInfo.allyId}>
                                  {editingListingAllyInfo.label}
                                </option>
                              )}
                            {allies.map((a) => (
                              <option key={a.allyId} value={a.allyId}>
                                {a.displayName} (@{a.ownerHandle})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleKindChange('SERVICE')}
                            className={`h-9 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                              listKind === 'SERVICE'
                                ? 'border-[#6E8B14] bg-[#6E8B14]/15 text-[#6E8B14] dark:text-[#B4D927]'
                                : 'border-[var(--studio-border)] text-[var(--studio-body)]'
                            }`}
                          >
                            <Briefcase className="w-3.5 h-3.5" />
                            <span>SERVICE</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleKindChange('SPACE')}
                            className={`h-9 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                              listKind === 'SPACE'
                                ? 'border-[#6E8B14] bg-[#6E8B14]/15 text-[#6E8B14] dark:text-[#B4D927]'
                                : 'border-[var(--studio-border)] text-[var(--studio-body)]'
                            }`}
                          >
                            <Building2 className="w-3.5 h-3.5" />
                            <span>SPACE</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label
                              htmlFor="adm-list-nature"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Naturaleza *
                            </label>
                            <select
                              id="adm-list-nature"
                              value={listNature}
                              onChange={(e) => setListNature(e.target.value)}
                              className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            >
                              {natureOptions.map((n) => (
                                <option key={n.id} value={n.id}>
                                  {n.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label
                              htmlFor="adm-list-category"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Categoría
                            </label>
                            <input
                              id="adm-list-category"
                              type="text"
                              value={listCategory}
                              onChange={(e) => setListCategory(e.target.value)}
                              className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)]/55 p-3 space-y-2.5">
                        <p className="text-[11px] font-semibold text-[var(--studio-ink)]">
                          2. Contenido público y SEO
                        </p>
                        <div>
                          <label
                            htmlFor="adm-list-title"
                            className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                          >
                            Título público *
                          </label>
                          <input
                            id="adm-list-title"
                            required
                            type="text"
                            value={listTitle}
                            onChange={(e) => setListTitle(e.target.value)}
                            className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="adm-list-slug"
                            className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                          >
                            Slug URL (opcional, auto-generado)
                          </label>
                          <input
                            id="adm-list-slug"
                            type="text"
                            value={listSlug}
                            onChange={(e) => setListSlug(e.target.value)}
                            placeholder="asesoria-tributaria-villa-morra"
                            className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs font-mono text-[var(--studio-ink)]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="adm-list-summary"
                            className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                          >
                            Resumen corto (tarjeta y Open Graph)
                          </label>
                          <input
                            id="adm-list-summary"
                            type="text"
                            maxLength={280}
                            value={listSummary}
                            onChange={(e) => setListSummary(e.target.value)}
                            className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="adm-list-desc"
                            className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                          >
                            Descripción completa
                          </label>
                          <textarea
                            id="adm-list-desc"
                            rows={3}
                            value={listDescription}
                            onChange={(e) => setListDescription(e.target.value)}
                            className="w-full p-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {listingFormCat === 'PRICING_SPECS' && (
                    <div className="space-y-3">
                      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)]/55 p-3 space-y-2.5">
                        <p className="text-[11px] font-semibold text-[var(--studio-ink)]">
                          1. Estructura de tarifa
                        </p>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label
                              htmlFor="adm-list-currency"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Moneda
                            </label>
                            <select
                              id="adm-list-currency"
                              value={listCurrency}
                              onChange={(e) =>
                                setListCurrency(e.target.value as ConnectCurrency)
                              }
                              className="w-full h-9 px-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            >
                              <option value="PYG">PYG</option>
                              <option value="USD">USD</option>
                            </select>
                          </div>
                          <div>
                            <label
                              htmlFor="adm-list-price"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Tarifa
                            </label>
                            <input
                              id="adm-list-price"
                              type="number"
                              min={0}
                              value={listPriceAmount}
                              onChange={(e) => setListPriceAmount(e.target.value)}
                              className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="adm-list-unit"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Unidad
                            </label>
                            <select
                              id="adm-list-unit"
                              value={listPriceUnit}
                              onChange={(e) =>
                                setListPriceUnit(e.target.value as ConnectPriceUnit)
                              }
                              className="w-full h-9 px-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            >
                              <option value="HORA">HORA</option>
                              <option value="DIA">DIA</option>
                              <option value="MES">MES</option>
                              <option value="PROYECTO">PROYECTO</option>
                              <option value="CONSULTAR">CONSULTAR</option>
                            </select>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)]/55 p-3 space-y-2.5">
                        <p className="text-[11px] font-semibold text-[var(--studio-ink)]">
                          2. Requisitos, condiciones e incluidos
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <textarea
                            aria-label="Requisitos (uno por línea)"
                            rows={2}
                            value={listRequirements}
                            onChange={(e) => setListRequirements(e.target.value)}
                            placeholder="Requisitos (1 por línea)"
                            className="p-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[11px] text-[var(--studio-ink)]"
                          />
                          <textarea
                            aria-label="Condiciones (una por línea)"
                            rows={2}
                            value={listConditions}
                            onChange={(e) => setListConditions(e.target.value)}
                            placeholder="Condiciones (1 por línea)"
                            className="p-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[11px] text-[var(--studio-ink)]"
                          />
                          <textarea
                            aria-label="Amenidades o incluidos (uno por línea)"
                            rows={2}
                            value={listAmenities}
                            onChange={(e) => setListAmenities(e.target.value)}
                            placeholder="Amenidades / Incluye"
                            className="p-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-[11px] text-[var(--studio-ink)]"
                          />
                        </div>
                      </div>

                      {/* Specs Estructurados SC-04 */}
                      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--studio-ink)]">
                          <span>
                            {listKind === 'SERVICE'
                              ? 'Ficha técnica de Servicio'
                              : 'Ficha operativa de Espacio'}
                          </span>
                          <label className="inline-flex items-center gap-1 font-normal">
                            <input
                              type="checkbox"
                              checked={specIvaIncluded}
                              onChange={(e) => setSpecIvaIncluded(e.target.checked)}
                            />
                            <span>IVA incluido</span>
                          </label>
                        </div>
                        {listKind === 'SERVICE' ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <input
                                aria-label="Cobertura"
                                type="text"
                                value={specCoverage}
                                onChange={(e) => setSpecCoverage(e.target.value)}
                                placeholder="Cobertura (ej. Nacional)"
                                className="h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                              />
                              <input
                                aria-label="Tiempo de respuesta"
                                type="text"
                                value={specResponseTime}
                                onChange={(e) => setSpecResponseTime(e.target.value)}
                                placeholder="Respuesta (< 24 hs)"
                                className="h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                              />
                              <input
                                aria-label="Duración estimada"
                                type="text"
                                value={specDuration}
                                onChange={(e) => setSpecDuration(e.target.value)}
                                placeholder="Duración (ej. 10-15 días)"
                                className="h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                              />
                            </div>
                            <textarea
                              aria-label="Exclusiones (una por línea)"
                              rows={2}
                              value={specExclusions}
                              onChange={(e) => setSpecExclusions(e.target.value)}
                              placeholder="Qué NO incluye la tarifa (1 por línea, opcional)"
                              className="w-full p-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-[11px] text-[var(--studio-ink)]"
                            />
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              aria-label="Modo del espacio"
                              type="text"
                              value={specSpaceMode}
                              onChange={(e) => setSpecSpaceMode(e.target.value)}
                              placeholder="Modo (ej. Hot Desk / Sala)"
                              className="h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                            />
                            <input
                              aria-label="Horarios"
                              type="text"
                              value={specSchedule}
                              onChange={(e) => setSpecSchedule(e.target.value)}
                              placeholder="Lun-Vie 08:00-19:00"
                              className="h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                            />
                            <input
                              aria-label="Wi-Fi Mbps"
                              type="number"
                              min={1}
                              value={specWifiMbps}
                              onChange={(e) => setSpecWifiMbps(e.target.value)}
                              placeholder="Wi-Fi Mbps (ej. 500)"
                              className="h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs tabular-nums text-[var(--studio-ink)]"
                            />
                            <input
                              aria-label="Consumo mínimo Gs."
                              type="number"
                              min={0}
                              value={specMinConsumption}
                              onChange={(e) => setSpecMinConsumption(e.target.value)}
                              placeholder="Consumo mínimo Gs. (opcional)"
                              className="h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs tabular-nums text-[var(--studio-ink)]"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {listingFormCat === 'LOCATION_COMM' && (
                    <div className="space-y-3">
                      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)]/55 p-3 space-y-2.5">
                        <p className="text-[11px] font-semibold text-[var(--studio-ink)]">
                          1. Cobertura y geolocalización
                        </p>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label
                              htmlFor="adm-list-cov"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Modalidad
                            </label>
                            <select
                              id="adm-list-cov"
                              value={listCoverage}
                              onChange={(e) =>
                                setListCoverage(e.target.value as ConnectCoverageMode)
                              }
                              className="w-full h-9 px-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            >
                              <option value="IN_PERSON">Presencial</option>
                              <option value="HYBRID">Híbrido</option>
                              <option value="REMOTE">Remoto</option>
                            </select>
                          </div>
                          <div>
                            <label
                              htmlFor="adm-list-city"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Ciudad
                            </label>
                            <input
                              id="adm-list-city"
                              type="text"
                              value={listCity}
                              onChange={(e) => setListCity(e.target.value)}
                              className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="adm-list-cap"
                              className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                            >
                              Capacidad
                            </label>
                            <input
                              id="adm-list-cap"
                              type="number"
                              min={1}
                              value={listCapacity}
                              onChange={(e) => setListCapacity(e.target.value)}
                              placeholder="-"
                              className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                            />
                          </div>
                        </div>

                        {/* Coordenadas rápidas OpenFreeMap */}
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap gap-1">
                            {PRESET_COORDS.map((preset) => (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => {
                                  setListCity(preset.city);
                                  setListZone(preset.zone);
                                  setListLat(String(preset.lat));
                                  setListLng(String(preset.lng));
                                }}
                                className="px-2 py-0.5 rounded-md border border-[var(--studio-border)] text-[10.5px] text-[var(--studio-body)] hover:border-[#6E8B14]"
                              >
                                <MapPin className="w-2.5 h-2.5 inline mr-0.5 text-[#6E8B14]" />
                                {preset.label}
                              </button>
                            ))}
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <input
                              aria-label="Zona o barrio"
                              type="text"
                              value={listZone}
                              onChange={(e) => setListZone(e.target.value)}
                              placeholder="Zona"
                              className="h-8 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                            />
                            <input
                              aria-label="Latitud"
                              type="text"
                              value={listLat}
                              onChange={(e) => setListLat(e.target.value)}
                              placeholder="Lat (-25.28)"
                              className="h-8 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                            />
                            <input
                              aria-label="Longitud"
                              type="text"
                              value={listLng}
                              onChange={(e) => setListLng(e.target.value)}
                              placeholder="Lng (-57.58)"
                              className="h-8 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                            />
                          </div>
                          <input
                            aria-label="Dirección exacta"
                            type="text"
                            value={listAddress}
                            onChange={(e) => setListAddress(e.target.value)}
                            placeholder="Dirección física (ej. Av. España 1234)"
                            className="w-full h-8 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                          />
                        </div>
                      </div>

                      {/* Comisión específica por oferta (override opcional sobre el aliado) */}
                      <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] p-2.5 space-y-2">
                        <p className="text-[11px] font-semibold text-[var(--studio-ink)]">
                          Comisión por cliente atendido (opcional)
                        </p>
                        <select
                          aria-label="Comisión específica de la oferta"
                          value={listCommMode}
                          onChange={(e) =>
                            setListCommMode(
                              e.target.value as 'INHERIT' | ConnectCommissionModel
                            )
                          }
                          className="w-full h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                        >
                          <option value="INHERIT">
                            Heredar acuerdo comercial del aliado
                          </option>
                          {(
                            Object.keys(
                              CONNECT_COMMISSION_MODEL_LABELS
                            ) as ConnectCommissionModel[]
                          ).map((m) => (
                            <option key={m} value={m}>
                              {CONNECT_COMMISSION_MODEL_LABELS[m]}
                            </option>
                          ))}
                        </select>

                        {listCommMode !== 'INHERIT' && listCommMode !== 'NONE' && (
                          <div className="grid grid-cols-2 gap-2">
                            {(listCommMode === 'PERCENTAGE_PER_CLIENT' ||
                              listCommMode === 'HYBRID_PER_CLIENT') && (
                              <div>
                                <label
                                  htmlFor="adm-list-comm-pct"
                                  className="block text-[10px] text-[var(--studio-muted)] mb-0.5"
                                >
                                  Porcentaje (%)
                                </label>
                                <input
                                  id="adm-list-comm-pct"
                                  type="number"
                                  min={0}
                                  max={100}
                                  step="0.5"
                                  value={listCommPct}
                                  onChange={(e) => setListCommPct(e.target.value)}
                                  className="w-full h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs tabular-nums text-[var(--studio-ink)]"
                                />
                              </div>
                            )}
                            {(listCommMode === 'FIXED_PER_CLIENT' ||
                              listCommMode === 'HYBRID_PER_CLIENT') && (
                              <div>
                                <label
                                  htmlFor="adm-list-comm-fixed"
                                  className="block text-[10px] text-[var(--studio-muted)] mb-0.5"
                                >
                                  Monto fijo / cliente
                                </label>
                                <input
                                  id="adm-list-comm-fixed"
                                  type="number"
                                  min={0}
                                  value={listCommFixed}
                                  onChange={(e) => setListCommFixed(e.target.value)}
                                  className="w-full h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs tabular-nums text-[var(--studio-ink)]"
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs">
                        <label className="inline-flex items-center gap-1.5 text-[var(--studio-ink)]">
                          <input
                            type="checkbox"
                            checked={listPopular}
                            onChange={(e) => setListPopular(e.target.checked)}
                          />
                          <span>Destacar popular</span>
                        </label>
                        <select
                          aria-label="Estado inicial de la oferta"
                          value={listStatus}
                          onChange={(e) =>
                            setListStatus(e.target.value as ConnectListingStatus)
                          }
                          className="h-8 px-2 rounded-md border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                        >
                          <option value="DRAFT">Borrador</option>
                          <option value="PUBLISHED">Publicado</option>
                          <option value="LOW_VISIBILITY">Baja visibilidad</option>
                          <option value="PAUSED">Pausado</option>
                          <option value="ARCHIVED">Archivado</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1">
                    {listingFormCat !== 'IDENTITY' ? (
                      <button
                        type="button"
                        onClick={() =>
                          setListingFormCat(
                            listingFormCat === 'LOCATION_COMM'
                              ? 'PRICING_SPECS'
                              : 'IDENTITY'
                          )
                        }
                        className="h-8 px-3 rounded-lg border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-body)] hover:text-[var(--studio-ink)]"
                      >
                        Anterior
                      </button>
                    ) : (
                      <span />
                    )}
                    {listingFormCat !== 'LOCATION_COMM' && (
                      <button
                        type="button"
                        onClick={() =>
                          setListingFormCat(
                            listingFormCat === 'IDENTITY'
                              ? 'PRICING_SPECS'
                              : 'LOCATION_COMM'
                          )
                        }
                        className="h-8 px-3 rounded-lg border border-[var(--studio-border)] text-xs font-semibold text-[#495F08] dark:text-[#B4D927] hover:border-[#6E8B14]"
                      >
                        Siguiente categoría
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full h-9 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] disabled:opacity-60 text-xs font-semibold text-white"
                  >
                    {editingListingId ? 'Guardar cambios de oferta' : 'Crear oferta'}
                  </button>
                </form>

                {/* Listado de ofertas con filtros backend y paginación */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="search"
                      aria-label="Filtrar ofertas por título, slug o aliado"
                      value={listingSearch}
                      onChange={(e) => setListingSearch(e.target.value)}
                      placeholder="Filtrar ofertas por título, slug o aliado..."
                      className="flex-1 min-w-[180px] h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                    />
                    <select
                      aria-label="Filtrar por tipo de oferta"
                      value={listingKindFilter}
                      onChange={(e) => {
                        setListingKindFilter(
                          e.target.value as '' | ConnectListingKind
                        );
                        setListingNatureFilter('');
                      }}
                      className="h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                    >
                      <option value="">Todos los tipos</option>
                      <option value="SERVICE">Servicios</option>
                      <option value="SPACE">Espacios</option>
                    </select>
                    <select
                      aria-label="Filtrar por naturaleza"
                      value={listingNatureFilter}
                      onChange={(e) => setListingNatureFilter(e.target.value)}
                      className="h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                    >
                      <option value="">Todas las categorías</option>
                      {(listingKindFilter === 'SPACE'
                        ? CONNECT_SPACE_NATURES
                        : listingKindFilter === 'SERVICE'
                          ? CONNECT_SERVICE_NATURES
                          : [...CONNECT_SERVICE_NATURES, ...CONNECT_SPACE_NATURES]
                      ).map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Filtrar por estado"
                      value={listingStatusFilter}
                      onChange={(e) => setListingStatusFilter(e.target.value)}
                      className="h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs text-[var(--studio-ink)]"
                    >
                      <option value="">Todos los estados</option>
                      <option value="DRAFT">Borrador</option>
                      <option value="PUBLISHED">Publicado</option>
                      <option value="LOW_VISIBILITY">Baja visibilidad</option>
                      <option value="PAUSED">Pausado</option>
                      <option value="ARCHIVED">Archivado</option>
                    </select>
                  </div>

                  {listings.length === 0 ? (
                    <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 text-center text-xs text-[var(--studio-muted)]">
                      {listingsLoading
                        ? 'Cargando ofertas...'
                        : 'No hay ofertas para los filtros actuales.'}
                    </div>
                  ) : (
                    listings.map((l) => (
                      <div
                        key={l.listingId}
                        className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3.5 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="font-mono px-2 py-0.5 rounded-full border border-[var(--studio-border)] text-[var(--studio-ink)]">
                                {l.listingKind} · {l.natureLabel}
                              </span>
                              <span
                                className={`font-semibold px-2 py-0.5 rounded-full ${
                                  l.status === 'PUBLISHED'
                                    ? 'bg-[#6E8B14]/15 text-[#6E8B14] dark:text-[#B4D927]'
                                    : 'bg-[var(--studio-elevated)] text-[var(--studio-body)]'
                                }`}
                              >
                                {LISTING_STATUS_LABELS[l.status]}
                              </span>
                              <span className="text-[var(--studio-muted)] tabular-nums">
                                {l.media.length} img · {l.contactEventsCount} contacto(s)
                              </span>
                            </div>
                            <p className="text-sm font-semibold text-[var(--studio-ink)] mt-1">
                              {l.title}
                            </p>
                            <p className="text-xs text-[var(--studio-muted)] tabular-nums">
                              {l.ally.displayName} ·{' '}
                              {formatConnectPrice(
                                l.priceAmount,
                                l.currency,
                                l.priceUnit
                              )}{' '}
                              ·{' '}
                              <span className="font-semibold text-[#495F08] dark:text-[#B4D927]">
                                {formatCommissionRuleShort(l.effectiveCommission)}
                              </span>{' '}
                              · <span className="font-mono">/{l.slug}</span>
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--studio-border)]">
                          <button
                            type="button"
                            onClick={() => handleEditListing(l)}
                            className="px-2.5 py-1 rounded-md border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-ink)] hover:border-[#6E8B14]"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMediaListingId(l.listingId);
                              setActiveTab('MEDIA');
                            }}
                            className="px-2.5 py-1 rounded-md border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-ink)] hover:border-[#6E8B14]"
                          >
                            Medios ({l.media.length})
                          </button>
                          {l.status !== 'PUBLISHED' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleQuickListingStatus(l.listingId, 'PUBLISHED')
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#6E8B14] hover:bg-[#5E7810] text-xs font-semibold text-white"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Publicar</span>
                            </button>
                          )}
                          {l.status === 'PUBLISHED' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleQuickListingStatus(l.listingId, 'PAUSED')
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-body)]"
                            >
                              <PauseCircle className="w-3 h-3" />
                              <span>Pausar</span>
                            </button>
                          )}
                          {l.status !== 'ARCHIVED' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleQuickListingStatus(l.listingId, 'ARCHIVED')
                              }
                              className="px-2.5 py-1 rounded-md border border-[var(--studio-border)] text-xs font-medium text-[var(--studio-muted)]"
                            >
                              Archivar
                            </button>
                          )}
                          {l.status === 'DRAFT' && l.contactEventsCount === 0 && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteDraftListing(l.listingId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-red-500/40 text-xs font-medium text-red-600 dark:text-red-300"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Eliminar</span>
                            </button>
                          )}
                          {(l.status === 'PUBLISHED' || l.status === 'LOW_VISIBILITY') && (
                            <Link
                              href={`/connect/${encodeURIComponent(l.slug)}`}
                              target="_blank"
                              className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-[#6E8B14] dark:text-[#B4D927] hover:underline"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Ver ficha</span>
                            </Link>
                          )}
                        </div>
                      </div>
                    ))
                  )}

                  <ConnectPaginationControls
                    pagination={listingsPagination}
                    loadedCount={listings.length}
                    mode={listingsPageMode}
                    loading={listingsLoading}
                    itemLabel="ofertas"
                    onModeChange={(nextMode) => {
                      setListingsPageMode(nextMode);
                      setListingsOffset(0);
                      void fetchListingsPage({ nextOffset: 0, append: false });
                    }}
                    onPageChange={(nextPage) => {
                      const nextOffset = (nextPage - 1) * listingsLimit;
                      setListingsOffset(nextOffset);
                      void fetchListingsPage({ nextOffset, append: false });
                    }}
                    onLoadMore={() => {
                      const nextOffset = listings.length;
                      setListingsOffset(nextOffset);
                      void fetchListingsPage({ nextOffset, append: true });
                    }}
                    onLimitChange={(nextLimit) => {
                      setListingsLimit(nextLimit);
                      setListingsOffset(0);
                      void fetchListingsPage({
                        nextLimit,
                        nextOffset: 0,
                        append: false,
                      });
                    }}
                  />
                </div>
              </div>
            )}

            {/* TAB 3: GALERÍA Y MEDIOS */}
            {activeTab === 'MEDIA' && (
              <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
                  <div className="flex-1 max-w-md">
                    <label
                      htmlFor="adm-media-listing"
                      className="block text-xs font-semibold text-[var(--studio-ink)] mb-1"
                    >
                      Oferta seleccionada
                    </label>
                    <select
                      id="adm-media-listing"
                      value={selectedMediaListing?.listingId ?? ''}
                      onChange={(e) => setMediaListingId(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                    >
                      {listings.map((l) => (
                        <option key={l.listingId} value={l.listingId}>
                          {l.title} ({l.media.length} imágenes)
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedMediaListing && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        aria-label="Texto alternativo (alt)"
                        type="text"
                        value={mediaAltText}
                        onChange={(e) => setMediaAltText(e.target.value)}
                        placeholder="Descripción alt de la foto"
                        className="h-9 px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                      />
                      <label className="inline-flex items-center gap-1.5 text-xs text-[var(--studio-ink)]">
                        <input
                          type="checkbox"
                          checked={mediaAsCover}
                          onChange={(e) => setMediaAsCover(e.target.checked)}
                        />
                        <span>Portada</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] text-xs font-semibold text-white cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {uploadingMedia
                            ? 'Comprimiendo y subiendo...'
                            : 'Subir foto WebP/JPG/PNG'}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={uploadingMedia}
                          onChange={(e) => void handleMediaFileSelected(e)}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {selectedMediaListing ? (
                  selectedMediaListing.media.length === 0 ? (
                    <p className="text-xs text-[var(--studio-muted)] py-6 text-center border border-dashed border-[var(--studio-border)] rounded-xl">
                      Esta oferta aún no tiene imágenes. Subí fotos de hasta 12 MB y el servidor las comprimirá automáticamente a WebP en Supabase Storage.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {selectedMediaListing.media.map((m) => (
                        <div
                          key={m.mediaId}
                          className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-canvas)] overflow-hidden flex flex-col"
                        >
                          <div className="h-40 bg-[var(--studio-elevated)]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={m.publicUrl}
                              alt={m.altText || selectedMediaListing.title}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="p-2.5 flex items-center justify-between gap-2 text-xs">
                            <span className="truncate text-[var(--studio-body)]">
                              {m.isCover ? 'Portada · ' : ''}
                              {m.altText || 'Sin alt'}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {!m.isCover && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleSetMediaCover(
                                      selectedMediaListing.listingId,
                                      m.mediaId
                                    )
                                  }
                                  aria-label="Marcar como portada"
                                  className="p-1.5 rounded-md border border-[var(--studio-border)] hover:border-[#6E8B14] text-[var(--studio-ink)]"
                                >
                                  <Star className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void handleDeleteMedia(
                                    selectedMediaListing.listingId,
                                    m.mediaId
                                  )
                                }
                                aria-label="Eliminar imagen"
                                className="p-1.5 rounded-md border border-[var(--studio-border)] hover:border-red-500 text-red-600 dark:text-red-300"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  <p className="text-xs text-[var(--studio-muted)]">
                    Creá primero una oferta para poder gestionar su galería.
                  </p>
                )}
              </div>
            )}

            {/* TAB 4: SCORING SC-07/08 */}
            {activeTab === 'SCORING' && scoringConfig && (
              <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 space-y-4 max-w-3xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--studio-border)]">
                  <div>
                    <h2 className="sitto-h2 text-[var(--studio-ink)]">
                      Reglas de popularidad
                    </h2>
                    <p className="text-xs text-[var(--studio-body)] mt-0.5">
                      Ajusta el orden de las ofertas según confirmaciones y actividad.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={scoringRecalcPending}
                    onClick={() => void handleRecalculateScoring()}
                    className="h-9 px-3.5 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1.5 shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>
                      {scoringRecalcPending
                        ? 'Recalculando...'
                        : 'Recalcular scoring ahora'}
                    </span>
                  </button>
                </div>

                <form onSubmit={handleSaveScoringConfig} className="space-y-4">
                  <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)]/55 p-3.5 space-y-2.5">
                    <p className="text-xs font-semibold text-[var(--studio-ink)]">
                      Parámetros generales y tipo de cambio
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label
                          htmlFor="adm-sc-phase"
                          className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                        >
                          Fase activa del algoritmo
                        </label>
                        <select
                          id="adm-sc-phase"
                          value={scoringConfig.activePhase}
                          onChange={(e) =>
                            setScoringConfig({
                              ...scoringConfig,
                              activePhase: e.target.value as ConnectScoringPhase,
                            })
                          }
                          className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs text-[var(--studio-ink)]"
                        >
                          <option value="PHASE_1_MVP">
                            PHASE_1_MVP (Score ponderado + Top %)
                          </option>
                          <option value="PHASE_2_SCALE">
                            PHASE_2_SCALE (Tasa de confirmación ≥ %)
                          </option>
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="adm-sc-window"
                          className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                        >
                          Ventana de confirmación aliado (días)
                        </label>
                        <input
                          id="adm-sc-window"
                          type="number"
                          min={1}
                          max={60}
                          value={scoringConfig.confirmWindowDays}
                          onChange={(e) =>
                            setScoringConfig({
                              ...scoringConfig,
                              confirmWindowDays: Number(e.target.value) || 7,
                            })
                          }
                          className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="adm-sc-usdrate"
                          className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                        >
                          Tipo de cambio USD → PYG (Gs.)
                        </label>
                        <input
                          id="adm-sc-usdrate"
                          type="number"
                          min={1000}
                          max={50000}
                          step={50}
                          value={scoringConfig.usdToPygRate}
                          onChange={(e) =>
                            setScoringConfig({
                              ...scoringConfig,
                              usdToPygRate: Number(e.target.value) || 7800,
                            })
                          }
                          className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)]/55 p-3.5 space-y-2.5">
                    <p className="text-xs font-semibold text-[var(--studio-ink)]">
                      Pesos de evaluación Fase 1 (MVP)
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="adm-sc-w30"
                        className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Peso Verificados 30d
                      </label>
                      <input
                        id="adm-sc-w30"
                        type="number"
                        step="0.5"
                        value={scoringConfig.wVerified30d}
                        onChange={(e) =>
                          setScoringConfig({
                            ...scoringConfig,
                            wVerified30d: Number(e.target.value) || 0,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="adm-sc-w60"
                        className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Peso Verificados 60d
                      </label>
                      <input
                        id="adm-sc-w60"
                        type="number"
                        step="0.5"
                        value={scoringConfig.wVerified60d}
                        onChange={(e) =>
                          setScoringConfig({
                            ...scoringConfig,
                            wVerified60d: Number(e.target.value) || 0,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="adm-sc-wexp"
                        className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Penalización Omitidos 60d
                      </label>
                      <input
                        id="adm-sc-wexp"
                        type="number"
                        step="0.5"
                        value={scoringConfig.wExpired60d}
                        onChange={(e) =>
                          setScoringConfig({
                            ...scoringConfig,
                            wExpired60d: Number(e.target.value) || 0,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="adm-sc-top"
                        className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Top Popular Fase 1 (%)
                      </label>
                      <input
                        id="adm-sc-top"
                        type="number"
                        min={1}
                        max={100}
                        value={scoringConfig.popularTopPct}
                        onChange={(e) =>
                          setScoringConfig({
                            ...scoringConfig,
                            popularTopPct: Number(e.target.value) || 20,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="adm-sc-inact"
                        className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Inactividad Fase 1 (días)
                      </label>
                      <input
                        id="adm-sc-inact"
                        type="number"
                        min={1}
                        value={scoringConfig.inactivityDaysP1}
                        onChange={(e) =>
                          setScoringConfig({
                            ...scoringConfig,
                            inactivityDaysP1: Number(e.target.value) || 60,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="adm-sc-consec"
                        className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Omitidos consecutivos
                      </label>
                      <input
                        id="adm-sc-consec"
                        type="number"
                        min={1}
                        value={scoringConfig.consecutiveExpiredLimit}
                        onChange={(e) =>
                          setScoringConfig({
                            ...scoringConfig,
                            consecutiveExpiredLimit: Number(e.target.value) || 3,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="adm-sc-p2min"
                        className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Mín. Verificados Fase 2
                      </label>
                      <input
                        id="adm-sc-p2min"
                        type="number"
                        min={1}
                        value={scoringConfig.phase2MinVerified}
                        onChange={(e) =>
                          setScoringConfig({
                            ...scoringConfig,
                            phase2MinVerified: Number(e.target.value) || 3,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="adm-sc-p2rate"
                        className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Tasa Popular Fase 2 (%)
                      </label>
                      <input
                        id="adm-sc-p2rate"
                        type="number"
                        min={1}
                        max={100}
                        value={scoringConfig.phase2MinConfirmRate}
                        onChange={(e) =>
                          setScoringConfig({
                            ...scoringConfig,
                            phase2MinConfirmRate: Number(e.target.value) || 80,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="adm-sc-p2low"
                        className="block text-[11px] font-semibold text-[var(--studio-body)] mb-1"
                      >
                        Umbral Baja Vis. F2 (%)
                      </label>
                      <input
                        id="adm-sc-p2low"
                        type="number"
                        min={0}
                        max={100}
                        value={scoringConfig.phase2LowVisRate}
                        onChange={(e) =>
                          setScoringConfig({
                            ...scoringConfig,
                            phase2LowVisRate: Number(e.target.value) || 50,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-canvas)] text-xs tabular-nums text-[var(--studio-ink)]"
                      />
                    </div>
                  </div>
                  </div>

                  <button
                    type="submit"
                    disabled={saving}
                    className="h-9 px-4 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] disabled:opacity-60 text-xs font-semibold text-white"
                  >
                    Guardar configuración de scoring
                  </button>
                </form>
              </div>
            )}

            {/* TAB 5: COLA DE MODERACIÓN DE REPORTES */}
            {activeTab === 'REPORTS' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['OPEN', 'RESOLVED', 'DISMISSED', 'ALL'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          setReportsStatusFilter(st);
                          void fetchReportsList(st);
                        }}
                        className={`min-h-[40px] px-3 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                          reportsStatusFilter === st
                            ? 'border-[#6E8B14] bg-[#6E8B14] text-white'
                            : 'border-[var(--studio-border)] bg-[var(--studio-surface)] text-[var(--studio-body)]'
                        }`}
                      >
                        {st === 'OPEN'
                          ? 'Abiertos'
                          : st === 'RESOLVED'
                            ? 'Resueltos'
                            : st === 'DISMISSED'
                              ? 'Descartados'
                              : 'Todos'}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={reportsLoading}
                    onClick={() => void fetchReportsList()}
                    className="min-h-[40px] px-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] text-xs font-semibold text-[var(--studio-ink)] cursor-pointer"
                  >
                    {reportsLoading ? 'Actualizando...' : 'Actualizar reportes'}
                  </button>
                </div>

                {reports.length === 0 ? (
                  <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 text-center text-xs text-[var(--studio-muted)]">
                    No hay reportes en este estado.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {reports.map((rep) => (
                      <div
                        key={rep.reportId}
                        className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono px-2 py-0.5 rounded bg-[var(--studio-elevated)] text-[var(--studio-ink)] font-semibold">
                              {rep.reasonCode}
                            </span>
                            <span className="text-[var(--studio-muted)] tabular-nums">
                              {rep.status} ·{' '}
                              {new Date(rep.createdAt).toLocaleDateString('es-PY')}
                            </span>
                            {rep.reporterHandle && (
                              <span className="font-mono text-[var(--studio-body)]">
                                @{rep.reporterHandle}
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-semibold text-[var(--studio-ink)] truncate">
                            {rep.listingTitle} · {rep.allyName}
                          </p>
                          {rep.details && (
                            <p className="text-xs text-[var(--studio-body)]">
                              {rep.details}
                            </p>
                          )}
                        </div>
                        {rep.status === 'OPEN' && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={moderatingReportId === rep.reportId}
                              onClick={() =>
                                void handleModerateReport(rep.reportId, 'RESOLVED')
                              }
                              className="min-h-[40px] px-3 rounded-lg bg-[#6E8B14] hover:bg-[#5E7810] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Resolver
                            </button>
                            <button
                              type="button"
                              disabled={moderatingReportId === rep.reportId}
                              onClick={() =>
                                void handleModerateReport(rep.reportId, 'DISMISSED')
                              }
                              className="min-h-[40px] px-3 rounded-lg border border-[var(--studio-border)] text-xs font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] cursor-pointer disabled:opacity-50"
                            >
                              Descartar
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 6: AUDITORÍA Y ANALÍTICA ESTRATÉGICA */}
            {activeTab === 'AUDIT' && (
              <ConnectAdminAuditAnalytics
                adminHeaders={adminHeaders}
                auditEntries={auditEntries}
                onCommissionUpdated={() => loadAllAdminData()}
              />
            )}
          </>
        )}
      </div>
    </StudioAppShell>
  );
}
