'use client';

import React from 'react';
import { StudioRouteError } from '@/components/common/StudioRouteError';

export default function WorkspacesError({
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
      title="Error al cargar Sitto Workspaces"
      backHref="/workspaces"
      backLabel="Volver a Workspaces"
    />
  );
}
