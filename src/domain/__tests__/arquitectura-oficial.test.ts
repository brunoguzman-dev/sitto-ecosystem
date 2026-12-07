import { describe, expect, it } from 'vitest';
import { crearEstadoVirgen } from '@/data/sitto-catalog';
import {
  registrarCuentaPersonalSitto,
  resolverCapacidadesUsuarioEnContexto,
  sincronizarEquiposConTareas,
} from '@/lib/ops-logic';
import {
  useSittoOpsStore,
  vistaPermitidaEnContexto,
  vistasPermitidasEnContexto,
} from '@/store/useSittoOpsStore';
import { RegistroBloqueo, SesionTrabajo, TareaOperativa } from '@/types/sitto-ops';
import {
  ContextoDominioSitto,
  MAX_BYTES_ADJUNTO_LOCAL,
  PLANTILLAS_EQUIPO_SITTO,
  PLANTILLAS_SESION_SITTO,
  adaptarTicketExternoATarea,
  aplicarHorarioModalidadAMiembros,
  autenticarCredencialesSitto,
  calcularDesgloseTiemposTarea,
  calcularAnaliticaPowerBiSitto,
  calcularFechaFinSegunCadencia,
  calcularKpisCorporativosAdmin,
  calcularMetricasEjecutivasSitto,
  calcularMttrBloqueosMinutos,
  calcularProgresoObjetivo,
  construirLedgerInicialDesdeTareas,
  crearSesionCalendarioSitto,
  derivarRelacionLiderMiembro,
  desplazarFechaISO,
  ejecutarActualizarCriterio,
  ejecutarAuditoria16Perspectivas,
  ejecutarCompletarTarea,
  ejecutarCrearTarea,
  ejecutarDestrabarTarea,
  ejecutarIniciarTarea,
  ejecutarReportarBloqueo,
  ejecutarSimulacionMacro10Empresas,
  evaluarBienestarYFatigaJornada,
  evaluarEstadoPlazoTarea,
  evaluarQuorumPresencial,
  obtenerContextosPorEmpresaUsuario,
  resolverRolUsuarioEnEquipo,
  obtenerCeldasMesISO,
  obtenerHistorialDocumentosEquipoYChats,
  obtenerSemanaISO,
  obtenerTransicionesSesionDisponibles,
  proyectarDirectorioPublicoEquipo,
  proyectarEstadoATablasRelacionalesErd,
  proyectarPulsoAAuditoriaCalidad,
  proyectarTablasRelacionalesOficiales,
  rankingAsignacionInteligente,
  registrarCuentaYEquipoSitto,
  registrarEventoEnLedger,
  registrarTrazaApiSimulada,
  resumirAuditoriasPorEspacio,
  resumirKanbanSesion,
  sesionCubreFechaISO,
  validarCardinalidadesOrganizacion,
  resumirPresenciaPorModalidad,
  rotarModalidadDiaSemana,
  seleccionarSiguienteTareaPull,
  simularMetricasClusterPorTrafico,
  usuarioPuedeAccederChatTarea,
  validarInicioTareaWip,
  validarMinimoDiasPresenciales,
  validarTransicionSesion,
  validarYConstruirRecursoAdjunto,
  verificarCadenaIntegridadLedger,
  evaluarEscalamientosSlaSitto,
  evaluarCentroCostoPresupuesto,
  generarExportacionLedgerUniversal,
  analizarCaminoCriticoYDependencias,
  planificarRolloverSesion,
  construirIndiceComandosSitto,
  extraerSmartChipsMensaje,
  generarFirmaHashEntregable,
  PLANTILLAS_GUIADAS_SITTO,
  calcularCopresenciaActivaSitto,
  filtrarDrillThroughPowerBi,
  evaluarEnfoqueProtegidoYAutoOscuro,
  PERFILES_CAMPO_REAL_DB,
  construirBaseDatosCampoReal,
  ejecutarBenchmarkCampoRealExigente,
} from '@/domain';

function crearEscenarioPruebaSitto(now = 1_794_500_000_000) {
  const virgen = crearEstadoVirgen(now);
  const clavePrueba = 'ClaveSegura2026!';

  const cDiego = registrarCuentaPersonalSitto(
    {
      nombreUsuario: 'Diego Paredes',
      username: 'diego_p',
      email: 'diego@equipo-prueba.local',
      password: clavePrueba,
      especialidad: 'Backend & APIs',
      rol: 'COLABORADOR',
      zonaPreferida: 'COWORKING',
    },
    [],
    now
  );
  const cLucas = registrarCuentaPersonalSitto(
    {
      nombreUsuario: 'Lucas Vera',
      username: 'lucas_v',
      email: 'lucas@equipo-prueba.local',
      password: clavePrueba,
      especialidad: 'Frontend UI',
      rol: 'COLABORADOR',
      zonaPreferida: 'OFICINA_PROPIA',
    },
    [cDiego.cuenta!],
    now + 100
  );
  const cSofia = registrarCuentaPersonalSitto(
    {
      nombreUsuario: 'Sofía Mendoza',
      username: 'sofia_m',
      email: 'sofia@equipo-prueba.local',
      password: clavePrueba,
      especialidad: 'Producto & QA',
      rol: 'COLABORADOR',
      zonaPreferida: 'OFICINA_PROPIA',
    },
    [cDiego.cuenta!, cLucas.cuenta!],
    now + 200
  );

  const cuentasPrevias = [cDiego.cuenta!, cLucas.cuenta!, cSofia.cuenta!];
  const regLider = registrarCuentaYEquipoSitto(
    {
      nombreUsuario: 'Clara Franco',
      username: 'clara_f',
      email: 'clara@equipo-prueba.local',
      password: clavePrueba,
      organizacionNombre: 'Laboratorio Test',
      nombreEquipo: 'Producto Core',
      plantillaId: 'STARTUP_TECH',
      rolCreador: 'LIDER_EQUIPO',
      identificadoresMiembros: [
        { identificador: '@diego_p', zonaActual: 'COWORKING' },
        { identificador: '@lucas_v', zonaActual: 'OFICINA_PROPIA' },
        { identificador: '@sofia_m', zonaActual: 'OFICINA_PROPIA' },
      ],
    },
    cuentasPrevias,
    now + 300
  );

  const idLider = regLider.cuentaCreador!.idUsuario;
  const idDiego = cDiego.cuenta!.idUsuario;
  const idLucas = cLucas.cuenta!.idUsuario;
  const idSofia = cSofia.cuenta!.idUsuario;

  const politicaModalidad = {
    ...regLider.politica!,
    diasMinimosPresenciales: 2,
    exigeObjetivoEnReserva: true,
    matrizDiasSemana: {
      LUN: 'OFICINA_PROPIA' as const,
      MAR: 'COWORKING' as const,
      MIE: 'COWORKING' as const,
      JUE: 'OFICINA_PROPIA' as const,
      VIE: 'HOME' as const,
    },
  };

  const sesionActiva: SesionTrabajo = {
    ...virgen.sesionActiva,
    id: 'ses-test-arch-1',
    equipoId: politicaModalidad.equipoId,
    creadorId: idLider,
    tituloSesion: 'Sesión Arquitectura Prueba',
    objetivoGeneralSesion: 'Validar flujo integral Sitto',
    tipoDinamica: 'EJECUCION',
    modalidadUbicacion: 'COWORKING',
    espacioTrabajoNombre: 'Espacio Test Cowork',
    estadoSesion: 'ACTIVA',
    presupuestoAutorizadoGuaranies: 450_000,
    participantes: [
      {
        usuarioId: idLider,
        rolEnSesion: 'ORGANIZADOR',
        modoAsistencia: 'PRESENCIAL_SITIO',
        estadoConfirmacion: 'CONFIRMADO',
        checkinValidado: true,
        checkinHora: '09:00',
      },
      {
        usuarioId: idDiego,
        rolEnSesion: 'REQUERIDO',
        modoAsistencia: 'PRESENCIAL_SITIO',
        estadoConfirmacion: 'PENDIENTE',
        checkinValidado: false,
      },
      {
        usuarioId: idLucas,
        rolEnSesion: 'REQUERIDO',
        modoAsistencia: 'PRESENCIAL_SITIO',
        estadoConfirmacion: 'CONFIRMADO',
        checkinValidado: true,
        checkinHora: '09:05',
      },
      {
        usuarioId: idSofia,
        rolEnSesion: 'REQUERIDO',
        modoAsistencia: 'PRESENCIAL_SITIO',
        estadoConfirmacion: 'CONFIRMADO',
        checkinValidado: true,
        checkinHora: '09:10',
      },
    ],
    pulsosCalidad: [
      {
        id: 'pul-arch-1',
        sesionId: 'ses-test-arch-1',
        espacioNombre: 'Espacio Test Cowork',
        usuarioId: idLucas,
        usuarioNombre: 'Lucas Vera',
        calificacionGeneral: 5,
        wifiEstable: true,
        confortAcustico: true,
        observaciones: 'Excelente conectividad',
        ts: now + 500,
      },
    ],
  };

  const fechaCreacion = new Date(now).toISOString().slice(0, 10);
  const tareas: TareaOperativa[] = [
    {
      id: 'tar-arch-1',
      sesionId: 'ses-test-arch-1',
      codigoReferencia: 'OBJ-101',
      origenHerramienta: 'NATIVO_SITTO',
      titulo: 'Construir tablero de ejecución',
      criterioExitoEntregable: 'Kanban completo',
      tipo: 'EJECUCION',
      zona: 'OFICINA_PROPIA',
      prioridad: 'ALTA',
      estado: 'EN_PROGRESO',
      creadoPorId: idLider,
      asignadoAIds: [idLucas],
      fechaCreacion,
      tiempoEstimadoMinutos: 40,
      inicioTs: now - 25 * 60_000,
      tiempoAcumuladoMinutos: 25,
      bloqueada: false,
      bloqueoTotalMs: 0,
      ultimaAccionTs: now - 10 * 60_000,
      checklist: [{ id: 'ck-a1', texto: 'UI Base', completado: true }],
    },
    {
      id: 'tar-arch-2',
      sesionId: 'ses-test-arch-1',
      codigoReferencia: 'OBJ-102',
      origenHerramienta: 'NATIVO_SITTO',
      titulo: 'Validar permiso de entorno',
      criterioExitoEntregable: 'Variables confirmadas',
      tipo: 'FOCO',
      zona: 'OFICINA_PROPIA',
      prioridad: 'ALTA',
      estado: 'BLOQUEADA',
      creadoPorId: idLider,
      asignadoAIds: [idSofia],
      fechaCreacion,
      tiempoEstimadoMinutos: 45,
      inicioTs: now - 40 * 60_000,
      tiempoAcumuladoMinutos: 20,
      bloqueada: true,
      motivoBloqueo: 'FALTA_INFORMACION',
      bloqueoDesdeTs: now - 15 * 60_000,
      bloqueoTotalMs: 0,
      ultimaAccionTs: now - 15 * 60_000,
      checklist: [{ id: 'ck-a2', texto: 'Revisar claves', completado: false }],
    },
    {
      id: 'tar-arch-3',
      sesionId: 'ses-test-arch-1',
      codigoReferencia: 'LIN-100',
      origenHerramienta: 'LINEAR',
      idTicketExternoApi: 'LIN-100',
      titulo: 'Sincronizar webhook Linear',
      criterioExitoEntregable: 'Evento validado',
      tipo: 'FOCO',
      zona: 'COWORKING',
      prioridad: 'MEDIA',
      estado: 'PENDIENTE',
      creadoPorId: idLider,
      asignadoAIds: [],
      fechaCreacion,
      tiempoEstimadoMinutos: 45,
      tiempoAcumuladoMinutos: 0,
      bloqueada: false,
      bloqueoTotalMs: 0,
      ultimaAccionTs: now,
      checklist: [{ id: 'ck-a3', texto: 'Test firma', completado: false }],
    },
  ];

  const bloqueos: RegistroBloqueo[] = [
    {
      id: 'blk-arch-1',
      tareaId: 'tar-arch-2',
      motivo: 'FALTA_INFORMACION',
      detalle: 'Falta autorización',
      reportadoPorId: idSofia,
      desdeTs: now - 15 * 60_000,
    },
  ];

  const miembros = sincronizarEquiposConTareas(
    regLider.miembros!.map((m) => ({
      ...m,
      checkinSesion: m.id !== idDiego,
    })),
    tareas
  );

  return {
    miembros,
    politicaModalidad,
    sesionActiva,
    tareas,
    bloqueos,
    eventos: virgen.eventos,
    cuentas: regLider.cuentasActualizadas!,
    clavePrueba,
    ids: {
      lider: idLider,
      diego: idDiego,
      lucas: idLucas,
      sofia: idSofia,
    },
  };
}

