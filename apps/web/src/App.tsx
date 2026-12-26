import { useEffect, useState } from "react";
import type { Mode, TaskStatus } from "@archercode/shared";
import { useWorkspace } from "./lib/ws";
import { CliMode } from "./modes/CliMode";
import { IdeMode } from "./modes/IdeMode";
import { WorkflowMode } from "./modes/WorkflowMode";
import { DotsMode } from "./modes/DotsMode";

const MODES: { id: Mode; icon: string; label: string; hint: string }[] = [
  { id: "cli", icon: "⌨", label: "CLI", hint: "终端 Agent · Claude Code 式 Plan/Act" },
  { id: "ide", icon: "🖥", label: "IDE", hint: "云端 VS Code · code-server" },
  { id: "workflow", icon: "🧭", label: "Workflow", hint: "任务看板 · Codex 式派发" },
  { id: "dots", icon: "🫧", label: "Dots", hint: "常驻自主 Agent · always-on" },
];

const THEMES: { id: string; label: string; swatch: string }[] = [
  { id: "deep", label: "深空", swatch: "#0b0f19" },
  { id: "aurora", label: "星云", swatch: "#241a4f" },
  { id: "grid", label: "网格", swatch: "#1c2438" },
  { id: "focus", label: "聚光", swatch: "#1d1740" },
];

