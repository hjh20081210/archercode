/**
 * 演示模式（静态托管用）：检测不到后端时，用客户端虚拟服务器模拟全套 API/WS。
 * 由 main.tsx 引导：先探测 /api/health（1.2s 超时）→ 失败则 install() 安装 fetch/WebSocket 拦截。
 */
import type { AgentEvent, ServerMessage, WorkspaceState } from "@archercode/shared";

export let isDemo = false;

// ---------- 虚拟状态 ----------
function seedState(): WorkspaceState {
  const now = Date.now();
  return {
    projects: [
      {
        id: "proj_demo",
        name: "ArcherCode 演示项目",
        repo: "hjh20081210/archercode",
        createdAt: now,
        workspace: { status: "ready", mode: "local", repo: "hjh20081210/archercode", clonedAt: now },
      },
    ],
    sessions: [],
    tasks: [
      { id: "task_demo1", projectId: "proj_demo", title: "重构 CLI 输入渲染", status: "done", comments: [{ id: "c1", author: "张三", text: "已合并，效果不错", ts: now - 3600e3 }] },
      { id: "task_demo2", projectId: "proj_demo", title: "补齐 IDE 快捷键", status: "review" },
      { id: "task_demo3", projectId: "proj_demo", title: "Dots 偏好记忆", status: "in_progress" },
    ],
    dots: [
      { id: "dot_demo", projectId: "proj_demo", name: "小弓", emoji: "🏹", goal: "守护演示项目的代码质量", status: "idle", memories: ["偏好小步提交", "重视测试"], activity: [], createdAt: now, lastActiveAt: now, active: false },
    ],
  };
}

let state: WorkspaceState = seedState();
const demoAuth = { token: "demo-owner-token", name: "演示管理员", role: "owner" as const };

type Broadcast = (msg: ServerMessage) => void;
let broadcast: Broadcast = () => undefined;

function broadcastState() {
  broadcast({ type: "state", state });
}
function agentEvent(sessionId: string, e: Omit<AgentEvent, "id" | "sessionId" | "ts">) {
  const ev = { id: `evt_${Math.random().toString(36).slice(2)}`, sessionId, ts: Date.now(), ...e };
  // 先落盘到会话（与真实服务端 appendAgentEvent 一致），避免随后的全量 state 覆盖事件
  const s = state.sessions.find((x) => x.id === sessionId);
  if (s && !s.events.some((x) => x.id === ev.id)) s.events.push(ev);
  broadcast({ type: "agent.event", event: ev });
  if (e.kind === "done") broadcast({ type: "notification", kind: "done", title: "任务完成", body: e.detail });
  broadcastState();
}

// ---------- 演示 Agent（模拟事件流，含通知） ----------
function runMockAgent(sessionId: string, prompt: string) {
  const topic = prompt.trim().slice(0, 40) || "任务";
  const steps = [
    { title: `分析需求：${topic}`, tool: "read_files", detail: "扫描相关源码与配置" },
    { title: "代码库全文检索", tool: "search_files", detail: "定位相关实现位置" },
    { title: "生成实现方案", tool: "think", detail: "拆解为可执行的改动点" },
    { title: "编写代码", tool: "write_file", detail: "最小改动实现目标" },
    { title: "运行测试校验", tool: "run_command", detail: "npm test / lint" },
    { title: "汇总 diff", tool: "report", detail: "输出变更摘要" },
  ];
  agentEvent(sessionId, { kind: "message", title: "▸ 用户目标", detail: prompt });
  agentEvent(sessionId, { kind: "phase", phase: "planning", title: "规划中…", meta: { adapter: "mock" } });
  steps.forEach((s, i) => agentEvent(sessionId, { kind: "plan-step", title: `${i + 1}. ${s.title}`, detail: s.detail, meta: { tool: s.tool } }));
  agentEvent(sessionId, { kind: "phase", phase: "acting", title: "执行中…", meta: { adapter: "mock" } });
  steps.forEach((s, i) =>
    setTimeout(() => agentEvent(sessionId, { kind: "tool", title: `⚙ ${s.tool}`, detail: s.detail }), 700 * (i + 1))
  );
  setTimeout(() => agentEvent(sessionId, { kind: "phase", phase: "reviewing", title: "审查与汇总" }), 700 * steps.length + 200);
  setTimeout(
    () =>
      agentEvent(sessionId, {
        kind: "diff",
        title: "变更摘要",
        detail: steps.map((s, i) => `+ step ${i + 1}: ${s.title}`).join("\n"),
      }),
    700 * steps.length + 500
  );
  setTimeout(
    () => agentEvent(sessionId, { kind: "done", phase: "done", title: "✅ 完成", detail: `围绕「${topic}」完成实现、测试与汇总（演示模式）。` }),
    700 * steps.length + 900
  );
}

