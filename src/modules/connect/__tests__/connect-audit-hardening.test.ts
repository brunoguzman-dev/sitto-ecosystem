import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as connectDomain from '@/modules/connect/connect-domain';
import {
  connectContactBodySchema,
  connectMediaExternalBodySchema,
  connectReportBodySchema,
  isSafeExternalImageUrl,
} from '@/modules/connect/connect-schemas';
import { middleware } from '@/middleware';

describe('Connect Audit Hardening — Seguridad, Zod, Admin Isolation y Limpieza', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('confirma eliminación de magic-link endpoint muerto y buildAllyOnboardingWhatsAppUrl', () => {
    const root = process.cwd();
    expect(
      fs.existsSync(
        path.join(root, 'src/app/api/v1/connect/confirmations/magic/route.ts')
      )
    ).toBe(false);
    expect('buildAllyOnboardingWhatsAppUrl' in connectDomain).toBe(false);
  });

  it('valida esquemas Zod de Connect y bloquea URLs externas inseguras o SVG', () => {
    expect(
      connectContactBodySchema.safeParse({ channel: 'WHATSAPP' }).success
    ).toBe(true);
    expect(
      connectContactBodySchema.safeParse({ channel: 'TELEGRAM' }).success
    ).toBe(false);

    const okReport = connectReportBodySchema.safeParse({
      reasonCode: 'info_incorrecta',
      details: 'El teléfono publicado no corresponde.',
    });
    expect(okReport.success).toBe(true);
    if (okReport.success) {
      expect(okReport.data.reasonCode).toBe('INFO_INCORRECTA');
    }

    expect(isSafeExternalImageUrl('https://cdn.example.com/foto.webp')).toBe(
      true
    );
    expect(isSafeExternalImageUrl('http://cdn.example.com/foto.webp')).toBe(
      false
    );
    expect(isSafeExternalImageUrl('https://localhost/foto.png')).toBe(false);
    expect(isSafeExternalImageUrl('https://169.254.169.254/meta.png')).toBe(
      false
    );
    expect(isSafeExternalImageUrl('https://cdn.example.com/xss.svg')).toBe(
      false
    );
    expect(
      connectMediaExternalBodySchema.safeParse({
        externalUrl: 'https://cdn.example.com/xss.svg',
      }).success
    ).toBe(false);
  });

  it('bloquea /connect/admin y /api/v1/connect/admin/* en Vercel o hosts no loopback con 404', () => {
    vi.stubEnv('VERCEL', '1');
    const resVercel = middleware(
      new NextRequest('https://sitto.vercel.app/connect/admin')
    );
    expect(resVercel.status).toBe(404);

    vi.stubEnv('VERCEL', '0');
    vi.stubEnv('VITEST', 'false');
    const resRemote = middleware(
      new NextRequest('https://app.sitto.com.py/api/v1/connect/admin/reports')
    );
    expect(resRemote.status).toBe(404);
  });

  it('registerContactAndRevealChannels bloquea con 403 SELF_CONTACT_FORBIDDEN si el cliente es el dueño', async () => {
    const ownerUuid = '01930000-0000-7000-8000-000000000077';
    vi.doMock('@/modules/connect/connect-pg', async (importOriginal) => {
      const orig = await importOriginal<typeof import('@/modules/connect/connect-pg')>();
      return {
        ...orig,
        ensureConnectPgSchema: vi.fn(async () => {}),
        getConnectPgPool: vi.fn(() => ({
          query: vi.fn(async () => ({
            rows: [
              {
                listing_id: '01930000-0000-7000-8000-000000000088',
                title: 'Consultoría Fiscal',
                ally_id: '01930000-0000-7000-8000-000000000099',
                owner_account_id: ownerUuid,
                display_name: 'Estudio Propio',
                whatsapp_e164: '+595981111222',
                contact_email: 'hola@estudio.com.py',
              },
            ],
          })),
        })),
      };
    });

    const { registerContactAndRevealChannels } = await import(
      '@/modules/connect/connect-catalog-pg.service'
    );

    await expect(
      registerContactAndRevealChannels({
        slug: 'consultoria-fiscal',
        clientAccountId: ownerUuid,
        clientName: 'Dueño',
        clientHandle: 'dueno',
        channel: 'WHATSAPP',
      })
    ).rejects.toMatchObject({
      status: 403,
      code: 'SELF_CONTACT_FORBIDDEN',
    });

    vi.doUnmock('@/modules/connect/connect-pg');
  });

  it('POST /api/v1/connect/listings/[slug]/report exige sesión Sitto ID (401)', async () => {
    vi.doMock('@/iam/iam-postgres.service', async (importOriginal) => {
      const orig = await importOriginal<typeof import('@/iam/iam-postgres.service')>();
      return {
        ...orig,
        resolveDbSessionFromRequest: vi.fn(async () => {
          throw new orig.IamPgServiceError(
            401,
            'SESSION_REQUIRED',
            'Iniciá sesión con tu Sitto ID.'
          );
        }),
      };
    });
    const { POST } = await import(
      '@/app/api/v1/connect/listings/[slug]/report/route'
    );
    const res = await POST(
      new NextRequest('http://localhost:3000/api/v1/connect/listings/test/report', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reasonCode: 'INFO_INCORRECTA', details: 'Prueba' }),
      }),
      { params: { slug: 'test' } }
    );
    expect(res.status).toBe(401);
    vi.doUnmock('@/iam/iam-postgres.service');
  });
});
