import { describe, it, expect } from 'vitest';
import { crearEstadoVirgen } from '@/data/sitto-catalog';
import {
  calcularTelemetria,
  ordenarTareasPorPrioridad,
  progresoChecklist,
  validarCierreTarea,
  registrarCuentaPersonalSitto,
  registrarCuentaYEquipoSitto,
  incorporarCuentaRegistradaAEquipo,
  sincronizarEquiposConTareas,
  sugerirOperadoresParaTarea,
} from '@/lib/ops-logic';
import { RegistroBloqueo, SesionTrabajo, TareaOperativa } from '@/types/sitto-ops';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

function crearEscenarioOpsPrueba(now = 1_794_500_000_000) {
  const c1 = registrarCuentaPersonalSitto(
    {
      nombreUsuario: 'Elena Quiroga',
      username: 'elena_q',
      email: 'elena@equipo-test.com',
      password: 'password123',
      especialidad: 'Frontend & UI',
      rol: 'COLABORADOR',
      zonaPreferida: 'OFICINA_PROPIA',
    },
    [],
    now
  );
  const c2 = registrarCuentaPersonalSitto(
    {
      nombreUsuario: 'Tomás Riveros',
      username: 'tomas_r',
      email: 'tomas@equipo-test.com',
      password: 'password123',
      especialidad: 'Backend APIs',
      rol: 'COLABORADOR',
      zonaPreferida: 'COWORKING',
    },
    [c1.cuenta!],
    now + 1000
  );
  const c3 = registrarCuentaPersonalSitto(
    {
      nombreUsuario: 'Nadia Benítez',
      username: 'nadia_b',
      email: 'nadia@equipo-test.com',
      password: 'password123',
      especialidad: 'QA & Producto',
      rol: 'COLABORADOR',
      zonaPreferida: 'OFICINA_PROPIA',
    },
    [c1.cuenta!, c2.cuenta!],
    now + 2000
  );

  const cuentas = [c1.cuenta!, c2.cuenta!, c3.cuenta!];
  const regLider = registrarCuentaYEquipoSitto(
    {
      nombreUsuario: 'Clara Franco',
      username: 'clara_lider',
      email: 'clara@equipo-test.com',
      password: 'password123',
      organizacionNombre: 'Equipo Test Lab',
      nombreEquipo: 'Producto Alpha',
      plantillaId: 'STARTUP_TECH',
    },
    cuentas,
    now + 3000
  );

  const inc1 = incorporarCuentaRegistradaAEquipo({
    cuenta: c1.cuenta!,
    politica: regLider.politica!,
    zonaActual: 'OFICINA_PROPIA',
    miembrosExistentes: regLider.miembros!,
  });
  const inc2 = incorporarCuentaRegistradaAEquipo({
    cuenta: c2.cuenta!,
    politica: regLider.politica!,
    zonaActual: 'COWORKING',
    miembrosExistentes: [...regLider.miembros!, inc1.miembro!],
  });
  const inc3 = incorporarCuentaRegistradaAEquipo({
    cuenta: c3.cuenta!,
    politica: regLider.politica!,
    zonaActual: 'OFICINA_PROPIA',
    miembrosExistentes: [...regLider.miembros!, inc1.miembro!, inc2.miembro!],
  });

  const miembros = [...regLider.miembros!, inc1.miembro!, inc2.miembro!, inc3.miembro!].map(
    (m) => ({
      ...m,
      checkinSesion: true,
    })
  );

  const uElena = c1.cuenta!.idUsuario;
  const uTomas = c2.cuenta!.idUsuario;
  const uNadia = c3.cuenta!.idUsuario;

  const baseVirgen = crearEstadoVirgen(now);
  const sesionActiva: SesionTrabajo = {
    ...baseVirgen.sesionActiva,
    id: 'ses-ops-test-1',
    equipoId: regLider.politica!.equipoId,
    creadorId: regLider.cuentaCreador!.idUsuario,
    tituloSesion: 'Sesión Operativa Test',
    objetivoGeneralSesion: 'Validar métricas operativas reales',
    modalidadUbicacion: 'OFICINA_PROPIA',
    espacioTrabajoNombre: 'Espacio Alpha',
    estadoSesion: 'ACTIVA',
    presupuestoAutorizadoGuaranies: regLider.presupuestoAutorizadoGuaranies ?? 450_000,
    participantes: miembros.map((m) => ({
      usuarioId: m.id,
      rolEnSesion: m.rol === 'LIDER_EQUIPO' ? 'ORGANIZADOR' : 'REQUERIDO',
      modoAsistencia: m.zonaActual === 'HOME' ? 'REMOTO_SINCRONO' : 'PRESENCIAL_SITIO',
      estadoConfirmacion: 'CONFIRMADO',
      checkinValidado: true,
      checkinHora: '09:00',
    })),
    pulsosCalidad: [
      {
        id: 'pul-1',
        sesionId: 'ses-ops-test-1',
        espacioNombre: 'Espacio Alpha',
        usuarioId: uElena,
        usuarioNombre: 'Elena Quiroga',
        calificacionGeneral: 5,
        wifiEstable: true,
        confortAcustico: true,
        observaciones: 'Excelente señal',
        ts: now + 7000,
      },
    ],
  };

  const fechaCreacion = new Date(now).toISOString().slice(0, 10);
  const tareas: TareaOperativa[] = [
    {
      id: 'tar-01',
      sesionId: 'ses-ops-test-1',
      codigoReferencia: 'OBJ-101',
      origenHerramienta: 'NATIVO_SITTO',
      titulo: 'Maquetar vista principal',
      criterioExitoEntregable: 'Vista renderizada',
      tipo: 'EJECUCION',
      zona: 'OFICINA_PROPIA',
      prioridad: 'ALTA',
      estado: 'EN_PROGRESO',
      creadoPorId: regLider.cuentaCreador!.idUsuario,
      asignadoAIds: [uElena],
      fechaCreacion,
      tiempoEstimadoMinutos: 40,
      inicioTs: now - 20 * 60_000,
      tiempoAcumuladoMinutos: 20,
      bloqueada: false,
      bloqueoTotalMs: 0,
      ultimaAccionTs: now - 10 * 60_000,
      checklist: [
        { id: 'ck-1', texto: 'Header', completado: true },
        { id: 'ck-2', texto: 'Cards', completado: false },
      ],
    },
    {
      id: 'tar-02',
      sesionId: 'ses-ops-test-1',
      codigoReferencia: 'OBJ-102',
      origenHerramienta: 'LINEAR',
      titulo: 'Integrar endpoint auth',
      criterioExitoEntregable: 'Token verificado',
      tipo: 'FOCO',
      zona: 'OFICINA_PROPIA',
      prioridad: 'ALTA',
      estado: 'BLOQUEADA',
      creadoPorId: regLider.cuentaCreador!.idUsuario,
      asignadoAIds: [uNadia],
      fechaCreacion,
      tiempoEstimadoMinutos: 45,
      inicioTs: now - 30 * 60_000,
      tiempoAcumuladoMinutos: 15,
      bloqueada: true,
      motivoBloqueo: 'FALTA_INFORMACION',
      bloqueoDesdeTs: now - 12 * 60_000,
      bloqueoTotalMs: 0,
      ultimaAccionTs: now - 12 * 60_000,
      checklist: [{ id: 'ck-3', texto: 'Validar token', completado: false }],
    },
    {
      id: 'tar-05',
      sesionId: 'ses-ops-test-1',
      codigoReferencia: 'OBJ-105',
      origenHerramienta: 'NATIVO_SITTO',
      titulo: 'Configurar staging cowork',
      criterioExitoEntregable: 'Staging operativo',
      tipo: 'REUNION',
      zona: 'COWORKING',
      prioridad: 'MEDIA',
      estado: 'PENDIENTE',
      creadoPorId: regLider.cuentaCreador!.idUsuario,
      asignadoAIds: [],
      fechaCreacion,
      tiempoEstimadoMinutos: 25,
      tiempoAcumuladoMinutos: 0,
      bloqueada: false,
      bloqueoTotalMs: 0,
      ultimaAccionTs: now,
      checklist: [{ id: 'ck-4', texto: 'Checklist sala', completado: false }],
    },
  ];

  const bloqueos: RegistroBloqueo[] = [
    {
      id: 'blk-01',
      tareaId: 'tar-02',
      motivo: 'FALTA_INFORMACION',
      detalle: 'Falta variable de entorno',
      reportadoPorId: uNadia,
      desdeTs: now - 12 * 60_000,
    },
  ];

  return {
    miembros,
    tareas,
    bloqueos,
    sesionActiva,
    uElena,
    uTomas,
    uNadia,
    now,
  };
}

