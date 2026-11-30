#!/usr/bin/env node
// 往相册里加照片：压尺寸 → 落到 content/gallery/<分类>/ → 追加说明 → 重新构建。
// 用法：node scripts/add-photos.mjs 图1.jpg 图2.jpg --cat 航拍 --caption "傍晚天际线" [--push]
//       --push 会在构建完后接着跑 scripts/deploy-github.mjs（需要 GH_TOKEN）
//       --keep 保留原图尺寸，不压缩
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GALLERY = path.join(ROOT, "content", "gallery");
const CAPTIONS = path.join(GALLERY, "captions.txt");
const EXTS = /^(\.jpe?g|\.png|\.webp)$/i;
const CAT_RE = /^[\p{Script=Han}A-Za-z0-9 _-]{1,24}$/u;

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};

const files = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && argv[i - 1].startsWith("--") && ["--cat", "--caption"].includes(argv[i - 1])));
const cat = opt("--cat", "");
const caption = opt("--caption", "");

if (!files.length) {
  console.error("用法：node scripts/add-photos.mjs 图1.jpg [图2.jpg ...] --cat 航拍 --caption \"说明\" [--push]");
  process.exit(1);
}
if (!CAT_RE.test(cat)) {
  console.error("分类名要用 1-24 个中英文/数字/空格/-/_ ，比如 --cat 航拍");
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 13);
const outDir = path.join(GALLERY, cat);
fs.mkdirSync(outDir, { recursive: true });

const PY = `
import sys, os
from PIL import Image, ImageOps
src, dst, keep = sys.argv[1], sys.argv[2], sys.argv[3] == "1"
im = Image.open(src)
im = ImageOps.exif_transpose(im)
if not keep:
    im.thumbnail((2400, 2400), Image.LANCZOS)
if im.mode in ("RGBA", "LA", "P") and os.path.splitext(dst)[1].lower() == ".jpg":
    bg = Image.new("RGB", im.size, (8, 10, 20))
    bg.paste(im.convert("RGBA"), mask=im.convert("RGBA").split()[-1])
    im = bg
if os.path.splitext(dst)[1].lower() == ".jpg":
    im.convert("RGB").save(dst, "JPEG", quality=86, optimize=True, progressive=True)
else:
    im.save(dst, optimize=True)
# 网格用的缩略图：长边 720，build.mjs 会把它包成 <名>.thumb.svg
thumb = os.path.splitext(dst)[0] + ".thumb.jpg"
t = im.convert("RGBA") if im.mode in ("RGBA", "LA", "P") else im.convert("RGB")
t.thumbnail((720, 720), Image.LANCZOS)
if t.mode == "RGBA":
    bg2 = Image.new("RGB", t.size, (8, 10, 20))
    bg2.paste(t, mask=t.split()[-1])
    t = bg2
t.convert("RGB").save(thumb, "JPEG", quality=80, optimize=True, progressive=True)
print(os.path.getsize(dst) + os.path.getsize(thumb))
`;

let added = 0;
for (const src of files) {
  const abs = path.resolve(src);
  if (!fs.existsSync(abs)) { console.error("找不到 " + src + "，跳过"); continue; }
  const ext = path.extname(abs).toLowerCase();
  if (!EXTS.test(ext)) { console.error(src + " 只支持 jpg/png/webp，跳过"); continue; }
  const base = path.basename(abs, path.extname(abs)).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "photo";
  const name = base + "-" + stamp + "-" + (added + 1) + ".jpg";
  const dst = path.join(outDir, name);
  const py = spawnSync("python", ["-c", PY, abs, dst, flag("--keep") ? "1" : "0"], { encoding: "utf8" });
  if (py.status !== 0) {
    console.error("压缩失败（" + src + "）：" + (py.stderr || "").split("\n").slice(-3).join(" "));
    continue;
  }
  const kb = Math.round(Number(py.stdout.trim() || 0) / 1024);
  const line = cat + "/" + name + " | " + (caption || "");
  fs.appendFileSync(CAPTIONS, line + "\n");
  console.log("+ " + cat + "/" + name + "  " + kb + "KB" + (caption ? "  「" + caption + "」" : ""));
  added++;
}

if (!added) { console.error("没有加进去任何照片。"); process.exit(1); }

const build = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build.mjs")], { cwd: ROOT, encoding: "utf8" });
process.stdout.write(build.stdout || "");
if (build.status !== 0) { console.error(build.stderr); process.exit(build.status || 1); }

if (flag("--push")) {
  const dep = spawnSync(process.execPath, [path.join(ROOT, "scripts", "deploy-github.mjs")], { cwd: ROOT, stdio: "inherit" });
  process.exit(dep.status || 0);
}
console.log("\n加好了。推到线上：node scripts/deploy-github.mjs（或下次加图时带 --push）");
