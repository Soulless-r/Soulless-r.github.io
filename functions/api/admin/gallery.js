// GET  /api/admin/gallery  列出 content/gallery 下的分类与全部文件（跳过缩略图）
// POST /api/admin/gallery  { action: "delete" | "rename", path, name? }  删除 / 改名（含缩略图与 captions.txt）
import { json, bad, clean, readJson } from "../../_lib/util.js";
import { isAdmin } from "../../_lib/auth.js";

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

export async function onRequestGet({ request, env }) {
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

export async function onRequestPost({ request, env }) {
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
