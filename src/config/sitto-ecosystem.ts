import {
  SITTO_CONNECT_ONBOARDING_EMAIL,
  buildAllyOnboardingMailtoUrl,
} from '@/modules/connect/connect-domain';

export const SITTO_OFFICIAL_CHANNELS = {
  email: SITTO_CONNECT_ONBOARDING_EMAIL,
  mailto: `mailto:${SITTO_CONNECT_ONBOARDING_EMAIL}`,
  instagramHandle: 'sitto.py',
  instagramUrl: 'https://www.instagram.com/sitto.py',
  linkedinLabel: 'Sitto Paraguay',
  linkedinUrl: 'https://www.linkedin.com/in/sittoparaguay',
} as const;

export type SittoModuleId = 'workspaces' | 'connect' | 'crm' | 'id' | 'erp';

export type SittoModuleRole = 'solution' | 'core';

export type SittoModuleStatus = 'active' | 'coming_soon';

export type SittoModuleCategory =
  | 'gestion'
  | 'red'
  | 'identidad'
  | 'proximamente';

export type SittoModuleFilterCategory = 'todos' | SittoModuleCategory;

export type SittoModuleIconKey =
  | 'folder-kanban'
  | 'compass'
  | 'target'
  | 'shield-check'
  | 'building-2';

export interface SittoEcosystemModule {
  id: SittoModuleId;
  name: string;
  shortName: string;
  role: SittoModuleRole;
  roleLabel: string;
  dockLabel: string;
  tagline: string;
  description: string;
  status: SittoModuleStatus;
  statusLabel: string;
  category: SittoModuleCategory;
  categoryLabel: string;
  href: string | null;
  secondaryHref?: string;
  secondaryLabel?: string;
  icon: SittoModuleIconKey;
  image: string;
  highlights: string[];
}

export interface SittoQuickAccessItem {
  id: string;
  moduleId: SittoModuleId;
  title: string;
  subtitle: string;
  href: string;
  icon: SittoModuleIconKey;
  image: string;
  isExternalCatalog?: boolean;
}

export type SittoFaqCategoryId =
  | 'ecosistema'
  | 'workspace'
  | 'connect'
  | 'centro-id'
  | 'seguridad';

export interface SittoFaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface SittoFaqCategory {
  id: SittoFaqCategoryId;
  label: string;
  items: readonly SittoFaqItem[];
}

export const SITTO_ECOSYSTEM_MEDIA = {
  heroStudio: '/images/ecosystem/hero-studio.webp',
  teamCollab: '/images/ecosystem/team-collab.webp',
  connectAdvisor: '/images/ecosystem/connect-advisor.webp',
  sittoIdMobile: '/images/ecosystem/sitto-id-mobile.webp',
  spaceOffice: '/images/ecosystem/space-office.webp',
  spaceCafe: '/images/ecosystem/space-cafe.webp',
  pymeGrowth: '/images/ecosystem/pyme-growth.webp',
} as const;

export const SITTO_CRM_MODULE: SittoEcosystemModule = {
  id: 'crm',
  name: 'CRM',
  shortName: 'CRM',
  role: 'solution',
  roleLabel: 'Pipeline y ventas',
  dockLabel: 'Ventas y clientes',
  tagline: 'Pipeline comercial, prospectos sin RUC y seguimiento diario.',
  description:
    'Gestioná prospectos desde la primera consulta hasta el cierre con tablero Kanban mobile-first, agenda de seguimiento con semáforo y directorio compartido con ERP.',
  status: 'active',
  statusLabel: 'Activo',
  category: 'gestion',
  categoryLabel: 'Gestión',
  href: '/crm',
  secondaryHref: '/crm/leads',
  secondaryLabel: 'Prospectos',
  icon: 'target',
  image: SITTO_ECOSYSTEM_MEDIA.pymeGrowth,
  highlights: [
    'Captura rápida de prospectos sin exigir RUC inicial',
    'Tablero Kanban y lista paginada con ficha lateral Side-Peek',
    'Agenda con semáforo de vencimiento y paso a presupuesto ERP',
  ],
};

