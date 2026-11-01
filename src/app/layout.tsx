import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Sitto Ops | Orquestación Roche Diagnostics (ATL Logística Paraguay)',
  description:
    'Papel en mano, radar en pantalla. Orquestación de equipos, zonas físicas y legajos en tiempo real.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  themeColor: '#0E1210',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className="min-h-screen bg-papel text-tinta selection:bg-oliva selection:text-white">
        {children}
      </body>
    </html>
  );
}
