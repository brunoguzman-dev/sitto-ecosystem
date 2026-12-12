'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { FolderKanban, Hash, Search, Users } from 'lucide-react';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import { PlaneToolbarHeader } from '@/components/studio/PlaneOperatePrimitives';
import {
  WorkspaceMemberProfileModal,
  type PublicMemberProfile,
} from '@/components/workspaces/WorkspaceMemberProfileModal';
import { WorkspaceLoadingCard, WorkspaceSubTabs } from '@/components/workspaces/WorkspacesUiPrimitives';
import { getActiveWorkspaceScope, workspacesFetch } from '@/lib/sitto-workspaces-client';

const WorkspacesTeamsPanel = dynamic(
  () => import('@/components/workspaces/WorkspacesTeamsPanel').then((m) => m.WorkspacesTeamsPanel),
  { ssr: false, loading: () => <WorkspaceLoadingCard text="Cargando equipos..." /> },
);

type DirTab = 'MIEMBROS' | 'EQUIPOS' | 'CARGA' | 'PROYECTO';

interface OrgRef {
  orgId: string;
  companyCode: string;
  legalName: string;
}

interface OrgMember {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  displayTitle?: string | null;
  bio?: string | null;
  avatarAccent?: string | null;
  skills?: string[];
  companyRole: string;
  teamName?: string | null;
  department?: string | null;
}

interface ProjectRow {
  projectId: string;
  name: string;
  code?: string | null;
}

interface ProjectMember {
  sittoAccountId: string;
  handle: string;
  fullName: string;
  email: string | null;
  avatarUrl: string | null;
  displayTitle?: string | null;
  bio?: string | null;
  avatarAccent?: string | null;
  skills?: string[];
  projectRole: string;
  area?: string | null;
  equipoNombre?: string | null;
}

const ROLE_LABELS: Record<string, string> = {
  ADMIN_CORP: 'Administrador',
  LIDER_EQUIPO: 'Líder',
  COLABORADOR: 'Miembro',
  GUEST: 'Invitado',
  ADMIN: 'Administrador',
  LEAD: 'Líder',
  MEMBER: 'Miembro',
  VIEWER: 'Observador',
};

function roleLabel(r: string): string {
  return ROLE_LABELS[r] ?? r;
}

