import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { installDemo, isDemo } from "./demo/demoServer";

async function detectBackend(): Promise<boolean> {
  // 探测后端：放宽超时并重试，避免弱网下误判进演示模式后无法恢复
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 4000);
      const res = await fetch("/api/health", { signal: ctl.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = (await res.json().catch(() => null)) as { ok?: boolean; adapter?: string } | null;
      if (data && data.ok === true && typeof data.adapter === "string") return true;
    } catch {
      /* 网络抖动，继续重试 */
    }
    await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
  }
  console.warn("[ArcherCode] 后端连续 3 次探测失败，进入演示模式；刷新页面可重新探测");
  return false;
}

async function bootstrap(): Promise<void> {
  const hasBackend = await detectBackend();
  if (!hasBackend) installDemo();
  if (isDemo) {
    document.title = "ArcherCode — 演示模式";
  }
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}

void bootstrap();
