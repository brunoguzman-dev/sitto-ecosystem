export interface SittoRoleMeta {
  label: string;
  shortDesc: string;
}

export const WORKSPACE_ROLE_META: Record<string, SittoRoleMeta> = {
  ADMIN_CORP: {
    label: 'Administrador',
    shortDesc: 'Control total del workspace, miembros, roles, proyectos y configuración.',
  },
  LIDER_EQUIPO: {
    label: 'Líder de Equipo',
    shortDesc: 'Gestiona proyectos, equipos e invitaciones sin modificar administradores.',
  },
  COLABORADOR: {
    label: 'Miembro',
    shortDesc: 'Participa en proyectos, crea y edita tareas, tableros y comentarios.',
  },
  GUEST: {
    label: 'Invitado (Guest)',
    shortDesc: 'Acceso limitado de consulta y colaboración acotada en espacios asignados.',
  },
};

export const PROJECT_ROLE_META: Record<string, SittoRoleMeta> = {
  ADMIN: {
    label: 'Admin',
    shortDesc: 'Control total del proyecto, miembros, roles, flujos e invitaciones.',
  },
  LEAD: {
    label: 'Líder',
    shortDesc: 'Configura el proyecto, tablero, tipos, flujos y equipo asignado.',
  },
  EDITOR: {
    label: 'Editor',
    shortDesc: 'Edita columnas Kanban, etiquetas, tareas y vistas del proyecto.',
  },
  MEMBER: {
    label: 'Miembro',
    shortDesc: 'Crea, mueve y comenta tareas asignadas dentro del proyecto.',
  },
  COLLABORATOR: {
    label: 'Colaborador',
    shortDesc: 'Crea y actualiza tareas y participa en el foro del proyecto.',
  },
  VIEWER: {
    label: 'Lector',
    shortDesc: 'Solo lectura: consulta tableros, tareas y avance sin realizar cambios.',
  },
};

export function getWorkspaceRoleMeta(role: string | undefined | null): SittoRoleMeta {
  const key = String(role ?? '').toUpperCase();
  return (
    WORKSPACE_ROLE_META[key] ?? {
      label: role || 'Miembro',
      shortDesc: 'Acceso operativo dentro del workspace.',
    }
  );
}

export function getProjectRoleMeta(role: string | undefined | null): SittoRoleMeta {
  const key = String(role ?? '').toUpperCase();
  return (
    PROJECT_ROLE_META[key] ?? {
      label: role || 'Miembro',
      shortDesc: 'Acceso operativo dentro del proyecto.',
    }
  );
}
