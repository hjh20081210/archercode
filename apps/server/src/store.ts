import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentEvent, Dot, DotEvent, Session, Task, WorkspaceState } from "@archercode/shared";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ARCHERCODE_DATA_DIR ?? path.join(__dirname, "..", "data");
export { DATA_DIR };
const STATE_FILE = path.join(DATA_DIR, "state.json");

let state: WorkspaceState = { projects: [], sessions: [], tasks: [], dots: [] };

export function getState(): WorkspaceState {
  return state;
}

export function loadState(): WorkspaceState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as WorkspaceState;
      state = {
        projects: raw.projects ?? [],
        sessions: raw.sessions ?? [],
        tasks: raw.tasks ?? [],
        dots: raw.dots ?? [],
      };
      // 重启后所有运行中的会话/Dot 恢复为安全状态
      for (const dot of state.dots) dot.status = dot.active ? "thinking" : "idle";
    }
  } catch (err) {
    console.error("[store] failed to load state, starting fresh:", err);
    state = { projects: [], sessions: [], tasks: [], dots: [] };
  }
  return state;
}

let saveTimer: NodeJS.Timeout | undefined;
export function saveState(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = undefined;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    } catch (err) {
      console.error("[store] failed to save state:", err);
    }
  }, 300);
}

export function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function appendAgentEvent(session: Session, event: AgentEvent): void {
  session.events.push(event);
  if (session.events.length > 500) session.events = session.events.slice(-500);
  saveState();
}

export function pushDotEvent(dot: Dot, event: DotEvent): void {
  dot.activity.push(event);
  dot.lastActiveAt = event.ts;
  if (dot.activity.length > 200) dot.activity = dot.activity.slice(-200);
  saveState();
}

export function findSession(sessionId: string): Session | undefined {
  return state.sessions.find((s) => s.id === sessionId);
}

export function findDot(dotId: string): Dot | undefined {
  return state.dots.find((d) => d.id === dotId);
}

export function findTask(taskId: string): Task | undefined {
  return state.tasks.find((t) => t.id === taskId);
}