export const SITTO_ECOSYSTEM_MODULES: readonly SittoEcosystemModule[] = [
  {
    id: 'workspaces',
    name: 'Workspace',
    shortName: 'Workspace',
    role: 'solution',
    roleLabel: 'Proyectos y equipos',
    dockLabel: 'Proyectos y equipos',
    tagline: 'Proyectos, tableros Kanban y trazabilidad de equipos.',
    description:
      'Organizá proyectos, tableros Kanban, responsables, prioridades e iniciativas ágiles en un espacio rápido pensado para equipos MiPyme.',
    status: 'active',
    statusLabel: 'Activo',
    category: 'gestion',
    categoryLabel: 'Gestión',
    href: '/workspaces',
    icon: 'folder-kanban',
    image: SITTO_ECOSYSTEM_MEDIA.teamCollab,
    highlights: [
      'Tableros Kanban y vistas en lista o tabla',
      'Asignación de responsables y fechas límite',
      'Proyectos personales y espacios por organización',
    ],
  },
  {
    id: 'connect',
    name: 'Connect',
    shortName: 'Connect',
    role: 'solution',
    roleLabel: 'Servicios y espacios',
    dockLabel: 'Servicios y espacios',
    tagline: 'Servicios profesionales y espacios auditados con mapa.',
    description:
      'Catálogo verificado de servicios profesionales y espacios privados en Paraguay con mapa interactivo, contacto directo externo y confirmación.',
    status: 'active',
    statusLabel: 'Activo',
    category: 'red',
    categoryLabel: 'Red',
    href: '/connect',
    secondaryHref: '/connect/actividad',
    secondaryLabel: 'Mi Actividad',
    icon: 'compass',
    image: SITTO_ECOSYSTEM_MEDIA.connectAdvisor,
    highlights: [
      'Mapa interactivo en Asunción y Gran Asunción',
      'Contacto directo por WhatsApp y correo con aliados verificados',
      'Confirmación y reseñas trazables en Mi Actividad',
    ],
  },
  SITTO_CRM_MODULE,
  {
    id: 'erp',
    name: 'Sitto ERP',
    shortName: 'Sitto ERP',
    role: 'solution',
    roleLabel: 'Gestión empresarial',
    dockLabel: 'Finanzas y fiscal',
    tagline: 'Finanzas PYG/USD, caja PDV, inventario y control fiscal.',
    description:
      'Administración empresarial integrada para MiPymes en Paraguay con ventas, compras, stock, caja PDV, contabilidad bimoneda y cierre tributario.',
    status: 'active',
    statusLabel: 'Activo',
    category: 'gestion',
    categoryLabel: 'Gestión',
    href: '/erp',
    secondaryHref: '/erp/gate',
    secondaryLabel: 'Acceso ERP',
    icon: 'building-2',
    image: SITTO_ECOSYSTEM_MEDIA.spaceOffice,
    highlights: [
      'Ventas, compras, inventario y caja PDV con roles por sucursal',
      'Contabilidad bimoneda PYG/USD y portal para contador',
      'Creación de empresa ágil con RUC opcional en borrador',
    ],
  },
  {
    id: 'id',
    name: 'Centro ID',
    shortName: 'Centro ID',
    role: 'core',
    roleLabel: 'Identidad',
    dockLabel: 'Identidad',
    tagline: 'Identidad única, perfil y accesos.',
    description:
      'Administrá tu perfil público, preferencias, privacidad, seguridad y organizaciones desde un solo punto.',
    status: 'active',
    statusLabel: 'Activo',
    category: 'identidad',
    categoryLabel: 'Identidad',
    href: '/id',
    icon: 'shield-check',
    image: SITTO_ECOSYSTEM_MEDIA.sittoIdMobile,
    highlights: [
      'Inicio de sesión unificado entre todas las soluciones',
      'Control de privacidad, sesiones y seguridad',
      'Identidad habilitante para contactar y confirmar atenciones',
    ],
  },
] as const;

export const SITTO_SOLUTIONS: readonly SittoEcosystemModule[] =
  SITTO_ECOSYSTEM_MODULES.filter((mod) => mod.role === 'solution');

