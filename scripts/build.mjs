#!/usr/bin/env node
/**
 * 零依赖静态博客构建
 *   content/posts/*.md  ->  posts/<slug>.html + blog.html 列表 + index.html 精选 + rss.xml
 * 用法：node scripts/build.mjs
 */
import fs from "node:fs";
import { createHash } from "node:crypto";
import { wrapRaster } from "./wrap-assets.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { site } from "../site.config.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const POSTS_SRC = path.join(ROOT, "content", "posts");
const POSTS_OUT = path.join(ROOT, "posts");
const PROJECTS_SRC = path.join(ROOT, "content", "projects");
const GALLERY_SRC = path.join(ROOT, "content", "gallery");
const IMG_EXT = /\.(jpe?g|png|webp|avif)$/i;
const GIF_EXT = /\.gif$/i;
const VIDEO_EXT = /\.(mp4|webm)$/i;
const MEDIA_EXT = /\.(jpe?g|png|webp|avif|gif|mp4|webm)$/i;
const THUMB_EXT = /\.thumb\.(jpe?g|png|webp|avif)$/i;

const read = (p) => fs.readFileSync(p, "utf8");

const write = (p, s) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, s, "utf8");
};
const esc = (s) =>
  String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/* ---------- frontmatter ---------- */
function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { data: {}, body: raw };
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if (val.startsWith("[") && val.endsWith("]")) {
      val = val
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean);
    } else {
      val = val.replace(/^["']|["']$/g, "");
    }
    data[key] = val;
  }
  return { data, body: raw.slice(m[0].length) };
}

/* ---------- 行内语法 ---------- */
function inline(text) {
  let out = esc(text);
  const codes = [];
  out = out.replace(/\u0060([^\u0060]+)\u0060/g, (_, c) => {
    codes.push(c);
    return "\u0002" + (codes.length - 1) + "\u0003";
  });
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img src="$2" alt="$1" loading="lazy">');
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[\s（(、，])\*([^*\n]+)\*(?=[\s，。、）),.!?]|$)/g, "$1<em>$2</em>");
  out = out.replace(/\u0002(\d+)\u0003/g, (_, i) => "<code>" + codes[Number(i)] + "</code>");
  return out;
}

/* ---------- 块级语法 ---------- */
function renderMarkdown(md) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  const headings = [];
  const listStack = [];
  let i = 0;

  const closeList = () => {
    while (listStack.length) html.push("</" + listStack.pop() + ">");
  };

  while (i < lines.length) {
    const line = lines[i];

    // 代码围栏
    const fence = line.match(/^\u0060{3}\s*([\w+-]*)\s*$/);
    if (fence) {
      closeList();
      const lang = fence[1] || "text";
      const buf = [];
      i++;
      while (i < lines.length && !/^\u0060{3}\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++;
      html.push(
        '<div class="code-block"><div class="bar"><span class="lang">' + esc(lang) +
          '</span><button class="copy" type="button">复制</button></div><pre><code>' +
          esc(buf.join("\n")) + "</code></pre></div>"
      );
      continue;
    }

    if (!line.trim()) {
      closeList();
      i++;
      continue;
    }

    // 分隔线
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      closeList();
      html.push("<hr>");
      i++;
      continue;
    }

    // 标题
    const h = line.match(/^(#{1,4})\s+(.+)$/);
    if (h) {
      closeList();
      const level = Math.min(4, Math.max(2, h[1].length));
      const text = h[2].trim();
      const id = "s" + (headings.length + 1);
      headings.push({ level: level, text: text, id: id });
      html.push('<h' + level + ' id="' + id + '">' + inline(text) + "</h" + level + ">");
      i++;
      continue;
    }

    // 表格
    if (/^\|/.test(line) && i + 1 < lines.length && /^\|[\s:|-]+\|?$/.test(lines[i + 1].trim())) {
      closeList();
      const cells = (l) =>
        l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = cells(line);
      i += 2;
      const body = [];
      while (i < lines.length && /^\|/.test(lines[i])) body.push(cells(lines[i++]));
      html.push(
        "<table><thead><tr>" + head.map((c) => "<th>" + inline(c) + "</th>").join("") +
          "</tr></thead><tbody>" +
          body.map((r) => "<tr>" + r.map((c) => "<td>" + inline(c) + "</td>").join("") + "</tr>").join("") +
          "</tbody></table>"
      );
      continue;
    }

    // 引用
    if (/^>\s?/.test(line)) {
      closeList();
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ""));
      html.push("<blockquote>" + renderMarkdown(buf.join("\n")).html + "</blockquote>");
      continue;
    }

    // 列表
    const ul = line.match(/^\s*[-*+]\s+(.+)$/);
    const ol = line.match(/^\s*\d+\.\s+(.+)$/);
    if (ul || ol) {
      const tag = ul ? "ul" : "ol";
      if (!listStack.length || listStack[listStack.length - 1] !== tag) {
        closeList();
        html.push("<" + tag + ">");
        listStack.push(tag);
      }
      let item = (ul || ol)[1];
      i++;
      while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+\.)\s+/.test(lines[i])) {
        item += " " + lines[i].trim();
        i++;
      }
      html.push("<li>" + inline(item) + "</li>");
      continue;
    }

    // 段落
    closeList();
    const buf = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s|>|\||-{3,}$|\s*([-*+]|\d+\.)\s+)/.test(lines[i]) &&
      !/^\u0060{3}/.test(lines[i])
    ) buf.push(lines[i++]);
    html.push("<p>" + inline(buf.join(" ")) + "</p>");
  }
  closeList();
  return { html: html.join("\n"), headings: headings };
}

