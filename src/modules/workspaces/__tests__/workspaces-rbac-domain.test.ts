import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { validateProductionSecretsOrThrow } from '@/lib/sitto-env';
import {
  SITTO_ADMIN_SUBSCRIPTION_EMAIL,
  buildSubscriptionRequestEmail,
} from '@/lib/sitto-subscription-mail';
import {
  assertWorkspaceFeatureEnabled,
  getSittoFeatureFlags,
} from '@/lib/sitto-features';
import {
  decodeTaskCursor,
  encodeTaskCursor,
  parseCursorParams,
} from '@/modules/workspaces/workspaces-http';
import {
  computeMidpointSortOrder,
  computeProjectPermissions,
  computeStateGroupProgress,
  computeWorkloadMetrics,
  evaluateWipTransition,
  mapStatusToStateGroup,
  MAX_ATTACHMENT_BYTES,
  matchesDueFilter,
  MIN_SORT_ORDER_GAP,
  resolveEffectiveProjectRole,
  sanitizeLabels,
  sanitizeMilestones,
  SORT_ORDER_GAP,
  validateUploadedAttachmentBinary,
} from '@/modules/workspaces/workspaces-rbac';

describe('Workspaces RBAC, WIP, Carga de Trabajo y Seguridad de Adjuntos', () => {
  it('resuelve el rol efectivo combinando membresía directa, equipos y visibilidad orgánica', () => {
    expect(resolveEffectiveProjectRole(null, [], false)).toBeNull();
    expect(resolveEffectiveProjectRole(null, [], true)).toBe('VIEWER');
    expect(resolveEffectiveProjectRole('VIEWER', ['EDITOR'], false)).toBe(
      'EDITOR'
    );
    expect(
      resolveEffectiveProjectRole('COLLABORATOR', ['VIEWER', 'ADMIN'], false)
    ).toBe('ADMIN');
    expect(resolveEffectiveProjectRole('LEAD', ['COLLABORATOR'], true)).toBe(
      'LEAD'
    );
  });

  it('aplica la matriz de permisos ADMIN/LEAD/EDITOR/COLLABORATOR/VIEWER', () => {
    const admin = computeProjectPermissions('ADMIN');
    expect(admin.canManageProject).toBe(true);
    expect(admin.canManageMembersAndTeams).toBe(true);
    expect(admin.canManageBoards).toBe(true);
    expect(admin.canMutateTasks).toBe(true);
    expect(admin.canDeleteAnyTask).toBe(true);

    const editor = computeProjectPermissions('EDITOR');
    expect(editor.canManageProject).toBe(false);
    expect(editor.canManageMembersAndTeams).toBe(false);
    expect(editor.canManageBoards).toBe(true);
    expect(editor.canMutateTasks).toBe(true);
    expect(editor.canDeleteAnyTask).toBe(true);

    const collab = computeProjectPermissions('COLLABORATOR');
    expect(collab.canManageBoards).toBe(false);
    expect(collab.canMutateTasks).toBe(true);
    expect(collab.canDeleteAnyTask).toBe(false);

    const viewer = computeProjectPermissions('VIEWER');
    expect(viewer.canView).toBe(true);
    expect(viewer.canMutateTasks).toBe(false);
  });

  it('evalúa límites WIP en modos WARN y STRICT y reordenamiento intra-columna', () => {
    expect(
      evaluateWipTransition({
        currentCountInTarget: 3,
        wipLimit: 3,
        wipMode: 'WARN',
        isSameColumn: false,
      })
    ).toEqual({
      exceeded: true,
      atLimit: false,
      blocked: false,
      nextCount: 4,
    });

    expect(
      evaluateWipTransition({
        currentCountInTarget: 3,
        wipLimit: 3,
        wipMode: 'STRICT',
        isSameColumn: false,
      })
    ).toEqual({
      exceeded: true,
      atLimit: false,
      blocked: true,
      nextCount: 4,
    });

    // Reordenar dentro de la misma columna nunca bloquea
    expect(
      evaluateWipTransition({
        currentCountInTarget: 4,
        wipLimit: 3,
        wipMode: 'STRICT',
        isSameColumn: true,
      })
    ).toEqual({
      exceeded: true,
      atLimit: false,
      blocked: false,
      nextCount: 4,
    });
  });

  it('clasifica filtros de vencimiento y calcula niveles de carga de trabajo', () => {
    const now = new Date('2026-12-09T14:00:00Z');
    expect(matchesDueFilter('2026-12-08T18:00:00Z', 'OVERDUE', now)).toBe(true);
    expect(matchesDueFilter('2026-12-09T18:00:00Z', 'TODAY', now)).toBe(true);
    expect(matchesDueFilter('2026-12-14T18:00:00Z', 'THIS_WEEK', now)).toBe(true);
    expect(matchesDueFilter(null, 'NO_DUE_DATE', now)).toBe(true);
    expect(matchesDueFilter(null, 'OVERDUE', now)).toBe(false);

    expect(computeWorkloadMetrics(2, 5)).toEqual({
      loadPct: 40,
      loadLevel: 'AVAILABLE',
    });
    expect(computeWorkloadMetrics(4, 5)).toEqual({
      loadPct: 80,
      loadLevel: 'BALANCED',
    });
    expect(computeWorkloadMetrics(5, 5)).toEqual({
      loadPct: 100,
      loadLevel: 'HIGH',
    });
    expect(computeWorkloadMetrics(7, 5)).toEqual({
      loadPct: 140,
      loadLevel: 'OVERLOADED',
    });
  });

  it('sanea etiquetas e hitos y valida magic-bytes de adjuntos binarios', () => {
    expect(sanitizeLabels([' Urgente ', 'urgente', 'Q4', ''])).toEqual([
      'Urgente',
      'Q4',
    ]);
    expect(
      sanitizeMilestones([
        { id: '', title: 'Entrega MVP', dueDate: '2026-12-20', done: false },
        { title: '   ', dueDate: 'invalid', done: true },
      ])
    ).toEqual([
      { id: 'ms-1', title: 'Entrega MVP', dueDate: '2026-12-20', done: false },
    ]);

    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
    ]);
    expect(
      validateUploadedAttachmentBinary({
        fileName: 'captura.png',
        mimeType: 'image/png',
        buffer: validPng,
      })
    ).toMatchObject({ ok: true, kind: 'IMAGE', mimeType: 'image/png' });

    const validPdf = Buffer.from('%PDF-1.7\n1 0 obj\n', 'ascii');
    expect(
      validateUploadedAttachmentBinary({
        fileName: 'contrato.pdf',
        mimeType: 'application/pdf',
        buffer: validPdf,
      })
    ).toMatchObject({ ok: true, kind: 'FILE', mimeType: 'application/pdf' });

    // Rechazar SVG / HTML o firma falsificada
    expect(
      validateUploadedAttachmentBinary({
        fileName: 'xss.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from('<svg></svg>', 'utf8'),
      })
    ).toMatchObject({ ok: false, code: 'INVALID_ATTACHMENT_TYPE' });

    expect(
      validateUploadedAttachmentBinary({
        fileName: 'falso.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('NOT A PDF', 'utf8'),
      })
    ).toMatchObject({ ok: false, code: 'INVALID_ATTACHMENT_TYPE' });

      // Multimedia válidos: GIF89a, MP4 (ftyp), WAV (RIFF...WAVE), ZIP/PPTX
      expect(
        validateUploadedAttachmentBinary({
          fileName: 'anim.gif',
          mimeType: 'image/gif',
          buffer: Buffer.from('GIF89a\x01\x00\x01\x00', 'ascii'),
        })
      ).toMatchObject({ ok: true, kind: 'IMAGE', mimeType: 'image/gif' });

      const mp4Buf = Buffer.alloc(16, 0);
      mp4Buf.write('ftypisom', 4, 'ascii');
      expect(
        validateUploadedAttachmentBinary({
          fileName: 'clip.mp4',
          mimeType: 'video/mp4',
          buffer: mp4Buf,
        })
      ).toMatchObject({ ok: true, kind: 'FILE', mimeType: 'video/mp4' });

      const wavBuf = Buffer.alloc(16, 0);
      wavBuf.write('RIFF', 0, 'ascii');
      wavBuf.write('WAVE', 8, 'ascii');
      expect(
        validateUploadedAttachmentBinary({
          fileName: 'nota.wav',
          mimeType: 'audio/wav',
          buffer: wavBuf,
        })
      ).toMatchObject({ ok: true, kind: 'FILE', mimeType: 'audio/wav' });

      expect(
        validateUploadedAttachmentBinary({
          fileName: 'grande.png',
          mimeType: 'image/png',
          buffer: Buffer.alloc(12 * 1024 * 1024 + 1, 0),
        })
      ).toMatchObject({ ok: false, code: 'ATTACHMENT_TOO_LARGE' });
    });

    it('genera correo de solicitud de suscripción a sittoadministracion@gmail.com con asunto e IDs BD', () => {
      const payload = buildSubscriptionRequestEmail({
        orgName: 'Estudio Sur S.A.',
        orgId: '01930000-0000-7000-8000-000000000001',
        companyCode: 'ESTUDIO-SUR',
        currentPlan: 'FREE',
        requestedPlan: 'PRO',
        usedSeats: 5,
        seatLimit: 5,
        activeProjects: 3,
        maxProjects: 3,
        accountId: '01930000-0000-7000-8000-000000000099',
        accountHandle: 'carlos.vega',
        accountName: 'Carlos Vega',
        accountEmail: 'carlos@sur.com.py',
        contactPhone: '+595 981 555 000',
        limitKind: 'PROJECTS',
      });

      expect(payload.to).toBe(SITTO_ADMIN_SUBSCRIPTION_EMAIL);
      expect(payload.subject).toBe('Subcripcion - Estudio Sur S.A. (PRO)');
      expect(payload.body).toContain('@carlos.vega');
      expect(payload.body).toContain('01930000-0000-7000-8000-000000000001');
      expect(payload.body).toContain('01930000-0000-7000-8000-000000000099');
      expect(payload.body).toContain('+595 981 555 000');
      expect(payload.gmailUrl).toContain('https://mail.google.com/mail/?view=cm&fs=1');
      expect(payload.gmailUrl).toContain(encodeURIComponent(SITTO_ADMIN_SUBSCRIPTION_EMAIL));
      expect(payload.mailtoUrl.startsWith(`mailto:${SITTO_ADMIN_SUBSCRIPTION_EMAIL}`)).toBe(true);
    });
});

