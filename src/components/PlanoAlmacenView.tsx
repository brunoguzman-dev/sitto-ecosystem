'use client';

import React, { useState } from 'react';
import { SittoIcon } from '@/components/brand/SittoIcon';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';
import {
  UBICACIONES_AFUERA_AMU,
  UBICACIONES_CAMARA_PKC,
} from '@/data/sitto-catalog';

interface PlanoAlmacenViewProps {
  ubicacionInicial?: string;
  compacto?: boolean;
}

interface CoordenadaDesglosada {
  codigoCompleto: string;
  sector: 'AMU' | 'PKC';
  pasillo: string;
  columna: string;
  posicion: string;
  nivelAltura: number; // 1 (piso) a 5 (superior)
  columnaSlot: number; // 0 (izq), 1 (centro), 2 (der)
  esPar: boolean;
}

function desglosarCoordenada(codigo: string): CoordenadaDesglosada {
  const limpio = (codigo || 'AMU-001-021-003').trim().toUpperCase();
  const partes = limpio.split('-');
  const sector: 'AMU' | 'PKC' = partes[0] === 'PKC' ? 'PKC' : 'AMU';
  const pasillo = partes[1] || '001';
  const columna = partes[2] || (sector === 'PKC' ? '065' : '021');
  const posicion = partes[3] || (sector === 'PKC' ? '004' : '003');

  const numPos = parseInt(posicion, 10) || 1;
  const esPar = numPos % 2 === 0;

  // Mapeo determinístico a los 5 niveles de altura (1 = abajo, 5 = arriba) y 3 huecos por viga
  const nivelAltura = Math.min(5, Math.max(1, ((numPos - 1) % 5) + 1));
  const numCol = parseInt(columna, 10) || 21;
  const columnaSlot = numCol % 3;

  return {
    codigoCompleto: `${sector}-${pasillo}-${columna}-${posicion}`,
    sector,
    pasillo,
    columna,
    posicion,
    nivelAltura,
    columnaSlot,
    esPar,
  };
}