/* ---------- 工具 ---------- */
const fmtDate = (iso) => String(iso).replace(/-/g, ".");
const readTime = (md) => {
  const plain = md
    .replace(/\u0060{3}[\s\S]*?\u0060{3}/g, " ")
    .replace(/[#>*_\u0060\-|]/g, " ");
  const cjk = (plain.match(/[\u4e00-\u9fa5]/g) || []).length;
  const words = (plain.match(/[A-Za-z0-9]+/g) || []).length;
  return Math.max(1, Math.ceil(cjk / 340 + words / 220));
};

/* ---------- 读取文章 ---------- */
const files = fs.existsSync(POSTS_SRC)
  ? fs.readdirSync(POSTS_SRC).filter((f) => f.endsWith(".md"))
  : [];

const posts = files
  .map((file) => {
    const raw = read(path.join(POSTS_SRC, file));
    const parsed = parseFrontmatter(raw);
    const data = parsed.data;
    const slug = String(data.slug || file.replace(/\.md$/, "")).trim();
    const rendered = renderMarkdown(parsed.body);
    return {
      slug: slug,
      title: data.title || slug,
      date: data.date || "1970-01-01",
      summary: data.summary || "",
      tags: Array.isArray(data.tags) ? data.tags : data.tags ? [data.tags] : [],
      draft: String(data.draft || "").toLowerCase() === "true",
      html: rendered.html,
      headings: rendered.headings,
      minutes: readTime(parsed.body),
      url: site.base + "posts/" + slug + ".html",
    };
  })
  .filter((p) => !p.draft)
  .sort((a, b) => (a.date < b.date ? 1 : -1));

/* ---------- 读取说说 ---------- */
const MOMENTS_SRC = path.join(ROOT, "content", "moments");
const plainText = (md) =>
  String(md)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_\x60~\-|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const moments = (fs.existsSync(MOMENTS_SRC) ? fs.readdirSync(MOMENTS_SRC).filter((x) => x.endsWith(".md")) : [])
  .map((file) => {
    const parsed = parseFrontmatter(read(path.join(MOMENTS_SRC, file)));
    const stamp = String(parsed.data.date || file.replace(/\.md$/, "")).trim();
    const text = parsed.body.trim();
    return {
      slug: file.replace(/\.md$/, ""),
      date: stamp.slice(0, 10),
      time: (stamp.slice(11, 16) || "00:00").trim(),
      tags: Array.isArray(parsed.data.tags) ? parsed.data.tags : parsed.data.tags ? [parsed.data.tags] : [],
      text: text,
      plain: plainText(text),
      html: renderMarkdown(text).html,
    };
  })
  .filter((m) => /^\d{4}-\d{2}-\d{2}$/.test(m.date))
  .sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1));

/* ---------- 读取项目 ---------- */
const projects = (fs.existsSync(PROJECTS_SRC) ? fs.readdirSync(PROJECTS_SRC).filter((f) => f.endsWith(".md")) : [])
  .map((file) => {
    const data = parseFrontmatter(read(path.join(PROJECTS_SRC, file))).data;
    const slug = file.replace(/\.md$/, "");
    return {
      slug: slug,
      title: data.title || slug,
      summary: data.summary || "",
      year: String(data.year || ""),
      status: data.status || "",
      tags: Array.isArray(data.tags) ? data.tags : data.tags ? [data.tags] : [],
      link: data.link || "",
      repo: data.repo || "",
    };
  })
  .sort((a, b) => (a.year === b.year ? a.title.localeCompare(b.title) : a.year < b.year ? 1 : -1));

/* ---------- 读取相册 ---------- */
const captionFile = path.join(GALLERY_SRC, "captions.txt");
const captions = new Map();
if (fs.existsSync(captionFile)) {
  read(captionFile)
    .split(/\r?\n/)
    .forEach((line) => {
      if (!line.trim() || line.trim().startsWith("#")) return;
      const parts = line.split("|");
      if (parts.length < 2) return;
      captions.set(parts[0].trim(), parts.slice(1).join("|").trim());
    });
}
function walkImages(dir, base) {
  if (!fs.existsSync(dir)) return [];
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    const rel = base ? base + "/" + e.name : e.name;
    if (e.isDirectory()) out = out.concat(walkImages(abs, rel));
    else if (MEDIA_EXT.test(e.name) && !THUMB_EXT.test(e.name)) out.push(rel);
  }
  return out.sort();
}

