// /api/admin/moments
//   GET           列出 content/moments 下最近 40 条说说（含正文）
//   POST          发一条说说（date: "YYYY-MM-DD HH:MM"，可省，默认现在；tags 逗号分隔；body 必填）
//   POST {action:"delete", slug}  删一条
// 需要环境变量：GITHUB_TOKEN（细粒度，仅该仓库 Contents: Read & Write）、GITHUB_REPO、GITHUB_BRANCH（默认 main）
import { json, bad, clean, readJson } from "../../_lib/util.js";
import { isAdmin } from "../../_lib/auth.js";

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

export async function onRequestGet({ request, env }) {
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

export async function onRequestPost({ request, env }) {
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
