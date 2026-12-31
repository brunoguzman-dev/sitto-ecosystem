'use client';

import React from 'react';
import {
  Activity,
  Image as ImageIcon,
  MessageSquare,
  Reply,
  Send,
} from 'lucide-react';
import { SittoUserAvatar } from '@/components/common/SittoUserAvatar';
import { TEXT_LIMITS } from '@/lib/text-limits';
import type { TaskActivityDto } from '@/modules/workspaces/workspaces-activity-pg.service';
import type {
  TaskCommentDto,
  TaskDetailDto,
} from '@/modules/workspaces/workspaces-projects-pg.service';

export interface ThreadedCommentGroup {
  root: TaskCommentDto;
  replies: TaskCommentDto[];
}

export interface TaskForumSectionProps {
  task: TaskDetailDto;
  activity: TaskActivityDto[];
  threadedComments: ThreadedCommentGroup[];
  bottomTab: 'COMMENTS' | 'ACTIVITY';
  setBottomTab: (tab: 'COMMENTS' | 'ACTIVITY') => void;
  isViewer: boolean;
  busy: boolean;
  loadingMoreComments: boolean;
  commentBody: string;
  setCommentBody: (val: string) => void;
  replyTo: { commentId: string; authorHandle: string } | null;
  setReplyTo: (val: { commentId: string; authorHandle: string } | null) => void;
  quickCommentFileRef: React.RefObject<HTMLInputElement>;
  onPostComment: (e: React.FormEvent) => Promise<void>;
  onLoadMoreComments: () => Promise<void>;
  onUploadQuickFile: (file: File) => Promise<void>;
  stickyMobileComposer?: boolean;
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-PY', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function TaskForumSection({
  task,
  activity,
  threadedComments,
  bottomTab,
  setBottomTab,
  isViewer,
  busy,
  loadingMoreComments,
  commentBody,
  setCommentBody,
  replyTo,
  setReplyTo,
  quickCommentFileRef,
  onPostComment,
  onLoadMoreComments,
  onUploadQuickFile,
  stickyMobileComposer = false,
}: TaskForumSectionProps) {
  const commentsCount = task.commentsTotalCount ?? task.comments.length;

  return (
    <div className="studio-elevated rounded-xl border border-[var(--studio-border)] p-3.5 sm:p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--studio-border)] pb-2.5">
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setBottomTab('COMMENTS')}
            className={`min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
              bottomTab === 'COMMENTS'
                ? 'bg-[#6E8B14] text-white'
                : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span className="tabular-nums">Comentarios ({commentsCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('ACTIVITY')}
            className={`min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
              bottomTab === 'ACTIVITY'
                ? 'bg-[#6E8B14] text-white'
                : 'text-[var(--studio-muted)] hover:text-[var(--studio-ink)]'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span className="tabular-nums">Actividad ({activity.length})</span>
          </button>
        </div>
      </div>

      {bottomTab === 'ACTIVITY' ? (
        activity.length === 0 ? (
          <p className="text-xs text-[var(--studio-muted)]">
            Aún no se registran eventos de cambio en esta tarea.
          </p>
        ) : (
          <ul className="space-y-2">
            {activity.map((ev) => (
              <li
                key={ev.activityId}
                className="flex items-start justify-between gap-3 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-bold text-[#495F08] dark:text-[#CBE766]">
                      @{ev.actorHandle}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-[var(--studio-elevated)] font-mono text-[10px] font-bold text-[var(--studio-body)]">
                      {ev.verb}
                    </span>
                    <span className="font-semibold text-[var(--studio-ink)]">
                      {ev.fieldName}
                    </span>
                  </div>
                  {(ev.oldValue || ev.newValue) && (
                    <div className="text-[11px] text-[var(--studio-muted)] break-words">
                      {ev.oldValue ? `${ev.oldValue} → ` : ''}
                      <span className="text-[var(--studio-body)]">
                        {ev.newValue ?? ''}
                      </span>
                    </div>
                  )}
                </div>
                <span className="text-[10px] text-[var(--studio-muted)] tabular-nums shrink-0">
                  {formatDateTime(ev.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )
      ) : (
        <>
          {threadedComments.length === 0 ? (
            <p className="text-xs text-[var(--studio-muted)]">
              Sin mensajes en el hilo. Inicia la conversación técnica o de seguimiento aquí.
            </p>
          ) : (
            <div className="space-y-3">
              {threadedComments.map(({ root, replies }) => (
                <div key={root.commentId} className="space-y-2">
                  <div className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-3">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <SittoUserAvatar
                          name={root.authorName}
                          avatarUrl={root.authorAvatarUrl}
                          size="sm"
                        />
                        <span className="text-xs font-bold text-[var(--studio-ink)] truncate">
                          {root.authorName}
                        </span>
                        <span className="font-mono text-[11px] text-[#495F08] dark:text-[#CBE766] font-medium shrink-0">
                          @{root.authorHandle}
                        </span>
                      </div>
                      <span className="text-[10px] text-[var(--studio-muted)] tabular-nums shrink-0">
                        {formatDateTime(root.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--studio-ink)] whitespace-pre-wrap break-words">
                      {root.body}
                    </p>
                    {!isViewer && (
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            setReplyTo({
                              commentId: root.commentId,
                              authorHandle: root.authorHandle,
                            })
                          }
                          className="min-h-[36px] sm:min-h-0 px-2 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--studio-muted)] hover:text-[#495F08] dark:hover:text-[#CBE766] cursor-pointer"
                        >
                          <Reply className="h-3 w-3" />
                          Responder
                        </button>
                      </div>
                    )}
                  </div>

                  {replies.length > 0 && (
                    <div className="ml-3 sm:ml-4 space-y-2 border-l border-[var(--studio-border)] pl-3">
                      {replies.map((rep) => (
                        <div
                          key={rep.commentId}
                          className="rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <SittoUserAvatar
                                name={rep.authorName}
                                avatarUrl={rep.authorAvatarUrl}
                                size="xs"
                              />
                              <span className="text-xs font-semibold text-[var(--studio-ink)] truncate">
                                {rep.authorName}
                              </span>
                              <span className="font-mono text-[11px] text-[#495F08] dark:text-[#CBE766] shrink-0">
                                @{rep.authorHandle}
                              </span>
                            </div>
                            <span className="text-[10px] text-[var(--studio-muted)] tabular-nums shrink-0">
                              {formatDateTime(rep.createdAt)}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--studio-ink)] whitespace-pre-wrap break-words">
                            {rep.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {(task.commentsHasMore ||
                task.comments.length <
                  (task.commentsTotalCount ?? task.comments.length)) && (
                <button
                  type="button"
                  disabled={loadingMoreComments}
                  onClick={() => void onLoadMoreComments()}
                  className="w-full min-h-[40px] rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-[#495F08] dark:text-[#CBE766] tabular-nums cursor-pointer disabled:opacity-50"
                >
                  {loadingMoreComments
                    ? 'Cargando comentarios...'
                    : `Mostrar más comentarios (${Math.max(
                        1,
                        (task.commentsTotalCount ?? task.comments.length) -
                          task.comments.length
                      )} restantes)`}
                </button>
              )}
            </div>
          )}

          {!isViewer && (
            <form
              onSubmit={(e) => void onPostComment(e)}
              className={`space-y-2 pt-1 ${
                stickyMobileComposer
                  ? 'sticky bottom-0 z-10 -mx-3.5 px-3.5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] border-t border-[var(--studio-border)] bg-[var(--studio-surface)]/95 backdrop-blur-sm lg:static lg:mx-0 lg:px-0 lg:pt-1 lg:pb-0 lg:border-0 lg:bg-transparent'
                  : ''
              }`}
            >
              {replyTo && (
                <div className="flex items-center justify-between rounded-lg border border-[#6E8B14]/40 bg-[#B4D927]/10 px-2.5 py-1.5 text-[11px] text-[var(--studio-ink)]">
                  <span>
                    Respondiendo al hilo de{' '}
                    <strong className="font-mono">
                      @{replyTo.authorHandle}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="text-[var(--studio-muted)] hover:text-[var(--studio-ink)] cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              )}
              <textarea
                rows={2}
                maxLength={TEXT_LIMITS.COMMENT_BODY_MAX}
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    if (commentBody.trim() && !busy) {
                      void onPostComment(e as unknown as React.FormEvent);
                    }
                  }
                }}
                placeholder="Escribe una actualización, decisión o pregunta en el hilo..."
                className="w-full rounded-xl border border-[var(--studio-border)] bg-[var(--studio-surface)] px-3 py-2 text-[14px] sm:text-xs text-[var(--studio-ink)] focus:border-[#6E8B14] focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-surface)] hover:border-[#6E8B14] px-3 py-1.5 text-xs font-semibold text-[var(--studio-ink)] cursor-pointer">
                  <ImageIcon className="h-3.5 w-3.5 text-[#6E8B14]" />
                  <span>Adjuntar</span>
                  <input
                    ref={quickCommentFileRef}
                    type="file"
                    disabled={busy}
                    accept="image/*,video/mp4,video/webm,audio/*,.pdf,.docx,.xlsx,.pptx,.txt,.csv,.md,.json,.zip"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void onUploadQuickFile(f);
                    }}
                    className="sr-only"
                  />
                </label>

                <div className="flex items-center gap-2.5 ml-auto">
                  <span className="text-[10.5px] font-mono tabular-nums text-[var(--studio-muted)]">
                    {commentBody.length}/{TEXT_LIMITS.COMMENT_BODY_MAX}
                  </span>
                  <button
                    type="submit"
                    disabled={busy || !commentBody.trim()}
                    className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-[#6E8B14] px-4 py-2 text-xs font-semibold text-white hover:bg-[#556D10] disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Publicar</span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