const gallery = walkImages(GALLERY_SRC, "")
  .map(function (rel) {
    const slash = rel.lastIndexOf("/");
    const cat = slash > 0 ? rel.slice(0, slash) : "其他";
    const kind = VIDEO_EXT.test(rel) ? "video" : GIF_EXT.test(rel) ? "gif" : "photo";
    // 静态图包成 SVG（仓库只存文本）；GIF 和视频必须留原始字节，塞进 SVG 动画就不动了
    const out = kind === "photo" ? rel.replace(IMG_EXT, ".svg") : rel;
    // 网格用缩略图（<名>.thumb.jpg 由上传/导入时生成），灯箱用大图
    const thumbRel = rel.replace(IMG_EXT, ".thumb.jpg");
    const hasThumb = kind === "photo" && fs.existsSync(path.join(GALLERY_SRC, thumbRel));
    const thumbOut = hasThumb ? out.replace(/\.svg$/, ".thumb.svg") : out;
    return {
      rel: rel,
      cat: cat,
      kind: kind,
      out: out,
      thumbRel: hasThumb ? thumbRel : rel,
      thumbOut: thumbOut,
      name: rel.slice(slash + 1),
      src: site.base + "assets/gallery/" + out,
      thumb: site.base + "assets/gallery/" + thumbOut,
      caption: captions.get(rel) || captions.get(rel.slice(slash + 1)) || "",
    };
  });

const CAT_ORDER = ["鹦鹉", "猫", "天空", "吃的", "校园", "设备", "出门", "截图"];
const galleryCats = Array.from(new Set(gallery.map(function (g) { return g.cat; }))).sort(function (a, b) {
  const ia = CAT_ORDER.indexOf(a), ib = CAT_ORDER.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
});

// 静态图包成 SVG（仓库里只存文本）；GIF / 视频原样复制
const GALLERY_OUT = path.join(ROOT, "assets", "gallery");
fs.mkdirSync(GALLERY_OUT, { recursive: true });
function copyIfNewer(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (fs.existsSync(to)) {
    const a = fs.statSync(from);
    const b = fs.statSync(to);
    if (a.size === b.size && a.mtimeMs <= b.mtimeMs) return;
  }
  fs.copyFileSync(from, to);
}
gallery.forEach(function (g) {
  const from = path.join(GALLERY_SRC, g.rel);
  const to = path.join(GALLERY_OUT, g.out);
  if (g.kind === "photo") {
    wrapRaster(from, to, { title: g.caption || g.name });
    if (g.thumbOut !== g.out) wrapRaster(path.join(GALLERY_SRC, g.thumbRel), path.join(GALLERY_OUT, g.thumbOut), { title: g.caption || g.name });
  } else copyIfNewer(from, to);
});

// 源文件删掉后，清掉 assets/gallery 下没有来源的产物，避免旧图旧视频留在线上
const liveFiles = new Set();
gallery.forEach(function (g) {
  liveFiles.add(path.join(GALLERY_OUT, g.out));
  liveFiles.add(path.join(GALLERY_OUT, g.thumbOut));
});
(function sweep(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { sweep(p); if (!fs.readdirSync(p).length) fs.rmdirSync(p); }
    else if (!liveFiles.has(p)) fs.rmSync(p, { force: true });
  }
})(GALLERY_OUT);

/* ---------- 片段 ---------- */
const NAV = read(path.join(SRC, "partials/nav.html"));
const FOOTER = read(path.join(SRC, "partials/footer.html"));
const HEAD = read(path.join(SRC, "partials/head.html"));

/* 资源版本号：内容变了才变，用来顶掉 CDN 的 10 分钟缓存 */
const ASSET_VER = (() => {
  const h = createHash("sha1");
  for (const rel of ["assets/css/main.css", "assets/js/main.js", "assets/js/gallery.js", "assets/js/board.js", "assets/js/search.js", "assets/js/theme.js", "assets/js/music.js", "assets/js/player.js", "assets/js/pjax.js"]) {
    const p = path.join(ROOT, rel);
    if (fs.existsSync(p)) h.update(fs.readFileSync(p));
  }
  return h.digest("hex").slice(0, 8);
})();

const yearNow = new Date().getFullYear();
const updated = posts.length ? fmtDate(posts[0].date) : "—";

const sub = (str, map) =>
  str.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(map, k) ? map[k] : m));

const ARROW =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M12 5l7 7-7 7"/></svg>';

function postRow(post, index, withIndex) {
  return (
    '<a class="post-row" data-post-row data-tags="' + esc(post.tags.join("|")) + '" href="' + post.url + '">' +
    (withIndex ? '<span class="idx">' + String(index + 1).padStart(2, "0") + "</span>" : "") +
    '<div class="body"><h3>' + esc(post.title) + "</h3>" +
    (post.summary ? '<p class="sum">' + esc(post.summary) + "</p>" : "") +
    "</div>" +
    '<div class="side"><time datetime="' + esc(post.date) + '">' + fmtDate(post.date) + "</time>" +
    '<span class="arrow">' + ARROW + "</span></div></a>"
  );
}

