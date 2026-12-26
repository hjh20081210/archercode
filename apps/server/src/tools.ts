/**
 * 真实工具执行（Phase 2）—— 在项目工作区内操作
 *
 * 安全模型：
 *  - 所有路径经 resolveInWorkdir() 归一化并限制在工作目录内（拒绝 ..、绝对路径逃逸）
 *  - run_command 为任意命令执行（产品能力，同 Claude Code），由 Agent 审批门控
 *  - 输出与文件大小均设上限，防止刷屏
 */
import { execFile } from "node:child_process";
import { imageProvider, visionProvider } from "./vision.js";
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

// ============ Phase 8：增强工具（检索 / 网页 / 联网搜索 / 识图） ============

/** 代码库全文检索：递归 grep（跳过 node_modules/.git/dist/data），输出 path:line: text */
export function searchFiles(workDir: string, query: string, opts: { glob?: string; maxResults?: number } = {}): string {
  if (!query.trim()) throw new Error("query 必填");
  const max = Math.min(opts.maxResults ?? 60, 200);
  const skipDirs = new Set([".git", "node_modules", "dist", "data", ".next", "build"]);
  const pattern = opts.glob ? new RegExp(opts.glob.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\*/g, ".*")) : null;
  const re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const results: string[] = [];
  const walk = (dir: string): void => {
    if (results.length >= max) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (results.length >= max) return;
      if (ent.name.startsWith(".") && ent.name !== ".") continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!skipDirs.has(ent.name)) walk(full);
      } else if (ent.isFile()) {
        if (pattern && !pattern.test(ent.name)) continue;
        let text: string;
        try {
          const buf = fs.readFileSync(full);
          if (buf.length > 512 * 1024) continue;
          if (buf.subarray(0, 4).toString("hex") === "ffd8ffe0" || buf[0] === 0x89) continue;
          text = buf.toString("utf8");
        } catch {
          continue;
        }
        const lines = text.split("\n");
        for (let i = 0; i < lines.length && results.length < max; i++) {
          if (re.test(lines[i])) results.push(`${path.relative(workDir, full)}:${i + 1}: ${lines[i].trim().slice(0, 180)}`);
        }
      }
    }
  };
  walk(workDir);
  if (!results.length) return `(无匹配: ${query})`;
  return results.join("\n").slice(0, MAX_OUTPUT_BYTES);
}

/** 网页抓取：HTML → 纯文本（去脚本/样式/标签），截断返回 */
export async function httpFetch(url: string, maxLen = 4000): Promise<string> {
  if (!/^https?:\/\//.test(url)) throw new Error("url 必须以 http(s):// 开头");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  const res = await fetch(url, { signal: ctl.signal, headers: { "user-agent": "Mozilla/5.0 (ArcherCode/0.1)" } });
  clearTimeout(timer);
  if (!res.ok) return `HTTP ${res.status} ${url}`;
  const ctype = res.headers.get("content-type") ?? "";
  const raw = await res.text();
  const text = /html/i.test(ctype)
    ? raw
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/\s{2,}/g, " ")
        .trim()
    : raw;
  return `${url} (${ctype || "unknown"})\n\n${text.slice(0, maxLen)}${text.length > maxLen ? "\n…(截断)" : ""}`;
}

/** 联网搜索：DuckDuckGo HTML 端点（免 Key），返回标题/链接/摘要 */
export async function webSearch(query: string, maxResults = 5): Promise<string> {
  if (!query.trim()) throw new Error("query 必填");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  let res: globalThis.Response;
  let html: string;
  try {
    res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      signal: ctl.signal,
      headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
    });
    if (!res.ok) return `搜索失败 HTTP ${res.status}（DuckDuckGo 可能对当前网络限流/不可达）`;
    html = await res.text();
  } catch (err: any) {
    return `搜索不可达: ${String(err?.message ?? err).slice(0, 120)}（当前网络无法访问 DuckDuckGo；可改用 http_fetch 抓取已知网址，或在「设置 → 模型」接入带联网能力的模型）`;
  } finally {
    clearTimeout(timer);
  }
  const out: string[] = [];
  const anchorRe = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  const snippets = [...html.matchAll(/<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g)].map((m) =>
    m[1].replace(/<[^>]+>/g, "").replace(/\s{2,}/g, " ").trim()
  );
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = anchorRe.exec(html)) && out.length < maxResults) {
    const title = m[2].replace(/<[^>]+>/g, "").trim();
    out.push(`${i + 1}. ${title}\n   ${m[1]}\n   ${snippets[i] ?? ""}`);
    i++;
  }
  return out.length ? `搜索「${query}」结果:\n\n${out.join("\n\n")}` : `(「${query}」无结果或被限流)`;
}

