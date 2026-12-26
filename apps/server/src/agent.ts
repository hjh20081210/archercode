/**
 * Agent Gateway — Plan/Act 循环（Phase 2：真实工具执行）
 *
 * 适配器：
 *  - mock      : 离线模拟事件流（默认，零依赖演示）
 *  - local     : 真实工具执行（确定性演示序列，无需 LLM）：list → read → write → run → diff
 *  - openai    : OpenAI tool-calling 循环（真实读写文件 / 跑命令）
 *  - anthropic : Anthropic tool-use 循环
 *
 * 审批门控（Claude Code 式）：write_file / run_command 默认需用户批准，
 * 服务端挂起等待 WS 的 agent.approve；AGENT_AUTO_APPROVE=true 可跳过。
 */
import type { AgentEvent, Session } from "@archercode/shared";
import { appendAgentEvent, genId, getState } from "./store.js";
import { baseRepoDir, ensureTaskWorktree } from "./worktrees.js";
import { analyzeImage, browserScreenshot, generateImage, getTime, gitDiff, httpFetch, listFiles, memorySave, memorySearch, readDocument, readFile, runCommand, searchFiles, sqlQuery, textToSpeech, transcribeAudio, webSearch, writeFile } from "./tools.js";
import fs from "node:fs";
import path from "node:path";
import { resolveModel, type ResolvedModel } from "./models.js";
import { recordToolCall, recordModel } from "./metrics.js";

export type AdapterName = "mock" | "local" | "openai" | "anthropic";
type ToolName = "list_files" | "read_file" | "write_file" | "run_command" | "git_diff" | "search_files" | "http_fetch" | "web_search" | "analyze_image" | "generate_image" | "read_document" | "sql_query" | "memory_save" | "memory_search" | "transcribe_audio" | "text_to_speech" | "browser_screenshot" | "get_time";

export function getAdapter(): AdapterName {
  const a = (process.env.AGENT_ADAPTER ?? "mock").toLowerCase();
  return a === "local" || a === "openai" || a === "anthropic" ? a : "mock";
}

const MAX_STEPS = Number(process.env.AGENT_MAX_STEPS ?? 12);
const NEEDS_APPROVAL: Record<ToolName, boolean> = {
  list_files: false,
  read_file: false,
  write_file: true,
  run_command: true,
  git_diff: false,
  search_files: false,
  http_fetch: false,
  web_search: false,
  analyze_image: false,
  generate_image: false,
  read_document: false,
  sql_query: false,
  memory_save: false,
  memory_search: false,
  transcribe_audio: false,
  text_to_speech: false,
  browser_screenshot: false,
  get_time: false,
};

interface ToolCall {
  id: string;
  name: ToolName;
  args: Record<string, unknown>;
}

const activeRuns = new Map<string, AbortController>();
type ApproveResolver = (ok: boolean) => void;
const approvalWaiters = new Map<string, { resolve: ApproveResolver; timer: NodeJS.Timeout; sessionId: string }>();

export function approveToolCall(toolCallId: string, approve: boolean): void {
  const w = approvalWaiters.get(toolCallId);
  if (!w) return;
  approvalWaiters.delete(toolCallId);
  clearTimeout(w.timer);
  w.resolve(approve);
}

/** 拒绝某会话全部挂起审批（新 prompt 打断旧任务时调用） */
function denyApprovalsForSession(sessionId: string): void {
  for (const [id, w] of approvalWaiters) {
    if (w.sessionId === sessionId) {
      approvalWaiters.delete(id);
      clearTimeout(w.timer);
      w.resolve(false);
    }
  }
}

function ev(sessionId: string, e: Omit<AgentEvent, "id" | "sessionId" | "ts">): AgentEvent {
  return { id: genId("evt"), sessionId, ts: Date.now(), ...e };
}