const NB = {
  play:
    '<span class="nb-ic nb-ic-play">' +
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.2v13.6c0 .8.9 1.3 1.6.9l10.4-6.8a1 1 0 000-1.8L9.6 4.3A1 1 0 008 5.2z"/></svg></span>' +
    '<span class="nb-ic nb-ic-pause">' +
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="3.6" height="14" rx="1.2"/><rect x="13.9" y="5" width="3.6" height="14" rx="1.2"/></svg></span>',
  prev:
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17 5.6v12.8a1 1 0 01-1.55.84L7 13.5v4a1 1 0 01-2 0v-11a1 1 0 012 0v4l8.45-5.74A1 1 0 0117 5.6z"/></svg>',
  next:
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 18.4V5.6a1 1 0 011.55-.84L17 10.5v-4a1 1 0 012 0v11a1 1 0 01-2 0v-4l-8.45 5.74A1 1 0 017 18.4z"/></svg>',
  close:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

function postLead(post) {
  const tags = post.tags
    .slice(0, 2)
    .map((t) => '<span class="pl-tag">' + esc(t) + "</span>")
    .join("");
  return (
    '<a class="post-lead" href="' + post.url + '">' +
    '<span class="pl-meta"><time datetime="' + esc(post.date) + '">' + fmtDate(post.date) + "</time>" + tags + "</span>" +
    "<h3>" + esc(post.title) + "</h3>" +
    (post.summary ? '<p class="pl-sum">' + esc(post.summary) + "</p>" : "") +
    '<span class="pl-more">读下去' + ARROW + "</span></a>"
  );
}

/* ---------- 页面装配 ---------- */
function page(opts) {
  const head = sub(HEAD, {
    TITLE: esc(opts.title),
    DESC: esc(opts.desc),
    CANONICAL: esc(opts.canonical),
    BASE: site.base,
    OG_TYPE: opts.ogType || "website",
    SITE_NAME: esc(site.name),
    PRELOAD: opts.preload || "",
    ASSET_VER,
  });
  let nav = sub(NAV, { BASE: site.base, SITE_NAME: esc(site.name) });
  // 没有项目时导航里不显示「项目」，免得点进去是一片空
  if (projects.length === 0) nav = nav.replace(/\s*<a href="[^"]*projects\.html"[^>]*>项目<\/a>/, "");
  if (opts.key) nav = nav.replace('data-nav="' + opts.key + '"', 'data-nav="' + opts.key + '" aria-current="page"');
  const footer = sub(FOOTER, {
    BASE: site.base,
    YEAR: String(yearNow),
    SITE_NAME: esc(site.name),
    AUTHOR: esc(site.author),
    EMAIL: esc(site.email),
    GITHUB: esc(site.links.github),
    X: esc(site.links.x),
  });
  const island =
    '<div class="island" id="np-island" aria-hidden="true">' +
    '<span class="is-cover" id="nb-cover"><img alt="" width="76" height="76" hidden></span>' +
    '<span class="is-info">' +
    '<span class="is-lyric" id="nb-lyric">在听什么</span>' +
    '<span class="is-track" id="nb-track"></span>' +
    '</span>' +
    '<span class="is-acts">' +
    '<button class="nb-btn" type="button" id="nb-prev" aria-label="上一首">' + NB.prev + "</button>" +
    '<button class="nb-btn nb-btn--play" type="button" id="nb-play" aria-label="播放" aria-pressed="false">' + NB.play + "</button>" +
    '<button class="nb-btn" type="button" id="nb-next" aria-label="下一首">' + NB.next + "</button>" +
    '<button class="nb-btn nb-btn--x" type="button" id="nb-close" aria-label="停止播放">' + NB.close + "</button>" +
    '</span>' +
    '<i class="is-bar" aria-hidden="true"><span id="nb-progress"></span></i>' +
    '</div>\n';

  return (
    '<!doctype html>\n<html lang="zh-CN" class="no-js">\n<head>\n' +
    '<script>(function(){try{var t=localStorage.getItem("theme");document.documentElement.dataset.theme=t==="light"?"light":"dark";}catch(e){document.documentElement.dataset.theme="dark";}})();</script>' +
    head + "\n</head>\n<body>\n" +
    '<a class="skip" href="#main">跳到正文</a>\n' +
    '<div class="aurora" aria-hidden="true"></div>\n' +
    '<div class="grain" aria-hidden="true"></div>\n' +
    '<div class="vignette" aria-hidden="true"></div>\n' +
    '<div class="backdrop" aria-hidden="true"></div>\n' +
    '<div class="cursor-glow" aria-hidden="true"></div>\n' +
    nav + "\n" + island + opts.body + "\n" + footer + "\n" +
    (site.apiBase ? '<script>window.SITE_API_BASE=' + JSON.stringify(site.apiBase) + ';</script>\n' : "") +
    '<script src="' + site.base + 'assets/js/main.js?v=' + ASSET_VER + '" defer></script>\n' +
    '<script src="' + site.base + 'assets/js/search.js?v=' + ASSET_VER + '" defer></script>\n' +
    '<script src="' + site.base + 'assets/js/theme.js?v=' + ASSET_VER + '" defer></script>\n' +
    '<script src="' + site.base + 'assets/js/pjax.js?v=' + ASSET_VER + '" defer></script>\n' +
    '<script src="' + site.base + 'assets/js/player.js?v=' + ASSET_VER + '" defer></script>\n' +
    (opts.scripts || "") +
    "</body>\n</html>\n"
  );
}

const pageSrc = (name) => read(path.join(SRC, "pages", name));
const common = {
  BASE: site.base,
  YEAR: String(yearNow),
  COUNT: String(posts.length),
  UPDATED: updated,
  SITE_NAME: esc(site.name),
  AUTHOR: esc(site.author),
  EMAIL: esc(site.email),
  SAY_COUNT: String(moments.length),
  PHOTO_COUNT: String(gallery.length),
  LINK_GH: site.links.github,
  LINK_X: site.links.x,
  LINK_RSS: site.base + "rss.xml",
};

/* 首页 */
const featuredHtml = posts.length
  ? postLead(posts[0]) +
    (posts.length > 1
      ? '<div class="featured-rest">' + posts.slice(1, 4).map((p, idx) => postRow(p, idx, true)).join("\n") + "</div>"
      : "")
  : "";

const sayStrip = moments
  .slice(0, 3)
  .map(
    (m) =>
      '<li class="say-mini-item"><a href="' + site.base + "moments.html#m-" + esc(m.slug) + '">' +
      '<span class="sm-date">' + esc(m.date.slice(5).replace("-", ".")) + " " + esc(m.time) + "</span>" +
      '<span class="sm-text">' + esc(m.plain.slice(0, 72)) + "</span></a></li>"
  )
  .join("\n");
const photoStrip = (function () {
  // 每个分类先取一张，凑不满再用剩下的补，首页照片条不偏向某一个分类
  const picked = [];
  const used = Object.create(null);
  for (const g of gallery) {
    if (g.kind !== "photo" || used[g.cat]) continue;
    used[g.cat] = 1;
    picked.push(g);
    if (picked.length === 6) break;
  }
  for (const g of gallery) {
    if (picked.length === 6) break;
    if (g.kind === "photo" && picked.indexOf(g) < 0) picked.push(g);
  }
  return picked
    .map(function (g) {
      const label = g.caption || g.cat + " · " + g.name;
      return '<li class="photo-mini-item"><a href="' + site.base + 'gallery.html" title="' + esc(label) + '">' +
        '<img src="' + g.thumb + '" alt="' + esc(g.caption || g.cat) + '" loading="lazy" decoding="async"></a></li>';
    })
    .join("\n");
})();
write(
  path.join(ROOT, "index.html"),
  page({
    key: "home",
    title: site.title,
    desc: site.description,
    canonical: site.url + "/",
    preload: '<link rel="preload" as="image" href="' + site.base + 'assets/img/logo-hero.svg">',
    body: sub(
      pageSrc("index.html"),
      Object.assign({}, common, {
        FEATURED: featuredHtml,
        SAY_STRIP: sayStrip,
        SAY_HIDDEN: moments.length ? "" : "hidden",
        PHOTO_STRIP: photoStrip,
        PHOTO_HIDDEN: gallery.length ? "" : "hidden",
      })
    ),
  })
);

/* 文章列表 */
const tagCount = new Map();
posts.forEach((p) => p.tags.forEach((t) => tagCount.set(t, (tagCount.get(t) || 0) + 1)));
const tagList = Array.from(tagCount.entries()).sort(
  (a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))
);

