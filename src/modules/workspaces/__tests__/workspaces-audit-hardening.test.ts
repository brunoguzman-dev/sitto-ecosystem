import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import {
  assertOrgProjectLimitTx,
  SITTO_BETA_MAX_PROJECTS_PER_WORKSPACE,
} from '@/modules/workspaces/workspaces-subscriptions-pg.service';
import {
  wsCreateCommentSchema,
  wsCreateProjectSchema,
  wsCreateTaskSchema,
  wsKanbanMoveSchema,
  wsPushSubscribeSchema,
} from '@/modules/workspaces/workspaces-schemas';

describe('Workspaces Audit Hardening — Límites 5/2, Wallet Removal, Zod, RBAC y Kanban Lock', () => {
  it('confirma eliminación total de rutas y servicios Wallet / Espacios Físicos dentro de Workspaces', () => {
    const root = process.cwd();
    const removedPaths = [
      'src/app/api/v1/workspaces/wallet/route.ts',
      'src/app/api/v1/workspaces/reservations/route.ts',
      'src/app/api/v1/workspaces/checkin/route.ts',
      'src/app/api/v1/workspaces/walkin/route.ts',
      'src/app/api/v1/workspaces/catalog/route.ts',
      'src/components/workspaces/WorkspacesWalletPanel.tsx',
      'src/components/workspaces/WorkspacesWalletDualPanel.tsx',
      'src/components/workspaces/SittoWorkspacesExplorer.tsx',
      'src/components/workspaces/WorkspacesReservationsPanel.tsx',
      'src/modules/workspaces/workspaces-wallet-pg.service.ts',
      'src/modules/workspaces/workspaces-reservations-pg.service.ts',
      'src/modules/workspaces/workspaces.service.ts',
    ];
    for (const rel of removedPaths) {
      expect(fs.existsSync(path.join(root, rel))).toBe(false);
    }
  });

  it('valida esquemas Zod de Workspaces y rechaza payloads malformados', () => {
    expect(
      wsCreateProjectSchema.safeParse({ name: 'Proyecto Alpha' }).success
    ).toBe(true);
    expect(wsCreateProjectSchema.safeParse({ name: 'A' }).success).toBe(false);

    expect(
      wsCreateTaskSchema.safeParse({ title: 'Configurar despliegue' }).success
    ).toBe(true);
    expect(wsCreateTaskSchema.safeParse({ title: ' ' }).success).toBe(false);

    expect(
      wsKanbanMoveSchema.safeParse({
        moves: [
          {
            taskId: '01930000-0000-7000-8000-000000000001',
            targetColumnId: '01930000-0000-7000-8000-000000000002',
          },
        ],
      }).success
    ).toBe(true);
    expect(wsKanbanMoveSchema.safeParse({ moves: [] }).success).toBe(false);

    expect(wsCreateCommentSchema.safeParse({ body: 'Aprobado' }).success).toBe(
      true
    );
    expect(wsCreateCommentSchema.safeParse({ body: '' }).success).toBe(false);

    expect(
      wsPushSubscribeSchema.safeParse({
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
        keys: { p256dh: 'B'.repeat(24), auth: 'A'.repeat(16) },
      }).success
    ).toBe(true);
  });

  it('aplica el límite Beta de 5 proyectos activos por organización en assertOrgProjectLimitTx', async () => {
    expect(SITTO_BETA_MAX_PROJECTS_PER_WORKSPACE).toBe(5);
    const orgId = '01930000-0000-7000-8000-000000000010';
    const clientMock = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('FROM ws_org_subscriptions')) {
          return {
            rows: [
              {
                org_id: orgId,
                plan_code: 'FREE',
                status: 'ACTIVE',
                billing_cycle: 'MONTHLY',
                max_projects: 3,
                max_seats: 5,
                created_at: new Date(),
                updated_at: new Date(),
              },
            ],
          };
        }
        if (sql.includes('FROM ws_projects') && sql.includes('COUNT(*)')) {
          return { rows: [{ cnt: 5 }] };
        }
        return { rows: [] };
      }),
    } as unknown as PoolClient;

    await expect(assertOrgProjectLimitTx(clientMock, orgId)).rejects.toMatchObject({
      statusCode: 403,
      code: 'WORKSPACE_PROJECT_LIMIT_REACHED',
    });
  });

  it('revoca acceso inmediato en assertProjectAccess cuando el usuario deja de ser miembro activo de la organización', async () => {
    const iamSvc = await import('@/iam/iam-postgres.service');
    const wsPg = await import('@/modules/workspaces/workspaces-pg');
    const { assertProjectAccess } = await import(
      '@/modules/workspaces/workspaces-projects-pg.service'
    );

    const schemaSpy = vi
      .spyOn(wsPg, 'ensureWorkspacesPgSchema')
      .mockResolvedValue();
    const iamPoolSpy = vi.spyOn(iamSvc, 'getIamPgPool').mockReturnValue({
      query: vi.fn(async () => ({ rows: [] })),
    } as unknown as Pool);

    const clientMock = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('FROM ws_projects')) {
          return {
            rows: [
              {
                project_id: '01930000-0000-7000-8000-000000000020',
                org_id: '01930000-0000-7000-8000-000000000030',
                owner_account_id: '01930000-0000-7000-8000-000000000099',
                code: 'PRJ',
                name: 'Proyecto Org',
                description: '',
                color: '#6E8B14',
                budget_pyg: 0,
                status: 'ACTIVE',
                visibility: 'PRIVATE',
                start_date: null,
                target_date: null,
                milestones_json: [],
                erp_project_ref: null,
                version: 1,
                created_at: new Date(),
                updated_at: new Date(),
              },
            ],
          };
        }
        return { rows: [] };
      }),
    } as unknown as PoolClient & Pool;

    try {
      await expect(
        assertProjectAccess(
          '01930000-0000-7000-8000-000000000020',
          '01930000-0000-7000-8000-000000000040',
          clientMock
        )
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'PROJECT_FORBIDDEN',
      });
    } finally {
      schemaSpy.mockRestore();
      iamPoolSpy.mockRestore();
    }
  });

  it('verifica que moveKanbanTasksBatch bloquea tarjetas en orden determinístico ORDER BY task_id', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'src/modules/workspaces/workspaces-kanban-pg.service.ts'),
      'utf8'
    );
    expect(src).toContain('ORDER BY task_id ASC');
    expect(src).toContain('task_id = ANY($2::uuid[])');
  });
});
