/**
 * GitHub Service（Phase 1 切片）
 *  - 仓库标识解析（"owner/repo" 或完整 URL）
 *  - 仓库元数据查询（GitHub REST API，可选用 GITHUB_TOKEN 提升限额）
 *  - Phase 1 后续：OAuth 登录、clone 到沙箱工作区、PR/Issue、Webhook
 */
import type { FastifyInstance } from "fastify";

export interface RepoRef {
  owner: string;
  name: string;
}

export function parseRepo(input: string): RepoRef | null {
  const s = input.trim();
  const m = s.match(/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/) ?? s.match(/^([\w.-]+)\/([\w.-]+)$/);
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

export async function fetchRepoMeta(ref: RepoRef): Promise<RepoMeta> {
  const key = `${ref.owner}/${ref.name}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data;

  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "archercode/0.1",
  };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

  const res = await fetch(`https://api.github.com/repos/${ref.owner}/${ref.name}`, { headers });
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

export function registerGithubRoutes(app: FastifyInstance): void {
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
}
