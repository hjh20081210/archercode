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


## GitHub 登录与沙箱工作区（Phase 1）

1. **登录**：点击左侧栏 GitHub 图标 → 粘贴 Personal Access Token（`repo` 权限）即可；若配置了 OAuth App（`GITHUB_CLIENT_ID/SECRET`，回调 `<origin>/api/auth/github/callback`），弹窗会额外显示 OAuth 登录按钮。Token 保存在服务端 `data/auth.json`（0600，gitignore），不会进入代码库。
2. **绑定仓库**：IDE 模式工具栏输入 `owner/repo` 绑定（校验存在性），侧栏与顶栏显示仓库徽标。
3. **开通工作区**：一键开通 → 服务端 clone 仓库到 `data/workspaces/<projectId>`（token 走 HTTP header，不写入 `.git/config`）。
4. **code-server 自动开通**：检测到 Docker 时自动 `docker run codercom/code-server` 并映射随机端口，地址自动回填到 IDE 模式（iframe）；无 Docker 时回退本地目录模式，装好 Docker 后点「重新开通」即可。

## Agent 真实工具执行（Phase 2）

CLI 模式有两个 Tab：**Agent**（Plan/Act 对话）与 **Shell**（工作区真终端，node-pty / script 回退）。

Agent 在项目工作区内执行真实工具（**18 件**，参照 MCP 官方 servers / browser-use / playwright-mcp / OpenHands）：

| 工具 | 审批 | 说明 |
|---|---|---|
| `list_files` / `read_file` / `write_file` | 写 ✅ | 文件读取/写入（路径限制在工作区内） |
| `run_command` | ✅ | 工作目录执行命令（120s 超时，输出截断） |
| `git_diff` | — | git status + diff 汇总 |
| `search_files` | — | 代码库全文检索（递归 grep，glob 过滤） |
| `http_fetch` | — | 网页抓取 → 纯文本（去脚本/样式/标签） |
| `web_search` | — | 联网搜索（DuckDuckGo 免 Key，不可达时优雅降级） |
| `read_document` | — | PDF / DOCX / XLSX / PPTX / CSV → 纯文本 |
| `sql_query` | — | SQLite 只读查询（内置 node:sqlite，上限 100 行） |
| `analyze_image` | — | **识图**：视觉模型理解图片（path/url），未配置时返回本地元信息 |
| `generate_image` | — | **AI 生图**（OpenAI 兼容 /images/generations） |
| `transcribe_audio` | — | 语音转文字（OpenAI 兼容 whisper） |
| `text_to_speech` | — | 文字转语音，生成 mp3 到工作区 |
| `browser_screenshot` | — | 网页截图（服务端装 playwright 后启用，可衔接 analyze_image） |
| `memory_save` / `memory_search` | — | 跨会话长期记忆（标签 + 关键词检索） |
| `get_time` | — | 当前时间（IANA 时区） |

- **审批门控**（Claude Code 式）：`write_file` / `run_command` 默认暂停等待你在 UI 点「批准 / 拒绝」；`AGENT_AUTO_APPROVE=true` 跳过（无人值守有风险）。其余工具全部免审批。
- **多模态工具自动复用 BYOK**：识图/生图/语音用「设置 → 模型」里配置的 OpenAI 兼容 / Anthropic 提供方；未配置时优雅引导，不中断 Agent 循环。
- 适配器：`mock`（离线模拟）/ `local`（真实工具确定性演示，无需 LLM）/ `openai` / `anthropic`（真实 LLM 工具调用循环）。
- 所有路径限制在项目工作区内（拒绝 `..` 逃逸）；需先在 IDE 模式开通工作区。

## 并行工作流与自动 PR（Phase 4）

- **每任务独立 git worktree**：派发的任务各自在 `data/workspaces/<projectId>/wt/<taskId>` 的独立 worktree 中执行，多个 Agent 并行互不覆盖（与 Claude Code 的 worktree 并行模式一致）。
- **自动创建 PR**：任务完成进入「待审」后，看板点「创建 PR」→ 提交 worktree 变更 → 推送分支 `archercode/<taskId>` → GitHub API 创建 PR → 任务转「完成」并显示 PR 链接。
- **GitHub Actions 集成**：`POST /api/github/dispatch {repo, workflowId, ref, inputs}` 手动触发仓库 workflow。
- 前置：项目已绑定仓库、工作区已开通、已连接 GitHub。

## BYOK 多模型与协作（Phase 5）

