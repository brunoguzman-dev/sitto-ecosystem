import { describe, it, expect } from 'vitest';
import {
  analizarUbicacionWMS,
  calcularScorePrioridad,
  generarPalletRoche,
  minutosTarea,
  ordenarTareasPorPrioridad,
  siguienteEtapaOperativa,
  sugerirOperadoresParaTarea,
  validarCierreTarea,
} from '../ops-logic';
import { MiembroEquipo, TareaOperativa } from '@/types/sitto-ops';

describe('SITTO OPS — Lógica de Negocio WMS (ops-logic)', () => {
  describe('analizarUbicacionWMS (Regla de Paridad AMU / PKC)', () => {
    it('valida correctamente posiciones impares en Almacén Seco (AMU)', () => {
      const res = analizarUbicacionWMS('AMU-001-021-003');
      expect(res.sector).toBe('AFUERA_AMU');
      expect(res.paridadValida).toBe(true);
      expect(res.detalleParidad).toContain('Posición impar verificada');
    });

    it('detecta error de paridad si se asigna posición par en Almacén Seco (AMU)', () => {
      const res = analizarUbicacionWMS('AMU-001-021-004');
      expect(res.sector).toBe('AFUERA_AMU');
      expect(res.paridadValida).toBe(false);
      expect(res.detalleParidad).toContain('utiliza numeración impar');
    });

    it('valida correctamente posiciones pares en Cámara de Frío (PKC)', () => {
      const res = analizarUbicacionWMS('PKC-001-065-004');
      expect(res.sector).toBe('CAMARA_PKC');
      expect(res.paridadValida).toBe(true);
      expect(res.detalleParidad).toContain('Posición par verificada');
    });

    it('detecta error de paridad si se asigna posición impar en Cámara de Frío (PKC)', () => {
      const res = analizarUbicacionWMS('PKC-001-065-003');
      expect(res.sector).toBe('CAMARA_PKC');
      expect(res.paridadValida).toBe(false);
      expect(res.detalleParidad).toContain('utiliza numeración par');
    });

    it('maneja valores vacíos o nulos de forma segura', () => {
      const res = analizarUbicacionWMS('');
      expect(res.sector).toBe('OTRO');
      expect(res.paridadValida).toBe(false);
    });
  });

  describe('generarPalletRoche (Nomenclatura ROCHXXXX)', () => {
    it('genera un código con prefijo ROCH y 4 dígitos exactos', () => {
      const pallet = generarPalletRoche(108);
      expect(pallet).toBe('ROCH0108');
    });

    it('rellena con ceros a la izquierda si el número es menor a 1000', () => {
      const pallet = generarPalletRoche(42);
      expect(pallet).toBe('ROCH0042');
    });

    it('genera un código válido cuando no se pasa argumento', () => {
      const pallet = generarPalletRoche();
      expect(/^ROCH\d{4}$/.test(pallet)).toBe(true);
    });
  });

  describe('siguienteEtapaOperativa (Cadena de Custodia)', () => {
    it('avanza de Recepción Inbound a Ubicación en Pallet', () => {
      const paso = siguienteEtapaOperativa('INBOUND_RECEPCION');
      expect(paso).not.toBeNull();
      expect(paso?.siguienteTipo).toBe('UBICACION_PALLET');
    });

    it('avanza de Picking de listado a Cajas y Sensores', () => {
      const paso = siguienteEtapaOperativa('PICKING_LISTADO');
      expect(paso?.siguienteTipo).toBe('CAJAS_Y_SENSORES');
    });

    it('avanza de Cajas y Sensores a Despacho Outbound', () => {
      const paso = siguienteEtapaOperativa('CAJAS_Y_SENSORES');
      expect(paso?.siguienteTipo).toBe('OUTBOUND_DESPACHO');
    });

    it('retorna null en la última etapa (Outbound)', () => {
      const paso = siguienteEtapaOperativa('OUTBOUND_DESPACHO');
      expect(paso).toBeNull();
    });
  });

  describe('validarCierreTarea (Invariantes de 1-Tap)', () => {
    const tareaBase: TareaOperativa = {
      id: 'T-TEST',
      codigoDocumentoFisico: 'Legajo #999',
      titulo: 'Test Operativo',
      tipo: 'PICKING_LISTADO',
      zona: 'ALMACEN_GENERAL',
      prioridad: 'ESTANDAR',
      estado: 'EN_EJECUCION',
      creadoPorId: 'M-MANILA',
      asignadoAIds: ['M-BRUNO'],
      requierePackaging: false,
      checksFisicos: {
        papelVerificado: false,
        cantidadCajasBultos: 0,
      },
      bloqueada: false,
      bloqueoTotalMs: 0,
      packagingTotalMs: 0,
      fechaCreacion: new Date().toISOString(),
      tiempoAcumuladoMinutos: 10,
      ultimaAccionTs: Date.now(),
    };

    it('rechaza el cierre si no se confirmó la hoja física (Paso 1)', () => {
      const res = validarCierreTarea(tareaBase);
      expect(res.listo).toBe(false);
      expect(res.faltantes.some((f) => f.includes('hoja física'))).toBe(true);
    });

    it('rechaza el cierre si no se indicó la cantidad de bultos (Paso 2)', () => {
      const tareaConPapel: TareaOperativa = {
        ...tareaBase,
        checksFisicos: { papelVerificado: true, cantidadCajasBultos: 0 },
      };
      const res = validarCierreTarea(tareaConPapel);
      expect(res.listo).toBe(false);
      expect(res.faltantes.some((f) => f.includes('cantidad de bultos'))).toBe(true);
    });

    it('aprueba el cierre cuando ambos pasos físicos están validados', () => {
      const tareaValida: TareaOperativa = {
        ...tareaBase,
        checksFisicos: { papelVerificado: true, cantidadCajasBultos: 5 },
      };
      const res = validarCierreTarea(tareaValida);
      expect(res.listo).toBe(true);
      expect(res.faltantes).toHaveLength(0);
    });
  });

  describe('minutosTarea (Cálculo de Tiempos)', () => {
    it('calcula correctamente los minutos transcurridos en base a inicioTs', () => {
      const diezMinutosAtras = Date.now() - 10 * 60 * 1000;
      const tarea: TareaOperativa = {
        id: 'T-TIEMPO',
        codigoDocumentoFisico: 'Legajo #123',
        titulo: 'Tarea de tiempo',
        tipo: 'INBOUND_RECEPCION',
        zona: 'RECEPCION_INBOUND',
        prioridad: 'ESTANDAR',
        estado: 'EN_EJECUCION',
        creadoPorId: 'M-MANILA',
        asignadoAIds: ['M-ALEX'],
        requierePackaging: false,
        checksFisicos: { papelVerificado: true },
        bloqueada: false,
        bloqueoTotalMs: 0,
        packagingTotalMs: 0,
        fechaCreacion: new Date().toISOString(),
        inicioTs: diezMinutosAtras,
        tiempoAcumuladoMinutos: 0,
        ultimaAccionTs: Date.now(),
      };
      const minutos = minutosTarea(tarea);
      expect(minutos).toBeGreaterThanOrEqual(9);
      expect(minutos).toBeLessThanOrEqual(11);
    });
  });

  describe('ordenarTareasPorPrioridad & sugerirOperadoresParaTarea (Flujo Continuo Farmacéutico)', () => {
    const base: TareaOperativa = {
      id: 'T-1',
      codigoDocumentoFisico: 'Legajo #1',
      titulo: 'Tarea base',
      tipo: 'INBOUND_RECEPCION',
      zona: 'CAMARA_FRIO',
      prioridad: 'ESTANDAR',
      estado: 'PENDIENTE',
      creadoPorId: 'usr-manila',
      asignadoAIds: [],
      requierePackaging: false,
      checksFisicos: { papelVerificado: false },
      bloqueada: false,
      bloqueoTotalMs: 0,
      packagingTotalMs: 0,
      fechaCreacion: new Date().toISOString(),
      tiempoAcumuladoMinutos: 0,
      ultimaAccionTs: Date.now(),
    };

    it('prioriza Cadena de Frío Crítica (2°C a 8°C) por encima de tareas urgentes y estándar', () => {
      const tEstandar: TareaOperativa = { ...base, id: 'T-EST', prioridad: 'ESTANDAR' };
      const tUrgente: TareaOperativa = { ...base, id: 'T-URG', prioridad: 'URGENTE_DIA' };
      const tFrio: TareaOperativa = { ...base, id: 'T-FRIO', prioridad: 'CADENA_FRIO_CRITICA' };

      expect(calcularScorePrioridad(tFrio)).toBeGreaterThan(calcularScorePrioridad(tUrgente));
      expect(calcularScorePrioridad(tUrgente)).toBeGreaterThan(calcularScorePrioridad(tEstandar));

      const ordenadas = ordenarTareasPorPrioridad([tEstandar, tUrgente, tFrio]);
      expect(ordenadas.map((t) => t.id)).toEqual(['T-FRIO', 'T-URG', 'T-EST']);
    });

    it('sugiere primero al operador libre que ya está en la misma zona de la tarea', () => {
      const miembros: MiembroEquipo[] = [
        { id: 'op-ocupado', nombre: 'Alex', rol: 'OPERADOR_ROCHE', zonaActual: 'CAMARA_FRIO', disponible: false, iniciales: 'AX', puesto: 'Operador' },
        { id: 'op-libre-otra', nombre: 'Bruno', rol: 'OPERADOR_ROCHE', zonaActual: 'DESPACHO_OUTBOUND', disponible: true, iniciales: 'BR', puesto: 'Operador' },
        { id: 'op-libre-zona', nombre: 'Matías', rol: 'OPERADOR_ROCHE', zonaActual: 'CAMARA_FRIO', disponible: true, iniciales: 'MT', puesto: 'Operador' },
      ];
      const tareaActivaAlex: TareaOperativa = {
        ...base,
        id: 'T-ACTIVA',
        estado: 'EN_EJECUCION',
        asignadoAIds: ['op-ocupado'],
      };

      const sugerencias = sugerirOperadoresParaTarea(base, miembros, [base, tareaActivaAlex]);
      expect(sugerencias[0].operador.id).toBe('op-libre-zona');
      expect(sugerencias[0].recomendado).toBe(true);
      expect(sugerencias[1].operador.id).toBe('op-libre-otra');
      expect(sugerencias[2].operador.id).toBe('op-ocupado');
    });
  });
});
