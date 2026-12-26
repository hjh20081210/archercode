/**
 * GitHub 身份认证
 *  - PAT 登录：POST /api/auth/token { token } → 校验 GET /user → 保存
 *  - OAuth Web App：GET /api/auth/github → GitHub 授权 → /callback 换 token → 保存
 *  - 凭证保存在 data/auth.json（0600，gitignore），自托管单用户模式
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { DATA_DIR } from "./store.js";

const AUTH_FILE = path.join(DATA_DIR, "auth.json");

export interface AuthInfo {
  login: string;
  token: string;
  createdAt: number;
}

export function getAuth(): AuthInfo | null {
  try {
    if (!fs.existsSync(AUTH_FILE)) return null;
    return JSON.parse(fs.readFileSync(AUTH_FILE, "utf8")) as AuthInfo;
  } catch {
    return null;
  }
}

export function getToken(): string | undefined {
  return getAuth()?.token ?? process.env.GITHUB_TOKEN ?? undefined;
}

function saveAuth(info: AuthInfo | null): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!info) {
    fs.rmSync(AUTH_FILE, { force: true });
    return;
  }
  fs.writeFileSync(AUTH_FILE, JSON.stringify(info, null, 2), { mode: 0o600 });
  fs.chmodSync(AUTH_FILE, 0o600);
}

async function validateToken(token: string): Promise<string> {
  const res = await fetch("https://api.github.com/user", {
    headers: { authorization: `Bearer ${token}`, "user-agent": "archercode/0.1" },
  });
  if (!res.ok) throw Object.assign(new Error(`github ${res.status}`), { statusCode: res.status });
  const user = (await res.json()) as { login: string };
  return user.login;
}

let oauthState: string | null = null;

export function oauthEnabled(): boolean {
  return !!(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
}

export function registerAuthRoutes(app: FastifyInstance): void {
  app.get("/api/auth/config", async () => ({
    oauth: oauthEnabled(),
    user: getAuth()?.login ?? null,
  }));

  app.post("/api/auth/token", async (req, reply) => {
    const body = (req.body as { token?: string }) ?? {};
    const token = body.token?.trim();
    if (!token) return reply.code(400).send({ error: "token required" });
    try {
      const login = await validateToken(token);
      saveAuth({ login, token, createdAt: Date.now() });
      return { login };
    } catch (err: any) {
      return reply.code(401).send({ error: "invalid token", detail: String(err?.message ?? err) });
    }
  });

  app.post("/api/auth/logout", async () => {
    saveAuth(null);
    return { ok: true };
  });

  // OAuth Web App Flow（需在 GitHub 创建 OAuth App，回调填 <origin>/api/auth/github/callback）
  app.get("/api/auth/github", async (_req, reply) => {
    if (!oauthEnabled()) return reply.code(400).send({ error: "oauth not configured" });
    oauthState = crypto.randomBytes(16).toString("hex");
    const url =
      `https://github.com/login/oauth/authorize?client_id=${process.env.GITHUB_CLIENT_ID}` +
      `&scope=repo%20read:user&state=${oauthState}`;
    return reply.redirect(url);
  });

  app.get("/api/auth/github/callback", async (req, reply) => {
    const q = (req.query as { code?: string; state?: string }) ?? {};
    if (!q.code || !oauthState || q.state !== oauthState) {
      return reply.code(400).send({ error: "bad oauth state" });
    }
    oauthState = null;
    const res = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code: q.code,
      }),
    });
    const data = (await res.json()) as { access_token?: string; error?: string };
    if (!data.access_token) return reply.code(401).send({ error: data.error ?? "oauth failed" });
    const login = await validateToken(data.access_token);
    saveAuth({ login, token: data.access_token, createdAt: Date.now() });
    return reply.redirect("/?auth=ok");
  });
}
