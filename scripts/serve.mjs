#!/usr/bin/env node
/** 本地预览：node scripts/serve.mjs  →  http://127.0.0.1:4173 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 4173);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

http
  .createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    let file = path.join(ROOT, url);
    if (!path.resolve(file).startsWith(ROOT)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    try {
      if (fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    } catch {
      file = path.join(ROOT, "404.html");
    }
    fs.readFile(file, (err, buf) => {
      if (err) {
        fs.readFile(path.join(ROOT, "404.html"), (e2, b2) => {
          res.writeHead(404, { "content-type": TYPES[".html"] }).end(e2 ? "404" : b2);
        });
        return;
      }
      res.writeHead(200, {
        "content-type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
        "cache-control": "no-store",
      }).end(buf);
    });
  })
  .listen(PORT, () => console.log("preview: http://127.0.0.1:" + PORT));
