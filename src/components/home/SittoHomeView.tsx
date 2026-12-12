'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  Calculator,
  CheckCircle2,
  Coffee,
  Compass,
  FileText,
  Layers,
  Lock,
  LogIn,
  MapPin,
  Menu,
  Moon,
  Package,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { isSittoErpEnabled } from '@/lib/sitto-public-flags';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

type TabShowcaseHome = 'ERP' | 'WORKSPACES' | 'ECOSISTEMA' | 'GUIA';
type PlanShowcaseId = 'ENTRADA' | 'EQUIPO' | 'ENTERPRISE';

interface GuideStrengthItem {
  title: string;
  detail: string;
}

interface GuideMetricItem {
  label: string;
  value: string;
}

interface GuideTopicItem {
  id: string;
  label: string;
  summary: string;
  strengths: [GuideStrengthItem, GuideStrengthItem, GuideStrengthItem];
  focusTitle: string;
  ruleNote: string;
  metrics: [GuideMetricItem, GuideMetricItem];
  audience: string;
  roles: string[];
  ctaLabel: string;
  ctaHref: string;
  icon: React.ReactNode;
}

const GUIDE_TABS: {
  id: TabShowcaseHome;
  stepNumber: string;
  label: string;
  caption: string;
  imageSrc: string;
  imageAlt: string;
  icon: React.ReactNode;
}[] = [
  {
    id: 'ERP',
    stepNumber: '01',
    label: 'Sitto ERP',
    caption:
      'Gestión administrativa y contable para Paraguay: finanzas PYG/USD, compras, ventas, inventario y RR. HH. en entorno aislado.',
    imageSrc: '/home/erp-office.jpg',
    imageAlt:
      'Directivos revisando resultados financieros y métricas empresariales con laptop en oficina iluminada',
    icon: <Building2 className="w-4 h-4" aria-hidden="true" />,
  },
  {
    id: 'WORKSPACES',
    stepNumber: '02',
    label: 'Sitto Workspaces',
    caption:
      'Coordinación híbrida semanal y red de Coworkings, Oficinas Privadas, Cafeterías y Otros en Asunción y Central.',
    imageSrc: '/home/workspaces-cowork.jpg',
    imageAlt:
      'Pasillo arquitectónico con salas vidriadas contemporáneas dentro de la red Sitto Workspaces',
    icon: <Layers className="w-4 h-4" aria-hidden="true" />,
  },
  {
    id: 'ECOSISTEMA',
    stepNumber: '03',
    label: 'Ecosistema',
    caption:
      'Cómo conviven Sitto ID, Sitto Wallet y ambas plataformas sin mezclar datos contables con la operación diaria de espacios.',
    imageSrc: '/home/ecosystem-team.jpg',
    imageAlt:
      'Equipo colaborando con laptops alrededor de mesa de trabajo compartida en el ecosistema Sitto',
    icon: <Sparkles className="w-4 h-4" aria-hidden="true" />,
  },
  {
    id: 'GUIA',
    stepNumber: '04',
    label: 'Guía rápida',
    caption:
      'Elegí por dónde empezar según tu momento operativo y activá tu cuenta con verificación segura.',
    imageSrc: '/home/guide-cafe.jpg',
    imageAlt:
      'Cafetería moderna con mesas amplias e iluminación cálida conectada a Sitto para trabajo remoto',
    icon: <Compass className="w-4 h-4" aria-hidden="true" />,
  },
];