const filterHtml =
  '<button class="filter" type="button" data-tag="*" aria-pressed="true">全部 <span class="mono">' +
  posts.length + "</span></button>\n" +
  tagList
    .map(
      (t) =>
        '<button class="filter" type="button" data-tag="' + esc(t[0]) + '" aria-pressed="false">' +
        esc(t[0]) + "</button>"
    )
    .join("\n");

const byYear = new Map();
posts.forEach((p) => {
  const y = p.date.slice(0, 4);
  if (!byYear.has(y)) byYear.set(y, []);
  byYear.get(y).push(p);
});
const listHtml = Array.from(byYear.entries())
  .map(
    (entry) =>
      '<section data-year-group>\n<div class="year-label">' + entry[0] + "</div>\n" +
      '<div class="featured">' +
      entry[1].map((p, i) => postRow(p, i, true)).join("\n") +
      "</div>\n</section>"
  )
  .join("\n");

write(
  path.join(ROOT, "blog.html"),
  page({
    key: "blog",
    title: "文章 · " + site.name,
    desc: "全部文章：设计、前端工程与写作方法。" + site.description,
    canonical: site.url + "/blog.html",
    body: sub(pageSrc("blog.html"), Object.assign({}, common, { FILTERS: filterHtml, LIST: listHtml })),
  })
);

/* 关于 */
write(
  path.join(ROOT, "about.html"),
  page({
    key: "about",
    title: "关于 · " + site.name,
    desc: "关于 " + site.author + "。" + site.description,
    canonical: site.url + "/about.html",
    body: sub(pageSrc("about.html"), common),
  })
);

/* 项目 */
const projectCards = projects
  .map((p) => {
    const links = [];
    if (p.link) links.push('<a class="plink" href="' + esc(p.link) + '" target="_blank" rel="noopener">访问 ' + ARROW + "</a>");
    if (p.repo) links.push('<a class="plink" href="' + esc(p.repo) + '" target="_blank" rel="noopener">仓库 ' + ARROW + "</a>");
    return (
      '<article class="project-card glass" data-reveal>' +
      '<div class="pc-top">' +
      (p.status ? '<span class="pc-status">' + esc(p.status) + "</span>" : "") +
      (p.year ? '<span class="pc-year mono">' + esc(p.year) + "</span>" : "") +
      "</div>" +
      "<h2>" + esc(p.title) + "</h2>" +
      '<p class="pc-sum">' + esc(p.summary) + "</p>" +
      '<div class="pc-foot">' +
      '<div class="chips chips--sm">' + p.tags.map((t) => '<span class="chip">' + esc(t) + "</span>").join("") + "</div>" +
      (links.length ? '<div class="pc-links">' + links.join("") + "</div>" : "") +
      "</div></article>"
    );
  })
  .join("\n");

