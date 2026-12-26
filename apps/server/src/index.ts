/**
 * ArcherCode 服务端入口
 *  - REST: /api/health
 *  - WS  : /ws  （协议见 packages/shared）
 */
import "dotenv/config";
import Fastify from "fastify";
import { WebSocketServer, WebSocket } from "ws";
import type http from "node:http";
import type {
  AgentEvent,
  ClientMessage,
  DotEvent,
  ServerMessage,
  WorkspaceState,
} from "@archercode/shared";
import { approveToolCall, getAdapter, runPrompt, stopRun } from "./agent.js";
import { applyFeedback, createDot, ensureDemoDot, startDotsRuntime } from "./dots.js";
import { registerGithubRoutes } from "./github.js";
import { registerAuthRoutes, getAuth } from "./auth.js";
import { registerSandboxRoutes, sandboxMode } from "./sandbox.js";
import { registerPrRoutes } from "./pr.js";
import { registerModelRoutes, loadModels } from "./models.js";
import { registerAppAuthRoutes, loadUsers, verifyAppUser, can } from "./appauth.js";
import type { Role } from "@archercode/shared";
import { registerMetricRoutes, loadMetrics, recordUser } from "./metrics.js";
import { TerminalManager } from "./terminal.js";
import { findDot, findSession, findTask, genId, getState, loadState, saveState } from "./store.js";

const PORT = Number(process.env.PORT ?? 8080);

const app = Fastify({ logger: { level: "warn" } });

app.get("/api/health", async () => ({
  ok: true,
  adapter: getAdapter(),
  projects: getState().projects.length,
  dots: getState().dots.length,
  sandbox: sandboxMode(),
  user: getAuth()?.login ?? null,
}));

const server = app.server as http.Server;
const wss = new WebSocketServer({ server, path: "/ws" });

const clients = new Set<WebSocket>();

function send(ws: WebSocket, msg: ServerMessage) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(msg: ServerMessage, except?: WebSocket) {
  for (const ws of clients) {
    if (ws !== except) send(ws, msg);
  }
}

function broadcastAgentEvent(e: AgentEvent) {
  broadcast({ type: "agent.event", event: e });
  // 推送通知：审批请求 / 任务完成 / 失败
  if (e.kind === "approval") {
    broadcast({ type: "notification", kind: "approval", title: "请求审批", body: e.title });
  } else if (e.kind === "done") {
    broadcast({ type: "notification", kind: "done", title: "任务完成", body: e.detail ?? e.title });
  } else if (e.kind === "error" && e.title && !e.title.includes("已停止")) {
    broadcast({ type: "notification", kind: "error", title: "执行出错", body: e.detail ?? e.title });
  }
  // Workflow 联动：任务绑定的会话完成 → 自动流转到「待审」
  if (e.kind === "done" || e.kind === "error") {
    const s = findSession(e.sessionId);
    const task = s?.taskId ? findTask(s.taskId) : undefined;
    if (task && task.status === "in_progress") {
      task.status = e.kind === "done" ? "review" : "todo";
      saveState();
      broadcast({ type: "state", state: getState() });
    }
  }
}

function broadcastDotEvent(dotId: string, e: DotEvent) {
  broadcast({ type: "dot.event", dotId, event: e });
}

// 真终端：输出广播到所有端（多端可同屏）
const terminals = new TerminalManager(
  (id, data) => broadcast({ type: "terminal.output", terminalId: id, data }),
  (id, code) => broadcast({ type: "terminal.exit", terminalId: id, code })
);
// 实时在线状态（协作，含角色）
const presence = new Map<WebSocket, { id: string; name: string }>();
const presenceList = () =>
  [...presence.entries()].map(([ws, { id, name }]) => ({ id, name, role: connRole.get(ws) ?? "viewer" }));
const broadcastPresence = () => broadcast({ type: "presence", users: presenceList() });