export function WorkspacesDirectoryView({
  refreshNonce = 0,
  onOpenProject,
  onOpenTask,
}: {
  refreshNonce?: number;
  onOpenProject?: (projectId: string) => void;
  onOpenTask?: (taskId: string, projectId?: string) => void;
}) {
  const [tab, setTab] = useState<DirTab>('MIEMBROS');
  const [org, setOrg] = useState<OrgRef | null>(null);
  const [members, setMembers] = useState<OrgMember[] | null>(null);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [projectId, setProjectId] = useState<string>('');
  const [projectMembers, setProjectMembers] = useState<ProjectMember[] | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PublicMemberProfile | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const ctx = await workspacesFetch<{
        context?: { workspaces?: OrgRef[] };
      }>('/api/v1/iam/account/context');
      const list = ctx.data.context?.workspaces ?? [];
      const scope = getActiveWorkspaceScope();
      const active =
        list.find((w) => w.orgId === scope || w.companyCode === scope) ?? list[0] ?? null;
      setOrg(active);
      if (active) {
        const res = await workspacesFetch<{ members?: OrgMember[] }>(
          `/api/v1/iam/organizations/members?companyCode=${encodeURIComponent(active.companyCode)}`,
        );
        setMembers(res.data.members ?? []);
      } else {
        setMembers([]);
      }
      const pr = await workspacesFetch<{ projects?: ProjectRow[] }>('/api/v1/workspaces/projects?limit=50');
      const rows = pr.data.projects ?? [];
      setProjects(rows);
      setProjectId((cur) => cur || rows[0]?.projectId || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el directorio.');
      setMembers([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshNonce]);

  useEffect(() => {
    if (tab !== 'PROYECTO' || !projectId) return;
    let cancelled = false;
    setProjectMembers(null);
    (async () => {
      try {
        const res = await workspacesFetch<{ members?: ProjectMember[] }>(
          `/api/v1/workspaces/projects/${projectId}`,
        );
        if (!cancelled) setProjectMembers(res.data.members ?? []);
      } catch {
        if (!cancelled) setProjectMembers([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, projectId]);

  const q = query.trim().toLowerCase();
  const matches = (parts: Array<string | null | undefined>) =>
    !q || parts.some((p) => (p ?? '').toLowerCase().includes(q));

  const grouped = useMemo(() => {
    const filtered = (members ?? []).filter((m) =>
      matches([m.fullName, m.handle, m.displayTitle, roleLabel(m.companyRole)]),
    );
    const order = ['ADMIN_CORP', 'LIDER_EQUIPO', 'COLABORADOR', 'GUEST'];
    return order
      .map((r) => ({ role: r, items: filtered.filter((m) => m.companyRole === r) }))
      .filter((g) => g.items.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, q]);

  const groupedProject = useMemo(() => {
    const filtered = (projectMembers ?? []).filter((m) =>
      matches([m.fullName, m.handle, m.displayTitle, roleLabel(m.projectRole)]),
    );
    const roles = Array.from(new Set(filtered.map((m) => m.projectRole)));
    return roles.map((r) => ({ role: r, items: filtered.filter((m) => m.projectRole === r) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectMembers, q]);

  const open = (m: OrgMember | ProjectMember) => {
    const role = 'companyRole' in m ? m.companyRole : m.projectRole;
    setSelected({
      id: m.sittoAccountId,
      fullName: m.fullName,
      handle: m.handle,
      email: m.email || null,
      avatarUrl: m.avatarUrl,
      avatarAccent: m.avatarAccent,
      displayTitle: m.displayTitle,
      bio: m.bio,
      role: roleLabel(role),
      teamName: 'teamName' in m ? m.teamName : (m as ProjectMember).equipoNombre,
      department: 'department' in m ? m.department : (m as ProjectMember).area,
      skills: m.skills,
    });
  };

  const MemberRow = ({ m }: { m: OrgMember | ProjectMember }) => (
    <li>
      <button
        type="button"
        onClick={() => open(m)}
        className="flex min-h-[48px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-[var(--studio-elevated)]"
      >
        <SittoUserAvatar
          name={m.fullName}
          avatarUrl={m.avatarUrl ?? undefined}
          accentColor={m.avatarAccent ?? undefined}
          size="md"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-[var(--studio-ink)]">{m.fullName}</span>
          <span className="block truncate text-xs text-[var(--studio-muted)]">
            <span className="font-mono">@{m.handle}</span>
            {m.displayTitle ? ` · ${m.displayTitle}` : ''}
          </span>
        </span>
      </button>
    </li>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PlaneToolbarHeader
        title="Equipos"
        subtitle={
          org
            ? `${org.legalName} · personas, equipos y carga de trabajo.`
            : 'Personas, equipos y carga de trabajo.'
        }
      />

      <WorkspaceSubTabs
        tabs={[
          { id: 'MIEMBROS', label: 'Miembros' },
          { id: 'EQUIPOS', label: 'Equipos' },
          { id: 'PROYECTO', label: 'Por proyecto' },
          { id: 'CARGA', label: 'Carga de trabajo' },
        ]}
        active={tab}
        onSelect={setTab}
      />

      {(tab === 'MIEMBROS' || tab === 'PROYECTO') && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3">
            <Search className="h-4 w-4 shrink-0 text-[var(--studio-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nombre, @usuario, rol o título"
              aria-label="Buscar personas"
              className="min-w-0 flex-1 bg-transparent text-sm text-[var(--studio-ink)] outline-none"
            />
          </label>
          {tab === 'PROYECTO' && (
            <select
              aria-label="Proyecto"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="min-h-[40px] rounded-[10px] border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 text-sm text-[var(--studio-ink)]"
            >
              {projects.map((p) => (
                <option key={p.projectId} value={p.projectId}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {error && (
        <p className="rounded-xl border border-[var(--studio-border)] p-3 text-sm text-[var(--studio-body)]">{error}</p>
      )}

      {tab === 'MIEMBROS' &&
        (members === null ? (
          <WorkspaceLoadingCard text="Cargando miembros..." />
        ) : grouped.length === 0 ? (
          <p className="rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 text-sm text-[var(--studio-muted)]">
            No hay miembros que coincidan.
          </p>
        ) : (
          <div className="space-y-4 rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
            {grouped.map((g) => (
              <section key={g.role}>
                <h3 className="flex items-center gap-1.5 px-2.5 pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--studio-muted)]">
                  <Hash className="h-3.5 w-3.5" />
                  <span>
                    {roleLabel(g.role)} <span className="tabular-nums">— {g.items.length}</span>
                  </span>
                </h3>
                <ul>
                  {g.items.map((m) => (
                    <MemberRow key={m.sittoAccountId} m={m} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ))}

      {tab === 'PROYECTO' &&
        (projects.length === 0 ? (
          <p className="flex items-center gap-2 rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-6 text-sm text-[var(--studio-muted)]">
            <FolderKanban className="h-4 w-4" /> Todavía no hay proyectos en este workspace.
          </p>
        ) : projectMembers === null ? (
          <WorkspaceLoadingCard text="Cargando equipo del proyecto..." />
        ) : (
          <div className="space-y-4 rounded-2xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
            {groupedProject.length === 0 && (
              <p className="p-3 text-sm text-[var(--studio-muted)]">Sin integrantes para mostrar.</p>
            )}
            {groupedProject.map((g) => (
              <section key={g.role}>
                <h3 className="flex items-center gap-1.5 px-2.5 pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--studio-muted)]">
                  <Users className="h-3.5 w-3.5" />
                  <span>
                    {roleLabel(g.role)} <span className="tabular-nums">— {g.items.length}</span>
                  </span>
                </h3>
                <ul>
                  {g.items.map((m) => (
                    <MemberRow key={m.sittoAccountId} m={m} />
                  ))}
                </ul>
              </section>
            ))}
            {projectId && onOpenProject && (
              <button
                type="button"
                onClick={() => onOpenProject(projectId)}
                className="min-h-[40px] rounded-[9px] border border-[var(--studio-border)] px-3 text-xs font-semibold text-[var(--studio-body)] hover:bg-[var(--studio-elevated)]"
              >
                Abrir proyecto
              </button>
            )}
          </div>
        ))}

      {tab === 'EQUIPOS' && (
        <WorkspacesTeamsPanel
          mode="TEAMS"
          refreshNonce={refreshNonce}
          onOpenProject={onOpenProject}
          onOpenTask={onOpenTask}
        />
      )}
      {tab === 'CARGA' && (
        <WorkspacesTeamsPanel
          mode="WORKLOAD"
          refreshNonce={refreshNonce}
          onOpenProject={onOpenProject}
          onOpenTask={onOpenTask}
        />
      )}

      <WorkspaceMemberProfileModal member={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
