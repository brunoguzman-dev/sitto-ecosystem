// ============================================================================
// MICROMÓDULO AUTH & ONBOARDING: IDENTIDAD, CUENTAS REGISTRADAS Y EQUIPOS
// Entidades ERD: ORGANIZACION_CORPORATIVA, EQUIPO, USUARIO_PROFESIONAL, POLITICA_MODALIDAD_EQUIPO
// ============================================================================

import { calcularHashIntegridadLedger, GENESIS_HASH_SHA256 } from '../state-machine';
import { generateUuidV7 } from '@/iam/crypto';
import { generateAvailableHandle, validateIamHandle } from '@/iam/handle';
import type { IamAuthMethod, IamFederatedProvider } from '@/iam/types';
import {
  DedicacionMiembro,
  DiaSemana,
  HorarioDiaPersonal,
  InvitacionEquipoLocal,
  MiembroEquipo,
  ModalidadUbicacion,
  PoliticaModalidadEquipo,
  RolOperativo,
} from '@/types/sitto-ops';

export type IdPlantillaEquipo =
  | 'STARTUP_TECH'
  | 'AGENCIA_CREATIVA'
  | 'CONSULTORA_B2B'
  | 'CORPORATIVO_ENTERPRISE'
  | 'SQUAD_FREELANCE'
  | 'PERSONALIZADA';

export interface CuentaUsuarioSitto {
  idUsuario: string;
  sittoAccountId?: string;
  username: string;
  email: string;
  nombre: string;
  passwordHash: string;
  salt: string;
  authMethod?: IamAuthMethod;
  emailVerified?: boolean;
  mfaEnabled?: boolean;
  mfaVerified?: boolean;
  rol: RolOperativo;
  avatarUrl?: string | null;
  especialidad: string;
  area?: string;
  espaciosAsignados?: string[];
  telefono?: string;
  dedicacion?: DedicacionMiembro;
  zonaPreferida?: ModalidadUbicacion;
  horarioHabitual?: string;
  organizacionId: string;
  equipoId: string;
  creadoEnTs: number;
  ultimoAccesoTs?: number;
}

export interface SesionAutenticadaSitto {
  tokenId: string;
  usuarioId: string;
  sittoAccountId?: string;
  username: string;
  email: string;
  nombre: string;
  authMethod?: IamAuthMethod;
  emailVerified?: boolean;
  mfaVerified?: boolean;
  avatarUrl?: string | null;
  rol: RolOperativo;
  organizacionId: string;
  equipoId: string;
  emitidoEnTs: number;
  expiraEnTs: number;
  firmaHmacSha256: string;
}

export interface RolSugeridoPlantilla {
  nombre: string;
  emailPrefijo: string;
  especialidad: string;
  rol: RolOperativo;
  zonaActual: ModalidadUbicacion;
  dedicacion: DedicacionMiembro;
  horarioHabitual: string;
}

export interface PlantillaEquipoConfig {
  id: IdPlantillaEquipo;
  titulo: string;
  etiqueta: string;
  descripcion: string;
  tipoEquipo: 'EMPRESA' | 'PYME' | 'FREELANCE_SQUAD';
  modalidadPredominante: 'HIBRIDO' | 'REMOTO' | 'OFICINA';
  horarioNucleoSincrono: string;
  diasMinimosPresenciales: number;
  esquemaJornada: 'L_V' | 'L_S' | 'L_D';
  presupuestoSugeridoGuaranies: number;
  matrizDiasSemana: Record<DiaSemana, ModalidadUbicacion>;
  rolesSugeridos: RolSugeridoPlantilla[];
}

