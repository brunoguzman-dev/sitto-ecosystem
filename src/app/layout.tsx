import type { Metadata, Viewport } from 'next';
import './globals.css';
import { PwaRegistrar } from '@/components/PwaRegistrar';

export const metadata: Metadata = {
  title: 'Sitto Ops — Roche Diagnostics | ATL Logística',
  description:
    'Sitto Ops — Módulo de Orquestación de Equipos, Zonas y Tareas Logísticas en tiempo real con modo guantes y operación offline.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Sitto Ops',
  },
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
        <PwaRegistrar />
      </body>
    </html>
  );
}
