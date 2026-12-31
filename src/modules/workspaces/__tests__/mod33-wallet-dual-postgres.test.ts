import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import { GET as wsOverviewGet } from '@/app/api/v1/workspaces/overview/route';
import { POST as projectsPost } from '@/app/api/v1/workspaces/projects/route';
import {
  GET as walletGet,
  POST as walletPost,
} from '@/app/api/v1/workspaces/wallet/route';
import { GET as walletLedgerGet } from '@/app/api/v1/workspaces/wallet/[walletId]/ledger/route';
import { POST as walletTopupsPost } from '@/app/api/v1/workspaces/wallet/topups/route';
import { PATCH as walletTopupPatch } from '@/app/api/v1/workspaces/wallet/topups/[topupId]/route';
import { POST as walletTransferPost } from '@/app/api/v1/workspaces/wallet/transfer/route';
import { resetIamPgRateLimiterForTest } from '@/iam/iam-postgres.service';
import { getWorkspacesPgPool } from '@/modules/workspaces/workspaces-pg';
import {
  holdWalletFunds,
  releaseWalletHold,
  settleWalletHold,
} from '@/modules/workspaces/workspaces-wallet-pg.service';

const IAM_URL =
  process.env.IAM_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_db';

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(/sitto_id_session=([^;]+)/);
  return match ? match[1] : '';
}

async function registerUser(params: {
  fullName: string;
  handle: string;
}): Promise<{ token: string; sittoAccountId: string; handle: string }> {
  const res = await dbRegisterPost(
    new NextRequest('http://localhost:3000/api/v1/iam/db-register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fullName: params.fullName,
        handle: params.handle,
        email: `${params.handle}@sitto.test.py`,
        password: 'M33Wallet#2026PY!',
        mode: 'CUENTA_SOLA',
      }),
    })
  );
  expect(res.status).toBe(201);
  const json = (await res.json()) as {
    account: { sittoAccountId: string; handle: string };
  };
  return {
    token: extractSessionCookie(res),
    sittoAccountId: json.account.sittoAccountId,
    handle: json.account.handle,
  };
}