// ---------- 消息处理 ----------
function handleClientMessage(msg: any) {
  switch (msg.type) {
    case "auth.app": {
      const ok = msg.token === demoAuth.token;
      broadcast({ type: "auth.state", name: ok ? demoAuth.name : null, role: ok ? "owner" : "viewer" });
      broadcastState();
      break;
    }
    case "presence.join":
      broadcast({
        type: "presence",
        users: [{ id: "peer_demo", name: msg.name?.trim() || "访客", role: "viewer" }],
      });
      break;
    case "session.create":
      state.sessions.push({ id: `sess_${Math.random().toString(36).slice(2)}`, projectId: msg.projectId, mode: msg.mode, taskId: msg.taskId, createdAt: Date.now(), events: [] });
      broadcastState();
      break;
    case "agent.prompt": {
      const s = state.sessions.find((x) => x.id === msg.sessionId);
      if (s) {
        if (msg.modelId) s.modelId = msg.modelId;
        runMockAgent(s.id, msg.text);
      }
      break;
    }
    case "project.create":
      state.projects.push({ id: `proj_${Math.random().toString(36).slice(2)}`, name: msg.name, repo: msg.repo, createdAt: Date.now() });
      broadcastState();
      break;
    case "task.create":
      state.tasks.push({ id: `task_${Math.random().toString(36).slice(2)}`, projectId: msg.projectId, title: msg.title, status: "todo" });
      broadcastState();
      break;
    case "task.move": {
      const t = state.tasks.find((x) => x.id === msg.taskId);
      if (t) t.status = msg.status;
      broadcastState();
      break;
    }
    case "workflow.run": {
      const s = { id: `sess_${Math.random().toString(36).slice(2)}`, projectId: msg.projectId, mode: "workflow" as const, createdAt: Date.now(), events: [] };
      state.sessions.push(s);
      state.tasks.push({ id: `task_${Math.random().toString(36).slice(2)}`, projectId: msg.projectId, title: msg.title, status: "in_progress", sessionId: s.id });
      broadcastState();
      runMockAgent(s.id, msg.title);
      break;
    }
    case "task.comment": {
      const t = state.tasks.find((x) => x.id === msg.taskId);
      if (t) (t.comments ??= []).push({ id: `c_${Math.random().toString(36).slice(2)}`, author: "演示用户", text: msg.text.slice(0, 500), ts: Date.now() });
      broadcastState();
      break;
    }
    case "dot.create":
      state.dots.push({ id: `dot_${Math.random().toString(36).slice(2)}`, projectId: msg.projectId, name: msg.name ?? "Dot", emoji: "✨", goal: msg.goal, status: "idle", memories: [], activity: [], createdAt: Date.now(), lastActiveAt: Date.now(), active: true });
      broadcastState();
      break;
    case "dot.feedback": {
      const d = state.dots.find((x) => x.id === msg.dotId);
      if (d) d.activity.push({ id: `de_${Math.random().toString(36).slice(2)}`, kind: "feedback", text: msg.text, ts: Date.now() });
      broadcastState();
      break;
    }
    case "dot.set-active": {
      const d = state.dots.find((x) => x.id === msg.dotId);
      if (d) {
        d.active = msg.active;
        d.status = msg.active ? "thinking" : "idle";
      }
      broadcastState();
      break;
    }
    case "terminal.open":
      setTimeout(() => broadcast({ type: "terminal.opened", terminalId: "term_demo" } as any), 200);
      break;
    case "terminal.input": {
      const cmd = msg.data.trim();
      if (cmd) {
        broadcast({ type: "terminal.output", terminalId: msg.terminalId, data: `${cmd}\n` });
        const out =
          cmd === "ls" || cmd.startsWith("ls ")
            ? "README.md\napps/\npackages/\npackage.json\n"
            : cmd.startsWith("echo ")
              ? cmd.slice(5).replace(/"/g, "") + "\n"
              : cmd.startsWith("git ")
                ? "On branch main\nnothing to commit, working tree clean\n"
                : "(演示模式：命令输出为模拟) \n";
        setTimeout(() => broadcast({ type: "terminal.output", terminalId: msg.terminalId, data: out + "\n演示项目 $ " }), 250);
      }
      break;
    }
    case "terminal.close":
    case "agent.stop":
    default:
      break;
  }
}

// ---------- fetch / WebSocket 拦截 ----------
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

async function handleFetch(url: string, init?: RequestInit): Promise<Response> {
  const path = url.replace(/^https?:\/\/[^/]+/, "");
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (path === "/api/health") return json({ ok: true, demo: true, adapter: "mock", sandbox: "local" });
  if (path === "/api/auth/config") return json({ oauth: false, user: null });
  if (path === "/api/auth/app") {
    if (body.token === demoAuth.token) return json({ name: demoAuth.name, role: "owner" });
    return json({ error: "凭证无效（演示模式请用 demo-owner-token）" }, 401);
  }
  if (path === "/api/models")
    return json({
      providers: [],
      selectable: [
        { id: "mock", name: "Mock（模拟）", type: "mock", model: "mock" },
        { id: "local", name: "Local（无需 API）", type: "local", model: "local" },
      ],
    });
  if (path.startsWith("/api/models/") && path.endsWith("/test")) return json({ ok: true, detail: "演示模式：模拟连通成功" });
  if (path.startsWith("/api/models/")) return json({ ok: true });
  if (path === "/api/github/info") return json({ fullName: "hjh20081210/archercode", description: "Vibe Coding 工作流平台", stars: 12, defaultBranch: "main", pushedAt: null, url: "https://github.com/hjh20081210/archercode", private: false });
  if (path === "/api/github/repos")
    return json({
      authenticated: false,
      repos: [
        { fullName: "hjh20081210/archercode", private: false, stars: 12, pushedAt: "" },
        { fullName: "hjh20081210/codenow", private: true, stars: 3, pushedAt: "" },
      ],
    });
  if (path.match(/\/api\/projects\/[^/]+\/workspace/)) {
    if (init?.method === "POST") {
      const p = state.projects[0];
      if (p) {
        p.workspace = { status: "ready", mode: "local", repo: p.repo, clonedAt: Date.now() };
        broadcastState();
      }
      return json({ workspace: { status: "ready", mode: "local" }, sandbox: "local" });
    }
    return json({ workspace: { status: "ready", mode: "local", dir: "/demo/workspace" }, sandbox: "local" });
  }
  if (path.match(/\/api\/projects\/[^/]+\/repo/) && init?.method === "POST") {
    const p = state.projects[0];
    if (p) p.repo = body.repo;
    broadcastState();
    return json({ ok: true });
  }
  if (path.match(/\/api\/tasks\/[^/]+\/pr/))
    return json({ url: "https://github.com/hjh20081210/archercode/pull/1", number: 1, branch: "archercode/demo" });
  if (path === "/api/metrics")
    return json({ byUser: { 演示管理员: { prompts: 5, approvals: 2, comments: 3, terminals: 2, prs: 1, lastActive: Date.now() } }, toolCalls: 12, modelCalls: { Mock: 8 }, tokensIn: 0, tokensOut: 0 });
  if (path === "/api/users") return json({ users: [{ id: "u1", name: "演示管理员", role: "owner", createdAt: Date.now() }] });
  if (path.startsWith("/api/users")) return json({ ok: true });
  return json({ ok: true, demo: true });
}

class DemoWebSocket {
  static OPEN = 1;
  readyState = 0;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;

  constructor(_url: string) {
    broadcast = (msg) => {
      this.onmessage?.({ data: JSON.stringify(msg) } as MessageEvent);
    };
    setTimeout(() => {
      this.readyState = 1;
      this.onopen?.(new Event("open"));
      broadcastState();
    }, 60);
  }
  send(raw: string): void {
    try {
      handleClientMessage(JSON.parse(raw));
    } catch {
      this.onmessage?.({ data: JSON.stringify({ type: "error", message: "demo handler error" }) } as MessageEvent);
    }
  }
  close(): void {
    this.readyState = 3;
    this.onclose?.(new CloseEvent("close"));
  }
}

export function installDemo(): void {
  isDemo = true;
  const realFetch = window.fetch.bind(window);
  window.fetch = ((input: any, init?: any) => {
    const url = typeof input === "string" ? input : input?.url ?? "";
    if (typeof url === "string" && url.startsWith("/api/")) return handleFetch(url, init);
    return realFetch(input, init);
  }) as typeof fetch;
  (window as any).WebSocket = DemoWebSocket;
}
