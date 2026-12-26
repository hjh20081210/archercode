/**
 * Dots Runtime — 常驻自主 Agent（模仿 OpenAI DevDay 2026「Dots」理念）。
 *
 * 每只 Dot = 一个长期存在的智能体实例：
 *  - 拥有目标（goal），服务端心跳循环持续推动其前进（idle→thinking→working→…）
 *  - 接受人类反馈并沉淀为 memories（长期偏好），影响后续行为
 *  - 状态机：idle → thinking → working → (偶尔 blocked 等待反馈) → celebrating(里程碑)
 */
import type { Dot, DotEvent, Project } from "@archercode/shared";
import { genId, getState, pushDotEvent } from "./store.js";

const DOT_EMOJIS = ["🫧", "🐣", "🤖", "🪐", "🌱", "🛰️", "🧩", "⚡", "🌙", "🐳"];

const TICK_MS = 8_000;

const THOUGHTS = [
  "正在复盘目标，拆解下一步……",
  "扫描最近的上下文与反馈……",
  "为当前子任务寻找最优路径……",
  "对齐记忆中的偏好，微调策略……",
];
const ACTIONS = [
  "整理了工作区并预演了一遍流程",
  "起草了下一阶段的实施方案",
  "跑了一遍自检，修复了一个小问题",
  "归档了中间产物，保持工作区整洁",
];
const PROGRESS = [
  "整体推进了 20%，进入下一阶段",
  "关键路径已打通，剩余是收尾",
  "完成了阶段验收，产出已就绪",
  "又向目标靠近一步，节奏良好",
];
const BLOCKED = [
  "遇到一个分歧点，等你给点反馈：方案 A 还是 B？",
  "有一个高风险决定需要你确认后再继续",
];
const MILESTONE = ["达成一个里程碑 🎉", "阶段目标完成，小庆祝一下 🎉"];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function dEvent(dotId: string, kind: DotEvent["kind"], text: string): DotEvent {
  void dotId;
  return { id: genId("dev"), ts: Date.now(), kind, text };
}

export function createDot(projectId: string, name: string | undefined, goal: string): Dot {
  const dots = getState().dots.filter((d) => d.projectId === projectId);
  const dot: Dot = {
    id: genId("dot"),
    projectId,
    name: name?.trim() || `Dot ${dots.length + 1}`,
    emoji: DOT_EMOJIS[dots.length % DOT_EMOJIS.length],
    goal: goal.trim(),
    status: "thinking",
    active: true,
    createdAt: Date.now(),
    lastActiveAt: Date.now(),
    memories: [],
    activity: [dEvent("", "thought", `接受了目标：${goal.trim()}`)],
  };
  getState().dots.push(dot);
  return dot;
}

export function tickDots(broadcast: (dotId: string, e: DotEvent) => void): void {
  for (const dot of getState().dots) {
    if (!dot.active) {
      if (dot.status !== "idle") {
        dot.status = "idle";
        pushDotEvent(dot, dEvent(dot.id, "thought", "已暂停，随时可以唤醒"));
        broadcast(dot.id, dot.activity[dot.activity.length - 1]);
      }
      continue;
    }

    let kind: DotEvent["kind"];
    switch (dot.status) {
      case "thinking":
        dot.status = "working";
        kind = "action";
        break;
      case "working":
        // 10% 概率被阻塞等待反馈；12% 概率里程碑
        if (Math.random() < 0.1) {
          dot.status = "blocked";
          kind = "blocked";
        } else if (Math.random() < 0.12) {
          dot.status = "celebrating";
          kind = "milestone";
        } else {
          kind = "progress";
        }
        break;
      case "blocked":
        // 反馈后由 feedback 接口推进；超时自动降级为 thinking 继续尝试
        if (Date.now() - dot.lastActiveAt > 60_000) {
          dot.status = "thinking";
          kind = "thought";
        } else {
          continue;
        }
        break;
      case "celebrating":
        dot.status = "thinking";
        kind = "thought";
        break;
      default:
        dot.status = "thinking";
        kind = "thought";
    }

    const text =
      kind === "thought" ? pick(THOUGHTS)
      : kind === "action" ? pick(ACTIONS)
      : kind === "progress" ? pick(PROGRESS)
      : kind === "blocked" ? pick(BLOCKED)
      : pick(MILESTONE);

    const e = dEvent(dot.id, kind, text);
    pushDotEvent(dot, e);
    broadcast(dot.id, e);
  }
}

export function startDotsRuntime(broadcast: (dotId: string, e: DotEvent) => void): void {
  setInterval(() => {
    try {
      tickDots(broadcast);
    } catch (err) {
      console.error("[dots] tick error:", err);
    }
  }, TICK_MS);
}

export function applyFeedback(dot: Dot, text: string): void {
  dot.memories.push(text.trim());
  if (dot.memories.length > 50) dot.memories = dot.memories.slice(-50);
  const e = dEvent(dot.id, "feedback", `收到反馈并记入长期记忆：${text.trim()}`);
  pushDotEvent(dot, e);
  if (dot.status === "blocked") dot.status = "thinking";
}

export function ensureDemoDot(project: Project): void {
  const exists = getState().dots.some((d) => d.projectId === project.id);
  if (!exists) {
    const dot = createDot(project.id, "Dot 1", "持续跟进本项目的代码质量与文档完善");
    dot.emoji = "🫧";
  }
}
