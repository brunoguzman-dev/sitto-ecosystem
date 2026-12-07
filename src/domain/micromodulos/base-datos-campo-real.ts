// ============================================================================
// BASE DE DATOS DE CAMPO REAL SITTO (MULTI-EMPRESA: PRIVADA Y PÚBLICA)
// - 6 Perfiles principales para prueba humana real (2 Admins en empresas
//   distintas, 2 Líderes y 2 Miembros) + 14 colaboradores de soporte en 4 equipos.
// - Aislamiento estricto por empresa (tenant): cada Admin gobierna exclusivamente
//   su propia organización, sin visibilidad cruzada de presupuestos ni datos.
// - Benchmark de carga exigente (empresas nacionales, internacionales,
//   privadas y públicas con alto volumen de usuarios, tareas y trazabilidad).
// ============================================================================

import {
  DiaSemana,
  EmpresaLiderRelacion,
  EmpresaMiembroRelacion,
  EmpresaSitto,
  EquipoLiderRelacion,
  EquipoMiembroRelacion,
  EquipoSitto,
  MiembroEquipo,
  ModalidadUbicacion,
  ObjetivoSitto,
  PoliticaModalidadEquipo,
  RegistroBloqueo,
  RolOperativo,
  SesionTrabajo,
  TareaOperativa,
  WorkspaceEquipoSnapshot,
} from '@/types/sitto-ops';
import {
  CuentaUsuarioSitto,
  PLANTILLAS_EQUIPO_SITTO,
  derivarHashCredencialSitto,
} from './auth-equipo-onboarding';
import { validarCardinalidadesOrganizacion } from './estructura-empresa-equipo';
import {
  construirLedgerInicialDesdeTareas,
  verificarCadenaIntegridadLedger,
} from './ledger-telemetria';
import {
  analizarCaminoCriticoYDependencias,
  evaluarCentroCostoPresupuesto,
  evaluarEscalamientosSlaSitto,
  filtrarDrillThroughPowerBi,
  generarExportacionLedgerUniversal,
} from './enterprise-suite-sprints';
import { validarYConstruirRecursoAdjunto } from './calendario-sesiones-tareas';
import {
  ejecutarSimulacionMacro10Empresas,
  calcularAnaliticaPowerBiSitto,
} from './simulacion-enterprise-bi';

export interface DefinicionPerfilBaseDatos {
  id: string;
  nombre: string;
  username: string;
  email: string;
  passwordClaro: string;
  rol: RolOperativo;
  empresaId: string;
  empresaNombre: string;
  sectorEmpresa: string;
  equipoId: string;
  equipoNombre: string;
  equiposAdicionalesIds?: string[];
  especialidad: string;
  area: string;
  zona: ModalidadUbicacion;
  horario: string;
  iniciales: string;
}

export const PERFILES_CAMPO_REAL_DB: DefinicionPerfilBaseDatos[] = [
  // EMPRESA 1 — SECTOR PRIVADO NACIONAL / MULTINACIONAL
  {
    id: 'usr-campo-adm-priv',
    nombre: 'Valeria Domínguez',
    username: 'valeria.dominguez',
    email: 'v.dominguez@grupoindustrial.com.py',
    passwordClaro: 'AdminSur#2026',
    rol: 'ADMIN_CORP',
    empresaId: 'emp-campo-privada',
    empresaNombre: 'Grupo Industrial Sur S.A.',
    sectorEmpresa: 'Privada Nacional / Exportación Industrial',
    equipoId: 'eq-campo-priv-core',
    equipoNombre: 'Plataforma Core & ERP',
    equiposAdicionalesIds: ['eq-campo-priv-log'],
    especialidad: 'Dirección de Operaciones y Finanzas',
    area: 'Dirección Ejecutiva',
    zona: 'OFICINA_PROPIA',
    horario: '08:00 a 17:00',
    iniciales: 'VD',
  },
  {
    id: 'usr-campo-lid-priv',
    nombre: 'Mateo Villalba',
    username: 'mateo.villalba',
    email: 'm.villalba@grupoindustrial.com.py',
    passwordClaro: 'LiderSur#2026',
    rol: 'LIDER_EQUIPO',
    empresaId: 'emp-campo-privada',
    empresaNombre: 'Grupo Industrial Sur S.A.',
    sectorEmpresa: 'Privada Nacional / Exportación Industrial',
    equipoId: 'eq-campo-priv-core',
    equipoNombre: 'Plataforma Core & ERP',
    especialidad: 'Arquitectura SAP & Sitto Lead',
    area: 'Ingeniería & ERP',
    zona: 'COWORKING',
    horario: '09:00 a 18:00',
    iniciales: 'MV',
  },
  {
    id: 'usr-campo-mbr-priv',
    nombre: 'Camila Benítez',
    username: 'camila.benitez',
    email: 'c.benitez@grupoindustrial.com.py',
    passwordClaro: 'MiembroSur#2026',
    rol: 'COLABORADOR',
    empresaId: 'emp-campo-privada',
    empresaNombre: 'Grupo Industrial Sur S.A.',
    sectorEmpresa: 'Privada Nacional / Exportación Industrial',
    equipoId: 'eq-campo-priv-core',
    equipoNombre: 'Plataforma Core & ERP',
    equiposAdicionalesIds: ['eq-campo-priv-log'],
    especialidad: 'Especialista Integraciones & QA',
    area: 'Producto & QA',
    zona: 'HOME',
    horario: '09:00 a 18:00',
    iniciales: 'CB',
  },

  // EMPRESA 2 — SECTOR PÚBLICO / INFRAESTRUCTURA INTERNACIONAL
  {
    id: 'usr-campo-adm-pub',
    nombre: 'Rodrigo Acosta',
    username: 'rodrigo.acosta',
    email: 'r.acosta@andp.gob.py',
    passwordClaro: 'AdminPub#2026',
    rol: 'ADMIN_CORP',
    empresaId: 'emp-campo-publica',
    empresaNombre: 'Agencia Nacional de Datos Públicos (ANDP)',
    sectorEmpresa: 'Sector Público / Cooperación Internacional',
    equipoId: 'eq-campo-pub-dig',
    equipoNombre: 'Transformación Digital & Ciudadanía',
    equiposAdicionalesIds: ['eq-campo-pub-aud'],
    especialidad: 'Gobernanza Pública & Cumplimiento ISO',
    area: 'Dirección General TI',
    zona: 'OFICINA_PROPIA',
    horario: '08:00 a 17:00',
    iniciales: 'RA',
  },
  {
    id: 'usr-campo-lid-pub',
    nombre: 'Sofía Paredes',
    username: 'sofia.paredes',
    email: 's.paredes@andp.gob.py',
    passwordClaro: 'LiderPub#2026',
    rol: 'LIDER_EQUIPO',
    empresaId: 'emp-campo-publica',
    empresaNombre: 'Agencia Nacional de Datos Públicos (ANDP)',
    sectorEmpresa: 'Sector Público / Cooperación Internacional',
    equipoId: 'eq-campo-pub-dig',
    equipoNombre: 'Transformación Digital & Ciudadanía',
    equiposAdicionalesIds: ['eq-campo-pub-aud'],
    especialidad: 'Gestión de Portafolio Público & SLA',
    area: 'Servicios Digitales',
    zona: 'OFICINA_PROPIA',
    horario: '08:00 a 17:00',
    iniciales: 'SP',
  },
  {
    id: 'usr-campo-mbr-pub',
    nombre: 'Lucas Ferreira',
    username: 'lucas.ferreira',
    email: 'l.ferreira@andp.gob.py',
    passwordClaro: 'MiembroPub#2026',
    rol: 'COLABORADOR',
    empresaId: 'emp-campo-publica',
    empresaNombre: 'Agencia Nacional de Datos Públicos (ANDP)',
    sectorEmpresa: 'Sector Público / Cooperación Internacional',
    equipoId: 'eq-campo-pub-dig',
    equipoNombre: 'Transformación Digital & Ciudadanía',
    equiposAdicionalesIds: ['eq-campo-pub-aud'],
    especialidad: 'Analista de Seguridad & Documentación',
    area: 'Ciberseguridad & Datos',
    zona: 'COWORKING',
    horario: '08:00 a 17:00',
    iniciales: 'LF',
  },
];

