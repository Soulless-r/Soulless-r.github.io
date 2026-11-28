// GET /api/admin/gallery  列出 content/gallery 下的分类与最近上传
import { json, bad } from "../../_lib/util.js";
import { isAdmin } from "../../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  if (!(await isAdmin(request, env))) return bad("没有登录", 401);
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return bad("没配置 GITHUB_TOKEN / GITHUB_REPO", 503);

  const branch = env.GITHUB_BRANCH || "main";
  const headers = {
    authorization: "Bearer " + env.GITHUB_TOKEN,
    "user-agent": "yaoran-site-admin",
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
  const root = await fetch(
    "https://api.github.com/repos/" + env.GITHUB_REPO + "/contents/content/gallery?ref=" + encodeURIComponent(branch),
    { headers }
  );
  if (root.status !== 200) return bad("读 GitHub 失败：" + root.status, 502);
  const entries = await root.json();

  const categories = [];
  const files = [];
  for (const e of entries) {
    if (e.type === "dir") {
      const sub = await fetch(
        "https://api.github.com/repos/" + env.GITHUB_REPO + "/contents/" + e.path.split("/").map(encodeURIComponent).join("/") + "?ref=" + encodeURIComponent(branch),
        { headers }
      );
      const list = sub.status === 200 ? await sub.json() : [];
      categories.push({ name: e.name, count: Array.isArray(list) ? list.length : 0 });
      if (Array.isArray(list)) {
        for (const f of list) files.push({ path: f.path, name: f.name, size: f.size, category: e.name });
      }
    } else if (e.type === "file" && /\.(jpe?g|png|webp)$/i.test(e.name)) {
      categories.push({ name: "其他", count: categories.find((c) => c.name === "其他")?.count + 1 || 1 });
      files.push({ path: e.path, name: e.name, size: e.size, category: "其他" });
    }
  }

  files.sort((a, b) => (a.name < b.name ? 1 : -1));
  return json({ ok: true, categories, files: files.slice(0, 24), total: files.length });
}
