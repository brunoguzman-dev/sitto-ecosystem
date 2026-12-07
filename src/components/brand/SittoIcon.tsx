import React from 'react';

export type IconName =
  // 20 iconos oficiales de 02-Branding/Iconos
  | 'afluencia'
  | 'alerta'
  | 'atencion'
  | 'buscar'
  | 'clima'
  | 'conectividad'
  | 'confirmado'
  | 'confirmar'
  | 'consumo'
  | 'encuentro'
  | 'energia'
  | 'foco'
  | 'garantia'
  | 'llamada'
  | 'mensaje'
  | 'mesa'
  | 'permanencia'
  | 'rapido'
  | 'reserva'
  | 'ruido'
  | 'ubicacion'
  // Extensiones logísticas con el mismo trazo geométrico 1.5px miter de Sitto
  | 'entrada'
  | 'rack'
  | 'camion'
  | 'etiqueta'
  | 'caja'
  | 'termometro'
  | 'mas'
  | 'menos'
  | 'cerrar'
  | 'chevron-abajo'
  | 'abajo'
  | 'cafe'
  | 'remoto'
  | 'calendario'
  | 'reloj'
  | 'qr'
  | 'tablero'
  | 'campana'
  | 'ajustes'
  | 'prioridad-alta'
  | 'link'
  | 'sol'
  | 'luna'
  | 'panel-izquierdo'
  | 'doble-flecha-izq'
  | 'doble-flecha-der'
  | 'mas-puntos';

interface SittoIconProps {
  name: IconName;
  className?: string;
  title?: string;
  style?: React.CSSProperties;
}

/**
 * Sistema de iconografía geométrica oficial Sitto (stroke 1.5px, miter, currentColor).
 * Basado directamente en /02-Branding/Iconos/*.svg
 * Con defensas anti-FOUC de fallback width/height.
 */
