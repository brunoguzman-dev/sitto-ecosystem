/**
 * Límites de caracteres compartidos entre UI (maxLength + contadores) y validación Backend/PostgreSQL.
 */
export const TEXT_LIMITS = {
  TASK_TITLE_MAX: 160,
  TASK_DESC_MAX: 2000,
  COMMENT_BODY_MAX: 1200,
  PROJECT_NAME_MAX: 120,
  PROJECT_CODE_MAX: 16,
  PROJECT_DESC_MAX: 1000,
  LABEL_NAME_MAX: 40,
  FULL_NAME_MAX: 100,
  DISPLAY_TITLE_MAX: 80,
  BIO_MAX: 400,
  SPECIALTY_MAX: 80,
  AREA_MAX: 80,
  PHONE_MAX: 32,
  HANDLE_MIN: 3,
  HANDLE_MAX: 24,
} as const;