export const SITTO_CORE_MODULE: SittoEcosystemModule =
  SITTO_ECOSYSTEM_MODULES.find((mod) => mod.role === 'core') ??
  SITTO_ECOSYSTEM_MODULES[4];

export const SITTO_ECOSYSTEM_FILTER_TABS: readonly {
  id: SittoModuleFilterCategory;
  label: string;
}[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'gestion', label: 'Gestión' },
  { id: 'red', label: 'Red' },
  { id: 'identidad', label: 'Identidad' },
  { id: 'proximamente', label: 'Próximamente' },
] as const;

export const SITTO_QUICK_ACCESS_ITEMS: readonly SittoQuickAccessItem[] = [
  {
    id: 'qa-workspaces',
    moduleId: 'workspaces',
    title: 'Workspace',
    subtitle: 'Proyectos, Kanban y Equipo',
    href: '/workspaces',
    icon: 'folder-kanban',
    image: SITTO_ECOSYSTEM_MEDIA.teamCollab,
  },
  {
    id: 'qa-connect',
    moduleId: 'connect',
    title: 'Connect',
    subtitle: 'Servicios y Espacios Auditados',
    href: '/connect',
    icon: 'compass',
    image: SITTO_ECOSYSTEM_MEDIA.connectAdvisor,
  },
  {
    id: 'qa-id',
    moduleId: 'id',
    title: 'Centro ID',
    subtitle: 'Identidad y Accesos',
    href: '/id',
    icon: 'shield-check',
    image: SITTO_ECOSYSTEM_MEDIA.sittoIdMobile,
  },
  {
    id: 'qa-catalog',
    moduleId: 'connect',
    title: 'Catálogo Público',
    subtitle: 'Explorar Connect abierto',
    href: '/connect',
    icon: 'compass',
    image: SITTO_ECOSYSTEM_MEDIA.spaceCafe,
    isExternalCatalog: true,
  },
] as const;

