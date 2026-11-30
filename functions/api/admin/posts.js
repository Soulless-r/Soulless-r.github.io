// /api/admin/posts
//   GET          列出 content/posts 下所有 Markdown（含正文，用于后台编辑）
//   GET ?slug=x  只取一篇
//   POST         新建或覆盖一篇（overwrite）
//   POST {action:"delete", slug}  删除一篇
// 需要环境变量：GITHUB_TOKEN（细粒度，仅该仓库 Contents: Read & Write）、GITHUB_REPO、GITHUB_BRANCH（默认 main）
import { json, bad, clean, readJson } from "../../_lib/util.js";
import { isAdmin } from "../../_lib/auth.js";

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

export async function onRequestGet({ request, env }) {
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

export async function onRequestPost({ request, env }) {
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
