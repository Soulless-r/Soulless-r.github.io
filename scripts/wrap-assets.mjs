import fs from "node:fs";
import path from "node:path";

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif" };

function dims(buf, ext) {
  if (ext === ".png" && buf.length > 24) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (ext === ".jpg" || ext === ".jpeg") {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
      }
      const len = buf.readUInt16BE(i + 2);
      i += 2 + len;
    }
  }
  return null;
}

export function wrapRaster(srcPath, outPath, opts = {}) {
  const ext = path.extname(srcPath).toLowerCase();
  const mime = MIME[ext];
  if (!mime) throw new Error("unsupported raster: " + srcPath);
  const buf = fs.readFileSync(srcPath);
  const size = dims(buf, ext) || [512, 512];
  const w = opts.width || size[0];
  const h = opts.height || size[1];
  const b64 = buf.toString("base64");
  const svg =
    '<?xml version="1.0" encoding="UTF-8"?>' + "\n" +
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + (opts.title || "R") + '">' +
    '<title>' + (opts.title || "R") + '</title>' +
    '<image width="' + w + '" height="' + h + '" preserveAspectRatio="xMidYMid meet" href="data:' + mime + ';base64,' + b64 + '"/>' +
    "</svg>";
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, svg);
  return outPath;
}

// 单独运行时：把 content/brand 里的位图包成 assets/img/*.svg（仓库里只存文本）
if (process.argv[1] && process.argv[1].endsWith("wrap-assets.mjs")) {
  const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
  const SRC = path.join(ROOT, "content", "brand");
  const OUT = path.join(ROOT, "assets", "img");
  if (fs.existsSync(SRC)) {
    for (const f of fs.readdirSync(SRC)) {
      const ext = path.extname(f).toLowerCase();
      if (!/^\.(png|jpe?g|webp)$/.test(ext)) continue;
      const out = path.join(OUT, f.replace(ext, ".svg"));
      wrapRaster(path.join(SRC, f), out, { title: "R" });
      console.log("wrapped", path.basename(out));
    }
  }
}
