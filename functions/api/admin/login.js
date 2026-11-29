// POST   /api/admin/login   { password } -> 种下会话 Cookie
// DELETE /api/admin/login   退出
import { json, bad, readJson } from "../../_lib/util.js";
import { issueToken, cookieHeader, clearCookieHeader, verifyPassword, isAdmin } from "../../_lib/auth.js";

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (!body) return bad("请求格式不对");
  if (!env.ADMIN_PASSWORD || !env.ADMIN_SECRET) return bad("后台还没配置密码，先设 ADMIN_PASSWORD 与 ADMIN_SECRET", 503);
  if (!(await verifyPassword(env, body.password))) return bad("密码不对", 401);
  const token = await issueToken(env);
  const host = new URL(request.url).hostname;
  const secure = host !== "localhost" && host !== "127.0.0.1";
  const sameSite = env.COOKIE_SAMESITE || "Lax";
  return json({ ok: true }, 200, { "set-cookie": cookieHeader(token, { secure, sameSite }) });
}

export async function onRequestDelete({ request, env }) {
  const host = new URL(request.url).hostname;
  const secure = host !== "localhost" && host !== "127.0.0.1";
  const sameSite = env.COOKIE_SAMESITE || "Lax";
  return json({ ok: true }, 200, { "set-cookie": clearCookieHeader(secure, sameSite) });
}

export async function onRequestGet({ request, env }) {
  return json({ ok: true, signedIn: await isAdmin(request, env) });
}