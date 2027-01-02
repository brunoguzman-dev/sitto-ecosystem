import { NextRequest, NextResponse } from 'next/server';
import { computeParaguayRucDv, validateParaguayRuc } from '@/modules/localization';

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const rucParam = req.nextUrl.searchParams.get('ruc');
  if (rucParam) {
    const validation = validateParaguayRuc(rucParam);
    return NextResponse.json(validation, {
      status: validation.valid ? 200 : 422,
      headers: SECURITY_HEADERS,
    });
  }

  return NextResponse.json(
    {
      localizationPack: 'PY_SIFEN',
      authority: 'DNIT / SET Paraguay',
      xmlSchemaVersion: '150',
      supportedEdocTypes: ['01_FE', '04_AFE', '05_NCE', '07_NRE'],
      taxBooks: ['RG90_VENTAS', 'RG90_COMPRAS', 'TESAKA_RETENCIONES'],
      cancellationWindowHoursFe: 48,
    },
    { status: 200, headers: SECURITY_HEADERS }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { rucBase?: string; ruc?: string };
    if (body.ruc) {
      const validation = validateParaguayRuc(body.ruc);
      return NextResponse.json(validation, {
        status: validation.valid ? 200 : 422,
        headers: SECURITY_HEADERS,
      });
    }
    if (body.rucBase) {
      const dv = computeParaguayRucDv(body.rucBase);
      return NextResponse.json(
        { rucBase: body.rucBase.trim(), dvComputed: dv, formatted: `${body.rucBase.trim()}-${dv}` },
        { status: 200, headers: SECURITY_HEADERS }
      );
    }
    return NextResponse.json(
      { error: 'Envíe ruc o rucBase para validación Módulo 11 Paraguay.' },
      { status: 400, headers: SECURITY_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: 'Payload inválido en endpoint de localización PY_SIFEN.' },
      { status: 400, headers: SECURITY_HEADERS }
    );
  }
}
