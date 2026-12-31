/**
 * 应用级角色权限（Phase 6）
 *
 * 角色：owner（管理：模型/用户）> dev（成员：执行/审批/评论/终端）> viewer（只读）
 * - 用户库 data/users.json（gitignore）：首次启动自动创建 owner 并在控制台打印凭证
 * - WS：连接默认 viewer，auth.app 校验后升级角色
 * - REST：Bearer <appToken> 头解析身份；requireRole 门控敏感路由
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AppUserMasked, Role } from "@archercode/shared";
import { DATA_DIR } from "./store.js";

const FILE = path.join(DATA_DIR, "users.json");

export interface AppUser {
  id: string;
  name: string;
  token: string;
  role: Role;
  createdAt: number;
}

let users: AppUser[] = [];

const RANK: Record<Role, number> = { viewer: 0, dev: 1, owner: 2 };

export function loadUsers(): AppUser[] {
  try {
    if (fs.existsSync(FILE)) users = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    users = [];
  }
  if (!users.some((u) => u.role === "owner")) {
    const token = crypto.randomBytes(12).toString("hex");
    users.push({
      id: `user_${crypto.randomBytes(4).toString("hex")}`,
      name: process.env.APP_OWNER_NAME ?? "owner",
      token,
      role: "owner",
      createdAt: Date.now(),
    });
    save();
    console.log("\n┌─ ArcherCode 应用账号（首次启动生成）");
    console.log(`│  name: ${users[users.length - 1].name}`);
    console.log(`│  token: ${token}   (role: owner)`);
    console.log("└─ 保存好这组凭证，用于登录与管理员操作\n");
  }
  return users;
}

function save(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(users, null, 2), { mode: 0o600 });
}

export function verifyAppUser(name: string, token: string): AppUser | null {
  return users.find((u) => u.token === token && (!name || u.name === name)) ?? null;
}

export function verifyToken(token: string): AppUser | null {
  return users.find((u) => u.token === token) ?? null;
}

export function rank(role: Role): number {
  return RANK[role] ?? 0;
}

export function can(role: Role, min: Role): boolean {
  return rank(role) >= rank(min);
}

export function createUser(name: string, role: Role): AppUser {
  const u: AppUser = {
    id: `user_${crypto.randomBytes(4).toString("hex")}`,
    name: name.trim().slice(0, 24),
    token: crypto.randomBytes(10).toString("hex"),
    role,
    createdAt: Date.now(),
  };
  users.push(u);
  save();
  return u;
}

export function removeUser(id: string): void {
  users = users.filter((u) => u.id !== id);
  save();
}

export function listMasked(): AppUserMasked[] {
  return users.map(({ id, name, role, createdAt }) => ({ id, name, role, createdAt }));
}

// ---------- REST 门控 ----------
export function userFromRequest(req: FastifyRequest): AppUser | null {
  // 优先自定义头 / query（部分托管网关会剥离 Authorization 头），兼容原 Bearer 头
  const custom = (req.headers["x-app-token"] ?? "") as string;
  if (custom.trim()) return verifyToken(custom.trim());
  const q = (req.query as Record<string, string> | undefined)?.app_token;
  if (q?.trim()) return verifyToken(q.trim());
  const header = (req.headers.authorization ?? "") as string;
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return token ? verifyToken(token) : null;
}

export function requireRole(min: Role) {
  return (req: FastifyRequest, reply: any, done?: any) => {
    const user = userFromRequest(req);
    if (!user || !can(user.role, min)) {
      reply.code(403).send({ error: `需要 ${min} 权限（请在设置中登录成员账号）` });
      return;
    }
    (req as any).appUser = user;
    done?.();
  };
}

export function registerAppAuthRoutes(app: FastifyInstance): void {
  // 登录校验（不回传 token）
  app.post("/api/auth/app", async (req, reply) => {
    const body = (req.body as { name?: string; token?: string }) ?? {};
    if (!body.token) return reply.code(400).send({ error: "token required" });
    const user = verifyAppUser(body.name ?? "", body.token);
    if (!user) return reply.code(401).send({ error: "凭证无效" });
    return { name: user.name, role: user.role };
  });

  // 当前身份（刷新后恢复角色）
  app.get("/api/auth/app", async (req) => {
    const user = userFromRequest(req);
    return user ? { name: user.name, role: user.role } : { name: null, role: "viewer" };
  });

  // 用户管理（owner）
  app.get("/api/users", { preHandler: requireRole("owner") }, async () => ({ users: listMasked() }));

  app.post("/api/users", { preHandler: requireRole("owner") }, async (req, reply) => {
    const body = (req.body as { name?: string; role?: Role }) ?? {};
    if (!body.name?.trim()) return reply.code(400).send({ error: "name required" });
    const role: Role = body.role === "dev" || body.role === "viewer" ? body.role : "dev";
    const u = createUser(body.name, role);
    return { user: { id: u.id, name: u.name, role: u.role }, token: u.token };
  });

  app.delete("/api/users/:id", { preHandler: requireRole("owner") }, async (req) => {
    removeUser((req.params as { id: string }).id);
    return { ok: true };
  });
}
