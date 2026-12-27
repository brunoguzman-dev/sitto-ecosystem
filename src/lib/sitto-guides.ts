import fs from 'node:fs';
import path from 'node:path';

export type SittoGuideCategory = 'PUBLIC_DOCS' | 'ROLE_GUIDE';

export interface SittoGuideMeta {
  slug: string;
  category: SittoGuideCategory;
  title: string;
  roleLabel: string;
  summary: string;
  readingMinutes: number;
  relatedHref: string;
  relatedLabel: string;
  filename: string;
}

export interface SittoGuideDocument extends SittoGuideMeta {
  markdown: string;
  blocks: MarkdownBlock[];
  headings: Array<{ id: string; text: string; level: 2 | 3 }>;
}

export type InlineSegment =
  | { type: 'text'; text: string }
  | { type: 'strong'; text: string }
  | { type: 'code'; text: string }
  | { type: 'link'; text: string; href: string };

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; id: string; text: string }
  | { type: 'paragraph'; segments: InlineSegment[] }
  | { type: 'list'; ordered: boolean; items: InlineSegment[][] }
  | { type: 'blockquote'; segments: InlineSegment[] }
  | { type: 'code'; language: string; code: string }
  | { type: 'table'; headers: InlineSegment[][]; rows: InlineSegment[][][] };

const GUIDES_DIR = path.join(process.cwd(), 'docs', 'guides');

export const SITTO_GUIDES_CATALOG: readonly SittoGuideMeta[] = [
  {
    slug: 'acceso-gate-y-privacidad',
    category: 'PUBLIC_DOCS',
    title: 'Arquitectura de Acceso (Gate), Centro ID y Privacidad',
    roleLabel: 'Acceso y Privacidad',
    summary:
      'Cómo Centro ID provee tu @usuario, validación con Código de Empresa + Credencial ERP, regla de sesión 1 a 1 y privacidad por defecto.',
    readingMinutes: 4,
    relatedHref: '/erp/gate',
    relatedLabel: 'Ir al Portal Gate',
    filename: 'acceso-gate-y-privacidad.md',
  },
  {
    slug: 'sitto-erp',
    category: 'PUBLIC_DOCS',
    title: 'Documentación Completa de Sitto ERP',
    roleLabel: 'Sitto ERP (16 módulos)',
    summary:
      'Guía completa de uso de los 16 módulos del ERP (Gestión, Finanzas, Ventas/PDV, Compras, Socios, Bancos, Inventario, Producción, MRP, Servicio, RRHH, Proyectos y BI), límites por plan y Mobile First.',
    readingMinutes: 12,
    relatedHref: '/erp',
    relatedLabel: 'Abrir Sitto ERP',
    filename: 'sitto-erp.md',
  },
  {
    slug: 'inventario-paso-a-paso',
    category: 'PUBLIC_DOCS',
    title: 'Guía de Inventario Paso a Paso para MiPyMEs',
    roleLabel: 'Inventario (Módulo 09)',
    summary:
      'Tutorial práctico sin tecnicismos para cargar productos con fotos y semáforo de stock, entender los movimientos de doble entrada, recibir mercadería, hacer conteos cíclicos y registrar salidas o mermas.',
    readingMinutes: 6,
    relatedHref: '/erp/inventory',
    relatedLabel: 'Abrir Inventario',
    filename: 'inventario-paso-a-paso.md',
  },
  {
    slug: 'sitto-crm',
    category: 'PUBLIC_DOCS',
    title: 'Documentación Completa de Sitto CRM',
    roleLabel: 'Sitto CRM',
    summary:
      'Gestión de Contactos y Cuentas, Embudo de Ventas/Pipeline, Agenda y Seguimiento, segmentación Empresa/Usuario y navegación Mobile First.',
    readingMinutes: 5,
    relatedHref: '/crm',
    relatedLabel: 'Abrir Sitto CRM',
    filename: 'sitto-crm.md',
  },
  {
    slug: 'dueno-mipyme',
    category: 'ROLE_GUIDE',
    title: 'Dueños y Administradores de MiPyME',
    roleLabel: 'Dueño / Admin',
    summary:
      'Selector Core MiPyME vs. Avanzado, configuración fiscal inicial, ciclo comercial completo y control mensual.',
    readingMinutes: 4,
    relatedHref: '/erp',
    relatedLabel: 'Abrir Sitto ERP',
    filename: 'dueno-mipyme.md',
  },
  {
    slug: 'equipo-comercial-crm',
    category: 'ROLE_GUIDE',
    title: 'Vendedores y Jefes Comerciales (CRM)',
    roleLabel: 'Equipo Comercial',
    summary:
      'Registro rápido de prospectos sin RUC, calificación Módulo 11, pipeline Kanban móvil y agenda de seguimiento.',
    readingMinutes: 3,
    relatedHref: '/crm',
    relatedLabel: 'Abrir Sitto CRM',
    filename: 'equipo-comercial-crm.md',
  },
  {
    slug: 'caja-pdv-cajeros',
    category: 'ROLE_GUIDE',
    title: 'Operación de Caja PDV para Cajeros',
    roleLabel: 'Cajero PDV',
    summary:
      'Apertura de turno, atajos F2/F4, cobros mixtos (Efectivo, SIPAP/QR, Tarjeta, Cheque), Corte X/Z y ticket 80mm.',
    readingMinutes: 3,
    relatedHref: '/erp/pos',
    relatedLabel: 'Abrir Caja PDV',
    filename: 'caja-pdv-cajeros.md',
  },
  {
    slug: 'contador-externo-rg90',
    category: 'ROLE_GUIDE',
    title: 'Contadores Externos y Cierre RG 90',
    roleLabel: 'Contador Externo',
    summary:
      'Permisos EXTERNAL_ACCOUNTANT, Checklist Pre-Marangatu, resumen Libro IVA Form. 120, CSV y SIFEN offline.',
    readingMinutes: 4,
    relatedHref: '/erp/accounting/tax-close',
    relatedLabel: 'Abrir Portal Contador',
    filename: 'contador-externo-rg90.md',
  },
] as const;

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