export const PLANTILLAS_EQUIPO_SITTO: PlantillaEquipoConfig[] = [
  {
    id: 'STARTUP_TECH',
    titulo: 'Startup Tech & Producto (L–V)',
    etiqueta: 'Híbrido ágil · Lunes a Viernes',
    descripcion:
      'Ritmo L–V con foco remoto, sprint en Coworkings Sitto y posibilidad de turno extra en lanzamientos.',
    tipoEquipo: 'PYME',
    modalidadPredominante: 'HIBRIDO',
    horarioNucleoSincrono: '09:30 a 16:30',
    diasMinimosPresenciales: 3,
    esquemaJornada: 'L_V',
    presupuestoSugeridoGuaranies: 500_000,
    matrizDiasSemana: {
      LUN: 'HOME',
      MAR: 'COWORKING',
      MIE: 'COWORKING',
      JUE: 'CAFETERIA',
      VIE: 'HOME',
    },
    rolesSugeridos: [],
  },
  {
    id: 'AGENCIA_CREATIVA',
    titulo: 'Distribuidora / Comercial B2B (L–S)',
    etiqueta: 'Oficina + Logística · Lunes a Sábado',
    descripcion:
      'Operación comercial y logística de lunes a sábados mediodía con cobertura por picos de demanda.',
    tipoEquipo: 'EMPRESA',
    modalidadPredominante: 'OFICINA',
    horarioNucleoSincrono: '08:00 a 17:00',
    diasMinimosPresenciales: 4,
    esquemaJornada: 'L_S',
    presupuestoSugeridoGuaranies: 750_000,
    matrizDiasSemana: {
      LUN: 'OFICINA_PROPIA',
      MAR: 'OFICINA_PROPIA',
      MIE: 'OFICINA_PROPIA',
      JUE: 'COWORKING',
      VIE: 'OFICINA_PROPIA',
    },
    rolesSugeridos: [],
  },
  {
    id: 'CONSULTORA_B2B',
    titulo: 'Consultora & Servicios B2B (L–V)',
    etiqueta: 'Híbrido ejecutivo · Oficina & Cowork',
    descripcion:
      'Reuniones en Oficinas Privadas con clientes y análisis estratégico en Coworkings Sitto.',
    tipoEquipo: 'EMPRESA',
    modalidadPredominante: 'HIBRIDO',
    horarioNucleoSincrono: '08:30 a 17:00',
    diasMinimosPresenciales: 3,
    esquemaJornada: 'L_V',
    presupuestoSugeridoGuaranies: 750_000,
    matrizDiasSemana: {
      LUN: 'OFICINA_PROPIA',
      MAR: 'COWORKING',
      MIE: 'OFICINA_PROPIA',
      JUE: 'HOME',
      VIE: 'CAFETERIA',
    },
    rolesSugeridos: [],
  },
  {
    id: 'CORPORATIVO_ENTERPRISE',
    titulo: 'Operación Continua / Retail (L–D)',
    etiqueta: 'Lunes a Domingo · Turno Extra Demanda',
    descripcion:
      'Cobertura completa de lunes a lunes para soporte, logística continua y picos excepcionales de demanda.',
    tipoEquipo: 'EMPRESA',
    modalidadPredominante: 'OFICINA',
    horarioNucleoSincrono: '08:00 a 18:00',
    diasMinimosPresenciales: 5,
    esquemaJornada: 'L_D',
    presupuestoSugeridoGuaranies: 950_000,
    matrizDiasSemana: {
      LUN: 'OFICINA_PROPIA',
      MAR: 'OFICINA_PROPIA',
      MIE: 'OFICINA_PROPIA',
      JUE: 'OFICINA_PROPIA',
      VIE: 'OFICINA_PROPIA',
    },
    rolesSugeridos: [],
  },
  {
    id: 'SQUAD_FREELANCE',
    titulo: 'Colectivo / Equipo Flexible',
    etiqueta: 'Remoto & Cafeterías Sitto',
    descripcion:
      'Especialistas distribuidos por objetivos con sesiones clave en Cafeterías Sitto o Coworkings.',
    tipoEquipo: 'FREELANCE_SQUAD',
    modalidadPredominante: 'REMOTO',
    horarioNucleoSincrono: '10:00 a 15:00',
    diasMinimosPresenciales: 1,
    esquemaJornada: 'L_V',
    presupuestoSugeridoGuaranies: 280_000,
    matrizDiasSemana: {
      LUN: 'HOME',
      MAR: 'HOME',
      MIE: 'CAFETERIA',
      JUE: 'HOME',
      VIE: 'HOME',
    },
    rolesSugeridos: [],
  },
  {
    id: 'PERSONALIZADA',
    titulo: 'Plantilla Personalizada (L–V / L–S / L–D)',
    etiqueta: 'Jornada y demanda a medida',
    descripcion:
      'Definí días L–V, sábado y domingo, turnos extra por demanda, horario núcleo y espacios Sitto.',
    tipoEquipo: 'PYME',
    modalidadPredominante: 'HIBRIDO',
    horarioNucleoSincrono: '09:00 a 17:00',
    diasMinimosPresenciales: 2,
    esquemaJornada: 'L_S',
    presupuestoSugeridoGuaranies: 450_000,
    matrizDiasSemana: {
      LUN: 'OFICINA_PROPIA',
      MAR: 'COWORKING',
      MIE: 'HOME',
      JUE: 'COWORKING',
      VIE: 'HOME',
    },
    rolesSugeridos: [],
  },
];

export const ESPACIO_SUGERIDO_POR_ZONA: Record<ModalidadUbicacion, string> = {
  OFICINA_PROPIA: 'Sede Central — Sala Principal',
  COWORKING: 'Hub Coworking Central — Mesa Flexible',
  CAFETERIA: 'Cafetería Sitto — Mesa Conectada',
  HOME: 'Home Office — Conexión Síncrona',
};

