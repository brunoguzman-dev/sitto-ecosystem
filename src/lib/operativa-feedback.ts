/**
 * SITTO WORKSPACE — Sistema de Feedback Háptico y Auditivo Sutil
 * Mejora la confirmación táctil en celulares, tablets y computadoras.
 */

export type TipoFeedback = 'click' | 'exito' | 'error' | 'bloqueo';

/**
 * Emite una vibración táctil sutil en dispositivos móviles compatibles.
 */
export function emitirVibracionHaptica(tipo: TipoFeedback = 'click') {
  if (typeof window === 'undefined' || !('vibrate' in navigator)) return;
  try {
    switch (tipo) {
      case 'click':
        navigator.vibrate(20);
        break;
      case 'exito':
        navigator.vibrate([35, 30, 50]);
        break;
      case 'error':
        navigator.vibrate([70, 40, 70]);
        break;
      case 'bloqueo':
        navigator.vibrate([120, 50, 120]);
        break;
    }
  } catch {
    // Entornos sin permisos de vibración
  }
}

/**
 * Emite un tono de confirmación limpio usando Web Audio API.
 */
export function emitirChimeAuditivo(tipo: TipoFeedback = 'click') {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (tipo === 'click') {
      osc.frequency.setValueAtTime(650, ctx.currentTime);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
      osc.start();
      osc.stop(ctx.currentTime + 0.05);
    } else if (tipo === 'exito') {
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      osc.frequency.setValueAtTime(783.99, ctx.currentTime + 0.06); // G5
      gain.gain.setValueAtTime(0.07, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } else if (tipo === 'error' || tipo === 'bloqueo') {
      osc.frequency.setValueAtTime(260, ctx.currentTime);
      osc.frequency.setValueAtTime(196, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.09, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
      osc.start();
      osc.stop(ctx.currentTime + 0.2);
    }
  } catch {
    // Restricciones de autoplay o navegadores headless
  }
}

/**
 * Feedback sensorial unificado para acciones clave de la interfaz.
 */
export function confirmarAccionPiso(tipo: TipoFeedback = 'click') {
  emitirVibracionHaptica(tipo);
  emitirChimeAuditivo(tipo);
}
