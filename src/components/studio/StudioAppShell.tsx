'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Home,
  Layers,
  LogOut,
  Menu,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Sun,
  User,
  X,
} from 'lucide-react';
import { SittoCelda, SittoLogo } from '@/components/brand/SittoLogo';
import {
  SittoSolutionMark,
  type SittoMarkId,
} from '@/components/brand/SittoSolutionMarks';
import { CommandPaletteSitto } from '@/components/common/CommandPaletteSitto';
import { ConfirmLogoutModal } from '@/components/common/ConfirmLogoutModal';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import { useCommandShortcutLabel } from '@/lib/platform-shortcut';
import { isSittoCrmRouteAccessible, isSittoErpRouteAccessible } from '@/lib/sitto-public-flags';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import type { RolOperativo } from '@/types/sitto-ops';

export type StudioProductKey = 'HOME' | 'ERP' | 'CRM' | 'WORKSPACES' | 'CONNECT' | 'ID';

export interface StudioNavItem {
  id: string;
  label: string;
  href?: string;
  onClick?: () => void;
  active?: boolean;
  badge?: string | number;
  icon: React.ReactNode;
  isChild?: boolean;
  children?: StudioNavItem[];
  defaultExpanded?: boolean;
}

export interface StudioNavGroup {
  title: string;
  items: StudioNavItem[];
}

export interface StudioMobileNavItem {
  id: string;
  label: string;
  href?: string;
  onClick?: () => void;
  active?: boolean;
  primary?: boolean;
  badge?: number;
  icon: React.ReactNode;
}

export interface StudioSidebarPrimaryAction {
  label: string;
  onClick?: () => void;
  href?: string;
  icon?: React.ReactNode;
  ariaLabel?: string;
  disabled?: boolean;
}

interface StudioAppShellProps {
  product: StudioProductKey;
  breadcrumbCurrent: string;
  navGroups: StudioNavGroup[];
  headerActions?: React.ReactNode;
  sidebarHeaderSlot?: React.ReactNode;
  sidebarPrimaryAction?: StudioSidebarPrimaryAction;
  sidebarFooterCard?: React.ReactNode;
  mobilePrimaryItems?: StudioMobileNavItem[];
  hideMobileMore?: boolean;
  hideMobileBottomNav?: boolean;
  hideSiblingLink?: boolean;
  enableUserMenuTabs?: boolean;
  onOpenSearch?: () => void;
  disableCommandPalette?: boolean;
  onOpenAuth?: () => void;
  onOpenProfile?: () => void;
  closeMobileDrawerNonce?: number;
  children: React.ReactNode;
}

const PRODUCT_META: Record<
  StudioProductKey,
  { name: string; subtitle: string; href: string; badge: string }
> = {
  HOME: {
    name: 'Home',
    subtitle: 'Página principal y novedades',
    href: '/overview',
    badge: 'Home',
  },
  ERP: {
    name: 'Sitto ERP',
    subtitle: 'Software ERP para MiPyMEs',
    href: '/erp',
    badge: 'ERP',
  },
  CRM: {
    name: 'CRM',
    subtitle: 'Pipeline, Prospectos y Clientes',
    href: '/crm',
    badge: 'CRM',
  },
  WORKSPACES: {
    name: 'Workspace',
    subtitle: 'Proyectos, Kanban y Equipos',
    href: '/workspaces',
    badge: 'WS',
  },
  CONNECT: {
    name: 'Connect',
    subtitle: 'Servicios y Espacios Auditados',
    href: '/connect',
    badge: 'SC',
  },
  ID: {
    name: 'Centro ID',
    subtitle: 'Identidad, Perfil y Accesos',
    href: '/id',
    badge: 'ID',
  },
};

const PRODUCT_MARK_ID: Record<StudioProductKey, SittoMarkId> = {
  HOME: 'ecosystem',
  ERP: 'erp',
  CRM: 'crm',
  WORKSPACES: 'workspaces',
  CONNECT: 'connect',
  ID: 'id',
};

const ROL_LABEL: Record<RolOperativo, string> = {
  ADMIN_CORP: 'Administrador',
  LIDER_EQUIPO: 'Líder de equipo',
  COLABORADOR: 'Colaborador',
};

