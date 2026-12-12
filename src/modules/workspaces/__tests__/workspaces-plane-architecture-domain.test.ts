import { describe, expect, it, vi } from 'vitest';
import {
  getActiveWorkspaceScope,
  setActiveWorkspaceScope,
  workspacesFetch,
} from '@/lib/sitto-workspaces-client';
import {
  canManageWorkspaceSettings,
  computeCompletionRatePct,
  computeInitiativeRollup,
  evaluateWorkflowTransition,
  mapCompanyRoleToWorkspaceRole,
  validateAndSanitizeCustomProperties,
  type WorkItemPropertyDefinitionDto,
} from '@/modules/workspaces/workspaces-rbac';

describe('Plane Architecture — Dominio Puro (Cuenta, Work, Tipos/Flujos, Iniciativas, Dashboards)', () => {
  it('mapea roles corporativos a jerarquía de Workspace estilo Plane', () => {
    expect(mapCompanyRoleToWorkspaceRole('ADMIN_CORP')).toBe('OWNER_ADMIN');
    expect(mapCompanyRoleToWorkspaceRole('LIDER_EQUIPO')).toBe('LEAD');
    expect(mapCompanyRoleToWorkspaceRole('COLABORADOR')).toBe('MEMBER');
    expect(mapCompanyRoleToWorkspaceRole('GUEST')).toBe('GUEST');
    expect(canManageWorkspaceSettings('ADMIN_CORP')).toBe(true);
    expect(canManageWorkspaceSettings('LIDER_EQUIPO')).toBe(false);
    expect(canManageWorkspaceSettings('GUEST')).toBe(false);
  });

  it('evalúa reglas de transición de workflow en modo libre y modo estricto', () => {
    const colA = '0195f1e2-0000-7000-8000-000000000001';
    const colB = '0195f1e2-0000-7000-8000-000000000002';
    const colC = '0195f1e2-0000-7000-8000-000000000003';

    // Modo libre: cualquier transición pasa
    expect(
      evaluateWorkflowTransition({
        enforceTransitions: false,
        fromColumnId: colA,
        toColumnId: colC,
        actorRole: 'MEMBER',
        transitions: [],
        hasAssignee: false,
        hasEstimate: false,
        commentCount: 0,
      }).allowed
    ).toBe(true);

    const rules = [
      {
        fromColumnId: colA,
        toColumnId: colB,
        label: 'Iniciar',
        allowedRoles: ['ADMIN', 'LEAD', 'EDITOR'] as const,
        requireAssignee: true,
        requireEstimate: true,
        requireComment: true,
      },
    ].map((r) => ({ ...r, allowedRoles: [...r.allowedRoles] }));

    // Modo estricto: transición no declarada bloqueada
    const disallowed = evaluateWorkflowTransition({
      enforceTransitions: true,
      fromColumnId: colA,
      toColumnId: colC,
      actorRole: 'ADMIN',
      transitions: rules,
      hasAssignee: true,
      hasEstimate: true,
      commentCount: 1,
      fromColumnName: 'Backlog',
      toColumnName: 'Hecho',
    });
    expect(disallowed).toMatchObject({
      allowed: false,
      code: 'WORKFLOW_TRANSITION_NOT_ALLOWED',
    });

    // Modo estricto: rol no permitido
    const roleBlocked = evaluateWorkflowTransition({
      enforceTransitions: true,
      fromColumnId: colA,
      toColumnId: colB,
      actorRole: 'MEMBER',
      transitions: rules,
      hasAssignee: true,
      hasEstimate: true,
      commentCount: 1,
    });
    expect(roleBlocked).toMatchObject({
      allowed: false,
      code: 'WORKFLOW_ROLE_RESTRICTED',
    });

    // Modo estricto: falta responsable, estimación y comentario
    expect(
      evaluateWorkflowTransition({
        enforceTransitions: true,
        fromColumnId: colA,
        toColumnId: colB,
        actorRole: 'LEAD',
        transitions: rules,
        hasAssignee: false,
        hasEstimate: true,
        commentCount: 1,
      })
    ).toMatchObject({ allowed: false, code: 'WORKFLOW_ASSIGNEE_REQUIRED' });

    expect(
      evaluateWorkflowTransition({
        enforceTransitions: true,
        fromColumnId: colA,
        toColumnId: colB,
        actorRole: 'LEAD',
        transitions: rules,
        hasAssignee: true,
        hasEstimate: false,
        commentCount: 1,
      })
    ).toMatchObject({ allowed: false, code: 'WORKFLOW_ESTIMATE_REQUIRED' });

    expect(
      evaluateWorkflowTransition({
        enforceTransitions: true,
        fromColumnId: colA,
        toColumnId: colB,
        actorRole: 'LEAD',
        transitions: rules,
        hasAssignee: true,
        hasEstimate: true,
        commentCount: 0,
      })
    ).toMatchObject({ allowed: false, code: 'WORKFLOW_COMMENT_REQUIRED' });

    // Cumple todos los requisitos
    expect(
      evaluateWorkflowTransition({
        enforceTransitions: true,
        fromColumnId: colA,
        toColumnId: colB,
        actorRole: 'LEAD',
        transitions: rules,
        hasAssignee: true,
        hasEstimate: true,
        commentCount: 1,
      })
    ).toEqual({ allowed: true });
  });

  it('valida y sanea los 7 tipos de propiedades personalizadas de Work Item Type', () => {
    const defs: WorkItemPropertyDefinitionDto[] = [
      {
        propertyId: 'p1',
        propKey: 'cliente',
        displayName: 'Cliente',
        propertyType: 'TEXT',
        options: [],
        isRequired: true,
        isActive: true,
      },
      {
        propertyId: 'p2',
        propKey: 'impacto',
        displayName: 'Impacto',
        propertyType: 'NUMBER',
        options: [],
        isRequired: false,
        isActive: true,
      },
      {
        propertyId: 'p3',
        propKey: 'severidad',
        displayName: 'Severidad',
        propertyType: 'SELECT',
        options: ['Alta', 'Media', 'Baja'],
        isRequired: false,
        isActive: true,
      },
      {
        propertyId: 'p4',
        propKey: 'etiquetas_sec',
        displayName: 'Etiquetas Secundarias',
        propertyType: 'MULTI_SELECT',
        options: ['API', 'UI', 'DB'],
        isRequired: false,
        isActive: true,
      },
      {
        propertyId: 'p5',
        propKey: 'fecha_audit',
        displayName: 'Fecha Auditoría',
        propertyType: 'DATE',
        options: [],
        isRequired: false,
        isActive: true,
      },
      {
        propertyId: 'p6',
        propKey: 'facturable',
        displayName: 'Facturable',
        propertyType: 'BOOLEAN',
        options: [],
        isRequired: false,
        isActive: true,
      },
      {
        propertyId: 'p7',
        propKey: 'doc_url',
        displayName: 'Documento',
        propertyType: 'URL',
        options: [],
        isRequired: false,
        isActive: true,
      },
    ];

    expect(
      validateAndSanitizeCustomProperties(defs, {}, { enforceRequired: true })
    ).toMatchObject({ ok: false });

    expect(
      validateAndSanitizeCustomProperties(defs, {
        cliente: 'Acme PY',
        doc_url: 'javascript:alert(1)',
      })
    ).toMatchObject({ ok: false });

    expect(
      validateAndSanitizeCustomProperties(defs, {
        cliente: 'Acme PY',
        severidad: 'CriticaInvalida',
      })
    ).toMatchObject({ ok: false });

    const valid = validateAndSanitizeCustomProperties(
      defs,
      {
        cliente: '  Banco Atlas  ',
        impacto: '42',
        severidad: 'Alta',
        etiquetas_sec: ['API', 'DB', 'API'],
        fecha_audit: '2026-12-15',
        facturable: true,
        doc_url: 'https://sitto.com.py/spec',
        campo_desconocido: 'ignorado',
      },
      { enforceRequired: true }
    );
    expect(valid).toEqual({
      ok: true,
      sanitized: {
        cliente: 'Banco Atlas',
        impacto: 42,
        severidad: 'Alta',
        etiquetas_sec: ['API', 'DB'],
        fecha_audit: '2026-12-15',
        facturable: true,
        doc_url: 'https://sitto.com.py/spec',
      },
    });
  });

  it('calcula rollup de Iniciativas y tasa de cumplimiento de Dashboards', () => {
    expect(computeCompletionRatePct(0, 0)).toBe(0);
    expect(computeCompletionRatePct(3, 4)).toBe(75);

    const healthy = computeInitiativeRollup([
      { taskCount: 10, doneCount: 5, blockedCount: 0, overdueCount: 0 },
      { taskCount: 10, doneCount: 10, blockedCount: 0, overdueCount: 0 },
    ]);
    expect(healthy.progressPct).toBe(75);
    expect(healthy.suggestedHealth).toBe('ON_TRACK');

    const atRisk = computeInitiativeRollup([
      { taskCount: 10, doneCount: 4, blockedCount: 1, overdueCount: 1 },
    ]);
    expect(atRisk.suggestedHealth).toBe('AT_RISK');

    const offTrack = computeInitiativeRollup([
      { taskCount: 10, doneCount: 1, blockedCount: 3, overdueCount: 2 },
    ]);
    expect(offTrack.suggestedHealth).toBe('OFF_TRACK');

    const done = computeInitiativeRollup([
      { taskCount: 5, doneCount: 5, blockedCount: 0, overdueCount: 0 },
    ]);
    expect(done.suggestedHealth).toBe('COMPLETED');
    expect(done.progressPct).toBe(100);
  });

  it('workspacesFetch adjunta x-sitto-workspace-scope solo cuando hay scope activo configurado', async () => {
    const originalFetch = globalThis.fetch;
    const seenHeaders: Headers[] = [];
    globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenHeaders.push(new Headers(init?.headers));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    try {
      setActiveWorkspaceScope(null);
      expect(getActiveWorkspaceScope()).toBeNull();
      await workspacesFetch('/api/v1/workspaces/test');
      expect(seenHeaders[0].has('x-sitto-workspace-scope')).toBe(false);

      setActiveWorkspaceScope('0195f1e2-0000-7000-8000-0000000000aa');
      await workspacesFetch('/api/v1/workspaces/test');
      expect(seenHeaders[1].get('x-sitto-workspace-scope')).toBe(
        '0195f1e2-0000-7000-8000-0000000000aa'
      );
    } finally {
      setActiveWorkspaceScope(null);
      globalThis.fetch = originalFetch;
    }
  });
});
