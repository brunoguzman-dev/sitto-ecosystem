import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ConnectAdminClient } from '@/components/connect/ConnectAdminClient';
import { isConnectLocalAdminRuntimeAllowed } from '@/modules/connect/connect-admin-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Consola Local Admin | Sitto Connect',
  robots: {
    index: false,
    follow: false,
  },
};

export default function ConnectAdminPage() {
  if (!isConnectLocalAdminRuntimeAllowed()) {
    notFound();
  }
  return <ConnectAdminClient />;
}