export const SITTO_PUBLIC_FAQ_CATEGORIES: readonly SittoFaqCategory[] = [
  {
    id: 'ecosistema',
    label: 'Sitto y Ecosistema',
    items: [
      {
        id: 'faq-eco-what',
        question: '¿Qué es Sitto Ecosystems?',
        answer:
          'Sitto Ecosystems reúne soluciones pensadas para el día a día de MiPymes y equipos en Paraguay: Workspace para organizar proyectos, Connect para servicios profesionales y espacios verificados, CRM para seguimiento comercial y Sitto ERP para gestión empresarial completa de 16 módulos, todo conectado mediante Centro ID.',
      },
      {
        id: 'faq-eco-connection',
        question: '¿Cómo se conectan las soluciones entre sí?',
        answer:
          'Cada solución mantiene su propio espacio enfocado para no saturar tu pantalla, pero comparte tu misma identidad de usuario y organizaciones desde Centro ID. Así podés coordinar entregas en Workspace y resolver necesidades externas con aliados de Connect sin crear cuentas separadas.',
      },
      {
        id: 'faq-eco-pricing',
        question: '¿Tiene costo empezar a usar la plataforma?',
        answer:
          'No. Podés crear tu cuenta en Centro ID, armar tus espacios y proyectos en Workspace y explorar o contactar aliados en Connect sin costo inicial.',
      },
      {
        id: 'faq-eco-who',
        question: '¿Para qué tipo de empresas o equipos está pensado?',
        answer:
          'Está diseñado especialmente para emprendedores, estudios profesionales, comercios y MiPymes de Paraguay que buscan ordenar su trabajo interno y contar con una red confiable de aliados locales en un solo entorno.',
      },
    ],
  },
  {
    id: 'workspace',
    label: 'Workspace',
    items: [
      {
        id: 'faq-ws-start',
        question: '¿Cómo empiezo a organizar a mi equipo en Workspace?',
        answer:
          'Creás tu cuenta en Centro ID, armás tu espacio personal o de empresa e invitás a tus colaboradores con un enlace o código. Desde el primer minuto tenés proyectos, tableros Kanban, vistas en lista o tabla y seguimiento de prioridades.',
      },
      {
        id: 'faq-ws-views',
        question: '¿Qué vistas de trabajo ofrece Workspace?',
        answer:
          'Podés alternar entre tablero Kanban para mover entregas por estado, vista en lista para seguimiento ágil y tabla con filtros rápidos por responsable, prioridad o fecha límite.',
      },
      {
        id: 'faq-ws-invite',
        question: '¿Cómo sumo colaboradores o separo áreas de trabajo?',
        answer:
          'Cada espacio tiene su propio equipo, roles e invitaciones. Podés mantener proyectos personales separados de los proyectos de tu empresa y cambiar la visibilidad o permisos cuando lo necesites.',
      },
      {
        id: 'faq-ws-mobile',
        question: '¿Funciona cómodo desde el celular?',
        answer:
          'Sí. Toda la interfaz se adapta a pantallas chicas con navegación inferior directa, formularios limpios y carga progresiva por lotes para evitar listados interminables.',
      },
    ],
  },
  {
    id: 'connect',
    label: 'Connect',
    items: [
      {
        id: 'faq-con-public',
        question: '¿Puedo explorar Connect sin crear una cuenta?',
        answer:
          'Sí. El catálogo de Connect, el mapa interactivo, los filtros por ciudad, rubro o tarifa máxima y las fichas detalladas son de acceso libre. Necesitás tu cuenta de Centro ID únicamente al momento de contactar al aliado y confirmar atenciones.',
      },
      {
        id: 'faq-con-contact',
        question: '¿Cómo se coordina y paga un servicio o espacio en Connect?',
        answer:
          'Connect facilita el contacto directo con el aliado que elegiste a través de sus canales habilitados. La coordinación de fechas, alcance y pago se acuerda directamente entre ustedes, sin intermediarios ocultos.',
      },
      {
        id: 'faq-con-double-confirm',
        question: '¿Cómo funciona la confirmación en Mi Actividad?',
        answer:
          'Cada vez que iniciás contacto desde una ficha, el registro queda guardado en tu sección Mi Actividad. Cuando se concreta el servicio o uso del espacio, tanto vos como el aliado confirman la atención para habilitar reseñas verificadas.',
      },
      {
        id: 'faq-con-ally',
        question: '¿Cómo me postulo como aliado para ofrecer servicios o espacios?',
        answer:
          'Necesitás una cuenta activa en Centro ID. Desde la opción Sumarme como aliado enviás los datos de tu empresa por correo oficial (sittoadministracion@gmail.com), Instagram (@sitto.py) o LinkedIn al equipo de Sitto para auditoría y publicación en el catálogo.',
      },
    ],
  },
  {
    id: 'centro-id',
    label: 'Centro ID y Privacidad',
    items: [
      {
        id: 'faq-id-what',
        question: '¿Qué gestiono desde Centro ID?',
        answer:
          'Centro ID es tu panel personal de identidad: editás nombre, foto de perfil, biografía, usuario, preferencias visuales, organizaciones asociadas y controles de acceso para toda la plataforma.',
      },
      {
        id: 'faq-id-privacy',
        question: '¿Qué información de mi perfil ven otras personas?',
        answer:
          'Por defecto, únicamente se muestran tu usuario, nombre visible, foto de perfil, biografía y rol. Datos privados como correo electrónico, teléfono, zona y horario permanecen ocultos hasta que decidas habilitarlos manualmente en Centro ID.',
      },
      {
        id: 'faq-id-sessions',
        question: '¿Puedo revisar dónde dejé mi sesión abierta?',
        answer:
          'Sí. Desde Centro ID consultás los dispositivos y navegadores con sesión activa y podés cerrar acceso de forma inmediata cuando dejás de usar un equipo.',
      },
    ],
  },
  {
    id: 'seguridad',
    label: 'Seguridad y Futuro',
    items: [
      {
        id: 'faq-sec-audit',
        question: '¿Cómo se verifican los aliados publicados en Connect?',
        answer:
          'Todas las fichas de servicios y espacios pasan por revisión manual del equipo de Sitto antes de mostrarse en el catálogo, y las reseñas visibles corresponden únicamente a atenciones confirmadas por ambas partes.',
      },
      {
        id: 'faq-sec-access',
        question: '¿Cómo se protege el acceso a mi cuenta?',
        answer:
          'Podés ingresar con tus credenciales propias o con tu cuenta de Google, mantener sesiones protegidas por dispositivo y cerrar sesión de forma completa limpiando el acceso local al instante.',
      },
      {
        id: 'faq-sec-erp',
        question: '¿Cómo funciona el acceso a Sitto ERP y CRM?',
        answer:
          'El acceso empresarial opera mediante el Portal Gate con regla 1 a 1: Centro ID aporta tu usuario, y vos ingresás con el Código de Empresa y tu credencial dedicada a una sola empresa por sesión. Podés crear hasta 1 empresa en Core, hasta 2 en Pro o 3+ en Enterprise, y operar los 16 módulos desde celular o escritorio.',
      },
    ],
  },
] as const;