// 角色权限：连接默认 viewer，auth.app 升级
const connRole = new Map<WebSocket, Role>();
const connUser = new Map<WebSocket, string>();
const WS_MIN_ROLE: Partial<Record<string, Role>> = {
  "project.create": "dev",
  "session.create": "dev",
  "session.switch-mode": "dev",
  "agent.prompt": "dev",
  "agent.stop": "dev",
  "agent.approve": "dev",
  "task.comment": "dev",
  "task.move": "dev",
  "workflow.run": "dev",
  "dot.create": "dev",
  "dot.feedback": "dev",
  "dot.set-active": "dev",
  "terminal.open": "dev",
  "terminal.input": "dev",
  "terminal.resize": "dev",
  "terminal.close": "dev",
};
// 共享终端输入指示节流
const typingLast = new Map<WebSocket, number>();

function snapshot(): ServerMessage {
  return { type: "state", state: getState() };
}

loadState();

async function handleMessage(msg: ClientMessage, ws?: WebSocket): Promise<void> {
  const state = getState();
  // 权限门控（viewer 只读）
  const minRole = WS_MIN_ROLE[msg.type];
  if (minRole) {
    const role = (ws && connRole.get(ws)) || "viewer";
    if (!can(role, minRole)) {
      if (ws) send(ws, { type: "error", message: `需要 ${minRole} 权限（当前只读，请登录成员账号）` });
      return;
    }
  }
  switch (msg.type) {
    case "auth.app": {
      if (!ws) break;
      const user = verifyAppUser(msg.name ?? "", msg.token ?? "");
      if (!user) {
        send(ws, { type: "error", message: "凭证无效" });
        break;
      }
      connRole.set(ws, user.role);
      connUser.set(ws, user.name);
      send(ws, { type: "auth.state", name: user.name, role: user.role });
      const prev = presence.get(ws);
      presence.set(ws, { id: prev?.id ?? genId("peer"), name: user.name });
      broadcastPresence();
      // 登录后补发全量状态：客户端此前被门控拒绝的操作（如建会话）可重试
      broadcast({ type: "state", state: getState() });
      break;
    }
    case "project.create": {
      const project = {
        id: genId("proj"),
        name: msg.name.trim() || "未命名项目",
        repo: msg.repo?.trim() || undefined,
        createdAt: Date.now(),
      };
      state.projects.push(project);
      ensureDemoDot(project);
      saveState();
      break;
    }
    case "session.create": {
      state.sessions.push({
        id: genId("sess"),
        projectId: msg.projectId,
        mode: msg.mode,
        taskId: msg.taskId,
        createdAt: Date.now(),
        events: [],
      });
      saveState();
      break;
    }
    case "session.switch-mode": {
      const s = findSession(msg.sessionId);
      if (s) {
        s.mode = msg.mode;
        saveState();
      }
      break;
    }
    case "agent.prompt": {
      const s = findSession(msg.sessionId);
      if (s && msg.text.trim()) {
        if (msg.modelId !== undefined) {
          s.modelId = msg.modelId || undefined;
          saveState();
        }
        recordUser(ws && connUser.get(ws), "prompts");
        runPrompt(s, msg.text, broadcastAgentEvent);
      }
      break;
    }
    case "presence.join": {
      if (ws) {
        const prev = presence.get(ws);
        presence.set(ws, { id: prev?.id ?? genId("peer"), name: msg.name.trim().slice(0, 24) || "访客" });
        broadcastPresence();
      }
      break;
    }
    case "task.comment": {
      const t = findTask(msg.taskId);
      if (t && msg.text.trim()) {
        const author = (ws && presence.get(ws)?.name) || getAuth()?.login || "访客";
        (t.comments ??= []).push({ id: genId("cmt"), author, text: msg.text.trim().slice(0, 500), ts: Date.now() });
        recordUser(author, "comments");
        saveState();
      }
      break;
    }
    case "agent.stop": {
      stopRun(msg.sessionId);
      break;
    }
    case "agent.approve": {
      approveToolCall(msg.toolCallId, msg.approve);
      recordUser(ws && connUser.get(ws), "approvals");
      break;
    }
    case "terminal.open": {
      const id = await terminals.open(msg.projectId, msg.name ?? "main", msg.cols ?? 90, msg.rows ?? 28);
      if (id && ws) {
        recordUser(connUser.get(ws), "terminals");
        send(ws, { type: "terminal.opened", terminalId: id });
      } else if (ws) {
        send(ws, { type: "error", message: "workspace not ready" });
      }
      break;
    }
    case "terminal.input": {
      terminals.write(msg.terminalId, msg.data);
      if (ws) {
        const now = Date.now();
        const last = typingLast.get(ws) ?? 0;
        if (now - last > 1200) {
          typingLast.set(ws, now);
          const name = connUser.get(ws) || presence.get(ws)?.name || "有人";
          broadcast({ type: "terminal.typing", terminalId: msg.terminalId, name });
        }
      }
      break;
    }
    case "terminal.resize": {
      terminals.resize(msg.terminalId, msg.cols, msg.rows);
      break;
    }
    case "terminal.close": {
      terminals.close(msg.terminalId);
      break;
    }
    case "task.create": {
      state.tasks.push({
        id: genId("task"),
        projectId: msg.projectId,
        title: msg.title.trim() || "新任务",
        status: "todo",
      });
      saveState();
      break;
    }
    case "workflow.run": {
      // 一键派发：创建任务 → 创建会话（绑定 taskId）→ 启动 Agent
      const task = {
        id: genId("task"),
        projectId: msg.projectId,
        title: msg.title.trim() || "新任务",
        status: "in_progress" as const,
      };
      state.tasks.push(task);
      const session = {
        id: genId("sess"),
        projectId: msg.projectId,
        mode: "workflow" as const,
        taskId: task.id,
        createdAt: Date.now(),
        events: [],
      };
      state.sessions.push(session);
      saveState();
      runPrompt(session, `交付任务：${task.title}`, broadcastAgentEvent);
      break;
    }
    case "task.move": {
      const t = findTask(msg.taskId);
      if (t) {
        t.status = msg.status;
        saveState();
      }
      break;
    }
    case "dot.create": {
      createDot(msg.projectId, msg.name, msg.goal);
      saveState();
      break;
    }
    case "dot.feedback": {
      const d = findDot(msg.dotId);
      if (d && msg.text.trim()) applyFeedback(d, msg.text);
      break;
    }
    case "dot.set-active": {
      const d = findDot(msg.dotId);
      if (d) {
        d.active = msg.active;
        d.status = msg.active ? "thinking" : "idle";
        saveState();
      }
      break;
    }
  }
}

