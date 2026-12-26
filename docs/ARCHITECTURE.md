# 架构总览

```
客户端（React，一套代码）
  Web(PWA) │ Tauri 桌面(Win/Mac/Linux) │ Tauri 移动(iOS/Android)
        │ WebSocket /ws：全量状态 + 增量事件
服务端 Node.js(Fastify + ws)
  ├─ Session Hub        项目/会话/模式状态，JSON 持久化（→ Phase 1 SQLite/Postgres）
  ├─ Agent Gateway      Plan/Act 循环；适配器：mock │ openai │ anthropic（→ Phase 2 沙箱真执行）
  ├─ Dots Runtime       常驻 Agent：心跳循环、目标推进、反馈记忆（模仿 OpenAI Dots）
  └─ (Phase 1) Sandbox  Docker 容器编排：每项目一个工作区 + code-server
```

## 为什么这样选型

- **React + Tailwind + Vite**：Monaco/xterm/React Flow 生态最大，Web 直接可跑，桌面/移动仅是壳。
- **Tauri 2**：一套 Rust 壳覆盖 6 端，包体 ~10MB（Electron ~150MB）。
- **code-server（MIT）**：浏览器版 VS Code 的成熟方案（Coder 维护，75k+ stars），IDE 模式以 iframe/URL 接入。
- **Agent Gateway 适配器模式**：mock 离线可演示；openai/anthropic 适配器负责真实规划；工具执行在 Phase 2 接入沙箱后启用（对标 Claude Code 工具循环与 Codex 云端沙箱）。
- **Dots Runtime**：服务端心跳驱动（默认 8s tick），Dot 状态机 idle→thinking→working→blocked→celebrating，feedback 写入 memories（长期偏好），对标 OpenAI DevDay 2026「always-on Dots」理念。

## WS 协议

客户端 → 服务端：`project.create / session.create / session.switch-mode / agent.prompt / agent.stop / task.create / task.move / dot.create / dot.feedback / dot.set-active`
服务端 → 客户端：`state`（全量快照）/ `agent.event` / `dot.event` / `error`

类型定义见 `packages/shared/src/index.ts`，前后端共享。
