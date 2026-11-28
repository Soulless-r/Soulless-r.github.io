import { createRequire } from "node:module";
import fs from "node:fs/promises";

const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/Administrator/.ai-manager/runtimes/node/24.22.1/node_modules/playwright");

const BASE = "http://127.0.0.1:4173";
const OUT = "shots";

const pages = [
  ["home", "/"],
  ["blog", "/blog.html"],
  ["about", "/about.html"],
  ["post", "/posts/twelve-variables.html"],
  ["nf", "/404.html"]
];
const sizes = [[1440, 900], [768, 1024], [375, 812]];

await fs.mkdir(OUT, { recursive: true });

const browser = await chromium.launch();
const errors = [];

for (const [w, h] of sizes) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push("console[" + w + "]" + m.text()); });
  page.on("pageerror", (e) => errors.push("pageerror[" + w + "]" + e.message));
  page.on("requestfailed", (r) => errors.push("reqfail[" + w + "]" + r.url()));

  for (const [name, path] of pages) {
    await page.goto(BASE + path, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete && i.naturalWidth > 0));
    const docH = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y <= docH; y += 480) {
      await page.evaluate((yy) => window.scrollTo(0, yy), y);
      await page.waitForTimeout(180);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);
    await page.screenshot({ path: OUT + "/" + name + "-" + w + ".png" });
  }

  if (w === 1440) {
    const prime = async () => {
      const h = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y <= h; y += 480) {
        await page.evaluate((yy) => window.scrollTo(0, yy), y);
        await page.waitForTimeout(180);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(500);
    };
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await prime();
    await page.screenshot({ path: OUT + "/home-full-1440.png", fullPage: true });
    await page.goto(BASE + "/blog.html", { waitUntil: "networkidle" });
    await prime();
    await page.screenshot({ path: OUT + "/blog-full-1440.png", fullPage: true });
    await page.goto(BASE + "/posts/twelve-variables.html", { waitUntil: "networkidle" });
    await page.evaluate(() => window.scrollTo(0, 900));
    await page.waitForTimeout(600);
    await page.screenshot({ path: OUT + "/post-scrolled-1440.png" });
  }
  await ctx.close();
}

await browser.close();
const files = await fs.readdir(OUT);
console.log("shots:", files.length, files.join(" "));
console.log("errors:", errors.length ? errors.slice(0, 12).join(" | ") : "none");