async function workDirFor(session: Session): Promise<string | null> {
  const project = getState().projects.find((p) => p.id === session.projectId);
  if (!project || project.workspace?.status !== "ready") return null;
  // 工作流任务 → 独立 worktree（并行沙箱）；否则用仓库根目录
  if (session.taskId) {
    const wt = await ensureTaskWorktree(project, session.taskId).catch(() => null);
    if (wt) return wt;
  }
  return baseRepoDir(project);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ============ 工具执行 ============
async function executeTool(workDir: string, call: ToolCall): Promise<string> {
  switch (call.name) {
    case "list_files":
      return listFiles(workDir, (call.args.dir as string) ?? ".");
    case "read_file":
      return readFile(workDir, (call.args.path as string) ?? "");
    case "write_file":
      return writeFile(workDir, (call.args.path as string) ?? "", (call.args.content as string) ?? "");
    case "run_command":
      return runCommand(workDir, (call.args.command as string) ?? "");
    case "git_diff":
      return gitDiff(workDir);
    case "search_files":
      return searchFiles(workDir, String(call.args.query ?? ""), { glob: call.args.glob as string | undefined, maxResults: call.args.maxResults as number | undefined });
    case "http_fetch":
      return await httpFetch(String(call.args.url ?? ""), Number(call.args.maxLength ?? 4000));
    case "web_search":
      return await webSearch(String(call.args.query ?? ""), Number(call.args.maxResults ?? 5));
    case "generate_image":
      return await generateImage(String(call.args.prompt ?? ""), String(call.args.size ?? "1024x1024"));
    case "read_document":
      return await readDocument(workDir, String(call.args.path ?? ""), Number(call.args.maxLength ?? 6000));
    case "sql_query":
      return await sqlQuery(workDir, String(call.args.path ?? ""), String(call.args.query ?? ""));
    case "memory_save":
      return memorySave(String(call.args.text ?? ""), Array.isArray(call.args.tags) ? (call.args.tags as string[]) : []);
    case "memory_search":
      return memorySearch(String(call.args.query ?? ""), call.args.tag as string | undefined, Number(call.args.max ?? 10));
    case "transcribe_audio":
      return await transcribeAudio(workDir, { path: call.args.path as string | undefined, url: call.args.url as string | undefined }, String(call.args.language ?? "zh"));
    case "text_to_speech":
      return await textToSpeech(workDir, String(call.args.text ?? ""), String(call.args.voice ?? "alloy"));
    case "browser_screenshot":
      return await browserScreenshot(workDir, String(call.args.url ?? ""), call.args.fullPage !== false);
    case "get_time":
      return getTime(call.args.timezone as string | undefined);
    case "analyze_image":
      return await analyzeImage(workDir, { path: call.args.path as string | undefined, url: call.args.url as string | undefined }, String(call.args.question ?? "详细描述这张图片的内容"));
    default:
      return `(未知工具: ${call.name})`;
  }
}

// ============ 审批 ============
function requestApproval(
  sessionId: string,
  emit: (e: AgentEvent) => void,
  call: ToolCall
): Promise<boolean> {
  emit(
    ev(sessionId, {
      kind: "approval",
      title: `请求执行 ${call.name}`,
      detail: JSON.stringify(call.args, null, 0).slice(0, 300),
      meta: { toolCallId: call.id, tool: call.name, args: call.args },
    })
  );
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      approvalWaiters.delete(call.id);
      resolve(false);
    }, 180_000);
    approvalWaiters.set(call.id, { resolve, timer, sessionId });
  });
}

// ============ 各适配器的下一步 ============
interface Turn {
  text?: string;
  calls: ToolCall[];
}

