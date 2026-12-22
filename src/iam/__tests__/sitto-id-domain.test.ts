import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';

vi.mock('@/store/useSittoOpsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/store/useSittoOpsStore')>();
  const wrapped = ((selector?: (s: unknown) => unknown) => {
    const st = actual.useSittoOpsStore.getState();
    return typeof selector === 'function' ? selector(st) : st;
  }) as typeof actual.useSittoOpsStore;
  Object.assign(wrapped, actual.useSittoOpsStore);
  return { ...actual, useSittoOpsStore: wrapped };
});

import SittoIdPage from '@/app/id/page';
import AccesoSittoPage from '@/app/acceso/page';
import {
  ACCOUNT_STATUS_META,
  canTransitionAccountStatus,
  DEFAULT_SITTO_CONSENTS,
  maskDocumentNumber,
  normalizeOrgVisibilitySettings,
  resolveProductEntitlements,
  validateParaguayBillingInput,
} from '@/iam/sitto-id-domain';
import {
  decryptSittoIdSecret,
  encryptSittoIdSecret,
  generateRecoveryCodes,
  resolveSittoIdEncryptionKey,
} from '@/iam/sitto-id-crypto';
import { computeParaguayRucDv } from '@/lib/paraguay-fiscal-docs';
import { buildHandleCandidateFromGoogle } from '@/iam/handle';
import { useSittoOpsStore } from '@/store/useSittoOpsStore';

