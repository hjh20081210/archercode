import { useEffect, useState } from "react";
import type { Mode, TaskStatus } from "@archercode/shared";
import { useWorkspace } from "./lib/ws";
import { api } from "./lib/api";
import { GitHubModal } from "./components/GitHubModal";
import { SettingsModal } from "./components/SettingsModal";
import { AuthModal } from "./components/AuthModal";
import type { Role } from "@archercode/shared";
import { CliMode } from "./modes/CliMode";
import { IdeMode } from "./modes/IdeMode";
import { WorkflowMode } from "./modes/WorkflowMode";
import { DotsMode } from "./modes/DotsMode";

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "cli", label: "CLI", hint: "终端 Agent · Plan/Act 循环" },
  { id: "ide", label: "IDE", hint: "云端 VS Code · code-server" },
  { id: "workflow", label: "Workflow", hint: "任务看板 · 一键派发给 Agent" },
  { id: "dots", label: "Dots", hint: "常驻自主 Agent · always-on" },
];

const THEMES = [
  { id: "paper", label: "暖白", swatch: "#faf9f5", icon: "☀" },
  { id: "night", label: "暖夜", swatch: "#262624", icon: "☾" },
  { id: "ink", label: "墨黑", swatch: "#101014", icon: "◐" },
];

function Icon({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  projects: "M4 6h16M4 12h10M4 18h7",
  github: "M6 4v12m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm12-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 6a9 9 0 0 1-9 9",
  settings: "M4 7h9m4 0h3M4 12h3m5 0h8M4 17h11m4 0h1",
};

export default function App() {
  const { state, connected, send, onEvent } = useWorkspace();
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("cli");
  const [theme, setTheme] = useState(() => localStorage.getItem("archer.theme") ?? "paper");
  const [themeMenu, setThemeMenu] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newProject, setNewProject] = useState("");
  const [newRepo, setNewRepo] = useState("");
  const [user, setUser] = useState<string | null>(null);
  const [ghOpen, setGhOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [peers, setPeers] = useState<{ id: string; name: string }[]>([]);
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const [me, setMe] = useState<{ name: string | null; role: Role }>(() => ({
    name: localStorage.getItem("archer.app.name") ?? null,
    role: localStorage.getItem("archer.app.token") ? "dev" : "viewer",
  }));
  const [authOpen, setAuthOpen] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; kind: string; title: string; body?: string }[]>([]);
  const canOperate = me.role !== "viewer";

  useEffect(() => {
    api<{ user: string | null }>("/api/auth/config").then((c) => setUser(c.user)).catch(() => undefined);
    api<{ selectable: { id: string; name: string }[] }>("/api/models")
      .then((r) => setModels(r.selectable ?? []))
      .catch(() => undefined);
    api<{ name: string | null; role: Role }>("/api/auth/app")
      .then((r) => setMe(r))
      .catch(() => undefined);
  }, []);

  useEffect(
    () => {
      const unsub = onEvent((msg) => {
        if (msg.type === "presence") setPeers(msg.users);
        if (msg.type === "auth.state") setMe({ name: msg.name, role: msg.role });
        if (msg.type === "notification") {
          const t = { id: Date.now() + Math.random(), kind: msg.kind, title: msg.title, body: msg.body };
          setToasts((prev) => [...prev.slice(-3), t]);
          setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== t.id)), 6000);
          if ("Notification" in window && Notification.permission === "granted") {
            try {
              new Notification(`ArcherCode · ${msg.title}`, { body: msg.body ?? "" });
            } catch {
              /* ignore */
            }
          }
        }
      });
      return () => {
        unsub();
      };
    },
    [onEvent]
  );
  // WS 连接后：先认证（升级角色），再加入在线列表
  useEffect(() => {
    if (!connected) return;
    const token = localStorage.getItem("archer.app.token");
    const name = localStorage.getItem("archer.app.name") ?? "";
    if (token) send({ type: "auth.app", name, token });
    send({ type: "presence.join", name: me.name ?? user ?? `访客-${Math.floor(Math.random() * 90 + 10)}` });
  }, [connected, me.name, me.role, user, send]);

  const projects = state?.projects ?? [];
  const sessions = state?.sessions ?? [];
  const tasks = state?.tasks ?? [];
  const dots = state?.dots ?? [];

  useEffect(() => {
    if (projects.length === 0) return;
    if (!currentProjectId || !projects.some((p) => p.id === currentProjectId)) {
      setCurrentProjectId(projects[0].id);
    }
  }, [projects, currentProjectId]);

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
    localStorage.setItem("archer.theme", t);
    setThemeMenu(false);
  };

  const createProject = () => {
    if (!newProject.trim()) return;
    send({ type: "project.create", name: newProject.trim(), repo: newRepo.trim() || undefined });
    setNewProject("");
    setNewRepo("");
    setCreating(false);
  };

  const project = projects.find((p) => p.id === currentProjectId);
  const running =
    !!cliSession &&
    cliSession.events.length > 0 &&
    !["done", "error"].includes(cliSession.events[cliSession.events.length - 1].kind);

  const projectTasks = tasks.filter((t) => t.projectId === currentProjectId);
  const projectDots = dots.filter((d) => d.projectId === currentProjectId);
  const taskSessions = sessions.filter((s) => s.taskId && s.projectId === currentProjectId);
  const themeMeta = THEMES.find((t) => t.id === theme) ?? THEMES[0];

  return (
    <div className={`app-shell theme-${theme}`}>
      {/* 图标导航栏 */}
      <nav className="rail">
        <div className="brand-glyph">A</div>
        <button className="rail-btn active" title="项目"><Icon d={ICONS.projects} /></button>
        <button className="rail-btn" title={me.role === "owner" ? "模型、用户与设置" : me.role === "dev" ? "模型与设置" : "登录后可配置"} onClick={() => setSettingsOpen(true)}><Icon d={ICONS.settings} /></button>
        <div className="rail-spacer" />
        <button className="rail-avatar" style={{ cursor: "pointer" }} title={`身份：${me.name ?? "未登录（只读）"} · 点击切换账号`} onClick={() => setAuthOpen(true)}>
          {me.name ? me.name[0]?.toUpperCase() : "?"}
        </button>
        <button className="rail-btn" title="GitHub 连接" onClick={() => setGhOpen(true)}><Icon d={ICONS.github} /></button>
      </nav>

      {/* 项目侧栏 */}
      <aside className={`sidebar ${sidebarOpen ? "" : "hidden-mobile"}`}>
        <div className="side-head">
          <span className="side-label">项目</span>
          <button className="side-new" title="新建项目" onClick={() => setCreating((v) => !v)}>＋</button>
        </div>

        {creating && (
          <div className="flex flex-col gap-1.5 px-3 pb-2">
            <input
              className="input"
              autoFocus
              placeholder="项目名称"
              value={newProject}
              onChange={(e) => setNewProject(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && createProject()}
            />
            <input
              className="input"
              placeholder="GitHub 仓库（可选）hjh20081210/archercode"
              value={newRepo}
              onChange={(e) => setNewRepo(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && createProject()}
            />
            <button onClick={createProject} className="btn btn-ink btn-sm">创建项目</button>
          </div>
        )}

        <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
          {projects.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                setCurrentProjectId(p.id);
                setSidebarOpen(false);
              }}
              className={`side-item ${p.id === currentProjectId ? "active" : ""}`}
            >
              <span className="dot" />
              <span className="flex min-w-0 flex-col">
                <span className="side-name">{p.name}</span>
                {p.repo && <span className="side-repo">{p.repo}</span>}
              </span>
            </button>
          ))}
          {projects.length === 0 && (
            <div className="px-3 py-2 text-xs text-[var(--text-3)]">等待连接服务端…</div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-[var(--line)] px-4 py-3 text-[11px] text-[var(--text-3)]">
          <span className={`status-dot ${connected ? "on" : "off"} dot-blink`} />
          {connected ? "已连接" : "重连中…"}
        </div>
      </aside>

      {/* 主区域 */}
      <main className="main">
        <header className="topbar">
          <button className="icon-btn mobile-only" onClick={() => setSidebarOpen(true)}>☰</button>

          <div className="title-block">
            <h1 className="title">{project?.name ?? ""}</h1>
            {project?.repo && (
              <a className="repo-link" href={`https://github.com/${project.repo}`} target="_blank" rel="noreferrer">
                ↗ {project.repo}
              </a>
            )}
          </div>

          <div className="flex-1" />

          {/* 模式切换 */}
          <div className="segmented">
            {MODES.map((m) => (
              <button key={m.id} onClick={() => switchMode(m.id)} title={m.hint} className={`seg-btn ${mode === m.id ? "active" : ""}`}>
                <span className="max-sm:hidden">{m.label}</span>
                <span className="sm:hidden">{m.label.slice(0, 3)}</span>
              </button>
            ))}
          </div>

          <div className="flex-1" />

          {/* 协作：在线头像 */}
          {peers.length > 0 && (
            <div className="flex items-center -space-x-1.5">
              {peers.slice(0, 4).map((p) => (
                <span key={p.id} className="peer-avatar" title={p.name}>{p.name[0]?.toUpperCase()}</span>
              ))}
              {peers.length > 4 && <span className="peer-avatar">+{peers.length - 4}</span>}
            </div>
          )}

          {/* 外观 */}
          <div className="relative">
            <button
              className="icon-btn"
              title="界面外观"
              onClick={() => setThemeMenu((v) => !v)}
            >
              {themeMeta.icon}
            </button>
            {themeMenu && (
              <div className="pop">
                {THEMES.map((t) => (
                  <button key={t.id} onClick={() => applyTheme(t.id)} className={`pop-item ${theme === t.id ? "active" : ""}`}>
                    <span className="swatch" style={{ background: t.swatch }} />
                    <span className="flex-1 text-left">{t.label}</span>
                    <span className="muted text-xs">{t.icon}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </header>

        {/* 模式视图 */}
        <div className="content">
          {mode === "cli" &&
            (cliSession ? (
              <div className="content-pad">
                <CliMode
                  projectId={currentProjectId!}
                  events={cliSession.events}
                  running={running}
                  models={models}
                  currentModelId={cliSession.modelId}
                  onPrompt={(text, modelId) =>
                    send({ type: "agent.prompt", sessionId: cliSession.id, text, modelId: modelId || undefined })
                  }
                  onStop={() => send({ type: "agent.stop", sessionId: cliSession.id })}
                  canOperate={canOperate}
                  onApprove={(toolCallId, approve) => send({ type: "agent.approve", sessionId: cliSession.id, toolCallId, approve })}
                />
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-[var(--text-3)]">正在建立 CLI 会话…</div>
            ))}
          {mode === "ide" && project && <IdeMode project={project} canOperate={canOperate} />}
          {mode === "ide" && !project && (
            <div className="flex h-full items-center justify-center text-[var(--text-3)]">先选择或创建一个项目</div>
          )}
          {mode === "workflow" && currentProjectId && (
            <div className="content-pad">
              <WorkflowMode
                projectId={currentProjectId}
                repo={project?.repo}
                canOperate={canOperate}
                myName={me.name}
                tasks={projectTasks}
                sessions={taskSessions.map((s) => ({ id: s.id, taskId: s.taskId, events: s.events }))}
                onMove={(taskId, status: TaskStatus) => send({ type: "task.move", taskId, status })}
                onRun={(title) => send({ type: "workflow.run", projectId: currentProjectId, title })}
                onComment={(taskId, text) => send({ type: "task.comment", taskId, text })}
              />
            </div>
          )}
          {mode === "dots" && (
            <div className="content-pad">
              <DotsMode
                dots={projectDots}
                canOperate={canOperate}
                onCreate={(name, goal) => send({ type: "dot.create", projectId: currentProjectId!, name, goal })}
                onFeedback={(dotId, text) => send({ type: "dot.feedback", dotId, text })}
                onToggle={(dotId, active) => send({ type: "dot.set-active", dotId, active })}
              />
            </div>
          )}
        </div>
      </main>

      {/* 应用内通知 */}
      <div className="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}>
            <div className="text-[12.5px] font-medium">{t.title}</div>
            {t.body && <div className="mt-0.5 line-clamp-2 text-[11px] text-[var(--text-2)]">{t.body}</div>}
          </div>
        ))}
      </div>

      <GitHubModal open={ghOpen} onClose={() => setGhOpen(false)} user={user} onUserChange={setUser} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} me={me} onAuthChange={setMe} />
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} me={me} onAuthChange={setMe} />
    </div>
  );
}
