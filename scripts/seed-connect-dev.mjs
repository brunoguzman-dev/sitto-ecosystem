#!/usr/bin/env node
/**
 * Script opcional SOLO para desarrollo local (`npm run connect:seed:dev`).
 * NO se ejecuta automáticamente ni debe usarse en producción.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadLocalEnvFiles, withPgClient } from './_db-cli-utils.mjs';

loadLocalEnvFiles();

if (process.env.NODE_ENV === 'production') {
  console.error('Bloqueado: connect:seed:dev solo puede ejecutarse en desarrollo local.');
  process.exit(1);
}

const wsUrl =
  process.env.WORKSPACES_DATABASE_URL?.trim() ||
  process.env.DATABASE_URL?.trim() ||
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_workspaces_db';

const DEMO_ALLIES = [
  {
    slug: 'estudio-guarani-legal',
    displayName: 'Estudio Guaraní Legal & Societario',
    legalName: 'Estudio Guaraní Asociados S.A.',
    logoUrl:
      'https://images.unsplash.com/photo-1560179707-f14e90ef3623?auto=format&fit=crop&w=400&q=80',
    bio: 'Estudio jurídico corporativo especializado en constitución de EAS, contratos comerciales y cumplimiento tributario para MiPyMEs en Paraguay.',
    city: 'Asunción',
    zone: 'Villa Morra',
    whatsapp: '+595981210400',
    email: 'legal@estudioguarani.demo.py',
  },
  {
    slug: 'nexo-cowork-studios',
    displayName: 'Nexo Cowork & Studios',
    legalName: 'Nexo Espacios Colaborativos S.R.L.',
    logoUrl:
      'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=400&q=80',
    bio: 'Hub de trabajo colaborativo en Carmelitas con puestos flexibles, cabinas acústicas, fibra simétrica y salas de reuniones.',
    city: 'Asunción',
    zone: 'Carmelitas',
    whatsapp: '+595981340510',
    email: 'hola@nexocowork.demo.py',
  },
  {
    slug: 'finanzapy-consultores',
    displayName: 'FinanzaPy Consultores S.R.L.',
    legalName: 'FinanzaPy Consultoría Empresarial S.R.L.',
    logoUrl:
      'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?auto=format&fit=crop&w=400&q=80',
    bio: 'Equipo de asesores financieros y contables enfocados en flujo de caja, costos, precios y tableros gerenciales para MiPyMEs.',
    city: 'Asunción',
    zone: 'Microcentro',
    whatsapp: '+595971450220',
    email: 'asesoria@finanzapy.demo.py',
  },
  {
    slug: 'eje-corporativo-workspaces',
    displayName: 'Eje Corporativo Workspaces',
    legalName: 'Eje Corporativo Inmobiliaria S.A.',
    logoUrl:
      'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=400&q=80',
    bio: 'Oficinas privadas llave en mano, salas de directorio y auditorios ejecutivos sobre Aviadores del Chaco y Lambaré.',
    city: 'Asunción',
    zone: 'Eje Corporativo',
    whatsapp: '+595982610880',
    email: 'reservas@ejecorp.demo.py',
  },
  {
    slug: 'cafe-origen-work',
    displayName: 'Café Origen & Work',
    legalName: 'Origen Gastronomía y Cultura S.R.L.',
    logoUrl:
      'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=400&q=80',
    bio: 'Cafetería de especialidad pensada para jornadas remotas y reuniones informales en Las Mercedes con Wi-Fi de alta velocidad.',
    city: 'Asunción',
    zone: 'Las Mercedes',
    whatsapp: '+595983770120',
    email: 'contacto@cafeorigen.demo.py',
  },
  {
    slug: 'ingenia-central-sa',
    displayName: 'Ingenia Central S.A.',
    legalName: 'Ingenia Proyectos e Ingeniería S.A.',
    logoUrl:
      'https://images.unsplash.com/photo-1581094794329-c8112a89af12?auto=format&fit=crop&w=400&q=80',
    bio: 'Estudio de ingeniería civil, eléctrica y seguridad ocupacional en San Lorenzo para habilitaciones comerciales e industriales.',
    city: 'San Lorenzo',
    zone: 'Centro',
    whatsapp: '+595984120330',
    email: 'proyectos@ingeniacentral.demo.py',
  },
  {
    slug: 'pulso-digital-py',
    displayName: 'Pulso Digital PY',
    legalName: 'Pulso Agencia Comercial S.R.L.',
    logoUrl:
      'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=400&q=80',
    bio: 'Agencia de performance marketing, pauta en Meta/Google y optimización de conversión comercial desde Luque para todo Paraguay.',
    city: 'Luque',
    zone: 'Centro',
    whatsapp: '+595985910440',
    email: 'equipo@pulsodigital.demo.py',
  },
  {
    slug: 'kova-tech-py',
    displayName: 'Kova Tech & Automatización',
    legalName: 'Kova Soluciones Tecnológicas S.A.',
    logoUrl:
      'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=400&q=80',
    bio: 'Integración de sistemas, automatización operativa e infraestructura cloud para empresas en crecimiento en Fernando de la Mora.',
    city: 'Fernando de la Mora',
    zone: 'Zona Norte',
    whatsapp: '+595986550790',
    email: 'soporte@kovatech.demo.py',
  },
];

const DEMO_LISTINGS = [
  {
    allySlug: 'estudio-guarani-legal',
    slug: 'asesoria-legal-societaria-eas-py',
    kind: 'SERVICE',
    nature: 'ASESORIA_LEGAL',
    category: 'Legal y Societario',
    title: 'Constitución EAS y Contratos Comerciales para MiPyMEs',
    summary:
      'Acompañamiento integral para apertura de EAS, contratos y cumplimiento societario en Paraguay.',
    description:
      'Servicio profesional auditado orientado a emprendedores y MiPyMEs que requieren formalización rápida, redacción de estatutos, contratos con clientes y asesoría societaria continua.',
    coverage: 'HYBRID',
    city: 'Asunción',
    zone: 'Villa Morra',
    address: 'Av. Mariscal López 3210, Asunción',
    lat: -25.2952,
    lng: -57.5812,
    currency: 'PYG',
    price: 1500000,
    unit: 'PROYECTO',
    capacity: null,
    popular: true,
    score: 14,
    requirements: [
      'Cédula de identidad vigente de los socios',
      'Denominación social tentativa (3 opciones)',
      'Actividad económica principal ante DNIT',
    ],
    conditions: [
      'Seña del 50% al aprobar borrador de estatuto',
      'Saldo contra constancia de inscripción ingresada en SUACE',
    ],
    amenities: [
      'Redacción de estatuto EAS',
      'Inscripción SUACE y RUC',
      '2 contratos comerciales tipo',
      'Asesoría inicial de cumplimiento',
    ],
    specs: {
      modality: 'hybrid',
      coverage: 'Asunción, Gran Asunción y gestión digital nacional',
      response_time: '< 12 horas hábiles',
      estimated_duration: '10 a 15 días hábiles',
      deliverables: [
        'Estatuto social EAS homologado',
        'Trámite de inscripción SUACE y RUC',
        '2 modelos de contrato comercial adaptados',
        'Sesión de cierre y calendario societario',
      ],
      exclusions: [
        'Tasas municipales de patente comercial',
        'Gestiones ante registros sectoriales especiales',
      ],
      client_requirements: [
        'Cédula de identidad vigente de accionistas',
        'Domicilio fiscal y comprobante de servicio',
      ],
      iva_included: true,
    },
    media: [
      {
        url: 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?auto=format&fit=crop&w=1200&q=80',
        alt: 'Asesoría jurídica corporativa para empresas EAS',
      },
      {
        url: 'https://images.unsplash.com/photo-1556761175-5973dc0f32e7?auto=format&fit=crop&w=1200&q=80',
        alt: 'Reunión de cierre contractual en Villa Morra',
      },
    ],
  },
  {
    allySlug: 'nexo-cowork-studios',
    slug: 'coworking-ejecutivo-carmelitas',
    kind: 'SPACE',
    nature: 'COWORKING',
    category: 'Coworking y Escritorios',
    title: 'Puesto Flexible y Sala de Reuniones Carmelitas',
    summary:
      'Hot desk ergonómico con fibra simétrica, café incluido y acceso a sala de reuniones equipada.',
    description:
      'Espacio de trabajo auditado en Carmelitas ideal para equipos híbridos, reuniones con clientes y jornadas de foco sin contratos rígidos.',
    coverage: 'IN_PERSON',
    city: 'Asunción',
    zone: 'Carmelitas',
    address: 'Senador Long 840 c/ España, Asunción',
    lat: -25.2845,
    lng: -57.5681,
    currency: 'PYG',
    price: 95000,
    unit: 'DIA',
    capacity: 12,
    popular: true,
    score: 11,
    requirements: [
      'Registro previo con Sitto ID',
      'Documento de identidad en recepción',
    ],
    conditions: [
      'Acceso válido de 08:00 a 19:00 hs',
      'Uso de sala de reuniones sujeto a reserva previa',
    ],
    amenities: [
      'Wi-Fi 500 Mbps simétrico',
      'Aire acondicionado',
      'Café filtrado libre',
      'Cabinas acústicas de llamada',
    ],
    specs: {
      space_mode: 'Hot Desk / Coworking',
      capacity_max: 12,
      wifi_mbps: 500,
      schedule: 'Lun–Vie 08:00–20:00 | Sáb 09:00–13:00',
      amenities: [
        'Wi-Fi 500 Mbps simétrico',
        'Aire acondicionado',
        'Café filtrado libre',
        'Cabinas acústicas de llamada',
      ],
      rules: [
        'Espacio libre de humo',
        'Llamadas extensas en cabinas acústicas',
      ],
      minimum_consumption: null,
      iva_included: true,
    },
    media: [
      {
        url: 'https://images.unsplash.com/photo-1497215728101-856f4ea42174?auto=format&fit=crop&w=1200&q=80',
        alt: 'Puestos flexibles en Nexo Cowork Carmelitas',
      },
      {
        url: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1200&q=80',
        alt: 'Área colaborativa y mesas de trabajo en Carmelitas',
      },
    ],
  },
  {
    allySlug: 'finanzapy-consultores',
    slug: 'consultoria-financiera-flujo-py',
    kind: 'SERVICE',
    nature: 'FINANZAS',
    category: 'Finanzas y Contabilidad',
    title: 'Diagnóstico Financiero y Flujo de Caja MiPyME',
    summary:
      'Ordenamiento financiero mensual, presupuestos y control de márgenes con cobertura remota nacional.',
    description:
      'Sesiones virtuales 1:1 para ordenar flujo de caja, estructura de costos, precios y reportes gerenciales adaptados al mercado paraguayo.',
    coverage: 'REMOTE',
    city: 'Asunción',
    zone: 'Remoto Nacional',
    address: '',
    lat: null,
    lng: null,
    currency: 'PYG',
    price: 650000,
    unit: 'MES',
    capacity: null,
    popular: false,
    score: 6,
    requirements: [
      'Planilla de ingresos y egresos de los últimos 3 meses',
      'Listado de cuentas por cobrar y compromisos fijos',
    ],
    conditions: [
      'Modalidad mensual renovable sin permanencia mínima',
      'Incluye 4 sesiones virtuales de seguimiento',
    ],
    amenities: [
      'Tablero de flujo de caja en Gs.',
      'Matriz de costos y punto de equilibrio',
      'Soporte semanal por WhatsApp',
    ],
    specs: {
      modality: 'remote',
      coverage: 'Todo Paraguay (100% remoto)',
      response_time: '< 24 horas hábiles',
      estimated_duration: 'Entrega inicial en 5 días hábiles',
      deliverables: [
        'Modelo proyectado de flujo de caja a 90 días',
        'Estructura de márgenes por producto o servicio',
        '2 sesiones de revisión gerencial al mes',
      ],
      exclusions: [
        'Presentación de declaraciones juradas impositivas (DDJJ)',
        'Auditoría contable externa certificada',
      ],
      client_requirements: [
        'Extractos o resumen de movimientos de últimos 3 meses',
        'Detalle de costos fijos mensuales',
      ],
      iva_included: true,
    },
    media: [
      {
        url: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?auto=format&fit=crop&w=1200&q=80',
        alt: 'Análisis de flujo de caja y presupuestos MiPyME',
      },
      {
        url: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&q=80',
        alt: 'Indicadores financieros y márgenes empresariales',
      },
    ],
  },
  {
    allySlug: 'eje-corporativo-workspaces',
    slug: 'oficina-privada-eje-corporativo',
    kind: 'SPACE',
    nature: 'OFICINA_PRIVADA',
    category: 'Oficinas Privadas',
    title: 'Oficina Privada 6 Personas · Eje Corporativo',
    summary:
      'Oficina cerrada lista para operar con pizarras, pantalla 4K y recepción de visitas.',
    description:
      'Oficina privada equipada sobre Aviadores del Chaco con climatización independiente, internet redundante y recepción profesional.',
    coverage: 'IN_PERSON',
    city: 'Asunción',
    zone: 'Eje Corporativo',
    address: 'Av. Aviadores del Chaco 2050, Asunción',
    lat: -25.2812,
    lng: -57.5618,
    currency: 'PYG',
    price: 280000,
    unit: 'DIA',
    capacity: 6,
    popular: true,
    score: 9,
    requirements: [
      'Lista de asistentes con Sitto ID o cédula de identidad',
      'Confirmación al menos 2 horas antes',
    ],
    conditions: [
      'Incluye 6 puestos cerrados durante la jornada',
      'Estacionamiento tarifado disponible en el edificio',
    ],
    amenities: [
      'Internet redundante 600 Mbps',
      'Pantalla 4K HDMI/USB-C',
      'Pizarra acrílica',
      'Recepción corporativa',
    ],
    specs: {
      space_mode: 'Oficina Privada',
      capacity_max: 6,
      wifi_mbps: 600,
      schedule: 'Lun–Vie 07:30–20:30 | Sáb 08:30–14:00',
      amenities: [
        'Internet redundante 600 Mbps',
        'Pantalla 4K HDMI/USB-C',
        'Pizarra acrílica',
        'Recepción corporativa',
      ],
      rules: [
        'Capacidad máxima 6 personas simultáneas',
        'Cuidado de equipamiento audiovisual',
      ],
      minimum_consumption: null,
      iva_included: true,
    },
    media: [
      {
        url: 'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1200&q=80',
        alt: 'Oficina privada ejecutiva en Eje Corporativo',
      },
      {
        url: 'https://images.unsplash.com/photo-1577415124269-fc1140a69e91?auto=format&fit=crop&w=1200&q=80',
        alt: 'Vista interior de oficina privada equipada',
      },
    ],
  },
  {
    allySlug: 'cafe-origen-work',
    slug: 'cafe-work-las-mercedes',
    kind: 'SPACE',
    nature: 'CAFETERIA',
    category: 'Cafeterías de Trabajo',
    title: 'Zona Quiet Work · Café Origen Las Mercedes',
    summary:
      'Mesas amplias con tomacorrientes individuales, Wi-Fi simétrico y café de especialidad en Las Mercedes.',
    description:
      'Sector tranquilo dentro de Café Origen pensado para profesionales independientes y reuniones de 2 a 4 personas en el barrio Las Mercedes.',
    coverage: 'IN_PERSON',
    city: 'Asunción',
    zone: 'Las Mercedes',
    address: 'Padre Cardozo 615 c/ Defensa Nacional, Asunción',
    lat: -25.2861,
    lng: -57.6054,
    currency: 'PYG',
    price: 45000,
    unit: 'DIA',
    capacity: 18,
    popular: false,
    score: 7,
    requirements: ['Validar acceso con código Sitto Connect en barra'],
    conditions: [
      'Consumo mínimo canjeable íntegramente en carta de cafetería',
      'Estadía máxima continua recomendada de 6 horas',
    ],
    amenities: [
      'Wi-Fi 350 Mbps dedicado',
      'Tomacorrientes en cada mesa',
      'Aire acondicionado',
      'Café de especialidad y brunch',
    ],
    specs: {
      space_mode: 'Cafetería para Trabajo',
      capacity_max: 18,
      wifi_mbps: 350,
      schedule: 'Lun–Sáb 07:30–20:00',
      amenities: [
        'Wi-Fi 350 Mbps dedicado',
        'Tomacorrientes en cada mesa',
        'Aire acondicionado',
        'Café de especialidad y brunch',
      ],
      rules: [
        'No se permite ingreso con alimentos o bebidas externas',
        'Usar auriculares en videollamadas',
      ],
      minimum_consumption: 45000,
      iva_included: true,
    },
    media: [
      {
        url: 'https://images.unsplash.com/photo-1521017432531-fbd92d768814?auto=format&fit=crop&w=1200&q=80',
        alt: 'Zona de trabajo en Café Origen Las Mercedes',
      },
      {
        url: 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=1200&q=80',
        alt: 'Café de especialidad para jornadas remotas',
      },
    ],
  },
  {
    allySlug: 'finanzapy-consultores',
    slug: 'sala-directorio-microcentro',
    kind: 'SPACE',
    nature: 'SALA_REUNIONES',
    category: 'Salas de Reuniones',
    title: 'Sala de Directorio 10 Personas · Microcentro',
    summary:
      'Sala reservable por hora con pantalla interactiva, videoconferencia HD y servicio de café.',
    description:
      'Sala privada en el corazón del Microcentro de Asunción, a cuadras de bancos y escribanías, ideal para directorios, presentaciones y negociaciones.',
    coverage: 'IN_PERSON',
    city: 'Asunción',
    zone: 'Microcentro',
    address: 'Palma 685 casi O’Leary, Asunción',
    lat: -25.2819,
    lng: -57.635,
    currency: 'PYG',
    price: 120000,
    unit: 'HORA',
    capacity: 10,
    popular: false,
    score: 5,
    requirements: ['Reserva previa mínima de 2 horas antes del ingreso'],
    conditions: [
      'Fracción mínima de reserva: 1 hora',
      'Incluye agua mineral y café americano',
    ],
    amenities: [
      'Sistema videoconferencia HD',
      'Smart TV 65" 4K',
      'Wi-Fi fibra 400 Mbps',
      'Pizarra y marcadores',
    ],
    specs: {
      space_mode: 'Sala de Reuniones',
      capacity_max: 10,
      wifi_mbps: 400,
      schedule: 'Lun–Vie 08:00–19:00',
      amenities: [
        'Sistema videoconferencia HD',
        'Smart TV 65" 4K',
        'Wi-Fi fibra 400 Mbps',
        'Pizarra y marcadores',
      ],
      rules: [
        'Respetar horario de ingreso y salida de sala',
        'Capacidad máxima 10 personas',
      ],
      minimum_consumption: null,
      iva_included: true,
    },
    media: [
      {
        url: 'https://images.unsplash.com/photo-1517502884422-41eaead166d4?auto=format&fit=crop&w=1200&q=80',
        alt: 'Sala de directorio para 10 personas en Microcentro',
      },
      {
        url: 'https://images.unsplash.com/photo-1504384308090-c894fdcc538d?auto=format&fit=crop&w=1200&q=80',
        alt: 'Mesa ejecutiva equipada con pantalla 4K',
      },
    ],
  },
  {
    allySlug: 'eje-corporativo-workspaces',
    slug: 'auditorio-eventos-lambare',
    kind: 'SPACE',
    nature: 'AUDITORIO',
    category: 'Auditorios y Capacitación',
    title: 'Auditorio Modular 60 Personas · Lambaré',
    summary:
      'Espacio climatizado para capacitaciones, lanzamientos y talleres empresariales con audio profesional.',
    description:
      'Auditorio en Lambaré de fácil acceso desde Av. Cacique Lambaré y Perón, equipado con proyector láser, micrófonos inalámbricos y estacionamiento propio.',
    coverage: 'IN_PERSON',
    city: 'Lambaré',
    zone: 'Cacique Lambaré',
    address: 'Av. Cacique Lambaré 1480, Lambaré',
    lat: -25.3465,
    lng: -57.6194,
    currency: 'PYG',
    price: 850000,
    unit: 'DIA',
    capacity: 60,
    popular: false,
    score: 8,
    requirements: ['Enviar lista o estimación de asistentes 24 hs antes'],
    conditions: [
      'Media jornada o jornada completa disponible',
      'Catering tercerizado opcional bajo coordinación',
    ],
    amenities: [
      'Proyector láser Full HD',
      '2 micrófonos inalámbricos + sonido',
      'Estacionamiento para 20 vehículos',
      'Climatización central',
    ],
    specs: {
      space_mode: 'Auditorio / Capacitaciones',
      capacity_max: 60,
      wifi_mbps: 300,
      schedule: 'Lun–Sáb 07:30–22:00',
      amenities: [
        'Proyector láser Full HD',
        '2 micrófonos inalámbricos + sonido',
        'Estacionamiento para 20 vehículos',
        'Climatización central',
      ],
      rules: [
        'Prohibida pirotecnia o humo en interiores',
        'Desmontaje al cierre del evento',
      ],
      minimum_consumption: null,
      iva_included: true,
    },
    media: [
      {
        url: 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=1200&q=80',
        alt: 'Auditorio modular para talleres y capacitaciones en Lambaré',
      },
      {
        url: 'https://images.unsplash.com/photo-1517502884422-41eaead166d4?auto=format&fit=crop&w=1200&q=80',
        alt: 'Área de recepción y coffee break',
      },
    ],
  },
  {
    allySlug: 'ingenia-central-sa',
    slug: 'habilitacion-comercial-san-lorenzo',
    kind: 'SERVICE',
    nature: 'INGENIERIA',
    category: 'Ingeniería y Habilitaciones',
    title: 'Habilitación Municipal y Plano PCI · San Lorenzo y Central',
    summary:
      'Relevamiento técnico, planos de prevención contra incendios (PCI) y carpeta municipal para locales.',
    description:
      'Servicio de ingeniería para locales comerciales, depósitos y oficinas en San Lorenzo, Asunción y ciudades vecinas de Central.',
    coverage: 'IN_PERSON',
    city: 'San Lorenzo',
    zone: 'Centro',
    address: 'Ruta Mcal. Estigarribia Km 10.5, San Lorenzo',
    lat: -25.3426,
    lng: -57.5089,
    currency: 'PYG',
    price: 2200000,
    unit: 'PROYECTO',
    capacity: null,
    popular: false,
    score: 7,
    requirements: [
      'Cuenta corriente catastral y plano de ubicación',
      'Acceso físico al inmueble para relevamiento',
    ],
    conditions: [
      '40% al relevamiento técnico, 60% contra entrega de carpeta firmada',
      'Cobertura presencial en Asunción y Gran Asunción',
    ],
    amenities: [
      'Visita de relevamiento incluida',
      'Planos firmados por ingeniero matriculado',
      'Memoria técnica PCI',
      'Acompañamiento de ingreso municipal',
    ],
    specs: {
      modality: 'presential',
      coverage: 'San Lorenzo, Asunción y todo Gran Asunción',
      response_time: '< 24 horas hábiles',
      estimated_duration: '7 a 12 días hábiles',
      deliverables: [
        'Relevamiento métrico en sitio',
        'Plano de Prevención Contra Incendios (PCI)',
        'Cálculo de carga eléctrica y extintores',
        'Carpeta técnica lista para mesa de entrada municipal',
      ],
      exclusions: [
        'Provisión física de extintores o detectores',
        'Aranceles municipales de aprobación',
      ],
      client_requirements: [
        'Título o contrato de alquiler del local',
        'Cuenta corriente catastral',
      ],
      iva_included: false,
    },
    media: [
      {
        url: 'https://images.unsplash.com/photo-1581094794329-c8112a89af12?auto=format&fit=crop&w=1200&q=80',
        alt: 'Relevamiento técnico e ingeniería comercial en San Lorenzo',
      },
      {
        url: 'https://images.unsplash.com/photo-1504384308090-c894fdcc538d?auto=format&fit=crop&w=1200&q=80',
        alt: 'Planos y documentación de habilitación municipal',
      },
    ],
  },
  {
    allySlug: 'pulso-digital-py',
    slug: 'estrategia-pauta-digital-luque',
    kind: 'SERVICE',
    nature: 'MARKETING',
    category: 'Marketing y Comercial',
    title: 'Gestión de Pauta Meta & Google Ads para Ventas B2B/B2C',
    summary:
      'Configuración de embudos hacia WhatsApp, creatividades y optimización semanal de retorno.',
    description:
      'Acompañamos a comercios y empresas de servicios en Luque, Asunción y Central a captar clientes calificados con campañas medidas en Guaraníes.',
    coverage: 'HYBRID',
    city: 'Luque',
    zone: 'Centro',
    address: 'Av. General Aquino 420, Luque',
    lat: -25.2685,
    lng: -57.4872,
    currency: 'PYG',
    price: 900000,
    unit: 'MES',
    capacity: null,
    popular: true,
    score: 10,
    requirements: [
      'Acceso de anunciante al Business Manager / Google Ads',
      'Catálogo o lista de ofertas prioritarias',
    ],
    conditions: [
      'No incluye inversión directa en pauta a Meta/Google',
      'Reporte quincenal de costo por conversación y retorno',
    ],
    amenities: [
      '6 piezas creativas mensuales',
      'Configuración de píxel y eventos',
      'Optimización semanal de audiencias',
    ],
    specs: {
      modality: 'hybrid',
      coverage: 'Luque, Gran Asunción (presencial) y todo Paraguay (remoto)',
      response_time: '< 8 horas hábiles',
      estimated_duration: 'Lanzamiento en 4 días hábiles',
      deliverables: [
        'Auditoría de cuenta publicitaria y embudo WhatsApp',
        '6 creatividades diseñadas por mes',
        '2 reportes ejecutivos quincenales',
      ],
      exclusions: [
        'Presupuesto de pauta abonado directamente a plataformas',
        'Producción audiovisual presencial fuera de Central',
      ],
      client_requirements: [
        'Logotipo editable o manual de marca',
        'Tarjeta habilitada en Business Manager',
      ],
      iva_included: true,
    },
    media: [
      {
        url: 'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1200&q=80',
        alt: 'Gestión de campañas digitales y métricas comerciales',
      },
      {
        url: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&q=80',
        alt: 'Optimización de retorno publicitario en Luque',
      },
    ],
  },
  {
    allySlug: 'kova-tech-py',
    slug: 'automatizacion-erp-fernando-mora',
    kind: 'SERVICE',
    nature: 'TECNOLOGIA',
    category: 'Tecnología y Software',
    title: 'Integración de Flujos, APIs y Tableros Operativos',
    summary:
      'Conectamos tus planillas, tienda web y WhatsApp con bases PostgreSQL y reportes automatizados.',
    description:
      'Implementación ágil de automatizaciones e integraciones técnicas desde Fernando de la Mora para eliminar carga manual repetitiva.',
    coverage: 'HYBRID',
    city: 'Fernando de la Mora',
    zone: 'Zona Norte',
    address: 'Av. Mariscal López 4850 c/ Santa Teresa, Fernando de la Mora',
    lat: -25.3204,
    lng: -57.5471,
    currency: 'USD',
    price: 380,
    unit: 'PROYECTO',
    capacity: null,
    popular: false,
    score: 8,
    requirements: [
      'Acceso de lectura a fuentes de datos actuales',
      'Reunión inicial de levantamiento (45 min)',
    ],
    conditions: [
      'Incluye 30 días de soporte post-implementación',
      'Entrega con documentación técnica y manual de uso',
    ],
    amenities: [
      'Relevamiento de procesos',
      'Integración API / Webhooks',
      'Alertas automáticas y respaldo',
      'Garantía de soporte 30 días',
    ],
    specs: {
      modality: 'hybrid',
      coverage: 'Fernando de la Mora, Asunción y remoto nacional',
      response_time: '< 12 horas hábiles',
      estimated_duration: '10 días hábiles',
      deliverables: [
        'Diagrama de flujo e integración productiva',
        'Conexión automatizada con validación de errores',
        'Manual operativo + 1 sesión de capacitación',
      ],
      exclusions: ['Licencias de software de terceros no gratuitas'],
      client_requirements: [
        'Credenciales de prueba o sandbox de los sistemas a conectar',
      ],
      iva_included: true,
    },
    media: [
      {
        url: 'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=1200&q=80',
        alt: 'Desarrollo e integración tecnológica en Fernando de la Mora',
      },
      {
        url: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1200&q=80',
        alt: 'Capacitación y entrega de automatizaciones',
      },
    ],
  },
];

async function main() {
  const schemaPath = path.resolve(process.cwd(), 'prisma/sitto_connect_schema.sql');
  const ddl = fs.readFileSync(schemaPath, 'utf8');

  await withPgClient(wsUrl, async (client) => {
    await client.query(ddl);

    const allyIdBySlug = new Map();

    for (const ally of DEMO_ALLIES) {
      const allyRes = await client.query(
        `INSERT INTO sc_allies (
           ally_id, owner_account_id, slug, display_name, legal_name, logo_url, bio,
           city, zone, whatsapp_e164, contact_email, verified_badge, status
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11, TRUE, 'ACTIVE'
         )
         ON CONFLICT (slug) DO UPDATE
           SET display_name = EXCLUDED.display_name,
               legal_name = EXCLUDED.legal_name,
               logo_url = EXCLUDED.logo_url,
               bio = EXCLUDED.bio,
               city = EXCLUDED.city,
               zone = EXCLUDED.zone,
               whatsapp_e164 = EXCLUDED.whatsapp_e164,
               contact_email = EXCLUDED.contact_email,
               verified_badge = TRUE,
               status = 'ACTIVE',
               updated_at = NOW()
         RETURNING ally_id`,
        [
          crypto.randomUUID(),
          crypto.randomUUID(),
          ally.slug,
          ally.displayName,
          ally.legalName,
          ally.logoUrl,
          ally.bio,
          ally.city,
          ally.zone,
          ally.whatsapp,
          ally.email,
        ]
      );
      allyIdBySlug.set(ally.slug, allyRes.rows[0].ally_id);
    }

    for (const item of DEMO_LISTINGS) {
      const allyId = allyIdBySlug.get(item.allySlug);
      const listingRes = await client.query(
        `INSERT INTO sc_listings (
           listing_id, ally_id, slug, listing_kind, nature, category,
           title, summary, description, requirements_json, conditions_json, amenities_json,
           specs_json, coverage_mode, city, zone, address, lat, lng,
           currency, price_amount, price_unit, capacity, status,
           score_current, is_popular, published_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb,
           $13::jsonb, $14, $15, $16, $17, $18, $19,
           $20, $21, $22, $23, 'PUBLISHED',
           $24, $25, NOW()
         )
         ON CONFLICT (slug) DO UPDATE
           SET ally_id = EXCLUDED.ally_id,
               listing_kind = EXCLUDED.listing_kind,
               nature = EXCLUDED.nature,
               category = EXCLUDED.category,
               title = EXCLUDED.title,
               summary = EXCLUDED.summary,
               description = EXCLUDED.description,
               requirements_json = EXCLUDED.requirements_json,
               conditions_json = EXCLUDED.conditions_json,
               amenities_json = EXCLUDED.amenities_json,
               specs_json = EXCLUDED.specs_json,
               coverage_mode = EXCLUDED.coverage_mode,
               city = EXCLUDED.city,
               zone = EXCLUDED.zone,
               address = EXCLUDED.address,
               lat = EXCLUDED.lat,
               lng = EXCLUDED.lng,
               currency = EXCLUDED.currency,
               price_amount = EXCLUDED.price_amount,
               price_unit = EXCLUDED.price_unit,
               capacity = EXCLUDED.capacity,
               status = 'PUBLISHED',
               score_current = EXCLUDED.score_current,
               is_popular = EXCLUDED.is_popular,
               published_at = COALESCE(sc_listings.published_at, NOW()),
               updated_at = NOW()
         RETURNING listing_id`,
        [
          crypto.randomUUID(),
          allyId,
          item.slug,
          item.kind,
          item.nature,
          item.category,
          item.title,
          item.summary,
          item.description,
          JSON.stringify(item.requirements),
          JSON.stringify(item.conditions),
          JSON.stringify(item.amenities),
          JSON.stringify(item.specs),
          item.coverage,
          item.city,
          item.zone,
          item.address,
          item.lat,
          item.lng,
          item.currency,
          item.price,
          item.unit,
          item.capacity,
          item.score,
          item.popular,
        ]
      );

      const listingId = listingRes.rows[0].listing_id;

      await client.query(`DELETE FROM sc_listing_media WHERE listing_id = $1`, [
        listingId,
      ]);

      for (let i = 0; i < item.media.length; i++) {
        const m = item.media[i];
        await client.query(
          `INSERT INTO sc_listing_media (
             media_id, listing_id, storage_path, public_url, alt_text, sort_order, is_cover
           ) VALUES ($1, $2, 'external-url', $3, $4, $5, $6)`,
          [crypto.randomUUID(), listingId, m.url, m.alt, i, i === 0]
        );
      }
    }

    console.log(
      `✓ Seed local de Sitto Connect aplicado: ${DEMO_ALLIES.length} aliados, ${DEMO_LISTINGS.length} ofertas y ${DEMO_LISTINGS.reduce((acc, x) => acc + x.media.length, 0)} imágenes.`
    );
  });
}

main().catch((err) => {
  console.error('[seed-connect-dev]', err?.message ?? err);
  process.exit(1);
});