/**
 * Normaliza un identificador de usuario único (@handle) removiendo @ y caracteres no permitidos.
 */
export function normalizarUsernameSitto(raw: string): string {
  return raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9._-]/g, '');
}

export function esUsernameValidoSitto(username: string): boolean {
  return validateIamHandle(username).ok;
}

export function calcularInicialesNombre(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  if (partes.length >= 2) {
    return `${partes[0][0]}${partes[1][0]}`.toUpperCase();
  }
  return (partes[0] || 'US').slice(0, 2).toUpperCase();
}

export function construirMatrizPersonalPorDefecto(
  matrizEquipo: Record<DiaSemana, ModalidadUbicacion>,
  horarioBase: string
): Record<DiaSemana, HorarioDiaPersonal> {
  const dias: DiaSemana[] = ['LUN', 'MAR', 'MIE', 'JUE', 'VIE'];
  const res = {} as Record<DiaSemana, HorarioDiaPersonal>;
  for (const d of dias) {
    const mod = matrizEquipo[d] ?? 'COWORKING';
    res[d] = {
      modalidad: mod,
      horario: horarioBase,
      espacio: ESPACIO_SUGERIDO_POR_ZONA[mod],
    };
  }
  return res;
}

/**
 * Deriva un hash determinístico (256 bits simulados PBKDF2-HMAC) para credenciales locales.
 */
export function derivarHashCredencialSitto(
  password: string,
  salt: string
): string {
  let hash = calcularHashIntegridadLedger(GENESIS_HASH_SHA256, `${salt}:${password}`);
  for (let round = 1; round <= 4; round++) {
    hash = calcularHashIntegridadLedger(hash, `sitto-kdf-r${round}:${salt}`);
  }
  return hash;
}

/**
 * Emite un token de sesión local firmado con HMAC-SHA256 determinístico.
 */
export function emitirTokenSesionSitto(
  cuenta: CuentaUsuarioSitto,
  nowTs: number = Date.now()
): SesionAutenticadaSitto {
  const expiraEnTs = nowTs + 7 * 24 * 60 * 60 * 1000;
  const tokenId = `tok-${cuenta.idUsuario}-${nowTs}`;
  const payload = `${tokenId}|${cuenta.idUsuario}|${cuenta.username}|${cuenta.email}|${cuenta.rol}|${cuenta.organizacionId}|${cuenta.equipoId}|${nowTs}|${expiraEnTs}`;
  const firmaHmacSha256 = calcularHashIntegridadLedger(
    GENESIS_HASH_SHA256,
    payload
  );

  return {
    tokenId,
    usuarioId: cuenta.idUsuario,
    sittoAccountId: cuenta.sittoAccountId ?? generateUuidV7(nowTs),
    username: cuenta.username,
    email: cuenta.email,
    nombre: cuenta.nombre,
    authMethod: cuenta.authMethod ?? 'PASSWORD',
    emailVerified: cuenta.emailVerified ?? false,
    mfaVerified: cuenta.mfaVerified ?? false,
    rol: cuenta.rol,
    organizacionId: cuenta.organizacionId,
    equipoId: cuenta.equipoId,
    emitidoEnTs: nowTs,
    expiraEnTs: expiraEnTs,
    firmaHmacSha256,
  };
}

/**
 * Guardia anti fuerza bruta (Rate Limiter local por ventana de 30s tras 5 intentos fallidos).
 */
export function validarIntentoLoginRateLimit(
  intentosFallidos: number,
  ultimoIntentoTs: number,
  nowTs: number = Date.now()
): { permitido: boolean; esperaSegundos: number } {
  if (intentosFallidos < 5) {
    return { permitido: true, esperaSegundos: 0 };
  }
  const ventanaMs = 30_000;
  const transcurrido = nowTs - ultimoIntentoTs;
  if (transcurrido >= ventanaMs) {
    return { permitido: true, esperaSegundos: 0 };
  }
  return {
    permitido: false,
    esperaSegundos: Math.max(1, Math.ceil((ventanaMs - transcurrido) / 1000)),
  };
}

/**
 * Busca una cuenta ya registrada por su @usuario único o su correo electrónico.
 */
export function buscarCuentaRegistradaPorIdentificador(
  identificador: string,
  cuentas: CuentaUsuarioSitto[]
): CuentaUsuarioSitto | undefined {
  const raw = identificador.trim().toLowerCase();
  if (!raw) return undefined;

  const esEmail = raw.includes('@') && !raw.startsWith('@');
  if (esEmail) {
    return cuentas.find((c) => c.email.toLowerCase() === raw);
  }

  const username = normalizarUsernameSitto(raw);
  if (!username) return undefined;

  return cuentas.find(
    (c) =>
      c.username.toLowerCase() === username || c.email.toLowerCase() === raw
  );
}

