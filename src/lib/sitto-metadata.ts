import type { Metadata } from 'next';

export type SittoSearchParams = Record<string, string | string[] | undefined>;

export function resolveSittoBaseUrl(): URL {
  const explicit = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (explicit) {
    try {
      return new URL(explicit);
    } catch {
      // Continuar con fallback
    }
  }
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    return new URL(
      vercelUrl.startsWith('http') ? vercelUrl : `https://${vercelUrl}`
    );
  }
  return new URL('http://localhost:3000');
}

function pickParam(
  searchParams: SittoSearchParams | undefined,
  key: string
): string | undefined {
  const raw = searchParams?.[key];
  if (Array.isArray(raw)) return raw[0]?.trim() || undefined;
  return typeof raw === 'string' ? raw.trim() || undefined : undefined;
}

export const SITTO_MIPYME_KEYWORDS: string[] = [
  'Sitto',
  'Sitto Ecosystems',
  'software para mipymes paraguay',
  'gestion de proyectos mipymes',
  'tableros kanban paraguay',
  'servicios profesionales asuncion',
  'salas de reuniones y coworking paraguay',
  'asesoria contable legal mipymes paraguay',
  'sitto workspace',
  'sitto connect',
  'centro id sitto',
];

export interface SittoMetadataSpec {
  title: string;
  description: string;
  path: string;
  badge?: string;
  ogTitle?: string;
  metaNote?: string;
  keywords?: string[];
  noIndex?: boolean;
  imageUrl?: string | null;
}

export function buildSittoPageMetadata(spec: SittoMetadataSpec): Metadata {
  const ogTitle = spec.ogTitle ?? spec.title;
  const badge = spec.badge ?? 'Sitto Ecosystems';
  const ogParams = new URLSearchParams({
    title: ogTitle.slice(0, 90),
    desc: spec.description.slice(0, 160),
    badge: badge.slice(0, 32),
  });
  if (spec.metaNote) {
    ogParams.set('meta', spec.metaNote.slice(0, 56));
  }
  const fallbackOgUrl = `/api/og?${ogParams.toString()}`;
  const customHttpsImage =
    spec.imageUrl && /^https:\/\/.+/i.test(spec.imageUrl.trim())
      ? spec.imageUrl.trim()
      : null;
  const ogImageUrl = customHttpsImage ?? fallbackOgUrl;

  return {
    title: spec.title,
    description: spec.description,
    keywords: spec.keywords ?? SITTO_MIPYME_KEYWORDS,
    alternates: {
      canonical: spec.path,
    },
    robots: spec.noIndex
      ? {
          index: false,
          follow: false,
        }
      : {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            'max-image-preview': 'large',
            'max-snippet': -1,
            'max-video-preview': -1,
          },
        },
    openGraph: {
      type: 'website',
      locale: 'es_PY',
      siteName: 'Sitto',
      url: spec.path,
      title: ogTitle,
      description: spec.description,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: ogTitle,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: ogTitle,
      description: spec.description,
      images: [ogImageUrl],
    },
  };
}

export function resolveHomeMetadata(): Metadata {
  return buildSittoPageMetadata({
    title: 'Sitto — Plataforma para MiPymes en Paraguay | Workspace y Connect',
    ogTitle: 'Sitto — Ordená tu MiPyme y conectá con aliados reales en Paraguay',
    description:
      'Sitto reúne las soluciones que tu MiPyme necesita en Paraguay: organizá proyectos y entregas en Workspace y encontrá servicios profesionales o espacios privados verificados en Connect con Centro ID.',
    path: '/home',
    badge: 'Sitto · Paraguay',
    metaNote: 'Gratis para empezar · Workspace + Connect',
  });
}

export function resolveOverviewMetadata(): Metadata {
  return buildSittoPageMetadata({
    title: 'Overview | Sitto Ecosystems',
    description:
      'Centro de control unificado de tu operación en Sitto Workspaces, tu actividad en Sitto Connect y tu identidad Sitto ID.',
    path: '/overview',
    badge: 'Overview · Sitto',
    noIndex: true,
  });
}

