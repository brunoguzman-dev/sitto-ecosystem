import React from 'react';
import {
  SittoSolutionMark,
  type SittoMarkId,
  type SittoMarkSize,
} from '@/components/brand/SittoSolutionMarks';
import type { SittoModuleIconKey } from '@/config/sitto-ecosystem';

const ICON_TO_MARK: Record<SittoModuleIconKey, SittoMarkId> = {
  'folder-kanban': 'workspaces',
  compass: 'connect',
  target: 'crm',
  'shield-check': 'id',
  'building-2': 'erp',
};

export function EcosystemModuleIcon({
  icon,
  moduleId,
  size = 'md',
  className = '',
}: {
  icon: SittoModuleIconKey;
  moduleId?: SittoMarkId;
  size?: SittoMarkSize;
  className?: string;
}) {
  const resolvedId = moduleId ?? ICON_TO_MARK[icon];
  return <SittoSolutionMark id={resolvedId} size={size} className={className} />;
}
