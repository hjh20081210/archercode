/**
 * GitHub Service（Phase 1）
 *  - 仓库元数据 / 仓库列表
 *  - 项目绑定仓库（校验存在性 → 记录 → 重置工作区状态）
 *  - 后续：PR / Issue / Webhook（Phase 4）
 */
import type { FastifyInstance } from "fastify";
import { getState, saveState } from "./store.js";
import { getToken } from "./auth.js";
import { requireRole } from "./appauth.js";

export interface RepoRef {
  owner: string;
  name: string;
}

export function parseRepo(input: string): RepoRef | null {
  const s = input.trim();
  const m =
    s.match(/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/) ??
    s.match(/^([\w.-]+)\/([\w.-]+)$/);
  if (!m) return null;
  return { owner: m[1], name: m[2] };
}

interface RepoMeta {
  fullName: string;
  description: string | null;
  stars: number;
  defaultBranch: string;
  pushedAt: string | null;
  url: string;
  private: boolean;
}

const cache = new Map<string, { at: number; data: RepoMeta }>();
const TTL = 5 * 60_000;

function ghHeaders(): Record<string, string> {
  const h: Record<string, string> = { accept: "application/vnd.github+json", "user-agent": "archercode/0.1" };
  const token = getToken();
  if (token) h.authorization = `Bearer ${token}`;
  return h;
}

export async function fetchRepoMeta(ref: RepoRef): Promise<RepoMeta> {
  const key = `${ref.owner}/${ref.name}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data;

  const res = await fetch(`https://api.github.com/repos/${ref.owner}/${ref.name}`, { headers: ghHeaders() });
  if (!res.ok) {
    throw Object.assign(new Error(`github ${res.status}`), { statusCode: res.status });
  }
  const d = (await res.json()) as any;
  const data: RepoMeta = {
    fullName: d.full_name ?? key,
    description: d.description ?? null,
    stars: d.stargazers_count ?? 0,
    defaultBranch: d.default_branch ?? "main",
    pushedAt: d.pushed_at ?? null,
    url: d.html_url ?? `https://github.com/${key}`,
    private: !!d.private,
  };
  cache.set(key, { at: Date.now(), data });
  return data;
}

export function registerGithubRoutes(app: FastifyInstance, onUpdate: () => void): void {
  app.get("/api/github/info", async (req, reply) => {
    const q = (req.query as { repo?: string }) ?? {};
    const ref = q.repo ? parseRepo(q.repo) : null;
    if (!ref) return reply.code(400).send({ error: "invalid repo" });
    try {
      return await fetchRepoMeta(ref);
    } catch (err: any) {
      if (err?.statusCode === 404) return reply.code(404).send({ error: "repo not found" });
      throw err;
    }
  });

  // 已登录用户的仓库列表（用于选择绑定）
  app.get("/api/github/repos", { preHandler: requireRole("dev") }, async () => {
    if (!getToken()) return { authenticated: false, repos: [] };
    const res = await fetch("https://api.github.com/user/repos?per_page=100&sort=pushed", {
      headers: ghHeaders(),
    });
    if (!res.ok) return { authenticated: false, repos: [], error: `github ${res.status}` };
    const list = (await res.json()) as any[];
    return {
      authenticated: true,
      repos: list.map((r) => ({
        fullName: r.full_name as string,
        private: !!r.private,
        stars: r.stargazers_count as number,
        pushedAt: r.pushed_at as string,
      })),
    };
  });

  // 绑定仓库到项目
  app.post("/api/projects/:id/repo", { preHandler: requireRole("dev") }, async (req, reply) => {
    const body = (req.body as { repo?: string }) ?? {};
    const ref = parseRepo(body.repo ?? "");
    const project = getState().projects.find((p) => p.id === (req.params as { id: string }).id);
    if (!project) return reply.code(404).send({ error: "project not found" });
    if (!ref) return reply.code(400).send({ error: "invalid repo" });
    try {
      await fetchRepoMeta(ref);
    } catch (err: any) {
      return reply.code(err?.statusCode === 404 ? 404 : 502).send({ error: "repo not accessible" });
    }
    project.repo = `${ref.owner}/${ref.name}`;
    if (project.workspace) {
      project.workspace.status = "none";
      project.workspace.codeServerUrl = undefined;
      project.workspace.container = undefined;
      project.workspace.error = undefined;
    }
    saveState();
    onUpdate();
    return { ok: true, project };
  });

  app.delete("/api/projects/:id/repo", { preHandler: requireRole("dev") }, async (req, reply) => {
    const project = getState().projects.find((p) => p.id === (req.params as { id: string }).id);
    if (!project) return reply.code(404).send({ error: "project not found" });
    project.repo = undefined;
    saveState();
    onUpdate();
    return { ok: true };
  });

  // GitHub Actions 集成：手动触发仓库 workflow
  app.post("/api/github/dispatch", { preHandler: requireRole("dev") }, async (req, reply) => {
    const body = (req.body as { repo?: string; workflowId?: string; ref?: string; inputs?: Record<string, string> }) ?? {};
    const ref = parseRepo(body.repo ?? "");
    if (!ref || !body.workflowId) return reply.code(400).send({ error: "repo 与 workflowId 必填" });
    if (!getToken()) return reply.code(401).send({ error: "需先连接 GitHub" });
    const res = await fetch(
      `https://api.github.com/repos/${ref.owner}/${ref.name}/actions/workflows/${body.workflowId}/dispatches`,
      {
        method: "POST",
        headers: ghHeaders(),
        body: JSON.stringify({ ref: body.ref ?? "main", inputs: body.inputs ?? {} }),
      }
    );
    if (!res.ok) return reply.code(502).send({ error: `dispatch ${res.status}` });
    return { ok: true };
  });
}