describe('Auditoría de Arquitectura Oficial Sitto (3 Micromódulos / 3 Sprints)', () => {
  describe('Sprint 1 — Micromódulo 1: Equipo, Presencia y Matriz Híbrida', () => {
    it('evalúa quórum presencial, asistencia y presupuesto per cápita', () => {
      const seed = crearEscenarioPruebaSitto(1_794_500_000_000);
      const evalOk = evaluarQuorumPresencial(
        seed.politicaModalidad,
        seed.miembros,
        seed.sesionActiva
      );

      expect(evalOk.diasPresencialesSemana).toBe(4);
      expect(evalOk.cumpleMinimoSemanal).toBe(true);
      expect(evalOk.checkinsValidados).toBeGreaterThan(0);
      expect(evalOk.presupuestoPorPersonaGuaranies).toBeGreaterThan(0);
      expect(evalOk.alertaQuorum).toBeUndefined();

      const politicaSinQuorum = {
        ...seed.politicaModalidad,
        diasMinimosPresenciales: 4,
        matrizDiasSemana: {
          LUN: 'HOME' as const,
          MAR: 'HOME' as const,
          MIE: 'HOME' as const,
          JUE: 'COWORKING' as const,
          VIE: 'HOME' as const,
        },
      };
      const evalBajo = evaluarQuorumPresencial(
        politicaSinQuorum,
        seed.miembros,
        seed.sesionActiva
      );
      expect(evalBajo.diasPresencialesSemana).toBe(1);
      expect(evalBajo.cumpleMinimoSemanal).toBe(false);
      expect(evalBajo.alertaQuorum).toContain('1 de 4');
    });

    it('rota la modalidad semanal L–V y ordena ranking inteligente por disponibilidad y espacio', () => {
      const seed = crearEscenarioPruebaSitto(1_794_500_000_000);
      const siguiente = rotarModalidadDiaSemana(
        seed.politicaModalidad.matrizDiasSemana,
        'LUN'
      );
      expect(siguiente).toBe('COWORKING');

      const tareaCoworking = seed.tareas.find((t) => t.zona === 'COWORKING')!;
      const ranking = rankingAsignacionInteligente(
        tareaCoworking,
        seed.miembros,
        seed.tareas
      );
      expect(ranking.length).toBeGreaterThan(0);
      expect(ranking[0].disponible).toBe(true);
      expect(ranking[0].puntajeAfinidad).toBeGreaterThanOrEqual(140);
    });

    it('normaliza mínimo presencial (1–5) y resume presencia por modalidad', () => {
      expect(validarMinimoDiasPresenciales(0)).toBe(1);
      expect(validarMinimoDiasPresenciales(9)).toBe(5);
      expect(validarMinimoDiasPresenciales(Number.NaN)).toBe(1);
      expect(validarMinimoDiasPresenciales(3.4)).toBe(3);

      const seed = crearEscenarioPruebaSitto(1_794_500_000_000);
      const resumen = resumirPresenciaPorModalidad(seed.miembros);
      expect(resumen.totalMiembros).toBe(seed.miembros.length);
      expect(resumen.presentesTotal).toBe(
        seed.miembros.filter((m) => m.checkinSesion).length
      );
      expect(
        resumen.porModalidad.OFICINA_PROPIA +
          resumen.porModalidad.COWORKING +
          resumen.porModalidad.CAFETERIA +
          resumen.porModalidad.HOME
      ).toBe(resumen.totalMiembros);
    });

    it('sincroniza política de días, modalidad participante y check-in en el store Sitto', () => {
      const seed = crearEscenarioPruebaSitto(1_794_500_000_000);
      useSittoOpsStore.setState({
        miembros: seed.miembros,
        politicaModalidad: seed.politicaModalidad,
        sesionActiva: seed.sesionActiva,
        tareas: seed.tareas,
        bloqueos: seed.bloqueos,
        eventos: seed.eventos,
      });

      const eventosAntes = useSittoOpsStore.getState().eventos.length;
      useSittoOpsStore.getState().actualizarPoliticaEquipo({
        diasMinimosPresenciales: 8,
      });

      const trasPolitica = useSittoOpsStore.getState();
      expect(trasPolitica.politicaModalidad.diasMinimosPresenciales).toBe(5);
      expect(trasPolitica.eventos.length).toBe(eventosAntes + 1);
      expect(trasPolitica.eventos[0].categoria).toBe('MODALIDAD');

      useSittoOpsStore.getState().cambiarZonaOperador(seed.ids.sofia, 'HOME');
      const trasHome = useSittoOpsStore.getState();
      expect(
        trasHome.miembros.find((m) => m.id === seed.ids.sofia)?.zonaActual
      ).toBe('HOME');
      expect(
        trasHome.sesionActiva.participantes.find(
          (p) => p.usuarioId === seed.ids.sofia
        )?.modoAsistencia
      ).toBe('REMOTO_SINCRONO');

      useSittoOpsStore.getState().cambiarZonaOperador(seed.ids.sofia, 'COWORKING');
      expect(
        useSittoOpsStore
          .getState()
          .sesionActiva.participantes.find((p) => p.usuarioId === seed.ids.sofia)
          ?.modoAsistencia
      ).toBe('PRESENCIAL_SITIO');

      useSittoOpsStore.getState().toggleCheckinParticipante(seed.ids.diego);
      const trasCheckin = useSittoOpsStore.getState();
      expect(
        trasCheckin.miembros.find((m) => m.id === seed.ids.diego)?.checkinSesion
      ).toBe(true);
      expect(
        trasCheckin.sesionActiva.participantes.find(
          (p) => p.usuarioId === seed.ids.diego
        )?.checkinValidado
      ).toBe(true);
    });
  });

  describe('Sprint 2 — Micromódulo 2: Sesiones, Kanban 1-Tap y Adaptador ING-02', () => {
    it('exige objetivo general al activar sesión si la política lo requiere y bloquea reabrir cerradas', () => {
      const seed = crearEscenarioPruebaSitto(1_794_500_000_000);
      const sesionSinObjetivo = {
        ...seed.sesionActiva,
        estadoSesion: 'PLANIFICADA' as const,
        objetivoGeneralSesion: '   ',
      };

      const denegada = validarTransicionSesion(sesionSinObjetivo, 'ACTIVA', true);
      expect(denegada.ok).toBe(false);

      const sesionConObjetivo = {
        ...sesionSinObjetivo,
        objetivoGeneralSesion: 'Cerrar MVP de clientes',
      };
      expect(validarTransicionSesion(sesionConObjetivo, 'ACTIVA', true).ok).toBe(true);

      const sesionCerrada = {
        ...seed.sesionActiva,
        estadoSesion: 'CERRADA' as const,
      };
      expect(validarTransicionSesion(sesionCerrada, 'ACTIVA', true).ok).toBe(false);
    });

    it('adapta tickets de Linear/Jira/Notion al modelo TAREA_OBJETIVO y ejecuta Pull respetando WIP=1', () => {
      const seed = crearEscenarioPruebaSitto(1_794_500_000_000);
      const now = 1_794_500_000_000;

      const tareaLinear = adaptarTicketExternoATarea(
        {
          origen: 'LINEAR',
          externalId: 'lin-992',
          titulo: 'Implementar webhook de eventos',
          prioridad: 'ALTA',
          checklistTextos: ['Validar firma HMAC', 'Agregar test unitario'],
        },
        seed.sesionActiva,
        seed.ids.lider,
        now
      );

      expect(tareaLinear.origenHerramienta).toBe('LINEAR');
      expect(tareaLinear.idTicketExternoApi).toBe('LIN-992');
      expect(tareaLinear.estado).toBe('PENDIENTE');
      expect(tareaLinear.checklist).toHaveLength(2);

      // Diego está disponible en COWORKING -> Pull debe elegir la tarea de prioridad ALTA en su zona
      const diego = seed.miembros.find((m) => m.id === seed.ids.diego)!;
      const pullDiego = seleccionarSiguienteTareaPull(
        diego,
        [tareaLinear, ...seed.tareas],
        now + 60_000
      );
      expect(pullDiego?.codigoReferencia).toBe('LIN-992');

      // Lucas tiene tarea EN_PROGRESO -> WIP=1 impide pull
      const lucas = seed.miembros.find((m) => m.id === seed.ids.lucas)!;
      expect(seleccionarSiguienteTareaPull(lucas, seed.tareas, now)).toBeUndefined();
    });

    it('valida WIP=1, transiciones disponibles y resume métricas Kanban e ING-02', () => {
      const seed = crearEscenarioPruebaSitto(1_794_500_000_000);
      expect(obtenerTransicionesSesionDisponibles('PLANIFICADA')).toEqual([
        'ACTIVA',
        'CERRADA',
      ]);
      expect(obtenerTransicionesSesionDisponibles('CERRADA')).toEqual([]);

      const pendiente = seed.tareas.find((t) => t.estado === 'PENDIENTE')!;
      const lucasOcupado = validarInicioTareaWip(
        pendiente,
        seed.ids.lucas,
        seed.tareas,
        seed.sesionActiva,
        seed.miembros
      );
      expect(lucasOcupado.ok).toBe(false);

      const diegoLibre = validarInicioTareaWip(
        pendiente,
        seed.ids.diego,
        seed.tareas,
        seed.sesionActiva,
        seed.miembros
      );
      expect(diegoLibre.ok).toBe(true);

      const resumen = resumirKanbanSesion(seed.tareas, seed.sesionActiva);
      expect(resumen.totalTareas).toBe(seed.tareas.length);
      expect(resumen.ticketsExternosIng02).toBeGreaterThan(0);
    });

    it('aplica máquina de estados de sesión, adaptador ING-02 y WIP=1 en useSittoOpsStore', () => {
      const seed = crearEscenarioPruebaSitto(1_794_500_000_000);
      useSittoOpsStore.setState({
        miembros: seed.miembros,
        politicaModalidad: seed.politicaModalidad,
        sesionActiva: seed.sesionActiva,
        tareas: seed.tareas,
        bloqueos: seed.bloqueos,
        eventos: seed.eventos,
      });

      // 1. Exigencia de objetivo al activar sesión desde PLANIFICADA
      useSittoOpsStore.setState({
        politicaModalidad: { ...seed.politicaModalidad, exigeObjetivoEnReserva: true },
        sesionActiva: {
          ...seed.sesionActiva,
          estadoSesion: 'PLANIFICADA',
          objetivoGeneralSesion: '   ',
        },
      });
      const rechazada = useSittoOpsStore.getState().cambiarEstadoSesion('ACTIVA');
      expect(rechazada.ok).toBe(false);
      expect(useSittoOpsStore.getState().sesionActiva.estadoSesion).toBe('PLANIFICADA');

      useSittoOpsStore.getState().actualizarSesionActiva({
        objetivoGeneralSesion: 'Lanzamiento Sprint 2',
      });
      expect(useSittoOpsStore.getState().cambiarEstadoSesion('ACTIVA').ok).toBe(true);
      expect(useSittoOpsStore.getState().cambiarEstadoSesion('CERRADA').ok).toBe(true);
      expect(useSittoOpsStore.getState().cambiarEstadoSesion('ACTIVA').ok).toBe(false);

      // Reabrir abriendo nueva sesión limpia
      useSittoOpsStore.getState().iniciarNuevaSesion({
        tituloSesion: 'Sesión Sprint 2',
        objetivoGeneralSesion: 'Integrar ING-02 y Kanban',
      });
      expect(useSittoOpsStore.getState().sesionActiva.estadoSesion).toBe('ACTIVA');

      // 2. Adaptador ING-02 + idempotencia por idTicketExternoApi
      const importada = useSittoOpsStore.getState().importarTicketExterno({
        origen: 'LINEAR',
        externalId: 'lin-777',
        titulo: 'Conectar webhook de notificaciones',
        prioridad: 'ALTA',
        asignadoAIds: [seed.ids.diego],
      });
      expect(importada.ok).toBe(true);
      expect(importada.tareaId).toBeDefined();

      const totalTrasImportar = useSittoOpsStore.getState().tareas.length;
      const reimportada = useSittoOpsStore.getState().importarTicketExterno({
        origen: 'LINEAR',
        externalId: 'LIN-777',
        titulo: 'Conectar webhook de notificaciones',
      });
      expect(reimportada.tareaId).toBe(importada.tareaId);
      expect(useSittoOpsStore.getState().tareas.length).toBe(totalTrasImportar);

      // 3. Pull System + WIP=1 en el Store
      const pullLucas = useSittoOpsStore.getState().tomarSiguienteTarea(seed.ids.lucas);
      expect(pullLucas.ok).toBe(false);

      const pullDiego = useSittoOpsStore.getState().tomarSiguienteTarea(seed.ids.diego);
      expect(pullDiego.ok).toBe(true);
      const lin777 = useSittoOpsStore
        .getState()
        .tareas.find((t) => t.idTicketExternoApi === 'LIN-777');
      expect(lin777?.estado).toBe('EN_PROGRESO');
    });
  });

  describe('Sprint 3 — Micromódulo 3: Ledger Inmutable, Cadena Hash y Telemetría', () => {
    it('encadena hashes SHA-256 determinísticos y detecta adulteraciones en el ledger', () => {
      let ctx: ContextoDominioSitto = {
        tareas: [],
        ledger: [],
        processedKeys: new Set(),
      };

      const r1 = ejecutarCrearTarea(ctx, {
        tipo: 'CREAR_TAREA',
        idempotencyKey: 'k-1',
        actorId: 'usr-valentina',
        ts: 1_000_000,
        idSesion: 'ses-1',
        codigoReferencia: 'OBJ-501',
        tituloTareaObjetivo: 'Configurar pipeline CI',
        criterioExitoEntregable: 'CI verde',
        tipoDinamica: 'EJECUCION',
        modalidadUbicacion: 'OFICINA_PROPIA',
        prioridad: 'ALTA',
      });
      ctx = r1.state;
      const tareaId = ctx.tareas[0].id;

      ctx = ejecutarIniciarTarea(ctx, {
        tipo: 'INICIAR_TAREA',
        idempotencyKey: 'k-2',
        actorId: 'usr-lucas',
        ts: 1_060_000,
        tareaId,
        responsableId: 'usr-lucas',
      }).state;

      ctx = ejecutarReportarBloqueo(ctx, {
        tipo: 'REPORTAR_BLOQUEO',
        idempotencyKey: 'k-3',
        actorId: 'usr-lucas',
        ts: 1_120_000,
        tareaId,
        motivo: 'APROBACION_LIDER',
        detalle: 'Falta permiso de deploy',
      }).state;

      ctx = ejecutarDestrabarTarea(ctx, {
        tipo: 'DESTRABAR_TAREA',
        idempotencyKey: 'k-4',
        actorId: 'usr-valentina',
        ts: 1_300_000,
        tareaId,
        respuestaLiderazgo: 'Permiso otorgado',
      }).state;

      ctx = ejecutarActualizarCriterio(ctx, {
        tipo: 'ACTUALIZAR_CRITERIO',
        idempotencyKey: 'k-5',
        actorId: 'usr-lucas',
        ts: 1_360_000,
        tareaId,
        criterioCumplido: true,
      }).state;

      ctx = ejecutarCompletarTarea(ctx, {
        tipo: 'COMPLETAR_TAREA',
        idempotencyKey: 'k-6',
        actorId: 'usr-lucas',
        ts: 1_420_000,
        tareaId,
      }).state;

      const verificacionOk = verificarCadenaIntegridadLedger(ctx.ledger);
      expect(verificacionOk.integra).toBe(true);
      expect(verificacionOk.eventosVerificados).toBe(6);

      // Adulterar un evento histórico debe invalidar la verificación
      const ledgerAlterado = ctx.ledger.map((ev, idx) =>
        idx === 3 ? { ...ev, detalle: 'Detalle manipulado' } : ev
      );
      const verificacionCorrupta = verificarCadenaIntegridadLedger(ledgerAlterado);
      expect(verificacionCorrupta.integra).toBe(false);
      expect(verificacionCorrupta.indiceCorrupto).toBe(3);
    });

    it('separa tiempo productivo de tiempo bloqueado y calcula MTTR y pulsos ejecutivos', () => {
      const seed = crearEscenarioPruebaSitto(1_794_500_000_000);
      const now = 1_794_500_000_000;
      const tareaBloqueada = seed.tareas.find((t) => t.estado === 'BLOQUEADA')!;

      const desglose = calcularDesgloseTiemposTarea(tareaBloqueada, now);
      expect(desglose.tiempoTotalMinutos).toBeGreaterThan(0);
      expect(desglose.tiempoBloqueoMinutos).toBeGreaterThan(0);
      expect(desglose.tiempoProductivoMinutos).toBe(
        desglose.tiempoTotalMinutos - desglose.tiempoBloqueoMinutos
      );

      const mttr = calcularMttrBloqueosMinutos(seed.bloqueos, now);
      expect(mttr).toBeGreaterThan(0);

      const metricas = calcularMetricasEjecutivasSitto(
        seed.tareas,
        seed.bloqueos,
        seed.sesionActiva,
        now
      );
      expect(metricas.totalTareas).toBe(seed.tareas.length);
      expect(metricas.mttrBloqueosMinutos).toBe(mttr);
      expect(metricas.calificacionPromedioEspacio).toBe(5);
    });

    it('construye ledger inicial SHA-256 determinista, respeta idempotencia y proyecta AUDITORIA_CALIDAD_ESPACIO', () => {
      const seed = crearEscenarioPruebaSitto(1_794_500_000_000);
      const ledgerBase = construirLedgerInicialDesdeTareas(
        seed.tareas,
        seed.sesionActiva.id
      );

      expect(ledgerBase.length).toBeGreaterThanOrEqual(seed.tareas.length);
      expect(verificarCadenaIntegridadLedger(ledgerBase)).toEqual({
        integra: true,
        eventosVerificados: ledgerBase.length,
      });

      const paso1 = registrarEventoEnLedger(ledgerBase, {
        idempotencyKey: 'cmd-idem-100',
        ts: 1_794_500_050_000,
        actorId: 'usr-lucas',
        tareaId: seed.tareas[0].id,
        tipoEvento: 'CRITERIO_ACTUALIZADO',
        estadoAnterior: seed.tareas[0].estado,
        estadoNuevo: seed.tareas[0].estado,
        modalidad: seed.tareas[0].zona,
        detalle: 'Checklist actualizado por comando',
      });
      expect(paso1.duplicado).toBe(false);
      expect(paso1.ledger.length).toBe(ledgerBase.length + 1);

      // Reintento con la misma idempotencyKey no duplica ni corrompe la cadena
      const reintento = registrarEventoEnLedger(paso1.ledger, {
        idempotencyKey: 'cmd-idem-100',
        ts: 1_794_500_055_000,
        actorId: 'usr-lucas',
        tareaId: seed.tareas[0].id,
        tipoEvento: 'CRITERIO_ACTUALIZADO',
        estadoAnterior: seed.tareas[0].estado,
        estadoNuevo: seed.tareas[0].estado,
        modalidad: seed.tareas[0].zona,
        detalle: 'Reintento duplicado',
      });
      expect(reintento.duplicado).toBe(true);
      expect(reintento.ledger.length).toBe(paso1.ledger.length);
      expect(verificarCadenaIntegridadLedger(reintento.ledger).integra).toBe(
        true
      );

      const primeraAuditoria = proyectarPulsoAAuditoriaCalidad(
        seed.sesionActiva.pulsosCalidad[0],
        'res-test-1'
      );
      expect(primeraAuditoria.origenAuditoria).toBe('PULSO_USUARIO_SESION');
      expect(primeraAuditoria.idReservaInfraestructura).toBe('res-test-1');

      const resumenEspacios = resumirAuditoriasPorEspacio([
        ...seed.sesionActiva.pulsosCalidad,
        {
          id: 'pulso-extra',
          sesionId: seed.sesionActiva.id,
          espacioNombre: 'Coworking Test Villa Morra',
          usuarioId: 'usr-sofia',
          usuarioNombre: 'Sofía Duarte',
          calificacionGeneral: 4,
          wifiEstable: true,
          confortAcustico: false,
          observaciones: 'Sala con eco moderado',
          ts: 1_794_500_090_000,
        },
      ]);
      const villaMorra = resumenEspacios.find(
        (e) => e.espacioNombre === 'Coworking Test Villa Morra'
      );
      expect(villaMorra).toBeDefined();
      expect(villaMorra?.promedioGeneral1A5).toBe(4);
      expect(villaMorra?.porcentajeWifiEstable).toBe(100);
      expect(villaMorra?.porcentajeConfortAcustico).toBe(0);
      expect(villaMorra?.incidenciasAbiertas).toContain(
        'Sala con eco moderado'
      );
    });

    it('encadena ledgerInmutable en el store a través del ciclo de vida completo de una tarea', () => {
      const store = useSittoOpsStore.getState();
      store.resetearDemo();

      const inicialVerif = useSittoOpsStore
        .getState()
        .verificarIntegridadLedger();
      expect(inicialVerif.integra).toBe(true);
      const countInicial = inicialVerif.eventosVerificados;

      // Miembro libre para respetar regla WIP = 1
      const miembroLibre =
        useSittoOpsStore
          .getState()
          .miembros.find((m) => !m.tareaActivaId && m.rol === 'COLABORADOR')
          ?.id || 'usr-diego';

      const creada = store.importarTicketExterno({
        origen: 'LINEAR',
        externalId: 'LIN-999',
        titulo: 'Integrar verificación de ledger en producción',
        proyectoCliente: 'Core Sitto',
        prioridad: 'ALTA',
        tipoDinamica: 'EJECUCION',
        modalidadUbicacion: 'COWORKING',
        checklistTextos: ['Validar hash SHA-256'],
        asignadoAIds: [miembroLibre],
      });
      expect(creada.ok).toBe(true);
      const tareaId = creada.tareaId!;

      expect(store.iniciarTarea(tareaId, miembroLibre).ok).toBe(true);
      const itemChecklistId = useSittoOpsStore
        .getState()
        .tareas.find((t) => t.id === tareaId)!.checklist[0].id;
      store.toggleChecklistItem(tareaId, itemChecklistId, miembroLibre);
      store.reportarBloqueo(
        tareaId,
        'DEPENDENCIA_EXTERNA',
        'Falta token staging',
        miembroLibre
      );
      store.destrabarTarea(tareaId, 'Token cargado en secrets');
      expect(
        store.completarTarea(tareaId, 'PR #999 mergeado', miembroLibre).ok
      ).toBe(true);

      const finalState = useSittoOpsStore.getState();
      const finalVerif = finalState.verificarIntegridadLedger();
      expect(finalVerif.integra).toBe(true);
      expect(finalVerif.eventosVerificados).toBe(countInicial + 6);
      expect(
        finalState.ledgerInmutable.some(
          (tx) =>
            tx.tareaId === tareaId && tx.tipoEvento === 'TAREA_COMPLETADA'
        )
      ).toBe(true);
    });
  });

  describe('Sprint 1 (Expansión Auth & Onboarding): Credenciales, @Usuario, Plantillas y Horarios', () => {
    it('autentica por email y @usuario con hash+salt, emite HMAC y aplica rate-limit tras 5 intentos fallidos', () => {
      const now = 1_794_500_100_000;
      const clavePersonal = 'MiClaveReal2026!';
      const reg = registrarCuentaPersonalSitto(
        {
          nombreUsuario: 'Camila Rojas',
          username: 'camila_r',
          email: 'camila@estudio.local',
          password: clavePersonal,
          especialidad: 'Product Design',
          rol: 'COLABORADOR',
        },
        [],
        now
      );
      expect(reg.ok).toBe(true);
      const cuentas = [reg.cuenta!];

      const loginEmail = autenticarCredencialesSitto(
        'camila@estudio.local',
        clavePersonal,
        cuentas,
        0,
        0,
        now
      );
      expect(loginEmail.ok).toBe(true);
      expect(loginEmail.sesion?.firmaHmacSha256).toHaveLength(64);
      expect(loginEmail.intentosFallidos).toBe(0);

      const loginUsername = autenticarCredencialesSitto(
        '@camila_r',
        clavePersonal,
        cuentas,
        0,
        0,
        now + 100
      );
      expect(loginUsername.ok).toBe(true);
      expect(loginUsername.sesion?.username).toBe('camila_r');

      const claveErronea = autenticarCredencialesSitto(
        '@camila_r',
        'clave-invalida',
        cuentas,
        4,
        now - 1000,
        now
      );
      expect(claveErronea.ok).toBe(false);
      expect(claveErronea.intentosFallidos).toBe(5);

      const bloqueado = autenticarCredencialesSitto(
        'camila@estudio.local',
        clavePersonal,
        cuentas,
        5,
        now,
        now + 5_000
      );
      expect(bloqueado.ok).toBe(false);
      expect(bloqueado.error).toContain('Demasiados intentos');

      const desbloqueado = autenticarCredencialesSitto(
        'camila@estudio.local',
        clavePersonal,
        cuentas,
        5,
        now,
        now + 31_000
      );
      expect(desbloqueado.ok).toBe(true);
    });

    it('registra usuario + equipo con plantilla predefinida e incorpora cuentas ya registradas por @usuario', () => {
      const now = 1_794_500_200_000;
      expect(PLANTILLAS_EQUIPO_SITTO.length).toBe(6);

      const brunoReg = registrarCuentaPersonalSitto(
        {
          nombreUsuario: 'Bruno Paredes',
          username: 'bruno_p',
          email: 'bruno@estudio-nexo.com',
          password: 'password123',
          especialidad: 'Motion & Branding',
          rol: 'COLABORADOR',
          zonaPreferida: 'CAFETERIA',
          dedicacion: 'PART_TIME',
          horarioHabitual: '13:00 a 18:00',
        },
        [],
        now - 500
      );
      expect(brunoReg.ok).toBe(true);

      const res = registrarCuentaYEquipoSitto(
        {
          nombreUsuario: 'Andrea Mendoza',
          username: 'andrea_m',
          email: 'andrea@estudio-nexo.com',
          password: 'password123',
          organizacionNombre: 'Estudio Nexo S.A.',
          nombreEquipo: 'Producto & UX Nexo',
          plantillaId: 'AGENCIA_CREATIVA',
          identificadoresMiembros: [
            {
              identificador: '@bruno_p',
              zonaActual: 'CAFETERIA',
              horarioHabitual: '13:00 a 18:00',
            },
          ],
        },
        [brunoReg.cuenta!],
        now
      );

      expect(res.ok).toBe(true);
      expect(res.miembros).toHaveLength(2);
      expect(res.politica?.nombreEquipo).toBe('Producto & UX Nexo');
      expect(res.cuentasActualizadas).toHaveLength(2);

      const miembrosActualizados = aplicarHorarioModalidadAMiembros(
        res.miembros!,
        { rol: 'COLABORADOR' },
        'HOME',
        '08:30 a 14:30',
        ['LUN', 'MIE']
      );
      expect(miembrosActualizados[1].matrizSemanalPersonal?.LUN.modalidad).toBe('HOME');
      expect(miembrosActualizados[1].matrizSemanalPersonal?.MIE.horario).toBe('08:30 a 14:30');
    });

    it('persiste registro virgen, incorporación por @usuario, invitación local, horario y bloqueo estricto de rol en el store', () => {
      const store = useSittoOpsStore.getState();
      store.resetearDemo();

      // 1. Tomás se registra por su cuenta primero
      const regTomas = store.registrarCuentaPersonal({
        nombreUsuario: 'Tomás Riveros',
        username: 'tomas_r',
        email: 'tomas@sitto-lab.com',
        password: 'claveTomas2026',
        especialidad: 'QA Automation',
        rol: 'COLABORADOR',
        telefono: '+595981111222',
        dedicacion: 'FREELANCE_EXTERNO',
        zonaPreferida: 'COWORKING',
      });
      expect(regTomas.ok).toBe(true);
      useSittoOpsStore.getState().cerrarSesionAuth();

      // 2. Elena crea su cuenta y equipo de Líder
      const reg = useSittoOpsStore.getState().registrarCuentaYEquipo({
        nombreUsuario: 'Elena Quiroga',
        username: 'elena_q',
        email: 'elena@sitto-lab.com',
        password: 'claveSegura26',
        organizacionNombre: 'Sitto Lab',
        nombreEquipo: 'Squad Core',
        plantillaId: 'STARTUP_TECH',
      });
      expect(reg.ok).toBe(true);
      expect(useSittoOpsStore.getState().sesionAuthActiva?.email).toBe('elena@sitto-lab.com');

      // 3. Líder incorpora a Tomás mediante @username único; rechaza cuenta inexistente
      const noExiste = useSittoOpsStore.getState().agregarMiembroPorIdentificador({
        identificador: '@cuenta_inexistente',
      });
      expect(noExiste.ok).toBe(false);

      const add = useSittoOpsStore.getState().agregarMiembroPorIdentificador({
        identificador: '@tomas_r',
        zonaActual: 'COWORKING',
        horarioHabitual: '14:00 a 19:00',
      });
      expect(add.ok).toBe(true);

      const tomas = useSittoOpsStore
        .getState()
        .miembros.find((m) => m.email === 'tomas@sitto-lab.com')!;
      expect(tomas.telefono).toBe('+595981111222');
      expect(tomas.dedicacion).toBe('FREELANCE_EXTERNO');

      // Genera enlace local offline de invitación
      const inv = useSittoOpsStore.getState().generarInvitacionEquipo('nuevo@sitto-lab.com');
      expect(inv.ok).toBe(true);
      expect(inv.invitacion?.enlaceLocal).toContain('/acceso?invitacion=');

      useSittoOpsStore
        .getState()
        .asignarHorarioYModalidadMiembro(tomas.id, 'OFICINA_PROPIA', '09:00 a 17:00');
      expect(
        useSittoOpsStore.getState().miembros.find((m) => m.id === tomas.id)?.zonaActual
      ).toBe('OFICINA_PROPIA');

      // 4. Si Tomás inicia sesión como Colaborador, RBAC impide cambiar de rol o acceder a vistas de Líder/Admin
      useSittoOpsStore.getState().cerrarSesionAuth();
      const loginTomas = useSittoOpsStore
        .getState()
        .iniciarSesionAuth('@tomas_r', 'claveTomas2026');
      expect(loginTomas.ok).toBe(true);
      useSittoOpsStore.getState().setRolActivo('LIDER_EQUIPO');
      expect(useSittoOpsStore.getState().rolActivo).toBe('COLABORADOR');
      useSittoOpsStore.getState().setVista('TORRE');
      expect(useSittoOpsStore.getState().vista).not.toBe('TORRE');

      useSittoOpsStore.getState().cerrarSesionAuth();
      expect(useSittoOpsStore.getState().sesionAuthActiva).toBeNull();
    });
  });

  describe('Sprint 2 (Expansión Calendario & Tareas Ricas): Cadencias, Plazos y Adjuntos', () => {
    it('calcula fechas de cierre por cadencia y crea sesiones multitemporales en el calendario', () => {
      expect(PLANTILLAS_SESION_SITTO.length).toBeGreaterThanOrEqual(7);
      expect(calcularFechaFinSegunCadencia('2026-11-12', 'DIARIA')).toBe('2026-11-12');
      expect(calcularFechaFinSegunCadencia('2026-11-12', 'SEMANAL')).toBe('2026-11-16');
      expect(calcularFechaFinSegunCadencia('2026-11-01', 'TRIMESTRAL')).toBe('2027-01-29');

      const res = crearSesionCalendarioSitto({
        tituloSesion: 'Revisión OKRs Q4',
        objetivoGeneralSesion: 'Evaluar KPIs de producto y retención',
        cadencia: 'TRIMESTRAL',
        fecha: '2026-11-12',
        tipoDinamica: 'FOCO',
        modalidadUbicacion: 'COWORKING',
      });
      expect(res.ok).toBe(true);
      expect(res.sesion?.cadencia).toBe('TRIMESTRAL');
      expect(res.sesion?.fechaFin).toBe('2027-02-09');
    });

    it('valida recursos adjuntos, bloquea esquemas XSS/SVG y respeta límite de 2 MB', () => {
      const linkOk = validarYConstruirRecursoAdjunto({
        titulo: 'Figma Wireframes',
        tipo: 'LINK',
        urlODataUri: 'figma.com/file/demo',
        subidoPorId: 'usr-valentina',
      });
      expect(linkOk.ok).toBe(true);
      expect(linkOk.recurso?.urlOContenido).toBe('https://figma.com/file/demo');

      const xss = validarYConstruirRecursoAdjunto({
        titulo: 'Script malicioso',
        tipo: 'LINK',
        urlODataUri: 'javascript:alert(1)',
        subidoPorId: 'usr-valentina',
      });
      expect(xss.ok).toBe(false);

      const svgBloqueado = validarYConstruirRecursoAdjunto({
        titulo: 'Vector SVG',
        tipo: 'IMAGEN',
        urlODataUri: 'data:image/svg+xml;base64,PHN2Zz4=',
        subidoPorId: 'usr-valentina',
      });
      expect(svgBloqueado.ok).toBe(false);

      const muyGrande = validarYConstruirRecursoAdjunto({
        titulo: 'Video pesado',
        tipo: 'ARCHIVO',
        urlODataUri: 'https://cdn.sitto.app/video.pdf',
        tamanoBytes: MAX_BYTES_ADJUNTO_LOCAL + 1,
        subidoPorId: 'usr-valentina',
      });
      expect(muyGrande.ok).toBe(false);
    });

    it('evalúa plazos de tarea y ejecuta calendario + pasos + adjuntos en el store', () => {
      expect(evaluarEstadoPlazoTarea({ estado: 'PENDIENTE', fechaLimite: '2026-11-10' }, '2026-11-12')).toBe('VENCIDA');
      expect(evaluarEstadoPlazoTarea({ estado: 'PENDIENTE', fechaLimite: '2026-11-12' }, '2026-11-12')).toBe('VENCE_HOY');
      expect(evaluarEstadoPlazoTarea({ estado: 'COMPLETADA', fechaLimite: '2026-11-10' }, '2026-11-12')).toBe('CUMPLIDA');

      const store = useSittoOpsStore.getState();
      store.resetearDemo();

      const sesRes = store.crearSesionCalendario({
        tituloSesion: 'Planificación Semestral H1',
        objetivoGeneralSesion: 'Definir presupuesto y metas técnicas H1',
        cadencia: 'SEMESTRAL',
        fecha: '2027-01-10',
        tipoDinamica: 'FOCO',
        modalidadUbicacion: 'OFICINA_PROPIA',
      });
      expect(sesRes.ok).toBe(true);
      store.activarSesionPlanificada(sesRes.sesionId!);
      expect(useSittoOpsStore.getState().sesionActiva.id).toBe(sesRes.sesionId);

      const tareaRes = store.crearTarea({
        titulo: 'Entregable con plazo y adjuntos',
        tipo: 'EJECUCION',
        zona: 'COWORKING',
        prioridad: 'ALTA',
        asignadoAIds: ['usr-diego'],
        fechaLimite: '2026-11-15',
        horaLimite: '18:00',
        materialesRequeridos: 'Kit de prototipado y HDMI',
        checklistTextos: ['Paso A', 'Paso B'],
      });
      expect(tareaRes.ok).toBe(true);

      const adjRes = useSittoOpsStore.getState().agregarRecursoAdjuntoTarea(tareaRes.tareaId!, {
        titulo: 'Especificación PDF',
        tipo: 'MATERIAL',
        urlODataUri: 'https://docs.sitto.app/spec.pdf',
      });
      expect(adjRes.ok).toBe(true);

      const tarea = useSittoOpsStore.getState().tareas.find((t) => t.id === tareaRes.tareaId)!;
      expect(tarea.fechaLimite).toBe('2026-11-15');
      expect(tarea.materialesRequeridos).toContain('HDMI');
      expect(tarea.recursosAdjuntos).toHaveLength(1);
      expect(tarea.checklist).toHaveLength(2);

      useSittoOpsStore.getState().eliminarChecklistItem(tarea.id, tarea.checklist[0].id);
      expect(useSittoOpsStore.getState().tareas.find((t) => t.id === tarea.id)?.checklist).toHaveLength(1);
    });
  });

  describe('Sprint 3 (Expansión — Simulador Backend, Tráfico, ERD 16 Tablas y Auditoría 16 Perspectivas)', () => {
    it('simula escalado de infraestructura y seguridad backend según perfil de tráfico', () => {
      const local = simularMetricasClusterPorTrafico('LOCAL_DEMO', 25);
      const stress = simularMetricasClusterPorTrafico('PICO_NACIONAL_STRESS', 60);

      expect(local.estadoCluster).toBe('SALUDABLE');
      expect(local.nodosApiGateway).toBe(1);
      expect(stress.estadoCluster).toBe('ALTA_CARGA');
      expect(stress.requestsPorSegundo).toBeGreaterThan(local.requestsPorSegundo);
      expect(stress.nodosApiGateway).toBeGreaterThan(local.nodosApiGateway);
      expect(
        stress.controlesSeguridadActivos.some(
          (c) => c.id === 'sec-ratelimit' && c.estado === 'MITIGANDO'
        )
      ).toBe(true);

      const traza = registrarTrazaApiSimulada({
        metodo: 'POST',
        endpoint: '/api/v1/tareas',
        actorId: 'usr-sofia',
        statusCode: 201,
        latenciaMs: 14,
        resumenPayload: 'Crear tarea sprint 3',
        nowTs: 1_794_500_000_000,
      });
      expect(traza.capasSeguridad).toContain('JWT-HMAC-Verify');
      expect(traza.firmaHmacTraza.length).toBeGreaterThan(10);
    });

    it('proyecta las 16 tablas oficiales del ERD y audita 16 perspectivas en los 7 ejes', () => {
      useSittoOpsStore.getState().resetearDemo();
      const s = useSittoOpsStore.getState();

      const tablas = proyectarEstadoATablasRelacionalesErd({
        cuentas: s.cuentasRegistradas,
        sesionAuth: s.sesionAuthActiva,
        politica: s.politicaModalidad,
        miembros: s.miembros,
        sesionActiva: s.sesionActiva,
        sesionesPlanificadas: s.sesionesPlanificadas,
        tareas: s.tareas,
        bloqueos: s.bloqueos,
        ledger: s.ledgerInmutable,
      });

      expect(tablas).toHaveLength(16);
      const nombres = tablas.map((t) => t.nombreTabla);
      expect(nombres).toContain('ORGANIZACION_CORPORATIVA');
      expect(nombres).toContain('TAREA_OBJETIVO');
      expect(nombres).toContain('RECURSO_ADJUNTO_TAREA');
      expect(nombres).toContain('TRANSACCION_LEDGER');

      const auditoria = ejecutarAuditoria16Perspectivas({
        cuentas: s.cuentasRegistradas,
        sesionAuth: s.sesionAuthActiva,
        miembros: s.miembros,
        sesionesPlanificadas: s.sesionesPlanificadas,
        tareas: s.tareas,
        verificacionLedger: s.verificarIntegridadLedger(),
        trazasBackend: s.trazasBackend,
      });

      expect(auditoria).toHaveLength(16);
      const ejes = new Set(auditoria.map((a) => a.ejePrincipal));
      expect(ejes.size).toBe(7);
      const promedio =
        auditoria.reduce((acc, item) => acc + item.puntaje, 0) / auditoria.length;
      expect(promedio).toBeGreaterThanOrEqual(90);
    });

    it('actualiza perfil de tráfico y simula ráfaga de requests en el store con trazas API', () => {
      useSittoOpsStore.getState().resetearDemo();
      const inicialTrazas = useSittoOpsStore.getState().trazasBackend.length;

      useSittoOpsStore.getState().setPerfilTraficoSimulado('EMPRESARIAL_ALTO');
      expect(useSittoOpsStore.getState().perfilTraficoSimulado).toBe(
        'EMPRESARIAL_ALTO'
      );

      useSittoOpsStore.getState().simularRafagaTrafico(10);
      const finalState = useSittoOpsStore.getState();
      expect(finalState.trazasBackend.length).toBeGreaterThan(inicialTrazas);
    });
  });

  describe('Modelo relacional EMPRESA—EQUIPO—LÍDER—MIEMBRO, Privacidad y Autogestión de Miembro', () => {
    it('soporta EMPRESA–EQUIPO (1:N), vínculos N:M, deriva LÍDER–MIEMBRO vía EQUIPO y cambia equipo activo', () => {
      useSittoOpsStore.getState().resetearDemo();

      const dev1 = useSittoOpsStore.getState().registrarCuentaPersonal({
        nombreUsuario: 'Camila Rojas',
        username: 'camila_dev',
        email: 'camila.priv@sitto.test',
        password: 'password123',
        rol: 'COLABORADOR',
        especialidad: 'Frontend',
        telefono: '+595981999777',
      });
      expect(dev1.ok).toBe(true);

      const ldr = useSittoOpsStore.getState().registrarCuentaYEquipo({
        nombreUsuario: 'Carlos Méndez',
        username: 'carlos_ldr',
        email: 'carlos.priv@sitto.test',
        password: 'password123',
        organizacionNombre: 'Grupo Norte',
        nombreEquipo: 'Equipo Core',
        plantillaId: 'STARTUP_TECH',
        rolCreador: 'LIDER_EQUIPO',
      });
      expect(ldr.ok).toBe(true);

      const camilaId = useSittoOpsStore
        .getState()
        .cuentasRegistradas.find((c) => c.username === 'camila_dev')!.idUsuario;
      const carlosId = useSittoOpsStore
        .getState()
        .cuentasRegistradas.find((c) => c.username === 'carlos_ldr')!.idUsuario;

      // Vincular @camila_dev al Equipo Core
      const vinc1 = useSittoOpsStore.getState().vincularCuentaAEquipoYEmpresa({
        identificador: '@camila_dev',
        rolVinculo: 'MIEMBRO',
        horarioHabitual: '09:00 a 17:00',
      });
      expect(vinc1.ok).toBe(true);

      const s1 = useSittoOpsStore.getState();
      const empresaNorteId = s1.empresaActivaId!;
      expect(s1.empresas).toHaveLength(1);
      expect(s1.equipos).toHaveLength(1);
      expect(s1.equipos[0].empresaId).toBe(empresaNorteId);

      // 1 : N -> Segundo equipo bajo la misma Empresa + segundo Workspace aislado
      const eq2 = useSittoOpsStore.getState().crearEquipoAdicionalEnEmpresa({
        empresaId: empresaNorteId,
        nombreEquipo: 'Equipo Data',
        plantillaId: 'AGENCIA_CREATIVA',
        miembroIds: [camilaId],
        cambiarAEquipo: true,
      });
      expect(eq2.ok).toBe(true);

      // N : M -> Segunda Empresa con mismo Líder
      const emp2 = useSittoOpsStore.getState().crearEmpresaYPrimerEquipo({
        organizacionNombre: 'Grupo Sur',
        nombreEquipo: 'Squad Sur',
        plantillaId: 'CONSULTORA_B2B',
      });
      expect(emp2.ok).toBe(true);

      const s2 = useSittoOpsStore.getState();
      expect(s2.empresas).toHaveLength(2);
      expect(s2.equipos).toHaveLength(3);

      // Derivación LÍDER — MIEMBRO exclusivamente vía EQUIPO
      const derivadas = derivarRelacionLiderMiembro({
        equipos: s2.equipos,
        equipoLideres: s2.equipoLideres,
        equipoMiembros: s2.equipoMiembros,
      });
      const parCarlosCamila = derivadas.find(
        (d) => d.liderId === carlosId && d.miembroId === camilaId
      );
      expect(parCarlosCamila).toBeDefined();
      expect(parCarlosCamila!.equipoIds.length).toBeGreaterThanOrEqual(2);
      expect(parCarlosCamila!.empresaIds).toContain(empresaNorteId);

      // Validación de todas las cardinalidades oficiales
      const val = validarCardinalidadesOrganizacion({
        empresas: s2.empresas,
        equipos: s2.equipos,
        empresaLideres: s2.empresaLideres,
        empresaMiembros: s2.empresaMiembros,
        equipoLideres: s2.equipoLideres,
        equipoMiembros: s2.equipoMiembros,
      });
      expect(val.resumenCardinalidades.empresaEquipo_1aN).toBe(true);
      expect(val.resumenCardinalidades.empresaLider_NaM).toBe(true);
      expect(val.resumenCardinalidades.equipoLider_NaM).toBe(true);
      expect(val.resumenCardinalidades.liderMiembro_DerivadaViaEquipo).toBe(true);

      const tablasOficiales = proyectarTablasRelacionalesOficiales({
        empresas: s2.empresas,
        equipos: s2.equipos,
        empresaLideres: s2.empresaLideres,
        empresaMiembros: s2.empresaMiembros,
        equipoLideres: s2.equipoLideres,
        equipoMiembros: s2.equipoMiembros,
      });
      expect(tablasOficiales.some((t) => t.esDerivada && t.nombre === 'LIDER_MIEMBRO_DERIVADA')).toBe(true);

      // Cambiar equipo activo actualiza politicaModalidad
      const cam = useSittoOpsStore
        .getState()
        .seleccionarEquipoActivo(eq2.equipoId!);
      expect(cam.ok).toBe(true);
      expect(useSittoOpsStore.getState().politicaModalidad.nombreEquipo).toBe(
        'Equipo Data'
      );
    });

    it('proyecta directorio público sin exponer teléfonos, correos privados ni credenciales y permite al Miembro ajustar su sesión', () => {
      useSittoOpsStore.getState().resetearDemo();

      useSittoOpsStore.getState().registrarCuentaPersonal({
        nombreUsuario: 'Camila Rojas',
        username: 'camila_priv',
        email: 'camila.secreto@empresa.local',
        password: 'password123',
        rol: 'COLABORADOR',
        especialidad: 'Backend',
        telefono: '+595981999777',
      });
      useSittoOpsStore.getState().registrarCuentaPersonal({
        nombreUsuario: 'Diego Vega',
        username: 'diego_priv',
        email: 'diego.secreto@empresa.local',
        password: 'password123',
        rol: 'COLABORADOR',
        especialidad: 'QA',
        telefono: '+595981444555',
      });
      useSittoOpsStore.getState().registrarCuentaYEquipo({
        nombreUsuario: 'Carlos Méndez',
        username: 'carlos_pub',
        email: 'carlos.secreto@empresa.local',
        password: 'password123',
        organizacionNombre: 'Org Segura',
        nombreEquipo: 'Core QA',
        plantillaId: 'STARTUP_TECH',
      });
      useSittoOpsStore.getState().vincularCuentaAEquipoYEmpresa({
        identificador: '@camila_priv',
        rolVinculo: 'MIEMBRO',
      });
      useSittoOpsStore.getState().vincularCuentaAEquipoYEmpresa({
        identificador: '@diego_priv',
        rolVinculo: 'MIEMBRO',
      });

      const s = useSittoOpsStore.getState();
      const camilaId = s.cuentasRegistradas.find(
        (c) => c.username === 'camila_priv'
      )!.idUsuario;
      const diegoId = s.cuentasRegistradas.find(
        (c) => c.username === 'diego_priv'
      )!.idUsuario;

      const dir = proyectarDirectorioPublicoEquipo({
        miembros: s.miembros,
        cuentas: s.cuentasRegistradas,
        estadoRelacional: {
          empresas: s.empresas,
          equipos: s.equipos,
          empresaLideres: s.empresaLideres,
          empresaMiembros: s.empresaMiembros,
          equipoLideres: s.equipoLideres,
          equipoMiembros: s.equipoMiembros,
        },
        tareas: s.tareas,
      });

      const dirJson = JSON.stringify(dir);
      expect(dirJson).toContain('camila_priv');
      expect(dirJson).toContain('carlos_pub');
      expect(dirJson).not.toContain('camila.secreto@empresa.local');
      expect(dirJson).not.toContain('carlos.secreto@empresa.local');
      expect(dirJson).not.toContain('+595981999777');
      expect(dirJson).not.toContain('+595981444555');
      expect(dirJson).not.toContain('passwordHash');

      // Verificar enmascaramiento de emails en tabla ERD_16
      const erd = proyectarEstadoATablasRelacionalesErd({
        cuentas: s.cuentasRegistradas,
        sesionAuth: s.sesionAuthActiva,
        politica: s.politicaModalidad,
        miembros: s.miembros,
        sesionActiva: s.sesionActiva,
        sesionesPlanificadas: s.sesionesPlanificadas,
        tareas: s.tareas,
        bloqueos: s.bloqueos,
        ledger: s.ledgerInmutable,
        empresas: s.empresas,
        equipos: s.equipos,
      });
      const tablaUsuarios = erd.find(
        (t) => t.nombreTabla === 'USUARIO_PROFESIONAL'
      )!;
      const usuariosJson = JSON.stringify(tablaUsuarios.muestraJson);
      expect(usuariosJson).not.toContain('camila.secreto@empresa.local');
      expect(usuariosJson).not.toContain('+595981999777');

      // Loguear como Colaboradora Camila y modificar sus propios ajustes de sesión
      useSittoOpsStore.getState().cerrarSesionAuth();
      const loginCam = useSittoOpsStore
        .getState()
        .iniciarSesionAuth('@camila_priv', 'password123');
      expect(loginCam.ok).toBe(true);

      const ajustePropio = useSittoOpsStore
        .getState()
        .actualizarMisAjustesSesion({
          usuarioId: camilaId,
          estadoConfirmacion: 'CONFIRMADO',
          modoAsistencia: 'REMOTO_SINCRONO',
          horarioHabitual: '10:00 a 18:00',
          espacioActualNombre: 'Home Studio Camila',
          matrizSemanalPersonal: {
            LUN: { modalidad: 'HOME', horario: '10:00 a 18:00' },
            MAR: { modalidad: 'COWORKING', horario: '10:00 a 18:00' },
            MIE: { modalidad: 'HOME', horario: '10:00 a 18:00' },
            JUE: { modalidad: 'OFICINA_PROPIA', horario: '10:00 a 18:00' },
            VIE: { modalidad: 'HOME', horario: '10:00 a 18:00' },
          },
        });
      expect(ajustePropio.ok).toBe(true);

      const camAct = useSittoOpsStore
        .getState()
        .miembros.find((m) => m.id === camilaId)!;
      expect(camAct.horarioHabitual).toBe('10:00 a 18:00');
      expect(camAct.espacioActualNombre).toBe('Home Studio Camila');
      expect(camAct.zonaActual).toBe('HOME');
      expect(camAct.matrizSemanalPersonal?.MAR.modalidad).toBe('COWORKING');

      // Bloqueo RBAC: Colaboradora no puede editar ajustes de otro compañero
      const ajusteAjeno = useSittoOpsStore
        .getState()
        .actualizarMisAjustesSesion({
          usuarioId: diegoId,
          horarioHabitual: '00:00 a 01:00',
        });
      expect(ajusteAjeno.ok).toBe(false);
    });
  });

  describe('Micromódulos Plan Semanal, Sesiones, Chats Privados, Objetivos y Gobernanza 360°', () => {
    it('aísla chats privados por tarea/participación y filtra documentos sin filtrar canales ajenos', () => {
      useSittoOpsStore.getState().resetearDemo();

      const cAna = useSittoOpsStore.getState().registrarCuentaPersonal({
        nombreUsuario: 'Ana Torres',
        username: 'ana_priv',
        email: 'ana.priv@gmail.com',
        especialidad: 'UX Research',
        rol: 'COLABORADOR',
        password: 'Password2026!',
      });
      expect(cAna.ok).toBe(true);

      const cBruno = useSittoOpsStore.getState().registrarCuentaPersonal({
        nombreUsuario: 'Bruno Paz',
        username: 'bruno_priv',
        email: 'bruno.priv@gmail.com',
        especialidad: 'Backend API',
        rol: 'COLABORADOR',
        password: 'Password2026!',
      });
      expect(cBruno.ok).toBe(true);

      const regLid = useSittoOpsStore.getState().registrarCuentaYEquipo({
        nombreUsuario: 'Mateo Líder',
        username: 'mateo_lid',
        email: 'mateo.lid@gmail.com',
        especialidad: 'Tech Lead',
        rolCreador: 'LIDER_EQUIPO',
        password: 'Password2026!',
        organizacionNombre: 'Sitto Studio',
        nombreEquipo: 'Squad Plan Semanal',
        plantillaId: 'STARTUP_TECH',
      });
      expect(regLid.ok).toBe(true);

      expect(
        useSittoOpsStore.getState().vincularCuentaAEquipoYEmpresa({
          identificador: '@ana_priv',
          rolVinculo: 'MIEMBRO',
        }).ok
      ).toBe(true);
      expect(
        useSittoOpsStore.getState().vincularCuentaAEquipoYEmpresa({
          identificador: '@bruno_priv',
          rolVinculo: 'MIEMBRO',
        }).ok
      ).toBe(true);

      const stLid = useSittoOpsStore.getState();
      const anaId = stLid.cuentasRegistradas.find((c) => c.username === 'ana_priv')!.idUsuario;
      const brunoId = stLid.cuentasRegistradas.find((c) => c.username === 'bruno_priv')!.idUsuario;
      const mateoId = stLid.cuentasRegistradas.find((c) => c.username === 'mateo_lid')!.idUsuario;

      const tAnaRes = useSittoOpsStore.getState().crearTarea({
        titulo: 'Entrevista privada usuarios',
        criterioExitoEntregable: 'Informe UX',
        tipo: 'EJECUCION',
        zona: 'HOME',
        prioridad: 'ALTA',
        origenHerramienta: 'NATIVO_SITTO',
        asignadoAIds: [anaId],
        tiempoEstimadoMinutos: 60,
      });
      const tBrunoRes = useSittoOpsStore.getState().crearTarea({
        titulo: 'Optimizar caché Redis',
        criterioExitoEntregable: 'Latencia < 30ms',
        tipo: 'EJECUCION',
        zona: 'OFICINA_PROPIA',
        prioridad: 'MEDIA',
        origenHerramienta: 'NATIVO_SITTO',
        asignadoAIds: [brunoId],
        tiempoEstimadoMinutos: 45,
      });
      expect(tAnaRes.ok && tBrunoRes.ok).toBe(true);

      const tareasCreadas = useSittoOpsStore.getState().tareas;
      const tAna = tareasCreadas.find((t) => t.id === tAnaRes.tareaId)!;
      const tBruno = tareasCreadas.find((t) => t.id === tBrunoRes.tareaId)!;

      // Segregación estricta: solo los miembros incluidos en la tarea (ni líderes/admins externos) ven el chat
      expect(usuarioPuedeAccederChatTarea(tAna, anaId, 'COLABORADOR')).toBe(true);
      expect(usuarioPuedeAccederChatTarea(tAna, brunoId, 'COLABORADOR')).toBe(false);
      expect(usuarioPuedeAccederChatTarea(tBruno, brunoId, 'COLABORADOR')).toBe(true);
      expect(usuarioPuedeAccederChatTarea(tAna, mateoId, 'LIDER_EQUIPO')).toBe(false);
      expect(usuarioPuedeAccederChatTarea(tAna, mateoId, 'ADMIN_CORP')).toBe(false);

      // Bloqueo RBAC de Líder externo: Mateo no puede escribir en tAna si no está incluido
      expect(
        useSittoOpsStore.getState().enviarMensajeChatTarea(tAna.id, {
          texto: 'Intento de lectura/escritura sin estar incluido',
        }).ok
      ).toBe(false);

      // Ana envía mensaje privado con archivo adjunto en SU tarea
      useSittoOpsStore.getState().cerrarSesionAuth();
      expect(useSittoOpsStore.getState().iniciarSesionAuth('@ana_priv', 'Password2026!').ok).toBe(true);

      const msgAna = useSittoOpsStore.getState().enviarMensajeChatTarea(tAna.id, {
        texto: 'Subo hallazgos confidenciales para validación.',
        adjunto: {
          titulo: 'hallazgos-ana.pdf',
          tipo: 'ARCHIVO',
          urlODataUri: 'https://files.sitto.dev/hallazgos-ana.pdf',
        },
      });
      expect(msgAna.ok).toBe(true);

      // Bloqueo RBAC: Ana NO puede escribir en la tarea de Bruno
      const msgIntruso = useSittoOpsStore.getState().enviarMensajeChatTarea(tBruno.id, {
        texto: 'Mensaje no autorizado en canal ajeno',
      });
      expect(msgIntruso.ok).toBe(false);

      // Bloqueo RBAC: el Colaborador nunca puede editar la sesión ni subir documentos de sesión
      expect(useSittoOpsStore.getState().cambiarEstadoSesion('PAUSA').ok).toBe(false);
      expect(
        useSittoOpsStore.getState().agregarDocumentoSesion(
          useSittoOpsStore.getState().sesionActiva.id,
          {
            titulo: 'Doc no autorizado',
            tipo: 'LINK',
            urlODataUri: 'https://files.sitto.dev/no-autorizado.pdf',
          }
        ).ok
      ).toBe(false);
      const tituloPrevioSesion = useSittoOpsStore.getState().sesionActiva.tituloSesion;
      useSittoOpsStore.getState().actualizarSesionActiva({ tituloSesion: 'Editada por miembro' });
      expect(useSittoOpsStore.getState().sesionActiva.tituloSesion).toBe(tituloPrevioSesion);

      // En historial de documentos, ni Bruno ni Mateo (no incluidos en tAna) ven adjuntos del chat privado de Ana
      const stCheck = useSittoOpsStore.getState();
      const docsAna = obtenerHistorialDocumentosEquipoYChats({
        tareas: stCheck.tareas,
        sesiones: [stCheck.sesionActiva, ...stCheck.sesionesPlanificadas],
        usuarioId: anaId,
        rolUsuario: 'COLABORADOR',
        miembros: stCheck.miembros,
      });
      const docsBruno = obtenerHistorialDocumentosEquipoYChats({
        tareas: stCheck.tareas,
        sesiones: [stCheck.sesionActiva, ...stCheck.sesionesPlanificadas],
        usuarioId: brunoId,
        rolUsuario: 'COLABORADOR',
        miembros: stCheck.miembros,
      });
      const docsMateo = obtenerHistorialDocumentosEquipoYChats({
        tareas: stCheck.tareas,
        sesiones: [stCheck.sesionActiva, ...stCheck.sesionesPlanificadas],
        usuarioId: mateoId,
        rolUsuario: 'LIDER_EQUIPO',
        miembros: stCheck.miembros,
      });
      expect(docsMateo.some((d) => d.titulo === 'hallazgos-ana.pdf')).toBe(false);
      expect(docsAna.some((d) => d.titulo === 'hallazgos-ana.pdf')).toBe(true);
      expect(docsBruno.some((d) => d.titulo === 'hallazgos-ana.pdf')).toBe(false);
    });

    it('vincula tareas a objetivos, sesiones y otras tareas en creación/ejecución/cierre y soporta consulta histórica y revisiones', () => {
      useSittoOpsStore.getState().resetearDemo();

      const cDev = useSittoOpsStore.getState().registrarCuentaPersonal({
        nombreUsuario: 'Lucía Dev',
        username: 'lucia_dev',
        email: 'lucia.dev@gmail.com',
        especialidad: 'Frontend',
        rol: 'COLABORADOR',
        password: 'Password2026!',
      });
      expect(cDev.ok).toBe(true);

      const regAdm = useSittoOpsStore.getState().registrarCuentaYEquipo({
        nombreUsuario: 'Carla Admin',
        username: 'carla_adm',
        email: 'carla.adm@gmail.com',
        especialidad: 'Dirección Operativa',
        rolCreador: 'ADMIN_CORP',
        password: 'Password2026!',
        organizacionNombre: 'Grupo Horizon',
        nombreEquipo: 'Equipo Alpha',
        plantillaId: 'CORPORATIVO_ENTERPRISE',
      });
      expect(regAdm.ok).toBe(true);

      expect(
        useSittoOpsStore.getState().vincularCuentaAEquipoYEmpresa({
          identificador: '@lucia_dev',
          rolVinculo: 'MIEMBRO',
        }).ok
      ).toBe(true);

      const luciaId = useSittoOpsStore
        .getState()
        .cuentasRegistradas.find((c) => c.username === 'lucia_dev')!.idUsuario;

      // Crear 2 objetivos corporativos
      const obj1 = useSittoOpsStore.getState().crearObjetivo({
        titulo: 'Acelerar onboarding semanal',
        descripcion: 'Reducir fricción de alta a < 3 min',
        codigo: 'OBJ-01',
        area: 'Producto',
        rolResponsable: 'COLABORADOR',
        responsableIds: [luciaId],
        espacioObjetivoNombre: 'Sede Central',
      });
      const obj2 = useSittoOpsStore.getState().crearObjetivo({
        titulo: 'Consolidar trazabilidad documental',
        descripcion: '100% entregables con acta',
        codigo: 'OBJ-02',
        area: 'Operaciones',
        rolResponsable: 'TODOS',
      });
      expect(obj1.ok && obj2.ok).toBe(true);

      // Crear sesión semanal en calendario y activarla
      const sesRes = useSittoOpsStore.getState().crearSesionCalendario({
        tituloSesion: 'Sesión Semanal Arquitectura',
        objetivoGeneralSesion: 'Cerrar backlog crítico y documentar actas',
        tipoDinamica: 'PLANNING',
        modalidadUbicacion: 'OFICINA_PROPIA',
        espacioTrabajoNombre: 'Sede Central',
        fecha: '2026-11-16',
        cadencia: 'SEMANAL',
        horarioProgramado: '09:00 a 13:00',
        activarInmediatamente: true,
      });
      expect(sesRes.ok).toBe(true);
      const sesionId = useSittoOpsStore.getState().sesionActiva.id;

      // Adjuntar documento oficial a la sesión
      const docSes = useSittoOpsStore.getState().agregarDocumentoSesion(sesionId, {
        titulo: 'Acta-Arquitectura.pdf',
        tipo: 'ARCHIVO',
        urlODataUri: 'https://files.sitto.dev/acta-arq.pdf',
      });
      expect(docSes.ok).toBe(true);

      // Crear tarea 1 vinculada a Objetivo 1 y Sesión en la CREACIÓN
      const t1 = useSittoOpsStore.getState().crearTarea({
        titulo: 'Definir esquema relacional',
        criterioExitoEntregable: 'ERD aprobado',
        tipo: 'EJECUCION',
        zona: 'OFICINA_PROPIA',
        prioridad: 'ALTA',
        origenHerramienta: 'NATIVO_SITTO',
        asignadoAIds: [luciaId],
        tiempoEstimadoMinutos: 50,
        sesionId,
        objetivoIds: [obj1.objetivoId!],
        fechaLimite: '2026-11-16',
      });
      // Crear tarea 2 dependiente y relacionada con tarea 1 (bidireccionalidad)
      const t2 = useSittoOpsStore.getState().crearTarea({
        titulo: 'Publicar documentación API',
        criterioExitoEntregable: 'Swagger publicado',
        tipo: 'FOCO',
        zona: 'OFICINA_PROPIA',
        prioridad: 'MEDIA',
        origenHerramienta: 'NATIVO_SITTO',
        asignadoAIds: [luciaId],
        tiempoEstimadoMinutos: 30,
        sesionId,
        objetivoIds: [obj1.objetivoId!],
        dependeDeTareaIds: [t1.tareaId!],
        relacionadaConTareaIds: [t1.tareaId!],
        fechaLimite: '2026-11-17',
      });
      expect(t1.ok && t2.ok).toBe(true);

      const t1Recien = useSittoOpsStore.getState().tareas.find((t) => t.id === t1.tareaId)!;
      expect(t1Recien.objetivoIds).toContain(obj1.objetivoId!);
      expect(t1Recien.relacionadaConTareaIds).toContain(t2.tareaId!);

      // Transicionar t1: EN_PROGRESO -> vincular OBJ-02 en DESARROLLO -> COMPLETADA
      expect(useSittoOpsStore.getState().iniciarTarea(t1.tareaId!, luciaId).ok).toBe(true);
      expect(
        useSittoOpsStore.getState().actualizarRelacionesTarea(t1.tareaId!, {
          objetivoIds: [obj1.objetivoId!, obj2.objetivoId!],
        }).ok
      ).toBe(true);
      expect(
        useSittoOpsStore.getState().completarTarea(t1.tareaId!, 'https://files.sitto.dev/erd.pdf', luciaId).ok
      ).toBe(true);

      // En etapa COMPLETADA (histórica), actualizar relación y agregar comentario de revisión
      expect(
        useSittoOpsStore.getState().actualizarRelacionesTarea(t1.tareaId!, {
          objetivoIds: [obj1.objetivoId!, obj2.objetivoId!],
          relacionadaConTareaIds: [t2.tareaId!],
        }).ok
      ).toBe(true);
      expect(
        useSittoOpsStore.getState().agregarComentarioRevisionTarea(t1.tareaId!, {
          texto: 'Revisado y validado contra estándares Q4.',
          tipo: 'REVISION',
        }).ok
      ).toBe(true);

      // Cerrar sesión y validar revisión histórica post-cierre + progreso de objetivo
      expect(useSittoOpsStore.getState().cambiarEstadoSesion('CERRADA', 'Cierre conforme').ok).toBe(true);
      expect(
        useSittoOpsStore.getState().agregarComentarioRevisionSesion(sesionId, {
          texto: 'Revisión retrospectiva registrada tras el cierre.',
          tipo: 'REVISION',
        }).ok
      ).toBe(true);

      const stFinal = useSittoOpsStore.getState();
      const t1Hist = stFinal.tareas.find((t) => t.id === t1.tareaId)!;
      expect(t1Hist.estado).toBe('COMPLETADA');
      expect(t1Hist.comentariosRevision?.length).toBeGreaterThanOrEqual(1);
      expect(stFinal.sesionActiva.estadoSesion).toBe('CERRADA');
      expect(stFinal.sesionActiva.documentosAdjuntos?.some((d) => d.titulo === 'Acta-Arquitectura.pdf')).toBe(true);
      expect(stFinal.sesionActiva.comentariosRevision?.some((c) => c.texto.includes('retrospectiva'))).toBe(true);

      const progObj1 = calcularProgresoObjetivo(
        stFinal.objetivos.find((o) => o.id === obj1.objetivoId!)!,
        stFinal.tareas
      );
      expect(progObj1.totalTareas).toBe(2);
      expect(progObj1.completadas).toBe(1);
      expect(progObj1.porcentajeAvance).toBe(50);

      // Calendario semanal, mensual y cobertura recurrente de sesiones
      const semana = obtenerSemanaISO('2026-11-18');
      expect(semana).toHaveLength(7);
      expect(semana[0].fechaISO).toBe('2026-11-16');
      expect(desplazarFechaISO('2026-11-16', 7)).toBe('2026-11-23');
      const celdasMes = obtenerCeldasMesISO('2026-11-16');
      expect(celdasMes.length).toBeGreaterThanOrEqual(35);
      expect(celdasMes.length % 7).toBe(0);
      expect(celdasMes.some((c) => c.fechaISO === '2026-11-16' && c.enMesActual)).toBe(true);
      expect(sesionCubreFechaISO(stFinal.sesionActiva, '2026-11-18')).toBe(true);
      expect(sesionCubreFechaISO(stFinal.sesionActiva, '2026-11-23')).toBe(false);
    });

    it('gestiona perfil integral (Gmail, @usuario, área y espacios) con unicidad, privacidad pública y KPIs Admin 360°', () => {
      useSittoOpsStore.getState().resetearDemo();

      expect(
        useSittoOpsStore.getState().registrarCuentaPersonal({
          nombreUsuario: 'Sofía M1',
          username: 'sofia_m1',
          email: 'sofia.original@empresa.com',
          especialidad: 'QA',
          rol: 'COLABORADOR',
          password: 'Password2026!',
        }).ok
      ).toBe(true);

      expect(
        useSittoOpsStore.getState().registrarCuentaPersonal({
          nombreUsuario: 'Tomas M2',
          username: 'tomas_m2',
          email: 'tomas.m2@gmail.com',
          especialidad: 'Data',
          rol: 'LIDER_EQUIPO',
          password: 'Password2026!',
        }).ok
      ).toBe(true);

      const regAdm = useSittoOpsStore.getState().registrarCuentaYEquipo({
        nombreUsuario: 'Elena Admin',
        username: 'elena_admin',
        email: 'elena.corp@gmail.com',
        especialidad: 'Operaciones',
        rolCreador: 'ADMIN_CORP',
        password: 'Password2026!',
        organizacionNombre: 'Corp Sitto',
        nombreEquipo: 'Core Ops',
        plantillaId: 'CORPORATIVO_ENTERPRISE',
      });
      expect(regAdm.ok).toBe(true);

      expect(
        useSittoOpsStore.getState().vincularCuentaAEquipoYEmpresa({
          identificador: '@sofia_m1',
          rolVinculo: 'MIEMBRO',
        }).ok
      ).toBe(true);
      expect(
        useSittoOpsStore.getState().vincularCuentaAEquipoYEmpresa({
          identificador: '@tomas_m2',
          rolVinculo: 'LIDER',
        }).ok
      ).toBe(true);

      const st = useSittoOpsStore.getState();
      const sofiaId = st.cuentasRegistradas.find((c) => c.username === 'sofia_m1')!.idUsuario;

      // Rechaza duplicado de @usuario contra cuenta existente
      const dupUser = st.gestionarPerfilIntegrante(sofiaId, {
        username: 'tomas_m2',
      });
      expect(dupUser.ok).toBe(false);

      // Rechaza duplicado de email/Gmail contra cuenta existente
      const dupMail = st.gestionarPerfilIntegrante(sofiaId, {
        email: 'tomas.m2@gmail.com',
      });
      expect(dupMail.ok).toBe(false);

      // Actualización completa de Sofía: Gmail, @usuario, nombre, área y espacios asignados
      const okEdit = st.gestionarPerfilIntegrante(sofiaId, {
        nombre: 'Sofía Méndez',
        username: 'sofia.gmail',
        email: 'sofia.mendez.nueva@gmail.com',
        area: 'Calidad & Producto',
        espacioActualNombre: 'Hub Innovación Norte',
        espaciosAsignados: ['Hub Innovación Norte', 'Sede Central'],
        horarioHabitual: '08:30 a 16:30',
        zonaActual: 'COWORKING',
      });
      expect(okEdit.ok).toBe(true);

      const objRes = useSittoOpsStore.getState().crearObjetivo({
        titulo: 'Cobertura QA 100%',
        descripcion: 'Pruebas automáticas en cada entrega',
        codigo: 'OBJ-QA',
        area: 'Calidad & Producto',
        rolResponsable: 'COLABORADOR',
        responsableIds: [sofiaId],
        espacioObjetivoNombre: 'Hub Innovación Norte',
      });
      expect(objRes.ok).toBe(true);

      const tRes = useSittoOpsStore.getState().crearTarea({
        titulo: 'Suite E2E',
        criterioExitoEntregable: 'Verde',
        tipo: 'EJECUCION',
        zona: 'COWORKING',
        prioridad: 'ALTA',
        origenHerramienta: 'NATIVO_SITTO',
        asignadoAIds: [sofiaId],
        tiempoEstimadoMinutos: 40,
        objetivoIds: [objRes.objetivoId!],
      });
      expect(tRes.ok).toBe(true);
      expect(useSittoOpsStore.getState().iniciarTarea(tRes.tareaId!, sofiaId).ok).toBe(true);
      expect(useSittoOpsStore.getState().completarTarea(tRes.tareaId!, 'OK', sofiaId).ok).toBe(true);

      const stActualizado = useSittoOpsStore.getState();
      const sofiaCuenta = stActualizado.cuentasRegistradas.find((c) => c.idUsuario === sofiaId)!;
      expect(sofiaCuenta.email).toBe('sofia.mendez.nueva@gmail.com');
      expect(sofiaCuenta.username).toBe('sofia.gmail');

      // Directorio público proyecta área, espacios, objetivos y cumplimiento sin exponer Gmail/teléfono
      const dirPublico = proyectarDirectorioPublicoEquipo({
        miembros: stActualizado.miembros,
        cuentas: stActualizado.cuentasRegistradas,
        estadoRelacional: {
          empresas: stActualizado.empresas,
          equipos: stActualizado.equipos,
          empresaLideres: stActualizado.empresaLideres,
          empresaMiembros: stActualizado.empresaMiembros,
          equipoLideres: stActualizado.equipoLideres,
          equipoMiembros: stActualizado.equipoMiembros,
        },
        tareas: stActualizado.tareas,
        objetivos: stActualizado.objetivos,
        sesiones: [stActualizado.sesionActiva, ...stActualizado.sesionesPlanificadas],
      });
      const dirJson = JSON.stringify(dirPublico);
      expect(dirJson).toContain('Calidad & Producto');
      expect(dirJson).toContain('Hub Innovación Norte');
      expect(dirJson).toContain('OBJ-QA');
      expect(dirJson).not.toContain('sofia.mendez.nueva@gmail.com');
      expect(dirJson).not.toContain('tomas.m2@gmail.com');

      // Monitor Corporativo Admin 360° refleja empresas, equipos, roles, miembros, espacios y objetivos
      const kpis = calcularKpisCorporativosAdmin({
        empresas: stActualizado.empresas,
        equipos: stActualizado.equipos,
        equipoLideres: stActualizado.equipoLideres,
        equipoMiembros: stActualizado.equipoMiembros,
        miembros: stActualizado.miembros,
        tareas: stActualizado.tareas,
        sesiones: stActualizado.sesionesPlanificadas.length
          ? stActualizado.sesionesPlanificadas
          : [stActualizado.sesionActiva],
        objetivos: stActualizado.objetivos,
        espaciosPorEquipo: stActualizado.espaciosPorEquipo,
        miembrosPorEquipo: stActualizado.miembrosPorEquipo,
      });

      expect(kpis.resumenGlobal.totalEmpresas).toBeGreaterThanOrEqual(1);
      expect(kpis.resumenGlobal.totalEquipos).toBeGreaterThanOrEqual(1);
      expect(kpis.resumenGlobal.totalObjetivos).toBe(1);
      expect(kpis.resumenGlobal.objetivosLogrados).toBe(1);
      expect(kpis.resumenGlobal.cumplimientoGlobalPct).toBe(100);
      const kpiSofia = kpis.porMiembro.find((m) => m.miembroId === sofiaId)!;
      expect(kpiSofia.area).toBe('Calidad & Producto');
      expect(kpiSofia.cumplimientoPct).toBe(100);
      expect(kpiSofia.objetivosAsociados.some((o) => o.codigo === 'OBJ-QA')).toBe(true);
      expect(kpis.porEspacio.some((e) => e.espacioNombre === 'Hub Innovación Norte')).toBe(true);
    });
  });

  describe('Conmutación dinámica de un único perfil entre múltiples Empresas y Equipos (N:M)', () => {
    it('adapta automáticamente el rol efectivo, la vista y la plantilla al cambiar entre empresas y equipos con una sola cuenta', () => {
      useSittoOpsStore.getState().resetearDemo();
      const store = useSittoOpsStore.getState();

      // 1. Cuenta 1 (@br.guzz) funda Empresa 1 + Equipo A como Líder
      const resUno = store.registrarCuentaYEquipo({
        nombreUsuario: 'Bruno Guzmán',
        username: 'br.guzz',
        email: 'bruno@sitto.org',
        especialidad: 'Arquitectura',
        rolCreador: 'LIDER_EQUIPO',
        password: 'ClaveSegura1',
        organizacionNombre: 'Sitto ORG',
        nombreEquipo: 'Desarrollo IT',
        plantillaId: 'STARTUP_TECH',
      });
      expect(resUno.ok).toBe(true);
      const eqDevId = useSittoOpsStore.getState().equipoActivoId;

      // 2. Creamos segunda Empresa + Equipo B donde otro líder invita a @br.guzz como Miembro
      store.cerrarSesionAuth();
      const resOtro = store.registrarCuentaYEquipo({
        nombreUsuario: 'Laura Méndez',
        username: 'laura.m',
        email: 'laura@agencia.com',
        especialidad: 'Marketing',
        rolCreador: 'LIDER_EQUIPO',
        password: 'ClaveSegura2',
        organizacionNombre: 'Agencia Austral',
        nombreEquipo: 'Marketing',
        plantillaId: 'AGENCIA_CREATIVA',
      });
      expect(resOtro.ok).toBe(true);
      const eqMktId = useSittoOpsStore.getState().equipoActivoId;

      // Laura vincula a @br.guzz en Marketing como MIEMBRO (no líder)
      const resVinc = useSittoOpsStore.getState().vincularCuentaAEquipoYEmpresa({
        identificador: '@br.guzz',
        equipoId: eqMktId,
        rolVinculo: 'MIEMBRO',
        zonaActual: 'HOME',
      });
      expect(resVinc.ok).toBe(true);

      // 3. @br.guzz inicia sesión: arranca como Líder en Desarrollo IT
      store.cerrarSesionAuth();
      const loginBruno = useSittoOpsStore
        .getState()
        .iniciarSesionAuth('@br.guzz', 'ClaveSegura1');
      expect(loginBruno.ok).toBe(true);

      let st = useSittoOpsStore.getState();
      const brunoId = st.sesionAuthActiva!.usuarioId;
      const contextos = obtenerContextosPorEmpresaUsuario({
        usuarioId: brunoId,
        estado: {
          empresas: st.empresas,
          equipos: st.equipos,
          empresaLideres: st.empresaLideres,
          empresaMiembros: st.empresaMiembros,
          equipoLideres: st.equipoLideres,
          equipoMiembros: st.equipoMiembros,
        },
        rolBaseCuenta: 'LIDER_EQUIPO',
      });
      expect(contextos).toHaveLength(2);

      // 4. @br.guzz salta a Marketing en Agencia Austral -> su rol efectivo debe adaptarse a COLABORADOR
      const swMkt = useSittoOpsStore.getState().seleccionarEquipoActivo(eqMktId);
      expect(swMkt.ok).toBe(true);

      st = useSittoOpsStore.getState();
      expect(st.equipoActivoId).toBe(eqMktId);
      expect(st.politicaModalidad.organizacionNombre).toBe('Agencia Austral');
      expect(st.sesionAuthActiva?.rol).toBe('COLABORADOR');
      expect(st.rolActivo).toBe('COLABORADOR');
      expect(['PISO', 'MI_SESION', 'CHATS']).toContain(st.vista);
      expect(st.miembros.some((m) => m.id === brunoId)).toBe(true);

      // 5. Protege invariante 1..* de líder al intentar degradar o desvincular al único líder de Marketing
      const lauraId = st.equipoLideres.find((r) => r.equipoId === eqMktId)!.liderId;
      const degLaura = useSittoOpsStore.getState().cambiarRolVinculoEquipo({
        equipoId: eqMktId,
        usuarioId: lauraId,
        nuevoRolVinculo: 'MIEMBRO',
      });
      expect(degLaura.ok).toBe(false);

      // Promovemos a @br.guzz a LIDER en Marketing -> ahora opera en tiempo real como LIDER_EQUIPO
      const promBruno = useSittoOpsStore.getState().cambiarRolVinculoEquipo({
        equipoId: eqMktId,
        usuarioId: brunoId,
        nuevoRolVinculo: 'LIDER',
      });
      expect(promBruno.ok).toBe(true);
      st = useSittoOpsStore.getState();
      expect(st.sesionAuthActiva?.rol).toBe('LIDER_EQUIPO');

      // Desvincular a Laura ahora sí es válido porque queda Bruno como líder (1..*)
      const desvLaura = useSittoOpsStore.getState().desvincularUsuarioDeEquipo({
        equipoId: eqMktId,
        usuarioId: lauraId,
      });
      expect(desvLaura.ok).toBe(true);

      // 6. Volver a Desarrollo IT restaura empresa y rol de Líder limpiamente
      const swDev = useSittoOpsStore.getState().seleccionarEquipoActivo(eqDevId);
      expect(swDev.ok).toBe(true);
      st = useSittoOpsStore.getState();
      expect(st.politicaModalidad.organizacionNombre).toBe('Sitto ORG');
      expect(
        resolverRolUsuarioEnEquipo({
          usuarioId: brunoId,
          equipoId: eqDevId,
          estado: {
            empresas: st.empresas,
            equipos: st.equipos,
            empresaLideres: st.empresaLideres,
            empresaMiembros: st.empresaMiembros,
            equipoLideres: st.equipoLideres,
            equipoMiembros: st.equipoMiembros,
          },
          rolBaseCuenta: 'LIDER_EQUIPO',
        }).rolEfectivo
      ).toBe('LIDER_EQUIPO');
    });
  });

  describe('Sprint 2 — Fiori Spaces aditivos, separación Business Partner y Colaborador read-only', () => {
    it('resuelve capacidades aditivas para fundador/admin/líder y restringe al colaborador', () => {
      useSittoOpsStore.getState().resetearDemo();
      const fundador = useSittoOpsStore.getState().registrarCuentaYEquipo({
        nombreUsuario: 'Clara Fundadora',
        username: 'clara_fund',
        email: 'clara@sitto.test',
        password: 'Password2026!',
        organizacionNombre: 'Sitto Labs',
        nombreEquipo: 'Producto',
        plantillaId: 'STARTUP_TECH',
        rolCreador: 'LIDER_EQUIPO',
      });
      expect(fundador.ok).toBe(true);

      const colaborador = useSittoOpsStore.getState().registrarCuentaPersonal({
        nombreUsuario: 'Diego Dev',
        username: 'diego_dev',
        email: 'diego@sitto.test',
        password: 'Password2026!',
        rol: 'COLABORADOR',
        especialidad: 'Backend',
      });
      expect(colaborador.ok).toBe(true);

      useSittoOpsStore.getState().cerrarSesionAuth();
      expect(
        useSittoOpsStore.getState().iniciarSesionAuth('@clara_fund', 'Password2026!').ok
      ).toBe(true);

      useSittoOpsStore.getState().vincularCuentaAEquipoYEmpresa({
        identificador: '@diego_dev',
        rolVinculo: 'MIEMBRO',
      });

      const stClara = useSittoOpsStore.getState();
      const capsClara = resolverCapacidadesUsuarioEnContexto({
        usuarioId: stClara.sesionAuthActiva?.usuarioId,
        equipoId: stClara.equipoActivoId,
        empresaId: stClara.empresaActivaId,
        rolActivo: stClara.rolActivo,
        rolBaseCuenta: 'LIDER_EQUIPO',
        estado: {
          empresas: stClara.empresas,
          equipos: stClara.equipos,
          empresaLideres: stClara.empresaLideres,
          empresaMiembros: stClara.empresaMiembros,
          equipoLideres: stClara.equipoLideres,
          equipoMiembros: stClara.equipoMiembros,
        },
      });
      expect(capsClara.puedeOperarEquipo).toBe(true);
      expect(capsClara.puedeGestionarEmpresa).toBe(true);

      const vistasClara = vistasPermitidasEnContexto(stClara);
      expect(vistasClara).toEqual([
        'TORRE',
        'MODALIDAD',
        'EQUIPO',
        'CHATS',
        'ADMIN_GOBERNANZA',
        'DATOS',
      ]);
      expect(vistaPermitidaEnContexto(stClara, 'ADMIN_GOBERNANZA')).toBe(
        'ADMIN_GOBERNANZA'
      );

      // Diego como COLABORADOR mantiene acceso estricto solo a su piso y sesión de lectura
      useSittoOpsStore.getState().cerrarSesionAuth();
      expect(
        useSittoOpsStore.getState().iniciarSesionAuth('@diego_dev', 'Password2026!').ok
      ).toBe(true);
      const stDiego = useSittoOpsStore.getState();
      const capsDiego = resolverCapacidadesUsuarioEnContexto({
        usuarioId: stDiego.sesionAuthActiva?.usuarioId,
        equipoId: stDiego.equipoActivoId,
        empresaId: stDiego.empresaActivaId,
        rolActivo: stDiego.rolActivo,
        rolBaseCuenta: 'COLABORADOR',
        estado: {
          empresas: stDiego.empresas,
          equipos: stDiego.equipos,
          empresaLideres: stDiego.empresaLideres,
          empresaMiembros: stDiego.empresaMiembros,
          equipoLideres: stDiego.equipoLideres,
          equipoMiembros: stDiego.equipoMiembros,
        },
      });
      expect(capsDiego.rolEfectivo).toBe('COLABORADOR');
      expect(capsDiego.puedeGestionarEmpresa).toBe(false);
      expect(capsDiego.puedeEditarSesion).toBe(false);
      expect(vistasPermitidasEnContexto(stDiego)).toEqual([
        'PISO',
        'MI_SESION',
        'CHATS',
      ]);
      expect(vistaPermitidaEnContexto(stDiego, 'ADMIN_GOBERNANZA')).toBe('PISO');
    });
  });

  describe('Sprint 3 — Universal Journal por empresa, ALP, Situation Handling y control WBS', () => {
    it('aisla KPIs por empresaActivaId, filtra por equipo sin filtrar tareas a equipos vacíos y detecta alertas', () => {
      useSittoOpsStore.getState().resetearDemo();

      // Empresa B externa (para verificar aislamiento total del Journal)
      const adminB = useSittoOpsStore.getState().registrarCuentaYEquipo({
        nombreUsuario: 'Elena Externa',
        username: 'elena_b',
        email: 'elena@empb.test',
        password: 'Password2026!',
        organizacionNombre: 'Holding B Externo',
        nombreEquipo: 'Finanzas B',
        plantillaId: 'CORPORATIVO_ENTERPRISE',
        rolCreador: 'ADMIN_CORP',
      });
      expect(adminB.ok).toBe(true);
      useSittoOpsStore.getState().actualizarSesionActiva({
        tituloSesion: 'Sesión Holding B',
        presupuestoAutorizadoGuaranies: 9_000_000,
      });

      // Empresa A principal con Admin + 2 equipos (Alpha con operación y Beta vacío)
      useSittoOpsStore.getState().cerrarSesionAuth();
      const adminA = useSittoOpsStore.getState().registrarCuentaYEquipo({
        nombreUsuario: 'Mateo Admin A',
        username: 'mateo_a',
        email: 'mateo@empa.test',
        password: 'Password2026!',
        organizacionNombre: 'Empresa A S.A.',
        nombreEquipo: 'Alpha Core',
        plantillaId: 'STARTUP_TECH',
        rolCreador: 'ADMIN_CORP',
      });
      expect(adminA.ok).toBe(true);

      const dev1 = useSittoOpsStore.getState().registrarCuentaPersonal({
        nombreUsuario: 'Sofía Dev',
        username: 'sofia_a',
        email: 'sofia@empa.test',
        password: 'Password2026!',
        rol: 'COLABORADOR',
        especialidad: 'Backend',
      });
      expect(dev1.ok).toBe(true);

      useSittoOpsStore.getState().cerrarSesionAuth();
      expect(
        useSittoOpsStore.getState().iniciarSesionAuth('@mateo_a', 'Password2026!').ok
      ).toBe(true);

      useSittoOpsStore.getState().vincularCuentaAEquipoYEmpresa({
        identificador: '@sofia_a',
        rolVinculo: 'MIEMBRO',
      });

      const stSetup = useSittoOpsStore.getState();
      const empAId = stSetup.empresaActivaId;
      const eqAlphaId = stSetup.equipoActivoId;
      const presupuestoInicialAlpha = stSetup.sesionesPlanificadas.reduce(
        (acc, s) => acc + (s.presupuestoAutorizadoGuaranies || 0),
        0
      );
      const sofiaId = stSetup.cuentasRegistradas.find((c) => c.username === 'sofia_a')!.idUsuario;

      // Configuramos sesión con presupuesto en Alpha Core
      useSittoOpsStore.getState().crearSesionCalendario({
        tituloSesion: 'Sprint Alpha',
        objetivoGeneralSesion: 'Entregas semanales',
        tipoDinamica: 'FOCO',
        modalidadUbicacion: 'COWORKING',
        espacioTrabajoNombre: 'Hub Central',
        fecha: '2026-11-16',
        cadencia: 'SEMANAL',
        horarioProgramado: '09:00 a 17:00',
        presupuestoAutorizadoGuaranies: 600_000,
        activarInmediatamente: true,
      });

      // Objetivo sin tareas (para probar OBJETIVO_HUERFANO) + tarea bloqueada (BLOQUEO_ACTIVO)
      const objVacio = useSittoOpsStore.getState().crearObjetivo({
        titulo: 'Certificar ISO 27001',
        descripcion: 'Sin tareas aún',
        codigo: 'OBJ-ISO',
        area: 'Seguridad',
      });
      expect(objVacio.ok).toBe(true);

      const t1 = useSittoOpsStore.getState().crearTarea({
        titulo: 'Migrar base PostgreSQL',
        criterioExitoEntregable: 'Migración verificada',
        tipo: 'EJECUCION',
        zona: 'COWORKING',
        prioridad: 'ALTA',
        origenHerramienta: 'NATIVO_SITTO',
        asignadoAIds: [sofiaId],
        tiempoEstimadoMinutos: 90,
      });
      expect(t1.ok).toBe(true);
      useSittoOpsStore
        .getState()
        .reportarBloqueo(t1.tareaId!, 'DEPENDENCIA_EXTERNA', 'Falta acceso VPN');

      // Segundo equipo Beta en Empresa A SIN miembros colaboradores adicionales ni sesión configurada
      const eqBetaRes = useSittoOpsStore.getState().crearEquipoAdicionalEnEmpresa({
        empresaId: empAId,
        nombreEquipo: 'Beta Comercial',
        plantillaId: 'STARTUP_TECH',
        cambiarAEquipo: false,
      });
      expect(eqBetaRes.ok).toBe(true);

      const st = useSittoOpsStore.getState();
      const kpisEmpA = calcularKpisCorporativosAdmin({
        empresas: st.empresas,
        equipos: st.equipos,
        equipoLideres: st.equipoLideres,
        equipoMiembros: st.equipoMiembros,
        miembros: st.miembros,
        tareas: st.tareas,
        sesiones: st.sesionesPlanificadas.length
          ? st.sesionesPlanificadas
          : [st.sesionActiva],
        objetivos: st.objetivos,
        empresaActivaId: empAId,
        equipoActivoId: eqAlphaId,
        espaciosPorEquipo: st.espaciosPorEquipo,
        miembrosPorEquipo: st.miembrosPorEquipo,
      });

      // Aislamiento estricto por empresa: nunca mezcla los 9M de Holding B ni Finance B
      expect(kpisEmpA.resumenGlobal.empresaActivaId).toBe(empAId);
      expect(kpisEmpA.porEquipo.map((e) => e.nombre)).toEqual([
        'Alpha Core',
        'Beta Comercial',
      ]);
      expect(kpisEmpA.resumenGlobal.presupuestoTotalGuaranies).toBe(
        presupuestoInicialAlpha + 600_000
      );
      expect(kpisEmpA.resumenGlobal.presupuestoTotalGuaranies).toBeLessThan(9_000_000);
      expect(kpisEmpA.resumenGlobal.tareasBloqueadas).toBe(1);

      // Equipo Beta vacío NO hereda las tareas de Alpha Core
      const betaKpi = kpisEmpA.porEquipo.find((e) => e.equipoId === eqBetaRes.equipoId)!;
      expect(betaKpi.tareasCount).toBe(0);
      expect(betaKpi.colaboradoresCount).toBe(0);

      // Situation Handling proactivo detecta bloqueo, objetivo sin tareas y equipo sin colaboradores
      const tiposSit = kpisEmpA.situacionesAtencion.map((s) => s.tipo);
      expect(tiposSit).toContain('BLOQUEO_ACTIVO');
      expect(tiposSit).toContain('OBJETIVO_HUERFANO');
      expect(tiposSit).toContain('EQUIPO_SIN_MIEMBROS');

      // ALP filtro por Beta Comercial deja métricas en 0 tareas
      const kpisSoloBeta = calcularKpisCorporativosAdmin({
        empresas: st.empresas,
        equipos: st.equipos,
        equipoLideres: st.equipoLideres,
        equipoMiembros: st.equipoMiembros,
        miembros: st.miembros,
        tareas: st.tareas,
        sesiones: st.sesionesPlanificadas.length
          ? st.sesionesPlanificadas
          : [st.sesionActiva],
        objetivos: st.objetivos,
        empresaActivaId: empAId,
        equipoActivoId: eqAlphaId,
        filtroEquipoId: eqBetaRes.equipoId,
        espaciosPorEquipo: st.espaciosPorEquipo,
        miembrosPorEquipo: st.miembrosPorEquipo,
      });
      expect(kpisSoloBeta.resumenGlobal.totalTareas).toBe(0);
      expect(kpisSoloBeta.resumenGlobal.presupuestoTotalGuaranies).toBe(0);
    });
  });

  describe('Sprint 5 — Simulación 10 Empresas (>50 usuarios, >7 equipos), Power BI y Bienestar >5h', () => {
    it('ejecuta simulación macro de 10 empresas, >=12 equipos (>7), >=55 usuarios (>50) e integridad relacional 100%', () => {
      const sim = ejecutarSimulacionMacro10Empresas(1_794_500_000_000);

      expect(sim.totalEmpresas).toBe(10);
      expect(sim.totalEquipos).toBeGreaterThanOrEqual(12);
      expect(sim.totalEquipos).toBeGreaterThan(7);
      expect(sim.totalUsuarios).toBeGreaterThanOrEqual(55);
      expect(sim.totalUsuarios).toBeGreaterThan(50);
      expect(sim.totalTareas).toBeGreaterThanOrEqual(24);
      expect(sim.totalSesiones).toBeGreaterThanOrEqual(12);
      expect(sim.totalObjetivos).toBeGreaterThanOrEqual(12);
      expect(sim.totalDocumentosDigitales).toBeGreaterThan(0);
      expect(sim.totalMensajesChat).toBeGreaterThan(0);
      expect(sim.integridadRelacionalOk).toBe(true);

      // Horarios laborales promedio distribuidos
      expect(sim.distribucionHorarios.turnoManana08a17).toBeGreaterThan(0);
      expect(sim.distribucionHorarios.turnoCentral09a18).toBeGreaterThan(0);
      expect(sim.distribucionHorarios.turnoFlexible10a19).toBeGreaterThan(0);

      // Bienestar visual / fatiga >5h y niveles de capacitación reales
      expect(sim.bienestarJornada.usuariosMasDe5Horas).toBeGreaterThan(0);
      expect(sim.bienestarJornada.alertasDescansoEmitidas).toBe(
        sim.bienestarJornada.usuariosMasDe5Horas
      );
      expect(sim.nivelesCapacitacion.inicial).toBeGreaterThan(0);
      expect(sim.nivelesCapacitacion.intermedio).toBeGreaterThan(0);
      expect(sim.nivelesCapacitacion.avanzado).toBeGreaterThan(0);
      expect(sim.resumenPorEmpresa).toHaveLength(10);
      expect(sim.resumenPorEmpresa.every((e) => e.usuariosCount > 0)).toBe(true);
    });

    it('evalúa fatiga >5 horas y activa guía Poka-yoke en usuarios iniciales o fatigados', () => {
      const baseOptima = evaluarBienestarYFatigaJornada({
        usuarioId: 'u-opt',
        nombre: 'Camila Opt',
        tareasAsignadas: [],
        horarioHabitual: '09:00 a 18:00',
        minutosBaseJornada: 140,
        nivelCapacitacion: 'AVANZADO',
        nowTs: 1_794_500_000_000,
      });
      expect(baseOptima.superaCincoHoras).toBe(false);
      expect(baseOptima.estadoFatiga).toBe('OPTIMO');
      expect(baseOptima.modoPokaYokeGuiado).toBe(false);

      const jornadaExtendida = evaluarBienestarYFatigaJornada({
        usuarioId: 'u-fat',
        nombre: 'Mateo >5h',
        tareasAsignadas: [],
        horarioHabitual: '08:00 a 17:00',
        minutosBaseJornada: 340,
        nivelCapacitacion: 'INICIAL',
        nowTs: 1_794_500_000_000,
      });
      expect(jornadaExtendida.superaCincoHoras).toBe(true);
      expect(jornadaExtendida.estadoFatiga).toBe('FATIGA_EXTENDIDA_5H');
      expect(jornadaExtendida.modoPokaYokeGuiado).toBe(true);
      expect(jornadaExtendida.minutosActivosJornada).toBeGreaterThanOrEqual(340);
    });

    it('calcula analítica estilo Power BI consolidada sobre los 12+ equipos de la simulación macro', () => {
      const sim = ejecutarSimulacionMacro10Empresas(1_794_500_000_000);
      const em = sim.estadoMaterializado;

      const bi = calcularAnaliticaPowerBiSitto({
        empresas: em.empresas,
        equipos: em.equipos,
        equipoActivoId: em.equipoActivoId,
        politicaModalidad: em.politicaModalidad,
        sesionActiva: em.sesionActiva,
        sesionesPlanificadas: em.sesionesPlanificadas,
        miembros: em.miembros,
        tareas: em.tareas,
        objetivos: em.objetivos,
        espaciosPorEquipo: em.espaciosPorEquipo,
        miembrosPorEquipo: em.miembrosPorEquipo,
        minutosBaseJornada: 325,
        nowTs: 1_794_500_000_000,
      });

      expect(bi.seriesPorEquipo.length).toBeGreaterThanOrEqual(12);
      expect(bi.distribucionEstadosTarea).toHaveLength(4);
      expect(bi.flujoTrabajoDigital.totalDocumentos).toBeGreaterThan(0);
      expect(bi.flujoTrabajoDigital.totalMensajesChat).toBeGreaterThan(0);
      expect(bi.distribucionBienestarJornada.fatiga5h).toBeGreaterThan(0);
    });
  });

  describe('Sprints 1 a 4 (Suite Enterprise — 10 Propuestas Aprobadas)', () => {
    it('Sprint 1 — SLA de Situaciones (>=45m), Semáforo de Centros de Costo y Exportación CSV/JSON-LD', () => {
      const sim = ejecutarSimulacionMacro10Empresas(1_794_500_000_000);
      const em = sim.estadoMaterializado;

      // 1. Escalamiento SLA y candidato de reasignación
      const tareasConBloqueo: TareaOperativa[] = [
        ...em.tareas,
        {
          ...em.tareas[0],
          id: 't-sla-bloq-test',
          codigoReferencia: 'SLA-45',
          titulo: 'Integración SAP bloqueada >45m',
          estado: 'BLOQUEADA',
          bloqueada: true,
          bloqueoDesdeTs: 1_794_500_000_000 - 55 * 60_000,
        },
      ];
      const resSla = evaluarEscalamientosSlaSitto({
        tareas: tareasConBloqueo,
        miembros: em.miembros,
        nowTs: 1_794_500_000_000,
      });
      expect(resSla.alertas.length).toBeGreaterThan(0);
      expect(resSla.criticasAdminCount).toBeGreaterThan(0);
      expect(resSla.alertas.some((a) => a.tipo === 'BLOQUEO_SLA')).toBe(true);

      // 2. Semáforo de Centro de Costo (NORMAL, ALERTA_AMBAR_80, EXCESO_CRITICO_100)
      const ccNormal = evaluarCentroCostoPresupuesto({
        sesionActiva: {
          ...em.sesionActiva,
          presupuestoAutorizadoGuaranies: 8_500_000,
        },
        techoMensualGuaranies: 15_000_000,
      });
      expect(ccNormal.estadoSemaforo).toBe('NORMAL');

      const ccAmbar = evaluarCentroCostoPresupuesto({
        sesionActiva: {
          ...em.sesionActiva,
          presupuestoAutorizadoGuaranies: 13_500_000,
        },
        techoMensualGuaranies: 15_000_000,
      });
      expect(ccAmbar.estadoSemaforo).toBe('ALERTA_AMBAR_80');

      const ccCritico = evaluarCentroCostoPresupuesto({
        sesionActiva: {
          ...em.sesionActiva,
          presupuestoAutorizadoGuaranies: 16_200_000,
        },
        techoMensualGuaranies: 15_000_000,
      });
      expect(ccCritico.estadoSemaforo).toBe('EXCESO_CRITICO_100');

      // 3. Exportación Contable Universal ACDOCA (CSV y JSON-LD)
      const expLedger = generarExportacionLedgerUniversal({
        empresaNombre: 'Sitto Enterprise Demo',
        equipoNombre: 'Arquitectura Core',
        sesionActiva: em.sesionActiva,
        tareas: em.tareas,
        ledgerInmutable: construirLedgerInicialDesdeTareas(
          em.tareas,
          em.sesionActiva.id
        ),
        nowTs: 1_794_500_000_000,
      });
      expect(expLedger.filas.length).toBe(em.tareas.length);
      expect(expLedger.csv).toContain('ASIENTO_ID');
      expect(expLedger.jsonLd).toContain('sittoUniversalJournal');
    });

    it('Sprint 2 — Camino Crítico de Dependencias, Rollover de Pendientes y Paleta Cmd+K', () => {
      const sim = ejecutarSimulacionMacro10Empresas(1_794_500_000_000);
      const em = sim.estadoMaterializado;

      const tBase: TareaOperativa = {
        ...em.tareas[0],
        id: 't-crit-1',
        codigoReferencia: 'OP-101',
        titulo: 'Migrar esquema base',
        prioridad: 'ALTA',
        estado: 'BLOQUEADA',
        objetivoIds: [em.objetivos[0].id],
      };
      const tDep: TareaOperativa = {
        ...em.tareas[0],
        id: 't-crit-2',
        codigoReferencia: 'OP-102',
        titulo: 'Desplegar API v2',
        estado: 'PENDIENTE',
        dependeDeTareaIds: ['t-crit-1'],
        objetivoIds: [em.objetivos[0].id],
      };

      const camino = analizarCaminoCriticoYDependencias({
        tareas: [tBase, tDep],
        objetivos: em.objetivos,
      });
      expect(camino.totalEnCaminoCritico).toBeGreaterThanOrEqual(1);
      expect(camino.totalRetenidasEnCascada).toBe(1);
      expect(camino.porTareaId['t-crit-2'].bloqueadaPorCodigos).toContain('OP-101');

      // Rollover de pendientes en 1 paso
      const planRoll = planificarRolloverSesion({
        tareas: [tBase, tDep],
        sesionActiva: em.sesionActiva,
        sesionesPlanificadas: em.sesionesPlanificadas,
      });
      expect(planRoll.tareasArrastrables.map((t) => t.id)).toEqual([
        't-crit-1',
        't-crit-2',
      ]);

      // Índice de Paleta de Comandos Cmd+K
      const comandos = construirIndiceComandosSitto({
        empresas: em.empresas,
        equipos: em.equipos,
        tareas: [tBase, tDep],
        vistasPermitidas: ['TORRE', 'CHATS', 'ADMIN_GOBERNANZA'],
      });
      expect(comandos.some((c) => c.titulo.includes('OP-101'))).toBe(true);
      expect(comandos.some((c) => c.categoria === 'ACCION')).toBe(true);
    });

    it('Sprint 3 — Smart Chips, Aprobación con Firma Hash, Co-presencia y Plantillas Poka-yoke', () => {
      const chips = extraerSmartChipsMensaje(
        'Hola @sofia revisá el avance de @OBJ-104 junto al documento #DOC-22 por favor'
      );
      const tiposEspeciales = chips
        .filter((c) => c.tipo !== 'TEXTO')
        .map((c) => c.tipo);
      expect(tiposEspeciales).toEqual(['USUARIO', 'OBJETIVO', 'DOCUMENTO']);

      const firma = generarFirmaHashEntregable({
        tareaId: 't-100',
        autorId: 'usr-val',
        decision: 'APROBADO_FIRMA',
        nowTs: 1_794_500_000_000,
      });
      expect(firma).toMatch(/^SIG-[0-9A-F]{8}-\d{4}$/);
      expect(PLANTILLAS_GUIADAS_SITTO.length).toBeGreaterThanOrEqual(3);

      const sim = ejecutarSimulacionMacro10Empresas(1_794_500_000_000);
      const copresencia = calcularCopresenciaActivaSitto({
        usuarioActualId: sim.estadoMaterializado.miembros[0].id,
        miembros: sim.estadoMaterializado.miembros,
        tareaSeleccionada: sim.estadoMaterializado.tareas[0],
      });
      expect(copresencia.zonaActualUsuario).toBeDefined();
    });

    it('Sprint 4 — Drill-Through Power BI y Enfoque Protegido + Auto-Oscuro >5h en Store', () => {
      const sim = useSittoOpsStore.getState().cargarSimulacionMacro10Empresas();
      expect(sim.totalEmpresas).toBe(10);

      const st = useSittoOpsStore.getState();
      const primerEquipo = st.equipos[0];
      const drillEq = filtrarDrillThroughPowerBi({
        seleccion: {
          tipo: 'EQUIPO',
          valorId: primerEquipo.id,
          etiqueta: primerEquipo.nombre,
        },
        equipos: st.equipos,
        equipoActivoId: st.equipoActivoId,
        tareas: st.tareas,
        miembros: st.miembros,
        espaciosPorEquipo: st.espaciosPorEquipo,
        miembrosPorEquipo: st.miembrosPorEquipo,
      });
      expect(drillEq.tareasFiltradas.length).toBeGreaterThan(0);

      // Enfoque protegido 50m y Auto-Oscuro >5h
      st.setTemaVisual('CLARO');
      st.iniciarBloqueEnfoqueProtegido(50);
      expect(
        useSittoOpsStore.getState().bloqueEnfoqueProtegidoHastaTs
      ).not.toBeNull();

      st.simularJornadaExtendida5Horas();
      expect(useSittoOpsStore.getState().temaVisual).toBe('OSCURO');

      st.finalizarBloqueEnfoqueProtegido();
      expect(
        useSittoOpsStore.getState().bloqueEnfoqueProtegidoHastaTs
      ).toBeNull();

      // Probar acciones de Sprint 1, 2 y 3 en el store
      const tareaBloq = useSittoOpsStore
        .getState()
        .tareas.find((t) => t.estado === 'BLOQUEADA');
      const miembroDisp = useSittoOpsStore.getState().miembros[0];
      if (tareaBloq && miembroDisp) {
        const resSla = useSittoOpsStore
          .getState()
          .reasignarYDestrabarPorSla(tareaBloq.id, miembroDisp.id);
        expect(resSla.ok).toBe(true);
      }

      const tareaComp = useSittoOpsStore
        .getState()
        .tareas.find((t) => t.estado === 'COMPLETADA');
      if (tareaComp) {
        const resFirma = useSittoOpsStore
          .getState()
          .firmarAprobacionEntregableTarea(
            tareaComp.id,
            'APROBADO_FIRMA',
            'Validado por comité QA'
          );
        expect(resFirma.ok).toBe(true);
        expect(resFirma.firmaHash).toMatch(/^SIG-/);
      }

      const resRoll = useSittoOpsStore
        .getState()
        .ejecutarRolloverSesionPendientes();
      expect(resRoll.ok).toBe(true);

      useSittoOpsStore.getState().resetearDemo();
    });
  });

  describe('Campo Real (6 Perfiles DB Privada vs Pública) & Benchmark Carga Exigente', () => {
    it('autentica los 6 perfiles en base de datos, impide acceso cruzado entre empresas y mantiene RBAC estricto', () => {
      expect(PERFILES_CAMPO_REAL_DB).toHaveLength(6);
      const db = construirBaseDatosCampoReal(1_794_600_000_000);
      expect(db.empresas).toHaveLength(2);
      expect(db.equipos).toHaveLength(4);

      const store = useSittoOpsStore.getState();
      store.resetearDemo();

      // En producción el arranque es 100% limpio (sin cuentas precargadas automáticamente)
      expect(useSittoOpsStore.getState().cuentasRegistradas).toHaveLength(0);
      expect(
        useSittoOpsStore.getState().iniciarSesionAuth('@valeria.dominguez', 'AdminSur#2026').ok
      ).toBe(false);

      // Inyección explícita únicamente dentro del entorno de prueba QA
      useSittoOpsStore.setState({
        cuentasRegistradas: db.cuentasRegistradas,
        empresas: db.empresas,
        equipos: db.equipos,
        empresaLideres: db.empresaLideres,
        empresaMiembros: db.empresaMiembros,
        equipoLideres: db.equipoLideres,
        equipoMiembros: db.equipoMiembros,
        espaciosPorEquipo: db.espaciosPorEquipo,
        miembrosPorEquipo: db.miembrosPorEquipo,
      });

      // Rechazar contraseña errónea incluso para cuenta existente en BD
      const failLogin = useSittoOpsStore
        .getState()
        .iniciarSesionAuth('@valeria.dominguez', 'ClaveIncorrecta!');
      expect(failLogin.ok).toBe(false);

      // Admin 1 (Sector Privado) -> aislado en emp-campo-privada
      const loginAdm1 = useSittoOpsStore
        .getState()
        .iniciarSesionAuth('@valeria.dominguez', 'AdminSur#2026');
      expect(loginAdm1.ok).toBe(true);
      expect(useSittoOpsStore.getState().rolActivo).toBe('ADMIN_CORP');
      expect(useSittoOpsStore.getState().empresaActivaId).toBe('emp-campo-privada');
      expect(
        useSittoOpsStore.getState().seleccionarEquipoActivo('eq-campo-pub-dig').ok
      ).toBe(false);

      // Admin 2 (Sector Público) -> aislado en emp-campo-publica
      useSittoOpsStore.getState().cerrarSesionAuth();
      const loginAdm2 = useSittoOpsStore
        .getState()
        .iniciarSesionAuth('r.acosta@andp.gob.py', 'AdminPub#2026');
      expect(loginAdm2.ok).toBe(true);
      expect(useSittoOpsStore.getState().rolActivo).toBe('ADMIN_CORP');
      expect(useSittoOpsStore.getState().empresaActivaId).toBe('emp-campo-publica');
      expect(
        useSittoOpsStore.getState().seleccionarEquipoActivo('eq-campo-priv-core').ok
      ).toBe(false);

      // Líder 1 y Líder 2
      useSittoOpsStore.getState().cerrarSesionAuth();
      expect(
        useSittoOpsStore.getState().iniciarSesionAuth('@mateo.villalba', 'LiderSur#2026').ok
      ).toBe(true);
      expect(useSittoOpsStore.getState().rolActivo).toBe('LIDER_EQUIPO');

      useSittoOpsStore.getState().cerrarSesionAuth();
      expect(
        useSittoOpsStore.getState().iniciarSesionAuth('@sofia.paredes', 'LiderPub#2026').ok
      ).toBe(true);
      expect(useSittoOpsStore.getState().rolActivo).toBe('LIDER_EQUIPO');
      useSittoOpsStore.getState().setRolActivo('ADMIN_CORP');
      expect(useSittoOpsStore.getState().rolActivo).toBe('LIDER_EQUIPO');

      // Miembro 1 y Miembro 2 (RBAC estricto y cambio N:M dentro de su empresa)
      useSittoOpsStore.getState().cerrarSesionAuth();
      expect(
        useSittoOpsStore.getState().iniciarSesionAuth('@camila.benitez', 'MiembroSur#2026').ok
      ).toBe(true);
      expect(useSittoOpsStore.getState().rolActivo).toBe('COLABORADOR');
      expect(
        useSittoOpsStore.getState().seleccionarEquipoActivo('eq-campo-priv-log').ok
      ).toBe(true);

      useSittoOpsStore.getState().cerrarSesionAuth();
      expect(
        useSittoOpsStore.getState().iniciarSesionAuth('@lucas.ferreira', 'MiembroPub#2026').ok
      ).toBe(true);
      expect(useSittoOpsStore.getState().rolActivo).toBe('COLABORADOR');
      expect(
        useSittoOpsStore.getState().seleccionarEquipoActivo('eq-campo-pub-aud').ok
      ).toBe(true);

      useSittoOpsStore.getState().resetearDemo();
    });

    it('supera benchmark exigente de campo real (12 empresas, 16 equipos, 300+ tareas, SHA-256, XSS y Drill-Through <250ms)', () => {
      const res = ejecutarBenchmarkCampoRealExigente(1_794_600_000_000);
      expect(res.ok).toBe(true);
      expect(res.empresasSimuladas).toBeGreaterThanOrEqual(12);
      expect(res.equiposSimulados).toBeGreaterThanOrEqual(16);
      expect(res.usuariosActivosSimulados).toBeGreaterThanOrEqual(65);
      expect(res.tareasSimuladas).toBeGreaterThanOrEqual(300);
      expect(res.aislamientoMultiTenantVerificado).toBe(true);
      expect(res.integridadCardinalidadesOk).toBe(true);
      expect(res.integridadLedgerSha256Ok).toBe(true);
      expect(res.seguridadXssAdjuntosBloqueadaOk).toBe(true);
      expect(res.escalamientoSla45mOk).toBe(true);
      expect(res.semaforoPresupuestoOk).toBe(true);
      expect(res.caminoCriticoOk).toBe(true);
      expect(res.drillThroughPowerBiOk).toBe(true);
      expect(res.exportacionAcdocaCsvJsonOk).toBe(true);
      expect(res.latenciaCalculoMs).toBeLessThan(500);
    });
  });
});