describe('Sitto ID Domain, Crypto AES-256-GCM y SSR /id + /acceso', () => {
  it('cubre los 6 estados de cuenta y valida transiciones seguras según actor', () => {
    expect(Object.keys(ACCOUNT_STATUS_META).sort()).toEqual([
      'ACTIVE',
      'DEACTIVATED',
      'DELETED',
      'LOCKED',
      'PENDING_VERIFICATION',
      'SUSPENDED',
    ]);
    expect(ACCOUNT_STATUS_META.ACTIVE.canLogin).toBe(true);
    expect(ACCOUNT_STATUS_META.PENDING_VERIFICATION.canLogin).toBe(false);
    expect(ACCOUNT_STATUS_META.LOCKED.httpStatus).toBe(423);
    expect(ACCOUNT_STATUS_META.SUSPENDED.canLogin).toBe(false);
    expect(ACCOUNT_STATUS_META.DEACTIVATED.canLogin).toBe(false);
    expect(ACCOUNT_STATUS_META.DELETED.canLogin).toBe(false);

    // Titular solo puede desactivar cuenta ACTIVE o confirmar email PENDING_VERIFICATION -> ACTIVE
    expect(canTransitionAccountStatus('ACTIVE', 'DEACTIVATED', false).allowed).toBe(true);
    expect(canTransitionAccountStatus('ACTIVE', 'SUSPENDED', false).allowed).toBe(false);
    expect(canTransitionAccountStatus('SUSPENDED', 'ACTIVE', false).allowed).toBe(false);

    // Admin Plataforma puede reactivar SUSPENDED -> ACTIVE, pero DELETED es terminal
    expect(canTransitionAccountStatus('SUSPENDED', 'ACTIVE', true).allowed).toBe(true);
    expect(canTransitionAccountStatus('DELETED', 'ACTIVE', true).allowed).toBe(false);
  });

  it('valida facturación Paraguay con RUC Módulo 11 y rechaza dígitos verificadores inválidos', () => {
    const dv = computeParaguayRucDv('80091234');
    const validPj = validateParaguayBillingInput({
      taxpayerType: 'PERSONA_JURIDICA',
      legalName: 'Distribuidora Guaraní S.A.',
      ruc: `80091234-${dv}`,
      city: 'Asunción',
      billingEmail: 'facturacion@guarani.com.py',
    });
    expect(validPj.ok).toBe(true);
    expect(validPj.ruc).toBe(`80091234-${dv}`);
    expect(validPj.rucDv).toBe(String(dv));

    const wrongDv = (dv + 1) % 10;
    const invalidPj = validateParaguayBillingInput({
      taxpayerType: 'PERSONA_JURIDICA',
      legalName: 'Distribuidora Guaraní S.A.',
      ruc: `80091234-${wrongDv}`,
    });
    expect(invalidPj.ok).toBe(false);
    expect(invalidPj.error).toContain('Módulo 11');

    const missingLegal = validateParaguayBillingInput({
      taxpayerType: 'PERSONA_JURIDICA',
      legalName: '',
      ruc: '',
    });
    expect(missingLegal.ok).toBe(false);
  });

  it('cifra/descifra secretos TOTP y documentos KYC con AES-256-GCM y falla fast en producción sin clave', async () => {
    const encrypted = encryptSittoIdSecret('JBSWY3DPEHPK3PXP');
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(decryptSittoIdSecret(encrypted)).toBe('JBSWY3DPEHPK3PXP');

    // Manipulación de payload debe fallar validación GCM AuthTag
    const parts = encrypted.split(':');
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${'ff'.repeat(16)}`;
    expect(() => decryptSittoIdSecret(tampered)).toThrow();

    expect(maskDocumentNumber('4582190')).toBe('••••2190');

    const rec = await generateRecoveryCodes(10);
    expect(rec.plainCodes).toHaveLength(10);
    expect(rec.hashes).toHaveLength(10);
    expect(rec.plainCodes[0]).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    // Verificar SEC-10: fail-fast en NODE_ENV === 'production' sin clave
    try {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('SITTO_PII_ENCRYPTION_KEY', 'short-insecure');
      expect(() => resolveSittoIdEncryptionKey()).toThrow('[SEC-10]');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('preserva consentimiento obligatorio de seguridad y normaliza privacidad organizacional 3 ejes', () => {
    const mandatory = DEFAULT_SITTO_CONSENTS.find(
      (c) => c.key === 'security_alerts_mandatory'
    );
    expect(mandatory?.mandatory).toBe(true);
    expect(mandatory?.defaultGranted).toBe(true);

    const vis = normalizeOrgVisibilitySettings({ showPhoneInOrganization: true });
    expect(vis.showPhoneInOrganization).toBe(true);
    expect(vis.showBillingToOrgAdmins).toBe(false);
    expect(vis.showKycBadgeInDirectory).toBe(true);
  });

  it('renderiza SSR /id y /acceso cumpliendo INV-02/INV-05 (sin botones sociales Google/Microsoft/Atlassian ni datos falsos)', () => {
    useSittoOpsStore.getState().resetearDemo();

    const htmlId = renderToString(React.createElement(SittoIdPage)).replace(
      /<!-- -->/g,
      ''
    );
    expect(htmlId).toContain('Centro de Identidad Única Sitto ID');
    expect(htmlId).toContain('Iniciar sesión');
    expect(htmlId).toContain('Crear cuenta');
    expect(htmlId).not.toContain('Continuar con Google');
    expect(htmlId).not.toContain('Continuar con Microsoft');
    expect(htmlId).not.toContain('Continuar con Atlassian');
    expect(htmlId).not.toContain('SITTO2026');

    const htmlAcceso = renderToString(React.createElement(AccesoSittoPage)).replace(
      /<!-- -->/g,
      ''
    );
    expect(htmlAcceso).toContain('Ingresá con tu cuenta personal de Sitto');
    expect(htmlAcceso).toContain('¿Olvidaste tu contraseña?');
    expect(htmlAcceso).not.toContain('Continuar con Google');
  });

  it('separa canCreateErpCompany y canAccessErp para usuarios FREE invitados en resolveProductEntitlements', () => {
    const invitedFree = resolveProductEntitlements({
      personal: {
        planCode: 'FREE',
        status: 'ACTIVE',
        erpAccessEnabled: false,
        workspacesAccessEnabled: true,
      },
      organizations: [],
      linkedErpOrgIds: [],
      activeErpCompanyIds: [101],
    });
    expect(invitedFree.canCreateErpCompany).toBe(false);
    expect(invitedFree.canAccessErp).toBe(true);
    expect(invitedFree.erpAccess).toBe(true);
    expect(invitedFree.erpMembershipsCount).toBe(1);

    const approvedReqFree = resolveProductEntitlements({
      personal: {
        planCode: 'FREE',
        status: 'ACTIVE',
        erpAccessEnabled: false,
        workspacesAccessEnabled: true,
      },
      organizations: [],
      linkedErpOrgIds: [],
      approvedErpAccessRequest: true,
    });
    expect(approvedReqFree.canCreateErpCompany).toBe(true);
    expect(approvedReqFree.canAccessErp).toBe(true);
  });

  it('aplica regla FREE -> Workspaces y Plan Pago -> ERP + Workspaces en resolveProductEntitlements', () => {
    const freeNoOrgs = resolveProductEntitlements({
      personal: {
        planCode: 'FREE',
        status: 'ACTIVE',
        erpAccessEnabled: false,
        workspacesAccessEnabled: true,
      },
      organizations: [],
      linkedErpOrgIds: [],
    });
    expect(freeNoOrgs.workspacesAccess).toBe(true);
    expect(freeNoOrgs.erpAccess).toBe(false);
    expect(freeNoOrgs.effectivePlanCode).toBe('FREE');
    expect(freeNoOrgs.paidOrgIds).toEqual([]);

    const paidPersonal = resolveProductEntitlements({
      personal: {
        planCode: 'PRO',
        status: 'ACTIVE',
        erpAccessEnabled: false,
        workspacesAccessEnabled: true,
      },
      organizations: [],
      linkedErpOrgIds: [],
    });
    expect(paidPersonal.workspacesAccess).toBe(true);
    expect(paidPersonal.erpAccess).toBe(true);
    expect(paidPersonal.effectivePlanCode).toBe('PRO');

    const freeWithPaidOrg = resolveProductEntitlements({
      personal: {
        planCode: 'FREE',
        status: 'ACTIVE',
        erpAccessEnabled: false,
        workspacesAccessEnabled: true,
      },
      organizations: [
        {
          orgId: '0195f1e2-0000-7000-8000-000000000001',
          planCode: 'CORE',
          status: 'ACTIVE',
        },
      ],
      linkedErpOrgIds: ['0195f1e2-0000-7000-8000-000000000001'],
    });
    expect(freeWithPaidOrg.erpAccess).toBe(true);
    expect(freeWithPaidOrg.effectivePlanCode).toBe('CORE');
    expect(freeWithPaidOrg.paidOrgIds).toEqual(['0195f1e2-0000-7000-8000-000000000001']);

    const freeWithPastDueOrg = resolveProductEntitlements({
      personal: {
        planCode: 'FREE',
        status: 'ACTIVE',
        erpAccessEnabled: false,
        workspacesAccessEnabled: true,
      },
      organizations: [
        {
          orgId: '0195f1e2-0000-7000-8000-000000000002',
          planCode: 'ENTERPRISE',
          status: 'PAST_DUE',
        },
      ],
      linkedErpOrgIds: ['0195f1e2-0000-7000-8000-000000000002'],
    });
    expect(freeWithPastDueOrg.erpAccess).toBe(false);
    expect(freeWithPastDueOrg.workspacesAccess).toBe(true);
  });

  it('optimiza generación de @handle desde Google sin cortes abruptos en nombres largos', () => {
    expect(
      buildHandleCandidateFromGoogle('mgonzalez@gmail.com', 'María José González de Benítez')
    ).toBe('maria.benitez');
    expect(
      buildHandleCandidateFromGoogle('jc@gmail.com', 'Juan Carlos Ramírez Villalba')
    ).toBe('juan.villalba');
    expect(
      buildHandleCandidateFromGoogle('ana@sitto.com.py', 'Ana')
    ).toBe('ana');
    expect(
      buildHandleCandidateFromGoogle('contacto.py@gmail.com', 'X')
    ).toBe('contacto.py');
    const longLast = buildHandleCandidateFromGoogle(
      'roberto@gmail.com',
      'Maximiliano Constantinopolitano'
    );
    expect(longLast.length).toBeLessThanOrEqual(24);
    expect(longLast).not.toMatch(/\.$/);
  });
});
