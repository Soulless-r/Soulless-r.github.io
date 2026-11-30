// 把 functions/ 打成一个独立 Cloudflare Worker 模块（纯 API 源，供 GitHub Pages 上的站点跨域调用）。
// 用法：node scripts/build-worker.mjs  → dist-worker/worker.mjs + dist-worker/metadata.json
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const FN = join(root, "functions");
const OUT = join(root, "dist-worker");

// 依赖顺序：被 import 的先来（模块体同步执行）
const ORDER = [
  "_lib/util.js",
  "_lib/auth.js",
  "api/_init.js",
  "api/comments.js",
  "api/music.js",
  "api/upload.js",
  "api/admin/comments.js",
  "api/admin/gallery.js",
  "api/admin/login.js",
  "api/admin/moments.js",
  "api/admin/posts.js",
];

const ROUTES = {
  "/api/comments": "api/comments.js",
  "/api/music": "api/music.js",
  "/api/_init": "api/_init.js",
  "/api/upload": "api/upload.js",
  "/api/admin/comments": "api/admin/comments.js",
  "/api/admin/gallery": "api/admin/gallery.js",
  "/api/admin/login": "api/admin/login.js",
  "/api/admin/moments": "api/admin/moments.js",
  "/api/admin/posts": "api/admin/posts.js",
};

// "api/comments.js" + "../_lib/util.js" → "_lib/util.js"
function canonical(fromKey, spec) {
  const dir = fromKey.split("/").slice(0, -1);
  for (const part of spec.split("/")) {
    if (part === "." || part === "") continue;
    if (part === "..") dir.pop();
    else dir.push(part);
  }
  return dir.join("/");
}

function transform(key, code) {
  const names = [];
  let body = code.replace(/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?/g, (m, list, spec) => {
    return "const {" + list.trim() + "} = __m[" + JSON.stringify(canonical(key, spec)) + "];";
  });
  body = body.replace(/\bexport\s+(async\s+function|function|const|let|class)\s+([A-Za-z0-9_$]+)/g, (m, kind, name) => {
    names.push(name);
    return kind + " " + name;
  });
  if (/\bexport\b/.test(body)) throw new Error(key + " 还有未处理的 export 语法");
  return { body, names };
}