export interface ResultadoAutenticacion {
  ok: boolean;
  cuenta?: CuentaUsuarioSitto;
  sesion?: SesionAutenticadaSitto;
  intentosFallidos: number;
  error?: string;
}

export function autenticarCredencialesSitto(
  identificadorInput: string,
  passwordInput: string,
  cuentas: CuentaUsuarioSitto[],
  intentosFallidos: number,
  ultimoIntentoTs: number,
  nowTs: number = Date.now()
): ResultadoAutenticacion {
  const rateCheck = validarIntentoLoginRateLimit(
    intentosFallidos,
    ultimoIntentoTs,
    nowTs
  );
  if (!rateCheck.permitido) {
    return {
      ok: false,
      intentosFallidos,
      error: `Demasiados intentos fallidos. Esperá ${rateCheck.esperaSegundos}s antes de reintentar.`,
    };
  }

  const raw = identificadorInput.trim().toLowerCase();
  if (!raw || raw.length < 3) {
    return {
      ok: false,
      intentosFallidos: intentosFallidos + 1,
      error: 'Ingresá tu @usuario único o correo electrónico registrado.',
    };
  }

  const cuenta = buscarCuentaRegistradaPorIdentificador(raw, cuentas);
  if (!cuenta) {
    return {
      ok: false,
      intentosFallidos: intentosFallidos + 1,
      error: 'Credenciales inválidas.',
    };
  }

  if (!cuenta.passwordHash) {
    return {
      ok: false,
      intentosFallidos: intentosFallidos + 1,
      error:
        'Tu cuenta utiliza acceso federado (Google, Microsoft o Atlassian). Continuá con tu proveedor o configurá una contraseña en Sitto ID.',
    };
  }

  const hashCalculado = derivarHashCredencialSitto(passwordInput, cuenta.salt);
  if (hashCalculado !== cuenta.passwordHash) {
    return {
      ok: false,
      intentosFallidos: intentosFallidos + 1,
      error: 'Credenciales inválidas.',
    };
  }

  const cuentaActualizada: CuentaUsuarioSitto = {
    ...cuenta,
    ultimoAccesoTs: nowTs,
  };

  return {
    ok: true,
    cuenta: cuentaActualizada,
    sesion: emitirTokenSesionSitto(cuentaActualizada, nowTs),
    intentosFallidos: 0,
  };
}

export interface RegistroCuentaPersonalInput {
  nombreUsuario: string;
  username: string;
  email: string;
  password: string;
  especialidad: string;
  area?: string;
  telefono?: string;
  rol: RolOperativo;
  dedicacion?: DedicacionMiembro;
  zonaPreferida?: ModalidadUbicacion;
  espaciosAsignados?: string[];
  horarioHabitual?: string;
}

export interface ResultadoRegistroCuentaPersonal {
  ok: boolean;
  error?: string;
  cuenta?: CuentaUsuarioSitto;
  sesion?: SesionAutenticadaSitto;
}

/**
 * Registra una cuenta personal independiente (por ejemplo un Colaborador)
 * con sus propios datos antes de ser incorporado a un equipo por su @usuario o correo.
 */
