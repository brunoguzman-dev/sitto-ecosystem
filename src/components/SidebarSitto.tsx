'use client';

import React, { useState, useEffect } from 'react';
import { useSittoOpsStore, VistaSitto } from '@/store/useSittoOpsStore';
import { SittoLogo } from '@/components/brand/SittoLogo';
import { SittoIcon, IconName } from '@/components/brand/SittoIcon';
import { abrirInstaladorApp } from '@/components/PwaRegistrar';
import { ModalCambioRol } from '@/components/common/ModalCambioRol';
import { NotificacionesDrawer } from '@/components/common/NotificacionesDrawer';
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
    operadorId,
    miembros,
    tareas,
    notificaciones,
    dispararNotificacionPrueba,
  } = useSittoOpsStore();

  const [modalRolAbierto, setModalRolAbierto] = useState(false);
  const [drawerNotifAbierto, setDrawerNotifAbierto] = useState(false);
  const [redNavegador, setRedNavegador] = useState(true);
  const [simularCámaraSinSeñal, setSimularCámaraSinSeñal] = useState(false);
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

  const estaEnLinea = redNavegador && !simularCámaraSinSeñal;
  const bloqueadasCount = tareas.filter((t) => t.estado === 'BLOQUEADA').length;
  const palletizadoCount = tareas.filter(
    (t) =>
      (t.zona === 'ZONA_PACKAGING' || t.tipo === 'UBICACION_PALLET') &&
      (t.estado === 'EN_EJECUCION' || t.estado === 'PENDIENTE')
  ).length;

  const noLeidas = notificaciones.filter((n) => !n.leida);
  const hayCriticaNoLeida = noLeidas.some((n) => n.nivel === 'CRITICA_VINO');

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

      {/* Modales y Drawers compartidos */}
      <ModalCambioRol
        abierto={modalRolAbierto}
        onClose={() => setModalRolAbierto(false)}
        onOpenNuevaTarea={onOpenNuevaTarea}
        onOpenReporteOsvaldo={onOpenReporteOsvaldo}
      />

      <NotificacionesDrawer
        abierto={drawerNotifAbierto}
        onClose={() => setDrawerNotifAbierto(false)}
      />
    </>
  );
}