write(
  path.join(ROOT, "projects.html"),
  page({
    key: "projects",
    title: "项目 · " + site.name,
    desc: "幺然做过的脚本、工具与硬件折腾：" + projects.map((p) => p.title).join("、") + "。",
    canonical: site.url + "/projects.html",
    body: sub(pageSrc("projects.html"), Object.assign({}, common, { PROJECTS: projectCards || '<p class="gallery-note">还没有放上来的项目。</p>' })),
  })
);

/* 相册 */
const galleryItems = gallery
  .map(function (g, i) {
    const media = g.kind === "video"
      ? '<video src="' + esc(g.src) + '#t=0.1" preload="metadata" muted playsinline aria-hidden="true"></video><span class="gal-play" aria-hidden="true"></span>'
      : g.kind === "gif"
      // 动图不给自动播：先给一张写着「动图」的卡，点一下才把 GIF 装进来（有些系统/省电模式会冻住自动播放的 GIF）
      ? '<span class="gal-gifcard" aria-hidden="true"><span class="gal-gifplay">动图</span></span>'
      : '<img src="' + esc(g.thumb) + '" alt="' + esc(g.caption) + '" loading="lazy" decoding="async">';
    return '<button class="gal-item" type="button" data-index="' + i + '" data-cat="' + esc(g.cat) +
      '" data-kind="' + g.kind + '" data-full="' + esc(g.src) + '" data-caption="' + esc(g.caption) +
      '" aria-label="' + (g.kind === "video" ? "播放：" : g.kind === "gif" ? "点一下播放动图：" : "放大查看：") + esc(g.caption || g.name) + '">' +
      media + (g.caption ? '<span class="gal-cap">' + esc(g.caption) + "</span>" : "") + "</button>";
  })
  .join("\n");

const galleryFilters = gallery.length === 0 ? "" :
  '<button class="filter" type="button" data-cat="*" aria-pressed="true">全部 <span class="mono">' +
  gallery.length + "</span></button>\n" +
  galleryCats
    .map(function (c) {
      const n = gallery.filter(function (g) { return g.cat === c; }).length;
      return '<button class="filter" type="button" data-cat="' + esc(c) + '" aria-pressed="false">' + esc(c) + ' <span class="mono">' + n + "</span></button>";
    })
    .join("\n");

write(
  path.join(ROOT, "gallery.html"),
  page({
    key: "gallery",
    title: "相册 · " + site.name,
    desc: "幺然的航拍与日常记录，共 " + gallery.length + " 个。" + (galleryCats.length ? "分类：" + galleryCats.join("、") + "。" : ""),
    canonical: site.url + "/gallery.html",
    scripts: '<script src="' + site.base + 'assets/js/gallery.js?v=' + ASSET_VER + '" defer></script>\n',
    body: sub(pageSrc("gallery.html"), Object.assign({}, common, { FILTERS: galleryFilters, ITEMS: galleryItems || '<p class="gallery-note">照片还在挑，过两天放上来。</p>' })),
  })
);

/* 说说 */
const sayHtml = moments
  .map(
    (m) =>
      '<li class="say" id="m-' + esc(m.slug) + '">' +
      '<div class="say-rail"><time datetime="' + esc(m.date + "T" + m.time) + '">' + fmtDate(m.date) + "</time>" +
      '<span class="say-time">' + esc(m.time) + "</span></div>" +
      '<div class="say-card glass">' + m.html +
      (m.tags.length
        ? '<div class="chips chips--sm say-tags">' + m.tags.map((t) => '<span class="chip">#' + esc(t) + "</span>").join("") + "</div>"
        : "") +
      "</div></li>"
  )
  .join("\n");

write(
  path.join(ROOT, "moments.html"),
  page({
    key: "moments",
    title: "说说 · " + site.name,
    desc: "幺然的碎片记录，想到什么写什么。共 " + moments.length + " 条。",
    canonical: site.url + "/moments.html",
    body: sub(
      pageSrc("moments.html"),
      Object.assign({}, common, {
        SAYS: sayHtml || '<li class="say say--empty"><div class="say-card glass">还没有说说。</div></li>',
        SAY_COUNT: String(moments.length),
      })
    ),
  })
);

/* 时间轴：文章和说说混排，按年分组 */
const events = posts
  .map((p) => ({ date: p.date, kind: "文章", title: p.title, url: p.url }))
  .concat(
    moments.map((m) => ({
      date: m.date,
      kind: "说说",
      title: m.plain.slice(0, 48) || "说说",
      url: site.base + "moments.html#m-" + m.slug,
    }))
  )
  .sort((a, b) => (a.date < b.date ? 1 : -1));

const riverYears = new Map();
events.forEach((e) => {
  const y = e.date.slice(0, 4);
  if (!riverYears.has(y)) riverYears.set(y, []);
  riverYears.get(y).push(e);
});

