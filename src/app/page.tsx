import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getSittoServerSession } from '@/iam/server-session';
import { resolveHomeMetadata } from '@/lib/sitto-metadata';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return resolveHomeMetadata();
}

export default async function SittoRootRedirectPage({
  searchParams,
}: {
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  const session = await getSittoServerSession();
  if (!session) {
    redirect('/home');
  }

  const rawVista = Array.isArray(searchParams?.vista)
    ? searchParams.vista[0]
    : searchParams?.vista;
  const vistaParam = (rawVista ?? '').toUpperCase();
  const rawTarea = Array.isArray(searchParams?.tareaId)
    ? searchParams.tareaId[0]
    : searchParams?.tareaId;
  const tareaSuffix = rawTarea ? `&tareaId=${encodeURIComponent(rawTarea)}` : '';

  if (
    vistaParam === 'TORRE' ||
    vistaParam === 'PISO' ||
    vistaParam === 'MI_SESION' ||
    vistaParam === 'MODALIDAD' ||
    vistaParam === 'EQUIPO' ||
    vistaParam === 'CHATS'
  ) {
    const seccionDestino =
      vistaParam === 'MODALIDAD'
        ? 'CALENDARIO'
        : vistaParam === 'EQUIPO'
          ? 'EQUIPO'
          : vistaParam === 'CHATS'
            ? 'CHATS'
            : vistaParam === 'MI_SESION'
              ? 'MI_ESPACIO'
              : 'TAREAS';
    redirect(`/workspaces?seccion=${seccionDestino}${tareaSuffix}`);
  }

  redirect('/overview');
}
