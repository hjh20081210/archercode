# ArcherCode

跨端 Vibe Coding 与 AI 工作流平台。一次构建，六端复用：**Web / Windows / macOS / Linux / iOS / Android**。

在同一项目内无缝切换四种模式，会话与上下文全程跟随：

| 模式 | 形态 | 参考产品 |
|---|---|---|
| ⌨ CLI | xterm.js 终端 + Plan/Act Agent 循环 | Claude Code / OpenCode |
| 🖥 IDE | 嵌入 code-server（浏览器版 VS Code） | GitHub Codespaces |
| 🧭 Workflow | 任务看板 + Agent 执行 + 自动流转 | OpenAI Codex 云端任务 |
| 🫧 Dots | 常驻自主 Agent：每只 Dot 持续朝目标工作、从反馈学习 | OpenAI DevDay 2026「Dots」 |

## 快速开始

```bash
npm install

# 终端 1：启动服务端（http://localhost:8080）
npm run dev:server

# 终端 2：启动 Web（http://localhost:5173）
npm run dev:web
```

默认 `AGENT_ADAPTER=mock`（离线模拟 Plan/Act）。接入真实大模型：

```bash
cp .env.example .env
# 设置 AGENT_ADAPTER=openai|anthropic 及对应 API Key、模型名
```

## 目录结构

```
apps/server    Node.js 服务端：会话中枢、Agent Gateway、Dots Runtime、GitHub Service、(Phase 2) 沙箱编排
apps/web       React + Vite + Tailwind 前端：四种模式视图、WebSocket 同步
apps/desktop   Tauri 2 壳：桌面三平台 + iOS/Android 打包（Phase 3 启用）
packages/shared 共享类型与 WS 协议
```

## 界面设计

视觉语言参照 Claude 桌面端 / OpenAI Codex / Trae：暖白纸感、衬线标题、发丝级分隔线、单一陶土色强调、克制的留白与圆角卡片。
顶栏可切换三套背景主题：**暖白**（默认）/ **暖夜**（暖调深色）/ **墨黑**（Trae 式冷黑），偏好本地持久化。


## 多端互通

服务端是唯一状态源（`apps/server/data/state.json` 持久化），所有客户端经 WebSocket 收发全量状态 + 增量事件：
手机发起任务 → 电脑看到 Agent 执行 → 平板审批 → 手机收到完成通知。

## 桌面/移动端打包（Tauri 2）

见 `apps/desktop/README.md`。需要 Rust 工具链：`npm run tauri dev` / `tauri android init` / `tauri ios init`。

## 路线图

- Phase 0 ✅ Monorepo 脚手架、四模式 UI、Agent Gateway（mock + LLM 规划适配器）、Dots Runtime
- Phase 1 🔶 GitHub 仓库关联（项目可绑定 GitHub 仓库、/api/github/info 元数据查询）→ 沙箱工作区容器编排 + code-server 自动开通 + OAuth
- Phase 2 真实工具执行（文件读写 / 命令 / diff 回放）、PTY 终端
- Phase 3 Tauri 桌面/移动端打包、推送通知
- Phase 4 Workflow 并行沙箱任务、自动 PR、GitHub Actions 集成
- Phase 5 BYOK 多模型、团队协作

## License

MIT
