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

const COLUMNS: { status: TaskStatus; label: string; accent: string }[] = [
  { status: "todo", label: "待办", accent: "border-slate-600" },
  { status: "in_progress", label: "执行中", accent: "border-violet-500" },
  { status: "review", label: "待审", accent: "border-amber-500" },
  { status: "done", label: "完成", accent: "border-emerald-500" },
];

/** Workflow 模式：任务看板 + Agent 执行（Codex 式云端任务）。 */
export function WorkflowMode({ projectId, tasks, sessions, onMove, onRun }: Props) {
  const [title, setTitle] = useState("");
  const feedRef = useRef<HTMLDivElement>(null);

  const runningSessions = sessions.filter((s) => s.taskId);
  const feed = runningSessions.flatMap((s) => s.events.slice(-4).map((e) => ({ ...e, taskId: s.taskId! })));
  useAutoScroll(feedRef, feed.length);

  const create = () => {
    if (!title.trim()) return;
    onRun(title.trim());
    setTitle("");
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-2 border-b border-slate-800 bg-slate-900/50 px-4 py-3">
        <input
          className="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none focus:border-violet-500"
          placeholder="新任务：描述要交付的成果，Agent 会创建会话并开始执行…"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && create()}
        />
        <button onClick={create} className="rounded bg-violet-500/30 px-4 py-2 text-sm text-violet-200 hover:bg-violet-500/40">
          派发给 Agent
        </button>
      </div>

      {feed.length > 0 && (
        <div ref={feedRef} className="term-scroll max-h-40 overflow-y-auto border-b border-slate-800 bg-[#0d1117] px-4 py-2 font-mono text-xs">
          {feed.map((e, i) => (
            <div key={e.id + i} className="text-slate-400">
              <span className="text-slate-600">[{new Date(e.ts).toLocaleTimeString("zh-CN", { hour12: false })}]</span>{" "}
              <span className="text-slate-300">{e.title ?? e.kind}</span>
              {e.detail && <span className="text-slate-500"> — {e.detail}</span>}
            </div>
          ))}
        </div>
      )}

      <div className="grid flex-1 grid-cols-4 gap-3 overflow-y-auto p-4 max-md:grid-cols-2">
        {COLUMNS.map((col) => (
          <div key={col.status} className={`rounded-xl border-t-2 ${col.accent} bg-slate-900/40 p-3`}>
            <div className="mb-3 flex items-center justify-between text-sm font-medium text-slate-300">
              <span>{col.label}</span>
              <span className="text-slate-500">{tasks.filter((t) => t.status === col.status).length}</span>
            </div>
            <div className="space-y-2">
              {tasks
                .filter((t) => t.status === col.status)
                .map((t) => (
                  <div key={t.id} className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-sm text-slate-200">
                    <div className="mb-2">{t.title}</div>
                    <div className="flex gap-1">
                      {COLUMNS.filter((c) => c.status !== t.status).map((c) => (
                        <button
                          key={c.status}
                          onClick={() => onMove(t.id, c.status)}
                          className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-400 hover:bg-slate-700 hover:text-slate-200"
                        >
                          → {c.label}
                        </button>
                      ))}
                    </div>
                    {t.status === "todo" && (
                      <button
                        onClick={() => onRun(t.title)}
                        className="mt-2 w-full rounded bg-violet-500/20 px-2 py-1 text-xs text-violet-300 hover:bg-violet-500/30"
                      >
                        ▶ 用 Agent 执行
                      </button>
                    )}
                  </div>
                ))}
              {tasks.filter((t) => t.status === col.status).length === 0 && (
                <div className="rounded-lg border border-dashed border-slate-800 p-3 text-xs text-slate-600">空</div>
              )}
            </div>
          </div>
        ))}
      </div>
      <input type="hidden" value={projectId} />
    </div>
  );
}
