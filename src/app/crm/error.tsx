'use client';

import React from 'react';
import { StudioRouteError } from '@/components/common/StudioRouteError';

export default function CrmError({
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
      title="Error al cargar Sitto CRM"
      backHref="/crm"
      backLabel="Volver a CRM"
    />
  );
}
