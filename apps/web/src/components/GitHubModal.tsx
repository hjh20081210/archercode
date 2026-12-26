import { useEffect, useState } from "react";
import { api } from "../lib/api";

interface Props {
  open: boolean;
  onClose: () => void;
  user: string | null;
  onUserChange: (user: string | null) => void;
}

interface RepoItem {
  fullName: string;
  private: boolean;
  stars: number;
  pushedAt: string;
}

/** GitHub 连接弹窗：PAT 登录 / OAuth 登录 / 已登录仓库列表 */
export function GitHubModal({ open, onClose, user, onUserChange }: Props) {
  const [oauth, setOauth] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [repos, setRepos] = useState<RepoItem[]>([]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    api<{ oauth: boolean; user: string | null }>("/api/auth/config").then((c) => {
      setOauth(c.oauth);
      onUserChange(c.user);
    });
  }, [open, onUserChange]);

  useEffect(() => {
    if (!open || !user) {
      setRepos([]);
      return;
    }
    api<{ repos: RepoItem[] }>("/api/github/repos").then((r) => setRepos(r.repos ?? [])).catch(() => setRepos([]));
  }, [open, user]);

  if (!open) return null;

  const connect = async () => {
    if (!token.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ login: string }>("/api/auth/token", { method: "POST", body: JSON.stringify({ token: token.trim() }) });
      onUserChange(r.login);
      setToken("");
    } catch (e: any) {
      setError(e?.message ?? "连接失败");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await api("/api/auth/logout", { method: "POST" });
    onUserChange(null);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()}>
        <div className="mb-1 serif text-[18px]">连接 GitHub</div>
        <p className="mb-5 text-[12.5px] leading-relaxed text-[var(--text-2)]">
          登录后可绑定仓库、clone 到工作区，并在 Phase 4 自动创建 PR。
        </p>

        {user ? (
          <>
            <div className="mb-4 flex items-center justify-between rounded-xl bg-[var(--bg-elev)] px-3.5 py-2.5">
              <div className="flex items-center gap-2.5">
                <span className="rail-avatar" style={{ width: 26, height: 26 }}>{user[0]?.toUpperCase()}</span>
                <div>
                  <div className="text-[13.5px] font-medium">{user}</div>
                  <div className="text-[11px] text-[var(--text-3)]">已连接</div>
                </div>
              </div>
              <button onClick={logout} className="btn btn-ghost btn-sm">登出</button>
            </div>

            <div className="side-label mb-2">仓库</div>
            <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
              {repos.length === 0 && <div className="py-2 text-[12px] text-[var(--text-3)]">未能读取仓库列表（token 需 repo 权限）。</div>}
              {repos.slice(0, 12).map((r) => (
                <div key={r.fullName} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] hover:bg-[var(--bg-elev)]">
                  <span className="flex-1 truncate text-[var(--text)]">{r.fullName}</span>
                  <span className="mono text-[10.5px] text-[var(--text-3)]">★ {r.stars}</span>
                  {r.private && <span className="pill st-idle">私有</span>}
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="flex gap-2">
              <input
                className="input flex-1"
                type="password"
                placeholder="粘贴 GitHub Personal Access Token（repo 权限）"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && connect()}
              />
              <button onClick={connect} disabled={busy} className="btn btn-ink">
                {busy ? "校验中…" : "连接"}
              </button>
            </div>
            {error && <div className="mt-2 text-[12px] text-[var(--bad)]">{error}</div>}
            {oauth && (
              <>
                <div className="pop-sep my-4" />
                <a className="btn btn-ghost w-full" href="/api/auth/github">使用 GitHub OAuth 登录</a>
              </>
            )}
            <p className="mt-4 text-[11px] leading-relaxed text-[var(--text-3)]">
              Token 仅保存在服务端 <span className="mono">data/auth.json</span>（已加入 .gitignore，权限 0600），不会进入代码库。
            </p>
          </>
        )}
      </div>
    </div>
  );
}
