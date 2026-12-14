import React from 'react';
import type { Metadata } from 'next';
import { resolveHomeMetadata } from '@/lib/sitto-metadata';
import HomeClientPage from './HomeClientPage';

export function generateMetadata(): Metadata {
  return resolveHomeMetadata();
}

export default function SittoHomePage() {
  return <HomeClientPage />;
}
