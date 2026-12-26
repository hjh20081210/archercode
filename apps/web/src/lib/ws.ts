import { useCallback, useEffect, useState } from "react";
import type { ClientMessage, ServerMessage, WorkspaceState } from "@archercode/shared";

/**
 * WebSocket 单例：整个应用共享一条连接（多组件调用 useWorkspace 安全）。
 * 认证（auth.app）由 App 在连接建立后发送，所有组件共用同一角色。
 */

type Listener = (msg: ServerMessage) => void;

const listeners = new Set<Listener>();
const connectedSubs = new Set<(v: boolean) => void>();
let ws: WebSocket | null = null;
let retry = 0;
let connectedFlag = false;

function notifyConnected(v: boolean): void {
  connectedFlag = v;
  connectedSubs.forEach((f) => f(v));
}

function connect(): void {
  if (typeof window === "undefined" || ws) return;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const socket = new WebSocket(`${proto}://${location.host}/ws`);
  ws = socket;

  socket.onopen = () => {
    retry = 0;
    notifyConnected(true);
  };

  socket.onmessage = (raw) => {
    try {
      const msg = JSON.parse(String(raw.data)) as ServerMessage;
      for (const fn of listeners) fn(msg);
    } catch {
      /* ignore */
    }
  };

  socket.onclose = () => {
    ws = null;
    notifyConnected(false);
    const delay = Math.min(1000 * 2 ** retry++, 15000);
    setTimeout(connect, delay);
  };

  socket.onerror = () => undefined;
}

function sendRaw(msg: ClientMessage): void {
  ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg));
}

export function useWorkspace() {
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [connected, setConnected] = useState(connectedFlag);

  useEffect(() => {
    connect();
    const onConn = (v: boolean) => setConnected(v);
    connectedSubs.add(onConn);

    const listener: Listener = (msg) => {
      const dbg = ((window as any).__dbg ??= { evCount: 0, lastEvent: null, lastState: null });
      if (msg.type === "agent.event") {
        dbg.evCount++;
        dbg.lastEvent = { sessionId: msg.event.sessionId, kind: msg.event.kind, title: msg.event.title };
      }
      if (msg.type === "state") {
        dbg.lastState = { sessions: msg.state.sessions.map((x) => x.id + ":" + x.mode + ":" + x.events.length) };
        setState(msg.state);
      } else if (msg.type === "agent.event") {
        // 增量合并，事件实时呈现（不等下一次全量快照）
        setState((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            sessions: prev.sessions.map((s) =>
              s.id === msg.event.sessionId && !s.events.some((e) => e.id === msg.event.id)
                ? { ...s, events: [...s.events, msg.event] }
                : s
            ),
          };
        });
      } else if (msg.type === "dot.event") {
        setState((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            dots: prev.dots.map((d) => (d.id === msg.dotId ? { ...d, activity: [...d.activity, msg.event] } : d)),
          };
        });
      }
    };
    listeners.add(listener);

    if (ws?.readyState === WebSocket.OPEN && connectedFlag) setConnected(true);

    return () => {
      listeners.delete(listener);
      connectedSubs.delete(onConn);
    };
  }, []);

  const send = useCallback((msg: ClientMessage) => sendRaw(msg), []);

  /** 订阅增量事件（agent/dot/terminal/auth/presence），返回取消函数 */
  const onEvent = useCallback((fn: Listener) => {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);

  return { state, connected, send, onEvent };
}