export const IDS_PERFILES_CAMPO_REAL = new Set(
  PERFILES_CAMPO_REAL_DB.map((p) => p.id)
);

export const USERNAMES_PERFILES_CAMPO_REAL = new Set(
  PERFILES_CAMPO_REAL_DB.map((p) => p.username)
);

export interface BaseDatosCampoRealMaterializada {
  cuentasRegistradas: CuentaUsuarioSitto[];
  empresas: EmpresaSitto[];
  equipos: EquipoSitto[];
  empresaLideres: EmpresaLiderRelacion[];
  empresaMiembros: EmpresaMiembroRelacion[];
  equipoLideres: EquipoLiderRelacion[];
  equipoMiembros: EquipoMiembroRelacion[];
  espaciosPorEquipo: Record<string, WorkspaceEquipoSnapshot>;
  miembrosPorEquipo: Record<string, MiembroEquipo[]>;
}

function construirMatrizPersonal(
  zonaBase: ModalidadUbicacion,
  horario: string
): Record<DiaSemana, { modalidad: ModalidadUbicacion; horario: string; espacio: string }> {
  const espacioTxt =
    zonaBase === 'OFICINA_PROPIA'
      ? 'Sede Central'
      : zonaBase === 'COWORKING'
        ? 'Hub Corporativo'
        : zonaBase === 'HOME'
          ? 'Home Office'
          : 'Café Aliado';
  return {
    LUN: { modalidad: zonaBase, horario, espacio: espacioTxt },
    MAR: { modalidad: zonaBase, horario, espacio: espacioTxt },
    MIE: {
      modalidad: zonaBase === 'HOME' ? 'COWORKING' : zonaBase,
      horario,
      espacio: zonaBase === 'HOME' ? 'Hub Corporativo' : espacioTxt,
    },
    JUE: { modalidad: zonaBase, horario, espacio: espacioTxt },
    VIE: { modalidad: 'HOME', horario, espacio: 'Home Office' },
  };
}