export function registrarCuentaPersonalSitto(
  input: RegistroCuentaPersonalInput,
  cuentasExistentes: CuentaUsuarioSitto[],
  nowTs: number = Date.now()
): ResultadoRegistroCuentaPersonal {
  const nombre = input.nombreUsuario.trim();
  const email = input.email.trim().toLowerCase();
  const username = normalizarUsernameSitto(input.username);
  const especialidad = input.especialidad.trim();

  if (nombre.length < 2) {
    return { ok: false, error: 'Ingresá tu nombre y apellido completos.' };
  }
  if (!esUsernameValidoSitto(username)) {
    return {
      ok: false,
      error:
        'El @usuario único debe tener al menos 3 caracteres alfanuméricos (podés usar punto, guion o guion bajo).',
    };
  }
  if (!email.includes('@') || email.length < 5) {
    return { ok: false, error: 'Ingresá un correo electrónico válido.' };
  }
  if (input.password.length < 10) {
    return {
      ok: false,
      error: 'La contraseña debe tener mínimo 10 caracteres (estándar Sitto ID).',
    };
  }
  if (input.password.length > 128) {
    return {
      ok: false,
      error: 'La contraseña no puede superar los 128 caracteres.',
    };
  }
  if (especialidad.length < 2) {
    return {
      ok: false,
      error: 'Indicá tu cargo o especialidad para identificar tu perfil.',
    };
  }
  if (cuentasExistentes.some((c) => c.email.toLowerCase() === email)) {
    return {
      ok: false,
      error: 'Ya existe una cuenta registrada con ese correo electrónico.',
    };
  }
  if (cuentasExistentes.some((c) => c.username.toLowerCase() === username)) {
    return {
      ok: false,
      error: `El usuario @${username} ya está en uso. Elegí otro identificador único.`,
    };
  }

  const idUsuario = `usr-${nowTs}-${username}`;
  const sittoAccountId = generateUuidV7(nowTs);
  const salt = `salt-${idUsuario}`;

  const cuenta: CuentaUsuarioSitto = {
    idUsuario,
    sittoAccountId,
    username,
    email,
    nombre,
    passwordHash: derivarHashCredencialSitto(input.password, salt),
    salt,
    authMethod: 'PASSWORD',
    emailVerified: false,
    mfaEnabled: false,
    mfaVerified: false,
    rol: input.rol,
    especialidad,
    area: input.area?.trim() || 'Operaciones',
    telefono: input.telefono?.trim() || undefined,
    dedicacion: input.dedicacion ?? 'FULL_TIME',
    zonaPreferida: input.zonaPreferida ?? 'HOME',
    espaciosAsignados: input.espaciosAsignados,
    horarioHabitual: input.horarioHabitual?.trim() || '09:00 a 17:00',
    organizacionId: '',
    equipoId: '',
    creadoEnTs: nowTs,
    ultimoAccesoTs: nowTs,
  };

  return {
    ok: true,
    cuenta,
    sesion: emitirTokenSesionSitto(cuenta, nowTs),
  };
}

export interface ResultadoIncorporarCuenta {
  ok: boolean;
  error?: string;
  miembro?: MiembroEquipo;
  cuentaActualizada?: CuentaUsuarioSitto;
}

/**
 * Incorpora al equipo una persona que YA registró su propia cuenta en Sitto,
 * trayendo su nombre, @usuario, correo, rol, especialidad, teléfono y dedicación.
 */
export function incorporarCuentaRegistradaAEquipo(params: {
  cuenta: CuentaUsuarioSitto;
  politica: PoliticaModalidadEquipo;
  zonaActual?: ModalidadUbicacion;
  horarioHabitual?: string;
  miembrosExistentes: MiembroEquipo[];
}): ResultadoIncorporarCuenta {
  const { cuenta, politica, miembrosExistentes } = params;

  if (
    miembrosExistentes.some(
      (m) =>
        m.id === cuenta.idUsuario ||
        m.email.toLowerCase() === cuenta.email.toLowerCase()
    )
  ) {
    return {
      ok: false,
      error: `@${cuenta.username} (${cuenta.nombre}) ya forma parte del equipo.`,
    };
  }

  const zonaM: ModalidadUbicacion =
    params.zonaActual ??
    cuenta.zonaPreferida ??
    politica.matrizDiasSemana.LUN ??
    'COWORKING';
  const horarioM =
    params.horarioHabitual?.trim() ||
    cuenta.horarioHabitual?.trim() ||
    politica.horarioNucleoSincrono ||
    '09:00 a 17:00';

  const miembro: MiembroEquipo = {
    id: cuenta.idUsuario,
    nombre: cuenta.nombre,
    username: cuenta.username,
    email: cuenta.email,
    rol: cuenta.rol,
    zonaActual: zonaM,
    espacioActualNombre:
      cuenta.espaciosAsignados?.[0] || ESPACIO_SUGERIDO_POR_ZONA[zonaM],
    espaciosAsignados:
      cuenta.espaciosAsignados && cuenta.espaciosAsignados.length > 0
        ? cuenta.espaciosAsignados
        : [ESPACIO_SUGERIDO_POR_ZONA[zonaM]],
    disponible: true,
    checkinSesion: false,
    iniciales: calcularInicialesNombre(cuenta.nombre),
    especialidad: cuenta.especialidad,
    area: cuenta.area || 'Operaciones',
    telefono: cuenta.telefono,
    dedicacion: cuenta.dedicacion ?? 'FULL_TIME',
    horarioHabitual: horarioM,
    matrizSemanalPersonal: construirMatrizPersonalPorDefecto(
      politica.matrizDiasSemana,
      horarioM
    ),
  };

  const cuentaActualizada: CuentaUsuarioSitto = {
    ...cuenta,
    organizacionId: politica.equipoId ? `org-${politica.equipoId}` : cuenta.organizacionId,
    equipoId: politica.equipoId,
  };

  return {
    ok: true,
    miembro,
    cuentaActualizada,
  };
}

export interface MiembroPorIdentificadorInput {
  identificador: string;
  zonaActual?: ModalidadUbicacion;
  horarioHabitual?: string;
}

