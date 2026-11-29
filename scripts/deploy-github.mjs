#!/usr/bin/env node
// 把整个站点推到一个 GitHub 仓库（Git Data API，一次 commit）。
// 用法：set GH_TOKEN=github_pat_xxx && node scripts/deploy-github.mjs
//       node scripts/deploy-github.mjs --check   只验证 token 权限，不写任何东西
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = process.env.GH_REPO || "Soulless-r/Soulless-r.github.io";
const BRANCH = process.env.GH_BRANCH || "main";
const CHECK_ONLY = process.argv.includes("--check");

const SKIP_DIRS = new Set(["node_modules", ".git", ".wrangler", "shots", "content/brand", ".dsh"]);
const SKIP_FILES = new Set([".dev.vars", ".env", ".gh-token", "package-lock.json"]);
const MAX_BYTES = 8 * 1024 * 1024;

function token() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  const p = path.join(ROOT, ".gh-token");
  if (fs.existsSync(p)) return fs.readFileSync(p, "utf8").trim();
  console.error("没有 token：设置环境变量 GH_TOKEN，或把 token 写进 " + p);
  process.exit(1);
}

const TOKEN = token();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, url, body, attempt = 1) {
  let res;
  try {
    res = await rawApi(method, url, body);
  } catch (e) {
    // 网络抖动（fetch failed / socket hang up）重试，最多 4 次，退避 1s→2s→4s
    if (attempt >= 4) throw new Error(method + " " + url + " → 网络失败：" + e.message);
    console.log("  网络抖动（" + e.message + "），第 " + attempt + " 次重试…");
    await sleep(1000 * attempt);
    return api(method, url, body, attempt + 1);
  }
  if ((res.status >= 500 || res.status === 429) && attempt < 4) {
    console.log("  服务端 " + res.status + "，第 " + attempt + " 次重试…");
    await sleep(1500 * attempt);
    return api(method, url, body, attempt + 1);
  }
  return res;
}

async function rawApi(method, url, body) {
  const res = await fetch("https://api.github.com" + url, {
    method,
    headers: {
      authorization: "Bearer " + TOKEN,
      accept: "application/vnd.github+json",
      "user-agent": "wyr-site-deploy",
      "x-github-api-version": "2022-11-28",
      ...(body ? { "content-type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 300) }; }
  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || res.statusText;
    throw new Error(method + " " + url + " → " + res.status + " " + msg);
  }
  return data;
}

function walk(dir, base, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? base + "/" + ent.name : ent.name;
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(rel) || SKIP_DIRS.has(ent.name)) continue;
      walk(path.join(dir, ent.name), rel, out);
    } else {
      if (SKIP_FILES.has(ent.name) || /^_/.test(ent.name) && rel.startsWith("scripts/")) continue;
      if (/\.(log|tmp)$/i.test(ent.name)) continue;
      out.push(rel);
    }
  }
  return out;
}

function isText(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return false;
  return true;
}

function isIgnored(rel) {
  const seg = rel.split("/");
  if (seg.slice(0, -1).some((d) => SKIP_DIRS.has(d))) return true;
  const name = seg[seg.length - 1];
  if (SKIP_FILES.has(name)) return true;
  if (rel.startsWith("scripts/") && /^_/.test(name)) return true;
  return /\.(log|tmp)$/i.test(name);
}

const main = async () => {
  const repo = await api("GET", "/repos/" + REPO);
  const perms = repo.permissions || {};
  console.log("仓库 " + REPO + " · push=" + !!perms.push + " · 默认分支 " + repo.default_branch);
  if (!perms.push) {
    console.log("\n当前 token 对该仓库没有写权限。");
    console.log("去 https://github.com/settings/personal-access-tokens/new 建一个 Fine-grained token：");
    console.log("  Repository access → Only select repositories → " + REPO);
    console.log("  Permissions → Repository permissions → Contents: Read and write");
    console.log("然后把 token 写进 " + path.join(ROOT, ".gh-token") + " 再跑一次。");
    process.exit(2);
  }
  if (CHECK_ONLY) { console.log("权限检查通过（--check 未写入任何文件）。"); return; }

  const files = walk(ROOT, "", []);
  console.log("待推送文件 " + files.length + " 个");

  const tree = [];
  for (const rel of files) {
    const abs = path.join(ROOT, rel);
    const buf = fs.readFileSync(abs);
    if (buf.length > MAX_BYTES) { console.log("跳过超大文件 " + rel + "（" + Math.round(buf.length / 1024) + "KB）"); continue; }
    if (isText(buf)) {
      tree.push({ path: rel, mode: "100644", type: "blob", content: buf.toString("utf8") });
    } else {
      const blob = await api("POST", "/repos/" + REPO + "/git/blobs", { content: buf.toString("base64"), encoding: "base64" });
      tree.push({ path: rel, mode: "100644", type: "blob", sha: blob.sha });
      console.log("二进制 " + rel + " → blob " + blob.sha.slice(0, 8));
    }
  }

  let baseTree = null;
  let parents = [];
  try {
    const ref = await api("GET", "/repos/" + REPO + "/git/ref/heads/" + BRANCH);
    const commit = await api("GET", "/repos/" + REPO + "/git/commits/" + ref.object.sha);
    baseTree = commit.tree.sha;
    parents = [ref.object.sha];
    console.log("基线 commit " + ref.object.sha.slice(0, 8));
  } catch (e) {
    console.log("分支 " + BRANCH + " 还是空的，第一次提交。");
  }

  // 本地没有的远端文件一并删掉：仓库是站点的镜像，而不是只增不减
  if (baseTree) {
    const full = await api("GET", "/repos/" + REPO + "/git/trees/" + baseTree + "?recursive=1");
    const localSet = new Set(files);
    const gone = (full.tree || [])
      .filter((x) => x.type === "blob" && !localSet.has(x.path) && !isIgnored(x.path))
      .map((x) => x.path);
    for (const p of gone) tree.push({ path: p, mode: "100644", type: "blob", sha: null });
    if (gone.length) console.log("删除远端多余文件 " + gone.length + " 个：" + gone.join(", "));
  }

  const newTree = await api("POST", "/repos/" + REPO + "/git/trees", baseTree ? { base_tree: baseTree, tree } : { tree });
  const commit = await api("POST", "/repos/" + REPO + "/git/commits", {
    message: "deploy: " + new Date().toISOString().slice(0, 16).replace("T", " ") + " 站点源码",
    tree: newTree.sha,
    parents
  });

  if (parents.length) {
    await api("PATCH", "/repos/" + REPO + "/git/refs/heads/" + BRANCH, { sha: commit.sha, force: false });
  } else {
    await api("POST", "/repos/" + REPO + "/git/refs", { ref: "refs/heads/" + BRANCH, sha: commit.sha });
  }

  console.log("\n已推送 commit " + commit.sha);
  console.log("仓库：https://github.com/" + REPO);
  console.log("站点：https://soulless-r.github.io/（约 1 分钟后生效）");
};

main().catch((e) => { console.error("失败：" + e.message); process.exit(1); });
