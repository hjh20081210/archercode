import { useEffect } from "react";

export const DOT_STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  idle: { label: "休眠中", cls: "st-idle" },
  thinking: { label: "思考中", cls: "st-thinking" },
  working: { label: "工作中", cls: "st-working" },
  blocked: { label: "等待反馈", cls: "st-blocked" },
  celebrating: { label: "里程碑", cls: "st-celebrating" },
};

export function useAutoScroll(ref: React.RefObject<HTMLElement | null>, dep: unknown) {
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [dep, ref]);
}

export function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("zh-CN", { hour12: false, hour: "2-digit", minute: "2-digit" });
}
