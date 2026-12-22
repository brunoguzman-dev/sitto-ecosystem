import React from 'react';

export type SittoMarkId =
  | 'ecosystem'
  | 'workspaces'
  | 'connect'
  | 'crm'
  | 'erp'
  | 'id';

export type SittoMarkSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_MAP: Record<SittoMarkSize, { px: number; cls: string }> = {
  xs: { px: 16, cls: 'w-4 h-4' },
  sm: { px: 20, cls: 'w-5 h-5' },
  md: { px: 26, cls: 'w-[26px] h-[26px]' },
  lg: { px: 34, cls: 'w-[34px] h-[34px]' },
  xl: { px: 44, cls: 'w-11 h-11' },
};

const LABEL_MAP: Record<SittoMarkId, string> = {
  ecosystem: 'Sitto Ecosystems',
  workspaces: 'Workspace',
  connect: 'Connect',
  crm: 'CRM',
  erp: 'Sitto ERP',
  id: 'Centro ID',
};

const PATH_CELDA_TT_MINIMAL =
  'M298.53 455.93C298.53 470.10 300.89 479.55 305.62 484.28C310.34 489.00 319.79 491.36 333.97 491.36C338.69 491.36 343.22 491.17 347.55 490.77C351.88 490.38 356.01 489.79 359.95 489.00L359.95 553.97C352.87 555.15 344.99 555.93 336.33 556.33C327.66 556.73 319.20 556.92 310.93 556.92C297.94 556.92 285.64 556.03 274.02 554.26C262.40 552.49 252.17 549.05 243.31 543.93C234.45 538.81 227.46 531.52 222.34 522.07C217.22 512.62 214.66 500.22 214.66 484.87L214.66 304.73L163.87 304.73L163.87 248.62L214.66 248.62L214.66 157.08L298.53 157.08L298.53 248.62L404.84 248.62L404.84 157.08L488.71 157.08L488.71 248.62L550.13 248.62L550.13 304.73L488.71 304.73L488.71 455.93C488.71 470.10 491.07 479.55 495.79 484.28C500.52 489.00 509.97 491.36 524.14 491.36C528.87 491.36 533.40 491.17 537.73 490.77C542.05 490.38 546.19 489.79 550.13 489.00L550.13 553.97C543.04 555.15 535.17 555.93 526.50 556.33C517.84 556.73 509.38 556.92 501.11 556.92C488.11 556.92 475.81 556.03 464.19 554.26C452.58 552.49 442.34 549.05 433.48 543.93C424.62 538.81 417.64 531.52 412.52 522.07C407.40 512.62 404.84 500.22 404.84 484.87L404.84 304.73L298.53 304.73Z';

/**
 * Isotipos ultra minimalistas de Sitto Ecosystems (grilla óptica 24x24).
 * - Workspaces: abstracción Kanban de 3 columnas.
 * - Connect: dos arcos abiertos de encuentro en torno a un punto de conexión.
 * - ERP: matriz arquitectónica de gestión y balance modular.
 * - ID: abstracción geométrica pura de persona.
 * - Ecosystem: monograma oficial tt + acento de plataforma.
 */
