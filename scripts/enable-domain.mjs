#!/usr/bin/env node
// 等 wyr.is-a.dev 的 DNS 生效后，把自定义域名接到 GitHub Pages：
//   1) 确认 wyr.is-a.dev 已经指向 soulless-r.github.io
//   2) 写回 CNAME 文件并推送
//   3) 调 Pages API 设置 cname + 强制 HTTPS
// 用法：node scripts/enable-domain.mjs [--check]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = process.env.GH_REPO || "Soulless-r/Soulless-r.github.io";
const DOMAIN = process.env.SITE_DOMAIN || "wyr.is-a.dev";
const CHECK = process.argv.includes("--check");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const token = () => {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  const p = path.join(ROOT, ".gh-token");
  if (fs.existsSync(p)) return fs.readFileSync(p, "utf8").trim();
  console.error("没有 token：设置 GH_TOKEN 或写进 " + p);
  process.exit(1);
};
const TOKEN = token();
const H = { authorization: "Bearer " + TOKEN, accept: "application/vnd.github+json", "user-agent": "wyr-domain", "content-type": "application/json" };
async function api(method, url, body, attempt = 1) {
  try {
    const r = await fetch("https://api.github.com" + url, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    if (!r.ok) {
      let msg = r.statusText;
      try { msg = JSON.parse(text).message || msg; } catch {}
      throw new Error(method + " " + url + " → " + r.status + " " + msg);
    }
    return text ? JSON.parse(text) : null;
  } catch (e) {
    if (attempt >= 4) throw e;
    await sleep(1000 * attempt);
    return api(method, url, body, attempt + 1);
  }
}

const resolves = async () => {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch("https://" + DOMAIN + "/", { redirect: "manual" });
      return { ok: r.status === 200 || r.status === 301, status: r.status, loc: r.headers.get("location") };
    } catch (e) {
      if (i === 2) return { ok: false, status: 0, err: e.message };
      await sleep(1500);
    }
  }
};

const main = async () => {
  const dns = await resolves();
  console.log(DOMAIN + " →", JSON.stringify(dns));
  if (!dns.ok) {
    console.log("域名还没生效（is-a.dev 的 PR 合并后一般 5-30 分钟）。等 DNS 通了再跑一次。");
    process.exit(3);
  }
  if (CHECK) { console.log("DNS 已生效，可以正式接上了（去掉 --check 再跑）。"); return; }

  const cname = DOMAIN + "\n";
  const existing = await api("GET", "/repos/" + REPO + "/contents/CNAME").catch(() => null);
  if (existing) {
    await api("PUT", "/repos/" + REPO + "/contents/CNAME", {
      message: "chore: 接上 " + DOMAIN,
      content: Buffer.from(cname, "utf8").toString("base64"),
      sha: existing.sha
    });
  } else {
    await api("PUT", "/repos/" + REPO + "/contents/CNAME", {
      message: "chore: 接上 " + DOMAIN,
      content: Buffer.from(cname, "utf8").toString("base64")
    });
  }
  fs.writeFileSync(path.join(ROOT, "CNAME"), cname);

  await api("PUT", "/repos/" + REPO + "/pages", { cname: DOMAIN, https_enforced: true });
  const info = await api("GET", "/repos/" + REPO + "/pages");
  console.log("Pages:", JSON.stringify({ url: info.html_url, cname: info.cname, https: info.https_enforced, status: info.status }));
  console.log("等证书签发（几分钟到几小时），成功后 https://" + DOMAIN + "/ 就能打开。");
};

main().catch((e) => { console.error("失败：" + e.message); process.exit(1); });
