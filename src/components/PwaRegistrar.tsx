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

export function abrirInstaladorApp() {
  if (typeof window !== 'undefined') {
    const promptEvent = (window as unknown as { __sittoInstallPrompt?: BeforeInstallPromptEvent }).__sittoInstallPrompt;
    if (promptEvent && typeof promptEvent.prompt === 'function') {
      promptEvent
        .prompt()
        .then(() => {
          (window as unknown as { __sittoInstallPrompt?: BeforeInstallPromptEvent | null }).__sittoInstallPrompt = null;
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
  const [mensajeInstalacion, setMensajeInstalacion] = useState<string | null>(
    null
  );
  const [enlaceCopiado, setEnlaceCopiado] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
    if (typeof window === 'undefined') return;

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

    const ua = window.navigator.userAgent.toLowerCase();
    const isIpad =
      /ipad/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isTablet =
      isIpad || (/android/.test(ua) && !/mobile/.test(ua)) || /tablet/.test(ua);
    const isMobile =
      !isTablet &&
      (/iphone|ipod|android.*mobile|windows phone/.test(ua) ||
        window.innerWidth < 768);

    if (isMobile) {
      setDispositivoTab('CELULAR');
    } else if (isTablet) {
      setDispositivoTab('TABLET');
    } else {
      setDispositivoTab('COMPUTADORA');
    }

    if ('serviceWorker' in navigator) {
      if (process.env.NODE_ENV === 'production') {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
      } else {
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister())))
          .catch(() => {});
        if ('caches' in window) {
          caches
            .keys()
            .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
            .catch(() => {});
        }
      }
    }

    const winPrompt = (window as unknown as { __sittoInstallPrompt?: BeforeInstallPromptEvent }).__sittoInstallPrompt;
    if (winPrompt) {
      setDeferredPrompt(winPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleInstallReady = () => {
      const p = (window as unknown as { __sittoInstallPrompt?: BeforeInstallPromptEvent }).__sittoInstallPrompt;
      if (p) setDeferredPrompt(p);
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
      window.removeEventListener('sitto:install-ready', handleInstallReady);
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
            '¡Descarga completada! Ya podés abrir Sitto desde tu pantalla de inicio o escritorio.'
          );
        }
      } catch {
        setMensajeInstalacion(
          'Seguí los pasos de tu navegador aquí abajo para instalar la app en 2 toques.'
        );
      }
    } else {
      setMensajeInstalacion(
        'Tu navegador permite instalar la app directamente desde su menú siguiendo los pasos indicados abajo.'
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
      {!instalada && !bannerCerrado && !offline && (
        <div className="print:hidden md:hidden fixed bottom-[calc(86px+env(safe-area-inset-bottom,0px))] inset-x-3 z-30 rounded-[12px] bg-[#0E1210] text-white border border-[#243016] p-2.5 px-3 shadow-lg flex items-center justify-between gap-2 animate-fade-up">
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
                Instalar Sitto en tu dispositivo
              </span>
              <span className="text-[10px] text-[#B4D927] font-medium block truncate">
                Acceso rápido y notificaciones en tiempo real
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

      {modalAbierto && (
        <div
          className="fixed inset-0 z-50 bg-[#0E1210]/75 flex items-end sm:items-center justify-center px-0 pt-[calc(env(safe-area-inset-top,0px)+1rem)] sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-pwa-install-title"
          onClick={() => setModalAbierto(false)}
        >
          <div
            className="w-full max-w-xl rounded-t-[22px] sm:rounded-[18px] bg-white border border-[#E4E2DD] shadow-pop p-5 sm:p-6 space-y-5 animate-fade-up max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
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
                      APP DESCARGABLE MULTIPLATAFORMA
                    </span>
                    {instalada && (
                      <span className="px-2 py-0.5 rounded-[5px] bg-[#ECF4CE] border border-[#8FB31A] text-[#243016] text-[10px] font-bold">
                        ✓ Instalada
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

            <div className="p-4 rounded-[14px] bg-[#0E1210] text-white space-y-3 border border-[#1F2421]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <SittoLogo variant="inverso" className="h-5 w-auto" />
                    <span className="px-2 py-0.5 rounded-[5px] bg-[#243016] text-[#B4D927] text-[10px] font-bold uppercase tracking-wider">
                      Workspace & Teams
                    </span>
                  </div>
                  <p className="text-[12px] text-stone-300 leading-snug">
                    Funciona como aplicación nativa en celulares, tablets y computadoras con sincronización local y notificaciones integradas.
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

            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-1.5 bg-[#EFECE6] p-1 rounded-[11px] border border-[#E4E2DD]">
                {(
                  [
                    {
                      id: 'CELULAR',
                      label: 'Celulares',
                      sub: 'Android · iPhone',
                    },
                    {
                      id: 'TABLET',
                      label: 'Tablets',
                      sub: 'iPad · Android',
                    },
                    {
                      id: 'COMPUTADORA',
                      label: 'PC / Mac',
                      sub: 'Windows · macOS',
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

              {dispositivoTab === 'CELULAR' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px] text-stone-700">
                  <div className="p-3.5 rounded-[12px] bg-[#F7FAEB] border border-[#D8E99D] space-y-1.5">
                    <span className="font-bold text-[#243016] block">Android (Chrome)</span>
                    <p>Tocá <strong>Descargar e Instalar</strong> arriba o abrí el menú <strong>(⋮)</strong> y elegí <strong>&ldquo;Instalar aplicación&rdquo;</strong>.</p>
                  </div>
                  <div className="p-3.5 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] space-y-1.5">
                    <span className="font-bold text-tinta block">iPhone (Safari)</span>
                    <p>Tocá <strong>Compartir (↑)</strong> en la barra inferior y seleccioná <strong>&ldquo;Agregar a inicio&rdquo;</strong>.</p>
                  </div>
                </div>
              )}

              {dispositivoTab === 'TABLET' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px] text-stone-700">
                  <div className="p-3.5 rounded-[12px] bg-[#F7FAEB] border border-[#D8E99D] space-y-1.5">
                    <span className="font-bold text-[#243016] block">Tablet Android</span>
                    <p>Tocá el botón verde de instalación o el ícono <strong>Instalar (⬇)</strong> en la barra de direcciones.</p>
                  </div>
                  <div className="p-3.5 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] space-y-1.5">
                    <span className="font-bold text-tinta block">iPad (Safari)</span>
                    <p>Tocá <strong>Compartir (↑)</strong> arriba a la derecha y elegí <strong>&ldquo;Agregar a inicio&rdquo;</strong>.</p>
                  </div>
                </div>
              )}

              {dispositivoTab === 'COMPUTADORA' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px] text-stone-700">
                  <div className="p-3.5 rounded-[12px] bg-[#F7FAEB] border border-[#D8E99D] space-y-1.5">
                    <span className="font-bold text-[#243016] block">Chrome / Brave / Edge</span>
                    <p>Hacé clic en <strong>Descargar e Instalar</strong> arriba o en el ícono <strong>(⬇)</strong> de la barra de URL.</p>
                  </div>
                  <div className="p-3.5 rounded-[12px] bg-[#EFECE6] border border-[#E4E2DD] space-y-1.5">
                    <span className="font-bold text-tinta block">Mac (Safari)</span>
                    <p>En la barra superior abrí <strong>Archivo → Agregar al Dock...</strong> para fijarla como aplicación.</p>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-[#E4E2DD] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                  Vistas rápidas para abrir o compartir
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
                      titulo: 'Tablero de Equipo',
                      equipo: 'Líderes y PMs',
                      desc: 'Objetivos y desbloqueo 1-Clic',
                    },
                    {
                      vista: 'PISO' as VistaSitto,
                      titulo: 'Mi Espacio y Tareas',
                      equipo: 'Colaboradores / Freelancers',
                      desc: 'Foco personal y check-in',
                    },
                    {
                      vista: 'MODALIDAD' as VistaSitto,
                      titulo: 'Equipo y Modalidad',
                      equipo: 'Híbrido / Remoto',
                      desc: 'Matriz L–V y sesiones',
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
