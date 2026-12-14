'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  CheckCircle2,
  Download,
  Laptop,
  Maximize2,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  Tablet,
  X,
  Zap,
} from 'lucide-react';
import { SittoCelda } from '@/components/brand/SittoLogo';
import { emitSittoToast } from '@/components/common/ToastNotificacion';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export type DispositivoInstalacion = 'CELULAR' | 'TABLET' | 'COMPUTADORA';
type PlataformaDetectada = 'ANDROID' | 'IOS' | 'DESKTOP';

export function abrirInstaladorApp() {
  if (typeof window !== 'undefined') {
    const promptEvent = (
      window as unknown as { __sittoInstallPrompt?: BeforeInstallPromptEvent }
    ).__sittoInstallPrompt;
    if (promptEvent && typeof promptEvent.prompt === 'function') {
      promptEvent
        .prompt()
        .then(() => {
          (
            window as unknown as {
              __sittoInstallPrompt?: BeforeInstallPromptEvent | null;
            }
          ).__sittoInstallPrompt = null;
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
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  const [offline, setOffline] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [instalada, setInstalada] = useState(false);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [bannerCerrado, setBannerCerrado] = useState(false);
  const [promptReady, setPromptReady] = useState(false);
  const [dispositivoTab, setDispositivoTab] =
    useState<DispositivoInstalacion>('COMPUTADORA');
  const [plataforma, setPlataforma] = useState<PlataformaDetectada>('DESKTOP');
  const [mensajeInstalacion, setMensajeInstalacion] = useState<string | null>(
    null
  );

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
    const isIos = isIpad || /iphone|ipod/.test(ua);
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

    if (isIos) {
      setPlataforma('IOS');
    } else if (/android/.test(ua)) {
      setPlataforma('ANDROID');
    } else {
      setPlataforma('DESKTOP');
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

    const winPrompt = (
      window as unknown as { __sittoInstallPrompt?: BeforeInstallPromptEvent }
    ).__sittoInstallPrompt;
    if (winPrompt) {
      setDeferredPrompt(winPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleInstallReady = () => {
      const p = (
        window as unknown as { __sittoInstallPrompt?: BeforeInstallPromptEvent }
      ).__sittoInstallPrompt;
      if (p) setDeferredPrompt(p);
    };

    const handleAppInstalled = () => {
      setInstalada(true);
      setDeferredPrompt(null);
      setMensajeInstalacion(
        'Ya podés abrir Sitto directo desde tu pantalla de inicio o escritorio.'
      );
      emitSittoToast({
        nivel: 'success',
        titulo: 'Sitto instalada',
        mensaje: 'Ya podés abrirla desde tu pantalla de inicio.',
      });
    };

    const handleOpenModal = () => {
      setModalAbierto(true);
      setMensajeInstalacion(null);
    };

    const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
    try {
      const dismissedAtRaw = localStorage.getItem('sitto-pwa-dismissed-at');
      if (dismissedAtRaw) {
        const dismissedAt = Number(dismissedAtRaw);
        if (Number.isFinite(dismissedAt) && Date.now() - dismissedAt < SNOOZE_MS) {
          setBannerCerrado(true);
        }
      } else {
        // Limpiar clave heredada permanente para permitir mostrar la versión mejorada.
        localStorage.removeItem('sitto-pwa-dismissed');
      }
    } catch {}

    let readyTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      setPromptReady(true);
    }, 6000);
    let engagedTimer: ReturnType<typeof setTimeout> | null = null;
    const onFirstEngagement = () => {
      if (engagedTimer) return;
      engagedTimer = setTimeout(() => {
        setPromptReady(true);
      }, 3000);
      window.removeEventListener('pointerdown', onFirstEngagement);
      window.removeEventListener('keydown', onFirstEngagement);
    };
    window.addEventListener('pointerdown', onFirstEngagement, { passive: true });
    window.addEventListener('keydown', onFirstEngagement, { passive: true });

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
      if (readyTimer) clearTimeout(readyTimer);
      if (engagedTimer) clearTimeout(engagedTimer);
      readyTimer = null;
      window.removeEventListener('pointerdown', onFirstEngagement);
      window.removeEventListener('keydown', onFirstEngagement);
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
            '¡Listo! Sitto ya quedó instalada en tu dispositivo.'
          );
          emitSittoToast({
            nivel: 'success',
            titulo: 'Sitto instalada',
            mensaje: 'Ya podés abrirla desde tu pantalla de inicio.',
          });
        }
      } catch {
        setMensajeInstalacion(
          'Seguí los 2 pasos de abajo según tu dispositivo para agregarla en segundos.'
        );
      }
    } else {
      setModalAbierto(true);
      setMensajeInstalacion(
        'Tu navegador no permite instalar con un toque aquí; seguí los 2 pasos de abajo.'
      );
    }
  }, [deferredPrompt]);

  const dismissPromptTemporarily = useCallback(() => {
    setBannerCerrado(true);
    try {
      localStorage.setItem('sitto-pwa-dismissed-at', String(Date.now()));
    } catch {}
  }, []);

  if (!mounted) return null;

  const isAuthRoute = pathname?.startsWith('/acceso');
  const canSurfaceCard =
    !instalada &&
    !bannerCerrado &&
    !offline &&
    promptReady &&
    !isAuthRoute &&
    (deferredPrompt !== null || dispositivoTab !== 'COMPUTADORA');

  return (
    <>
      {canSurfaceCard && (
        <aside
          aria-label="Instalar aplicación Sitto"
          className="print:hidden fixed bottom-[calc(76px+env(safe-area-inset-bottom,0px))] inset-x-3 md:inset-x-auto md:left-5 md:bottom-5 md:w-[340px] z-30 rounded-[16px] border border-[var(--studio-border)] bg-[var(--studio-surface)]/95 backdrop-blur-md p-3.5 shadow-xl space-y-3 animate-fade-up"
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <SittoCelda
                tone="tinta"
                className="w-9 h-9 rounded-[9px] shrink-0 border border-[var(--studio-border)]"
                style={{ width: '36px', height: '36px' }}
              />
              <div className="min-w-0">
                <p className="text-[13.5px] font-bold text-[var(--studio-ink)] leading-snug">
                  Instalá Sitto en tu dispositivo
                </p>
                <p className="text-[11.5px] text-[var(--studio-muted)] leading-snug">
                  Trabajá sin distracciones del navegador ni tiendas.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissPromptTemporarily}
              aria-label="Posponer instalación"
              className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[var(--studio-muted)] hover:bg-[var(--studio-elevated)] hover:text-[var(--studio-ink)] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-medium text-[var(--studio-body)]">
            <div className="rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-2 py-1.5 flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" aria-hidden="true" />
              <span className="truncate">Acceso directo</span>
            </div>
            <div className="rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-2 py-1.5 flex items-center gap-1.5">
              <Maximize2 className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" aria-hidden="true" />
              <span className="truncate">Sin barras</span>
            </div>
            <div className="rounded-[8px] border border-[var(--studio-border)] bg-[var(--studio-canvas)] px-2 py-1.5 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-[#6E8B14] shrink-0" aria-hidden="true" />
              <span className="truncate">Más rápido</span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={dismissPromptTemporarily}
              className="min-h-[36px] px-3 rounded-[9px] border border-[var(--studio-border)] text-[12px] font-semibold text-[var(--studio-muted)] hover:text-[var(--studio-ink)] hover:bg-[var(--studio-elevated)] cursor-pointer transition-colors"
            >
              Ahora no
            </button>
            <button
              type="button"
              onClick={() => {
                if (deferredPrompt) {
                  void handleInstalarNativo();
                } else {
                  setModalAbierto(true);
                }
              }}
              className="min-h-[36px] px-3.5 rounded-[9px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{deferredPrompt ? 'Instalar ahora' : 'Ver pasos'}</span>
            </button>
          </div>
        </aside>
      )}

      {modalAbierto && (
        <div
          className="fixed inset-0 z-[110] bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center px-0 pt-[calc(env(safe-area-inset-top,0px)+1rem)] sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-pwa-install-title"
          onClick={() => setModalAbierto(false)}
        >
          <div
            className="w-full max-w-lg rounded-t-[20px] sm:rounded-[18px] bg-[var(--studio-surface)] border border-[var(--studio-border)] shadow-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:p-6 space-y-4 animate-fade-up max-h-[92dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[var(--studio-border)] pb-3.5">
              <div className="flex items-center gap-3 min-w-0">
                <SittoCelda
                  tone="tinta"
                  className="w-10 h-10 rounded-[10px] shrink-0 border border-[var(--studio-border)]"
                  style={{ width: '40px', height: '40px' }}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2
                      id="modal-pwa-install-title"
                      className="text-[18px] sm:text-[20px] font-bold text-[var(--studio-ink)] tracking-tight"
                    >
                      Instalá Sitto en tu dispositivo
                    </h2>
                    {instalada && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#B4D927]/15 border border-[#6E8B14]/40 text-[#495F08] dark:text-[#CBE766] text-[11px] font-semibold">
                        <CheckCircle2 className="w-3 h-3" /> Instalada
                      </span>
                    )}
                  </div>
                  <p className="text-[12.5px] text-[var(--studio-body)] mt-0.5">
                    Abrila directo desde tu pantalla de inicio en pantalla completa, sin barra del navegador, sin App Store ni Play Store y casi sin ocupar espacio.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setModalAbierto(false)}
                className="w-9 h-9 rounded-[9px] bg-[var(--studio-elevated)] hover:border-[#6E8B14] border border-[var(--studio-border)] flex items-center justify-center text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer shrink-0"
                aria-label="Cerrar guía de instalación"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {deferredPrompt && !instalada && (
              <div className="rounded-[14px] border border-[#6E8B14]/40 bg-[var(--studio-elevated)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-[13.5px] font-bold text-[var(--studio-ink)]">
                    Instalación directa disponible
                  </p>
                  <p className="text-[12px] text-[var(--studio-body)]">
                    Agregá Sitto a tu equipo con un solo toque.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleInstalarNativo()}
                  className="min-h-[42px] px-4 py-2 rounded-[10px] bg-[#6E8B14] hover:bg-[#556D10] text-white text-[13px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors shrink-0"
                >
                  <Download className="w-4 h-4" />
                  <span>Instalar app ahora</span>
                </button>
              </div>
            )}

            {mensajeInstalacion && (
              <div className="p-3 rounded-[10px] border border-[#6E8B14]/45 bg-[#B4D927]/12 text-[12.5px] font-medium text-[var(--studio-ink)] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#6E8B14] shrink-0" />
                <span>{mensajeInstalacion}</span>
              </div>
            )}

            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-1.5 bg-[var(--studio-elevated)] p-1 rounded-[11px] border border-[var(--studio-border)]">
                {(
                  [
                    {
                      id: 'CELULAR',
                      label: 'Celular',
                      icon: Smartphone,
                    },
                    {
                      id: 'TABLET',
                      label: 'Tablet',
                      icon: Tablet,
                    },
                    {
                      id: 'COMPUTADORA',
                      label: 'PC / Mac',
                      icon: Laptop,
                    },
                  ] as const
                ).map((tab) => {
                  const active = dispositivoTab === tab.id;
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDispositivoTab(tab.id)}
                      className={`min-h-[38px] px-2 py-1.5 rounded-[8px] flex items-center justify-center gap-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--studio-surface)] text-[var(--studio-ink)] border border-[var(--studio-border)] shadow-2xs'
                          : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 text-[#6E8B14]" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {dispositivoTab === 'CELULAR' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px] text-[var(--studio-body)]">
                  <div
                    className={`p-3.5 rounded-[12px] border space-y-2 ${
                      plataforma === 'IOS'
                        ? 'border-[#6E8B14] bg-[#B4D927]/8'
                        : 'border-[var(--studio-border)] bg-[var(--studio-elevated)]'
                    }`}
                  >
                    <p className="font-bold text-[var(--studio-ink)] flex items-center justify-between gap-2">
                      <span>iPhone (Safari)</span>
                      {plataforma === 'IOS' && (
                        <span className="text-[10.5px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                          Tu equipo
                        </span>
                      )}
                    </p>
                    <ol className="space-y-1.5 list-decimal list-inside">
                      <li>
                        Tocá el ícono <Share className="inline w-3.5 h-3.5 text-[#6E8B14] align-text-bottom" /> <strong>Compartir</strong> abajo.
                      </li>
                      <li>
                        Elegí <PlusSquare className="inline w-3.5 h-3.5 text-[#6E8B14] align-text-bottom" /> <strong>Agregar a inicio</strong> y confirmá.
                      </li>
                    </ol>
                  </div>
                  <div
                    className={`p-3.5 rounded-[12px] border space-y-2 ${
                      plataforma === 'ANDROID'
                        ? 'border-[#6E8B14] bg-[#B4D927]/8'
                        : 'border-[var(--studio-border)] bg-[var(--studio-elevated)]'
                    }`}
                  >
                    <p className="font-bold text-[var(--studio-ink)] flex items-center justify-between gap-2">
                      <span>Android (Chrome)</span>
                      {plataforma === 'ANDROID' && (
                        <span className="text-[10.5px] font-semibold text-[#495F08] dark:text-[#CBE766]">
                          Tu equipo
                        </span>
                      )}
                    </p>
                    <ol className="space-y-1.5 list-decimal list-inside">
                      <li>
                        Abrí el menú <MoreVertical className="inline w-3.5 h-3.5 text-[#6E8B14] align-text-bottom" /> arriba a la derecha.
                      </li>
                      <li>
                        Tocá <strong>&ldquo;Instalar aplicación&rdquo;</strong> o <strong>&ldquo;Agregar a inicio&rdquo;</strong>.
                      </li>
                    </ol>
                  </div>
                </div>
              )}

              {dispositivoTab === 'TABLET' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px] text-[var(--studio-body)]">
                  <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] space-y-2">
                    <p className="font-bold text-[var(--studio-ink)]">iPad (Safari)</p>
                    <ol className="space-y-1.5 list-decimal list-inside">
                      <li>
                        Tocá <Share className="inline w-3.5 h-3.5 text-[#6E8B14] align-text-bottom" /> <strong>Compartir</strong> arriba a la derecha.
                      </li>
                      <li>
                        Elegí <PlusSquare className="inline w-3.5 h-3.5 text-[#6E8B14] align-text-bottom" /> <strong>Agregar a inicio</strong>.
                      </li>
                    </ol>
                  </div>
                  <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] space-y-2">
                    <p className="font-bold text-[var(--studio-ink)]">Tablet Android</p>
                    <ol className="space-y-1.5 list-decimal list-inside">
                      <li>
                        Tocá <Download className="inline w-3.5 h-3.5 text-[#6E8B14] align-text-bottom" /> en la barra superior o abrí el menú <MoreVertical className="inline w-3.5 h-3.5 text-[#6E8B14] align-text-bottom" />.
                      </li>
                      <li>
                        Elegí <strong>&ldquo;Instalar aplicación&rdquo;</strong>.
                      </li>
                    </ol>
                  </div>
                </div>
              )}

              {dispositivoTab === 'COMPUTADORA' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px] text-[var(--studio-body)]">
                  <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] space-y-2">
                    <p className="font-bold text-[var(--studio-ink)]">Chrome / Edge / Brave</p>
                    <ol className="space-y-1.5 list-decimal list-inside">
                      <li>
                        Hacé clic en el ícono <Download className="inline w-3.5 h-3.5 text-[#6E8B14] align-text-bottom" /> a la derecha de la barra de direcciones.
                      </li>
                      <li>Confirmá <strong>Instalar</strong> y se abrirá como ventana propia.</li>
                    </ol>
                  </div>
                  <div className="p-3.5 rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] space-y-2">
                    <p className="font-bold text-[var(--studio-ink)]">Mac (Safari)</p>
                    <ol className="space-y-1.5 list-decimal list-inside">
                      <li>
                        Abrí el menú superior <strong>Archivo</strong>.
                      </li>
                      <li>
                        Elegí <strong>Agregar al Dock...</strong> para fijar Sitto como app.
                      </li>
                    </ol>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
