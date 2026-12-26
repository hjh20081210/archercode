/**
 * BYOK 多模型（Phase 5）
 *  - 配置存 data/models.json（gitignore，apiKey 明文仅服务端使用，接口脱敏）
 *  - 类型：openai-compatible（OpenAI/Ollama/OpenRouter/Groq/本地 vLLM…）、anthropic、local、mock
 *  - 内置 mock / local 无需配置，始终可选
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { FastifyInstance } from "fastify";
import type { ModelProvider } from "@archercode/shared";
import { DATA_DIR, genId } from "./store.js";
import { requireRole } from "./appauth.js";

const FILE = path.join(DATA_DIR, "models.json");

let providers: ModelProvider[] = [];

export function loadModels(): ModelProvider[] {
  try {
    if (fs.existsSync(FILE)) providers = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    providers = [];
  }
  return providers;
}

function save(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(providers, null, 2), { mode: 0o600 });
}

function mask(p: ModelProvider): ModelProvider {
  return { ...p, apiKey: p.apiKey ? `••••${p.apiKey.slice(-4)}` : undefined };
}

export function listProviders(): ModelProvider[] {
  return providers.map(mask);
}

export function allSelectable(): { id: string; name: string; type: string; model: string }[] {
  return [
    { id: "mock", name: "Mock（模拟）", type: "mock", model: "mock" },
    { id: "local", name: "Local（无需 API）", type: "local", model: "local" },
    ...providers.map((p) => ({ id: p.id, name: p.name, type: p.type, model: p.model })),
  ];
}

export function listProvidersRaw(): ModelProvider[] {
  return providers;
}

export function providerById(id: string): ModelProvider | undefined {
  return providers.find((p) => p.id === id);
}

export function upsertProvider(input: Partial<ModelProvider> & { name?: string; type?: ModelProvider["type"]; model?: string }): ModelProvider {
  const id = input.id && providerById(input.id) ? input.id : genId("model");
  const prev = providerById(id);
  const p: ModelProvider = {
    id,
    name: input.name?.trim() || prev?.name || "未命名模型",
    type: input.type ?? prev?.type ?? "openai-compatible",
    baseUrl: input.baseUrl !== undefined ? input.baseUrl.trim() || undefined : prev?.baseUrl,
    model: input.model?.trim() || prev?.model || "gpt-4o",
    apiKey: input.apiKey !== undefined ? input.apiKey.trim() || undefined : prev?.apiKey,
    createdAt: prev?.createdAt ?? Date.now(),
  };
  const idx = providers.findIndex((x) => x.id === id);
  if (idx >= 0) providers[idx] = p;
  else providers.push(p);
  save();
  return p;
}

export function removeProvider(id: string): void {
  providers = providers.filter((p) => p.id !== id);
  save();
}

export interface ResolvedModel {
  adapter: "mock" | "local" | "openai" | "anthropic";
  baseUrl: string;
  apiKey?: string;
  model: string;
  label: string;
}

/** 解析模型：会话选择 > 内置 > env AGENT_ADAPTER */
export function resolveModel(modelId?: string): ResolvedModel {
  if (modelId === "mock") return { adapter: "mock", baseUrl: "", model: "mock", label: "Mock" };
  if (modelId === "local") return { adapter: "local", baseUrl: "", model: "local", label: "Local" };

  const p = modelId ? providerById(modelId) : undefined;
  if (p) {
    return {
      adapter: p.type === "anthropic" ? "anthropic" : p.type === "local" ? "local" : p.type === "mock" ? "mock" : "openai",
      baseUrl: p.baseUrl || (p.type === "anthropic" ? "https://api.anthropic.com" : "https://api.openai.com/v1"),
      apiKey: p.apiKey,
      model: p.model,
      label: p.name,
    };
  }

  // env 回退
  const env = (process.env.AGENT_ADAPTER ?? "mock").toLowerCase();
  if (env === "openai" || env === "anthropic") {
    return {
      adapter: env,
      baseUrl: env === "openai" ? "https://api.openai.com/v1" : "https://api.anthropic.com",
      apiKey: env === "openai" ? process.env.OPENAI_API_KEY : process.env.ANTHROPIC_API_KEY,
      model: env === "openai" ? process.env.OPENAI_MODEL ?? "gpt-4o" : process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5",
      label: env,
    };
  }
  return env === "local"
    ? { adapter: "local", baseUrl: "", model: "local", label: "Local" }
    : { adapter: "mock", baseUrl: "", model: "mock", label: "Mock" };
}

/** 连通性测试：极小请求，返回 {ok, detail} */
export async function testProvider(id: string): Promise<{ ok: boolean; detail: string }> {
  const m = resolveModel(id);
  try {
    if (m.adapter === "mock") return { ok: true, detail: "模拟适配器，无需网络" };
    if (m.adapter === "local") return { ok: true, detail: "本地真实工具适配器，无需网络" };
    if (m.adapter === "openai") {
      const res = await fetch(`${m.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${m.apiKey}` },
        body: JSON.stringify({ model: m.model, messages: [{ role: "user", content: "ping" }], max_tokens: 4 }),
      });
      return { ok: res.ok, detail: res.ok ? `${m.model} 连通` : `HTTP ${res.status}: ${(await res.text()).slice(0, 160)}` };
    }
    const res = await fetch(`${m.baseUrl.replace(/\/$/, "")}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": m.apiKey!, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: m.model, max_tokens: 4, messages: [{ role: "user", content: "ping" }] }),
    });
    return { ok: res.ok, detail: res.ok ? `${m.model} 连通` : `HTTP ${res.status}: ${(await res.text()).slice(0, 160)}` };
  } catch (err: any) {
    return { ok: false, detail: String(err?.message ?? err) };
  }
}

export function registerModelRoutes(app: FastifyInstance): void {
  app.get("/api/models", { preHandler: requireRole("viewer") }, async () => ({ providers: listProviders(), selectable: allSelectable() }));

  app.post("/api/models", { preHandler: requireRole("owner") }, async (req) => {
    const body = (req.body as Partial<ModelProvider>) ?? {};
    const saved = upsertProvider(body);
    return { provider: mask(saved) };
  });

  app.delete("/api/models/:id", { preHandler: requireRole("owner") }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    if (!providerById(id)) return reply.code(404).send({ error: "not found" });
    removeProvider(id);
    return { ok: true };
  });

  app.post("/api/models/:id/test", { preHandler: requireRole("owner") }, async (req) => testProvider((req.params as { id: string }).id));
}

/** 环境自检（设置页展示） */
export function envSummary(): Record<string, string | boolean> {
  let node = "";
  let pty = false;
  try {
    node = execFileSync("node", ["--version"]).toString().trim();
  } catch {
    /* ignore */
  }
  try {
    execFileSync("script", ["--version"]);
    pty = true;
  } catch {
    /* ignore */
  }
  return { node, pty, docker: process.env.DOCKER_HOST ? "remote" : "local" };
}
