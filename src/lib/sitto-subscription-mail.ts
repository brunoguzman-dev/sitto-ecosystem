// ============================================================================
// SITTO — SOLICITUD COMERCIAL DE SUSCRIPCIÓN VÍA GMAIL / CORREO ELECTRÓNICO
// Genera enlace directo a Gmail Web y mailto: con datos identificatorios
// completos para habilitar planes y asientos en Supabase / PostgreSQL.
// ============================================================================

export const SITTO_ADMIN_SUBSCRIPTION_EMAIL = 'sittoadministracion@gmail.com';

export type SubscriptionLimitKind = 'PROJECTS' | 'SEATS' | 'GENERAL';

export interface SubscriptionRequestMailParams {
  orgName?: string | null;
  orgId?: string | null;
  companyCode?: string | null;
  currentPlan?: string | null;
  requestedPlan?: string | null;
  usedSeats?: number | null;
  seatLimit?: number | null;
  activeProjects?: number | null;
  maxProjects?: number | null;
  accountId?: string | null;
  accountHandle?: string | null;
  accountName?: string | null;
  accountEmail?: string | null;
  contactPhone?: string | null;
  limitKind?: SubscriptionLimitKind;
  reason?: string | null;
}

export interface SubscriptionRequestEmailPayload {
  to: string;
  subject: string;
  body: string;
  gmailUrl: string;
  mailtoUrl: string;
  clipboardSummary: string;
}

export function buildSubscriptionRequestEmail(
  params: SubscriptionRequestMailParams
): SubscriptionRequestEmailPayload {
  const cleanOrgName = params.orgName?.trim() || null;
  const cleanOrgId = params.orgId?.trim() || null;
  const cleanCompanyCode = params.companyCode?.trim() || null;
  const cleanHandle = params.accountHandle?.trim().replace(/^@+/, '') || null;
  const cleanAccountName = params.accountName?.trim() || null;
  const cleanAccountEmail = params.accountEmail?.trim() || null;
  const cleanAccountId = params.accountId?.trim() || null;
  const cleanCurrentPlan = (params.currentPlan?.trim() || 'FREE').toUpperCase();
  const cleanRequestedPlan = params.requestedPlan?.trim().toUpperCase() || 'PRO';
  const cleanPhone = params.contactPhone?.trim() || null;

  const briefTarget =
    cleanOrgName ??
    (cleanHandle ? `@${cleanHandle}` : cleanAccountName ?? 'Cuenta Sitto');

  const subject = `Subcripcion - ${briefTarget} (${cleanRequestedPlan})`;

  const lines: string[] = [
    'Hola equipo Sitto Administración,',
    '',
    'Solicito habilitar/ampliar mi suscripción en Sitto con los siguientes datos identificatorios:',
    '',
    '--- DATOS DE CONTACTO ---',
    `Nombre completo: ${cleanAccountName ?? '(completar)'}`,
    `Usuario Sitto ID: ${cleanHandle ? `@${cleanHandle}` : '(completar)'}`,
    `Correo de cuenta: ${cleanAccountEmail ?? '(completar)'}`,
    `Teléfono / WhatsApp de contacto: ${cleanPhone ?? '(ingresá tu número para coordinar)'}`,
    '',
    '--- IDENTIFICADORES PARA BASE DE DATOS ---',
    `sitto_account_id: ${cleanAccountId ?? '(sin especificar)'}`,
    `org_id: ${cleanOrgId ?? '(sin organización activa)'}`,
    `Organización: ${cleanOrgName ?? '(sin especificar)'}`,
    `Código organización: ${cleanCompanyCode ?? '(sin especificar)'}`,
    '',
    '--- DETALLE DE SUSCRIPCIÓN SOLICITADA ---',
    `Plan actual: ${cleanCurrentPlan}`,
    `Plan solicitado: ${cleanRequestedPlan}`,
  ];

  if (
    typeof params.usedSeats === 'number' &&
    typeof params.seatLimit === 'number'
  ) {
    lines.push(`Asientos actuales: ${params.usedSeats} / ${params.seatLimit}`);
  }
  if (
    typeof params.activeProjects === 'number' &&
    typeof params.maxProjects === 'number'
  ) {
    lines.push(
      `Proyectos activos: ${params.activeProjects} / ${params.maxProjects}`
    );
  }
  if (params.limitKind && params.limitKind !== 'GENERAL') {
    lines.push(
      `Motivo / límite alcanzado: ${
        params.limitKind === 'PROJECTS'
          ? 'Cupo máximo de proyectos activos'
          : 'Cupo máximo de asientos de equipo'
      }`
    );
  }
  if (params.reason?.trim()) {
    lines.push(`Detalle del sistema: ${params.reason.trim()}`);
  }

  if (cleanOrgId) {
    lines.push(
      '',
      '--- REFERENCIA RÁPIDA ADMIN ---',
      `npm run ws:sub -- --org-id=${cleanOrgId} --plan=${cleanRequestedPlan}`
    );
  }

  lines.push('', 'Gracias.');

  const body = lines.join('\n');
  const encodedTo = encodeURIComponent(SITTO_ADMIN_SUBSCRIPTION_EMAIL);
  const encodedSu = encodeURIComponent(subject);
  const encodedBody = encodeURIComponent(body);

  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodedTo}&su=${encodedSu}&body=${encodedBody}`;
  const mailtoUrl = `mailto:${SITTO_ADMIN_SUBSCRIPTION_EMAIL}?subject=${encodedSu}&body=${encodedBody}`;

  const clipboardSummary = `${subject} | org_id=${cleanOrgId ?? 'N/A'} | account=${
    cleanAccountId ?? 'N/A'
  } | handle=${cleanHandle ? `@${cleanHandle}` : 'N/A'} | email=${
    cleanAccountEmail ?? 'N/A'
  }`;

  return {
    to: SITTO_ADMIN_SUBSCRIPTION_EMAIL,
    subject,
    body,
    gmailUrl,
    mailtoUrl,
    clipboardSummary,
  };
}
