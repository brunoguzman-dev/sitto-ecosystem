'use client';

import React, { useState, useEffect } from 'react';
import { useSittoOpsStore, VistaSitto } from '@/store/useSittoOpsStore';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { SittoIcon, IconName } from '@/components/brand/SittoIcon';
import { DestinatarioNotificacion } from '@/types/sitto-ops';
import { abrirInstaladorApp } from '@/components/PwaRegistrar';
import {
  obtenerEstadoPermisoNotificacion,
  solicitarPermisoNotificacion,
  EstadoPermisoNotificacion,
} from '@/lib/dispositivo-notificaciones';

interface SidebarSittoProps {
  onOpenNuevaTarea?: () => void;
  onOpenNube?: () => void;
  onOpenReporteOsvaldo?: () => void;
}

export function SidebarSitto({
  onOpenNuevaTarea,
  onOpenNube,
  onOpenReporteOsvaldo,
}: SidebarSittoProps) {
  const {
    vista,
    setVista,
    liderId,
    setLider,
    operadorId,
    irATerminalOperador,
    miembros,
    tareas,
    notificaciones,
    marcarNotificacionLeida,
    marcarTodasNotificacionesLeidas,
    navegarDesdeNotificacion,
    dispararNotificacionPrueba,
    resetearDemo,
  } = useSittoOpsStore();

  const [modalRolAbierto, setModalRolAbierto] = useState(false);
  const [drawerNotifAbierto, setDrawerNotifAbierto] = useState(false);
  const [filtroNotif, setFiltroNotif] = useState<DestinatarioNotificacion | 'TODAS'>('TODAS');
  const [redNavegador, setRedNavegador] = useState(true);
  const [permisoNotif, setPermisoNotif] = useState<EstadoPermisoNotificacion>('default');

  useEffect(() => {
    setPermisoNotif(obtenerEstadoPermisoNotificacion());
  }, []);

  const handleActivarNotificaciones = async () => {
    const concedido = await solicitarPermisoNotificacion();
    setPermisoNotif(obtenerEstadoPermisoNotificacion());
    if (concedido) {
      await dispararNotificacionPrueba();
    }
  };
  const [simularCámaraSinSeñal, setSimularCámaraSinSeñal] = useState(false);

  useEffect(() => {
    setRedNavegador(navigator.onLine);
    const on = () => setRedNavegador(true);
    const off = () => setRedNavegador(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  // Cerrar modales con tecla Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalRolAbierto(false);
        setDrawerNotifAbierto(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const estaEnLinea = redNavegador && !simularCámaraSinSeñal;
  const bloqueadasCount = tareas.filter((t) => t.estado === 'BLOQUEADA').length;
  const palletizadoCount = tareas.filter(
    (t) =>
      (t.zona === 'ZONA_PACKAGING' || t.tipo === 'UBICACION_PALLET') &&
      (t.estado === 'EN_EJECUCION' || t.estado === 'PENDIENTE')
  ).length;

  const noLeidas = notificaciones.filter((n) => !n.leida);
  const hayCriticaNoLeida = noLeidas.some((n) => n.nivel === 'CRITICA_VINO');

  const notificacionesFiltradas = notificaciones.filter((n) => {
    if (filtroNotif === 'TODAS') return true;
    return n.destinatario === filtroNotif;
  });

  const operadores = miembros.filter((m) => m.rol === 'OPERADOR_ROCHE');
  const lideres = miembros.filter(
    (m) => m.rol === 'LIDER_EQUIPO' || m.rol === 'COLIDER_PISO'
  );

  const actorActual =
    vista === 'TORRE'
      ? miembros.find((m) => m.id === liderId) ?? miembros[0]
      : vista === 'PISO'
      ? miembros.find((m) => m.id === operadorId) ?? operadores[0]
      : miembros.find((m) => m.id === liderId) ?? miembros[0];

  const rolEtiquetaCorta =
    actorActual.rol === 'LIDER_EQUIPO'
      ? 'Supervisión'
      : actorActual.rol === 'COLIDER_PISO'
      ? 'Coordinación'
      : 'Operador';

  const menuItems: {
    id: VistaSitto;
    label: string;
    sublabel: string;
    icono: IconName;
    badge?: number;
    badgeVariant?: 'neutral' | 'alerta';
  }[] = [
    {
      id: 'TORRE',
      label: 'Tablero y Tareas',
      sublabel: 'Control de equipo',
      icono: 'encuentro',
      badge: bloqueadasCount > 0 ? bloqueadasCount : undefined,
      badgeVariant: 'alerta',
    },
    {
      id: 'PISO',
      label: 'Mis Tareas',
      sublabel: 'Para el trabajador',
      icono: 'foco',
    },
    {
      id: 'PACKAGING',
      label: 'Lugares y Guardado',
      sublabel: 'Mapa y estanterías',
      icono: 'ubicacion',
      badge: palletizadoCount > 0 ? palletizadoCount : undefined,
      badgeVariant: 'neutral',
    },
    {
      id: 'DATOS',
      label: 'Presupuesto y Resultados',
      sublabel: 'Horas y metas del día',
      icono: 'afluencia',
    },
  ];

  return (
    <>
      {/* 
        ASIDE PRINCIPAL FIJO A LA IZQUIERDA
        - Ancho óptimo: w-60 (240px) para máxima compatibilidad sin recortar el Kanban
        - Altura 100vh compacta sin scroll vertical innecesario
      */}
      <aside
        aria-label="Navegación lateral de escritorio"
        className="hidden lg:flex fixed top-0 left-0 h-screen w-60 bg-white border-r border-[#E4E2DD] flex-col justify-between p-3.5 z-30 select-none"
      >
        {/* BLOQUE SUPERIOR: Marca + Menú + Sistema */}
        <div className="space-y-4">
          {/* 1. Logotipo oficial Sitto Web */}
          <div className="pb-1">
            <button
              type="button"
              onClick={() => setVista('TORRE')}
              className="flex items-center cursor-pointer focus:outline-none p-0.5"
              title="Ir al Tablero Principal Sitto"
            >
              <SittoLogo variant="color" className="h-7 w-auto" />
            </button>
          </div>

          {/* 2. Menú de Vistas (Bento SaaS Layout) */}
          <div className="space-y-1.5">
            <span className="eyebrow text-stone-500 px-2 block">
              MENÚ PRINCIPAL
            </span>

            <nav className="space-y-1">
              {menuItems.map((item) => {
                const active = vista === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setVista(item.id)}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[10px] text-[12px] transition-colors cursor-pointer text-left group border ${
                      active
                        ? 'bg-[#0E1210] text-white border-[#0E1210] font-semibold shadow-2xs'
                        : 'bg-white text-stone-700 border-transparent hover:text-tinta hover:bg-[#EFECE6] hover:border-[#E4E2DD] font-medium'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-6 h-6 rounded-[6px] flex items-center justify-center shrink-0 transition-colors ${
                          active
                            ? 'bg-[#1F2421] text-[#B4D927]'
                            : 'bg-[#EFECE6] text-stone-600 group-hover:bg-[#E4E2DD] group-hover:text-tinta'
                        }`}
                      >
                        <SittoIcon name={item.icono} className="w-3.5 h-3.5" />
                      </div>
                      <div className="truncate leading-tight">
                        <span className="block font-semibold truncate">{item.label}</span>
                        <span
                          className={`text-[10px] block truncate mt-0.5 ${
                            active ? 'text-stone-300' : 'text-stone-500 group-hover:text-stone-700'
                          }`}
                        >
                          {item.sublabel}
                        </span>
                      </div>
                    </div>

                    {item.badge !== undefined && (
                      <span
                        className={`w-5 h-5 rounded-[5px] text-[10px] font-bold tabular-nums flex items-center justify-center shrink-0 ${
                          item.badgeVariant === 'alerta'
                            ? 'bg-[#8C2435] text-white shadow-2xs'
                            : active
                            ? 'bg-[#1F2421] text-stone-200 border border-[#353734]'
                            : 'bg-[#EFECE6] text-stone-700 border border-[#E4E2DD]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* 3. Control y Estado del Sistema */}
          <div className="space-y-1.5 pt-3 border-t border-[#E4E2DD]">
            <span className="eyebrow text-stone-500 px-2 block">
              AVISOS Y ESTADO
            </span>

            {/* Avisos del Equipo */}
            <button
              type="button"
              onClick={() => setDrawerNotifAbierto(true)}
              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[10px] text-[12px] transition-colors cursor-pointer text-left group border ${
                drawerNotifAbierto
                  ? 'bg-[#0E1210] text-white border-[#0E1210] font-semibold shadow-2xs'
                  : 'bg-white text-stone-700 border-transparent hover:text-tinta hover:bg-[#EFECE6] hover:border-[#E4E2DD] font-medium'
              }`}
            >
              <div className="flex items-center gap-2">
                <SittoIcon
                  name="alerta"
                  className={`w-3.5 h-3.5 ${
                    hayCriticaNoLeida ? 'text-[#B42318]' : 'text-stone-500 group-hover:text-tinta'
                  }`}
                />
                <span className="font-semibold">Avisos del equipo</span>
              </div>
              {noLeidas.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold tabular-nums ${
                    hayCriticaNoLeida
                      ? 'bg-[#0E1210] text-[#FF5C5C] border border-[#7A1C1C]'
                      : 'bg-[#0E1210] text-stone-200 border border-[#353734]'
                  }`}
                >
                  {noLeidas.length}
                </span>
              )}
            </button>

            {/* Estado de conexión */}
            <button
              type="button"
              onClick={() => setSimularCámaraSinSeñal(!simularCámaraSinSeñal)}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-[10px] text-[12px] bg-white text-stone-700 border border-transparent hover:text-tinta hover:bg-[#EFECE6] hover:border-[#E4E2DD] transition-colors cursor-pointer"
              title="Tocar para probar modo sin conexión (los cambios se guardan siempre)"
            >
              <span className="font-medium">Conexión</span>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-[5px] tabular-nums ${
                  estaEnLinea
                    ? 'bg-[#EFECE6] text-stone-700 border border-[#E4E2DD]'
                    : 'bg-[#0E1210] text-[#FF5C5C] border border-[#7A1C1C]'
                }`}
              >
                {estaEnLinea ? 'Conectado' : 'Sin conexión'}
              </span>
            </button>

            {/* Notificaciones del Dispositivo (Celular / PC / Tablet) */}
            <button
              type="button"
              onClick={handleActivarNotificaciones}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-[10px] text-[12px] bg-white text-stone-700 border border-transparent hover:text-tinta hover:bg-[#EFECE6] hover:border-[#E4E2DD] transition-colors cursor-pointer group"
              title="Recibir avisos de supervisión y tareas en el panel de notificaciones del dispositivo"
            >
              <div className="flex items-center gap-2 min-w-0">
                <SittoIcon
                  name="alerta"
                  className={`w-3.5 h-3.5 shrink-0 ${
                    permisoNotif === 'granted' ? 'text-[#6E8B14]' : 'text-stone-500 group-hover:text-tinta'
                  }`}
                />
                <span className="font-medium truncate">Avisos del cel/PC</span>
              </div>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-[5px] tabular-nums shrink-0 ${
                  permisoNotif === 'granted'
                    ? 'bg-[#ECF4CE] text-[#243016] border border-[#D8E99D]'
                    : permisoNotif === 'denied'
                    ? 'bg-[#FEF3F2] text-[#B42318] border border-[#FDA29B]'
                    : 'bg-[#EFECE6] text-stone-700 border border-[#E4E2DD]'
                }`}
              >
                {permisoNotif === 'granted'
                  ? 'Activas'
                  : permisoNotif === 'denied'
                  ? 'Bloqueadas'
                  : 'Activar'}
              </span>
            </button>

            {/* Botón Descargar App (Celulares, Tablets y PC/Notebooks) */}
            <button
              type="button"
              onClick={abrirInstaladorApp}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-[10px] text-[12px] bg-[#F7FAEB] text-[#243016] border border-[#D8E99D] hover:bg-[#ECF4CE] transition-colors cursor-pointer"
              title="Descargar e instalar Sitto Ops en Celular, Tablet o Computadora"
            >
              <div className="flex items-center gap-2 min-w-0">
                <SittoIcon name="rapido" className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" />
                <span className="font-bold truncate">Descargar App</span>
              </div>
              <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded-[4px] bg-white text-[#6E8B14] border border-[#D8E99D] shrink-0">
                PC · Móvil
              </span>
            </button>
          </div>
        </div>

        {/* BLOQUE INFERIOR: Botón de Acción + Tarjeta de Perfil */}
        <div className="space-y-2.5 pt-3 border-t border-[#E4E2DD]">
          <button
            type="button"
            onClick={onOpenNuevaTarea}
            className="w-full min-h-[40px] px-3.5 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-2xs"
            title="Crear o asignar una nueva tarea"
          >
            <SittoIcon name="mas" className="w-3.5 h-3.5 shrink-0" />
            <span>Nueva tarea</span>
          </button>

          {/* Tarjeta de Usuario Actual: Abre el Modal de Selección */}
          <button
            type="button"
            onClick={() => setModalRolAbierto(true)}
            className="w-full p-2.5 rounded-[10px] border border-[#E4E2DD] hover:border-[#CFCBC2] hover:bg-[#E4E2DD] flex items-center justify-between transition-colors cursor-pointer text-left group bg-[#EFECE6]"
            title="Cambiar de usuario"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-[7px] bg-[#0E1210] text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                {actorActual.iniciales}
              </div>
              <div className="min-w-0 leading-tight">
                <span className="text-[12px] font-semibold text-tinta block truncate">
                  {actorActual.nombre}
                </span>
                <span className="text-[10px] text-stone-600 font-medium block truncate mt-0.5">
                  {rolEtiquetaCorta}
                </span>
              </div>
            </div>
            <SittoIcon name="abajo" className="w-3.5 h-3.5 text-stone-500 group-hover:text-tinta transition-colors shrink-0" />
          </button>

          {/* Pie de página con detalles de cuenta */}
          <div className="pt-1 px-1 flex items-center justify-between text-[11px] text-stone-500 font-medium">
            <span className="truncate">Sitto SaaS</span>
            <span className="text-[10px] text-stone-500 shrink-0">Equipos & Tareas</span>
          </div>
        </div>
      </aside>

      {/* =====================================================================
          MODAL CENTRADO: CAMBIAR PERSONA O TERMINAL (Z-INDEX 50)
         ===================================================================== */}
      {modalRolAbierto && (
        <div
          className="fixed inset-0 z-50 bg-[#0E1210]/60 flex items-center justify-center p-4 animate-fade-up"
          onClick={() => setModalRolAbierto(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-[16px] shadow-pop border border-[#E4E2DD] p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E4E2DD] pb-3">
              <div>
                <h3 className="text-[18px] font-bold text-tinta">
                  Cambiar de usuario
                </h3>
                <p className="text-[12px] text-stone-600 mt-0.5">
                  Supervisión WMS y operarios de piso ATL.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalRolAbierto(false)}
                className="w-8 h-8 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] flex items-center justify-center text-stone-600 hover:text-tinta cursor-pointer"
                aria-label="Cerrar selector de usuario"
              >
                <SittoIcon name="cerrar" className="w-4 h-4" />
              </button>
            </div>

            {/* Sección Supervisión y Coordinación */}
            <div className="rounded-[12px] bg-[#0E1210] text-white p-4 space-y-3 border border-[#1F2421]">
              <span className="eyebrow text-[#B4D927] block">
                SUPERVISIÓN Y COORDINACIÓN
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                {lideres.map((sup) => {
                  const sel = vista === 'TORRE' && liderId === sup.id;
                  return (
                    <button
                      key={sup.id}
                      type="button"
                      onClick={() => {
                        setLider(sup.id);
                        setModalRolAbierto(false);
                      }}
                      className={`p-3 rounded-[10px] text-left transition-colors cursor-pointer border ${
                        sel
                          ? 'bg-[#6E8B14] text-white border-[#8FB31A] font-semibold'
                          : 'bg-[#1F2421] hover:bg-[#353734] text-white border-[#353734]'
                      }`}
                    >
                      <span className="text-[13px] font-semibold block leading-tight">
                        {sup.nombre}
                      </span>
                      <span
                        className={`text-[11px] block mt-0.5 ${
                          sel ? 'text-[#ECF4CE]' : 'text-stone-300'
                        }`}
                      >
                        {sup.rol === 'LIDER_EQUIPO' ? 'Supervisora' : 'Coordinadora'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sección Operarios en Piso */}
            <div className="space-y-2.5">
              <span className="eyebrow text-stone-500 block px-0.5">
                OPERADORES DEL EQUIPO
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                {operadores.map((op) => {
                  const sel = vista === 'PISO' && operadorId === op.id;
                  return (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => {
                        irATerminalOperador(op.id);
                        setModalRolAbierto(false);
                      }}
                      className={`p-2.5 rounded-[10px] text-left border transition-colors cursor-pointer ${
                        sel
                          ? 'bg-[#0E1210] text-white border-[#0E1210] font-semibold'
                          : 'bg-[#EFECE6] border-[#E4E2DD] hover:bg-[#E4E2DD] hover:border-[#CFCBC2] text-tinta'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 mb-1">
                        <span
                          className={`w-5 h-5 rounded-[5px] text-[9px] font-bold flex items-center justify-center shrink-0 ${
                            sel ? 'bg-[#1F2421] text-[#B4D927]' : 'bg-[#0E1210] text-white'
                          }`}
                        >
                          {op.iniciales}
                        </span>
                        <span className={`text-[12px] font-semibold block leading-tight truncate ${sel ? 'text-white' : 'text-tinta'}`}>
                          {op.nombre}
                        </span>
                      </div>
                      <span className={`text-[10px] block truncate ${sel ? 'text-stone-300' : 'text-stone-600'}`}>
                        {op.puesto}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Pie del modal */}
            <div className="pt-3 border-t border-[#E4E2DD] flex items-center justify-between text-[12px]">
              <button
                type="button"
                onClick={() => {
                  resetearDemo();
                  setModalRolAbierto(false);
                }}
                className="text-vino hover:underline cursor-pointer font-semibold"
              >
                Restablecer datos de prueba
              </button>
              <span className="text-stone-500 text-[11px]">
                Sitto SaaS
              </span>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          DRAWER LATERAL DERECHO: CENTRO DE AVISOS EN VIVO (OPTIMIZADO PARA ESCRITORIO)
         ===================================================================== */}
      {drawerNotifAbierto && (
        <div
          className="fixed inset-0 z-50 bg-[#0E1210]/60 backdrop-blur-xs flex justify-end animate-fade-up"
          onClick={() => setDrawerNotifAbierto(false)}
        >
          <div
            className="w-full sm:max-w-md lg:max-w-lg xl:max-w-xl h-full bg-white shadow-pop border-l border-[#E4E2DD] p-5 sm:p-6 space-y-4 flex flex-col justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header del Drawer con jerarquía SaaS limpia */}
            <div className="space-y-3.5">
              <div className="flex items-start justify-between border-b border-[#E4E2DD] pb-3.5 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="eyebrow text-stone-500 block">
                      CENTRO DE AVISOS Y DESVÍOS
                    </span>
                    {noLeidas.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-[#FEE4E2] border border-[#FDA29B] text-[#B42318] text-[10px] font-bold tabular-nums">
                        {noLeidas.length} sin leer
                      </span>
                    )}
                  </div>
                  <h3 className="text-[18px] sm:text-[20px] font-bold text-tinta tracking-tight">
                    Avisos del equipo en vivo
                  </h3>
                  <p className="text-[12px] text-stone-600">
                    Desvíos, autorizaciones y comunicación inmediata entre piso y supervisión.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {noLeidas.length > 0 && (
                    <button
                      type="button"
                      onClick={marcarTodasNotificacionesLeidas}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-[#EFECE6] hover:bg-[#E4E2DD] text-[11px] font-semibold text-stone-700 hover:text-tinta cursor-pointer transition-colors"
                      title="Marcar todas las notificaciones como leídas"
                    >
                      <SittoIcon name="confirmar" className="w-3 h-3 text-[#6E8B14]" />
                      <span>Marcar leídos</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDrawerNotifAbierto(false)}
                    className="w-8 h-8 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] flex items-center justify-center text-stone-600 hover:text-tinta cursor-pointer transition-colors"
                    aria-label="Cerrar panel de avisos"
                  >
                    <SittoIcon name="cerrar" className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Filtro rápido por destinatario con conteos individuales */}
              <div className="grid grid-cols-4 gap-1 bg-[#EFECE6] p-1 rounded-[10px] border border-[#E4E2DD]">
                {(
                  [
                    {
                      id: 'TODAS',
                      label: 'Todos',
                      count: notificaciones.length,
                    },
                    {
                      id: 'SUPERVISION',
                      label: 'Supervisión',
                      count: notificaciones.filter((n) => n.destinatario === 'SUPERVISION').length,
                    },
                    {
                      id: 'PISO',
                      label: 'Operadores',
                      count: notificaciones.filter((n) => n.destinatario === 'PISO').length,
                    },
                    {
                      id: 'UBICACION',
                      label: 'Guardado',
                      count: notificaciones.filter((n) => n.destinatario === 'UBICACION').length,
                    },
                  ] as { id: DestinatarioNotificacion | 'TODAS'; label: string; count: number }[]
                ).map((f) => {
                  const active = filtroNotif === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFiltroNotif(f.id)}
                      className={`py-1.5 px-2 rounded-[7px] text-[11px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 truncate ${
                        active
                          ? 'bg-[#0E1210] text-white shadow-2xs'
                          : 'text-stone-600 hover:text-tinta hover:bg-stone-200/50'
                      }`}
                    >
                      <span>{f.label}</span>
                      <span
                        className={`text-[9.5px] font-bold tabular-nums px-1.5 py-0.2 rounded-[4px] ${
                          active
                            ? 'bg-[#1F2421] text-stone-200'
                            : 'bg-white text-stone-600 border border-[#E4E2DD]'
                        }`}
                      >
                        {f.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Lista scrollable de notificaciones en bloques diferenciados y priorizados */}
            <div className="flex-1 overflow-y-auto pr-1 space-y-3.5">
              {notificacionesFiltradas.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <div className="w-10 h-10 rounded-[10px] bg-[#EFECE6] flex items-center justify-center mx-auto text-stone-500">
                    <SittoIcon name="confirmar" className="w-5 h-5 text-[#6E8B14]" />
                  </div>
                  <p className="text-[13px] font-semibold text-tinta">
                    Sin avisos en esta categoría
                  </p>
                  <p className="text-[11px] text-stone-500">
                    Todas las incidencias fueron resueltas o no hay desvíos activos.
                  </p>
                </div>
              ) : (
                notificacionesFiltradas.map((n) => {
                  const esVino = n.nivel === 'CRITICA_VINO';
                  const esOliva = n.nivel === 'OPERATIVA_OLIVA';

                  return (
                    <article
                      key={n.id}
                      className={`rounded-[14px] p-4 sm:p-4.5 space-y-3 transition-colors border shadow-2xs ${
                        n.leida
                          ? 'bg-[#F6F5F0] border-[#E4E2DD] opacity-80'
                          : esVino
                          ? 'bg-[#FFF5F5] border-[#FDA29B] border-l-[5px] border-l-[#B42318]'
                          : esOliva
                          ? 'bg-[#F7FAEB] border-[#D8E99D] border-l-[5px] border-l-[#6E8B14]'
                          : 'bg-white border-[#E4E2DD] border-l-[5px] border-l-[#353734]'
                      }`}
                    >
                      {/* Cabecera del aviso */}
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[6px] text-[10.5px] font-bold uppercase tracking-wider ${
                            n.leida
                              ? 'bg-white text-stone-600 border border-[#E4E2DD]'
                              : esVino
                              ? 'bg-[#B42318] text-white shadow-2xs'
                              : esOliva
                              ? 'bg-[#ECF4CE] text-[#243016] border border-[#8FB31A]'
                              : 'bg-[#EFECE6] text-stone-700 border border-[#E4E2DD]'
                          }`}
                        >
                          <SittoIcon
                            name={esVino ? 'alerta' : esOliva ? 'confirmar' : 'foco'}
                            className="w-3 h-3"
                          />
                          <span>
                            {esVino
                              ? 'Desvío / Prioridad Alta'
                              : esOliva
                              ? 'Respuesta de Supervisión'
                              : 'Aviso General'}
                          </span>
                        </span>
                        <span className="text-[11px] font-sans font-medium text-stone-500 shrink-0 tabular-nums">
                          {new Date(n.ts).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      {/* Título y Mensaje */}
                      <div className="space-y-1.5">
                        <h4
                          className={`text-[15px] font-bold leading-snug tracking-tight ${
                            n.leida ? 'text-stone-700' : 'text-tinta'
                          }`}
                        >
                          {n.titulo}
                        </h4>

                        {/* Si es respuesta de supervisión, bloque destacado para máxima legibilidad */}
                        {esOliva ? (
                          <div className="bg-white rounded-[10px] p-3.5 border border-[#D8E99D] mt-2 space-y-1 shadow-2xs">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#6E8B14] block">
                              Indicación Oficial de Supervisión
                            </span>
                            <p className="text-[13px] sm:text-[14px] font-semibold text-tinta leading-relaxed">
                              &ldquo;{n.mensaje}&rdquo;
                            </p>
                          </div>
                        ) : (
                          <p className="text-[13px] text-stone-700 leading-relaxed font-normal">
                            {n.mensaje}
                          </p>
                        )}
                      </div>

                      {/* Referencias operativas (Pallet + Ubicación) + CTA de acción directa */}
                      <div className="flex items-center justify-between gap-2.5 pt-2 border-t border-[#E4E2DD]/70">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          {n.codigoDocumento && (
                            <span className="px-2 py-0.5 rounded-[5px] bg-[#EFECE6] text-stone-700 border border-[#E4E2DD] font-sans tabular-nums text-[10.5px] font-bold">
                              {n.codigoDocumento}
                            </span>
                          )}
                          {n.nroPallet && (
                            <span className="px-2 py-0.5 rounded-[5px] bg-[#0E1210] text-white font-sans tabular-nums text-[10.5px] font-bold">
                              {n.nroPallet}
                            </span>
                          )}
                          {n.ubicacionWMS && (
                            <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] text-[#243016] border border-[#D8E99D] font-sans tabular-nums text-[10.5px] font-bold">
                              {n.ubicacionWMS}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            marcarNotificacionLeida(n.id);
                            navegarDesdeNotificacion(n);
                            setDrawerNotifAbierto(false);
                          }}
                          className={`min-h-[34px] px-3.5 py-1.5 rounded-[8px] text-[11.5px] font-bold cursor-pointer transition-colors shrink-0 inline-flex items-center justify-center gap-1.5 shadow-2xs whitespace-nowrap ${
                            esVino
                              ? 'bg-[#B42318] hover:bg-[#911d13] text-white'
                              : 'bg-[#6E8B14] hover:bg-[#556D10] text-white'
                          }`}
                        >
                          <span>{n.accionEtiqueta}</span>
                          <span>&rarr;</span>
                        </button>
                      </div>
                    </article>
                  );
                })
              )}
            </div>

            {/* Footer del drawer */}
            <div className="pt-3 border-t border-[#E4E2DD] flex items-center justify-between text-[11px] text-stone-500">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#1F7A4C]" />
                <span>Notificaciones sincronizadas</span>
              </span>
              <button
                type="button"
                onClick={() => setDrawerNotifAbierto(false)}
                className="font-semibold text-stone-700 hover:text-tinta hover:underline cursor-pointer flex items-center gap-1"
              >
                <span>Cerrar panel</span>
                <kbd className="px-1.5 py-0.5 rounded-[4px] bg-[#EFECE6] border border-[#E4E2DD] text-[10px] text-stone-600 font-sans">
                  Esc
                </kbd>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
