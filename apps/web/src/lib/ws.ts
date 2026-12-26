import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, ServerMessage, WorkspaceState } from "@archercode/shared";

/**
 * WebSocket 客户端：连接服务端 /ws，自动重连，维护最新 WorkspaceState。
 */
export function useWorkspace() {
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const retry = useRef(0);
  const listenersRef = useRef<Set<(msg: ServerMessage) => void>>(new Set());

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${proto}://${location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        retry.current = 0;
        setConnected(true);
      };
      ws.onmessage = (raw) => {
        try {
          const msg = JSON.parse(String(raw.data)) as ServerMessage;
          if (msg.type === "state") {
            setState(msg.state);
          } else if (msg.type === "agent.event") {
            // 增量合并，保证事件实时呈现（不等待下一次全量快照）
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    sessions: prev.sessions.map((s) =>
                      s.id === msg.event.sessionId && !s.events.some((e) => e.id === msg.event.id)
                        ? { ...s, events: [...s.events, msg.event] }
                        : s
                    ),
                  }
                : prev
            );
          } else if (msg.type === "dot.event") {
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    dots: prev.dots.map((d) =>
                      d.id === msg.dotId ? { ...d, activity: [...d.activity, msg.event] } : d
                    ),
                  }
                : prev
            );
          }
          for (const fn of listenersRef.current) fn(msg);
        } catch {
          /* ignore */
        }
      };
      ws.onclose = () => {
        setConnected(false);
        if (!closed) {
          const delay = Math.min(1000 * 2 ** retry.current++, 15000);
          timer = setTimeout(connect, delay);
        }
      };
      ws.onerror = () => ws.close();
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      wsRef.current?.close();
    };
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    wsRef.current?.readyState === WebSocket.OPEN && wsRef.current.send(JSON.stringify(msg));
  }, []);

  /** 订阅增量事件（agent.event / dot.event / terminal.*），返回取消函数 */
  const onEvent = useCallback((fn: (msg: ServerMessage) => void) => {
    listenersRef.current.add(fn);
    return () => listenersRef.current.delete(fn);
  }, []);

  return { state, connected, send, onEvent };
}
