import React from 'react';
import type { Metadata } from 'next';
import { ConnectActivityClient } from '@/components/connect/ConnectActivityClient';
import { resolveConnectActivityMetadata } from '@/lib/sitto-metadata';

export function generateMetadata(): Metadata {
  return resolveConnectActivityMetadata();
}

export default function ConnectActivityPage() {
  return <ConnectActivityClient />;
}
