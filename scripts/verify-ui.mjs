import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/Administrator/.ai-manager/runtimes/node/24.22.1/node_modules/playwright");
const BASE = "http://127.0.0.1:8788";
const browser = await chromium.launch();
const errs = [];

const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } });
const page = await ctx.newPage();
page.on("pageerror", (e) => errs.push("pageerror " + e.message));
page.on("console", (m) => { if (m.type() === "error") errs.push("console " + m.text()); });

await page.goto(BASE + "/board.html", { waitUntil: "networkidle" });
await page.fill('#gb-form input[name="name"]', "测试访客");
await page.fill('#gb-form textarea[name="body"]', "从界面提交的测试留言，看看审核流程通不通。");
await page.click('#gb-form button[type="submit"]');
await page.waitForTimeout(1500);
console.log("提交反馈:", ((await page.textContent("#gb-msg")) || "").trim());
await page.screenshot({ path: "shots/v5-board-1440.png" });

const admin = await ctx.newPage();
admin.on("pageerror", (e) => errs.push("admin pageerror " + e.message));
await admin.goto(BASE + "/admin/", { waitUntil: "networkidle" });
await admin.fill("#pw", "local-dev-123456");
await admin.click("#login-btn");
await admin.waitForSelector("#app:not([hidden])", { timeout: 15000 });
await admin.waitForTimeout(1500);
const counts = (await admin.textContent("#counts")) || "";
const rows = await admin.$$eval(".cmt", (els) => els.length);
console.log("统计:", counts.trim(), "| 行数:", rows);
await admin.screenshot({ path: "shots/v5-admin-1440.png" });
if (rows > 0) {
  await admin.click(".cmt .mini.ok");
  await admin.waitForTimeout(1500);
  console.log("审核后统计:", ((await admin.textContent("#counts")) || "").trim());
}

await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(1000);
const items = await page.$$eval(".gb-item", (els) => els.map((e) => e.textContent.replace(/\s+/g, " ").slice(0, 50)));
console.log("公开列表:", JSON.stringify(items));
await page.screenshot({ path: "shots/v5-board-approved.png" });

const m = await browser.newContext({ viewport: { width: 375, height: 667 } });
const mp = await m.newPage();
mp.on("pageerror", (e) => errs.push("m pageerror " + e.message));
await mp.goto(BASE + "/board.html", { waitUntil: "networkidle" });
await mp.waitForTimeout(700);
await mp.screenshot({ path: "shots/v5-board-375.png" });
await mp.click(".nav-toggle");
await mp.waitForTimeout(500);
const nav = await mp.evaluate(() => { const r = document.getElementById("nav-links").getBoundingClientRect(); return [Math.round(r.height), Math.round(r.bottom)]; });
console.log("移动端菜单 高/底:", nav.join(" / "), "视口 667");
await mp.screenshot({ path: "shots/v5-nav-375.png" });
console.log("溢出:", (await mp.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth].join("/"))));

console.log("errors:", errs.length ? errs.join(" | ") : "none");
await browser.close();