export function resolveWorkspacesMetadata(
  searchParams?: SittoSearchParams
): Metadata {
  const seccion = (pickParam(searchParams, 'seccion') ?? '').toUpperCase();
  const vista = (pickParam(searchParams, 'vista') ?? '').toUpperCase();
  const tarea = pickParam(searchParams, 'tarea');
  const nuevoProyecto = pickParam(searchParams, 'nuevoProyecto');

  if (tarea) {
    return buildSittoPageMetadata({
      title: 'Detalle de Tarea | Sitto Workspaces',
      ogTitle: 'Tarea compartida en Sitto Workspaces',
      description:
        'Consulta el estado, prioridad, responsables, subtareas, archivos adjuntos y comentarios de esta tarea en Sitto Workspaces.',
      path: '/workspaces?seccion=PROYECTOS',
      badge: 'Tarea · Workspaces',
    });
  }

  if (nuevoProyecto === '1') {
    return buildSittoPageMetadata({
      title: 'Nuevo Proyecto | Sitto Workspaces',
      description:
        'Crea un nuevo proyecto con tablero Kanban, columnas personalizadas, hitos y equipo en Sitto Workspaces.',
      path: '/workspaces?seccion=PROYECTOS&nuevoProyecto=1',
      badge: 'Proyectos · Workspaces',
    });
  }

  if (seccion === 'PROYECTOS') {
    if (vista === 'LISTA') {
      return buildSittoPageMetadata({
        title: 'Vista en Lista de Proyectos | Sitto Workspaces',
        description:
          'Explora tareas agrupadas por estado o prioridad con edición rápida y filtros en Sitto Workspaces.',
        path: '/workspaces?seccion=PROYECTOS&vista=LISTA',
        badge: 'Lista · Proyectos',
      });
    }
    if (vista === 'TABLA') {
      return buildSittoPageMetadata({
        title: 'Tabla Operativa de Proyectos | Sitto Workspaces',
        description:
          'Visualiza códigos, responsables, estimaciones, fechas límite y propiedades personalizadas en formato tabular.',
        path: '/workspaces?seccion=PROYECTOS&vista=TABLA',
        badge: 'Tabla · Proyectos',
      });
    }
    if (vista === 'CRONOGRAMA') {
      return buildSittoPageMetadata({
        title: 'Cronograma de Proyectos | Sitto Workspaces',
        description:
          'Planifica fechas de inicio, vencimientos e hitos clave de tus proyectos en línea de tiempo.',
        path: '/workspaces?seccion=PROYECTOS&vista=CRONOGRAMA',
        badge: 'Cronograma · Proyectos',
      });
    }
    if (vista === 'AJUSTES') {
      return buildSittoPageMetadata({
        title: 'Ajustes del Proyecto | Sitto Workspaces',
        description:
          'Configura identificador, visibilidad, columnas Kanban, etiquetas y miembros del proyecto.',
        path: '/workspaces?seccion=PROYECTOS&vista=AJUSTES',
        badge: 'Ajustes · Proyecto',
      });
    }
    return buildSittoPageMetadata({
      title: 'Tablero Kanban de Proyectos | Sitto Workspaces',
      description:
        'Organiza entregables en columnas Kanban, controla límites WIP y coordina prioridades con tu equipo en tiempo real.',
      path: '/workspaces?seccion=PROYECTOS',
      badge: 'Kanban · Proyectos',
    });
  }

  if (seccion === 'PANEL') {
    return buildSittoPageMetadata({
      title: 'Panel Ágil | Sitto Workspaces',
      description:
        'Resumen de tus tareas abiertas, vencimientos del día y progreso de los proyectos activos en tu workspace.',
      path: '/workspaces?seccion=PANEL',
      badge: 'Panel Ágil',
    });
  }

  if (seccion === 'TODO' || seccion === 'ALL_WORK') {
    return buildSittoPageMetadata({
      title: 'Todo el Trabajo | Sitto Workspaces',
      description:
        'Vista unificada con filtros por estado, prioridad y proyecto para todo el trabajo de tu workspace activo.',
      path: '/workspaces?seccion=TODO',
      badge: 'Todo el Trabajo',
    });
  }

  if (seccion === 'INICIATIVAS') {
    return buildSittoPageMetadata({
      title: 'Iniciativas Estratégicas | Sitto Workspaces',
      description:
        'Agrupa proyectos bajo objetivos estratégicos, monitorea su avance consolidado y comparte actualizaciones.',
      path: '/workspaces?seccion=INICIATIVAS',
      badge: 'Iniciativas',
    });
  }

  if (seccion === 'DASHBOARDS') {
    return buildSittoPageMetadata({
      title: 'Dashboards y Analítica | Sitto Workspaces',
      description:
        'Indicadores operativos, distribución por estado y seguimiento del rendimiento de proyectos y equipos.',
      path: '/workspaces?seccion=DASHBOARDS',
      badge: 'Dashboards',
    });
  }

  if (seccion === 'EQUIPO' || seccion === 'EQUIPOS') {
    return buildSittoPageMetadata({
      title: 'Equipos y Miembros | Sitto Workspaces',
      description:
        'Gestiona integrantes, roles, carga de trabajo e invitaciones activas de tu espacio de trabajo.',
      path: '/workspaces?seccion=EQUIPOS',
      badge: 'Equipos',
    });
  }

  if (seccion === 'TIPOS' || seccion === 'TYPES_WORKFLOWS') {
    return buildSittoPageMetadata({
      title: 'Tipos y Flujos de Trabajo | Sitto Workspaces',
      description:
        'Configura tipos de elementos, propiedades personalizadas y transiciones estrictas entre estados.',
      path: '/workspaces?seccion=TIPOS',
      badge: 'Tipos y Flujos',
    });
  }

  if (seccion === 'CUENTA' || seccion === 'PERFIL') {
    return buildSittoPageMetadata({
      title: 'Configuración del Workspace | Sitto Workspaces',
      description:
        'Administra ajustes generales del workspace, proyectos, invitaciones, seguridad y miembros.',
      path: '/workspaces?seccion=CUENTA',
      badge: 'Configuración',
    });
  }

  return buildSittoPageMetadata({
    title: 'Sitto Workspaces — Proyectos, Kanban y Equipos',
    description:
      'Espacio ágil para gestionar proyectos, tableros Kanban, tareas, iniciativas, dashboards y equipos en Sitto.',
    path: '/workspaces',
    badge: 'Sitto Workspaces',
  });
}

