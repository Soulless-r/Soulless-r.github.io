// 把本地 content/ 对齐到 GitHub 上的仓库内容：
// 后台（/admin/）删掉的照片和文章只从仓库里消失，本地副本还在；
// 直接 deploy 会把它们又推回去。跑一遍这个脚本再 deploy。
import fs from "node:fs";
import path from "node:path";

const OWNER_REPO = process.env.GITHUB_REPO || "Soulless-r/Soulless-r.github.io";
const BRANCH = process.env.GITHUB_BRANCH || "main";
const SKIP = new Set(["content/gallery/captions.txt"]);
const SKIP_PREFIX = ["content/brand/"]; // 本地设计源，deploy 不推送（SKIP_DIRS），不能按远端对齐

async function remoteTree(n = 6) {
  try {
    const r = await fetch(
      "https://api.github.com/repos/" + OWNER_REPO + "/git/trees/" + BRANCH + "?recursive=1",
      { headers: { "user-agent": "yaoran-sync", accept: "application/vnd.github+json" } }
    );
    const j = await r.json();
    if (!j.tree) throw new Error(j.message || "no tree");
    return j.tree.filter((t) => t.type === "blob").map((t) => t.path);
  } catch (e) {
    if (n > 0) { await new Promise((r) => setTimeout(r, 3000)); return remoteTree(n - 1); }
    throw e;
  }
}

const remote = new Set(await remoteTree());
const local = [];
const walk = (dir) => {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name).split(path.sep).join("/");
    if (e.isDirectory()) walk(p);
    else local.push(p);
  }
};
walk("content");

const localOnly = local.filter((p) => !remote.has(p) && !SKIP.has(p) && !SKIP_PREFIX.some((k) => p.startsWith(k)));
const remoteOnly = [...remote].filter((p) => p.startsWith("content/") && !SKIP.has(p) && !local.includes(p));

for (const p of localOnly) {
  fs.rmSync(p);
  console.log("removed " + p);
}
for (const p of remoteOnly) console.log("remote-only（本地没有，deploy 会删掉它） " + p);
console.log("synced: removed " + localOnly.length + ", remote-only " + remoteOnly.length);
