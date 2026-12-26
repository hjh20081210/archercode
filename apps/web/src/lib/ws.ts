import { useEffect, useRef, useState } from "react";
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
          if (msg.type === "state") setState(msg.state);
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

  const send = (msg: ClientMessage) => {
    wsRef.current?.readyState === WebSocket.OPEN && wsRef.current.send(JSON.stringify(msg));
  };

  /** 订阅增量事件（agent.event / dot.event） */
  const onEvent = (fn: (msg: ServerMessage) => void) => {
    listenersRef.current.add(fn);
    return () => listenersRef.current.delete(fn);
  };

  return { state, connected, send, onEvent };
}
