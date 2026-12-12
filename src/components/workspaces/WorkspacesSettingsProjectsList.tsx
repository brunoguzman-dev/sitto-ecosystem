'use client';

import { useEffect, useState } from 'react';
import { FolderKanban, Settings2 } from 'lucide-react';
import { WorkspaceLoadingCard } from '@/components/workspaces/WorkspacesUiPrimitives';
import { workspacesFetch } from '@/lib/sitto-workspaces-client';

interface ProjectRow {
  projectId: string;
  name: string;
  code?: string | null;
  color?: string | null;
  visibility?: string | null;
}

export function WorkspacesSettingsProjectsList({
  onOpenSettings,
  refreshNonce = 0,
}: {
  onOpenSettings: (projectId: string) => void;
  refreshNonce?: number;
}) {
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await workspacesFetch<{ projects?: ProjectRow[] }>(
          '/api/v1/workspaces/projects?limit=50',
        );
        if (!cancelled) setProjects(data.projects ?? []);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'No se pudieron cargar los proyectos.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshNonce]);

  if (error) {
    return <p className="rounded-xl border border-[var(--studio-border)] p-4 text-sm text-[var(--studio-body)]">{error}</p>;
  }
  if (!projects) return <WorkspaceLoadingCard text="Cargando proyectos..." />;

  return (
    <section className="space-y-3 rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-4">
      <p className="text-sm text-[var(--studio-body)]">
        Cada proyecto tiene sus propios miembros, equipos, columnas y visibilidad. Elegí uno para editar sus ajustes.
      </p>
      {projects.length === 0 ? (
        <p className="text-sm text-[var(--studio-muted)]">Este workspace todavía no tiene proyectos.</p>
      ) : (
        <ul className="divide-y divide-[var(--studio-border)]">
          {projects.map((p) => (
            <li key={p.projectId} className="flex items-center gap-3 py-2.5">
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
                style={{ backgroundColor: p.color || '#6E8B14' }}
              >
                <FolderKanban className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-[var(--studio-ink)]">{p.name}</p>
                {p.code ? <p className="font-mono text-xs text-[var(--studio-muted)]">{p.code}</p> : null}
              </div>
              <button
                type="button"
                onClick={() => onOpenSettings(p.projectId)}
                className="flex min-h-[40px] items-center gap-1.5 rounded-[9px] border border-[var(--studio-border)] px-3 text-xs font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Ajustes
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
