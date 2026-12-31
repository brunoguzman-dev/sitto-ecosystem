'use client';

import React from 'react';
import { StudioRouteError } from '@/components/common/StudioRouteError';

export default function ErpError({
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
      title="Error al cargar el módulo de Sitto ERP"
      backHref="/erp"
      backLabel="Volver a Sitto ERP"
    />
  );
}