/** 图片元信息（PNG/JPEG/GIF/WebP 头解析，无第三方依赖） */
export function imageMeta(buf: Buffer): { mime: string; width?: number; height?: number; bytes: number } {
  const b = buf.subarray(0, 32);
  if (b[0] === 0x89 && b[1] === 0x50) {
    return { mime: "image/png", width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let off = 2;
    while (off < buf.length - 9) {
      if (buf[off] !== 0xff) break;
      const marker = buf[off + 1];
      const len = buf.readUInt16BE(off + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { mime: "image/jpeg", height: buf.readUInt16BE(off + 5), width: buf.readUInt16BE(off + 7), bytes: buf.length };
      }
      off += 2 + len;
    }
    return { mime: "image/jpeg", bytes: buf.length };
  }
  if (b.subarray(0, 3).toString() === "GIF") {
    return { mime: "image/gif", width: buf.readUInt16LE(6), height: buf.readUInt16LE(8), bytes: buf.length };
  }
  if (b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") {
    return { mime: "image/webp", bytes: buf.length };
  }
  return { mime: "application/octet-stream", bytes: buf.length };
}

/** 识图：优先调用已配置的视觉模型（OpenAI 兼容 / Anthropic），未配置则返回本地元信息 */
export async function analyzeImage(workDir: string, target: { path?: string; url?: string }, question = "详细描述这张图片的内容"): Promise<string> {
  let buf: Buffer;
  if (target.url && /^https?:\/\//.test(target.url)) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    const res = await fetch(target.url, { signal: ctl.signal });
    clearTimeout(timer);
    if (!res.ok) return `拉取失败 HTTP ${res.status}`;
    buf = Buffer.from(await res.arrayBuffer());
  } else if (target.path) {
    buf = fs.readFileSync(resolveInWorkdir(workDir, target.path));
  } else {
    return "需要提供 path（工作区相对路径）或 url";
  }
  if (buf.length > 8 * 1024 * 1024) return `图片过大（${(buf.length / 1024 / 1024).toFixed(1)}MB），上限 8MB`;
  const meta = imageMeta(buf);
  const metaText = `${meta.mime} · ${meta.width ?? "?"}×${meta.height ?? "?"} · ${(meta.bytes / 1024).toFixed(0)}KB`;

  const vision = visionProvider();
  if (!vision) {
    return `本地元信息: ${metaText}\n（未配置视觉模型：在「设置 → 模型」添加 OpenAI 兼容或 Anthropic 的 Key 后，可获得 AI 图片理解）`;
  }
  const dataUrl = `data:${meta.mime};base64,${buf.toString("base64")}`;
  try {
    if (vision.kind === "anthropic") {
      const mediaType = meta.mime.split("/")[1] === "octet-stream" ? "png" : meta.mime.split("/")[1];
      const res = await fetch(`${vision.baseUrl.replace(/\/$/, "")}/v1/messages`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": vision.apiKey!, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model: vision.model,
          max_tokens: 1024,
          messages: [
            {
              role: "user",
              content: [
                { type: "image", source: { type: "base64", media_type: `image/${mediaType}`, data: buf.toString("base64") } },
                { type: "text", text: question },
              ],
            },
          ],
        }),
      });
      if (!res.ok) return `视觉调用失败 HTTP ${res.status}: ${(await res.text()).slice(0, 160)}\n本地元信息: ${metaText}`;
      const data = (await res.json()) as any;
      const text = (data.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
      return `${metaText}\n\n${text}`;
    }
    const res = await fetch(`${vision.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${vision.apiKey}` },
      body: JSON.stringify({
        model: vision.model,
        max_tokens: 1024,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: question },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) return `视觉调用失败 HTTP ${res.status}: ${(await res.text()).slice(0, 160)}\n本地元信息: ${metaText}`;
    const data = (await res.json()) as any;
    return `${metaText}\n\n${data.choices?.[0]?.message?.content ?? "(无描述)"}`;
  } catch (err: any) {
    return `视觉调用异常: ${String(err?.message ?? err).slice(0, 160)}\n本地元信息: ${metaText}`;
  }
}