**模型（BYOK）**
- 顶栏设置（✳ 图标）→「模型与设置」：添加 OpenAI 兼容端点（OpenAI / Ollama / OpenRouter / vLLM…）或 Anthropic，填 Base URL、模型 ID、API Key（本地 Ollama 可留空），支持「测试」连通、编辑、删除。
- Key 仅存服务端 `data/models.json`（gitignore，接口脱敏显示）。
- CLI 输入栏模型下拉可随时切换；任务会话记住选择（`session.modelId`）；内置 `Mock（模拟）` 与 `Local（真实工具，无需 API）` 开箱即用。
- 解析顺序：会话选择 > 内置 > 环境变量 `AGENT_ADAPTER`。

**实时协作**
- 在线状态：连接后自动广播，顶栏显示协作者头像（多端同屏）。
- 任务评论：看板任务卡「💬 评论」展开，回车发送，实时同步到所有端。

## 角色权限与共享终端（Phase 6）

**角色权限**
- 三级角色：**管理员 owner**（全部权限：模型、用户、工作区、Agent、终端）> **成员 dev**（执行任务、审批、评论、共享终端）> **只读 viewer**（未登录默认：查看看板、会话流与终端输出）
- 首次启动自动生成管理员凭证并打印在服务端日志；侧栏头像 →「账号与角色」登录；管理员在「模型与设置 → 用户与角色」创建成员/只读账号并发放令牌（仅显示一次）
- WS 与 REST 全链路门控：`WS_MIN_ROLE` 按 消息类型 检查；REST 敏感路由 `requireRole()` 中间件；登录后服务端补发全量状态，客户端自动重试此前被拒操作
- 凭证存 `data/users.json`（gitignore）

**共享终端**
- Shell 是**项目级共享 PTY**：同项目同名终端多端附加同一会话，双端输入实时互见（输出广播所有端）
- 常驻不随连接断开关闭，闲置 30 分钟自动回收；输入时广播「某某 正在输入…」指示
- 只读身份可看输出，无法输入；关闭终端需 dev 权限

## 通知与团队计量（Phase 7）

**推送通知**
- Agent 事件驱动：**请求审批 / 任务完成 / 执行出错** → WS 广播 `notification` → 应用内 toast（右下角，6s 自动消失）
- 设置 →「通知与用量」→「开启」浏览器桌面通知（Notification API），后台标签页也能收到
- 移动端原生推送可经 Tauri 插件扩展（壳已就绪）

**团队计量**
- 按用户统计：提问 / 审批 / 评论 / 终端 / PR / 最近活跃
- 全局统计：工具调用次数、LLM Tokens（usage 可得时按模型计入）
- `GET /api/metrics`（dev+）、`DELETE` 重置（owner）；数据存 `data/metrics.json`

## 多端互通

服务端是唯一状态源（`apps/server/data/state.json` 持久化），所有客户端经 WebSocket 收发全量状态 + 增量事件：
手机发起任务 → 电脑看到 Agent 执行 → 平板审批 → 手机收到完成通知。

## 桌面/移动端打包（Tauri 2）

见 `apps/desktop/README.md`。需要 Rust 工具链：`npm run tauri dev` / `tauri android init` / `tauri ios init`。

## 路线图

- Phase 0 ✅ Monorepo 脚手架、四模式 UI、Agent Gateway（mock + LLM 规划适配器）、Dots Runtime
- Phase 1 ✅ GitHub 登录（PAT + OAuth）、仓库列表与绑定、clone 到沙箱工作区、Docker code-server 自动开通回填
- Phase 2 ✅ Agent 真实工具执行（list/read/write/run/git_diff + 审批门控 + LLM 工具循环）、PTY 真终端（CLI 双 Tab）
- Phase 3 🔶 发布流水线：`release.yml`（tag 触发三平台桌面构建）+ `mobile.yml`（Android debug APK，workflow_dispatch）→ 待 Rust/SDK 环境实机验证
- Phase 4 ✅ 每任务独立 git worktree 并行执行、自动创建 PR、GitHub Actions dispatch
- Phase 5 ✅ BYOK 多模型（OpenAI 兼容 / Anthropic，连通测试，会话级选择）、在线状态、任务评论
- Phase 6 ✅ 角色权限（owner/dev/viewer 全链路门控 + 用户管理）、共享终端（多端同屏共写、typing 指示、常驻回收）
- Phase 7 ✅ 推送通知（应用内 toast + 浏览器桌面通知）、团队计量（按用户/模型用量）
- 后续：iOS 打包实机、原生推送网关（APNs/FCM）、团队计量计费

## License

MIT
