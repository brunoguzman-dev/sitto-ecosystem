'use client';

import React from 'react';
import { StudioRouteError } from '@/components/common/StudioRouteError';

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <StudioRouteError
      error={error}
      reset={reset}
      backHref="/home"
      backLabel="Volver a Inicio"
    />
  );
}
