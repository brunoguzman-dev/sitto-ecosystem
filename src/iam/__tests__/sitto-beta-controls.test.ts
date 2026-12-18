import { describe, expect, it } from 'vitest';
import {
  buildOfficialAllyContactLinks,
  SITTO_OFFICIAL_CHANNELS,
} from '@/config/sitto-ecosystem';
import {
  DEFAULT_ORG_VISIBILITY_SETTINGS,
  evaluateHandleChangeCooldown,
  SITTO_BETA_MAX_WORKSPACES_PER_USER,
  SITTO_HANDLE_CHANGE_COOLDOWN_DAYS,
} from '@/iam/sitto-id-domain';

describe('Controles Etapa Beta, Canales Oficiales y Privacidad por Defecto', () => {
  it('limita workspaces beta y aplica cooldown de 14 días al cambio de @handle', () => {
    expect(SITTO_BETA_MAX_WORKSPACES_PER_USER).toBe(2);
    expect(SITTO_HANDLE_CHANGE_COOLDOWN_DAYS).toBe(14);

    expect(evaluateHandleChangeCooldown(null).canChange).toBe(true);

    const now = Date.parse('2026-12-18T12:00:00Z');
    const fiveDaysAgo = new Date(now - 5 * 86_400_000).toISOString();
    const blocked = evaluateHandleChangeCooldown(fiveDaysAgo, now);
    expect(blocked.canChange).toBe(false);
    expect(blocked.daysRemaining).toBe(9);
    expect(blocked.nextAllowedAt).toBeTruthy();

    const fifteenDaysAgo = new Date(now - 15 * 86_400_000).toISOString();
    expect(evaluateHandleChangeCooldown(fifteenDaysAgo, now).canChange).toBe(true);
  });

  it('oculta datos privados por defecto y mantiene públicos bio y perfil básico', () => {
    expect(DEFAULT_ORG_VISIBILITY_SETTINGS.showEmailInProjects).toBe(false);
    expect(DEFAULT_ORG_VISIBILITY_SETTINGS.showPhoneInOrganization).toBe(false);
    expect(DEFAULT_ORG_VISIBILITY_SETTINGS.showZoneInProjects).toBe(false);
    expect(DEFAULT_ORG_VISIBILITY_SETTINGS.showScheduleInProjects).toBe(false);
    expect(DEFAULT_ORG_VISIBILITY_SETTINGS.showBioInDirectory).toBe(true);
  });

  it('centraliza canales oficiales (Gmail, Instagram, LinkedIn) sin WhatsApp de Sitto', () => {
    expect(SITTO_OFFICIAL_CHANNELS.email).toBe('sittoadministracion@gmail.com');
    expect(SITTO_OFFICIAL_CHANNELS.instagramHandle).toBe('sitto.py');
    expect(SITTO_OFFICIAL_CHANNELS.linkedinUrl).toBe(
      'https://www.linkedin.com/in/sittoparaguay'
    );
    const links = buildOfficialAllyContactLinks('@tester');
    expect('whatsappHref' in links).toBe(false);
    expect(links.emailAddress).toBe('sittoadministracion@gmail.com');
    expect(links.instagramUrl).toBe('https://www.instagram.com/sitto.py');
    expect(links.linkedinUrl).toBe('https://www.linkedin.com/in/sittoparaguay');
  });
});