export const SITTO_PUBLIC_FAQ_ITEMS: readonly SittoFaqItem[] =
  SITTO_PUBLIC_FAQ_CATEGORIES.flatMap((category) => category.items);

export const SITTO_OVERVIEW_FAQ_ITEMS: readonly SittoFaqItem[] = [
  {
    id: 'ov-faq-1',
    question: '¿Cómo invito miembros a mi proyecto en Workspace?',
    answer:
      'Ingresá a Workspace, abrí la configuración del espacio o proyecto y generá un enlace o código de invitación para compartir con tu equipo.',
  },
  {
    id: 'ov-faq-2',
    question: '¿Dónde confirmo un servicio contratado en Connect?',
    answer:
      'En Mi Actividad podés confirmar los contactos que realizaste y dejar una valoración verificada una vez que el aliado valide la atención.',
  },
  {
    id: 'ov-faq-3',
    question: '¿Qué necesito si soy aliado en Connect?',
    answer:
      'Mantener tu perfil en Centro ID actualizado y revisar tu Bandeja de Aliado en Mi Actividad para validar atenciones dentro del plazo de 7 días.',
  },
  {
    id: 'ov-faq-4',
    question: '¿Cómo ingreso a Sitto ERP y CRM con mi cuenta actual?',
    answer:
      'Tu cuenta de Centro ID provee tu usuario directamente al Portal Gate: ahí ingresás con el Código de Empresa y la credencial asignada bajo una sesión aislada 1 a 1.',
  },
] as const;

export const SITTO_ALL_ECOSYSTEM_MODULES: readonly SittoEcosystemModule[] = [
  ...SITTO_ECOSYSTEM_MODULES,
] as const;

export function getEcosystemModuleById(id: SittoModuleId): SittoEcosystemModule {
  const found = SITTO_ALL_ECOSYSTEM_MODULES.find((mod) => mod.id === id);
  if (!found) {
    return SITTO_ECOSYSTEM_MODULES[0];
  }
  return found;
}

export function filterEcosystemModules(
  category: SittoModuleFilterCategory
): SittoEcosystemModule[] {
  if (category === 'todos') {
    return [...SITTO_ECOSYSTEM_MODULES];
  }
  return SITTO_ECOSYSTEM_MODULES.filter((mod) => mod.category === category);
}

export function buildOfficialAllyContactLinks(handle?: string): {
  emailAddress: string;
  mailtoHref: string;
  instagramHandle: string;
  instagramUrl: string;
  linkedinUrl: string;
} {
  const cleanHandle = (handle ?? '').trim().replace(/^@+/, '') || 'mi_usuario';
  return {
    emailAddress: SITTO_OFFICIAL_CHANNELS.email,
    mailtoHref: buildAllyOnboardingMailtoUrl({
      businessName: 'Postulación desde Sitto Ecosystems',
      kind: 'SERVICE',
      category: '',
      city: 'Asunción / Central',
      sittoHandle: cleanHandle,
      notes: 'Solicito auditoría para publicar servicios o espacios en Connect.',
    }),
    instagramHandle: SITTO_OFFICIAL_CHANNELS.instagramHandle,
    instagramUrl: SITTO_OFFICIAL_CHANNELS.instagramUrl,
    linkedinUrl: SITTO_OFFICIAL_CHANNELS.linkedinUrl,
  };
}
