import { useState } from "react";
import type { Dot } from "@archercode/shared";
import { DOT_STATUS_STYLE, fmtTime } from "../lib/ui";

interface Props {
  dots: Dot[];
  canOperate: boolean;
  onCreate: (name: string | undefined, goal: string) => void;
  onFeedback: (dotId: string, text: string) => void;
  onToggle: (dotId: string, active: boolean) => void;
}

/**
 * Dots 模式 — 模仿 OpenAI DevDay 2026「Dots」常驻自主 Agent：
 * 每只 Dot 有自己的目标与节奏，24/7 持续推进；人类反馈沉淀为长期记忆。
 */
export function DotsMode({ dots, canOperate, onCreate, onFeedback, onToggle }: Props) {
  const [goal, setGoal] = useState("");
  const [name, setName] = useState("");
  const [feedback, setFeedback] = useState<Record<string, string>>({});

  const create = () => {
    if (!goal.trim()) return;
    onCreate(name.trim() || undefined, goal.trim());
    setGoal("");
    setName("");
  };

  return (
    <>
      <div className="card-soft mb-3 flex flex-wrap items-center gap-2 p-3">
        <input
          className="input w-32"
          placeholder="名字（可选）"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && create()}
        />
        <input
          className="input min-w-40 flex-1"
          placeholder="给这只 Dot 一个长期目标，它会持续自主推进…"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && create()}
        />
        <button onClick={create} disabled={!canOperate} className="btn btn-ink">唤醒一只 Dot</button>
      </div>

      <div className="dots-grid">
        {dots.length === 0 && (
          <div className="card col-span-full p-10 text-center">
            <div className="serif mb-1 text-[15px]">还没有 Dot</div>
            <div className="text-[12.5px] text-[var(--text-3)]">给它一个目标，它就会在后台一直为你工作。</div>
          </div>
        )}
        {dots.map((dot) => {
          const st = DOT_STATUS_STYLE[dot.status];
          const feedText = feedback[dot.id] ?? "";
          return (
            <div key={dot.id} className="card dot-card">
              <div className="dot-head">
                <div className={`dot-avatar ${dot.active ? "dot-live" : "paused"}`}>{dot.emoji}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="dot-name">{dot.name}</span>
                    <span className={`pill ${st.cls}`}>{st.label}</span>
                  </div>
                  <div className="dot-goal">{dot.goal}</div>
                </div>
              </div>

              <div className="dot-body">
                {dot.memories.length > 0 && (
                  <div className="memories">
                    {dot.memories.slice(-3).map((m, i) => (
                      <span key={i} className="memory" title={m}>{m}</span>
                    ))}
                  </div>
                )}

                <div className="feed">
                  {dot.activity.slice(-5).map((e) => (
                    <div key={e.id} className="feed-row">
                      <span className="feed-time">{fmtTime(e.ts)}</span>
                      <span className={`feed-${e.kind}`}>{e.text}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="dot-foot">
                <input
                  className="input"
                  disabled={!canOperate}
                  placeholder={canOperate ? (dot.status === "blocked" ? "它在等你拍板…" : "给反馈，塑造它的偏好…") : "只读模式"}
                  value={feedText}
                  onChange={(e) => setFeedback((f) => ({ ...f, [dot.id]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && feedText.trim()) {
                      onFeedback(dot.id, feedText.trim());
                      setFeedback((f) => ({ ...f, [dot.id]: "" }));
                    }
                  }}
                />
                {canOperate && (
                <button
                  onClick={() => {
                    if (feedText.trim()) {
                      onFeedback(dot.id, feedText.trim());
                      setFeedback((f) => ({ ...f, [dot.id]: "" }));
                    }
                  }}
                  className="btn btn-accent btn-sm"
                >
                  反馈
                </button>
                )}
                <button onClick={() => onToggle(dot.id, !dot.active)} className="btn btn-ghost btn-sm">
                  {dot.active ? "暂停" : "唤醒"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
