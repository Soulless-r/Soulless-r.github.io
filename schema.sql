-- 留言板：Cloudflare D1 表结构
-- 初始化：wrangler d1 execute yaoran --remote --file=./schema.sql
CREATE TABLE IF NOT EXISTS comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  page       TEXT    NOT NULL DEFAULT 'board',
  name       TEXT    NOT NULL,
  site       TEXT,
  body       TEXT    NOT NULL,
  status     TEXT    NOT NULL DEFAULT 'pending',   -- pending | approved | spam
  ip_hash    TEXT,
  ua         TEXT,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_comments_public ON comments (page, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_ip     ON comments (ip_hash, created_at DESC);
