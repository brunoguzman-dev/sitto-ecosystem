import { ImageResponse } from 'next/og';
import type { NextRequest } from 'next/server';

export const runtime = 'edge';

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const title = (sp.get('title') ?? 'Sitto — Workspaces y Gestión para Equipos').slice(0, 90);
  const desc = (
    sp.get('desc') ??
    'Organiza proyectos, tableros Kanban, iniciativas, dashboards y equipos desde un espacio rápido y unificado.'
  ).slice(0, 160);
  const badge = (sp.get('badge') ?? 'Sitto').slice(0, 32);

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#090A0C',
          color: '#FFFFFF',
          padding: '64px 72px',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                backgroundColor: '#6E8B14',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '24px',
                fontWeight: 700,
                color: '#FFFFFF',
              }}
            >
              tt
            </div>
            <span style={{ fontSize: '30px', fontWeight: 700, letterSpacing: '-0.03em' }}>
              sitto
            </span>
          </div>

          <div
            style={{
              padding: '8px 18px',
              borderRadius: '999px',
              backgroundColor: 'rgba(180, 217, 39, 0.14)',
              border: '1px solid rgba(180, 217, 39, 0.35)',
              color: '#B4D927',
              fontSize: '20px',
              fontWeight: 600,
            }}
          >
            {badge}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '980px' }}>
          <div
            style={{
              fontSize: '54px',
              fontWeight: 700,
              lineHeight: 1.12,
              letterSpacing: '-0.03em',
              color: '#FFFFFF',
            }}
          >
            {title}
          </div>
          <div
            style={{
              fontSize: '26px',
              lineHeight: 1.4,
              color: '#A1A8B3',
            }}
          >
            {desc}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: '1px solid #22262E',
            paddingTop: '24px',
            fontSize: '20px',
            color: '#7A828E',
          }}
        >
          <span>Precision Studio · Paraguay</span>
          <span style={{ color: '#B4D927' }}>sitto.app</span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
    }
  );
}