const GUIDE_CONTENT: Record<TabShowcaseHome, GuideTopicItem[]> = {
  ERP: [
    {
      id: 'erp-finanzas',
      label: 'Finanzas y Contabilidad',
      summary:
        'Centralizá el plan de cuentas, libro diario multimoneda, cierres de período, bancos e informes de resultados en tiempo real.',
      strengths: [
        {
          title: 'Asientos automáticos',
          detail:
            'Cada venta, compra o pago impacta directo en el Libro Mayor sin doble carga.',
        },
        {
          title: 'PYG y USD nativos',
          detail:
            'Cotización multimoneda con saldos actualizados en guaraníes y dólares.',
        },
        {
          title: 'Conciliación clara',
          detail:
            'Bancos, cajas y flujo financiero ordenados para cierres mensuales rápidos.',
        },
      ],
      focusTitle: 'Trazabilidad contable sin planillas',
      ruleNote:
        'Opera de forma 100% independiente con plan de cuentas, centros de costo y sesiones corporativas aisladas por empresa.',
      metrics: [
        { label: 'Módulos integrados', value: '16 áreas' },
        { label: 'Monedas base', value: 'PYG · USD' },
      ],
      audience: 'Dirección, Administración y Contabilidad',
      roles: ['Gerencia General', 'Contadores', 'Tesorería'],
      ctaLabel: 'Entrar a Sitto ERP',
      ctaHref: '/erp',
      icon: <Calculator className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'erp-fiscal',
      label: 'Facturación y Fiscal PY',
      summary:
        'Operá con validación RUC Módulo 11, series documentales por sucursal y libros fiscales listos para cumplimiento en Paraguay.',
      strengths: [
        {
          title: 'RUC Módulo 11',
          detail:
            'Verificación automática de dígito verificador y datos fiscales de clientes.',
        },
        {
          title: 'Timbrado y series',
          detail:
            'Control de vencimientos, puntos de expedición y numeración correlativa.',
        },
        {
          title: 'Libros RG 90 e IVA',
          detail:
            'Reportes de IVA 10%, 5% y exentas preparados para declaración mensual.',
        },
      ],
      focusTitle: 'Cumplimiento paraguayo integrado',
      ruleNote:
        'Diseñado bajo reglas tributarias de Paraguay para emitir y conciliar comprobantes comerciales con respaldo contable.',
      metrics: [
        { label: 'Validación RUC', value: 'Módulo 11' },
        { label: 'Exportación fiscal', value: 'IVA · RG 90' },
      ],
      audience: 'Administración Comercial y Estudios Contables',
      roles: ['Facturación', 'Contabilidad', 'Auditores'],
      ctaLabel: 'Abrir Facturación en ERP',
      ctaHref: '/erp/sales/invoices',
      icon: <FileText className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'erp-comercial-stock',
      label: 'Ventas, Compras e Inventario',
      summary:
        'Controlá el ciclo completo desde cotizaciones y pedidos hasta entregas, costo de ventas, reposición y cuentas por cobrar o pagar.',
      strengths: [
        {
          title: 'Stock en vivo',
          detail:
            'Diferenciá stock físico, comprometido en pedidos y disponible para venta.',
        },
        {
          title: 'Conversión en 1 clic',
          detail:
            'Pasá de oferta a pedido, entrega y factura sin volver a digitar ítems.',
        },
        {
          title: 'Listas PYG y USD',
          detail:
            'Precios por cliente, condiciones comerciales y trazabilidad por depósito.',
        },
      ],
      focusTitle: 'Operación comercial sin quiebres',
      ruleNote:
        'Conecta áreas comerciales, compras y depósitos bajo permisos estrictos según el alcance de cada equipo.',
      metrics: [
        { label: 'Valuación stock', value: 'Costo Promedio' },
        { label: 'Flujo completo', value: 'Oferta → Cobro' },
      ],
      audience: 'Equipos Comerciales, Compras y Depósitos',
      roles: ['Ventas B2B', 'Compras', 'Logística'],
      ctaLabel: 'Abrir Ventas y Logística ERP',
      ctaHref: '/erp/sales/quotations',
      icon: <Package className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'erp-rrhh',
      label: 'RR. HH. y Nómina IPS',
      summary:
        'Centralizá legajos de personal, estructura organizacional, ausencias con aprobación y pre-liquidación con aportes obrero/patronal IPS.',
      strengths: [
        {
          title: 'Legajos ordenados',
          detail:
            'Altas, cargos, sucursales e historial laboral en una sola ficha segura.',
        },
        {
          title: 'Aprobación de ausencias',
          detail:
            'Vacaciones y permisos solicitados con trazabilidad de jefatura.',
        },
        {
          title: 'Cálculo IPS automático',
          detail:
            'Pre-liquidaciones salariales con retenciones (9%) y aportes (16.5%) listos.',
        },
      ],
      focusTitle: 'Gestión de personal con privacidad',
      ruleNote:
        'Acceso segmentado por rol corporativo dentro de /erp; la coordinación diaria de equipos corre en /workspaces.',
      metrics: [
        { label: 'Cálculo legal PY', value: 'IPS 9% / 16.5%' },
        { label: 'Control acceso', value: 'Por Rol' },
      ],
      audience: 'Talento Humano y Gerencia de Operaciones',
      roles: ['RR. HH.', 'Dirección', 'Administración'],
      ctaLabel: 'Abrir Personas en ERP',
      ctaHref: '/erp/hr',
      icon: <Users className="w-4 h-4" aria-hidden="true" />,
    },
  ],
  WORKSPACES: [
    {
      id: 'ws-coworkings',
      label: 'Coworkings',
      summary:
        'Acceso ágil a coworkings verificados administrados por Sitto en Asunción y Central, con mesas listas y sin contratos rígidos.',
      strengths: [
        {
          title: 'Mapa con cupos vivos',
          detail:
            'Filtrá por zona, capacidad, Wi-Fi simétrico y disponibilidad inmediata.',
        },
        {
          title: 'Reserva para equipos',
          detail:
            'Coordiná uno o varios lugares para jornadas híbridas desde la misma vista.',
        },
        {
          title: 'Pase digital QR',
          detail:
            'Check-in en recepción y registro consolidado para tu empresa en Sitto Wallet.',
        },
      ],
      focusTitle: 'Espacios listos sin contratos largos',
      ruleNote:
        'Toda la red de venues está verificada y administrada por Sitto con facturación unificada en guaraníes.',
      metrics: [
        { label: 'Cobertura', value: 'Gran Asunción' },
        { label: 'Acceso sede', value: 'QR / PIN' },
      ],
      audience: 'Equipos híbridos, remotos y colaboradores móviles',
      roles: ['Product & Tech', 'Equipos Híbridos', 'Líderes'],
      ctaLabel: 'Explorar Coworkings',
      ctaHref: '/workspaces',
      icon: <Layers className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'ws-oficinas',
      label: 'Oficinas Privadas',
      summary:
        'Reservá oficinas cerradas y salas de reunión equipadas para sprints, entrevistas o directorios clave sin alquiler fijo mensual.',
      strengths: [
        {
          title: 'Privacidad garantizada',
          detail:
            'Salas cerradas en Eje Corporativo, Carmelitas y Villa Morra listas para usar.',
        },
        {
          title: 'Equipamiento visible',
          detail:
            'Verificá pantallas, cabinas acústicas y capacidad antes de reservar.',
        },
        {
          title: 'Presupuesto controlado',
          detail:
            'Cada reserva descuenta de la sub-billetera aprobada en Sitto Wallet.',
        },
      ],
      focusTitle: 'Reuniones clave por demanda real',
      ruleNote:
        'Pagás únicamente las jornadas o bloques reservados por tu equipo con trazabilidad de asistencia HR.',
      metrics: [
        { label: 'Modalidad', value: 'Por demanda' },
        { label: 'Control gasto', value: 'Wallet Gs.' },
      ],
      audience: 'Equipos de Proyecto, Líderes y RR. HH.',
      roles: ['Gerencias', 'Consultoras', 'People Ops'],
      ctaLabel: 'Explorar Oficinas Privadas',
      ctaHref: '/workspaces',
      icon: <Briefcase className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'ws-cafeterias',
      label: 'Cafeterías',
      summary:
        'Trabajá desde cafeterías adaptadas de la red Sitto con conectividad estable, tomas en mesa y validación en un toque.',
      strengths: [
        {
          title: 'Check-in Walk-in',
          detail:
            'Llegás, escaneás tu pase en la app y activás tu jornada al instante.',
        },
        {
          title: 'Cero fricción operativa',
          detail:
            'Sin trámites previos para visitas individuales o reuniones rápidas.',
        },
        {
          title: 'Plan Entrada gratis',
          detail:
            'Disponible desde el nivel inicial de hasta 3 usuarios sin costo mensual.',
        },
      ],
      focusTitle: 'Flexibilidad diaria en tu barrio',
      ruleNote:
        'Diseñado para jornadas móviles individuales o en duplas con registro limpio de entrada y salida.',
      metrics: [
        { label: 'Activación', value: 'Check-in 1 toque' },
        { label: 'Plan inicial', value: 'Gratis (≤3)' },
      ],
      audience: 'Colaboradores en calle y trabajo flexible',
      roles: ['Comerciales', 'Freelancers', 'Remotos'],
      ctaLabel: 'Ver Cafeterías Sitto',
      ctaHref: '/workspaces',
      icon: <Coffee className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'ws-otros',
      label: 'Otros espacios',
      summary:
        'Auditorios modulares, cabinas de grabación, terrazas y estudios verificados por Sitto para talleres y jornadas especiales.',
      strengths: [
        {
          title: 'Formatos especiales',
          detail:
            'Espacios pensados para onboarding grupal, workshops o sesiones creativas.',
        },
        {
          title: 'Horario extendido',
          detail:
            'Opciones flexibles con detalle técnico claro antes de confirmar.',
        },
        {
          title: 'Pase para asistentes',
          detail:
            'Emití ingresos ordenados para cada participante desde un único panel.',
        },
      ],
      focusTitle: 'Capacidad puntual cuando hace falta',
      ruleNote:
        'Integrado dentro del explorador de /workspaces bajo la misma gestión de pases QR y presupuestos.',
      metrics: [
        { label: 'Categoría', value: 'Eventos / Estudios' },
        { label: 'Gestión', value: 'Panel Único' },
      ],
      audience: 'Capacitaciones, grabaciones y offsites de equipo',
      roles: ['People Ops', 'Formación', 'Equipos Creativos'],
      ctaLabel: 'Explorar categoría Otros',
      ctaHref: '/workspaces',
      icon: <MapPin className="w-4 h-4" aria-hidden="true" />,
    },
  ],
  ECOSISTEMA: [
    {
      id: 'eco-sitto-id',
      label: 'Sitto ID unificado',
      summary:
        'Ingresá con una sola cuenta por @handle o correo, contraseña segura y MFA TOTP para operar en Workspaces o validar empresas en Sitto ERP.',
      strengths: [
        {
          title: 'Credenciales propias',
          detail:
            'Autenticación nativa Sitto ID con contraseña robusta y verificación TOTP.',
        },
        {
          title: 'Gate corporativo ERP',
          detail:
            'En /erp/gate validás código de sociedad o token para aislar tu sesión.',
        },
        {
          title: 'Permisos separados',
          detail:
            'Dirección administra finanzas ERP; todo el equipo colabora en Workspaces.',
        },
      ],
      focusTitle: 'Una identidad, accesos segmentados',
      ruleNote:
        'Sitto ID autentica de forma nativa sin dependencias externas; cada empresa en ERP conserva políticas propias de MFA.',
      metrics: [
        { label: 'Seguridad MFA', value: 'TOTP RFC 6238' },
        { label: 'Aislamiento', value: 'Multi-tenant' },
      ],
      audience: 'Todos los colaboradores, líderes y administradores',
      roles: ['Colaboradores', 'Líderes', 'Admin Corp'],
      ctaLabel: 'Gestionar Sitto ID',
      ctaHref: '/id',
      icon: <ShieldCheck className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'eco-wallet',
      label: 'Sitto Wallet y presupuesto',
      summary:
        'Asigná presupuestos mensuales en Guaraníes por equipo para reservar sedes aliadas sin reembolsos manuales ni tarjetas corporativas.',
      strengths: [
        {
          title: 'Sub-billeteras por área',
          detail:
            'Definí cupos por equipo o sucursal con seguimiento en vivo de consumo.',
        },
        {
          title: 'Vouchers verificables',
          detail:
            'Cada reserva genera QR y código único con auditoría de check-in real.',
        },
        {
          title: 'Liquidación transparente',
          detail:
            'Centralizá recargas SIPAP y consumos de sedes en un único resumen mensual.',
        },
      ],
      focusTitle: 'Control financiero de espacios híbridos',
      ruleNote:
        'Sitto Wallet opera dentro de /workspaces manteniendo sus movimientos separados de la contabilidad fiscal ERP.',
      metrics: [
        { label: 'Moneda Wallet', value: 'PYG (Gs.)' },
        { label: 'Validación', value: 'SHA-256 · QR' },
      ],
      audience: 'RR. HH., Finanzas Operativas y Líderes de Equipo',
      roles: ['People Ops', 'Finanzas', 'Gerencias'],
      ctaLabel: 'Abrir Sitto Wallet',
      ctaHref: '/workspaces?seccion=WALLET',
      icon: <Wallet className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'eco-arquitectura',
      label: 'Operación separada sin fricción',
      summary:
        'Workspaces ordena la semana del equipo y sus espacios físicos; ERP blinda la administración contable y comercial de la empresa.',
      strengths: [
        {
          title: 'Cero ruido operativo',
          detail:
            'El equipo técnico no ve asientos contables; administración trabaja sin distracciones.',
        },
        {
          title: 'Activación gradual',
          detail:
            'Contratá primero espacios para tu equipo o implementá ERP según tu etapa.',
        },
        {
          title: 'Mismo lenguaje visual',
          detail:
            'Un único diseño Precision Studio en Modo Oscuro y Claro para todo tu personal.',
        },
      ],
      focusTitle: 'Modularidad real para MiPyMEs',
      ruleNote:
        'Cada plataforma conserva sus rutas, vistas y controles propios para crecer sin migrar sistemas.',
      metrics: [
        { label: 'Plataformas', value: 'ERP + Workspaces' },
        { label: 'Temas', value: 'Oscuro · Claro' },
      ],
      audience: 'Fundadores, Directores y Responsables de Operaciones',
      roles: ['Dirección', 'Operaciones', 'Equipos'],
      ctaLabel: 'Abrir Gate Sitto ERP',
      ctaHref: '/erp/gate',
      icon: <Lock className="w-4 h-4" aria-hidden="true" />,
    },
  ],
  GUIA: [
    {
      id: 'guia-etapa',
      label: 'Elegí según tu etapa',
      summary:
        'En menos de un minuto ubicás el punto de partida ideal: Workspaces para equipos híbridos o ERP completo para ordenar la empresa.',
      strengths: [
        {
          title: 'Solo equipos y espacios',
          detail:
            'Comenzá gratis en /workspaces con hasta 3 personas y cafeterías walk-in.',
        },
        {
          title: 'Gestión empresarial',
          detail:
            'Activá los 16 módulos de /erp cuando necesitás finanzas, stock y ventas.',
        },
        {
          title: 'Ecosistema completo',
          detail:
            'Combiná ambos bajo Sitto ID para alinear operación diaria y administración.',
        },
      ],
      focusTitle: 'Sin sobrecarga desde el día uno',
      ruleNote:
        'No pagás por módulos que no utilizás ni obligás a tu equipo a aprender pantallas contables complejas.',
      metrics: [
        { label: 'Nivel Entrada', value: 'Gratis (≤3)' },
        { label: 'Nivel Enterprise', value: 'USD 80 – 280' },
      ],
      audience: 'Dueños de MiPyMEs, Startups y Consultoras',
      roles: ['MiPyMEs', 'Startups', 'Equipos Distribuidos'],
      ctaLabel: 'Crear cuenta gratis',
      ctaHref: '/acceso?tab=registro',
      icon: <Compass className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: 'guia-activacion',
      label: 'Activación segura en minutos',
      summary:
        'Creá tu identidad Sitto ID, invitá a tus primeros colaboradores por @handle y comenzá a operar en la web o como App instalada.',
      strengths: [
        {
          title: 'Registro guiado Sitto ID',
          detail:
            'Configurá tu @handle, contraseña segura y verificá tu acceso en segundos.',
        },
        {
          title: 'Alta de empresa o token',
          detail:
            'Creá tu organización o vinculate mediante código e invitación corporativa.',
        },
        {
          title: 'Listo en desktop y móvil',
          detail:
            'Usalo desde navegador o como App instalada con acceso rápido en iOS y Android.',
        },
      ],
      focusTitle: 'Implementación directa sin consultorías largas',
      ruleNote:
        'Todo corre desde navegador con respaldo seguro en PostgreSQL y acceso inmediato para todo Paraguay.',
      metrics: [
        { label: 'Configuración', value: '< 3 min' },
        { label: 'Cobertura', value: 'Web + PWA' },
      ],
      audience: 'Líderes, Administradores y Colaboradores',
      roles: ['Fundadores', 'RR. HH.', 'Equipos'],
      ctaLabel: 'Ir a Iniciar sesión / Registro',
      ctaHref: '/acceso?tab=registro',
      icon: <Sparkles className="w-4 h-4" aria-hidden="true" />,
    },
  ],
};