export interface RegistroCuentaEquipoInput {
  nombreUsuario: string;
  username?: string;
  email: string;
  password: string;
  especialidad?: string;
  telefono?: string;
  dedicacion?: DedicacionMiembro;
  zonaPreferida?: ModalidadUbicacion;
  horarioHabitual?: string;
  rolCreador?: RolOperativo;
  organizacionNombre: string;
  nombreEquipo: string;
  plantillaId: IdPlantillaEquipo;
  tipoEquipo?: 'EMPRESA' | 'PYME' | 'FREELANCE_SQUAD';
  modalidadPredominante?: 'HIBRIDO' | 'REMOTO' | 'OFICINA';
  horarioNucleoSincrono?: string;
  diasMinimosPresenciales?: number;
  matrizDiasSemana?: Record<DiaSemana, ModalidadUbicacion>;
  presupuestoAutorizadoGuaranies?: number;
  identificadoresMiembros?: MiembroPorIdentificadorInput[];
}

export interface ResultadoRegistroEquipo {
  ok: boolean;
  error?: string;
  cuentaCreador?: CuentaUsuarioSitto;
  cuentasActualizadas?: CuentaUsuarioSitto[];
  sesion?: SesionAutenticadaSitto;
  politica?: PoliticaModalidadEquipo;
  miembros?: MiembroEquipo[];
  presupuestoAutorizadoGuaranies?: number;
}

export function registrarCuentaYEquipoSitto(
  input: RegistroCuentaEquipoInput,
  cuentasExistentes: CuentaUsuarioSitto[],
  nowTs: number = Date.now()
): ResultadoRegistroEquipo {
  const nombre = input.nombreUsuario.trim();
  const email = input.email.trim().toLowerCase();
  const orgNombre = input.organizacionNombre.trim();
  const equipoNombre = input.nombreEquipo.trim();

  if (nombre.length < 2) {
    return { ok: false, error: 'Ingresá tu nombre y apellido.' };
  }
  if (!email.includes('@') || email.length < 5) {
    return { ok: false, error: 'Ingresá un correo electrónico válido.' };
  }

  const usernameRaw = input.username?.trim() || email.split('@')[0] || '';
  const username = normalizarUsernameSitto(usernameRaw);
  if (!esUsernameValidoSitto(username)) {
    return {
      ok: false,
      error:
        'Ingresá un @usuario único válido (mínimo 3 caracteres alfanuméricos).',
    };
  }
  if (input.password.length < 10) {
    return {
      ok: false,
      error: 'La contraseña debe tener mínimo 10 caracteres (estándar Sitto ID).',
    };
  }
  if (input.password.length > 128) {
    return {
      ok: false,
      error: 'La contraseña no puede superar los 128 caracteres.',
    };
  }
  if (!orgNombre || !equipoNombre) {
    return {
      ok: false,
      error: 'Completá el nombre de tu empresa/organización y el de tu equipo.',
    };
  }
  if (cuentasExistentes.some((c) => c.email.toLowerCase() === email)) {
    return {
      ok: false,
      error: 'Ya existe una cuenta registrada con ese correo electrónico.',
    };
  }
  if (cuentasExistentes.some((c) => c.username.toLowerCase() === username)) {
    return {
      ok: false,
      error: `El usuario @${username} ya está en uso.`,
    };
  }

  const plantilla =
    PLANTILLAS_EQUIPO_SITTO.find((p) => p.id === input.plantillaId) ??
    PLANTILLAS_EQUIPO_SITTO[0];

  const organizacionId = `org-${nowTs}-${username}`;
  const equipoId = `eq-${nowTs}-${username}`;
  const creadorId = `usr-${nowTs}-${username}`;
  const sittoAccountId = generateUuidV7(nowTs);
  const rolCreador: RolOperativo = input.rolCreador ?? 'LIDER_EQUIPO';
  const horarioNucleo =
    input.horarioNucleoSincrono?.trim() || plantilla.horarioNucleoSincrono;
  const matriz = input.matrizDiasSemana ?? { ...plantilla.matrizDiasSemana };
  const modalidadCreador =
    input.zonaPreferida ?? matriz.LUN ?? 'OFICINA_PROPIA';
  const horarioCreador = input.horarioHabitual?.trim() || horarioNucleo;

  const politica: PoliticaModalidadEquipo = {
    id: `pol-${nowTs}-${username}`,
    equipoId,
    nombreEquipo: equipoNombre,
    organizacionNombre: orgNombre,
    tipoEquipo: input.tipoEquipo ?? plantilla.tipoEquipo,
    modalidadPredominante:
      input.modalidadPredominante ?? plantilla.modalidadPredominante,
    matrizDiasSemana: matriz,
    horarioNucleoSincrono: horarioNucleo,
    exigeObjetivoEnReserva: true,
    diasMinimosPresenciales:
      input.diasMinimosPresenciales ?? plantilla.diasMinimosPresenciales,
  };

  const saltOwner = `salt-${creadorId}`;
  const cuentaCreador: CuentaUsuarioSitto = {
    idUsuario: creadorId,
    sittoAccountId,
    username,
    email,
    nombre,
    passwordHash: derivarHashCredencialSitto(input.password, saltOwner),
    salt: saltOwner,
    authMethod: 'PASSWORD',
    emailVerified: false,
    mfaEnabled: false,
    mfaVerified: false,
    rol: rolCreador,
    especialidad:
      input.especialidad?.trim() ||
      (rolCreador === 'ADMIN_CORP'
        ? 'Administrador Corporativo'
        : 'Líder de Equipo'),
    telefono: input.telefono?.trim() || undefined,
    dedicacion: input.dedicacion ?? 'FULL_TIME',
    zonaPreferida: modalidadCreador,
    horarioHabitual: horarioCreador,
    organizacionId,
    equipoId,
    creadoEnTs: nowTs,
    ultimoAccesoTs: nowTs,
  };

  const miembroCreador: MiembroEquipo = {
    id: creadorId,
    nombre,
    username,
    email,
    rol: rolCreador,
    zonaActual: modalidadCreador,
    espacioActualNombre: ESPACIO_SUGERIDO_POR_ZONA[modalidadCreador],
    disponible: true,
    checkinSesion: true,
    iniciales: calcularInicialesNombre(nombre),
    especialidad: cuentaCreador.especialidad,
    telefono: cuentaCreador.telefono,
    dedicacion: cuentaCreador.dedicacion,
    horarioHabitual: horarioCreador,
    matrizSemanalPersonal: construirMatrizPersonalPorDefecto(
      matriz,
      horarioCreador
    ),
  };

  const miembrosEquipo: MiembroEquipo[] = [miembroCreador];
  const cuentasActualizadas: CuentaUsuarioSitto[] = [];

  for (const extra of input.identificadoresMiembros ?? []) {
    const cuentaEncontrada = buscarCuentaRegistradaPorIdentificador(
      extra.identificador,
      cuentasExistentes
    );
    if (!cuentaEncontrada) continue;
    const inc = incorporarCuentaRegistradaAEquipo({
      cuenta: { ...cuentaEncontrada, organizacionId, equipoId },
      politica,
      zonaActual: extra.zonaActual,
      horarioHabitual: extra.horarioHabitual,
      miembrosExistentes: miembrosEquipo,
    });
    if (inc.ok && inc.miembro) {
      miembrosEquipo.push(inc.miembro);
      cuentasActualizadas.push({
        ...cuentaEncontrada,
        organizacionId,
        equipoId,
      });
    }
  }

  return {
    ok: true,
    cuentaCreador,
    cuentasActualizadas: [cuentaCreador, ...cuentasActualizadas],
    sesion: emitirTokenSesionSitto(cuentaCreador, nowTs),
    politica,
    miembros: miembrosEquipo,
    presupuestoAutorizadoGuaranies:
      input.presupuestoAutorizadoGuaranies ??
      plantilla.presupuestoSugeridoGuaranies,
  };
}

