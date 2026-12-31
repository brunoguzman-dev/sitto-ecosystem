import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { WorkspacesTaskForumDrawer } from '@/components/workspaces/WorkspacesTaskForumDrawer';

const DRAWER_FILES = [
  'src/components/workspaces/WorkspacesTaskForumDrawer.tsx',
  'src/components/workspaces/task-drawer/TaskPropertiesInspector.tsx',
  'src/components/workspaces/task-drawer/TaskForumSection.tsx',
];

describe('WorkspacesTaskForumDrawer — Mobile First & Precision Studio v4.0', () => {
  it('renderiza vacío cuando taskId es null', () => {
    const html = renderToString(
      React.createElement(WorkspacesTaskForumDrawer, {
        taskId: null,
        projectMembers: [],
        myRole: 'MEMBER',
        currentAccountId: null,
        onClose: vi.fn(),
        onTaskChanged: vi.fn(),
      })
    );
    expect(html).toBe('');
  });

  it('cumple invariantes Mobile First, divulgación progresiva, anchos desktop e higiene Precision Studio', () => {
    const root = process.cwd();
    const sources = DRAWER_FILES.map((rel) =>
      fs.readFileSync(path.join(root, rel), 'utf8')
    );
    const [drawerSrc, inspectorSrc, forumSrc] = sources;

    // 1. Título multilínea auto-ajustable con textarea
    expect(drawerSrc).toContain('<textarea');
    expect(drawerSrc).toContain('aria-label="Título de la tarea"');
    expect(drawerSrc).not.toMatch(/<input[^>]*aria-label="Título de la tarea"/);

    // 2. Arquitectura móvil por pestañas y altura dvh sin duplicación de estado/prioridad
    expect(drawerSrc).toContain('h-[100dvh]');
    expect(drawerSrc).toContain('Resumen');
    expect(drawerSrc).toContain('Propiedades');
    expect(drawerSrc).toContain('Foro');
    expect(drawerSrc).toContain('hideQuickFieldsOnMobile');
    expect(inspectorSrc).toContain('hideQuickFieldsOnMobile');

    // 3. Divulgación progresiva
    expect(drawerSrc).toContain('+ Subtarea');
    expect(drawerSrc).toContain('+ Checklist');
    expect(drawerSrc).toContain('+ Adjunto');
    expect(drawerSrc).toContain('+ Relación');

    // 4. Anchos ampliados en desktop y menú overflow
    expect(drawerSrc).toContain('sm:max-w-[940px]');
    expect(drawerSrc).toContain('sm:max-w-[1080px]');
    expect(drawerSrc).toContain('aria-label="Más acciones"');

    // 5. Popover buscable de responsables y dropzone de archivos sin input nativo visible
    expect(inspectorSrc).toContain('Asignar');
    expect(inspectorSrc).toContain('Buscar miembro...');
    expect(drawerSrc).toContain('className="sr-only"');

    // 6. Compositor sticky en móvil
    expect(forumSrc).toContain('sticky bottom-0');

    // 7. Reglas Precision Studio v4.0 (sin fetch crudo ni border-l-4)
    for (let i = 0; i < sources.length; i++) {
      expect(sources[i], `${DRAWER_FILES[i]} no usa fetch() crudo`).not.toMatch(
        /\bfetch\s*\(/
      );
      expect(
        sources[i],
        `${DRAWER_FILES[i]} no usa border-l-4`
      ).not.toContain('border-l-4');
    }
  });

  it('estandariza <select> en CSS global, usa MobileBottomSheetSelect y limpia escala/etiquetas en móvil', () => {
    const root = process.cwd();
    const globalsCss = fs.readFileSync(
      path.join(root, 'src/app/globals.css'),
      'utf8'
    );
    expect(globalsCss).toContain('--studio-select-chevron');
    expect(globalsCss).toContain('appearance: none');

    const sheetSrc = fs.readFileSync(
      path.join(
        root,
        'src/components/workspaces/views/MobileBottomSheetSelect.tsx'
      ),
      'utf8'
    );
    expect(sheetSrc).not.toMatch(/\bfetch\s*\(/);
    expect(sheetSrc).not.toContain('border-l-4');

    const projectsBoardSrc = fs.readFileSync(
      path.join(root, 'src/components/workspaces/WorkspacesProjectsBoard.tsx'),
      'utf8'
    );
    expect(projectsBoardSrc).toContain('MobileBottomSheetSelect');
    expect(projectsBoardSrc).toContain('Opciones del proyecto');

    const boardViewSrc = fs.readFileSync(
      path.join(root, 'src/components/workspaces/views/WorkspacesBoardView.tsx'),
      'utf8'
    );
    expect(boardViewSrc).toContain('MobileBottomSheetSelect');
    expect(boardViewSrc).toContain('text-[14px] font-semibold');

    const toolbarSrc = fs.readFileSync(
      path.join(
        root,
        'src/components/workspaces/views/WorkspacesDisplayToolbar.tsx'
      ),
      'utf8'
    );
    expect(toolbarSrc).toContain("label: 'Tablero'");
    expect(toolbarSrc).toContain('Vista');
    expect(toolbarSrc).not.toContain("label: 'Board'");
    expect(toolbarSrc).toContain('hidden sm:inline-flex');
  });
});