export function SittoHomeView() {
  const { sesionAuthActiva, temaVisual, setTemaVisual } = useSittoOpsStore();

  const [tabActivo, setTabActivo] = useState<TabShowcaseHome>('ERP');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [planMovil, setPlanMovil] = useState<PlanShowcaseId>('EQUIPO');
  const [topicPorTab, setTopicPorTab] = useState<Record<TabShowcaseHome, string>>({
    ERP: 'erp-finanzas',
    WORKSPACES: 'ws-coworkings',
    ECOSISTEMA: 'eco-sitto-id',
    GUIA: 'guia-etapa',
  });

  useEffect(() => {
    const root = document.documentElement;
    const isDark = temaVisual !== 'CLARO';
    root.classList.remove('sitto-high-contrast');
    root.classList.toggle('sitto-dark', isDark);
    const color = isDark ? '#090A0C' : '#F7F8FA';
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute('content', color);
    });
  }, [temaVisual]);

  const esOscuro = temaVisual !== 'CLARO';
  const currentStepIndex = Math.max(
    0,
    GUIDE_TABS.findIndex((t) => t.id === tabActivo)
  );
  const currentTabMeta = GUIDE_TABS[currentStepIndex] ?? GUIDE_TABS[0];
  const prevTabMeta =
    currentStepIndex > 0 ? GUIDE_TABS[currentStepIndex - 1] : null;
  const nextTabMeta =
    currentStepIndex < GUIDE_TABS.length - 1
      ? GUIDE_TABS[currentStepIndex + 1]
      : null;

  const currentTopics = GUIDE_CONTENT[tabActivo];
  const currentTopic =
    currentTopics.find((item) => item.id === topicPorTab[tabActivo]) ??
    currentTopics[0];

  const progressPercent = ((currentStepIndex + 1) / GUIDE_TABS.length) * 100;

  const pillContrastClass = esOscuro
    ? 'bg-[#F4F5F7] text-[#090A0C] hover:bg-white'
    : 'bg-[#0E1210] text-white hover:bg-[#1C211E]';

  const selectMobilePlan = (plan: PlanShowcaseId, elementId: string) => {
    setPlanMovil(plan);
    if (typeof document !== 'undefined') {
      document.getElementById(elementId)?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  };

  return (
    <div className="min-h-screen flex flex-col studio-canvas">
      {/* Banda 1: Barra superior sticky con resguardo de safe-area para Safari PWA */}
      <header className="sticky top-0 z-40 w-full sitto-safe-header border-b border-[var(--studio-border)] bg-[var(--studio-canvas)] md:bg-[var(--studio-canvas)]/92 md:backdrop-blur-md">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 sm:gap-7 lg:gap-9 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label={
                mobileNavOpen ? 'Cerrar menú principal' : 'Abrir menú principal'
              }
              aria-expanded={mobileNavOpen}
              className="md:hidden w-10 h-10 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[var(--studio-ink)] flex items-center justify-center cursor-pointer transition-colors shrink-0"
            >
              {mobileNavOpen ? (
                <X className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Menu className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <Link
              href="/"
              aria-label="Sitto Inicio"
              className="inline-flex items-center shrink-0"
            >
              <SittoLogo variant="color" className="h-6 w-auto" />
            </Link>

            <nav
              aria-label="Navegación principal Home"
              className="hidden md:flex items-center gap-6 text-[13.5px] font-medium text-[var(--studio-body)]"
            >
              <a
                href="#previsualizacion-sitto"
                className="hover:text-[var(--studio-ink)] transition-colors"
              >
                Recorrido guiado
              </a>
              <a
                href="#flujo-sitto"
                className="hover:text-[var(--studio-ink)] transition-colors"
              >
                Flujo operativo
              </a>
              <a
                href="#planes-sitto"
                className="hover:text-[var(--studio-ink)] transition-colors"
              >
                Planes
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTemaVisual(esOscuro ? 'CLARO' : 'OSCURO')}
              aria-label={
                esOscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'
              }
              title={
                esOscuro ? 'Cambiar a Crisp Light' : 'Cambiar a Obsidian Dark'
              }
              className="w-10 h-10 rounded-full border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[var(--studio-body)] hover:text-[var(--studio-ink)] flex items-center justify-center cursor-pointer transition-colors"
            >
              {esOscuro ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <Link
              href={sesionAuthActiva ? '/id' : '/acceso?tab=login'}
              className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-full text-[12.5px] sm:text-[13px] font-semibold inline-flex items-center gap-2 transition-colors ${pillContrastClass}`}
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="max-w-[112px] sm:max-w-none truncate">
                {sesionAuthActiva ? sesionAuthActiva.nombre : 'Iniciar sesión'}
              </span>
            </Link>
          </div>
        </div>

        {mobileNavOpen && (
          <nav
            aria-label="Menú móvil Sitto"
            className="md:hidden border-t border-[var(--studio-border)] bg-[var(--studio-surface)] px-4 py-3 space-y-1 sitto-fade-up"
          >
            <a
              href="#previsualizacion-sitto"
              onClick={() => setMobileNavOpen(false)}
              className="flex items-center justify-between min-h-[40px] px-3 rounded-[10px] text-[13.5px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
            >
              <span>Recorrido guiado</span>
              <ArrowRight
                className="w-3.5 h-3.5 text-[var(--studio-muted)]"
                aria-hidden="true"
              />
            </a>
            <a
              href="#flujo-sitto"
              onClick={() => setMobileNavOpen(false)}
              className="flex items-center justify-between min-h-[40px] px-3 rounded-[10px] text-[13.5px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
            >
              <span>Flujo operativo</span>
              <ArrowRight
                className="w-3.5 h-3.5 text-[var(--studio-muted)]"
                aria-hidden="true"
              />
            </a>
            <a
              href="#planes-sitto"
              onClick={() => setMobileNavOpen(false)}
              className="flex items-center justify-between min-h-[40px] px-3 rounded-[10px] text-[13.5px] font-semibold text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] transition-colors"
            >
              <span>Planes y precios</span>
              <ArrowRight
                className="w-3.5 h-3.5 text-[var(--studio-muted)]"
                aria-hidden="true"
              />
            </a>
            <div className="pt-2 mt-1 border-t border-[var(--studio-border)] grid grid-cols-2 gap-2">
              <Link
                href="/erp"
                onClick={() => setMobileNavOpen(false)}
                className="min-h-[40px] px-3 rounded-[10px] studio-elevated flex items-center justify-center gap-1.5 text-[12.5px] font-bold text-[var(--studio-ink)]"
              >
                <Building2
                  className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]"
                  aria-hidden="true"
                />
                <span>Sitto ERP</span>
              </Link>
              <Link
                href="/workspaces"
                onClick={() => setMobileNavOpen(false)}
                className="min-h-[40px] px-3 rounded-[10px] studio-elevated flex items-center justify-center gap-1.5 text-[12.5px] font-bold text-[var(--studio-ink)]"
              >
                <Layers
                  className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]"
                  aria-hidden="true"
                />
                <span>Workspaces</span>
              </Link>
            </div>
          </nav>
        )}
      </header>

      <main className="flex-1 w-full">
        {/* Banda 2: Hero Precision Studio + Dual-Launcher Operativo */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[360px] sitto-hero-glow"
          />
          <div className="relative max-w-[1200px] mx-auto px-4 sm:px-8 pt-9 sm:pt-14 pb-8 sm:pb-10 space-y-7 sm:space-y-8">
            <div className="max-w-[850px] space-y-5 sitto-fade-up">
              <h1 className="text-[32px] sm:text-[50px] font-semibold tracking-[-0.035em] leading-[1.07] text-[var(--studio-ink)]">
                Gestioná tu empresa y tus espacios en un ecosistema claro
              </h1>
              <p className="text-[15px] sm:text-[17px] leading-[1.55] text-[var(--studio-body)] max-w-[62ch]">
                Operá con{' '}
                <strong className="font-semibold text-[var(--studio-ink)]">
                  Sitto ERP
                </strong>{' '}
                para controlar ventas, finanzas, compras e inventario, o entrá a{' '}
                <strong className="font-semibold text-[var(--studio-ink)]">
                  Sitto Workspaces
                </strong>{' '}
                para coordinar equipos y acceder a Coworkings, Oficinas Privadas,
                Cafeterías y Otros espacios con{' '}
                <strong className="font-semibold text-[var(--studio-ink)]">
                  Sitto Wallet
                </strong>
                .
              </p>

              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 pt-1">
                {isSittoErpEnabled() ? (
                  <>
                    <Link
                      href="/erp"
                      className={`min-h-[44px] px-5 py-2.5 rounded-full text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-colors ${pillContrastClass}`}
                    >
                      <Building2 className="w-4 h-4" aria-hidden="true" />
                      <span>Abrir Sitto ERP</span>
                    </Link>

                    <Link
                      href="/workspaces"
                      className="min-h-[44px] px-5 py-2.5 rounded-full border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[var(--studio-ink)] text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <Layers
                        className="w-4 h-4 text-[#495F08] dark:text-[#CBE766]"
                        aria-hidden="true"
                      />
                      <span>Explorar Sitto Workspaces</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </Link>
                  </>
                ) : (
                  <>
                    <Link
                      href="/workspaces"
                      className={`min-h-[44px] px-5 py-2.5 rounded-full text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-colors ${pillContrastClass}`}
                    >
                      <Layers className="w-4 h-4" aria-hidden="true" />
                      <span>Entrar a Sitto Workspaces</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </Link>

                    <Link
                      href="/acceso?producto=workspaces"
                      className="min-h-[44px] px-5 py-2.5 rounded-full border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[var(--studio-ink)] text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <LogIn className="w-4 h-4 text-[#6E8B14]" aria-hidden="true" />
                      <span>Iniciar sesión / Crear cuenta</span>
                    </Link>
                  </>
                )}
              </div>
            </div>

            {/* Dual-Launcher de Portales en gama oficial Olive-Moss */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="relative overflow-hidden rounded-[18px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 sm:p-6 flex flex-col justify-between gap-5 sitto-card-interactive hover:border-[#6E8B14]">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 sitto-dot-grid opacity-45"
                />
                <div className="relative space-y-3">
                  <span className="w-9 h-9 rounded-[10px] bg-[#6E8B14]/15 text-[#495F08] dark:text-[#CBE766] flex items-center justify-center shrink-0">
                    <Building2 className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="space-y-1.5">
                    <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
                      Sitto ERP Paraguay
                    </h2>
                    <p className="text-[13.5px] leading-relaxed text-[var(--studio-body)]">
                      Facturación comercial, POS PDV multiventa, Libro Mayor,
                      inventario en línea, bancos, socios de negocio y RR. HH. en
                      entorno corporativo aislado.
                    </p>
                  </div>
                </div>

                <div className="relative flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--studio-border)]">
                  {isSittoErpEnabled() ? (
                    <>
                      <Link
                        href="/erp"
                        className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                      >
                        <span>Ingresar a Sitto ERP</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </Link>
                      <Link
                        href="/erp/gate"
                        className="font-mono text-[12px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] transition-colors"
                      >
                        Gate corporativo →
                      </Link>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[11.5px] font-semibold text-[var(--studio-muted)]">
                      Próximamente en producción
                    </span>
                  )}
                </div>
              </div>

              <div className="relative overflow-hidden rounded-[18px] border border-[var(--studio-border)] bg-[var(--studio-surface)] p-5 sm:p-6 flex flex-col justify-between gap-5 sitto-card-interactive hover:border-[#6E8B14]">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 sitto-dot-grid opacity-45"
                />
                <div className="relative space-y-3">
                  <span className="w-9 h-9 rounded-[10px] bg-[#6E8B14]/15 text-[#495F08] dark:text-[#CBE766] flex items-center justify-center shrink-0">
                    <Compass className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="space-y-1.5">
                    <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-[var(--studio-ink)]">
                      Sitto Workspaces y Sedes Aliadas
                    </h2>
                    <p className="text-[13.5px] leading-relaxed text-[var(--studio-body)]">
                      Planificación semanal de equipos, mapa de Coworkings,
                      Oficinas Privadas, Cafeterías walk-in y Otros espacios con
                      check-in QR y Sitto Wallet.
                    </p>
                  </div>
                </div>

                <div className="relative flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--studio-border)]">
                  <Link
                    href="/workspaces"
                    className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                  >
                    <span>Ir a Sitto Workspaces</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/acceso"
                    className="font-mono text-[12px] text-[var(--studio-muted)] hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Sitto ID por credenciales →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Banda 3: Recorrido Guiado Inmersivo en 4 Etapas + Fotografía Editorial */}
        <section
          id="previsualizacion-sitto"
          aria-label="Recorrido guiado de soluciones Sitto"
          className="max-w-[1200px] mx-auto px-4 sm:px-8 pb-12 sm:pb-16"
        >
          <div
            id="guia-sitto"
            className="relative overflow-hidden rounded-[22px] border border-[var(--studio-border)] bg-[var(--studio-rail)] pt-6 sm:pt-8 px-4 sm:px-8 pb-5 sm:pb-8 space-y-5 sm:space-y-6"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[280px] sitto-hero-glow"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 sitto-dot-grid opacity-30"
            />

            {/* Stepper Guiado: 01 Sitto ERP → 02 Sitto Workspaces → 03 Ecosistema → 04 Guía rápida */}
            <div className="relative space-y-3">
              <div
                role="tablist"
                aria-label="Recorrido por etapas del ecosistema Sitto"
                className="flex flex-nowrap sm:grid sm:grid-cols-4 overflow-x-auto no-scrollbar gap-2 pb-0.5"
              >
                {GUIDE_TABS.map((tab, idx) => {
                  const active = tabActivo === tab.id;
                  const passed = idx < currentStepIndex;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTabActivo(tab.id)}
                      className={`min-h-[44px] px-3.5 py-2.5 rounded-[12px] border text-left flex items-center justify-between gap-2.5 shrink-0 sm:shrink cursor-pointer transition-all ${
                        active
                          ? 'bg-[#243016] text-[#EBF1DC] border-[#364720]'
                          : passed
                            ? 'bg-[var(--studio-surface)] border-[#6E8B14]/45 text-[var(--studio-ink)] hover:border-[#6E8B14]'
                            : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:border-[#6E8B14]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span
                          className={`font-mono text-[11px] font-bold px-1.5 py-0.5 rounded-[6px] tabular-nums ${
                            active
                              ? 'bg-[#B4D927] text-[#0E1210]'
                              : passed
                                ? 'bg-[#ECF4CE] dark:bg-[#19210E] text-[#495F08] dark:text-[#CBE766]'
                                : 'studio-elevated text-[var(--studio-muted)]'
                          }`}
                        >
                          {tab.stepNumber}
                        </span>
                        <span className="text-[12.5px] sm:text-[13px] font-bold truncate">
                          {tab.label}
                        </span>
                      </span>
                      <span
                        className={
                          active
                            ? 'text-[#B4D927] shrink-0'
                            : 'text-[var(--studio-muted)] shrink-0'
                        }
                      >
                        {tab.icon}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                <div className="h-[2.5px] w-full rounded-full bg-[var(--studio-border)] overflow-hidden">
                  <div
                    className="h-full bg-[#6E8B14] dark:bg-[#B4D927] transition-[width] duration-300 ease-out"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] sm:text-[13px]">
                  <p className="text-[var(--studio-body)] max-w-2xl">
                    {currentTabMeta.caption}
                  </p>
                  <span className="font-mono text-[11.5px] font-bold text-[#495F08] dark:text-[#CBE766] tabular-nums shrink-0">
                    Paso {currentTabMeta.stepNumber} / 0{GUIDE_TABS.length}
                  </span>
                </div>
              </div>
            </div>

            {/* Selector horizontal de pilares de la etapa */}
            <div
              aria-label={`Categorías de ${currentTabMeta.label}`}
              className="relative flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar gap-2 pb-1"
            >
              {currentTopics.map((topic) => {
                const selected = currentTopic.id === topic.id;
                return (
                  <button
                    key={topic.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() =>
                      setTopicPorTab((prev) => ({
                        ...prev,
                        [tabActivo]: topic.id,
                      }))
                    }
                    className={`min-h-[38px] px-3.5 py-2 rounded-[10px] text-[12.5px] inline-flex items-center gap-2 shrink-0 whitespace-nowrap border cursor-pointer transition-colors ${
                      selected
                        ? 'studio-pill-active font-bold'
                        : 'bg-[var(--studio-surface)] border-[var(--studio-border)] text-[var(--studio-body)] hover:text-[var(--studio-ink)] hover:border-[#6E8B14] font-medium'
                    }`}
                  >
                    <span
                      className={
                        selected
                          ? 'text-[#B4D927]'
                          : 'text-[#495F08] dark:text-[#CBE766]'
                      }
                    >
                      {topic.icon}
                    </span>
                    <span>{topic.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Canvas inmersivo 7 / 5 con foto editorial Unsplash */}
            <div
              key={`stage-${tabActivo}-${currentTopic.id}`}
              className="relative grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch sitto-stage-in"
            >
              {/* Columna 1 (7 cols): Fortalezas + Acciones + Controles de Recorrido */}
              <div className="lg:col-span-7 studio-card rounded-[16px] p-5 sm:p-7 flex flex-col justify-between gap-6">
                <div className="space-y-5">
                  <h2 className="text-[20px] sm:text-[25px] font-bold tracking-[-0.025em] leading-[1.15] text-[var(--studio-ink)]">
                    {currentTopic.label}
                  </h2>

                  <p className="text-[13.5px] sm:text-[14.5px] leading-relaxed text-[var(--studio-body)]">
                    {currentTopic.summary}
                  </p>

                  {/* 3 Fortalezas en tarjetas limpias */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    {currentTopic.strengths.map((item) => (
                      <div
                        key={item.title}
                        className="rounded-[12px] studio-elevated p-3.5 space-y-1.5 flex flex-col justify-between"
                      >
                        <div className="flex items-start gap-2">
                          <CheckCircle2
                            className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] mt-0.5 shrink-0"
                            aria-hidden="true"
                          />
                          <p className="text-[13px] font-bold text-[var(--studio-ink)] leading-snug">
                            {item.title}
                          </p>
                        </div>
                        <p className="text-[12px] leading-relaxed text-[var(--studio-body)]">
                          {item.detail}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <Link
                      href={currentTopic.ctaHref}
                      className="min-h-[42px] px-5 py-2.5 rounded-full bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <span>{currentTopic.ctaLabel}</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </Link>

                    <Link
                      href="/acceso?tab=registro"
                      className="min-h-[42px] px-4 py-2 rounded-full border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[var(--studio-body)] hover:text-[var(--studio-ink)] text-[12.5px] font-semibold inline-flex items-center justify-center transition-colors"
                    >
                      Crear cuenta gratis
                    </Link>
                  </div>

                  {/* Navegación guiada entre etapas */}
                  <div className="pt-3.5 border-t border-[var(--studio-border)] flex flex-wrap items-center justify-between gap-2.5">
                    {prevTabMeta ? (
                      <button
                        type="button"
                        onClick={() => setTabActivo(prevTabMeta.id)}
                        className="min-h-[38px] px-3 py-1.5 rounded-[10px] studio-elevated hover:border-[#6E8B14] text-[12px] font-semibold text-[var(--studio-body)] hover:text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {prevTabMeta.stepNumber} · {prevTabMeta.label}
                        </span>
                      </button>
                    ) : (
                      <span className="font-mono text-[11.5px] text-[var(--studio-muted)]">
                        Inicio del recorrido · Etapa 01
                      </span>
                    )}

                    {nextTabMeta ? (
                      <button
                        type="button"
                        onClick={() => setTabActivo(nextTabMeta.id)}
                        className="min-h-[40px] px-4 py-2 rounded-[10px] studio-elevated hover:border-[#6E8B14] text-[12.5px] font-bold text-[var(--studio-ink)] inline-flex items-center gap-1.5 cursor-pointer transition-colors ml-auto"
                      >
                        <span>
                          Siguiente: {nextTabMeta.stepNumber} ·{' '}
                          {nextTabMeta.label}
                        </span>
                        <ArrowRight
                          className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]"
                          aria-hidden="true"
                        />
                      </button>
                    ) : (
                      <a
                        href="#planes-sitto"
                        className="min-h-[40px] px-4 py-2 rounded-[10px] bg-[#243016] hover:bg-[#1B2410] text-[#EBF1DC] border border-[#364720] text-[12.5px] font-bold inline-flex items-center gap-1.5 transition-colors ml-auto"
                      >
                        <span>Ver planes para tu empresa</span>
                        <ArrowRight
                          className="w-3.5 h-3.5 text-[#B4D927]"
                          aria-hidden="true"
                        />
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {/* Columna 2 (5 cols): Tarjeta visual dividida (foto limpia + pie Cypress Forest) */}
              <div className="lg:col-span-5 flex flex-col gap-4">
                <div className="overflow-hidden rounded-[16px] border border-[#364720] bg-[#243016] flex flex-col">
                  <div className="relative aspect-[16/10] w-full overflow-hidden">
                    <Image
                      src={currentTabMeta.imageSrc}
                      alt={currentTabMeta.imageAlt}
                      fill
                      sizes="(max-width: 1024px) 100vw, 480px"
                      className="object-cover"
                    />
                  </div>
                  <div className="p-4 sm:p-5 space-y-3 border-t border-[#364720]">
                    <h3 className="text-[15.5px] sm:text-[16.5px] font-bold text-white leading-snug">
                      {currentTopic.focusTitle}
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5">
                      {currentTopic.metrics.map((m) => (
                        <div
                          key={m.label}
                          className="rounded-[10px] bg-[#1B2410] border border-[#364720] px-3 py-2 space-y-0.5"
                        >
                          <p className="font-mono text-[12.5px] sm:text-[13px] font-bold text-[#B4D927] tabular-nums truncate">
                            {m.value}
                          </p>
                          <p className="text-[11px] text-[#EBF1DC]/85 truncate">
                            {m.label}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Enfoque operativo & ¿Para quién es? */}
                <div className="flex-1 studio-card rounded-[16px] p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <h3 className="text-[14.5px] font-bold text-[var(--studio-ink)]">
                      ¿Para quién es?
                    </h3>
                    <p className="text-[13.5px] font-semibold text-[var(--studio-ink)] leading-snug">
                      {currentTopic.audience}
                    </p>
                    <p className="text-[12.5px] leading-relaxed text-[var(--studio-body)]">
                      {currentTopic.ruleNote}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {currentTopic.roles.map((role) => (
                        <span
                          key={role}
                          className="px-2.5 py-1 rounded-[8px] studio-elevated text-[11.5px] font-medium text-[var(--studio-body)]"
                        >
                          {role}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[var(--studio-border)] grid grid-cols-2 gap-2 text-[12px]">
                    <Link
                      href="/erp"
                      className="min-h-[40px] flex items-center justify-between gap-1.5 px-3 py-2 rounded-[9px] studio-elevated sitto-card-interactive hover:border-[#6E8B14] font-semibold text-[var(--studio-ink)]"
                    >
                      <span className="truncate">Sitto ERP</span>
                      <ArrowRight
                        className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766] shrink-0"
                        aria-hidden="true"
                      />
                    </Link>
                    <Link
                      href="/workspaces"
                      className="min-h-[40px] flex items-center justify-between gap-1.5 px-3 py-2 rounded-[9px] studio-elevated sitto-card-interactive hover:border-[#6E8B14] font-semibold text-[var(--studio-ink)]"
                    >
                      <span className="truncate">Workspaces</span>
                      <ArrowRight
                        className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766] shrink-0"
                        aria-hidden="true"
                      />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Banda 4: Arquitectura Operativa Estratégica */}
        <section
          id="flujo-sitto"
          aria-label="Arquitectura operativa del ecosistema Sitto"
          className="max-w-[1200px] mx-auto px-4 sm:px-8 pt-2 pb-12 sm:pb-16"
        >
          <div className="space-y-7 sm:space-y-8">
            <h2 className="text-[24px] sm:text-[30px] font-semibold tracking-[-0.025em] leading-[1.15] text-[var(--studio-ink)] max-w-[30ch]">
              Del trabajo diario del equipo a una contabilidad al día
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
              <div className="rounded-[18px] studio-card p-5 sm:p-6 space-y-3 sitto-card-interactive hover:border-[#6E8B14]">
                <h3 className="text-[18px] font-semibold text-[var(--studio-ink)]">
                  Sitto ERP · Ciclo comercial y contable real
                </h3>
                <p className="text-[14px] sm:text-[14.5px] leading-[1.6] text-[var(--studio-body)] max-w-[54ch]">
                  Recorré en vivo desde Oferta de venta y Pedido hasta Entrega,
                  Facturación comercial y Pago recibido, con inventario en línea
                  y Libro Mayor multimoneda (PYG/USD).
                </p>
                <div className="pt-1">
                  <Link
                    href="/erp/sales/quotations"
                    className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                  >
                    <span>Abrir Ciclo Comercial</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>

              <div className="rounded-[18px] studio-card p-5 sm:p-6 space-y-3 sitto-card-interactive hover:border-[#6E8B14]">
                <h3 className="text-[18px] font-semibold text-[var(--studio-ink)]">
                  Sitto Workspaces · Equipos, espacios y Sitto Wallet
                </h3>
                <p className="text-[14px] sm:text-[14.5px] leading-[1.6] text-[var(--studio-body)] max-w-[54ch]">
                  Organizá la semana Lunes a Viernes, destrabá bloqueos del equipo
                  en 1 toque y conectá a tus colaboradores con una red
                  verificada de Coworkings, Oficinas Privadas, Cafeterías
                  walk-in y Otros bajo una única partida.
                </p>
                <div className="pt-1">
                  <Link
                    href="/workspaces"
                    className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[#495F08] dark:text-[#CBE766] hover:underline"
                  >
                    <span>Explorar Sitto Workspaces</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Banda 5: Planes Oficiales Conectados — Bento Studio en 3 Niveles */}
        <section
          id="planes-sitto"
          aria-label="Planes oficiales del ecosistema Sitto Paraguay"
          className="max-w-[1200px] mx-auto px-4 sm:px-8 pt-2 pb-14 sm:pb-16"
        >
          <div className="space-y-6 sm:space-y-8">
            <div className="border-t border-[var(--studio-border)] pt-8 space-y-2">
              <h2 className="text-[24px] sm:text-[32px] font-semibold tracking-[-0.025em] leading-[1.12] text-[var(--studio-ink)]">
                Planes claros para crecer en Paraguay
              </h2>
              <p className="text-[14px] sm:text-[15px] text-[var(--studio-body)] max-w-[56ch]">
                Empezá gratis con tu equipo en espacios híbridos o escalá a
                la operación completa de Sitto ERP sin contratos rígidos.
              </p>
            </div>

            {/* Selector rápido móvil para enfocar plan al instante */}
            <div
              role="tablist"
              aria-label="Comparar planes en móvil"
              className="md:hidden grid grid-cols-3 gap-1.5 p-1 rounded-[12px] studio-card"
            >
              {(
                [
                  { id: 'ENTRADA', label: 'Entrada', target: 'plan-entrada' },
                  { id: 'EQUIPO', label: 'Equipo', target: 'plan-equipo' },
                  {
                    id: 'ENTERPRISE',
                    label: 'Enterprise',
                    target: 'plan-enterprise',
                  },
                ] as const
              ).map((item) => {
                const active = planMovil === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => selectMobilePlan(item.id, item.target)}
                    className={`min-h-[38px] px-2 py-1.5 rounded-[9px] text-[12px] font-bold cursor-pointer transition-colors ${
                      active
                        ? 'studio-pill-active'
                        : 'text-[var(--studio-body)] hover:text-[var(--studio-ink)]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 items-stretch tabular-nums">
              {/* Plan 1: Entrada */}
              <div
                id="plan-entrada"
                className={`rounded-[18px] studio-card p-5 sm:p-6 flex flex-col justify-between gap-6 transition-colors ${
                  planMovil === 'ENTRADA'
                    ? 'border-[#6E8B14] ring-1 ring-[#6E8B14]/30 md:ring-0 md:border-[var(--studio-border)]'
                    : ''
                }`}
              >
                <div className="space-y-4">
                  <h3 className="text-[18px] font-bold text-[var(--studio-ink)]">
                    Entrada
                  </h3>

                  <div>
                    <p className="text-[30px] font-bold tracking-[-0.025em] text-[var(--studio-ink)] leading-none">
                      Gratis
                    </p>
                    <p className="text-[12.5px] text-[var(--studio-muted)] mt-1.5">
                      Hasta 3 usuarios · sin costo fijo
                    </p>
                  </div>

                  <p className="text-[13.5px] leading-[1.55] text-[var(--studio-body)]">
                    Acceso a Sitto Workspaces para ordenar tareas del equipo y
                    usar cafeterías aliadas sin fricción.
                  </p>

                  <ul className="space-y-2.5 pt-2 border-t border-[var(--studio-border)] text-[12.5px] text-[var(--studio-body)]">
                    <li className="flex items-start gap-2">
                      <CheckCircle2
                        className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Tablero semanal y coordinación L–V</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2
                        className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Check-in walk-in sin costo en Cafeterías</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2
                        className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Cuenta única Sitto ID con MFA TOTP</span>
                    </li>
                  </ul>
                </div>

                <Link
                  href="/acceso?tab=registro"
                  className="min-h-[44px] w-full px-4 py-2.5 rounded-[12px] border border-[var(--studio-border-strong)] bg-[var(--studio-surface)] hover:border-[#6E8B14] text-[var(--studio-ink)] text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Empezar gratis</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>

              {/* Plan 2: Equipo (Destacado Electric Moss) */}
              <div
                id="plan-equipo"
                className="relative overflow-hidden rounded-[18px] studio-card border-[#6E8B14] p-5 sm:p-6 flex flex-col justify-between gap-6"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 sitto-dot-grid opacity-35"
                />
                <div className="relative space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[18px] font-bold text-[var(--studio-ink)]">
                      Equipo
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#ECF4CE] dark:bg-[#19210E] text-[#495F08] dark:text-[#CBE766] border border-[#C5DE7A] dark:border-[#364720] text-[11px] font-bold">
                      Más elegido
                    </span>
                  </div>

                  <div>
                    <p className="text-[30px] font-bold tracking-[-0.025em] text-[var(--studio-ink)] leading-none">
                      Gs. 45.000
                    </p>
                    <p className="text-[12.5px] text-[var(--studio-muted)] mt-1.5">
                      Por usuario al mes (+3 usuarios)
                    </p>
                  </div>

                  <p className="text-[13.5px] leading-[1.55] text-[var(--studio-body)]">
                    Gestión completa en Sitto Workspaces: plan flexible, sedes
                    aliadas con Sitto Wallet y control de asistencia.
                  </p>

                  <ul className="space-y-2.5 pt-2 border-t border-[var(--studio-border)] text-[12.5px] text-[var(--studio-body)]">
                    <li className="flex items-start gap-2">
                      <CheckCircle2
                        className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Todo en Entrada sin tope de integrantes</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2
                        className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        Reservas en Coworkings, Oficinas Privadas, Cafeterías y
                        Otros
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2
                        className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Sitto Wallet en Gs. con sub-billeteras por área</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2
                        className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Asientos HR y trazabilidad de presencia</span>
                    </li>
                  </ul>
                </div>

                <Link
                  href="/acceso?tab=registro&producto=workspaces"
                  className="relative min-h-[44px] w-full px-4 py-2.5 rounded-[12px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Activar Workspaces</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>

              {/* Plan 3: Enterprise (Cypress Forest Firma Sitto) */}
              <div
                id="plan-enterprise"
                className="relative overflow-hidden rounded-[18px] bg-[#243016] text-[#EBF1DC] border border-[#364720] p-5 sm:p-6 flex flex-col justify-between gap-6"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 sitto-dot-grid opacity-30"
                />
                <div className="relative space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[18px] font-bold text-white">
                      Enterprise
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-[#B4D927] border border-white/15 font-mono text-[10.5px] font-bold">
                      ERP + Workspaces
                    </span>
                  </div>

                  <div>
                    <p className="text-[30px] font-bold tracking-[-0.025em] text-white leading-none">
                      USD 80 – 280
                    </p>
                    <p className="text-[12.5px] text-[#EBF1DC]/80 mt-1.5">
                      Al mes según escala y módulos
                    </p>
                  </div>

                  <p className="text-[13.5px] leading-[1.55] text-[#EBF1DC]/90">
                    Acceso integral a Sitto ERP Paraguay y Sitto Workspaces con
                    aislamiento corporativo por empresa.
                  </p>

                  <ul className="space-y-2.5 pt-2 border-t border-white/15 text-[12.5px] text-[#EBF1DC]">
                    <li className="flex items-start gap-2">
                      <CheckCircle2
                        className="w-4 h-4 text-[#B4D927] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        16 módulos ERP: finanzas PYG/USD, ventas, compras e
                        inventario
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2
                        className="w-4 h-4 text-[#B4D927] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        Bancos, CRM, proyectos, producción y nómina IPS
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2
                        className="w-4 h-4 text-[#B4D927] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        Sitto Workspaces + Sitto Wallet corporativo incluidos
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2
                        className="w-4 h-4 text-[#B4D927] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Gate ERP (/erp/gate) con tokens y roles aislados</span>
                    </li>
                  </ul>
                </div>

                <Link
                  href="/acceso?tab=registro&producto=erp"
                  className="relative min-h-[44px] w-full px-4 py-2.5 rounded-[12px] bg-[#B4D927] hover:bg-[#CBE766] text-[#0E1210] text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Solicitar acceso ERP</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
            </div>

            {/* Franja de garantía y soporte directo en Paraguay */}
            <div className="rounded-[16px] studio-elevated p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-2.5 text-[12.5px] sm:text-[13px] text-[var(--studio-body)]">
                <ShieldCheck
                  className="w-4 h-4 text-[#495F08] dark:text-[#CBE766] mt-0.5 sm:mt-0 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  Todos los planes incluyen credenciales Sitto ID con MFA TOTP,
                  Modo Oscuro / Claro y soporte directo en Paraguay.
                </span>
              </div>
              <a
                href="https://wa.me/595982579016"
                target="_blank"
                rel="noreferrer"
                className="min-h-[40px] px-4 py-2 rounded-[10px] studio-card hover:border-[#6E8B14] text-[12.5px] font-bold text-[var(--studio-ink)] inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
              >
                <span>Consultar implementación</span>
                <ArrowRight
                  className="w-3.5 h-3.5 text-[#495F08] dark:text-[#CBE766]"
                  aria-hidden="true"
                />
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Banda 6: Footer Editorial de 5 Columnas + Wordmark Monumental de Sitto */}
      <footer className="w-full border-t border-[var(--studio-border)]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-8">
          <div className="grid grid-cols-2 lg:grid-cols-[1.55fr_repeat(4,1fr)] gap-8 sm:gap-10 pt-12 sm:pt-14 pb-12 sm:pb-16">
            {/* Columna 1: CTA Editorial Izquierda */}
            <div className="col-span-2 lg:col-span-1 space-y-5">
              <p className="text-[20px] sm:text-[23px] font-medium leading-[1.28] tracking-[-0.02em] text-[var(--studio-ink)] max-w-[24ch]">
                Empezá a ordenar las operaciones y espacios de tu empresa con
                Sitto.
              </p>
              <div>
                <Link
                  href="/acceso?tab=registro"
                  className={`min-h-[42px] px-5 py-2.5 rounded-full text-[13px] font-semibold inline-flex items-center gap-2 transition-colors ${pillContrastClass}`}
                >
                  <span>Crear cuenta y empezar</span>
                </Link>
              </div>
            </div>

            {/* Columna 2: Plataformas */}
            <div className="space-y-3 text-[13.5px]">
              <h2 className="text-[13px] font-semibold text-[var(--studio-ink)]">
                Plataformas
              </h2>
              <ul className="space-y-2.5 text-[var(--studio-body)]">
                <li>
                  <Link
                    href="/erp"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Sitto ERP
                  </Link>
                </li>
                <li>
                  <Link
                    href="/workspaces"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Sitto Workspaces
                  </Link>
                </li>
                <li>
                  <Link
                    href="/workspaces?seccion=WALLET"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Sitto Wallet
                  </Link>
                </li>
                <li>
                  <Link
                    href="/acceso"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Sitto ID
                  </Link>
                </li>
                <li>
                  <Link
                    href="/erp/gate"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Acceso a Empresa
                  </Link>
                </li>
              </ul>
            </div>

            {/* Columna 3: Módulos ERP */}
            <div className="space-y-3 text-[13.5px]">
              <h2 className="text-[13px] font-semibold text-[var(--studio-ink)]">
                Módulos ERP
              </h2>
              <ul className="space-y-2.5 text-[var(--studio-body)]">
                <li>
                  <Link
                    href="/erp/sales/quotations"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Ciclo de Ventas
                  </Link>
                </li>
                <li>
                  <Link
                    href="/erp/sales/invoices"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Facturación y Ventas B2B
                  </Link>
                </li>
                <li>
                  <Link
                    href="/erp/inventory/items"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Inventario en Vivo
                  </Link>
                </li>
                <li>
                  <Link
                    href="/erp/finance/journal-entries"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Finanzas y Mayor
                  </Link>
                </li>
                <li>
                  <Link
                    href="/erp/sales/reports"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Reportes IVA Ventas
                  </Link>
                </li>
              </ul>
            </div>

            {/* Columna 4: Espacios y Red */}
            <div className="space-y-3 text-[13.5px]">
              <h2 className="text-[13px] font-semibold text-[var(--studio-ink)]">
                Espacios y Red
              </h2>
              <ul className="space-y-2.5 text-[var(--studio-body)]">
                <li>
                  <Link
                    href="/workspaces"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Coworkings
                  </Link>
                </li>
                <li>
                  <Link
                    href="/workspaces"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Oficinas Privadas
                  </Link>
                </li>
                <li>
                  <Link
                    href="/workspaces"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Cafeterías
                  </Link>
                </li>
                <li>
                  <Link
                    href="/workspaces"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Otros espacios
                  </Link>
                </li>
                <li>
                  <Link
                    href="/workspaces?seccion=EQUIPOS"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Equipos y Modalidad
                  </Link>
                </li>
              </ul>
            </div>

            {/* Columna 5: Información */}
            <div className="space-y-3 text-[13.5px]">
              <h2 className="text-[13px] font-semibold text-[var(--studio-ink)]">
                Información
              </h2>
              <ul className="space-y-2.5 text-[var(--studio-body)]">
                <li>
                  <a
                    href="#previsualizacion-sitto"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Recorrido guiado
                  </a>
                </li>
                <li>
                  <a
                    href="#planes-sitto"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Planes y Precios
                  </a>
                </li>
                <li>
                  <Link
                    href="/erp/admin/localization"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    Localización Fiscal PY
                  </Link>
                </li>
                <li>
                  <a
                    href="https://wa.me/595982579016"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[var(--studio-ink)] transition-colors tabular-nums"
                  >
                    WhatsApp +595 982 579016
                  </a>
                </li>
                <li>
                  <a
                    href="https://www.linkedin.com/in/brguzzz/"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[var(--studio-ink)] transition-colors"
                  >
                    LinkedIn
                  </a>
                </li>
              </ul>
            </div>
          </div>

          {/* Franja inferior: Wordmark Monumental Centrado */}
          <div className="pt-8 sm:pt-12 pb-14 sm:pb-20 text-center space-y-6">
            <div className="flex justify-center">
              <SittoLogo
                variant="color"
                className="h-auto mx-auto"
                style={{ width: 'min(640px, 82vw)', height: 'auto' }}
              />
            </div>
            <p className="text-[12.5px] font-medium text-[var(--studio-muted)]">
              Asunción, Paraguay · Sitto ERP y Sitto Workspaces
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