/**
 * Genera una invitación local para compartir por enlace dentro del navegador demo.
 */
export function generarInvitacionEquipoLocal(params: {
  equipoId: string;
  equipoNombre: string;
  organizacionNombre: string;
  creadoPorId: string;
  emailInvitado?: string;
  nowTs?: number;
}): InvitacionEquipoLocal {
  const ts = params.nowTs ?? Date.now();
  const hashCorto = calcularHashIntegridadLedger(
    GENESIS_HASH_SHA256,
    `${params.equipoId}:${ts}:${params.emailInvitado ?? ''}`
  )
    .slice(0, 8)
    .toUpperCase();
  const codigo = `SITTO-${hashCorto}`;
  return {
    id: `inv-${ts}`,
    codigo,
    equipoId: params.equipoId,
    equipoNombre: params.equipoNombre,
    organizacionNombre: params.organizacionNombre,
    creadoPorId: params.creadoPorId,
    emailInvitado: params.emailInvitado?.trim().toLowerCase() || undefined,
    enlaceLocal: `/acceso?invitacion=${codigo}`,
    creadoEnTs: ts,
    estado: 'PENDIENTE',
  };
}

/**
 * Aplica modalidad y horario laboral a un miembro específico o a todos los de un rol.
 */
export function aplicarHorarioModalidadAMiembros(
  miembros: MiembroEquipo[],
  filtro: { miembroId?: string; rol?: RolOperativo | 'TODOS' },
  modalidad: ModalidadUbicacion,
  horario: string,
  dias?: DiaSemana[],
  matrizEquipoFallback?: Record<DiaSemana, ModalidadUbicacion>
): MiembroEquipo[] {
  const diasObjetivo: DiaSemana[] =
    dias && dias.length > 0 ? dias : ['LUN', 'MAR', 'MIE', 'JUE', 'VIE'];
  const horarioLimpio = horario.trim() || '09:00 a 17:00';
  const espacio = ESPACIO_SUGERIDO_POR_ZONA[modalidad];

  return miembros.map((m) => {
    const coincideMiembro = filtro.miembroId ? m.id === filtro.miembroId : false;
    const coincideRol =
      !filtro.miembroId &&
      filtro.rol &&
      (filtro.rol === 'TODOS' || m.rol === filtro.rol);

    if (!coincideMiembro && !coincideRol) return m;

    const matrizPrevia =
      m.matrizSemanalPersonal ??
      construirMatrizPersonalPorDefecto(
        matrizEquipoFallback ?? {
          LUN: modalidad,
          MAR: modalidad,
          MIE: modalidad,
          JUE: modalidad,
          VIE: modalidad,
        },
        m.horarioHabitual || horarioLimpio
      );

    const nuevaMatriz = { ...matrizPrevia };
    for (const dia of diasObjetivo) {
      nuevaMatriz[dia] = {
        modalidad,
        horario: horarioLimpio,
        espacio,
      };
    }

    return {
      ...m,
      zonaActual: modalidad,
      espacioActualNombre: espacio,
      horarioHabitual: horarioLimpio,
      matrizSemanalPersonal: nuevaMatriz,
    };
  });
}

