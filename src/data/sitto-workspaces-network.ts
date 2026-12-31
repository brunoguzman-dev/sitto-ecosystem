// ============================================================================
// SITTO WORKSPACES — RED DE ESPACIOS VERIFICADOS Y ADMINISTRADOS POR SITTO
// Servicio independiente del ERP. Categorías oficiales:
// Coworkings | Oficinas Privadas | Cafeterías | Otros
// ============================================================================

import type { AlliedSpaceCategory } from '@/modules/workspaces';

export type WorkspacePublicCategory =
  | 'COWORKINGS'
  | 'OFICINAS_PRIVADAS'
  | 'CAFETERIAS'
  | 'OTROS';

export type WorkspaceRateType =
  | 'DAY_PASS'
  | 'HALF_DAY'
  | 'HOUR_ROOM'
  | 'CAFE_BENEFIT';

export interface WorkspaceSpacePhoto {
  url: string;
  caption: string;
}

export interface WorkspaceSpaceRate {
  rateId?: string;
  rateType: WorkspaceRateType;
  label: string;
  pricePyg: number;
  requiresWallet: boolean;
  minSeats: number;
  maxSeats: number;
}

export const WORKSPACE_CATEGORY_META: Record<
  WorkspacePublicCategory,
  { label: string; plural: string; description: string }
> = {
  COWORKINGS: {
    label: 'Coworking',
    plural: 'Coworkings',
    description: 'Puestos compartidos flexibles con acceso al instante y reserva verificada.',
  },
  OFICINAS_PRIVADAS: {
    label: 'Oficina Privada',
    plural: 'Oficinas Privadas',
    description: 'Oficinas y salas cerradas para equipos y reuniones sin contratos largos.',
  },
  CAFETERIAS: {
    label: 'Cafetería',
    plural: 'Cafeterías',
    description: 'Cafeterías adaptadas para trabajar con check-in y contacto directo en la app.',
  },
  OTROS: {
    label: 'Otros',
    plural: 'Otros',
    description: 'Estudios, auditorios, terrazas de trabajo y cabinas especializadas en Central.',
  },
};

export function mapAlliedToPublicCategory(
  cat: AlliedSpaceCategory
): WorkspacePublicCategory {
  if (cat === 'CAFETERIA_WORKFRIENDLY') return 'CAFETERIAS';
  if (cat === 'COWORKING') return 'COWORKINGS';
  if (cat === 'ALQUILER_OFICINA' || cat === 'PRIMERA_OFICINA') {
    return 'OFICINAS_PRIVADAS';
  }
  return 'OTROS';
}

export function mapPublicToAlliedCategory(
  cat: WorkspacePublicCategory
): AlliedSpaceCategory {
  if (cat === 'CAFETERIAS') return 'CAFETERIA_WORKFRIENDLY';
  if (cat === 'COWORKINGS') return 'COWORKING';
  if (cat === 'OFICINAS_PRIVADAS') return 'ALQUILER_OFICINA';
  return 'OTROS';
}

export function mapPublicToSqlCategory(
  cat: WorkspacePublicCategory
): 'COWORKING' | 'OFICINA_PRIVADA' | 'CAFETERIA' | 'OTROS' {
  if (cat === 'COWORKINGS') return 'COWORKING';
  if (cat === 'OFICINAS_PRIVADAS') return 'OFICINA_PRIVADA';
  if (cat === 'CAFETERIAS') return 'CAFETERIA';
  return 'OTROS';
}

export interface SittoManagedSpaceProfile {
  id: string;
  spaceId?: string;
  code: string;
  name: string;
  publicCategory: WorkspacePublicCategory;
  backendCategory: AlliedSpaceCategory;
  zone: string;
  address: string;
  hoursLabel: string;
  totalSeats: number;
  availableSeats: number;
  wifiMbps: number;
  amenities: string[];
  ratePerPersonPyg: number;
  benefitSummary: string;
  walkInWithoutWallet: boolean;
  mapCoords: { x: number; y: number };
  geoCoords: { lat: number; lng: number };
  coverPhotoUrl: string;
  photos: WorkspaceSpacePhoto[];
  rates: WorkspaceSpaceRate[];
  commissionBps: number;
  managedBy: 'SITTO';
}

