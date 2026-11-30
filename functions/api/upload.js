// POST /api/upload  上传一张相册图片到 GitHub（multipart: file, category, caption）
// 需要环境变量：GITHUB_TOKEN（细粒度，仅该仓库 Contents: Read & Write）、GITHUB_REPO、GITHUB_BRANCH（默认 main）
// push 之后由 .github/workflows/pages.yml 重建并发布
import { json, bad, clean } from "../_lib/util.js";
import { isAdmin } from "../_lib/auth.js";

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

export async function onRequestPost({ request, env }) {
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
