'use client';

import type { TipoRecursoAdjunto } from '@/types/sitto-ops';
import { MAX_BYTES_ADJUNTO_LOCAL } from '@/lib/ops-logic';

export interface ResultadoLecturaAdjuntoLocal {
  ok: boolean;
  error?: string;
  adjunto?: {
    titulo: string;
    tipo: TipoRecursoAdjunto;
    urlODataUri: string;
    mimeType: string;
    tamanoBytes: number;
  };
}

/**
 * Lee un archivo seleccionado en navegador como Data URI validado contra
 * el límite seguro de almacenamiento local Sitto (`MAX_BYTES_ADJUNTO_LOCAL`).
 */
export function leerArchivoAdjuntoCliente(
  file: File
): Promise<ResultadoLecturaAdjuntoLocal> {
  return new Promise((resolve) => {
    if (file.size > MAX_BYTES_ADJUNTO_LOCAL) {
      resolve({
        ok: false,
        error: `El archivo "${file.name}" supera el límite de 2 MB para carga directa. Podés subirlo a Drive/Nube y adjuntar su enlace.`,
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUri = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUri) {
        resolve({
          ok: false,
          error: 'No se pudo procesar el archivo seleccionado.',
        });
        return;
      }
      const esImagen = file.type.startsWith('image/');
      resolve({
        ok: true,
        adjunto: {
          titulo: file.name,
          tipo: esImagen ? 'IMAGEN' : 'ARCHIVO',
          urlODataUri: dataUri,
          mimeType: file.type || 'application/octet-stream',
          tamanoBytes: file.size,
        },
      });
    };
    reader.onerror = () => {
      resolve({
        ok: false,
        error: 'Error al leer el archivo desde tu dispositivo.',
      });
    };
    reader.readAsDataURL(file);
  });
}