export function resolveSittoIdMetadata(
  searchParams?: SittoSearchParams
): Metadata {
  const seccion = (pickParam(searchParams, 'seccion') ?? '').toUpperCase();

  if (seccion === 'PROFILE') {
    return buildSittoPageMetadata({
      title: 'Personalizar Perfil | Centro Sitto ID',
      description:
        'Actualiza tu foto de perfil, @handle, biografía, idioma y zona horaria en tu identidad única Sitto.',
      path: '/id?seccion=PROFILE',
      badge: 'Perfil · Sitto ID',
    });
  }
  if (seccion === 'SECURITY') {
    return buildSittoPageMetadata({
      title: 'Seguridad y 2FA | Centro Sitto ID',
      description:
        'Administra la verificación en dos pasos (TOTP), cambio de contraseña, sesiones activas y bitácora de seguridad.',
      path: '/id?seccion=SECURITY',
      badge: 'Seguridad · Sitto ID',
    });
  }
  if (seccion === 'ORGANIZATIONS') {
    return buildSittoPageMetadata({
      title: 'Organizaciones y Membresías | Centro Sitto ID',
      description:
        'Consulta tus espacios vinculados, roles asignados e invitaciones pendientes en el ecosistema Sitto.',
      path: '/id?seccion=ORGANIZATIONS',
      badge: 'Organizaciones · Sitto ID',
    });
  }
  if (seccion === 'SHARING') {
    return buildSittoPageMetadata({
      title: 'Privacidad y Accesos | Centro Sitto ID',
      description:
        'Controla tus preferencias de visibilidad organizacional y consentimientos de datos.',
      path: '/id?seccion=SHARING',
      badge: 'Privacidad · Sitto ID',
    });
  }

  return buildSittoPageMetadata({
    title: 'Centro Sitto ID — Identidad Única y Perfil',
    description:
      'Tu identidad digital única para acceder a Sitto Workspaces, configurar seguridad 2FA, privacidad y organizaciones.',
    path: '/id',
    badge: 'Centro Sitto ID',
  });
}

