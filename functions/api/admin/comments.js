// 后台留言管理：GET 列表（默认待审核）、POST 审核动作
import { json, bad, readJson } from "../../_lib/util.js";
import { isAdmin } from "../../_lib/auth.js";

const ACTIONS = new Set(["approve", "reject", "delete"]);

export async function onRequestGet({ request, env }) {
  if (!(await isAdmin(request, env))) return bad("没有登录", 401);
  const url = new URL(request.url);
  const status = url.searchParams.get("status") || "pending";
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 100);

  const where = status === "all" ? "" : "WHERE status = ?";
  const stmt = env.DB.prepare(
    "SELECT id, page, name, site, body, status, created_at FROM comments " + where + " ORDER BY datetime(created_at) DESC LIMIT ?"
  );
  const list = status === "all" ? await stmt.bind(limit).all() : await stmt.bind(status, limit).all();
  const counts = await env.DB.prepare(
    "SELECT status, COUNT(*) AS c FROM comments GROUP BY status"
  ).all();

  return json({ ok: true, items: list.results || [], counts: counts.results || [] });
}

export async function onRequestPost({ request, env }) {
  if (!(await isAdmin(request, env))) return bad("没有登录", 401);
  const body = await readJson(request);
  if (!body || !ACTIONS.has(body.action)) return bad("动作不对");
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return bad("id 不合法");

  if (body.action === "delete") {
    await env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(id).run();
    return json({ ok: true, id, action: "delete" });
  }
  const status = body.action === "approve" ? "approved" : "spam";
  await env.DB.prepare("UPDATE comments SET status = ? WHERE id = ?").bind(status, id).run();
  return json({ ok: true, id, status });
}
