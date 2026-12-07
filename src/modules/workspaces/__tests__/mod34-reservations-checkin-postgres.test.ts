import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { generateUuidV7 } from '@/iam/crypto';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import { GET as wsCatalogGet } from '@/app/api/v1/workspaces/catalog/route';
import { POST as checkinPost } from '@/app/api/v1/workspaces/checkin/route';
import {
  GET as reservationsGet,
  POST as reservationsPost,
} from '@/app/api/v1/workspaces/reservations/route';
import { PATCH as reservationPatch } from '@/app/api/v1/workspaces/reservations/[reservationId]/route';
import {
  GET as walkinGet,
  POST as walkinPost,
} from '@/app/api/v1/workspaces/walkin/route';
import { GET as walletGet } from '@/app/api/v1/workspaces/wallet/route';
import { GET as walletLedgerGet } from '@/app/api/v1/workspaces/wallet/[walletId]/ledger/route';
import { POST as walletTopupsPost } from '@/app/api/v1/workspaces/wallet/topups/route';
import { PATCH as walletTopupPatch } from '@/app/api/v1/workspaces/wallet/topups/[topupId]/route';
import { resetIamPgRateLimiterForTest } from '@/iam/iam-postgres.service';
import { getWorkspacesPgPool } from '@/modules/workspaces/workspaces-pg';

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
        password: 'M34RsvSecure#2026PY!',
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

