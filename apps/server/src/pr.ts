/**
 * 自动创建 Pull Request（Phase 4）
 *
 * 流程：任务 worktree → git add/commit → push 分支 archercode/<taskId> → GitHub API 创建 PR
 * 前置：项目已绑定仓库、工作区已开通、已连接 GitHub（PAT/OAuth）
 */
import { execFile } from "node:child_process";
import type { FastifyInstance } from "fastify";
import type { Task } from "@archercode/shared";
import { getState, saveState } from "./store.js";
import { getToken } from "./auth.js";
import { parseRepo, fetchRepoMeta } from "./github.js";
import { baseRepoDir, ensureTaskWorktree, removeTaskWorktree, taskBranch } from "./worktrees.js";
import { requireRole, userFromRequest } from "./appauth.js";
import { recordUser } from "./metrics.js";

function git(args: string[], cwd: string, token?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const full = token
      ? [
          "-c",
          `http.extraHeader=Authorization: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`,
          ...args,
        ]
      : args;
    execFile("git", full, { cwd, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr || err.message));
      else resolve(String(stdout));
    });
  });
}

function ghHeaders(): Record<string, string> {
  const token = getToken();
  return {
    accept: "application/vnd.github+json",
    "user-agent": "archercode/0.1",
    "content-type": "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

export interface PrResult {
  url: string;
  number: number;
  branch: string;
}

export async function createPrForTask(
  task: Task,
  opts: { title?: string; body?: string }
): Promise<PrResult> {
  const project = getState().projects.find((p) => p.id === task.projectId);
  if (!project?.repo) throw new Error("项目未绑定 GitHub 仓库");
  if (project.workspace?.status !== "ready") throw new Error("工作区未开通");
  const token = getToken();
  if (!token) throw new Error("需先连接 GitHub（PAT 或 OAuth）");

  const ref = parseRepo(project.repo)!;
  const base = baseRepoDir(project);
  if (!base) throw new Error("工作区目录不存在");
  const wtDir = (await ensureTaskWorktree(project, task.id)) ?? base;
  const branch = taskBranch(task.id);
  const title = opts.title?.trim() || `feat: ${task.title}`;

  // 提交 worktree 内的变更
  await git(["add", "-A"], wtDir);
  const status = await git(["status", "--porcelain"], wtDir);
  if (!status.trim()) throw new Error("任务 worktree 无变更，无法创建 PR");
  await git(
    [
      "-c", "user.name=ArcherCode",
      "-c", "user.email=archercode@users.noreply.github.com",
      "commit", "-m", `${title}\n\n由 ArcherCode 工作流任务自动提交。`,
    ],
    wtDir
  );

  // 浅克隆 → 补全（失败容忍）
  await git(["fetch", "--unshallow"], wtDir, token).catch(() => undefined);
  // 推送分支
  await git(["push", "-u", "origin", `${branch}:${branch}`, "--force"], wtDir, token);

  // 创建 PR
  const meta = await fetchRepoMeta(ref);
  const res = await fetch(`https://api.github.com/repos/${ref.owner}/${ref.name}/pulls`, {
    method: "POST",
    headers: ghHeaders(),
    body: JSON.stringify({
      title,
      head: branch,
      base: meta.defaultBranch,
      body: opts.body ?? `由 ArcherCode 工作流任务自动创建。\n\n任务：${task.title}`,
    }),
  });

  let url = "";
  let number = 0;
  if (res.ok) {
    const pr = (await res.json()) as any;
    url = pr.html_url;
    number = pr.number;
  } else if (res.status === 422) {
    // 已存在同名 PR → 复用
    const list = await fetch(
      `https://api.github.com/repos/${ref.owner}/${ref.name}/pulls?head=${ref.owner}:${branch}&state=open`,
      { headers: ghHeaders() }
    );
    const prs = (await list.json()) as any[];
    if (!prs.length) throw new Error("PR 创建失败且未找到已有 PR");
    url = prs[0].html_url;
    number = prs[0].number;
  } else {
    throw new Error(`创建 PR 失败: ${res.status} ${await res.text()}`);
  }

  task.prUrl = url;
  task.prNumber = number;
  task.branch = branch;
  task.status = "done";
  saveState();
  return { url, number, branch };
}

export function registerPrRoutes(app: FastifyInstance, onUpdate: () => void): void {
  app.post("/api/tasks/:id/pr", { preHandler: requireRole("dev") }, async (req, reply) => {
    const task = getState().tasks.find((t) => t.id === (req.params as { id: string }).id);
    if (!task) return reply.code(404).send({ error: "task not found" });
    const body = (req.body as { title?: string; body?: string }) ?? {};
    try {
      const result = await createPrForTask(task, body);
      recordUser(userFromRequest(req)?.name, "prs");
      onUpdate();
      return result;
    } catch (err: any) {
      return reply.code(400).send({ error: String(err?.message ?? err) });
    }
  });

  app.delete("/api/tasks/:id/worktree", { preHandler: requireRole("dev") }, async (req, reply) => {
    const task = getState().tasks.find((t) => t.id === (req.params as { id: string }).id);
    if (!task) return reply.code(404).send({ error: "task not found" });
    const project = getState().projects.find((p) => p.id === task.projectId);
    if (project) removeTaskWorktree(project, task.id);
    onUpdate();
    return { ok: true };
  });
}
