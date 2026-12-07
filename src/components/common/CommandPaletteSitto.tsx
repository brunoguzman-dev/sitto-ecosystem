'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ComandoRapidoSitto,
  construirIndiceComandosSitto,
  generarExportacionLedgerUniversal,
  obtenerEmpresasYEquiposDeUsuario,
} from '@/lib/ops-logic';
import {
   useSittoOpsStore,
  vistasPermitidasEnContexto,
} from '@/store/useSittoOpsStore';

export function CommandPaletteSitto() {
  const {
    paletaComandosAbierta,
    setPaletaComandosAbierta,
    empresas,
    equipos,
    empresaLideres,
    empresaMiembros,
    equipoLideres,
    equipoMiembros,
    sesionAuthActiva,
    tareas,
    sesionActiva,
    politicaModalidad,
    ledgerInmutable,
    temaVisual,
    setTemaVisual,
    setVista,
    seleccionarEquipoActivo,
    registrarPausaActivaDescanso,
    iniciarBloqueEnfoqueProtegido,
    ejecutarRolloverSesionPendientes,
  } = useSittoOpsStore();

  const [busqueda, setBusqueda] = useState('');
  const [feedbackCmd, setFeedbackCmd] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletaComandosAbierta(!paletaComandosAbierta);
      } else if (e.key === 'Escape' && paletaComandosAbierta) {
        setPaletaComandosAbierta(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletaComandosAbierta, setPaletaComandosAbierta]);

  const vistasPermitidas = useMemo(
    () => vistasPermitidasEnContexto(useSittoOpsStore.getState()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [paletaComandosAbierta, equipos.length, empresas.length]
  );

  const accesoScope = useMemo(() => {
    if (!sesionAuthActiva?.usuarioId) return { empresas, equipos };
    return obtenerEmpresasYEquiposDeUsuario(sesionAuthActiva.usuarioId, {
      empresas,
      equipos,
      empresaLideres,
      empresaMiembros,
      equipoLideres,
      equipoMiembros,
    });
  }, [
    sesionAuthActiva,
    empresas,
    equipos,
    empresaLideres,
    empresaMiembros,
    equipoLideres,
    equipoMiembros,
  ]);

  const comandos = useMemo(
    () =>
      construirIndiceComandosSitto({
        empresas: accesoScope.empresas,
        equipos: accesoScope.equipos,
        tareas,
        vistasPermitidas,
        busqueda,
      }),
    [accesoScope, tareas, vistasPermitidas, busqueda]
  );

  if (!paletaComandosAbierta) return null;

  const ejecutarComando = (cmd: ComandoRapidoSitto) => {
    if (cmd.vistaDestino) {
      setVista(cmd.vistaDestino);
      setPaletaComandosAbierta(false);
      return;
    }
    if (cmd.equipoId) {
      seleccionarEquipoActivo(cmd.equipoId);
      setPaletaComandosAbierta(false);
      return;
    }
    if (cmd.tareaId) {
      setVista('CHATS');
      setPaletaComandosAbierta(false);
      return;
    }
    if (cmd.accionId === 'TOGGLE_DARK_MODE') {
      setTemaVisual(temaVisual === 'OSCURO' ? 'CLARO' : 'OSCURO');
      setPaletaComandosAbierta(false);
      return;
    }
    if (cmd.accionId === 'ENFOQUE_PROTEGIDO_50M') {
      iniciarBloqueEnfoqueProtegido(50);
      setPaletaComandosAbierta(false);
      return;
    }
    if (cmd.accionId === 'PAUSA_ACTIVA_5H') {
      registrarPausaActivaDescanso();
      setPaletaComandosAbierta(false);
      return;
    }
    if (cmd.accionId === 'ROLLOVER_PENDIENTES') {
      const res = ejecutarRolloverSesionPendientes();
      setFeedbackCmd(
        res.ok
          ? `✓ ${res.movidasCount} tarea(s) transferidas a ${res.destinoTitulo}`
          : 'No hay tareas pendientes o bloqueadas para arrastrar.'
      );
      return;
    }
    if (cmd.accionId === 'EXPORTAR_LEDGER_CSV') {
      const exp = generarExportacionLedgerUniversal({
        empresaNombre: politicaModalidad.organizacionNombre || 'Sitto ORG',
        equipoNombre: politicaModalidad.nombreEquipo || 'Equipo',
        sesionActiva,
        tareas,
        ledgerInmutable,
      });
      if (typeof window !== 'undefined') {
        const blob = new Blob([exp.csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `sitto-diario-contable-${Date.now()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      }
      setFeedbackCmd(`✓ Exportadas ${exp.filas.length} filas en formato CSV Contable.`);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Paleta rápida de comandos Sitto (Cmd+K)"
      className="fixed inset-0 z-50 bg-[#0E1210]/60 flex items-start justify-center pt-16 px-4"
      onClick={() => setPaletaComandosAbierta(false)}
    >
      <div
        className="w-full max-w-xl rounded-[18px] bg-white border border-[#E4E2DD] shadow-pop overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-3.5 border-b border-[#E4E2DD] flex items-center gap-2.5 bg-[#FAF9F6]">
          <span className="px-2 py-0.5 rounded-[6px] bg-[#0E1210] text-[#B4D927] text-[10.5px] font-mono font-bold">
            ⌘K
          </span>
          <input
            type="text"
            autoFocus
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar empresa, equipo, tarea, vista o acción rápida..."
            className="flex-1 bg-transparent text-[13.5px] font-medium text-tinta focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setPaletaComandosAbierta(false)}
            className="px-2 py-1 rounded-[6px] text-[11px] font-bold text-stone-500 hover:bg-[#EFECE6] cursor-pointer"
          >
            ESC
          </button>
        </div>

        {feedbackCmd && (
          <div className="px-4 py-2 bg-[#F7FAEB] border-b border-[#C5DE7A] text-[12px] font-bold text-[#243016]">
            {feedbackCmd}
          </div>
        )}

        <div className="max-h-[360px] overflow-y-auto p-2 space-y-1">
          {comandos.length === 0 ? (
            <p className="text-[12.5px] text-stone-500 text-center py-6">
              Sin resultados para &ldquo;{busqueda}&rdquo;.
            </p>
          ) : (
            comandos.map((cmd) => (
              <button
                key={cmd.id}
                type="button"
                onClick={() => ejecutarComando(cmd)}
                className="w-full p-2.5 rounded-[10px] hover:bg-[#F4F2ED] flex items-center justify-between gap-3 text-left cursor-pointer transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded-[4px] bg-[#EFECE6] text-stone-700 text-[9.5px] font-bold uppercase">
                      {cmd.categoria}
                    </span>
                    <span className="text-[13px] font-bold text-tinta truncate">
                      {cmd.titulo}
                    </span>
                  </div>
                  <span className="text-[11px] text-stone-500 block truncate mt-0.5">
                    {cmd.subtitulo}
                  </span>
                </div>
                {cmd.atajo && (
                  <span className="px-2 py-0.5 rounded-[5px] border border-[#E4E2DD] bg-white text-[10px] font-mono font-bold text-stone-600 shrink-0">
                    {cmd.atajo}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
