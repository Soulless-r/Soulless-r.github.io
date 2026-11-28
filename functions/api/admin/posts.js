// POST /api/admin/posts  把一篇 Markdown 提交到 GitHub 仓库，push 后 Cloudflare Pages 自动重建
// 需要环境变量：GITHUB_TOKEN（细粒度，仅该仓库 Contents: Read & Write）、GITHUB_REPO（owner/name）、GITHUB_BRANCH（默认 main）
import { json, bad, clean, readJson } from "../../_lib/util.js";
import { isAdmin } from "../../_lib/auth.js";

const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,59}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function b64utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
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

export async function onRequestPost({ request, env }) {
  if (!(await isAdmin(request, env))) return bad("没有登录", 401);
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return bad("没配置 GITHUB_TOKEN / GITHUB_REPO", 503);

  const input = await readJson(request);
  if (!input) return bad("请求格式不对");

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

  const repo = env.GITHUB_REPO;
  const branch = env.GITHUB_BRANCH || "main";
  const filePath = "content/posts/" + slug + ".md";
  const api = "https://api.github.com/repos/" + repo + "/contents/" + filePath;
  const headers = {
    authorization: "Bearer " + env.GITHUB_TOKEN,
    "user-agent": "yaoran-site-admin",
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };

  let sha = null;
  const head = await fetch(api + "?ref=" + encodeURIComponent(branch), { headers });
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
    branch,
  };
  if (sha) payload.sha = sha;

  const put = await fetch(api, { method: "PUT", headers, body: JSON.stringify(payload) });
  if (!put.ok) {
    const err = await put.text();
    return bad("提交失败：" + put.status + " " + err.slice(0, 200), 502);
  }
  const done = await put.json();
  return json({ ok: true, slug, path: filePath, commit: done.commit ? done.commit.sha.slice(0, 7) : null, url: "/posts/" + slug + ".html" });
}