const riverHtml = Array.from(riverYears.entries())
  .map(
    (entry) =>
      '<li class="river-year">' +
      '<h2 class="river-label">' + entry[0] + "<span>" + entry[1].length + " 条</span></h2>" +
      '<ol class="river-items">' +
      entry[1]
        .map(
          (e) =>
            '<li class="river-item"><a href="' + e.url + '">' +
            '<span class="ri-date">' + esc(e.date.slice(5).replace("-", ".")) + "</span>" +
            '<span class="ri-kind ri-kind--' + (e.kind === "文章" ? "post" : "say") + '">' + e.kind + "</span>" +
            '<span class="ri-title">' + esc(e.title) + "</span></a></li>"
        )
        .join("\n") +
      "</ol></li>"
  )
  .join("\n");

write(
  path.join(ROOT, "timeline.html"),
  page({
    key: "timeline",
    title: "时间轴 · " + site.name,
    desc: "把写过的东西按年份串起来：文章与说说，共 " + events.length + " 条。",
    canonical: site.url + "/timeline.html",
    body: sub(pageSrc("timeline.html"), Object.assign({}, common, { RIVER: riverHtml || '<li class="river-year"><p class="empty">还什么都没有。</p></li>' })),
  })
);

/* 搜索索引：纯前端过滤，不需要后端 */
const searchIndex = posts
  .map((p) => ({ t: p.title, u: p.url, k: "文章", d: p.date, g: p.tags.join(" "), s: p.summary || plainText(p.html).slice(0, 110) }))
  .concat(
    moments.map((m) => ({
      t: m.plain.slice(0, 26) || "说说",
      u: site.base + "moments.html#m-" + m.slug,
      k: "说说",
      d: m.date,
      g: m.tags.join(" "),
      s: m.plain.length > 26 ? "…" + m.plain.slice(26, 130) : m.date + (m.tags.length ? " · #" + m.tags.join(" #") : ""),
    }))
  );
write(path.join(ROOT, "search.json"), JSON.stringify(searchIndex));

/* 留言板 */
const turnstile = site.turnstileSiteKey
  ? '<div class="cf-turnstile" data-sitekey="' + esc(site.turnstileSiteKey) + '" data-theme="dark"></div>\n' +
    '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>'
  : '';

write(
  path.join(ROOT, "board.html"),
  page({
    key: "board",
    title: "留言板 · " + site.name,
    desc: "给幺然留言：不用登录，写两句就走。",
    canonical: site.url + "/board.html",
    scripts: '<script src="' + site.base + 'assets/js/board.js?v=' + ASSET_VER + '" defer></script>\n',
    body: sub(pageSrc("board.html"), Object.assign({}, common, { TURNSTILE: turnstile })),
  })
);

/* 404 */
write(
  path.join(ROOT, "404.html"),
  page({
    key: "",
    title: "页面不存在 · " + site.name,
    desc: "这个地址没有内容。",
    canonical: site.url + "/404.html",
    body: sub(pageSrc("404.html"), common),
  })
);

/* ---------- 音乐 ---------- */
write(
  path.join(ROOT, "music.html"),
  page({
    key: "music",
    title: "音乐 · " + site.name,
    desc: "幺然在听什么：一个歌单，循环到底。",
    canonical: site.url + "/music.html",
    scripts: '<script src="' + site.base + 'assets/js/music.js?v=' + ASSET_VER + '" defer></script>\n',
    body: sub(pageSrc("music.html"), common),
  })
);

/* ---------- 友链 ---------- */
const LINKS_SRC = path.join(ROOT, "content", "links.md");
const LINK_RE = /^\s*[-*]\s*\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)\s*(?:[—–-]{1,2}\s*)?(.*)$/;
const friendLinks = (fs.existsSync(LINKS_SRC) ? fs.readFileSync(LINKS_SRC, "utf8").split(/\r?\n/) : [])
  .map((line) => {
    const m = line.match(LINK_RE);
    return m ? { name: m[1].trim(), url: m[2].trim(), desc: (m[3] || "").trim() } : null;
  })
  .filter(Boolean);