describe('Lógica de Orquestación Sitto General (ops-logic)', () => {
  it('inicia 100% virgen sin datos de prueba ni telemetría inventada', () => {
    const virgen = crearEstadoVirgen(1_794_500_000_000);
    expect(virgen.miembros).toEqual([]);
    expect(virgen.tareas).toEqual([]);
    expect(virgen.bloqueos).toEqual([]);
    expect(virgen.eventos).toEqual([]);
    expect(virgen.notificaciones).toEqual([]);
    expect(virgen.sesionActiva.tituloSesion).toBe('');

    useSittoOpsStore.getState().resetearDemo();
    const storeVirgen = useSittoOpsStore.getState();
    expect(storeVirgen.sesionAuthActiva).toBeNull();
    expect(storeVirgen.cuentasRegistradas).toEqual([]);
    expect(storeVirgen.miembros).toEqual([]);
    expect(storeVirgen.tareas).toEqual([]);
    expect(storeVirgen.ledgerInmutable).toEqual([]);
    expect(storeVirgen.notificaciones).toEqual([]);
    expect(storeVirgen.invitacionesEquipo).toEqual([]);
    expect(storeVirgen.sesionesPlanificadas).toEqual([]);
    expect(storeVirgen.trazasBackend).toEqual([]);

    const telemetriaVirgen = calcularTelemetria(
      virgen.tareas,
      virgen.bloqueos,
      virgen.sesionActiva,
      1_794_500_000_000
    );
    expect(telemetriaVirgen.porcentajeCumplimientoSesion).toBe(0);
    expect(telemetriaVirgen.checkinsValidadosCount).toBe(0);
    expect(telemetriaVirgen.tiempoPerdidoEnBloqueosMinutos).toBe(0);
    expect(telemetriaVirgen.calificacionPromedioEspacio).toBe(0);
  });

  it('sincroniza miembros con sus tareas activas y disponibilidad', () => {
    const { miembros, tareas, uElena, uTomas } = crearEscenarioOpsPrueba();
    const sincronizados = sincronizarEquiposConTareas(miembros, tareas);
    const elena = sincronizados.find((m) => m.id === uElena);
    const tomas = sincronizados.find((m) => m.id === uTomas);
    expect(elena?.tareaActivaId).toBe('tar-01');
    expect(tomas?.tareaActivaId).toBeUndefined();
  });

  it('ordena tareas priorizando bloqueadas y prioridad ALTA', () => {
    const { tareas } = crearEscenarioOpsPrueba();
    const ordenadas = ordenarTareasPorPrioridad(tareas);
    expect(ordenadas[0].estado).toBe('BLOQUEADA');
    expect(ordenadas[1].prioridad).toBe('ALTA');
  });

  it('calcula el progreso del checklist de entregables correctamente', () => {
    const { tareas } = crearEscenarioOpsPrueba();
    const t1 = tareas.find((t) => t.id === 'tar-01')!;
    const prog = progresoChecklist(t1);
    expect(prog.total).toBe(2);
    expect(prog.completados).toBe(1);
    expect(prog.porcentaje).toBe(50);
  });

  it('impide cerrar una tarea que sigue bloqueada y permite cerrar una en progreso', () => {
    const { tareas } = crearEscenarioOpsPrueba();
    const bloqueada = tareas.find((t) => t.id === 'tar-02')!;
    const enProgreso = tareas.find((t) => t.id === 'tar-01')!;
    expect(validarCierreTarea(bloqueada).listo).toBe(false);
    expect(validarCierreTarea(enProgreso).listo).toBe(true);
  });

  it('sugiere integrantes priorizando disponibilidad y coincidencia de modalidad', () => {
    const { miembros, tareas, uTomas } = crearEscenarioOpsPrueba();
    const tareaCoworking = tareas.find((t) => t.id === 'tar-05')!;
    const sugerencias = sugerirOperadoresParaTarea(
      tareaCoworking,
      miembros,
      tareas
    );
    expect(sugerencias[0].operador.id).toBe(uTomas);
    expect(sugerencias[0].disponible).toBe(true);
    expect(sugerencias[0].enMismaZona).toBe(true);
  });

  it('calcula telemetría de sesión incluyendo pulso de calidad y check-ins', () => {
    const { tareas, bloqueos, sesionActiva, miembros, now } =
      crearEscenarioOpsPrueba();
    const telemetria = calcularTelemetria(
      tareas,
      bloqueos,
      sesionActiva,
      now
    );
    expect(telemetria.checkinsValidadosCount).toBe(miembros.length);
    expect(telemetria.calificacionPromedioEspacio).toBe(5);
    expect(telemetria.tiempoPerdidoEnBloqueosMinutos).toBeGreaterThan(0);
  });
});
