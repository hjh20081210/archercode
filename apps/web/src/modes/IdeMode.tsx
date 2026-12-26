import { useCallback, useEffect, useState } from "react";
import type { Project, WorkspaceInfo } from "@archercode/shared";
import { api } from "../lib/api";

interface Props {
  project: Project;
  canOperate: boolean;
}

interface Meta {
  fullName: string;
  description: string | null;
  stars: number;
}

/** IDE 模式：绑定仓库 → 一键开通工作区 → code-server 地址自动回填 */
export function IdeMode({ project, canOperate }: Props) {
  const [ws, setWs] = useState<WorkspaceInfo>({ status: "none" });
  const [sandbox, setSandbox] = useState<"docker" | "local">("local");
  const [meta, setMeta] = useState<Meta | null>(null);
  const [repoInput, setRepoInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ workspace: WorkspaceInfo; sandbox: "docker" | "local" }>(
        `/api/projects/${project.id}/workspace`
      );
      setWs(r.workspace ?? { status: "none" });
      setSandbox(r.sandbox);
    } catch {
      /* 项目可能尚未同步 */
    }
  }, [project.id]);

  useEffect(() => {
    load();
  }, [load, project.repo]);

  // 开通中轮询状态
  useEffect(() => {
    if (ws.status !== "creating") return;
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [ws.status, load]);

  useEffect(() => {
    if (!project.repo) {
      setMeta(null);
      return;
    }
    api<Meta>(`/api/github/info?repo=${encodeURIComponent(project.repo)}`).then(setMeta).catch(() => setMeta(null));
  }, [project.repo]);

  const bindRepo = async () => {
    if (!repoInput.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/projects/${project.id}/repo`, { method: "POST", body: JSON.stringify({ repo: repoInput.trim() }) });
      setRepoInput("");
      await load();
    } catch (e: any) {
      setError(e?.message ?? "绑定失败");
    } finally {
      setBusy(false);
    }
  };

  const ensure = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ workspace: WorkspaceInfo }>(`/api/projects/${project.id}/workspace`, { method: "POST" });
      setWs(r.workspace);
    } catch (e: any) {
      setError(e?.message ?? "开通失败");
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    await api(`/api/projects/${project.id}/workspace`, { method: "DELETE" });
    await load();
  };

  const statusPill = (() => {
    switch (ws.status) {
      case "creating":
        return <span className="pill st-thinking dot-blink">开通中…</span>;
      case "ready":
        return (
          <span className="pill st-working">
            {ws.mode === "docker" ? "Docker · code-server" : "本地目录模式"}
          </span>
        );
      case "error":
        return <span className="pill st-blocked">失败</span>;
      default:
        return <span className="pill st-idle">未开通</span>;
    }
  })();

  return (
    <div className="content-pad">
      {/* 工具栏：仓库 + 工作区状态与操作 */}
      <div className="toolbar">
        {project.repo ? (
          <div className="flex min-w-0 items-center gap-2">
            <a className="repo-link" href={`https://github.com/${project.repo}`} target="_blank" rel="noreferrer">
              ↗ {project.repo}
            </a>
            {meta && (
              <span className="mono text-[11px] text-[var(--text-3)]">
                ★ {meta.stars}
                {meta.description ? ` · ${meta.description.slice(0, 40)}` : ""}
              </span>
            )}
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <input
              className="input flex-1 max-w-80"
              placeholder="绑定 GitHub 仓库，如 owner/repo"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && bindRepo()}
            />
            <button onClick={bindRepo} disabled={busy || !canOperate} className="btn btn-ghost btn-sm">绑定</button>
          </div>
        )}

        <div className="flex-1" />

        {statusPill}
        {ws.status === "ready" || ws.status === "error" ? (
          <>
            <button onClick={ensure} disabled={busy || !canOperate} className="btn btn-ghost btn-sm">重新开通</button>
            <button onClick={stop} disabled={!canOperate} className="btn btn-ghost btn-sm">停止</button>
          </>
        ) : (
          <button onClick={ensure} disabled={busy || !project.repo} className="btn btn-ink btn-sm">
            {ws.status === "creating" ? "开通中…" : "开通工作区"}
          </button>
        )}
      </div>

      {error && <div className="mb-2 text-[12px] text-[var(--bad)]">{error}</div>}
      {ws.status === "error" && ws.error && (
        <div className="mb-2 rounded-xl bg-[var(--bg-elev)] px-3 py-2 text-[12px] text-[var(--bad)]">{ws.error}</div>
      )}

      {/* code-server iframe */}
      {ws.codeServerUrl ? (
        <div className="ide-frame">
          <iframe title="ArcherCode IDE" src={ws.codeServerUrl} allow="clipboard-read; clipboard-write" />
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="card w-full max-w-md p-7">
            <h2 className="serif mb-1 text-[19px]">IDE 工作区</h2>
            {project.repo ? (
              <>
                <p className="mb-4 text-[13px] leading-relaxed text-[var(--text-2)]">
                  已绑定 <span className="mono">{project.repo}</span>。开通后服务端会 clone 仓库到沙箱工作区，
                  {sandbox === "docker" ? "并自动拉起 code-server（浏览器版 VS Code）" : "检测到 Docker 后还会自动拉起 code-server"}。
                </p>
                {sandbox === "local" && (
                  <p className="mb-4 rounded-xl bg-[var(--bg-elev)] px-3 py-2 text-[11.5px] leading-relaxed text-[var(--text-3)]">
                    当前环境未检测到 Docker：将使用本地目录模式（{ws.dir ? ws.dir.split("/").slice(-2).join("/") : "data/workspaces/<project>"}）。
                    安装 Docker 后点「重新开通」即可自动拉起 code-server 并回填到此页。
                  </p>
                )}
                <button onClick={ensure} disabled={busy || !canOperate} className="btn btn-ink w-full">
                  {ws.status === "creating" ? "开通中…" : "开通工作区"}
                </button>
              </>
            ) : (
              <p className="text-[13px] leading-relaxed text-[var(--text-2)]">
                先在上方绑定一个 GitHub 仓库，即可一键开通沙箱工作区。IDE 与 CLI / Workflow / Dots 共享同一工作区，切换模式不丢上下文。
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
