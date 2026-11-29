import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/Administrator/.ai-manager/runtimes/node/24.22.1/node_modules/playwright");
const BASE = process.env.SITE_BASE || "http://127.0.0.1:8788";
const PAGES = ["/", "/blog", "/projects", "/gallery", "/board", "/about", "/404.html", "/posts/twelve-variables"];
const WIDTHS = [1440, 1024, 768, 375, 320];
const browser = await chromium.launch();
let fails = 0;
for (const w of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  const line = [];
  for (const p of PAGES) {
    await page.goto(BASE + p, { waitUntil: "networkidle" });
    await page.waitForTimeout(250);
    const o = await page.evaluate(() => {
      const de = document.documentElement;
      const nav = document.querySelectorAll("#nav a").length;
      return { sw: de.scrollWidth, cw: de.clientWidth, nav };
    });
    if (o.sw > o.cw) { fails++; line.push(p + " OVERFLOW " + o.sw + ">" + o.cw); }
  }
  console.log(w + " " + (line.length ? line.join(" | ") : "all " + PAGES.length + " pages clean") + (errors.length ? " ERRORS: " + errors.slice(0, 3).join("; ") : ""));
  await ctx.close();
}
await browser.close();
console.log(fails === 0 ? "LAYOUT OK" : "LAYOUT FAILURES: " + fails);