const friendCards = friendLinks
  .map(
    (l) =>
      '<li><a class="friend glass" href="' + esc(l.url) + '" target="_blank" rel="noopener">' +
      '<span class="fl-name">' + esc(l.name) + "</span>" +
      (l.desc ? '<span class="fl-desc">' + esc(l.desc) + "</span>" : "") +
      '<span class="fl-host mono">' + esc(l.url.replace(/^https?:\/\//, "").replace(/\/$/, "")) + "</span></a></li>"
  )
  .join("\n");

write(
  path.join(ROOT, "friends.html"),
  page({
    key: "friends",
    title: "友链 · " + site.name,
    desc: "幺然的友链与灵感来源，共 " + friendLinks.length + " 个。",
    canonical: site.url + "/friends.html",
    body: sub(
      pageSrc("friends.html"),
      Object.assign({}, common, {
        FRIENDS: friendCards || '<li class="friends-empty">还没有别人的站，先空着。</li>',
        FRIEND_COUNT: String(friendLinks.length),
        MY_URL: esc(site.url),
        MY_DESC: esc(site.description),
      })
    ),
  })
);

/* ---------- 文章页 ---------- */
const postTpl = read(path.join(SRC, "post.html"));
posts.forEach((post, idx) => {
  const prev = posts[idx + 1];
  const next = posts[idx - 1];

  const toc =
    '<span class="title">本页目录</span><ol>' +
    post.headings
      .map((h) => '<li class="lvl-' + h.level + '"><a href="#' + h.id + '">' + esc(h.text) + "</a></li>")
      .join("") +
    "</ol>";

  const navLink = (p, dir, cls) =>
    p
      ? '<a class="' + cls + '" href="' + p.url + '"><span class="dir">' + dir +
        '</span><span class="t">' + esc(p.title) + "</span></a>"
      : "<span></span>";

  const related = posts
    .filter((p) => p.slug !== post.slug)
    .map((p) => ({ p, score: p.tags.filter((t) => post.tags.indexOf(t) >= 0).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (a.p.date < b.p.date ? 1 : -1))
    .slice(0, 3);

  const relatedHtml = related.length
    ? '<aside class="related" aria-labelledby="related-h"><h2 id="related-h">相关文章</h2><div class="related-list">' +
      related
        .map(
          (x) =>
            '<a class="related-card glass" href="' + x.p.url + '">' +
            '<span class="rc-date">' + fmtDate(x.p.date) + "</span>" +
            '<span class="rc-title">' + esc(x.p.title) + "</span>" +
            (x.p.summary ? '<span class="rc-sum">' + esc(x.p.summary) + "</span>" : "") +
            "</a>"
        )
        .join("") +
      "</div></aside>"
    : "";

  const body = sub(postTpl, {
    BASE: site.base,
    TITLE: esc(post.title),
    SUMMARY: esc(post.summary),
    DATE: fmtDate(post.date),
    ISO: esc(post.date),
    READ: String(post.minutes),
    TAGS: post.tags.map((t) => '<span class="chip">' + esc(t) + "</span>").join(" "),
    TOC: toc,
    TOC_CLASS: post.headings.length ? "" : " toc--off",
    CONTENT: post.html,
    PREV: navLink(prev, "上一篇", "prev"),
    NEXT: navLink(next, "下一篇", "next"),
    RELATED: relatedHtml,
    YEAR: String(yearNow),
  });

  write(
    path.join(POSTS_OUT, post.slug + ".html"),
    page({
      key: "blog",
      title: post.title + " · " + site.name,
      desc: post.summary || site.description,
      canonical: site.url + "/posts/" + post.slug + ".html",
      ogType: "article",
      body: body,
    })
  );
});

// 删掉文章源文件后，对应当页也一并清掉，避免留下孤立 HTML
const liveSlugs = new Set(posts.map((p) => p.slug + ".html"));
for (const f of fs.readdirSync(POSTS_OUT)) {
  if (f.endsWith(".html") && !liveSlugs.has(f)) fs.rmSync(path.join(POSTS_OUT, f), { force: true });
}

/* ---------- RSS ---------- */
const rssItems = posts
  .map(
    (p) =>
      "    <item>\n      <title>" + esc(p.title) + "</title>\n      <link>" + p.url + "</link>\n" +
      "      <guid>" + p.url + "</guid>\n      <pubDate>" +
      new Date(p.date + "T09:00:00Z").toUTCString() + "</pubDate>\n" +
      (p.summary ? "      <description>" + esc(p.summary) + "</description>\n" : "") +
      p.tags.map((t) => "      <category>" + esc(t) + "</category>\n").join("") +
      "    </item>"
  )
  .join("\n");

write(
  path.join(ROOT, "rss.xml"),
  '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n  <channel>\n' +
    "    <title>" + esc(site.title) + "</title>\n    <link>" + site.url + "/</link>\n" +
    "    <description>" + esc(site.description) + "</description>\n    <language>zh-CN</language>\n" +
    "    <lastBuildDate>" + new Date().toUTCString() + "</lastBuildDate>\n" +
    '    <atom:link href="' + site.url + '/rss.xml" rel="self" type="application/rss+xml"/>\n' +
    rssItems + "\n  </channel>\n</rss>\n"
);

/* ---------- sitemap / robots ---------- */
const sitemapUrls = [
  { loc: site.url + "/", pri: "1.0" },
  { loc: site.url + "/blog.html", pri: "0.9" },
  { loc: site.url + "/projects.html", pri: "0.8" },
  { loc: site.url + "/gallery.html", pri: "0.7" },
  { loc: site.url + "/board.html", pri: "0.6" },
  { loc: site.url + "/about.html", pri: "0.6" },
].concat(posts.map((p) => ({ loc: p.url, pri: "0.8", lastmod: p.date })));

write(
  path.join(ROOT, "sitemap.xml"),
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    sitemapUrls
      .map((u) => "  <url><loc>" + u.loc + "</loc>" + (u.lastmod ? "<lastmod>" + u.lastmod + "</lastmod>" : "") + "<priority>" + u.pri + "</priority></url>")
      .join("\n") +
    "\n</urlset>\n"
);

write(
  path.join(ROOT, "robots.txt"),
  "User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: " + site.url + "/sitemap.xml\n"
);

/* ---------- 报告 ---------- */
console.log(
  "built " + posts.length + " posts / " + byYear.size + " year groups / " + tagList.length + " tags / " +
    projects.length + " projects / " + gallery.length + " photos"
);
posts.forEach((p) =>
  console.log("  posts/" + p.slug + ".html  " + fmtDate(p.date) + "  " + p.minutes + "min  " + p.title)
);
