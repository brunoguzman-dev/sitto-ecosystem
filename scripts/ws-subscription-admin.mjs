#!/usr/bin/env node
/**
 * Administración de suscripciones organizacionales en Sitto Workspaces (Chat + BD).
 * Uso:
 *   npm run ws:sub -- --org-id=<UUID> --plan=PRO --seats=50 --max-projects=40 --chat-ref=CHAT-123 --notes="Upgrade aprobado"
 */
import crypto from 'node:crypto';
import {
  getDatabaseTargets,
  loadLocalEnvFiles,
  withPgClient,
} from './_db-cli-utils.mjs';

loadLocalEnvFiles();

const PLAN_DEFAULTS = {
  FREE: { seats: 5, maxProjects: 3, price: 0, cycle: 'FREE' },
  CORE: { seats: 25, maxProjects: 20, price: 49000, cycle: 'MONTHLY' },
  PRO: { seats: 100, maxProjects: 100, price: 89000, cycle: 'MONTHLY' },
  ENTERPRISE: { seats: 500, maxProjects: 1000, price: 139000, cycle: 'MONTHLY' },
};

function readFlag(name) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : null;
}

async function main() {
  const orgId = readFlag('org-id');
  const plan = (readFlag('plan') ?? 'PRO').toUpperCase();
  const target = readFlag('target') ?? 'prod';

  if (!orgId || !/^[0-9a-f-]{36}$/i.test(orgId)) {
    console.error('Uso requerido: --org-id=<UUID> [--plan=FREE|CORE|PRO|ENTERPRISE] [--seats=N] [--max-projects=N] [--price=N] [--cycle=FREE|MONTHLY|ANNUAL] [--chat-ref=REF] [--notes=TEXTO] [--target=prod|test]');
    process.exit(1);
  }
  if (!PLAN_DEFAULTS[plan]) {
    console.error(`Plan inválido: "${plan}". Usa FREE, CORE, PRO o ENTERPRISE.`);
    process.exit(1);
  }

  const defaults = PLAN_DEFAULTS[plan];
  const seats = Number(readFlag('seats') ?? defaults.seats);
  const maxProjects = Number(readFlag('max-projects') ?? defaults.maxProjects);
  const price = Number(readFlag('price') ?? defaults.price);
  const cycle = (readFlag('cycle') ?? defaults.cycle).toUpperCase();
  const status = (readFlag('status') ?? 'ACTIVE').toUpperCase();
  const chatRef = readFlag('chat-ref') ?? '';
  const notes = readFlag('notes') ?? `Actualización manual vía chat (${plan})`;
  const actorLabel = readFlag('actor') ?? 'ws-subscription-admin';

  const targets = getDatabaseTargets(target === 'test' ? 'test' : 'prod');
  const wsTarget = targets.find((t) => t.key === 'workspaces');
  if (!wsTarget) {
    throw new Error('No se encontró la configuración de base sitto_workspaces.');
  }

  await withPgClient(wsTarget.url, async (client) => {
    await client.query('BEGIN');
    try {
      let curRes = await client.query(
        'SELECT * FROM ws_org_subscriptions WHERE org_id = $1 FOR UPDATE',
        [orgId]
      );
      if (curRes.rows.length === 0) {
        await client.query(
          `INSERT INTO ws_org_subscriptions (
             subscription_id, org_id, plan_code, billing_cycle, status,
             seat_limit, max_projects, price_per_seat_pyg, activation_channel, notes
           ) VALUES ($1, $2, 'FREE', 'FREE', 'ACTIVE', 5, 3, 0, 'SELF_FREE', 'Seed CLI')`,
          [crypto.randomUUID(), orgId]
        );
        curRes = await client.query(
          'SELECT * FROM ws_org_subscriptions WHERE org_id = $1 FOR UPDATE',
          [orgId]
        );
      }
      const prev = curRes.rows[0];

      const upd = await client.query(
        `UPDATE ws_org_subscriptions
            SET plan_code = $2,
                billing_cycle = $3,
                status = $4,
                seat_limit = $5,
                max_projects = $6,
                price_per_seat_pyg = $7,
                activation_channel = 'CHAT_MANUAL',
                notes = $8,
                version = version + 1,
                updated_at = NOW()
          WHERE subscription_id = $1
          RETURNING *`,
        [prev.subscription_id, plan, cycle, status, seats, maxProjects, price, notes]
      );

      await client.query(
        `INSERT INTO ws_subscription_events (
           event_id, subscription_id, org_id, event_type,
           prev_plan_code, next_plan_code, prev_seat_limit, next_seat_limit,
           chat_reference, notes, actor_label
         ) VALUES ($1, $2, $3, 'CHAT_PLAN_UPDATED', $4, $5, $6, $7, $8, $9, $10)`,
        [
          crypto.randomUUID(),
          prev.subscription_id,
          orgId,
          prev.plan_code,
          plan,
          Number(prev.seat_limit),
          seats,
          chatRef,
          notes,
          actorLabel,
        ]
      );

      await client.query('COMMIT');
      console.log('Suscripción actualizada correctamente:', upd.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    }
  });
}

main().catch((err) => {
  console.error('[ERROR ws:sub]', err?.message ?? err);
  process.exit(1);
});
