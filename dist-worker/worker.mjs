// yaoran-api：functions/ 的单文件打包产物，由 scripts/build-worker.mjs 生成，不要手改。
const __m = {};

const ROUTES = {
  "/api/comments": "api/comments.js",
  "/api/music": "api/music.js",
  "/api/_init": "api/_init.js",
  "/api/upload": "api/upload.js",
  "/api/admin/comments": "api/admin/comments.js",
  "/api/admin/gallery": "api/admin/gallery.js",
  "/api/admin/login": "api/admin/login.js",
  "/api/admin/moments": "api/admin/moments.js",
  "/api/admin/posts": "api/admin/posts.js"
};

// 允许跨域的前端来源：GitHub Pages、is-a.dev 正式域名、workers.dev 预览、本地开发。
const ALLOWED = [
  /^https:\/\/soulless-r\.github\.io$/,
  /^https:\/\/wyr\.de5\.net$/,
  /^https:\/\/www\.wyr\.de5\.net$/,
  /^https:\/\/wyr\.is-a\.dev$/,
  /^https:\/\/[a-z0-9-]+\.yaoran\.workers\.dev$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];

function corsFor(request) {
  const origin = request.headers.get("origin") || "";
  const h = new Headers();
  h.set("vary", "Origin");
  if (origin && ALLOWED.some((re) => re.test(origin))) {
    h.set("access-control-allow-origin", origin);
    h.set("access-control-allow-credentials", "true");
    h.set("access-control-allow-methods", "GET, POST, PUT, DELETE, OPTIONS");
    h.set("access-control-allow-headers", "content-type, accept");
    h.set("access-control-max-age", "86400");
  }
  return h;
}

