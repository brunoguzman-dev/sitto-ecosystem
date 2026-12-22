import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getSittoGuideBySlug,
  isSafeMarkdownHref,
  listSittoGuides,
  parseInlineMarkdown,
  parseMarkdownBlocks,
} from '@/lib/sitto-guides';
import { ERP_16_MODULES_TREE } from '@/erp/navigation/erp-sidebar-tree';
import {
  CORE_MIPYME_MODULE_CODES,
  CRM_ONBOARDING_STEPS,
  ERP_ONBOARDING_STEPS,
  filterErpModulesByMode,
} from '@/erp/navigation/erp-experience-mode';

describe('Sprint E6 — Guías Markdown y Selector Core MiPyME vs Avanzado', () => {
  it('lista y lee correctamente las 4 guías operativas .md por rol', () => {
    const guides = listSittoGuides();
    expect(guides.length).toBe(4);

    for (const meta of guides) {
      const doc = getSittoGuideBySlug(meta.slug);
      expect(doc).not.toBeNull();
      expect(doc!.markdown.trim().length).toBeGreaterThan(200);
      expect(doc!.blocks.length).toBeGreaterThan(3);
      expect(doc!.headings.length).toBeGreaterThan(0);
    }
  });

  it('bloquea path traversal y slugs desconocidos en getSittoGuideBySlug', () => {
    expect(getSittoGuideBySlug('../package.json')).toBeNull();
    expect(getSittoGuideBySlug('../../etc/passwd')).toBeNull();
    expect(getSittoGuideBySlug('no-existe')).toBeNull();
  });

  it('parsea encabezados, tablas GFM, listas, citas, código y sanitiza links', () => {
    const sample = [
      '# Título principal',
      '',
      'Texto con **negrita**, `codigo` y [PDV](/erp/pos) y [Malo](javascript:alert(1)).',
      '',
      '| Col A | Col B |',
      '| :--- | :--- |',
      '| 10% | Gs. 100.000 |',
      '',
      '> Nota de seguridad',
      '',
      '```text',
      'linea 1',
      '```',
      '',
      '- Uno',
      '- Dos',
    ].join('\n');

    const blocks = parseMarkdownBlocks(sample);
    expect(blocks.some((b) => b.type === 'heading' && b.level === 1)).toBe(true);
    expect(blocks.some((b) => b.type === 'table')).toBe(true);
    expect(blocks.some((b) => b.type === 'blockquote')).toBe(true);
    expect(blocks.some((b) => b.type === 'code')).toBe(true);
    expect(blocks.some((b) => b.type === 'list' && !b.ordered && b.items.length === 2)).toBe(true);

    expect(isSafeMarkdownHref('/erp/pos')).toBe(true);
    expect(isSafeMarkdownHref('https://ekuatia.set.gov.py/consultas')).toBe(true);
    expect(isSafeMarkdownHref('javascript:alert(1)')).toBe(false);
    expect(isSafeMarkdownHref('//evil.example')).toBe(false);

    const inline = parseInlineMarkdown('[Seguro](/crm) [Bloqueado](javascript:alert(1))');
    expect(inline.some((s) => s.type === 'link' && s.href === '/crm')).toBe(true);
    expect(inline.some((s) => s.type === 'link' && s.href.includes('javascript:'))).toBe(false);
  });

  it('filtra módulos ERP entre Core MiPyME (7) y Avanzado (16)', () => {
    const core = filterErpModulesByMode(ERP_16_MODULES_TREE, 'CORE_MIPYME');
    const adv = filterErpModulesByMode(ERP_16_MODULES_TREE, 'AVANZADO');

    expect(core.length).toBe(CORE_MIPYME_MODULE_CODES.length);
    expect(core.map((m) => m.moduleCode)).toEqual([...CORE_MIPYME_MODULE_CODES]);
    expect(adv.length).toBe(16);

    expect(ERP_ONBOARDING_STEPS.length).toBe(4);
    expect(CRM_ONBOARDING_STEPS.length).toBe(4);
  });

  it('cumple INV-01: sin imports cruzados hacia workspaces ni connect', () => {
    const files = [
      'src/lib/sitto-guides.ts',
      'src/erp/navigation/erp-experience-mode.ts',
      'src/components/docs/SittoMarkdownRenderer.tsx',
      'src/components/common/InAppOnboardingCard.tsx',
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      expect(content).not.toMatch(/from\s+['"]@\/(?:modules\/)?(?:workspaces|connect)/);
    }
  });
});
