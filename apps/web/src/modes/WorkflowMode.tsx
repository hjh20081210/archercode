import { useRef, useState } from "react";
import type { AgentEvent, Task, TaskStatus } from "@archercode/shared";
import { useAutoScroll } from "../lib/ui";
import { api } from "../lib/api";

interface Props {
  projectId: string;
  repo?: string;
  tasks: Task[];
  sessions: { id: string; taskId?: string; events: AgentEvent[] }[];
  onMove: (taskId: string, status: TaskStatus) => void;
  onRun: (title: string) => void;
  onComment: (taskId: string, text: string) => void;
  canOperate: boolean;
  myName?: string | null;
}

const COLUMNS: { status: TaskStatus; label: string; dot: string }[] = [
  { status: "todo", label: "待办", dot: "var(--text-3)" },
  { status: "in_progress", label: "执行中", dot: "var(--accent)" },
  { status: "review", label: "待审", dot: "var(--warn)" },
  { status: "done", label: "完成", dot: "var(--ok)" },
];

/** Workflow 模式：任务看板 + Agent 执行（Codex 式云端任务），每任务独立 worktree，可自动创建 PR。 */
export function WorkflowMode({ projectId, repo, tasks, sessions, onMove, onRun, onComment, canOperate, myName }: Props) {
  const [title, setTitle] = useState("");
  const [prBusy, setPrBusy] = useState<Record<string, boolean>>({});
  const [prError, setPrError] = useState<Record<string, string>>({});
  const [commentOpen, setCommentOpen] = useState<Record<string, boolean>>({});
  const [commentText, setCommentText] = useState<Record<string, string>>({});
  const feedRef = useRef<HTMLDivElement>(null);

  const feed = sessions.flatMap((s) => s.events.slice(-4).map((e) => ({ ...e, key: s.id })));
  useAutoScroll(feedRef, feed.length);

  const create = () => {
    if (!title.trim()) return;
    onRun(title.trim());
    setTitle("");
  };

  const createPr = async (taskId: string, taskTitle: string) => {
    setPrBusy((b) => ({ ...b, [taskId]: true }));
    setPrError((e) => ({ ...e, [taskId]: "" }));
    try {
      await api(`/api/tasks/${taskId}/pr`, { method: "POST", body: JSON.stringify({ title: `feat: ${taskTitle}` }) });
    } catch (err: any) {
      setPrError((e) => ({ ...e, [taskId]: err?.message ?? "创建失败" }));
    } finally {
      setPrBusy((b) => ({ ...b, [taskId]: false }));
    }
  };

  return (
    <>
      <div className="mb-3 flex gap-2">
        <input
          className="input flex-1"
          placeholder="描述要交付的成果，Agent 会创建会话并开始执行…"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && create()}
        />
        <button onClick={create} disabled={!canOperate} className="btn btn-ink">
          {canOperate ? "派发给 Agent" : "只读模式"}
        </button>
        {repo && (
          <span className="muted hidden text-[11.5px] lg:inline">独立 worktree 并行 · 完成后自动 PR</span>
        )}
      </div>

      {feed.length > 0 && (
        <div ref={feedRef} className="run-strip">
          {feed.map((e) => (
            <div key={e.id + e.key}>
              <span className="tt">{new Date(e.ts).toLocaleTimeString("zh-CN", { hour12: false })}</span>
              <span className="tx">{e.title ?? e.kind}</span>
              {e.detail && <span className="tt"> · {e.detail}</span>}
            </div>
          ))}
        </div>
      )}

      <div className="board">
        {COLUMNS.map((col) => {
          const colTasks = tasks.filter((t) => t.projectId === projectId && t.status === col.status);
          return (
            <div key={col.status} className="col">
              <div className="col-head">
                <span className="col-dot" style={{ background: col.dot }} />
                <span className="col-name">{col.label}</span>
                <span className="col-count">{colTasks.length}</span>
              </div>
              {colTasks.map((t) => (
                <div key={t.id} className="task">
                  <div className="task-title">{t.title}</div>
                  <div className="task-actions">
                    {COLUMNS.filter((c) => c.status !== t.status).map((c) => (
                      <button key={c.status} onClick={() => onMove(t.id, c.status)} className="move-btn">
                        → {c.label}
                      </button>
                    ))}
                  {canOperate && " "}
                  </div>
                  {t.status === "todo" && canOperate && (
                    <button onClick={() => onRun(t.title)} className="btn btn-ink btn-sm mt-2 w-full">
                      ▶ 用 Agent 执行
                    </button>
                  )}
                  {t.prUrl ? (
                    <a className="btn btn-accent btn-sm mt-2 w-full" href={t.prUrl} target="_blank" rel="noreferrer">
                      PR #{t.prNumber} ↗
                    </a>
                  ) : (
                    t.status === "review" && repo && (
                      <button
                        onClick={() => createPr(t.id, t.title)}
                        disabled={prBusy[t.id] || !canOperate}
                        className="btn btn-accent btn-sm mt-2 w-full"
                      >
                        {prBusy[t.id] ? "创建 PR 中…" : "创建 PR"}
                      </button>
                    )
                  )}
                  {prError[t.id] && <div className="mt-1.5 text-[11px] text-[var(--bad)]">{prError[t.id]}</div>}

                  {/* 协作评论 */}
                  <div className="mt-2 border-t border-[var(--line)] pt-2">
                    <button
                      onClick={() => setCommentOpen((o) => ({ ...o, [t.id]: !o[t.id] }))}
                      className="text-[11px] text-[var(--text-3)] hover:text-[var(--text)]"
                    >
                      💬 {(t.comments?.length ?? 0) > 0 ? `${t.comments!.length} 条评论` : "评论"}
                    </button>
                    {commentOpen[t.id] && (
                      <div className="mt-1.5 space-y-1">
                        {t.comments?.slice(-3).map((c) => (
                          <div key={c.id} className="rounded-lg bg-[var(--bg-elev)] px-2 py-1 text-[11px] leading-relaxed">
                            <span className="mr-1 font-medium text-[var(--accent-ink)]">{c.author}</span>
                            <span className="text-[var(--text-2)]">{c.text}</span>
                          </div>
                        ))}
                        <div className="flex gap-1">
                          <input
                            className="input flex-1"
                            style={{ fontSize: 11.5, padding: "4px 8px" }}
                            placeholder="写评论…"
                            value={commentText[t.id] ?? ""}
                            onChange={(e) => setCommentText((c) => ({ ...c, [t.id]: e.target.value }))}
                            disabled={!canOperate}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && (commentText[t.id] ?? "").trim()) {
                                onComment(t.id, commentText[t.id]!.trim());
                                setCommentText((c) => ({ ...c, [t.id]: "" }));
                              }
                            }}
                          />
                          {canOperate && (
                          <button
                            onClick={() => {
                              if ((commentText[t.id] ?? "").trim()) {
                                onComment(t.id, commentText[t.id]!.trim());
                                setCommentText((c) => ({ ...c, [t.id]: "" }));
                              }
                            }}
                            className="btn btn-ghost btn-sm"
                          >
                            发送
                          </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {colTasks.length === 0 && <div className="task-empty">拖入或创建任务</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}
