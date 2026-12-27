'use client';

import QRCode from 'qrcode';
import { buildPosThermalTicket80mmHtml } from '@/modules/sales/pos-agile-domain';

export interface PrintPosTicket80mmOptions {
  qrUrl?: string | null;
  cdc44?: string | null;
  reprintNumber?: number | null;
}

/**
 * Imprime un ticket térmico 80mm KuDE SIFEN (con QR gráfico SVG y leyenda de reimpresión)
 * dentro de un iframe aislado `@page { size: 80mm auto; margin: 2mm; }`.
 */
export async function printPosThermalTicket80mm(
  ticketText: string,
  title = 'Ticket PDV 80mm',
  kudeOpts?: PrintPosTicket80mmOptions
): Promise<boolean> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return false;
  }

  let qrSvg: string | null = null;
  if (kudeOpts?.qrUrl && kudeOpts.qrUrl.trim()) {
    try {
      qrSvg = await QRCode.toString(kudeOpts.qrUrl.trim(), {
        type: 'svg',
        margin: 1,
        width: 140,
        errorCorrectionLevel: 'M',
      });
    } catch {
      qrSvg = null;
    }
  }

  const html = buildPosThermalTicket80mmHtml(ticketText, title, {
    qrSvg,
    cdc44: kudeOpts?.cdc44 ?? null,
    reprintNumber: kudeOpts?.reprintNumber ?? null,
  });

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';

  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 700);
  };

  const win = iframe.contentWindow;
  const doc = win?.document ?? iframe.contentDocument;
  if (!win || !doc) {
    cleanup();
    const popup = window.open('', '_blank', 'width=360,height=640');
    if (!popup) return false;
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    popup.focus();
    popup.print();
    return true;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      win.focus();
      win.onafterprint = cleanup;
      win.print();
    } catch {
      cleanup();
    }
    window.setTimeout(cleanup, 4500);
  };

  window.setTimeout(triggerPrint, 60);
  return true;
}

export async function printPosClosureZ80mm(
  ticketText: string,
  title = 'Corte Z - Cierre de Caja 80mm'
): Promise<boolean> {
  return printPosThermalTicket80mm(ticketText, title);
}