export const SITTO_MANAGED_SPACES: SittoManagedSpaceProfile[] = [
  {
    id: 'ws-cat-cowork-vm',
    code: 'SITTO-CW-VM01',
    name: 'Hub Sitto Villa Morra',
    publicCategory: 'COWORKINGS',
    backendCategory: 'COWORKING',
    zone: 'Villa Morra · Asunción',
    address: 'Senador Long 742 casi Lillo',
    hoursLabel: '07:30 – 21:00',
    totalSeats: 48,
    availableSeats: 19,
    wifiMbps: 350,
    amenities: ['Wi-Fi Fibra 350M', 'Cabinas de llamada', 'Café de especialidad', 'Lockers'],
    ratePerPersonPyg: 45000,
    benefitSummary: 'Acceso por puesto diario con mesa reservada y sala de foco',
    walkInWithoutWallet: false,
    mapCoords: { x: 48, y: 52 },
    geoCoords: { lat: -25.2956, lng: -57.5812 },
    coverPhotoUrl: '/workspaces/cowork-villa-morra.svg',
    photos: [
      { url: '/workspaces/cowork-villa-morra.svg', caption: 'Área abierta de coworking y mesas compartidas' },
      { url: '/workspaces/cabinas-carmelitas.svg', caption: 'Cabinas silenciosas para videollamadas' },
    ],
    rates: [
      { rateType: 'DAY_PASS', label: 'Pase Diario por Persona', pricePyg: 45000, requiresWallet: true, minSeats: 1, maxSeats: 20 },
      { rateType: 'HALF_DAY', label: 'Media Jornada (4h)', pricePyg: 28000, requiresWallet: true, minSeats: 1, maxSeats: 20 },
    ],
    commissionBps: 1200,
    managedBy: 'SITTO',
  },
  {
    id: 'ws-cat-cowork-lm',
    code: 'SITTO-CW-LM02',
    name: 'Estación Las Mercedes',
    publicCategory: 'COWORKINGS',
    backendCategory: 'COWORKING',
    zone: 'Las Mercedes · Asunción',
    address: 'Padre Cardozo 415 esq. España',
    hoursLabel: '08:00 – 20:00',
    totalSeats: 36,
    availableSeats: 14,
    wifiMbps: 300,
    amenities: ['Wi-Fi Simétrico', 'Estacionamiento', 'Terraza jardín', 'Monitores USB-C'],
    ratePerPersonPyg: 40000,
    benefitSummary: 'Puestos ergonómicos para equipos de producto y operación',
    walkInWithoutWallet: false,
    mapCoords: { x: 28, y: 40 },
    geoCoords: { lat: -25.2845, lng: -57.6118 },
    coverPhotoUrl: '/workspaces/cowork-las-mercedes.svg',
    photos: [
      { url: '/workspaces/cowork-las-mercedes.svg', caption: 'Zona colaborativa con monitores USB-C' },
      { url: '/workspaces/cafe-mora.svg', caption: 'Barra de café y terraza verde' },
    ],
    rates: [
      { rateType: 'DAY_PASS', label: 'Pase Diario por Persona', pricePyg: 40000, requiresWallet: true, minSeats: 1, maxSeats: 15 },
      { rateType: 'HALF_DAY', label: 'Media Jornada (4h)', pricePyg: 25000, requiresWallet: true, minSeats: 1, maxSeats: 15 },
    ],
    commissionBps: 1000,
    managedBy: 'SITTO',
  },
  {
    id: 'ws-cat-ofic-ec',
    code: 'SITTO-OP-EC01',
    name: 'Suites Corporativas Aviadores',
    publicCategory: 'OFICINAS_PRIVADAS',
    backendCategory: 'ALQUILER_OFICINA',
    zone: 'Eje Corporativo · Asunción',
    address: 'Av. Aviadores del Chaco 2190, Piso 6',
    hoursLabel: '07:00 – 22:00',
    totalSeats: 24,
    availableSeats: 8,
    wifiMbps: 500,
    amenities: ['Salas de directorio', 'Pantalla 4K', 'Recepción Sitto', 'Estacionamiento'],
    ratePerPersonPyg: 75000,
    benefitSummary: 'Oficina privada por día para 4 a 12 personas sin contratos anuales',
    walkInWithoutWallet: false,
    mapCoords: { x: 74, y: 31 },
    geoCoords: { lat: -25.2843, lng: -57.5653 },
    coverPhotoUrl: '/workspaces/oficina-aviadores.svg',
    photos: [
      { url: '/workspaces/oficina-aviadores.svg', caption: 'Sala ejecutiva equipada con pantalla 4K' },
      { url: '/workspaces/oficina-carmelitas.svg', caption: 'Módulo cerrado para equipos de hasta 12 personas' },
    ],
    rates: [
      { rateType: 'DAY_PASS', label: 'Oficina Privada (Jornada Completa / pers.)', pricePyg: 75000, requiresWallet: true, minSeats: 2, maxSeats: 12 },
      { rateType: 'HOUR_ROOM', label: 'Sala de Directorio por Hora / pers.', pricePyg: 30000, requiresWallet: true, minSeats: 2, maxSeats: 12 },
    ],
    commissionBps: 1400,
    managedBy: 'SITTO',
  },
  {
    id: 'ws-cat-ofic-cm',
    code: 'SITTO-OP-CM02',
    name: 'Atelier Carmelitas Privado',
    publicCategory: 'OFICINAS_PRIVADAS',
    backendCategory: 'PRIMERA_OFICINA',
    zone: 'Carmelitas · Asunción',
    address: 'Malutín 812 casi Guido Spano',
    hoursLabel: '08:00 – 20:30',
    totalSeats: 16,
    availableSeats: 6,
    wifiMbps: 300,
    amenities: ['Primera oficina ágil', 'Pizarra acústica', 'Acceso 24/7 por PIN', 'Cocina'],
    ratePerPersonPyg: 65000,
    benefitSummary: 'Módulos cerrados listos para equipos MiPyME en expansión',
    walkInWithoutWallet: false,
    mapCoords: { x: 61, y: 27 },
    geoCoords: { lat: -25.2827, lng: -57.5754 },
    coverPhotoUrl: '/workspaces/oficina-carmelitas.svg',
    photos: [
      { url: '/workspaces/oficina-carmelitas.svg', caption: 'Oficinas privadas modulares en Carmelitas' },
    ],
    rates: [
      { rateType: 'DAY_PASS', label: 'Módulo Privado (Día / pers.)', pricePyg: 65000, requiresWallet: true, minSeats: 2, maxSeats: 8 },
      { rateType: 'HALF_DAY', label: 'Bloque 4 horas / pers.', pricePyg: 40000, requiresWallet: true, minSeats: 2, maxSeats: 8 },
    ],
    commissionBps: 1300,
    managedBy: 'SITTO',
  },
  {
    id: 'ws-cat-cafe-vm',
    code: 'SITTO-CF-VM01',
    name: 'Tostadería Mora WorkFriendly',
    publicCategory: 'CAFETERIAS',
    backendCategory: 'CAFETERIA_WORKFRIENDLY',
    zone: 'Villa Morra · Central',
    address: 'Cruz del Defensor 1445',
    hoursLabel: '07:00 – 20:00',
    totalSeats: 26,
    availableSeats: 11,
    wifiMbps: 200,
    amenities: ['Tomas en cada mesa', 'Wi-Fi dedicado', '20% off café de filtro', 'Zona silencio'],
    ratePerPersonPyg: 25000,
    benefitSummary: 'Walk-in sin Wallet por Check-in/out; reserva de mesa con Wallet',
    walkInWithoutWallet: true,
    mapCoords: { x: 43, y: 63 },
    geoCoords: { lat: -25.2974, lng: -57.5847 },
    coverPhotoUrl: '/workspaces/cafe-mora.svg',
    photos: [
      { url: '/workspaces/cafe-mora.svg', caption: 'Salón tranquilo con enchufes y 20% off en café' },
    ],
    rates: [
      { rateType: 'CAFE_BENEFIT', label: 'Check-in Walk-in (Beneficio 20% off)', pricePyg: 0, requiresWallet: false, minSeats: 1, maxSeats: 4 },
      { rateType: 'DAY_PASS', label: 'Mesa Reservada con Voucher Café', pricePyg: 25000, requiresWallet: true, minSeats: 1, maxSeats: 6 },
    ],
    commissionBps: 800,
    managedBy: 'SITTO',
  },
  {
    id: 'ws-cat-cafe-ct',
    code: 'SITTO-CF-CT02',
    name: 'Café Palma Abierta',
    publicCategory: 'CAFETERIAS',
    backendCategory: 'CAFETERIA_WORKFRIENDLY',
    zone: 'Centro · Asunción',
    address: 'Palma 628 entre 15 de Agosto y O’Leary',
    hoursLabel: '07:30 – 19:30',
    totalSeats: 22,
    availableSeats: 9,
    wifiMbps: 180,
    amenities: ['Check-in sin Wallet', 'Enchufes USB-C', 'Agua e infusión libre', 'Salón interno'],
    ratePerPersonPyg: 20000,
    benefitSummary: 'Beneficios walk-in verificados desde la app sin uso de billetera',
    walkInWithoutWallet: true,
    mapCoords: { x: 16, y: 54 },
    geoCoords: { lat: -25.2819, lng: -57.6352 },
    coverPhotoUrl: '/workspaces/cafe-palma.svg',
    photos: [
      { url: '/workspaces/cafe-palma.svg', caption: 'Mesas con conectividad USB-C en el Centro Histórico' },
    ],
    rates: [
      { rateType: 'CAFE_BENEFIT', label: 'Check-in Walk-in (Agua e infusión libre)', pricePyg: 0, requiresWallet: false, minSeats: 1, maxSeats: 4 },
      { rateType: 'DAY_PASS', label: 'Mesa Reservada con Consumición', pricePyg: 20000, requiresWallet: true, minSeats: 1, maxSeats: 6 },
    ],
    commissionBps: 700,
    managedBy: 'SITTO',
  },
  {
    id: 'ws-cat-otro-sl',
    code: 'SITTO-OT-SL01',
    name: 'Campus Tecnológico San Lorenzo',
    publicCategory: 'OTROS',
    backendCategory: 'OTROS',
    zone: 'San Lorenzo · Central',
    address: 'Av. Mariscal López Km 10.5',
    hoursLabel: '08:00 – 21:00',
    totalSeats: 40,
    availableSeats: 22,
    wifiMbps: 400,
    amenities: ['Auditorio modular', 'Estudio grabación', 'Proyector HD', 'Estacionamiento amplio'],
    ratePerPersonPyg: 55000,
    benefitSummary: 'Auditorio y estudio multimedia bajo demanda con reserva confirmada',
    walkInWithoutWallet: false,
    mapCoords: { x: 84, y: 74 },
    geoCoords: { lat: -25.3396, lng: -57.5218 },
    coverPhotoUrl: '/workspaces/campus-san-lorenzo.svg',
    photos: [
      { url: '/workspaces/campus-san-lorenzo.svg', caption: 'Auditorio modular y estudio de capacitación' },
    ],
    rates: [
      { rateType: 'DAY_PASS', label: 'Pase Diario Campus / pers.', pricePyg: 55000, requiresWallet: true, minSeats: 1, maxSeats: 40 },
      { rateType: 'HOUR_ROOM', label: 'Estudio o Auditorio por Hora / pers.', pricePyg: 25000, requiresWallet: true, minSeats: 2, maxSeats: 40 },
    ],
    commissionBps: 1500,
    managedBy: 'SITTO',
  },
  {
    id: 'ws-cat-otro-cr',
    code: 'SITTO-OT-CR02',
    name: 'Cabinas Acústicas y Terraza Norte',
    publicCategory: 'OTROS',
    backendCategory: 'OTROS',
    zone: 'Carmelitas · Asunción',
    address: 'Roque Centurión Miranda 1620',
    hoursLabel: '08:00 – 21:00',
    totalSeats: 18,
    availableSeats: 7,
    wifiMbps: 300,
    amenities: ['Cabinas insonorizadas', 'Terraza outdoor', 'Luz natural', 'Café incluido'],
    ratePerPersonPyg: 48000,
    benefitSummary: 'Cabinas individuales y espacios al aire libre administrados por Sitto',
    walkInWithoutWallet: false,
    mapCoords: { x: 67, y: 58 },
    geoCoords: { lat: -25.2861, lng: -57.5721 },
    coverPhotoUrl: '/workspaces/cabinas-carmelitas.svg',
    photos: [
      { url: '/workspaces/cabinas-carmelitas.svg', caption: 'Cabinas insonorizadas de enfoque individual' },
    ],
    rates: [
      { rateType: 'DAY_PASS', label: 'Cabina + Terraza Jornada Completa', pricePyg: 48000, requiresWallet: true, minSeats: 1, maxSeats: 6 },
      { rateType: 'HALF_DAY', label: 'Bloque Foco 4 horas', pricePyg: 30000, requiresWallet: true, minSeats: 1, maxSeats: 6 },
    ],
    commissionBps: 1100,
    managedBy: 'SITTO',
  },
];
