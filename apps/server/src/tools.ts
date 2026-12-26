/**
 * 真实工具执行（Phase 2）—— 在项目工作区内操作
 *
 * 安全模型：
 *  - 所有路径经 resolveInWorkdir() 归一化并限制在工作目录内（拒绝 ..、绝对路径逃逸）
 *  - run_command 为任意命令执行（产品能力，同 Claude Code），由 Agent 审批门控
 *  - 输出与文件大小均设上限，防止刷屏
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const MAX_FILE_BYTES = 200 * 1024;
const MAX_OUTPUT_BYTES = 60 * 1024;
const CMD_TIMEOUT_MS = 120_000;

export function resolveInWorkdir(workDir: string, rel: string): string {
  const abs = path.resolve(workDir, rel ?? ".");
  const root = path.resolve(workDir);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new Error(`路径越界：${rel}`);
  }
  return abs;
}

export function listFiles(workDir: string, dir = "."): string {
  const abs = resolveInWorkdir(workDir, dir);
  if (!fs.existsSync(abs)) return `(目录不存在: ${dir})`;
  const out: string[] = [];
  const walk = (d: string, depth: number) => {
    if (out.length > 400 || depth > 3) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    for (const e of entries) {
      if (e.name === "node_modules" || e.name === ".git" || e.name === "dist") continue;
      const rel = path.relative(workDir, path.join(d, e.name));
      if (e.isDirectory()) {
        out.push(rel + "/");
        walk(path.join(d, e.name), depth + 1);
      } else {
        out.push(rel);
      }
      if (out.length > 400) break;
    }
  };
  walk(abs, 0);
  return out.join("\n") || "(空目录)";
}

export function readFile(workDir: string, rel: string): string {
  const abs = resolveInWorkdir(workDir, rel);
  const st = fs.statSync(abs);
  if (st.size > MAX_FILE_BYTES) return `(文件过大 ${st.size}B，跳过)`;
  return fs.readFileSync(abs, "utf8");
}

export function writeFile(workDir: string, rel: string, content: string): string {
  const abs = resolveInWorkdir(workDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return `已写入 ${rel}（${Buffer.byteLength(content)}B）`;
}

export function runCommand(workDir: string, cmd: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    execFile(
      "/bin/bash",
      ["-c", cmd],
      { cwd: workDir, timeout: CMD_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES, env: { ...process.env, TERM: "dumb" } },
      (err, stdout, stderr) => {
        let out = `${stdout}${stderr ? `\n[stderr]\n${stderr}` : ""}`.trim();
        if (out.length > MAX_OUTPUT_BYTES) out = out.slice(0, MAX_OUTPUT_BYTES) + "\n…(输出已截断)";
        if (err && !out) {
          reject(new Error(`命令失败: ${err.message}`));
        } else {
          if (err) out += `\n[exit ${err.code ?? "?"}]`;
          resolve(out || "(无输出)");
        }
      }
    );
  });
}

export async function gitDiff(workDir: string): Promise<string> {
  const run = (args: string[]) =>
    new Promise<string>((resolve) => {
      execFile("git", args, { cwd: workDir, maxBuffer: MAX_OUTPUT_BYTES }, (err, stdout) =>
        resolve(err ? "" : String(stdout))
      );
    });
  const status = await run(["status", "--porcelain"]);
  const diff = await run(["diff"]);
  const staged = await run(["diff", "--cached"]);
  if (!status && !diff && !staged) return "(工作区干净)";
  return [status ? "[status]\n" + status : "", diff ? "[diff]\n" + diff : "", staged ? "[staged]\n" + staged : ""]
    .filter(Boolean)
    .join("\n");
}
