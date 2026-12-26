export type Mode = "cli" | "ide" | "workflow" | "dots";

export type AgentPhase = "planning" | "acting" | "reviewing" | "done" | "error";

export type AgentEventKind =
  | "phase"
  | "plan-step"
  | "tool"
  | "message"
  | "diff"
  | "approval"
  | "done"
  | "error";

export interface AgentEvent {
  id: string;
  sessionId: string;
  ts: number;
  kind: AgentEventKind;
  phase?: AgentPhase;
  title?: string;
  detail?: string;
  meta?: Record<string, unknown>;
}

export type TaskStatus = "todo" | "in_progress" | "review" | "done";

export interface TaskComment {
  id: string;
  author: string;
  text: string;
  ts: number;
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  status: TaskStatus;
  sessionId?: string;
  /** 自动创建 PR 后回填 */
  prUrl?: string;
  prNumber?: number;
  branch?: string;
  comments?: TaskComment[];
}

/** BYOK 模型提供方配置 */
export interface ModelProvider {
  id: string;
  name: string;
  type: "openai-compatible" | "anthropic" | "local" | "mock";
  baseUrl?: string;
  model: string;
  /** 仅服务端使用；接口返回时脱敏 */
  apiKey?: string;
  createdAt: number;
}

export type Role = "viewer" | "dev" | "owner";

export interface PresenceUser {
  id: string;
  name: string;
  role?: Role;
}

export interface AppUserMasked {
  id: string;
  name: string;
  role: Role;
  createdAt: number;
}

export type DotStatus = "idle" | "thinking" | "working" | "blocked" | "celebrating";

export interface DotEvent {
  id: string;
  ts: number;
  kind: "thought" | "action" | "progress" | "blocked" | "milestone" | "feedback";
  text: string;
}

export interface Dot {
  id: string;
  projectId: string;
  name: string;
  emoji: string;
  goal: string;
  status: DotStatus;
  active: boolean;
  createdAt: number;
  lastActiveAt: number;
  memories: string[];
  activity: DotEvent[];
}

export interface WorkspaceInfo {
  status: "none" | "creating" | "ready" | "error";
  mode?: "docker" | "local";
  dir?: string;
  container?: string;
  codeServerUrl?: string;
  repo?: string;
  clonedAt?: number;
  error?: string;
}

export interface Project {
  id: string;
  name: string;
  repo?: string;
  createdAt: number;
  workspace?: WorkspaceInfo;
}

export interface Session {
  id: string;
  projectId: string;
  mode: Mode;
  taskId?: string;
  /** 本会话选用的 BYOK 模型（空 = 服务端默认） */
  modelId?: string;
  createdAt: number;
  events: AgentEvent[];
}

export interface WorkspaceState {
  projects: Project[];
  sessions: Session[];
  tasks: Task[];
  dots: Dot[];
}

export type ClientMessage =
  | { type: "project.create"; name: string; repo?: string }
  | { type: "session.create"; projectId: string; mode: Mode; taskId?: string }
  | { type: "session.switch-mode"; sessionId: string; mode: Mode }
  | { type: "agent.prompt"; sessionId: string; text: string; modelId?: string }
  | { type: "agent.stop"; sessionId: string }
  | { type: "agent.approve"; sessionId: string; toolCallId: string; approve: boolean }
  | { type: "auth.app"; name: string; token: string }
  | { type: "presence.join"; name: string }
  | { type: "task.comment"; taskId: string; text: string }
  | { type: "terminal.open"; projectId: string; name?: string; cols?: number; rows?: number }
  | { type: "terminal.input"; terminalId: string; data: string }
  | { type: "terminal.resize"; terminalId: string; cols: number; rows: number }
  | { type: "terminal.close"; terminalId: string }
  | { type: "task.create"; projectId: string; title: string }
  | { type: "task.move"; taskId: string; status: TaskStatus }
  | { type: "workflow.run"; projectId: string; title: string }
  | { type: "dot.create"; projectId: string; name?: string; goal: string }
  | { type: "dot.feedback"; dotId: string; text: string }
  | { type: "dot.set-active"; dotId: string; active: boolean };

export type ServerMessage =
  | { type: "state"; state: WorkspaceState }
  | { type: "agent.event"; event: AgentEvent }
  | { type: "dot.event"; dotId: string; event: DotEvent }
  | { type: "terminal.opened"; terminalId: string }
  | { type: "terminal.output"; terminalId: string; data: string }
  | { type: "terminal.exit"; terminalId: string; code: number }
  | { type: "terminal.typing"; terminalId: string; name: string }
  | { type: "auth.state"; name: string | null; role: Role; token?: string }
  | { type: "presence"; users: PresenceUser[] }
  | { type: "notification"; kind: "approval" | "done" | "error"; title: string; body?: string }
  | { type: "error"; message: string };

export const MODE_LABELS: Record<Mode, string> = {
  cli: "CLI",
  ide: "IDE",
  workflow: "Workflow",
  dots: "Dots",
};
