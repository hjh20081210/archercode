import { useRef, useState } from "react";
import { useAutoScroll } from "../lib/ui";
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
  const scrollRef = useRef<HTMLDivElement>(null);
  useAutoScroll(scrollRef, events.length);

  const submit = () => {
    if (!input.trim()) return;
    onPrompt(input.trim());
    setInput("");
  };

  return (
    <div className="term">
      <div ref={scrollRef} className="term-scroll">
        {events.length === 0 && (
          <div className="term-hello">
            <div className="mb-2 text-[var(--terminal-text)]">ArcherCode <span className="opacity-60">· Agent 就绪</span></div>
            <div className="mb-1">描述你的目标，Agent 会先规划、再逐步执行工具调用，最后汇总变更。</div>
            <div className="opacity-70">例如：给登录页加一个「记住我」功能，并补上测试</div>
          </div>
        )}
        {events.map((e) => {
          switch (e.kind) {
            case "phase":
              return (
                <div key={e.id} className="ev ev-phase">
                  {e.phase === "planning" && "◦ 规划"}
                  {e.phase === "acting" && "◦ 执行"}
                  {e.phase === "reviewing" && "◦ 审查"}
                  {e.phase === "done" && "◦ 完成"}
                </div>
              );
            case "plan-step":
              return (
                <div key={e.id} className="ev ev-plan">
                  <span className="no">–</span> {e.title}
                  {e.detail && <span className="d"> · {e.detail}</span>}
                </div>
              );
            case "tool":
              return (
                <div key={e.id} className="ev ev-tool">
                  <span className="gear">⚙</span>
                  {e.title?.replace("⚙ ", "")}
                  {e.detail && <span className="d"> · {e.detail}</span>}
                </div>
              );
            case "diff":
              return (
                <div key={e.id} className="ev ev-diff">
                  ± {e.title}
                  {e.detail && <pre className="d mt-1 overflow-x-auto whitespace-pre-wrap">{e.detail}</pre>}
                </div>
              );
            case "message":
              return (
                <div key={e.id} className="ev">
                  <span className="t">{e.title}</span>
                  {e.detail && <span className="d"> — {e.detail}</span>}
                </div>
              );
            case "done":
              return (
                <div key={e.id} className="ev ev-done">
                  ✓ {e.title}{e.detail && <span className="d"> · {e.detail}</span>}
                </div>
              );
            case "error":
              return <div key={e.id} className="ev ev-error">✕ {e.title}{e.detail && <span className="d"> · {e.detail}</span>}</div>;
            default:
              return null;
          }
        })}
        {running && <div className="ev term-cursor mt-2">▍</div>}
      </div>

      <div className="term-bar">
        <span className="term-caret">❯</span>
        <input
          className="term-input"
          placeholder="描述你的目标…"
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
          <button
            onClick={onStop}
            className="btn btn-sm"
            style={{ background: "transparent", color: "var(--bad)", border: "1px solid var(--terminal-line)" }}
          >
            停止
          </button>
        ) : (
          <button className="send-btn" onClick={submit} title="发送">↵</button>
        )}
      </div>
    </div>
  );
}