describe('Sprint 1 — Plane Engine Helpers, Cursors, Fail-Fast Secrets y Feature Flags', () => {
  it('mapea state_group y calcula el progreso excluyendo CANCELLED', () => {
    expect(mapStatusToStateGroup('BACKLOG')).toBe('BACKLOG');
    expect(mapStatusToStateGroup('TODO')).toBe('UNSTARTED');
    expect(mapStatusToStateGroup('IN_PROGRESS')).toBe('STARTED');
    expect(mapStatusToStateGroup('IN_REVIEW')).toBe('STARTED');
    expect(mapStatusToStateGroup('BLOCKED')).toBe('STARTED');
    expect(mapStatusToStateGroup('DONE')).toBe('COMPLETED');

    expect(
      computeStateGroupProgress({
        backlog: 1,
        unstarted: 1,
        started: 2,
        completed: 4,
        cancelled: 10,
      })
    ).toBe(50);

    expect(
      computeStateGroupProgress({
        backlog: 0,
        unstarted: 0,
        started: 0,
        completed: 0,
        cancelled: 3,
      })
    ).toBe(0);
  });

  it('calcula midpoint sort_order O(1) y detecta necesidad de rebalanceo cuando gap < MIN_SORT_ORDER_GAP', () => {
    expect(computeMidpointSortOrder(null, null)).toEqual({
      sortOrder: SORT_ORDER_GAP,
      needsRebalance: false,
    });
    expect(computeMidpointSortOrder(1000, 3000)).toEqual({
      sortOrder: 2000,
      needsRebalance: false,
    });
    expect(computeMidpointSortOrder(3000, null)).toEqual({
      sortOrder: 3000 + SORT_ORDER_GAP,
      needsRebalance: false,
    });
    expect(computeMidpointSortOrder(null, 2000)).toEqual({
      sortOrder: 1000,
      needsRebalance: false,
    });

    const tight = computeMidpointSortOrder(10, 10 + MIN_SORT_ORDER_GAP / 4);
    expect(tight.needsRebalance).toBe(true);
  });

  it('codifica y decodifica cursores keyset de tareas de forma segura', () => {
    const sample = {
      sortOrder: 131070,
      createdAt: '2026-12-10T18:00:00.000Z',
      taskId: '0195f1e2-aaaa-7000-8000-000000000001',
    };
    const encoded = encodeTaskCursor(sample);
    expect(decodeTaskCursor(encoded)).toEqual(sample);
    expect(decodeTaskCursor(null)).toBeNull();
    expect(() => decodeTaskCursor('not-valid-base64url!!!')).toThrow(
      /cursor de paginación es inválido/
    );

    const req = new NextRequest(
      `http://localhost:3000/api/v1/workspaces/projects/x/tasks?limit=15&cursor=${encoded}`
    );
    expect(parseCursorParams(req, 50, 100)).toEqual({
      limit: 15,
      cursor: sample,
    });
  });

  it('valida secretos fail-fast en producción real y omite durante build/test', () => {
    const origEnv = { ...process.env };
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      (process.env as Record<string, string | undefined>).NEXT_PHASE = 'phase-production-build';
      delete process.env.SITTO_WS_BACKCHANNEL_SECRET;
      expect(() => validateProductionSecretsOrThrow()).not.toThrow();

      delete process.env.NEXT_PHASE;
      expect(() => validateProductionSecretsOrThrow()).toThrow(/SITTO:ENV:FATAL/);

      const strongSecret = 'SittoSecretKeyForProductionTests_32B!';
      process.env.SITTO_WS_BACKCHANNEL_SECRET = strongSecret;
      process.env.SITTO_ERP_BACKCHANNEL_SECRET = strongSecret;
      process.env.SIFEN_CERT_ENCRYPTION_KEY = strongSecret;
      process.env.SITTO_PII_ENCRYPTION_KEY = strongSecret;
      process.env.ERP_SESSION_SECRET = strongSecret;
      expect(() => validateProductionSecretsOrThrow()).not.toThrow();
    } finally {
      process.env = origEnv;
    }
  });

  it('resuelve feature flags MVP y bloquea con 403 FEATURE_DISABLED_MVP cuando se exige en test', () => {
    const origEnv = { ...process.env };
    try {
      process.env.SITTO_SPACES_ENABLED = 'false';
      process.env.SITTO_WALLET_ENABLED = 'true';
      process.env.SITTO_MARKETPLACE_ENABLED = '0';
      process.env.SITTO_PAYMENTS_GATEWAY_ENABLED = 'no';

      expect(getSittoFeatureFlags()).toEqual({
        spacesEnabled: false,
        walletEnabled: true,
        marketplaceEnabled: false,
        paymentsGatewayEnabled: false,
      });

      // Por defecto en Vitest no bloquea
      delete process.env.SITTO_ENFORCE_FEATURE_FLAGS_IN_TEST;
      expect(() => assertWorkspaceFeatureEnabled('spaces')).not.toThrow();

      // Al habilitar enforcement explícito en test, bloquea spaces pero permite wallet
      process.env.SITTO_ENFORCE_FEATURE_FLAGS_IN_TEST = 'true';
      expect(() => assertWorkspaceFeatureEnabled('wallet')).not.toThrow();
      expect(() => assertWorkspaceFeatureEnabled('spaces')).toThrow(
        /deshabilitada en el MVP/
      );
    } finally {
      process.env = origEnv;
    }
  });

  it('normaliza image/jpg, infiere MIME vacío desde magic bytes y corrige subtipos de imagen', () => {
    const jpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);

    const r1 = validateUploadedAttachmentBinary({
      fileName: 'foto.jpg',
      mimeType: 'image/jpg',
      buffer: jpegHeader,
    });
    expect(r1).toMatchObject({ ok: true, mimeType: 'image/jpeg', kind: 'IMAGE' });

    const r2 = validateUploadedAttachmentBinary({
      fileName: 'captura.bin',
      mimeType: 'application/octet-stream',
      buffer: pngHeader,
    });
    expect(r2).toMatchObject({ ok: true, mimeType: 'image/png', kind: 'IMAGE' });

    const r3 = validateUploadedAttachmentBinary({
      fileName: 'reencoded.png',
      mimeType: 'image/png',
      buffer: jpegHeader,
    });
    expect(r3).toMatchObject({ ok: true, mimeType: 'image/jpeg', kind: 'IMAGE' });
  });
});