describe('Módulo 3.3 — Sitto Wallet Dual (Personal + Corporativa + Proyecto), Recargas SIPAP/WhatsApp y Ledger SHA-256', () => {
  it('aprovisiona wallets duales, aplica RBAC estricto, valida recargas SIPAP/WhatsApp, ejecuta transferencias idempotentes, gestiona garantías y verifica cadena SHA-256', async () => {
    resetIamPgRateLimiterForTest();
    const suffix = Date.now().toString(36).slice(-5);
    const createdHandles: string[] = [];
    const createdOrgIds: string[] = [];
    const createdProjectIds: string[] = [];
    const createdWalletIds: string[] = [];

    const iamPool = new Pool({ connectionString: IAM_URL, max: 3 });

    try {
      const adminUser = await registerUser({
        fullName: 'Elena Tesorera',
        handle: `m33.adm.${suffix}`,
      });
      createdHandles.push(adminUser.handle);

      const memberUser = await registerUser({
        fullName: 'Marcos Colaborador',
        handle: `m33.col.${suffix}`,
      });
      createdHandles.push(memberUser.handle);

      const outsiderUser = await registerUser({
        fullName: 'Oscar Externo',
        handle: `m33.ext.${suffix}`,
      });
      createdHandles.push(outsiderUser.handle);

      // Crear organización de prueba en IAM con Elena = ADMIN_CORP y Marcos = COLABORADOR
      const orgId = generateUuidV7();
      createdOrgIds.push(orgId);
      await iamPool.query(
        `INSERT INTO iam_organizations (org_id, org_slug, legal_name, tax_id, sector_py, status, created_by)
         VALUES ($1, $2, $3, '80088991-1', 'SERVICIOS', 'ACTIVE', $4)`,
        [orgId, `corp-m33-${suffix}`, `Consultora Guaraní ${suffix} S.A.`, adminUser.sittoAccountId]
      );
      await iamPool.query(
        `INSERT INTO iam_organization_members (org_id, sitto_account_id, company_role, status)
         VALUES ($1, $2, 'ADMIN_CORP', 'ACTIVE'),
                ($1, $3, 'COLABORADOR', 'ACTIVE')`,
        [orgId, adminUser.sittoAccountId, memberUser.sittoAccountId]
      );

      // --------------------------------------------------------------------
      // 1. Auto-provisión Dual (USER + ORGANIZATION + PROJECT) y aislamiento 403
      // --------------------------------------------------------------------
      const adminDashRes = await walletGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet', {
          headers: { authorization: `Bearer ${adminUser.token}` },
        })
      );
      expect(adminDashRes.status).toBe(200);
      const adminDashJson = (await adminDashRes.json()) as {
        ok: boolean;
        dashboard: {
          wallets: Array<{
            walletId: string;
            ownerType: string;
            ownerId: string;
            balanceAvailablePyg: number;
          }>;
          bankInstructions: { alias: string; whatsappNumber: string };
        };
      };
      expect(adminDashJson.ok).toBe(true);
      expect(adminDashJson.dashboard.bankInstructions.alias.length).toBeGreaterThan(2);

      const adminPersonalWallet = adminDashJson.dashboard.wallets.find(
        (w) => w.ownerType === 'USER' && w.ownerId === adminUser.sittoAccountId
      );
      const corpWallet = adminDashJson.dashboard.wallets.find(
        (w) => w.ownerType === 'ORGANIZATION' && w.ownerId === orgId
      );
      expect(adminPersonalWallet).toBeTruthy();
      expect(corpWallet).toBeTruthy();

      const corpWalletId = corpWallet!.walletId;
      createdWalletIds.push(adminPersonalWallet!.walletId, corpWalletId);

      // Crear proyecto corporativo + habilitar wallet de proyecto
      const projRes = await projectsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/projects', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminUser.token}`,
          },
          body: JSON.stringify({
            name: 'Proyecto Asunción Centro',
            code: 'ASU-W',
            orgId,
          }),
        })
      );
      expect(projRes.status).toBe(201);
      const projectId = (await projRes.json()).project.projectId as string;
      createdProjectIds.push(projectId);

      const projWalRes = await walletPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminUser.token}`,
          },
          body: JSON.stringify({ action: 'ENSURE_PROJECT_WALLET', projectId }),
        })
      );
      expect(projWalRes.status).toBe(201);
      const projWalletId = (await projWalRes.json()).wallet.walletId as string;
      createdWalletIds.push(projWalletId);

      // Outsider NO puede consultar ledger de wallet corporativa ni personal de otro -> 403
      const outsiderLedgerRes = await walletLedgerGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/wallet/${corpWalletId}/ledger`,
          { headers: { authorization: `Bearer ${outsiderUser.token}` } }
        ),
        { params: { walletId: corpWalletId } }
      );
      expect(outsiderLedgerRes.status).toBe(403);

      // Cargar dashboard de Marcos (para tener su personal walletId registrado para cleanup)
      const memberDashRes = await walletGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet', {
          headers: { authorization: `Bearer ${memberUser.token}` },
        })
      );
      expect(memberDashRes.status).toBe(200);
      const memberPersonalWallet = (await memberDashRes.json()).dashboard.wallets.find(
        (w: { ownerType: string; ownerId: string }) =>
          w.ownerType === 'USER' && w.ownerId === memberUser.sittoAccountId
      );
      expect(memberPersonalWallet).toBeTruthy();
      createdWalletIds.push(memberPersonalWallet.walletId);

      // Outsider wallet for cleanup check
      const outsiderDashRes = await walletGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet', {
          headers: { authorization: `Bearer ${outsiderUser.token}` },
        })
      );
      const outsiderWallet = (await outsiderDashRes.json()).dashboard.wallets.find(
        (w: { ownerType: string }) => w.ownerType === 'USER'
      );
      if (outsiderWallet) createdWalletIds.push(outsiderWallet.walletId);

      // --------------------------------------------------------------------
      // 2. Recarga SIPAP + WhatsApp, bloqueo XSS 422, RBAC aprobación y rechazo
      // --------------------------------------------------------------------
      const xssTopupRes = await walletTopupsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet/topups', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${memberUser.token}`,
          },
          body: JSON.stringify({
            walletId: memberPersonalWallet.walletId,
            amountPyg: 150_000,
            bankReference: 'SIPAP-XSS-001',
            receiptUrl: 'javascript:alert(1)',
          }),
        })
      );
      expect(xssTopupRes.status).toBe(422);

      // Solicitud válida sobre wallet personal de Marcos -> 201 + mailto oficial
      const memberTopupRes = await walletTopupsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet/topups', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${memberUser.token}`,
          },
          body: JSON.stringify({
            walletId: memberPersonalWallet.walletId,
            amountPyg: 200_000,
            bankReference: 'SIPAP-MARCOS-01',
            receiptUrl: 'https://sitto.com.py/recibos/marcos-01',
          }),
        })
      );
      expect(memberTopupRes.status).toBe(201);
      const memberTopupJson = (await memberTopupRes.json()) as {
        topup: { topupId: string };
        whatsappUrl: string;
      };
      expect(memberTopupJson.whatsappUrl.startsWith('mailto:sittoadministracion@gmail.com')).toBe(true);
      const memberTopupId = memberTopupJson.topup.topupId;

      // Marcar notificación WhatsApp
      const notifyRes = await walletTopupPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/wallet/topups/${memberTopupId}`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${memberUser.token}`,
            },
            body: JSON.stringify({ action: 'NOTIFY_WHATSAPP' }),
          }
        ),
        { params: { topupId: memberTopupId } }
      );
      expect(notifyRes.status).toBe(200);

      // Colaborador (sin rol ADMIN_CORP) NO puede auto-aprobar su recarga -> 403
      const selfApproveRes = await walletTopupPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/wallet/topups/${memberTopupId}`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${memberUser.token}`,
            },
            body: JSON.stringify({ action: 'APPROVE' }),
          }
        ),
        { params: { topupId: memberTopupId } }
      );
      expect(selfApproveRes.status).toBe(403);

      // SEC-06: ADMIN_CORP externo SIN privilegio de operador de plataforma NO puede aprobar/rechazar wallet USER -> 403
      const corpAdminDeniedOnUserTopup = await walletTopupPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/wallet/topups/${memberTopupId}`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${adminUser.token}`,
            },
            body: JSON.stringify({ action: 'APPROVE' }),
          }
        ),
        { params: { topupId: memberTopupId } }
      );
      expect(corpAdminDeniedOnUserTopup.status).toBe(403);

      // Con operador de plataforma explícito: rechazo sin motivo -> 422; rechazo con motivo -> 200
      const prevOperators = process.env.SITTO_PLATFORM_OPERATORS;
      process.env.SITTO_PLATFORM_OPERATORS = adminUser.sittoAccountId;
      try {
        const rejectNoNote = await walletTopupPatch(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/wallet/topups/${memberTopupId}`,
            {
              method: 'PATCH',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${adminUser.token}`,
              },
              body: JSON.stringify({ action: 'REJECT', reviewNote: '' }),
            }
          ),
          { params: { topupId: memberTopupId } }
        );
        expect(rejectNoNote.status).toBe(422);

        const rejectOk = await walletTopupPatch(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/wallet/topups/${memberTopupId}`,
            {
              method: 'PATCH',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${adminUser.token}`,
              },
              body: JSON.stringify({
                action: 'REJECT',
                reviewNote: 'Comprobante ilegible',
              }),
            }
          ),
          { params: { topupId: memberTopupId } }
        );
        expect(rejectOk.status).toBe(200);
      } finally {
        if (prevOperators === undefined) {
          delete process.env.SITTO_PLATFORM_OPERATORS;
        } else {
          process.env.SITTO_PLATFORM_OPERATORS = prevOperators;
        }
      }

      // Solicitud de recarga corporativa por 1.000.000 Gs. y aprobación atómica
      const corpTopupRes = await walletTopupsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet/topups', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminUser.token}`,
          },
          body: JSON.stringify({
            walletId: corpWalletId,
            amountPyg: 1_000_000,
            bankReference: 'SIPAP-CORP-900',
          }),
        })
      );
      expect(corpTopupRes.status).toBe(201);
      const corpTopupId = (await corpTopupRes.json()).topup.topupId as string;

      // ADMIN_CORP externo sin privilegio de operador de plataforma NO puede auto-aprobar recarga corporativa -> 403
      const selfApproveCorpRes = await walletTopupPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/wallet/topups/${corpTopupId}`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${adminUser.token}`,
            },
            body: JSON.stringify({
              action: 'APPROVE',
              reviewNote: 'Autoaprobación bloqueada',
            }),
          }
        ),
        { params: { topupId: corpTopupId } }
      );
      expect(selfApproveCorpRes.status).toBe(403);

      const prevOpEnvCorp = process.env.SITTO_PLATFORM_OPERATORS;
      process.env.SITTO_PLATFORM_OPERATORS = adminUser.sittoAccountId;
      try {
        const approveCorpRes = await walletTopupPatch(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/wallet/topups/${corpTopupId}`,
            {
              method: 'PATCH',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${adminUser.token}`,
              },
              body: JSON.stringify({
                action: 'APPROVE',
                reviewNote: 'Acreditado en Itaú',
              }),
            }
          ),
          { params: { topupId: corpTopupId } }
        );
        expect(approveCorpRes.status).toBe(200);
        expect((await approveCorpRes.json()).ledgerEntry.balanceAfterPyg).toBe(
          1_000_000
        );

        // Doble aprobación bloqueada -> 409
        const doubleApproveRes = await walletTopupPatch(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/wallet/topups/${corpTopupId}`,
            {
              method: 'PATCH',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${adminUser.token}`,
              },
              body: JSON.stringify({ action: 'APPROVE' }),
            }
          ),
          { params: { topupId: corpTopupId } }
        );
        expect(doubleApproveRes.status).toBe(409);
      } finally {
        if (prevOpEnvCorp === undefined) {
          delete process.env.SITTO_PLATFORM_OPERATORS;
        } else {
          process.env.SITTO_PLATFORM_OPERATORS = prevOpEnvCorp;
        }
      }

      // --------------------------------------------------------------------
      // 3. Transferencias Corporativa -> Personal (idempotente + RBAC + límites)
      // --------------------------------------------------------------------
      // Colaborador NO puede transferir desde wallet corporativa -> 403
      const colabTransferRes = await walletTransferPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet/transfer', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${memberUser.token}`,
          },
          body: JSON.stringify({
            sourceWalletId: corpWalletId,
            targetHandle: memberUser.handle,
            amountPyg: 100_000,
            memo: 'Intento sin permiso',
          }),
        })
      );
      expect(colabTransferRes.status).toBe(403);

      // Transferir a externo fuera de empresa -> 422 TARGET_NOT_IN_ORG
      const outsiderTransferRes = await walletTransferPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet/transfer', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminUser.token}`,
          },
          body: JSON.stringify({
            sourceWalletId: corpWalletId,
            targetHandle: outsiderUser.handle,
            amountPyg: 100_000,
            memo: 'Externo inválido',
          }),
        })
      );
      expect(outsiderTransferRes.status).toBe(422);

      // Saldo insuficiente -> 409 INSUFFICIENT_FUNDS
      const overdrawRes = await walletTransferPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet/transfer', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminUser.token}`,
          },
          body: JSON.stringify({
            sourceWalletId: corpWalletId,
            targetHandle: memberUser.handle,
            amountPyg: 9_900_000,
            memo: 'Exceso saldo',
          }),
        })
      );
      expect(overdrawRes.status).toBe(409);

      // Transferencia idempotente de 300.000 Gs. de Corp -> Personal Marcos (2 envíos = 1 solo débito)
      const idempKey = `tx-corp-marcos-${suffix}`;
      const tx1 = await walletTransferPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet/transfer', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminUser.token}`,
          },
          body: JSON.stringify({
            sourceWalletId: corpWalletId,
            targetHandle: `@${memberUser.handle}`,
            amountPyg: 300_000,
            memo: 'Asignación mensual coworking',
            idempotencyKey: idempKey,
          }),
        })
      );
      expect(tx1.status).toBe(200);
      const tx1Json = (await tx1.json()) as {
        outEntry: { balanceAfterPyg: number };
        inEntry: { balanceAfterPyg: number };
      };
      expect(tx1Json.outEntry.balanceAfterPyg).toBe(700_000);
      expect(tx1Json.inEntry.balanceAfterPyg).toBe(300_000);

      // Repetición idempotente -> mismo resultado, sin volver a descontar
      const tx2 = await walletTransferPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet/transfer', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminUser.token}`,
          },
          body: JSON.stringify({
            sourceWalletId: corpWalletId,
            targetHandle: `@${memberUser.handle}`,
            amountPyg: 300_000,
            memo: 'Asignación mensual coworking',
            idempotencyKey: idempKey,
          }),
        })
      );
      expect(tx2.status).toBe(200);
      expect((await tx2.json()).outEntry.balanceAfterPyg).toBe(700_000);

      // --------------------------------------------------------------------
      // 4. Ciclo completo de garantías (HOLD_LOCK -> HOLD_RELEASE -> HOLD_SETTLE) + SHA-256 + Overview
      // --------------------------------------------------------------------
      const wIdMember = memberPersonalWallet.walletId as string;

      // Retener 120.000 Gs. (300.000 -> disp 180.000, ret 120.000)
      const hold1 = await holdWalletFunds({
        walletId: wIdMember,
        amountPyg: 120_000,
        actorAccountId: memberUser.sittoAccountId,
        memo: 'Garantía reserva prueba #1',
        refType: 'RESERVATION',
        refId: 'rsv-1',
      });
      expect(hold1.balanceAfterPyg).toBe(180_000);
      expect(hold1.heldAfterPyg).toBe(120_000);

      // Liberar 40.000 Gs. (disp 220.000, ret 80.000)
      const rel1 = await releaseWalletHold({
        walletId: wIdMember,
        amountPyg: 40_000,
        actorAccountId: memberUser.sittoAccountId,
        memo: 'Liberación parcial reserva #1',
        refType: 'RESERVATION',
        refId: 'rsv-1',
      });
      expect(rel1.balanceAfterPyg).toBe(220_000);
      expect(rel1.heldAfterPyg).toBe(80_000);

      // Liquidar 80.000 Gs. restantes en check-out (disp 220.000, ret 0)
      const set1 = await settleWalletHold({
        walletId: wIdMember,
        amountPyg: 80_000,
        actorAccountId: memberUser.sittoAccountId,
        memo: 'Liquidación check-out reserva #1',
        refType: 'RESERVATION',
        refId: 'rsv-1',
      });
      expect(set1.balanceAfterPyg).toBe(220_000);
      expect(set1.heldAfterPyg).toBe(0);

      // Verificar cadena SHA-256 en ambas wallets + overview
      const [memberLedgerRes, corpLedgerRes, ovRes] = await Promise.all([
        walletLedgerGet(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/wallet/${wIdMember}/ledger`,
            { headers: { authorization: `Bearer ${memberUser.token}` } }
          ),
          { params: { walletId: wIdMember } }
        ),
        walletLedgerGet(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/wallet/${corpWalletId}/ledger`,
            { headers: { authorization: `Bearer ${adminUser.token}` } }
          ),
          { params: { walletId: corpWalletId } }
        ),
        wsOverviewGet(
          new NextRequest('http://localhost:3000/api/v1/workspaces/overview', {
            headers: { authorization: `Bearer ${memberUser.token}` },
          })
        ),
      ]);

      expect(memberLedgerRes.status).toBe(200);
      const memberLedgerJson = (await memberLedgerRes.json()) as {
        entries: unknown[];
        integrity: { valid: boolean; entriesChecked: number };
      };
      expect(memberLedgerJson.integrity.valid).toBe(true);
      expect(memberLedgerJson.integrity.entriesChecked).toBe(4); // TRANSFER_IN + HOLD_LOCK + HOLD_RELEASE + HOLD_SETTLE

      expect(corpLedgerRes.status).toBe(200);
      const corpLedgerJson = (await corpLedgerRes.json()) as {
        integrity: { valid: boolean; entriesChecked: number };
      };
      expect(corpLedgerJson.integrity.valid).toBe(true);
      expect(corpLedgerJson.integrity.entriesChecked).toBe(2); // TOPUP_CREDIT + TRANSFER_OUT

      expect(ovRes.status).toBe(200);
      const ovJson = (await ovRes.json()) as {
        overview: { walletAvailablePyg: number };
      };
      // Personal (220.000) + Corporativa (700.000) = 920.000 Gs.
      expect(ovJson.overview.walletAvailablePyg).toBe(920_000);
    } finally {
      // Orden estricto por ON DELETE RESTRICT en wal_topup_requests y wal_ledger_entries
      const wsPool = getWorkspacesPgPool();
      if (createdWalletIds.length > 0) {
        await wsPool
          .query(`DELETE FROM wal_topup_requests WHERE wallet_id = ANY($1::uuid[])`, [
            createdWalletIds,
          ])
          .catch(() => undefined);
        await wsPool
          .query(`DELETE FROM wal_ledger_entries WHERE wallet_id = ANY($1::uuid[])`, [
            createdWalletIds,
          ])
          .catch(() => undefined);
        await wsPool
          .query(`DELETE FROM wal_accounts WHERE wallet_id = ANY($1::uuid[])`, [
            createdWalletIds,
          ])
          .catch(() => undefined);
      }
      if (createdProjectIds.length > 0) {
        await wsPool
          .query(`DELETE FROM ws_projects WHERE project_id = ANY($1::uuid[])`, [
            createdProjectIds,
          ])
          .catch(() => undefined);
      }
      try {
        if (createdOrgIds.length > 0) {
          await iamPool.query(
            `DELETE FROM iam_organizations WHERE org_id = ANY($1::uuid[])`,
            [createdOrgIds]
          );
        }
        if (createdHandles.length > 0) {
          await iamPool.query(
            `DELETE FROM iam_accounts WHERE handle = ANY($1::text[])`,
            [createdHandles]
          );
        }
      } finally {
        await iamPool.end();
      }
    }
  }, 30_000);
});
