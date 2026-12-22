import { describe, expect, it } from 'vitest';
import {
  isDemoSeedingAllowed,
  isDirectPgTestBypassAllowed,
  isUnauthenticatedAccessAllowed,
} from '@/lib/demo-mode';
import { getActiveFiscalMode } from '@/lib/paraguay-fiscal-docs';

describe('Sprint 0 — Hardening de Producción y Aislamiento Demo/Fiscal', () => {
  it('bloquea acceso sin autenticación, auto-seeding y bypass direct-pg cuando SITTO_DEMO_ENABLED=false fuera de Vitest', () => {
    const prevVitest = process.env.VITEST;
    const prevDemo = process.env.SITTO_DEMO_ENABLED;

    try {
      delete process.env.VITEST;
      process.env.SITTO_DEMO_ENABLED = 'false';

      expect(isUnauthenticatedAccessAllowed()).toBe(false);
      expect(isDemoSeedingAllowed()).toBe(false);
      expect(isDirectPgTestBypassAllowed()).toBe(false);
    } finally {
      if (prevVitest === undefined) delete process.env.VITEST;
      else process.env.VITEST = prevVitest;

      if (prevDemo === undefined) delete process.env.SITTO_DEMO_ENABLED;
      else process.env.SITTO_DEMO_ENABLED = prevDemo;
    }
  });

  it('mantiene bloqueados acceso sin autenticación, auto-seeding y bypass direct-pg fuera de Vitest incluso si SITTO_DEMO_ENABLED=true', () => {
    const prevVitest = process.env.VITEST;
    const prevDemo = process.env.SITTO_DEMO_ENABLED;

    try {
      delete process.env.VITEST;
      process.env.SITTO_DEMO_ENABLED = 'true';

      expect(isUnauthenticatedAccessAllowed()).toBe(false);
      expect(isDemoSeedingAllowed()).toBe(false);
      expect(isDirectPgTestBypassAllowed()).toBe(false);
    } finally {
      if (prevVitest === undefined) delete process.env.VITEST;
      else process.env.VITEST = prevVitest;

      if (prevDemo === undefined) delete process.env.SITTO_DEMO_ENABLED;
      else process.env.SITTO_DEMO_ENABLED = prevDemo;
    }
  });

  it('retorna OFFLINE_VALIDATED en getActiveFiscalMode cuando FISCAL_MODE=OFFLINE_VALIDATED', () => {
    const prevFiscal = process.env.FISCAL_MODE;

    try {
      process.env.FISCAL_MODE = 'OFFLINE_VALIDATED';
      expect(getActiveFiscalMode()).toBe('OFFLINE_VALIDATED');
    } finally {
      if (prevFiscal === undefined) delete process.env.FISCAL_MODE;
      else process.env.FISCAL_MODE = prevFiscal;
    }
  });
});
