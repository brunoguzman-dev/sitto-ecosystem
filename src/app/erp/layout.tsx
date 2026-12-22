import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { resolveErpMetadata } from '@/lib/sitto-metadata';
import { isSittoErpRouteAccessible } from '@/lib/sitto-public-flags';

export const metadata: Metadata = resolveErpMetadata();

export default function ErpLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Módulo Sitto ERP deshabilitado en producción hasta su lanzamiento oficial.
  if (!isSittoErpRouteAccessible()) {
    notFound();
  }
  return <>{children}</>;
}