export function SittoIcon({
  name,
  className = 'w-5 h-5',
  title,
  style,
}: SittoIconProps) {
  const common = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'butt' as const,
    strokeLinejoin: 'miter' as const,
    strokeMiterlimit: 10,
  };

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      style={{
        maxWidth: '100%',
        maxHeight: '100%',
        display: 'inline-block',
        verticalAlign: 'middle',
        ...style,
      }}
    >
      {title && <title>{title}</title>}
      {name === 'afluencia' && (
        <>
          <rect x="3.75" y="12.75" width="3.5" height="8.5" {...common} />
          <rect x="10.25" y="4.75" width="3.5" height="16.5" {...common} />
          <rect x="16.75" y="9.75" width="3.5" height="11.5" {...common} />
        </>
      )}
      {name === 'alerta' && (
        <>
          <rect x="2.75" y="2.75" width="18.5" height="18.5" {...common} />
          <path d="M12 6.5V14M12 16.25V17.75" {...common} />
        </>
      )}
      {name === 'atencion' && (
        <path d="M6 3H18L12 9V15L18 21H6L12 15V9Z" {...common} />
      )}
      {name === 'buscar' && (
        <>
          <circle cx="10.5" cy="10.5" r="6.75" {...common} />
          <path d="M15.27 15.27L21 21" {...common} />
        </>
      )}
      {name === 'clima' && (
        <path d="M12 3V21M3 12H21M5.64 5.64L18.36 18.36M18.36 5.64L5.64 18.36" {...common} />
      )}
      {name === 'conectividad' && (
        <>
          <path d="M8.464 14.964A5 5 0 0 1 15.536 14.964" {...common} />
          <path d="M4.929 11.429A10 10 0 0 1 19.071 11.429" {...common} />
          <circle cx="12" cy="18.5" r="0.75" {...common} />
        </>
      )}
      {(name === 'confirmado' || name === 'confirmar') && (
        <path d="M4 12.5L9.5 18L20 7.5" {...common} />
      )}
      {name === 'consumo' && (
        <>
          <path d="M5 2.75H19V21.25L16.67 18.92L14.33 21.25L12 18.92L9.67 21.25L7.33 18.92L5 21.25Z" {...common} />
          <path d="M8.5 8H15.5M8.5 12H13.5" {...common} />
        </>
      )}
      {name === 'encuentro' && (
        <>
          <rect x="7.75" y="7.75" width="8.5" height="8.5" {...common} />
          <path d="M10 3.75H14M10 20.25H14M3.75 10V14M20.25 10V14" {...common} />
        </>
      )}
      {name === 'energia' && (
        <path d="M9.75 3V8.75M14.25 3V8.75M6.75 8.75H17.25V13L14 16.25H10L6.75 13ZM12 16.25V21" {...common} />
      )}
      {name === 'foco' && (
        <>
          <circle cx="12" cy="12" r="8.25" {...common} />
          <circle cx="12" cy="12" r="3" {...common} />
        </>
      )}
      {name === 'garantia' && (
        <path d="M19.75 21V7.25H5M9.5 2.75L5 7.25L9.5 11.75" {...common} />
      )}
      {name === 'llamada' && (
        <>
          <rect x="2.75" y="6.75" width="12.5" height="10.5" {...common} />
          <path d="M15.25 12L20.25 7V17Z" {...common} />
        </>
      )}
      {name === 'mensaje' && (
        <>
          <path d="M3.25 4.25H20.75V16.25H9.5L4.75 20.75V16.25H3.25Z" {...common} />
          <path d="M7.5 8.75H16.5M7.5 12H13.5" {...common} />
        </>
      )}
      {name === 'mesa' && (
        <path d="M3 8.75H21M5.75 8.75V20M18.25 8.75V20" {...common} />
      )}
      {name === 'permanencia' && (
        <>
          <circle cx="12" cy="12" r="8.75" {...common} />
          <path d="M12 6.75V12H16" {...common} />
        </>
      )}
      {name === 'rapido' && (
        <>
          <circle cx="12" cy="13.5" r="7.5" {...common} />
          <path d="M12 2.75V6M9.5 2.75H14.5M12 13.5L15.5 10" {...common} />
        </>
      )}
      {name === 'reserva' && (
        <>
          <rect x="3.25" y="5.25" width="17.5" height="15.5" {...common} />
          <path d="M3.25 9.75H20.75M8 2.5V6.75M16 2.5V6.75" {...common} />
          <rect x="13.25" y="13.25" width="4" height="4" {...common} />
        </>
      )}
      {name === 'ruido' && (
        <>
          <path d="M3 9.25H7L11.75 4.5V19.5L7 14.75H3Z" {...common} />
          <path d="M14.578 9.172A4 4 0 0 1 14.578 14.828" {...common} />
          <path d="M17.407 6.343A8 8 0 0 1 17.407 17.657" {...common} />
        </>
      )}
      {name === 'ubicacion' && (
        <path d="M5 19L18 6M8.5 5.25H18.75V15.5" {...common} />
      )}
      {name === 'entrada' && (
        <>
          <path d="M3.75 14.5V20.25H20.25V14.5" {...common} />
          <path d="M12 3.5V15.5M7.5 11L12 15.5L16.5 11" {...common} />
        </>
      )}
      {name === 'rack' && (
        <>
          <rect x="3.5" y="3.5" width="17" height="17" {...common} />
          <path d="M3.5 9.25H20.5M3.5 14.75H20.5M12 3.5V20.5" {...common} />
        </>
      )}
      {name === 'camion' && (
        <>
          <rect x="2.75" y="6.25" width="11.5" height="9.5" {...common} />
          <path d="M14.25 9.25H18.5L21.25 12.25V15.75H14.25Z" {...common} />
          <circle cx="6.75" cy="17.25" r="2" {...common} />
          <circle cx="17.5" cy="17.25" r="2" {...common} />
        </>
      )}
      {name === 'etiqueta' && (
        <>
          <path d="M3.5 3.5H12.5L20.5 11.5L11.5 20.5L3.5 12.5Z" {...common} />
          <circle cx="8.25" cy="8.25" r="1.25" {...common} />
        </>
      )}
      {name === 'caja' && (
        <>
          <rect x="3.5" y="5.5" width="17" height="15" {...common} />
          <path d="M3.5 9.5H20.5M9.5 5.5V13.5H14.5V5.5" {...common} />
        </>
      )}
      {name === 'termometro' && (
        <>
          <path d="M10 4.5H14V13.8A3.5 3.5 0 1 1 10 13.8Z" {...common} />
          <path d="M14 7.5H17M14 10.5H16.5" {...common} />
        </>
      )}
      {name === 'mas' && <path d="M12 5V19M5 12H19" {...common} />}
      {name === 'menos' && <path d="M5 12H19" {...common} />}
      {name === 'cerrar' && <path d="M6 6L18 18M18 6L6 18" {...common} />}
      {(name === 'chevron-abajo' || name === 'abajo') && (
        <path d="M6 9L12 15L18 9" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" stroke="currentColor" />
      )}
      {name === 'cafe' && (
        <>
          <path d="M4.5 7.5H16.5V14.5A4.5 4.5 0 0 1 12 19H9A4.5 4.5 0 0 1 4.5 14.5Z" {...common} />
          <path d="M16.5 9H18.5A2 2 0 0 1 20.5 11V11.5A2 2 0 0 1 18.5 13.5H16.5" {...common} />
          <path d="M3.5 21H17.5" {...common} />
        </>
      )}
      {name === 'remoto' && (
        <>
          <rect x="3.5" y="5" width="17" height="11.5" {...common} />
          <path d="M2 19.5H22" {...common} />
        </>
      )}
      {name === 'calendario' && (
        <>
          <rect x="3.25" y="5.25" width="17.5" height="15.5" {...common} />
          <path d="M3.25 9.75H20.75M8 2.5V6.75M16 2.5V6.75" {...common} />
          <path d="M7.5 13.5H9.5M11 13.5H13M14.5 13.5H16.5M7.5 16.75H9.5M11 16.75H13" {...common} />
        </>
      )}
      {name === 'reloj' && (
        <>
          <circle cx="12" cy="12" r="8.75" {...common} />
          <path d="M12 6.75V12H16" {...common} />
        </>
      )}
      {name === 'qr' && (
        <>
          <rect x="3.75" y="3.75" width="6.5" height="6.5" {...common} />
          <rect x="13.75" y="3.75" width="6.5" height="6.5" {...common} />
          <rect x="3.75" y="13.75" width="6.5" height="6.5" {...common} />
          <path d="M14 14H17V17H14ZM17 17H20V20H17Z" {...common} />
        </>
      )}
      {name === 'tablero' && (
        <>
          <rect x="3.25" y="4" width="4.5" height="14" {...common} />
          <rect x="9.75" y="4" width="4.5" height="10" {...common} />
          <rect x="16.25" y="4" width="4.5" height="16" {...common} />
        </>
      )}
      {name === 'campana' && (
        <>
          <path d="M6.25 10A5.75 5.75 0 0 1 17.75 10V15.25L19.75 17.25H4.25L6.25 15.25Z" {...common} />
          <path d="M9.75 17.25A2.25 2.25 0 0 0 14.25 17.25" {...common} />
          <path d="M12 2.5V4.25" {...common} />
        </>
      )}
      {name === 'ajustes' && (
        <>
          <path d="M3.5 7H13.5M17.5 7H20.5" {...common} />
          <rect x="13.5" y="4.75" width="4" height="4.5" {...common} />
          <path d="M3.5 17H6.5M10.5 17H20.5" {...common} />
          <rect x="6.5" y="14.75" width="4" height="4.5" {...common} />
        </>
      )}
      {name === 'prioridad-alta' && (
        <path
          d="M6 11L12 5L18 11M6 18L12 12L18 18"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      )}
      {name === 'link' && (
        <>
          <path d="M10.5 13.5L13.5 10.5" {...common} />
          <path
            d="M9 15L7.5 16.5A3.5 3.5 0 0 1 2.5 11.5L5.5 8.5A3.5 3.5 0 0 1 10.5 8.5"
            {...common}
          />
          <path
            d="M15 9L16.5 7.5A3.5 3.5 0 0 1 21.5 12.5L18.5 15.5A3.5 3.5 0 0 1 13.5 15.5"
            {...common}
          />
        </>
      )}
      {name === 'sol' && (
        <>
          <circle cx="12" cy="12" r="4.25" {...common} />
          <path
            d="M12 2.5V5M12 19V21.5M2.5 12H5M19 12H21.5M5.28 5.28L7.05 7.05M16.95 16.95L18.72 18.72M18.72 5.28L16.95 7.05M7.05 16.95L5.28 18.72"
            {...common}
          />
        </>
      )}
      {name === 'luna' && (
        <path
          d="M20.25 14.5A8.25 8.25 0 0 1 9.5 3.75a8.25 8.25 0 1 0 10.75 10.75Z"
          {...common}
        />
      )}
      {name === 'panel-izquierdo' && (
        <>
          <rect x="3.25" y="4.25" width="17.5" height="15.5" {...common} />
          <path d="M9.25 4.25V19.75" {...common} />
        </>
      )}
      {name === 'doble-flecha-izq' && (
        <path d="M11.5 17L6.5 12L11.5 7M17.5 17L12.5 12L17.5 7" {...common} />
      )}
      {name === 'doble-flecha-der' && (
        <path d="M6.5 17L11.5 12L6.5 7M12.5 17L17.5 12L12.5 7" {...common} />
      )}
      {name === 'mas-puntos' && (
        <>
          <circle cx="5.5" cy="12" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="18.5" cy="12" r="1.35" fill="currentColor" stroke="none" />
        </>
      )}
    </svg>
  );
}
