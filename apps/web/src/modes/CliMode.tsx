import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useAutoScroll } from "../lib/ui";
import { useWorkspace } from "../lib/ws";
import type { AgentEvent } from "@archercode/shared";

interface Props {
  projectId: string;
  events: AgentEvent[];
  running: boolean;
  models: { id: string; name: string }[];
  currentModelId?: string;
  canOperate: boolean;
  onPrompt: (text: string, modelId?: string) => void;
  onStop: () => void;
  onApprove: (toolCallId: string, approve: boolean) => void;
}

type Tab = "agent" | "shell";

/** CLI 模式：Agent 对话（Plan/Act + 审批）与真实 PTY 终端双 Tab。 */
export function CliMode({ projectId, events, running, models, currentModelId, canOperate, onPrompt, onStop, onApprove }: Props) {
  const [tab, setTab] = useState<Tab>("agent");
  const [input, setInput] = useState("");
  const [decided, setDecided] = useState<Record<string, boolean>>({});
  const [modelId, setModelId] = useState(currentModelId ?? "");
  const [typingName, setTypingName] = useState<string | null>(null);
  const [shellNote, setShellNote] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const termIdRef = useRef<string | null>(null);
  const { send, onEvent } = useWorkspace();

  useAutoScroll(scrollRef, events.length);

  // Shell tab：真终端（xterm.js ↔ 服务端 PTY）
  useEffect(() => {
    if (tab !== "shell" || !shellRef.current) return;
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 12.5,
      fontFamily: "ui-monospace, Menlo, Consolas, monospace",
      scrollback: 5000,
      theme: { background: "transparent", foreground: "#eae6dc", cursor: "#c96442" },
    });
    termRef.current = term;
    term.open(shellRef.current);
    term.writeln("\x1b[90m连接共享终端（多端同屏共写）…\x1b[0m");
    term.focus();

    // 先订阅，再 open：服务端按项目+名称附加到同一共享会话
    const unsub = onEvent((msg) => {
      if (msg.type === "terminal.opened" && !termIdRef.current) {
        termIdRef.current = msg.terminalId;
        term.clear();
        term.focus();
      }
      if (msg.type === "terminal.output" && msg.terminalId === termIdRef.current) term.write(msg.data);
      if (msg.type === "terminal.typing" && msg.terminalId === termIdRef.current) {
        setTypingName(msg.name);
        clearTimeout((window as any).__typingT);
        (window as any).__typingT = setTimeout(() => setTypingName(null), 2200);
      }
      if (msg.type === "error" && msg.message.includes("权限")) setShellNote(msg.message);
      if (msg.type === "terminal.exit" && msg.terminalId === termIdRef.current) {
        term.write("\r\n\x1b[90m[进程已退出]\x1b[0m\r\n");
      }
    });
    const dataSub = term.onData((d) => {
      if (termIdRef.current) send({ type: "terminal.input", terminalId: termIdRef.current, data: d });
    });
    send({ type: "terminal.open", projectId, cols: 90, rows: 28 });

    return () => {
      unsub();
      dataSub.dispose();
      if (termIdRef.current) send({ type: "terminal.close", terminalId: termIdRef.current });
      termIdRef.current = null;
      term.dispose();
      termRef.current = null;
    };
  }, [tab, projectId, send, onEvent]);

  const submit = () => {
    if (!input.trim()) return;
    onPrompt(input.trim(), modelId);
    setInput("");
  };

  const decide = (id: string, ok: boolean) => {
    setDecided((d) => ({ ...d, [id]: ok }));
    onApprove(id, ok);
  };

  return (
    <div className="term">
      {/* Tab 栏 */}
      <div className="term-tabs">
        <button className={`term-tab ${tab === "agent" ? "active" : ""}`} onClick={() => setTab("agent")}>
          ❯ Agent
        </button>
        <button className={`term-tab ${tab === "shell" ? "active" : ""}`} onClick={() => setTab("shell")}>
          ▮ Shell
        </button>
        <span className="flex-1" />
        <span className="term-tab-meta">
          {tab === "shell"
            ? shellNote
              ? shellNote
              : `共享终端${typingName ? ` · ${typingName} 正在输入…` : ""}${canOperate ? "" : " · 只读"}`
            : `Plan/Act · 工具调用需审批${canOperate ? "" : " · 只读"}`}
        </span>
      </div>

      {tab === "shell" ? (
        <div className="term-shell" ref={shellRef} />
      ) : (
        <>
          <div ref={scrollRef} className="term-scroll">
            {events.length === 0 && (
              <div className="term-hello">
                <div className="mb-2 text-[var(--terminal-text)]">ArcherCode <span className="opacity-60">· Agent 就绪</span></div>
                <div className="mb-1">描述你的目标，Agent 会在工作区内读取文件、写入修改、运行命令（关键操作需你审批）。</div>
                <div className="opacity-70">例如：读一下 README，并把今天的任务记到 AGENT_NOTES.md</div>
              </div>
            )}
            {events.map((e) => {
              if (e.kind === "approval") {
                const meta = (e.meta ?? {}) as { toolCallId?: string; tool?: string };
                const id = meta.toolCallId ?? e.id;
                const done = decided[id] !== undefined;
                return (
                  <div key={e.id} className="approval">
                    <div className="approval-title">
                      请求执行 <b>{meta.tool}</b>
                      <span className="ml-2 text-[11px] text-[var(--terminal-muted)]">（Claude Code 式审批）</span>
                    </div>
                    <pre className="approval-args">{e.detail}</pre>
                    <div className="flex gap-2">
                      <button onClick={() => decide(id, true)} disabled={done || !canOperate} className="btn btn-accent btn-sm">
                        {decided[id] ? "已批准" : "批准"}
                      </button>
                      <button onClick={() => decide(id, false)} disabled={done || !canOperate} className="btn btn-sm" style={{ background: "transparent", color: "var(--bad)", border: "1px solid var(--terminal-line)" }}>
                        {decided[id] === false ? "已拒绝" : "拒绝"}
                      </button>
                    </div>
                  </div>
                );
              }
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
                  return <div key={e.id} className="ev ev-plan"><span className="no">–</span> {e.title}{e.detail && <span className="d"> · {e.detail}</span>}</div>;
                case "tool":
                  return <div key={e.id} className="ev ev-tool"><span className="gear">⚙</span>{e.title?.replace("⚙ ", "")}{e.detail && <span className="d"> · {e.detail}</span>}</div>;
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
                      {e.detail && <pre className="d mt-0.5 whitespace-pre-wrap font-mono">{e.detail}</pre>}
                    </div>
                  );
                case "done":
                  return <div key={e.id} className="ev ev-done">✓ {e.title}{e.detail && <span className="d"> · {e.detail}</span>}</div>;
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
            <select
              className="model-select"
              value={modelId}
              disabled={!canOperate}
              onChange={(e) => setModelId(e.target.value)}
              title="选择模型（BYOK）"
            >
              <option value="">默认</option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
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
        </>
      )}
    </div>
  );
}
