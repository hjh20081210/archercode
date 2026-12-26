# ArcherCode 桌面 / 移动端（Tauri 2）

一套代码打包：**Windows / macOS / Linux 桌面** + **iOS / Android 移动端**。
壳内直接加载 `apps/web`（同一套 React 前端），状态与 Web 端经服务端 WebSocket 实时互通。

## 前置要求

- Node.js ≥ 20
- Rust 工具链（`curl https://sh.rustup.rs -sSf | sh`）
- 平台依赖：Windows 需 WebView2（系统自带）；macOS 需 Xcode CLT；Linux 需 webkit2gtk 等

## 开发与打包

```bash
# 根目录执行
npm install

# 桌面开发（Win / macOS / Linux）
npm run dev -w apps/desktop

# 打包桌面安装包
npm run build -w apps/desktop

# 初始化移动端目标（一次性）
cd apps/desktop
npx tauri android init
npx tauri ios init

# 移动端开发 / 打包
npx tauri android dev
npx tauri ios dev
```

> 注：移动端打包需要在 macOS（iOS）/ 配置好 Android SDK 的机器上执行，CI 中由 GitHub Actions 接管（Phase 3）。

## 连接自托管服务端

壳默认加载本地 Vite dev server（开发期）。生产构建请修改 `src-tauri/tauri.conf.json` 的 `build.frontendDist` 与 `app.windows[].url` 指向你的 ArcherCode 服务端地址。
