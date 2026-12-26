import { useState } from "react";
import type { Dot } from "@archercode/shared";
import { DOT_STATUS_STYLE, fmtTime } from "../lib/ui";

interface Props {
  dots: Dot[];
  onCreate: (name: string | undefined, goal: string) => void;
  onFeedback: (dotId: string, text: string) => void;
  onToggle: (dotId: string, active: boolean) => void;
}

/**
 * Dots 模式 — 模仿 OpenAI DevDay 2026「Dots」常驻自主 Agent：
 * 每只 Dot 有自己的目标与节奏，24/7 持续推进；人类反馈沉淀为长期记忆。
 */
export function DotsMode({ dots, onCreate, onFeedback, onToggle }: Props) {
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
    <div className="flex h-full flex-col">
      {/* 新建 Dot */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800/60 bg-slate-900/40 px-4 py-3">
        <input
          className="w-28 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none focus:border-violet-500"
          placeholder="名字（可选）"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="min-w-40 flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none focus:border-violet-500"
          placeholder="给这只 Dot 一个长期目标，它会持续自主推进…"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && create()}
        />
        <button onClick={create} className="rounded bg-gradient-to-r from-violet-500/40 to-pink-500/40 px-4 py-2 text-sm text-slate-100 hover:from-violet-500/60 hover:to-pink-500/60">
          唤醒一只 Dot
        </button>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2 xl:grid-cols-3">
        {dots.length === 0 && (
          <div className="col-span-full rounded-xl border border-dashed border-slate-800 p-8 text-center text-slate-500">
            还没有 Dot。给它一个目标，它就会在后台一直为你工作。
          </div>
        )}
        {dots.map((dot) => {
          const st = DOT_STATUS_STYLE[dot.status];
          const feedText = feedback[dot.id] ?? "";
          return (
            <div
              key={dot.id}
              className="flex flex-col rounded-2xl border border-slate-800/70 bg-slate-900/50 p-4 backdrop-blur-sm transition hover:border-violet-500/40"
            >
              <div className="mb-3 flex items-start gap-3">
                <div className={`text-4xl ${dot.active ? "dot-live" : "opacity-50 grayscale"}`}>{dot.emoji}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium text-slate-100">{dot.name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] ${st.cls}`}>{st.label}</span>
                  </div>
                  <div className="mt-1 line-clamp-2 text-sm text-slate-400">{dot.goal}</div>
                </div>
                <button
                  onClick={() => onToggle(dot.id, !dot.active)}
                  className="rounded bg-slate-800 px-2 py-1 text-xs text-slate-400 hover:bg-slate-700 hover:text-slate-200"
                >
                  {dot.active ? "暂停" : "唤醒"}
                </button>
              </div>

              {/* 长期记忆（来自人类反馈） */}
              {dot.memories.length > 0 && (
                <div className="mb-3 flex flex-wrap gap-1">
                  {dot.memories.slice(-3).map((m, i) => (
                    <span key={i} className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[11px] text-violet-300">
                      {m}
                    </span>
                  ))}
                </div>
              )}

              {/* 活动时间线 */}
              <div className="mb-3 max-h-36 flex-1 space-y-1 overflow-y-auto">
                {dot.activity.slice(-5).map((e) => (
                  <div key={e.id} className="flex gap-2 text-xs text-slate-500">
                    <span className="shrink-0 tabular-nums">{fmtTime(e.ts)}</span>
                    <span className={
                      e.kind === "blocked" ? "text-amber-300"
                      : e.kind === "milestone" ? "text-pink-300"
                      : e.kind === "feedback" ? "text-violet-300"
                      : "text-slate-400"
                    }>{e.text}</span>
                  </div>
                ))}
              </div>

              {/* 反馈输入 */}
              <div className="flex gap-2">
                <input
                  className="flex-1 rounded border border-slate-700/80 bg-slate-950 px-2 py-1.5 text-xs text-slate-200 outline-none focus:border-violet-500"
                  placeholder={dot.status === "blocked" ? "它在等你拍板，给点反馈…" : "给反馈，塑造它的偏好…"}
                  value={feedText}
                  onChange={(e) => setFeedback((f) => ({ ...f, [dot.id]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && feedText.trim()) {
                      onFeedback(dot.id, feedText.trim());
                      setFeedback((f) => ({ ...f, [dot.id]: "" }));
                    }
                  }}
                />
                <button
                  onClick={() => {
                    if (feedText.trim()) {
                      onFeedback(dot.id, feedText.trim());
                      setFeedback((f) => ({ ...f, [dot.id]: "" }));
                    }
                  }}
                  className="rounded bg-violet-500/25 px-3 py-1.5 text-xs text-violet-200 hover:bg-violet-500/40"
                >
                  反馈
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