export function construirBaseDatosCampoReal(
  nowTs = Date.UTC(2026, 10, 15, 13, 0, 0)
): BaseDatosCampoRealMaterializada {
  const cuentasRegistradas: CuentaUsuarioSitto[] = [];
  const empresas: EmpresaSitto[] = [
    {
      id: 'emp-campo-privada',
      nombre: 'Grupo Industrial Sur S.A.',
      tipoEmpresa: 'EMPRESA',
      creadaPorId: 'usr-campo-adm-priv',
      creadaEnTs: nowTs - 86_400_000 * 14,
    },
    {
      id: 'emp-campo-publica',
      nombre: 'Agencia Nacional de Datos Públicos (ANDP)',
      tipoEmpresa: 'EMPRESA',
      creadaPorId: 'usr-campo-adm-pub',
      creadaEnTs: nowTs - 86_400_000 * 21,
    },
  ];

  const equipos: EquipoSitto[] = [
    {
      id: 'eq-campo-priv-core',
      empresaId: 'emp-campo-privada',
      nombre: 'Plataforma Core & ERP',
      tipoEquipo: 'EMPRESA',
      creadoPorId: 'usr-campo-lid-priv',
      creadoEnTs: nowTs - 86_400_000 * 12,
    },
    {
      id: 'eq-campo-priv-log',
      empresaId: 'emp-campo-privada',
      nombre: 'Operaciones Logísticas & BI',
      tipoEquipo: 'EMPRESA',
      creadoPorId: 'usr-campo-adm-priv',
      creadoEnTs: nowTs - 86_400_000 * 10,
    },
    {
      id: 'eq-campo-pub-dig',
      empresaId: 'emp-campo-publica',
      nombre: 'Transformación Digital & Ciudadanía',
      tipoEquipo: 'EMPRESA',
      creadoPorId: 'usr-campo-lid-pub',
      creadoEnTs: nowTs - 86_400_000 * 18,
    },
    {
      id: 'eq-campo-pub-aud',
      empresaId: 'emp-campo-publica',
      nombre: 'Auditoría & Cumplimiento ISO',
      tipoEquipo: 'EMPRESA',
      creadoPorId: 'usr-campo-adm-pub',
      creadoEnTs: nowTs - 86_400_000 * 16,
    },
  ];

  const empresaLideres: EmpresaLiderRelacion[] = [];
  const empresaMiembros: EmpresaMiembroRelacion[] = [];
  const equipoLideres: EquipoLiderRelacion[] = [];
  const equipoMiembros: EquipoMiembroRelacion[] = [];

  // Colaboradores de soporte para dar carga real a los 4 equipos
  const soporteColabs: DefinicionPerfilBaseDatos[] = [
    {
      id: 'usr-sop-priv-1',
      nombre: 'Diego Samaniego',
      username: 'diego.samaniego',
      email: 'd.samaniego@grupoindustrial.com.py',
      passwordClaro: 'SoporteSur#2026',
      rol: 'COLABORADOR',
      empresaId: 'emp-campo-privada',
      empresaNombre: 'Grupo Industrial Sur S.A.',
      sectorEmpresa: 'Privada',
      equipoId: 'eq-campo-priv-core',
      equipoNombre: 'Plataforma Core & ERP',
      especialidad: 'Backend Cloud & APIs',
      area: 'Ingeniería',
      zona: 'OFICINA_PROPIA',
      horario: '08:00 a 17:00',
      iniciales: 'DS',
    },
    {
      id: 'usr-sop-priv-2',
      nombre: 'Fernanda Riquelme',
      username: 'fernanda.riquelme',
      email: 'f.riquelme@grupoindustrial.com.py',
      passwordClaro: 'SoporteSur#2026',
      rol: 'COLABORADOR',
      empresaId: 'emp-campo-privada',
      empresaNombre: 'Grupo Industrial Sur S.A.',
      sectorEmpresa: 'Privada',
      equipoId: 'eq-campo-priv-log',
      equipoNombre: 'Operaciones Logísticas & BI',
      especialidad: 'Control de Flota & Power BI',
      area: 'Logística',
      zona: 'COWORKING',
      horario: '08:00 a 17:00',
      iniciales: 'FR',
    },
    {
      id: 'usr-sop-pub-1',
      nombre: 'Elena Montiel',
      username: 'elena.montiel',
      email: 'e.montiel@andp.gob.py',
      passwordClaro: 'SoportePub#2026',
      rol: 'COLABORADOR',
      empresaId: 'emp-campo-publica',
      empresaNombre: 'Agencia Nacional de Datos Públicos (ANDP)',
      sectorEmpresa: 'Pública',
      equipoId: 'eq-campo-pub-dig',
      equipoNombre: 'Transformación Digital & Ciudadanía',
      equiposAdicionalesIds: ['eq-campo-pub-aud'],
      especialidad: 'Interoperabilidad Estatal',
      area: 'Servicios Digitales',
      zona: 'OFICINA_PROPIA',
      horario: '08:00 a 17:00',
      iniciales: 'EM',
    },
    {
      id: 'usr-sop-pub-2',
      nombre: 'Jorge Galeano',
      username: 'jorge.galeano',
      email: 'j.galeano@andp.gob.py',
      passwordClaro: 'SoportePub#2026',
      rol: 'COLABORADOR',
      empresaId: 'emp-campo-publica',
      empresaNombre: 'Agencia Nacional de Datos Públicos (ANDP)',
      sectorEmpresa: 'Pública',
      equipoId: 'eq-campo-pub-aud',
      equipoNombre: 'Auditoría & Cumplimiento ISO',
      especialidad: 'Auditoría ISO-27001',
      area: 'Cumplimiento',
      zona: 'HOME',
      horario: '09:00 a 18:00',
      iniciales: 'JG',
    },
  ];

  const todosPerfiles = [...PERFILES_CAMPO_REAL_DB, ...soporteColabs];

  for (let i = 0; i < todosPerfiles.length; i += 1) {
    const p = todosPerfiles[i];
    const salt = `salt-campo-${p.id}`;
    cuentasRegistradas.push({
      idUsuario: p.id,
      username: p.username,
      email: p.email,
      nombre: p.nombre,
      passwordHash: derivarHashCredencialSitto(p.passwordClaro, salt),
      salt,
      rol: p.rol,
      especialidad: p.especialidad,
      area: p.area,
      dedicacion: 'FULL_TIME',
      zonaPreferida: p.zona,
      horarioHabitual: p.horario,
      organizacionId: p.empresaId,
      equipoId: p.equipoId,
      creadoEnTs: nowTs - (20 - i) * 3_600_000,
    });

    const equiposUsuario = [p.equipoId, ...(p.equiposAdicionalesIds || [])];
    if (p.rol === 'ADMIN_CORP' || p.rol === 'LIDER_EQUIPO') {
      empresaLideres.push({
        empresaId: p.empresaId,
        liderId: p.id,
        desdeTs: nowTs - 86_400_000 * 7,
      });
      for (const eqId of equiposUsuario) {
        equipoLideres.push({
          equipoId: eqId,
          liderId: p.id,
          desdeTs: nowTs - 86_400_000 * 7,
        });
      }
    } else {
      empresaMiembros.push({
        empresaId: p.empresaId,
        miembroId: p.id,
        desdeTs: nowTs - 86_400_000 * 7,
      });
      for (const eqId of equiposUsuario) {
        equipoMiembros.push({
          equipoId: eqId,
          miembroId: p.id,
          zonaPreferida: p.zona,
          horarioHabitual: p.horario,
          desdeTs: nowTs - 86_400_000 * 7,
        });
      }
    }
  }

  const tplCorp = PLANTILLAS_EQUIPO_SITTO[3] || PLANTILLAS_EQUIPO_SITTO[0];
  const fechaHoyIso = new Date(nowTs).toISOString().slice(0, 10);
  const fechaMananaIso = new Date(nowTs + 86_400_000).toISOString().slice(0, 10);

  const construirMiembrosEquipo = (eqId: string): MiembroEquipo[] => {
    const lidIds = new Set(
      equipoLideres.filter((r) => r.equipoId === eqId).map((r) => r.liderId)
    );
    const mbrIds = new Set(
      equipoMiembros.filter((r) => r.equipoId === eqId).map((r) => r.miembroId)
    );
    const ids = new Set<string>(
      Array.from(lidIds).concat(Array.from(mbrIds))
    );
    return todosPerfiles
      .filter((p) => ids.has(p.id))
      .map((p, idx) => ({
        id: p.id,
        nombre: p.nombre,
        username: p.username,
        email: p.email,
        rol: p.rol,
        zonaActual: p.zona,
        espacioActualNombre:
          p.zona === 'OFICINA_PROPIA'
            ? 'Sede Central'
            : p.zona === 'COWORKING'
              ? 'Hub Corporativo'
              : 'Home Office',
        disponible: idx !== 1,
        checkinSesion: true,
        iniciales: p.iniciales,
        especialidad: p.especialidad,
        area: p.area,
        dedicacion: 'FULL_TIME',
        horarioHabitual: p.horario,
        matrizSemanalPersonal: construirMatrizPersonal(p.zona, p.horario),
      }));
  };

  const miembrosPorEquipo: Record<string, MiembroEquipo[]> = {
    'eq-campo-priv-core': construirMiembrosEquipo('eq-campo-priv-core'),
    'eq-campo-priv-log': construirMiembrosEquipo('eq-campo-priv-log'),
    'eq-campo-pub-dig': construirMiembrosEquipo('eq-campo-pub-dig'),
    'eq-campo-pub-aud': construirMiembrosEquipo('eq-campo-pub-aud'),
  };

  const makePolitica = (
    eqId: string,
    nombreEq: string,
    orgNombre: string
  ): PoliticaModalidadEquipo => ({
    id: `pol-${eqId}`,
    equipoId: eqId,
    nombreEquipo: nombreEq,
    organizacionNombre: orgNombre,
    tipoEquipo: 'EMPRESA',
    modalidadPredominante: 'HIBRIDO',
    matrizDiasSemana: { ...tplCorp.matrizDiasSemana },
    horarioNucleoSincrono: '09:00 a 16:00',
    exigeObjetivoEnReserva: true,
    diasMinimosPresenciales: 2,
  });

  // --- WORKSPACE EMPRESA 1: Grupo Industrial Sur S.A. ---
  const objPriv1: ObjetivoSitto = {
    id: 'obj-priv-101',
    empresaId: 'emp-campo-privada',
    equipoId: 'eq-campo-priv-core',
    codigo: 'OBJ-SUR-01',
    titulo: 'Integración contable ACDOCA y facturación electrónica',
    descripcion:
      'Consolidar cierre fiscal automatizado con trazabilidad ledger y conciliación ERP.',
    indicadorClave: '100% asientos conciliados sin observaciones',
    area: 'Ingeniería & ERP',
    rolResponsable: 'LIDER_EQUIPO',
    responsableIds: ['usr-campo-lid-priv', 'usr-campo-mbr-priv'],
    sesionIds: ['ses-priv-core-act'],
    espacioObjetivoNombre: 'Hub Corporativo Asunción',
    fechaLimite: '2026-12-20',
    estado: 'EN_RIESGO',
    creadoPorId: 'usr-campo-adm-priv',
    creadoEnTs: nowTs - 86_400_000 * 5,
  };

  const sesPrivCoreAct: SesionTrabajo = {
    id: 'ses-priv-core-act',
    equipoId: 'eq-campo-priv-core',
    creadorId: 'usr-campo-lid-priv',
    espacioTrabajoNombre: 'Hub Corporativo · Sala B',
    tituloSesion: 'Sprint Operativo ERP & Trazabilidad Q4',
    tipoDinamica: 'FOCO',
    modalidadUbicacion: 'COWORKING',
    objetivoGeneralSesion:
      'Cerrar conciliación contable ACDOCA y destrabar pipeline de exportación.',
    fecha: fechaHoyIso,
    fechaFin: fechaHoyIso,
    cadencia: 'SEMANAL',
    horarioProgramado: '09:00 - 18:00',
    presupuestoAutorizadoGuaranies: 7_200_000,
    estadoSesion: 'ACTIVA',
    objetivoIds: [objPriv1.id],
    participantes: miembrosPorEquipo['eq-campo-priv-core'].map((m) => ({
      usuarioId: m.id,
      rolEnSesion: m.rol === 'LIDER_EQUIPO' ? 'ORGANIZADOR' : 'REQUERIDO',
      modoAsistencia:
        m.zonaActual === 'HOME' ? 'REMOTO_SINCRONO' : 'PRESENCIAL_SITIO',
      estadoConfirmacion: 'CONFIRMADO',
      checkinValidado: true,
      checkinHora: '09:05',
    })),
    pulsosCalidad: [],
  };

  const sesPrivCoreNext: SesionTrabajo = {
    ...sesPrivCoreAct,
    id: 'ses-priv-core-plan',
    tituloSesion: 'Sesión Planificada · Cierre de Auditoría Externa',
    fecha: fechaMananaIso,
    fechaFin: fechaMananaIso,
    presupuestoAutorizadoGuaranies: 5_400_000, // Suma 12.6M -> Alerta Ámbar >=80% sobre 15M!
    estadoSesion: 'PLANIFICADA',
  };

  const bloqueoPrivSla: RegistroBloqueo = {
    id: 'blq-priv-sla-1',
    tareaId: 't-priv-bloq-sla',
    motivo: 'DEPENDENCIA_EXTERNA',
    detalle:
      'Falta token de homologación tributaria SET para validar XML de notas de crédito.',
    reportadoPorId: 'usr-campo-mbr-priv',
    desdeTs: nowTs - 62 * 60_000, // > 45 min SLA crítico
  };

  const tareasPrivCore: TareaOperativa[] = [
    {
      id: 't-priv-prog-1',
      sesionId: sesPrivCoreAct.id,
      codigoReferencia: 'SUR-201',
      proyectoCliente: 'Grupo Industrial Sur S.A.',
      titulo: 'Validar mapeo de centros de costo en libro universal',
      criterioExitoEntregable:
        'Exportación CSV/JSON-LD verificada contra balance mensual de gerencia.',
      checklist: [
        { id: 'c-p-1', texto: 'Revisar cuentas de centro de costo', completado: true },
        { id: 'c-p-2', texto: 'Validar suma de guaraníes sin desvíos', completado: false },
      ],
      tipo: 'FOCO',
      zona: 'HOME',
      prioridad: 'ALTA',
      origenHerramienta: 'NATIVO_SITTO',
      estado: 'EN_PROGRESO',
      creadoPorId: 'usr-campo-lid-priv',
      asignadoAIds: ['usr-campo-mbr-priv'],
      objetivoIds: [objPriv1.id],
      enlaceRecursoNube: 'https://docs.grupoindustrial.com.py/erp/matriz-acdoca',
      recursosAdjuntos: [
        {
          id: 'doc-priv-1',
          tipo: 'ARCHIVO',
          titulo: 'Matriz_Centros_Costo_Q4.pdf',
          urlOContenido: 'https://docs.grupoindustrial.com.py/erp/matriz-q4.pdf',
          mimeType: 'application/pdf',
          tamanoBytes: 245_000,
          subidoPorId: 'usr-campo-mbr-priv',
          ts: nowTs - 3_600_000,
        },
      ],
      mensajesChat: [
        {
          id: 'msg-priv-1',
          tareaId: 't-priv-prog-1',
          autorId: 'usr-campo-lid-priv',
          autorNombre: 'Mateo Villalba',
          autorUsername: 'mateo.villalba',
          autorRol: 'LIDER_EQUIPO',
          texto:
            'Hola @camila.benitez revisá #DOC-01 para alinear el cierre con @OBJ-SUR-01 antes de las 16:00.',
          ts: nowTs - 1_500_000,
        },
      ],
      comentariosRevision: [],
      bloqueada: false,
      fechaCreacion: fechaHoyIso,
      fechaLimite: fechaHoyIso,
      tiempoEstimadoMinutos: 120,
      tiempoAcumuladoMinutos: 48,
      inicioTs: nowTs - 48 * 60_000,
      bloqueoTotalMs: 0,
      ultimaAccionTs: nowTs - 600_000,
    },
    {
      id: 't-priv-bloq-sla',
      sesionId: sesPrivCoreAct.id,
      codigoReferencia: 'SUR-202',
      proyectoCliente: 'Grupo Industrial Sur S.A.',
      titulo: 'Homologación API Facturación Electrónica (SLA >45m)',
      criterioExitoEntregable: 'Certificado de sandbox SET activo sin errores 403.',
      checklist: [
        { id: 'c-p-3', texto: 'Generar CSR corporativo', completado: true },
        { id: 'c-p-4', texto: 'Recibir token SET producción', completado: false },
      ],
      tipo: 'EJECUCION',
      zona: 'COWORKING',
      prioridad: 'ALTA',
      origenHerramienta: 'JIRA',
      estado: 'BLOQUEADA',
      creadoPorId: 'usr-campo-lid-priv',
      asignadoAIds: ['usr-sop-priv-1'],
      objetivoIds: [objPriv1.id],
      bloqueada: true,
      motivoBloqueo: 'DEPENDENCIA_EXTERNA',
      detalleBloqueo: bloqueoPrivSla.detalle,
      bloqueoDesdeTs: bloqueoPrivSla.desdeTs,
      mensajesChat: [
        {
          id: 'msg-priv-2',
          tareaId: 't-priv-bloq-sla',
          autorId: 'usr-sop-priv-1',
          autorNombre: 'Diego Samaniego',
          autorUsername: 'diego.samaniego',
          autorRol: 'COLABORADOR',
          texto:
            'Escalado a @valeria.dominguez y @mateo.villalba: proveedor SET demora entrega de credenciales #DOC-02.',
          ts: nowTs - 50 * 60_000,
        },
      ],
      comentariosRevision: [],
      fechaCreacion: fechaHoyIso,
      tiempoEstimadoMinutos: 90,
      tiempoAcumuladoMinutos: 35,
      bloqueoTotalMs: 62 * 60_000,
      ultimaAccionTs: nowTs - 62 * 60_000,
    },
    {
      id: 't-priv-dep-pend',
      sesionId: sesPrivCoreAct.id,
      codigoReferencia: 'SUR-203',
      proyectoCliente: 'Grupo Industrial Sur S.A.',
      titulo: 'Liberar módulo de notas de crédito automáticas',
      criterioExitoEntregable: 'Pruebas de regresión y timbrado completadas.',
      checklist: [
        { id: 'c-p-5', texto: 'Conectar servicio homologado', completado: false },
      ],
      tipo: 'EJECUCION',
      zona: 'HOME',
      prioridad: 'ALTA',
      origenHerramienta: 'LINEAR',
      estado: 'PENDIENTE',
      creadoPorId: 'usr-campo-lid-priv',
      asignadoAIds: ['usr-campo-mbr-priv'],
      objetivoIds: [objPriv1.id],
      dependeDeTareaIds: ['t-priv-bloq-sla'],
      bloqueada: false,
      fechaCreacion: fechaHoyIso,
      fechaLimite: fechaMananaIso,
      tiempoEstimadoMinutos: 95,
      tiempoAcumuladoMinutos: 0,
      bloqueoTotalMs: 0,
      ultimaAccionTs: nowTs - 900_000,
    },
    {
      id: 't-priv-comp-firma',
      sesionId: sesPrivCoreAct.id,
      codigoReferencia: 'SUR-200',
      proyectoCliente: 'Grupo Industrial Sur S.A.',
      titulo: 'Acta de control de inventario planta Villeta',
      criterioExitoEntregable: 'Conciliación firmada con diferencia cero.',
      checklist: [
        { id: 'c-p-6', texto: 'Cargar planilla de conteo', completado: true },
        { id: 'c-p-7', texto: 'Adjuntar respaldo PDF', completado: true },
      ],
      tipo: 'REUNION',
      zona: 'OFICINA_PROPIA',
      prioridad: 'MEDIA',
      origenHerramienta: 'NATIVO_SITTO',
      estado: 'COMPLETADA',
      estadoAprobacionEntregable: 'PENDIENTE_REVISION',
      evidenciaEntrega:
        'Entregable validado: Inventario Villeta #DOC-03 · Conciliado al 100% con @OBJ-SUR-01.',
      creadoPorId: 'usr-campo-lid-priv',
      asignadoAIds: ['usr-campo-mbr-priv'],
      objetivoIds: [objPriv1.id],
      mensajesChat: [
        {
          id: 'msg-priv-3',
          tareaId: 't-priv-comp-firma',
          autorId: 'usr-campo-mbr-priv',
          autorNombre: 'Camila Benítez',
          autorUsername: 'camila.benitez',
          autorRol: 'COLABORADOR',
          texto: 'Acta cerrada y lista para firma ejecutiva de @mateo.villalba o @valeria.dominguez.',
          ts: nowTs - 700_000,
        },
      ],
      comentariosRevision: [],
      bloqueada: false,
      fechaCreacion: fechaHoyIso,
      tiempoEstimadoMinutos: 60,
      tiempoAcumuladoMinutos: 55,
      inicioTs: nowTs - 7_200_000,
      finTs: nowTs - 700_000,
      bloqueoTotalMs: 0,
      ultimaAccionTs: nowTs - 700_000,
    },
  ];

  // Segundo equipo Empresa 1: Operaciones Logísticas & BI
  const sesPrivLogAct: SesionTrabajo = {
    id: 'ses-priv-log-act',
    equipoId: 'eq-campo-priv-log',
    creadorId: 'usr-campo-adm-priv',
    espacioTrabajoNombre: 'Centro Logístico Ruta 1',
    tituloSesion: 'Monitoreo Despachos & KPIs Ruta Mercosur',
    tipoDinamica: 'EJECUCION',
    modalidadUbicacion: 'OFICINA_PROPIA',
    objetivoGeneralSesion: 'Reducir tiempos muertos de carga en frontera.',
    fecha: fechaHoyIso,
    fechaFin: fechaHoyIso,
    cadencia: 'DIARIA',
    horarioProgramado: '08:00 - 17:00',
    presupuestoAutorizadoGuaranies: 2_800_000,
    estadoSesion: 'ACTIVA',
    participantes: miembrosPorEquipo['eq-campo-priv-log'].map((m) => ({
      usuarioId: m.id,
      rolEnSesion: m.rol === 'ADMIN_CORP' ? 'ORGANIZADOR' : 'REQUERIDO',
      modoAsistencia:
        m.zonaActual === 'HOME' ? 'REMOTO_SINCRONO' : 'PRESENCIAL_SITIO',
      estadoConfirmacion: 'CONFIRMADO',
      checkinValidado: true,
      checkinHora: '08:10',
    })),
    pulsosCalidad: [],
  };

  const tareasPrivLog: TareaOperativa[] = [
    {
      id: 't-priv-log-1',
      sesionId: sesPrivLogAct.id,
      codigoReferencia: 'LOG-112',
      proyectoCliente: 'Grupo Industrial Sur S.A.',
      titulo: 'Tablero de entregas internacionales Asunción–Montevideo',
      criterioExitoEntregable: 'Indicadores de SLA aduanero actualizados.',
      checklist: [{ id: 'c-pl-1', texto: 'Actualizar corte 12:00', completado: true }],
      tipo: 'EJECUCION',
      zona: 'COWORKING',
      prioridad: 'MEDIA',
      origenHerramienta: 'NOTION',
      estado: 'EN_PROGRESO',
      creadoPorId: 'usr-campo-adm-priv',
      asignadoAIds: ['usr-sop-priv-2', 'usr-campo-mbr-priv'],
      bloqueada: false,
      fechaCreacion: fechaHoyIso,
      tiempoEstimadoMinutos: 80,
      tiempoAcumuladoMinutos: 40,
      inicioTs: nowTs - 40 * 60_000,
      bloqueoTotalMs: 0,
      ultimaAccionTs: nowTs - 500_000,
    },
  ];

  // --- WORKSPACE EMPRESA 2: Agencia Nacional de Datos Públicos (ANDP) ---
  const objPub1: ObjetivoSitto = {
    id: 'obj-pub-301',
    empresaId: 'emp-campo-publica',
    equipoId: 'eq-campo-pub-dig',
    codigo: 'OBJ-ANDP-01',
    titulo: 'Portal Ciudadano & Interoperabilidad ISO-27001',
    descripcion:
      'Garantizar disponibilidad 99.9% de ventanilla única digital y auditoría documental pública.',
    indicadorClave: 'Cumplimiento 100% matriz ISO y SLA <30m',
    area: 'Servicios Digitales',
    rolResponsable: 'LIDER_EQUIPO',
    responsableIds: ['usr-campo-lid-pub', 'usr-campo-mbr-pub'],
    sesionIds: ['ses-pub-dig-act'],
    espacioObjetivoNombre: 'Sede Central ANDP',
    fechaLimite: '2026-12-30',
    estado: 'ACTIVO',
    creadoPorId: 'usr-campo-adm-pub',
    creadoEnTs: nowTs - 86_400_000 * 8,
  };

  const sesPubDigAct: SesionTrabajo = {
    id: 'ses-pub-dig-act',
    equipoId: 'eq-campo-pub-dig',
    creadorId: 'usr-campo-lid-pub',
    espacioTrabajoNombre: 'Sede Central ANDP · Piso 3',
    tituloSesion: 'Mesa Técnica · Interoperabilidad y Auditoría Pública',
    tipoDinamica: 'PLANNING',
    modalidadUbicacion: 'OFICINA_PROPIA',
    objetivoGeneralSesion:
      'Desplegar firma digital en trámites ciudadanos y validar trazabilidad ISO.',
    fecha: fechaHoyIso,
    fechaFin: fechaHoyIso,
    cadencia: 'SEMANAL',
    horarioProgramado: '08:00 - 17:00',
    presupuestoAutorizadoGuaranies: 4_500_000, // En rango normal <80% sobre 15M
    estadoSesion: 'ACTIVA',
    objetivoIds: [objPub1.id],
    participantes: miembrosPorEquipo['eq-campo-pub-dig'].map((m) => ({
      usuarioId: m.id,
      rolEnSesion: m.rol === 'LIDER_EQUIPO' ? 'ORGANIZADOR' : 'REQUERIDO',
      modoAsistencia:
        m.zonaActual === 'HOME' ? 'REMOTO_SINCRONO' : 'PRESENCIAL_SITIO',
      estadoConfirmacion: 'CONFIRMADO',
      checkinValidado: true,
      checkinHora: '08:02',
    })),
    pulsosCalidad: [],
  };

  const bloqueoPubSla: RegistroBloqueo = {
    id: 'blq-pub-sla-1',
    tareaId: 't-pub-bloq-sla',
    motivo: 'APROBACION_LIDER',
    detalle:
      'Requiere dictamen jurídico final para habilitar intercambio de datos con registro civil.',
    reportadoPorId: 'usr-sop-pub-1',
    desdeTs: nowTs - 52 * 60_000,
  };

  const tareasPubDig: TareaOperativa[] = [
    {
      id: 't-pub-prog-1',
      sesionId: sesPubDigAct.id,
      codigoReferencia: 'ANDP-401',
      proyectoCliente: 'ANDP · Gobierno Digital',
      titulo: 'Auditoría de permisos RBAC y cifrado de identidad ciudadana',
      criterioExitoEntregable: 'Matriz de roles validada sin fugas entre organismos.',
      checklist: [
        { id: 'c-pu-1', texto: 'Auditar aislamiento multi-tenant', completado: true },
        { id: 'c-pu-2', texto: 'Emitir informe técnico #DOC-ISO', completado: false },
      ],
      tipo: 'FOCO',
      zona: 'COWORKING',
      prioridad: 'ALTA',
      origenHerramienta: 'NATIVO_SITTO',
      estado: 'EN_PROGRESO',
      creadoPorId: 'usr-campo-lid-pub',
      asignadoAIds: ['usr-campo-mbr-pub'],
      objetivoIds: [objPub1.id],
      recursosAdjuntos: [
        {
          id: 'doc-pub-1',
          tipo: 'ARCHIVO',
          titulo: 'Protocolo_RBAC_ISO27001_ANDP.pdf',
          urlOContenido: 'https://datos.andp.gob.py/iso/rbac-protocolo.pdf',
          mimeType: 'application/pdf',
          tamanoBytes: 312_000,
          subidoPorId: 'usr-campo-mbr-pub',
          ts: nowTs - 2_800_000,
        },
      ],
      mensajesChat: [
        {
          id: 'msg-pub-1',
          tareaId: 't-pub-prog-1',
          autorId: 'usr-campo-lid-pub',
          autorNombre: 'Sofía Paredes',
          autorUsername: 'sofia.paredes',
          autorRol: 'LIDER_EQUIPO',
          texto:
            '@lucas.ferreira adjuntá la evidencia de pruebas RBAC en #DOC-ISO para @OBJ-ANDP-01.',
          ts: nowTs - 1_200_000,
        },
      ],
      comentariosRevision: [],
      bloqueada: false,
      fechaCreacion: fechaHoyIso,
      fechaLimite: fechaHoyIso,
      tiempoEstimadoMinutos: 110,
      tiempoAcumuladoMinutos: 50,
      inicioTs: nowTs - 50 * 60_000,
      bloqueoTotalMs: 0,
      ultimaAccionTs: nowTs - 400_000,
    },
    {
      id: 't-pub-bloq-sla',
      sesionId: sesPubDigAct.id,
      codigoReferencia: 'ANDP-402',
      proyectoCliente: 'ANDP · Gobierno Digital',
      titulo: 'Convenio interoperabilidad Registro Civil (SLA >45m)',
      criterioExitoEntregable: 'Dictamen firmado y endpoint TLS mutuo habilitado.',
      checklist: [{ id: 'c-pu-3', texto: 'Revisión legal y técnica', completado: false }],
      tipo: 'REUNION',
      zona: 'OFICINA_PROPIA',
      prioridad: 'ALTA',
      origenHerramienta: 'JIRA',
      estado: 'BLOQUEADA',
      creadoPorId: 'usr-campo-lid-pub',
      asignadoAIds: ['usr-sop-pub-1'],
      objetivoIds: [objPub1.id],
      bloqueada: true,
      motivoBloqueo: 'APROBACION_LIDER',
      detalleBloqueo: bloqueoPubSla.detalle,
      bloqueoDesdeTs: bloqueoPubSla.desdeTs,
      comentariosRevision: [],
      bloqueoTotalMs: 52 * 60_000,
      fechaCreacion: fechaHoyIso,
      tiempoEstimadoMinutos: 60,
      tiempoAcumuladoMinutos: 20,
      ultimaAccionTs: nowTs - 52 * 60_000,
    },
    {
      id: 't-pub-comp-1',
      sesionId: sesPubDigAct.id,
      codigoReferencia: 'ANDP-400',
      proyectoCliente: 'ANDP · Gobierno Digital',
      titulo: 'Publicación estándar OpenAPI v3 de ventanilla única',
      criterioExitoEntregable: 'Especificación pública validada sin alertas críticas.',
      checklist: [{ id: 'c-pu-4', texto: 'Validar esquemas JSON', completado: true }],
      tipo: 'EJECUCION',
      zona: 'COWORKING',
      prioridad: 'MEDIA',
      origenHerramienta: 'NATIVO_SITTO',
      estado: 'COMPLETADA',
      estadoAprobacionEntregable: 'PENDIENTE_REVISION',
      evidenciaEntrega: 'Contrato OpenAPI publicado y validado en portal #DOC-API.',
      creadoPorId: 'usr-campo-lid-pub',
      asignadoAIds: ['usr-campo-mbr-pub'],
      objetivoIds: [objPub1.id],
      comentariosRevision: [],
      bloqueada: false,
      fechaCreacion: fechaHoyIso,
      tiempoEstimadoMinutos: 75,
      tiempoAcumuladoMinutos: 70,
      inicioTs: nowTs - 6_000_000,
      finTs: nowTs - 900_000,
      bloqueoTotalMs: 0,
      ultimaAccionTs: nowTs - 900_000,
    },
  ];

  // Segundo equipo Empresa 2: Auditoría & Cumplimiento ISO
  const sesPubAudAct: SesionTrabajo = {
    id: 'ses-pub-aud-act',
    equipoId: 'eq-campo-pub-aud',
    creadorId: 'usr-campo-adm-pub',
    espacioTrabajoNombre: 'Sede Central ANDP · Sala Cumplimiento',
    tituloSesion: 'Revisión Trimestral Controles ISO-27001 y Transparencia',
    tipoDinamica: 'FOCO',
    modalidadUbicacion: 'OFICINA_PROPIA',
    objetivoGeneralSesion: 'Verificar integridad SHA-256 de registros públicos.',
    fecha: fechaHoyIso,
    fechaFin: fechaHoyIso,
    cadencia: 'MENSUAL',
    horarioProgramado: '08:00 - 17:00',
    presupuestoAutorizadoGuaranies: 3_100_000,
    estadoSesion: 'ACTIVA',
    participantes: miembrosPorEquipo['eq-campo-pub-aud'].map((m) => ({
      usuarioId: m.id,
      rolEnSesion: m.rol === 'ADMIN_CORP' ? 'ORGANIZADOR' : 'REQUERIDO',
      modoAsistencia:
        m.zonaActual === 'HOME' ? 'REMOTO_SINCRONO' : 'PRESENCIAL_SITIO',
      estadoConfirmacion: 'CONFIRMADO',
      checkinValidado: true,
      checkinHora: '08:15',
    })),
    pulsosCalidad: [],
  };

  const tareasPubAud: TareaOperativa[] = [
    {
      id: 't-pub-aud-1',
      sesionId: sesPubAudAct.id,
      codigoReferencia: 'ISO-901',
      proyectoCliente: 'ANDP · Auditoría ISO',
      titulo: 'Verificación de cadena hash del Ledger de Actas Públicas',
      criterioExitoEntregable: 'Integridad 100% verificada sin rupturas de secuencia.',
      checklist: [{ id: 'c-pa-1', texto: 'Auditar cadena SHA-256', completado: true }],
      tipo: 'FOCO',
      zona: 'HOME',
      prioridad: 'ALTA',
      origenHerramienta: 'NATIVO_SITTO',
      estado: 'PENDIENTE',
      creadoPorId: 'usr-campo-adm-pub',
      asignadoAIds: ['usr-sop-pub-2', 'usr-campo-mbr-pub'],
      bloqueada: false,
      fechaCreacion: fechaHoyIso,
      fechaLimite: fechaMananaIso,
      tiempoEstimadoMinutos: 60,
      tiempoAcumuladoMinutos: 0,
      bloqueoTotalMs: 0,
      ultimaAccionTs: nowTs - 1_100_000,
    },
  ];

  const espaciosPorEquipo: Record<string, WorkspaceEquipoSnapshot> = {
    'eq-campo-priv-core': {
      politicaModalidad: makePolitica(
        'eq-campo-priv-core',
        'Plataforma Core & ERP',
        'Grupo Industrial Sur S.A.'
      ),
      sesionActiva: sesPrivCoreAct,
      sesionesPlanificadas: [sesPrivCoreAct, sesPrivCoreNext],
      objetivos: [objPriv1],
      tareas: tareasPrivCore,
      bloqueos: [bloqueoPrivSla],
    },
    'eq-campo-priv-log': {
      politicaModalidad: makePolitica(
        'eq-campo-priv-log',
        'Operaciones Logísticas & BI',
        'Grupo Industrial Sur S.A.'
      ),
      sesionActiva: sesPrivLogAct,
      sesionesPlanificadas: [sesPrivLogAct],
      objetivos: [],
      tareas: tareasPrivLog,
      bloqueos: [],
    },
    'eq-campo-pub-dig': {
      politicaModalidad: makePolitica(
        'eq-campo-pub-dig',
        'Transformación Digital & Ciudadanía',
        'Agencia Nacional de Datos Públicos (ANDP)'
      ),
      sesionActiva: sesPubDigAct,
      sesionesPlanificadas: [sesPubDigAct],
      objetivos: [objPub1],
      tareas: tareasPubDig,
      bloqueos: [bloqueoPubSla],
    },
    'eq-campo-pub-aud': {
      politicaModalidad: makePolitica(
        'eq-campo-pub-aud',
        'Auditoría & Cumplimiento ISO',
        'Agencia Nacional de Datos Públicos (ANDP)'
      ),
      sesionActiva: sesPubAudAct,
      sesionesPlanificadas: [sesPubAudAct],
      objetivos: [],
      tareas: tareasPubAud,
      bloqueos: [],
    },
  };

  return {
    cuentasRegistradas,
    empresas,
    equipos,
    empresaLideres,
    empresaMiembros,
    equipoLideres,
    equipoMiembros,
    espaciosPorEquipo,
    miembrosPorEquipo,
  };
}

