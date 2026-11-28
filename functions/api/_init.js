// 本地开发专用：pages dev 的本地 D1 与 d1 execute 的库标识不同，
// 所以用这个受环境变量保护的端点建表。线上没有 ALLOW_LOCAL_INIT，永远 404。
const DDL = [
  "CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, page TEXT NOT NULL DEFAULT 'board', name TEXT NOT NULL, site TEXT, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', ip_hash TEXT, ua TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))",
  "CREATE INDEX IF NOT EXISTS idx_comments_public ON comments (page, status, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_comments_ip ON comments (ip_hash, created_at DESC)"
];

export async function onRequestPost({ request, env }) {
  if (env.ALLOW_LOCAL_INIT !== "1") return new Response("not found", { status: 404 });
  if (request.headers.get("x-init-key") !== "local-init") return new Response("not found", { status: 404 });
  for (const sql of DDL) await env.DB.prepare(sql).run();
  return new Response(JSON.stringify({ ok: true, tables: ["comments"] }), {
    headers: { "content-type": "application/json" }
  });
}