export function isSafeMarkdownHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  if (trimmed.startsWith('#')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function parseInlineMarkdown(text: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  const pattern = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', text: text.slice(lastIndex, match.index) });
    }
    if (match[2] !== undefined) {
      segments.push({ type: 'strong', text: match[2] });
    } else if (match[3] !== undefined) {
      segments.push({ type: 'code', text: match[3] });
    } else if (match[4] !== undefined && match[5] !== undefined) {
      const href = match[5].trim();
      if (isSafeMarkdownHref(href)) {
        segments.push({ type: 'link', text: match[4], href });
      } else {
        segments.push({ type: 'text', text: match[4] });
      }
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', text }];
}

function splitTableRow(line: string): string[] {
  const cleaned = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return cleaned.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line.trim());
}

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Code fence
    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // Heading h1..h3
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3;
      const text = headingMatch[2].trim();
      blocks.push({ type: 'heading', level, id: slugifyHeading(text), text });
      i += 1;
      continue;
    }

    // GFM table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(line).map((cell) => parseInlineMarkdown(cell));
      i += 2;
      const rows: InlineSegment[][][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(splitTableRow(lines[i]).map((cell) => parseInlineMarkdown(cell)));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({
        type: 'blockquote',
        segments: parseInlineMarkdown(quoteLines.join(' ')),
      });
      continue;
    }

    // Unordered or ordered list
    const isUl = /^[-*]\s+/.test(trimmed);
    const isOl = /^\d+\.\s+/.test(trimmed);
    if (isUl || isOl) {
      const items: InlineSegment[][] = [];
      const itemRegex = isUl ? /^[-*]\s+(.+)$/ : /^\d+\.\s+(.+)$/;
      while (i < lines.length) {
        const curTrim = lines[i].trim();
        const m = itemRegex.exec(curTrim);
        if (!m) break;
        items.push(parseInlineMarkdown(m[1]));
        i += 1;
      }
      blocks.push({ type: 'list', ordered: isOl, items });
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur.startsWith('#') ||
        cur.startsWith('```') ||
        cur.startsWith('>') ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        (cur.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    blocks.push({
      type: 'paragraph',
      segments: parseInlineMarkdown(paraLines.join(' ')),
    });
  }

  return blocks;
}

export function listSittoGuides(): readonly SittoGuideMeta[] {
  return SITTO_GUIDES_CATALOG;
}

export function getSittoGuideBySlug(slug: string): SittoGuideDocument | null {
  const safeSlug = slug.trim();
  const meta = SITTO_GUIDES_CATALOG.find((g) => g.slug === safeSlug);
  if (!meta) return null;

  const fullPath = path.join(GUIDES_DIR, meta.filename);
  const resolvedBase = path.resolve(GUIDES_DIR);
  const resolvedTarget = path.resolve(fullPath);
  if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
    return null;
  }

  if (!fs.existsSync(resolvedTarget)) {
    return null;
  }

  const markdown = fs.readFileSync(resolvedTarget, 'utf8');
  const blocks = parseMarkdownBlocks(markdown);
  const headings = blocks
    .filter(
      (b): b is Extract<MarkdownBlock, { type: 'heading' }> =>
        b.type === 'heading' && (b.level === 2 || b.level === 3)
    )
    .map((h) => ({ id: h.id, text: h.text, level: h.level as 2 | 3 }));

  return {
    ...meta,
    markdown,
    blocks,
    headings,
  };
}