export default function App() {
  const { state, connected, send } = useWorkspace();
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("cli");
  const [theme, setTheme] = useState(() => localStorage.getItem("archer.bg") ?? "deep");
  const [themeMenu, setThemeMenu] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [newProject, setNewProject] = useState("");

  const projects = state?.projects ?? [];
  const sessions = state?.sessions ?? [];
  const tasks = state?.tasks ?? [];
  const dots = state?.dots ?? [];

  // 项目兜底：当前项目失效时回落到第一个
  useEffect(() => {
    if (projects.length === 0) return;
    if (!currentProjectId || !projects.some((p) => p.id === currentProjectId)) {
      setCurrentProjectId(projects[0].id);
    }
  }, [projects, currentProjectId]);

  // CLI 模式会话懒创建（每个项目每种模式一个会话，切换不丢上下文）
  const cliSession = sessions.find((s) => s.projectId === currentProjectId && s.mode === "cli");
  useEffect(() => {
    if (state && currentProjectId && mode === "cli" && !cliSession) {
      send({ type: "session.create", projectId: currentProjectId, mode: "cli" });
    }
  }, [state, currentProjectId, mode, cliSession?.id, send]);

  const switchMode = (m: Mode) => {
    setMode(m);
    setSidebarOpen(false);
    if (cliSession) send({ type: "session.switch-mode", sessionId: cliSession.id, mode: m });
  };

  const applyTheme = (t: string) => {
    setTheme(t);
    localStorage.setItem("archer.bg", t);
    setThemeMenu(false);
  };

  const createProject = () => {
    if (!newProject.trim()) return;
    send({ type: "project.create", name: newProject.trim() });
    setNewProject("");
  };

  const project = projects.find((p) => p.id === currentProjectId);
  const running =
    !!cliSession &&
    cliSession.events.length > 0 &&
    !["done", "error"].includes(cliSession.events[cliSession.events.length - 1].kind);

  const createDot = (name: string | undefined, goal: string) =>
    currentProjectId && send({ type: "dot.create", projectId: currentProjectId, name, goal });

  const projectTasks = tasks.filter((t) => t.projectId === currentProjectId);
  const projectDots = dots.filter((d) => d.projectId === currentProjectId);
  const taskSessions = sessions.filter((s) => s.taskId && s.projectId === currentProjectId);

  return (
    <div className={`theme-${theme} flex h-full overflow-hidden transition-colors duration-500`}>
      {/* 侧边栏：项目 */}
      <aside
        className={`${sidebarOpen ? "fixed inset-y-0 left-0 z-40 flex" : "hidden md:flex"} w-60 shrink-0 flex-col border-r border-slate-800/60 bg-slate-950/70 backdrop-blur-xl`}
      >
        <div className="flex items-center justify-between px-4 py-4">
          <div>
            <div className="bg-gradient-to-r from-violet-300 via-fuchsia-300 to-pink-300 bg-clip-text text-lg font-bold tracking-tight text-transparent">
              ArcherCode
            </div>
            <div className="text-[11px] text-slate-500">vibe coding · 多端 · 多模式</div>
          </div>
          <button onClick={() => setSidebarOpen(false)} className="text-slate-500 hover:text-slate-200 md:hidden">
            ✕
          </button>
        </div>

        <div className="px-4 pb-2 text-[11px] font-medium uppercase tracking-wider text-slate-500">项目</div>
        <div className="flex gap-1 px-3 pb-2">
          <input
            className="min-w-0 flex-1 rounded border border-slate-800 bg-slate-900/80 px-2 py-1.5 text-xs text-slate-200 outline-none focus:border-violet-500"
            placeholder="新项目名"
            value={newProject}
            onChange={(e) => setNewProject(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && createProject()}
          />
          <button onClick={createProject} className="rounded bg-slate-800 px-2 text-xs text-slate-300 hover:bg-slate-700">
            +
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3">
          {projects.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                setCurrentProjectId(p.id);
                setSidebarOpen(false);
              }}
              className={`block w-full truncate rounded-lg px-3 py-2 text-left text-sm ${
                p.id === currentProjectId ? "bg-violet-500/15 text-violet-200" : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
              }`}
            >
              <span className="mr-2">📁</span>
              {p.name}
            </button>
          ))}
          {projects.length === 0 && <div className="px-3 py-2 text-xs text-slate-600">等待连接服务端…</div>}
        </nav>

        <div className="border-t border-slate-800/60 px-4 py-3 text-[11px] text-slate-600">
          <div className="flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-emerald-400" : "bg-amber-400"} dot-blink`} />
            {connected ? "已连接服务端" : "重连中…"}
          </div>
          <div className="mt-1.5 text-slate-700">github.com/hjh20081210/archercode</div>
        </div>
      </aside>

      {/* 主区域 */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-slate-800/60 bg-slate-950/40 px-3 py-2 backdrop-blur-md">
          <button onClick={() => setSidebarOpen(true)} className="rounded p-1.5 text-slate-400 hover:bg-slate-800 md:hidden">
            ☰
          </button>
          <div className="mr-2 min-w-0 truncate text-sm font-medium text-slate-300">
            {project?.name ?? <span className="text-slate-600">未选择项目</span>}
          </div>

          {/* 模式切换 */}
          <div className="flex flex-1 items-center gap-1 overflow-x-auto rounded-xl bg-slate-900/70 p-1">
            {MODES.map((m) => (
              <button
                key={m.id}
                onClick={() => switchMode(m.id)}
                title={m.hint}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${
                  mode === m.id
                    ? "bg-slate-700/80 text-white shadow"
                    : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-200"
                }`}
              >
                <span>{m.icon}</span>
                <span className="max-sm:hidden">{m.label}</span>
              </button>
            ))}
          </div>

          {/* 背景模式选择 */}
          <div className="relative shrink-0">
            <button
              onClick={() => setThemeMenu((v) => !v)}
              title="UI 背景模式"
              className="rounded-lg bg-slate-900/70 px-2.5 py-1.5 text-sm text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              🎨 背景
            </button>
            {themeMenu && (
              <div className="absolute right-0 z-30 mt-1.5 w-36 rounded-xl border border-slate-800 bg-slate-950/95 p-1.5 shadow-2xl backdrop-blur-xl">
                {THEMES.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => applyTheme(t.id)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm ${
                      theme === t.id ? "bg-violet-500/20 text-violet-200" : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                    }`}
                  >
                    <span className="h-3 w-3 rounded-full border border-white/20" style={{ background: t.swatch }} />
                    {t.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </header>

        {/* 当前模式视图 */}
        <div className="min-h-0 flex-1">
          {mode === "cli" &&
            (cliSession ? (
              <CliMode
                events={cliSession.events}
                running={running}
                onPrompt={(text) => send({ type: "agent.prompt", sessionId: cliSession.id, text })}
                onStop={() => send({ type: "agent.stop", sessionId: cliSession.id })}
              />
            ) : (
              <div className="flex h-full items-center justify-center text-slate-600">正在建立 CLI 会话…</div>
            ))}
          {mode === "ide" && <IdeMode />}
          {mode === "workflow" && currentProjectId && (
            <WorkflowMode
              projectId={currentProjectId}
              tasks={projectTasks}
              sessions={taskSessions.map((s) => ({ id: s.id, taskId: s.taskId, events: s.events }))}
              onMove={(taskId, status: TaskStatus) => send({ type: "task.move", taskId, status })}
              onRun={(title) => send({ type: "workflow.run", projectId: currentProjectId, title })}
            />
          )}
          {mode === "dots" && (
            <DotsMode
              dots={projectDots}
              onCreate={createDot}
              onFeedback={(dotId, text) => send({ type: "dot.feedback", dotId, text })}
              onToggle={(dotId, active) => send({ type: "dot.set-active", dotId, active })}
            />
          )}
        </div>
      </main>
    </div>
  );
}
