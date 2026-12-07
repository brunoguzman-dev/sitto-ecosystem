'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, QrCode, User } from 'lucide-react';

export interface WorkspacesQrPassCardProps {
  passCode: string;
  qrPayload: string;
  pin?: string | null;
  guestName: string;
  spaceName: string;
  scheduleLabel: string;
  statusLabel?: string;
}

export function WorkspacesQrPassCard({
  passCode,
  qrPayload,
  pin,
  guestName,
  spaceName,
  scheduleLabel,
  statusLabel,
}: WorkspacesQrPassCardProps) {
  const [svgModel, setSvgModel] = useState<{ size: number; path: string } | null>(
    null
  );

  useEffect(() => {
    let active = true;
    import('qrcode')
      .then((mod) => {
        const QRCode = mod.default ?? mod;
        const qr = QRCode.create(qrPayload, { errorCorrectionLevel: 'M' });
        const size = qr.modules.size;
        let d = '';
        for (let r = 0; r < size; r += 1) {
          for (let c = 0; c < size; c += 1) {
            if (qr.modules.get(r, c)) {
              d += `M${c},${r}h1v1h-1z`;
            }
          }
        }
        if (active) {
          setSvgModel({ size, path: d });
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [qrPayload]);

  return (
    <div className="studio-elevated rounded-2xl border border-[#6E8B14]/40 p-4 flex flex-col sm:flex-row items-center gap-4">
      <div className="shrink-0 rounded-xl bg-white p-2.5 border border-[var(--studio-border-strong)]">
        {svgModel ? (
          <svg
            role="img"
            aria-label={`Código QR de acceso ${passCode}`}
            viewBox={`-1 -1 ${svgModel.size + 2} ${svgModel.size + 2}`}
            width={116}
            height={116}
            shapeRendering="crispEdges"
          >
            <rect
              x={-1}
              y={-1}
              width={svgModel.size + 2}
              height={svgModel.size + 2}
              fill="#FFFFFF"
            />
            <path d={svgModel.path} fill="#0E1210" />
          </svg>
        ) : (
          <div className="h-[116px] w-[116px] flex items-center justify-center text-[#0E1210]">
            <QrCode className="h-10 w-10 opacity-40" />
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0 space-y-1.5 text-center sm:text-left">
        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
          <span className="inline-flex items-center gap-1 rounded-md bg-[#243016] px-2 py-0.5 font-mono text-[11px] font-bold text-[#EBF1DC] tabular-nums">
            <QrCode className="h-3 w-3 text-[#B4D927]" />
            {passCode}
          </span>
          {statusLabel && (
            <span className="inline-flex items-center gap-1 rounded-md border border-[#6E8B14]/35 bg-[#6E8B14]/10 px-2 py-0.5 text-[10px] font-bold text-[#495F08] dark:text-[#CBE766]">
              <CheckCircle2 className="h-3 w-3" />
              {statusLabel}
            </span>
          )}
        </div>

        <p className="text-sm font-bold text-[var(--studio-ink)] truncate">
          {spaceName}
        </p>

        <p className="text-xs text-[var(--studio-muted)] inline-flex items-center gap-1.5">
          <User className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
          <span>{guestName}</span>
          <span className="tabular-nums">· {scheduleLabel}</span>
        </p>

        {pin && (
          <div className="pt-1 flex items-center justify-center sm:justify-start gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#6E8B14]/45 bg-[#B4D927]/15 px-2.5 py-1 text-xs font-bold text-[var(--studio-ink)] tabular-nums">
              <KeyRound className="h-3.5 w-3.5 text-[#495F08] dark:text-[#CBE766]" />
              PIN único de ingreso: <span className="font-mono tracking-widest">{pin}</span>
            </span>
          </div>
        )}

        <p className="text-[10.5px] text-[var(--studio-muted)] truncate">
          Payload QR: <code className="font-mono">{qrPayload}</code>
        </p>
      </div>
    </div>
  );
}
