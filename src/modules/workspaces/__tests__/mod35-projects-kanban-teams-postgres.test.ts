import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { POST as dbRegisterPost } from '@/app/api/v1/iam/db-register/route';
import {
  GET as projectsGet,
  POST as projectsPost,
} from '@/app/api/v1/workspaces/projects/route';
import {
  GET as projectDetailGet,
  PATCH as projectDetailPatch,
} from '@/app/api/v1/workspaces/projects/[projectId]/route';
import {
  GET as projectBoardsGet,
  POST as projectBoardsPost,
} from '@/app/api/v1/workspaces/projects/[projectId]/boards/route';
import { DELETE as projectBoardDelete } from '@/app/api/v1/workspaces/projects/[projectId]/boards/[boardId]/route';
import { POST as boardColumnsPost } from '@/app/api/v1/workspaces/projects/[projectId]/boards/[boardId]/columns/route';
import {
  DELETE as boardColumnDelete,
  PATCH as boardColumnPatch,
} from '@/app/api/v1/workspaces/projects/[projectId]/boards/[boardId]/columns/[columnId]/route';
import {
  GET as projectTasksGet,
  POST as projectTasksPost,
} from '@/app/api/v1/workspaces/projects/[projectId]/tasks/route';
import {
  DELETE as projectTeamsDelete,
  GET as projectTeamsGet,
  PATCH as projectTeamsPatch,
  POST as projectTeamsPost,
} from '@/app/api/v1/workspaces/projects/[projectId]/teams/route';
import { GET as taskDetailGet } from '@/app/api/v1/workspaces/tasks/[taskId]/route';
import { POST as taskMovePost } from '@/app/api/v1/workspaces/tasks/[taskId]/move/route';
import { POST as taskAttachmentPost } from '@/app/api/v1/workspaces/tasks/[taskId]/attachments/route';
import { GET as taskAttachmentDownloadGet } from '@/app/api/v1/workspaces/tasks/[taskId]/attachments/[attachmentId]/route';
import {
  GET as teamsGet,
  POST as teamsPost,
} from '@/app/api/v1/workspaces/teams/route';
import {
  GET as teamDetailGet,
  PATCH as teamDetailPatch,
} from '@/app/api/v1/workspaces/teams/[teamId]/route';
import {
  DELETE as teamMembersDelete,
  GET as teamMembersGet,
  PATCH as teamMembersPatch,
  POST as teamMembersPost,
} from '@/app/api/v1/workspaces/teams/[teamId]/members/route';
import { GET as teamWorkloadGet } from '@/app/api/v1/workspaces/teams/[teamId]/workload/route';
import { GET as globalWorkloadGet } from '@/app/api/v1/workspaces/workload/route';
import { GET as diagnosticsGet } from '@/app/api/v1/workspaces/diagnostics/route';
import { resetIamPgRateLimiterForTest } from '@/iam/iam-postgres.service';
import { getWorkspacesPgPool } from '@/modules/workspaces/workspaces-pg';

const IAM_URL =
  process.env.IAM_DATABASE_URL ??
  'postgresql://postgres:postgres@127.0.0.1:54322/sitto_iam_test';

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
        password: 'M35Seguro#2026PY!',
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