wss.on("connection", (ws) => {
  clients.add(ws);
  send(ws, snapshot());
  send(ws, { type: "presence", users: presenceList() });

  ws.on("message", (raw) => {
    void (async () => {
      try {
        const msg = JSON.parse(String(raw)) as ClientMessage;
        await handleMessage(msg, ws);
        // 状态变更后向所有客户端广播最新快照（v0.1 简化：全量快照）
        broadcast({ type: "state", state: getState() });
      } catch (err) {
        console.error("[ws] bad message:", err);
        send(ws, { type: "error", message: "invalid message" });
      }
    })();
  });

  ws.on("close", () => {
    clients.delete(ws);
    presence.delete(ws);
    connRole.delete(ws);
    connUser.delete(ws);
    typingLast.delete(ws);
    broadcastPresence();
  });
  ws.on("error", () => clients.delete(ws));
});

// REST 变更（绑定仓库、工作区编排）后向所有客户端同步状态
const broadcastState = () => broadcast({ type: "state", state: getState() });
registerAuthRoutes(app);
registerGithubRoutes(app, broadcastState);
registerSandboxRoutes(app, broadcastState);
registerPrRoutes(app, broadcastState);
registerModelRoutes(app);
loadModels();
registerAppAuthRoutes(app);
loadUsers();
registerMetricRoutes(app);
loadMetrics();

// Dots 心跳
startDotsRuntime(broadcastDotEvent);

// 首次启动：预置一个演示项目
if (getState().projects.length === 0) {
  handleMessage({ type: "project.create", name: "My First Project" });
}

app
  .listen({ port: PORT, host: "0.0.0.0" })
  .then(() => {
    console.log(`ArcherCode server: http://localhost:${PORT}  (adapter: ${getAdapter()})`);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
