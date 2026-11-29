import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const require = createRequire("C:/Users/Administrator/.ai-manager/runtimes/node/24.22.1/node_modules/");
const { chromium } = require("playwright");

const BASE = "https://wyr.de5.net";
const ADMIN_PW = process.env.ADMIN_PASSWORD || "";
if (!ADMIN_PW) { console.error("请先设置 ADMIN_PASSWORD 环境变量"); process.exit(1); }
const OUT = "shots";
fs.mkdirSync(OUT, { recursive: true });
const errors = [];
const note = (m) => console.log(m);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on("dialog", (d) => d.accept());
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text().slice(0, 140)); });
page.on("pageerror", (e) => errors.push("pageerror: " + String(e).slice(0, 140)));
page.on("requestfailed", (r) => errors.push("reqfail: " + r.url().slice(0, 100) + " " + (r.failure() || {}).errorText));

await page.goto(BASE + "/", { waitUntil: "networkidle" });
note("home title: " + (await page.title()));
note("home h1: " + (await page.locator("h1").first().innerText()).replace(/\s+/g, " "));
note("nav links: " + (await page.locator(".nav-links a").count()));
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(OUT, "live-home-1440.png") });

await page.goto(BASE + "/blog.html", { waitUntil: "networkidle" });
note("blog rows: " + (await page.locator(".post-row").count()));
await page.screenshot({ path: path.join(OUT, "live-blog-1440.png") });

await page.goto(BASE + "/gallery.html", { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
const widths = await page.$$eval(".gal-item img", (els) => els.map((e) => e.naturalWidth));
note("gallery imgs loaded: " + widths.filter((w) => w > 0).length + "/" + widths.length);
note("filters: " + (await page.locator(".gallery-filters").innerText()).replace(/\s+/g, " "));
await page.locator(".gallery-filters button").nth(1).click();
await page.waitForTimeout(500);
note("after filter, visible items: " + (await page.locator(".gal-item:not([hidden])").count()));
await page.screenshot({ path: path.join(OUT, "live-gallery-1440.png") });

await page.goto(BASE + "/board.html", { waitUntil: "networkidle" });
await page.waitForTimeout(1000);
note("board total before: " + (await page.locator("#gb-total").innerText()).trim());
note("board send disabled: " + (await page.locator("#gb-send").isDisabled()));
await page.fill("#gb-name", "验收测试");
await page.fill("#gb-body", "这条留言用于验收同源后端，验收完成后会被删除。");
await page.locator("#gb-send").click();
await page.waitForTimeout(3000);
note("board feedback: " + (await page.locator("#gb-msg").innerText()).replace(/\s+/g, " "));
await page.screenshot({ path: path.join(OUT, "live-board-1440.png") });

await page.goto(BASE + "/admin/", { waitUntil: "networkidle" });
await page.fill("#pw", ADMIN_PW);
await page.locator("#login-btn").click();
await page.waitForTimeout(3000);
const appVisible = await page.locator("#app").isVisible();
note("admin logged in: " + appVisible);
await page.screenshot({ path: path.join(OUT, "live-admin-1440.png") });

if (appVisible) {
  note("counts: " + (await page.locator("#counts").innerText()).replace(/\s+/g, " "));
  const rows = page.locator("#cmt-list .cmt");
  const n = await rows.count();
  note("pending rows: " + n);
  const names = [];
  for (let i = 0; i < n; i++) names.push((await rows.nth(i).locator(".cmt-name").innerText()).trim());
  note("names: " + names.join(" | "));
  const target = rows.filter({ hasText: "验收测试" }).first();
  if (await target.count()) {
    await target.locator("button", { hasText: "通过" }).first().click();
    await page.waitForTimeout(2500);
    note("counts after approve: " + (await page.locator("#counts").innerText()).replace(/\s+/g, " "));
    await page.screenshot({ path: path.join(OUT, "live-admin-approved.png") });
  }
}

await page.goto(BASE + "/board.html", { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
note("board total after approve: " + (await page.locator("#gb-total").innerText()).trim());
note("public list items: " + (await page.locator("#gb-list li").count()));
await page.screenshot({ path: path.join(OUT, "live-board-approved.png") });

note("ERRORS: " + (errors.length ? JSON.stringify(errors.slice(0, 6)) : "none"));
await browser.close();