/** AI 生图：调用 OpenAI 兼容 /images/generations（需配置 Key），返回图片 URL */
export async function generateImage(prompt: string, size = "1024x1024"): Promise<string> {
  if (!prompt.trim()) throw new Error("prompt 必填");
  const p = imageProvider();
  if (!p) return "未配置生图模型：在「设置 → 模型」添加 OpenAI 兼容提供方（如 gpt-image-1 / dall-e-3）后可用";
  try {
    const res = await fetch(`${p.baseUrl}/images/generations`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${p.apiKey}` },
      body: JSON.stringify({ model: p.model, prompt, n: 1, size }),
    });
    if (!res.ok) return `生图失败 HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`;
    const data = (await res.json()) as any;
    const d = data.data?.[0] ?? {};
    if (d.b64_json) return `（返回 base64 图像 ${(d.b64_json.length / 1024).toFixed(0)}KB，已省略内联）
revised_prompt: ${d.revised_prompt ?? ""}`;
    return d.url ?? "（无返回内容）";
  } catch (err: any) {
    return `生图异常: ${String(err?.message ?? err).slice(0, 160)}`;
  }
}

// ============ Phase 9：批量整合（文档/数据库/记忆/语音/浏览器/时间，参照 MCP 官方 servers 与 browser-use） ============

/** 读取办公文档：PDF / DOCX / XLSX / CSV / PPTX → 纯文本 */
export async function readDocument(workDir: string, rel: string, maxLen = 6000): Promise<string> {
  const full = resolveInWorkdir(workDir, rel);
  const ext = path.extname(full).toLowerCase();
  const buf = fs.readFileSync(full);
  if (buf.length > 30 * 1024 * 1024) return `文件过大（${(buf.length / 1024 / 1024).toFixed(1)}MB），上限 30MB`;
  try {
    let text = "";
    if (ext === ".pdf") {
      const { PDFParse } = await import("pdf-parse" as any);
      const parser = new PDFParse({ data: new Uint8Array(buf) });
      text = (await parser.getText()).text;
      await parser.destroy();
    } else if (ext === ".docx") {
      const mammoth = await import("mammoth" as any);
      const r = await mammoth.extractRawText({ buffer: buf });
      text = r.value;
    } else if (ext === ".xlsx" || ext === ".xls") {
      const XLSX = await import("xlsx" as any);
      const wb = XLSX.read(buf, { type: "buffer" });
      text = wb.SheetNames.map((name: string) => {
        const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name], { blankrows: false });
        return `## Sheet: ${name}\n${csv}`;
      }).join("\n\n");
    } else if (ext === ".pptx") {
      const JSZip = (await import("jszip" as any)).default;
      const zip = await JSZip.loadAsync(buf);
      const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort();
      const parts: string[] = [];
      for (const name of slides) {
        const xml = await zip.files[name].async("string");
        const texts = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]);
        parts.push(`## ${name.split("/").pop()}\n${texts.join(" ")}`);
      }
      text = parts.join("\n\n");
    } else {
      text = buf.toString("utf8");
    }
    const trimmed = text.trim().slice(0, maxLen);
    return `${rel} (${ext || "text"})\n\n${trimmed}${text.length > maxLen ? "\n…(截断)" : ""}` || "(空文档)";
  } catch (err: any) {
    return `解析失败: ${String(err?.message ?? err).slice(0, 200)}`;
  }
}

/** SQLite 查询（node:sqlite 内置，无依赖），上限 100 行 */
export async function sqlQuery(workDir: string, rel: string, query: string): Promise<string> {
  if (!query.trim()) return "query 必填";
  try {
    const { DatabaseSync } = (await import("node:sqlite")) as typeof import("node:sqlite");
    const db = new DatabaseSync(resolveInWorkdir(workDir, rel), { readOnly: true });
    try {
      const rows = db.prepare(query.slice(0, 2000)).all() as Record<string, unknown>[];
      const capped = rows.slice(0, 100);
      return `共 ${rows.length} 行（显示前 ${capped.length}）\n` + capped.map((r) => JSON.stringify(r)).join("\n");
    } finally {
      db.close();
    }
  } catch (err: any) {
    return `SQL 执行失败: ${String(err?.message ?? err).slice(0, 200)}`;
  }
}

// ---------- 长期记忆（参照 MCP memory server，简化的 JSON 存储） ----------
const MEMORY_FILE = path.join(process.cwd(), "data", "memory.json");
interface MemoryItem { id: string; text: string; tags: string[]; ts: number }
function loadMemory(): MemoryItem[] {
  try {
    return JSON.parse(fs.readFileSync(MEMORY_FILE, "utf8"));
  } catch {
    return [];
  }
}
function saveMemory(items: MemoryItem[]): void {
  fs.mkdirSync(path.dirname(MEMORY_FILE), { recursive: true });
  fs.writeFileSync(MEMORY_FILE, JSON.stringify(items, null, 2), { mode: 0o600 });
}
export function memorySave(text: string, tags: string[] = []): string {
  const items = loadMemory();
  items.push({ id: `mem_${Date.now().toString(36)}`, text: text.slice(0, 2000), tags: tags.slice(0, 5), ts: Date.now() });
  saveMemory(items.slice(-500));
  return `已保存记忆 #${items.length}${tags.length ? `（标签: ${tags.join(", ")}）` : ""}`;
}
export function memorySearch(query: string, tag?: string, max = 10): string {
  const items = loadMemory().filter((m) => {
    const hitText = !query || m.text.toLowerCase().includes(query.toLowerCase());
    const hitTag = !tag || m.tags.some((t) => t.toLowerCase().includes(tag.toLowerCase()));
    return hitText && hitTag;
  });
  if (!items.length) return "(无匹配记忆)";
  return items.slice(-max).map((m) => `[${new Date(m.ts).toLocaleString("zh-CN")}]${m.tags.length ? ` {${m.tags.join(",")}}` : ""} ${m.text}`).join("\n");
}