function withCors(res, cors) {
  const h = new Headers(res.headers);
  const getSetCookie = res.headers.getSetCookie;
  if (typeof getSetCookie === "function") {
    const cookies = getSetCookie.call(res.headers);
    if (cookies.length) {
      h.delete("set-cookie");
      for (const c of cookies) h.append("set-cookie", c);
    }
  }
  cors.forEach((v, k) => h.set(k, v));
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

function methodHandler(mod, method) {
  const suffix = { GET: "onRequestGet", POST: "onRequestPost", DELETE: "onRequestDelete", PUT: "onRequestPut", PATCH: "onRequestPatch" }[method];
  return (suffix && mod[suffix]) || mod.onRequest || null;
}

const jsonRes = (data, status) => new Response(JSON.stringify(data), { status: status, headers: { "content-type": "application/json; charset=utf-8" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const cors = corsFor(request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const key = ROUTES[path];
    if (!key) {
      return withCors(jsonRes({ ok: true, service: "yaoran-api", routes: Object.keys(ROUTES) }, path === "/" ? 200 : 404), cors);
    }

    const mod = __m[key];
    const fn = methodHandler(mod, request.method);
    if (!fn) return withCors(jsonRes({ ok: false, error: "method not allowed" }, 405), cors);

    let res;
    try {
      res = await fn({ request: request, env: env, params: {}, data: {}, next: async () => new Response("not found", { status: 404 }) });
    } catch (err) {
      res = jsonRes({ ok: false, error: "接口出错：" + (err && err.message ? err.message : String(err)) }, 500);
    }
    if (!(res instanceof Response)) res = jsonRes({ ok: false, error: "接口没有返回 Response" }, 500);
    return withCors(res, cors);
  },
};

// ---- _lib/util.js ----
__m["_lib/util.js"] = (function () {
// 公共小工具：JSON 响应、文本清洗、IP 哈希
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: Object.assign(
      { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      headers
    ),
  });
}

const bad = (msg, status = 400) => json({ ok: false, error: msg }, status);

// 去掉控制字符、压平空白、截断；不尝试解析 HTML —— 前端一律用 textContent 渲染
function clean(v, max) {
  if (typeof v !== "string") return "";
  return v
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function clientIp(request) {
  return (
    request.headers.get("cf-connecting-ip") ||
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "0.0.0.0"
  );
}

async function ipHash(request) {
  const data = new TextEncoder().encode(clientIp(request) + "|yaoran-guestbook");
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function readJson(request) {
  try {
    const ct = request.headers.get("content-type") || "";
    if (!ct.includes("application/json")) return null;
    return await request.json();
  } catch {
    return null;
  }
}
return { json, bad, clean, clientIp, ipHash, readJson };
})();

// ---- _lib/auth.js ----
__m["_lib/auth.js"] = (function () {
// 后台会话：HMAC 签名的过期时间戳放在 HttpOnly Cookie 里，无状态、不需要 KV
const COOKIE = "yr_admin";
const enc = new TextEncoder();

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function secretOf(env) {
  return env.ADMIN_SECRET || "";
}

async function issueToken(env, hours = 12) {
  if (!secretOf(env)) throw new Error("ADMIN_SECRET 未配置");
  const exp = String(Date.now() + hours * 3600 * 1000);
  return exp + "." + (await hmac(secretOf(env), exp));
}

async function verifyToken(env, token) {
  if (!token || !secretOf(env)) return false;
  const dot = token.indexOf(".");
  if (dot < 1) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^\d+$/.test(payload) || Number(payload) < Date.now()) return false;
  return safeEqual(sig, await hmac(secretOf(env), payload));
}

function readCookie(request, name = COOKIE) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}

// sameSite：同源部署用 Lax；后台在另一个域（GitHub Pages + Worker）时必须 None 且带 Secure。
function cookieHeader(token, { maxAgeSec = 43200, secure = true, sameSite = "Lax" } = {}) {
  return (
    COOKIE + "=" + encodeURIComponent(token) +
    "; Path=/; HttpOnly; SameSite=" + sameSite + "; Max-Age=" + maxAgeSec +
    (secure ? "; Secure" : "")
  );
}

const clearCookieHeader = (secure = true, sameSite = "Lax") =>
  COOKIE + "=; Path=/; HttpOnly; SameSite=" + sameSite + "; Max-Age=0" + (secure ? "; Secure" : "");

async function verifyPassword(env, given) {
  const want = env.ADMIN_PASSWORD || "";
  if (!want || typeof given !== "string" || !given) return false;
  return safeEqual(await sha256(given), await sha256(want));
}

async function isAdmin(request, env) {
  return verifyToken(env, readCookie(request));
}
return { secretOf, issueToken, verifyToken, readCookie, cookieHeader, clearCookieHeader, verifyPassword, isAdmin };
})();

// ---- api/_init.js ----
__m["api/_init.js"] = (function () {
// 本地开发专用：pages dev 的本地 D1 与 d1 execute 的库标识不同，
// 所以用这个受环境变量保护的端点建表。线上没有 ALLOW_LOCAL_INIT，永远 404。
const DDL = [
  "CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, page TEXT NOT NULL DEFAULT 'board', name TEXT NOT NULL, site TEXT, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', ip_hash TEXT, ua TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))",
  "CREATE INDEX IF NOT EXISTS idx_comments_public ON comments (page, status, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_comments_ip ON comments (ip_hash, created_at DESC)"
];

async function onRequestPost({ request, env }) {
  if (env.ALLOW_LOCAL_INIT !== "1") return new Response("not found", { status: 404 });
  if (request.headers.get("x-init-key") !== "local-init") return new Response("not found", { status: 404 });
  for (const sql of DDL) await env.DB.prepare(sql).run();
  return new Response(JSON.stringify({ ok: true, tables: ["comments"] }), {
    headers: { "content-type": "application/json" }
  });
}
return { onRequestPost };
})();

// ---- api/comments.js ----
__m["api/comments.js"] = (function () {
// GET  /api/comments?page=board&limit=20&offset=0   公开：只返回已审核通过的
// POST /api/comments                                 公开：提交留言，进入待审核队列
const {json, bad, clean, ipHash, readJson, clientIp} = __m["_lib/util.js"];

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

async function onRequestGet({ request, env }) {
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

async function onRequestPost({ request, env }) {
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
return { onRequestGet, onRequestPost };
})();

// ---- api/music.js ----
__m["api/music.js"] = (function () {
// /api/music
//   把自建的网易云 API（NeteaseCloudMusicApi）收在 Worker 后面：前端只跟本站同源说话，
//   API 地址和 cookie 都不进浏览器，顺带加上边缘缓存。
//   GET ?action=playlist&id=<歌单 id>   → { ok, playlist, tracks[] }
//   GET ?action=url&id=<歌曲 id>        → { ok, url, br }
//   GET ?action=lyric&id=<歌曲 id>      → { ok, lrc }
// 需要环境变量：MUSIC_API（必填，形如 https://music-api.example.com）
//              MUSIC_COOKIE（可选，网易云登录 cookie，影响能拿到多高码率 / 部分版权曲）
//              MUSIC_PLAYLIST（可选，默认歌单 id，前端不传时用它）
const {json, bad, clean} = __m["_lib/util.js"];

const ACTIONS = { playlist: 1, url: 1, lyric: 1 };
const TTL = { playlist: 300, url: 60, lyric: 3600 };

function base(env) {
  return String(env.MUSIC_API || "").replace(/\/+$/, "");
}

async function upstream(env, path, params, ttl) {
  const url = new URL(base(env) + path);
  Object.keys(params).forEach(function (k) {
    if (params[k] !== undefined && params[k] !== null && params[k] !== "") url.searchParams.set(k, params[k]);
  });

  const cache = caches.default;
  const key = new Request(url.toString(), { method: "GET", headers: { "x-music-key": "1" } });
  const hit = await cache.match(key);
  if (hit) return hit;

  const headers = { accept: "application/json", "user-agent": "yaoran-site" };
  if (env.MUSIC_COOKIE) headers.cookie = env.MUSIC_COOKIE;
  const res = await fetch(url.toString(), { headers: headers });
  if (!res.ok) throw new Error("上游 " + res.status);
  const out = new Response(await res.text(), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=" + (ttl || 60) },
  });
  try {
    await cache.put(key, out.clone());
  } catch (e) {}
  return out;
}

function cover(url) {
  if (!url) return "";
  return String(url).replace(/^http:\/\//, "https://") + "?param=300y300";
}

async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const action = clean(url.searchParams.get("action"), 16);
  if (!ACTIONS[action]) return bad("action 只能是 playlist / url / lyric");

  if (!base(env)) {
    return bad("还没配 MUSIC_API：在 Cloudflare 给 yaoran-api 加环境变量 MUSIC_API（自建网易云 API 的地址）后就能用了", 503);
  }

  const id = clean(url.searchParams.get("id"), 32) || (action === "playlist" ? clean(env.MUSIC_PLAYLIST, 32) : "");
  if (!/^\d{1,20}$/.test(id)) return bad("id 不对");

  try {
    if (action === "playlist") {
      const detail = await (await upstream(env, "/playlist/detail", { id: id }, TTL.playlist)).json();
      const p = (detail && detail.playlist) || null;
      if (!p) return bad("这个歌单读不出来，可能是 id 不对或歌单不公开", 404);
      let songs = (p.tracks || []).slice();
      if (!songs.length) {
        try {
          const all = await (await upstream(env, "/playlist/track/all", { id: id, limit: 500 }, TTL.playlist)).json();
          songs = (all && all.songs) || [];
        } catch (e) { songs = []; }
      }
      return json({
        ok: true,
        playlist: {
          id: String(p.id),
          name: p.name || "未命名歌单",
          cover: cover(p.coverImgUrl),
          desc: p.description || "",
          count: p.trackCount || songs.length,
          creator: (p.creator && p.creator.nickname) || "",
        },
        tracks: songs.map(function (s) {
          const ar = (s.ar || s.artists || []).map(function (a) { return a.name; }).filter(Boolean).join(" / ");
          const al = s.al || s.album || {};
          return {
            id: String(s.id),
            name: s.name || "未命名",
            artist: ar || "未知艺人",
            album: al.name || "",
            cover: cover(al.picUrl || (s.al && s.al.picUrl) || ""),
            duration: s.dt || s.duration || 0,
          };
        }),
      });
    }

    if (action === "url") {
      let data = null;
      try {
        const r1 = await (await upstream(env, "/song/url/v1", { id: id, level: "standard" }, TTL.url)).json();
        data = r1 && r1.data && r1.data[0];
      } catch (e) { data = null; }
      if (!data || !data.url) {
        const r2 = await (await upstream(env, "/song/url", { id: id }, TTL.url)).json();
        data = (r2 && r2.data && r2.data[0]) || {};
      }
      if (!data.url) return bad("这首歌拿不到播放地址（可能要会员或已下架）", 404);
      return json({ ok: true, url: String(data.url).replace(/^http:\/\//, "https://"), br: data.br || 0 });
    }

    const lyr = await (await upstream(env, "/lyric", { id: id }, TTL.lyric)).json();
    const lrc = (lyr && ((lyr.lrc && lyr.lrc.lyric) || (lyr.klyric && lyr.klyric.lyric))) || "";
    return json({ ok: true, lrc: lrc });
  } catch (e) {
    return bad("连不上音乐 API：" + (e && e.message ? e.message : "未知错误"), 502);
  }
}
return { onRequestGet };
})();

// ---- api/upload.js ----
__m["api/upload.js"] = (function () {
// POST /api/upload  上传一张相册图片到 GitHub（multipart: file, category, caption）
// 需要环境变量：GITHUB_TOKEN（细粒度，仅该仓库 Contents: Read & Write）、GITHUB_REPO、GITHUB_BRANCH（默认 main）
// push 之后由 .github/workflows/pages.yml 重建并发布
const {json, bad, clean} = __m["_lib/util.js"];
const {isAdmin} = __m["_lib/auth.js"];

const MAX_IMAGE = 12 * 1024 * 1024;
const MAX_VIDEO = 25 * 1024 * 1024;
const TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
};
const CAT_RE = /^[\p{Script=Han}A-Za-z0-9 _-]{1,24}$/u;

function b64utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function b64bytes(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function slugify(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return (
    d.getUTCFullYear() +
    p(d.getUTCMonth() + 1) +
    p(d.getUTCDate()) +
    "-" +
    p(d.getUTCHours()) +
    p(d.getUTCMinutes()) +
    p(d.getUTCSeconds())
  );
}

async function onRequestPost({ request, env }) {
  if (!(await isAdmin(request, env))) return bad("没有登录", 401);
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return bad("没配置 GITHUB_TOKEN / GITHUB_REPO", 503);

  let form;
  try {
    form = await request.formData();
  } catch {
    return bad("请求格式不对，应该是 multipart/form-data");
  }

  const file = form.get("file");
  const category = clean(form.get("category"), 24) || "其他";
  const caption = clean(form.get("caption"), 80);
  if (!file || typeof file === "string") return bad("没有收到图片");
  if (!CAT_RE.test(category)) return bad("分类名只能中文/字母/数字/空格/下划线/连字符，24 字以内");
  if (!TYPES[file.type]) return bad("只支持 JPG / PNG / WebP / GIF / MP4 / WebM");
  const limit = file.type.indexOf("video/") === 0 ? MAX_VIDEO : MAX_IMAGE;
  if (file.size > limit) return bad("文件超过 " + Math.round(limit / 1048576) + "MB，先压一下");

  const repo = env.GITHUB_REPO;
  const branch = env.GITHUB_BRANCH || "main";
  const headers = {
    authorization: "Bearer " + env.GITHUB_TOKEN,
    "user-agent": "yaoran-site-admin",
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
  const api = "https://api.github.com/repos/" + repo + "/contents/";

  const base = slugify(String(file.name || "").replace(/\.[a-z0-9]+$/i, "")) || "photo";
  const filename = base + "-" + stamp() + "." + TYPES[file.type];
  const filePath = "content/gallery/" + category + "/" + filename;

  const put = await fetch(api + filePath.split("/").map(encodeURIComponent).join("/"), {
    method: "PUT",
    headers,
    body: JSON.stringify({
      message: "gallery: " + filePath,
      branch,
      content: b64bytes(await file.arrayBuffer()),
    }),
  });
  if (put.status !== 201) {
    const detail = await put.text();
    return bad("写 GitHub 失败：" + put.status + " " + detail.slice(0, 120), 502);
  }

  // 有说明就追加到 captions.txt（没有就跳过，失败也不回滚图片）
  if (caption) {
    const capPath = "content/gallery/captions.txt";
    const capApi = api + capPath.split("/").map(encodeURIComponent).join("/");
    const head = await fetch(capApi + "?ref=" + encodeURIComponent(branch), { headers });
    let text = "";
    let sha = null;
    if (head.status === 200) {
      const meta = await head.json();
      sha = meta.sha;
      text = new TextDecoder().decode(
        Uint8Array.from(atob((meta.content || "").replace(/\s+/g, "")), (c) => c.charCodeAt(0))
      );
    }
    const line = category + "/" + filename + " | " + caption + "\n";
    const next = (text.endsWith("\n") || !text ? text : text + "\n") + line;
    await fetch(capApi, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        message: "gallery: caption for " + filename,
        branch,
        content: b64utf8(next),
        ...(sha ? { sha } : {}),
      }),
    });
  }

  return json({ ok: true, path: filePath, category, caption, url: "/assets/gallery/" + encodeURI(category + "/" + filename) });
}
return { onRequestPost };
})();

// ---- api/admin/comments.js ----
__m["api/admin/comments.js"] = (function () {
// 后台留言管理：GET 列表（默认待审核）、POST 审核动作
const {json, bad, readJson} = __m["_lib/util.js"];
const {isAdmin} = __m["_lib/auth.js"];

const ACTIONS = new Set(["approve", "reject", "delete"]);

async function onRequestGet({ request, env }) {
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

async function onRequestPost({ request, env }) {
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
return { onRequestGet, onRequestPost };
})();

// ---- api/admin/gallery.js ----
__m["api/admin/gallery.js"] = (function () {
// GET  /api/admin/gallery  列出 content/gallery 下的分类与全部文件（跳过缩略图）
// POST /api/admin/gallery  { action: "delete" | "rename", path, name? }  删除 / 改名（含缩略图与 captions.txt）
const {json, bad, clean, readJson} = __m["_lib/util.js"];
const {isAdmin} = __m["_lib/auth.js"];

const MEDIA_RE = /\.(jpe?g|png|webp|avif|gif|mp4|webm)$/i;
const THUMB_RE = /\.thumb\.(jpe?g|png|webp|avif)$/i;
const PHOTO_RE = /\.(jpe?g|png|webp|avif|gif)$/i;
const NAME_RE = /^[\p{Script=Han}A-Za-z0-9 _.-]{1,60}$/u;
const ROOT = "content/gallery/";
const CAPTIONS = "content/gallery/captions.txt";

function headers(env) {
  return {
    authorization: "Bearer " + env.GITHUB_TOKEN,
    "user-agent": "yaoran-site-admin",
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
}

function apiUrl(env, filePath, ref) {
  const base = "https://api.github.com/repos/" + env.GITHUB_REPO + "/contents/" +
    filePath.split("/").map(encodeURIComponent).join("/");
  return ref ? base + "?ref=" + encodeURIComponent(ref) : base;
}

function b64utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function textOf(b64) {
  const raw = Uint8Array.from(atob(String(b64 || "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(raw);
}

function safePath(p) {
  const s = String(p || "");
  if (!s.startsWith(ROOT)) return null;
  if (s.indexOf("..") >= 0 || s.indexOf("//") >= 0) return null;
  if (!MEDIA_RE.test(s) || THUMB_RE.test(s)) return null;
  return s;
}

function split(p) {
  const slash = p.lastIndexOf("/");
  return { dir: p.slice(0, slash), name: p.slice(slash + 1) };
}

function withExt(name, ext) {
  return /\./.test(name) ? name : name + ext;
}

async function readCaptions(env, branch, headers_) {
  const res = await fetch(apiUrl(env, CAPTIONS, branch), { headers: headers_ });
  if (res.status === 404) return { sha: null, text: "" };
  if (res.status !== 200) throw new Error("读 captions.txt 失败：" + res.status);
  const meta = await res.json();
  return { sha: meta.sha, text: textOf(meta.content) };
}

// transform 拿到整段文本，返回新文本；没变化就不写
async function writeCaptions(env, branch, headers_, transform) {
  const { sha, text } = await readCaptions(env, branch, headers_);
  const lines = text.split(/\r?\n/);
  const next = transform(lines).join("\n");
  if (next === text) return false;
  const res = await fetch(apiUrl(env, CAPTIONS), {
    method: "PUT",
    headers: headers_,
    body: JSON.stringify({
      message: "gallery: captions",
      branch,
      content: b64utf8(next),
      ...(sha ? { sha } : {}),
    }),
  });
  if (res.status !== 200 && res.status !== 201) throw new Error("写 captions.txt 失败：" + res.status);
  return true;
}

// captions.txt 里的键是相对 content/gallery 的路径（"分类/文件名"），不是仓库全路径
function keyOf(p) {
  return p.slice(ROOT.length);
}

function retarget(line, oldRel, newRel) {
  const cut = line.indexOf("|");
  if (cut < 0) return line;
  const key = line.slice(0, cut).trim();
  let nextKey = key;
  if (key === keyOf(oldRel)) nextKey = keyOf(newRel);
  else if (key === split(oldRel).name) nextKey = split(newRel).name;
  return nextKey === key ? line : nextKey + " " + line.slice(cut);
}

function dropKey(line, rel) {
  if (!line.trim() || line.trim().startsWith("#")) return false;
  const cut = line.indexOf("|");
  if (cut < 0) return false;
  const key = line.slice(0, cut).trim();
  return key === keyOf(rel) || key === split(rel).name;
}

async function onRequestGet({ request, env }) {
  if (!(await isAdmin(request, env))) return bad("没有登录", 401);
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return bad("没配置 GITHUB_TOKEN / GITHUB_REPO", 503);

  const branch = env.GITHUB_BRANCH || "main";
  const h = headers(env);
  const top = await fetch(apiUrl(env, "content/gallery", branch), { headers: h });
  if (top.status !== 200) return bad("读 GitHub 失败：" + top.status, 502);
  const entries = await top.json();

  let captions = new Map();
  try {
    const cap = await readCaptions(env, branch, h);
    cap.text.split(/\r?\n/).forEach((line) => {
      if (!line.trim() || line.trim().startsWith("#")) return;
      const cut = line.indexOf("|");
      if (cut < 0) return;
      captions.set(line.slice(0, cut).trim(), line.slice(cut + 1).trim());
    });
  } catch {
    captions = new Map();
  }

  const categories = [];
  const files = [];
  for (const e of entries) {
    const listing = [];
    if (e.type === "dir") {
      const res = await fetch(apiUrl(env, e.path, branch), { headers: h });
      if (res.status !== 200) continue;
      for (const f of await res.json()) listing.push({ file: f, category: e.name });
    } else if (e.type === "file" && MEDIA_RE.test(e.name) && !THUMB_RE.test(e.name)) {
      listing.push({ file: e, category: "其他" });
    }
    if (!listing.length) continue;

    const thumbs = new Set(
      listing.filter((x) => THUMB_RE.test(x.file.name)).map((x) => x.file.name.replace(/\.thumb(\.[a-z0-9]+)$/i, "$1"))
    );
    const media = listing.filter((x) => !THUMB_RE.test(x.file.name));
    if (media.length) categories.push({ name: listing[0].category, count: media.length });

    for (const { file, category } of media) {
      const kind = /\.(mp4|webm)$/i.test(file.name) ? "video" : /\.gif$/i.test(file.name) ? "gif" : "photo";
      const base = file.name.replace(/\.[a-z0-9]+$/i, "");
      const ext = (file.name.match(/(\.[a-z0-9]+)$/i) || [""])[1].toLowerCase();
      let thumb = null;
      if (kind === "video") thumb = null;
      else if (kind === "gif") thumb = "/assets/gallery/" + category + "/" + file.name;
      else thumb = "/assets/gallery/" + category + "/" + base + (thumbs.has(file.name) ? ".thumb.svg" : ".svg");
      files.push({
        path: file.path,
        name: file.name,
        base: base,
        ext: ext,
        category: category,
        size: file.size || 0,
        kind: kind,
        thumb: thumb,
        caption: captions.get(category + "/" + file.name) || captions.get(file.name) || "",
      });
    }
  }

  files.sort((a, b) => (a.category === b.category ? (a.name < b.name ? 1 : -1) : a.category < b.category ? -1 : 1));
  return json({ ok: true, categories: categories.sort((a, b) => (a.name < b.name ? -1 : 1)), files: files, total: files.length });
}

async function onRequestPost({ request, env }) {
  if (!(await isAdmin(request, env))) return bad("没有登录", 401);
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return bad("没配置 GITHUB_TOKEN / GITHUB_REPO", 503);

  const body = await readJson(request);
  if (!body) return bad("请求格式不对");
  const rel = safePath(body.path);
  if (!rel) return bad("文件路径不对");

  const branch = env.GITHUB_BRANCH || "main";
  const h = headers(env);
  const { dir, name } = split(rel);
  const ext = (name.match(/(\.[a-z0-9]+)$/i) || [""])[1].toLowerCase();
  const thumbRel = rel.replace(/\.(jpe?g|png|webp|avif)$/i, ".thumb.jpg");

  async function del(path, message) {
    const head = await fetch(apiUrl(env, path, branch), { headers: h });
    if (head.status === 404) return false;
    if (head.status !== 200) throw new Error("读 " + path + " 失败：" + head.status);
    const meta = await head.json();
    const res = await fetch(apiUrl(env, path), {
      method: "DELETE",
      headers: h,
      body: JSON.stringify({ message: message, sha: meta.sha, branch: branch }),
    });
    if (res.status !== 200) throw new Error("删 " + path + " 失败：" + res.status);
    return true;
  }

  if (body.action === "delete") {
    const done = [];
    try {
      if (await del(rel, "gallery: delete " + name)) done.push(rel);
      if (PHOTO_RE.test(rel) && (await del(thumbRel, "gallery: delete " + name).catch(() => false))) done.push(thumbRel);
      await writeCaptions(env, branch, h, (lines) => lines.filter((l) => !dropKey(l, rel)));
    } catch (e) {
      return bad(String(e.message || e), 502);
    }
    if (!done.length) return bad("文件不存在", 404);
    return json({ ok: true, deleted: done });
  }

  if (body.action === "rename") {
    const want = clean(body.name, 60).replace(/\.[a-z0-9]+$/i, "").trim();
    if (!want || !NAME_RE.test(want)) return bad("名字只能中英文/数字/空格/点/下划线/连字符，60 字以内");
    const newRel = dir + "/" + withExt(want, ext);
    if (newRel === rel) return bad("名字没变");

    const head = await fetch(apiUrl(env, rel, branch), { headers: h });
    if (head.status !== 200) return bad("文件不存在", 404);
    const meta = await head.json();
    const exists = await fetch(apiUrl(env, newRel, branch), { headers: h });
    if (exists.status === 200) return bad("同名文件已经存在", 409);

    const put = await fetch(apiUrl(env, newRel), {
      method: "PUT",
      headers: h,
      body: JSON.stringify({ message: "gallery: rename " + name + " → " + split(newRel).name, branch: branch, content: String(meta.content || "").replace(/\s+/g, "") }),
    });
    if (put.status !== 201 && put.status !== 200) return bad("写新文件失败：" + put.status, 502);

    try {
      await del(rel, "gallery: rename " + name);
      if (PHOTO_RE.test(rel)) {
        const tHead = await fetch(apiUrl(env, thumbRel, branch), { headers: h });
        if (tHead.status === 200) {
          const tMeta = await tHead.json();
          const newThumb = newRel.replace(/\.[a-z0-9]+$/i, ".thumb.jpg");
          await fetch(apiUrl(env, newThumb), {
            method: "PUT",
            headers: h,
            body: JSON.stringify({ message: "gallery: rename thumb", branch: branch, content: String(tMeta.content || "").replace(/\s+/g, "") }),
          });
          await del(thumbRel, "gallery: rename thumb");
        }
      }
      await writeCaptions(env, branch, h, (lines) => lines.map((l) => retarget(l, rel, newRel)));
    } catch (e) {
      return bad("新文件已写入，但清理旧文件失败：" + String(e.message || e), 502);
    }
    return json({ ok: true, path: newRel, name: split(newRel).name });
  }

  return bad("动作不对，只支持 delete / rename");
}
return { onRequestGet, onRequestPost };
})();

// ---- api/admin/login.js ----
__m["api/admin/login.js"] = (function () {
// POST   /api/admin/login   { password } -> 种下会话 Cookie
// DELETE /api/admin/login   退出
const {json, bad, readJson} = __m["_lib/util.js"];
const {issueToken, cookieHeader, clearCookieHeader, verifyPassword, isAdmin} = __m["_lib/auth.js"];

async function onRequestPost({ request, env }) {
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

async function onRequestDelete({ request, env }) {
  const host = new URL(request.url).hostname;
  const secure = host !== "localhost" && host !== "127.0.0.1";
  const sameSite = env.COOKIE_SAMESITE || "Lax";
  return json({ ok: true }, 200, { "set-cookie": clearCookieHeader(secure, sameSite) });
}

async function onRequestGet({ request, env }) {
  return json({ ok: true, signedIn: await isAdmin(request, env) });
}
return { onRequestPost, onRequestDelete, onRequestGet };
})();

// ---- api/admin/moments.js ----
__m["api/admin/moments.js"] = (function () {
// /api/admin/moments
//   GET           列出 content/moments 下最近 40 条说说（含正文）
//   POST          发一条说说（date: "YYYY-MM-DD HH:MM"，可省，默认现在；tags 逗号分隔；body 必填）
//   POST {action:"delete", slug}  删一条
// 需要环境变量：GITHUB_TOKEN（细粒度，仅该仓库 Contents: Read & Write）、GITHUB_REPO、GITHUB_BRANCH（默认 main）
const {json, bad, clean, readJson} = __m["_lib/util.js"];
const {isAdmin} = __m["_lib/auth.js"];

const DIR = "content/moments/";
const NAME_RE = /^[a-z0-9][a-z0-9-]{2,79}$/;
const STAMP_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/;

function b64utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function utf8b64(b64) {
  const bin = atob(String(b64).replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function headers(env) {
  return {
    authorization: "Bearer " + env.GITHUB_TOKEN,
    "user-agent": "yaoran-site-admin",
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
}

function parseMoment(slug, sha, md) {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const meta = {};
  let body = md;
  if (m) {
    body = md.slice(m[0].length);
    m[1].split(/\r?\n/).forEach(function (line) {
      const i = line.indexOf(":");
      if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    });
  }
  const tags = (meta.tags || "").replace(/^\[|\]$/g, "").split(/[,，]/).map((t) => t.trim()).filter(Boolean);
  return {
    slug: slug,
    sha: sha,
    date: (meta.date || "").slice(0, 16),
    tags: tags,
    body: body.replace(/^\s+/, "").trim(),
    path: DIR + slug + ".md",
  };
}

async function listDir(env) {
  const branch = env.GITHUB_BRANCH || "main";
  const res = await fetch("https://api.github.com/repos/" + env.GITHUB_REPO + "/contents/" + DIR + "?ref=" + encodeURIComponent(branch), { headers: headers(env) });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error("读 GitHub 失败：" + res.status);
  const list = await res.json();
  return (Array.isArray(list) ? list : [])
    .filter((f) => f.type === "file" && /\.md$/i.test(f.name))
    .map((f) => ({ slug: f.name.replace(/\.md$/i, ""), sha: f.sha, path: f.path }))
    .sort(function (a, b) { return b.slug.localeCompare(a.slug); })
    .slice(0, 40);
}

async function readOne(env, file) {
  const branch = env.GITHUB_BRANCH || "main";
  const res = await fetch("https://api.github.com/repos/" + env.GITHUB_REPO + "/contents/" + file.path + "?ref=" + encodeURIComponent(branch), { headers: headers(env) });
  if (!res.ok) return null;
  const meta = await res.json();
  if (!meta.content) return null;
  return parseMoment(file.slug, meta.sha, utf8b64(meta.content));
}

function stampNow() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) + " " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes());
}

async function onRequestGet({ request, env }) {
  if (!(await isAdmin(request, env))) return bad("没有登录", 401);
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return bad("没配置 GITHUB_TOKEN / GITHUB_REPO", 503);

  let files;
  try {
    files = await listDir(env);
  } catch (e) {
    return bad(e.message, 502);
  }

  const out = [];
  for (let i = 0; i < files.length; i += 8) {
    const batch = await Promise.all(files.slice(i, i + 8).map((f) => readOne(env, f)));
    batch.forEach(function (x) { if (x) out.push(x); });
  }
  out.sort(function (a, b) { return (b.date || "").localeCompare(a.date || ""); });
  return json({ ok: true, moments: out, total: out.length });
}

async function onRequestPost({ request, env }) {
  if (!(await isAdmin(request, env))) return bad("没有登录", 401);
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return bad("没配置 GITHUB_TOKEN / GITHUB_REPO", 503);

  const input = await readJson(request);
  if (!input) return bad("请求格式不对");

  const repo = env.GITHUB_REPO;
  const branch = env.GITHUB_BRANCH || "main";
  const hdrs = headers(env);

  if (input.action === "delete") {
    const gone = clean(input.slug, 80).toLowerCase();
    if (!NAME_RE.test(gone)) return bad("文件名不对");
    const api = "https://api.github.com/repos/" + repo + "/contents/" + DIR + gone + ".md";
    const head = await fetch(api + "?ref=" + encodeURIComponent(branch), { headers: hdrs });
    if (head.status === 404) return bad("这条说说已经不在了", 404);
    if (!head.ok) return bad("读 GitHub 失败：" + head.status, 502);
    const meta = await head.json();
    const del = await fetch(api, {
      method: "DELETE",
      headers: hdrs,
      body: JSON.stringify({ message: "moment: delete " + gone, sha: meta.sha, branch: branch }),
    });
    if (!del.ok) return bad("删除失败：" + del.status + " " + (await del.text()).slice(0, 160), 502);
    const done = await del.json();
    return json({ ok: true, deleted: gone, commit: done.commit ? done.commit.sha.slice(0, 7) : null });
  }

  const body = typeof input.body === "string" ? input.body.slice(0, 4000) : "";
  if (!body.trim()) return bad("写点什么再发");

  const st = clean(input.date, 16).replace("T", " ");
  const mt = st.match(STAMP_RE);
  const stamp = mt ? mt[1] + "-" + mt[2] + "-" + mt[3] + " " + mt[4] + ":" + mt[5] : stampNow();

  const tags = Array.isArray(input.tags)
    ? input.tags.map((t) => clean(t, 12)).filter(Boolean).slice(0, 6)
    : clean(input.tags, 80).split(/[,，\s]+/).filter(Boolean).slice(0, 6);

  const base = "m-" + stamp.slice(0, 10) + "-" + stamp.slice(11, 13) + stamp.slice(14, 16);
  let slug = base;
  for (let n = 2; n < 40; n++) {
    const probe = await fetch("https://api.github.com/repos/" + repo + "/contents/" + DIR + slug + ".md?ref=" + encodeURIComponent(branch), { headers: hdrs });
    if (probe.status === 404) break;
    if (!probe.ok) return bad("读 GitHub 失败：" + probe.status, 502);
    slug = base + "-" + n;
  }

  const md =
    "---\n" +
    "date: " + stamp + "\n" +
    (tags.length ? "tags: " + tags.join(", ") + "\n" : "") +
    "---\n\n" +
    body.trim() + "\n";

  const put = await fetch("https://api.github.com/repos/" + repo + "/contents/" + DIR + slug + ".md", {
    method: "PUT",
    headers: hdrs,
    body: JSON.stringify({ message: "moment: add " + slug, content: b64utf8(md), branch: branch }),
  });
  if (!put.ok) return bad("提交失败：" + put.status + " " + (await put.text()).slice(0, 200), 502);
  const done = await put.json();
  return json({ ok: true, slug: slug, date: stamp, path: DIR + slug + ".md", commit: done.commit ? done.commit.sha.slice(0, 7) : null });
}
return { onRequestGet, onRequestPost };
})();

// ---- api/admin/posts.js ----
__m["api/admin/posts.js"] = (function () {
// /api/admin/posts
//   GET          列出 content/posts 下所有 Markdown（含正文，用于后台编辑）
//   GET ?slug=x  只取一篇
//   POST         新建或覆盖一篇（overwrite）
//   POST {action:"delete", slug}  删除一篇
// 需要环境变量：GITHUB_TOKEN（细粒度，仅该仓库 Contents: Read & Write）、GITHUB_REPO、GITHUB_BRANCH（默认 main）
const {json, bad, clean, readJson} = __m["_lib/util.js"];
const {isAdmin} = __m["_lib/auth.js"];

const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,59}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DIR = "content/posts/";

function b64utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function utf8b64(b64) {
  const bin = atob(String(b64).replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function headers(env) {
  return {
    authorization: "Bearer " + env.GITHUB_TOKEN,
    "user-agent": "yaoran-site-admin",
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
}

function frontmatter(p) {
  const tags = "[" + p.tags.map((t) => t.replace(/[\[\],]/g, "")).join(", ") + "]";
  return (
    "---\n" +
    "title: " + p.title + "\n" +
    "date: " + p.date + "\n" +
    "summary: " + p.summary + "\n" +
    "tags: " + tags + "\n" +
    "---\n\n" +
    p.body.trim() + "\n"
  );
}

function parsePost(slug, sha, size, md) {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const meta = {};
  let body = md;
  if (m) {
    body = md.slice(m[0].length);
    m[1].split(/\r?\n/).forEach(function (line) {
      const i = line.indexOf(":");
      if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    });
  }
  const tags = (meta.tags || "").replace(/^\[|\]$/g, "").split(/[,，]/).map((t) => t.trim()).filter(Boolean);
  return {
    slug: slug,
    sha: sha,
    size: size,
    title: meta.title || slug,
    date: meta.date || "",
    summary: meta.summary || "",
    tags: tags,
    body: body.replace(/^\s+/, ""),
    path: DIR + slug + ".md",
  };
}

async function listDir(env) {
  const branch = env.GITHUB_BRANCH || "main";
  const res = await fetch("https://api.github.com/repos/" + env.GITHUB_REPO + "/contents/" + DIR + "?ref=" + encodeURIComponent(branch), { headers: headers(env) });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error("读 GitHub 失败：" + res.status);
  const list = await res.json();
  return (Array.isArray(list) ? list : [])
    .filter((f) => f.type === "file" && /\.md$/i.test(f.name))
    .map((f) => ({ slug: f.name.replace(/\.md$/i, ""), sha: f.sha, size: f.size, path: f.path }))
    .slice(0, 80);
}

async function readOne(env, file) {
  const branch = env.GITHUB_BRANCH || "main";
  const res = await fetch("https://api.github.com/repos/" + env.GITHUB_REPO + "/contents/" + file.path + "?ref=" + encodeURIComponent(branch), { headers: headers(env) });
  if (!res.ok) return null;
  const meta = await res.json();
  if (!meta.content) return null;
  return parsePost(file.slug, meta.sha, meta.size, utf8b64(meta.content));
}

async function onRequestGet({ request, env }) {
  if (!(await isAdmin(request, env))) return bad("没有登录", 401);
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return bad("没配置 GITHUB_TOKEN / GITHUB_REPO", 503);

  const slug = clean(new URL(request.url).searchParams.get("slug"), 60).toLowerCase();
  let files;
  try {
    files = await listDir(env);
  } catch (e) {
    return bad(e.message, 502);
  }

  if (slug) {
    const hit = files.filter((f) => f.slug === slug)[0];
    if (!hit) return bad("没有这篇文章", 404);
    const post = await readOne(env, hit);
    if (!post) return bad("读文章内容失败", 502);
    return json({ ok: true, post: post });
  }

  const out = [];
  for (let i = 0; i < files.length; i += 8) {
    const batch = await Promise.all(files.slice(i, i + 8).map((f) => readOne(env, f)));
    batch.forEach(function (p) { if (p) out.push(p); });
  }
  out.sort(function (a, b) { return (b.date || "").localeCompare(a.date || ""); });
  return json({ ok: true, posts: out, total: out.length });
}

async function onRequestPost({ request, env }) {
  if (!(await isAdmin(request, env))) return bad("没有登录", 401);
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return bad("没配置 GITHUB_TOKEN / GITHUB_REPO", 503);

  const input = await readJson(request);
  if (!input) return bad("请求格式不对");

  const repo = env.GITHUB_REPO;
  const branch = env.GITHUB_BRANCH || "main";
  const hdrs = headers(env);

  if (input.action === "delete") {
    const gone = clean(input.slug, 60).toLowerCase();
    if (!SLUG_RE.test(gone)) return bad("文件名不对");
    const filePath = DIR + gone + ".md";
    const api = "https://api.github.com/repos/" + repo + "/contents/" + filePath;
    const head = await fetch(api + "?ref=" + encodeURIComponent(branch), { headers: hdrs });
    if (head.status === 404) return bad("这篇文章不在了", 404);
    if (!head.ok) return bad("读 GitHub 失败：" + head.status, 502);
    const meta = await head.json();
    const del = await fetch(api, {
      method: "DELETE",
      headers: hdrs,
      body: JSON.stringify({ message: "post: delete " + gone, sha: meta.sha, branch: branch }),
    });
    if (!del.ok) return bad("删除失败：" + del.status + " " + (await del.text()).slice(0, 160), 502);
    const done = await del.json();
    return json({ ok: true, deleted: filePath, commit: done.commit ? done.commit.sha.slice(0, 7) : null });
  }

  const slug = clean(input.slug, 60).toLowerCase();
  const title = clean(input.title, 80);
  const date = clean(input.date, 10) || new Date().toISOString().slice(0, 10);
  const summary = clean(input.summary, 160);
  const body = typeof input.body === "string" ? input.body.slice(0, 200000) : "";
  const tags = Array.isArray(input.tags)
    ? input.tags.map((t) => clean(t, 12)).filter(Boolean).slice(0, 6)
    : clean(input.tags, 80).split(/[,，\s]+/).filter(Boolean).slice(0, 6);

  if (!SLUG_RE.test(slug)) return bad("slug 只能用小写字母、数字和连字符，3-60 位");
  if (!title) return bad("标题没写");
  if (!DATE_RE.test(date)) return bad("日期格式要是 YYYY-MM-DD");
  if (!body.trim()) return bad("正文是空的");

  const filePath = DIR + slug + ".md";
  const api = "https://api.github.com/repos/" + repo + "/contents/" + filePath;

  let sha = null;
  const head = await fetch(api + "?ref=" + encodeURIComponent(branch), { headers: hdrs });
  if (head.status === 200) {
    const meta = await head.json();
    sha = meta.sha;
    if (!input.overwrite) return bad("已经有同名文章了，勾选覆盖再提交", 409);
  } else if (head.status !== 404) {
    return bad("读 GitHub 失败：" + head.status, 502);
  }

  const payload = {
    message: (sha ? "post: update " : "post: add ") + slug,
    content: b64utf8(frontmatter({ title, date, summary, body, tags })),
    branch: branch,
  };
  if (sha) payload.sha = sha;

  const put = await fetch(api, { method: "PUT", headers: hdrs, body: JSON.stringify(payload) });
  if (!put.ok) {
    const err = await put.text();
    return bad("提交失败：" + put.status + " " + err.slice(0, 200), 502);
  }
  const done = await put.json();
  return json({ ok: true, slug: slug, path: filePath, commit: done.commit ? done.commit.sha.slice(0, 7) : null, url: "/posts/" + slug + ".html" });
}
return { onRequestGet, onRequestPost };
})();