export function resolveAccesoMetadata(
  searchParams?: SittoSearchParams
): Metadata {
  const modo = (
    pickParam(searchParams, 'tab') ??
    pickParam(searchParams, 'modo') ??
    ''
  ).toLowerCase();
  const invitacion = pickParam(searchParams, 'invitacion');

  if (invitacion) {
    return buildSittoPageMetadata({
      title: 'Unirte con Invitación | Sitto ID',
      ogTitle: 'Te invitaron a colaborar en Sitto Workspaces',
      description:
        'Inicia sesión o crea tu cuenta Sitto ID para aceptar tu invitación y sumarte al proyecto o workspace.',
      path: '/acceso',
      badge: 'Invitación · Sitto',
    });
  }

  if (modo === 'registro' || modo === 'signup') {
    return buildSittoPageMetadata({
      title: 'Crear cuenta Sitto ID | Sitto',
      description:
        'Regístrate gratis con tu correo o cuenta de Google y comienza a gestionar proyectos y equipos en Sitto Workspaces.',
      path: '/acceso?modo=registro',
      badge: 'Registro · Sitto ID',
    });
  }

  return buildSittoPageMetadata({
    title: 'Iniciar sesión | Sitto ID',
    description:
      'Accede con tu @handle, correo electrónico o cuenta de Google a Sitto Workspaces y Centro Sitto ID.',
    path: '/acceso',
    badge: 'Acceso · Sitto ID',
  });
}

const ERP_MODULE_LABELS: Record<string, { title: string; desc: string }> = {
  admin: {
    title: 'Administración y Seguridad',
    desc: 'Empresas, sucursales, timbrados fiscales, períodos contables y control de accesos en Sitto ERP.',
  },
  finance: {
    title: 'Finanzas y Contabilidad',
    desc: 'Plan de cuentas, asientos contables, conciliación y reportes financieros trazables para MiPyMEs.',
  },
  sales: {
    title: 'Ventas y Facturación',
    desc: 'Pedidos, cotizaciones, facturación y seguimiento comercial integrado en Sitto ERP.',
  },
  purchasing: {
    title: 'Compras y Proveedores',
    desc: 'Órdenes de compra, recepción de mercaderías y cuentas por pagar en Sitto ERP.',
  },
  inventory: {
    title: 'Inventario y Kardex',
    desc: 'Control de stock por depósito, movimientos trazables y valoración de inventario.',
  },
  crm: {
    title: 'CRM y Clientes',
    desc: 'Pipeline comercial, seguimiento de oportunidades y fichas de clientes.',
  },
  hr: {
    title: 'Recursos Humanos',
    desc: 'Legajos de colaboradores, asistencias y gestión operativa de talento en Paraguay.',
  },
  projects: {
    title: 'Proyectos y Costos ERP',
    desc: 'Control presupuestario, centros de costo y avance financiero de proyectos.',
  },
  banking: {
    title: 'Bancos y Tesorería',
    desc: 'Cuentas bancarias, conciliaciones, cheques y flujo de caja empresarial.',
  },
  reporting: {
    title: 'Reportes y BI',
    desc: 'Tableros gerenciales, consultas dinámicas y exportación de indicadores.',
  },
};

