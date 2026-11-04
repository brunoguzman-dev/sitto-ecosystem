'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { SittoIcon } from '@/components/brand/SittoIcon';
import { SittoCelda, SittoLogo } from '@/components/brand/SittoLogo';
import { useSittoOpsStore, VistaSitto } from '@/store/useSittoOpsStore';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export type DispositivoInstalacion = 'CELULAR' | 'TABLET' | 'COMPUTADORA';

/**
 * Función global para abrir el Centro de Descarga e Instalación de la App
 * desde cualquier componente (Sidebar, Header, etc.).
 * Si el navegador soporta instalación directa nativa, dispara el prompt con 1 solo toque.
 */
export function abrirInstaladorApp() {
  if (typeof window !== 'undefined') {
    const promptEvent = (window as any).__sittoInstallPrompt;
    if (promptEvent && typeof promptEvent.prompt === 'function') {
      promptEvent
        .prompt()
        .then((res: any) => {
          if (res && res.outcome === 'accepted') {
            (window as any).__sittoInstallPrompt = null;
          }
        })
        .catch(() => {
          window.dispatchEvent(new CustomEvent('sitto:open-install'));
        });
      return;
    }
    window.dispatchEvent(new CustomEvent('sitto:open-install'));
  }
}

export function PwaRegistrar() {
  const { setVista } = useSittoOpsStore();

  const [mounted, setMounted] = useState(false);
  const [offline, setOffline] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [instalada, setInstalada] = useState(false);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [bannerCerrado, setBannerCerrado] = useState(false);
  const [dispositivoTab, setDispositivoTab] =
    useState<DispositivoInstalacion>('COMPUTADORA');
  const [esAppleSafari, setEsAppleSafari] = useState(false);
  const [mensajeInstalacion, setMensajeInstalacion] = useState<string | null>(
    null
  );
  const [enlaceCopiado, setEnlaceCopiado] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
    if (typeof window === 'undefined') return;

    // 1. Detectar si ya corre instalada en modo standalone (App nativa)
    const checkStandalone = () => {
      const isStandalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone ===
          true;
      setInstalada(isStandalone);
    };
    checkStandalone();

    const mql = window.matchMedia('(display-mode: standalone)');
    const onMqlChange = () => checkStandalone();
    mql.addEventListener?.('change', onMqlChange);

    // 2. Detectar tipo de dispositivo para preseleccionar la pestaña adecuada
    const ua = window.navigator.userAgent.toLowerCase();
    const isIpad =
      /ipad/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isTablet =
      isIpad || (/android/.test(ua) && !/mobile/.test(ua)) || /tablet/.test(ua);
    const isMobile =
      !isTablet && (/iphone|ipod|android.*mobile|windows phone/.test(ua) || window.innerWidth < 768);

    if (isMobile) {
      setDispositivoTab('CELULAR');
    } else if (isTablet) {
      setDispositivoTab('TABLET');
    } else {
      setDispositivoTab('COMPUTADORA');
    }

    const isSafari =
      /safari/.test(ua) && !/chrome|chromium|crios|edg|opr/.test(ua);
    setEsAppleSafari(isSafari || /iphone|ipad|ipod/.test(ua));

    // 3. Registrar Service Worker
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          console.info('[PWA] Service Worker activo:', reg.scope);
        })
        .catch((err) => {
          console.warn('[PWA] Error registrando Service Worker:', err);
        });
    }

    // 4. Capturar evento nativo de instalación desde window.__sittoInstallPrompt o evento
    if (typeof window !== 'undefined' && (window as any).__sittoInstallPrompt) {
      setDeferredPrompt((window as any).__sittoInstallPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleInstallReady = () => {
      if (typeof window !== 'undefined' && (window as any).__sittoInstallPrompt) {
        setDeferredPrompt((window as any).__sittoInstallPrompt);
      }
    };

    const handleAppInstalled = () => {
      setInstalada(true);
      setDeferredPrompt(null);
      setMensajeInstalacion(
        '¡Aplicación Sitto instalada con éxito en tu dispositivo!'
      );
    };

    const handleOpenModal = () => {
      setModalAbierto(true);
      setMensajeInstalacion(null);
    };

    try {
      if (localStorage.getItem('sitto-pwa-dismissed') === 'true') {
        setBannerCerrado(true);
      }
    } catch {}

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('sitto:install-ready', handleInstallReady);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('sitto:open-install', handleOpenModal);

    // 5. Monitorear estado de conexión
    const handleOnline = () => setOffline(false);
    const handleOffline = () => setOffline(true);
    setOffline(!navigator.onLine);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      mql.removeEventListener?.('change', onMqlChange);
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('sitto:open-install', handleOpenModal);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleInstalarNativo = useCallback(async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setInstalada(true);
          setDeferredPrompt(null);
          setMensajeInstalacion(
            '¡Descarga completada! Ya podés abrir Sitto Ops desde tu pantalla de inicio o escritorio.'
          );
        }
      } catch {
        setMensajeInstalacion(
          'Seguí los pasos de tu navegador aquí abajo para fijar la app en 2 toques.'
        );
      }
    } else {
      setMensajeInstalacion(
        'Tu navegador permite instalar la app directamente desde su menú siguiendo los 2 pasos indicados abajo.'
      );
    }
  }, [deferredPrompt]);

  const copiarEnlaceVista = (vista: VistaSitto, etiqueta: string) => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/?vista=${vista}`;
    navigator.clipboard?.writeText(url);
    setEnlaceCopiado(etiqueta);
    setTimeout(() => setEnlaceCopiado(null), 2500);
  };

  if (!mounted) return null;

  return (
    <>
      {/* 1. Píldora flotante en móvil/tablet para invitar a descargar la app si aún no está instalada */}
      {!instalada && !bannerCerrado && !offline && (
        <div className="md:hidden fixed bottom-[76px] inset-x-3 z-30 rounded-[12px] bg-[#0E1210] text-white border border-[#243016] p-2.5 px-3 shadow-lg flex items-center justify-between gap-2 animate-fade-up">
          <button
            type="button"
            onClick={() => setModalAbierto(true)}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer flex-1"
          >
            <SittoCelda
              tone="tinta"
              className="w-6 h-6 rounded-[6px] shrink-0 border border-stone-800"
              style={{ width: '24px', height: '24px' }}
            />
            <div className="min-w-0 leading-tight">
              <span className="text-[12px] font-bold text-white block truncate">
                Descargar Sitto en este equipo
              </span>
              <span className="text-[10px] text-[#B4D927] font-medium block truncate">
                Funciona sin internet en Cámara de Frío
              </span>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (deferredPrompt) {
                  handleInstalarNativo();
                } else {
                  setModalAbierto(true);
                }
              }}
              className="px-2.5 py-1 rounded-[7px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[11px] font-bold cursor-pointer transition-colors"
            >
              Instalar
            </button>
            <button
              type="button"
              onClick={() => {
                setBannerCerrado(true);
                try {
                  localStorage.setItem('sitto-pwa-dismissed', 'true');
                } catch {}
              }}
              aria-label="Cerrar sugerencia de descarga"
              className="p-1 text-stone-400 hover:text-white cursor-pointer"
            >
              <SittoIcon name="cerrar" className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 2. Aviso flotante de Modo Sin Señal (Cámara de Frío) */}
      {offline && (
        <aside
          aria-label="Estado de conexión en almacén"
          className="fixed bottom-[76px] md:bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-md w-[92%] sm:w-auto px-4 py-2.5 rounded-[12px] bg-[#0E1210] border border-[#243016] text-white shadow-xl flex items-center justify-between gap-3 animate-fade-up"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#B4D927] shrink-0" />
            <p className="text-[12px] sm:text-[13px] font-medium leading-tight">
              <span className="font-bold text-[#B4D927]">
                Modo Cámara de Frío (Sin señal):
              </span>{' '}
              Tus acciones se guardan en el dispositivo.
            </p>
          </div>
          <span className="px-2 py-0.5 rounded-[5px] bg-[#243016] border border-[#3B4D1F] text-[10px] font-bold text-[#B4D927] uppercase tracking-wider shrink-0">
            Offline OK
          </span>
        </aside>
      )}

      {/* 3. Modal / Centro de Descarga e Instalación Multiplataforma */}
      {modalAbierto && (
        <div
          className="fixed inset-0 z-50 bg-[#0E1210]/75 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-pwa-install-title"
          onClick={() => setModalAbierto(false)}
        >
          <div
            className="w-full max-w-xl rounded-t-[22px] sm:rounded-[18px] bg-white border border-[#E4E2DD] shadow-pop p-5 sm:p-6 space-y-5 animate-fade-up max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera */}
            <div className="flex items-start justify-between gap-3 border-b border-[#E4E2DD] pb-4">
              <div className="flex items-center gap-3">
                <SittoCelda
                  tone="tinta"
                  className="w-10 h-10 rounded-[10px] shrink-0 shadow-2xs border border-[#E4E2DD]"
                  style={{ width: '40px', height: '40px' }}
                />
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="eyebrow text-[#6E8B14]">
                      APP DESCARGABLE (PWA OFFLINE)
                    </span>
                    {instalada && (
                      <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] border border-[#8FB31A] text-[#243016] text-[10px] font-bold">
                        ✓ Instalada en este equipo
                      </span>
                    )}
                  </div>
                  <h2
                    id="modal-pwa-install-title"
                    className="text-[19px] sm:text-[21px] font-bold text-tinta tracking-tight mt-0.5"
                  >
                    Descargar Sitto en tu dispositivo
                  </h2>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setModalAbierto(false)}
                className="w-8 h-8 rounded-[8px] bg-[#EFECE6] hover:bg-[#E4E2DD] flex items-center justify-center text-stone-600 hover:text-tinta cursor-pointer shrink-0"
                aria-label="Cerrar ventana de descarga"
              >
                <SittoIcon name="cerrar" className="w-4 h-4" />
              </button>
            </div>

            {/* Bloque Principal de Instalación en 1-Clic */}
            <div className="p-4 rounded-[14px] bg-[#0E1210] text-white space-y-3 border border-[#1F2421]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <SittoLogo variant="inverso" className="h-5 w-auto" />
                    <span className="px-2 py-0.5 rounded-[5px] bg-[#243016] text-[#B4D927] text-[10px] font-bold uppercase tracking-wider">
                      Versión 2.0
                    </span>
                  </div>
                  <p className="text-[12px] text-stone-300 leading-snug">
                    Funciona a pantalla completa sin navegador, guarda datos sin señal en
                    Cámara de Frío (2°C-8°C) y recibe avisos en tiempo real.
                  </p>
                </div>

                {instalada ? (
                  <div className="px-3.5 py-2.5 rounded-[10px] bg-[#243016] border border-[#6E8B14] text-[#B4D927] text-[12px] font-bold flex items-center justify-center gap-1.5 shrink-0">
                    <SittoIcon name="confirmar" className="w-4 h-4" />
                    <span>App Activa</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleInstalarNativo}
                    className="min-h-[44px] px-4 py-2.5 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors shrink-0 shadow-sm"
                  >
                    <SittoIcon name="rapido" className="w-4 h-4 text-[#ECF4CE]" />
                    <span>
                      {deferredPrompt
                        ? 'Descargar e Instalar (1-Clic)'
                        : 'Instalar en este equipo'}
                    </span>
                  </button>
                )}
              </div>

              {mensajeInstalacion && (
                <div className="p-2.5 rounded-[8px] bg-[#1F2421] border border-[#3B4D1F] text-[#ECF4CE] text-[12px] font-medium flex items-center gap-2">
                  <SittoIcon
                    name="confirmar"
                    className="w-4 h-4 text-[#B4D927] shrink-0"
                  />
                  <span>{mensajeInstalacion}</span>
                </div>
              )}
            </div>

            {/* Selector de Dispositivo: Celular, Tablet, Computadora/Notebook */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                  Instrucciones según tu equipo
                </span>
                <span className="text-[11px] text-stone-500 font-medium">
                  Sin tiendas externas · Descarga directa
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 bg-[#EFECE6] p-1 rounded-[11px] border border-[#E4E2DD]">
                {(
                  [
                    {
                      id: 'CELULAR',
                      label: 'Celulares / PDA',
                      sub: 'Android · iPhone · Zebra',
                    },
                    {
                      id: 'TABLET',
                      label: 'Tablets',
                      sub: 'iPad · Samsung · Piso',
                    },
                    {
                      id: 'COMPUTADORA',
                      label: 'PC / Notebooks',
                      sub: 'Windows · Mac · Torre',
                    },
                  ] as { id: DispositivoInstalacion; label: string; sub: string }[]
                ).map((tab) => {
                  const active = dispositivoTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDispositivoTab(tab.id)}
                      className={`p-2 rounded-[8px] text-center transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0E1210] text-white shadow-2xs'
                          : 'text-stone-600 hover:text-tinta'
                      }`}
                    >
                      <span className="text-[12px] font-bold block leading-tight">
                        {tab.label}
                      </span>
                      <span
                        className={`text-[10px] block mt-0.5 truncate ${
                          active ? 'text-[#B4D927]' : 'text-stone-500'
                        }`}
                      >
                        {tab.sub}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Contenido específico por dispositivo */}
              {dispositivoTab === 'CELULAR' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-[12px] bg-[#F7FAEB] border border-[#D8E99D] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-bold text-[#243016]">
                        Android / Colectores Zebra
                      </span>
                      <span className="px-2 py-0.5 rounded-[5px] bg-white text-[#6E8B14] text-[10px] font-bold border border-[#D8E99D]">
                        Chrome
                      </span>
                    </div>
                    <ol className="text-[12px] text-stone-700 space-y-1.5 list-decimal list-inside">
                      <li>
                        Tocá el botón verde{' '}
                        <strong className="text-tinta">Descargar e Instalar</strong>{' '}
                        arriba.
                      </li>
                      <li>
                        O abrí el menú del navegador{' '}
                        <strong className="font-mono text-tinta">(⋮)</strong> arriba a la
                        derecha y elegí{' '}
                        <strong className="text-tinta">
                          &ldquo;Instalar aplicación&rdquo;
                        </strong>
                        .
                      </li>
                    </ol>
                  </div>

                  <div className="p-3.5 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-bold text-tinta">
                        iPhone (iOS)
                      </span>
                      <span className="px-2 py-0.5 rounded-[5px] bg-white text-stone-700 text-[10px] font-bold border border-[#E4E2DD]">
                        Safari
                      </span>
                    </div>
                    <ol className="text-[12px] text-stone-700 space-y-1.5 list-decimal list-inside">
                      <li>
                        Tocá el botón{' '}
                        <strong className="text-tinta">Compartir (↑)</strong> en la barra
                        inferior de Safari.
                      </li>
                      <li>
                        Deslizá y seleccioná{' '}
                        <strong className="text-tinta">
                          &ldquo;Agregar a inicio&rdquo;
                        </strong>
                        .
                      </li>
                    </ol>
                  </div>
                </div>
              )}

              {dispositivoTab === 'TABLET' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-[12px] bg-[#F7FAEB] border border-[#D8E99D] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-bold text-[#243016]">
                        Tablets Android / Samsung
                      </span>
                      <span className="px-2 py-0.5 rounded-[5px] bg-white text-[#6E8B14] text-[10px] font-bold border border-[#D8E99D]">
                        Chrome / Edge
                      </span>
                    </div>
                    <ol className="text-[12px] text-stone-700 space-y-1.5 list-decimal list-inside">
                      <li>
                        Tocá{' '}
                        <strong className="text-tinta">Descargar e Instalar</strong>{' '}
                        arriba para crear el acceso directo.
                      </li>
                      <li>
                        También podés tocar el ícono{' '}
                        <strong className="text-tinta">Instalar (⬇)</strong> en la barra
                        de direcciones.
                      </li>
                    </ol>
                  </div>

                  <div className="p-3.5 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-bold text-tinta">
                        iPad (iPadOS)
                      </span>
                      <span className="px-2 py-0.5 rounded-[5px] bg-white text-stone-700 text-[10px] font-bold border border-[#E4E2DD]">
                        Safari
                      </span>
                    </div>
                    <ol className="text-[12px] text-stone-700 space-y-1.5 list-decimal list-inside">
                      <li>
                        Tocá el ícono{' '}
                        <strong className="text-tinta">Compartir (↑)</strong> arriba a la
                        derecha en Safari.
                      </li>
                      <li>
                        Elegí{' '}
                        <strong className="text-tinta">
                          &ldquo;Agregar a inicio&rdquo;
                        </strong>{' '}
                        para usarla a pantalla completa.
                      </li>
                    </ol>
                  </div>
                </div>
              )}

              {dispositivoTab === 'COMPUTADORA' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-[12px] bg-[#F7FAEB] border border-[#D8E99D] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-bold text-[#243016]">
                        Brave / Chrome / Edge (Mac o Windows)
                      </span>
                      <span className="px-2 py-0.5 rounded-[5px] bg-white text-[#6E8B14] text-[10px] font-bold border border-[#D8E99D]">
                        1-Clic
                      </span>
                    </div>
                    <ol className="text-[12px] text-stone-700 space-y-1.5 list-decimal list-inside">
                      <li>
                        Hacé clic en{' '}
                        <strong className="text-tinta">Descargar e Instalar</strong>{' '}
                        arriba.
                      </li>
                      <li>
                        O en el ícono de monitor/descarga{' '}
                        <strong className="font-mono text-tinta">(⬇)</strong> a la derecha
                        de la barra de URL o menú de Brave ➜{' '}
                        <strong className="text-tinta">Instalar Sitto</strong>.
                      </li>
                      <li>
                        Se abrirá como ventana independiente y quedará anclada en tu Barra de
                        Tareas o Dock con el ícono negro oficial.
                      </li>
                    </ol>
                  </div>

                  <div className="p-3.5 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-bold text-tinta">
                        MacBook / iMac (Safari)
                      </span>
                      <span className="px-2 py-0.5 rounded-[5px] bg-white text-stone-700 text-[10px] font-bold border border-[#E4E2DD]">
                        macOS
                      </span>
                    </div>
                    <ol className="text-[12px] text-stone-700 space-y-1.5 list-decimal list-inside">
                      <li>
                        En la barra superior de Safari, abrí el menú{' '}
                        <strong className="text-tinta">Archivo</strong>.
                      </li>
                      <li>
                        Hacé clic en{' '}
                        <strong className="text-tinta">
                          &ldquo;Agregar al Dock...&rdquo;
                        </strong>{' '}
                        (Add to Dock).
                      </li>
                      <li>
                        Quedará guardada como aplicación nativa Sitto con su ícono oficial en el Dock.
                      </li>
                    </ol>
                  </div>
                </div>
              )}
            </div>

            {/* Accesos Directos por Perfil Operativo */}
            <div className="pt-3 border-t border-[#E4E2DD] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                  Perfiles listos para abrir o compartir por dispositivo
                </span>
                {enlaceCopiado && (
                  <span className="text-[11px] font-bold text-[#6E8B14]">
                    ✓ Enlace de {enlaceCopiado} copiado
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    {
                      vista: 'TORRE' as VistaSitto,
                      titulo: 'Torre de Control',
                      equipo: 'PC / Notebook',
                      desc: 'Manila y Liz',
                    },
                    {
                      vista: 'PISO' as VistaSitto,
                      titulo: 'Terminal de Piso',
                      equipo: 'Celular / PDA',
                      desc: 'Modo Guantes 2°-8°C',
                    },
                    {
                      vista: 'PACKAGING' as VistaSitto,
                      titulo: 'Packaging y Racks',
                      equipo: 'Tablet / Piso',
                      desc: 'Ubicación AMU/PKC',
                    },
                  ]
                ).map((item) => (
                  <div
                    key={item.vista}
                    className="p-2.5 rounded-[10px] bg-[#EFECE6] border border-[#E4E2DD] flex flex-col justify-between gap-2"
                  >
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#6E8B14] block">
                        {item.equipo}
                      </span>
                      <span className="text-[13px] font-bold text-tinta block">
                        {item.titulo}
                      </span>
                      <span className="text-[11px] text-stone-600 block">
                        {item.desc}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setVista(item.vista);
                          setModalAbierto(false);
                        }}
                        className="flex-1 py-1 px-2 rounded-[6px] bg-[#0E1210] hover:bg-[#243016] text-white text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        Abrir
                      </button>
                      <button
                        type="button"
                        onClick={() => copiarEnlaceVista(item.vista, item.titulo)}
                        className="py-1 px-2 rounded-[6px] bg-white hover:bg-stone-100 border border-[#E4E2DD] text-tinta text-[11px] font-semibold cursor-pointer transition-colors"
                        title="Copiar link directo para este perfil"
                      >
                        Link
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
