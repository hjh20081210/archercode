/**
 * Agent Gateway — Plan/Act 循环。
 *
 * 适配器：
 *  - mock      : 离线模拟规划 + 工具调用事件流（默认，零依赖可演示）
 *  - openai    : 调用 OpenAI Chat Completions 生成真实计划，执行阶段模拟（Phase 2 接沙箱后真执行）
 *  - anthropic : 调用 Anthropic Messages API 生成真实计划，执行阶段模拟
 *
 * 对标 Claude Code 的 phase 循环：planning → acting → reviewing → done。
 */
import type { AgentEvent, Session, WorkspaceState } from "@archercode/shared";
import { appendAgentEvent, genId } from "./store.js";

export type AdapterName = "mock" | "openai" | "anthropic";

export function getAdapter(): AdapterName {
  const a = (process.env.AGENT_ADAPTER ?? "mock").toLowerCase();
  return a === "openai" || a === "anthropic" ? a : "mock";
}

interface Plan { steps: { title: string; tool: string; detail: string }[]; summary: string }

const activeRuns = new Map<string, AbortController>();

function ev(sessionId: string, e: Omit<AgentEvent, "id" | "sessionId" | "ts">): AgentEvent {
  return { id: genId("evt"), sessionId, ts: Date.now(), ...e };
}

// ---------------- Mock 规划 ----------------
function mockPlan(prompt: string): Plan {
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

// ---------------- 真实 LLM 规划 ----------------
async function llmPlan(prompt: string): Promise<Plan> {
  const adapter = getAdapter();
  const sys =
    "你是资深软件工程师。把用户目标拆成 3-5 步执行计划，严格返回 JSON：" +
    '{"steps":[{"title":"...","tool":"read_files|write_file|run_command|think|report","detail":"..."}],"summary":"一句话总结"}';
  if (adapter === "openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL ?? "gpt-4o",
        messages: [
          { role: "system", content: sys },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_object" },
        temperature: 0.2,
      }),
    });
    if (!res.ok) throw new Error(`openai ${res.status}: ${await res.text()}`);
    const data = (await res.json()) as any;
    return JSON.parse(data.choices[0].message.content) as Plan;
  }
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5",
      max_tokens: 1024,
      system: sys,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) throw new Error(`anthropic ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as any;
  const text: string = data.content?.[0]?.text ?? "{}";
  const jsonText = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  return JSON.parse(jsonText) as Plan;
}

// ---------------- 运行 ----------------
export function runPrompt(
  session: Session,
  prompt: string,
  broadcast: (e: AgentEvent) => void
): void {
  if (activeRuns.has(session.id)) return; // 该会话已有任务在跑

  const ctrl = new AbortController();
  activeRuns.set(session.id, ctrl);
  const emit = (e: AgentEvent) => {
    appendAgentEvent(session, e);
    broadcast(e);
  };

  const work = (async () => {
    try {
      emit(ev(session.id, { kind: "message", title: "▸ 用户目标", detail: prompt }));

      emit(ev(session.id, { kind: "phase", phase: "planning", title: "规划中…", meta: { adapter: getAdapter() } }));
      let plan: Plan;
      try {
        plan = getAdapter() === "mock" ? mockPlan(prompt) : await llmPlan(prompt);
      } catch (err: any) {
        emit(ev(session.id, { kind: "error", title: "LLM 规划失败，回退 mock", detail: String(err?.message ?? err) }));
        plan = mockPlan(prompt);
      }
      emit(ev(session.id, { kind: "message", title: "计划", detail: plan.summary }));
      plan.steps.forEach((s, i) => emit(ev(session.id, { kind: "plan-step", title: `${i + 1}. ${s.title}`, detail: s.detail, meta: { tool: s.tool } })));

      emit(ev(session.id, { kind: "phase", phase: "acting", title: "执行中…", meta: { adapter: getAdapter() } }));
      for (const step of plan.steps) {
        if (ctrl.signal.aborted) throw new DOMException("stopped", "AbortError");
        await sleep(step.tool === "run_command" ? 1200 : 900);
        emit(ev(session.id, { kind: "tool", title: `⚙ ${step.tool}`, detail: step.detail, meta: { phase: "acting" } }));
      }

      emit(ev(session.id, { kind: "phase", phase: "reviewing", title: "审查与汇总", meta: { adapter: getAdapter() } }));
      await sleep(800);
      emit(
        ev(session.id, {
          kind: "diff",
          title: "变更摘要",
          detail: plan.steps.map((s, i) => `+ step ${i + 1}: ${s.title}`).join("\n"),
        })
      );
      emit(ev(session.id, { kind: "done", phase: "done", title: "✅ 完成", detail: plan.summary }));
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

  void work;
}

export function stopRun(sessionId: string): void {
  activeRuns.get(sessionId)?.abort();
}

const sleep = (ms: number) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    // 由 stopRun 触发的 abort 通过检查点生效；这里不做精确打断
    void t;
    void reject;
  });