export function resolveErpMetadata(slug?: string[]): Metadata {
  const rootSlug = slug?.[0]?.toLowerCase() ?? '';
  const mod = rootSlug ? ERP_MODULE_LABELS[rootSlug] : undefined;
  if (mod) {
    return buildSittoPageMetadata({
      title: `${mod.title} | Sitto ERP`,
      description: mod.desc,
      path: `/erp/${slug?.join('/') ?? ''}`,
      badge: 'Sitto ERP',
    });
  }
  return buildSittoPageMetadata({
    title: 'Sitto ERP — Software de Gestión para MiPyMEs',
    description:
      'Gestión empresarial ágil y trazable para MiPyMEs en Paraguay: finanzas, ventas, compras, inventario y tesorería.',
    path: '/erp',
    badge: 'Sitto ERP',
  });
}

export function resolveErpGateMetadata(path = '/erp/gate'): Metadata {
  return buildSittoPageMetadata({
    title: 'Acceso Empresarial | Sitto ERP',
    description:
      'Selecciona tu empresa habilitada o canjea una invitación corporativa para operar en Sitto ERP.',
    path,
    badge: 'Sitto ERP Gate',
  });
}

export type CrmMetadataSection =
  | 'pipeline'
  | 'leads'
  | 'activities'
  | 'contacts'
  | 'insights'
  | 'settings';

const CRM_SECTION_META: Record<
  CrmMetadataSection,
  { title: string; description: string; path: string }
> = {
  pipeline: {
    title: 'Pipeline comercial | Sitto CRM',
    description:
      'Seguí tus oportunidades de venta en tiempo real con tablero Kanban mobile-first, montos ponderados en Gs. y próxima actividad.',
    path: '/crm',
  },
  leads: {
    title: 'Prospectos | Sitto CRM',
    description:
      'Capturá prospectos sin RUC en segundos y calificalos directamente hacia tu pipeline comercial.',
    path: '/crm/leads',
  },
  activities: {
    title: 'Agenda y seguimiento | Sitto CRM',
    description:
      'Organizá llamadas, reuniones y tareas comerciales con alertas de vencidas, para hoy y próximas.',
    path: '/crm/activities',
  },
  contacts: {
    title: 'Contactos y empresas | Sitto CRM',
    description:
      'Directorio comercial compartido de clientes y prospectos para MiPymes en Paraguay.',
    path: '/crm/contacts',
  },
  insights: {
    title: 'Resultados comerciales | Sitto CRM',
    description:
      'Embudo de conversión, ticket promedio y pronóstico comercial en guaraníes y dólares.',
    path: '/crm/insights',
  },
  settings: {
    title: 'Ajustes CRM | Sitto CRM',
    description:
      'Configurá etapas del pipeline, orígenes de prospectos y motivos de cierre comercial.',
    path: '/crm/settings',
  },
};

export function resolveCrmMetadata(section: CrmMetadataSection = 'pipeline'): Metadata {
  const meta = CRM_SECTION_META[section];
  return buildSittoPageMetadata({
    title: meta.title,
    description: meta.description,
    path: meta.path,
    badge: 'Sitto CRM',
  });
}

