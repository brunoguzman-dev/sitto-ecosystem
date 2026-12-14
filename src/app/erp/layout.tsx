import React from 'react';
import type { Metadata } from 'next';
import { resolveErpMetadata } from '@/lib/sitto-metadata';

export const metadata: Metadata = resolveErpMetadata();

export default function ErpLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
