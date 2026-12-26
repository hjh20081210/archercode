import { useEffect, useState } from "react";
import type { Role } from "@archercode/shared";
import { api } from "../lib/api";

interface Props {
  open: boolean;
  onClose: () => void;
  me: { name: string | null; role: Role };
  onAuthChange: (me: { name: string | null; role: Role }) => void;
}

/** 应用登录：成员凭证（name + token）→ 决定角色（viewer/dev/owner） */
export function AuthModal({ open, onClose, me, onAuthChange }: Props) {
  const [name, setName] = useState(() => localStorage.getItem("archer.app.name") ?? "");
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) setError(null);
  }, [open]);

  if (!open) return null;

  const login = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ name: string; role: Role }>("/api/auth/app", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), token: token.trim() }),
      });
      localStorage.setItem("archer.app.token", token.trim());
      localStorage.setItem("archer.app.name", r.name);
      onAuthChange({ name: r.name, role: r.role });
      setToken("");
      onClose();
    } catch (e: any) {
      setError(e?.message ?? "登录失败");
    } finally {
      setBusy(false);
    }
  };

  const logout = () => {
    localStorage.removeItem("archer.app.token");
    localStorage.removeItem("archer.app.name");
    onAuthChange({ name: null, role: "viewer" });
    onClose();
  };

  const ROLE_LABEL: Record<Role, string> = { owner: "管理员", dev: "成员", viewer: "只读访客" };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()}>
        <div className="mb-1 serif text-[18px]">账号与角色</div>
        <p className="mb-5 text-[12.5px] leading-relaxed text-[var(--text-2)]">
          未登录为只读访客。成员凭证由管理员在「模型与设置 → 用户」中创建（角色：管理员 / 成员）。
        </p>

        {me.name ? (
          <div className="mb-4 flex items-center justify-between rounded-xl bg-[var(--bg-elev)] px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <span className="rail-avatar" style={{ width: 26, height: 26 }}>{me.name[0]?.toUpperCase()}</span>
              <div>
                <div className="text-[13.5px] font-medium">{me.name}</div>
                <div className="text-[11px] text-[var(--text-3)]">{ROLE_LABEL[me.role]}</div>
              </div>
            </div>
            <button onClick={logout} className="btn btn-ghost btn-sm">退出登录</button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <input className="input" placeholder="用户名" value={name} onChange={(e) => setName(e.target.value)} />
              <input className="input" type="password" placeholder="访问令牌" value={token} onChange={(e) => setToken(e.target.value)} />
            </div>
            {error && <div className="mt-2 text-[12px] text-[var(--bad)]">{error}</div>}
            <button onClick={login} disabled={busy || !token.trim()} className="btn btn-ink mt-3 w-full">
              {busy ? "校验中…" : "登录"}
            </button>
          </>
        )}

        <div className="pop-sep my-4" />
        <div className="space-y-1 text-[11.5px] leading-relaxed text-[var(--text-3)]">
          <div><b className="text-[var(--text-2)]">管理员</b> — 全部权限（模型、用户、工作区、Agent、终端）</div>
          <div><b className="text-[var(--text-2)]">成员</b> — 执行任务、审批、评论、共享终端</div>
          <div><b className="text-[var(--text-2)]">只读访客</b> — 查看看板、会话流与终端输出</div>
        </div>
      </div>
    </div>
  );
}
