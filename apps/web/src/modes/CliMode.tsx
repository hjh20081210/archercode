import { useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import { AGENT_COLORS, useAutoScroll } from "../lib/ui";
import type { AgentEvent } from "@archercode/shared";

interface Props {
  events: AgentEvent[];
  running: boolean;
  onPrompt: (text: string) => void;
  onStop: () => void;
}

/** CLI 模式：Agent 事件流终端（Claude Code 式 Plan/Act 视图）。Phase 2 接入真实 PTY。 */
export function CliMode({ events, running, onPrompt, onStop }: Props) {
  const [input, setInput] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  useAutoScroll(boxRef, events.length);

  const submit = () => {
    if (!input.trim()) return;
    onPrompt(input.trim());
    setInput("");
  };

  return (
    <div className="flex h-full flex-col">
      <div ref={boxRef} className="term-scroll flex-1 overflow-y-auto bg-[#0d1117] p-4 font-mono text-[13px] leading-relaxed">
        {events.length === 0 && (
          <div className="text-slate-500">
            <div className="mb-2 text-violet-300">ArcherCode CLI · Agent 就绪</div>
            <div>输入目标并回车，例如：给登录页加一个记住我功能，并补上测试</div>
            <div className="mt-4 text-slate-600">提示：这是一个 Plan/Act 循环 —— Agent 先规划，再逐步执行工具调用，最后汇总 diff。</div>
          </div>
        )}
        {events.map((e) => (
          <div key={e.id} className={`mb-1 ${AGENT_COLORS[e.kind] ?? "text-slate-300"}`}>
            {e.title && <span className="font-semibold">{e.title}</span>}
            {e.title && e.detail && <span> — </span>}
            {e.detail && <span className="text-slate-400">{e.detail}</span>}
            {e.kind === "phase" && !e.detail && <span> {e.title}</span>}
          </div>
        ))}
        {running && <div className="dot-blink text-violet-400">█ 执行中…</div>}
      </div>

      <div className="flex items-center gap-2 border-t border-slate-800 bg-[#111827] px-3 py-2">
        <span className="text-emerald-400">❯</span>
        <input
          className="flex-1 bg-transparent text-slate-200 placeholder-slate-600 outline-none"
          placeholder="描述你的目标…（Enter 发送 / Shift+Enter 换行）"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {running ? (
          <button onClick={onStop} className="rounded bg-rose-500/20 px-3 py-1 text-sm text-rose-300 hover:bg-rose-500/30">
            停止
          </button>
        ) : (
          <button onClick={submit} className="rounded bg-violet-500/30 px-3 py-1 text-sm text-violet-200 hover:bg-violet-500/40">
            发送
          </button>
        )}
      </div>
    </div>
  );
}
