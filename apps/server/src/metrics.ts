/**
 * 团队计量（Phase 7）
 *  - 按用户统计：prompts / approvals / comments / terminals / prs / lastActive
 *  - 全局：toolCalls、LLM tokens（usage 可得时）、按模型调用次数
 *  - 持久化 data/metrics.json（节流保存）
 */
import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { DATA_DIR } from "./store.js";
import { requireRole } from "./appauth.js";

const FILE = path.join(DATA_DIR, "metrics.json");

export interface UserMetrics {
  prompts: number;
  approvals: number;
  comments: number;
  terminals: number;
  prs: number;
  lastActive: number;
}

export interface Metrics {
  byUser: Record<string, UserMetrics>;
  toolCalls: number;
  modelCalls: Record<string, number>;
  tokensIn: number;
  tokensOut: number;
}

let metrics: Metrics = { byUser: {}, toolCalls: 0, modelCalls: {}, tokensIn: 0, tokensOut: 0 };
let saveTimer: NodeJS.Timeout | null = null;

export function loadMetrics(): Metrics {
  try {
    if (fs.existsSync(FILE)) metrics = { ...metrics, ...JSON.parse(fs.readFileSync(FILE, "utf8")) };
  } catch {
    /* ignore */
  }
  return metrics;
}

function save(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(metrics, null, 2), { mode: 0o600 });
}

function saveSoon(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    save();
  }, 3000);
  saveTimer.unref?.();
}

type UserKey = keyof Omit<UserMetrics, "lastActive">;

export function recordUser(user: string | null | undefined, key: UserKey): void {
  if (!user) return;
  const u = (metrics.byUser[user] ??= { prompts: 0, approvals: 0, comments: 0, terminals: 0, prs: 0, lastActive: 0 });
  u[key]++;
  u.lastActive = Date.now();
  saveSoon();
}

export function recordToolCall(): void {
  metrics.toolCalls++;
  saveSoon();
}

export function recordModel(label: string, tokensIn = 0, tokensOut = 0): void {
  metrics.modelCalls[label] = (metrics.modelCalls[label] ?? 0) + 1;
  metrics.tokensIn += tokensIn;
  metrics.tokensOut += tokensOut;
  saveSoon();
}

export function resetMetrics(): void {
  metrics = { byUser: {}, toolCalls: 0, modelCalls: {}, tokensIn: 0, tokensOut: 0 };
  save();
}

export function registerMetricRoutes(app: FastifyInstance): void {
  app.get("/api/metrics", { preHandler: requireRole("dev") }, async () => metrics);
  app.delete("/api/metrics", { preHandler: requireRole("owner") }, async () => {
    resetMetrics();
    return { ok: true };
  });
}
