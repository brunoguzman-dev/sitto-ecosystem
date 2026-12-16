import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { POST as iamLogoutPost } from '@/app/api/v1/iam/logout/route';

describe('POST /api/v1/iam/logout (cierre de sesión idempotente)', () => {
  it('retorna 200 OK y limpia cookies incluso sin body ni sesión activa (sin 400)', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/iam/logout', {
      method: 'POST',
    });

    const res = await iamLogoutPost(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok?: boolean; revoked?: boolean };
    expect(json.ok).toBe(true);
    expect(json.revoked).toBe(true);
    expect(res.headers.get('clear-site-data')).toContain('"storage"');
    expect(res.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('retorna 200 OK si recibe un token expirado o malformado en Authorization/cookie', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/iam/logout', {
      method: 'POST',
      headers: {
        authorization: 'Bearer token_expirado_o_invalido',
        cookie: 'sitto_iam_session=sesion_inexistente',
      },
    });

    const res = await iamLogoutPost(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok?: boolean; revoked?: boolean };
    expect(json.ok).toBe(true);
    expect(json.revoked).toBe(true);
  });
});
