'use client';

import { buildPosThermalTicket80mmHtml } from '@/modules/sales/pos-agile-domain';

/**
 * Imprime un ticket térmico 80mm en un iframe aislado con dimensiones de papel
 * `@page { size: 80mm auto; margin: 2mm; }` para evitar imprimir el layout completo del navegador.
 */
export function printPosThermalTicket80mm(
  ticketText: string,
  title = 'Ticket PDV 80mm'
): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return false;
  }

  const html = buildPosThermalTicket80mmHtml(ticketText, title);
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
    }, 600);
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
    window.setTimeout(cleanup, 4000);
  };

  window.setTimeout(triggerPrint, 60);
  return true;
}
