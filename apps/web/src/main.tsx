import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { installDemo, isDemo } from "./demo/demoServer";

async function detectBackend(): Promise<boolean> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 1200);
    const res = await fetch("/api/health", { signal: ctl.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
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