// ---------- 语音（复用 BYOK OpenAI 兼容端点：/audio/*） ----------
export async function transcribeAudio(workDir: string, target: { path?: string; url?: string }, language = "zh"): Promise<string> {
  const p = imageProvider();
  if (!p) return "未配置语音模型：在「设置 → 模型」添加 OpenAI 兼容提供方（如 whisper-1）后可用";
  try {
    let buf: Buffer;
    let filename = "audio.mp3";
    if (target.url && /^https?:\/\//.test(target.url)) {
      const res = await fetch(target.url);
      if (!res.ok) return `拉取音频失败 HTTP ${res.status}`;
      buf = Buffer.from(await res.arrayBuffer());
      filename = target.url.split("/").pop()?.slice(0, 60) || filename;
    } else if (target.path) {
      buf = fs.readFileSync(resolveInWorkdir(workDir, target.path));
      filename = path.basename(target.path);
    } else return "需要 path 或 url";
    if (buf.length > 25 * 1024 * 1024) return "音频过大（上限 25MB）";
    const form = new FormData();
    form.append("file", new Blob([buf]), filename);
    form.append("model", "whisper-1");
    if (language) form.append("language", language.slice(0, 8));
    const res = await fetch(`${p.baseUrl}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${p.apiKey}` }, body: form });
    if (!res.ok) return `转写失败 HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`;
    const data = (await res.json()) as any;
    return `转写结果:\n${data.text ?? JSON.stringify(data).slice(0, 500)}`;
  } catch (err: any) {
    return `转写异常: ${String(err?.message ?? err).slice(0, 160)}`;
  }
}

export async function textToSpeech(workDir: string, text: string, voice = "alloy"): Promise<string> {
  if (!text.trim()) return "text 必填";
  const p = imageProvider();
  if (!p) return "未配置语音模型：在「设置 → 模型」添加 OpenAI 兼容提供方后可用";
  try {
    const res = await fetch(`${p.baseUrl}/audio/speech`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${p.apiKey}` },
      body: JSON.stringify({ model: "tts-1", input: text.slice(0, 4000), voice }),
    });
    if (!res.ok) return `TTS 失败 HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`;
    const out = path.join(workDir, `tts_${Date.now()}.mp3`);
    fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    return `已生成语音文件: ${path.relative(workDir, out)}`;
  } catch (err: any) {
    return `TTS 异常: ${String(err?.message ?? err).slice(0, 160)}`;
  }
}

// ---------- 浏览器截图（参照 browser-use / playwright-mcp；本机装了 playwright 才启用） ----------
export async function browserScreenshot(workDir: string, url: string, fullPage = true): Promise<string> {
  if (!/^https?:\/\//.test(url)) return "url 必须以 http(s):// 开头";
  let chromium: any;
  try {
    chromium = (await import("playwright" as any)).chromium;
  } catch {
    return "浏览器自动化未启用：在服务端执行 `npm i -D playwright && npx playwright install chromium` 后可用（参照 browser-use / playwright-mcp）";
  }
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(url, { timeout: 30000, waitUntil: "domcontentloaded" });
    const out = path.join(workDir, `shot_${Date.now()}.png`);
    await page.screenshot({ path: out, fullPage });
    const title = await page.title();
    return `已截图: ${path.relative(workDir, out)}（「${title}」${fullPage ? "，全页" : ""}）。可用 analyze_image 让视觉模型理解截图内容。`;
  } finally {
    await browser.close();
  }
}

/** 当前时间（参照 MCP time server，支持 IANA 时区） */
export function getTime(timezone?: string): string {
  const now = new Date();
  const zones = [timezone, "Asia/Shanghai", "UTC"].filter(Boolean) as string[];
  const fmt = (tz: string) => {
    try {
      return `${tz}: ${now.toLocaleString("zh-CN", { timeZone: tz, hour12: false })}（星期${["日","一","二","三","四","五","六"][new Date(now.toLocaleString("en-US", { timeZone: tz })).getDay()]}）`;
    } catch {
      return `${tz}: 无效时区`;
    }
  };
  return `${fmt(zones[0])}\nISO: ${now.toISOString()}\nUnix: ${Math.floor(now.getTime() / 1000)}\n${zones.slice(1).map(fmt).join("\n")}`;
}
