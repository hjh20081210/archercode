import { useEffect } from "react";

export const AGENT_COLORS: Record<string, string> = {
  phase: "text-violet-300",
  "plan-step": "text-sky-300",
  tool: "text-emerald-300",
  message: "text-slate-200",
  diff: "text-amber-200",
  done: "text-emerald-400",
  error: "text-rose-400",
};

export const DOT_STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  idle: { label: "休眠中", cls: "bg-slate-700/60 text-slate-300" },
  thinking: { label: "思考中", cls: "bg-violet-500/20 text-violet-300" },
  working: { label: "工作中", cls: "bg-emerald-500/20 text-emerald-300" },
  blocked: { label: "等待反馈", cls: "bg-amber-500/20 text-amber-300" },
  celebrating: { label: "里程碑!", cls: "bg-pink-500/20 text-pink-300" },
};

export function useAutoScroll(ref: React.RefObject<HTMLElement | null>, dep: unknown) {
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [dep, ref]);
}

export function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("zh-CN", { hour12: false });
}
