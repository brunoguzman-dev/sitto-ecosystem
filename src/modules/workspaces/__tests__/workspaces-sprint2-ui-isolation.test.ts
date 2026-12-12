import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  WorkspacesClientError,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import {
  buildSubGroupSlices,
  buildTaskGroups,
} from '@/components/workspaces/views/types';
import type {
  ProjectMemberDto,
  TaskSummaryDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';

const MVP_UI_FILES = [
  'src/app/workspaces/page.tsx',
  'src/components/workspaces/WorkspacesAgileOverview.tsx',
  'src/components/workspaces/WorkspacesProjectsBoard.tsx',
  'src/components/workspaces/WorkspacesTaskForumDrawer.tsx',
  'src/components/workspaces/WorkspacesKanbanSettingsModal.tsx',
  'src/components/workspaces/WorkspacesTeamModalityPanel.tsx',
  'src/components/workspaces/WorkspacesSeatsSubscriptionPanel.tsx',
  'src/components/workspaces/WorkspacesProjectSettingsPanel.tsx',
  'src/components/workspaces/WorkspacesSwitcherBar.tsx',
  'src/components/workspaces/WorkspacesAccountSettingsPanel.tsx',
  'src/components/workspaces/WorkspacesAllWorkView.tsx',
  'src/components/workspaces/WorkspacesTypesWorkflowsPanel.tsx',
  'src/components/workspaces/WorkspacesInitiativesPanel.tsx',
  'src/components/workspaces/WorkspacesDashboardsPanel.tsx',
  'src/components/workspaces/views/useProjectBoardController.ts',
  'src/components/workspaces/views/WorkspacesDisplayToolbar.tsx',
  'src/components/workspaces/views/WorkspacesBoardView.tsx',
  'src/components/workspaces/views/WorkspacesListView.tsx',
  'src/components/workspaces/views/WorkspacesTableView.tsx',
];

function makeTask(overrides: Partial<TaskSummaryDto> = {}): TaskSummaryDto {
  return {
    taskId: '0195f1e2-0000-7000-8000-000000000001',
    projectId: '0195f1e2-0000-7000-8000-000000000010',
    parentTaskId: null,
    boardId: null,
    columnId: null,
    code: 'SQ1-1',
    title: 'Tarea de prueba',
    description: '',
    status: 'TODO',
    priority: 'MEDIUM',
    areaTag: 'General',
    labels: [],
    startAt: null,
    dueAt: null,
    sequenceNum: 1,
    sortOrder: 65535,
    stateGroup: 'UNSTARTED',
    position: 0,
    version: 1,
    checklist: [],
    assignees: [],
    subtaskCount: 0,
    subtaskDoneCount: 0,
    attachmentCount: 0,
    commentCount: 0,
    createdBy: '0195f1e2-0000-7000-8000-000000000099',
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

describe('Sprint 2 — Unificación workspacesFetch, Vistas Plane y Aislamiento UI MVP', () => {
  it('workspacesFetch asigna Content-Type JSON en string y lo omite en FormData', async () => {
    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; headers: Headers }> = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        headers: new Headers(init?.headers),
      });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'x-request-id': 'req-123',
          'X-Response-Time-Ms': '12',
        },
      });
    }) as typeof fetch;

    try {
      const jsonRes = await workspacesFetch<{ ok: boolean }>(
        '/api/v1/workspaces/test',
        {
          method: 'POST',
          body: JSON.stringify({ hello: 'world' }),
        }
      );
      expect(jsonRes.data.ok).toBe(true);
      expect(jsonRes.requestId).toBe('req-123');
      expect(jsonRes.responseTimeMs).toBe(12);
      expect(calls[0].headers.get('Content-Type')).toBe('application/json');

      const fd = new FormData();
      fd.append('title', 'Adjunto');
      await workspacesFetch('/api/v1/workspaces/upload', {
        method: 'POST',
        body: fd,
        headers: { 'Content-Type': 'application/json' },
      });
      expect(calls[1].headers.has('Content-Type')).toBe(false);

      // Error HTTP estructurado
      globalThis.fetch = vi.fn(async () => {
        return new Response(
          JSON.stringify({
            ok: false,
            code: 'RELATION_CYCLE_DETECTED',
            error: 'Ciclo detectado',
          }),
          { status: 422, headers: { 'x-request-id': 'req-err' } }
        );
      }) as typeof fetch;

      await expect(
        workspacesFetch('/api/v1/workspaces/fail')
      ).rejects.toMatchObject({
        name: 'WorkspacesClientError',
        status: 422,
        code: 'RELATION_CYCLE_DETECTED',
        requestId: 'req-err',
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('buildTaskGroups y buildSubGroupSlices agrupan por STATE_GROUP, PRIORITY, ASSIGNEE y NONE', () => {
    const memberA: ProjectMemberDto = {
      projectId: '0195f1e2-0000-7000-8000-000000000010',
      sittoAccountId: '0195f1e2-0000-7000-8000-0000000000a1',
      handle: 'ana',
      fullName: 'Ana Dev',
      email: 'ana@sitto.test.py',
      avatarUrl: null,
      especialidad: 'Backend',
      area: 'Ingeniería',
      equipoNombre: 'Core',
      horarioHabitual: '08:00-17:00',
      projectRole: 'MEMBER',
      workModality: 'REMOTO',
      weeklySchedule: {
        LUN: 'REMOTO',
        MAR: 'REMOTO',
        MIE: 'REMOTO',
        JUE: 'OFICINA',
        VIE: 'OFICINA',
        SAB: 'REMOTO',
      },
      joinedAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    };

    const tasks = [
      makeTask({
        taskId: 't1',
        status: 'DONE',
        stateGroup: 'COMPLETED',
        priority: 'URGENT',
        assignees: [
          {
            sittoAccountId: memberA.sittoAccountId,
            handle: memberA.handle,
            fullName: memberA.fullName,
            avatarUrl: null,
            workModality: 'REMOTO',
          },
        ],
      }),
      makeTask({
        taskId: 't2',
        status: 'IN_PROGRESS',
        stateGroup: 'STARTED',
        priority: 'LOW',
        assignees: [],
      }),
    ];

    const byState = buildTaskGroups({
      tasks,
      groupBy: 'STATE_GROUP',
      boardColumns: [],
      members: [memberA],
    });
    expect(byState).toHaveLength(5);
    expect(byState.find((g) => g.key === 'COMPLETED')?.tasks).toHaveLength(1);
    expect(byState.find((g) => g.key === 'STARTED')?.tasks).toHaveLength(1);

    const byPrio = buildTaskGroups({
      tasks,
      groupBy: 'PRIORITY',
      boardColumns: [],
      members: [memberA],
    });
    expect(byPrio.find((g) => g.key === 'URGENT')?.tasks).toHaveLength(1);
    expect(byPrio.find((g) => g.key === 'LOW')?.tasks).toHaveLength(1);

    const byAssignee = buildTaskGroups({
      tasks,
      groupBy: 'ASSIGNEE',
      boardColumns: [],
      members: [memberA],
    });
    expect(
      byAssignee.find((g) => g.key === memberA.sittoAccountId)?.tasks
    ).toHaveLength(1);
    expect(byAssignee.find((g) => g.key === 'UNASSIGNED')?.tasks).toHaveLength(
      1
    );

    const slices = buildSubGroupSlices({
      tasks,
      subGroupBy: 'PRIORITY',
      members: [memberA],
    });
    expect(slices.find((s) => s.key === 'URGENT')?.tasks).toHaveLength(1);
  });

  it('componentes MVP de Workspaces no usan fetch() crudo, SITTO_MANAGED_SPACES, WorkspacesService ni border-l-4, y Board < 500 LOC', () => {
    const root = process.cwd();

    for (const rel of MVP_UI_FILES) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      expect(content, `${rel} no debe llamar fetch() crudo`).not.toMatch(
        /\bfetch\s*\(/
      );
      expect(
        content,
        `${rel} no debe referenciar SITTO_MANAGED_SPACES`
      ).not.toContain('SITTO_MANAGED_SPACES');
      expect(
        content,
        `${rel} no debe referenciar WorkspacesService en memoria`
      ).not.toContain('WorkspacesService');
      expect(
        content,
        `${rel} no debe usar border-l-4 (Precision Studio)`
      ).not.toContain('border-l-4');
    }

    const boardLoc = fs
      .readFileSync(
        path.join(root, 'src/components/workspaces/WorkspacesProjectsBoard.tsx'),
        'utf8'
      )
      .split('\n').length;
    expect(boardLoc).toBeLessThan(500);
  });
});
