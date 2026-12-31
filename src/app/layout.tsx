import React, { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { PwaRegistrar } from '@/components/PwaRegistrar';
import { SittoRouteProgress } from '@/components/common/SittoRouteProgress';
import { SittoThemeSynchronizer } from '@/components/common/SittoThemeSynchronizer';
import { ToastNotificacion } from '@/components/common/ToastNotificacion';
import {
  resolveHomeMetadata,
  resolveSittoBaseUrl,
  SITTO_MIPYME_KEYWORDS,
} from '@/lib/sitto-metadata';
import {
  buildOrganizationAndWebsiteJsonLd,
  serializeJsonLd,
} from '@/lib/sitto-structured-data';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sitto-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sitto-mono',
  display: 'swap',
});

const homeDefaults = resolveHomeMetadata();
const sittoBaseUrl = resolveSittoBaseUrl();
const organizationWebsiteJsonLd = serializeJsonLd(
  buildOrganizationAndWebsiteJsonLd(sittoBaseUrl.origin)
);

export const metadata: Metadata = {
  metadataBase: sittoBaseUrl,
  applicationName: 'Sitto',
  title: homeDefaults.title,
  description: homeDefaults.description,
  keywords: SITTO_MIPYME_KEYWORDS,
  authors: [{ name: 'Sitto' }],
  creator: 'Sitto',
  publisher: 'Sitto Ecosystems',
  category: 'business',
  robots: homeDefaults.robots,
  openGraph: homeDefaults.openGraph,
  twitter: homeDefaults.twitter,
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48', type: 'image/x-icon' },
      { url: '/icons/favicon-48x48.png', sizes: '48x48', type: 'image/png' },
      { url: '/icons/favicon-96x96.png', sizes: '96x96', type: 'image/png' },
      { url: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    shortcut: ['/favicon.ico'],
    apple: [
      { url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Sitto',
  },
  formatDetection: {
    telephone: false,
  },
  verification: {
    google: 'raS23QkxVi0R-6eYfex0ZY-gwsLX1sIcNeuENfjXZBY',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F7F8FA' },
    { media: '(prefers-color-scheme: dark)', color: '#090A0C' },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var root = document.documentElement;
                  var savedTheme = null;
                  try {
                    savedTheme = localStorage.getItem('sitto-theme');
                  } catch (e) {}
                  if (savedTheme !== 'OSCURO' && savedTheme !== 'CLARO') {
                    var raw = localStorage.getItem('sitto-workspace-general-v6');
                    if (raw) {
                      var parsed = JSON.parse(raw);
                      var tv = parsed && parsed.state && parsed.state.temaVisual;
                      if (tv === 'OSCURO' || tv === 'CLARO') {
                        savedTheme = tv;
                      }
                    }
                  }
                  var isDark = savedTheme === 'OSCURO';
                  root.classList.toggle('sitto-dark', isDark);
                  root.classList.remove('sitto-high-contrast');
                  var nextColor = isDark ? '#090A0C' : '#F7F8FA';
                  document.querySelectorAll('meta[name="theme-color"]').forEach(function(m) {
                    m.setAttribute('content', nextColor);
                  });
                } catch (e) {}
              })();
              window.__sittoInstallPrompt = null;
              window.addEventListener('beforeinstallprompt', function(e) {
                e.preventDefault();
                window.__sittoInstallPrompt = e;
                window.dispatchEvent(new CustomEvent('sitto:install-ready'));
              });
              window.addEventListener('appinstalled', function() {
                window.__sittoInstallPrompt = null;
              });
              ${
                process.env.NODE_ENV !== 'production'
                  ? `
              if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
                navigator.serviceWorker.getRegistrations().then(function(regs) {
                  return Promise.all(regs.map(function(r) { return r.unregister(); }));
                }).then(function() {
                  if ('caches' in window) {
                    return caches.keys().then(function(keys) {
                      return Promise.all(keys.map(function(k) { return caches.delete(k); }));
                    });
                  }
                }).then(function() {
                  if (!sessionStorage.getItem('sitto_dev_sw_reset')) {
                    sessionStorage.setItem('sitto_dev_sw_reset', '1');
                    window.location.reload();
                  }
                });
              }
              `
                  : ''
              }
            `,
          }}
        />
      </head>
      <body className="min-h-screen bg-papel text-tinta selection:bg-oliva selection:text-white">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: organizationWebsiteJsonLd }}
        />
        <Suspense fallback={null}>
          <SittoRouteProgress />
        </Suspense>
        {children}
        <ToastNotificacion />
        <SittoThemeSynchronizer />
        <PwaRegistrar />
      </body>
    </html>
  );
}
