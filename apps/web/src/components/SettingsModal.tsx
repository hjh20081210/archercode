import { useEffect, useState } from "react";
import type { AppUserMasked, ModelProvider, Role } from "@archercode/shared";
import { api } from "../lib/api";

interface Props {
  open: boolean;
  onClose: () => void;
  me: { name: string | null; role: Role };
  onAuthChange: (me: { name: string | null; role: Role }) => void;
}

interface Form {
  name: string;
  type: ModelProvider["type"];
  baseUrl: string;
  model: string;
  apiKey: string;
}

const EMPTY: Form = { name: "", type: "openai-compatible", baseUrl: "https://api.openai.com/v1", model: "gpt-4o", apiKey: "" };

/** 设置：BYOK 多模型管理（OpenAI 兼容 / Anthropic），含连通性测试 */
export function SettingsModal({ open, onClose, me, onAuthChange }: Props) {
  const [providers, setProviders] = useState<ModelProvider[]>([]);
  const [form, setForm] = useState<Form>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<Record<string, string>>({});
  const [users, setUsers] = useState<AppUserMasked[] | null>(null);
  const [newUser, setNewUser] = useState<{ name: string; role: Role }>({ name: "", role: "dev" });
  const [issued, setIssued] = useState<{ name: string; token: string } | null>(null);
  const [metrics, setMetrics] = useState<any>(null);
  const [notifState, setNotifState] = useState(
    () => (typeof Notification === "undefined" ? "unsupported" : Notification.permission)
  );

  const load = () =>
    api<{ providers: ModelProvider[] }>("/api/models").then((r) => setProviders(r.providers ?? [])).catch(() => undefined);

  useEffect(() => {
    if (!open) return;
    load();
    if (me.role === "owner") {
      api<{ users: AppUserMasked[] }>("/api/users").then((r) => setUsers(r.users ?? [])).catch(() => setUsers(null));
    }
    if (me.role !== "viewer") {
      api("/api/metrics").then(setMetrics).catch(() => setMetrics(null));
    }
  }, [open, me.role]);

  if (!open) return null;

  const submit = async () => {
    setBusy(true);
    try {
      await api("/api/models", { method: "POST", body: JSON.stringify({ ...form, id: editingId ?? undefined }) });
      setForm(EMPTY);
      setEditingId(null);
      await load();
    } catch {
      /* ignore */
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    await api(`/api/models/${id}`, { method: "DELETE" });
    await load();
  };

  const runTest = async (id: string) => {
    setTest((t) => ({ ...t, [id]: "测试中…" }));
    const r = await api<{ ok: boolean; detail: string }>(`/api/models/${id}/test`, { method: "POST" }).catch((e) => ({ ok: false, detail: e?.message ?? "失败" }));
    setTest((t) => ({ ...t, [id]: (r.ok ? "✓ " : "✕ ") + r.detail }));
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" style={{ width: "min(520px, calc(100vw - 32px))" }} onClick={(e) => e.stopPropagation()}>
        <div className="mb-1 serif text-[18px]">模型与设置</div>
        <p className="mb-4 text-[12px] leading-relaxed text-[var(--text-2)]">
          BYOK：自带 API Key。支持 OpenAI 兼容端点（OpenAI / Ollama / OpenRouter / vLLM…）与 Anthropic。
          Key 仅保存在服务端 <span className="mono">data/models.json</span>（gitignore）。
        </p>

        {/* 已配置 */}
        <div className="space-y-1.5">
          {providers.length === 0 && (
            <div className="rounded-xl bg-[var(--bg-elev)] px-3 py-2.5 text-[12px] text-[var(--text-3)]">
              尚未配置外部模型。CLI 模式默认可用内置 Mock（模拟）与 Local（真实工具，无需 API）。
            </div>
          )}
          {providers.map((p) => (
            <div key={p.id} className="flex items-center gap-2 rounded-xl bg-[var(--bg-elev)] px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-medium">{p.name}</span>
                  <span className="pill st-idle">{p.type}</span>
                </div>
                <div className="mono truncate text-[10.5px] text-[var(--text-3)]">
                  {p.model} · {p.baseUrl ?? "默认端点"} {p.apiKey ? `· ${p.apiKey}` : ""}
                </div>
              </div>
              <button onClick={() => runTest(p.id)} className="btn btn-ghost btn-sm">测试</button>
              <button
                onClick={() => {
                  setEditingId(p.id);
                  setForm({ name: p.name, type: p.type, baseUrl: p.baseUrl ?? "", model: p.model, apiKey: "" });
                }}
                className="btn btn-ghost btn-sm"
              >
                编辑
              </button>
              <button onClick={() => remove(p.id)} className="btn btn-ghost btn-sm">删除</button>
            </div>
          ))}
          {Object.entries(test).map(([id, msg]) => (
            <div key={id} className={`px-1 text-[11px] ${msg.startsWith("✓") ? "text-[var(--ok)]" : "text-[var(--bad)]"}`}>{msg}</div>
          ))}
        </div>

        <div className="pop-sep my-4" />

        {/* 新增/编辑 */}
        <div className="side-label mb-2">{editingId ? "编辑模型" : "添加模型"}</div>
        <div className="grid grid-cols-2 gap-2">
          <input className="input" placeholder="名称，如 GPT-4o" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Form["type"] })}>
            <option value="openai-compatible">OpenAI 兼容</option>
            <option value="anthropic">Anthropic</option>
          </select>
          <input
            className="input col-span-2"
            placeholder="Base URL（如 https://api.openai.com/v1 或 http://localhost:11434/v1）"
            value={form.baseUrl}
            onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
          />
          <input className="input" placeholder="模型 ID，如 gpt-4o / qwen2.5-coder" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
          <input
            className="input"
            type="password"
            placeholder="API Key（Ollama 等本地可留空）"
            value={form.apiKey}
            onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
          />
        </div>
        <div className="mt-3 flex justify-end gap-2">
          {editingId && (
            <button onClick={() => { setEditingId(null); setForm(EMPTY); }} className="btn btn-ghost btn-sm">取消编辑</button>
          )}
          <button onClick={submit} disabled={busy || !form.model.trim() || !form.name.trim()} className="btn btn-ink btn-sm">
            {busy ? "保存中…" : editingId ? "保存" : "添加"}
          </button>
        </div>

        <p className="mt-3 text-[10.5px] leading-relaxed text-[var(--text-3)]">
          提示：CLI 输入栏可随时切换模型；任务会话会记住上次选择。内置 Mock / Local 无需任何配置。
        </p>

        {me.role === "owner" && users && (
          <>
            <div className="pop-sep my-4" />
            <div className="side-label mb-2">用户与角色</div>
            <div className="space-y-1.5">
              {users.map((u) => (
                <div key={u.id} className="flex items-center gap-2 rounded-xl bg-[var(--bg-elev)] px-3 py-2">
                  <span className="rail-avatar" style={{ width: 24, height: 24 }}>{u.name[0]?.toUpperCase()}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium">{u.name}</div>
                    <div className="text-[10.5px] text-[var(--text-3)]">
                      {u.role === "owner" ? "管理员" : u.role === "dev" ? "成员" : "只读"}
                    </div>
                  </div>
                  {u.role !== "owner" && (
                    <button
                      onClick={async () => {
                        await api(`/api/users/${u.id}`, { method: "DELETE" });
                        setUsers(users.filter((x) => x.id !== u.id));
                      }}
                      className="btn btn-ghost btn-sm"
                    >
                      移除
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input className="input" placeholder="新用户名" value={newUser.name} onChange={(e) => setNewUser({ ...newUser, name: e.target.value })} />
              <select className="input" value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value as Role })}>
                <option value="dev">成员</option>
                <option value="viewer">只读</option>
              </select>
            </div>
            <button
              onClick={async () => {
                if (!newUser.name.trim()) return;
                try {
                  const r = await api<{ user: { name: string }; token: string }>("/api/users", {
                    method: "POST",
                    body: JSON.stringify(newUser),
                  });
                  setIssued({ name: r.user.name, token: r.token });
                  setUsers(await api<{ users: AppUserMasked[] }>("/api/users").then((x) => x.users));
                  setNewUser({ name: "", role: "dev" });
                } catch {
                  /* ignore */
                }
              }}
              disabled={!newUser.name.trim()}
              className="btn btn-ink btn-sm mt-2"
            >
              创建并发放令牌
            </button>
            {issued && (
              <div className="mt-2 rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-[11.5px] leading-relaxed">
                已创建 <b>{issued.name}</b>，令牌（仅显示一次，请复制发给对方）：
                <div className="mono mt-1 break-all text-[var(--accent-ink)]">{issued.token}</div>
              </div>
            )}
          </>
        )}

        <div className="pop-sep my-4" />
        <div className="side-label mb-2">通知与用量</div>
        <div className="flex items-center justify-between rounded-xl bg-[var(--bg-elev)] px-3 py-2">
          <div className="text-[12.5px]">
            浏览器桌面通知
            <span className="ml-2 text-[10.5px] text-[var(--text-3)]">
              {notifState === "granted" ? "已开启" : notifState === "denied" ? "已被浏览器拒绝" : notifState === "unsupported" ? "当前环境不支持" : "未开启"}
            </span>
          </div>
          <button
            onClick={async () => {
              if (typeof Notification === "undefined") return;
              const r = await Notification.requestPermission();
              setNotifState(r);
            }}
            disabled={notifState !== "default"}
            className="btn btn-ghost btn-sm"
          >
            {notifState === "default" ? "开启" : "查看"}
          </button>
        </div>

        {me.role !== "viewer" && metrics && (
          <div className="mt-2">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[12px] font-medium">团队用量</span>
              <button
                onClick={async () => {
                  if (me.role === "owner") {
                    await api("/api/metrics", { method: "DELETE" });
                    setMetrics(await api("/api/metrics"));
                  }
                }}
                disabled={me.role !== "owner"}
                className="btn btn-ghost btn-sm"
              >
                重置
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-center">
              <div className="rounded-lg bg-[var(--bg-elev)] px-2 py-1.5">
                <div className="text-[15px] font-semibold">{metrics.toolCalls}</div>
                <div className="text-[10px] text-[var(--text-3)]">工具调用</div>
              </div>
              <div className="rounded-lg bg-[var(--bg-elev)] px-2 py-1.5">
                <div className="text-[15px] font-semibold">{metrics.tokensIn + metrics.tokensOut}</div>
                <div className="text-[10px] text-[var(--text-3)]">LLM Tokens</div>
              </div>
              <div className="rounded-lg bg-[var(--bg-elev)] px-2 py-1.5">
                <div className="text-[15px] font-semibold">{Object.keys(metrics.byUser).length}</div>
                <div className="text-[10px] text-[var(--text-3)]">活跃成员</div>
              </div>
            </div>
            <div className="mt-1.5 space-y-1">
              {Object.entries(metrics.byUser).map(([name, m]: any) => (
                <div key={name} className="flex items-center gap-2 rounded-lg px-2 py-1 text-[11.5px]">
                  <span className="w-16 truncate font-medium">{name}</span>
                  <span className="text-[var(--text-3)]">
                    提问 {m.prompts} · 审批 {m.approvals} · 评论 {m.comments} · 终端 {m.terminals} · PR {m.prs}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {me.role === "viewer" && (
          <div className="mt-3 rounded-xl bg-[var(--bg-elev)] px-3 py-2 text-[11.5px] text-[var(--text-3)]">
            当前为只读访客，模型与用户管理需登录管理员账号。
          </div>
        )}
      </div>
    </div>
  );
}