describe('Módulo 3.4 — Catálogo GPS/Fotos, Walk-In Cafeterías, Reservas Nominales con Wallet y Check-in/Check-out QR/PIN', () => {
  it('verifica catálogo enriquecido, walk-in sin wallet, retención/liquidación/liberación de garantía en Wallet y hashing seguro de PINs QR', async () => {
    resetIamPgRateLimiterForTest();
    const suffix = Date.now().toString(36).slice(-5);
    const createdHandles: string[] = [];
    const createdOrgIds: string[] = [];
    const createdWalletIds: string[] = [];
    const createdReservationIds: string[] = [];
    const createdWalkinIds: string[] = [];

    const iamPool = new Pool({ connectionString: IAM_URL, max: 3 });

    try {
      const userA = await registerUser({
        fullName: 'Lucía Reservante',
        handle: `m34.user.${suffix}`,
      });
      createdHandles.push(userA.handle);

      const userB = await registerUser({
        fullName: 'Tomás WalkIn',
        handle: `m34.walk.${suffix}`,
      });
      createdHandles.push(userB.handle);

      const treasuryAdmin = await registerUser({
        fullName: 'Inés Tesorera',
        handle: `m34.adm.${suffix}`,
      });
      createdHandles.push(treasuryAdmin.handle);

      const orgId = generateUuidV7();
      createdOrgIds.push(orgId);
      await iamPool.query(
        `INSERT INTO iam_organizations (org_id, org_slug, legal_name, tax_id, sector_py, status, created_by)
         VALUES ($1, $2, $3, '80055443-2', 'SERVICIOS', 'ACTIVE', $4)`,
        [orgId, `org-m34-${suffix}`, `Sitto Test Corp ${suffix}`, treasuryAdmin.sittoAccountId]
      );
      await iamPool.query(
        `INSERT INTO iam_organization_members (org_id, sitto_account_id, company_role, status)
         VALUES ($1, $2, 'ADMIN_CORP', 'ACTIVE')`,
        [orgId, treasuryAdmin.sittoAccountId]
      );

      // --------------------------------------------------------------------
      // 1. Catálogo con spaceId UUID, rateId UUID, GPS y fotos
      // --------------------------------------------------------------------
      const catRes = await wsCatalogGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/catalog')
      );
      expect(catRes.status).toBe(200);
      const catJson = (await catRes.json()) as {
        spaces: Array<{
          spaceId?: string;
          code: string;
          walkInWithoutWallet: boolean;
          geoCoords: { lat: number; lng: number };
          photos: Array<{ url: string }>;
          rates: Array<{
            rateId?: string;
            rateType: string;
            pricePyg: number;
            requiresWallet: boolean;
            minSeats: number;
            maxSeats: number;
          }>;
        }>;
      };
      const cafeSpace = catJson.spaces.find((s) => s.walkInWithoutWallet);
      const paidSpace = catJson.spaces.find(
        (s) =>
          !s.walkInWithoutWallet &&
          s.rates.some(
            (r) =>
              r.requiresWallet &&
              r.rateType === 'DAY_PASS' &&
              r.minSeats <= 1 &&
              r.maxSeats >= 2
          )
      );
      expect(cafeSpace?.spaceId).toBeTruthy();
      expect(paidSpace?.spaceId).toBeTruthy();
      const paidRate = paidSpace!.rates.find(
        (r) =>
          r.requiresWallet &&
          r.rateType === 'DAY_PASS' &&
          r.minSeats <= 1 &&
          r.maxSeats >= 2
      )!;
      expect(paidRate.rateId).toBeTruthy();

      // --------------------------------------------------------------------
      // 2. Walk-In en Cafetería sin Wallet (saldo 0 Gs.) + duplicado 409 + check-out
      // --------------------------------------------------------------------
      const wkFailNonCafe = await walkinPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/walkin', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userB.token}`,
          },
          body: JSON.stringify({
            action: 'CHECK_IN',
            spaceIdOrCode: paidSpace!.spaceId,
          }),
        })
      );
      expect(wkFailNonCafe.status).toBe(422);

      const wkStart = await walkinPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/walkin', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userB.token}`,
          },
          body: JSON.stringify({
            action: 'CHECK_IN',
            spaceIdOrCode: cafeSpace!.spaceId,
          }),
        })
      );
      expect(wkStart.status).toBe(201);
      const wkVisit = (await wkStart.json()).visit as {
        visitId: string;
        passCode: string;
        status: string;
      };
      createdWalkinIds.push(wkVisit.visitId);
      expect(wkVisit.passCode.startsWith('WALK-')).toBe(true);
      expect(wkVisit.status).toBe('CHECKED_IN');

      // Doble walk-in en misma sede -> 409
      const wkDup = await walkinPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/walkin', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userB.token}`,
          },
          body: JSON.stringify({
            action: 'CHECK_IN',
            spaceIdOrCode: cafeSpace!.code,
          }),
        })
      );
      expect(wkDup.status).toBe(409);

      const wkList = await walkinGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/walkin', {
          headers: { authorization: `Bearer ${userB.token}` },
        })
      );
      expect(wkList.status).toBe(200);
      expect(
        ((await wkList.json()).visits as Array<{ visitId: string }>).some(
          (v) => v.visitId === wkVisit.visitId
        )
      ).toBe(true);

      const wkOut = await walkinPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/walkin', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userB.token}`,
          },
          body: JSON.stringify({
            action: 'CHECK_OUT',
            visitId: wkVisit.visitId,
            consumedRefPyg: 45_000,
          }),
        })
      );
      expect(wkOut.status).toBe(200);
      expect((await wkOut.json()).visit.status).toBe('CHECKED_OUT');

      // --------------------------------------------------------------------
      // 3. Fondear Wallet Personal de User A (500.000 Gs.)
      // --------------------------------------------------------------------
      const dashARes = await walletGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet', {
          headers: { authorization: `Bearer ${userA.token}` },
        })
      );
      const personalWalletA = (await dashARes.json()).dashboard.wallets.find(
        (w: { ownerType: string }) => w.ownerType === 'USER'
      );
      const walletAId = personalWalletA.walletId as string;
      createdWalletIds.push(walletAId);

      // Register admin wallets too for clean teardown
      const dashAdmRes = await walletGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet', {
          headers: { authorization: `Bearer ${treasuryAdmin.token}` },
        })
      );
      for (const w of (await dashAdmRes.json()).dashboard.wallets) {
        createdWalletIds.push(w.walletId);
      }

      const topupRes = await walletTopupsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/wallet/topups', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            walletId: walletAId,
            amountPyg: 500_000,
            bankReference: `SIPAP-M34-${suffix}`,
          }),
        })
      );
      expect(topupRes.status).toBe(201);
      const topupId = (await topupRes.json()).topup.topupId as string;

      const appRes = await walletTopupPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/wallet/topups/${topupId}`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${treasuryAdmin.token}`,
            },
            body: JSON.stringify({ action: 'APPROVE', reviewNote: 'OK' }),
          }
        ),
        { params: { topupId } }
      );
      expect(appRes.status).toBe(200);

      // --------------------------------------------------------------------
      // 4. Reserva nominal 2 puestos + validaciones 422 / 409 + QR/PIN Check-in/out
      // --------------------------------------------------------------------
      const rsvDate = '2026-12-10';

      // Desajuste asistentes vs seatsCount -> 422
      const mismatchRes = await reservationsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/reservations', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            spaceIdOrCode: paidSpace!.spaceId,
            rateId: paidRate.rateId,
            walletId: walletAId,
            scheduledDate: rsvDate,
            startTime: '09:00',
            endTime: '17:00',
            seatsCount: 2,
            attendees: [{ handle: userA.handle }],
          }),
        })
      );
      expect(mismatchRes.status).toBe(422);

      // Exceso de saldo -> 409 INSUFFICIENT_FUNDS (pedimos 15 puestos > 500.000 Gs.)
      const bigCount = Math.max(2, Math.ceil(600_000 / paidRate.pricePyg));
      const overRes = await reservationsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/reservations', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            spaceIdOrCode: paidSpace!.spaceId,
            rateId: paidRate.rateId,
            walletId: walletAId,
            scheduledDate: rsvDate,
            startTime: '09:00',
            endTime: '17:00',
            seatsCount: bigCount,
            attendees: Array.from({ length: bigCount }, (_, i) => ({
              guestName: `Invitado ${i + 1}`,
            })),
          }),
        })
      );
      expect([409, 422]).toContain(overRes.status);

      // Reserva válida para 2 asistentes nominales
      const createRsvRes = await reservationsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/reservations', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            spaceIdOrCode: paidSpace!.spaceId,
            rateId: paidRate.rateId,
            walletId: walletAId,
            scheduledDate: rsvDate,
            startTime: '09:00',
            endTime: '17:00',
            seatsCount: 2,
            attendees: [
              { handle: userA.handle },
              { guestName: 'María Invitada', guestEmail: 'maria@cliente.py' },
            ],
          }),
        })
      );
      expect(createRsvRes.status).toBe(201);
      const rsvPayload = (await createRsvRes.json()) as {
        reservation: {
          reservationId: string;
          totalPyg: number;
          status: string;
        };
        issuedPasses: Array<{
          attendeeId: string;
          passCode: string;
          pin: string;
          qrPayload: string;
        }>;
      };
      const rsv1Id = rsvPayload.reservation.reservationId;
      createdReservationIds.push(rsv1Id);
      const expectedCost = paidRate.pricePyg * 2;
      expect(rsvPayload.reservation.totalPyg).toBe(expectedCost);
      expect(rsvPayload.issuedPasses).toHaveLength(2);

      // Verificar PIN hasheado en BD (nunca texto plano)
      const wsPool = getWorkspacesPgPool();
      const dbAttRes = await wsPool.query<{ pin_hash_sha256: string }>(
        `SELECT pin_hash_sha256 FROM ws_reservation_attendees WHERE attendee_id = $1`,
        [rsvPayload.issuedPasses[0].attendeeId]
      );
      expect(dbAttRes.rows[0].pin_hash_sha256).toHaveLength(64);
      expect(dbAttRes.rows[0].pin_hash_sha256).not.toBe(
        rsvPayload.issuedPasses[0].pin
      );

      // Verificar garantía retenida en Wallet
      const ledgerAfterHold = await walletLedgerGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/wallet/${walletAId}/ledger`,
          { headers: { authorization: `Bearer ${userA.token}` } }
        ),
        { params: { walletId: walletAId } }
      );
      const wAfterHold = (await ledgerAfterHold.json()).wallet;
      expect(wAfterHold.balanceAvailablePyg).toBe(500_000 - expectedCost);
      expect(wAfterHold.balanceHeldPyg).toBe(expectedCost);

      // PIN incorrecto -> 401
      const wrongPin =
        rsvPayload.issuedPasses[0].pin === '111111' ? '222222' : '111111';
      const badCheckinRes = await checkinPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/checkin', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            action: 'CHECK_IN',
            passCode: rsvPayload.issuedPasses[0].qrPayload,
            pin: wrongPin,
          }),
        })
      );
      expect(badCheckinRes.status).toBe(401);

      // Check-in válido vía qrPayload para asistente 1 -> 200
      const okCheckin1 = await checkinPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/checkin', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            action: 'CHECK_IN',
            passCode: rsvPayload.issuedPasses[0].qrPayload,
            pin: rsvPayload.issuedPasses[0].pin,
          }),
        })
      );
      expect(okCheckin1.status).toBe(200);

      // Intentar cancelar tras check-in -> 409 CANNOT_CANCEL_AFTER_CHECKIN
      const cancelBlocked = await reservationPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/reservations/${rsv1Id}`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userA.token}`,
            },
            body: JSON.stringify({ action: 'CANCEL' }),
          }
        ),
        { params: { reservationId: rsv1Id } }
      );
      expect(cancelBlocked.status).toBe(409);

      // Check-in asistente 2 -> Check-out 1 -> Check-out 2 (liquidación automática HOLD_SETTLE)
      const okCheckin2 = await checkinPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/checkin', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            action: 'CHECK_IN',
            passCode: rsvPayload.issuedPasses[1].passCode,
            pin: rsvPayload.issuedPasses[1].pin,
          }),
        })
      );
      expect(okCheckin2.status).toBe(200);

      const out1 = await checkinPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/checkin', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            action: 'CHECK_OUT',
            attendeeId: rsvPayload.issuedPasses[0].attendeeId,
          }),
        })
      );
      expect(out1.status).toBe(200);
      expect((await out1.json()).reservation.status).toBe('CHECKED_IN');

      const out2 = await checkinPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/checkin', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            action: 'CHECK_OUT',
            passCode: rsvPayload.issuedPasses[1].passCode,
          }),
        })
      );
      expect(out2.status).toBe(200);
      expect((await out2.json()).reservation.status).toBe('COMPLETED');

      // --------------------------------------------------------------------
      // 5. Segunda reserva (1 puesto auto-nominado) y cancelación con HOLD_RELEASE
      // --------------------------------------------------------------------
      const rsv2Res = await reservationsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/reservations', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userA.token}`,
          },
          body: JSON.stringify({
            spaceIdOrCode: paidSpace!.spaceId,
            rateId: paidRate.rateId,
            walletId: walletAId,
            scheduledDate: '2026-12-11',
            startTime: '09:00',
            endTime: '17:00',
            seatsCount: 1,
          }),
        })
      );
      expect(rsv2Res.status).toBe(201);
      const rsv2Id = (await rsv2Res.json()).reservation.reservationId as string;
      createdReservationIds.push(rsv2Id);

      const cancelOk = await reservationPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/reservations/${rsv2Id}`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${userA.token}`,
            },
            body: JSON.stringify({
              action: 'CANCEL',
              reason: 'Reprogramación',
            }),
          }
        ),
        { params: { reservationId: rsv2Id } }
      );
      expect(cancelOk.status).toBe(200);
      expect((await cancelOk.json()).reservation.status).toBe('CANCELLED');

      // Verificar cadena SHA-256 final y saldo restaurado
      const finalLedgerRes = await walletLedgerGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/wallet/${walletAId}/ledger`,
          { headers: { authorization: `Bearer ${userA.token}` } }
        ),
        { params: { walletId: walletAId } }
      );
      const finalLedgerJson = (await finalLedgerRes.json()) as {
        wallet: { balanceAvailablePyg: number; balanceHeldPyg: number };
        integrity: { valid: boolean; entriesChecked: number };
      };
      expect(finalLedgerJson.integrity.valid).toBe(true);
      expect(finalLedgerJson.wallet.balanceAvailablePyg).toBe(
        500_000 - expectedCost
      );
      expect(finalLedgerJson.wallet.balanceHeldPyg).toBe(0);

      // Listar reservas del usuario
      const myRsvsRes = await reservationsGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/reservations', {
          headers: { authorization: `Bearer ${userA.token}` },
        })
      );
      expect(myRsvsRes.status).toBe(200);
      expect(
        ((await myRsvsRes.json()).reservations as Array<{ reservationId: string }>)
          .length
      ).toBeGreaterThanOrEqual(2);
    } finally {
      const wsPool = getWorkspacesPgPool();
      if (createdWalkinIds.length > 0) {
        await wsPool
          .query(`DELETE FROM ws_walkin_visits WHERE visit_id = ANY($1::uuid[])`, [
            createdWalkinIds,
          ])
          .catch(() => undefined);
      }
      if (createdReservationIds.length > 0) {
        await wsPool
          .query(
            `DELETE FROM ws_reservation_attendees WHERE reservation_id = ANY($1::uuid[])`,
            [createdReservationIds]
          )
          .catch(() => undefined);
        await wsPool
          .query(
            `DELETE FROM ws_reservations WHERE reservation_id = ANY($1::uuid[])`,
            [createdReservationIds]
          )
          .catch(() => undefined);
      }
      if (createdWalletIds.length > 0) {
        await wsPool
          .query(
            `DELETE FROM wal_topup_requests WHERE wallet_id = ANY($1::uuid[])`,
            [createdWalletIds]
          )
          .catch(() => undefined);
        await wsPool
          .query(
            `DELETE FROM wal_ledger_entries WHERE wallet_id = ANY($1::uuid[])`,
            [createdWalletIds]
          )
          .catch(() => undefined);
        await wsPool
          .query(`DELETE FROM wal_accounts WHERE wallet_id = ANY($1::uuid[])`, [
            createdWalletIds,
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