export function PlanoAlmacenView({
  ubicacionInicial,
  compacto = false,
}: PlanoAlmacenViewProps) {
  const { tareas } = useSittoOpsStore();

  const [ubicacionActiva, setUbicacionActiva] = useState<string>(
    ubicacionInicial || 'AMU-001-021-003'
  );
  const [vistaPlano, setVistaPlano] = useState<'FRONTAL_RACK' | 'CORTE_PASILLO'>(
    'FRONTAL_RACK'
  );

  const coord = desglosarCoordenada(ubicacionActiva);

  // Buscar si hay alguna tarea o pallet en esa ubicación
  const tareaEnUbicacion = tareas.find(
    (t) =>
      (t.checksFisicos.ubicacionAsignada || '').toUpperCase() ===
      coord.codigoCompleto
  );

  const niveles = [5, 4, 3, 2, 1]; // De arriba (Nivel 5) hacia el suelo (Nivel 1)
  const slotsPorNivel = [
    { idx: 0, label: 'Pos. A', colCode: coord.sector === 'AMU' ? '021' : '065' },
    { idx: 1, label: 'Pos. B', colCode: coord.sector === 'AMU' ? '022' : '066' },
    { idx: 2, label: 'Pos. C', colCode: coord.sector === 'AMU' ? '023' : '068' },
  ];

  const seleccionarCeldaRack = (nivel: number, slotIdx: number) => {
    const colCode = slotsPorNivel[slotIdx].colCode;
    // Si es AMU usamos terminación impar (001, 003, 005); si es PKC usamos par (002, 004, 006)
    const posNum =
      coord.sector === 'AMU'
        ? nivel % 2 === 1
          ? nivel
          : Math.max(1, nivel - 1)
        : nivel % 2 === 0
        ? nivel
        : Math.min(6, nivel + 1);
    const posStr = String(posNum).padStart(3, '0');
    setUbicacionActiva(`${coord.sector}-${coord.pasillo}-${colCode}-${posStr}`);
  };

  return (
    <div className="space-y-5">
      {/* ====================================================================
          1. CABECERA Y DECODIFICADOR VISUAL DE LA NOMENCLATURA
         ==================================================================== */}
      <div className="card p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-0.5">
          <div className="space-y-1">
            <h2 className="text-[20px] sm:text-[22px] font-bold text-tinta leading-snug">
              ¿Cómo entender y encontrar una ubicación?
            </h2>
            <p className="text-[12px] sm:text-[13px] text-stone-600">
              Guía de lectura para saber en qué pasillo, lado y altura se ubica un producto.
            </p>
          </div>

          {/* Selector de Vista: Frontal del Rack vs Corte de Pasillo */}
          <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center bg-[#EFECE6] border border-[#E4E2DD] p-1 rounded-[10px] self-start shadow-2xs">
            <button
              type="button"
              onClick={() => setVistaPlano('FRONTAL_RACK')}
              className={`px-2.5 sm:px-3 py-1.5 rounded-[7px] text-[11px] sm:text-[12px] whitespace-nowrap text-center transition-colors cursor-pointer ${
                vistaPlano === 'FRONTAL_RACK'
                  ? 'bg-tinta text-white font-semibold shadow-2xs'
                  : 'text-stone-600 hover:text-tinta font-medium'
              }`}
            >
              <span className="sm:hidden">Vista de frente</span>
              <span className="hidden sm:inline">Ver estantería de frente</span>
            </button>
            <button
              type="button"
              onClick={() => setVistaPlano('CORTE_PASILLO')}
              className={`px-2.5 sm:px-3 py-1.5 rounded-[7px] text-[11px] sm:text-[12px] whitespace-nowrap text-center transition-colors cursor-pointer ${
                vistaPlano === 'CORTE_PASILLO'
                  ? 'bg-tinta text-white font-semibold shadow-2xs'
                  : 'text-stone-600 hover:text-tinta font-medium'
              }`}
            >
              <span className="sm:hidden">Vista de pasillo</span>
              <span className="hidden sm:inline">Ver pasillo desde arriba</span>
            </button>
          </div>
        </div>

        {/* Banner Didáctico: 3 Reglas de Oro para entender cualquier ubicación */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 p-3.5 rounded-[12px] bg-[#F7FAEB] border border-[#D8E99D]">
          <div className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-[5px] bg-[#243016] text-[#B4D927] text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
              1
            </span>
            <div>
              <p className="text-[12px] font-bold text-tinta">Sector (Afuera vs. Frío)</p>
              <p className="text-[11px] text-stone-700 mt-0.5 leading-relaxed">
                <strong className="text-tinta">AMU:</strong> Almacén Seco (afuera).<br />
                <strong className="text-tinta">PKC:</strong> Cámara de Frío (adentro, 2–8 °C).
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-[5px] bg-[#243016] text-[#B4D927] text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
              2
            </span>
            <div>
              <p className="text-[12px] font-bold text-tinta">Lados del Pasillo</p>
              <p className="text-[11px] text-stone-700 mt-0.5 leading-relaxed">
                Mirando el pasillo de frente:<br />
                <strong className="text-tinta">Izquierda:</strong> Impares (-001, -003).<br />
                <strong className="text-tinta">Derecha:</strong> Pares (-002, -004).
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-[5px] bg-[#243016] text-[#B4D927] text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
              3
            </span>
            <div>
              <p className="text-[12px] font-bold text-tinta">Nivel de Altura (1 al 5)</p>
              <p className="text-[11px] text-stone-700 mt-0.5 leading-relaxed">
                <strong className="text-tinta">Nivel 01:</strong> Suelo.<br />
                <strong className="text-tinta">Nivel 05:</strong> Nivel superior para torre apiladora.
              </p>
            </div>
          </div>
        </div>

        {/* Decodificador en 4 bloques de la coordenada activa */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] tabular-nums">
          <div className="p-3 rounded-[9px] bg-white border border-[#E4E2DD]">
            <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold block">
              1. SECTOR
            </span>
            <p className="font-sans tabular-nums text-[18px] font-bold text-tinta mt-0.5">
              {coord.sector}
            </p>
            <span className="text-[11px] text-stone-600 font-medium">
              {coord.sector === 'AMU'
                ? 'Afuera (Almacén Seco)'
                : 'Adentro (Cámara de Frío)'}
            </span>
          </div>

          <div className="p-3 rounded-[9px] bg-white border border-[#E4E2DD]">
            <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold block">
              2. PASILLO
            </span>
            <p className="font-sans tabular-nums text-[18px] font-bold text-tinta mt-0.5">
              {coord.pasillo}
            </p>
            <span className="text-[11px] text-stone-600 font-medium">
              Corredor de apilador
            </span>
          </div>

          <div className="p-3 rounded-[9px] bg-white border border-[#E4E2DD]">
            <span className="text-[10px] uppercase tracking-wider text-stone-500 font-semibold block">
              3. COLUMNA / CUERPO
            </span>
            <p className="font-sans tabular-nums text-[18px] font-bold text-tinta mt-0.5">
              {coord.columna}
            </p>
            <span className="text-[11px] text-stone-600 font-medium">
              Módulo vertical del rack
            </span>
          </div>

          <div className="p-3 rounded-[9px] bg-[#F7FAEB] border border-[#D8E99D]">
            <span className="text-[10px] uppercase tracking-wider text-[#3B4D1F] font-bold block">
              4. POSICIÓN / NIVEL
            </span>
            <p className="font-sans tabular-nums text-[18px] font-bold text-tinta mt-0.5">
              {coord.posicion}{' '}
              <span className="text-[12px] font-sans font-bold text-[#3B4D1F]">
                ({coord.esPar ? 'Par' : 'Impar'})
              </span>
            </p>
            <span className="text-[11px] text-[#3B4D1F] font-semibold">
              Nivel {coord.nivelAltura} de altura
            </span>
          </div>
        </div>

        {/* Selector rápido de coordenadas de ejemplo */}
        <div className="space-y-1.5 sm:space-y-0 sm:flex sm:flex-wrap sm:items-center gap-2 pt-1">
          <span className="text-[11px] text-stone-600 font-semibold mr-1 block sm:inline">
            Previsualizar ubicación:
          </span>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            {[...UBICACIONES_AFUERA_AMU.slice(0, 3), ...UBICACIONES_CAMARA_PKC.slice(0, 3)].map(
              (ub) => {
                const sel = coord.codigoCompleto === ub;
                return (
                  <button
                    key={ub}
                    type="button"
                    onClick={() => setUbicacionActiva(ub)}
                    className={`px-2.5 py-1.5 sm:py-1 rounded-[7px] font-sans tabular-nums text-[11px] font-semibold transition-colors cursor-pointer border text-center ${
                      sel
                        ? 'bg-[#0E1210] text-white border-[#0E1210] shadow-2xs'
                        : 'bg-[#EFECE6] hover:bg-[#E4E2DD] text-tinta border-[#E4E2DD]'
                    }`}
                  >
                    {ub}
                  </button>
                );
              }
            )}
          </div>
        </div>
      </div>

      {/* ====================================================================
          2. PLANO INTERACTIVO (ELEVACIÓN DE RACK O CORTE DE PASILLO)
         ==================================================================== */}
      {vistaPlano === 'FRONTAL_RACK' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Izquierda (8 cols): Elevación Frontal del Rack con Pallets */}
          <div className="lg:col-span-8 card p-5 sm:p-6 flex flex-col justify-between">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <span className="eyebrow text-stone-500 block">
                  VISTA FRONTAL DE ESTANTERÍA (TOCÁ UN HUECO PARA PREVISUALIZAR)
                </span>
                <p className="text-[14px] font-bold text-tinta mt-1">
                  Sector {coord.sector} - Pasillo {coord.pasillo} - Cuerpo {coord.columna}
                </p>
              </div>
              <span className="self-start sm:self-auto px-2.5 py-1 rounded-[6px] bg-[#0E1210] text-white font-sans tabular-nums text-[12px] font-semibold shrink-0">
                {coord.codigoCompleto}
              </span>
            </div>

            {/* Dibujo Arquitectónico del Rack con Montantes Laterales y 5 Niveles */}
            <div className="relative bg-[#EFECE6] rounded-[14px] border border-[#E4E2DD] p-3.5 sm:p-5">
              <div className="flex items-stretch gap-2 sm:gap-3">
                {/* Columna / Torre Elevadora Izquierda */}
                <div className="hidden sm:flex w-8 flex-col justify-between items-center py-2 bg-white border border-[#E4E2DD] rounded-[6px]">
                  <span className="text-[9px] font-sans font-semibold tabular-nums text-stone-500 rotate-180 [writing-mode:vertical-rl]">
                    TORRE PASILLO {coord.pasillo}
                  </span>
                  <div className="w-5 h-10 rounded-[3px] bg-[#6E8B14] border border-[#556D10]" />
                </div>

                {/* Cuerpo Central del Rack (5 niveles x 3 posiciones) */}
                <div className="flex-1 border-x-4 border-[#0E1210] px-2 sm:px-3 py-2 space-y-2.5 bg-white">
                  {niveles.map((nivel) => {
                    const esNivelActivo = coord.nivelAltura === nivel;
                    return (
                      <div key={nivel} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-sans font-medium text-stone-500 px-1">
                          <span
                            className={
                              esNivelActivo
                                ? 'font-bold text-[#243016] bg-[#ECF4CE] px-1.5 py-0.5 rounded-[4px]'
                                : 'font-medium'
                            }
                          >
                            NIVEL 0{nivel}{' '}
                            {nivel === 1
                              ? '(SUELO)'
                              : nivel === 5
                              ? '(SUPERIOR)'
                              : ''}
                          </span>
                          <span>
                            {coord.sector === 'AMU' ? 'Lado Impar' : 'Lado Par'}
                          </span>
                        </div>

                        {/* 3 Posiciones de Pallet sobre la viga */}
                        <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-1 px-1">
                          {slotsPorNivel.map((slot) => {
                            const seleccionado =
                              esNivelActivo && coord.columnaSlot === slot.idx;
                            const vacioSimulado =
                              (nivel === 5 && slot.idx === 2) ||
                              (nivel === 1 && slot.idx === 1) ||
                              (nivel === 1 && slot.idx === 2);

                            return (
                              <button
                                key={slot.idx}
                                type="button"
                                onClick={() =>
                                  seleccionarCeldaRack(nivel, slot.idx)
                                }
                                className={`group relative h-14 sm:h-16 rounded-t-[6px] transition-colors flex flex-col items-center justify-between p-1.5 cursor-pointer border ${
                                  seleccionado
                                    ? 'bg-[#6E8B14] text-white border-[#556D10] shadow-2xs'
                                    : vacioSimulado
                                    ? 'bg-[#F6F5F0] border-dashed border-[#CFCBC2] hover:border-stone-500 text-stone-500'
                                    : 'bg-[#EFECE6] hover:bg-[#E4E2DD] text-tinta border-[#CFCBC2]'
                                }`}
                              >
                                <span
                                  className={`text-[10px] font-sans tabular-nums font-semibold ${
                                    seleccionado
                                      ? 'text-white'
                                      : 'text-stone-700'
                                  }`}
                                >
                                  Col {slot.colCode}
                                </span>

                                {seleccionado ? (
                                  <span className="px-1.5 py-0.5 rounded-[4px] bg-[#0E1210] text-[#B4D927] font-sans text-[10px] font-bold">
                                    ACTIVA
                                  </span>
                                ) : vacioSimulado ? (
                                  <span className="text-[10px] font-normal text-stone-500">
                                    Libre
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-sans font-medium text-stone-600">
                                    Pallet
                                  </span>
                                )}

                                {/* Base del pallet */}
                                <div
                                  className={`w-full h-1.5 rounded-[2px] ${
                                    seleccionado
                                      ? 'bg-[#243016]'
                                      : vacioSimulado
                                      ? 'bg-transparent'
                                      : 'bg-stone-400'
                                  }`}
                                />
                              </button>
                            );
                          })}
                        </div>

                        {/* Viga horizontal de acero del rack */}
                        <div
                          className={`h-2 w-full rounded-[2px] ${
                            esNivelActivo ? 'bg-[#0E1210]' : 'bg-[#CFCBC2]'
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>

                {/* Columna / Torre Elevadora Derecha */}
                <div className="hidden sm:flex w-8 flex-col justify-between items-center py-2 bg-white border border-[#E4E2DD] rounded-[6px]">
                  <div className="w-5 h-10 rounded-[3px] bg-[#6E8B14] border border-[#556D10] mt-12" />
                  <span className="text-[9px] font-sans font-semibold text-stone-500 [writing-mode:vertical-rl]">
                    SECTOR {coord.sector}
                  </span>
                </div>
              </div>

              {/* Piso de hormigón del almacén */}
              <div className="mt-2 h-5 w-full rounded-[4px] bg-white border border-[#E4E2DD] flex items-center justify-center">
                <span className="text-[9px] font-sans uppercase tracking-widest text-stone-600 font-semibold">
                  NIVEL DE PISO FIRME — ALMACÉN ATL
                </span>
              </div>
            </div>
          </div>

          {/* Derecha (4 cols): Ficha de la Posición Seleccionada */}
          <div className="lg:col-span-4 flex flex-col justify-between gap-4">
            <div className="card p-5 sm:p-6 space-y-4 flex-1 flex flex-col justify-between">
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="eyebrow text-[#6E8B14]">
                    DETALLE DE POSICIÓN
                  </span>
                  <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] text-[#243016] text-[11px] font-semibold">
                    Nivel {coord.nivelAltura} de 5
                  </span>
                </div>

                <div>
                  <p className="font-sans tabular-nums text-[24px] font-bold text-tinta tracking-tight">
                    {coord.codigoCompleto}
                  </p>
                  <p className="text-[13px] text-stone-600 mt-1">
                    {coord.sector === 'AMU'
                      ? 'Estantería Afuera (Almacén Seco - Lado Impar)'
                      : 'Estantería Cámara de Frío 2°C–8°C (Lado Par)'}
                  </p>
                </div>

                <div className="p-3.5 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] space-y-2 text-[12px]">
                  <div className="flex justify-between">
                    <span className="text-stone-600">Pasillo de acceso:</span>
                    <strong className="font-sans tabular-nums text-tinta font-bold">
                      Pasillo {coord.pasillo}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-600">Columna vertical:</span>
                    <strong className="font-sans tabular-nums text-tinta font-bold">
                      Cuerpo {coord.columna}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-600">Altura en estantería:</span>
                    <strong className="text-[#243016] font-bold tabular-nums">
                      Nivel {coord.nivelAltura} ({coord.posicion})
                    </strong>
                  </div>
                </div>

                {tareaEnUbicacion ? (
                  <div className="p-4 rounded-[12px] bg-[#0E1210] text-white border border-[#1F2421] space-y-1.5">
                    <span className="eyebrow text-[#B4D927] block">
                      OCUPACIÓN ACTUAL EN WMS
                    </span>
                    <p className="text-[14px] font-semibold">
                      {tareaEnUbicacion.codigoDocumentoFisico} -{' '}
                      <span className="font-sans font-bold tabular-nums text-[#B4D927]">
                        {tareaEnUbicacion.checksFisicos.nroPalletAsignado ||
                          'ROCH0108'}
                      </span>
                    </p>
                    <p className="text-[12px] text-stone-300">
                      {tareaEnUbicacion.titulo}
                    </p>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] text-[12px] text-tinta">
                    <strong className="font-semibold text-tinta block">
                      Lugar libre disponible
                    </strong>
                    <span className="text-stone-600 mt-0.5 block">
                      Podés tocar cualquier espacio de la estantería para consultar su información.
                    </span>
                  </div>
                )}
              </div>

              {!compacto && (
                <div className="pt-3 border-t border-[#E4E2DD] text-[11px] text-stone-600">
                  Recordá: números impares a la izquierda (Almacén Seco{' '}
                  <strong className="font-sans font-bold text-tinta">AMU</strong>) y pares
                  a la derecha (Cámara de Frío{' '}
                  <strong className="font-sans font-bold text-tinta">PKC</strong>).
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ==================================================================
           VISTA B: CORTE DE PASILLO E INCLINACIÓN / LADO IMPAR VS PAR
           ================================================================== */
        <div className="card p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="eyebrow text-stone-500 block">
                CORTE TRANSVERSAL DE PASILLO (DISTRIBUCIÓN IMPAR / PAR)
              </span>
              <h3 className="text-[18px] font-bold text-tinta mt-1">
                Orientación del Operador dentro del Pasillo {coord.pasillo}
              </h3>
            </div>
            <span className="px-3 py-1 rounded-[7px] bg-[#ECF4CE] text-[#243016] text-[12px] font-semibold tabular-nums">
              Activa: {coord.codigoCompleto}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch bg-[#EFECE6] p-4 sm:p-5 rounded-[14px] border border-[#E4E2DD]">
            {/* Rack Izquierdo: Lado Impar (AMU) */}
            <div
              className={`rounded-[12px] p-4 border-2 transition-colors flex flex-col justify-between bg-white ${
                coord.sector === 'AMU'
                  ? 'border-[#6E8B14]'
                  : 'border-[#E4E2DD]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="eyebrow text-[#6E8B14]">LADO IZQUIERDO</span>
                  <span className="px-2 py-0.5 rounded-[5px] bg-[#0E1210] text-white font-sans tabular-nums text-[11px] font-semibold">
                    IMPAR (001, 003, 005)
                  </span>
                </div>
                <h4 className="text-[17px] font-bold text-tinta mt-2">
                  Almacén Afuera (AMU)
                </h4>
                <p className="text-[12px] text-stone-600 mt-1">
                  Estanterías de mercadería seca y acondicionamiento general.
                </p>
              </div>

              <div className="my-4 space-y-1.5">
                {[5, 3, 1].map((niv) => (
                  <button
                    key={niv}
                    type="button"
                    onClick={() =>
                      setUbicacionActiva(
                        `AMU-001-021-${String(niv).padStart(3, '0')}`
                      )
                    }
                    className={`w-full p-2.5 rounded-[8px] text-[12px] flex items-center justify-between border cursor-pointer ${
                      coord.sector === 'AMU' && coord.nivelAltura === niv
                        ? 'bg-[#6E8B14] text-white border-[#556D10] font-semibold'
                        : 'bg-[#EFECE6] text-tinta border-[#E4E2DD] hover:border-[#CFCBC2]'
                    }`}
                  >
                    <span className="font-sans font-medium">Nivel 0{niv}</span>
                    <span className="font-sans font-semibold tabular-nums text-[11px]">AMU-001-021-00{niv}</span>
                  </button>
                ))}
              </div>

              <span className="text-[11px] text-stone-500 block">
                Tocá un nivel para ver su posición
              </span>
            </div>

            {/* Centro: Corredor de Apilador / Order Picker */}
            <div className="rounded-[12px] bg-[#0E1210] text-white p-4 flex flex-col items-center justify-between text-center border border-[#1F2421]">
              <span className="eyebrow text-[#B4D927]">
                PASILLO CENTRAL {coord.pasillo}
              </span>

              <div className="my-4 w-full max-w-[180px] space-y-2">
                <div className="p-3 rounded-[10px] bg-[#1F2421] border border-[#353734] space-y-1">
                  <SittoIcon
                    name="ubicacion"
                    className="w-5 h-5 text-[#B4D927] mx-auto"
                  />
                  <p className="text-[13px] font-semibold">
                    Torre de Elevación
                  </p>
                  <p className="text-[11px] text-stone-300">
                    Apunta hacia{' '}
                    <strong className="text-[#B4D927]">
                      {coord.sector === 'AMU'
                        ? 'Izquierda (AMU)'
                        : 'Derecha (PKC)'}
                    </strong>{' '}
                    (Altura Nivel {coord.nivelAltura})
                  </p>
                </div>

                <div className="flex items-center justify-between text-[11px] font-sans text-[#B4D927] px-2 font-semibold">
                  <span>IMPAR (IZQ)</span>
                  <span>PAR (DER)</span>
                </div>
              </div>

              <div className="w-full pt-2.5 border-t border-[#1F2421] text-[11px] text-stone-300">
                Suelo nivelado de pasillo operativo
              </div>
            </div>

            {/* Rack Derecho: Lado Par (PKC) */}
            <div
              className={`rounded-[12px] p-4 border-2 transition-colors flex flex-col justify-between bg-white ${
                coord.sector === 'PKC'
                  ? 'border-[#6E8B14]'
                  : 'border-[#E4E2DD]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="eyebrow text-[#243016]">LADO DERECHO</span>
                  <span className="px-2 py-0.5 rounded-[5px] bg-[#243016] text-white font-sans tabular-nums text-[11px] font-semibold">
                    PAR (002, 004, 006)
                  </span>
                </div>
                <h4 className="text-[17px] font-bold text-tinta mt-2">
                  Cámara de Frío (PKC)
                </h4>
                <p className="text-[12px] text-stone-600 mt-1">
                  Estanterías refrigeradas 2°C–8°C con posiciones pares.
                </p>
              </div>

              <div className="my-4 space-y-1.5">
                {[6, 4, 2].map((niv) => (
                  <button
                    key={niv}
                    type="button"
                    onClick={() =>
                      setUbicacionActiva(
                        `PKC-001-065-${String(niv).padStart(3, '0')}`
                      )
                    }
                    className={`w-full p-2.5 rounded-[8px] text-[12px] flex items-center justify-between border cursor-pointer ${
                      coord.sector === 'PKC' &&
                      parseInt(coord.posicion, 10) === niv
                        ? 'bg-[#243016] text-white border-[#0E1210] font-semibold'
                        : 'bg-[#EFECE6] text-tinta border-[#E4E2DD] hover:border-[#CFCBC2]'
                    }`}
                  >
                    <span className="font-sans font-medium">Posición 00{niv}</span>
                    <span className="font-sans font-semibold tabular-nums text-[11px]">PKC-001-065-00{niv}</span>
                  </button>
                ))}
              </div>

              <span className="text-[11px] text-stone-500 block">
                Tocá un nivel para ver su posición
              </span>
            </div>
          </div>
        </div>
      )}
      {/* Mensaje de Referencia Educativa para personal nuevo o no-técnico */}
      <div className="card p-3.5 sm:p-4 bg-[#EFECE6] border border-[#E4E2DD] flex items-start gap-3">
        <div className="w-8 h-8 rounded-[8px] bg-white border border-[#E4E2DD] flex items-center justify-center shrink-0 mt-0.5 text-[#6E8B14]">
          <SittoIcon name="ubicacion" className="w-4 h-4" />
        </div>
        <div>
          <h4 className="text-[13px] font-semibold text-tinta">
            Guía rápida de ayuda para el equipo
          </h4>
          <p className="text-[12px] text-stone-600 mt-0.5 leading-relaxed">
            Esta guía te ayuda a orientarte en los pasillos y ubicar mercadería fácilmente. Podés consultarla en cualquier momento desde tu teléfono o la computadora sin interrumpir tu trabajo.
          </p>
        </div>
      </div>
    </div>
  );
}
