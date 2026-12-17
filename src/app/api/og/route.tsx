import { ImageResponse } from 'next/og';
import type { NextRequest } from 'next/server';

export const runtime = 'edge';

const TT_PATH =
  'M41.81 63.86C41.81 65.84 42.14 67.16 42.80 67.83C43.47 68.49 44.79 68.82 46.77 68.82C47.44 68.82 48.07 68.79 48.68 68.74C49.28 68.68 49.86 68.60 50.41 68.49L50.41 77.59C49.42 77.75 48.32 77.86 47.10 77.92C45.89 77.97 44.71 78.00 43.55 78.00C41.73 78.00 40.01 77.88 38.38 77.63C36.75 77.38 35.32 76.90 34.08 76.18C32.84 75.46 31.86 74.44 31.14 73.12C30.42 71.80 30.06 70.06 30.06 67.91L30.06 42.68L22.95 42.68L22.95 34.82L30.06 34.82L30.06 22.00L41.81 22.00L41.81 34.82L56.70 34.82L56.70 22.00L68.45 22.00L68.45 34.82L77.05 34.82L77.05 42.68L68.45 42.68L68.45 63.86C68.45 65.84 68.78 67.16 69.44 67.83C70.10 68.49 71.42 68.82 73.41 68.82C74.07 68.82 74.71 68.79 75.31 68.74C75.92 68.68 76.50 68.60 77.05 68.49L77.05 77.59C76.06 77.75 74.95 77.86 73.74 77.92C72.53 77.97 71.34 78.00 70.18 78.00C68.36 78.00 66.64 77.88 65.01 77.63C63.39 77.38 61.95 76.90 60.71 76.18C59.47 75.46 58.49 74.44 57.78 73.12C57.06 71.80 56.70 70.06 56.70 67.91L56.70 42.68L41.81 42.68Z';

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const title = (
    sp.get('title') ?? 'Sitto Ecosystems — Soluciones para MiPymes en Paraguay'
  ).slice(0, 90);
  const desc = (
    sp.get('desc') ??
    'Ordená proyectos con tu equipo en Workspace, contratá aliados verificados en Connect y operá con una sola cuenta.'
  ).slice(0, 160);
  const badge = (sp.get('badge') ?? 'Sitto Ecosystems').slice(0, 32);
  const metaNote = (sp.get('meta') ?? 'Para MiPymes y equipos en Paraguay').slice(0, 56);
  const rawHost = req.nextUrl.host || 'sitto-ecosystem.vercel.app';
  const displayHost = rawHost.startsWith('localhost')
    ? 'sitto-ecosystem.vercel.app'
    : rawHost;

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          backgroundColor: '#090A0C',
          padding: '32px',
          fontFamily: 'sans-serif',
        }}
      >
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            backgroundColor: '#111318',
            border: '1px solid #22262E',
            borderRadius: '28px',
            padding: '48px 56px',
            color: '#FFFFFF',
          }}
        >
          {/* Barra superior: Isotipo SVG oficial + Badge */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <svg
                width="48"
                height="48"
                viewBox="0 0 100 100"
                xmlns="http://www.w3.org/2000/svg"
              >
                <rect x="2" y="2" width="96" height="96" rx="22" ry="22" fill="#6E8B14" />
                <path d={TT_PATH} fill="#FFFFFF" />
              </svg>
              <span
                style={{
                  fontSize: '32px',
                  fontWeight: 700,
                  letterSpacing: '-0.03em',
                  color: '#F4F5F7',
                }}
              >
                sitto
              </span>
            </div>

            <div
              style={{
                padding: '8px 18px',
                borderRadius: '999px',
                backgroundColor: 'rgba(180, 217, 39, 0.12)',
                border: '1px solid rgba(180, 217, 39, 0.35)',
                color: '#B4D927',
                fontSize: '19px',
                fontWeight: 600,
              }}
            >
              {badge}
            </div>
          </div>

          {/* Titular principal + subtítulo comercial */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '980px' }}>
            <div
              style={{
                fontSize: title.length > 52 ? '46px' : '54px',
                fontWeight: 700,
                lineHeight: 1.1,
                letterSpacing: '-0.03em',
                color: '#FFFFFF',
              }}
            >
              {title}
            </div>
            <div
              style={{
                fontSize: '24px',
                lineHeight: 1.42,
                color: '#A1A8B3',
              }}
            >
              {desc}
            </div>
          </div>

          {/* Pie de enlace */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderTop: '1px solid #22262E',
              paddingTop: '22px',
              fontSize: '19px',
              color: '#8D95A3',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '10px',
                  height: '10px',
                  borderRadius: '999px',
                  backgroundColor: '#B4D927',
                }}
              />
              <span>{metaNote}</span>
            </div>
            <span style={{ color: '#B4D927', fontWeight: 600 }}>{displayHost}</span>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
    }
  );
}
