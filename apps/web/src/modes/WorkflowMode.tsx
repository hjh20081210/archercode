import { useRef, useState } from "react";
import type { AgentEvent, Task, TaskStatus } from "@archercode/shared";
import { useAutoScroll } from "../lib/ui";

interface Props {
  projectId: string;
  tasks: Task[];
  sessions: { id: string; taskId?: string; events: AgentEvent[] }[];
  onMove: (taskId: string, status: TaskStatus) => void;
  onRun: (title: string) => void;
}

const COLUMNS: { status: TaskStatus; label: string; dot: string }[] = [
  { status: "todo", label: "待办", dot: "var(--text-3)" },
  { status: "in_progress", label: "执行中", dot: "var(--accent)" },
  { status: "review", label: "待审", dot: "var(--warn)" },
  { status: "done", label: "完成", dot: "var(--ok)" },
];

/** Workflow 模式：任务看板 + Agent 执行（Codex 式云端任务）。 */
export function WorkflowMode({ projectId, tasks, sessions, onMove, onRun }: Props) {
  const [title, setTitle] = useState("");
  const feedRef = useRef<HTMLDivElement>(null);

  const feed = sessions.flatMap((s) => s.events.slice(-4).map((e) => ({ ...e, key: s.id })));
  useAutoScroll(feedRef, feed.length);

  const create = () => {
    if (!title.trim()) return;
    onRun(title.trim());
    setTitle("");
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
        <button onClick={create} className="btn btn-ink">派发给 Agent</button>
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
                  </div>
                  {t.status === "todo" && (
                    <button onClick={() => onRun(t.title)} className="btn btn-ink btn-sm mt-2 w-full">
                      ▶ 用 Agent 执行
                    </button>
                  )}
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
