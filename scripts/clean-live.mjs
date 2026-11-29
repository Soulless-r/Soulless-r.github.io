import { createRequire } from "node:module";
const require = createRequire("C:/Users/Administrator/.ai-manager/runtimes/node/24.22.1/node_modules/");
const { chromium } = require("playwright");
const BASE = "https://wyr.de5.net";
const ADMIN_PW = process.env.ADMIN_PASSWORD || "";
if (!ADMIN_PW) { console.error("请先设置 ADMIN_PASSWORD 环境变量"); process.exit(1); }
const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
page.on("dialog", (d) => d.accept());
await page.goto(BASE + "/admin/", { waitUntil: "networkidle" });
await page.fill("#pw", ADMIN_PW);
await page.locator("#login-btn").click();
await page.waitForTimeout(2500);
const res = await page.evaluate(async () => {
  const out = { deleted: [], kept: [] };
  for (const status of ["pending", "approved", "spam"]) {
    const r = await fetch("/api/admin/comments?status=" + status, { credentials: "include" });
    const d = await r.json();
    for (const c of (d.items || [])) {
      if (!/^(验收测试|巡线测试)$/.test(c.name)) { out.kept.push(c.name); continue; }
      const dr = await fetch("/api/admin/comments", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: c.id, action: "delete" }) });
      out.deleted.push(c.id + ":" + dr.status);
    }
  }
  return out;
});
console.log(JSON.stringify(res));
const pub = await page.evaluate(async () => (await (await fetch("/api/comments?page=board&limit=5")).json()));
console.log("public total:", pub.total, "names:", (pub.items || []).map((i) => i.name).join(","));
await browser.close();