export function SittoSolutionMark({
  id,
  size = 'md',
  className = '',
}: {
  id: SittoMarkId;
  size?: SittoMarkSize;
  className?: string;
}) {
  const { px, cls } = SIZE_MAP[size];

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={px}
      height={px}
      role="img"
      aria-label={LABEL_MAP[id]}
      className={`block shrink-0 select-none text-[var(--studio-ink)] ${cls} ${className}`}
      style={{ maxWidth: '100%', height: 'auto', display: 'block' }}
    >
      {/* Workspaces — Kanban (3 columnas geométricas limpias) */}
      {id === 'workspaces' && (
        <>
          <rect x="3" y="4" width="4.5" height="16" rx="1.5" fill="currentColor" />
          <rect
            x="9.75"
            y="4"
            width="4.5"
            height="10"
            rx="1.5"
            fill="currentColor"
            fillOpacity="0.68"
          />
          <rect
            x="16.5"
            y="4"
            width="4.5"
            height="13.5"
            rx="1.5"
            className="fill-[#6E8B14] dark:fill-[#B4D927]"
          />
        </>
      )}

      {/* Connect — Servicios y encuentro (dos arcos abiertos + nodo central) */}
      {id === 'connect' && (
        <>
          <path
            d="M5.5 15.75A7.5 7.5 0 0 1 15.75 5.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.35"
            strokeLinecap="round"
          />
          <path
            d="M18.5 8.25A7.5 7.5 0 0 1 8.25 18.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.35"
            strokeLinecap="round"
          />
          <circle
            cx="12"
            cy="12"
            r="3"
            className="fill-[#6E8B14] dark:fill-[#B4D927]"
          />
        </>
      )}

      {/* CRM — Pipeline comercial (3 barras progresivas centradas + nodo de conversión) */}
      {id === 'crm' && (
        <>
          <rect x="3" y="4" width="18" height="3.75" rx="1.5" fill="currentColor" />
          <rect
            x="5.75"
            y="9.75"
            width="12.5"
            height="3.75"
            rx="1.5"
            fill="currentColor"
            fillOpacity="0.68"
          />
          <rect
            x="8.75"
            y="15.5"
            width="6.5"
            height="3.25"
            rx="1.5"
            fill="currentColor"
            fillOpacity="0.34"
          />
          <circle
            cx="12"
            cy="20.75"
            r="1.75"
            className="fill-[#6E8B14] dark:fill-[#B4D927]"
          />
        </>
      )}

      {/* ERP — Gestión empresarial (barra superior de balance + bloques modulares) */}
      {id === 'erp' && (
        <>
          <rect x="3" y="4" width="18" height="4" rx="1.5" fill="currentColor" />
          <rect
            x="3"
            y="10.25"
            width="7.5"
            height="9.75"
            rx="1.5"
            fill="currentColor"
            fillOpacity="0.68"
          />
          <rect
            x="12.75"
            y="10.25"
            width="8.25"
            height="4"
            rx="1.5"
            className="fill-[#6E8B14] dark:fill-[#B4D927]"
          />
          <rect
            x="12.75"
            y="16.25"
            width="8.25"
            height="3.75"
            rx="1.5"
            fill="currentColor"
            fillOpacity="0.34"
          />
        </>
      )}

      {/* ID — Persona (círculo + arco minimalista) */}
      {id === 'id' && (
        <>
          <circle
            cx="12"
            cy="7.5"
            r="3.25"
            className="fill-[#6E8B14] dark:fill-[#B4D927]"
          />
          <path
            d="M5.25 19.25C5.25 15.8 8.25 13.5 12 13.5C15.75 13.5 18.75 15.8 18.75 19.25"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.35"
            strokeLinecap="round"
          />
        </>
      )}

      {/* Ecosystem — Monograma oficial tt sin caja + punto acento */}
      {id === 'ecosystem' && (
        <>
          <g transform="translate(-2.2 -1.2) scale(0.0375)">
            <path d={PATH_CELDA_TT_MINIMAL} fill="currentColor" />
          </g>
          <circle
            cx="19.5"
            cy="5.25"
            r="2"
            className="fill-[#6E8B14] dark:fill-[#B4D927]"
          />
        </>
      )}
    </svg>
  );
}

export function SittoSolutionBadge({
  id,
  name,
  roleLabel,
  size = 'sm',
}: {
  id: SittoMarkId;
  name: string;
  roleLabel?: string;
  size?: SittoMarkSize;
}) {
  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <SittoSolutionMark id={id} size={size} />
      <span className="min-w-0 flex flex-col">
        <span className="text-xs font-semibold text-[var(--studio-ink)] truncate leading-tight">
          {name}
        </span>
        {roleLabel && (
          <span className="text-[10.5px] text-[var(--studio-muted)] truncate leading-tight">
            {roleLabel}
          </span>
        )}
      </span>
    </span>
  );
}
