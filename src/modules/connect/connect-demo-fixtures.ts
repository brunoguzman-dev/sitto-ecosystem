import type {
  ConnectCatalogFacetsDto,
  ConnectCatalogResponseDto,
  ConnectListingDetailDto,
  ConnectListingSummaryDto,
} from '@/modules/connect/connect-domain';

const DEMO_LISTING_DETAILS: ConnectListingDetailDto[] = [
  {
    listingId: '019a0000-0000-7000-8000-000000000101',
    slug: 'consultoria-contable-tributaria-mipyme',
    listingKind: 'SERVICE',
    title: 'Consultoría Contable & Tributaria Mensual (MiPyME)',
    summary:
      'Liquidación de IVA/IRE, ordenamiento contable mensual y tablero financiero en tiempo real para pequeñas y medianas empresas en Paraguay.',
    description:
      'Servicio integral pensado para MiPyMEs comerciales, estudios y startups en Paraguay que necesitan orden tributario ante la DNIT, balances claros y acompañamiento ejecutivo quincenal.',
    nature: 'CONTABLE_FINANCIERA',
    natureLabel: 'Contabilidad y Finanzas',
    category: 'Contabilidad y Tributación',
    coverageMode: 'HYBRID',
    priceAmount: 850000,
    currency: 'PYG',
    priceUnit: 'MES',
    capacity: null,
    city: 'Asunción',
    zone: 'Microcentro',
    address: 'Palma 432 c/ Alberdi, Piso 4',
    lat: -25.2809,
    lng: -57.6348,
    coverImageUrl:
      'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?auto=format&fit=crop&w=1200&q=80',
    isPopular: true,
    scoreCurrent: 98,
    avgRating: 4.9,
    verifiedReviewsCount: 18,
    status: 'PUBLISHED',
    hasWhatsapp: false,
    hasEmail: true,
    requirements: [
      'Acceso al sistema Marangatu (usuario delegado)',
      'Extractos bancarios del mes en curso y comprobantes de compras/ventas',
    ],
    conditions: [
      'Presentación mensual sujeta a entrega de comprobantes hasta el día 5 hábil',
    ],
    amenities: [],
    ally: {
      allyId: '019a0000-0000-7000-8000-000000000001',
      slug: 'finanzapy-consultores',
      displayName: 'FinanzaPy Consultores S.R.L.',
      legalName: 'FinanzaPy Consultoría Empresarial S.R.L.',
      logoUrl:
        'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?auto=format&fit=crop&w=400&q=80',
      verifiedBadge: true,
      city: 'Asunción',
      zone: 'Microcentro',
      websiteUrl: null,
      bio: 'Estudio contable y financiero especializado en MiPyMEs comerciales, de servicios y startups en Paraguay.',
    },
    media: [
      {
        mediaId: 'med-101-1',
        publicUrl:
          'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?auto=format&fit=crop&w=1200&q=80',
        altText: 'Asesoría contable y financiera',
        sortOrder: 0,
        isCover: true,
      },
      {
        mediaId: 'med-101-2',
        publicUrl:
          'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=1200&q=80',
        altText: 'Tablero financiero MiPyME',
        sortOrder: 1,
        isCover: false,
      },
      {
        mediaId: 'med-101-3',
        publicUrl:
          'https://images.unsplash.com/photo-1521791136064-7986c2920216?auto=format&fit=crop&w=1200&q=80',
        altText: 'Reunión de cierre mensual',
        sortOrder: 2,
        isCover: false,
      },
    ],
    serviceSpecs: {
      modality: 'hybrid',
      coverage: 'Asunción, Gran Asunción y remoto nacional',
      response_time: '< 4 horas hábiles',
      estimated_duration: 'Plan mensual recurrente (alta en 48 h)',
      deliverables: [
        'Presentación puntual de IVA mensual y declaraciones DNIT (Marangatu)',
        'Estado de resultados mensual con márgenes por línea de negocio',
        'Control de vencimientos fiscales, IPS y MTESS',
        'Sesión ejecutiva quincenal de revisión de flujo de caja',
      ],
      exclusions: [
        'Tasas municipales o multas por presentaciones previas vencidas',
        'Auditoría forense de ejercicios anteriores sin presupuesto previo',
      ],
      client_requirements: [
        'Acceso al sistema Marangatu (usuario delegado)',
        'Extractos bancarios del mes en curso y comprobantes de compras/ventas',
      ],
      iva_included: true,
    },
    spaceSpecs: null,
    reviews: [
      {
        reviewId: '019a0000-0000-7000-8000-000000000901',
        rating: 5,
        comment:
          'Ordenaron nuestra contabilidad en menos de dos semanas y hoy recibimos el resumen financiero cada fin de mes sin sorpresas.',
        authorName: 'Camila Benítez',
        authorHandle: 'camilab',
        createdAt: '2026-12-08T15:30:00.000Z',
      },
      {
        reviewId: '019a0000-0000-7000-8000-000000000902',
        rating: 5,
        comment: 'Respuesta súper rápida por correo ante cada duda tributaria.',
        authorName: 'Matías Ortiz',
        authorHandle: 'mortiz',
        createdAt: '2026-11-29T10:15:00.000Z',
      },
    ],
  },
  {
    listingId: '019a0000-0000-7000-8000-000000000102',
    slug: 'constitucion-eas-contratos-comerciales',
    listingKind: 'SERVICE',
    title: 'Constitución de EAS y Contratos Comerciales',
    summary:
      'Estructuración legal integral de Empresas por Acciones Simplificadas (EAS), pacto de socios y contratos con clientes o proveedores.',
    description:
      'Acompañamiento completo desde el diseño societario hasta la obtención de RUC e inscripción SUACE, con modelos contractuales adaptados a la normativa paraguaya.',
    nature: 'LEGAL_EMPRESARIAL',
    natureLabel: 'Legal y Societario',
    category: 'Legal y Formalización',
    coverageMode: 'HYBRID',
    priceAmount: 1950000,
    currency: 'PYG',
    priceUnit: 'PROYECTO',
    capacity: null,
    city: 'Asunción',
    zone: 'Villa Morra',
    address: 'Senador Long 640 c/ España',
    lat: -25.2932,
    lng: -57.5819,
    coverImageUrl:
      'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?auto=format&fit=crop&w=1200&q=80',
    isPopular: true,
    scoreCurrent: 94,
    avgRating: 5.0,
    verifiedReviewsCount: 14,
    status: 'PUBLISHED',
    hasWhatsapp: false,
    hasEmail: true,
    requirements: [
      'Cédula de identidad de los socios y capital inicial definido',
      '3 opciones de denominación social para verificación',
    ],
    conditions: ['Tasas registrales ordinarias incluidas; poderes especiales aparte'],
    amenities: [],
    ally: {
      allyId: '019a0000-0000-7000-8000-000000000002',
      slug: 'estudio-guarani-legal',
      displayName: 'Estudio Guaraní Legal & Societario',
      legalName: 'Estudio Guaraní Asociados S.A.',
      logoUrl:
        'https://images.unsplash.com/photo-1560179707-f14e90ef3623?auto=format&fit=crop&w=400&q=80',
      verifiedBadge: true,
      city: 'Asunción',
      zone: 'Villa Morra',
      websiteUrl: null,
      bio: 'Asesoría jurídica preventiva para MiPyMEs, apertura societaria y redacción de contratos comerciales.',
    },
    media: [
      {
        mediaId: 'med-102-1',
        publicUrl:
          'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?auto=format&fit=crop&w=1200&q=80',
        altText: 'Asesoría legal societaria',
        sortOrder: 0,
        isCover: true,
      },
      {
        mediaId: 'med-102-2',
        publicUrl:
          'https://images.unsplash.com/photo-1450101499163-c8848c66ca85?auto=format&fit=crop&w=1200&q=80',
        altText: 'Firma de contratos comerciales',
        sortOrder: 1,
        isCover: false,
      },
    ],
    serviceSpecs: {
      modality: 'hybrid',
      coverage: 'Asunción, Gran Asunción y todo Paraguay vía SUACE',
      response_time: '< 6 horas hábiles',
      estimated_duration: '10 a 15 días hábiles',
      deliverables: [
        'Estatuto social redactado a medida y gestión completa ante SUACE',
        'Obtención de RUC societario y constancia de inscripción',
        '2 plantillas editables de contrato comercial / NDA',
        'Manual breve de gobierno entre socios',
      ],
      exclusions: ['Aranceles registrales extraordinarios por modificaciones posteriores'],
      client_requirements: [
        'Cédula de identidad de los socios y capital inicial definido',
        '3 opciones de denominación social para verificación',
      ],
      iva_included: true,
    },
    spaceSpecs: null,
    reviews: [
      {
        reviewId: '019a0000-0000-7000-8000-000000000903',
        rating: 5,
        comment:
          'Nos guiaron paso a paso con nuestra EAS y tuvimos los estatutos aprobados sin demoras.',
        authorName: 'Lucía Franco',
        authorHandle: 'lfranco',
        createdAt: '2026-12-03T18:10:00.000Z',
      },
    ],
  },
  {
    listingId: '019a0000-0000-7000-8000-000000000103',
    slug: 'sala-ejecutiva-carmelitas-nexo',
    listingKind: 'SPACE',
    title: 'Sala Ejecutiva Carmelitas (hasta 10 personas)',
    summary:
      'Sala privada insonorizada en Carmelitas con TV 4K para presentaciones, pizarra acrílica, café ilimitado y fibra simétrica dedicada.',
    description:
      'Espacio privado reservable por hora o media jornada en el corazón de Carmelitas, equipado para reuniones ejecutivas, demos con clientes y talleres ágiles.',
    nature: 'SALA_REUNIONES',
    natureLabel: 'Sala de Reuniones',
    category: 'Salas de Reuniones',
    coverageMode: 'IN_PERSON',
    priceAmount: 160000,
    currency: 'PYG',
    priceUnit: 'HORA',
    capacity: 10,
    city: 'Asunción',
    zone: 'Carmelitas',
    address: 'Profesor Chávez 215 c/ Malutín',
    lat: -25.2869,
    lng: -57.5674,
    coverImageUrl:
      'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1200&q=80',
    isPopular: true,
    scoreCurrent: 96,
    avgRating: 4.9,
    verifiedReviewsCount: 22,
    status: 'PUBLISHED',
    hasWhatsapp: false,
    hasEmail: true,
    requirements: [],
    conditions: [
      'Reserva con al menos 2 horas de antelación',
      'Capacidad máxima estricta de 10 asistentes',
    ],
    amenities: [
      'Wi-Fi fibra simétrica 500 Mbps',
      'Aire acondicionado inverter',
      'Smart TV 65" HDMI / AirPlay',
      'Café de especialidad y agua filtrada',
      'Estacionamiento tarifado en el edificio',
    ],
    ally: {
      allyId: '019a0000-0000-7000-8000-000000000003',
      slug: 'nexo-cowork-studios',
      displayName: 'Nexo Cowork & Studios',
      legalName: 'Nexo Espacios Colaborativos S.R.L.',
      logoUrl:
        'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=400&q=80',
      verifiedBadge: true,
      city: 'Asunción',
      zone: 'Carmelitas',
      websiteUrl: null,
      bio: 'Espacios colaborativos y salas acústicas diseñadas para reuniones con clientes y sprints presenciales.',
    },
    media: [
      {
        mediaId: 'med-103-1',
        publicUrl:
          'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1200&q=80',
        altText: 'Sala ejecutiva Carmelitas vista principal',
        sortOrder: 0,
        isCover: true,
      },
      {
        mediaId: 'med-103-2',
        publicUrl:
          'https://images.unsplash.com/photo-1497366811353-6870744d04b2?auto=format&fit=crop&w=1200&q=80',
        altText: 'Mesa de directorio equipada',
        sortOrder: 1,
        isCover: false,
      },
      {
        mediaId: 'med-103-3',
        publicUrl:
          'https://images.unsplash.com/photo-1517502884422-41eaead166d4?auto=format&fit=crop&w=1200&q=80',
        altText: 'Área de lounge y café',
        sortOrder: 2,
        isCover: false,
      },
    ],
    serviceSpecs: null,
    spaceSpecs: {
      space_mode: 'Sala de Reuniones Privada',
      capacity_max: 10,
      wifi_mbps: 500,
      schedule: 'Lun-Vie 08:00-20:00 | Sáb 09:00-13:00',
      amenities: [
        'Wi-Fi fibra simétrica 500 Mbps',
        'Aire acondicionado inverter',
        'Smart TV 65" HDMI / AirPlay',
        'Café de especialidad y agua filtrada',
        'Estacionamiento tarifado en el edificio',
      ],
      rules: [
        'Reserva con al menos 2 horas de antelación',
        'Capacidad máxima estricta de 10 asistentes',
      ],
      minimum_consumption: null,
      iva_included: true,
    },
    reviews: [
      {
        reviewId: '019a0000-0000-7000-8000-000000000904',
        rating: 5,
        comment:
          'Excelente acústica e internet estable para nuestras reuniones trimestrales con clientes.',
        authorName: 'Diego Villalba',
        authorHandle: 'dvillalba',
        createdAt: '2026-12-10T11:20:00.000Z',
      },
    ],
  },
  {
    listingId: '019a0000-0000-7000-8000-000000000104',
    slug: 'oficina-privada-llave-en-mano-aviadores',
    listingKind: 'SPACE',
    title: 'Oficina Privada Llave en Mano — Eje Aviadores',
    summary:
      'Suite amoblada para 4 a 6 puestos con recepción corporativa, limpieza diaria, dirección comercial y 6 horas de sala incluidas.',
    description:
      'Oficina privada lista para ingresar el mismo día en torre corporativa sobre Aviadores del Chaco, sin contratos inmobiliarios rígidos.',
    nature: 'OFICINA_PRIVADA',
    natureLabel: 'Oficina Privada',
    category: 'Oficinas Privadas',
    coverageMode: 'IN_PERSON',
    priceAmount: 380,
    currency: 'USD',
    priceUnit: 'MES',
    capacity: 6,
    city: 'Asunción',
    zone: 'Eje Corporativo',
    address: 'Avda. Aviadores del Chaco 2890, Piso 8',
    lat: -25.2798,
    lng: -57.5608,
    coverImageUrl:
      'https://images.unsplash.com/photo-1497215842964-222b430dc094?auto=format&fit=crop&w=1200&q=80',
    isPopular: false,
    scoreCurrent: 86,
    avgRating: 4.8,
    verifiedReviewsCount: 9,
    status: 'PUBLISHED',
    hasWhatsapp: false,
    hasEmail: true,
    requirements: [],
    conditions: ['Contrato mensual flexible sin garante inmobiliario'],
    amenities: [
      'Wi-Fi redundante 600 Mbps + cableado LAN',
      'Mobiliario ergonómico completo',
      'Recepción y correspondencia',
      'Climatización independiente',
      'Impresora multifunción compartida',
    ],
    ally: {
      allyId: '019a0000-0000-7000-8000-000000000004',
      slug: 'eje-corporativo-workspaces',
      displayName: 'Eje Corporativo Workspaces',
      legalName: 'Eje Corporativo Inmobiliaria S.A.',
      logoUrl:
        'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=400&q=80',
      verifiedBadge: true,
      city: 'Asunción',
      zone: 'Eje Corporativo',
      websiteUrl: null,
      bio: 'Oficinas privadas flexibles y directorios equipados sobre Aviadores del Chaco.',
    },
    media: [
      {
        mediaId: 'med-104-1',
        publicUrl:
          'https://images.unsplash.com/photo-1497215842964-222b430dc094?auto=format&fit=crop&w=1200&q=80',
        altText: 'Oficina privada Aviadores',
        sortOrder: 0,
        isCover: true,
      },
      {
        mediaId: 'med-104-2',
        publicUrl:
          'https://images.unsplash.com/photo-1504384308090-c894fdcc538d?auto=format&fit=crop&w=1200&q=80',
        altText: 'Puestos de trabajo ergonómicos',
        sortOrder: 1,
        isCover: false,
      },
      {
        mediaId: 'med-104-3',
        publicUrl:
          'https://images.unsplash.com/photo-1524758631624-e2822e304c36?auto=format&fit=crop&w=1200&q=80',
        altText: 'Sala complementaria',
        sortOrder: 2,
        isCover: false,
      },
    ],
    serviceSpecs: null,
    spaceSpecs: {
      space_mode: 'Oficina Privada (4–6 puestos)',
      capacity_max: 6,
      wifi_mbps: 600,
      schedule: 'Acceso 24/7 con tarjeta magnética',
      amenities: [
        'Wi-Fi redundante 600 Mbps + cableado LAN',
        'Mobiliario ergonómico completo',
        'Recepción y correspondencia',
        'Climatización independiente',
        'Impresora multifunción compartida',
      ],
      rules: ['Contrato mensual flexible sin garante inmobiliario'],
      minimum_consumption: null,
      iva_included: true,
    },
    reviews: [],
  },
  {
    listingId: '019a0000-0000-7000-8000-000000000105',
    slug: 'mesa-remota-cafe-origen-las-mercedes',
    listingKind: 'SPACE',
    title: 'Mesa Remota & Café de Especialidad — Las Mercedes',
    summary:
      'Puesto equipado para trabajo concentrado con enchufes en cada mesa, ambiente cálido de volumen controlado y Wi-Fi empresarial.',
    description:
      'Cafetería curada para trabajo remoto individual o reuniones 1:1 en Las Mercedes, con toma eléctrica en mesa y café filtrado incluido en el pase de jornada.',
    nature: 'CAFETERIA_TRABAJO',
    natureLabel: 'Cafetería para Trabajo',
    category: 'Cafeterías Work-Friendly',
    coverageMode: 'IN_PERSON',
    priceAmount: 45000,
    currency: 'PYG',
    priceUnit: 'DIA',
    capacity: 2,
    city: 'Asunción',
    zone: 'Las Mercedes',
    address: 'Padre Cardozo 612 c/ Juan de Salazar',
    lat: -25.2842,
    lng: -57.6115,
    coverImageUrl:
      'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=1200&q=80',
    isPopular: true,
    scoreCurrent: 91,
    avgRating: 4.8,
    verifiedReviewsCount: 16,
    status: 'PUBLISHED',
    hasWhatsapp: false,
    hasEmail: true,
    requirements: [],
    conditions: ['Usar auriculares en videollamadas para cuidar la acústica del salón'],
    amenities: [
      'Wi-Fi estable 250 Mbps',
      'Tomacorrientes y USB-C en mesa',
      'Aire acondicionado',
      'Café filtrado incluido en pase jornada',
    ],
    ally: {
      allyId: '019a0000-0000-7000-8000-000000000005',
      slug: 'cafe-origen-work',
      displayName: 'Café Origen & Work',
      legalName: 'Origen Gastronomía y Cultura S.R.L.',
      logoUrl:
        'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=400&q=80',
      verifiedBadge: true,
      city: 'Asunción',
      zone: 'Las Mercedes',
      websiteUrl: null,
      bio: 'Cafetería de especialidad preparada para jornadas remotas y reuniones 1:1 en Las Mercedes.',
    },
    media: [
      {
        mediaId: 'med-105-1',
        publicUrl:
          'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=1200&q=80',
        altText: 'Café Origen mesas de trabajo',
        sortOrder: 0,
        isCover: true,
      },
      {
        mediaId: 'med-105-2',
        publicUrl:
          'https://images.unsplash.com/photo-1521017432531-fbd92d768814?auto=format&fit=crop&w=1200&q=80',
        altText: 'Zona tranquila con enchufes',
        sortOrder: 1,
        isCover: false,
      },
    ],
    serviceSpecs: null,
    spaceSpecs: {
      space_mode: 'Hot Desk en Cafetería',
      capacity_max: 2,
      wifi_mbps: 250,
      schedule: 'Lun-Sáb 07:30-19:30',
      amenities: [
        'Wi-Fi estable 250 Mbps',
        'Tomacorrientes y USB-C en mesa',
        'Aire acondicionado',
        'Café filtrado incluido en pase jornada',
      ],
      rules: ['Usar auriculares en videollamadas para cuidar la acústica del salón'],
      minimum_consumption: 35000,
      iva_included: true,
    },
    reviews: [],
  },
  {
    listingId: '019a0000-0000-7000-8000-000000000106',
    slug: 'identidad-visual-web-corporativa-mipyme',
    listingKind: 'SERVICE',
    title: 'Identidad Visual, Branding & Sitio Web Corporativo',
    summary:
      'Diseño completo de marca, manual de identidad en Illustrator y landing page veloz orientada a convertir clientes para tu MiPyme.',
    description:
      'Paquete integral de presencia digital: sistema gráfico vectorial editable para impresión y redes más sitio web corporativo optimizado para móviles y Google.',
    nature: 'DISENO_DESARROLLO',
    natureLabel: 'Diseño y Tecnología',
    category: 'Diseño y Desarrollo Web',
    coverageMode: 'REMOTE',
    priceAmount: 420,
    currency: 'USD',
    priceUnit: 'PROYECTO',
    capacity: null,
    city: 'Fernando de la Mora',
    zone: 'Zona Norte',
    address: 'Avda. Mariscal López 1420',
    lat: -25.3118,
    lng: -57.5476,
    coverImageUrl:
      'https://images.unsplash.com/photo-1558655146-d09347e92766?auto=format&fit=crop&w=1200&q=80',
    isPopular: true,
    scoreCurrent: 93,
    avgRating: 5.0,
    verifiedReviewsCount: 11,
    status: 'PUBLISHED',
    hasWhatsapp: false,
    hasEmail: true,
    requirements: ['Brief inicial de negocio y referencias visuales preferidas'],
    conditions: ['2 rondas de revisión incluidas en cada entregable'],
    amenities: [],
    ally: {
      allyId: '019a0000-0000-7000-8000-000000000006',
      slug: 'taller-grafica-py',
      displayName: 'Taller Gráfica Py',
      legalName: 'Taller Gráfica Paraguay S.R.L.',
      logoUrl:
        'https://images.unsplash.com/photo-1542744173-8e7e53415bb0?auto=format&fit=crop&w=400&q=80',
      verifiedBadge: true,
      city: 'Fernando de la Mora',
      zone: 'Zona Norte',
      websiteUrl: null,
      bio: 'Estudio de diseño digital, identidad de marca y desarrollo web de alto impacto.',
    },
    media: [
      {
        mediaId: 'med-106-1',
        publicUrl:
          'https://images.unsplash.com/photo-1558655146-d09347e92766?auto=format&fit=crop&w=1200&q=80',
        altText: 'Identidad visual y branding',
        sortOrder: 0,
        isCover: true,
      },
      {
        mediaId: 'med-106-2',
        publicUrl:
          'https://images.unsplash.com/photo-1542744173-8e7e53415bb0?auto=format&fit=crop&w=1200&q=80',
        altText: 'Diseño web corporativo',
        sortOrder: 1,
        isCover: false,
      },
    ],
    serviceSpecs: {
      modality: 'remote',
      coverage: 'Todo Paraguay (modalidad 100% remota)',
      response_time: '< 12 horas hábiles',
      estimated_duration: '15 días hábiles',
      deliverables: [
        'Logotipo + variantes SVG editables para impresión y web',
        'Paleta de colores, tipografías y manual de uso en PDF',
        'Landing page responsiva con formulario de contacto y SEO básico',
      ],
      exclusions: ['Costo anual de dominio .com / .com.py o pauta publicitaria'],
      client_requirements: [
        'Brief inicial de negocio y referencias visuales preferidas',
      ],
      iva_included: true,
    },
    spaceSpecs: null,
    reviews: [],
  },
  {
    listingId: '019a0000-0000-7000-8000-000000000107',
    slug: 'cabina-acustica-llamadas-san-lorenzo',
    listingKind: 'SPACE',
    title: 'Auditorio Boutique & Taller PyME (24 personas)',
    summary:
      'Espacio modular en San Lorenzo ideal para capacitaciones, lanzamientos internos y talleres de equipo con proyector y sonido.',
    description:
      'Salón equipado con disposición flexible tipo aula o mesa U para entrenamientos de ventas, inducciones y charlas de equipo.',
    nature: 'SALA_CAPACITACION',
    natureLabel: 'Sala de Capacitación',
    category: 'Capacitación y Eventos',
    coverageMode: 'IN_PERSON',
    priceAmount: 240000,
    currency: 'PYG',
    priceUnit: 'HORA',
    capacity: 24,
    city: 'San Lorenzo',
    zone: 'Centro',
    address: 'Julia Miranda Cueto 510',
    lat: -25.3396,
    lng: -57.5082,
    coverImageUrl:
      'https://images.unsplash.com/photo-1517502884422-41eaead166d4?auto=format&fit=crop&w=1200&q=80',
    isPopular: false,
    scoreCurrent: 81,
    avgRating: 4.7,
    verifiedReviewsCount: 7,
    status: 'PUBLISHED',
    hasWhatsapp: false,
    hasEmail: true,
    requirements: [],
    conditions: ['Mínimo 2 horas por reserva'],
    amenities: [
      'Proyector Full HD + pantalla 120"',
      '2 micrófonos inalámbricos',
      'Wi-Fi 300 Mbps',
      'Estación de agua y café',
    ],
    ally: {
      allyId: '019a0000-0000-7000-8000-000000000003',
      slug: 'nexo-cowork-studios',
      displayName: 'Nexo Cowork & Studios',
      legalName: 'Nexo Espacios Colaborativos S.R.L.',
      logoUrl:
        'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=400&q=80',
      verifiedBadge: true,
      city: 'Asunción',
      zone: 'Carmelitas',
      websiteUrl: null,
      bio: 'Espacios colaborativos y salas acústicas diseñadas para reuniones con clientes y sprints presenciales.',
    },
    media: [
      {
        mediaId: 'med-107-1',
        publicUrl:
          'https://images.unsplash.com/photo-1517502884422-41eaead166d4?auto=format&fit=crop&w=1200&q=80',
        altText: 'Auditorio boutique para capacitaciones',
        sortOrder: 0,
        isCover: true,
      },
    ],
    serviceSpecs: null,
    spaceSpecs: {
      space_mode: 'Auditorio / Taller Modular',
      capacity_max: 24,
      wifi_mbps: 300,
      schedule: 'Lun-Sáb 08:00-21:00',
      amenities: [
        'Proyector Full HD + pantalla 120"',
        '2 micrófonos inalámbricos',
        'Wi-Fi 300 Mbps',
        'Estación de agua y café',
      ],
      rules: ['Mínimo 2 horas por reserva'],
      minimum_consumption: null,
      iva_included: true,
    },
    reviews: [],
  },
  {
    listingId: '019a0000-0000-7000-8000-000000000108',
    slug: 'gestion-pauta-digital-embudo-comercial',
    listingKind: 'SERVICE',
    title: 'Gestión de Pauta Digital y Embudo Comercial',
    summary:
      'Optimización de campañas en Meta Ads y Google Search enfocadas en generación de prospectos calificados para servicios y retail.',
    description:
      'Estrategia mensual de pauta paga con reporte semanal transparente de inversión, costo por contacto y ajustes creativos.',
    nature: 'MARKETING_VENTAS',
    natureLabel: 'Marketing y Ventas',
    category: 'Marketing y Crecimiento',
    coverageMode: 'REMOTE',
    priceAmount: 1400000,
    currency: 'PYG',
    priceUnit: 'MES',
    capacity: null,
    city: 'Luque',
    zone: 'Eje Aeropuerto',
    address: 'Avda. Silvio Pettirossi Km 12',
    lat: -25.2584,
    lng: -57.5152,
    coverImageUrl:
      'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1200&q=80',
    isPopular: false,
    scoreCurrent: 84,
    avgRating: 4.8,
    verifiedReviewsCount: 8,
    status: 'PUBLISHED',
    hasWhatsapp: false,
    hasEmail: true,
    requirements: ['Acceso al Business Manager / Google Ads del comercio'],
    conditions: ['Contrato mensual sin permanencia mínima'],
    amenities: [],
    ally: {
      allyId: '019a0000-0000-7000-8000-000000000007',
      slug: 'impulso-comercial-py',
      displayName: 'Impulso Comercial Py',
      legalName: 'Impulso Comercial S.R.L.',
      logoUrl:
        'https://images.unsplash.com/photo-1552664730-d307ca884978?auto=format&fit=crop&w=400&q=80',
      verifiedBadge: true,
      city: 'Luque',
      zone: 'Eje Aeropuerto',
      websiteUrl: null,
      bio: 'Agencia boutique de performance y embudos B2B/B2C para empresas en crecimiento.',
    },
    media: [
      {
        mediaId: 'med-108-1',
        publicUrl:
          'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1200&q=80',
        altText: 'Analítica de campañas digitales',
        sortOrder: 0,
        isCover: true,
      },
    ],
    serviceSpecs: {
      modality: 'remote',
      coverage: 'Asunción, Gran Asunción y cobertura nacional',
      response_time: '< 8 horas hábiles',
      estimated_duration: 'Gestión mensual continua',
      deliverables: [
        'Configuración de campañas en Meta Ads + Google Ads',
        'Tablero semanal de costo por prospecto (CPL) y retorno',
        'Copywriting de 6 anuncios mensuales orientados a conversión',
      ],
      exclusions: ['Presupuesto directo invertido en pauta dentro de Meta/Google'],
      client_requirements: ['Acceso al Business Manager / Google Ads del comercio'],
      iva_included: true,
    },
    spaceSpecs: null,
    reviews: [],
  },
];