export function StudioAppShell({
  product,
  breadcrumbCurrent,
  navGroups,
  headerActions,
  sidebarHeaderSlot,
  sidebarPrimaryAction,
  sidebarFooterCard,
  mobilePrimaryItems,
  hideMobileMore = false,
  hideMobileBottomNav = false,
  hideSiblingLink: _hideSiblingLink = false,
  enableUserMenuTabs = false,
  onOpenSearch,
  disableCommandPalette = false,
  onOpenAuth,
  onOpenProfile: _onOpenProfile,
  closeMobileDrawerNonce = 0,
  children,
}: StudioAppShellProps) {
  const shortcutLabel = useCommandShortcutLabel();
  void _hideSiblingLink;
  void _onOpenProfile;
  const sesionAuthActiva = useSittoOpsStore((s) => s.sesionAuthActiva);
  const temaVisual = useSittoOpsStore((s) => s.temaVisual);
  const escalaTexto = useSittoOpsStore((s) => s.escalaTexto);
  const densidadInterfaz = useSittoOpsStore((s) => s.densidadInterfaz);
  const politicaModalidad = useSittoOpsStore((s) => s.politicaModalidad);
  const setTemaVisual = useSittoOpsStore((s) => s.setTemaVisual);
  const setPaletaComandosAbierta = useSittoOpsStore(
    (s) => s.setPaletaComandosAbierta
  );

  const [railCollapsed, setRailCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [productMenuOpen, setProductMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'MODULES' | 'USER_MENU'>('MODULES');
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});
  const [favoriteNodeIds, setFavoriteNodeIds] = useState<string[]>([]);

  useEffect(() => {
    if (!enableUserMenuTabs || typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem('sitto_erp_user_menu_favs');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setFavoriteNodeIds(parsed.filter((v): v is string => typeof v === 'string'));
        }
      }
    } catch {
      // ignore storage error
    }
  }, [enableUserMenuTabs]);

  const toggleFavoriteNode = (id: string) => {
    setFavoriteNodeIds((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((item) => item !== id) : [...prev, id];
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem('sitto_erp_user_menu_favs', JSON.stringify(next));
        } catch {
          // ignore storage error
        }
      }
      return next;
    });
  };

  const hasActiveDescendant = (item: StudioNavItem): boolean => {
    if (item.active) return true;
    if (!item.children || item.children.length === 0) return false;
    return item.children.some(hasActiveDescendant);
  };

  const isNodeExpanded = (item: StudioNavItem): boolean => {
    if (expandedNodes[item.id] !== undefined) {
      return expandedNodes[item.id];
    }
    if (item.defaultExpanded) return true;
    return Boolean(item.children && item.children.some(hasActiveDescendant));
  };

  const toggleNodeExpanded = (id: string, currentlyOpen: boolean) => {
    setExpandedNodes((prev) => ({ ...prev, [id]: !currentlyOpen }));
  };

  const productMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  const openGlobalSearch = () => {
    if (onOpenSearch) {
      onOpenSearch();
    } else if (!disableCommandPalette) {
      setPaletaComandosAbierta(true);
    }
  };

  useEffect(() => {
    if (closeMobileDrawerNonce > 0) {
      setDrawerOpen(false);
    }
  }, [closeMobileDrawerNonce]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem('sitto_studio_rail_collapsed');
      if (saved === '1') setRailCollapsed(true);
    } catch {
      // ignore storage error
    }
  }, []);

  const toggleRailCollapsed = (next: boolean) => {
    setRailCollapsed(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('sitto_studio_rail_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage error
      }
    }
  };

  useEffect(() => {
    const root = document.documentElement;
    const isDark = temaVisual === 'OSCURO';
    root.classList.toggle('sitto-dark', isDark);
    root.classList.remove('sitto-high-contrast');
    root.classList.toggle('sitto-font-lg', escalaTexto === 'GRANDE');
    root.classList.toggle('sitto-compact', densidadInterfaz === 'COMPACTA');
    const color = isDark ? '#090A0C' : '#F7F8FA';
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute('content', color);
    });
  }, [temaVisual, escalaTexto, densidadInterfaz]);

  useEffect(() => {
    if (!drawerOpen && !productMenuOpen && !profileMenuOpen && !mobileMoreOpen) {
      return;
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setDrawerOpen(false);
        setProductMenuOpen(false);
        setProfileMenuOpen(false);
        setMobileMoreOpen(false);
      }
    };
    const onPointer = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (
        productMenuOpen &&
        productMenuRef.current &&
        !productMenuRef.current.contains(target)
      ) {
        setProductMenuOpen(false);
      }
      if (
        profileMenuOpen &&
        profileMenuRef.current &&
        !profileMenuRef.current.contains(target)
      ) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [drawerOpen, productMenuOpen, profileMenuOpen, mobileMoreOpen]);

  const esOscuro = temaVisual === 'OSCURO';
  const currentMeta = PRODUCT_META[product];
  const userName = sesionAuthActiva?.nombre ?? 'Modo Invitado';
  const userHandle = sesionAuthActiva?.username
    ? `@${sesionAuthActiva.username}`
    : 'Sin sesión iniciada';
  const userRole = sesionAuthActiva
    ? ROL_LABEL[sesionAuthActiva.rol]
    : 'Exploración local';
  const userAvatarUrl = sesionAuthActiva?.avatarUrl ?? null;

  const erpEnabled = isSittoErpRouteAccessible();
  const crmVisible = isSittoCrmRouteAccessible() || product === 'CRM';
  const baseKeys: StudioProductKey[] =
    product === 'ERP'
      ? ['HOME', 'ERP', 'CRM', 'WORKSPACES', 'CONNECT', 'ID']
      : product === 'CRM'
        ? ['HOME', 'CRM', 'WORKSPACES', 'CONNECT', 'ERP', 'ID']
        : product === 'WORKSPACES' || product === 'CONNECT'
          ? erpEnabled
            ? ['HOME', 'WORKSPACES', 'CONNECT', 'CRM', 'ERP', 'ID']
            : ['HOME', 'WORKSPACES', 'CONNECT', 'CRM', 'ID']
          : ['HOME', 'ERP', 'CRM', 'WORKSPACES', 'CONNECT', 'ID'];
  const visibleProductKeys: StudioProductKey[] = baseKeys.filter((k) => {
    if (k === 'ERP') return erpEnabled;
    if (k === 'CRM') return crmVisible;
    return true;
  });

  const collectLeafItems = (items: StudioNavItem[]): StudioNavItem[] => {
    const leaves: StudioNavItem[] = [];
    for (const it of items) {
      if (it.children && it.children.length > 0) {
        leaves.push(...collectLeafItems(it.children));
      } else {
        leaves.push(it);
      }
    }
    return leaves;
  };

  const renderTreeItem = (item: StudioNavItem, depth = 0): React.ReactNode => {
    const hasChildren = Boolean(item.children && item.children.length > 0);
    const expanded = hasChildren && isNodeExpanded(item);
    const isFav = favoriteNodeIds.includes(item.id);
    const childHighlight = !item.active && hasChildren && hasActiveDescendant(item);

    const baseCls = `group flex items-center justify-between gap-1.5 w-full px-2 py-1.5 rounded-[7px] text-[12.5px] transition-colors cursor-pointer ${
      item.active
        ? 'studio-pill-active border font-semibold'
        : childHighlight
          ? 'bg-[var(--studio-elevated)] text-[var(--studio-ink)] font-semibold border border-[var(--studio-border)]'
          : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] font-medium border border-transparent'
    }`;

    if (hasChildren && item.children) {
      return (
        <div key={item.id} className="space-y-0.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => toggleNodeExpanded(item.id, expanded)}
              aria-expanded={expanded}
              className={baseCls}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="shrink-0 text-[var(--studio-muted)] group-hover:text-[var(--studio-ink)]">
                  {expanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </span>
                <span
                  className={`shrink-0 ${
                    item.active || childHighlight
                      ? 'text-[#495F08] dark:text-[#CBE766]'
                      : 'text-[var(--studio-muted)] group-hover:text-[var(--studio-ink)]'
                  }`}
                >
                  {depth === 0 ? (
                    item.icon
                  ) : expanded ? (
                    <FolderOpen className="w-3.5 h-3.5" />
                  ) : (
                    <Folder className="w-3.5 h-3.5" />
                  )}
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span className="px-1.5 py-0.5 rounded-[6px] text-[10px] font-bold tabular-nums shrink-0 bg-[var(--studio-elevated)] text-[var(--studio-muted)]">
                  {item.badge}
                </span>
              )}
            </button>
          </div>
          {expanded && (
            <div className="ml-3 pl-2.5 border-l border-[var(--studio-border)] space-y-0.5">
              {item.children.map((child) => renderTreeItem(child, depth + 1))}
            </div>
          )}
        </div>
      );
    }

    const inner = (
      <>
        <span className="flex items-center gap-2.5 min-w-0">
          <span
            className={`shrink-0 ${
              item.active
                ? 'text-[#B4D927]'
                : 'text-[var(--studio-muted)] group-hover:text-[var(--studio-ink)]'
            }`}
          >
            {item.icon}
          </span>
          <span className="truncate">{item.label}</span>
        </span>
        {item.badge !== undefined && (
          <span
            className={`px-1.5 py-0.5 rounded-[6px] text-[10.5px] font-bold tabular-nums shrink-0 ${
              item.active
                ? 'bg-[#6E8B14] text-white'
                : 'bg-[var(--studio-elevated)] text-[var(--studio-muted)]'
            }`}
          >
            {item.badge}
          </span>
        )}
      </>
    );

    const row = item.href ? (
      <Link
        href={item.href}
        onClick={() => setDrawerOpen(false)}
        aria-current={item.active ? 'page' : undefined}
        className={`${baseCls} flex-1 min-w-0`}
      >
        {inner}
      </Link>
    ) : (
      <button
        type="button"
        onClick={() => {
          item.onClick?.();
          setDrawerOpen(false);
        }}
        aria-current={item.active ? 'page' : undefined}
        className={`${baseCls} flex-1 min-w-0`}
      >
        {inner}
      </button>
    );

    const wrappedRow = enableUserMenuTabs && item.href ? (
      <div className="flex items-center gap-0.5 group/fav">
        {row}
        <button
          type="button"
          onClick={() => toggleFavoriteNode(item.id)}
          aria-label={isFav ? `Quitar ${item.label} de Menú de usuario` : `Fijar ${item.label} en Menú de usuario`}
          aria-pressed={isFav}
          className={`p-1 rounded-[7px] transition-colors shrink-0 cursor-pointer ${
            isFav
              ? 'text-[#495F08] dark:text-[#CBE766] opacity-100'
              : 'text-[var(--studio-muted)] opacity-0 group-hover/fav:opacity-100 focus:opacity-100 hover:text-[var(--studio-ink)]'
          }`}
        >
          <Star className={`w-3 h-3 ${isFav ? 'fill-current' : ''}`} />
        </button>
      </div>
    ) : (
      row
    );

    if (item.isChild) {
      return (
        <div
          key={item.id}
          className="ml-3 pl-2.5 border-l border-[var(--studio-border)]"
        >
          {wrappedRow}
        </div>
      );
    }

    return <div key={item.id}>{wrappedRow}</div>;
  };

  const renderContextTree = (isMobileDrawer = false) => (
    <div className="flex flex-col h-full justify-between overflow-hidden">
      <div className="flex flex-col min-h-0 flex-1 overflow-hidden">
        {/* Cabecera de marca + Product Switcher estilo IMG_1922 / IMG_1983 */}
        <div className="px-3.5 pt-3.5 pb-3 border-b border-[var(--studio-border)] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <Link
              href={sesionAuthActiva ? '/overview' : '/home'}
              aria-label="Home"
              onClick={() => setDrawerOpen(false)}
              className="inline-flex items-center"
            >
              <SittoLogo
                variant="color"
                className="h-5 w-auto"
              />
            </Link>

            {isMobileDrawer ? (
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Cerrar menú lateral"
                className="w-8 h-8 rounded-[8px] hover:bg-[var(--studio-elevated)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => toggleRailCollapsed(true)}
                aria-label="Contraer barra lateral"
                title="Contraer panel lateral"
                className="w-7 h-7 rounded-[8px] hover:bg-[var(--studio-elevated)] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] flex items-center justify-center cursor-pointer"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
          </div>

          <div ref={productMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setProductMenuOpen((prev) => !prev)}
              aria-expanded={productMenuOpen}
              className="w-full px-2.5 py-2 rounded-[10px] bg-[var(--studio-surface)] border border-[var(--studio-border)] hover:border-[var(--studio-border-strong)] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <SittoSolutionMark id={PRODUCT_MARK_ID[product]} size="sm" />
                <div className="min-w-0">
                  <p className="text-[12.5px] font-bold text-[var(--studio-ink)] truncate leading-tight">
                    {currentMeta.name}
                  </p>
                  <p className="text-[10.5px] text-[var(--studio-muted)] truncate leading-tight">
                    {currentMeta.subtitle}
                  </p>
                </div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-[var(--studio-muted)] shrink-0" />
            </button>

            {productMenuOpen && (
              <div
                role="menu"
                aria-label="Cambiar de solución Sitto"
                className="sitto-glass-surface sitto-popover-in absolute left-0 right-0 mt-1.5 z-50 rounded-[14px] p-2 space-y-1"
              >
                <p className="px-2 pt-0.5 pb-1 text-[10.5px] font-semibold text-[var(--studio-muted)]">
                  Ecosistema Sitto
                </p>
                {visibleProductKeys.map((key) => {
                  const meta = PRODUCT_META[key];
                  const selected = product === key;
                  return (
                    <Link
                      key={key}
                      href={meta.href}
                      role="menuitem"
                      onClick={() => {
                        setProductMenuOpen(false);
                        setDrawerOpen(false);
                      }}
                      className={`min-h-[42px] flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[10px] transition-colors ${
                        selected
                          ? 'bg-[#B4D927]/12 border border-[#6E8B14]/40 text-[var(--studio-ink)]'
                          : 'border border-transparent text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] hover:text-[var(--studio-ink)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <SittoSolutionMark id={PRODUCT_MARK_ID[key]} size="sm" />
                        <span className="min-w-0">
                          <span className="block text-[12.5px] font-bold truncate leading-tight">
                            {meta.name}
                          </span>
                          <span className="block text-[10.5px] text-[var(--studio-muted)] truncate leading-tight">
                            {meta.subtitle}
                          </span>
                        </span>
                      </span>
                      {selected && (
                        <Check className="w-4 h-4 text-[#6E8B14] dark:text-[#CBE766] shrink-0" />
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Selector de Workspace / cabecera contextual + Acción primaria */}
        {sidebarHeaderSlot && (
          <div className="px-3 pt-2.5 shrink-0">{sidebarHeaderSlot}</div>
        )}
        <div className="px-3 pt-2.5 pb-1.5 shrink-0 space-y-2">
          {sidebarPrimaryAction && (
            sidebarPrimaryAction.href ? (
              <Link
                href={sidebarPrimaryAction.href}
                onClick={() => setDrawerOpen(false)}
                aria-label={sidebarPrimaryAction.ariaLabel ?? sidebarPrimaryAction.label}
                className="w-full px-2.5 py-1.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-xs"
              >
                {sidebarPrimaryAction.icon ?? <Plus className="w-3.5 h-3.5" />}
                <span className="truncate">{sidebarPrimaryAction.label}</span>
              </Link>
            ) : (
              <button
                type="button"
                disabled={sidebarPrimaryAction.disabled}
                onClick={() => {
                  sidebarPrimaryAction.onClick?.();
                  setDrawerOpen(false);
                }}
                aria-label={sidebarPrimaryAction.ariaLabel ?? sidebarPrimaryAction.label}
                className="w-full px-2.5 py-1.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#5B7410] disabled:opacity-50 disabled:cursor-not-allowed text-white text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-xs"
              >
                {sidebarPrimaryAction.icon ?? <Plus className="w-3.5 h-3.5" />}
                <span className="truncate">{sidebarPrimaryAction.label}</span>
              </button>
            )
          )}

          {!disableCommandPalette && (sesionAuthActiva || onOpenSearch) && (
            <button
              type="button"
              onClick={() => {
                openGlobalSearch();
                setDrawerOpen(false);
              }}
              className="md:hidden w-full px-2.5 py-2 rounded-[8px] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[12px] text-[var(--studio-muted)] flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span>Buscar proyectos, tareas o acciones</span>
            </button>
          )}

          {!sesionAuthActiva && !sidebarPrimaryAction && (
            <Link
              href="/acceso"
              onClick={() => setDrawerOpen(false)}
              className="w-full px-2.5 py-1.5 rounded-[8px] bg-[#6E8B14] hover:bg-[#5B7410] text-white text-[12px] font-semibold flex items-center justify-between gap-2 transition-colors"
            >
              <span>Iniciar sesión</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          )}

          {enableUserMenuTabs && (
            <div
              role="tablist"
              aria-label="Vistas del menú ERP"
              className="grid grid-cols-2 p-0.5 rounded-[9px] bg-[var(--studio-elevated)] border border-[var(--studio-border)]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={sidebarTab === 'MODULES'}
                onClick={() => setSidebarTab('MODULES')}
                className={`px-2 py-1 rounded-[7px] text-[11.5px] font-semibold transition-colors cursor-pointer ${
                  sidebarTab === 'MODULES'
                    ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                Módulos
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sidebarTab === 'USER_MENU'}
                aria-label="Favoritos (Menú de usuario)"
                onClick={() => setSidebarTab('USER_MENU')}
                className={`px-2 py-1 rounded-[7px] text-[11.5px] font-semibold transition-colors cursor-pointer truncate ${
                  sidebarTab === 'USER_MENU'
                    ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] shadow-sm'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`}
              >
                Favoritos
              </button>
            </div>
          )}
        </div>

        {/* Árbol navegable */}
        <nav
          aria-label={`Navegación de ${currentMeta.name}`}
          className="flex-1 min-h-0 overflow-y-auto px-3.5 py-2 pb-6 space-y-3.5"
        >
          {enableUserMenuTabs && sidebarTab === 'USER_MENU' ? (
            <div className="space-y-1.5">
              <p className="px-2 pb-1 text-[11px] font-semibold text-[var(--studio-muted)]">
                Favoritos · Menú de usuario
              </p>
              {(() => {
                const favItems = collectLeafItems(
                  navGroups.flatMap((g) => g.items)
                ).filter((it) => favoriteNodeIds.includes(it.id));
                if (favItems.length === 0) {
                  return (
                    <div className="px-2.5 py-3 rounded-[10px] border border-dashed border-[var(--studio-border)] text-[11.5px] text-[var(--studio-muted)] leading-relaxed">
                      Marca cualquier pantalla con la estrella en la pestaña Módulos para fijarla aquí en Favoritos.
                    </div>
                  );
                }
                return (
                  <div className="space-y-0.5">
                    {favItems.map((it) => renderTreeItem(it, 0))}
                  </div>
                );
              })()}
            </div>
          ) : (
            navGroups.map((group) => (
              <div key={group.title} className="space-y-1">
                <p className="px-2 pb-1 text-[11px] font-semibold text-[var(--studio-muted)]">
                  {group.title}
                </p>
                <div className="space-y-0.5">
                  {group.items.map((item) => renderTreeItem(item, 0))}
                </div>
              </div>
            ))
          )}
        </nav>
      </div>

      {/* Footer informativo + cuenta + tema en sidebar único */}
      <div className="shrink-0">
        {sidebarFooterCard && (
          <div className="p-3 border-t border-[var(--studio-border)]">
            {sidebarFooterCard}
          </div>
        )}
        <div
          ref={!isMobileDrawer ? profileMenuRef : undefined}
          className="relative px-3 py-2.5 border-t border-[var(--studio-border)] flex items-center justify-between gap-2"
        >
          {isMobileDrawer ? (
            <Link
              href="/id"
              onClick={() => setDrawerOpen(false)}
              aria-label="Ir a Centro Sitto ID"
              title="Centro Sitto ID"
              className="flex items-center gap-2 min-w-0 flex-1 text-left rounded-[8px] px-1.5 py-1 hover:bg-[var(--studio-elevated)] cursor-pointer transition-colors"
            >
              <SittoUserAvatar
                name={userName}
                avatarUrl={userAvatarUrl}
                size="md"
                showOnlineDot
                onlineActive={Boolean(sesionAuthActiva)}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-semibold text-[var(--studio-ink)] truncate leading-tight">
                  {userName}
                </span>
                <span className="block text-[10.5px] text-[var(--studio-muted)] truncate leading-tight">
                  {userHandle}
                </span>
              </span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => setProfileMenuOpen((v) => !v)}
              aria-expanded={profileMenuOpen}
              aria-label="Perfil y cuenta"
              title={`${userName} · ${userRole}`}
              className="flex items-center gap-2 min-w-0 flex-1 text-left rounded-[8px] px-1.5 py-1 hover:bg-[var(--studio-elevated)] cursor-pointer transition-colors"
            >
              <SittoUserAvatar
                name={userName}
                avatarUrl={userAvatarUrl}
                size="md"
                showOnlineDot
                onlineActive={Boolean(sesionAuthActiva)}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-semibold text-[var(--studio-ink)] truncate leading-tight">
                  {userName}
                </span>
                <span className="block text-[10.5px] text-[var(--studio-muted)] truncate leading-tight">
                  {userHandle}
                </span>
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setTemaVisual(esOscuro ? 'CLARO' : 'OSCURO')}
            aria-label="Alternar Modo Oscuro"
            title={esOscuro ? 'Cambiar a Crisp Light' : 'Cambiar a Obsidian Dark Studio'}
            className="w-8 h-8 rounded-[8px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            {esOscuro ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>

          {!isMobileDrawer && profileMenuOpen && (
            <div
              role="menu"
              className="fixed left-[12px] bottom-[58px] z-[80] w-64 rounded-[14px] studio-card p-2.5 shadow-pop space-y-2 animate-fade-up"
            >
              {renderProfileMenuBody()}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const renderProfileMenuBody = () => (
    <>
      <div className="px-2 py-1.5 border-b border-[var(--studio-border)] flex items-center gap-2.5">
        <SittoUserAvatar name={userName} avatarUrl={userAvatarUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-bold text-[var(--studio-ink)] truncate">
            {userName}
          </p>
          <p className="text-[11px] text-[var(--studio-muted)] truncate">
            {userHandle} · {userRole}
          </p>
          {politicaModalidad.organizacionNombre && sesionAuthActiva && (
            <p className="text-[11px] font-semibold text-[#495F08] dark:text-[#CBE766] truncate mt-0.5">
              {politicaModalidad.organizacionNombre}
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {(
          [
            { id: 'OSCURO', label: 'Oscuro', icon: <Moon className="w-3.5 h-3.5" /> },
            { id: 'CLARO', label: 'Claro', icon: <Sun className="w-3.5 h-3.5" /> },
          ] as const
        ).map((mode) => (
          <button
            key={mode.id}
            type="button"
            onClick={() => setTemaVisual(mode.id)}
            aria-pressed={temaVisual === mode.id}
            className={`py-1.5 px-2 rounded-[8px] text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              temaVisual === mode.id
                ? 'bg-[#6E8B14] text-white'
                : 'bg-[var(--studio-elevated)] text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
            }`}
          >
            {mode.icon}
            <span>{mode.label}</span>
          </button>
        ))}
      </div>

      <div className="space-y-1 pt-1 border-t border-[var(--studio-border)]">
        {sesionAuthActiva && (
          <Link
            href="/id"
            onClick={() => setProfileMenuOpen(false)}
            className="block w-full text-left px-2.5 py-1.5 rounded-[8px] text-[12px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
          >
            Centro Sitto ID
          </Link>
        )}

        {onOpenAuth ? (
          <button
            type="button"
            onClick={() => {
              setProfileMenuOpen(false);
              onOpenAuth();
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-[8px] text-[12px] font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] hover:text-[var(--studio-ink)] cursor-pointer"
          >
            Gestionar cuenta y accesos
          </button>
        ) : (
          <Link
            href="/acceso"
            onClick={() => setProfileMenuOpen(false)}
            className="block w-full text-left px-2.5 py-1.5 rounded-[8px] text-[12px] font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)] hover:text-[var(--studio-ink)]"
          >
            {sesionAuthActiva
              ? 'Gestionar cuenta y accesos'
              : 'Iniciar sesión'}
          </Link>
        )}

        {sesionAuthActiva && (
          <button
            type="button"
            onClick={() => {
              setProfileMenuOpen(false);
              setLogoutConfirmOpen(true);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] text-[12px] font-bold text-[#B42318] dark:text-rose-300 hover:bg-[#FEF3F2] dark:hover:bg-rose-950/50 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Cerrar sesión</span>
          </button>
        )}
      </div>
    </>
  );

  const collapsedNavItems = collectLeafItems(navGroups.flatMap((g) => g.items)).slice(0, 6);

  const defaultMobileItems: StudioMobileNavItem[] =
    mobilePrimaryItems && mobilePrimaryItems.length > 0
      ? mobilePrimaryItems.slice(0, hideMobileMore ? 5 : 4)
      : [
          {
            id: 'mob-home',
            label: 'Home',
            href: sesionAuthActiva ? '/overview' : '/home',
            active: product === 'HOME',
            icon: <Home className="w-4 h-4" />,
          },
          ...(erpEnabled
            ? [
                {
                  id: 'mob-erp',
                  label: 'ERP',
                  href: '/erp',
                  active: product === 'ERP',
                  icon: <Building2 className="w-4 h-4" />,
                },
              ]
            : []),
          {
            id: 'mob-ws',
            label: 'Workspaces',
            href: '/workspaces',
            active: product === 'WORKSPACES',
            icon: <Layers className="w-4 h-4" />,
          },
          {
            id: 'mob-auth',
            label: sesionAuthActiva ? 'Cuenta' : 'Acceso',
            href: '/acceso',
            active: false,
            icon: <User className="w-4 h-4" />,
          },
        ];

  return (
    <div className="min-h-screen flex studio-canvas">
      {/* Sidebar único colapsable estilo Plane (244px expandido / 60px colapsado) */}
      {railCollapsed ? (
        <aside
          aria-label={`Panel colapsado de ${currentMeta.name}`}
          className="hidden lg:flex flex-col items-center justify-between w-[60px] shrink-0 studio-rail border-r py-3 z-30 sticky top-0 h-screen"
        >
          <div className="flex flex-col items-center gap-2 w-full px-1.5">
            <Link
              href={sesionAuthActiva ? '/overview' : '/home'}
              aria-label="Ir a Home"
              title="Home"
              className="w-9 h-9 rounded-[9px] flex items-center justify-center hover:opacity-90 transition-opacity"
            >
              <SittoCelda tone={esOscuro ? 'oliva' : 'monte'} className="w-6 h-6" />
            </Link>

            <button
              type="button"
              onClick={() => toggleRailCollapsed(false)}
              aria-label="Expandir barra lateral"
              title="Expandir barra lateral"
              className="w-9 h-9 rounded-[9px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] flex items-center justify-center cursor-pointer transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>

            <div className="w-6 h-px bg-[var(--studio-border)] my-0.5" />

            <div className="flex flex-col items-center gap-1 w-full">
              {collapsedNavItems.map((item) =>
                item.href ? (
                  <Link
                    key={item.id}
                    href={item.href}
                    title={item.label}
                    aria-label={item.label}
                    aria-current={item.active ? 'page' : undefined}
                    className={`w-9 h-9 rounded-[9px] flex items-center justify-center transition-colors ${
                      item.active
                        ? 'studio-pill-active border'
                        : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]'
                    }`}
                  >
                    {item.icon}
                  </Link>
                ) : (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onClick}
                    title={item.label}
                    aria-label={item.label}
                    aria-current={item.active ? 'page' : undefined}
                    className={`w-9 h-9 rounded-[9px] flex items-center justify-center cursor-pointer transition-colors ${
                      item.active
                        ? 'studio-pill-active border'
                        : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]'
                    }`}
                  >
                    {item.icon}
                  </button>
                )
              )}
            </div>
          </div>

          <div
            ref={profileMenuRef}
            className="relative flex flex-col items-center gap-2 w-full"
          >
            <button
              type="button"
              onClick={() => setTemaVisual(esOscuro ? 'CLARO' : 'OSCURO')}
              aria-label="Alternar Modo Oscuro"
              title={esOscuro ? 'Cambiar a Crisp Light' : 'Cambiar a Obsidian Dark Studio'}
              className="w-9 h-9 rounded-[9px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] flex items-center justify-center cursor-pointer transition-colors"
            >
              {esOscuro ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setProfileMenuOpen((v) => !v)}
              aria-expanded={profileMenuOpen}
              aria-label="Perfil y cuenta"
              title={`${userName} · ${userRole}`}
              className="relative rounded-full cursor-pointer hover:ring-2 hover:ring-[#B4D927]/70 transition-all"
            >
              <SittoUserAvatar
                name={userName}
                avatarUrl={userAvatarUrl}
                size="lg"
                showOnlineDot
                onlineActive={Boolean(sesionAuthActiva)}
              />
            </button>

            {profileMenuOpen && (
              <div
                role="menu"
                className="fixed left-[68px] bottom-3.5 z-[80] w-64 rounded-[14px] studio-card p-2.5 shadow-pop space-y-2 animate-fade-up"
              >
                {renderProfileMenuBody()}
              </div>
            )}
          </div>
        </aside>
      ) : (
        <aside
          aria-label={`Panel contextual de ${currentMeta.name}`}
          className="hidden lg:flex flex-col w-[244px] shrink-0 studio-rail border-r sticky top-0 h-screen z-20"
        >
          {renderContextTree(false)}
        </aside>
      )}

      {/* Drawer móvil deslizable */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label={`Menú de ${currentMeta.name}`}
        >
          <button
            type="button"
            aria-label="Cerrar fondo de menú"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-[#090A0C]/70 backdrop-blur-[2px] cursor-pointer"
          />
          <div className="relative z-10 w-[272px] max-w-[85vw] h-full pt-[env(safe-area-inset-top,0px)] studio-rail border-r shadow-pop sitto-drawer-in">
            {renderContextTree(true)}
          </div>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Top Global Header estilo Plane */}
        <header className="sticky top-0 z-30 sitto-safe-header bg-[var(--studio-rail)]/90 backdrop-blur-md">
          <div className="h-14 lg:h-12 px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Extraer menú lateral"
                className="lg:hidden min-w-[40px] min-h-[40px] w-10 h-10 rounded-[9px] border border-transparent hover:bg-[var(--studio-elevated)] text-[var(--studio-ink)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
              >
                <Menu className="w-4 h-4" />
              </button>

              <nav
                aria-label="Breadcrumb Studio"
                className="flex items-center gap-1.5 text-[13px] lg:text-[12px] min-w-0"
              >
                <Link
                  href={sesionAuthActiva ? '/overview' : '/home'}
                  className="hidden sm:inline font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] shrink-0"
                >
                  Sitto
                </Link>
                <span className="hidden sm:inline text-[var(--studio-muted)]">/</span>
                <Link
                  href={currentMeta.href}
                  className="font-medium text-[var(--studio-muted)] hover:text-[var(--studio-ink)] shrink-0"
                >
                  {currentMeta.name}
                </Link>
                <span className="text-[var(--studio-muted)] shrink-0">/</span>
                <span className="font-semibold text-[var(--studio-ink)] truncate">
                  {breadcrumbCurrent}
                </span>
              </nav>
            </div>

            {!disableCommandPalette && (sesionAuthActiva || Boolean(onOpenSearch)) && (
              <button
                type="button"
                onClick={openGlobalSearch}
                aria-label="Abrir buscador rápido"
                className="hidden md:flex items-center justify-between gap-3 w-full max-w-[300px] lg:max-w-[340px] h-8 px-2.5 rounded-[7px] bg-[var(--studio-surface)] hover:bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[12px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E8B14]"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <Search className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {product === 'ERP'
                      ? 'Buscar módulos, comprobantes, RUCs...'
                      : 'Buscar proyectos, tareas o acciones...'}
                  </span>
                </span>
                {shortcutLabel && (
                  <kbd className="hidden lg:inline-flex px-1.5 py-0.25 rounded-[4px] bg-[var(--studio-elevated)] border border-[var(--studio-border)] text-[10px] font-semibold text-[var(--studio-body)] shrink-0">
                    {shortcutLabel}
                  </kbd>
                )}
              </button>
            )}

            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setTemaVisual(esOscuro ? 'CLARO' : 'OSCURO')}
                aria-label={esOscuro ? 'Modo Claro' : 'Modo Oscuro'}
                className="lg:hidden min-w-[40px] min-h-[40px] w-10 h-10 rounded-[9px] border border-transparent hover:bg-[var(--studio-elevated)] text-[var(--studio-body)] hover:text-[var(--studio-ink)] flex items-center justify-center cursor-pointer transition-colors"
              >
                {esOscuro ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              {headerActions}
            </div>
          </div>
        </header>

        <main className="flex-1 min-w-0 w-full max-w-[1440px] mx-auto px-3.5 sm:px-5 lg:px-7 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] lg:pb-10">
          {children}
        </main>
      </div>

      {/* Popover Móvil "Más" */}
      {mobileMoreOpen && (
        <div
          role="dialog"
          aria-label="Más opciones Studio"
          className="lg:hidden fixed bottom-[calc(4.6rem+env(safe-area-inset-bottom,0px))] right-3 z-50 w-60 rounded-[14px] sitto-glass-surface sitto-popover-in p-2 space-y-1"
        >
          <Link
            href={sesionAuthActiva ? '/overview' : '/home'}
            onClick={() => setMobileMoreOpen(false)}
            className="block px-3 py-2 rounded-[9px] text-[12.5px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
          >
            Home
          </Link>
          {visibleProductKeys.includes('ERP') && (
            <Link
              href="/erp"
              onClick={() => setMobileMoreOpen(false)}
              className="block px-3 py-2 rounded-[9px] text-[12.5px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
            >
              Sitto ERP
            </Link>
          )}
          {visibleProductKeys.includes('WORKSPACES') && (
            <Link
              href="/workspaces"
              onClick={() => setMobileMoreOpen(false)}
              className="block px-3 py-2 rounded-[9px] text-[12.5px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
            >
              Sitto Workspaces
            </Link>
          )}
          {visibleProductKeys.includes('CRM') && (
            <Link
              href="/crm"
              onClick={() => setMobileMoreOpen(false)}
              className="block px-3 py-2 rounded-[9px] text-[12.5px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
            >
              Sitto CRM
            </Link>
          )}
          {visibleProductKeys.includes('CONNECT') && (
            <Link
              href="/connect"
              onClick={() => setMobileMoreOpen(false)}
              className="block px-3 py-2 rounded-[9px] text-[12.5px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)]"
            >
              Sitto Connect
            </Link>
          )}
          <Link
            href={sesionAuthActiva ? '/id' : '/acceso'}
            onClick={() => setMobileMoreOpen(false)}
            className="block px-3 py-2 rounded-[9px] text-[12.5px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:bg-[var(--studio-elevated)]"
          >
            {sesionAuthActiva ? 'Mi cuenta (Centro ID)' : 'Iniciar sesión'}
          </Link>
        </div>
      )}

      {/* Barra Móvil Inferior Segura */}
      {!hideMobileBottomNav && (
        <nav
          aria-label="Navegación inferior móvil"
          className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--studio-surface)]/92 backdrop-blur-md border-t border-[var(--studio-border)] px-1 pt-0 pb-[max(0.4rem,env(safe-area-inset-bottom,0px))] grid gap-0.5 ${
            (hideMobileMore ? defaultMobileItems.length : defaultMobileItems.length + 1) >= 5
              ? 'grid-cols-5'
              : (hideMobileMore ? defaultMobileItems.length : defaultMobileItems.length + 1) === 4
                ? 'grid-cols-4'
                : (hideMobileMore ? defaultMobileItems.length : defaultMobileItems.length + 1) === 3
                  ? 'grid-cols-3'
                  : 'grid-cols-2'
          }`}
        >
          {defaultMobileItems.slice(0, hideMobileMore ? 5 : 4).map((item) => {
            const itemCls = item.primary
              ? 'min-h-[48px] flex flex-col items-center justify-center gap-0.5 py-1.5 text-[10.5px] font-semibold text-[#495F08] dark:text-[#B4D927] transition-transform active:scale-[0.95] cursor-pointer'
              : `relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 py-1.5 text-[10.5px] font-medium transition-colors active:scale-[0.96] cursor-pointer ${
                  item.active
                    ? 'text-[var(--studio-ink)] font-semibold'
                    : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                }`;
            const content = item.primary ? (
              <>
                <span className="h-8 w-8 rounded-full bg-[#6E8B14] dark:bg-[#B4D927] text-white dark:text-zinc-950 flex items-center justify-center shadow-sm">
                  {item.icon}
                </span>
                <span className="sr-only">{item.label}</span>
              </>
            ) : (
              <>
                {item.active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 inset-x-4 h-[2px] rounded-b-full bg-[#6E8B14] dark:bg-[#B4D927]"
                  />
                )}
                <span className="relative inline-flex items-center justify-center">
                  {item.icon}
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#6E8B14] dark:bg-[#B4D927] text-white dark:text-zinc-950 text-[9.5px] font-bold tabular-nums leading-none flex items-center justify-center">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </span>
                <span className="truncate max-w-[64px]">{item.label}</span>
              </>
            );
            return item.href ? (
              <Link key={item.id} href={item.href} aria-current={item.active ? 'page' : undefined} className={itemCls}>
                {content}
              </Link>
            ) : (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                aria-label={item.primary ? item.label : undefined}
                className={itemCls}
              >
                {content}
              </button>
            );
          })}

          {!hideMobileMore && (
            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              aria-label="Mostrar más opciones"
              aria-expanded={mobileMoreOpen}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 py-1.5 text-[10.5px] font-medium transition-colors active:scale-[0.96] cursor-pointer ${
                mobileMoreOpen ? 'text-[var(--studio-ink)] font-semibold' : 'text-[var(--studio-muted)]'
              }`}
            >
              {mobileMoreOpen && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-4 h-[2px] rounded-b-full bg-[#6E8B14] dark:bg-[#B4D927]"
                />
              )}
              <MoreHorizontal className="w-4 h-4" />
              <span>Más</span>
            </button>
          )}
        </nav>
      )}

      {!disableCommandPalette && <CommandPaletteSitto />}
      <ConfirmLogoutModal
        open={logoutConfirmOpen}
        userName={sesionAuthActiva?.nombre}
        userHandle={sesionAuthActiva?.username}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
    </div>
  );
}
