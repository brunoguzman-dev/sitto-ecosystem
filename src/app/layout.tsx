import type { Metadata, Viewport } from 'next';
import './globals.css';
import { PwaRegistrar } from '@/components/PwaRegistrar';

export const metadata: Metadata = {
  applicationName: 'Sitto',
  title: 'Sitto — Roche Diagnostics | ATL Logística',
  description:
    'Sitto — Aplicación operativa descargable para Celulares, Tablets y Computadoras. Orquestación de Equipos, Zonas y Tareas Logísticas en tiempo real.',
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Sitto',
  },
  formatDetection: {
    telephone: false,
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
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              window.__sittoInstallPrompt = null;
              window.addEventListener('beforeinstallprompt', function(e) {
                e.preventDefault();
                window.__sittoInstallPrompt = e;
                window.dispatchEvent(new CustomEvent('sitto:install-ready'));
              });
              window.addEventListener('appinstalled', function() {
                window.__sittoInstallPrompt = null;
              });
            `,
          }}
        />
      </head>
      <body className="min-h-screen bg-papel text-tinta selection:bg-oliva selection:text-white">
        {children}
        <PwaRegistrar />
      </body>
    </html>
  );
}
