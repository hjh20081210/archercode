const appToken = () => localStorage.getItem("archer.app.token") ?? "";

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      "content-type": "application/json",
      // 自定义头承载应用令牌：部分托管网关会剥离 Authorization，导致在线预览下鉴权失效
      ...(appToken() ? { "x-app-token": appToken() } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}
