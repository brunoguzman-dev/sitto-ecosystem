import { describe, expect, it } from 'vitest';
import {
  ContextoDominioSitto,
  ejecutarActualizarCriterio,
  ejecutarAsignarTarea,
  ejecutarCompletarTarea,
  ejecutarCrearTarea,
  ejecutarDestrabarTarea,
  ejecutarIniciarTarea,
  ejecutarReportarBloqueo,
  esTransicionValida,
} from '../state-machine';

function crearContextoVacio(): ContextoDominioSitto {
  return {
    tareas: [],
    ledger: [],
    processedKeys: new Set<string>(),
  };
}

describe('Dominio Puro Sitto — Máquina de Estados de TAREA_OBJETIVO', () => {
  it('valida matriz de transiciones de estado permitidas', () => {
    expect(esTransicionValida('PENDIENTE', 'EN_PROGRESO')).toBe(true);
    expect(esTransicionValida('EN_PROGRESO', 'BLOQUEADA')).toBe(true);
    expect(esTransicionValida('BLOQUEADA', 'EN_PROGRESO')).toBe(true);
    expect(esTransicionValida('EN_PROGRESO', 'COMPLETADA')).toBe(true);
    expect(esTransicionValida('COMPLETADA', 'EN_PROGRESO')).toBe(false);
    expect(esTransicionValida('PENDIENTE', 'COMPLETADA')).toBe(false);
  });

  it('crea una tarea objetivo y garantiza idempotencia ante doble clic', () => {
    const ctx = crearContextoVacio();
    const cmd = {
      tipo: 'CREAR_TAREA' as const,
      idempotencyKey: 'idem-01',
      actorId: 'usr-valentina',
      ts: 1000,
      idSesion: 'ses-01',
      codigoReferencia: 'OBJ-101',
      tituloTareaObjetivo: 'Publicar API de integración',
      criterioExitoEntregable: 'Tests en verde y documentación lista',
      tipoDinamica: 'FOCO' as const,
      modalidadUbicacion: 'COWORKING' as const,
      prioridad: 'ALTA' as const,
    };

    const res1 = ejecutarCrearTarea(ctx, cmd);
    expect(res1.ok).toBe(true);
    expect(res1.state.tareas).toHaveLength(1);
    expect(res1.state.ledger).toHaveLength(1);

    const res2 = ejecutarCrearTarea(res1.state, cmd);
    expect(res2.ok).toBe(true);
    expect(res2.idempotentHit).toBe(true);
    expect(res2.state.tareas).toHaveLength(1);
    expect(res2.state.ledger).toHaveLength(1);
  });

  it('aplica la guardia WIP=1 para evitar dos tareas simultáneas en foco', () => {
    let ctx = crearContextoVacio();

    ctx = ejecutarCrearTarea(ctx, {
      tipo: 'CREAR_TAREA',
      idempotencyKey: 'k-1',
      actorId: 'usr-valentina',
      ts: 1000,
      idSesion: 'ses-01',
      codigoReferencia: 'OBJ-101',
      tituloTareaObjetivo: 'Tarea 1',
      criterioExitoEntregable: 'Entregable 1',
      tipoDinamica: 'FOCO',
      modalidadUbicacion: 'COWORKING',
      prioridad: 'ALTA',
    }).state;

    ctx = ejecutarCrearTarea(ctx, {
      tipo: 'CREAR_TAREA',
      idempotencyKey: 'k-2',
      actorId: 'usr-valentina',
      ts: 1001,
      idSesion: 'ses-01',
      codigoReferencia: 'OBJ-102',
      tituloTareaObjetivo: 'Tarea 2',
      criterioExitoEntregable: 'Entregable 2',
      tipoDinamica: 'EJECUCION',
      modalidadUbicacion: 'COWORKING',
      prioridad: 'MEDIA',
    }).state;

    const [t2, t1] = ctx.tareas;

    const inicio1 = ejecutarIniciarTarea(ctx, {
      tipo: 'INICIAR_TAREA',
      idempotencyKey: 'k-3',
      actorId: 'usr-lucas',
      ts: 2000,
      tareaId: t1.id,
      responsableId: 'usr-lucas',
    });
    expect(inicio1.ok).toBe(true);

    const inicio2 = ejecutarIniciarTarea(inicio1.state, {
      tipo: 'INICIAR_TAREA',
      idempotencyKey: 'k-4',
      actorId: 'usr-lucas',
      ts: 2005,
      tareaId: t2.id,
      responsableId: 'usr-lucas',
    });
    expect(inicio2.ok).toBe(false);
    expect(inicio2.errorCodigo).toBe('WIP_LIMITE_EXCEDIDO');
  });

  it('ejecuta el flujo completo: asignar -> iniciar -> bloquear -> destrabar -> cumplir criterio -> completar', () => {
    let ctx = crearContextoVacio();

    ctx = ejecutarCrearTarea(ctx, {
      tipo: 'CREAR_TAREA',
      idempotencyKey: 'flujo-1',
      actorId: 'usr-valentina',
      ts: 1000,
      idSesion: 'ses-01',
      codigoReferencia: 'OBJ-200',
      tituloTareaObjetivo: 'Prototipo UX de Reserva Sitto',
      criterioExitoEntregable: 'Validado en Figma',
      tipoDinamica: 'EJECUCION',
      modalidadUbicacion: 'CAFETERIA',
      prioridad: 'ALTA',
    }).state;

    const tareaId = ctx.tareas[0].id;

    ctx = ejecutarAsignarTarea(ctx, {
      tipo: 'ASIGNAR_TAREA',
      idempotencyKey: 'flujo-2',
      actorId: 'usr-valentina',
      ts: 1100,
      tareaId,
      responsableIds: ['usr-sofia'],
    }).state;

    ctx = ejecutarIniciarTarea(ctx, {
      tipo: 'INICIAR_TAREA',
      idempotencyKey: 'flujo-3',
      actorId: 'usr-sofia',
      ts: 1200,
      tareaId,
      responsableId: 'usr-sofia',
    }).state;

    ctx = ejecutarReportarBloqueo(ctx, {
      tipo: 'REPORTAR_BLOQUEO',
      idempotencyKey: 'flujo-4',
      actorId: 'usr-sofia',
      ts: 1500,
      tareaId,
      motivo: 'APROBACION_LIDER',
      detalle: 'Revisar copy de botones',
    }).state;
    expect(ctx.tareas[0].estado).toBe('BLOQUEADA');

    ctx = ejecutarDestrabarTarea(ctx, {
      tipo: 'DESTRABAR_TAREA',
      idempotencyKey: 'flujo-5',
      actorId: 'usr-valentina',
      ts: 1800,
      tareaId,
      respuestaLiderazgo: 'Copy aprobado, adelante.',
    }).state;
    expect(ctx.tareas[0].estado).toBe('EN_PROGRESO');
    expect(ctx.tareas[0].bloqueoAcumuladoMs).toBe(300);

    // Intentar cerrar sin criterio cumplido debe fallar
    const intentoCierre = ejecutarCompletarTarea(ctx, {
      tipo: 'COMPLETAR_TAREA',
      idempotencyKey: 'flujo-6-fail',
      actorId: 'usr-sofia',
      ts: 2000,
      tareaId,
    });
    expect(intentoCierre.ok).toBe(false);
    expect(intentoCierre.errorCodigo).toBe('CRITERIO_EXITO_INCOMPLETO');

    // Marcar criterio cumplido y cerrar
    ctx = ejecutarActualizarCriterio(ctx, {
      tipo: 'ACTUALIZAR_CRITERIO',
      idempotencyKey: 'flujo-6',
      actorId: 'usr-sofia',
      ts: 2100,
      tareaId,
      criterioCumplido: true,
    }).state;

    const cierreOk = ejecutarCompletarTarea(ctx, {
      tipo: 'COMPLETAR_TAREA',
      idempotencyKey: 'flujo-7',
      actorId: 'usr-sofia',
      ts: 2200,
      tareaId,
      evidenciaEntrega: 'https://figma.com/file/sitto',
    });
    expect(cierreOk.ok).toBe(true);
    expect(cierreOk.state.tareas[0].estado).toBe('COMPLETADA');
  });
});
