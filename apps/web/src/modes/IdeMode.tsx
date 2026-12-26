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
      <div className="ide-frame">
        <iframe title="ArcherCode IDE" src={savedUrl} allow="clipboard-read; clipboard-write" />
      </div>
    );
  }

  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="card w-full max-w-md p-7">
        <h2 className="serif mb-1 text-[19px] text-[var(--text)]">接入 IDE 工作区</h2>
        <p className="mb-5 text-[13px] leading-relaxed text-[var(--text-2)]">
          填入你的 code-server 地址。IDE 与 CLI / Workflow / Dots 共享同一工作区，切换模式不丢上下文。
        </p>
        <div className="flex gap-2">
          <input
            className="input flex-1"
            placeholder="http://localhost:8443"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
          <button onClick={save} className="btn btn-ink">连接</button>
        </div>
        <pre className="mono mt-5 overflow-x-auto rounded-xl bg-[var(--terminal)] p-3.5 text-[11px] leading-relaxed text-[var(--terminal-muted)]">{`docker run -d --name archer-ide -p 8443:8080 \\
  -v "$PWD/workspaces:/home/coder/project" \\
  codercom/code-server`}</pre>
        <p className="mt-3 text-[11.5px] text-[var(--text-3)]">Phase 1 之后，服务端将自动为每个项目编排工作区容器并回填此地址。</p>
      </div>
    </div>
  );
}