export function resolveConnectMetadata(
  searchParams?: SittoSearchParams
): Metadata {
  const kind = (pickParam(searchParams, 'kind') ?? '').toUpperCase();
  const city = pickParam(searchParams, 'city');

  if (kind === 'SPACE') {
    return buildSittoPageMetadata({
      title: city
        ? `Espacios Privados en ${city} para MiPymes | Sitto Connect`
        : 'Espacios Privados para MiPymes en Paraguay | Sitto Connect',
      description:
        'Oficinas privadas, salas de reuniones y puestos de trabajo verificados para MiPymes en Paraguay con capacidad, conectividad y mapa interactivo.',
      path: '/connect?kind=SPACE',
      badge: 'Connect · Espacios',
      metaNote: city ? `${city} · Tarifas claras en Gs. / USD` : 'Espacios auditados · Paraguay',
    });
  }

  if (kind === 'SERVICE') {
    return buildSittoPageMetadata({
      title: city
        ? `Servicios Profesionales en ${city} para MiPymes | Sitto Connect`
        : 'Servicios Profesionales Verificados para MiPymes | Sitto Connect',
      description:
        'Estudios contables, asesoría legal, ingeniería, marketing y tecnología auditados para empresas en Paraguay con tarifas y contacto directo.',
      path: '/connect?kind=SERVICE',
      badge: 'Connect · Servicios',
      metaNote: city ? `${city} · Contacto directo` : 'Aliados verificados · Paraguay',
    });
  }

  return buildSittoPageMetadata({
    title: 'Connect — Servicios y Espacios Verificados para MiPymes | Sitto',
    ogTitle: 'Connect — Red de servicios profesionales y espacios en Paraguay',
    description:
      'Catálogo verificado para MiPymes en Paraguay: encontrá estudios contables, asesoría legal, consultores y espacios privados con tarifas claras y contacto directo.',
    path: '/connect',
    badge: 'Connect · Paraguay',
    metaNote: 'Servicios y espacios auditados · Sitto',
  });
}

export function resolveConnectListingMetadata(
  listing: {
    slug: string;
    title: string;
    summary: string;
    natureLabel: string;
    city: string;
    listingKind: 'SERVICE' | 'SPACE';
    allyDisplayName?: string;
    priceFormatted?: string;
    coverImageUrl?: string | null;
  } | null,
  fallbackSlug?: string
): Metadata {
  if (!listing) {
    const cleanSlug = fallbackSlug ? decodeURIComponent(fallbackSlug) : 'oferta';
    return buildSittoPageMetadata({
      title: 'Oferta verificada para MiPymes | Sitto Connect',
      description:
        'Consultá tarifas claras, entregables, ubicación y contacto directo con aliados verificados en Connect.',
      path: `/connect/${encodeURIComponent(cleanSlug)}`,
      badge: 'Connect · Sitto',
      metaNote: 'Aliados verificados en Paraguay',
    });
  }

  const locationPart = listing.city ? ` · ${listing.city}` : '';
  const pricePart = listing.priceFormatted ? ` — ${listing.priceFormatted}` : '';
  const metaParts = [listing.allyDisplayName, listing.priceFormatted, listing.city].filter(Boolean);
  return buildSittoPageMetadata({
    title: `${listing.title} | Sitto Connect`,
    ogTitle: `${listing.title}${pricePart}`,
    description:
      listing.summary ||
      `${listing.natureLabel}${locationPart} ofrecido por ${
        listing.allyDisplayName ?? 'aliado verificado'
      } en Connect para MiPymes de Paraguay.`,
    path: `/connect/${encodeURIComponent(listing.slug)}`,
    badge:
      listing.listingKind === 'SPACE'
        ? `Espacio${locationPart}`
        : `Servicio${locationPart}`,
    metaNote: metaParts.join(' · ') || 'Oferta verificada · Sitto',
    imageUrl: listing.coverImageUrl ?? null,
  });
}

export function resolveConnectActivityMetadata(): Metadata {
  return buildSittoPageMetadata({
    title: 'Mi Actividad | Sitto Connect',
    description:
      'Consulta tu historial de contactos en Sitto Connect, confirma usos efectivos, califica aliados verificados o gestiona tu bandeja de confirmaciones.',
    path: '/connect/actividad',
    badge: 'Actividad · Sitto Connect',
  });
}
