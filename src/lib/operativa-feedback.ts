/**
 * SITTO OPS — Sistema de Feedback Sensorial y Captura para Piso
 * Diseñado específicamente para entornos de Cámara de Frío (2°C - 8°C) y
 * depósitos ruidosos donde los operadores usan guantes térmicos.
 */

export type TipoFeedback = 'click' | 'exito' | 'error' | 'bloqueo';

/**
 * Emite una vibración táctil física en terminales móviles / PDAs industriales (Zebra, Honeywell, smartphones).
 */
export function emitirVibracionHaptica(tipo: TipoFeedback = 'click') {
  if (typeof window === 'undefined' || !('vibrate' in navigator)) return;
  try {
    switch (tipo) {
      case 'click':
        navigator.vibrate(28);
        break;
      case 'exito':
        navigator.vibrate([45, 35, 60]);
        break;
      case 'error':
        navigator.vibrate([90, 40, 90]);
        break;
      case 'bloqueo':
        navigator.vibrate([160, 50, 160]);
        break;
    }
  } catch {
    // Entornos sin permisos de vibración
  }
}

/**
 * Emite un audio-bip sintético ligero (Web Audio API) sin requerir descargas de archivos mp3.
 */
export function emitirChimeAuditivo(tipo: TipoFeedback = 'click') {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (tipo === 'click') {
      osc.frequency.setValueAtTime(650, ctx.currentTime);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
      osc.start();
      osc.stop(ctx.currentTime + 0.06);
    } else if (tipo === 'exito') {
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      osc.frequency.setValueAtTime(783.99, ctx.currentTime + 0.06); // G5
      gain.gain.setValueAtTime(0.09, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.20);
      osc.start();
      osc.stop(ctx.currentTime + 0.20);
    } else if (tipo === 'error' || tipo === 'bloqueo') {
      osc.frequency.setValueAtTime(260, ctx.currentTime);
      osc.frequency.setValueAtTime(196, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start();
      osc.stop(ctx.currentTime + 0.22);
    }
  } catch {
    // Restricciones de autoplay o navegadores headless
  }
}

/**
 * Feedback sensorial unificado (Vibración + Audio Bip) para garantizar 1-Tap con guantes.
 */
export function confirmarAccionPiso(tipo: TipoFeedback = 'click') {
  emitirVibracionHaptica(tipo);
  emitirChimeAuditivo(tipo);
}

/**
 * Analiza un texto leído por lector de código de barras o teclado rápido
 * e identifica si corresponde a un pallet, ubicación WMS o legajo.
 */
export function interpretarCodigoBarra(raw: string): {
  tipo: 'PALLET' | 'UBICACION_AMU' | 'UBICACION_PKC' | 'LEGAJO' | 'DESCONOCIDO';
  valorNormalizado: string;
} {
  const texto = (raw || '').trim().toUpperCase();

  // 1. Pallet Roche: ROCHXXXX
  if (/^ROCH\d{4}$/.test(texto)) {
    return { tipo: 'PALLET', valorNormalizado: texto };
  }

  // 2. Ubicación Afuera (AMU)
  if (/^AMU-\d{3}-\d{3}-\d{3}$/.test(texto)) {
    return { tipo: 'UBICACION_AMU', valorNormalizado: texto };
  }

  // 3. Ubicación Cámara Frío (PKC)
  if (/^PKC-\d{3}-\d{3}-\d{3}$/.test(texto)) {
    return { tipo: 'UBICACION_PKC', valorNormalizado: texto };
  }

  // 4. Legajo o Remito
  if (/^(LEGAJO|REMITO|DOC)[\s#\-]*\d+/i.test(texto) || /^\d{4,6}$/.test(texto)) {
    return { tipo: 'LEGAJO', valorNormalizado: texto };
  }

  return { tipo: 'DESCONOCIDO', valorNormalizado: texto };
}
