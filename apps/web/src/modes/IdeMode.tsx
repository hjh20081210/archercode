import { useState } from "react";

/**
 * IDE 模式：嵌入 code-server（浏览器版 VS Code，Coder 开源，MIT）。
 * 服务器侧启动示例：
 *   docker run -d --name archer-ide -p 8443:8080 -v "$PWD/workspaces:/home/coder/project" codercom/code-server
 * Phase 1 将由服务端容器编排自动开通。
 */
export function IdeMode() {
  const [url, setUrl] = useState(() => localStorage.getItem("archer.ideUrl") ?? "");
  const [savedUrl, setSavedUrl] = useState(url);

  const save = () => {
    localStorage.setItem("archer.ideUrl", url.trim());
    setSavedUrl(url.trim());
  };

  if (savedUrl) {
    return (
      <iframe
        title="ArcherCode IDE"
        src={savedUrl}
        className="h-full w-full border-0 bg-[#0d1117]"
        allow="clipboard-read; clipboard-write"
      />
    );
  }

  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="mb-1 text-lg font-semibold text-slate-100">接入 IDE 工作区</h2>
        <p className="mb-4 text-sm text-slate-400">
          填入你的 code-server 地址（如 http://localhost:8443）。IDE 与 CLI/Workflow/Dots 共享同一云端工作区，模式切换不丢上下文。
        </p>
        <div className="flex gap-2">
          <input
            className="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none focus:border-violet-500"
            placeholder="http://localhost:8443"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
          <button onClick={save} className="rounded bg-violet-500/30 px-4 py-2 text-sm text-violet-200 hover:bg-violet-500/40">
            连接
          </button>
        </div>
        <pre className="mt-4 overflow-x-auto rounded bg-[#0d1117] p-3 text-xs text-slate-400">{`docker run -d --name archer-ide -p 8443:8080 \\
  -v "$PWD/workspaces:/home/coder/project" \\
  codercom/code-server`}</pre>
        <p className="mt-3 text-xs text-slate-500">Phase 1 之后，服务端将自动为每个项目编排工作区容器并回填此地址。</p>
      </div>
    </div>
  );
}