const HEAD = [
  "// yaoran-api：functions/ 的单文件打包产物，由 scripts/build-worker.mjs 生成，不要手改。",
  "const __m = {};",
  "",
  "const ROUTES = " + JSON.stringify(ROUTES, null, 2) + ";",
  "",
  "// 允许跨域的前端来源：GitHub Pages、is-a.dev 正式域名、workers.dev 预览、本地开发。",
  "const ALLOWED = [",
  "  /^https:\\/\\/soulless-r\\.github\\.io$/,", 
  "  /^https:\\/\\/wyr\\.de5\\.net$/,",
  "  /^https:\\/\\/www\\.wyr\\.de5\\.net$/,",
  "  /^https:\\/\\/wyr\\.is-a\\.dev$/,", 
  "  /^https:\\/\\/[a-z0-9-]+\\.yaoran\\.workers\\.dev$/,", 
  "  /^http:\\/\\/(localhost|127\\.0\\.0\\.1)(:\\d+)?$/,", 
  "];",
  "",
  "function corsFor(request) {",
  "  const origin = request.headers.get(\"origin\") || \"\";",
  "  const h = new Headers();",
  "  h.set(\"vary\", \"Origin\");",
  "  if (origin && ALLOWED.some((re) => re.test(origin))) {",
  "    h.set(\"access-control-allow-origin\", origin);",
  "    h.set(\"access-control-allow-credentials\", \"true\");",
  "    h.set(\"access-control-allow-methods\", \"GET, POST, PUT, DELETE, OPTIONS\");",
  "    h.set(\"access-control-allow-headers\", \"content-type, accept\");",
  "    h.set(\"access-control-max-age\", \"86400\");",
  "  }",
  "  return h;",
  "}",
  "",
  "function withCors(res, cors) {",
  "  const h = new Headers(res.headers);",
  "  const getSetCookie = res.headers.getSetCookie;",
  "  if (typeof getSetCookie === \"function\") {",
  "    const cookies = getSetCookie.call(res.headers);",
  "    if (cookies.length) {",
  "      h.delete(\"set-cookie\");",
  "      for (const c of cookies) h.append(\"set-cookie\", c);",
  "    }",
  "  }",
  "  cors.forEach((v, k) => h.set(k, v));",
  "  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });",
  "}",
  "",
  "function methodHandler(mod, method) {",
  "  const suffix = { GET: \"onRequestGet\", POST: \"onRequestPost\", DELETE: \"onRequestDelete\", PUT: \"onRequestPut\", PATCH: \"onRequestPatch\" }[method];",
  "  return (suffix && mod[suffix]) || mod.onRequest || null;",
  "}",
  "",
  "const jsonRes = (data, status) => new Response(JSON.stringify(data), { status: status, headers: { \"content-type\": \"application/json; charset=utf-8\" } });",
  "",
  "export default {",
  "  async fetch(request, env) {",
  "    const url = new URL(request.url);",
  "    const path = url.pathname.replace(/\\/+$/, \"\") || \"/\";",
  "    const cors = corsFor(request);",
  "    if (request.method === \"OPTIONS\") return new Response(null, { status: 204, headers: cors });",
  "",
  "    const key = ROUTES[path];",
  "    if (!key) {",
  "      return withCors(jsonRes({ ok: true, service: \"yaoran-api\", routes: Object.keys(ROUTES) }, path === \"/\" ? 200 : 404), cors);",
  "    }",
  "",
  "    const mod = __m[key];",
  "    const fn = methodHandler(mod, request.method);",
  "    if (!fn) return withCors(jsonRes({ ok: false, error: \"method not allowed\" }, 405), cors);",
  "",
  "    let res;",
  "    try {",
  "      res = await fn({ request: request, env: env, params: {}, data: {}, next: async () => new Response(\"not found\", { status: 404 }) });",
  "    } catch (err) {",
  "      res = jsonRes({ ok: false, error: \"接口出错：\" + (err && err.message ? err.message : String(err)) }, 500);",
  "    }",
  "    if (!(res instanceof Response)) res = jsonRes({ ok: false, error: \"接口没有返回 Response\" }, 500);",
  "    return withCors(res, cors);",
  "  },",
  "};",
  "",
].join("\n");

const chunks = [HEAD];
for (const key of ORDER) {
  const code = readFileSync(join(FN, key), "utf8");
  const { body, names } = transform(key, code);
  chunks.push("// ---- " + key + " ----");
  chunks.push("__m[" + JSON.stringify(key) + "] = (function () {");
  chunks.push(body.trim());
  chunks.push("return { " + names.join(", ") + " };");
  chunks.push("})();");
  chunks.push("");
}

mkdirSync(OUT, { recursive: true });
const workerPath = join(OUT, "worker.mjs");
writeFileSync(workerPath, chunks.join("\n"), "utf8");

const metadata = {
  main_module: "worker.mjs",
  compatibility_date: "2026-11-01",
  bindings: [
    { type: "d1", name: "DB", id: process.env.D1_ID || "f307a008-184b-4938-a81b-f1275387d4f7" },
    { type: "plain_text", name: "GITHUB_REPO", text: process.env.GITHUB_REPO || "Soulless-r/Soulless-r.github.io" },
    { type: "plain_text", name: "GITHUB_BRANCH", text: process.env.GITHUB_BRANCH || "main" },
    { type: "plain_text", name: "COOKIE_SAMESITE", text: "None" },
  ],
};
writeFileSync(join(OUT, "metadata.json"), JSON.stringify(metadata, null, 2), "utf8");

// 同时吐出 gzip+base64 与 96 列折行版：上传走 mcp__cloudflare-api__execute 时直接读它，别再手搓（曾经用过上一次的旧包）
const text = chunks.join("\n");
const gz = gzipSync(Buffer.from(text, "utf8"), { level: 9 }).toString("base64");
writeFileSync(join(OUT, "worker.gz.b64"), gz, "utf8");
const wrapped = [];
for (let i = 0; i < gz.length; i += 96) wrapped.push(gz.slice(i, i + 96));
writeFileSync(join(OUT, "worker.gz.lines.txt"), wrapped.join("\n"), "utf8");
console.log("built " + workerPath + " (" + text.length + " bytes, gz " + gz.length + " b64)");