describe('Módulo 3.5 — Proyectos (Subtareas/Hitos/Adjuntos), Kanban WIP y Equipos/Carga', () => {
  it('cubre ciclo completo de Proyectos, Subtareas, Adjuntos binarios, Tableros/Columnas WIP y Equipos con RBAC y Carga', async () => {
    resetIamPgRateLimiterForTest();
    const suffix = Date.now().toString(36).slice(-5);
    const createdHandles: string[] = [];
    const createdProjectIds: string[] = [];
    const createdTeamIds: string[] = [];

    try {
      const lead = await registerUser({
        fullName: 'Lucía Coordinadora',
        handle: `m35.lead.${suffix}`,
      });
      createdHandles.push(lead.handle);

      const member = await registerUser({
        fullName: 'Mateo Desarrollador',
        handle: `m35.dev.${suffix}`,
      });
      createdHandles.push(member.handle);

      const outsider = await registerUser({
        fullName: 'Olga Externa',
        handle: `m35.out.${suffix}`,
      });
      createdHandles.push(outsider.handle);

      // 1. Crear proyecto con visibilidad, fechas clave e hitos
      const projRes = await projectsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/projects', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${lead.token}`,
          },
          body: JSON.stringify({
            name: 'Plataforma Sitto Q4',
            code: 'SQ4',
            visibility: 'TEAM',
            startDate: '2026-12-01',
            targetDate: '2026-12-30',
            milestones: [
              {
                id: 'h1',
                title: 'Cierre Arquitectura',
                dueDate: '2026-12-15',
                done: false,
              },
            ],
          }),
        })
      );
      expect(projRes.status).toBe(201);
      const projJson = (await projRes.json()) as {
        project: {
          projectId: string;
          version: number;
          visibility: string;
          defaultBoardId: string;
          milestones: Array<{ title: string }>;
        };
      };
      const projectId = projJson.project.projectId;
      createdProjectIds.push(projectId);
      expect(projJson.project.visibility).toBe('TEAM');
      expect(projJson.project.defaultBoardId).toBeTruthy();
      expect(projJson.project.milestones).toHaveLength(1);

      // Optimistic locking en proyecto (expectedVersion viejo -> 409)
      const patchOk = await projectDetailPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${lead.token}`,
            },
            body: JSON.stringify({
              status: 'ACTIVE',
              expectedVersion: projJson.project.version,
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(patchOk.status).toBe(200);

      const patchStale = await projectDetailPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${lead.token}`,
            },
            body: JSON.stringify({
              name: 'Nombre obsoleto',
              expectedVersion: projJson.project.version,
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(patchStale.status).toBe(409);

      // 2. Equipos: crear equipo, sumar miembro, proteger último líder (409), vincular a proyecto con RBAC
      const teamRes = await teamsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/teams', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${lead.token}`,
          },
          body: JSON.stringify({
            name: 'Célula Ingeniería',
            code: 'ING-PY',
            area: 'Tecnología',
            weeklyCapacityTasks: 4,
          }),
        })
      );
      expect(teamRes.status).toBe(201);
      const teamJson = (await teamRes.json()) as { team: { teamId: string } };
      const teamId = teamJson.team.teamId;
      createdTeamIds.push(teamId);

      const addTeamMem = await teamMembersPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/teams/${teamId}/members`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${lead.token}`,
            },
            body: JSON.stringify({
              identifier: `@${member.handle}`,
              teamRole: 'MEMBER',
              workModality: 'HIBRIDO',
              weeklyCapacityTasks: 3,
            }),
          }
        ),
        { params: { teamId } }
      );
      expect(addTeamMem.status).toBe(201);

      // Último ADMIN/LEAD no puede degradarse ni eliminarse -> 409
      const demoteLast = await teamMembersPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/teams/${teamId}/members`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${lead.token}`,
            },
            body: JSON.stringify({
              sittoAccountId: lead.sittoAccountId,
              teamRole: 'MEMBER',
            }),
          }
        ),
        { params: { teamId } }
      );
      expect(demoteLast.status).toBe(409);

      const delLast = await teamMembersDelete(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/teams/${teamId}/members?sittoAccountId=${lead.sittoAccountId}`,
          {
            method: 'DELETE',
            headers: { authorization: `Bearer ${lead.token}` },
          }
        ),
        { params: { teamId } }
      );
      expect(delLast.status).toBe(409);

      // Vincular equipo como VIEWER -> member puede leer pero no crear tareas (403)
      const linkViewer = await projectTeamsPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/teams`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${lead.token}`,
            },
            body: JSON.stringify({ teamId, accessRole: 'VIEWER' }),
          }
        ),
        { params: { projectId } }
      );
      expect(linkViewer.status).toBe(201);

      const memberRead = await projectDetailGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}`,
          { headers: { authorization: `Bearer ${member.token}` } }
        ),
        { params: { projectId } }
      );
      expect(memberRead.status).toBe(200);

      const memberBlockedTask = await projectTasksPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${member.token}`,
            },
            body: JSON.stringify({ title: 'No permitido como Lector' }),
          }
        ),
        { params: { projectId } }
      );
      expect(memberBlockedTask.status).toBe(403);

      // Promover equipo a EDITOR -> member ahora crea tareas y gestiona columnas
      const promoteTeam = await projectTeamsPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/teams`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${lead.token}`,
            },
            body: JSON.stringify({ teamId, accessRole: 'EDITOR' }),
          }
        ),
        { params: { projectId } }
      );
      expect(promoteTeam.status).toBe(200);

      // 3. Tableros Kanban, Columnas custom y WIP estricto
      const boardsRes = await projectBoardsGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/boards`,
          { headers: { authorization: `Bearer ${member.token}` } }
        ),
        { params: { projectId } }
      );
      expect(boardsRes.status).toBe(200);
      const boardsJson = (await boardsRes.json()) as {
        boards: Array<{
          boardId: string;
          columns: Array<{
            columnId: string;
            name: string;
            mappedStatus: string;
          }>;
        }>;
      };
      const defaultBoardId = boardsJson.boards[0].boardId;
      const todoCol = boardsJson.boards[0].columns.find(
        (c) => c.mappedStatus === 'TODO'
      )!;
      const inProgCol = boardsJson.boards[0].columns.find(
        (c) => c.mappedStatus === 'IN_PROGRESS'
      )!;

      // Configurar WIP=1 STRICT en En progreso
      const wipPatch = await boardColumnPatch(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/boards/${defaultBoardId}/columns/${inProgCol.columnId}`,
          {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${member.token}`,
            },
            body: JSON.stringify({ wipLimit: 1, wipMode: 'STRICT' }),
          }
        ),
        {
          params: {
            projectId,
            boardId: defaultBoardId,
            columnId: inProgCol.columnId,
          },
        }
      );
      expect(wipPatch.status).toBe(200);

      // Crear columna personalizada QA y segundo tablero (y luego probar borrar tablero)
      const qaColRes = await boardColumnsPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/boards/${defaultBoardId}/columns`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${member.token}`,
            },
            body: JSON.stringify({
              name: 'QA Validación',
              mappedStatus: 'IN_REVIEW',
              wipLimit: 2,
              wipMode: 'WARN',
            }),
          }
        ),
        { params: { projectId, boardId: defaultBoardId } }
      );
      expect(qaColRes.status).toBe(201);

      const board2Res = await projectBoardsPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/boards`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${member.token}`,
            },
            body: JSON.stringify({ name: 'Sprint Secundario' }),
          }
        ),
        { params: { projectId } }
      );
      expect(board2Res.status).toBe(201);
      const board2Json = (await board2Res.json()) as {
        board: { boardId: string };
      };
      const delBoard2 = await projectBoardDelete(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/boards/${board2Json.board.boardId}`,
          {
            method: 'DELETE',
            headers: { authorization: `Bearer ${member.token}` },
          }
        ),
        { params: { projectId, boardId: board2Json.board.boardId } }
      );
      expect(delBoard2.status).toBe(200);

      // No se puede eliminar el último tablero -> 409
      const delLastBoard = await projectBoardDelete(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/boards/${defaultBoardId}`,
          {
            method: 'DELETE',
            headers: { authorization: `Bearer ${member.token}` },
          }
        ),
        { params: { projectId, boardId: defaultBoardId } }
      );
      expect(delLastBoard.status).toBe(409);

      // 4. Tareas, Subtareas, Etiquetas, Drag & Drop + WIP STRICT y Carga
      const t1Res = await projectTasksPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${member.token}`,
            },
            body: JSON.stringify({
              title: 'Diseñar API de Equipos',
              priority: 'HIGH',
              columnId: todoCol.columnId,
              labels: ['Backend', 'Sprint-1'],
              dueAt: '2026-12-01T18:00:00Z',
              assigneeIds: [member.sittoAccountId],
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(t1Res.status).toBe(201);
      const t1 = (await t1Res.json()) as { task: { taskId: string } };

      const t2Res = await projectTasksPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${lead.token}`,
            },
            body: JSON.stringify({
              title: 'Implementar tablero WIP',
              priority: 'URGENT',
              columnId: todoCol.columnId,
              labels: ['Frontend'],
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(t2Res.status).toBe(201);
      const t2 = (await t2Res.json()) as { task: { taskId: string } };

      // Crear subtarea de t1 -> 201; intentar subtarea de subtarea -> 422
      const subRes = await projectTasksPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${member.token}`,
            },
            body: JSON.stringify({
              title: 'Agregar endpoint workload',
              parentTaskId: t1.task.taskId,
              assigneeIds: [member.sittoAccountId],
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(subRes.status).toBe(201);
      const subJson = (await subRes.json()) as { task: { taskId: string } };

      const nestedSubRes = await projectTasksPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${member.token}`,
            },
            body: JSON.stringify({
              title: 'Subtarea nivel 2 prohibida',
              parentTaskId: subJson.task.taskId,
            }),
          }
        ),
        { params: { projectId } }
      );
      expect(nestedSubRes.status).toBe(422);

      // Mover t1 a En progreso (WIP 1/1 -> OK)
      const move1 = await taskMovePost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t1.task.taskId}/move`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${member.token}`,
            },
            body: JSON.stringify({
              targetColumnId: inProgCol.columnId,
              targetPosition: 0,
            }),
          }
        ),
        { params: { taskId: t1.task.taskId } }
      );
      expect(move1.status).toBe(200);

      // Mover t2 a En progreso (WIP 2 > 1 STRICT -> 422 WIP_LIMIT_EXCEEDED)
      const move2 = await taskMovePost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t2.task.taskId}/move`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${lead.token}`,
            },
            body: JSON.stringify({ targetColumnId: inProgCol.columnId }),
          }
        ),
        { params: { taskId: t2.task.taskId } }
      );
      expect(move2.status).toBe(422);

      // Filtrar tareas por label
      const labelTasks = await projectTasksGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks?label=Backend`,
          { headers: { authorization: `Bearer ${lead.token}` } }
        ),
        { params: { projectId } }
      );
      expect(labelTasks.status).toBe(200);
      const labelJson = (await labelTasks.json()) as {
        tasks: Array<{ taskId: string; subtaskCount: number }>;
      };
      expect(labelJson.tasks).toHaveLength(1);
      expect(labelJson.tasks[0].subtaskCount).toBe(1);

      // 5. Adjunto binario PNG seguro (multipart) + descarga autenticada + rechazo outsider (403) + rechazo SVG (422)
      const pngBytes = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      ]);
      const fd = new FormData();
      fd.append('file', new File([pngBytes], 'diagrama.png', { type: 'image/png' }));
      fd.append('title', 'Diagrama Kanban');

      const uploadRes = await taskAttachmentPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t1.task.taskId}/attachments`,
          {
            method: 'POST',
            headers: { authorization: `Bearer ${member.token}` },
            body: fd,
          }
        ),
        { params: { taskId: t1.task.taskId } }
      );
      expect(uploadRes.status).toBe(201);
      const uploadJson = (await uploadRes.json()) as {
        attachment: { attachmentId: string; hasBinaryData: boolean };
      };
      expect(uploadJson.attachment.hasBinaryData).toBe(true);

      const dlRes = await taskAttachmentDownloadGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t1.task.taskId}/attachments/${uploadJson.attachment.attachmentId}`,
          { headers: { authorization: `Bearer ${lead.token}` } }
        ),
        {
          params: {
            taskId: t1.task.taskId,
            attachmentId: uploadJson.attachment.attachmentId,
          },
        }
      );
      expect(dlRes.status).toBe(200);
      expect(dlRes.headers.get('content-type')).toBe('image/png');

      // Verificar soporte inline=1 para vista previa de imagen
      const inlineRes = await taskAttachmentDownloadGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t1.task.taskId}/attachments/${uploadJson.attachment.attachmentId}?inline=1`,
          { headers: { authorization: `Bearer ${lead.token}` } }
        ),
        {
          params: {
            taskId: t1.task.taskId,
            attachmentId: uploadJson.attachment.attachmentId,
          },
        }
      );
      expect(inlineRes.status).toBe(200);
      expect(inlineRes.headers.get('content-disposition')).toContain('inline;');

      // Adjunto con caracteres Unicode (ej. macOS captura en español con \u202f y tildes): no debe fallar con ByteString 500
      const macName = 'Captura de pantalla 2026-12-12 a la(s) 3.10\u202fp.\u00a0m..png';
      const macFd = new FormData();
      macFd.append('file', new File([pngBytes], macName, { type: 'image/png' }));
      macFd.append('title', macName);
      const macUpload = await taskAttachmentPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t1.task.taskId}/attachments`,
          {
            method: 'POST',
            headers: { authorization: `Bearer ${member.token}` },
            body: macFd,
          }
        ),
        { params: { taskId: t1.task.taskId } }
      );
      expect(macUpload.status).toBe(201);
      const macUploadJson = (await macUpload.json()) as {
        attachment: { attachmentId: string };
      };
      const macInlineRes = await taskAttachmentDownloadGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t1.task.taskId}/attachments/${macUploadJson.attachment.attachmentId}?inline=1`,
          { headers: { authorization: `Bearer ${lead.token}` } }
        ),
        {
          params: {
            taskId: t1.task.taskId,
            attachmentId: macUploadJson.attachment.attachmentId,
          },
        }
      );
      expect(macInlineRes.status).toBe(200);
      expect(macInlineRes.headers.get('content-disposition')).toContain('inline;');
      expect(macInlineRes.headers.get('content-disposition')).toContain("filename*=UTF-8''");
      expect(Buffer.from(await macInlineRes.arrayBuffer())).toEqual(pngBytes);

      // Archivo repetitivo de texto: verificar compresión gzip en DB + descompresión íntegra en GET
      const repetitiveText = 'Sitto Workspaces compression audit log line.\n'.repeat(200);
      const txtFd = new FormData();
      txtFd.append(
        'file',
        new File([Buffer.from(repetitiveText, 'utf8')], 'registro.txt', {
          type: 'text/plain',
        })
      );
      const txtUploadRes = await taskAttachmentPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t1.task.taskId}/attachments`,
          {
            method: 'POST',
            headers: { authorization: `Bearer ${member.token}` },
            body: txtFd,
          }
        ),
        { params: { taskId: t1.task.taskId } }
      );
      expect(txtUploadRes.status).toBe(201);
      const txtUploadJson = (await txtUploadRes.json()) as {
        attachment: {
          attachmentId: string;
          sizeBytes: number;
          originalSizeBytes: number;
          contentEncoding: string;
        };
      };
      expect(txtUploadJson.attachment.contentEncoding).toBe('gzip');
      expect(txtUploadJson.attachment.sizeBytes).toBeLessThan(
        txtUploadJson.attachment.originalSizeBytes
      );

      const storedRow = await getWorkspacesPgPool().query<{
        content_encoding: string;
        size_bytes: number;
        original_size_bytes: number;
      }>(
        `SELECT content_encoding, size_bytes, original_size_bytes
         FROM ws_task_attachments
         WHERE attachment_id = $1`,
        [txtUploadJson.attachment.attachmentId]
      );
      expect(storedRow.rows[0].content_encoding).toBe('gzip');
      expect(storedRow.rows[0].size_bytes).toBeLessThan(
        storedRow.rows[0].original_size_bytes
      );

      const txtDlRes = await taskAttachmentDownloadGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t1.task.taskId}/attachments/${txtUploadJson.attachment.attachmentId}`,
          { headers: { authorization: `Bearer ${lead.token}` } }
        ),
        {
          params: {
            taskId: t1.task.taskId,
            attachmentId: txtUploadJson.attachment.attachmentId,
          },
        }
      );
      expect(txtDlRes.status).toBe(200);
      expect(await txtDlRes.text()).toBe(repetitiveText);

      const dlForbidden = await taskAttachmentDownloadGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t1.task.taskId}/attachments/${uploadJson.attachment.attachmentId}`,
          { headers: { authorization: `Bearer ${outsider.token}` } }
        ),
        {
          params: {
            taskId: t1.task.taskId,
            attachmentId: uploadJson.attachment.attachmentId,
          },
        }
      );
      expect(dlForbidden.status).toBe(403);

      const badFd = new FormData();
      badFd.append(
        'file',
        new File([Buffer.from('<svg></svg>')], 'bad.svg', {
          type: 'image/svg+xml',
        })
      );
      const badUpload = await taskAttachmentPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t1.task.taskId}/attachments`,
          {
            method: 'POST',
            headers: { authorization: `Bearer ${member.token}` },
            body: badFd,
          }
        ),
        { params: { taskId: t1.task.taskId } }
      );
      expect(badUpload.status).toBe(422);

      // 6. Carga de trabajo real por equipo y global
      const wlRes = await teamWorkloadGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/teams/${teamId}/workload`,
          { headers: { authorization: `Bearer ${lead.token}` } }
        ),
        { params: { teamId } }
      );
      expect(wlRes.status).toBe(200);
      const wlJson = (await wlRes.json()) as {
        workload: {
          members: Array<{
            sittoAccountId: string;
            openTasksCount: number;
            loadPct: number;
          }>;
        };
      };
      const devRow = wlJson.workload.members.find(
        (m) => m.sittoAccountId === member.sittoAccountId
      );
      expect(devRow?.openTasksCount).toBe(2); // t1 + subtarea
      expect(devRow?.loadPct).toBe(67); // 2 / 3

      // Verificar endpoints auxiliares sin errores
      const [
        myTeamsRes,
        teamDetRes,
        teamUpdRes,
        projTeamsList,
        projListRes,
        taskDetRes,
        globalWlRes,
      ] = await Promise.all([
        teamsGet(
          new NextRequest('http://localhost:3000/api/v1/workspaces/teams', {
            headers: { authorization: `Bearer ${lead.token}` },
          })
        ),
        teamDetailGet(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/teams/${teamId}`,
            { headers: { authorization: `Bearer ${lead.token}` } }
          ),
          { params: { teamId } }
        ),
        teamDetailPatch(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/teams/${teamId}`,
            {
              method: 'PATCH',
              headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${lead.token}`,
              },
              body: JSON.stringify({ area: 'Ingeniería Core' }),
            }
          ),
          { params: { teamId } }
        ),
        projectTeamsGet(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/projects/${projectId}/teams`,
            { headers: { authorization: `Bearer ${lead.token}` } }
          ),
          { params: { projectId } }
        ),
        projectsGet(
          new NextRequest('http://localhost:3000/api/v1/workspaces/projects', {
            headers: { authorization: `Bearer ${member.token}` },
          })
        ),
        taskDetailGet(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/tasks/${t1.task.taskId}`,
            { headers: { authorization: `Bearer ${member.token}` } }
          ),
          { params: { taskId: t1.task.taskId } }
        ),
        globalWorkloadGet(
          new NextRequest('http://localhost:3000/api/v1/workspaces/workload', {
            headers: { authorization: `Bearer ${lead.token}` },
          })
        ),
      ]);

      expect(myTeamsRes.status).toBe(200);
      expect(teamDetRes.status).toBe(200);
      expect(teamUpdRes.status).toBe(200);
      expect(projTeamsList.status).toBe(200);
      expect(projListRes.status).toBe(200);
      expect(taskDetRes.status).toBe(200);
      expect(globalWlRes.status).toBe(200);

      // 8b. Verificar headers de telemetría (x-request-id, Server-Timing, X-Response-Time-Ms)
      for (const inspectedRes of [projListRes, globalWlRes, taskDetRes]) {
        expect(inspectedRes.headers.get('x-request-id')).toBeTruthy();
        expect(inspectedRes.headers.get('server-timing')).toContain('app;dur=');
        expect(inspectedRes.headers.get('server-timing')).toContain('db;dur=');
        expect(Number(inspectedRes.headers.get('x-response-time-ms'))).toBeGreaterThanOrEqual(0);
      }

      // 8c. Verificar paginación SQL + dueFilter + meta en GET /projects/[id]/tasks
      const pagedTasksRes = await projectTasksGet(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/tasks?dueFilter=NO_DUE_DATE&limit=1&offset=0`,
          { headers: { authorization: `Bearer ${lead.token}` } }
        ),
        { params: { projectId } }
      );
      expect(pagedTasksRes.status).toBe(200);
      const pagedTasksJson = (await pagedTasksRes.json()) as {
        tasks: Array<{ taskId: string }>;
        meta: { total: number; limit: number; offset: number; hasMore: boolean; requestId: string };
      };
      expect(pagedTasksJson.meta.limit).toBe(1);
      expect(pagedTasksJson.meta.offset).toBe(0);
      expect(pagedTasksJson.meta.requestId).toBeTruthy();
      expect(pagedTasksJson.tasks.length).toBeLessThanOrEqual(1);

      // 8d. Verificar columnCounts en POST /tasks/[id]/move
      const moveAgainRes = await taskMovePost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/tasks/${t1.task.taskId}/move`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${lead.token}`,
            },
            body: JSON.stringify({ targetStatus: 'IN_PROGRESS' }),
          }
        ),
        { params: { taskId: t1.task.taskId } }
      );
      expect(moveAgainRes.status).toBe(200);
      const moveAgainJson = (await moveAgainRes.json()) as {
        columnCounts?: Record<string, number>;
      };
      expect(moveAgainJson.columnCounts).toBeDefined();
      expect(Object.keys(moveAgainJson.columnCounts ?? {}).length).toBeGreaterThan(0);

      // 8e. Verificar aislamiento multi-tenant en GET /teams/[id]/members (lead no ve tareas privadas de member)
      const privateProjRes = await projectsPost(
        new NextRequest('http://localhost:3000/api/v1/workspaces/projects', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${member.token}`,
          },
          body: JSON.stringify({
            name: 'Proyecto Privado Aislado',
            visibility: 'PRIVATE',
          }),
        })
      );
      expect(privateProjRes.status).toBe(201);
      const privateProj = ((await privateProjRes.json()) as { project: { projectId: string } }).project;
      createdProjectIds.push(privateProj.projectId);

      const privateTaskRes = await projectTasksPost(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${privateProj.projectId}/tasks`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${member.token}`,
            },
            body: JSON.stringify({
              title: 'Tarea privada no visible para otros',
              assigneeIds: [member.sittoAccountId],
            }),
          }
        ),
        { params: { projectId: privateProj.projectId } }
      );
      expect(privateTaskRes.status).toBe(201);

      const [leadTeamMemRes, selfTeamMemRes] = await Promise.all([
        teamMembersGet(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/teams/${teamId}/members`,
            { headers: { authorization: `Bearer ${lead.token}` } }
          ),
          { params: { teamId } }
        ),
        teamMembersGet(
          new NextRequest(
            `http://localhost:3000/api/v1/workspaces/teams/${teamId}/members`,
            { headers: { authorization: `Bearer ${member.token}` } }
          ),
          { params: { teamId } }
        ),
      ]);
      const leadMemRow = (
        (await leadTeamMemRes.json()) as {
          members: Array<{ sittoAccountId: string; openTasksCount: number }>;
        }
      ).members.find((m) => m.sittoAccountId === member.sittoAccountId)!;
      const selfMemRow = (
        (await selfTeamMemRes.json()) as {
          members: Array<{ sittoAccountId: string; openTasksCount: number }>;
        }
      ).members.find((m) => m.sittoAccountId === member.sittoAccountId)!;
      expect(selfMemRow.openTasksCount).toBeGreaterThan(leadMemRow.openTasksCount);

      // 8f. Verificar endpoint de diagnóstico local/test
      const diagRes = await diagnosticsGet(
        new NextRequest('http://localhost:3000/api/v1/workspaces/diagnostics', {
          headers: { authorization: `Bearer ${lead.token}` },
        })
      );
      expect(diagRes.status).toBe(200);
      const diagJson = (await diagRes.json()) as {
        diagnostics: { totalRequests: number; p50Ms: number; p95Ms: number };
      };
      expect(diagJson.diagnostics.totalRequests).toBeGreaterThan(0);

      // Eliminar columna personalizada y desvincular equipo
      const qaColId = (
        (await qaColRes.json()) as {
          board: { columns: Array<{ columnId: string; name: string }> };
        }
      ).board.columns.find((c) => c.name === 'QA Validación')!.columnId;
      const delQa = await boardColumnDelete(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/boards/${defaultBoardId}/columns/${qaColId}`,
          {
            method: 'DELETE',
            headers: { authorization: `Bearer ${lead.token}` },
          }
        ),
        { params: { projectId, boardId: defaultBoardId, columnId: qaColId } }
      );
      expect(delQa.status).toBe(200);

      const unlinkRes = await projectTeamsDelete(
        new NextRequest(
          `http://localhost:3000/api/v1/workspaces/projects/${projectId}/teams?teamId=${teamId}`,
          {
            method: 'DELETE',
            headers: { authorization: `Bearer ${lead.token}` },
          }
        ),
        { params: { projectId } }
      );
      expect(unlinkRes.status).toBe(200);
    } finally {
      const wsPool = getWorkspacesPgPool();
      if (createdProjectIds.length > 0) {
        await wsPool
          .query(`DELETE FROM ws_projects WHERE project_id = ANY($1::uuid[])`, [
            createdProjectIds,
          ])
          .catch(() => undefined);
      }
      if (createdTeamIds.length > 0) {
        await wsPool
          .query(`DELETE FROM ws_teams WHERE team_id = ANY($1::uuid[])`, [
            createdTeamIds,
          ])
          .catch(() => undefined);
      }
      if (createdHandles.length > 0) {
        const iamCleanup = new Pool({ connectionString: IAM_URL, max: 2 });
        try {
          await iamCleanup.query(
            `DELETE FROM iam_accounts WHERE handle = ANY($1::text[])`,
            [createdHandles]
          );
        } finally {
          await iamCleanup.end();
        }
      }
    }
  }, 35_000);
});
