import React from 'react';
import type { Metadata } from 'next';
import { resolveErpGateMetadata } from '@/lib/sitto-metadata';

export const metadata: Metadata = resolveErpGateMetadata('/gate');

export default function GateLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
