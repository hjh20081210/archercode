/**
 * 沙箱工作区编排（Phase 1）
 *
 * 每个项目一个工作区：
 *  - 本地模式（默认）：data/workspaces/<projectId>，绑定仓库时 git clone（token 走 header，不落盘）
 *  - Docker 模式（检测到 docker CLI 时）：自动拉起 code-server 容器并映射端口，
 *    codeServerUrl 自动回填到 IDE 模式
 */
import { execFile, execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Project, WorkspaceInfo } from "@archercode/shared";
import { DATA_DIR, getState, saveState } from "./store.js";
import { getToken } from "./auth.js";
import { requireRole } from "./appauth.js";

const WORKSPACES_DIR = path.join(DATA_DIR, "workspaces");
const BASE_URL = (process.env.WORKSPACE_BASE_URL ?? "http://localhost").replace(/\/$/, "");
const CODE_SERVER_IMAGE = process.env.CODE_SERVER_IMAGE ?? "codercom/code-server:latest";

let dockerChecked: boolean | null = null;

/** 同步探测：CLI 存在且守护进程可用（docker info 成功） */
export function dockerAvailable(): boolean {
  if (dockerChecked !== null) return dockerChecked;
  try {
    execFileSync("docker", ["info"], { stdio: "ignore", timeout: 5000 });
    dockerChecked = true;
  } catch {
    dockerChecked = false;
  }
  return dockerChecked;
}

export function sandboxMode(): "docker" | "local" {
  return dockerAvailable() ? "docker" : "local";
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} failed: ${stderr || err.message}`));
      else resolve(String(stdout));
    });
  });
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address() as net.AddressInfo;
      srv.close(() => resolve(addr.port));
    });
    srv.on("error", reject);
  });
}

function gitClone(repoRef: string, dest: string, token?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const args: string[] = [];
    if (token) {
      // 用 header 传 token，避免凭据写入 .git/config
      const b64 = Buffer.from(`x-access-token:${token}`).toString("base64");
      args.push("-c", `http.extraHeader=Authorization: basic ${b64}`);
    }
    args.push("clone", "--depth", "1", `https://github.com/${repoRef}.git`, dest);
    const p = spawn("git", args);
    let stderr = "";
    p.stderr.on("data", (d) => (stderr += String(d)));
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`git clone failed (${code}): ${stderr}`))));
    p.on("error", reject);
  });
}

export function workspaceDir(projectId: string): string {
  return path.join(WORKSPACES_DIR, projectId);
}

/**
 * 开通工作区：创建目录 → clone 仓库 → （docker 时）拉起 code-server。
 * 立即返回（后台执行），状态经 onUpdate 广播。
 */
export function ensureWorkspace(project: Project, onUpdate: () => void): WorkspaceInfo {
  const ws: WorkspaceInfo = (project.workspace = { ...project.workspace, status: "creating" });
  ws.error = undefined;
  saveState();
  onUpdate();

  void (async () => {
    try {
      const dir = workspaceDir(project.id);
      fs.mkdirSync(dir, { recursive: true });
      ws.dir = dir;

      if (project.repo) {
        const repoDir = path.join(dir, "repo");
        if (!fs.existsSync(path.join(repoDir, ".git"))) {
          fs.rmSync(repoDir, { recursive: true, force: true });
          await gitClone(project.repo, repoDir, getToken());
        }
        ws.repo = project.repo;
        ws.clonedAt = Date.now();
        saveState();
        onUpdate();
      }

      // Docker 可用则拉起 code-server 容器，否则本地目录模式
      const useDocker = dockerAvailable();

      if (useDocker) {
        ws.mode = "docker";
        const port = await freePort();
        const name = `archercode-${project.id}`;
        await run("docker", ["rm", "-f", name]).catch(() => undefined);
        await run("docker", [
          "run", "-d", "--name", name,
          "-p", `${port}:8080`,
          "-v", `${dir}:/home/coder/project`,
          "-e", `PASSWORD=${crypto.randomBytes(12).toString("hex")}`,
          CODE_SERVER_IMAGE,
        ]);
        ws.container = name;
        ws.codeServerUrl = `${BASE_URL}:${port}/?folder=/home/coder/project`;
      } else {
        ws.mode = "local";
      }

      ws.status = "ready";
    } catch (err: any) {
      ws.status = "error";
      ws.error = String(err?.message ?? err);
    }
    saveState();
    onUpdate();
  })();

  return ws;
}

export function stopWorkspace(project: Project, onUpdate: () => void): void {
  const ws = project.workspace;
  if (ws?.container) {
    void run("docker", ["rm", "-f", ws.container]).catch(() => undefined);
  }
  if (ws) {
    ws.status = "none";
    ws.codeServerUrl = undefined;
    ws.container = undefined;
  }
  saveState();
  onUpdate();
}

export function registerSandboxRoutes(app: FastifyInstance, onUpdate: () => void): void {
  app.post("/api/projects/:id/workspace", { preHandler: requireRole("dev") }, async (req, reply) => {
    const project = getState().projects.find((p) => p.id === (req.params as { id: string }).id);
    if (!project) return reply.code(404).send({ error: "project not found" });
    return { workspace: ensureWorkspace(project, onUpdate), sandbox: sandboxMode() };
  });

  app.get("/api/projects/:id/workspace", async (req, reply) => {
    const project = getState().projects.find((p) => p.id === (req.params as { id: string }).id);
    if (!project) return reply.code(404).send({ error: "project not found" });
    return { workspace: project.workspace ?? { status: "none" }, sandbox: sandboxMode() };
  });

  app.delete("/api/projects/:id/workspace", { preHandler: requireRole("dev") }, async (req, reply) => {
    const project = getState().projects.find((p) => p.id === (req.params as { id: string }).id);
    if (!project) return reply.code(404).send({ error: "project not found" });
    stopWorkspace(project, onUpdate);
    return { ok: true };
  });
}
