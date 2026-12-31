import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  createSign,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import { generateUuidV7 } from '@/iam/crypto';
import { validateWebPushEndpoint } from '@/lib/web-push-url-guard';
import { WorkspacesPgError } from '@/modules/workspaces/workspaces-errors';
import {
  ensureWorkspacesPgSchema,
  getWorkspacesPgPool,
} from '@/modules/workspaces/workspaces-pg';
import {
  buildWorkspaceNotificationUrl,
  filterNotificationRecipients,
  type WorkspaceNotificationDto,
  type WorkspaceNotificationEventType,
} from '@/modules/workspaces/workspaces-notifications-domain';

const MAX_NOTIFICATIONS_PER_USER = 100;

function toBase64Url(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(raw: string): Buffer {
  const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((raw.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function buildVapidAuthHeader(
  endpoint: string,
  vapidPublicB64Url: string,
  vapidPrivateKeyRaw: string
): string | null {
  try {
    const origin = new URL(endpoint).origin;
    const header = toBase64Url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const payload = toBase64Url(
      Buffer.from(
        JSON.stringify({
          aud: origin,
          exp: Math.floor(Date.now() / 1000) + 12 * 3600,
          sub:
            process.env.VAPID_SUBJECT?.trim() ||
            'mailto:sittoadministracion@gmail.com',
        })
      )
    );
    const unsigned = `${header}.${payload}`;

    const privKey = vapidPrivateKeyRaw.includes('BEGIN')
      ? createPrivateKey(vapidPrivateKeyRaw)
      : createPrivateKey({
          key: {
            kty: 'EC',
            crv: 'P-256',
            d: vapidPrivateKeyRaw,
            x: toBase64Url(fromBase64Url(vapidPublicB64Url).subarray(1, 33)),
            y: toBase64Url(fromBase64Url(vapidPublicB64Url).subarray(33, 65)),
          },
          format: 'jwk',
        });

    const sig = createSign('SHA256').update(unsigned).end().sign({
      key: privKey,
      dsaEncoding: 'ieee-p1363',
    });
    return `vapid t=${unsigned}.${toBase64Url(sig)}, k=${vapidPublicB64Url}`;
  } catch {
    return null;
  }
}

function encryptWebPushPayload(
  clientPublicB64Url: string,
  authSecretB64Url: string,
  payloadJson: string
): Buffer | null {
  try {
    const uaPublic = fromBase64Url(clientPublicB64Url);
    const authSecret = fromBase64Url(authSecretB64Url);
    if (uaPublic.length !== 65 || authSecret.length < 16) return null;

    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    const asPublic = ecdh.getPublicKey();
    const sharedSecret = ecdh.computeSecret(uaPublic);

    const salt = randomBytes(16);
    const keyInfo = Buffer.concat([
      Buffer.from('WebPush: info\0', 'utf8'),
      uaPublic,
      asPublic,
    ]);
    const ikm = Buffer.from(hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32));
    const cek = Buffer.from(
      hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16)
    );
    const nonce = Buffer.from(
      hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12)
    );

    const cipher = createCipheriv('aes-128-gcm', cek, nonce);
    const padded = Buffer.concat([Buffer.from(payloadJson, 'utf8'), Buffer.from([2])]);
    const encrypted = Buffer.concat([cipher.update(padded), cipher.final(), cipher.getAuthTag()]);

    const rs = Buffer.alloc(4);
    rs.writeUInt32BE(4096, 0);
    const idLen = Buffer.from([asPublic.length]);
    return Buffer.concat([salt, rs, idLen, asPublic, encrypted]);
  } catch {
    return null;
  }
}

async function dispatchWebPushBestEffort(
  recipientAccountIds: string[],
  payload: { title: string; body: string; url: string; tag: string }
): Promise<{
  subscriptionsCount: number;
  sent: number;
  failed: number;
  lastStatus?: number;
  lastError?: string;
}> {
  const publicKey = (
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    process.env.VAPID_PUBLIC_KEY ||
    ''
  ).trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (!publicKey || !privateKey || recipientAccountIds.length === 0) {
    return {
      subscriptionsCount: 0,
      sent: 0,
      failed: 0,
      lastError: !publicKey || !privateKey ? 'VAPID_MISSING' : undefined,
    };
  }

  const pool = getWorkspacesPgPool();
  const subsRes = await pool.query<{
    subscription_id: string;
    endpoint: string;
    p256dh: string;
    auth_secret: string;
  }>(
    `SELECT subscription_id, endpoint, p256dh, auth_secret
       FROM ws_push_subscriptions
      WHERE sitto_account_id = ANY($1::uuid[])`,
    [recipientAccountIds]
  );
  if (subsRes.rows.length === 0) {
    return { subscriptionsCount: 0, sent: 0, failed: 0 };
  }

  let sent = 0;
  let failed = 0;
  let lastStatus: number | undefined;
  let lastError: string | undefined;

  const jsonBody = JSON.stringify(payload);
  await Promise.all(
    subsRes.rows.map(async (sub) => {
      try {
        const endpointCheck = validateWebPushEndpoint(sub.endpoint);
        if (!endpointCheck.ok) {
          failed += 1;
          lastError = 'ENDPOINT_BLOCKED';
          return;
        }
        const auth = buildVapidAuthHeader(endpointCheck.url, publicKey, privateKey);
        const encrypted = encryptWebPushPayload(sub.p256dh, sub.auth_secret, jsonBody);
        if (!auth || !encrypted) {
          failed += 1;
          lastError = !auth ? 'VAPID_SIGN_FAILED' : 'ENCRYPT_FAILED';
          return;
        }
        const res = await fetch(endpointCheck.url, {
          method: 'POST',
          headers: {
            Authorization: auth,
            TTL: '86400',
            Urgency: 'high',
            'Content-Type': 'application/octet-stream',
            'Content-Encoding': 'aes128gcm',
          },
          body: new Uint8Array(encrypted),
          signal: AbortSignal.timeout(5000),
        });
        lastStatus = res.status;
        if (res.ok) {
          sent += 1;
        } else {
          failed += 1;
          const errText = await res.text().catch(() => '');
          lastError = `HTTP_${res.status}`;
          console.warn(
            '[ws-push] Push rechazado:',
            res.status,
            errText.slice(0, 180)
          );
          if (res.status === 404 || res.status === 410) {
            await pool
              .query(`DELETE FROM ws_push_subscriptions WHERE subscription_id = $1`, [
                sub.subscription_id,
              ])
              .catch(() => {});
          }
        }
      } catch (err) {
        failed += 1;
        lastError = 'PUSH_NETWORK_ERROR';
        console.warn(
          '[ws-push] Error de red:',
          err instanceof Error ? err.message : String(err)
        );
      }
    })
  );

  return {
    subscriptionsCount: subsRes.rows.length,
    sent,
    failed,
    lastStatus,
    lastError,
  };
}

export async function sendTestWorkspacePush(sittoAccountId: string) {
  await ensureWorkspacesPgSchema();
  return dispatchWebPushBestEffort([sittoAccountId], {
    title: 'Sitto Workspace',
    body: 'Las notificaciones Push en tu dispositivo están funcionando.',
    url: '/workspaces',
    tag: 'sitto-ws-test',
  });
}

export async function createWorkspaceNotifications(params: {
  recipientAccountIds: Array<string | null | undefined>;
  actorAccountId?: string | null;
  actorName?: string | null;
  actorHandle?: string | null;
  eventType: WorkspaceNotificationEventType;
  title: string;
  body?: string;
  projectId?: string | null;
  taskId?: string | null;
  orgId?: string | null;
  targetUrl?: string;
}): Promise<number> {
  const recipients = filterNotificationRecipients(
    params.recipientAccountIds,
    params.actorAccountId
  );
  if (recipients.length === 0) return 0;

  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();

  const targetUrl =
    params.targetUrl ||
    buildWorkspaceNotificationUrl({
      eventType: params.eventType,
      projectId: params.projectId,
      taskId: params.taskId,
    });

  const cleanTitle = params.title.trim().slice(0, 160);
  const cleanBody = (params.body ?? '').trim().slice(0, 320);
  const actorName = (params.actorName ?? '').trim().slice(0, 120);
  const actorHandle = (params.actorHandle ?? '').trim().replace(/^@+/, '').slice(0, 60);

  const ids = recipients.map(() => generateUuidV7());
  await pool.query(
    `INSERT INTO ws_notifications (
       notification_id, recipient_account_id, actor_account_id,
       actor_name, actor_handle, event_type, title, body,
       target_url, project_id, task_id, org_id
     )
     SELECT u.nid, u.rid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
       FROM UNNEST($1::uuid[], $2::uuid[]) AS u(nid, rid)`,
    [
      ids,
      recipients,
      params.actorAccountId ?? null,
      actorName,
      actorHandle,
      params.eventType,
      cleanTitle,
      cleanBody,
      targetUrl,
      params.projectId ?? null,
      params.taskId ?? null,
      params.orgId ?? null,
    ]
  );

  await pool
    .query(
      `WITH ranked AS (
         SELECT notification_id,
                ROW_NUMBER() OVER (
                  PARTITION BY recipient_account_id
                  ORDER BY created_at DESC
                ) AS rn
           FROM ws_notifications
          WHERE recipient_account_id = ANY($1::uuid[])
       )
       DELETE FROM ws_notifications n
        USING ranked r
        WHERE n.notification_id = r.notification_id
          AND r.rn > $2`,
      [recipients, MAX_NOTIFICATIONS_PER_USER]
    )
    .catch(() => {});

  // Despacho Web Push no bloqueante para no frenar mutaciones del tablero.
  void dispatchWebPushBestEffort(recipients, {
    title: cleanTitle,
    body: cleanBody,
    url: targetUrl,
    tag: `${params.eventType}:${params.taskId || params.projectId || params.orgId || 'ws'}`,
  }).catch(() => {});

  return recipients.length;
}

export async function listMyWorkspaceNotifications(params: {
  sittoAccountId: string;
  since?: string | null;
  limit?: number;
}): Promise<{
  notifications: WorkspaceNotificationDto[];
  unreadCount: number;
  serverTime: string;
}> {
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();
  const limit = Math.min(50, Math.max(1, Number(params.limit ?? 25)));
  const sinceDate =
    params.since && !Number.isNaN(Date.parse(params.since))
      ? new Date(params.since).toISOString()
      : null;

  const [rowsRes, unreadRes] = await Promise.all([
    pool.query<{
      notification_id: string;
      event_type: string;
      title: string;
      body: string;
      actor_account_id: string | null;
      actor_name: string;
      actor_handle: string;
      target_url: string;
      project_id: string | null;
      task_id: string | null;
      org_id: string | null;
      read_at: Date | null;
      created_at: Date;
    }>(
      `SELECT notification_id, event_type, title, body, actor_account_id,
              actor_name, actor_handle, target_url, project_id, task_id, org_id,
              read_at, created_at
         FROM ws_notifications
        WHERE recipient_account_id = $1
          AND ($2::timestamptz IS NULL OR created_at > $2::timestamptz)
        ORDER BY created_at DESC
        LIMIT $3`,
      [params.sittoAccountId, sinceDate, limit]
    ),
    pool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt
         FROM ws_notifications
        WHERE recipient_account_id = $1
          AND read_at IS NULL`,
      [params.sittoAccountId]
    ),
  ]);

  return {
    notifications: rowsRes.rows.map((r) => ({
      notificationId: String(r.notification_id),
      eventType: r.event_type as WorkspaceNotificationEventType,
      title: r.title,
      body: r.body,
      actorAccountId: r.actor_account_id ? String(r.actor_account_id) : null,
      actorName: r.actor_name,
      actorHandle: r.actor_handle,
      targetUrl: r.target_url,
      projectId: r.project_id ? String(r.project_id) : null,
      taskId: r.task_id ? String(r.task_id) : null,
      orgId: r.org_id ? String(r.org_id) : null,
      readAt: r.read_at ? r.read_at.toISOString() : null,
      createdAt: r.created_at.toISOString(),
    })),
    unreadCount: Number(unreadRes.rows[0]?.cnt ?? 0),
    serverTime: new Date().toISOString(),
  };
}

export async function markWorkspaceNotificationsRead(params: {
  sittoAccountId: string;
  notificationIds?: string[];
  markAll?: boolean;
}): Promise<number> {
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();
  if (params.markAll) {
    const res = await pool.query(
      `UPDATE ws_notifications
          SET read_at = NOW()
        WHERE recipient_account_id = $1
          AND read_at IS NULL`,
      [params.sittoAccountId]
    );
    return res.rowCount ?? 0;
  }
  const ids = (params.notificationIds ?? []).filter(Boolean);
  if (ids.length === 0) return 0;
  const res = await pool.query(
    `UPDATE ws_notifications
        SET read_at = NOW()
      WHERE recipient_account_id = $1
        AND notification_id = ANY($2::uuid[])
        AND read_at IS NULL`,
    [params.sittoAccountId, ids]
  );
  return res.rowCount ?? 0;
}

export async function upsertPushSubscription(params: {
  sittoAccountId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string;
}): Promise<{ subscriptionId: string }> {
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();
  const id = generateUuidV7();
  const res = await pool.query<{ subscription_id: string }>(
    `INSERT INTO ws_push_subscriptions (
       subscription_id, sitto_account_id, endpoint, p256dh, auth_secret, user_agent, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (endpoint) DO UPDATE
     SET p256dh = EXCLUDED.p256dh,
         auth_secret = EXCLUDED.auth_secret,
         user_agent = EXCLUDED.user_agent,
         updated_at = NOW()
     WHERE ws_push_subscriptions.sitto_account_id = EXCLUDED.sitto_account_id
     RETURNING subscription_id`,
    [
      id,
      params.sittoAccountId,
      params.endpoint.trim(),
      params.p256dh.trim(),
      params.auth.trim(),
      (params.userAgent ?? '').trim().slice(0, 200),
    ]
  );
  if (!res.rows[0]?.subscription_id) {
    throw new WorkspacesPgError(
      409,
      'PUSH_ENDPOINT_IN_USE',
      'Esta suscripción Push ya está vinculada a otra cuenta.'
    );
  }
  await pool
    .query(
      `WITH ranked AS (
         SELECT subscription_id,
                ROW_NUMBER() OVER (ORDER BY updated_at DESC) AS rn
           FROM ws_push_subscriptions
          WHERE sitto_account_id = $1
       )
       DELETE FROM ws_push_subscriptions s
        USING ranked r
        WHERE s.subscription_id = r.subscription_id
          AND r.rn > 10`,
      [params.sittoAccountId]
    )
    .catch(() => {});
  return { subscriptionId: String(res.rows[0].subscription_id) };
}

export async function removePushSubscription(params: {
  sittoAccountId: string;
  endpoint: string;
}): Promise<number> {
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();
  const res = await pool.query(
    `DELETE FROM ws_push_subscriptions
      WHERE sitto_account_id = $1 AND endpoint = $2`,
    [params.sittoAccountId, params.endpoint.trim()]
  );
  return res.rowCount ?? 0;
}

export async function countMyPushSubscriptions(sittoAccountId: string): Promise<number> {
  await ensureWorkspacesPgSchema();
  const pool = getWorkspacesPgPool();
  const res = await pool.query<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM ws_push_subscriptions WHERE sitto_account_id = $1`,
    [sittoAccountId]
  );
  return Number(res.rows[0]?.cnt ?? 0);
}