export function autenticarConSsoSitto(params: {
  provider: IamFederatedProvider;
  fullName: string;
  email: string;
  providerTenantId?: string;
  rolSiNuevo?: RolOperativo;
  cuentasExistentes: CuentaUsuarioSitto[];
  nowTs?: number;
}): {
  ok: boolean;
  error?: string;
  esCuentaNueva?: boolean;
  cuenta?: CuentaUsuarioSitto;
  sesion?: SesionAutenticadaSitto;
} {
  const nowTs = params.nowTs ?? Date.now();
  const email = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      ok: false,
      error: 'Ingresá un correo corporativo o personal verificado para continuar con SSO.',
    };
  }

  const existente = params.cuentasExistentes.find(
    (c) => c.email.toLowerCase() === email
  );
  if (existente) {
    const antiTakeoverAnulado = !existente.emailVerified;
    const cuentaActualizada: CuentaUsuarioSitto = {
      ...existente,
      sittoAccountId: existente.sittoAccountId ?? generateUuidV7(nowTs),
      passwordHash: antiTakeoverAnulado ? '' : existente.passwordHash,
      emailVerified: true,
      authMethod: params.provider,
      mfaVerified: Boolean(existente.mfaEnabled),
      ultimoAccesoTs: nowTs,
    };
    return {
      ok: true,
      esCuentaNueva: false,
      cuenta: cuentaActualizada,
      sesion: emitirTokenSesionSitto(cuentaActualizada, nowTs),
    };
  }

  const handle = generateAvailableHandle(params.fullName || email, (candidate) =>
    params.cuentasExistentes.some((c) => c.username.toLowerCase() === candidate)
  );
  const sittoAccountId = generateUuidV7(nowTs);
  const idUsuario = `usr-${nowTs}-${handle}`;
  const nuevaCuenta: CuentaUsuarioSitto = {
    idUsuario,
    sittoAccountId,
    username: handle,
    email,
    nombre: params.fullName.trim() || handle,
    passwordHash: '',
    salt: `sso-${idUsuario}`,
    authMethod: params.provider,
    emailVerified: true,
    mfaEnabled: false,
    mfaVerified: false,
    rol: params.rolSiNuevo ?? 'LIDER_EQUIPO',
    especialidad:
      params.provider === 'MICROSOFT_ENTRA'
        ? 'Identidad Corporativa Microsoft Entra'
        : params.provider === 'ATLASSIAN'
          ? 'Identidad Atlassian Cloud'
          : 'Identidad Google Workspace',
    area: 'Operaciones',
    dedicacion: 'FULL_TIME',
    zonaPreferida: 'COWORKING',
    horarioHabitual: '09:00 a 17:00',
    organizacionId: '',
    equipoId: '',
    creadoEnTs: nowTs,
    ultimoAccesoTs: nowTs,
  };

  return {
    ok: true,
    esCuentaNueva: true,
    cuenta: nuevaCuenta,
    sesion: emitirTokenSesionSitto(nuevaCuenta, nowTs),
  };
}
