/**
 * 每任务独立 git worktree（Phase 4 并行沙箱）
 *
 * 同一项目的多个工作流任务各自在独立 worktree 中执行，
 * 互不覆盖 —— 与 Claude Code 的 worktree 并行模式一致。
 * 无 git 仓库（未绑定 GitHub）时回退共享工作区目录。
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Project } from "@archercode/shared";
import { DATA_DIR, getState } from "./store.js";

function run(cmd: string, args: string[], cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} ${args[0]} failed: ${stderr || err.message}`));
      else resolve(String(stdout));
    });
  });
}

export function baseRepoDir(project: Project): string | null {
  const dir = project.workspace?.dir;
  if (!dir) return null;
  const repoDir = path.join(dir, "repo");
  return project.repo && fs.existsSync(path.join(repoDir, ".git")) ? repoDir : dir;
}

export function taskWorktreeDir(projectId: string, taskId: string): string {
  return path.join(DATA_DIR, "workspaces", projectId, "wt", taskId);
}

export function taskBranch(taskId: string): string {
  return `archercode/${taskId}`;
}

/** 为任务创建（或复用）独立 worktree；无 git 仓库时回退共享目录 */
export async function ensureTaskWorktree(project: Project, taskId: string): Promise<string | null> {
  const base = baseRepoDir(project);
  if (!base) return null;
  const isGit = fs.existsSync(path.join(base, ".git"));
  if (!isGit) return base;

  const wt = taskWorktreeDir(project.id, taskId);
  if (fs.existsSync(path.join(wt, ".git"))) return wt;

  fs.mkdirSync(path.dirname(wt), { recursive: true });
  const branch = taskBranch(taskId);
  try {
    await run("git", ["worktree", "add", wt, "-b", branch], base);
  } catch {
    // 分支已存在（重试场景）→ 直接挂 worktree
    await run("git", ["worktree", "add", wt, branch], base);
  }
  return wt;
}

export function removeTaskWorktree(project: Project, taskId: string): void {
  const base = baseRepoDir(project);
  const wt = taskWorktreeDir(project.id, taskId);
  if (!base || !fs.existsSync(wt)) return;
  try {
    execFile("git", ["worktree", "remove", "--force", wt], { cwd: base }, () => undefined);
  } catch {
    /* ignore */
  }
}

/** 汇总某项目全部任务 worktree 状态（供 UI/调试） */
export function listWorktrees(projectId: string): { taskId: string; dir: string }[] {
  const project = getState().projects.find((p) => p.id === projectId);
  if (!project) return [];
  const base = baseRepoDir(project);
  if (!base) return [];
  const root = path.dirname(taskWorktreeDir(projectId, "x"));
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root)
    .filter((d) => fs.existsSync(path.join(root, d, ".git")))
    .map((taskId) => ({ taskId, dir: path.join(root, taskId) }));
}
