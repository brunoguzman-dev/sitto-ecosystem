import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { resolveErpMetadata } from '@/lib/sitto-metadata';

export const metadata: Metadata = resolveErpMetadata();

export default function ErpLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Módulo Sitto ERP deshabilitado hasta su lanzamiento oficial.
  notFound();
  return <>{children}</>;
}
