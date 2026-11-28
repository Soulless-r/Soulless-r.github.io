// GET  /api/comments?page=board&limit=20&offset=0   公开：只返回已审核通过的
// POST /api/comments                                 公开：提交留言，进入待审核队列
import { json, bad, clean, ipHash, readJson, clientIp } from "../_lib/util.js";

const PAGE_RE = /^[a-z0-9-]{1,24}$/i;

async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true; // 未配置 = 本地/预览模式，放行
  if (!token) return false;
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const data = await r.json();
    return !!data.success;
  } catch {
    return false;
  }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const page = (url.searchParams.get("page") || "board").slice(0, 24);
  if (!PAGE_RE.test(page)) return bad("page 不合法");
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 20, 1), 50);
  const offset = Math.max(Number(url.searchParams.get("offset")) || 0, 0);

  const list = await env.DB.prepare(
    "SELECT id, name, site, body, created_at FROM comments WHERE page = ? AND status = 'approved' ORDER BY datetime(created_at) DESC LIMIT ? OFFSET ?"
  ).bind(page, limit, offset).all();
  const total = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM comments WHERE page = ? AND status = 'approved'"
  ).bind(page).first();

  return json({ ok: true, items: list.results || [], total: total ? total.c : 0, limit, offset });
}

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (!body) return bad("请求格式不对");

  const name = clean(body.name, 24);
  const site = clean(body.site, 120);
  const text = clean(body.body, 600);
  const page = clean(body.page, 24) || "board";

  if (name.length < 1) return bad("留个称呼吧");
  if (text.length < 4) return bad("多写几个字（至少 4 个字）");
  if (!PAGE_RE.test(page)) return bad("page 不合法");
  if (site && !/^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(site)) return bad("网址格式不太对");

  const ip = clientIp(request);
  if (!(await verifyTurnstile(env, body.token, ip))) return bad("人机校验没通过，刷新页面再试一次", 403);

  const h = await ipHash(request);
  const recent = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM comments WHERE ip_hash = ? AND datetime(created_at) > datetime('now','-10 minutes')"
  ).bind(h).first();
  if (recent && recent.c >= 3) return bad("十分钟内留言太多了，歇一会儿再来", 429);
  const last = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM comments WHERE ip_hash = ? AND datetime(created_at) > datetime('now','-45 seconds')"
  ).bind(h).first();
  if (last && last.c >= 1) return bad("刚留过一条，等 45 秒再发", 429);

  const ua = (request.headers.get("user-agent") || "").slice(0, 200);
  await env.DB.prepare(
    "INSERT INTO comments (page, name, site, body, status, ip_hash, ua) VALUES (?, ?, ?, ?, 'pending', ?, ?)"
  ).bind(page, name, site || null, text, h, ua).run();

  return json({ ok: true, status: "pending", message: "收到，等我审核后显示" }, 201);
}