const TOOL_DEFS: { name: ToolName; description: string; params: Record<string, unknown> }[] = [
  { name: "list_files", description: "列出工作区文件（忽略 node_modules/.git/dist）", params: { type: "object", properties: { dir: { type: "string" } } } },
  { name: "read_file", description: "读取工作区内文本文件", params: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
  { name: "write_file", description: "写入/覆盖工作区内文件", params: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
  { name: "run_command", description: "在工作目录执行 shell 命令（需审批）", params: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } },
  { name: "git_diff", description: "查看 git 状态与 diff", params: { type: "object", properties: {} } },
  { name: "search_files", description: "代码库全文检索（正则，可按 glob 过滤文件名）", params: { type: "object", properties: { query: { type: "string" }, glob: { type: "string" }, maxResults: { type: "number" } }, required: ["query"] } },
  { name: "http_fetch", description: "抓取网页并转为纯文本（含正文提取）", params: { type: "object", properties: { url: { type: "string" }, maxLength: { type: "number" } }, required: ["url"] } },
  { name: "web_search", description: "联网搜索（免 Key）", params: { type: "object", properties: { query: { type: "string" }, maxResults: { type: "number" } }, required: ["query"] } },
  { name: "generate_image", description: "AI 生成图片（需在设置中配置 OpenAI 兼容生图模型）", params: { type: "object", properties: { prompt: { type: "string" }, size: { type: "string" } }, required: ["prompt"] } },
  { name: "read_document", description: "读取办公文档为纯文本：PDF / DOCX / XLSX / PPTX / CSV", params: { type: "object", properties: { path: { type: "string" }, maxLength: { type: "number" } }, required: ["path"] } },
  { name: "sql_query", description: "对工作区内 SQLite 数据库执行只读查询（上限 100 行）", params: { type: "object", properties: { path: { type: "string" }, query: { type: "string" } }, required: ["path", "query"] } },
  { name: "memory_save", description: "保存长期记忆（跨会话，可带标签）", params: { type: "object", properties: { text: { type: "string" }, tags: { type: "array", items: { type: "string" } } }, required: ["text"] } },
  { name: "memory_search", description: "检索长期记忆（关键词/标签）", params: { type: "object", properties: { query: { type: "string" }, tag: { type: "string" } } } },
  { name: "transcribe_audio", description: "语音转文字（OpenAI 兼容 whisper；path 或 url）", params: { type: "object", properties: { path: { type: "string" }, url: { type: "string" }, language: { type: "string" } } } },
  { name: "text_to_speech", description: "文字转语音，生成 mp3 保存到工作区", params: { type: "object", properties: { text: { type: "string" }, voice: { type: "string" } }, required: ["text"] } },
  { name: "browser_screenshot", description: "网页截图（服务端需装 playwright）；截图后可用 analyze_image 理解", params: { type: "object", properties: { url: { type: "string" }, fullPage: { type: "boolean" } }, required: ["url"] } },
  { name: "get_time", description: "当前时间（IANA 时区，默认 Asia/Shanghai）", params: { type: "object", properties: { timezone: { type: "string" } } } },
  { name: "analyze_image", description: "识图：用视觉模型理解图片（path 为工作区路径，或 url），未配置视觉模型时返回本地元信息", params: { type: "object", properties: { path: { type: "string" }, url: { type: "string" }, question: { type: "string" } } } },
];

function localTurn(step: number, workDir: string, prompt: string): Turn | null {
  const readme = ["README.md", "readme.md"].find((f) => fs.existsSync(path.join(workDir, f)));
  switch (step) {
    case 0:
      return { calls: [{ id: genId("call"), name: "list_files", args: {} }] };
    case 1:
      return readme
        ? { calls: [{ id: genId("call"), name: "read_file", args: { path: readme } }] }
        : { calls: [{ id: genId("call"), name: "git_diff", args: {} }] };
    case 2:
      return {
        text: "准备写入本次任务记录（需审批）",
        calls: [
          {
            id: genId("call"),
            name: "write_file",
            args: {
              path: "AGENT_NOTES.md",
              content: `# ArcherCode Agent 记录\n\n任务：${prompt.slice(0, 200)}\n时间：${new Date().toISOString()}\n\n> 由 local 适配器写入，用于验证真实工具执行链路。\n`,
            },
          },
        ],
      };
    case 3:
      return { calls: [{ id: genId("call"), name: "run_command", args: { command: "git status --short" } }] };
    case 4:
      return { calls: [{ id: genId("call"), name: "git_diff", args: {} }] };
    default:
      return null;
  }
}

async function openaiTurn(m: ResolvedModel, messages: unknown[]): Promise<Turn | null> {
  const res = await fetch(`${m.baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${m.apiKey ?? ""}` },
    body: JSON.stringify({
      model: m.model,
      messages,
      tools: TOOL_DEFS.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.params } })),
      temperature: 0.2,
    }),
  });
  if (!res.ok) throw new Error(`openai ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as any;
  recordModel(m.label, data.usage?.prompt_tokens ?? 0, data.usage?.completion_tokens ?? 0);
  const msg = data.choices[0].message;
  const calls: ToolCall[] = (msg["tool_calls"] ?? []).map((c: any) => ({
    id: c.id,
    name: c.function.name as ToolName,
    args: JSON.parse(c.function.arguments ?? "{}"),
  }));
  return { text: msg.content ?? undefined, calls };
}

async function anthropicTurn(m: ResolvedModel, messages: unknown[]): Promise<Turn | null> {
  const res = await fetch(`${m.baseUrl.replace(/\/$/, "")}/v1/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": m.apiKey ?? "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: m.model,
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      tools: TOOL_DEFS.map((t) => ({ name: t.name, description: t.description, input_schema: t.params })),
      messages,
    }),
  });
  if (!res.ok) throw new Error(`anthropic ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as any;
  recordModel(m.label, data.usage?.input_tokens ?? 0, data.usage?.output_tokens ?? 0);
  const calls: ToolCall[] = [];
  let text: string | undefined;
  for (const block of data.content ?? []) {
    if (block.type === "text") text = block.text;
    if (block.type === "tool_use") calls.push({ id: block.id, name: block.name, args: block.input ?? {} });
  }
  return { text, calls };
}

const SYSTEM_PROMPT =
  "你是 ArcherCode 的编码智能体，在用户工作区内以工具调用完成目标。" +
  "原则：先了解再修改；小步改动；写文件或跑命令前明确说明意图（会请求用户审批）；最后用 git_diff 汇总。";

// ============ 真实循环 ============
async function realLoop(
  session: Session,
  prompt: string,
  emit: (e: AgentEvent) => void,
  ctrl: AbortController
): Promise<void> {
  const workDir = await workDirFor(session);
  if (!workDir) {
    emit(ev(session.id, { kind: "error", title: "需先开通工作区", detail: "请在 IDE 模式绑定仓库并开通工作区后再执行真实工具。" }));
    return;
  }
  const m = resolveModel(session.modelId);
  const adapter = m.adapter;
  const autoApprove = (process.env.AGENT_AUTO_APPROVE ?? "") === "true";
  emit(ev(session.id, { kind: "message", title: "▸ 用户目标", detail: prompt, meta: { workDir, adapter: m.label, model: m.model } }));
  emit(ev(session.id, { kind: "phase", phase: "planning", title: "规划中…", meta: { adapter: m.label } }));

  let messages: unknown[];
  if (adapter === "openai") {
    messages = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: prompt },
    ];
  } else {
    messages = [{ role: "user", content: prompt }];
  }

  let toolCallsDone = 0;
  for (let step = 0; step < MAX_STEPS; step++) {
    if (ctrl.signal.aborted) throw new DOMException("stopped", "AbortError");

    let turn: Turn | null;
    try {
      turn =
        adapter === "local"
          ? localTurn(step, workDir, prompt)
          : adapter === "openai"
            ? await openaiTurn(m, messages)
            : await anthropicTurn(m, messages);
    } catch (err: any) {
      emit(ev(session.id, { kind: "error", title: "LLM 调用失败", detail: String(err?.message ?? err) }));
      return;
    }

    if (!turn || turn.calls.length === 0) {
      emit(ev(session.id, { kind: "done", phase: "done", title: "✅ 完成", detail: turn?.text ?? `共执行 ${toolCallsDone} 次工具调用` }));
      return;
    }

    if (step === 0) emit(ev(session.id, { kind: "phase", phase: "acting", title: "执行中…", meta: { adapter: m.label } }));
    if (turn.text) emit(ev(session.id, { kind: "message", title: "思考", detail: turn.text }));

    for (const call of turn.calls) {
      if (ctrl.signal.aborted) throw new DOMException("stopped", "AbortError");

      emit(ev(session.id, { kind: "tool", title: `⚙ ${call.name}`, detail: JSON.stringify(call.args).slice(0, 200), meta: { callId: call.id } }));

      if (NEEDS_APPROVAL[call.name] && !autoApprove) {
        const ok = await requestApproval(session.id, emit, call);
        emit(
          ev(session.id, {
            kind: "message",
            title: ok ? "✓ 已批准" : "✕ 已拒绝",
            detail: call.name,
          })
        );
        if (!ok) continue;
      }

      let result: string;
      try {
        result = await executeTool(workDir, call);
      } catch (err: any) {
        result = `错误: ${String(err?.message ?? err)}`;
      }
      toolCallsDone++;
      recordToolCall();
      emit(
        ev(session.id, {
          kind: "message",
          title: `↳ ${call.name} 结果`,
          detail: result.length > 800 ? result.slice(0, 800) + "\n…" : result,
        })
      );

      if (adapter === "openai") {
        messages = [
          ...messages,
          { role: "assistant", content: turn.text ?? null, tool_calls: [{ id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }] },
          { role: "tool", tool_call_id: call.id, content: result },
        ];
      } else if (adapter === "anthropic") {
        messages = [
          ...messages,
          { role: "assistant", content: [{ type: "tool_use", id: call.id, name: call.name, input: call.args }] },
          { role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: result }] },
        ];
      }
    }
  }
  emit(ev(session.id, { kind: "done", phase: "done", title: "✅ 完成（达到步数上限）", detail: `共执行 ${toolCallsDone} 次工具调用` }));
}

// ============ 离线模拟（mock） ============
function mockPlan(prompt: string): { steps: { title: string; tool: string; detail: string }[]; summary: string } {
  const topic = prompt.trim().slice(0, 60) || "任务";
  return {
    steps: [
      { title: `分析需求：${topic}`, tool: "read_files", detail: "扫描相关源码与配置，定位改动范围" },
      { title: "生成实现方案", tool: "think", detail: "拆解为可执行的代码修改点" },
      { title: "编写代码", tool: "write_file", detail: "应用最小改动实现目标行为" },
      { title: "运行测试与校验", tool: "run_command", detail: "npm test / lint，确认无回归" },
      { title: "汇总 diff 与结果", tool: "report", detail: "输出变更摘要供人工审批" },
    ],
    summary: `围绕「${topic}」完成实现、测试与汇总。`,
  };
}

async function mockLoop(session: Session, prompt: string, emit: (e: AgentEvent) => void, ctrl: AbortController): Promise<void> {
  emit(ev(session.id, { kind: "message", title: "▸ 用户目标", detail: prompt }));
  emit(ev(session.id, { kind: "phase", phase: "planning", title: "规划中（mock）…", meta: { adapter: "mock" } }));
  const plan = mockPlan(prompt);
  emit(ev(session.id, { kind: "message", title: "计划", detail: plan.summary }));
  plan.steps.forEach((s, i) => emit(ev(session.id, { kind: "plan-step", title: `${i + 1}. ${s.title}`, detail: s.detail, meta: { tool: s.tool } })));
  emit(ev(session.id, { kind: "phase", phase: "acting", title: "执行中…", meta: { adapter: "mock" } }));
  for (const step of plan.steps) {
    if (ctrl.signal.aborted) throw new DOMException("stopped", "AbortError");
    await sleep(900);
    emit(ev(session.id, { kind: "tool", title: `⚙ ${step.tool}`, detail: step.detail }));
  }
  emit(ev(session.id, { kind: "phase", phase: "reviewing", title: "审查与汇总" }));
  await sleep(600);
  emit(ev(session.id, { kind: "diff", title: "变更摘要", detail: plan.steps.map((s, i) => `+ step ${i + 1}: ${s.title}`).join("\n") }));
  emit(ev(session.id, { kind: "done", phase: "done", title: "✅ 完成", detail: plan.summary }));
}

// ============ 入口 ============
export function runPrompt(session: Session, prompt: string, broadcast: (e: AgentEvent) => void): void {
  // 新任务打断旧运行：中断执行流，拒绝其挂起审批
  const old = activeRuns.get(session.id);
  if (old) {
    old.abort();
    denyApprovalsForSession(session.id);
    activeRuns.delete(session.id);
  }
  const ctrl = new AbortController();
  activeRuns.set(session.id, ctrl);
  const emit = (e: AgentEvent) => {
    appendAgentEvent(session, e);
    broadcast(e);
  };

  void (async () => {
    try {
      await (resolveModel(session.modelId).adapter === "mock" ? mockLoop(session, prompt, emit, ctrl) : realLoop(session, prompt, emit, ctrl));
    } catch (err: any) {
      if (err?.name === "AbortError") {
        emit(ev(session.id, { kind: "error", title: "⏹ 已停止（用户中断）" }));
      } else {
        emit(ev(session.id, { kind: "error", phase: "error", title: "执行失败", detail: String(err?.message ?? err) }));
      }
    } finally {
      activeRuns.delete(session.id);
    }
  })();
}

export function stopRun(sessionId: string): void {
  activeRuns.get(sessionId)?.abort();
}