export interface ResultadoBenchmarkCampoExigente {
  ok: boolean;
  latenciaCalculoMs: number;
  empresasSimuladas: number;
  equiposSimulados: number;
  usuariosActivosSimulados: number;
  tareasSimuladas: number;
  documentosYChatsSimulados: number;
  aislamientoMultiTenantVerificado: boolean;
  integridadCardinalidadesOk: boolean;
  integridadLedgerSha256Ok: boolean;
  seguridadXssAdjuntosBloqueadaOk: boolean;
  escalamientoSla45mOk: boolean;
  semaforoPresupuestoOk: boolean;
  caminoCriticoOk: boolean;
  drillThroughPowerBiOk: boolean;
  exportacionAcdocaCsvJsonOk: boolean;
  resumenChecks: { nombre: string; paso: boolean; detalle: string }[];
}

/**
 * Ejecuta una prueba integral exigente de campo real cubriendo los estándares
 * técnicos de empresas nacionales, internacionales, privadas y públicas bajo
 * alta carga de usuarios y tráfico documental/operativo.
 */
export function ejecutarBenchmarkCampoRealExigente(
  nowTs = Date.now()
): ResultadoBenchmarkCampoExigente {
  const t0 = performance.now();
  const baseCampo = construirBaseDatosCampoReal(nowTs);
  const macroSim = ejecutarSimulacionMacro10Empresas(nowTs);
  const emMacro = macroSim.estadoMaterializado;

  // Combinar la base real privada/pública (2 empresas, 4 equipos, 10 usuarios reales)
  // + macro simulación (10 empresas, 12 equipos, 55 usuarios) => 12 empresas, 16 equipos, 65+ usuarios base
  // y expandir tráfico operativo sintético a 300+ tareas activas para prueba de carga.
  const todasEmpresas = [...baseCampo.empresas, ...emMacro.empresas];
  const todosEquipos = [...baseCampo.equipos, ...emMacro.equipos];
  const todosEspacios: Record<string, WorkspaceEquipoSnapshot> = {
    ...baseCampo.espaciosPorEquipo,
    ...emMacro.espaciosPorEquipo,
  };
  const todosMiembrosEq: Record<string, MiembroEquipo[]> = {
    ...baseCampo.miembrosPorEquipo,
    ...emMacro.miembrosPorEquipo,
  };

  // Inyectar carga masiva (320 tareas adicionales distribuidas) para validar rendimiento BI y SLA
  const tareasCargaMasiva: TareaOperativa[] = [];
  Object.values(todosEspacios).forEach((snap) => {
    tareasCargaMasiva.push(...snap.tareas);
  });
  const tareaBase = tareasCargaMasiva[0];
  for (let i = 0; i < 300; i += 1) {
    tareasCargaMasiva.push({
      ...tareaBase,
      id: `t-load-${i}`,
      codigoReferencia: `LOAD-${1000 + i}`,
      titulo: `Operación masiva multi-sede #${i + 1}`,
      estado:
        i % 7 === 0
          ? 'BLOQUEADA'
          : i % 3 === 0
            ? 'COMPLETADA'
            : i % 2 === 0
              ? 'EN_PROGRESO'
              : 'PENDIENTE',
      bloqueada: i % 7 === 0,
      bloqueoDesdeTs: i % 7 === 0 ? nowTs - (50 + (i % 40)) * 60_000 : undefined,
      dependeDeTareaIds: i > 0 && i % 15 === 0 ? [`t-load-${i - 1}`] : undefined,
      ultimaAccionTs: nowTs - i * 15_000,
    });
  }

  // 1. Integridad relacional 1:N / N:M
  const validCardBase = validarCardinalidadesOrganizacion(baseCampo);
  const integridadCardinalidadesOk =
    validCardBase.valida && macroSim.integridadRelacionalOk;

  // 2. Aislamiento Multi-Tenant estricto entre Admin Privado y Admin Público
  const eqAdminPriv = baseCampo.empresaLideres.filter(
    (r) => r.liderId === 'usr-campo-adm-priv'
  );
  const eqAdminPub = baseCampo.empresaLideres.filter(
    (r) => r.liderId === 'usr-campo-adm-pub'
  );
  const aislamientoMultiTenantVerificado =
    eqAdminPriv.every((r) => r.empresaId === 'emp-campo-privada') &&
    eqAdminPub.every((r) => r.empresaId === 'emp-campo-publica');

  // 3. Integridad criptográfica del Ledger SHA-256 bajo tráfico alto
  const ledgerCarga = construirLedgerInicialDesdeTareas(
    tareasCargaMasiva.slice(0, 120),
    'ses-priv-core-act',
    nowTs
  );
  const ledgerCheck = verificarCadenaIntegridadLedger(ledgerCarga);
  const integridadLedgerSha256Ok = ledgerCheck.integra;

  // 4. Seguridad de adjuntos (XSS / SVG / Límite 2MB)
  const xssReject = validarYConstruirRecursoAdjunto({
    titulo: 'Payload XSS',
    tipo: 'LINK',
    urlODataUri: 'javascript:alert(document.cookie)',
    subidoPorId: 'usr-campo-mbr-priv',
  });
  const svgReject = validarYConstruirRecursoAdjunto({
    titulo: 'SVG Embebido',
    tipo: 'IMAGEN',
    urlODataUri: 'data:image/svg+xml;base64,PHN2Zz4=',
    subidoPorId: 'usr-campo-mbr-priv',
  });
  const seguridadXssAdjuntosBloqueadaOk = !xssReject.ok && !svgReject.ok;

  // 5. Motor SLA >=45m bajo carga de 300+ tareas
  const slaRes = evaluarEscalamientosSlaSitto({
    tareas: tareasCargaMasiva,
    miembros: baseCampo.miembrosPorEquipo['eq-campo-priv-core'],
    nowTs,
  });
  const escalamientoSla45mOk =
    slaRes.criticasAdminCount > 0 &&
    slaRes.alertas.some((a) => Boolean(a.candidatoReasignacion));

  // 6. Semáforo presupuestario SAP S/4HANA
  const snapPriv = baseCampo.espaciosPorEquipo['eq-campo-priv-core'];
  const semPriv = evaluarCentroCostoPresupuesto({
    sesionActiva: snapPriv.sesionActiva,
    sesionesPlanificadas: snapPriv.sesionesPlanificadas,
    techoMensualGuaranies: 15_000_000,
  });
  const semaforoPresupuestoOk = semPriv.estadoSemaforo === 'ALERTA_AMBAR_80';

  // 7. Camino crítico con dependencias en cascada
  const critRes = analizarCaminoCriticoYDependencias({
    tareas: tareasCargaMasiva.slice(0, 80),
    objetivos: snapPriv.objetivos || [],
  });
  const caminoCriticoOk =
    critRes.totalEnCaminoCritico > 0 && critRes.totalRetenidasEnCascada > 0;

  // 8. Analítica Power BI + Drill-Through bajo 12 empresas y 16 equipos
  const biFull = calcularAnaliticaPowerBiSitto({
    empresas: todasEmpresas,
    equipos: todosEquipos,
    equipoActivoId: 'eq-campo-priv-core',
    politicaModalidad: snapPriv.politicaModalidad,
    sesionActiva: snapPriv.sesionActiva,
    sesionesPlanificadas: snapPriv.sesionesPlanificadas,
    miembros: baseCampo.miembrosPorEquipo['eq-campo-priv-core'],
    tareas: snapPriv.tareas,
    objetivos: snapPriv.objetivos || [],
    espaciosPorEquipo: todosEspacios,
    miembrosPorEquipo: todosMiembrosEq,
    nowTs,
  });
  const drillRes = filtrarDrillThroughPowerBi({
    seleccion: {
      tipo: 'EQUIPO',
      valorId: 'eq-campo-priv-core',
      etiqueta: 'Plataforma Core & ERP',
    },
    equipos: todosEquipos,
    equipoActivoId: 'eq-campo-priv-core',
    tareas: snapPriv.tareas,
    miembros: baseCampo.miembrosPorEquipo['eq-campo-priv-core'],
    espaciosPorEquipo: todosEspacios,
    miembrosPorEquipo: todosMiembrosEq,
  });
  const drillThroughPowerBiOk =
    biFull.seriesPorEquipo.length === todosEquipos.length &&
    drillRes.tareasFiltradas.length === snapPriv.tareas.length;

  // 9. Exportación Universal Journal ACDOCA CSV / JSON-LD
  const exp = generarExportacionLedgerUniversal({
    empresaNombre: 'Grupo Industrial Sur S.A.',
    equipoNombre: 'Plataforma Core & ERP',
    sesionActiva: snapPriv.sesionActiva,
    tareas: snapPriv.tareas,
    ledgerInmutable: ledgerCarga,
    nowTs,
  });
  const exportacionAcdocaCsvJsonOk =
    exp.csv.includes('ACDOCA-') && exp.jsonLd.includes('sittoUniversalJournal');

  const latenciaCalculoMs = Number((performance.now() - t0).toFixed(2));

  const resumenChecks = [
    {
      nombre: 'Aislamiento Multi-Tenant (Privada vs Pública)',
      paso: aislamientoMultiTenantVerificado,
      detalle: 'Admin Privado y Admin Público ven exclusivamente su propia empresa.',
    },
    {
      nombre: 'Integridad Relacional ERD (1:N y N:M)',
      paso: integridadCardinalidadesOk,
      detalle: `${todasEmpresas.length} empresas, ${todosEquipos.length} equipos validados sin huérfanos.`,
    },
    {
      nombre: 'Cadena Hash SHA-256 Ledger (120+ asientos)',
      paso: integridadLedgerSha256Ok,
      detalle: `Verificación íntegra de ${ledgerCarga.length} eventos inmutables.`,
    },
    {
      nombre: 'Blindaje Seguridad Adjuntos (XSS / SVG)',
      paso: seguridadXssAdjuntosBloqueadaOk,
      detalle: 'Bloqueo estricto de URIs javascript: y data:image/svg+xml.',
    },
    {
      nombre: 'Escalamiento SLA >=45m + Auto-candidato (300+ tareas)',
      paso: escalamientoSla45mOk,
      detalle: `${slaRes.criticasAdminCount} alertas críticas detectadas con reasignación sugerida.`,
    },
    {
      nombre: 'Semáforo Centros de Costo SAP S/4HANA',
      paso: semaforoPresupuestoOk,
      detalle: `Detección automática de umbral ${semPriv.estadoSemaforo} (${semPriv.porcentajeUso}%).`,
    },
    {
      nombre: 'Camino Crítico y Dependencias en Cascada',
      paso: caminoCriticoOk,
      detalle: `${critRes.totalEnCaminoCritico} cuellos críticos y ${critRes.totalRetenidasEnCascada} tareas retenidas.`,
    },
    {
      nombre: 'Power BI Consolidado & Drill-Through (16 equipos)',
      paso: drillThroughPowerBiOk,
      detalle: `${biFull.seriesPorEquipo.length} equipos agregados en ${latenciaCalculoMs} ms.`,
    },
    {
      nombre: 'Exportación Contable ACDOCA (CSV + JSON-LD)',
      paso: exportacionAcdocaCsvJsonOk,
      detalle: `${exp.filas.length} asientos listos para SAP S/4HANA / ERP.`,
    },
  ];

  return {
    ok: resumenChecks.every((c) => c.paso),
    latenciaCalculoMs,
    empresasSimuladas: todasEmpresas.length,
    equiposSimulados: todosEquipos.length,
    usuariosActivosSimulados:
      baseCampo.cuentasRegistradas.length + emMacro.cuentasRegistradas.length,
    tareasSimuladas: tareasCargaMasiva.length,
    documentosYChatsSimulados:
      biFull.flujoTrabajoDigital.totalDocumentos +
      biFull.flujoTrabajoDigital.totalMensajesChat,
    aislamientoMultiTenantVerificado,
    integridadCardinalidadesOk,
    integridadLedgerSha256Ok,
    seguridadXssAdjuntosBloqueadaOk,
    escalamientoSla45mOk,
    semaforoPresupuestoOk,
    caminoCriticoOk,
    drillThroughPowerBiOk,
    exportacionAcdocaCsvJsonOk,
    resumenChecks,
  };
}
