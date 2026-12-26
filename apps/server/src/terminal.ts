/**
 * 真终端（Phase 2）
 *  - 优先 node-pty（可选依赖，未安装自动回退）
 *  - 回退：script -c 提供 TTY（Linux 常见），xterm.js 端体验一致
 * 终端工作在项目的沙箱工作区（绑定仓库则在 repo/ 子目录）。
 */
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { genId, getState } from "./store.js";

interface Term {
  write: (data: string) => void;
  resize?: (cols: number, rows: number) => void;
  kill: () => void;
}

let nodePty: any = null;
let ptyTried = false;

async function tryLoadPty(): Promise<any> {
  if (ptyTried) return nodePty;
  ptyTried = true;
  try {
    nodePty = await import("node-pty");
  } catch {
    nodePty = null;
  }
  return nodePty;
}

export class TerminalManager {
  private terms = new Map<string, Term>();
  /** 共享终端键 → id：同项目同名终端，多端附加同一会话 */
  private byKey = new Map<string, string>();
  private lastActivity = new Map<string, number>();
  private idleTimer: NodeJS.Timeout | null = null;

  constructor(
    private onOutput: (id: string, data: string) => void,
    private onExit: (id: string, code: number) => void
  ) {
    // 共享终端常驻：闲置 30 分钟自动回收
    this.idleTimer = setInterval(() => this.pruneIdle(), 5 * 60_000);
    this.idleTimer.unref?.();
  }

  private pruneIdle(): void {
    const now = Date.now();
    for (const [id, last] of this.lastActivity) {
      if (now - last > 30 * 60_000) this.close(id);
    }
  }

  private workDirFor(projectId: string): string | null {
    const project = getState().projects.find((p) => p.id === projectId);
    const dir = project?.workspace?.dir;
    if (!dir) return null;
    const repoDir = path.join(dir, "repo");
    return project.repo && fs.existsSync(repoDir) ? repoDir : dir;
  }

  /** 打开或附加到共享终端（同项目同名返回同一会话） */
  async open(projectId: string, name = "main", cols = 90, rows = 28): Promise<string | null> {
    const workDir = this.workDirFor(projectId);
    if (!workDir) return null;
    const key = `${projectId}:${name}`;
    const existing = this.byKey.get(key);
    if (existing && this.terms.has(existing)) {
      this.lastActivity.set(existing, Date.now());
      return existing;
    }
    const id = genId("term");
    const pty = await tryLoadPty();

    if (pty) {
      const p = pty.spawn("/bin/bash", ["-i"], {
        name: "xterm-256color",
        cols,
        rows,
        cwd: workDir,
        env: { ...process.env, TERM: "xterm-256color" },
      });
      p.onData((d: string) => this.onOutput(id, d));
      p.onExit(({ exitCode }: { exitCode: number }) => this.onExit(id, exitCode));
      this.terms.set(id, {
        write: (d) => p.write(d),
        resize: (c, r) => p.resize(c, r),
        kill: () => p.kill(),
      });
      this.byKey.set(key, id);
      this.lastActivity.set(id, Date.now());
      return id;
    }

    // 回退：script 提供 TTY
    const p: ChildProcess = spawn("script", ["-q", "-f", "-c", "/bin/bash -i", "/dev/null"], {
      cwd: workDir,
      env: { ...process.env, TERM: "xterm-256color" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    p.stdout?.on("data", (d: Buffer) => this.onOutput(id, d.toString("utf8")));
    p.stderr?.on("data", (d: Buffer) => this.onOutput(id, d.toString("utf8")));
    p.on("exit", (code) => this.onExit(id, code ?? 0));
    p.stdin?.on("error", () => undefined);
    this.terms.set(id, {
      write: (d) => p.stdin?.write(d),
      kill: () => p.kill(),
    });
    this.byKey.set(key, id);
    this.lastActivity.set(id, Date.now());
    return id;
  }

  write(id: string, data: string): void {
    this.terms.get(id)?.write(data);
    this.lastActivity.set(id, Date.now());
  }

  resize(id: string, cols: number, rows: number): void {
    this.terms.get(id)?.resize?.(cols, rows);
    this.lastActivity.set(id, Date.now());
  }

  close(id: string): void {
    const t = this.terms.get(id);
    if (!t) return;
    t.kill();
    this.terms.delete(id);
    this.lastActivity.delete(id);
    for (const [k, v] of this.byKey) if (v === id) this.byKey.delete(k);
  }

  closeAll(): void {
    for (const id of this.terms.keys()) this.close(id);
  }
}