function toSummary(item: ConnectListingDetailDto): ConnectListingSummaryDto {
  return {
    listingId: item.listingId,
    slug: item.slug,
    listingKind: item.listingKind,
    nature: item.nature,
    natureLabel: item.natureLabel,
    category: item.category,
    title: item.title,
    summary: item.summary,
    coverageMode: item.coverageMode,
    city: item.city,
    zone: item.zone,
    address: item.address,
    lat: item.lat,
    lng: item.lng,
    currency: item.currency,
    priceAmount: item.priceAmount,
    priceUnit: item.priceUnit,
    capacity: item.capacity,
    status: item.status,
    isPopular: item.isPopular,
    scoreCurrent: item.scoreCurrent,
    avgRating: item.avgRating,
    verifiedReviewsCount: item.verifiedReviewsCount,
    coverImageUrl: item.coverImageUrl,
    ally: {
      allyId: item.ally.allyId,
      slug: item.ally.slug,
      displayName: item.ally.displayName,
      logoUrl: item.ally.logoUrl,
      verifiedBadge: item.ally.verifiedBadge,
    },
  };
}

export function listDemoConnectListings(filters: {
  kind?: string | null;
  nature?: string | null;
  category?: string | null;
  coverageMode?: string | null;
  popularOnly?: boolean;
  minPrice?: number | null;
  maxPrice?: number | null;
  currency?: string | null;
  city?: string | null;
  search?: string | null;
  sort?: string | null;
  limit?: number;
  offset?: number;
}): ConnectCatalogResponseDto {
  const summaries = DEMO_LISTING_DETAILS.map(toSummary);

  const byNatureMap = new Map<string, { nature: string; label: string; count: number }>();
  const byCategoryMap = new Map<string, number>();
  const byKind = { SERVICE: 0, SPACE: 0 };
  const byCoverage = { IN_PERSON: 0, HYBRID: 0, REMOTE: 0 };
  let popularCount = 0;
  let geoCount = 0;
  let remoteCount = 0;

  for (const s of summaries) {
    byKind[s.listingKind] += 1;
    byCoverage[s.coverageMode] += 1;
    if (s.isPopular) popularCount += 1;
    if (s.lat != null && s.lng != null) geoCount += 1;
    if (s.coverageMode === 'REMOTE') remoteCount += 1;
    byCategoryMap.set(s.category, (byCategoryMap.get(s.category) ?? 0) + 1);
    const prevN = byNatureMap.get(s.nature);
    byNatureMap.set(s.nature, {
      nature: s.nature,
      label: s.natureLabel,
      count: (prevN?.count ?? 0) + 1,
    });
  }

  let items = summaries.slice();
  const kindClean = filters.kind?.trim().toUpperCase();
  if (kindClean === 'SERVICE' || kindClean === 'SPACE') {
    items = items.filter((i) => i.listingKind === kindClean);
  }
  if (filters.nature?.trim()) {
    items = items.filter((i) => i.nature === filters.nature?.trim());
  }
  if (filters.category?.trim()) {
    items = items.filter((i) => i.category === filters.category?.trim());
  }
  const covClean = filters.coverageMode?.trim().toUpperCase();
  if (covClean === 'IN_PERSON' || covClean === 'HYBRID' || covClean === 'REMOTE') {
    items = items.filter((i) => i.coverageMode === covClean);
  }
  if (filters.popularOnly) {
    items = items.filter((i) => i.isPopular);
  }
  if (filters.city?.trim()) {
    const c = filters.city.trim().toLowerCase();
    items = items.filter(
      (i) => i.city.toLowerCase().includes(c) || i.zone.toLowerCase().includes(c)
    );
  }
  if (filters.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    items = items.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.summary.toLowerCase().includes(q) ||
        i.natureLabel.toLowerCase().includes(q) ||
        i.ally.displayName.toLowerCase().includes(q) ||
        i.city.toLowerCase().includes(q)
    );
  }

  const usdToPyg = 7800;
  const toPyg = (amount: number, curr: string) =>
    curr === 'USD' ? amount * usdToPyg : amount;
  if (filters.maxPrice != null && filters.maxPrice > 0) {
    const maxVal =
      filters.currency === 'USD' ? filters.maxPrice * usdToPyg : filters.maxPrice;
    items = items.filter((i) => toPyg(i.priceAmount, i.currency) <= maxVal);
  }
  if (filters.minPrice != null && filters.minPrice > 0) {
    const minVal =
      filters.currency === 'USD' ? filters.minPrice * usdToPyg : filters.minPrice;
    items = items.filter((i) => toPyg(i.priceAmount, i.currency) >= minVal);
  }

  const sort = filters.sort ?? 'RELEVANCE';
  if (sort === 'PRICE_ASC') {
    items.sort((a, b) => toPyg(a.priceAmount, a.currency) - toPyg(b.priceAmount, b.currency));
  } else if (sort === 'PRICE_DESC') {
    items.sort((a, b) => toPyg(b.priceAmount, b.currency) - toPyg(a.priceAmount, a.currency));
  } else if (sort === 'TOP_RATED') {
    items.sort((a, b) => b.avgRating - a.avgRating);
  } else {
    items.sort((a, b) => b.scoreCurrent - a.scoreCurrent);
  }

  const totalCount = items.length;
  const offset = Math.max(0, filters.offset ?? 0);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 60));
  const paged = items.slice(offset, offset + limit);

  const facets: ConnectCatalogFacetsDto = {
    byKind,
    byCategory: Array.from(byCategoryMap.entries()).map(([category, count]) => ({
      category,
      count,
    })),
    byNature: Array.from(byNatureMap.values()),
    byCoverage,
    popularCount,
    geoCount,
    remoteCount,
  };

  return {
    items: paged,
    totalCount,
    facets,
  };
}

export function getDemoConnectListingBySlug(
  slug: string
): ConnectListingDetailDto | null {
  const clean = slug.trim().toLowerCase();
  const found = DEMO_LISTING_DETAILS.find((l) => l.slug.toLowerCase() === clean);
  return found ?? null;
}
